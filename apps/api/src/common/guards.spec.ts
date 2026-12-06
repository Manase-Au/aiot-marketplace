import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard, RolesGuard } from './guards';

const ctx = (req: any, meta: Record<string, unknown> = {}) => ({
  switchToHttp: () => ({ getRequest: () => req }),
  getHandler: () => ({ meta }), getClass: () => ({}),
}) as any;

const reflectorWith = (meta: Record<string, unknown>) =>
  ({ getAllAndOverride: (key: string) => meta[key] }) as unknown as Reflector;

describe('AuthGuard', () => {
  const prisma = (user: any) => ({ user: { findFirst: jest.fn().mockResolvedValue(user) } }) as any;
  const jwt = (payload: any, fail = false) => ({ verifyAsync: fail ? jest.fn().mockRejectedValue(new Error('bad')) : jest.fn().mockResolvedValue(payload) }) as any;

  it('lets @Public routes through', async () => {
    const g = new AuthGuard(reflectorWith({ isPublic: true }), jwt({}), prisma(null));
    expect(await g.canActivate(ctx({ headers: {} }))).toBe(true);
  });

  it('rejects missing and invalid tokens', async () => {
    await expect(new AuthGuard(reflectorWith({}), jwt({}), prisma(null)).canActivate(ctx({ headers: {} }))).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(new AuthGuard(reflectorWith({}), jwt({}, true), prisma(null)).canActivate(ctx({ headers: { authorization: 'Bearer x' } }))).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects suspended accounts immediately, even with a valid token', async () => {
    const g = new AuthGuard(reflectorWith({}), jwt({ sub: 'u1', role: 'CLIENT', mfa: false }), prisma({ id: 'u1', status: 'SUSPENDED', role: { name: 'CLIENT' } }));
    await expect(g.canActivate(ctx({ headers: { authorization: 'Bearer x' } }))).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('trusts the database role, not the role claimed in the token', async () => {
    const req: any = { headers: { authorization: 'Bearer x' } };
    const g = new AuthGuard(reflectorWith({}), jwt({ sub: 'u1', role: 'SUPER_ADMIN', mfa: true }), prisma({ id: 'u1', status: 'ACTIVE', role: { name: 'CLIENT' } }));
    await g.canActivate(ctx(req));
    expect(req.user.role).toBe('CLIENT');
  });

  it('blocks administrators whose token lacks MFA', async () => {
    const g = new AuthGuard(reflectorWith({}), jwt({ sub: 'a1', role: 'ADMIN', mfa: false }), prisma({ id: 'a1', status: 'ACTIVE', role: { name: 'ADMIN' } }));
    await expect(g.canActivate(ctx({ headers: { authorization: 'Bearer x' } }))).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('confines an mfa-setup token to MFA routes', async () => {
    const payload = { sub: 'a1', role: 'ADMIN', mfa: false, scope: 'mfa-setup' };
    const user = { id: 'a1', status: 'ACTIVE', role: { name: 'ADMIN' } };
    const req = () => ({ headers: { authorization: 'Bearer x' } });
    await expect(new AuthGuard(reflectorWith({}), jwt(payload), prisma(user)).canActivate(ctx(req()))).rejects.toBeInstanceOf(ForbiddenException);
    expect(await new AuthGuard(reflectorWith({ allowMfaSetup: true }), jwt(payload), prisma(user)).canActivate(ctx(req()))).toBe(true);
  });
});

describe('RolesGuard', () => {
  it('allows matching roles and blocks others', () => {
    const g = new RolesGuard(reflectorWith({ roles: ['ADMIN', 'SUPER_ADMIN'] }));
    expect(g.canActivate(ctx({ user: { role: 'ADMIN' } }))).toBe(true);
    expect(() => g.canActivate(ctx({ user: { role: 'CLIENT' } }))).toThrow(ForbiddenException);
    expect(() => g.canActivate(ctx({ user: { role: 'ENGINEER' } }))).toThrow(ForbiddenException);
  });
  it('allows routes with no role requirement', () => {
    expect(new RolesGuard(reflectorWith({})).canActivate(ctx({ user: { role: 'CLIENT' } }))).toBe(true);
  });
});
