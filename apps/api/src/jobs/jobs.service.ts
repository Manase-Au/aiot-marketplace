import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CreateJobInput, JobActor, JobStatus, canTransition, isTerminal, jobStatusLabel } from '@aiot/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { MailService } from '../mail/mail.service';
import { StorageService } from '../storage/storage.service';
import { env } from '../config/env';

export interface Actor { id: string | null; role: JobActor }
const MAX_ATTACHMENTS = 12;

export const nairobiYear = () => Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi', year: 'numeric' }).format(new Date()));
export const nairobiToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi' }).format(new Date()); // YYYY-MM-DD

@Injectable()
export class JobsService {
  constructor(private prisma: PrismaService, private audit: AuditService, private mail: MailService, private storage: StorageService) {}

  /**
   * The ONLY way a job's status changes. Validates against the shared state machine and uses a compare-and-set
   * on the current status, so two concurrent actions cannot both succeed from the same starting state.
   */
  async transition(tx: Prisma.TransactionClient, job: { id: string; status: string }, to: JobStatus, actor: Actor, note?: string, extra: Prisma.ServiceRequestUpdateManyMutationInput = {}) {
    const from = job.status as JobStatus;
    if (!canTransition(from, to, actor.role)) {
      throw new ConflictException(`A job that is "${jobStatusLabel(from).toLowerCase()}" cannot be moved to "${jobStatusLabel(to).toLowerCase()}" this way.`);
    }
    const res = await tx.serviceRequest.updateMany({ where: { id: job.id, status: from as never }, data: { status: to as never, ...extra } });
    if (res.count !== 1) throw new ConflictException('This job was just updated by someone else. Refresh and try again.');
    await tx.jobStatusHistory.create({ data: { jobId: job.id, fromStatus: from as never, toStatus: to as never, actorId: actor.id, actorRole: actor.role, note } });
    job.status = to; // keep the caller's copy current for chained transitions
  }

  /** Atomic, gap-free per-year counter: AIOT-2026-000001. */
  private async nextReference(tx: Prisma.TransactionClient): Promise<string> {
    const year = nairobiYear();
    const rows = await tx.$queryRaw<{ lastValue: number }[]>`
      INSERT INTO "JobCounter" ("year", "lastValue") VALUES (${year}, 1)
      ON CONFLICT ("year") DO UPDATE SET "lastValue" = "JobCounter"."lastValue" + 1
      RETURNING "lastValue"`;
    return `AIOT-${year}-${String(rows[0].lastValue).padStart(6, '0')}`;
  }

  async create(clientId: string, input: CreateJobInput) {
    const sub = await this.prisma.serviceSubcategory.findFirst({ where: { id: input.subcategoryId, active: true, category: { active: true } } });
    if (!sub) throw new BadRequestException('That service is not available');
    if (input.preferredDate && input.preferredDate < nairobiToday()) throw new BadRequestException('The preferred date cannot be in the past');

    const job = await this.prisma.$transaction(async (tx) => {
      const reference = await this.nextReference(tx);
      const created = await tx.serviceRequest.create({
        data: {
          reference, clientId, subcategoryId: sub.id, title: input.title, description: input.description,
          equipmentType: input.equipmentType, equipmentBrand: input.equipmentBrand, equipmentModel: input.equipmentModel,
          severity: input.severity, isUrgent: input.isUrgent,
          preferredDate: input.preferredDate ? new Date(`${input.preferredDate}T00:00:00.000Z`) : undefined, preferredTime: input.preferredTime,
          county: input.county, subCounty: input.subCounty, estate: input.estate, buildingName: input.buildingName, physicalAddress: input.physicalAddress,
          latitude: input.latitude, longitude: input.longitude, contactName: input.contactName, contactPhone: input.contactPhone,
          status: 'SUBMITTED',
        },
      });
      await tx.jobStatusHistory.create({ data: { jobId: created.id, fromStatus: null, toStatus: 'SUBMITTED', actorId: clientId, actorRole: 'CLIENT', note: 'Request submitted' } });
      return created;
    });
    await this.audit.log({ actorId: clientId, action: 'job.submitted', entityType: 'ServiceRequest', entityId: job.id, metadata: { reference: job.reference } });
    const client = await this.prisma.user.findUnique({ where: { id: clientId }, select: { email: true, fullName: true } });
    if (client) await this.mail.jobUpdate(client.email, client.fullName, job.reference, job.id, `We received your service request "${job.title}"`, 'Our team will assess it and send you a quotation. We will email you at each step.');
    if (env().CONTACT_NOTIFY_EMAIL) {
      await this.mail.send(env().CONTACT_NOTIFY_EMAIL!, `New service request ${job.reference}`, `${job.title}\n${job.county}, ${job.subCounty}\nSeverity: ${job.severity}${job.isUrgent ? ' (URGENT)' : ''}`);
    }
    return { id: job.id, reference: job.reference, status: job.status };
  }

