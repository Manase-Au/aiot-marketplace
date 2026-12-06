import test from 'node:test';
import assert from 'node:assert/strict';
import { isBalanced, paymentReceived, revenueRecognised, refundCompleted, payoutPaid, providerFee, accountBalances, LedgerLine } from '../src/ledger';
import { kshToMinor } from '../src/money';

const K = kshToMinor;

test('every posting builder produces a balanced posting', () => {
  for (const p of [paymentReceived(K('3000')), revenueRecognised(K('10000'), K('2000'), K('8000')), refundCompleted(K('3000')), payoutPaid(K('8000')), providerFee(K('25'))]) assert.ok(isBalanced(p));
});

test('unbalanced, empty, zero and negative postings are rejected', () => {
  assert.equal(isBalanced([]), false);
  assert.equal(isBalanced([{ account: 'PROVIDER_CLEARING', direction: 'DEBIT', amountMinor: 100n }]), false);
  assert.equal(isBalanced([{ account: 'PROVIDER_CLEARING', direction: 'DEBIT', amountMinor: 100n }, { account: 'CUSTOMER_FUNDS', direction: 'CREDIT', amountMinor: 99n }]), false);
  assert.equal(isBalanced([{ account: 'PROVIDER_CLEARING', direction: 'DEBIT', amountMinor: 0n }, { account: 'CUSTOMER_FUNDS', direction: 'CREDIT', amountMinor: 0n }]), false);
});

test('recognition refuses amounts that do not add up', () => {
  assert.throws(() => revenueRecognised(K('10000'), K('2000'), K('7999')));
});

test('spec example: a KSh 10,000 job (30% deposit, 20% commission) ends with the right balances', () => {
  const entries: LedgerLine[] = [
    ...paymentReceived(K('3000')),                       // deposit
    ...paymentReceived(K('7000')),                       // final payment
    ...revenueRecognised(K('10000'), K('2000'), K('8000')),
    ...payoutPaid(K('8000')),                            // engineer paid out
  ];
  const b = accountBalances(entries);
  assert.equal(b.PROVIDER_CLEARING, K('2000'));         // only A-IOT's commission remains with the provider
  assert.equal(b.CUSTOMER_FUNDS, 0n);
  assert.equal(b.AIOT_REVENUE, K('2000'));
  assert.equal(b.ENGINEER_PAYABLE, 0n);
});

test('a refund of an unrecognised deposit returns the books to zero', () => {
  const b = accountBalances([...paymentReceived(K('3000')), ...refundCompleted(K('3000'))]);
  assert.equal(b.PROVIDER_CLEARING, 0n); assert.equal(b.CUSTOMER_FUNDS, 0n);
});

test('zero commission recognises everything to the engineer', () => {
  const p = revenueRecognised(K('500'), 0n, K('500'));
  assert.ok(isBalanced(p)); assert.equal(p.length, 2);
});

import { settledRefund } from '../src/ledger';
import { proportionalRefundSplit } from '../src/money';

test('a settled refund comes out of commission and engineer payable in proportion and balances the books', () => {
  const entries: LedgerLine[] = [...paymentReceived(K('10000')), ...revenueRecognised(K('10000'), K('2000'), K('8000')), ...settledRefund(K('5000'), K('1000'), K('4000'))];
  assert.ok(isBalanced(settledRefund(K('5000'), K('1000'), K('4000'))));
  const b = accountBalances(entries);
  assert.equal(b.PROVIDER_CLEARING, K('5000')); assert.equal(b.AIOT_REVENUE, K('1000')); assert.equal(b.ENGINEER_PAYABLE, K('4000')); assert.equal(b.CUSTOMER_FUNDS, 0n);
  assert.throws(() => settledRefund(K('5000'), K('1000'), K('3999')));
});

test('proportional refund split: whole shillings, never exceeds either side, always sums to the refund', () => {
  assert.deepEqual(proportionalRefundSplit(K('5000'), K('10000'), K('2000')), { commissionPart: K('1000'), engineerPart: K('4000') });
  assert.deepEqual(proportionalRefundSplit(K('10000'), K('10000'), K('2000')), { commissionPart: K('2000'), engineerPart: K('8000') });
  for (const refund of ['1', '333', '4999', '10000']) for (const commission of ['0', '1', '1999', '2000', '10000']) {
    const r = proportionalRefundSplit(K(refund), K('10000'), K(commission));
    assert.equal(r.commissionPart + r.engineerPart, K(refund)); assert.equal(r.commissionPart % 100n, 0n); assert.ok(r.commissionPart <= K(commission)); assert.ok(r.engineerPart >= 0n);
  }
});
