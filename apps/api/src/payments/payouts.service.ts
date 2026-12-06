import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash } from 'crypto';
import { payoutPaid } from '@aiot/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { MailService } from '../mail/mail.service';
import { SettingsService } from '../jobs/settings.service';
import { LedgerService } from './ledger.service';
import { PAYMENT_PROVIDER, PaymentProvider } from './provider';

/**
 * An engineer is only ever marked PAID after the provider confirms settlement (result callback) or an approver confirms it
 * against the provider statement. Creating, approving and sending a payout are separate steps by separate permissions.
 */
@Injectable()
export class PayoutsService {
  constructor(private prisma: PrismaService, @Inject(PAYMENT_PROVIDER) private provider: PaymentProvider, private ledger: LedgerService, private settings: SettingsService, private audit: AuditService, private mail: MailService) {}

  list() {
    return this.prisma.payout.findMany({ orderBy: { createdAt: 'desc' }, take: 100, include: { engineer: { select: { user: { select: { fullName: true } } } }, _count: { select: { earnings: true } } } });
  }

  /** Engineers with unpaid earnings, for the admin to choose from. */
  async owed() {
    const rows = await this.prisma.engineerEarning.groupBy({ by: ['engineerId'], where: { status: 'PENDING_PAYOUT', netMinor: { gt: 0 }, job: { status: { notIn: ['DISPUTED', 'REFUND_PENDING'] as never[] } } }, _sum: { netMinor: true }, _count: true });
    const engineers = await this.prisma.engineerProfile.findMany({ where: { id: { in: rows.map((r) => r.engineerId) } }, select: { id: true, user: { select: { fullName: true, phoneVerifiedAt: true } } } });
    return rows.map((r) => { const e = engineers.find((x) => x.id === r.engineerId); return { engineerId: r.engineerId, fullName: e?.user.fullName, phoneVerified: !!e?.user.phoneVerifiedAt, jobs: r._count, owedMinor: r._sum.netMinor ?? 0n }; });
  }

  async create(adminId: string, engineerId: string) {
    const engineer = await this.prisma.engineerProfile.findFirst({ where: { id: engineerId, status: 'VERIFIED', deletedAt: null, user: { status: 'ACTIVE' } }, include: { user: true } });
    if (!engineer) throw new BadRequestException('Payouts go only to verified, active engineers.');
    if (!engineer.user.phoneVerifiedAt) throw new BadRequestException('The engineer must verify their phone number before they can be paid to it.');
    const payout = await this.prisma.$transaction(async (tx) => {
      const earnings = await tx.engineerEarning.findMany({ where: { engineerId, status: 'PENDING_PAYOUT', netMinor: { gt: 0 }, job: { status: { notIn: ['DISPUTED', 'REFUND_PENDING'] as never[] }, refunds: { none: { status: { in: ['REQUESTED', 'APPROVED', 'PROCESSING'] as never[] } } } } } });
      const total = earnings.reduce((s, e) => s + e.netMinor, 0n);
      if (total < BigInt(await this.settings.minimumPayoutMinor())) throw new BadRequestException('The amount owed is below the minimum payout.');
      let p;
      try { p = await tx.payout.create({ data: { engineerId, amountMinor: total, phone: engineer.user.phone, requestedById: adminId } }); }
      catch (e) { if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('This engineer already has an open payout.'); throw e; }
      const claimed = await tx.engineerEarning.updateMany({ where: { id: { in: earnings.map((e) => e.id) }, status: 'PENDING_PAYOUT' }, data: { status: 'IN_PAYOUT', payoutId: p.id } });
      if (claimed.count !== earnings.length) throw new ConflictException('Earnings changed while creating the payout. Try again.');
      return p;
    });
    await this.audit.log({ actorId: adminId, action: 'payout.requested', entityType: 'Payout', entityId: payout.id, metadata: { engineerId, amountMinor: payout.amountMinor.toString() } });
    return payout;
  }

  async approve(approverId: string, id: string) {
    const p = await this.prisma.payout.findUnique({ where: { id } });
    if (!p) throw new NotFoundException('Payout not found');
    if (p.requestedById === approverId) throw new ForbiddenException('A payout must be approved by someone other than the person who requested it.');
    const res = await this.prisma.payout.updateMany({ where: { id, status: 'PENDING_APPROVAL' }, data: { status: 'APPROVED', approvedById: approverId } });
    if (res.count !== 1) throw new ConflictException('This payout has already been decided.');
    await this.audit.log({ actorId: approverId, action: 'payout.approved', entityType: 'Payout', entityId: id });
    return this.process(id).catch(() => this.prisma.payout.findUniqueOrThrow({ where: { id } }));
  }

