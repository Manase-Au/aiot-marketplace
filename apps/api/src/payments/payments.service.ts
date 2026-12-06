import { BadRequestException, ConflictException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash } from 'crypto';
import { InitiatePaymentInput, JobStatus, paymentReceived } from '@aiot/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { MailService } from '../mail/mail.service';
import { JobsService } from '../jobs/jobs.service';
import { LedgerService } from './ledger.service';
import { EarningsService } from './earnings.service';
import { PAYMENT_PROVIDER, PaymentProvider, StkQueryResult } from './provider';
import { env } from '../config/env';

const EXPIRES_MS = 3 * 60_000;       // how long the customer has to approve on their phone
const TIMEOUT_MS = 10 * 60_000;      // after this with no confirmation, mark TIMED_OUT (a late confirmation is still honoured)
const LATE_WINDOW_MS = 60 * 60_000;  // how long a TIMED_OUT payment is still re-checked for a late success
const QUERY_THROTTLE_MS = 8_000;

interface CallbackInfo { callbackAmountMinor?: bigint; receipt?: string; callbackResultCode?: string }

@Injectable()
export class PaymentsService {
  private readonly log = new Logger('Payments');

  constructor(
    private prisma: PrismaService, @Inject(PAYMENT_PROVIDER) private provider: PaymentProvider, private ledger: LedgerService, private jobs: JobsService,
    private earnings: EarningsService, private audit: AuditService, private mail: MailService,
  ) {}

  // ------------------------------------------------------------------------------ amounts
  /** What the client owes right now, derived only from accepted quotations and provider-confirmed payments. */
  async amounts(jobId: string, db: Prisma.TransactionClient | PrismaService = this.prisma) {
    const quotes = await db.quotation.findMany({ where: { jobId, status: 'ACCEPTED' }, select: { kind: true, totalMinor: true, depositMinor: true } });
    const paid = await db.payment.aggregate({ where: { jobId, status: 'SUCCEEDED' }, _sum: { amountMinor: true } });
    const acceptedTotal = quotes.reduce((s, q) => s + q.totalMinor, 0n);
    const paidMinor = paid._sum.amountMinor ?? 0n;
    return { acceptedTotal, paidMinor, outstanding: acceptedTotal - paidMinor, deposit: quotes.find((q) => q.kind === 'INITIAL')?.depositMinor ?? 0n };
  }

