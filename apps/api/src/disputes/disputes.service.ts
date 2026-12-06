import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { JobStatus, canTransition, disputeCategoryLabel } from '@aiot/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { MailService } from '../mail/mail.service';
import { StorageService } from '../storage/storage.service';
import { JobsService } from '../jobs/jobs.service';
import { env } from '../config/env';

const PAID_WINDOW_DAYS = 14;     // a client can dispute a fully paid job for this long
const APPEAL_WINDOW_DAYS = 7;
const MAX_EVIDENCE = 15;
type Viewer = { id: string; role: string };

const partyInclude = {
  messages: { where: { internal: false }, orderBy: { createdAt: 'asc' as const }, select: { id: true, authorRole: true, body: true, createdAt: true } },
  evidence: { orderBy: { createdAt: 'asc' as const }, select: { id: true, uploaderRole: true, originalName: true, mimeType: true, sizeBytes: true, createdAt: true } },
};

@Injectable()
export class DisputesService {
  constructor(private prisma: PrismaService, private jobs: JobsService, private storage: StorageService, private audit: AuditService, private mail: MailService) {}

  // ----------------------------------------------------------------------------- access
  /** Client who owns the job, an engineer who was assigned to it, or an administrator. Nobody else. */
  private async access(user: Viewer, disputeId: string) {
    const d = await this.prisma.dispute.findUnique({ where: { id: disputeId }, include: { job: true } });
    if (!d) throw new NotFoundException('Dispute not found');
    if (user.role === 'CLIENT' && d.job.clientId === user.id) return d;
    if (user.role === 'ENGINEER' && (await this.prisma.jobAssignment.findFirst({ where: { jobId: d.jobId, engineer: { userId: user.id } } }))) return d;
    if (user.role === 'ADMIN' || user.role === 'SUPER_ADMIN') return d;
    throw new NotFoundException('Dispute not found');
  }

  // ----------------------------------------------------------------------------- client
  async open(clientId: string, jobId: string, input: { category: string; description: string }) {
    const job = await this.prisma.serviceRequest.findFirst({ where: { id: jobId, clientId, deletedAt: null } });
    if (!job) throw new NotFoundException('Job not found');
    if (!canTransition(job.status as JobStatus, 'DISPUTED', 'CLIENT')) throw new ConflictException('A dispute cannot be opened for this job at its current stage.');
    if (job.status === 'PAYMENT_COMPLETED') {
      const paidAt = await this.prisma.jobStatusHistory.findFirst({ where: { jobId, toStatus: 'PAYMENT_COMPLETED' }, orderBy: { createdAt: 'desc' } });
      if (paidAt && Date.now() - paidAt.createdAt.getTime() > PAID_WINDOW_DAYS * 86_400_000) throw new ConflictException(`Disputes on paid jobs must be opened within ${PAID_WINDOW_DAYS} days. Please contact support.`);
    }
    if (await this.prisma.dispute.count({ where: { jobId, status: { in: ['OPEN', 'UNDER_REVIEW', 'APPEALED'] } } })) throw new ConflictException('There is already an open dispute on this job.');

    const dispute = await this.prisma.$transaction(async (tx) => {
      const d = await tx.dispute.create({ data: { jobId, openedById: clientId, category: input.category as never, description: input.description, jobStatusAtOpen: job.status as never } });
      await this.jobs.transition(tx, job, 'DISPUTED', { id: clientId, role: 'CLIENT' }, `Dispute opened: ${disputeCategoryLabel(input.category)}`);
      return d;
    });
    await this.audit.log({ actorId: clientId, action: 'dispute.opened', entityType: 'Dispute', entityId: dispute.id, metadata: { jobId, category: input.category } });
    if (env().CONTACT_NOTIFY_EMAIL) await this.mail.send(env().CONTACT_NOTIFY_EMAIL!, `Dispute opened on ${job.reference}`, `${disputeCategoryLabel(input.category)}\n\n${input.description}`);
    const eng = await this.prisma.jobAssignment.findFirst({ where: { jobId, status: 'ACCEPTED' }, include: { engineer: { include: { user: true } } } });
    if (eng) await this.mail.send(eng.engineer.user.email, `A dispute was opened on ${job.reference}`, `A customer raised a concern about a job you worked on. You can respond with your side and evidence:\n${env().WEB_ORIGIN}/dashboard\n\nA-IOT Technologies Limited`);
    return dispute;
  }

