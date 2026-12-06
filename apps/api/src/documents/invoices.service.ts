import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { formatKsh } from '@aiot/shared';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../jobs/settings.service';
import { eat, eatDate, letterhead, render, table } from './pdf.util';

const nairobiYear = () => Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi', year: 'numeric' }).format(new Date()));
const K = (m: bigint) => formatKsh(m);

@Injectable()
export class InvoicesService {
  constructor(private prisma: PrismaService, private settings: SettingsService) {}

  private async company() {
    const c = await this.settings.company();
    return { legalName: 'A-IOT Technologies Limited', ...c };   // KRA PIN, address, phone and email appear only if an administrator has configured them
  }

  /** An invoice exists only for a job that has been paid in full. The number is assigned once, on first request, from a gap-free per-year counter. */
  async invoicePdf(jobId: string, viewer: { id: string; role: string }): Promise<{ filename: string; pdf: Buffer }> {
    const job = await this.prisma.serviceRequest.findFirst({
      where: { id: jobId, deletedAt: null, ...(viewer.role === 'CLIENT' ? { clientId: viewer.id } : {}) },
      include: { client: { include: { clientProfile: { include: { corporateAccount: true } } } }, subcategory: { include: { category: true } }, earning: true,
        quotations: { where: { status: 'ACCEPTED' }, orderBy: { issuedAt: 'asc' }, include: { items: { orderBy: { sortOrder: 'asc' } } } },
        payments: { where: { status: 'SUCCEEDED' }, orderBy: { completedAt: 'asc' } } },
    });
    if (!job) throw new NotFoundException('Job not found');
    if (!job.earning) throw new ConflictException('An invoice is available once the job has been paid in full.');

    let invoice = await this.prisma.invoice.findUnique({ where: { jobId } });
    if (!invoice) {
      invoice = await this.prisma.$transaction(async (tx) => {
        const year = nairobiYear();
        const rows = await tx.$queryRaw<{ lastValue: number }[]>(Prisma.sql`INSERT INTO "InvoiceCounter" ("year", "lastValue") VALUES (${year}, 1) ON CONFLICT ("year") DO UPDATE SET "lastValue" = "InvoiceCounter"."lastValue" + 1 RETURNING "lastValue"`);
        return tx.invoice.create({ data: { number: `INV-${year}-${String(rows[0].lastValue).padStart(6, '0')}`, jobId, clientId: job.clientId, totalMinor: job.quotations.reduce((s, q) => s + q.totalMinor, 0n) } });
      }).catch(async (e) => { const again = await this.prisma.invoice.findUnique({ where: { jobId } }); if (again) return again; throw e; });
    }

    const company = await this.company();
    const billTo = job.client.clientProfile?.corporateAccount?.companyName ?? job.client.fullName;
    const paid = job.payments.reduce((s, p) => s + p.amountMinor, 0n);
    const pdf = await render((doc) => {
      letterhead(doc, company, 'Tax invoice', [['Invoice no.', invoice!.number], ['Date', eatDate(invoice!.issuedAt)], ['Job reference', job.reference], ['Billed to', billTo], ['Email', job.client.email]]);
      doc.fontSize(10).text(`${job.subcategory.category.name}: ${job.subcategory.name}`).text(job.title).moveDown(1);
      for (const q of job.quotations) {
        doc.font('Helvetica-Bold').fontSize(10).text(`${q.kind === 'VARIATION' ? 'Additional work' : 'Quotation'} ${q.number}`).font('Helvetica').moveDown(0.3);
        table(doc, ['Description', 'Qty', 'Unit price', 'Amount'], q.items.map((i) => [i.description, String(i.quantity), K(i.unitPriceMinor), K(i.lineTotalMinor)]), { widths: [0.5, 0.1, 0.2, 0.2], right: [1, 2, 3] });
        doc.moveDown(0.3).fontSize(9);
        const line = (k: string, v: string) => doc.text(`${k}:  ${v}`, { align: 'right' });
        line('Subtotal', K(q.subtotalMinor)); if (q.discountMinor > 0n) line('Discount', `-${K(q.discountMinor)}`); if (q.taxBps > 0) line(`Tax (${q.taxBps / 100}%)`, K(q.taxMinor)); if (q.roundingMinor > 0n) line('Rounding', K(q.roundingMinor));
        doc.font('Helvetica-Bold').text(`Total:  ${K(q.totalMinor)}`, { align: 'right' }).font('Helvetica').moveDown(1);
      }
      doc.font('Helvetica-Bold').fontSize(11).text(`Invoice total: ${K(invoice!.totalMinor)}`, { align: 'right' }).moveDown(0.5);
      doc.font('Helvetica').fontSize(10).text('Payments received', { underline: true }).moveDown(0.3);
      table(doc, ['Date', 'Type', 'Receipt', 'Amount'], job.payments.map((p) => [eat(p.completedAt ?? p.createdAt), p.purpose === 'DEPOSIT' ? 'Deposit' : 'Final payment', p.receiptNumber ?? '', K(p.amountMinor)]), { widths: [0.3, 0.25, 0.25, 0.2], right: [3] });
      doc.moveDown(0.5).font('Helvetica-Bold').fontSize(11).text(`Paid: ${K(paid)}     Balance due: ${K(invoice!.totalMinor - paid)}`, { align: 'right' });
      doc.moveDown(2).font('Helvetica').fontSize(8).fillColor('#5B6B8C').text('Thank you for choosing A-IOT. Amounts are in Kenyan shillings (KSh). Times are East Africa Time.');
    });
    return { filename: `${invoice.number}.pdf`, pdf };
  }

  /** A receipt for one confirmed payment, quoting the payment provider's own receipt number. */
  async receiptPdf(paymentId: string, viewer: { id: string; role: string }): Promise<{ filename: string; pdf: Buffer }> {
    const p = await this.prisma.payment.findFirst({ where: { id: paymentId, status: 'SUCCEEDED', ...(viewer.role === 'CLIENT' ? { job: { clientId: viewer.id } } : {}) }, include: { job: { include: { client: true } } } });
    if (!p) throw new NotFoundException('Receipt not found');
    const company = await this.company();
    const masked = `${p.phone.slice(0, 6)}***${p.phone.slice(-3)}`;
    const pdf = await render((doc) => {
      letterhead(doc, company, 'Payment receipt', [['Provider receipt', p.receiptNumber ?? 'pending confirmation from provider'], ['Date', eat(p.completedAt ?? p.createdAt)], ['Job reference', p.job.reference], ['Received from', p.job.client.fullName], ['Paid from', `${masked} (M-Pesa)`]]);
      doc.fontSize(11).text(p.purpose === 'DEPOSIT' ? 'Deposit for' : 'Final payment for').font('Helvetica-Bold').text(p.job.title).moveDown(1);
      doc.fontSize(20).fillColor('#0A1A3F').text(K(p.amountMinor), { align: 'left' });
      doc.moveDown(2).font('Helvetica').fontSize(8).fillColor('#5B6B8C').text('This receipt confirms a payment recorded by A-IOT after verification with the payment provider.');
    });
    return { filename: `receipt-${p.receiptNumber ?? p.id.slice(0, 8)}.pdf`, pdf };
  }
}
