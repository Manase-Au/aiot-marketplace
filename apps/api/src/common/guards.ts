import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma/prisma.service';
import { ALLOW_MFA_SETUP, AuthUser, IS_PUBLIC, PERMISSIONS_KEY, ROLES_KEY } from './decorators';
import type { RoleName } from '@aiot/shared';

const ADMIN_ROLES: RoleName[] = ['ADMIN', 'SUPER_ADMIN'];

/** Verifies the bearer token AND re-checks the account state in the database, so suspensions apply immediately. */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private reflector: Reflector, private jwt: JwtService, private prisma: PrismaService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const req = ctx.switchToHttp().getRequest();
    const header: string | undefined = req.headers['authorization'];
    if (!header?.startsWith('Bearer ')) throw new UnauthorizedException('Sign in to continue');

    let payload: { sub: string; role: RoleName; mfa: boolean; scope?: 'mfa-setup' };
    try { payload = await this.jwt.verifyAsync(header.slice(7), { algorithms: ['HS256'] }); }
    catch { throw new UnauthorizedException('Your session has expired. Sign in again.'); }

    const user = await this.prisma.user.findFirst({
      where: { id: payload.sub, deletedAt: null },
      select: { id: true, status: true, role: { select: { name: true } } },
    });
    if (!user || user.status !== 'ACTIVE') throw new UnauthorizedException('This account is not active');

    const role = user.role.name as RoleName; // DB is the source of truth, not the token
    if (payload.scope === 'mfa-setup' && !this.reflector.getAllAndOverride<boolean>(ALLOW_MFA_SETUP, targets)) {
      throw new ForbiddenException('Finish setting up two-factor authentication first');
    }
    if (ADMIN_ROLES.includes(role) && !payload.mfa && payload.scope !== 'mfa-setup') {
      throw new ForbiddenException('Two-factor authentication is required for administrators');
    }
    req.user = { id: user.id, role, mfa: payload.mfa, scope: payload.scope } satisfies AuthUser;
    return true;
  }
}

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private reflector: Reflector) {}
  canActivate(ctx: ExecutionContext): boolean {
    const roles = this.reflector.getAllAndOverride<RoleName[]>(ROLES_KEY, [ctx.getHandler(), ctx.getClass()]);
    if (!roles?.length) return true;
    const user: AuthUser | undefined = ctx.switchToHttp().getRequest().user;
    if (!user || !roles.includes(user.role)) throw new ForbiddenException('You do not have access to this resource');
    return true;
  }
}

@Injectable()
export class PermissionsGuard implements CanActivate {
  private cache = new Map<string, { keys: Set<string>; at: number }>();
  constructor(private reflector: Reflector, private prisma: PrismaService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const needed = this.reflector.getAllAndOverride<string[]>(PERMISSIONS_KEY, [ctx.getHandler(), ctx.getClass()]);
    if (!needed?.length) return true;
    const user: AuthUser | undefined = ctx.switchToHttp().getRequest().user;
    if (!user) throw new ForbiddenException('You do not have access to this resource');
    const keys = await this.permissionsFor(user.role);
    if (!needed.every((k) => keys.has(k))) throw new ForbiddenException('You do not have permission to do this');
    return true;
  }

  private async permissionsFor(role: RoleName): Promise<Set<string>> {
    const hit = this.cache.get(role);
    if (hit && Date.now() - hit.at < 60_000) return hit.keys;
    const rows = await this.prisma.rolePermission.findMany({
      where: { role: { name: role } }, select: { permission: { select: { key: true } } },
    });
    const keys = new Set(rows.map((r) => r.permission.key));
    this.cache.set(role, { keys, at: Date.now() });
    return keys;
  }
}
