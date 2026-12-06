import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash } from 'crypto';
import { RefundCreateInput, formatKsh, proportionalRefundSplit, refundCompleted, settledRefund } from '@aiot/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { MailService } from '../mail/mail.service';
import { LedgerService } from './ledger.service';
import { JobsService } from '../jobs/jobs.service';
import { PAYMENT_PROVIDER, PaymentProvider } from './provider';

const OPEN: string[] = ['REQUESTED', 'APPROVED', 'PROCESSING', 'COMPLETED'];

/**
 * Refunds are never automatic. A job must first be put into REFUND_PENDING by an administrator; a refund is then requested
 * (refunds.manage), approved by a DIFFERENT person (refunds.approve), sent to the provider, and only marked COMPLETED when
 * the provider reports success (or an approver confirms it manually against the provider statement).
 */
@Injectable()
export class RefundsService {
  constructor(private prisma: PrismaService, @Inject(PAYMENT_PROVIDER) private provider: PaymentProvider, private ledger: LedgerService, private jobs: JobsService, private audit: AuditService, private mail: MailService) {}

  /** Emails the customer about their refund. Never lets an email problem interrupt the refund itself. */
  private async notifyClient(refundId: string, headline: (amount: string) => string, detail: (r: { providerReference: string | null; decisionNote: string | null }) => string | undefined) {
    try {
      const r = await this.prisma.refund.findUnique({ where: { id: refundId }, include: { job: { select: { id: true, reference: true, client: { select: { email: true, fullName: true } } } } } });
      if (!r) return;
      await this.mail.jobUpdate(r.job.client.email, r.job.client.fullName, r.job.reference, r.job.id, headline(formatKsh(r.amountMinor)), detail(r));
    } catch { /* the mail service logs delivery problems; a refund must not fail because of an email */ }
  }

  list() {
    return this.prisma.refund.findMany({ orderBy: { createdAt: 'desc' }, take: 100, include: { job: { select: { reference: true, title: true, status: true } }, payment: { select: { receiptNumber: true, purpose: true, amountMinor: true } } } });
  }

  async create(adminId: string, input: RefundCreateInput) {
    const amount = BigInt(input.amount) * 100n;
    const payment = await this.prisma.payment.findFirst({ where: { id: input.paymentId, jobId: input.jobId, status: 'SUCCEEDED' }, include: { job: true } });
    if (!payment) throw new NotFoundException('No confirmed payment found for that job');
    if (payment.job.status !== 'REFUND_PENDING') throw new ConflictException('Move the job to "refund pending" first.');
    const earning = await this.prisma.engineerEarning.findUnique({ where: { jobId: input.jobId } });
    if (earning && earning.status !== 'PENDING_PAYOUT') throw new ConflictException('The engineer has already been paid (or a payout is in progress) for this job, so the refund cannot come out of their balance automatically. Cancel the payout first, or arrange recovery with the engineer outside the platform.');
    if (input.disputeId) {
      const d = await this.prisma.dispute.findFirst({ where: { id: input.disputeId, jobId: input.jobId, decision: { in: ['REFUND_FULL', 'REFUND_PARTIAL'] } } });
      if (!d) throw new BadRequestException('That dispute has no refund decision for this job.');
      if (d.refundAmountMinor !== null && amount > d.refundAmountMinor) throw new BadRequestException('The refund cannot exceed the amount decided in the dispute.');
    }
    const taken = await this.prisma.refund.aggregate({ where: { paymentId: payment.id, status: { in: OPEN as never[] } }, _sum: { amountMinor: true } });
    if (amount <= 0n || amount + (taken._sum.amountMinor ?? 0n) > payment.amountMinor) throw new BadRequestException('The refund cannot exceed the amount paid (including refunds already requested).');
    const refund = await this.prisma.refund.create({ data: { jobId: input.jobId, paymentId: payment.id, disputeId: input.disputeId, amountMinor: amount, reason: input.reason, requestedById: adminId } });
    await this.audit.log({ actorId: adminId, action: 'refund.requested', entityType: 'Refund', entityId: refund.id, metadata: { amountMinor: amount.toString(), jobId: input.jobId } });
    return refund;
  }