  async forJobClient(clientId: string, jobId: string) {
    const job = await this.prisma.serviceRequest.findFirst({ where: { id: jobId, clientId } });
    if (!job) throw new NotFoundException('Job not found');
    return this.prisma.dispute.findMany({ where: { jobId }, orderBy: { createdAt: 'desc' }, select: { id: true, category: true, description: true, status: true, decision: true, decisionNote: true, decidedAt: true, finalDecision: true, appealedAt: true, createdAt: true, ...partyInclude } });
  }

  async appeal(clientId: string, disputeId: string, note: string) {
    const d = await this.access({ id: clientId, role: 'CLIENT' }, disputeId);
    if (d.status !== 'RESOLVED' || d.finalDecision || d.appealedAt) throw new ConflictException('This dispute cannot be appealed.');
    if (!d.decidedAt || Date.now() - d.decidedAt.getTime() > APPEAL_WINDOW_DAYS * 86_400_000) throw new ConflictException(`Appeals must be made within ${APPEAL_WINDOW_DAYS} days of the decision.`);
    await this.prisma.$transaction(async (tx) => {
      const res = await tx.dispute.updateMany({ where: { id: d.id, status: 'RESOLVED', appealedAt: null }, data: { status: 'APPEALED', appealedAt: new Date(), appealNote: note } });
      if (res.count !== 1) throw new ConflictException('This dispute was just updated. Refresh and try again.');
      const job = await tx.serviceRequest.findUniqueOrThrow({ where: { id: d.jobId } });
      try { await this.jobs.transition(tx, job, 'DISPUTED', { id: clientId, role: 'CLIENT' }, 'Dispute appealed'); }
      catch { throw new ConflictException('The job has already moved on (for example a refund is in progress or it was closed), so this decision can no longer be appealed here. Contact support.'); }
    });
    await this.audit.log({ actorId: clientId, action: 'dispute.appealed', entityType: 'Dispute', entityId: d.id });
    return { id: d.id, status: 'APPEALED' };
  }

  // ----------------------------------------------------------------------------- engineer
  async forEngineer(userId: string) {
    const rows = await this.prisma.dispute.findMany({ where: { job: { assignments: { some: { engineer: { userId } } } } }, orderBy: { createdAt: 'desc' }, take: 50, select: { id: true, category: true, description: true, status: true, decision: true, decisionNote: true, createdAt: true, job: { select: { reference: true, title: true } }, ...partyInclude } });
    return rows;   // note: the client's contact details are not part of this payload
  }

  // ----------------------------------------------------------------------------- messages and evidence (all parties)
  async addMessage(user: Viewer, disputeId: string, body: string, internal = false) {
    const d = await this.access(user, disputeId);
    if (d.status === 'CLOSED') throw new ConflictException('This dispute is closed.');
    const isAdmin = user.role === 'ADMIN' || user.role === 'SUPER_ADMIN';
    if (internal && !isAdmin) throw new ForbiddenException();
    const m = await this.prisma.disputeMessage.create({ data: { disputeId, authorId: user.id, authorRole: user.role === 'SUPER_ADMIN' ? 'ADMIN' : user.role, body, internal }, select: { id: true, authorRole: true, body: true, internal: true, createdAt: true } });
    await this.audit.log({ actorId: user.id, action: internal ? 'dispute.internal_note' : 'dispute.message', entityType: 'Dispute', entityId: disputeId });
    return m;
  }

