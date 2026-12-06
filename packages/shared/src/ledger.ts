import { Minor } from './money';

/**
 * Internal accounting ledger. It records what happened so that money can be traced and reconciled.
 * It is NOT a regulated payment service and does not itself hold or move funds: real money moves only through the
 * authorised payment provider.
 */
export const LEDGER_ACCOUNTS = [
  'PROVIDER_CLEARING',   // asset: money sitting with the payment provider on A-IOT's behalf
  'CUSTOMER_FUNDS',      // liability: received for jobs whose revenue/payables are not yet recognised
  'AIOT_REVENUE',        // A-IOT commission
  'ENGINEER_PAYABLE',    // liability: owed to engineers, not yet paid out
  'PROVIDER_FEES',       // expense: fees charged by the provider (recorded when known)
] as const;
export type LedgerAccount = (typeof LEDGER_ACCOUNTS)[number];
export type Direction = 'DEBIT' | 'CREDIT';
export interface LedgerLine { account: LedgerAccount; direction: Direction; amountMinor: Minor }

export const LEDGER_TYPES = ['CUSTOMER_PAYMENT', 'REVENUE_RECOGNISED', 'REFUND', 'SETTLED_REFUND', 'PAYOUT', 'PROVIDER_FEE'] as const;
export type LedgerType = (typeof LEDGER_TYPES)[number];

const line = (account: LedgerAccount, direction: Direction, amountMinor: Minor): LedgerLine => ({ account, direction, amountMinor });

/** A posting must have equal debits and credits, positive amounts, and at least two lines. */
export function isBalanced(lines: LedgerLine[]): boolean {
  if (lines.length < 2 || lines.some((l) => l.amountMinor <= 0n)) return false;
  const sum = (d: Direction) => lines.filter((l) => l.direction === d).reduce((s, l) => s + l.amountMinor, 0n);
  return sum('DEBIT') === sum('CREDIT');
}

/** Customer payment confirmed by the provider. */
export const paymentReceived = (amount: Minor): LedgerLine[] => [line('PROVIDER_CLEARING', 'DEBIT', amount), line('CUSTOMER_FUNDS', 'CREDIT', amount)];

/** Job fully paid: split the customer's money into A-IOT revenue and the engineer's payable. */
export const revenueRecognised = (gross: Minor, commission: Minor, engineerShare: Minor): LedgerLine[] => {
  if (commission + engineerShare !== gross) throw new Error('commission + engineer share must equal gross');
  return [line('CUSTOMER_FUNDS', 'DEBIT', gross), ...(commission > 0n ? [line('AIOT_REVENUE', 'CREDIT', commission)] : []), ...(engineerShare > 0n ? [line('ENGINEER_PAYABLE', 'CREDIT', engineerShare)] : [])];
};

/** Refund of customer money that has not yet been recognised as revenue. */
export const refundCompleted = (amount: Minor): LedgerLine[] => [line('CUSTOMER_FUNDS', 'DEBIT', amount), line('PROVIDER_CLEARING', 'CREDIT', amount)];

/** Engineer payout confirmed paid by the provider. */
export const payoutPaid = (amount: Minor): LedgerLine[] => [line('ENGINEER_PAYABLE', 'DEBIT', amount), line('PROVIDER_CLEARING', 'CREDIT', amount)];

export const providerFee = (amount: Minor): LedgerLine[] => [line('PROVIDER_FEES', 'DEBIT', amount), line('PROVIDER_CLEARING', 'CREDIT', amount)];

/** Net balance of each account (debits positive for PROVIDER_CLEARING / PROVIDER_FEES, credits positive for the rest). */
export function accountBalances(entries: LedgerLine[]): Record<LedgerAccount, Minor> {
  const out = Object.fromEntries(LEDGER_ACCOUNTS.map((a) => [a, 0n])) as Record<LedgerAccount, Minor>;
  for (const e of entries) {
    const debitNormal = e.account === 'PROVIDER_CLEARING' || e.account === 'PROVIDER_FEES';
    out[e.account] += (e.direction === 'DEBIT') === debitNormal ? e.amountMinor : -e.amountMinor;
  }
  return out;
}

/**
 * Refund of a job that was already settled: the customer's money comes back out of A-IOT's commission and out of the
 * engineer's (still unpaid) payable balance, in the same proportions they were split.
 */
export const settledRefund = (amount: Minor, commissionPart: Minor, engineerPart: Minor): LedgerLine[] => {
  if (commissionPart + engineerPart !== amount) throw new Error('commission part + engineer part must equal the refund');
  return [...(commissionPart > 0n ? [line('AIOT_REVENUE', 'DEBIT', commissionPart)] : []), ...(engineerPart > 0n ? [line('ENGINEER_PAYABLE', 'DEBIT', engineerPart)] : []), line('PROVIDER_CLEARING', 'CREDIT', amount)];
};
