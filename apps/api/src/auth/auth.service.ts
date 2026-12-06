import { ConflictException, ForbiddenException, HttpException, HttpStatus, Injectable, UnauthorizedException, BadRequestException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Prisma, TokenType } from '@prisma/client';
import { randomInt } from 'crypto';
import { authenticator } from 'otplib';
import * as QRCode from 'qrcode';
import { RegisterClientInput, RegisterEngineerInput, LoginInput, TERMS_VERSION, RoleName, normalizeKenyanPhone } from '@aiot/shared';
import { PrismaService } from '../prisma/prisma.service';
import { CryptoService } from '../common/crypto.service';
import { MailService } from '../mail/mail.service';
import { SmsService } from '../mail/sms.service';
import { AuditService } from '../audit/audit.service';
import { env } from '../config/env';

export interface RequestCtx { ip?: string; userAgent?: string }
export interface SessionResult { accessToken: string; refreshToken: string; refreshExpiresAt: Date }

const MAX_FAILED_LOGINS = 5;
const LOCK_MINUTES = 15;
const ADMIN_ROLES: RoleName[] = ['ADMIN', 'SUPER_ADMIN'];

authenticator.options = { window: 1 };

@Injectable()
export class AuthService {
  private dummyHash?: Promise<string>;

  constructor(
    private prisma: PrismaService,
    private crypto: CryptoService,
    private jwt: JwtService,
    private mail: MailService,
    private sms: SmsService,
    private audit: AuditService,
  ) {}

  // ------------------------------------------------------------------ registration
  async registerClient(input: RegisterClientInput, ctx: RequestCtx): Promise<SessionResult> {
    const role = await this.role('CLIENT');
    const passwordHash = await this.crypto.hashPassword(input.password);
    try {
      const user = await this.prisma.$transaction(async (tx) => {
        const corporate = input.accountType === 'BUSINESS'
          ? await tx.corporateAccount.create({ data: { companyName: input.companyName! } })
          : null;
        return tx.user.create({
          data: {
            email: input.email, phone: input.phone, fullName: input.fullName, passwordHash, roleId: role.id,
            termsVersion: TERMS_VERSION, consentAcceptedAt: new Date(),
            clientProfile: { create: { accountType: input.accountType, corporateAccountId: corporate?.id } },
          },
          include: { role: true },
        });
      });
      await this.audit.log({ actorId: user.id, action: 'auth.register_client', entityType: 'User', entityId: user.id, ip: ctx.ip });
      await this.sendVerificationEmail(user.id, user.email, user.fullName);
      return this.createSession({ id: user.id, role: 'CLIENT' }, ctx);
    } catch (e) { throw this.mapUniqueError(e); }
  }

  async registerEngineer(input: RegisterEngineerInput, ctx: RequestCtx): Promise<SessionResult> {
    const role = await this.role('ENGINEER');
    const specs = await this.prisma.specialisation.findMany({ where: { slug: { in: input.specialisations }, active: true } });
    if (specs.length !== new Set(input.specialisations).size) throw new BadRequestException('One or more specialisations are not available');
    const passwordHash = await this.crypto.hashPassword(input.password);
    try {
      const user = await this.prisma.user.create({
        data: {
          email: input.email, phone: input.phone, fullName: input.fullName, passwordHash, roleId: role.id,
          termsVersion: TERMS_VERSION, consentAcceptedAt: new Date(),
          engineer: {
            create: {
              // Engineers always start as PENDING_VERIFICATION. Only an administrator can change this.
              status: 'PENDING_VERIFICATION',
              nationalIdEnc: this.crypto.encrypt(input.nationalIdNumber),
              nationalIdLast4: input.nationalIdNumber.slice(-4),
              residentialLocation: input.residentialLocation,
              emergencyContactName: input.emergencyContactName,
              emergencyContactPhone: input.emergencyContactPhone,
              highestQualification: input.highestQualification,
              institution: input.institution,
              yearsExperience: input.yearsExperience,
              previousEmployment: input.previousEmployment,
              references: input.references as unknown as Prisma.InputJsonValue,
              county: input.county, subCounty: input.subCounty,
              preferredLocations: input.preferredLocations, maxTravelKm: input.maxTravelKm,
              availabilityNote: input.availabilityNote,
              qualifications: { create: input.certifications },
              licences: { create: input.licences },
              specialisations: { create: specs.map((s) => ({ specialisationId: s.id })) },
            },
          },
        },
      });
      await this.audit.log({ actorId: user.id, action: 'auth.register_engineer', entityType: 'User', entityId: user.id, ip: ctx.ip });
      await this.sendVerificationEmail(user.id, user.email, user.fullName);
      return this.createSession({ id: user.id, role: 'ENGINEER' }, ctx);
    } catch (e) { throw this.mapUniqueError(e); }
  }

