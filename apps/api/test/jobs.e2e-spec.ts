/**
 * Phase 2 end-to-end flow. Needs a migrated + seeded Postgres (see registration.e2e-spec.ts).
 * Deposits are paid through the real payment code path using the sandbox provider (a local simulator, never in production).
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

describe('Phase 2: job lifecycle (e2e)', () => {
  let app: INestApplication; let prisma: PrismaService;
  const run = Date.now().toString().slice(-7);
  const PW = 'Str0ng-Passw0rd';
  let adminToken: string, clientToken: string, otherClientToken: string, engineerToken: string, engineerProfileId: string, unverifiedToken: string;
  let subcategoryId: string;
  const s = () => app.getHttpServer();
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  const get = (t: string, url: string) => request(s()).get(`/api/v1${url}`).set(auth(t));
  const post = (t: string, url: string, body?: object) => request(s()).post(`/api/v1${url}`).set(auth(t)).send(body ?? {});

  const jobBody = () => ({
    subcategoryId, title: 'CCTV cameras offline', description: 'Three of eight cameras show no signal since Monday.', equipmentType: 'CCTV', severity: 'HIGH', isUrgent: false,
    county: 'Nairobi', subCounty: 'Kasarani', estate: 'Roysambu', physicalAddress: 'Thika Road, Roysambu, Block C', contactName: 'Jane Wanjiku', contactPhone: '0712345678',
  });
  const quoteBody = { items: [{ kind: 'LABOUR', description: 'Diagnosis and repair', quantity: 1, unitPrice: '10000' }], taxPercent: 0, validDays: 7 };

  const markDepositConfirmed = async (jobId: string) => {
    const pay = await post(clientToken, `/jobs/${jobId}/payments`, { purpose: 'DEPOSIT', phone: '0712345678' }).expect(201);
    await post(clientToken, `/payments/sandbox/${pay.body.data.id}/outcome`, { outcome: 'success' }).expect(200);
  };

  async function register(kind: 'client' | 'engineer', tag: string) {
    const base = { fullName: `Test ${tag}`, email: `${tag}${run}@example.com`, phone: `07${(tag === 'c1' ? '1' : tag === 'c2' ? '2' : tag === 'e1' ? '3' : '4')}${run}`.slice(0, 10), password: PW, acceptTerms: true };
    const body = kind === 'client' ? { ...base, accountType: 'INDIVIDUAL' } : {
      ...base, nationalIdNumber: '12345678', residentialLocation: 'Roysambu', highestQualification: 'Diploma', institution: 'Test Inst', yearsExperience: 5,
      specialisations: ['cctv'], county: 'Nairobi', subCounty: 'Kasarani', maxTravelKm: 30,
    };
    const res = await request(s()).post(`/api/v1/auth/register/${kind}`).send(body).expect(201);
    return res.body.data.accessToken as string;
  }

  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication(); configureApp(app); await app.init();
    prisma = app.get(PrismaService);
    const crypto = app.get(CryptoService);

    // Super admin with MFA, created directly (there is deliberately no API to create admins).
    const secret = authenticator.generateSecret();
    const role = await prisma.role.findUniqueOrThrow({ where: { name: 'SUPER_ADMIN' } });
    await prisma.user.create({ data: { email: `admin${run}@example.com`, phone: `+2547${run}`.slice(0, 13), fullName: 'E2E Admin', passwordHash: await crypto.hashPassword(PW), roleId: role.id, mfaEnabled: true, mfaSecretEnc: crypto.encrypt(secret), termsVersion: 'x', consentAcceptedAt: new Date() } });
    const login = await request(s()).post('/api/v1/auth/login').send({ email: `admin${run}@example.com`, password: PW, mfaCode: authenticator.generate(secret) }).expect(200);
    adminToken = login.body.data.accessToken;

    clientToken = await register('client', 'c1'); otherClientToken = await register('client', 'c2');
    engineerToken = await register('engineer', 'e1'); unverifiedToken = await register('engineer', 'e2');
    engineerProfileId = (await get(engineerToken, '/engineers/me').expect(200)).body.data.id;

    // Verify engineer 1 through the real admin API (ID document required).
    await request(s()).post('/api/v1/engineers/me/documents').set(auth(engineerToken)).field('type', 'NATIONAL_ID').attach('file', Buffer.from('%PDF-1.4\nid'), 'id.pdf').expect(201);
    await request(s()).patch(`/api/v1/admin/engineers/${engineerProfileId}/status`).set(auth(adminToken)).send({ status: 'UNDER_REVIEW' }).expect(200);
    await request(s()).patch(`/api/v1/admin/engineers/${engineerProfileId}/status`).set(auth(adminToken)).send({ status: 'VERIFIED' }).expect(200);

    const cats = (await request(s()).get('/api/v1/catalogue/categories')).body.data;
    subcategoryId = cats.find((c: any) => c.slug === 'security-surveillance').subcategories[0].id;
  });
  afterAll(async () => { await app.close(); });

  let jobId: string, assignmentId: string, quotationId: string;

  it('creates jobs with unique, sequential, backend-generated references', async () => {
    const a = await post(clientToken, '/jobs', jobBody()).expect(201);
    const b = await post(clientToken, '/jobs', jobBody()).expect(201);
    expect(a.body.data.reference).toMatch(/^AIOT-\d{4}-\d{6}$/);
    expect(Number(b.body.data.reference.slice(-6))).toBe(Number(a.body.data.reference.slice(-6)) + 1);
    jobId = a.body.data.id;
    expect(a.body.data.status).toBe('SUBMITTED');
  });

  it('validates input on the server', async () => {
    await post(clientToken, '/jobs', { ...jobBody(), title: 'x' }).expect(400);
    await post(clientToken, '/jobs', { ...jobBody(), preferredDate: '2001-01-01' }).expect(400);
    await post(engineerToken, '/jobs', jobBody()).expect(403);
  });

  it("hides one client's jobs from another client", async () => {
    await get(otherClientToken, `/jobs/${jobId}`).expect(404);
    expect((await get(otherClientToken, '/jobs').expect(200)).body.data.total).toBe(0);
  });

  it('only accepts real files as attachments', async () => {
    await request(s()).post(`/api/v1/jobs/${jobId}/attachments`).set(auth(clientToken)).attach('file', Buffer.from('MZ not an image'), 'x.jpg').expect(400);
    await request(s()).post(`/api/v1/jobs/${jobId}/attachments`).set(auth(clientToken)).attach('file', Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]), 'p.jpg').expect(201);
  });

  it('enforces the status machine: no quotation before assessment, no dispatch before deposit', async () => {
    await post(adminToken, `/admin/jobs/${jobId}/quotations`, quoteBody).expect(409);
    await post(adminToken, `/admin/jobs/${jobId}/transition`, { to: 'AWAITING_QUOTATION' }).expect(409);
    await post(adminToken, `/admin/jobs/${jobId}/assign`, { engineerId: engineerProfileId }).expect(409);
  });

  it('runs assessment -> quotation -> client acceptance, locking the quotation', async () => {
    await post(adminToken, `/admin/jobs/${jobId}/transition`, { to: 'UNDER_ASSESSMENT' }).expect(200);
    await post(adminToken, `/admin/jobs/${jobId}/transition`, { to: 'AWAITING_QUOTATION' }).expect(200);
    const q = await post(adminToken, `/admin/jobs/${jobId}/quotations`, quoteBody).expect(201);
    quotationId = q.body.data.id;
    expect(q.body.data.totalMinor).toBe('1000000');
    expect(q.body.data.depositMinor).toBe('300000');   // 30% of KSh 10,000
    expect(q.body.data.balanceMinor).toBe('700000');
    expect((await get(clientToken, `/jobs/${jobId}`)).body.data.status).toBe('AWAITING_CLIENT_APPROVAL');

    await post(otherClientToken, `/quotations/${quotationId}/accept`).expect(404);
    await post(clientToken, `/quotations/${quotationId}/accept`).expect(200);
    await post(clientToken, `/quotations/${quotationId}/accept`).expect(409);   // already answered: locked
    expect((await get(clientToken, `/jobs/${jobId}`)).body.data.status).toBe('AWAITING_DEPOSIT');
  });

  it('refuses to assign before the deposit is confirmed, and never to an unverified engineer', async () => {
    await post(adminToken, `/admin/jobs/${jobId}/assign`, { engineerId: engineerProfileId }).expect(409);
    await markDepositConfirmed(jobId);
    const unverifiedId = (await get(unverifiedToken, '/engineers/me')).body.data.id;
    await post(adminToken, `/admin/jobs/${jobId}/assign`, { engineerId: unverifiedId }).expect(400);
  });

  it('explains why an engineer matched, then assigns; the engineer sees only coarse location until accepting', async () => {
    const cands = (await get(adminToken, `/admin/jobs/${jobId}/candidates`).expect(200)).body.data;
    const mine = cands.find((c: any) => c.engineerId === engineerProfileId);
    expect(mine.reasons.join(' ')).toMatch(/specialises in/);
    const a = await post(adminToken, `/admin/jobs/${jobId}/assign`, { engineerId: engineerProfileId }).expect(201);
    assignmentId = a.body.data.id;
    await post(adminToken, `/admin/jobs/${jobId}/assign`, { engineerId: engineerProfileId }).expect(409);

    const pending = (await get(engineerToken, '/engineers/me/assignments?scope=pending').expect(200)).body.data;
    expect(pending).toHaveLength(1);
    expect(pending[0].detailsReleased).toBe(false);
    expect(JSON.stringify(pending[0])).not.toMatch(/Jane Wanjiku|0712345678|Thika Road/);
  });

  it('releases confidential details only after acceptance, and lets only the assignee progress the job', async () => {
    await post(otherClientToken, `/engineers/me/assignments/${assignmentId}/accept`).expect(403);
    await post(unverifiedToken, `/engineers/me/assignments/${assignmentId}/accept`).expect(403);
    await post(engineerToken, `/engineers/me/assignments/${assignmentId}/accept`).expect(200);
    const active = (await get(engineerToken, '/engineers/me/assignments?scope=active').expect(200)).body.data[0];
    expect(active.detailsReleased).toBe(true);
    expect(active.job.contactPhone).toBe('+254712345678');

    await post(engineerToken, `/engineers/me/assignments/${assignmentId}/progress`, { to: 'IN_PROGRESS' }).expect(409);   // cannot skip arrival
    for (const to of ['EN_ROUTE', 'ENGINEER_ARRIVED', 'IN_PROGRESS']) await post(engineerToken, `/engineers/me/assignments/${assignmentId}/progress`, { to }).expect(200);
    const view = (await get(clientToken, `/jobs/${jobId}`).expect(200)).body.data;
    expect(view.status).toBe('IN_PROGRESS');
    expect(view.engineer.name).toBe('Test e1');
    expect(JSON.stringify(view.engineer)).not.toMatch(/phone|email/i);
  });

  it('requires client approval for extra work (variation quotation)', async () => {
    const v = await post(engineerToken, `/engineers/me/jobs/${jobId}/variations`, { reason: 'Two more cables are damaged', items: [{ kind: 'MATERIALS', description: 'Cable', quantity: 2, unitPrice: '750' }], taxPercent: 0 }).expect(201);
    expect(v.body.data.kind).toBe('VARIATION');
    expect(v.body.data.depositMinor).toBe('0');
    await post(engineerToken, `/engineers/me/jobs/${jobId}/variations`, { reason: 'Another extra thing here', items: [{ kind: 'MATERIALS', description: 'x', quantity: 1, unitPrice: '10' }] }).expect(409);
    await post(clientToken, `/quotations/${v.body.data.id}/accept`).expect(200);
    expect((await get(clientToken, `/jobs/${jobId}`)).body.data.status).toBe('IN_PROGRESS');
  });

  it('returns a job to the queue when the engineer declines or does not respond in time', async () => {
    const mk = async () => { const j = (await post(clientToken, '/jobs', jobBody()).expect(201)).body.data.id; await post(adminToken, `/admin/jobs/${j}/transition`, { to: 'UNDER_ASSESSMENT' }); await post(adminToken, `/admin/jobs/${j}/transition`, { to: 'AWAITING_QUOTATION' }); const q = await post(adminToken, `/admin/jobs/${j}/quotations`, quoteBody); await post(clientToken, `/quotations/${q.body.data.id}/accept`); await markDepositConfirmed(j); return j as string; };

    const j1 = await mk();
    const a1 = (await post(adminToken, `/admin/jobs/${j1}/assign`, { engineerId: engineerProfileId }).expect(201)).body.data.id;
    await post(engineerToken, `/engineers/me/assignments/${a1}/reject`, { reason: 'Fully booked this week' }).expect(200);
    expect((await get(adminToken, `/admin/jobs/${j1}`)).body.data.status).toBe('AWAITING_ENGINEER_ASSIGNMENT');
    const cands = (await get(adminToken, `/admin/jobs/${j1}/candidates`)).body.data;
    expect(cands.find((c: any) => c.engineerId === engineerProfileId).previouslyDeclined).toBe(true);

    const a2 = (await post(adminToken, `/admin/jobs/${j1}/assign`, { engineerId: engineerProfileId }).expect(201)).body.data.id;
    await prisma.jobAssignment.update({ where: { id: a2 }, data: { respondBy: new Date(Date.now() - 1000) } });
    expect((await get(adminToken, `/admin/jobs/${j1}`)).body.data.status).toBe('AWAITING_ENGINEER_ASSIGNMENT');
    await post(engineerToken, `/engineers/me/assignments/${a2}/accept`).expect(409);
  });

  it('lets a client cancel before payment but not after', async () => {
    const j = (await post(clientToken, '/jobs', jobBody()).expect(201)).body.data.id;
    await post(clientToken, `/jobs/${j}/cancel`, { reason: 'Fixed it myself' }).expect(200);
    await post(clientToken, `/jobs/${j}/cancel`).expect(409);
    await post(clientToken, `/jobs/${jobId}/cancel`).expect(409);   // job in progress
  });

  it('keeps a full status history and lets admins search and filter', async () => {
    const detail = (await get(adminToken, `/admin/jobs/${jobId}`).expect(200)).body.data;
    expect(detail.history.map((h: any) => h.toStatus)).toEqual(expect.arrayContaining(['SUBMITTED', 'UNDER_ASSESSMENT', 'AWAITING_CLIENT_APPROVAL', 'AWAITING_DEPOSIT', 'ACCEPTED', 'IN_PROGRESS']));
    const found = (await get(adminToken, `/admin/jobs?q=${detail.reference}`).expect(200)).body.data;
    expect(found.items.map((i: any) => i.id)).toContain(jobId);
    await get(clientToken, '/admin/jobs').expect(403);
  });
});
