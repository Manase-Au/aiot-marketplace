import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { computeCommissionWhole, revenueRecognised } from '@aiot/shared';
import { PrismaService } from '../prisma/prisma.service';
import { LedgerService } from './ledger.service';
import { SettingsService } from '../jobs/settings.service';
import { AuditService } from '../audit/audit.service';

@Injectable()
export class EarningsService {
  constructor(private prisma: PrismaService, private ledger: LedgerService, private settings: SettingsService, private audit: AuditService) {}

  /**
   * Called inside the transaction that marks a job fully paid. Splits the money between A-IOT and the engineer using the
   * commission rate in force right now (category rule, else the default) and snapshots that rate on the earning.
   */
  async recognise(tx: Prisma.TransactionClient, job: { id: string; subcategoryId: string }) {
    const accepted = await tx.quotation.findMany({ where: { jobId: job.id, status: 'ACCEPTED' }, select: { totalMinor: true } });
    const gross = accepted.reduce((s, q) => s + q.totalMinor, 0n);
    const assignment = await tx.jobAssignment.findFirst({ where: { jobId: job.id, status: 'ACCEPTED' } });
    if (!assignment) throw new Error(`Job ${job.id} has no accepted engineer to credit`);
    const sub = await tx.serviceSubcategory.findUniqueOrThrow({ where: { id: job.subcategoryId }, select: { categoryId: true } });
    const rule = await tx.commissionRule.findFirst({ where: { categoryId: sub.categoryId, active: true } });
    const bps = rule?.commissionBps ?? (await this.settings.defaultCommissionBps());
    const { commission, engineerShare } = computeCommissionWhole(gross, bps);

    const earning = await tx.engineerEarning.create({
      data: { jobId: job.id, engineerId: assignment.engineerId, grossMinor: gross, commissionBps: bps, commissionMinor: commission, netMinor: engineerShare },
    });
    await this.ledger.post(tx, { type: 'REVENUE_RECOGNISED', lines: revenueRecognised(gross, commission, engineerShare), jobId: job.id, engineerId: assignment.engineerId, memo: `Commission ${bps / 100}%` });
    await this.audit.log({ action: 'earning.recognised', entityType: 'EngineerEarning', entityId: earning.id, metadata: { jobId: job.id, grossMinor: gross.toString(), commissionMinor: commission.toString(), commissionBps: bps } });
    return earning;
  }

  async forEngineer(userId: string) {
    const me = await this.prisma.engineerProfile.findFirstOrThrow({ where: { userId, deletedAt: null }, select: { id: true } });
    const [earnings, payouts] = await Promise.all([
      this.prisma.engineerEarning.findMany({ where: { engineerId: me.id }, orderBy: { createdAt: 'desc' }, take: 100, include: { job: { select: { reference: true, title: true } } } }),
      this.prisma.payout.findMany({ where: { engineerId: me.id }, orderBy: { createdAt: 'desc' }, take: 50, select: { id: true, status: true, amountMinor: true, receiptNumber: true, paidAt: true, createdAt: true, failureReason: true } }),
    ]);
    const sum = (st: string) => earnings.filter((e) => e.status === st).reduce((s, e) => s + e.netMinor, 0n);
    return {
      totals: { pendingPayoutMinor: sum('PENDING_PAYOUT'), inPayoutMinor: sum('IN_PAYOUT'), paidMinor: sum('PAID'), grossMinor: earnings.reduce((s, e) => s + e.grossMinor, 0n), commissionMinor: earnings.reduce((s, e) => s + e.commissionMinor, 0n) },
      earnings: earnings.map((e) => ({ id: e.id, job: e.job, grossMinor: e.grossMinor, commissionBps: e.commissionBps, commissionMinor: e.commissionMinor, providerFeeMinor: e.providerFeeMinor, netMinor: e.netMinor, status: e.status, createdAt: e.createdAt })),
      payouts,
    };
  }
}
