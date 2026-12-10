
import { Body, Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { z } from 'zod';
import {
  forgotPasswordSchema,
  loginSchema,
  mfaConfirmSchema,
  phoneOtpVerifySchema,
  registerClientSchema,
  registerEngineerSchema,
  resetPasswordSchema,
  verifyEmailSchema,
  LoginInput,
  RegisterClientInput,
  RegisterEngineerInput,
} from '@aiot/shared';
import { AuthService, RequestCtx, SessionResult } from './auth.service';
import { AllowMfaSetup, AuthUser, CurrentUser, Public } from '../common/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { env } from '../config/env';

const phoneChangeRequestSchema = z.object({
  phone: z.string().trim().min(9).max(20),
  password: z.string().min(1).max(200),
});

const COOKIE = 'aiot_rt';

const ctxOf = (req: Request): RequestCtx => ({
  ip: req.ip,
  userAgent: req.headers['user-agent'],
});

// Cross-site cookie configuration for Netlify frontend and Render API.
const refreshCookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/api/v1/auth',
};

function setRefreshCookie(res: Response, s: SessionResult) {
  res.cookie(COOKIE, s.refreshToken, {
    ...refreshCookieOptions,
    expires: s.refreshExpiresAt,
  });
}

const clearRefreshCookie = (res: Response) =>
  res.clearCookie(COOKIE, refreshCookieOptions);

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private auth: AuthService) {}

  @Public()
  @Throttle({ default: { limit: 10, ttl: 3_600_000 } })
  @Post('register/client')
  async registerClient(
    @Body(new ZodPipe(registerClientSchema)) body: RegisterClientInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const s = await this.auth.registerClient(body, ctxOf(req));
    setRefreshCookie(res, s);
    return { accessToken: s.accessToken };
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 3_600_000 } })
  @Post('register/engineer')
  async registerEngineer(
    @Body(new ZodPipe(registerEngineerSchema)) body: RegisterEngineerInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const s = await this.auth.registerEngineer(body, ctxOf(req));
    setRefreshCookie(res, s);
    return { accessToken: s.accessToken };
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(200)
  @Post('login')
  async login(
    @Body(new ZodPipe(loginSchema)) body: LoginInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const r = await this.auth.login(body, ctxOf(req));

    if (r.kind === 'session') {
      setRefreshCookie(res, r.session);
      return { status: 'ok', accessToken: r.session.accessToken };
    }

    if (r.kind === 'mfa_required') {
      return { status: 'mfa_required' };
    }

    return { status: 'mfa_setup_required', setupToken: r.setupToken };
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @HttpCode(200)
  @Post('refresh')
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    // Safe diagnostic: never log the actual refresh token.
    console.log(
      '[AUTH REFRESH] Cookie received:',
      Boolean(req.cookies?.[COOKIE]),
    );

    const s = await this.auth.refresh(req.cookies?.[COOKIE], ctxOf(req));

    setRefreshCookie(res, s);

    return { accessToken: s.accessToken };
  }

  @Public()
  @HttpCode(200)
  @Post('logout')
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.auth.logout(req.cookies?.[COOKIE]);
    clearRefreshCookie(res);
    return { loggedOut: true };
  }

  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.auth.me(user.id);
  }

  // Administrator two-factor enrolment
  @AllowMfaSetup()
  @Post('mfa/setup')
  @HttpCode(200)
  mfaSetup(@CurrentUser() user: AuthUser) {
    return this.auth.mfaSetup(user.id);
  }

  @AllowMfaSetup()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('mfa/confirm')
  @HttpCode(200)
  async mfaConfirm(
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(mfaConfirmSchema)) body: { code: string },
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const s = await this.auth.mfaConfirm(user.id, body.code, ctxOf(req));
    setRefreshCookie(res, s);
    return { accessToken: s.accessToken };
  }

  // Verification and recovery
  @Public()
  @Throttle({ default: { limit: 20, ttl: 3_600_000 } })
  @HttpCode(200)
  @Post('verify-email')
  async verifyEmail(@Body(new ZodPipe(verifyEmailSchema)) body: { token: string }) {
    await this.auth.verifyEmail(body.token);
    return { verified: true };
  }

  @Throttle({ default: { limit: 3, ttl: 3_600_000 } })
  @HttpCode(200)
  @Post('resend-verification')
  async resend(@CurrentUser() user: AuthUser) {
    await this.auth.resendVerification(user.id);
    return { sent: true };
  }

  @Throttle({ default: { limit: 3, ttl: 3_600_000 } })
  @HttpCode(200)
  @Post('phone/request-otp')
  async requestOtp(@CurrentUser() user: AuthUser) {
    await this.auth.requestPhoneOtp(user.id);
    return { sent: true };
  }

  @Throttle({ default: { limit: 10, ttl: 3_600_000 } })
  @HttpCode(200)
  @Post('phone/verify')
  async verifyPhone(
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(phoneOtpVerifySchema)) body: { code: string },
  ) {
    await this.auth.verifyPhoneOtp(user.id, body.code);
    return { verified: true };
  }

  @Throttle({ default: { limit: 5, ttl: 3_600_000 } })
  @HttpCode(200)
  @Post('phone/change/request')
  async requestPhoneChange(
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(phoneChangeRequestSchema)) body: { phone: string; password: string },
    @Req() req: Request,
  ) {
    await this.auth.requestPhoneChange(user.id, body.phone, body.password, ctxOf(req));
    return { sent: true };
  }

  @Throttle({ default: { limit: 10, ttl: 3_600_000 } })
  @HttpCode(200)
  @Post('phone/change/confirm')
  async confirmPhoneChange(
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(phoneOtpVerifySchema)) body: { code: string },
    @Req() req: Request,
  ) {
    return this.auth.confirmPhoneChange(user.id, body.code, ctxOf(req));
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 3_600_000 } })
  @HttpCode(200)
  @Post('forgot-password')
  async forgot(
    @Body(new ZodPipe(forgotPasswordSchema)) body: { email: string },
    @Req() req: Request,
  ) {
    await this.auth.forgotPassword(body.email, ctxOf(req));
    return {
      message: 'If an account exists for that email, a reset link is on its way.',
    };
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 3_600_000 } })
  @HttpCode(200)
  @Post('reset-password')
  async reset(
    @Body(new ZodPipe(resetPasswordSchema)) body: { token: string; password: string },
    @Req() req: Request,
  ) {
    await this.auth.resetPassword(body.token, body.password, ctxOf(req));
    return { reset: true };
  }
}
