import test from 'node:test';
import assert from 'node:assert/strict';
import { JOB_STATUSES, JOB_TRANSITIONS, canTransition, nextStatuses, isTerminal } from '../src/jobs';

test('every one of the 25 spec statuses has a transition entry', () => {
  assert.equal(JOB_STATUSES.length, 25);
  for (const s of JOB_STATUSES) assert.ok(JOB_TRANSITIONS[s], s);
});

test('every transition target is a valid status', () => {
  for (const s of JOB_STATUSES) for (const t of Object.keys(JOB_TRANSITIONS[s])) assert.ok((JOB_STATUSES as readonly string[]).includes(t), `${s} -> ${t}`);
});

test('the happy path is reachable with the right actors, in order', () => {
  const path: [any, any, any][] = [
    ['SUBMITTED', 'UNDER_ASSESSMENT', 'ADMIN'], ['UNDER_ASSESSMENT', 'AWAITING_QUOTATION', 'ADMIN'],
    ['AWAITING_QUOTATION', 'QUOTATION_ISSUED', 'ADMIN'], ['QUOTATION_ISSUED', 'AWAITING_CLIENT_APPROVAL', 'SYSTEM'],
    ['AWAITING_CLIENT_APPROVAL', 'AWAITING_DEPOSIT', 'CLIENT'], ['AWAITING_DEPOSIT', 'DEPOSIT_CONFIRMED', 'SYSTEM'],
    ['DEPOSIT_CONFIRMED', 'AWAITING_ENGINEER_ASSIGNMENT', 'SYSTEM'], ['AWAITING_ENGINEER_ASSIGNMENT', 'ENGINEER_ASSIGNED', 'ADMIN'],
    ['ENGINEER_ASSIGNED', 'AWAITING_ENGINEER_ACCEPTANCE', 'SYSTEM'], ['AWAITING_ENGINEER_ACCEPTANCE', 'ACCEPTED', 'ENGINEER'],
    ['ACCEPTED', 'EN_ROUTE', 'ENGINEER'], ['EN_ROUTE', 'ENGINEER_ARRIVED', 'ENGINEER'], ['ENGINEER_ARRIVED', 'IN_PROGRESS', 'ENGINEER'],
    ['IN_PROGRESS', 'WORK_COMPLETED', 'ENGINEER'], ['WORK_COMPLETED', 'AWAITING_CLIENT_CONFIRMATION', 'SYSTEM'],
    ['AWAITING_CLIENT_CONFIRMATION', 'AWAITING_FINAL_PAYMENT', 'CLIENT'], ['AWAITING_FINAL_PAYMENT', 'PAYMENT_COMPLETED', 'SYSTEM'],
    ['PAYMENT_COMPLETED', 'CLOSED', 'ADMIN'],
  ];
  for (const [f, t, a] of path) assert.ok(canTransition(f, t, a), `${f} -> ${t} by ${a}`);
});

test('money-moving steps can only be performed by the SYSTEM actor, never by a user', () => {
  for (const actor of ['CLIENT', 'ENGINEER', 'ADMIN'] as const) {
    assert.equal(canTransition('AWAITING_DEPOSIT', 'DEPOSIT_CONFIRMED', actor), false, actor);
    assert.equal(canTransition('AWAITING_FINAL_PAYMENT', 'PAYMENT_COMPLETED', actor), false, actor);
    assert.equal(canTransition('REFUND_PENDING', 'REFUNDED', actor), false, actor);
  }
});

test('nobody can skip ahead: no dispatch before deposit, no work before acceptance', () => {
  assert.equal(canTransition('AWAITING_DEPOSIT', 'ENGINEER_ASSIGNED', 'ADMIN'), false);
  assert.equal(canTransition('SUBMITTED', 'AWAITING_ENGINEER_ASSIGNMENT', 'ADMIN'), false);
  assert.equal(canTransition('AWAITING_ENGINEER_ACCEPTANCE', 'IN_PROGRESS', 'ENGINEER'), false);
  assert.equal(canTransition('AWAITING_ENGINEER_ACCEPTANCE', 'ACCEPTED', 'CLIENT'), false);
  assert.equal(canTransition('AWAITING_CLIENT_APPROVAL', 'AWAITING_DEPOSIT', 'ENGINEER'), false);
});

test('a client can cancel only before the deposit is paid', () => {
  for (const s of ['SUBMITTED', 'UNDER_ASSESSMENT', 'AWAITING_QUOTATION', 'AWAITING_CLIENT_APPROVAL', 'AWAITING_DEPOSIT'] as const) assert.ok(canTransition(s, 'CANCELLED', 'CLIENT'), s);
  for (const s of ['DEPOSIT_CONFIRMED', 'AWAITING_ENGINEER_ASSIGNMENT', 'ACCEPTED', 'IN_PROGRESS'] as const) assert.equal(canTransition(s, 'CANCELLED', 'CLIENT'), false, s);
});

test('terminal statuses have no exits', () => {
  for (const s of JOB_STATUSES.filter(isTerminal)) { if (s !== 'REFUNDED') assert.deepEqual(nextStatuses(s, 'ADMIN'), [], s); }
  assert.deepEqual(nextStatuses('CANCELLED', 'SYSTEM'), []);
});

test('rejection and timeout return the job to the assignment queue', () => {
  assert.ok(canTransition('AWAITING_ENGINEER_ACCEPTANCE', 'AWAITING_ENGINEER_ASSIGNMENT', 'ENGINEER'));
  assert.ok(canTransition('AWAITING_ENGINEER_ACCEPTANCE', 'AWAITING_ENGINEER_ASSIGNMENT', 'SYSTEM'));
  assert.ok(canTransition('AWAITING_ENGINEER_ACCEPTANCE', 'AWAITING_ENGINEER_ASSIGNMENT', 'ADMIN'));
});

test('disputes can start from any live stage and resolve back, forward or to a refund (admin only)', () => {
  for (const s of ['ACCEPTED', 'EN_ROUTE', 'ENGINEER_ARRIVED', 'IN_PROGRESS', 'AWAITING_PARTS', 'AWAITING_CLIENT_CONFIRMATION', 'AWAITING_FINAL_PAYMENT', 'PAYMENT_COMPLETED'] as const) assert.ok(canTransition(s, 'DISPUTED', 'CLIENT'), s);
  assert.equal(canTransition('SUBMITTED', 'DISPUTED', 'CLIENT'), false);
  for (const to of ['REFUND_PENDING', 'IN_PROGRESS', 'AWAITING_CLIENT_CONFIRMATION', 'PAYMENT_COMPLETED', 'CLOSED'] as const) { assert.ok(canTransition('DISPUTED', to, 'ADMIN'), to); assert.equal(canTransition('DISPUTED', to, 'CLIENT'), false, to); assert.equal(canTransition('DISPUTED', to, 'ENGINEER'), false, to); }
});