  list(clientId: string, status: string | undefined, page: number, pageSize: number) {
    const where: Prisma.ServiceRequestWhereInput = { clientId, deletedAt: null, ...(status ? { status: status as never } : {}) };
    return this.prisma.$transaction([
      this.prisma.serviceRequest.count({ where }),
      this.prisma.serviceRequest.findMany({
        where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize,
        select: { id: true, reference: true, title: true, status: true, severity: true, isUrgent: true, county: true, subCounty: true, createdAt: true, subcategory: { select: { name: true, category: { select: { name: true } } } } },
      }),
    ]);
  }

  async clientOwned(clientId: string, id: string) {
    const job = await this.prisma.serviceRequest.findFirst({ where: { id, clientId, deletedAt: null } });
    if (!job) throw new NotFoundException('Job not found');
    return job;
  }

  /** Client view. The engineer's name and profile appear only once they have accepted; no contact details are ever shown. */
  async detailForClient(clientId: string, id: string) {
    await this.clientOwned(clientId, id);
    const job = await this.prisma.serviceRequest.findUniqueOrThrow({
      where: { id },
      include: {
        subcategory: { include: { category: true } },
        history: { orderBy: { createdAt: 'asc' }, select: { fromStatus: true, toStatus: true, actorRole: true, note: true, createdAt: true } },
        attachments: { where: { deletedAt: null }, orderBy: { createdAt: 'asc' }, select: { id: true, originalName: true, mimeType: true, sizeBytes: true, tag: true, createdAt: true } },
        completion: { select: { workSummary: true, diagnosis: true, workPerformed: true, materialsUsed: true, notes: true, completedAt: true } },
        payments: { orderBy: { createdAt: 'desc' }, select: { id: true, purpose: true, status: true, amountMinor: true, receiptNumber: true, createdAt: true } },
        quotations: { orderBy: { issuedAt: 'desc' }, include: { items: { orderBy: { sortOrder: 'asc' } }, clarifications: { orderBy: { createdAt: 'asc' }, select: { id: true, authorRole: true, message: true, createdAt: true } } } },
        assignments: { where: { status: 'ACCEPTED' }, take: 1, include: { engineer: { include: { user: { select: { fullName: true } }, specialisations: { include: { specialisation: true } } } } } },
      },
    });
    const accepted = job.assignments[0];
    const { assignments, subcategory, ...rest } = job;
    void assignments;
    const acceptedQuotes = job.quotations.filter((q) => q.status === 'ACCEPTED');
    const acceptedTotal = acceptedQuotes.reduce((s, q) => s + q.totalMinor, 0n);
    const paid = job.payments.filter((p) => p.status === 'SUCCEEDED').reduce((s, p) => s + p.amountMinor, 0n);
    const initial = acceptedQuotes.find((q) => q.kind === 'INITIAL');
    return {
      ...rest,
      amounts: { acceptedTotalMinor: acceptedTotal, paidMinor: paid, depositDueMinor: job.status === 'AWAITING_DEPOSIT' ? (initial?.depositMinor ?? 0n) : 0n, finalDueMinor: job.status === 'AWAITING_FINAL_PAYMENT' ? acceptedTotal - paid : 0n },
      service: { category: subcategory.category.name, subcategory: subcategory.name },
      canCancel: canTransition(job.status as JobStatus, 'CANCELLED', 'CLIENT'),
      canAddAttachments: !isTerminal(job.status as JobStatus),
      engineer: accepted ? {
        name: accepted.engineer.user.fullName, yearsExperience: accepted.engineer.yearsExperience, county: accepted.engineer.county,
        specialisations: accepted.engineer.specialisations.map((s) => s.specialisation.name), assignedAt: accepted.assignedAt, acceptedAt: accepted.respondedAt,
      } : null,
    };
  }

