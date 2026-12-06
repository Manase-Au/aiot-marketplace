/**
 * Phase 3 end-to-end: deposit, callbacks, completion, final payment, commission, payout and refund.
 * Uses the sandbox provider (local simulator, refused in production). Needs a migrated + seeded Postgres and the SQL in docs/SQL-NOTES.md.
 */
import 'dotenv/config';
import { randomBytes } from 'crypto';
process.env.JWT_ACCESS_SECRET ||= 'e2e-secret-'.padEnd(40, 'x');
process.env.DATA_ENCRYPTION_KEY ||= randomBytes(32).toString('base64');
process.env.OTP_PEPPER ||= 'e2e-pepper-'.padEnd(20, 'x');
process.env.WEB_ORIGIN ||= 'http://localhost:5173';
process.env.NODE_ENV = 'test';
process.env.PAYMENTS_PROVIDER = 'sandbox';
const SECRET = 'cb-secret-'.padEnd(32, 'z');
process.env.MPESA_CALLBACK_SECRET = SECRET;

import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { authenticator } from 'otplib';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { CryptoService } from '../src/common/crypto.service';

describe('Phase 3: payments, settlement, payouts, refunds (e2e)', () => {
  let app: INestApplication; let prisma: PrismaService;
  const run = Date.now().toString().slice(-7); const PW = 'Str0ng-Passw0rd';
  let superToken: string, opsToken: string, clientToken: string, otherToken: string, engToken: string, engProfileId: string, subcategoryId: string;
  const s = () => app.getHttpServer(); const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  const get = (t: string, u: string) => request(s()).get(`/api/v1${u}`).set(auth(t));
  const post = (t: string, u: string, b?: object) => request(s()).post(`/api/v1${u}`).set(auth(t)).send(b ?? {});

  const jobBody = () => ({ subcategoryId, title: 'CCTV cameras offline', description: 'Three of eight cameras show no signal since Monday.', equipmentType: 'CCTV', severity: 'HIGH', isUrgent: false, county: 'Nairobi', subCounty: 'Kasarani', estate: 'Roysambu', physicalAddress: 'Thika Road, Block C', contactName: 'Jane', contactPhone: '0712345678' });
  const quote = { items: [{ kind: 'LABOUR', description: 'Repair', quantity: 1, unitPrice: '10000' }], taxPercent: 0, validDays: 7 };
  const ledgerFor = async (jobId: string) => (await get(superToken, `/admin/finance/ledger?jobId=${jobId}`).expect(200)).body.data as { account: string; direction: string; amountMinor: string; type: string }[];
  const net = (rows: any[], account: string) => rows.filter((r) => r.account === account).reduce((n, r) => n + (r.direction === 'DEBIT' ? 1n : -1n) * BigInt(r.amountMinor), 0n);

  async function newAdmin(roleName: 'SUPER_ADMIN' | 'ADMIN', tag: string) {
    const crypto = app.get(CryptoService); const secret = authenticator.generateSecret();
    const role = await prisma.role.findUniqueOrThrow({ where: { name: roleName } });
    await prisma.user.create({ data: { email: `${tag}${run}@example.com`, phone: `+2547${tag === 'sa' ? 1 : 2}${run}`.slice(0, 13), fullName: `E2E ${tag}`, passwordHash: await crypto.hashPassword(PW), roleId: role.id, mfaEnabled: true, mfaSecretEnc: crypto.encrypt(secret), termsVersion: 'x', consentAcceptedAt: new Date() } });
    const r = await request(s()).post('/api/v1/auth/login').send({ email: `${tag}${run}@example.com`, password: PW, mfaCode: authenticator.generate(secret) }).expect(200);
    return r.body.data.accessToken as string;
  }
  async function register(kind: 'client' | 'engineer', tag: string, n: number) {
    const base = { fullName: `Test ${tag}`, email: `${tag}${run}@example.com`, phone: `07${n}${run}`.slice(0, 10), password: PW, acceptTerms: true };
    const body = kind === 'client' ? { ...base, accountType: 'INDIVIDUAL' } : { ...base, nationalIdNumber: '12345678', residentialLocation: 'Roysambu', highestQualification: 'Diploma', institution: 'T', yearsExperience: 5, specialisations: ['cctv'], county: 'Nairobi', subCounty: 'Kasarani', maxTravelKm: 30 };
    return (await request(s()).post(`/api/v1/auth/register/${kind}`).send(body).expect(201)).body.data.accessToken as string;
  }
  /** client submits -> admin quotes -> client accepts. Returns the job id at AWAITING_DEPOSIT. */
  async function jobAtDeposit() {
    const id = (await post(clientToken, '/jobs', jobBody()).expect(201)).body.data.id;
    await post(superToken, `/admin/jobs/${id}/transition`, { to: 'UNDER_ASSESSMENT' }).expect(200);
    await post(superToken, `/admin/jobs/${id}/transition`, { to: 'AWAITING_QUOTATION' }).expect(200);
    const q = await post(superToken, `/admin/jobs/${id}/quotations`, quote).expect(201);
    await post(clientToken, `/quotations/${q.body.data.id}/accept`).expect(200);
    return id as string;
  }
  const pay = (jobId: string, purpose: 'DEPOSIT' | 'FINAL') => post(clientToken, `/jobs/${jobId}/payments`, { purpose, phone: '0712345678' });
  const phone = (paymentId: string, outcome: string) => post(clientToken, `/payments/sandbox/${paymentId}/outcome`, { outcome });
  const jobStatus = async (id: string) => (await get(clientToken, `/jobs/${id}`).expect(200)).body.data.status as string;

  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication(); configureApp(app); await app.init(); prisma = app.get(PrismaService);
    superToken = await newAdmin('SUPER_ADMIN', 'sa'); opsToken = await newAdmin('ADMIN', 'ops');
    clientToken = await register('client', 'pc1', 1); otherToken = await register('client', 'pc2', 2); engToken = await register('engineer', 'pe1', 3);
    engProfileId = (await get(engToken, '/engineers/me')).body.data.id;
    await request(s()).post('/api/v1/engineers/me/documents').set(auth(engToken)).field('type', 'NATIONAL_ID').attach('file', Buffer.from('%PDF-1.4\nid'), 'id.pdf').expect(201);
    await request(s()).patch(`/api/v1/admin/engineers/${engProfileId}/status`).set(auth(superToken)).send({ status: 'UNDER_REVIEW' }).expect(200);
    await request(s()).patch(`/api/v1/admin/engineers/${engProfileId}/status`).set(auth(superToken)).send({ status: 'VERIFIED' }).expect(200);
    await prisma.user.update({ where: { email: `pe1${run}@example.com` }, data: { phoneVerifiedAt: new Date() } });   // payouts need a verified phone
    subcategoryId = (await request(s()).get('/api/v1/catalogue/categories')).body.data.find((c: any) => c.slug === 'security-surveillance').subcategories[0].id;
  });
  afterAll(async () => { await app.close(); });

  let jobId: string; let depositId: string;

  it('quotation totals are whole shillings with the deposit snapshot', async () => {
    jobId = await jobAtDeposit();
    const q = (await get(clientToken, `/jobs/${jobId}`)).body.data;
    expect(q.amounts.depositDueMinor).toBe('300000');
    expect(q.quotations[0].totalMinor).toBe('1000000');
  });

  it('the client cannot mark a payment as paid, and the job stays put without a provider-verified result', async () => {
    const p = await pay(jobId, 'DEPOSIT').expect(201);
    depositId = p.body.data.id;
    expect(p.body.data.amountMinor).toBe('300000');
    expect(p.body.data.status).toBe('INITIATED');
    expect((await pay(jobId, 'DEPOSIT').expect(201)).body.data.id).toBe(depositId);          // double click: same attempt
    expect(await jobStatus(jobId)).toBe('AWAITING_DEPOSIT');
    await get(otherToken, `/payments/${depositId}`).expect(404);                              // someone else's payment
    await post(clientToken, `/payments/sandbox/${depositId}/outcome`, { outcome: 'bogus' }).expect(400);
  });

  it('a forged callback claiming success is ignored because the provider says it is still pending', async () => {
    const p = await prisma.payment.findUniqueOrThrow({ where: { id: depositId } });
    const forged = { Body: { stkCallback: { MerchantRequestID: p.merchantRequestId, CheckoutRequestID: p.checkoutRequestId, ResultCode: 0, ResultDesc: 'ok', CallbackMetadata: { Item: [{ Name: 'Amount', Value: 3000 }, { Name: 'MpesaReceiptNumber', Value: 'FORGED1' }] } } } };
    await request(s()).post(`/api/v1/payments/callbacks/mpesa/wrong-secret`).send(forged).expect(404);
    await request(s()).post(`/api/v1/payments/callbacks/mpesa/${SECRET}`).send(forged).expect(200);
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: depositId } })).status).toBe('INITIATED');
    expect(await jobStatus(jobId)).toBe('AWAITING_DEPOSIT');
  });

  it('a callback with the wrong amount is not credited and is flagged', async () => {
    const p = await prisma.payment.findUniqueOrThrow({ where: { id: depositId } });
    await prisma.payment.update({ where: { id: depositId }, data: { providerMeta: { sandboxOutcome: 'success' } } });   // the provider (simulator) really did succeed
    const wrong = { Body: { stkCallback: { MerchantRequestID: p.merchantRequestId, CheckoutRequestID: p.checkoutRequestId, ResultCode: 0, ResultDesc: 'ok', CallbackMetadata: { Item: [{ Name: 'Amount', Value: 1 }, { Name: 'MpesaReceiptNumber', Value: 'WRONGAMT' }] } } } };
    await request(s()).post(`/api/v1/payments/callbacks/mpesa/${SECRET}`).send(wrong).expect(200);
    const after = await prisma.payment.findUniqueOrThrow({ where: { id: depositId } });
    expect(after.status).toBe('INITIATED'); expect(after.reconciliation).toBe('MISMATCH');
    await prisma.payment.update({ where: { id: depositId }, data: { providerMeta: {}, reconciliation: 'UNRECONCILED' } });
  });

  it('a cancelled prompt fails the attempt, leaves the job unchanged, and can be retried', async () => {
    expect((await phone(depositId, 'cancelled').expect(200)).body.data.status).toBe('CANCELLED');
    expect(await jobStatus(jobId)).toBe('AWAITING_DEPOSIT');
    depositId = (await pay(jobId, 'DEPOSIT').expect(201)).body.data.id;
    expect((await phone(depositId, 'insufficient').expect(200)).body.data.status).toBe('FAILED');
    depositId = (await pay(jobId, 'DEPOSIT').expect(201)).body.data.id;
  });

  it('a confirmed deposit moves the job on, once, and duplicate callbacks change nothing', async () => {
    expect((await phone(depositId, 'success').expect(200)).body.data.status).toBe('SUCCEEDED');
    expect(await jobStatus(jobId)).toBe('AWAITING_ENGINEER_ASSIGNMENT');
    const p = await prisma.payment.findUniqueOrThrow({ where: { id: depositId } });
    expect(p.receiptNumber).toMatch(/^SBX/);
    const before = (await ledgerFor(jobId)).length;
    const replay = { Body: { stkCallback: { MerchantRequestID: p.merchantRequestId, CheckoutRequestID: p.checkoutRequestId, ResultCode: 0, ResultDesc: 'ok', CallbackMetadata: { Item: [{ Name: 'Amount', Value: 3000 }, { Name: 'MpesaReceiptNumber', Value: p.receiptNumber }] } } } };
    for (let i = 0; i < 3; i++) await request(s()).post(`/api/v1/payments/callbacks/mpesa/${SECRET}`).send(replay).expect(200);
    expect((await ledgerFor(jobId)).length).toBe(before);                                   // nothing credited twice
    expect(await prisma.payment.count({ where: { jobId, status: 'SUCCEEDED' } })).toBe(1);
    await pay(jobId, 'DEPOSIT').expect(409);                                                // nothing further due
    const bal = await ledgerFor(jobId);
    expect(net(bal, 'PROVIDER_CLEARING')).toBe(300000n); expect(net(bal, 'CUSTOMER_FUNDS')).toBe(-300000n);
  });

  it('assignment, work, completion report (photos required) and client confirmation', async () => {
    const a = (await post(superToken, `/admin/jobs/${jobId}/assign`, { engineerId: engProfileId }).expect(201)).body.data.id;
    await post(engToken, `/engineers/me/assignments/${a}/accept`).expect(200);
    for (const to of ['ENGINEER_ARRIVED', 'IN_PROGRESS']) await post(engToken, `/engineers/me/assignments/${a}/progress`, { to }).expect(200);
    const report = { workSummary: 'Replaced two cables and reset the NVR.', diagnosis: 'Damaged cable runs', workPerformed: 'Replaced cabling and re-aimed three cameras.' };
    await post(engToken, `/engineers/me/jobs/${jobId}/completion`, report).expect(400);   // no photos yet
    for (const tag of ['BEFORE', 'AFTER']) await request(s()).post(`/api/v1/engineers/me/jobs/${jobId}/photos`).set(auth(engToken)).field('tag', tag).attach('file', Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]), 'p.jpg').expect(201);
    await post(otherToken, `/engineers/me/jobs/${jobId}/completion`, report).expect(403);
    await post(engToken, `/engineers/me/jobs/${jobId}/completion`, report).expect(201);
    expect(await jobStatus(jobId)).toBe('AWAITING_CLIENT_CONFIRMATION');
    await pay(jobId, 'FINAL').expect(409);                                                   // not yet confirmed by the client
    await post(otherToken, `/jobs/${jobId}/confirm-completion`).expect(404);
    await post(clientToken, `/jobs/${jobId}/confirm-completion`).expect(200);
    expect(await jobStatus(jobId)).toBe('AWAITING_FINAL_PAYMENT');
  });

  it('final payment of the exact balance completes the job and settles 80/20 with a balanced ledger', async () => {
    const f = await pay(jobId, 'FINAL').expect(201);
    expect(f.body.data.amountMinor).toBe('700000');
    await phone(f.body.data.id, 'success').expect(200);
    expect(await jobStatus(jobId)).toBe('PAYMENT_COMPLETED');
    const earning = await prisma.engineerEarning.findUniqueOrThrow({ where: { jobId } });
    expect([earning.grossMinor, earning.commissionMinor, earning.netMinor]).toEqual([1000000n, 200000n, 800000n]);   // spec example
    expect(earning.commissionBps).toBe(2000);
    const bal = await ledgerFor(jobId);
    expect(net(bal, 'PROVIDER_CLEARING')).toBe(1000000n); expect(net(bal, 'CUSTOMER_FUNDS')).toBe(0n);
    expect(net(bal, 'AIOT_REVENUE')).toBe(-200000n); expect(net(bal, 'ENGINEER_PAYABLE')).toBe(-800000n);
    await pay(jobId, 'FINAL').expect(409);
  });

  it('engineers see their earnings; the client cannot see finance endpoints', async () => {
    const e = (await get(engToken, '/engineers/me/earnings').expect(200)).body.data;
    expect(e.totals.pendingPayoutMinor).toBe('800000');
    await get(clientToken, '/admin/finance/summary').expect(403);
    await get(engToken, '/admin/payouts').expect(403);
  });

  it('payouts: separate request and approval, nothing is PAID until the provider confirms', async () => {
    const payout = (await post(opsToken, '/admin/payouts', { engineerId: engProfileId }).expect(201)).body.data;
    expect(payout.amountMinor).toBe('800000');
    await post(opsToken, `/admin/payouts/${payout.id}/approve`).expect(403);                  // ops lacks payouts.approve
    const approved = (await post(superToken, `/admin/payouts/${payout.id}/approve`).expect(200)).body.data;
    expect(approved.status).toBe('PROCESSING');
    expect((await prisma.engineerEarning.findUniqueOrThrow({ where: { jobId } })).status).toBe('IN_PAYOUT');
    expect(net(await ledgerFor(jobId), 'ENGINEER_PAYABLE')).toBe(-800000n);                  // still owed
    await post(superToken, '/payments/sandbox/simulate', { kind: 'payout', id: payout.id, outcome: 'success' }).expect(200);
    expect((await prisma.payout.findUniqueOrThrow({ where: { id: payout.id } })).status).toBe('PAID');
    expect((await prisma.engineerEarning.findUniqueOrThrow({ where: { jobId } })).status).toBe('PAID');
    const rows = (await prisma.ledgerEntry.findMany({ where: { payoutId: payout.id } }));
    expect(rows).toHaveLength(2);
    await post(opsToken, '/admin/payouts', { engineerId: engProfileId }).expect(400);         // nothing left owed
  });

  it('refunds: a different approver, provider confirmation, then the job is REFUNDED and the books return to zero', async () => {
    const j = await jobAtDeposit();
    const p = (await pay(j, 'DEPOSIT').expect(201)).body.data; await phone(p.id, 'success').expect(200);
    await post(superToken, '/admin/refunds', { jobId: j, paymentId: p.id, amount: '3000', reason: 'Customer cancelled' }).expect(409);   // job not in refund-pending
    await post(superToken, `/admin/jobs/${j}/transition`, { to: 'REFUND_PENDING', note: 'Customer cancelled' }).expect(200);

    const own = (await post(superToken, '/admin/refunds', { jobId: j, paymentId: p.id, amount: '1000', reason: 'Partial, mine' }).expect(201)).body.data;
    await post(superToken, `/admin/refunds/${own.id}/approve`).expect(403);                  // cannot approve your own request
    await post(superToken, `/admin/refunds/${own.id}/reject`, { note: 'withdrawn' }).expect(200);

    await post(opsToken, '/admin/refunds', { jobId: j, paymentId: p.id, amount: '3001', reason: 'Too much' }).expect(400);
    const r = (await post(opsToken, '/admin/refunds', { jobId: j, paymentId: p.id, amount: '3000', reason: 'Customer cancelled before dispatch' }).expect(201)).body.data;
    await post(opsToken, `/admin/refunds/${r.id}/approve`).expect(403);
    const sent = (await post(superToken, `/admin/refunds/${r.id}/approve`).expect(200)).body.data;
    expect(sent.status).toBe('PROCESSING');
    expect(await jobStatus(j)).toBe('REFUND_PENDING');                                       // not refunded until the provider confirms
    await post(superToken, '/payments/sandbox/simulate', { kind: 'refund', id: r.id, outcome: 'success' }).expect(200);
    expect(await jobStatus(j)).toBe('REFUNDED');
    const bal = await ledgerFor(j);
    expect(net(bal, 'PROVIDER_CLEARING')).toBe(0n); expect(net(bal, 'CUSTOMER_FUNDS')).toBe(0n);
  });

  it('refunds are refused once the engineer has been credited', async () => {
    await post(superToken, `/admin/jobs/${jobId}/transition`, { to: 'REFUND_PENDING' }).expect(409);   // PAYMENT_COMPLETED cannot go to refund-pending from here
  });

  it('reconciliation sweep is safe to run and reports what it checked', async () => {
    await post(opsToken, '/admin/payments/reconcile').expect(200);
    await post(clientToken, '/admin/payments/reconcile').expect(403);
    const sum = (await get(opsToken, '/admin/finance/summary').expect(200)).body.data;
    expect(sum.provider).toBe('sandbox');
  });
});
