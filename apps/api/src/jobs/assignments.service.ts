import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CATEGORY_SPECIALISATIONS, JobStatus, isTerminal } from '@aiot/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { MailService } from '../mail/mail.service';
import { JobsService } from './jobs.service';
import { SettingsService } from './settings.service';
import { env } from '../config/env';

const CLOSED_FOR_WORKLOAD: JobStatus[] = ['CLOSED', 'CANCELLED', 'REFUNDED', 'PAYMENT_COMPLETED'];
const PROGRESS_STATUSES = ['EN_ROUTE', 'ENGINEER_ARRIVED', 'IN_PROGRESS', 'AWAITING_PARTS'] as const;

export interface Candidate {
  engineerId: string; fullName: string; county: string; subCounty: string; yearsExperience: number;
  score: number; reasons: string[]; activeJobs: number; previouslyDeclined: boolean;
}

@Injectable()
export class AssignmentsService {
  constructor(private prisma: PrismaService, private jobs: JobsService, private settings: SettingsService, private audit: AuditService, private mail: MailService) {}

  // --------------------------------------------------------------------------- timeouts
  /** Lazily expires PENDING assignments past their deadline and returns the job to the queue. Safe to call often. */
  async expireOverdue(jobId?: string) {
    const overdue = await this.prisma.jobAssignment.findMany({ where: { status: 'PENDING', respondBy: { lt: new Date() }, ...(jobId ? { jobId } : {}) }, include: { job: true } });
    for (const a of overdue) {
      await this.prisma.$transaction(async (tx) => {
        const res = await tx.jobAssignment.updateMany({ where: { id: a.id, status: 'PENDING' }, data: { status: 'EXPIRED', respondedAt: new Date() } });
        if (res.count !== 1) return;
        const job = await tx.serviceRequest.findUniqueOrThrow({ where: { id: a.jobId } });
        if (job.status === 'AWAITING_ENGINEER_ACCEPTANCE') await this.jobs.transition(tx, job, 'AWAITING_ENGINEER_ASSIGNMENT', { id: null, role: 'SYSTEM' }, 'Engineer did not respond in time');
      });
      await this.audit.log({ action: 'assignment.expired', entityType: 'JobAssignment', entityId: a.id, metadata: { jobId: a.jobId } });
    }
  }

  // --------------------------------------------------------------------------- admin
  /** Explainable ranking. Every point of the score has a plain-language reason an administrator can read. */
  async candidates(jobId: string): Promise<Candidate[]> {
    const job = await this.prisma.serviceRequest.findFirst({ where: { id: jobId, deletedAt: null }, include: { subcategory: { include: { category: true } } } });
    if (!job) throw new NotFoundException('Job not found');
    const wanted = new Set([...(CATEGORY_SPECIALISATIONS[job.subcategory.category.slug] ?? []), 'other']);

    const engineers = await this.prisma.engineerProfile.findMany({
      where: { status: 'VERIFIED', deletedAt: null, user: { status: 'ACTIVE', deletedAt: null }, specialisations: { some: { specialisation: { slug: { in: [...wanted] } } } } },
      include: { user: { select: { fullName: true } }, specialisations: { include: { specialisation: true } } },
    });
    const ids = engineers.map((e) => e.id);
    const ratings = await this.prisma.review.groupBy({ by: ['engineerId'], where: { engineerId: { in: engineers.map((e) => e.id) }, status: 'VISIBLE' }, _avg: { overall: true }, _count: true });
    const ratingBy = new Map(ratings.map((r) => [r.engineerId, { avg: r._avg.overall ?? 0, n: r._count }]));
    const [load, declined] = await Promise.all([
      this.prisma.jobAssignment.groupBy({ by: ['engineerId'], where: { engineerId: { in: ids }, status: { in: ['PENDING', 'ACCEPTED'] }, job: { status: { notIn: CLOSED_FOR_WORKLOAD as never[] } } }, _count: true }),
      this.prisma.jobAssignment.findMany({ where: { jobId, engineerId: { in: ids }, status: { in: ['REJECTED', 'EXPIRED'] } }, select: { engineerId: true } }),
    ]);
    const loadBy = new Map(load.map((l) => [l.engineerId, l._count]));
    const declinedSet = new Set(declined.map((d) => d.engineerId));
    const norm = (s: string) => s.trim().toLowerCase();

    return engineers.map((e) => {
      const reasons: string[] = []; let score = 0;
      const matched = e.specialisations.filter((s) => wanted.has(s.specialisation.slug)).map((s) => s.specialisation.name);
      const specPts = Math.min(matched.length, 3) * 10; score += specPts; reasons.push(`+${specPts}: specialises in ${matched.join(', ')}`);
      if (e.county === job.county) { score += 40; reasons.push(`+40: works in ${job.county}`); } else reasons.push(`+0: based in ${e.county}, not ${job.county}`);
      const near = norm(e.subCounty) === norm(job.subCounty) || e.preferredLocations.some((p) => [norm(job.estate), norm(job.subCounty)].includes(norm(p)));
      if (near) { score += 15; reasons.push(`+15: prefers or lives in ${job.subCounty}/${job.estate}`); }
      const active = loadBy.get(e.id) ?? 0;
      if (active) { score -= active * 5; reasons.push(`-${active * 5}: ${active} active job${active === 1 ? '' : 's'}`); } else reasons.push('+0: no active jobs');
      const rt = ratingBy.get(e.id);
      if (rt && rt.n >= 3) { const pts = Math.round((rt.avg - 3) * 5); score += pts; reasons.push(`${pts >= 0 ? '+' : ''}${pts}: rated ${rt.avg.toFixed(1)}/5 from ${rt.n} reviews`); } else reasons.push('+0: not enough reviews to rate yet');
      const exp = Math.min(e.yearsExperience, 10); score += exp; reasons.push(`+${exp}: ${e.yearsExperience} years of experience`);
      return { engineerId: e.id, fullName: e.user.fullName, county: e.county, subCounty: e.subCounty, yearsExperience: e.yearsExperience, score, reasons, activeJobs: active, previouslyDeclined: declinedSet.has(e.id) };
    }).sort((a, b) => b.score - a.score);
  }

