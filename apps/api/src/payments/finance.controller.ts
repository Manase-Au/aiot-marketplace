import { Body, Controller, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { RefundCreateInput, commissionRuleSchema, decisionSchema, manualConfirmSchema, payoutCreateSchema, refundCreateSchema, settingUpdateSchema, PAYMENT_STATUSES } from '@aiot/shared';
import { AuthUser, CurrentUser, RequirePermissions, Roles } from '../common/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { LedgerService } from './ledger.service';
import { PaymentsService } from './payments.service';
import { RefundsService } from './refunds.service';
import { PayoutsService } from './payouts.service';
import { SettingsService } from '../jobs/settings.service';
import { env } from '../config/env';

const paymentsQuery = z.object({ status: z.enum(PAYMENT_STATUSES).optional(), page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(30) });
const ledgerQuery = z.object({ jobId: z.string().uuid().optional() });

@ApiTags('admin-finance')
@Roles('ADMIN', 'SUPER_ADMIN')
@Controller('admin')
export class AdminFinanceController {
  constructor(private prisma: PrismaService, private ledger: LedgerService, private payments: PaymentsService, private refunds: RefundsService, private payouts: PayoutsService, private settings: SettingsService, private audit: AuditService) {}

  // ---------------------------------------------------------------- overview
  @Get('finance/summary') @RequirePermissions('finance.view')
  async summary() {
    const [balances, byStatus, refunded, owed, deposit, commission, flagged] = await Promise.all([
      this.ledger.balances(),
      this.prisma.payment.groupBy({ by: ['status'], _count: true, _sum: { amountMinor: true } }),
      this.prisma.refund.aggregate({ where: { status: 'COMPLETED' }, _sum: { amountMinor: true } }),
      this.prisma.engineerEarning.aggregate({ where: { status: { in: ['PENDING_PAYOUT', 'IN_PAYOUT'] } }, _sum: { netMinor: true } }),
      this.settings.depositBps(), this.settings.defaultCommissionBps(),
      this.prisma.payment.count({ where: { OR: [{ reconciliation: 'MISMATCH' }, { providerMeta: { path: ['needsAttention'], not: Prisma.AnyNull } }] } }),
    ]);
    return {
      ledger: balances,
      payments: byStatus.map((s) => ({ status: s.status, count: s._count, totalMinor: s._sum.amountMinor ?? 0n })),
      refundedMinor: refunded._sum.amountMinor ?? 0n, engineerOwedMinor: owed._sum.netMinor ?? 0n, paymentsNeedingAttention: flagged,
      settings: { depositBps: deposit, defaultCommissionBps: commission },
      provider: env().PAYMENTS_PROVIDER,
    };
  }

  @Get('finance/ledger') @RequirePermissions('finance.view')
  ledgerEntries(@Query(new ZodPipe(ledgerQuery)) q: z.infer<typeof ledgerQuery>) {
    return this.prisma.ledgerEntry.findMany({ where: q.jobId ? { jobId: q.jobId } : {}, orderBy: { createdAt: 'desc' }, take: 200 });
  }

  // ---------------------------------------------------------------- payments + reconciliation
  @Get('payments') @RequirePermissions('payments.view')
  async listPayments(@Query(new ZodPipe(paymentsQuery)) q: z.infer<typeof paymentsQuery>) {
    const where: Prisma.PaymentWhereInput = q.status ? { status: q.status } : {};
    const [total, items] = await this.prisma.$transaction([
      this.prisma.payment.count({ where }),
      this.prisma.payment.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { job: { select: { id: true, reference: true, title: true, status: true } } } }),
    ]);
    return { total, page: q.page, pageSize: q.pageSize, items: items.map(({ providerMeta, ...p }) => ({ ...p, needsAttention: (providerMeta as { needsAttention?: string } | null)?.needsAttention ?? null })) };
  }

  @Post('payments/reconcile') @HttpCode(200) @RequirePermissions('payments.reconcile')
  async reconcile(@CurrentUser() admin: AuthUser) {
    const r = await this.payments.sweep();
    await this.audit.log({ actorId: admin.id, action: 'admin.payments_reconciled', entityType: 'Payment', metadata: { ...r } });
    return r;
  }

  // ---------------------------------------------------------------- refunds
  @Get('refunds') @RequirePermissions('finance.view')
  listRefunds() { return this.refunds.list(); }

  @Post('refunds') @RequirePermissions('refunds.manage')
  createRefund(@Body(new ZodPipe(refundCreateSchema)) body: RefundCreateInput, @CurrentUser() a: AuthUser) { return this.refunds.create(a.id, body); }

  @Post('refunds/:id/approve') @HttpCode(200) @RequirePermissions('refunds.approve')
  approveRefund(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(decisionSchema)) b: { note?: string }, @CurrentUser() a: AuthUser) { return this.refunds.approve(a.id, id, b.note); }

  @Post('refunds/:id/reject') @HttpCode(200) @RequirePermissions('refunds.approve')
  rejectRefund(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(decisionSchema)) b: { note?: string }, @CurrentUser() a: AuthUser) { return this.refunds.reject(a.id, id, b.note); }

  @Post('refunds/:id/process') @HttpCode(200) @RequirePermissions('refunds.manage')
  processRefund(@Param('id', ParseUUIDPipe) id: string) { return this.refunds.process(id); }

  @Post('refunds/:id/confirm') @HttpCode(200) @RequirePermissions('refunds.approve')
  confirmRefund(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(manualConfirmSchema)) b: { providerReference: string; note: string }, @CurrentUser() a: AuthUser) { return this.refunds.manualConfirm(a.id, id, b.providerReference, b.note); }

  // ---------------------------------------------------------------- payouts
  @Get('payouts') @RequirePermissions('finance.view')
  listPayouts() { return this.payouts.list(); }

  @Get('payouts/owed') @RequirePermissions('finance.view')
  owed() { return this.payouts.owed(); }

  @Post('payouts') @RequirePermissions('payouts.manage')
  createPayout(@Body(new ZodPipe(payoutCreateSchema)) b: { engineerId: string }, @CurrentUser() a: AuthUser) { return this.payouts.create(a.id, b.engineerId); }

  @Post('payouts/:id/approve') @HttpCode(200) @RequirePermissions('payouts.approve')
  approvePayout(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() a: AuthUser) { return this.payouts.approve(a.id, id); }

  @Post('payouts/:id/process') @HttpCode(200) @RequirePermissions('payouts.manage')
  processPayout(@Param('id', ParseUUIDPipe) id: string) { return this.payouts.process(id); }

  @Post('payouts/:id/cancel') @HttpCode(200) @RequirePermissions('payouts.manage')
  cancelPayout(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(decisionSchema)) b: { note?: string }, @CurrentUser() a: AuthUser) { return this.payouts.cancel(a.id, id, b.note); }

  @Post('payouts/:id/confirm') @HttpCode(200) @RequirePermissions('payouts.approve')
  confirmPayout(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(manualConfirmSchema)) b: { providerReference: string; note: string }, @CurrentUser() a: AuthUser) { return this.payouts.manualConfirm(a.id, id, b.providerReference, b.note); }

  // ---------------------------------------------------------------- configuration (super admin)
  @Get('finance/commission-rules') @RequirePermissions('finance.view')
  async rules() {
    const [rules, cats] = await Promise.all([this.prisma.commissionRule.findMany({ include: { category: { select: { slug: true, name: true } } } }), this.prisma.serviceCategory.findMany({ orderBy: { sortOrder: 'asc' }, select: { slug: true, name: true } })]);
    return { defaultBps: await this.settings.defaultCommissionBps(), categories: cats.map((c) => ({ ...c, commissionBps: rules.find((r) => r.category.slug === c.slug && r.active)?.commissionBps ?? null })) };
  }

  @Put('finance/commission-rules') @RequirePermissions('settings.manage')
  async setRule(@Body(new ZodPipe(commissionRuleSchema)) b: { categorySlug: string; commissionPercent: number }, @CurrentUser() a: AuthUser) {
    const cat = await this.prisma.serviceCategory.findUnique({ where: { slug: b.categorySlug } });
    if (!cat) throw new NotFoundException('Category not found');
    const bps = Math.round(b.commissionPercent * 100);
    await this.prisma.commissionRule.upsert({ where: { categoryId: cat.id }, update: { commissionBps: bps, active: true, updatedById: a.id }, create: { categoryId: cat.id, commissionBps: bps, updatedById: a.id } });
    await this.audit.log({ actorId: a.id, action: 'admin.commission_rule_set', entityType: 'ServiceCategory', entityId: cat.id, metadata: { bps } });
    return { categorySlug: b.categorySlug, commissionBps: bps };
  }

  /** Changes apply to FUTURE quotations and settlements only: issued quotations keep the deposit % they were issued with, and earnings keep their snapshot. */
  @Put('finance/settings') @RequirePermissions('settings.manage')
  async setSettings(@Body(new ZodPipe(settingUpdateSchema)) b: z.infer<typeof settingUpdateSchema>, @CurrentUser() a: AuthUser) {
    const entries: [string, unknown][] = [];
    if (b.depositPercent !== undefined) entries.push(['payments.deposit_bps', Math.round(b.depositPercent * 100)]);
    if (b.defaultCommissionPercent !== undefined) entries.push(['payments.commission_bps', Math.round(b.defaultCommissionPercent * 100)]);
    if (b.assignmentResponseHours !== undefined) entries.push(['assignment.response_hours', b.assignmentResponseHours]);
    if (b.minimumJobValue !== undefined) entries.push(['jobs.minimum_value_minor', Number(b.minimumJobValue) * 100]);
    for (const [key, value] of entries) await this.prisma.systemSetting.upsert({ where: { key }, update: { value: value as never, updatedById: a.id }, create: { key, value: value as never, updatedById: a.id } });
    await this.audit.log({ actorId: a.id, action: 'admin.settings_changed', entityType: 'SystemSetting', metadata: Object.fromEntries(entries) as Prisma.InputJsonObject });
    return { updated: entries.map(([k]) => k) };
  }
}
