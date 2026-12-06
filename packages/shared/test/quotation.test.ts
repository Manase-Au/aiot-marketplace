import test from 'node:test';
import assert from 'node:assert/strict';
import { computeQuote } from '../src/quotation';
import { kshToMinor, minorToKsh } from '../src/money';

const item = (kind: any, qty: number, price: string) => ({ kind, description: 'x', quantity: qty, unitPriceMinor: kshToMinor(price) });

test('totals: labour + materials + transport, 16% tax, 30% deposit', () => {
  const q = computeQuote([item('LABOUR', 4, '1500'), item('MATERIALS', 2, '1250.50'), item('TRANSPORT', 1, '500')], { taxBps: 1600, depositBps: 3000 });
  assert.equal(minorToKsh(q.subtotalMinor), '9001.00');
  assert.equal(minorToKsh(q.taxMinor), '1440.16');
  assert.equal(minorToKsh(q.roundingMinor), '0.84');            // rounded UP to a whole shilling for M-Pesa
  assert.equal(minorToKsh(q.totalMinor), '10442.00');
  assert.equal(minorToKsh(q.depositMinor), '3133.00');          // 30% = 3132.60, rounded to nearest shilling
  assert.equal(q.depositMinor + q.balanceMinor, q.totalMinor);
  assert.equal(q.totalMinor % 100n, 0n);
});

test('spec example: a KSh 10,000 quotation at 30% deposit leaves a 7,000 balance', () => {
  const q = computeQuote([item('LABOUR', 1, '10000')], { depositBps: 3000 });
  assert.equal(minorToKsh(q.depositMinor), '3000.00');
  assert.equal(minorToKsh(q.balanceMinor), '7000.00');
});

test('discount applies before tax', () => {
  const q = computeQuote([item('LABOUR', 1, '10000')], { discountMinor: kshToMinor('1000'), taxBps: 1600, depositBps: 3000 });
  assert.equal(minorToKsh(q.taxableMinor), '9000.00');
  assert.equal(minorToKsh(q.taxMinor), '1440.00');
  assert.equal(minorToKsh(q.totalMinor), '10440.00');
});

test('rejects empty quotes, bad quantities, negative prices and over-large discounts', () => {
  assert.throws(() => computeQuote([], { depositBps: 3000 }));
  assert.throws(() => computeQuote([item('LABOUR', 0, '100')], { depositBps: 3000 }));
  assert.throws(() => computeQuote([item('LABOUR', 1.5, '100')], { depositBps: 3000 }));
  assert.throws(() => computeQuote([{ ...item('LABOUR', 1, '1'), unitPriceMinor: -1n }], { depositBps: 3000 }));
  assert.throws(() => computeQuote([item('LABOUR', 1, '100')], { discountMinor: kshToMinor('100.01'), depositBps: 3000 }));
});

test('a variation (0% deposit) puts the whole amount in the balance', () => {
  const q = computeQuote([item('ADDITIONAL', 1, '2500')], { depositBps: 0 });
  assert.equal(q.depositMinor, 0n);
  assert.equal(q.balanceMinor, q.totalMinor);
});

test('every total, deposit and balance is a whole number of shillings, whatever the inputs', () => {
  for (const price of ['1', '99.99', '1234.57', '0.01']) for (const qty of [1, 3, 7]) for (const tax of [0, 1600, 1650]) for (const dep of [0, 3333, 5000, 10000]) {
    const q = computeQuote([item('LABOUR', qty, price)], { taxBps: tax, depositBps: dep });
    assert.equal(q.totalMinor % 100n, 0n); assert.equal(q.depositMinor % 100n, 0n); assert.equal(q.balanceMinor % 100n, 0n);
    assert.equal(q.depositMinor + q.balanceMinor, q.totalMinor); assert.ok(q.balanceMinor >= 0n);
  }
});