  // ------------------------------------------------------------------------------ initiate
  async initiate(clientId: string, jobId: string, input: InitiatePaymentInput) {
    const job = await this.prisma.serviceRequest.findFirst({ where: { id: jobId, clientId, deletedAt: null } });
    if (!job) throw new NotFoundException('Job not found');
    const expected: JobStatus = input.purpose === 'DEPOSIT' ? 'AWAITING_DEPOSIT' : 'AWAITING_FINAL_PAYMENT';

    // Before anything else, settle any earlier attempt: it may already have succeeded (late callback), which changes the job's state.
    await this.reconcileJob(jobId, input.purpose);
    const fresh = await this.prisma.serviceRequest.findUniqueOrThrow({ where: { id: jobId } });
    if (fresh.status !== expected) throw new ConflictException(input.purpose === 'DEPOSIT' ? 'No deposit is due on this job right now.' : 'No final payment is due on this job right now.');

    const open = await this.prisma.payment.findFirst({ where: { jobId, purpose: input.purpose, status: 'INITIATED', expiresAt: { gt: new Date() } } });
    if (open) return this.view(open);   // double-click or page refresh: return the attempt already waiting on the phone

    const a = await this.amounts(jobId);
    const amount = input.purpose === 'DEPOSIT' ? a.deposit : a.outstanding;
    if (amount <= 0n) throw new BadRequestException('Nothing is due on this job.');

    let payment;
    try {
      payment = await this.prisma.payment.create({
        data: { jobId, purpose: input.purpose, provider: this.provider.name, amountMinor: amount, phone: input.phone, createdById: clientId, expiresAt: new Date(Date.now() + EXPIRES_MS) },
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('A payment request is already waiting for approval on your phone.');
      throw e;
    }
    try {
      const r = await this.provider.stkPush({ paymentId: payment.id, amountMinor: amount, phone: input.phone, accountRef: `AIOT${job.reference.slice(-6)}`, description: input.purpose === 'DEPOSIT' ? 'A-IOT deposit' : 'A-IOT balance' });
      payment = await this.prisma.payment.update({ where: { id: payment.id }, data: { merchantRequestId: r.merchantRequestId, checkoutRequestId: r.checkoutRequestId } });
    } catch (e) {
      await this.prisma.payment.update({ where: { id: payment.id }, data: { status: 'FAILED', resultDesc: (e as Error).message.slice(0, 300), completedAt: new Date() } });
      throw e;
    }
    await this.audit.log({ actorId: clientId, action: 'payment.initiated', entityType: 'Payment', entityId: payment.id, metadata: { jobId, purpose: input.purpose, amountMinor: amount.toString(), provider: this.provider.name } });
    return this.view(payment);
  }

  private view(p: { id: string; status: string; purpose: string; amountMinor: bigint; expiresAt: Date; provider: string; receiptNumber: string | null; resultDesc: string | null }) {
    return { id: p.id, status: p.status, purpose: p.purpose, amountMinor: p.amountMinor, expiresAt: p.expiresAt, provider: p.provider, receiptNumber: p.receiptNumber, message: p.resultDesc };
  }

  /** The client polls this. It never trusts the browser: a status change here only ever comes from a provider-verified result. */
  async statusForClient(clientId: string, paymentId: string) {
    const p = await this.prisma.payment.findFirst({ where: { id: paymentId, job: { clientId } } });
    if (!p) throw new NotFoundException('Payment not found');
    if (p.status === 'INITIATED') {
      const last = (p.providerMeta as { lastQueryAt?: number } | null)?.lastQueryAt ?? 0;
      if (Date.now() - last > QUERY_THROTTLE_MS) {
        await this.prisma.payment.update({ where: { id: p.id }, data: { providerMeta: { ...((p.providerMeta as object) ?? {}), lastQueryAt: Date.now() } } });
        await this.verifyAndApply(p);
        await this.expireIfOld(p.id);
      }
    }
    return this.view(await this.prisma.payment.findUniqueOrThrow({ where: { id: paymentId } }));
  }

  // ------------------------------------------------------------------------------ callbacks
  /** Safaricom STK callback. Stored verbatim, de-duplicated, then VERIFIED with the provider before any money is credited. */
  async handleStkCallback(body: any): Promise<string> {
    const dedupeKey = createHash('sha256').update(`STK:${JSON.stringify(body)}`).digest('hex');
    let record;
    try { record = await this.prisma.paymentCallback.create({ data: { kind: 'STK', dedupeKey, raw: body ?? {} } }); }
    catch (e) { if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return 'DUPLICATE'; throw e; }

    const cb = body?.Body?.stkCallback;
    if (!cb || typeof cb.CheckoutRequestID !== 'string') return this.close(record.id, 'MALFORMED');
    const payment = await this.prisma.payment.findUnique({ where: { checkoutRequestId: cb.CheckoutRequestID } });
    if (!payment) return this.close(record.id, 'UNKNOWN_PAYMENT');
    await this.prisma.paymentCallback.update({ where: { id: record.id }, data: { paymentId: payment.id } });

    const items: { Name: string; Value?: string | number }[] = cb.CallbackMetadata?.Item ?? [];
    const pick = (n: string) => items.find((i) => i.Name === n)?.Value;
    const amount = pick('Amount');
    const info: CallbackInfo = {
      callbackResultCode: String(cb.ResultCode),
      receipt: pick('MpesaReceiptNumber') ? String(pick('MpesaReceiptNumber')) : undefined,
      callbackAmountMinor: amount !== undefined ? BigInt(Math.round(Number(amount) * 100)) : undefined,
    };
    return this.close(record.id, await this.verifyAndApply(payment, info));
  }

  private async close(id: string, outcome: string) {
    await this.prisma.paymentCallback.update({ where: { id }, data: { outcome, processedAt: new Date() } });
    return outcome;
  }

  // ------------------------------------------------------------------------------ verify + apply
  /**
   * Asks the provider for the real outcome and applies it. The callback body only supplies a receipt number and a
   * cross-check amount; it never decides success by itself.
   */
  async verifyAndApply(payment: { id: string; status: string; checkoutRequestId: string | null; amountMinor: bigint }, info: CallbackInfo = {}): Promise<string> {
    if (!['INITIATED', 'TIMED_OUT'].includes(payment.status)) return 'ALREADY_FINAL';
    if (!payment.checkoutRequestId) return 'NO_PROVIDER_REFERENCE';
    let result: StkQueryResult;
    try { result = await this.provider.stkQuery(payment.checkoutRequestId); }
    catch (e) { this.log.warn(`Verification query failed for ${payment.id}: ${(e as Error).message}`); return 'VERIFY_UNAVAILABLE'; }

    if (result.state === 'SUCCESS') {
      if (info.callbackAmountMinor !== undefined && info.callbackAmountMinor !== payment.amountMinor) {
        await this.prisma.payment.update({ where: { id: payment.id }, data: { reconciliation: 'MISMATCH', resultDesc: `Amount mismatch: expected ${payment.amountMinor}, callback said ${info.callbackAmountMinor}` } });
        await this.audit.log({ action: 'payment.amount_mismatch', entityType: 'Payment', entityId: payment.id, metadata: { expected: payment.amountMinor.toString(), got: info.callbackAmountMinor.toString() } });
        await this.alertAdmin(`Payment amount mismatch ${payment.id}`, 'A provider callback reported a different amount from the one requested. The payment was NOT credited. Investigate in the provider portal.');
        return 'AMOUNT_MISMATCH';
      }
      if (info.callbackResultCode && info.callbackResultCode !== '0') await this.prisma.payment.update({ where: { id: payment.id }, data: { reconciliation: 'MISMATCH' } });
      return this.confirmSuccess(payment.id, info.receipt);
    }
    if (result.state === 'FAILED' || result.state === 'CANCELLED') {
      const res = await this.prisma.payment.updateMany({
        where: { id: payment.id, status: { in: ['INITIATED', 'TIMED_OUT'] } },
        data: { status: result.state === 'CANCELLED' ? 'CANCELLED' : 'FAILED', resultCode: result.resultCode, resultDesc: result.resultDesc?.slice(0, 300), completedAt: new Date() },
      });
      if (res.count) await this.audit.log({ action: 'payment.failed', entityType: 'Payment', entityId: payment.id, metadata: { state: result.state, code: result.resultCode ?? null } });
      return result.state;
    }
    return result.state;   // PENDING or UNKNOWN: leave as is; the sweep will look again
  }

  private async confirmSuccess(paymentId: string, receipt?: string): Promise<string> {
    const outcome = await this.prisma.$transaction(async (tx) => {
      // Compare-and-set: exactly one caller (callback, poll or sweep) can credit a payment.
      const res = await tx.payment.updateMany({
        where: { id: paymentId, status: { in: ['INITIATED', 'TIMED_OUT'] } },
        data: { status: 'SUCCEEDED', resultCode: '0', resultDesc: 'Confirmed by provider', receiptNumber: receipt, completedAt: new Date(), reconciliation: receipt ? 'RECONCILED' : 'UNRECONCILED' },
      });
      if (res.count !== 1) return { kind: 'ALREADY_FINAL' as const };
      const p = await tx.payment.findUniqueOrThrow({ where: { id: paymentId }, include: { job: true } });
      await this.ledger.post(tx, { type: 'CUSTOMER_PAYMENT', lines: paymentReceived(p.amountMinor), jobId: p.jobId, paymentId: p.id, memo: `${p.purpose} via ${p.provider}` });

      const job = p.job;
      const wanted: JobStatus = p.purpose === 'DEPOSIT' ? 'AWAITING_DEPOSIT' : 'AWAITING_FINAL_PAYMENT';
      if (job.status !== wanted) {
        // Money arrived for a job that is no longer waiting for it (for example it was cancelled meanwhile). Keep the payment, flag it.
        await tx.payment.update({ where: { id: p.id }, data: { providerMeta: { ...((p.providerMeta as object) ?? {}), needsAttention: `Paid while job was ${job.status}` } } });
        return { kind: 'ORPHANED' as const, p };
      }
      if (p.purpose === 'DEPOSIT') {
        await this.jobs.transition(tx, job, 'DEPOSIT_CONFIRMED', { id: null, role: 'SYSTEM' }, `Deposit confirmed${receipt ? ` (${receipt})` : ''}`);
        await this.jobs.transition(tx, job, 'AWAITING_ENGINEER_ASSIGNMENT', { id: null, role: 'SYSTEM' });
      } else {
        const a = await this.amounts(job.id, tx);
        if (a.outstanding > 0n) return { kind: 'PARTIAL' as const, p };
        await this.jobs.transition(tx, job, 'PAYMENT_COMPLETED', { id: null, role: 'SYSTEM' }, `Final payment confirmed${receipt ? ` (${receipt})` : ''}`);
        await this.earnings.recognise(tx, job);
      }
      return { kind: 'CONFIRMED' as const, p };
    });

    if (outcome.kind === 'ALREADY_FINAL') return 'ALREADY_FINAL';
    const p = outcome.p;
    await this.audit.log({ action: 'payment.succeeded', entityType: 'Payment', entityId: p.id, metadata: { jobId: p.jobId, purpose: p.purpose, amountMinor: p.amountMinor.toString(), receipt: receipt ?? null } });
    if (outcome.kind === 'ORPHANED') {
      await this.alertAdmin(`Payment received for a job that was not waiting for it (${p.job.reference})`, `A confirmed ${p.purpose} payment of ${p.amountMinor / 100n} KSh arrived while the job was ${p.job.status}. It is recorded and needs a refund decision.`);
      return 'CONFIRMED_NEEDS_ATTENTION';
    }
    const client = await this.prisma.user.findUnique({ where: { id: p.job.clientId } });
    if (client) await this.mail.send(client.email, `Payment received for ${p.job.reference}`, `Hello ${client.fullName},\n\nWe received your ${p.purpose === 'DEPOSIT' ? 'deposit' : 'final payment'} of KSh ${p.amountMinor / 100n}${receipt ? ` (M-Pesa receipt ${receipt})` : ''}.\n\nTrack your job: ${env().WEB_ORIGIN}/jobs/${p.jobId}\n\nA-IOT Technologies Limited`);
    return 'CONFIRMED';
  }

  // ------------------------------------------------------------------------------ reconciliation
  private async expireIfOld(paymentId: string) {
    await this.prisma.payment.updateMany({ where: { id: paymentId, status: 'INITIATED', createdAt: { lt: new Date(Date.now() - TIMEOUT_MS) } }, data: { status: 'TIMED_OUT', resultDesc: 'No confirmation received in time' } });
  }

  /** Re-checks recent unresolved payments of one job (used before starting a new attempt). */
  async reconcileJob(jobId: string, purpose: 'DEPOSIT' | 'FINAL') {
    const since = new Date(Date.now() - LATE_WINDOW_MS);
    const rows = await this.prisma.payment.findMany({ where: { jobId, purpose, status: { in: ['INITIATED', 'TIMED_OUT'] }, createdAt: { gt: since } } });
    for (const p of rows) { await this.verifyAndApply(p); await this.expireIfOld(p.id); }
  }

  /** Admin- or scheduler-triggered sweep: verifies unresolved payments against the provider and times out the stale ones. */
  async sweep(limit = 50) {
    const rows = await this.prisma.payment.findMany({
      where: { OR: [{ status: 'INITIATED', createdAt: { lt: new Date(Date.now() - 60_000) } }, { status: 'TIMED_OUT', createdAt: { gt: new Date(Date.now() - LATE_WINDOW_MS) } }] },
      orderBy: { createdAt: 'asc' }, take: limit,
    });
    const tally: Record<string, number> = {};
    for (const p of rows) {
      const outcome = await this.verifyAndApply(p);
      await this.expireIfOld(p.id);
      tally[outcome] = (tally[outcome] ?? 0) + 1;
    }
    return { checked: rows.length, outcomes: tally };
  }

  private alertAdmin(subject: string, text: string) {
    return env().CONTACT_NOTIFY_EMAIL ? this.mail.send(env().CONTACT_NOTIFY_EMAIL!, `[A-IOT payments] ${subject}`, text) : Promise.resolve();
  }
}