  async approve(approverId: string, id: string, note?: string) {
    const r = await this.prisma.refund.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Refund not found');
    if (r.requestedById === approverId) throw new ForbiddenException('A refund must be approved by someone other than the person who requested it.');
    const res = await this.prisma.refund.updateMany({ where: { id, status: 'REQUESTED' }, data: { status: 'APPROVED', decidedById: approverId, decisionNote: note } });
    if (res.count !== 1) throw new ConflictException('This refund has already been decided.');
    await this.audit.log({ actorId: approverId, action: 'refund.approved', entityType: 'Refund', entityId: id });
    await this.notifyClient(id, (amount) => `Your refund of ${amount} was approved`, () => 'We are sending it to the M-Pesa number you paid from, and we will email you again once it has been sent.');
    return this.process(id).catch(() => this.prisma.refund.findUniqueOrThrow({ where: { id } }));   // if the provider is down it stays APPROVED and can be retried
  }

  async reject(approverId: string, id: string, note?: string) {
    const res = await this.prisma.refund.updateMany({ where: { id, status: 'REQUESTED' }, data: { status: 'REJECTED', decidedById: approverId, decisionNote: note } });
    if (res.count !== 1) throw new ConflictException('This refund has already been decided.');
    await this.audit.log({ actorId: approverId, action: 'refund.rejected', entityType: 'Refund', entityId: id, metadata: { note: note ?? null } });
    await this.notifyClient(id, () => 'Your refund request was not approved', (r) => (r.decisionNote ? `Reason: ${r.decisionNote}` : 'Please contact us if you would like to talk it through.'));
    return { id, status: 'REJECTED' };
  }

  /** Sends an APPROVED refund to the provider. Completion is reported later by the provider's result callback. */
  async process(id: string) {
    const r = await this.prisma.refund.findUnique({ where: { id }, include: { payment: true } });
    if (!r) throw new NotFoundException('Refund not found');
    if (r.status !== 'APPROVED') throw new ConflictException('Only approved refunds can be sent to the provider.');
    if (!r.payment.receiptNumber) throw new ConflictException('The original M-Pesa receipt number is not known yet, so the refund cannot be reversed automatically. Reconcile the payment or confirm the refund manually.');
    const ack = await this.provider.refund({ refundId: r.id, receiptNumber: r.payment.receiptNumber, amountMinor: r.amountMinor, remarks: 'A-IOT refund' });
    const res = await this.prisma.refund.updateMany({ where: { id, status: 'APPROVED' }, data: { status: 'PROCESSING', providerOriginator: ack.originatorConversationId } });
    if (res.count !== 1) throw new ConflictException('This refund is already being processed.');
    await this.audit.log({ action: 'refund.sent_to_provider', entityType: 'Refund', entityId: id });
    return this.prisma.refund.findUniqueOrThrow({ where: { id } });
  }

  /** Provider result callback (Transaction Reversal). */
  async handleResult(body: any): Promise<string> {
    const dedupeKey = createHash('sha256').update(`REVERSAL:${JSON.stringify(body)}`).digest('hex');
    try { await this.prisma.paymentCallback.create({ data: { kind: 'REVERSAL_RESULT', dedupeKey, raw: body ?? {} } }); }
    catch (e) { if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return 'DUPLICATE'; throw e; }
    const result = body?.Result;
    const refund = result?.OriginatorConversationID ? await this.prisma.refund.findUnique({ where: { providerOriginator: String(result.OriginatorConversationID) } }) : null;
    if (!refund) return 'UNKNOWN_REFUND';
    if (refund.status !== 'PROCESSING') return 'ALREADY_FINAL';
    if (String(result.ResultCode) === '0') return this.complete(refund.id, result.TransactionID ? String(result.TransactionID) : 'unknown', null);
    await this.prisma.refund.updateMany({ where: { id: refund.id, status: 'PROCESSING' }, data: { status: 'FAILED', failureReason: String(result.ResultDesc ?? 'Reversal failed').slice(0, 300) } });
    await this.audit.log({ action: 'refund.failed', entityType: 'Refund', entityId: refund.id });
    return 'FAILED';
  }

