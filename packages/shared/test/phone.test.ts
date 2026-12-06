import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeKenyanPhone } from '../src/phone';

test('normalises common Kenyan formats to E.164', () => {
  assert.equal(normalizeKenyanPhone('0712 345 678'), '+254712345678');
  assert.equal(normalizeKenyanPhone('0112345678'), '+254112345678');
  assert.equal(normalizeKenyanPhone('254712345678'), '+254712345678');
  assert.equal(normalizeKenyanPhone('+254-712-345-678'), '+254712345678');
});

test('rejects invalid numbers', () => {
  for (const bad of ['', '12345', '0212345678', '+255712345678', '07123456789', 'abc']) {
    assert.equal(normalizeKenyanPhone(bad), null, bad);
  }
});
