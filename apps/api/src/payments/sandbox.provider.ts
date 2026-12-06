import { Injectable } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { AsyncAck, PaymentProvider, PayoutRequest, RefundRequest, StkQueryResult, StkRequest, StkResponse } from './provider';

/**
 * LOCAL SIMULATOR, NOT M-PESA. It exists so the whole payment flow can be developed and tested without Safaricom
 * credentials. Env validation refuses to start with PAYMENTS_PROVIDER=sandbox in production.
 *
 * It does not confirm anything by itself: the outcome is chosen by a person pressing a button in the sandbox panel
 * (which stands in for the customer approving or cancelling on their phone), and the application then verifies it
 * through `stkQuery` exactly as it would with Safaricom.
 */
@Injectable()
export class SandboxProvider implements PaymentProvider {
  readonly name = 'sandbox' as const;
  constructor(private prisma: PrismaService) {}

  async stkPush(_r: StkRequest): Promise<StkResponse> {
    return { merchantRequestId: `SBX-M-${randomBytes(6).toString('hex')}`, checkoutRequestId: `ws_CO_SBX_${randomBytes(10).toString('hex')}` };
  }

  async stkQuery(checkoutRequestId: string): Promise<StkQueryResult> {
    const p = await this.prisma.payment.findUnique({ where: { checkoutRequestId }, select: { providerMeta: true } });
    const outcome = (p?.providerMeta as { sandboxOutcome?: string } | null)?.sandboxOutcome;
    switch (outcome) {
      case 'success': return { state: 'SUCCESS', resultCode: '0', resultDesc: 'The service request is processed successfully.' };
      case 'cancelled': return { state: 'CANCELLED', resultCode: '1032', resultDesc: 'Request cancelled by user' };
      case 'insufficient': return { state: 'FAILED', resultCode: '1', resultDesc: 'The balance is insufficient for the transaction' };
      case 'timeout': return { state: 'FAILED', resultCode: '1037', resultDesc: 'DS timeout user cannot be reached' };
      default: return { state: 'PENDING' };
    }
  }

  async refund(_r: RefundRequest): Promise<AsyncAck> { return { originatorConversationId: `SBX-RF-${randomBytes(8).toString('hex')}` }; }
  async payout(_r: PayoutRequest): Promise<AsyncAck> { return { originatorConversationId: `SBX-PO-${randomBytes(8).toString('hex')}` }; }
}
