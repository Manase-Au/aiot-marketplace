import { Body, Controller, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Query, Req, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import { memoryStorage } from 'multer';
import type { Request } from 'express';
import { randomBytes, timingSafeEqual } from 'crypto';
import { z } from 'zod';
import { CompletionReportInput, InitiatePaymentInput, attachmentTagSchema, completionReportSchema, initiatePaymentSchema } from '@aiot/shared';
import { AuthUser, CurrentUser, Public, Roles } from '../common/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { PrismaService } from '../prisma/prisma.service';
import { env } from '../config/env';
import { PaymentsService } from './payments.service';
import { RefundsService } from './refunds.service';
import { PayoutsService } from './payouts.service';
import { CompletionService } from './completion.service';
import { EarningsService } from './earnings.service';
import { PAYMENT_PROVIDER, PaymentProvider } from './provider';

// ----------------------------------------------------------------------------- client
@ApiTags('payments')
@Roles('CLIENT')
@Controller()
export class ClientPaymentsController {
  constructor(private payments: PaymentsService, private completion: CompletionService) {}

  @Post('jobs/:id/payments') @Throttle({ default: { limit: 10, ttl: 3_600_000 } })
  initiate(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(initiatePaymentSchema)) body: InitiatePaymentInput) { return this.payments.initiate(u.id, id, body); }

  @Get('payments/:id') @SkipThrottle()
  status(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.payments.statusForClient(u.id, id); }

  @Post('jobs/:id/confirm-completion') @HttpCode(200)
  confirm(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.completion.confirm(u.id, id); }
}

// ----------------------------------------------------------------------------- engineer
@ApiTags('engineer-finance')
@Roles('ENGINEER')
@Controller('engineers/me')
export class EngineerFinanceController {
  constructor(private completion: CompletionService, private earnings: EarningsService) {}

  @Get('earnings')
  mine(@CurrentUser() u: AuthUser) { return this.earnings.forEngineer(u.id); }

  @Post('jobs/:jobId/photos')
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: env().MAX_UPLOAD_MB * 5 * 1024 * 1024, files: 1 } }))
  photo(@CurrentUser() u: AuthUser, @Param('jobId', ParseUUIDPipe) jobId: string, @Body(new ZodPipe(attachmentTagSchema)) body: { tag: 'BEFORE' | 'AFTER' | 'OTHER' }, @UploadedFile() file?: Express.Multer.File) { return this.completion.addPhoto(u.id, jobId, file, body.tag); }

  @Post('jobs/:jobId/completion')
  complete(@CurrentUser() u: AuthUser, @Param('jobId', ParseUUIDPipe) jobId: string, @Body(new ZodPipe(completionReportSchema)) body: CompletionReportInput) { return this.completion.submit(u.id, jobId, body); }
}

// ----------------------------------------------------------------------------- provider callbacks
const ACK = { ResultCode: 0, ResultDesc: 'Accepted' };

/**
 * Callback endpoints are public by necessity (Safaricom calls them), so they are protected by (1) an unguessable secret in
 * the URL, (2) an optional source-IP allowlist, and (3) never trusting the body: payments are re-verified with the provider.
 */
@ApiTags('payment-callbacks')
@Public() @SkipThrottle()
@Controller('payments/callbacks')
export class CallbacksController {
  constructor(private payments: PaymentsService, private refunds: RefundsService, private payouts: PayoutsService) {}

  private guard(secret: string, req: Request) {
    const expected = env().MPESA_CALLBACK_SECRET;
    const a = Buffer.from(secret ?? ''); const b = Buffer.from(expected ?? '');
    if (!expected || a.length !== b.length || !timingSafeEqual(a, b)) throw new NotFoundException();   // 404, not 401: do not reveal the endpoint exists
    const allow = env().MPESA_CALLBACK_ALLOWED_IPS?.split(',').map((s) => s.trim()).filter(Boolean);
    if (allow?.length && !allow.includes(req.ip ?? '')) throw new NotFoundException();
  }

  @Post('mpesa/:secret') @HttpCode(200)
  async stk(@Param('secret') secret: string, @Body() body: unknown, @Req() req: Request) { this.guard(secret, req); await this.payments.handleStkCallback(body).catch(() => 'ERROR'); return ACK; }

