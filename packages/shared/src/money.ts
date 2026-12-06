/**
 * Money is ALWAYS handled as integer minor units (cents of a Kenyan shilling) - never floats.
 * Percentages are expressed in basis points (1% = 100 bps) so that all arithmetic stays integral.
 */
export type Minor = bigint;

/** "1500.50" -> 150050n. Accepts at most two decimals. */
export function kshToMinor(value: string): Minor {
  if (!/^\d+(\.\d{1,2})?$/.test(value)) throw new Error(`Invalid KSh amount: ${value}`);
  const [whole, frac = ''] = value.split('.');
  return BigInt(whole) * 100n + BigInt(frac.padEnd(2, '0'));
}

export function minorToKsh(minor: Minor): string {
  const negative = minor < 0n;
  const abs = negative ? -minor : minor;
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, '0');
  return `${negative ? '-' : ''}${whole.toString()}.${frac}`;
}

/** Formats as "KSh 10,000.00". */
export function formatKsh(minor: Minor): string {
  const [whole, frac] = minorToKsh(minor).split('.');
  const sign = whole.startsWith('-') ? '-' : '';
  const digits = sign ? whole.slice(1) : whole;
  return `KSh ${sign}${digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${frac}`;
}

/** amount * bps / 10_000, rounded half-up to the nearest minor unit. */
export function percentOf(amount: Minor, bps: number): Minor {
  if (!Number.isInteger(bps) || bps < 0 || bps > 10_000) throw new Error('bps must be an integer 0..10000');
  return (amount * BigInt(bps) + 5_000n) / 10_000n;
}

/** Deposit + balance always sum exactly to the total. */
export function computeDeposit(total: Minor, depositBps: number): { deposit: Minor; balance: Minor } {
  const deposit = percentOf(total, depositBps);
  return { deposit, balance: total - deposit };
}

/** Platform commission + engineer share always sum exactly to the gross amount. */
export function computeCommission(gross: Minor, commissionBps: number): { commission: Minor; engineerShare: Minor } {
  const commission = percentOf(gross, commissionBps);
  return { commission, engineerShare: gross - commission };
}

/** M-Pesa moves whole shillings only, so every amount a customer pays or an engineer receives is a whole-KSh multiple of 100 minor units. */
export const SHILLING: Minor = 100n;
export const isWholeShilling = (m: Minor): boolean => m % SHILLING === 0n;
/** Nearest whole shilling, halves round up. */
export const roundToShilling = (m: Minor): Minor => ((m + 50n) / SHILLING) * SHILLING;
export const minorToWholeKsh = (m: Minor): number => {
  if (!isWholeShilling(m)) throw new Error('Amount is not a whole number of shillings');
  return Number(m / SHILLING);
};

/** Commission rounded to a whole shilling so the engineer's share stays payable by M-Pesa. Both parts always sum to `gross`. */
export function computeCommissionWhole(gross: Minor, commissionBps: number): { commission: Minor; engineerShare: Minor } {
  if (!isWholeShilling(gross)) throw new Error('Gross must be a whole number of shillings');
  const commission = roundToShilling(percentOf(gross, commissionBps));
  return { commission, engineerShare: gross - commission };
}

/** Splits `refund` between commission and engineer in proportion to the original split. Whole shillings; parts sum exactly to the refund. */
export function proportionalRefundSplit(refund: Minor, gross: Minor, commission: Minor): { commissionPart: Minor; engineerPart: Minor } {
  if (gross <= 0n) throw new Error('gross must be positive');
  const raw = (refund * commission * 2n + gross) / (gross * 2n);          // round-half-up of refund * commission / gross
  let commissionPart = roundToShilling(raw);
  if (commissionPart > refund) commissionPart = refund;
  if (commissionPart > commission) commissionPart = commission;
  return { commissionPart, engineerPart: refund - commissionPart };
}