  async addEvidence(user: Viewer, disputeId: string, file: Express.Multer.File | undefined) {
    if (!file) throw new BadRequestException('Choose a file to upload');
    const d = await this.access(user, disputeId);
    if (d.status === 'CLOSED') throw new ConflictException('This dispute is closed.');
    if ((await this.prisma.disputeEvidence.count({ where: { disputeId } })) >= MAX_EVIDENCE) throw new BadRequestException(`A dispute can have up to ${MAX_EVIDENCE} files.`);
    const stored = await this.storage.save(`disputes/${disputeId}`, file, ['document', 'image', 'video']);
    const e = await this.prisma.disputeEvidence.create({ data: { disputeId, uploadedById: user.id, uploaderRole: user.role === 'SUPER_ADMIN' ? 'ADMIN' : user.role, originalName: file.originalname.slice(0, 200), ...stored }, select: { id: true, uploaderRole: true, originalName: true, mimeType: true, sizeBytes: true, createdAt: true } });
    await this.audit.log({ actorId: user.id, action: 'dispute.evidence_added', entityType: 'DisputeEvidence', entityId: e.id, metadata: { disputeId } });
    return e;
  }

  async evidenceStream(user: Viewer, disputeId: string, evidenceId: string) {
    await this.access(user, disputeId);
    const e = await this.prisma.disputeEvidence.findFirst({ where: { id: evidenceId, disputeId } });
    if (!e) throw new NotFoundException('File not found');
    return { att: e, stream: await this.storage.stream(e.storageKey) };
  }

  // ----------------------------------------------------------------------------- admin
  list(q: { status?: string; category?: string; page: number }) {
    const where: Prisma.DisputeWhereInput = { ...(q.status ? { status: q.status as never } : {}), ...(q.category ? { category: q.category as never } : {}) };
    return this.prisma.$transaction([
      this.prisma.dispute.count({ where }),
      this.prisma.dispute.findMany({ where, orderBy: [{ status: 'asc' }, { createdAt: 'desc' }], skip: (q.page - 1) * 30, take: 30, select: { id: true, category: true, status: true, decision: true, createdAt: true, job: { select: { reference: true, title: true, status: true } }, openedBy: { select: { fullName: true } } } }),
    ]);
  }

  async detail(id: string) {
    const d = await this.prisma.dispute.findUnique({
      where: { id },
      include: {
        openedBy: { select: { fullName: true, email: true, phone: true } },
        job: { select: { id: true, reference: true, title: true, status: true, assignments: { where: { status: 'ACCEPTED' }, take: 1, select: { engineer: { select: { id: true, user: { select: { fullName: true } } } } } }, payments: { select: { id: true, purpose: true, status: true, amountMinor: true, receiptNumber: true } }, earning: { select: { grossMinor: true, commissionMinor: true, netMinor: true, status: true } } } },
        messages: { orderBy: { createdAt: 'asc' } }, evidence: { orderBy: { createdAt: 'asc' } }, refunds: { select: { id: true, amountMinor: true, status: true } },
      },
    });
    if (!d) throw new NotFoundException('Dispute not found');
    return d;
  }

  async startReview(adminId: string, id: string) {
    const res = await this.prisma.dispute.updateMany({ where: { id, status: 'OPEN' }, data: { status: 'UNDER_REVIEW' } });
    if (res.count !== 1) throw new ConflictException('Only open disputes can be taken into review.');
    await this.audit.log({ actorId: adminId, action: 'dispute.review_started', entityType: 'Dispute', entityId: id });
    return { id, status: 'UNDER_REVIEW' };
  }