  async process(id: string) {
    const p = await this.prisma.payout.findUnique({ where: { id } });
    if (!p) throw new NotFoundException('Payout not found');
    if (p.status !== 'APPROVED') throw new ConflictException('Only approved payouts can be sent.');
    const ack = await this.provider.payout({ payoutId: p.id, amountMinor: p.amountMinor, phone: p.phone, remarks: 'A-IOT earnings' });
    const res = await this.prisma.payout.updateMany({ where: { id, status: 'APPROVED' }, data: { status: 'PROCESSING', providerOriginator: ack.originatorConversationId, providerConversation: ack.conversationId } });
    if (res.count !== 1) throw new ConflictException('This payout is already being sent.');
    await this.audit.log({ action: 'payout.sent_to_provider', entityType: 'Payout', entityId: id });
    return this.prisma.payout.findUniqueOrThrow({ where: { id } });
  }

  async cancel(adminId: string, id: string, note?: string) {
    await this.prisma.$transaction(async (tx) => {
      const res = await tx.payout.updateMany({ where: { id, status: { in: ['PENDING_APPROVAL', 'APPROVED'] } }, data: { status: 'CANCELLED', failureReason: note } });
      if (res.count !== 1) throw new ConflictException('Only payouts that have not been sent can be cancelled.');
      await tx.engineerEarning.updateMany({ where: { payoutId: id }, data: { status: 'PENDING_PAYOUT', payoutId: null } });
    });
    await this.audit.log({ actorId: adminId, action: 'payout.cancelled', entityType: 'Payout', entityId: id, metadata: { note: note ?? null } });
    return { id, status: 'CANCELLED' };
  }

  /** Provider result callback (B2C). */
  async handleResult(body: any): Promise<string> {
    const dedupeKey = createHash('sha256').update(`B2C:${JSON.stringify(body)}`).digest('hex');
    try { await this.prisma.paymentCallback.create({ data: { kind: 'B2C_RESULT', dedupeKey, raw: body ?? {} } }); }
    catch (e) { if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return 'DUPLICATE'; throw e; }
    const result = body?.Result;
    const payout = result?.OriginatorConversationID ? await this.prisma.payout.findUnique({ where: { providerOriginator: String(result.OriginatorConversationID) } }) : null;
    if (!payout) return 'UNKNOWN_PAYOUT';
    if (payout.status !== 'PROCESSING') return 'ALREADY_FINAL';
    if (String(result.ResultCode) === '0') return this.markPaid(payout.id, result.TransactionID ? String(result.TransactionID) : 'unknown', null);
    await this.prisma.$transaction([
      this.prisma.payout.updateMany({ where: { id: payout.id, status: 'PROCESSING' }, data: { status: 'FAILED', failureReason: String(result.ResultDesc ?? 'Payout failed').slice(0, 300) } }),
      this.prisma.engineerEarning.updateMany({ where: { payoutId: payout.id }, data: { status: 'PENDING_PAYOUT', payoutId: null } }),   // the money is still owed
    ]);
    await this.audit.log({ action: 'payout.failed', entityType: 'Payout', entityId: payout.id });
    return 'FAILED';
  }

  async manualConfirm(approverId: string, id: string, providerReference: string, note: string) {
    const p = await this.prisma.payout.findUnique({ where: { id } });
    if (!p) throw new NotFoundException('Payout not found');
    if (p.status !== 'PROCESSING') throw new ConflictException('Only payouts that were sent to the provider can be confirmed.');
    const outcome = await this.markPaid(id, providerReference, approverId);
    await this.audit.log({ actorId: approverId, action: 'payout.manually_confirmed', entityType: 'Payout', entityId: id, metadata: { providerReference, note } });
    return { id, outcome };
  }

  private async markPaid(id: string, receipt: string, actorId: string | null): Promise<string> {
    const outcome = await this.prisma.$transaction(async (tx) => {
      const res = await tx.payout.updateMany({ where: { id, status: 'PROCESSING' }, data: { status: 'PAID', receiptNumber: receipt, paidAt: new Date() } });
      if (res.count !== 1) return null;
      const p = await tx.payout.findUniqueOrThrow({ where: { id }, include: { engineer: { include: { user: true } } } });
      await tx.engineerEarning.updateMany({ where: { payoutId: id }, data: { status: 'PAID' } });
      await this.ledger.post(tx, { type: 'PAYOUT', lines: payoutPaid(p.amountMinor), payoutId: id, engineerId: p.engineerId, memo: `Payout ${receipt}` });
      return p;
    });
    if (!outcome) return 'ALREADY_FINAL';
    await this.audit.log({ actorId, action: 'payout.paid', entityType: 'Payout', entityId: id, metadata: { receipt } });
    await this.mail.send(outcome.engineer.user.email, 'Your A-IOT payout was sent', `Hello ${outcome.engineer.user.fullName},\n\nWe sent KSh ${outcome.amountMinor / 100n} to ${outcome.phone} (reference ${receipt}).\n\nA-IOT Technologies Limited`);
    return 'PAID';
  }
}