  /** An approver confirms a PROCESSING refund against the provider statement (used when the result callback never arrives). */
  async manualConfirm(approverId: string, id: string, providerReference: string, note: string) {
    const r = await this.prisma.refund.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Refund not found');
    if (r.status !== 'PROCESSING') throw new ConflictException('Only refunds that were sent to the provider can be confirmed.');
    const outcome = await this.complete(id, providerReference, approverId);
    await this.audit.log({ actorId: approverId, action: 'refund.manually_confirmed', entityType: 'Refund', entityId: id, metadata: { providerReference, note } });
    return { id, outcome };
  }

  private async complete(id: string, providerReference: string, actorId: string | null): Promise<string> {
    const outcome = await this.completeInTransaction(id, providerReference, actorId);
    if (outcome === 'COMPLETED') await this.notifyClient(id, (amount) => `Your refund of ${amount} has been sent`, (r) => (r.providerReference ? `M-Pesa reference: ${r.providerReference}` : undefined));
    return outcome;
  }

  private async completeInTransaction(id: string, providerReference: string, actorId: string | null): Promise<string> {
    return this.prisma.$transaction(async (tx) => {
      const res = await tx.refund.updateMany({ where: { id, status: 'PROCESSING' }, data: { status: 'COMPLETED', providerReference, completedAt: new Date() } });
      if (res.count !== 1) return 'ALREADY_FINAL';
      const r = await tx.refund.findUniqueOrThrow({ where: { id } });
      const earning = await tx.engineerEarning.findUnique({ where: { jobId: r.jobId } });
      if (!earning) {
        await this.ledger.post(tx, { type: 'REFUND', lines: refundCompleted(r.amountMinor), jobId: r.jobId, paymentId: r.paymentId, refundId: r.id, memo: r.reason.slice(0, 120) });
      } else {
        // Already settled: the refund comes out of A-IOT's commission and the engineer's unpaid balance, in the original proportions.
        if (earning.status !== 'PENDING_PAYOUT') throw new ConflictException('The engineer was paid out while this refund was in flight. Confirm manually and reconcile.');
        const { commissionPart, engineerPart } = proportionalRefundSplit(r.amountMinor, earning.grossMinor, earning.commissionMinor);
        if (engineerPart > earning.netMinor) throw new ConflictException('The engineer balance for this job is smaller than the refund.');
        await this.ledger.post(tx, { type: 'SETTLED_REFUND', lines: settledRefund(r.amountMinor, commissionPart, engineerPart), jobId: r.jobId, paymentId: r.paymentId, refundId: r.id, engineerId: earning.engineerId, memo: r.reason.slice(0, 120) });
        await tx.engineerEarning.update({ where: { id: earning.id }, data: { grossMinor: earning.grossMinor - r.amountMinor, commissionMinor: earning.commissionMinor - commissionPart, netMinor: earning.netMinor - engineerPart } });
      }
      // Everything paid has now been returned: the job is REFUNDED.
      const paid = await tx.payment.aggregate({ where: { jobId: r.jobId, status: 'SUCCEEDED' }, _sum: { amountMinor: true } });
      const refunded = await tx.refund.aggregate({ where: { jobId: r.jobId, status: 'COMPLETED' }, _sum: { amountMinor: true } });
      if ((refunded._sum.amountMinor ?? 0n) >= (paid._sum.amountMinor ?? 0n)) {
        const job = await tx.serviceRequest.findUniqueOrThrow({ where: { id: r.jobId } });
        if (job.status === 'REFUND_PENDING') await this.jobs.transition(tx, job, 'REFUNDED', { id: null, role: 'SYSTEM' }, 'All payments refunded');
      }
      await this.audit.log({ actorId, action: 'refund.completed', entityType: 'Refund', entityId: id, metadata: { providerReference } });
      return 'COMPLETED';
    });
  }
}
