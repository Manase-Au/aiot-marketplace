import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { IssueQuotationInput, VariationInput, computeQuote, kshToMinor, JobStatus } from '@aiot/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { MailService } from '../mail/mail.service';
import { JobsService } from './jobs.service';
import { SettingsService } from './settings.service';
import { env } from '../config/env';

const VARIATION_ALLOWED_STATUSES: JobStatus[] = ['ENGINEER_ARRIVED', 'IN_PROGRESS', 'AWAITING_PARTS'];
const include = { items: { orderBy: { sortOrder: 'asc' as const } }, clarifications: { orderBy: { createdAt: 'asc' as const } } };

@Injectable()
export class QuotationsService {
  constructor(private prisma: PrismaService, private jobs: JobsService, private settings: SettingsService, private audit: AuditService, private mail: MailService) {}

  private totals(input: IssueQuotationInput | VariationInput, depositBps: number) {
    try {
      const items = input.items.map((i) => ({ kind: i.kind, description: i.description, quantity: i.quantity, unitPriceMinor: kshToMinor(i.unitPrice) }));
      const t = computeQuote(items, { discountMinor: input.discount ? kshToMinor(input.discount) : 0n, taxBps: Math.round(input.taxPercent * 100), depositBps });
      return { items, t };
    } catch (e) { throw new BadRequestException((e as Error).message); }
  }

  private itemRows(items: { kind: string; description: string; quantity: number; unitPriceMinor: bigint }[], t: ReturnType<typeof computeQuote>) {
    return items.map((i, n) => ({ kind: i.kind as never, description: i.description, quantity: i.quantity, unitPriceMinor: i.unitPriceMinor, lineTotalMinor: t.lines[n].lineTotalMinor, sortOrder: n }));
  }

  /** Admin issues the initial quotation. The deposit % is snapshotted from settings at this moment. */
  async issueInitial(adminId: string, jobId: string, input: IssueQuotationInput) {
    const job = await this.prisma.serviceRequest.findFirst({ where: { id: jobId, deletedAt: null }, include: { client: true } });
    if (!job) throw new NotFoundException('Job not found');
    if (job.status !== 'AWAITING_QUOTATION') throw new ConflictException('Move the job to "awaiting quotation" before issuing a quote.');

    const depositBps = await this.settings.depositBps();
    const { items, t } = this.totals(input, depositBps);
    if (t.totalMinor < BigInt(await this.settings.minimumJobValueMinor())) throw new BadRequestException('The total is below the minimum job value.');

    const version = (await this.prisma.quotation.count({ where: { jobId, kind: 'INITIAL' } })) + 1;
    const q = await this.prisma.$transaction(async (tx) => {
      const created = await tx.quotation.create({
        data: {
          jobId, number: `${job.reference}-Q${version}`, kind: 'INITIAL', version, subtotalMinor: t.subtotalMinor, discountMinor: t.discountMinor,
          taxBps: Math.round(input.taxPercent * 100), taxMinor: t.taxMinor, roundingMinor: t.roundingMinor, totalMinor: t.totalMinor, depositBps, depositMinor: t.depositMinor, balanceMinor: t.balanceMinor,
          validUntil: new Date(Date.now() + input.validDays * 86_400_000), notes: input.notes, issuedById: adminId,
          items: { create: this.itemRows(items, t) },
        },
        include,
      });
      await this.jobs.transition(tx, job, 'QUOTATION_ISSUED', { id: adminId, role: 'ADMIN' }, `Quotation ${created.number} issued`);
      await this.jobs.transition(tx, job, 'AWAITING_CLIENT_APPROVAL', { id: null, role: 'SYSTEM' });
      return created;
    });
    await this.audit.log({ actorId: adminId, action: 'quotation.issued', entityType: 'Quotation', entityId: q.id, metadata: { number: q.number, totalMinor: q.totalMinor.toString() } });
    await this.mail.send(job.client.email, `Your quotation for ${job.reference}`, `Hello ${job.client.fullName},\n\nYour quotation ${q.number} is ready. Review and respond here:\n${env().WEB_ORIGIN}/jobs/${job.id}\n\nIt is valid until ${q.validUntil.toISOString().slice(0, 10)}.\n\nA-IOT Technologies Limited`);
    return q;
  }

  /** Engineer proposes extra work. The client must accept before it can ever be charged. No deposit applies. */
  async issueVariation(engineerUserId: string, jobId: string, input: VariationInput) {
    const assignment = await this.prisma.jobAssignment.findFirst({ where: { jobId, status: 'ACCEPTED', engineer: { userId: engineerUserId } }, include: { job: { include: { client: true } } } });
    if (!assignment) throw new ForbiddenException('You are not assigned to this job');
    const job = assignment.job;
    if (!VARIATION_ALLOWED_STATUSES.includes(job.status as JobStatus)) throw new ConflictException('Extra work can only be proposed once you have arrived and before the work is completed.');
    if (await this.prisma.quotation.count({ where: { jobId, kind: 'VARIATION', status: 'ISSUED' } })) throw new ConflictException('There is already a variation waiting for the client to respond.');

    const { items, t } = this.totals(input, 0);
    const version = (await this.prisma.quotation.count({ where: { jobId, kind: 'VARIATION' } })) + 1;
    const q = await this.prisma.quotation.create({
      data: {
        jobId, number: `${job.reference}-V${version}`, kind: 'VARIATION', version, subtotalMinor: t.subtotalMinor, discountMinor: t.discountMinor,
        taxBps: Math.round(input.taxPercent * 100), taxMinor: t.taxMinor, roundingMinor: t.roundingMinor, totalMinor: t.totalMinor, depositBps: 0, depositMinor: 0n, balanceMinor: t.totalMinor,
        validUntil: new Date(Date.now() + input.validDays * 86_400_000), notes: input.notes, reason: input.reason, issuedById: engineerUserId,
        items: { create: this.itemRows(items, t) },
      },
      include,
    });
    await this.audit.log({ actorId: engineerUserId, action: 'quotation.variation_issued', entityType: 'Quotation', entityId: q.id, metadata: { number: q.number, totalMinor: q.totalMinor.toString() } });
    await this.mail.send(job.client.email, `Extra work proposed on ${job.reference}`, `Hello ${job.client.fullName},\n\nYour engineer has proposed additional work (${q.number}). It will not be charged unless you approve it:\n${env().WEB_ORIGIN}/jobs/${job.id}\n\nA-IOT Technologies Limited`);
    return q;
  }

