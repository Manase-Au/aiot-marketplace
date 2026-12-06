import { Minor, percentOf, roundToShilling } from './money';

export const QUOTE_ITEM_KINDS = ['LABOUR', 'DIAGNOSTIC', 'MATERIALS', 'EQUIPMENT', 'TRANSPORT', 'ADDITIONAL'] as const;
export type QuoteItemKind = (typeof QUOTE_ITEM_KINDS)[number];

export interface QuoteItemInput { kind: QuoteItemKind; description: string; quantity: number; unitPriceMinor: Minor }

export interface QuoteTotals {
  lines: { lineTotalMinor: Minor }[];
  subtotalMinor: Minor; discountMinor: Minor; taxableMinor: Minor; taxMinor: Minor; roundingMinor: Minor;
  totalMinor: Minor; depositMinor: Minor; balanceMinor: Minor;
}

/**
 * All integer arithmetic. Order: subtotal - discount = taxable; tax = taxable * taxBps; the total is then rounded UP to a
 * whole shilling (shown as an explicit "rounding" amount) because M-Pesa moves whole shillings only.
 * deposit = total * depositBps rounded to the nearest shilling; balance = total - deposit (they always sum exactly to the total).
 */
export function computeQuote(items: QuoteItemInput[], opts: { discountMinor?: Minor; taxBps?: number; depositBps: number }): QuoteTotals {
  if (items.length === 0) throw new Error('A quotation needs at least one line item');
  const lines = items.map((i) => {
    if (!Number.isInteger(i.quantity) || i.quantity < 1) throw new Error('Quantity must be a whole number of at least 1');
    if (i.unitPriceMinor < 0n) throw new Error('Unit price cannot be negative');
    return { lineTotalMinor: BigInt(i.quantity) * i.unitPriceMinor };
  });
  const subtotalMinor = lines.reduce((s, l) => s + l.lineTotalMinor, 0n);
  const discountMinor = opts.discountMinor ?? 0n;
  if (discountMinor < 0n || discountMinor > subtotalMinor) throw new Error('Discount cannot be negative or exceed the subtotal');
  const taxableMinor = subtotalMinor - discountMinor;
  const taxMinor = percentOf(taxableMinor, opts.taxBps ?? 0);
  const rawTotal = taxableMinor + taxMinor;
  const roundingMinor = (100n - (rawTotal % 100n)) % 100n;
  const totalMinor = rawTotal + roundingMinor;
  const depositMinor = roundToShilling(percentOf(totalMinor, opts.depositBps));
  return { lines, subtotalMinor, discountMinor, taxableMinor, taxMinor, roundingMinor, totalMinor, depositMinor, balanceMinor: totalMinor - depositMinor };
}