  // ------------------------------------------------------------------ login / sessions
  async login(input: LoginInput, ctx: RequestCtx): Promise<
    | { kind: 'session'; session: SessionResult }
    | { kind: 'mfa_required' }
    | { kind: 'mfa_setup_required'; setupToken: string }
  > {
    const user = await this.prisma.user.findFirst({ where: { email: input.email, deletedAt: null }, include: { role: true } });

    if (!user) {
      // Burn comparable CPU time so response timing does not reveal whether the email exists.
      this.dummyHash ??= this.crypto.hashPassword('dummy-password-for-timing');
      await this.crypto.verifyPassword(await this.dummyHash, input.password);
      await this.recordLogin(null, input.email, false, 'unknown_email', ctx);
      throw new UnauthorizedException('Incorrect email or password');
    }
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      const mins = Math.ceil((user.lockedUntil.getTime() - Date.now()) / 60_000);
      await this.recordLogin(user.id, user.email, false, 'locked', ctx);
      throw new HttpException(`Too many failed attempts. Try again in ${mins} minute${mins === 1 ? '' : 's'}.`, HttpStatus.TOO_MANY_REQUESTS);
    }

    const passwordOk = await this.crypto.verifyPassword(user.passwordHash, input.password);
    if (!passwordOk) { await this.registerFailure(user.id, user.email, 'bad_password', ctx); throw new UnauthorizedException('Incorrect email or password'); }
    if (user.status !== 'ACTIVE') {
      await this.recordLogin(user.id, user.email, false, `status_${user.status}`, ctx);
      throw new ForbiddenException('This account is not active. Contact A-IOT support.');
    }

    const role = user.role.name as RoleName;
    if (ADMIN_ROLES.includes(role)) {
      if (!user.mfaEnabled) {
        return { kind: 'mfa_setup_required', setupToken: this.signAccess(user.id, role, false, 'mfa-setup', 15) };
      }
      if (!input.mfaCode) return { kind: 'mfa_required' };
      if (!this.checkTotp(user.mfaSecretEnc!, input.mfaCode)) {
        await this.registerFailure(user.id, user.email, 'bad_mfa', ctx);
        throw new UnauthorizedException('Incorrect authentication code');
      }
    }

