/**
 * End-to-end tests for Phase 1. They need a real PostgreSQL database that has been migrated and seeded:
 *   createdb aiot_test && DATABASE_URL=postgresql://.../aiot_test npx prisma migrate deploy && npm run db:seed
 * then: DATABASE_URL=... npm run test:e2e
 */
import 'dotenv/config';
import { randomBytes } from 'crypto';
process.env.JWT_ACCESS_SECRET ||= 'e2e-secret-'.padEnd(40, 'x');
process.env.DATA_ENCRYPTION_KEY ||= randomBytes(32).toString('base64');
process.env.OTP_PEPPER ||= 'e2e-pepper-'.padEnd(20, 'x');
process.env.WEB_ORIGIN ||= 'http://localhost:5173';
process.env.NODE_ENV = 'test';

import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Phase 1 flows (e2e)', () => {
  let app: INestApplication; let prisma: PrismaService;
  const run = Date.now().toString().slice(-7);
  const clientEmail = `client${run}@example.com`;
  const engineerEmail = `eng${run}@example.com`;

  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication(); configureApp(app); await app.init();
    prisma = app.get(PrismaService);
  });
  afterAll(async () => { await app.close(); });

  const server = () => app.getHttpServer();
  const clientBody = { fullName: 'Test Client', email: clientEmail, phone: `07${run.padStart(8, '1')}`, password: 'Str0ng-Passw0rd', accountType: 'INDIVIDUAL', acceptTerms: true };

  it('registers a client, sets a refresh cookie and returns an access token', async () => {
    const res = await request(server()).post('/api/v1/auth/register/client').send(clientBody).expect(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.accessToken).toEqual(expect.any(String));
    expect(res.headers['set-cookie'][0]).toMatch(/aiot_rt=.*HttpOnly/i);
  });

  it('rejects duplicate registration and weak passwords', async () => {
    await request(server()).post('/api/v1/auth/register/client').send(clientBody).expect(409);
    await request(server()).post('/api/v1/auth/register/client').send({ ...clientBody, email: `x${run}@example.com`, phone: '0711111111', password: 'weak' }).expect(400);
  });

  it('logs in and reads /auth/me; wrong password gives 401', async () => {
    await request(server()).post('/api/v1/auth/login').send({ email: clientEmail, password: 'nope-Nope-1' }).expect(401);
    const login = await request(server()).post('/api/v1/auth/login').send({ email: clientEmail, password: clientBody.password }).expect(200);
    const me = await request(server()).get('/api/v1/auth/me').set('Authorization', `Bearer ${login.body.data.accessToken}`).expect(200);
    expect(me.body.data.role).toBe('CLIENT');
    expect(me.body.data).not.toHaveProperty('passwordHash');
  });

  it('registers an engineer as PENDING_VERIFICATION and hides the full ID number', async () => {
    const res = await request(server()).post('/api/v1/auth/register/engineer').send({
      fullName: 'Test Engineer', email: engineerEmail, phone: `01${run.padStart(8, '2')}`, password: 'Str0ng-Passw0rd',
      nationalIdNumber: '12345678', residentialLocation: 'Roysambu, Nairobi', highestQualification: 'Diploma in ICT', institution: 'Test Institute',
      yearsExperience: 4, specialisations: ['cctv', 'networking-cabling'], county: 'Nairobi', subCounty: 'Kasarani', maxTravelKm: 25, acceptTerms: true,
    }).expect(201);
    const overview = await request(server()).get('/api/v1/engineers/me').set('Authorization', `Bearer ${res.body.data.accessToken}`).expect(200);
    expect(overview.body.data.status).toBe('PENDING_VERIFICATION');
    expect(overview.body.data.nationalIdLast4).toBe('5678');
    expect(JSON.stringify(overview.body.data)).not.toContain('12345678');
    const stored = await prisma.engineerProfile.findFirstOrThrow({ where: { user: { email: engineerEmail } } });
    expect(stored.nationalIdEnc).not.toContain('12345678');
  });

  it('enforces role boundaries and authentication', async () => {
    await request(server()).get('/api/v1/auth/me').expect(401);
    const login = await request(server()).post('/api/v1/auth/login').send({ email: clientEmail, password: clientBody.password });
    const token = login.body.data.accessToken;
    await request(server()).get('/api/v1/admin/engineers').set('Authorization', `Bearer ${token}`).expect(403);
    await request(server()).get('/api/v1/engineers/me').set('Authorization', `Bearer ${token}`).expect(403);
  });

  it('serves the public catalogue', async () => {
    const res = await request(server()).get('/api/v1/catalogue/categories').expect(200);
    expect(res.body.data.length).toBe(7);
    const counties = await request(server()).get('/api/v1/catalogue/counties').expect(200);
    expect(counties.body.data.length).toBe(47);
  });

  it('rejects non-document uploads even when the extension says PDF', async () => {
    const login = await request(server()).post('/api/v1/auth/login').send({ email: engineerEmail, password: 'Str0ng-Passw0rd' });
    await request(server()).post('/api/v1/engineers/me/documents').set('Authorization', `Bearer ${login.body.data.accessToken}`)
      .field('type', 'NATIONAL_ID').attach('file', Buffer.from('MZ-not-a-pdf'), 'id.pdf').expect(400);
    await request(server()).post('/api/v1/engineers/me/documents').set('Authorization', `Bearer ${login.body.data.accessToken}`)
      .field('type', 'NATIONAL_ID').attach('file', Buffer.from('%PDF-1.4\n%fake but valid header'), 'id.pdf').expect(201);
  });
});
