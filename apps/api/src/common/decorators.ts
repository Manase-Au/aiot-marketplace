import { SetMetadata, createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { RoleName } from '@aiot/shared';

export const IS_PUBLIC = 'isPublic';
export const Public = () => SetMetadata(IS_PUBLIC, true);

export const ROLES_KEY = 'roles';
export const Roles = (...roles: RoleName[]) => SetMetadata(ROLES_KEY, roles);

export const PERMISSIONS_KEY = 'permissions';
export const RequirePermissions = (...keys: string[]) => SetMetadata(PERMISSIONS_KEY, keys);

/** Marks routes that a half-authenticated admin (password OK, MFA not yet enrolled) may call. */
export const ALLOW_MFA_SETUP = 'allowMfaSetup';
export const AllowMfaSetup = () => SetMetadata(ALLOW_MFA_SETUP, true);

export interface AuthUser { id: string; role: RoleName; mfa: boolean; scope?: 'mfa-setup' }

export const CurrentUser = createParamDecorator((_d: unknown, ctx: ExecutionContext): AuthUser =>
  ctx.switchToHttp().getRequest().user);

export const ClientIp = createParamDecorator((_d: unknown, ctx: ExecutionContext): string | undefined =>
  ctx.switchToHttp().getRequest().ip);
