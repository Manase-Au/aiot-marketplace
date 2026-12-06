import test from 'node:test';
import assert from 'node:assert/strict';
import { kshToMinor, minorToKsh, formatKsh, computeDeposit, computeCommission, computeCommissionWhole, roundToShilling, minorToWholeKsh, percentOf } from '../src/money';

test('parses and prints KSh amounts without floats', () => {
  assert.equal(kshToMinor('10000'), 1_000_000n);
  assert.equal(kshToMinor('0.1'), 10n);
  assert.equal(minorToKsh(1_000_050n), '10000.50');
  assert.equal(formatKsh(123_456_789n), 'KSh 1,234,567.89');
  assert.throws(() => kshToMinor('10.123'));
  assert.throws(() => kshToMinor('-5'));
});

test('deposit: KSh 10,000 at 30% -> 3,000 deposit + 7,000 balance (spec example)', () => {
  const { deposit, balance } = computeDeposit(kshToMinor('10000'), 3000);
  assert.equal(minorToKsh(deposit), '3000.00');
  assert.equal(minorToKsh(balance), '7000.00');
});

test('commission: KSh 10,000 at 20% -> 2,000 A-IOT + 8,000 engineer (spec example)', () => {
  const { commission, engineerShare } = computeCommission(kshToMinor('10000'), 2000);
  assert.equal(minorToKsh(commission), '2000.00');
  assert.equal(minorToKsh(engineerShare), '8000.00');
});

test('splits always sum exactly to the total, even with awkward amounts', () => {
  for (const total of [1n, 7n, 999n, 1_000_001n, 33_333_333n]) {
    for (const bps of [0, 1, 333, 2000, 3333, 9999, 10000]) {
      const d = computeDeposit(total, bps);
      assert.equal(d.deposit + d.balance, total);
      const c = computeCommission(total, bps);
      assert.equal(c.commission + c.engineerShare, total);
    }
  }
});

test('rounds half-up and rejects invalid basis points', () => {
  assert.equal(percentOf(5n, 5000), 3n); // 2.5 -> 3
  assert.throws(() => percentOf(100n, -1));
  assert.throws(() => percentOf(100n, 10001));
  assert.throws(() => percentOf(100n, 12.5));
});

test('whole-shilling rounding for M-Pesa amounts', () => {
  assert.equal(roundToShilling(150n), 200n); assert.equal(roundToShilling(149n), 100n); assert.equal(roundToShilling(0n), 0n);
  assert.equal(minorToWholeKsh(300_000n), 3000);
  assert.throws(() => minorToWholeKsh(300_050n));
});

test('whole-shilling commission: both parts are whole shillings and sum to gross', () => {
  const { commission, engineerShare } = computeCommissionWhole(kshToMinor('10000'), 2000);
  assert.equal(minorToKsh(commission), '2000.00'); assert.equal(minorToKsh(engineerShare), '8000.00');
  for (const gross of ['1', '333', '10441', '99999']) for (const bps of [0, 1, 1250, 2000, 3333, 10000]) {
    const r = computeCommissionWhole(kshToMinor(gross), bps);
    assert.equal(r.commission % 100n, 0n); assert.equal(r.engineerShare % 100n, 0n); assert.equal(r.commission + r.engineerShare, kshToMinor(gross));
  }
  assert.throws(() => computeCommissionWhole(150n, 2000));
});
