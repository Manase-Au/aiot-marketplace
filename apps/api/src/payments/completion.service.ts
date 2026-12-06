import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { CompletionReportInput, JobStatus } from '@aiot/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { MailService } from '../mail/mail.service';
import { JobsService } from '../jobs/jobs.service';
import { PaymentsService } from './payments.service';
import { EarningsService } from './earnings.service';
import { env } from '../config/env';

const WORK_STATUSES: JobStatus[] = ['ENGINEER_ARRIVED', 'IN_PROGRESS', 'AWAITING_PARTS'];

@Injectable()
export class CompletionService {
  constructor(private prisma: PrismaService, private jobs: JobsService, private payments: PaymentsService, private earnings: EarningsService, private audit: AuditService, private mail: MailService) {}

  private async myAssignment(userId: string, jobId: string) {
    const a = await this.prisma.jobAssignment.findFirst({ where: { jobId, status: 'ACCEPTED', engineer: { userId } }, include: { job: { include: { client: true } } } });
    if (!a) throw new ForbiddenException('You are not assigned to this job');
    return a;
  }

  /** Before / after photos are uploaded by the engineer against the job, tagged so the report can require them. */
  async addPhoto(userId: string, jobId: string, file: Express.Multer.File | undefined, tag: 'BEFORE' | 'AFTER' | 'OTHER') {
    const a = await this.myAssignment(userId, jobId);
    if (!WORK_STATUSES.includes(a.job.status as JobStatus)) throw new ConflictException('Photos can be added once you have arrived and before the work is completed.');
    return this.jobs.addAttachment(userId, jobId, file, tag);
  }

  async submit(userId: string, jobId: string, input: CompletionReportInput) {
    const a = await this.myAssignment(userId, jobId);
    if (a.job.status !== 'IN_PROGRESS') throw new ConflictException('Start the work before submitting a completion report.');
    if (await this.prisma.quotation.count({ where: { jobId, kind: 'VARIATION', status: 'ISSUED' } })) throw new ConflictException('There is an extra-work quotation still waiting for the client. Wait for their answer first.');
    const photos = await this.prisma.jobAttachment.groupBy({ by: ['tag'], where: { jobId, deletedAt: null, tag: { in: ['BEFORE', 'AFTER'] } }, _count: true });
    if (!photos.some((p) => p.tag === 'BEFORE') || !photos.some((p) => p.tag === 'AFTER')) throw new BadRequestException('Add at least one "before" and one "after" photo.');

    await this.prisma.$transaction(async (tx) => {
      await tx.completionReport.upsert({ where: { jobId }, create: { jobId, engineerId: a.engineerId, ...input, completedAt: new Date() }, update: { ...input, completedAt: new Date() } });   // upsert: a reworked job gets a fresh report
      await this.jobs.transition(tx, a.job, 'WORK_COMPLETED', { id: userId, role: 'ENGINEER' }, 'Completion report submitted');
      await this.jobs.transition(tx, a.job, 'AWAITING_CLIENT_CONFIRMATION', { id: null, role: 'SYSTEM' });
    });
    await this.audit.log({ actorId: userId, action: 'job.completion_submitted', entityType: 'ServiceRequest', entityId: jobId });
    await this.mail.send(a.job.client.email, `Work completed on ${a.job.reference}`, `Hello ${a.job.client.fullName},\n\nYour engineer reports the work is complete. Please review the report and confirm, or tell us if something is not right:\n${env().WEB_ORIGIN}/jobs/${jobId}\n\nA-IOT Technologies Limited`);
    return { jobId, status: 'AWAITING_CLIENT_CONFIRMATION' };
  }

  /** The client confirms the work. If nothing is owed (fully prepaid) the job settles immediately; otherwise the final payment opens. */
  async confirm(clientId: string, jobId: string) {
    const job = await this.prisma.serviceRequest.findFirst({ where: { id: jobId, clientId, deletedAt: null } });
    if (!job) throw new NotFoundException('Job not found');
    await this.prisma.$transaction(async (tx) => {
      await this.jobs.transition(tx, job, 'AWAITING_FINAL_PAYMENT', { id: clientId, role: 'CLIENT' }, 'Client confirmed the work is complete');
      const a = await this.payments.amounts(jobId, tx);
      if (a.outstanding <= 0n) {
        await this.jobs.transition(tx, job, 'PAYMENT_COMPLETED', { id: null, role: 'SYSTEM' }, 'Nothing further to pay');
        await this.earnings.recognise(tx, job);
      }
    });
    await this.audit.log({ actorId: clientId, action: 'job.completion_confirmed', entityType: 'ServiceRequest', entityId: jobId });
    return { id: jobId, status: job.status };
  }
}
