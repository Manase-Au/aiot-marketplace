import { formatKsh, jobStatusLabel } from '@aiot/shared';

export { jobStatusLabel };

/** API money arrives as decimal strings of minor units (KSh cents). */
export const ksh = (minor: string | number | bigint) => formatKsh(BigInt(minor));

export const statusTone = (s: string): string => {
  if (['CANCELLED', 'REFUNDED', 'DISPUTED', 'REFUND_PENDING'].includes(s)) return 'bg-red-50 text-red-800';
  if (['CLOSED', 'PAYMENT_COMPLETED', 'WORK_COMPLETED'].includes(s)) return 'bg-emerald-50 text-emerald-800';
  if (['AWAITING_CLIENT_APPROVAL', 'AWAITING_DEPOSIT', 'AWAITING_FINAL_PAYMENT', 'AWAITING_CLIENT_CONFIRMATION'].includes(s)) return 'bg-amber-50 text-amber-800';
  return 'bg-electric-100 text-navy-900';
};

/** What the client should expect next, in plain language. */
export const clientNextStep: Record<string, string> = {
  SUBMITTED: 'A-IOT will review your request shortly.',
  UNDER_ASSESSMENT: 'We are assessing your request and preparing a quotation.',
  AWAITING_QUOTATION: 'We are preparing your quotation.',
  AWAITING_CLIENT_APPROVAL: 'Review the quotation below and accept or reject it.',
  AWAITING_DEPOSIT: 'Quotation accepted. Pay the deposit by M-Pesa below. An engineer is only dispatched once the payment is confirmed.',
  DEPOSIT_CONFIRMED: 'Deposit confirmed. We are finding the right engineer.',
  AWAITING_ENGINEER_ASSIGNMENT: 'We are finding the right engineer.',
  AWAITING_ENGINEER_ACCEPTANCE: 'An engineer has been offered your job and has been asked to confirm.',
  ACCEPTED: 'Your engineer has accepted and will be in touch.',
  EN_ROUTE: 'Your engineer is on the way.',
  ENGINEER_ARRIVED: 'Your engineer has arrived.',
  IN_PROGRESS: 'Work is in progress.',
  AWAITING_PARTS: 'Work is paused while parts or materials are sourced.',
  AWAITING_CLIENT_CONFIRMATION: 'Your engineer says the work is done. Review the report below and confirm, or tell us what is wrong.',
  AWAITING_FINAL_PAYMENT: 'Thank you for confirming. Pay the remaining balance by M-Pesa below.',
  PAYMENT_COMPLETED: 'Paid in full. Thank you.',
  DISPUTED: 'You reported a problem. An A-IOT administrator is looking into it and will contact you.',
  REFUND_PENDING: 'A refund is being arranged.',
  REFUNDED: 'Your payment has been refunded.',
};

export interface JobSummary { id: string; reference: string; title: string; status: string; severity: string; isUrgent: boolean; county: string; subCounty: string; createdAt: string; subcategory: { name: string; category: { name: string } } }
export interface Paged<T> { total: number; page: number; pageSize: number; items: T[] }

export interface QuoteItem { id: string; kind: string; description: string; quantity: number; unitPriceMinor: string; lineTotalMinor: string }
export interface Quotation {
  id: string; number: string; kind: 'INITIAL' | 'VARIATION'; status: 'ISSUED' | 'ACCEPTED' | 'REJECTED' | 'EXPIRED'; version: number;
  subtotalMinor: string; discountMinor: string; taxBps: number; taxMinor: string; roundingMinor: string; totalMinor: string; depositBps: number; depositMinor: string; balanceMinor: string;
  validUntil: string; notes: string | null; reason: string | null; decisionNote: string | null; issuedAt: string;
  items: QuoteItem[]; clarifications: { id: string; authorRole: string; message: string; createdAt: string }[];
}

export function QuoteTable({ q }: { q: Quotation }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[420px] text-left text-sm">
        <thead className="border-b border-line text-navy-900"><tr><th className="py-2">Item</th><th className="py-2 text-right">Qty</th><th className="py-2 text-right">Unit</th><th className="py-2 text-right">Amount</th></tr></thead>
        <tbody>
          {q.items.map((i) => <tr key={i.id} className="border-b border-line"><td className="py-2">{i.description} <span className="text-xs text-slate-500">({i.kind.toLowerCase()})</span></td><td className="py-2 text-right">{i.quantity}</td><td className="py-2 text-right">{ksh(i.unitPriceMinor)}</td><td className="py-2 text-right">{ksh(i.lineTotalMinor)}</td></tr>)}
        </tbody>
        <tfoot className="text-right">
          <tr><td colSpan={3} className="pt-3">Subtotal</td><td className="pt-3">{ksh(q.subtotalMinor)}</td></tr>
          {BigInt(q.discountMinor) > 0n && <tr><td colSpan={3}>Discount</td><td>-{ksh(q.discountMinor)}</td></tr>}
          {q.taxBps > 0 && <tr><td colSpan={3}>Tax ({q.taxBps / 100}%)</td><td>{ksh(q.taxMinor)}</td></tr>}
          {BigInt(q.roundingMinor ?? 0) > 0n && <tr><td colSpan={3}>Rounding to a whole shilling</td><td>{ksh(q.roundingMinor)}</td></tr>}
          <tr className="font-bold text-navy-900"><td colSpan={3} className="pt-1">Total</td><td className="pt-1">{ksh(q.totalMinor)}</td></tr>
          {q.kind === 'INITIAL' && <>
            <tr><td colSpan={3}>Deposit ({q.depositBps / 100}%)</td><td>{ksh(q.depositMinor)}</td></tr>
            <tr><td colSpan={3}>Balance after completion</td><td>{ksh(q.balanceMinor)}</td></tr>
          </>}
        </tfoot>
      </table>
    </div>
  );
}