    await this.prisma.user.update({ where: { id: user.id }, data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date(), lastLoginIp: ctx.ip } });
    await this.recordLogin(user.id, user.email, true, undefined, ctx);
    return { kind: 'session', session: await this.createSession({ id: user.id, role }, ctx) };
  }

  /** Rotates the refresh token. Presenting an already-used token is treated as theft: every session is revoked. */
  async refresh(rawToken: string | undefined, ctx: RequestCtx): Promise<SessionResult> {
    if (!rawToken) throw new UnauthorizedException('Sign in to continue');
    const session = await this.prisma.userSession.findUnique({
      where: { refreshTokenHash: this.crypto.sha256(rawToken) }, include: { user: { include: { role: true } } },
    });
    if (!session) throw new UnauthorizedException('Sign in to continue');
    if (session.revokedAt) {
      await this.prisma.userSession.updateMany({ where: { userId: session.userId, revokedAt: null }, data: { revokedAt: new Date() } });
      await this.audit.log({ actorId: session.userId, action: 'auth.refresh_reuse_detected', entityType: 'User', entityId: session.userId, ip: ctx.ip });
      throw new UnauthorizedException('Your session is no longer valid. Sign in again.');
    }
    if (session.expiresAt < new Date() || session.user.status !== 'ACTIVE' || session.user.deletedAt) {
      throw new UnauthorizedException('Your session has expired. Sign in again.');
    }
    await this.prisma.userSession.update({ where: { id: session.id }, data: { revokedAt: new Date() } });
    return this.createSession({ id: session.userId, role: session.user.role.name as RoleName }, ctx);
  }

  async logout(rawToken: string | undefined): Promise<void> {
    if (!rawToken) return;
    await this.prisma.userSession.updateMany({ where: { refreshTokenHash: this.crypto.sha256(rawToken), revokedAt: null }, data: { revokedAt: new Date() } });
  }

  // ------------------------------------------------------------------ MFA (administrators)
  async mfaSetup(userId: string): Promise<{ otpauthUrl: string; qrDataUrl: string; secret: string }> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (user.mfaEnabled) throw new ConflictException('Two-factor authentication is already enabled');
    const secret = authenticator.generateSecret();
    await this.prisma.user.update({ where: { id: userId }, data: { mfaSecretEnc: this.crypto.encrypt(secret) } });
    const otpauthUrl = authenticator.keyuri(user.email, 'A-IOT Admin', secret);
    return { otpauthUrl, qrDataUrl: await QRCode.toDataURL(otpauthUrl), secret };
  }

  async mfaConfirm(userId: string, code: string, ctx: RequestCtx): Promise<SessionResult> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, include: { role: true } });
    if (!user.mfaSecretEnc) throw new BadRequestException('Start two-factor setup first');
    if (!this.checkTotp(user.mfaSecretEnc, code)) throw new UnauthorizedException('Incorrect authentication code');
    await this.prisma.user.update({ where: { id: userId }, data: { mfaEnabled: true, lastLoginAt: new Date(), lastLoginIp: ctx.ip } });
    await this.audit.log({ actorId: userId, action: 'auth.mfa_enabled', entityType: 'User', entityId: userId, ip: ctx.ip });
    return this.createSession({ id: userId, role: user.role.name as RoleName }, ctx);
  }

  // ------------------------------------------------------------------ email / phone verification, password reset
  async verifyEmail(rawToken: string): Promise<void> {
    const token = await this.consumeToken(rawToken, 'EMAIL_VERIFICATION');
    await this.prisma.user.update({ where: { id: token.userId }, data: { emailVerifiedAt: new Date() } });
  }

  async resendVerification(userId: string): Promise<void> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (user.emailVerifiedAt) return;
    await this.sendVerificationEmail(user.id, user.email, user.fullName);
  }

  async requestPhoneOtp(userId: string): Promise<void> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (user.phoneVerifiedAt) return;
    const secureCode = String(randomInt(100000, 1000000)); // CSPRNG, 6 digits
    await this.prisma.verificationToken.updateMany({ where: { userId, type: 'PHONE_OTP', usedAt: null }, data: { usedAt: new Date() } });
    await this.prisma.verificationToken.create({
      data: { userId, type: 'PHONE_OTP', tokenHash: this.crypto.hashOtp(secureCode, userId), expiresAt: new Date(Date.now() + 10 * 60_000) },
    });
    await this.sms.send(user.phone, `Your A-IOT verification code is ${secureCode}. It expires in 10 minutes.`);
  }

  async verifyPhoneOtp(userId: string, code: string): Promise<void> {
    const token = await this.prisma.verificationToken.findFirst({
      where: { userId, type: 'PHONE_OTP', usedAt: null, expiresAt: { gt: new Date() } }, orderBy: { createdAt: 'desc' },
    });
    if (!token || token.attempts >= 5) throw new BadRequestException('That code has expired. Request a new one.');
    if (!this.crypto.safeEqual(token.tokenHash, this.crypto.hashOtp(code, userId))) {
      await this.prisma.verificationToken.update({ where: { id: token.id }, data: { attempts: { increment: 1 } } });
      throw new BadRequestException('Incorrect code');
    }
    await this.prisma.$transaction([
      this.prisma.verificationToken.update({ where: { id: token.id }, data: { usedAt: new Date() } }),
      this.prisma.user.update({ where: { id: userId }, data: { phoneVerifiedAt: new Date() } }),
    ]);
  }

  // ------------------------------------------------------------------ change phone number (also the M-Pesa payout number)
  private maskPhone = (p: string) => `${p.slice(0, 6)}***${p.slice(-3)}`;

  /** A payout already in flight was addressed to the old number, so the number is frozen until it settles. */
  private async assertNoOpenPayout(userId: string): Promise<void> {
    const open = await this.prisma.payout.count({ where: { engineer: { userId }, status: { in: ['PENDING_APPROVAL', 'APPROVED', 'PROCESSING'] } } });
    if (open > 0) throw new BadRequestException('You have a payout in progress. You can change your phone number once it has been paid or cancelled.');
  }

  /** Step 1: needs the account password (so a stolen session cannot redirect money) and sends a code to the NEW number. */
  async requestPhoneChange(userId: string, rawPhone: string, password: string, ctx: RequestCtx): Promise<void> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!(await this.crypto.verifyPassword(user.passwordHash, password))) throw new BadRequestException('Your password is incorrect.');
    const phone = normalizeKenyanPhone(rawPhone);
    if (!phone) throw new BadRequestException('Enter a valid Kenyan mobile number, for example 0712 345 678.');
    if (phone === user.phone) throw new BadRequestException('That is already your phone number.');
    await this.assertNoOpenPayout(userId);
    const taken = await this.prisma.user.findFirst({ where: { phone, id: { not: userId } }, select: { id: true } });
    if (taken) throw new ConflictException('That number cannot be used. Try a different number.');
    const secureCode = String(randomInt(100000, 1000000));
    await this.prisma.verificationToken.updateMany({ where: { userId, type: 'PHONE_CHANGE', usedAt: null }, data: { usedAt: new Date() } });
    await this.prisma.verificationToken.create({
      data: { userId, type: 'PHONE_CHANGE', payload: phone, tokenHash: this.crypto.hashOtp(secureCode, userId), expiresAt: new Date(Date.now() + 10 * 60_000) },
    });
    await this.sms.send(phone, `Your A-IOT code to confirm this number is ${secureCode}. It expires in 10 minutes.`);
    await this.audit.log({ actorId: userId, action: 'auth.phone_change_requested', entityType: 'User', entityId: userId, ip: ctx.ip });
  }

  /** Step 2: the code proves the person holds the new number. Only then does the account (and payout) number change. */
  async confirmPhoneChange(userId: string, code: string, ctx: RequestCtx): Promise<{ phone: string }> {
    const token = await this.prisma.verificationToken.findFirst({
      where: { userId, type: 'PHONE_CHANGE', usedAt: null, expiresAt: { gt: new Date() } }, orderBy: { createdAt: 'desc' },
    });
    if (!token || !token.payload || token.attempts >= 5) throw new BadRequestException('That code has expired. Request a new one.');
    if (!this.crypto.safeEqual(token.tokenHash, this.crypto.hashOtp(code, userId))) {
      await this.prisma.verificationToken.update({ where: { id: token.id }, data: { attempts: { increment: 1 } } });
      throw new BadRequestException('Incorrect code');
    }
    await this.assertNoOpenPayout(userId);
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const newPhone = token.payload;
    try {
      await this.prisma.$transaction([
        this.prisma.verificationToken.update({ where: { id: token.id }, data: { usedAt: new Date() } }),
        this.prisma.user.update({ where: { id: userId }, data: { phone: newPhone, phoneVerifiedAt: new Date() } }),
      ]);
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('That number cannot be used. Try a different number.');
      throw e;
    }
    await this.audit.log({ actorId: userId, action: 'auth.phone_changed', entityType: 'User', entityId: userId, metadata: { from: this.maskPhone(user.phone), to: this.maskPhone(newPhone) }, ip: ctx.ip });
    await this.mail.send(user.email, 'Your A-IOT phone number was changed', `Hello ${user.fullName},\n\nThe phone number on your account was changed to ${this.maskPhone(newPhone)}. Payouts are now sent to this number.\n\nIf this was not you, contact A-IOT support straight away and reset your password.\n\nA-IOT Technologies Limited`);
    return { phone: newPhone };
  }

  /** Always succeeds from the caller's point of view, so it cannot be used to discover registered emails. */
  async forgotPassword(email: string, ctx: RequestCtx): Promise<void> {
    const user = await this.prisma.user.findFirst({ where: { email, deletedAt: null, status: 'ACTIVE' } });
    if (!user) return;
    const raw = await this.createToken(user.id, 'PASSWORD_RESET', 60);
    await this.mail.resetPassword(user.email, user.fullName, `${env().WEB_ORIGIN}/reset-password?token=${raw}`);
    await this.audit.log({ actorId: user.id, action: 'auth.password_reset_requested', entityType: 'User', entityId: user.id, ip: ctx.ip });
  }

  async resetPassword(rawToken: string, password: string, ctx: RequestCtx): Promise<void> {
    const token = await this.consumeToken(rawToken, 'PASSWORD_RESET');
    const passwordHash = await this.crypto.hashPassword(password);
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: token.userId }, data: { passwordHash, failedLoginCount: 0, lockedUntil: null } }),
      this.prisma.userSession.updateMany({ where: { userId: token.userId, revokedAt: null }, data: { revokedAt: new Date() } }),
    ]);
    await this.audit.log({ actorId: token.userId, action: 'auth.password_reset_completed', entityType: 'User', entityId: token.userId, ip: ctx.ip });
  }

  // ------------------------------------------------------------------ profile
  async me(userId: string) {
    const u = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: { role: true, clientProfile: { include: { corporateAccount: true } }, engineer: { select: { id: true, status: true, reviewNote: true } } },
    });
    return {
      id: u.id, email: u.email, phone: u.phone, fullName: u.fullName, role: u.role.name,
      emailVerified: !!u.emailVerifiedAt, phoneVerified: !!u.phoneVerifiedAt, mfaEnabled: u.mfaEnabled,
      client: u.clientProfile ? { accountType: u.clientProfile.accountType, companyName: u.clientProfile.corporateAccount?.companyName ?? null } : null,
      engineer: u.engineer ? { id: u.engineer.id, status: u.engineer.status, reviewNote: u.engineer.reviewNote } : null,
    };
  }

  // ------------------------------------------------------------------ helpers
  private async role(name: RoleName) {
    return this.prisma.role.findUniqueOrThrow({ where: { name } });
  }

  private signAccess(userId: string, role: RoleName, mfa: boolean, scope?: 'mfa-setup', minutes = env().ACCESS_TOKEN_TTL_MINUTES): string {
    return this.jwt.sign({ sub: userId, role, mfa, ...(scope ? { scope } : {}) }, { expiresIn: `${minutes}m`, algorithm: 'HS256' });
  }

  private async createSession(user: { id: string; role: RoleName }, ctx: RequestCtx): Promise<SessionResult> {
    const refreshToken = this.crypto.randomToken();
    const refreshExpiresAt = new Date(Date.now() + env().REFRESH_TOKEN_TTL_DAYS * 86_400_000);
    await this.prisma.userSession.create({
      data: { userId: user.id, refreshTokenHash: this.crypto.sha256(refreshToken), expiresAt: refreshExpiresAt, ip: ctx.ip, userAgent: ctx.userAgent?.slice(0, 300) },
    });
    // Sessions are only created after full authentication, so for admins mfa is always true here.
    return { accessToken: this.signAccess(user.id, user.role, ADMIN_ROLES.includes(user.role)), refreshToken, refreshExpiresAt };
  }

  private checkTotp(secretEnc: string, code: string): boolean {
    try { return authenticator.check(code, this.crypto.decrypt(secretEnc)); } catch { return false; }
  }

  private async registerFailure(userId: string, email: string, reason: string, ctx: RequestCtx) {
    const updated = await this.prisma.user.update({ where: { id: userId }, data: { failedLoginCount: { increment: 1 } } });
    if (updated.failedLoginCount >= MAX_FAILED_LOGINS) {
      await this.prisma.user.update({ where: { id: userId }, data: { lockedUntil: new Date(Date.now() + LOCK_MINUTES * 60_000), failedLoginCount: 0 } });
      await this.audit.log({ actorId: userId, action: 'auth.account_locked', entityType: 'User', entityId: userId, ip: ctx.ip });
    }
    await this.recordLogin(userId, email, false, reason, ctx);
  }

  private recordLogin(userId: string | null, email: string, success: boolean, reason: string | undefined, ctx: RequestCtx) {
    return this.prisma.loginEvent.create({ data: { userId, email, success, reason, ip: ctx.ip, userAgent: ctx.userAgent?.slice(0, 300) } });
  }

  private async createToken(userId: string, type: TokenType, ttlMinutes: number): Promise<string> {
    const raw = this.crypto.randomToken();
    await this.prisma.verificationToken.updateMany({ where: { userId, type, usedAt: null }, data: { usedAt: new Date() } });
    await this.prisma.verificationToken.create({ data: { userId, type, tokenHash: this.crypto.sha256(raw), expiresAt: new Date(Date.now() + ttlMinutes * 60_000) } });
    return raw;
  }

  private async consumeToken(raw: string, type: TokenType) {
    const token = await this.prisma.verificationToken.findFirst({
      where: { tokenHash: this.crypto.sha256(raw), type, usedAt: null, expiresAt: { gt: new Date() } },
    });
    if (!token) throw new BadRequestException('This link is invalid or has expired. Request a new one.');
    await this.prisma.verificationToken.update({ where: { id: token.id }, data: { usedAt: new Date() } });
    return token;
  }

  private async sendVerificationEmail(userId: string, email: string, name: string) {
    const raw = await this.createToken(userId, 'EMAIL_VERIFICATION', 24 * 60);
    await this.mail.verifyEmail(email, name, `${env().WEB_ORIGIN}/verify-email?token=${raw}`);
  }

  private mapUniqueError(e: unknown): unknown {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      return new ConflictException('An account with this email or phone number already exists. Sign in instead.');
    }
    return e;
  }
}
