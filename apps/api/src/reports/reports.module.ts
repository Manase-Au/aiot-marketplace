import { Controller, Get, Injectable, Module, Query, Res, StreamableFile } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';
import { minorToKsh, reportQuerySchema } from '@aiot/shared';
import { AuthUser, CurrentUser, RequirePermissions, Roles } from '../common/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { eat, render, table } from '../documents/pdf.util';

export interface ReportTable { title: string; subtitle: string; columns: string[]; rows: string[][]; right: number[] }
const K = (m: bigint) => minorToKsh(m);
const eatDay = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi' }).format(d);
const eatMonth = (d: Date) => eatDay(d).slice(0, 7);
const LIMIT = 20_000;

/** Spreadsheet-safe CSV: quotes fields, and neutralises cells that a spreadsheet would execute as a formula. */
export function toCsv(t: ReportTable): string {
  const cell = (v: string) => { const safe = /^[=+\-@\t\r]/.test(v) && !/^-?\d+(\.\d+)?$/.test(v) ? `'${v}` : v; return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe; };
  return '\uFEFF' + [t.columns, ...t.rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

@Injectable()
export class ReportsService {
  constructor(private prisma: PrismaService) {}

  private range(from?: string, to?: string) {
    const toDay = to ?? eatDay(new Date());
    const fromDay = from ?? eatDay(new Date(new Date(`${toDay}T12:00:00+03:00`).getTime() - 29 * 86_400_000));
    return { fromDay, toDay, gte: new Date(`${fromDay}T00:00:00+03:00`), lte: new Date(`${toDay}T23:59:59.999+03:00`) };
  }

  async build(type: string, from?: string, to?: string): Promise<ReportTable> {
    const r = this.range(from, to);
    const sub = `${r.fromDay} to ${r.toDay} (East Africa Time). Amounts in KSh.`;
    const between = { gte: r.gte, lte: r.lte };

    switch (type) {
      case 'transactions': {
        const rows = await this.prisma.payment.findMany({ where: { createdAt: between }, orderBy: { createdAt: 'asc' }, take: LIMIT, include: { job: { select: { reference: true } } } });
        return { title: 'Transaction report', subtitle: sub, columns: ['Date', 'Job', 'Type', 'Provider', 'Status', 'Amount', 'Receipt', 'Reconciliation'], right: [5],
          rows: rows.map((p) => [eat(p.createdAt), p.job.reference, p.purpose, p.provider, p.status, K(p.amountMinor), p.receiptNumber ?? '', p.reconciliation]) };
      }
      case 'commissions': {
        const rows = await this.prisma.engineerEarning.findMany({ where: { createdAt: between }, orderBy: { createdAt: 'asc' }, take: LIMIT, include: { job: { select: { reference: true } } } });
        const total = rows.reduce((s, e) => s + e.commissionMinor, 0n);
        return { title: 'Commission report', subtitle: `${sub} Total commission: ${K(total)}`, columns: ['Settled', 'Job', 'Job value', 'Rate %', 'Commission', 'Engineer share', 'Payout status'], right: [2, 3, 4, 5],
          rows: rows.map((e) => [eat(e.createdAt), e.job.reference, K(e.grossMinor), String(e.commissionBps / 100), K(e.commissionMinor), K(e.netMinor), e.status]) };
      }
      case 'engineer-earnings': {
        const rows = await this.prisma.engineerEarning.findMany({ where: { createdAt: between }, take: LIMIT, include: { engineer: { select: { user: { select: { fullName: true } } } } } });
        const by = new Map<string, { name: string; jobs: number; gross: bigint; commission: bigint; net: bigint; paid: bigint; owed: bigint }>();
        for (const e of rows) {
          const x = by.get(e.engineerId) ?? { name: e.engineer.user.fullName, jobs: 0, gross: 0n, commission: 0n, net: 0n, paid: 0n, owed: 0n };
          x.jobs++; x.gross += e.grossMinor; x.commission += e.commissionMinor; x.net += e.netMinor; if (e.status === 'PAID') x.paid += e.netMinor; else x.owed += e.netMinor; by.set(e.engineerId, x);
        }
        return { title: 'Engineer earnings report', subtitle: sub, columns: ['Engineer', 'Jobs', 'Job value', 'Commission', 'Net earnings', 'Paid out', 'Still owed'], right: [1, 2, 3, 4, 5, 6],
          rows: [...by.values()].sort((a, b) => Number(b.net - a.net)).map((x) => [x.name, String(x.jobs), K(x.gross), K(x.commission), K(x.net), K(x.paid), K(x.owed)]) };
      }
      case 'payouts': {
        const rows = await this.prisma.payout.findMany({ where: { createdAt: between }, orderBy: { createdAt: 'asc' }, take: LIMIT, include: { engineer: { select: { user: { select: { fullName: true } } } } } });
        return { title: 'Payout report', subtitle: sub, columns: ['Requested', 'Engineer', 'Amount', 'Status', 'Provider receipt', 'Paid at'], right: [2],
          rows: rows.map((p) => [eat(p.createdAt), p.engineer.user.fullName, K(p.amountMinor), p.status, p.receiptNumber ?? '', p.paidAt ? eat(p.paidAt) : '']) };
      }
      case 'refunds': {
        const rows = await this.prisma.refund.findMany({ where: { createdAt: between }, orderBy: { createdAt: 'asc' }, take: LIMIT, include: { job: { select: { reference: true } } } });
        const done = rows.filter((x) => x.status === 'COMPLETED').reduce((s, x) => s + x.amountMinor, 0n);
        return { title: 'Refund report', subtitle: `${sub} Completed refunds: ${K(done)}`, columns: ['Requested', 'Job', 'Amount', 'Status', 'Reason', 'Provider reference'], right: [2],
          rows: rows.map((x) => [eat(x.createdAt), x.job.reference, K(x.amountMinor), x.status, x.reason, x.providerReference ?? '']) };
      }
      case 'monthly-revenue':
      case 'daily-summary': {
        const key = type === 'monthly-revenue' ? eatMonth : eatDay;
        const [pays, refunds, earns, paidOut] = await Promise.all([
          this.prisma.payment.findMany({ where: { status: 'SUCCEEDED', completedAt: between }, select: { completedAt: true, amountMinor: true }, take: LIMIT }),
          this.prisma.refund.findMany({ where: { status: 'COMPLETED', completedAt: between }, select: { completedAt: true, amountMinor: true }, take: LIMIT }),
          this.prisma.engineerEarning.findMany({ where: { createdAt: between }, select: { createdAt: true, commissionMinor: true, netMinor: true }, take: LIMIT }),
          this.prisma.payout.findMany({ where: { status: 'PAID', paidAt: between }, select: { paidAt: true, amountMinor: true }, take: LIMIT }),
        ]);
        const m = new Map<string, { n: number; received: bigint; refunded: bigint; commission: bigint; engineer: bigint; paidOut: bigint }>();
        const slot = (d: Date) => { const k = key(d); if (!m.has(k)) m.set(k, { n: 0, received: 0n, refunded: 0n, commission: 0n, engineer: 0n, paidOut: 0n }); return m.get(k)!; };
        pays.forEach((p) => { const s = slot(p.completedAt!); s.n++; s.received += p.amountMinor; });
        refunds.forEach((p) => { slot(p.completedAt!).refunded += p.amountMinor; });
        earns.forEach((e) => { const s = slot(e.createdAt); s.commission += e.commissionMinor; s.engineer += e.netMinor; });
        paidOut.forEach((p) => { slot(p.paidAt!).paidOut += p.amountMinor; });
        const monthly = type === 'monthly-revenue';
        return { title: monthly ? 'Monthly revenue report' : 'Daily transaction summary', subtitle: sub, columns: [monthly ? 'Month' : 'Day', 'Payments (count)', 'Payments received', 'Refunded', 'Commission earned', 'Engineer share', 'Paid out to engineers'], right: [1, 2, 3, 4, 5, 6],
          rows: [...m.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, String(v.n), K(v.received), K(v.refunded), K(v.commission), K(v.engineer), K(v.paidOut)]) };
      }
      case 'reconciliation': {
        const now = Date.now(); const ago = (h: number) => new Date(now - h * 3_600_000);
        const [pays, refunds, payouts, ledgerRows, noReceipt, mismatch, stuckPay, stuckRef, stuckOut] = await Promise.all([
          this.prisma.payment.aggregate({ where: { status: 'SUCCEEDED' }, _sum: { amountMinor: true } }),
          this.prisma.refund.aggregate({ where: { status: 'COMPLETED' }, _sum: { amountMinor: true } }),
          this.prisma.payout.aggregate({ where: { status: 'PAID' }, _sum: { amountMinor: true } }),
          this.prisma.ledgerEntry.groupBy({ by: ['direction'], where: { account: 'PROVIDER_CLEARING' }, _sum: { amountMinor: true } }),
          this.prisma.payment.count({ where: { status: 'SUCCEEDED', receiptNumber: null } }),
          this.prisma.payment.count({ where: { reconciliation: 'MISMATCH' } }),
          this.prisma.payment.count({ where: { status: 'INITIATED', createdAt: { lt: ago(1) } } }),
          this.prisma.refund.count({ where: { status: 'PROCESSING', createdAt: { lt: ago(24) } } }),
          this.prisma.payout.count({ where: { status: 'PROCESSING', createdAt: { lt: ago(24) } } }),
        ]);
        const expected = (pays._sum.amountMinor ?? 0n) - (refunds._sum.amountMinor ?? 0n) - (payouts._sum.amountMinor ?? 0n);
        const led = (ledgerRows.find((x) => x.direction === 'DEBIT')?._sum.amountMinor ?? 0n) - (ledgerRows.find((x) => x.direction === 'CREDIT')?._sum.amountMinor ?? 0n);
        const ok = (b: boolean) => (b ? 'OK' : 'INVESTIGATE');
        return { title: 'Payment reconciliation report', subtitle: `Generated ${eat(new Date())}. Compare the provider balance line with your payment provider portal.`, columns: ['Check', 'Value', 'Status'], right: [1],
          rows: [
            ['Confirmed payments received (KSh)', K(pays._sum.amountMinor ?? 0n), ''], ['Refunds completed (KSh)', K(refunds._sum.amountMinor ?? 0n), ''], ['Payouts paid (KSh)', K(payouts._sum.amountMinor ?? 0n), ''],
            ['Expected balance with provider (KSh)', K(expected), ''], ['Ledger balance, provider clearing (KSh)', K(led), ok(led === expected)], ['Difference (KSh)', K(led - expected), ok(led === expected)],
            ['Confirmed payments without a provider receipt number', String(noReceipt), ok(noReceipt === 0)], ['Payments with an amount mismatch', String(mismatch), ok(mismatch === 0)],
            ['Payments still unconfirmed after 1 hour', String(stuckPay), ok(stuckPay === 0)], ['Refunds in flight for more than 24 hours', String(stuckRef), ok(stuckRef === 0)], ['Payouts in flight for more than 24 hours', String(stuckOut), ok(stuckOut === 0)],
          ] };
      }
      default: throw new Error(`Unknown report ${type}`);
    }
  }

  async pdf(t: ReportTable): Promise<Buffer> {
    return render((doc) => {
      doc.fillColor('#0A1A3F').font('Helvetica-Bold').fontSize(18).text('A-IOT Technologies Limited');
      doc.fontSize(14).text(t.title).font('Helvetica').fontSize(9).fillColor('#5B6B8C').text(t.subtitle).text(`Generated ${eat(new Date())}`).moveDown(0.8);
      if (t.rows.length === 0) doc.fillColor('#000').fontSize(10).text('No records in this period.');
      else table(doc, t.columns, t.rows, { right: t.right, fontSize: 8 });
    }, { landscape: true });
  }
}

@ApiTags('admin-reports')
@Roles('ADMIN', 'SUPER_ADMIN')
@Controller('admin/reports')
export class ReportsController {
  constructor(private reports: ReportsService, private audit: AuditService) {}

  @Get() @RequirePermissions('reports.view')
  async run(@Query(new ZodPipe(reportQuerySchema)) q: z.infer<typeof reportQuerySchema>, @CurrentUser() admin: AuthUser, @Res({ passthrough: true }) res: Response) {
    const t = await this.reports.build(q.type, q.from, q.to);
    if (q.format === 'json') return t;
    await this.audit.log({ actorId: admin.id, action: 'report.exported', entityType: 'Report', metadata: { type: q.type, format: q.format, from: q.from ?? null, to: q.to ?? null, rows: t.rows.length } });
    const name = `aiot-${q.type}-${new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi' }).format(new Date())}`;
    const headers = { 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' };
    if (q.format === 'csv') { res.set({ ...headers, 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}.csv"` }); return new StreamableFile(Buffer.from(toCsv(t), 'utf8')); }
    res.set({ ...headers, 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${name}.pdf"` });
    return new StreamableFile(await this.reports.pdf(t));
  }
}

@Module({ controllers: [ReportsController], providers: [ReportsService] })
export class ReportsModule {}