  /**
   * Records the decision and moves the job accordingly. A refund decision only moves the job to "refund pending": the money
   * itself still goes through the normal refund request, a different approver, and provider confirmation.
   */
  async decide(adminId: string, id: string, input: { decision: 'DISMISSED' | 'REWORK' | 'REFUND_FULL' | 'REFUND_PARTIAL'; note: string; refundAmount?: string }, isSuper: boolean) {
    const d = await this.prisma.dispute.findUnique({ where: { id }, include: { job: true } });
    if (!d) throw new NotFoundException('Dispute not found');
    const appeal = d.status === 'APPEALED';
    if (!['UNDER_REVIEW', 'APPEALED'].includes(d.status)) throw new ConflictException('Take the dispute into review before deciding it.');
    if (appeal && !isSuper) throw new ForbiddenException('Appeals are decided by a Super Admin.');
    if (d.job.status !== 'DISPUTED') throw new ConflictException(`The job is "${d.job.status}", not disputed, so it cannot be moved by a decision.`);

    const paid = (await this.prisma.payment.aggregate({ where: { jobId: d.jobId, status: 'SUCCEEDED' }, _sum: { amountMinor: true } }))._sum.amountMinor ?? 0n;
    const refunded = (await this.prisma.refund.aggregate({ where: { jobId: d.jobId, status: { in: ['REQUESTED', 'APPROVED', 'PROCESSING', 'COMPLETED'] } }, _sum: { amountMinor: true } }))._sum.amountMinor ?? 0n;
    let refundMinor: bigint | null = null; let to: JobStatus;
    if (input.decision === 'REFUND_FULL' || input.decision === 'REFUND_PARTIAL') {
      refundMinor = input.decision === 'REFUND_FULL' ? paid - refunded : BigInt(input.refundAmount ?? '0') * 100n;
      if (refundMinor <= 0n || refundMinor > paid - refunded) throw new BadRequestException('The refund must be more than zero and no more than what was paid and not yet refunded.');
      to = 'REFUND_PENDING';
    } else if (input.decision === 'REWORK') {
      if (d.jobStatusAtOpen === 'PAYMENT_COMPLETED') throw new BadRequestException('A job that was already paid in full cannot be sent back for rework. Choose a refund or dismiss the dispute.');
      to = 'IN_PROGRESS';
    } else {
      to = d.jobStatusAtOpen === 'PAYMENT_COMPLETED' ? 'PAYMENT_COMPLETED' : ['AWAITING_CLIENT_CONFIRMATION', 'AWAITING_FINAL_PAYMENT'].includes(d.jobStatusAtOpen) ? 'AWAITING_CLIENT_CONFIRMATION' : 'IN_PROGRESS';
    }
    await this.prisma.$transaction(async (tx) => {
      const res = await tx.dispute.updateMany({ where: { id, status: d.status }, data: { status: appeal ? 'CLOSED' : 'RESOLVED', decision: input.decision, decisionNote: input.note, refundAmountMinor: refundMinor, decidedById: adminId, decidedAt: new Date(), finalDecision: appeal } });
      if (res.count !== 1) throw new ConflictException('This dispute was just updated. Refresh and try again.');
      await this.jobs.transition(tx, d.job, to, { id: adminId, role: 'ADMIN' }, `Dispute decided: ${input.decision.toLowerCase().replace(/_/g, ' ')}`);
    });
    await this.audit.log({ actorId: adminId, action: 'dispute.decided', entityType: 'Dispute', entityId: id, metadata: { decision: input.decision, appeal, refundMinor: refundMinor?.toString() ?? null } });
    const client = await this.prisma.user.findUnique({ where: { id: d.openedById } });
    if (client) await this.mail.send(client.email, `Update on your dispute for ${d.job.reference}`, `Hello ${client.fullName},\n\nA decision has been made on your dispute. See the details here:\n${env().WEB_ORIGIN}/jobs/${d.jobId}\n\nA-IOT Technologies Limited`);
    return { id, status: appeal ? 'CLOSED' : 'RESOLVED', jobStatus: to, refundMinor };
  }
}
