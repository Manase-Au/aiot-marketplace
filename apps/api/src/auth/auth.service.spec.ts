import { randomBytes } from 'crypto';
import { HttpException, UnauthorizedException } from '@nestjs/common';

process.env.WEB_ORIGIN = 'http://localhost:5173';
process.env.DATABASE_URL = 'postgresql://x';
process.env.JWT_ACCESS_SECRET = 'a'.repeat(40);
process.env.DATA_ENCRYPTION_KEY = randomBytes(32).toString('base64');
process.env.OTP_PEPPER = 'p'.repeat(20);

import { JwtService } from '@nestjs/jwt';
import { CryptoService } from '../common/crypto.service';
import { AuthService } from './auth.service';

describe('AuthService.login', () => {
  const crypto = new CryptoService();
  const jwt = new JwtService({ secret: 'a'.repeat(40) });
  let hash: string;
  beforeAll(async () => { hash = await crypto.hashPassword('Correct-Horse-9'); });

  const build = (user: any) => {
    const prisma: any = {
      user: { findFirst: jest.fn().mockResolvedValue(user), update: jest.fn().mockResolvedValue({ failedLoginCount: user?.failedLoginCount + 1 }) },
      loginEvent: { create: jest.fn().mockResolvedValue({}) },
      userSession: { create: jest.fn().mockResolvedValue({}) },
    };
    const audit: any = { log: jest.fn() };
    return { prisma, audit, svc: new AuthService(prisma, crypto, jwt, {} as any, {} as any, audit) };
  };
  const base = { id: 'u1', email: 'a@b.co', status: 'ACTIVE', lockedUntil: null, failedLoginCount: 0, mfaEnabled: false, role: { name: 'CLIENT' } };

  it('signs in a client with a correct password', async () => {
    const { svc, prisma } = build({ ...base, passwordHash: hash });
    const r = await svc.login({ email: 'a@b.co', password: 'Correct-Horse-9' }, {});
    expect(r.kind).toBe('session');
    expect(prisma.userSession.create).toHaveBeenCalled();
  });

  it('gives the same error for unknown email and wrong password', async () => {
    const unknown = build(null);
    const wrong = build({ ...base, passwordHash: hash });
    const e1 = await unknown.svc.login({ email: 'x@y.co', password: 'Whatever-123' }, {}).catch((e) => e);
    const e2 = await wrong.svc.login({ email: 'a@b.co', password: 'Wrong-Pass-123' }, {}).catch((e) => e);
    expect(e1).toBeInstanceOf(UnauthorizedException);
    expect(e2).toBeInstanceOf(UnauthorizedException);
    expect(e1.message).toBe(e2.message);
  });

  it('refuses a locked account even with the right password', async () => {
    const { svc } = build({ ...base, passwordHash: hash, lockedUntil: new Date(Date.now() + 600_000) });
    const err = await svc.login({ email: 'a@b.co', password: 'Correct-Horse-9' }, {}).catch((e) => e);
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(429);
  });

  it('locks the account after the fifth consecutive failure', async () => {
    const { svc, prisma } = build({ ...base, passwordHash: hash, failedLoginCount: 4 });
    prisma.user.update.mockResolvedValueOnce({ failedLoginCount: 5 });
    await svc.login({ email: 'a@b.co', password: 'Wrong-Pass-123' }, {}).catch(() => undefined);
    const lockCall = prisma.user.update.mock.calls.find((c: any[]) => c[0].data.lockedUntil);
    expect(lockCall).toBeDefined();
  });

  it('forces administrators without MFA into setup instead of issuing a session', async () => {
    const { svc, prisma } = build({ ...base, role: { name: 'SUPER_ADMIN' }, passwordHash: hash, mfaEnabled: false });
    const r = await svc.login({ email: 'a@b.co', password: 'Correct-Horse-9' }, {});
    expect(r.kind).toBe('mfa_setup_required');
    expect(prisma.userSession.create).not.toHaveBeenCalled();
  });

  it('asks enrolled administrators for a code before issuing a session', async () => {
    const { svc, prisma } = build({ ...base, role: { name: 'ADMIN' }, passwordHash: hash, mfaEnabled: true, mfaSecretEnc: 'x' });
    const r = await svc.login({ email: 'a@b.co', password: 'Correct-Horse-9' }, {});
    expect(r.kind).toBe('mfa_required');
    expect(prisma.userSession.create).not.toHaveBeenCalled();
  });

  it('rejects suspended accounts', async () => {
    const { svc } = build({ ...base, status: 'SUSPENDED', passwordHash: hash });
    await expect(svc.login({ email: 'a@b.co', password: 'Correct-Horse-9' }, {})).rejects.toThrow(/not active/);
  });
});