  private async clientQuotation(clientId: string, quotationId: string) {
    const q = await this.prisma.quotation.findFirst({ where: { id: quotationId, job: { clientId, deletedAt: null } }, include: { job: true } });
    if (!q) throw new NotFoundException('Quotation not found');
    return q;
  }

  private async assertOpen(q: { id: string; status: string; validUntil: Date }) {
    if (q.status !== 'ISSUED') throw new ConflictException('This quotation has already been answered or has expired.');
    if (q.validUntil < new Date()) {
      await this.prisma.quotation.update({ where: { id: q.id }, data: { status: 'EXPIRED' } });
      throw new ConflictException('This quotation has expired. Ask A-IOT for a new one.');
    }
  }

  async accept(clientId: string, quotationId: string) {
    const q = await this.clientQuotation(clientId, quotationId);
    await this.assertOpen(q);
    await this.prisma.$transaction(async (tx) => {
      // Compare-and-set: only one concurrent accept can win. After this the quotation is locked for good.
      const res = await tx.quotation.updateMany({ where: { id: q.id, status: 'ISSUED' }, data: { status: 'ACCEPTED', respondedAt: new Date() } });
      if (res.count !== 1) throw new ConflictException('This quotation was just answered. Refresh the page.');
      if (q.kind === 'INITIAL') {
        await this.jobs.transition(tx, q.job, 'AWAITING_DEPOSIT', { id: clientId, role: 'CLIENT' }, `Quotation ${q.number} accepted`);
        if (q.depositMinor === 0n) {   // the configured deposit is 0%: no payment is due, so the job moves on
          await this.jobs.transition(tx, q.job, 'DEPOSIT_CONFIRMED', { id: null, role: 'SYSTEM' }, 'No deposit required');
          await this.jobs.transition(tx, q.job, 'AWAITING_ENGINEER_ASSIGNMENT', { id: null, role: 'SYSTEM' });
        }
      }
      else if (!VARIATION_ALLOWED_STATUSES.includes(q.job.status as JobStatus)) throw new ConflictException('This job is no longer in progress.');
    });
    await this.audit.log({ actorId: clientId, action: 'quotation.accepted', entityType: 'Quotation', entityId: q.id, metadata: { number: q.number } });
    return { id: q.id, status: 'ACCEPTED' };
  }

  async reject(clientId: string, quotationId: string, reason: string) {
    const q = await this.clientQuotation(clientId, quotationId);
    await this.assertOpen(q);
    await this.prisma.$transaction(async (tx) => {
      const res = await tx.quotation.updateMany({ where: { id: q.id, status: 'ISSUED' }, data: { status: 'REJECTED', respondedAt: new Date(), decisionNote: reason } });
      if (res.count !== 1) throw new ConflictException('This quotation was just answered. Refresh the page.');
      // A rejected initial quote sends the job back so an admin can issue a revised one.
      if (q.kind === 'INITIAL') await this.jobs.transition(tx, q.job, 'AWAITING_QUOTATION', { id: clientId, role: 'CLIENT' }, `Quotation ${q.number} rejected: ${reason}`);
    });
    await this.audit.log({ actorId: clientId, action: 'quotation.rejected', entityType: 'Quotation', entityId: q.id, metadata: { number: q.number } });
    return { id: q.id, status: 'REJECTED' };
  }

  async clarifyAsClient(clientId: string, quotationId: string, message: string) {
    const q = await this.clientQuotation(clientId, quotationId);
    if (q.status !== 'ISSUED') throw new ConflictException('This quotation is no longer open.');
    return this.prisma.quotationClarification.create({ data: { quotationId, authorId: clientId, authorRole: 'CLIENT', message }, select: { id: true, authorRole: true, message: true, createdAt: true } });
  }

  async replyAsAdmin(adminId: string, quotationId: string, message: string) {
    const q = await this.prisma.quotation.findUnique({ where: { id: quotationId }, include: { job: { include: { client: true } } } });
    if (!q) throw new NotFoundException('Quotation not found');
    const row = await this.prisma.quotationClarification.create({ data: { quotationId, authorId: adminId, authorRole: 'ADMIN', message }, select: { id: true, authorRole: true, message: true, createdAt: true } });
    await this.mail.send(q.job.client.email, `Reply about ${q.number}`, `Hello ${q.job.client.fullName},\n\nA-IOT replied to your question about ${q.number}. View it here:\n${env().WEB_ORIGIN}/jobs/${q.jobId}\n\nA-IOT Technologies Limited`);
    return row;
  }
}
