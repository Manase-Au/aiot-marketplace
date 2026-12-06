/**
 * Phase 4 end-to-end: dashboard, customers, disputes (incl. appeal and post-settlement refund), reviews, invoices,
 * reports, catalogue, suspension effects, audit. Needs a migrated + seeded Postgres and the SQL in docs/SQL-NOTES.md.
 */
import 'dotenv/config';
import { randomBytes } from 'crypto';
process.env.JWT_ACCESS_SECRET ||= 'e2e-secret-'.padEnd(40, 'x');
process.env.DATA_ENCRYPTION_KEY ||= randomBytes(32).toString('base64');
process.env.OTP_PEPPER ||= 'e2e-pepper-'.padEnd(20, 'x');
process.env.WEB_ORIGIN ||= 'http://localhost:5173';
process.env.NODE_ENV = 'test';
process.env.PAYMENTS_PROVIDER = 'sandbox';

import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { authenticator } from 'otplib';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { CryptoService } from '../src/common/crypto.service';

describe('Phase 4: administration (e2e)', () => {
  let app: INestApplication; let prisma: PrismaService;
  const run = Date.now().toString().slice(-7); const PW = 'Str0ng-Passw0rd';
  let superT: string, opsT: string, clientT: string, otherT: string, engT: string, engId: string, subId: string, clientId: string;
  const s = () => app.getHttpServer(); const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  const get = (t: string, u: string) => request(s()).get(`/api/v1${u}`).set(auth(t));
  const post = (t: string, u: string, b?: object) => request(s()).post(`/api/v1${u}`).set(auth(t)).send(b ?? {});
  const status = async (id: string) => (await get(clientT, `/jobs/${id}`).expect(200)).body.data.status as string;

  const jobBody = () => ({ subcategoryId: subId, title: 'CCTV cameras offline', description: 'Three of eight cameras show no signal since Monday.', equipmentType: 'CCTV', severity: 'HIGH', isUrgent: false, county: 'Nairobi', subCounty: 'Kasarani', estate: 'Roysambu', physicalAddress: 'Thika Road, Block C', contactName: 'Jane', contactPhone: '0712345678' });
  async function admin(role: 'SUPER_ADMIN' | 'ADMIN', tag: string, n: number) {
    const c = app.get(CryptoService); const secret = authenticator.generateSecret();
    const r = await prisma.role.findUniqueOrThrow({ where: { name: role } });
    await prisma.user.create({ data: { email: `${tag}${run}@example.com`, phone: `+2547${n}${run}`.slice(0, 13), fullName: `E2E ${tag}`, passwordHash: await c.hashPassword(PW), roleId: r.id, mfaEnabled: true, mfaSecretEnc: c.encrypt(secret), termsVersion: 'x', consentAcceptedAt: new Date() } });
    return (await request(s()).post('/api/v1/auth/login').send({ email: `${tag}${run}@example.com`, password: PW, mfaCode: authenticator.generate(secret) }).expect(200)).body.data.accessToken as string;
  }
  async function reg(kind: 'client' | 'engineer', tag: string, n: number) {
    const base = { fullName: `Test ${tag}`, email: `${tag}${run}@example.com`, phone: `07${n}${run}`.slice(0, 10), password: PW, acceptTerms: true };
    const body = kind === 'client' ? { ...base, accountType: 'INDIVIDUAL' } : { ...base, nationalIdNumber: '12345678', residentialLocation: 'Roysambu', highestQualification: 'Diploma', institution: 'T', yearsExperience: 5, specialisations: ['cctv'], county: 'Nairobi', subCounty: 'Kasarani', maxTravelKm: 30 };
    return (await request(s()).post(`/api/v1/auth/register/${kind}`).send(body).expect(201)).body.data.accessToken as string;
  }
  const payNow = async (jobId: string, purpose: 'DEPOSIT' | 'FINAL') => { const p = await post(clientT, `/jobs/${jobId}/payments`, { purpose, phone: '0712345678' }).expect(201); await post(clientT, `/payments/sandbox/${p.body.data.id}/outcome`, { outcome: 'success' }).expect(200); return p.body.data.id as string; };

  /** Walks a job through the whole lifecycle. `until` stops it early. Returns ids. */
  async function job(until: 'confirmation' | 'settled' | 'assignment' = 'settled') {
    const id = (await post(clientT, '/jobs', jobBody()).expect(201)).body.data.id as string;
    await post(superT, `/admin/jobs/${id}/transition`, { to: 'UNDER_ASSESSMENT' }).expect(200);
    await post(superT, `/admin/jobs/${id}/transition`, { to: 'AWAITING_QUOTATION' }).expect(200);
    const q = await post(superT, `/admin/jobs/${id}/quotations`, { items: [{ kind: 'LABOUR', description: 'Repair', quantity: 1, unitPrice: '10000' }], taxPercent: 0, validDays: 7 }).expect(201);
    await post(clientT, `/quotations/${q.body.data.id}/accept`).expect(200);
    const depositId = await payNow(id, 'DEPOSIT');
    if (until === 'assignment') return { id, depositId };
    const a = (await post(superT, `/admin/jobs/${id}/assign`, { engineerId: engId }).expect(201)).body.data.id;
    await post(engT, `/engineers/me/assignments/${a}/accept`).expect(200);
    for (const to of ['ENGINEER_ARRIVED', 'IN_PROGRESS']) await post(engT, `/engineers/me/assignments/${a}/progress`, { to }).expect(200);
    for (const tag of ['BEFORE', 'AFTER']) await request(s()).post(`/api/v1/engineers/me/jobs/${id}/photos`).set(auth(engT)).field('tag', tag).attach('file', Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]), 'p.jpg').expect(201);
    await post(engT, `/engineers/me/jobs/${id}/completion`, { workSummary: 'Replaced cables and reset the NVR.', diagnosis: 'Damaged cable runs', workPerformed: 'Replaced cabling and re-aimed three cameras.' }).expect(201);
    if (until === 'confirmation') return { id, depositId };
    await post(clientT, `/jobs/${id}/confirm-completion`).expect(200);
    const finalId = await payNow(id, 'FINAL');
    return { id, depositId, finalId };
  }

  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication(); configureApp(app); await app.init(); prisma = app.get(PrismaService);
    superT = await admin('SUPER_ADMIN', 'a4s', 1); opsT = await admin('ADMIN', 'a4o', 2);
    clientT = await reg('client', 'a4c1', 1); otherT = await reg('client', 'a4c2', 2); engT = await reg('engineer', 'a4e1', 3);
    clientId = (await get(clientT, '/auth/me')).body.data.id; engId = (await get(engT, '/engineers/me')).body.data.id;
    await request(s()).post('/api/v1/engineers/me/documents').set(auth(engT)).field('type', 'NATIONAL_ID').attach('file', Buffer.from('%PDF-1.4\nid'), 'id.pdf').expect(201);
    for (const st of ['UNDER_REVIEW', 'VERIFIED']) await request(s()).patch(`/api/v1/admin/engineers/${engId}/status`).set(auth(superT)).send({ status: st }).expect(200);
    subId = (await request(s()).get('/api/v1/catalogue/categories')).body.data.find((c: any) => c.slug === 'security-surveillance').subcategories[0].id;
  });
  afterAll(async () => { await app.close(); });

  it('dashboard is for administrators only and reports real counts', async () => {
    const d = (await get(opsT, '/admin/dashboard').expect(200)).body.data;
    expect(d.clients.total).toBeGreaterThanOrEqual(2); expect(d.engineers.verified).toBeGreaterThanOrEqual(1); expect(d.monthly).toHaveLength(6);
    await get(clientT, '/admin/dashboard').expect(403); await get(engT, '/admin/dashboard').expect(403);
  });

  it('customers: search, detail, suspension signs them out, reactivation restores access; admins cannot be targeted', async () => {
    expect((await get(opsT, `/admin/clients?q=a4c1${run}`).expect(200)).body.data.items.map((u: any) => u.id)).toContain(clientId);
    expect((await get(opsT, `/admin/clients/${clientId}`).expect(200)).body.data.email).toBe(`a4c1${run}@example.com`);
    await post(opsT, `/admin/users/${clientId}/status`, { status: 'SUSPENDED', note: 'Testing suspension' }).expect(200);
    await get(clientT, '/jobs').expect(401);                                           // existing token stops working at once
    await request(s()).post('/api/v1/auth/login').send({ email: `a4c1${run}@example.com`, password: PW }).expect(403);
    await post(opsT, `/admin/users/${clientId}/status`, { status: 'ACTIVE', note: 'Testing reactivation' }).expect(200);
    clientT = (await request(s()).post('/api/v1/auth/login').send({ email: `a4c1${run}@example.com`, password: PW }).expect(200)).body.data.accessToken;
    const adminId = (await prisma.user.findFirstOrThrow({ where: { email: `a4o${run}@example.com` } })).id;
    await post(superT, `/admin/users/${adminId}/status`, { status: 'SUSPENDED', note: 'should not work' }).expect(404);
    await post(clientT, `/admin/users/${clientId}/status`, { status: 'SUSPENDED', note: 'nope nope' }).expect(403);
  });

  let settled: { id: string; depositId: string; finalId?: string };
  it('invoices and receipts exist only after payment, only for the owner, and are real PDFs', async () => {
    const early = await job('confirmation');
    await get(clientT, `/jobs/${early.id}/invoice.pdf`).expect(409);
    settled = await job('settled');
    const inv = await get(clientT, `/jobs/${settled.id}/invoice.pdf`).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on('data', (d: Buffer) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); }).expect(200);
    expect(inv.headers['content-type']).toMatch(/application\/pdf/); expect((inv.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    const numbers = await prisma.invoice.findMany({ where: { jobId: settled.id } }); expect(numbers).toHaveLength(1); expect(numbers[0].number).toMatch(/^INV-\d{4}-\d{6}$/);
    await get(clientT, `/jobs/${settled.id}/invoice.pdf`).expect(200);                // same invoice, no second number
    expect(await prisma.invoice.count({ where: { jobId: settled.id } })).toBe(1);
    await get(otherT, `/jobs/${settled.id}/invoice.pdf`).expect(404);
    await get(clientT, `/payments/${settled.depositId}/receipt.pdf`).expect(200);
    await get(otherT, `/payments/${settled.depositId}/receipt.pdf`).expect(404);
  });

  it('reviews: only the paying client, once, never editable; engineers can report; admins can hide', async () => {
    const r = { technical: 5, professionalism: 4, punctuality: 5, communication: 4, overall: 5, comment: 'Quick and tidy.' };
    const early = await job('confirmation');
    await post(clientT, `/jobs/${early.id}/review`, r).expect(409);                   // not paid yet
    await post(otherT, `/jobs/${settled.id}/review`, r).expect(404);                  // not their job
    await post(clientT, `/jobs/${settled.id}/review`, { ...r, overall: 6 }).expect(400);
    const created = (await post(clientT, `/jobs/${settled.id}/review`, r).expect(201)).body.data.id;
    await post(clientT, `/jobs/${settled.id}/review`, r).expect(409);
    const mine = (await get(engT, '/engineers/me/reviews').expect(200)).body.data;
    expect(mine.count).toBe(1); expect(mine.items[0].comment).toBe('Quick and tidy.');
    await post(engT, `/engineers/me/reviews/${created}/report`, { reason: 'This customer was not on site' }).expect(200);
    expect((await get(opsT, '/admin/reviews').expect(200)).body.data.map((x: any) => x.id)).toContain(created);
    await post(opsT, `/admin/reviews/${created}/moderate`, { action: 'HIDE', note: 'Reported and checked' }).expect(200);
    expect((await get(engT, '/engineers/me/reviews')).body.data.items).toHaveLength(0);
    await post(opsT, `/admin/reviews/${created}/moderate`, { action: 'RESTORE', note: 'Evidence supports the review' }).expect(200);
    const pub = (await request(s()).get('/api/v1/catalogue/engineers').expect(200)).body.data;
    expect(JSON.stringify(pub)).not.toMatch(/@example|0712|nationalId/i); expect(pub[0]).toHaveProperty('displayName');
  });

  it('disputes: evidence and messages, internal notes stay private, rework, appeal decided only by a Super Admin', async () => {
    const j = await job('confirmation');
    const body = { category: 'POOR_WORKMANSHIP', description: 'Two of the three cameras are still not recording properly.' };
    await post(otherT, `/jobs/${j.id}/disputes`, body).expect(404);
    await post(clientT, `/jobs/${j.id}/disputes`, { ...body, description: 'too short' }).expect(400);
    const d = (await post(clientT, `/jobs/${j.id}/disputes`, body).expect(201)).body.data.id;
    expect(await status(j.id)).toBe('DISPUTED');
    await post(clientT, `/jobs/${j.id}/disputes`, body).expect(409);

    await post(engT, `/disputes/${d}/messages`, { body: 'I tested all cameras before leaving.' }).expect(201);
    await request(s()).post(`/api/v1/disputes/${d}/evidence`).set(auth(engT)).attach('file', Buffer.from([0xff, 0xd8, 0xff, 0xe0, 9, 9]), 'proof.jpg').expect(201);
    await post(otherT, `/disputes/${d}/messages`, { body: 'let me in' }).expect(404);
    await post(opsT, `/admin/disputes/${d}/notes`, { body: 'Engineer photos look fine; checking logs.', internal: true }).expect(201);
    const client = (await get(clientT, `/jobs/${j.id}/disputes`).expect(200)).body.data[0];
    expect(client.messages.map((m: any) => m.body)).toEqual(['I tested all cameras before leaving.']);   // internal note not visible
    expect(client.evidence).toHaveLength(1);
    expect(JSON.stringify((await get(engT, '/engineers/me/disputes').expect(200)).body.data)).not.toMatch(/0712|@example\.com/);   // no client contact details
    expect((await get(opsT, `/admin/disputes/${d}`).expect(200)).body.data.messages).toHaveLength(2);       // admin sees both

    await post(opsT, `/admin/disputes/${d}/decide`, { decision: 'REWORK', note: 'Engineer to return and fix' }).expect(409);   // must be in review first
    await post(opsT, `/admin/disputes/${d}/review`).expect(200);
    await post(opsT, `/admin/disputes/${d}/decide`, { decision: 'REWORK', note: 'Engineer to return and fix' }).expect(200);
    expect(await status(j.id)).toBe('IN_PROGRESS');
    await post(engT, `/engineers/me/jobs/${j.id}/completion`, { workSummary: 'Fixed the two cameras properly.', diagnosis: 'Loose connectors', workPerformed: 'Re-terminated the connectors and tested recording.' }).expect(201);   // fresh report on rework
    expect(await status(j.id)).toBe('AWAITING_CLIENT_CONFIRMATION');

    // the client is still unhappy and appeals the (rework) decision
    await post(otherT, `/disputes/${d}/appeal`, { note: 'Still not happy with this outcome at all.' }).expect(404);
    await post(clientT, `/disputes/${d}/appeal`, { note: 'x' }).expect(400);
    await post(clientT, `/disputes/${d}/appeal`, { note: 'Still not happy with this outcome at all.' }).expect(200);
    expect(await status(j.id)).toBe('DISPUTED');
    await post(opsT, `/admin/disputes/${d}/decide`, { decision: 'DISMISSED', note: 'Final decision after review' }).expect(403);   // appeals: Super Admin only
    await post(superT, `/admin/disputes/${d}/decide`, { decision: 'DISMISSED', note: 'Final decision after review' }).expect(200);
    expect((await get(superT, `/admin/disputes/${d}`)).body.data.status).toBe('CLOSED');
    expect(await status(j.id)).toBe('AWAITING_CLIENT_CONFIRMATION');
    await post(clientT, `/disputes/${d}/appeal`, { note: 'Appealing a final decision again.' }).expect(409);   // final
  });

  it('a post-settlement dispute can end in a partial refund that comes out of commission and the engineer balance', async () => {
    const j = await job('settled');
    const d = (await post(clientT, `/jobs/${j.id}/disputes`, { category: 'INCOMPLETE_WORK', description: 'One camera stopped working again after the job was paid.' }).expect(201)).body.data.id;
    await post(opsT, `/admin/disputes/${d}/review`).expect(200);
    await post(opsT, `/admin/disputes/${d}/decide`, { decision: 'REWORK', note: 'Rework is not possible after full payment' }).expect(400);
    await post(opsT, `/admin/disputes/${d}/decide`, { decision: 'REFUND_PARTIAL', note: 'Partial refund agreed with the customer', refundAmount: '99999' }).expect(400);
    await post(opsT, `/admin/disputes/${d}/decide`, { decision: 'REFUND_PARTIAL', note: 'Partial refund agreed with the customer', refundAmount: '1000' }).expect(200);
    expect(await status(j.id)).toBe('REFUND_PENDING');

    const finalPay = (await prisma.payment.findFirstOrThrow({ where: { jobId: j.id, purpose: 'FINAL' } })).id;
    await post(opsT, '/admin/refunds', { jobId: j.id, paymentId: finalPay, amount: '1001', reason: 'More than decided', disputeId: d }).expect(400);
    const r = (await post(opsT, '/admin/refunds', { jobId: j.id, paymentId: finalPay, amount: '1000', reason: 'Per dispute decision', disputeId: d }).expect(201)).body.data;
    await post(superT, `/admin/refunds/${r.id}/approve`).expect(200);
    await post(superT, '/payments/sandbox/simulate', { kind: 'refund', id: r.id, outcome: 'success' }).expect(200);

    const earning = await prisma.engineerEarning.findUniqueOrThrow({ where: { jobId: j.id } });
    expect([earning.grossMinor, earning.commissionMinor, earning.netMinor]).toEqual([900000n, 180000n, 720000n]);   // 1,000 came out 200 / 800
    const entries = await prisma.ledgerEntry.findMany({ where: { jobId: j.id, type: 'SETTLED_REFUND' } });
    const sum = (d: string) => entries.filter((e) => e.direction === d).reduce((n, e) => n + e.amountMinor, 0n);
    expect(sum('DEBIT')).toBe(sum('CREDIT')); expect(sum('CREDIT')).toBe(100000n);
    expect(await status(j.id)).toBe('REFUND_PENDING');                                // not fully refunded, so an admin closes it
    await post(opsT, `/admin/jobs/${j.id}/transition`, { to: 'CLOSED', note: 'Dispute settled' }).expect(200);
  });

  it('reports: JSON, CSV and PDF, permission-checked, and reconciliation balances', async () => {
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi' }).format(new Date());
    const tx = (await get(opsT, `/admin/reports?type=transactions&from=${day}&to=${day}`).expect(200)).body.data;
    expect(tx.columns).toContain('Receipt'); expect(tx.rows.length).toBeGreaterThan(0);
    const csv = await get(opsT, `/admin/reports?type=commissions&format=csv&from=${day}&to=${day}`).expect(200);
    expect(csv.headers['content-type']).toMatch(/text\/csv/); expect(csv.text).toContain('Commission');
    const pdf = await get(opsT, `/admin/reports?type=monthly-revenue&format=pdf`).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on('data', (d: Buffer) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); }).expect(200);
    expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    await get(opsT, '/admin/reports?type=nonsense').expect(400);
    await get(clientT, '/admin/reports?type=transactions').expect(403);
    const rec = (await get(opsT, '/admin/reports?type=reconciliation').expect(200)).body.data.rows as string[][];
    expect(rec.find((r) => r[0].startsWith('Difference'))![1]).toBe('0.00');         // ledger agrees with confirmed payments, refunds and payouts
    expect((await get(superT, '/admin/audit?action=report').expect(200)).body.data.items.some((i: any) => i.action === 'report.exported')).toBe(true);
  });

  it('catalogue: admins add, edit and deactivate services; customers see only active ones', async () => {
    const cat = (await post(opsT, '/admin/catalogue/categories', { name: `Smart Home ${run}`, description: 'Smart locks and home automation.', active: true }).expect(201)).body.data;
    const sub = (await post(opsT, `/admin/catalogue/categories/${cat.id}/subcategories`, { name: 'Smart lock installation', active: true }).expect(201)).body.data;
    const visible = async () => (await request(s()).get('/api/v1/catalogue/categories')).body.data.some((c: any) => c.id === cat.id && c.subcategories.some((x: any) => x.id === sub.id));
    expect(await visible()).toBe(true);
    await request(s()).patch(`/api/v1/admin/catalogue/subcategories/${sub.id}`).set(auth(opsT)).send({ active: false }).expect(200);
    expect(await visible()).toBe(false);
    await request(s()).patch(`/api/v1/admin/catalogue/categories/${cat.id}`).set(auth(clientT)).send({ active: false }).expect(403);
  });

  it('suspending an engineer returns their unanswered offers to the queue', async () => {
    const j = await job('assignment');
    await post(superT, `/admin/jobs/${j.id}/assign`, { engineerId: engId }).expect(201);
    expect(await status(j.id)).toBe('AWAITING_ENGINEER_ACCEPTANCE');
    await post(opsT, `/admin/jobs/${j.id}/transition`, { to: 'CANCELLED' }).expect(409);
    const res = await request(s()).patch(`/api/v1/admin/engineers/${engId}/status`).set(auth(superT)).send({ status: 'SUSPENDED', note: 'Investigating a complaint' }).expect(200);
    expect(res.body.data.offersReleased).toBe(1);
    expect(await status(j.id)).toBe('AWAITING_ENGINEER_ASSIGNMENT');
    await post(superT, `/admin/jobs/${j.id}/assign`, { engineerId: engId }).expect(400);   // suspended engineers cannot receive jobs
    await request(s()).patch(`/api/v1/admin/engineers/${engId}/status`).set(auth(superT)).send({ status: 'VERIFIED', note: 'Cleared' }).expect(200);
  });

  it('policies and company details are Super Admin only to change, public to read', async () => {
    await request(s()).put('/api/v1/admin/policies').set(auth(opsT)).send({ cancellation: 'x' }).expect(403);
    await request(s()).put('/api/v1/admin/policies').set(auth(superT)).send({ cancellation: 'Free until the deposit is paid.', company: { kraPin: 'P000000000X' } }).expect(200);
    expect((await request(s()).get('/api/v1/catalogue/policies').expect(200)).body.data.cancellation).toBe('Free until the deposit is paid.');
    await get(opsT, '/admin/audit').expect(403);   // audit log: Super Admin only
  });
});