  @Post('mpesa-reversal-result/:secret') @HttpCode(200)
  async reversal(@Param('secret') secret: string, @Body() body: unknown, @Req() req: Request) { this.guard(secret, req); await this.refunds.handleResult(body).catch(() => 'ERROR'); return ACK; }

  @Post('mpesa-b2c-result/:secret') @HttpCode(200)
  async b2c(@Param('secret') secret: string, @Body() body: unknown, @Req() req: Request) { this.guard(secret, req); await this.payouts.handleResult(body).catch(() => 'ERROR'); return ACK; }

  /** Queue time-outs carry no result. Nothing is credited; the item stays PROCESSING for manual follow-up. */
  @Post('mpesa-timeout/:secret') @HttpCode(200)
  timeout(@Param('secret') secret: string, @Req() req: Request) { this.guard(secret, req); return ACK; }
}

// ----------------------------------------------------------------------------- sandbox simulator (never available in production)
const sandboxOutcome = z.object({ outcome: z.enum(['success', 'cancelled', 'insufficient', 'timeout']) });
const sandboxSimulate = z.object({ kind: z.enum(['refund', 'payout']), id: z.string().uuid(), outcome: z.enum(['success', 'failed']) });

@ApiTags('sandbox')
@Controller('payments/sandbox')
export class SandboxController {
  constructor(private prisma: PrismaService, private payments: PaymentsService, private refunds: RefundsService, private payouts: PayoutsService, @Inject(PAYMENT_PROVIDER) private provider: PaymentProvider) {}

  private ensure() { if (this.provider.name !== 'sandbox' || env().NODE_ENV === 'production') throw new NotFoundException(); }

  /** Stands in for the customer pressing "OK" or "Cancel" on their phone. The result is still verified through the provider seam. */
  @Roles('CLIENT') @Post(':id/outcome') @HttpCode(200)
  async phone(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(sandboxOutcome)) body: z.infer<typeof sandboxOutcome>) {
    this.ensure();
    const p = await this.prisma.payment.findFirst({ where: { id, job: { clientId: u.id } } });
    if (!p || !p.checkoutRequestId) throw new NotFoundException('Payment not found');
    await this.prisma.payment.update({ where: { id }, data: { providerMeta: { ...((p.providerMeta as object) ?? {}), sandboxOutcome: body.outcome } } });
    const ok = body.outcome === 'success';
    await this.payments.handleStkCallback({
      Body: { stkCallback: {
        MerchantRequestID: p.merchantRequestId, CheckoutRequestID: p.checkoutRequestId, ResultCode: ok ? 0 : body.outcome === 'cancelled' ? 1032 : 1, ResultDesc: ok ? 'The service request is processed successfully.' : body.outcome,
        ...(ok ? { CallbackMetadata: { Item: [{ Name: 'Amount', Value: Number(p.amountMinor / 100n) }, { Name: 'MpesaReceiptNumber', Value: `SBX${randomBytes(4).toString('hex').toUpperCase()}` }, { Name: 'PhoneNumber', Value: Number(p.phone.replace('+', '')) }] } } : {}),
      } },
    });
    return this.payments.statusForClient(u.id, id);
  }

  /** Stands in for Safaricom's async result for a refund or payout. Super admin only. */
  @Roles('SUPER_ADMIN') @Post('simulate') @HttpCode(200)
  async simulate(@Body(new ZodPipe(sandboxSimulate)) body: z.infer<typeof sandboxSimulate>) {
    this.ensure();
    const row = body.kind === 'refund' ? await this.prisma.refund.findUnique({ where: { id: body.id } }) : await this.prisma.payout.findUnique({ where: { id: body.id } });
    if (!row?.providerOriginator) throw new NotFoundException('Nothing to simulate: the item has not been sent to the provider.');
    const result = { Result: { ResultCode: body.outcome === 'success' ? 0 : 2001, ResultDesc: body.outcome === 'success' ? 'The service request is processed successfully.' : 'Simulated failure', OriginatorConversationID: row.providerOriginator, TransactionID: `SBX${randomBytes(4).toString('hex').toUpperCase()}` } };
    return { outcome: body.kind === 'refund' ? await this.refunds.handleResult(result) : await this.payouts.handleResult(result) };
  }
}