  async assign(adminId: string, jobId: string, engineerId: string) {
    await this.expireOverdue(jobId);
    const job = await this.prisma.serviceRequest.findFirst({ where: { id: jobId, deletedAt: null }, include: { client: true } });
    if (!job) throw new NotFoundException('Job not found');
    if (job.status !== 'AWAITING_ENGINEER_ASSIGNMENT') throw new ConflictException('Engineers can only be assigned after the deposit has been confirmed.');

    // Verified + active only. Unverified, rejected, suspended or deactivated engineers can never receive a job.
    const engineer = await this.prisma.engineerProfile.findFirst({ where: { id: engineerId, status: 'VERIFIED', deletedAt: null, user: { status: 'ACTIVE', deletedAt: null } }, include: { user: true } });
    if (!engineer) throw new BadRequestException('That engineer is not verified and active, so they cannot receive jobs.');

    const snapshot = (await this.candidates(jobId)).find((c) => c.engineerId === engineerId);
    const hours = await this.settings.assignmentResponseHours();
    const assignment = await this.prisma.$transaction(async (tx) => {
      if (await tx.jobAssignment.count({ where: { jobId, status: { in: ['PENDING', 'ACCEPTED'] } } })) throw new ConflictException('This job already has a live assignment.');
      const a = await tx.jobAssignment.create({
        data: { jobId, engineerId, assignedById: adminId, respondBy: new Date(Date.now() + hours * 3_600_000), matchSnapshot: (snapshot ?? null) as unknown as Prisma.InputJsonValue },
      });
      await this.jobs.transition(tx, job, 'ENGINEER_ASSIGNED', { id: adminId, role: 'ADMIN' }, `Assigned to ${engineer.user.fullName}`);
      await this.jobs.transition(tx, job, 'AWAITING_ENGINEER_ACCEPTANCE', { id: null, role: 'SYSTEM' });
      return a;
    });
    await this.audit.log({ actorId: adminId, action: 'assignment.created', entityType: 'JobAssignment', entityId: assignment.id, metadata: { jobId, engineerId } });
    await this.mail.send(engineer.user.email, `New job offer ${job.reference}`, `Hello ${engineer.user.fullName},\n\nYou have a new job offer in ${job.county}. Please accept or decline before ${assignment.respondBy.toISOString()}:\n${env().WEB_ORIGIN}/dashboard\n\nA-IOT Technologies Limited`);
    return assignment;
  }