  async cancelByClient(clientId: string, id: string, reason?: string) {
    const job = await this.clientOwned(clientId, id);
    await this.prisma.$transaction(async (tx) => {
      await this.transition(tx, job, 'CANCELLED', { id: clientId, role: 'CLIENT' }, reason ?? 'Cancelled by client', { cancelReason: reason });
      await tx.quotation.updateMany({ where: { jobId: id, status: 'ISSUED' }, data: { status: 'EXPIRED' } });
    });
    await this.audit.log({ actorId: clientId, action: 'job.cancelled_by_client', entityType: 'ServiceRequest', entityId: id });
    return { id, status: 'CANCELLED' };
  }

  async addAttachment(userId: string, jobId: string, file: Express.Multer.File | undefined, tag: 'CLIENT_UPLOAD' | 'BEFORE' | 'AFTER' | 'OTHER' = 'CLIENT_UPLOAD') {
    if (!file) throw new BadRequestException('Choose a file to upload');
    const job = await this.prisma.serviceRequest.findFirst({ where: { id: jobId, deletedAt: null } });
    if (!job) throw new NotFoundException('Job not found');
    if (isTerminal(job.status as JobStatus)) throw new ConflictException('This job is closed. Files can no longer be added.');
    if ((await this.prisma.jobAttachment.count({ where: { jobId, deletedAt: null } })) >= MAX_ATTACHMENTS) throw new BadRequestException(`A job can have up to ${MAX_ATTACHMENTS} files.`);
    const stored = await this.storage.save(`jobs/${jobId}`, file, ['document', 'image', 'video']);
    const att = await this.prisma.jobAttachment.create({
      data: { jobId, uploadedById: userId, originalName: file.originalname.slice(0, 200), tag, ...stored },
      select: { id: true, originalName: true, mimeType: true, sizeBytes: true, tag: true, createdAt: true },
    });
    await this.audit.log({ actorId: userId, action: 'job.attachment_added', entityType: 'JobAttachment', entityId: att.id, metadata: { jobId } });
    return att;
  }

  async attachmentStream(jobId: string, attachmentId: string) {
    const att = await this.prisma.jobAttachment.findFirst({ where: { id: attachmentId, jobId, deletedAt: null } });
    if (!att) throw new NotFoundException('File not found');
    return { att, stream: await this.storage.stream(att.storageKey) };
  }

  /** Who may open a job's attachments: the owning client, admins, or the engineer whose assignment is ACCEPTED. */
  async assertCanViewAttachments(user: { id: string; role: string }, jobId: string) {
    if (user.role === 'ADMIN' || user.role === 'SUPER_ADMIN') return;
    if (user.role === 'CLIENT') { await this.clientOwned(user.id, jobId); return; }
    if (user.role === 'ENGINEER') {
      const ok = await this.prisma.jobAssignment.findFirst({ where: { jobId, status: 'ACCEPTED', engineer: { userId: user.id } } });
      if (ok) return;
    }
    throw new ForbiddenException('You do not have access to this file');
  }
}