  async cancelAssignment(adminId: string, jobId: string, assignmentId: string, reason: string) {
    const a = await this.prisma.jobAssignment.findFirst({ where: { id: assignmentId, jobId, status: { in: ['PENDING', 'ACCEPTED'] } }, include: { job: true, engineer: { include: { user: true } } } });
    if (!a) throw new NotFoundException('No live assignment found');
    await this.prisma.$transaction(async (tx) => {
      await tx.jobAssignment.update({ where: { id: a.id }, data: { status: 'CANCELLED', cancelledAt: new Date(), rejectionReason: reason } });
      await this.jobs.transition(tx, a.job, 'AWAITING_ENGINEER_ASSIGNMENT', { id: adminId, role: 'ADMIN' }, `Assignment cancelled: ${reason}`);
    });
    await this.audit.log({ actorId: adminId, action: 'assignment.cancelled', entityType: 'JobAssignment', entityId: a.id, metadata: { jobId, reason } });
    await this.mail.send(a.engineer.user.email, `Job ${a.job.reference} cancelled for you`, `Hello ${a.engineer.user.fullName},\n\nThe assignment for ${a.job.reference} was withdrawn.\nReason: ${reason}\n\nA-IOT Technologies Limited`);
    return { id: a.id, status: 'CANCELLED' };
  }

  /** When an engineer is suspended or deactivated, their un-answered offers go back to the queue. Accepted jobs are left for an admin to reassign deliberately. */
  async releasePendingFor(engineerId: string, adminId: string): Promise<{ released: number; activeJobs: number }> {
    const pending = await this.prisma.jobAssignment.findMany({ where: { engineerId, status: 'PENDING' }, include: { job: true } });
    for (const a of pending) {
      await this.prisma.$transaction(async (tx) => {
        const res = await tx.jobAssignment.updateMany({ where: { id: a.id, status: 'PENDING' }, data: { status: 'CANCELLED', cancelledAt: new Date(), rejectionReason: 'Engineer account no longer active' } });
        if (res.count === 1 && a.job.status === 'AWAITING_ENGINEER_ACCEPTANCE') await this.jobs.transition(tx, a.job, 'AWAITING_ENGINEER_ASSIGNMENT', { id: adminId, role: 'ADMIN' }, 'Engineer account no longer active');
      });
    }
    const activeJobs = await this.prisma.jobAssignment.count({ where: { engineerId, status: 'ACCEPTED', job: { status: { notIn: CLOSED_FOR_WORKLOAD as never[] } } } });
    return { released: pending.length, activeJobs };
  }

  // --------------------------------------------------------------------------- engineer
  private async myProfile(userId: string) {
    const p = await this.prisma.engineerProfile.findFirst({ where: { userId, deletedAt: null }, select: { id: true, status: true } });
    if (!p) throw new ForbiddenException('No engineer profile on this account');
    return p;
  }

  /** Confidential customer details are released only while the engineer's assignment is ACCEPTED and the job is live. */
  private shape(a: Prisma.JobAssignmentGetPayload<{ include: { job: { include: { subcategory: { include: { category: true } }; attachments: true } } } }>) {
    const j = a.job;
    const revealed = a.status === 'ACCEPTED' && !isTerminal(j.status as JobStatus);
    return {
      assignmentId: a.id, assignmentStatus: a.status, respondBy: a.respondBy, assignedAt: a.assignedAt,
      job: {
        id: j.id, reference: j.reference, title: j.title, description: j.description, status: j.status, severity: j.severity, isUrgent: j.isUrgent,
        equipmentType: j.equipmentType, equipmentBrand: j.equipmentBrand, equipmentModel: j.equipmentModel,
        preferredDate: j.preferredDate, preferredTime: j.preferredTime,
        service: `${j.subcategory.category.name}: ${j.subcategory.name}`,
        county: j.county, subCounty: j.subCounty, estate: j.estate,
        ...(revealed ? { buildingName: j.buildingName, physicalAddress: j.physicalAddress, latitude: j.latitude, longitude: j.longitude, contactName: j.contactName, contactPhone: j.contactPhone, attachments: j.attachments.filter((x) => !x.deletedAt).map((x) => ({ id: x.id, originalName: x.originalName, mimeType: x.mimeType, sizeBytes: x.sizeBytes })) } : {}),
      },
      detailsReleased: revealed,
    };
  }

  async listMine(userId: string, scope: 'pending' | 'active' | 'history') {
    await this.expireOverdue();
    const me = await this.myProfile(userId);
    const live = { notIn: CLOSED_FOR_WORKLOAD as never[] };
    const where: Prisma.JobAssignmentWhereInput = { engineerId: me.id, ...(scope === 'pending' ? { status: 'PENDING' } : scope === 'active' ? { status: 'ACCEPTED', job: { status: live } } : { OR: [{ status: { in: ['REJECTED', 'EXPIRED', 'CANCELLED'] } }, { status: 'ACCEPTED', job: { status: { in: CLOSED_FOR_WORKLOAD as never[] } } }] }) };
    const rows = await this.prisma.jobAssignment.findMany({ where, orderBy: { assignedAt: 'desc' }, take: 100, include: { job: { include: { subcategory: { include: { category: true } }, attachments: true } } } });
    return rows.map((r) => this.shape(r));
  }

  async accept(userId: string, assignmentId: string) {
    const me = await this.myProfile(userId);
    if (me.status !== 'VERIFIED') throw new ForbiddenException('Only verified engineers can accept jobs.');
    const a = await this.prisma.jobAssignment.findFirst({ where: { id: assignmentId, engineerId: me.id }, include: { job: { include: { client: true } } } });
    if (!a) throw new NotFoundException('Assignment not found');
    if (a.status !== 'PENDING') throw new ConflictException('This offer is no longer open.');
    if (a.respondBy < new Date()) { await this.expireOverdue(a.jobId); throw new ConflictException('The response time for this offer has passed.'); }
    await this.prisma.$transaction(async (tx) => {
      const res = await tx.jobAssignment.updateMany({ where: { id: a.id, status: 'PENDING' }, data: { status: 'ACCEPTED', respondedAt: new Date() } });
      if (res.count !== 1) throw new ConflictException('This offer is no longer open.');
      await this.jobs.transition(tx, a.job, 'ACCEPTED', { id: userId, role: 'ENGINEER' }, 'Engineer accepted the job');
    });
    await this.audit.log({ actorId: userId, action: 'assignment.accepted', entityType: 'JobAssignment', entityId: a.id });
    await this.mail.send(a.job.client.email, `An engineer accepted ${a.job.reference}`, `Hello ${a.job.client.fullName},\n\nA verified engineer has accepted your job. Follow progress here:\n${env().WEB_ORIGIN}/jobs/${a.jobId}\n\nA-IOT Technologies Limited`);
    return { id: a.id, status: 'ACCEPTED' };
  }

  async reject(userId: string, assignmentId: string, reason: string) {
    const me = await this.myProfile(userId);
    const a = await this.prisma.jobAssignment.findFirst({ where: { id: assignmentId, engineerId: me.id }, include: { job: true } });
    if (!a) throw new NotFoundException('Assignment not found');
    if (a.status !== 'PENDING') throw new ConflictException('This offer is no longer open.');
    await this.prisma.$transaction(async (tx) => {
      const res = await tx.jobAssignment.updateMany({ where: { id: a.id, status: 'PENDING' }, data: { status: 'REJECTED', respondedAt: new Date(), rejectionReason: reason } });
      if (res.count !== 1) throw new ConflictException('This offer is no longer open.');
      await this.jobs.transition(tx, a.job, 'AWAITING_ENGINEER_ASSIGNMENT', { id: userId, role: 'ENGINEER' }, `Engineer declined: ${reason}`);
    });
    await this.audit.log({ actorId: userId, action: 'assignment.rejected', entityType: 'JobAssignment', entityId: a.id, metadata: { reason } });
    if (env().CONTACT_NOTIFY_EMAIL) await this.mail.send(env().CONTACT_NOTIFY_EMAIL!, `Assignment declined for ${a.job.reference}`, `Reason: ${reason}\nThe job is back in the assignment queue.`);
    return { id: a.id, status: 'REJECTED' };
  }

  async progress(userId: string, assignmentId: string, to: (typeof PROGRESS_STATUSES)[number]) {
    const me = await this.myProfile(userId);
    if (me.status !== 'VERIFIED') throw new ForbiddenException('Only verified engineers can work on jobs.');
    const a = await this.prisma.jobAssignment.findFirst({ where: { id: assignmentId, engineerId: me.id, status: 'ACCEPTED' }, include: { job: true } });
    if (!a) throw new NotFoundException('Assignment not found');
    await this.prisma.$transaction((tx) => this.jobs.transition(tx, a.job, to, { id: userId, role: 'ENGINEER' }));
    await this.audit.log({ actorId: userId, action: 'job.progress', entityType: 'ServiceRequest', entityId: a.jobId, metadata: { to } });
    return { jobId: a.jobId, status: to };
  }
}
