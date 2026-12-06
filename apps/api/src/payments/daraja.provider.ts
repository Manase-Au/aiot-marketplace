import { BadGatewayException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { minorToWholeKsh } from '@aiot/shared';
import { env } from '../config/env';
import { AsyncAck, PaymentProvider, PayoutRequest, RefundRequest, StkQueryResult, StkRequest, StkResponse } from './provider';

/** Safaricom's STK timestamp: yyyyMMddHHmmss in East Africa Time. */
function timestamp(): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Nairobi', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  return `${p.year}${p.month}${p.day}${p.hour}${p.minute}${p.second}`;
}

/**
 * Real Safaricom Daraja integration. STK Push and STK Query follow the published API.
 * Reversal (refunds) and B2C (payouts) are implemented to the published shape but REQUIRE Safaricom production
 * approval, an initiator and a security credential, and have not been exercised against Safaricom from this codebase.
 * Test every method in the Daraja sandbox before any production use.
 */
@Injectable()
export class DarajaProvider implements PaymentProvider {
  readonly name = 'daraja' as const;
  private readonly log = new Logger('Daraja');
  private token?: { value: string; expiresAt: number };
  private get base() { return env().MPESA_ENV === 'production' ? 'https://api.safaricom.co.ke' : 'https://sandbox.safaricom.co.ke'; }
  private cb(path: string) { return `${env().PUBLIC_API_URL}/api/v1/payments/callbacks/${path}/${env().MPESA_CALLBACK_SECRET}`; }

  private async accessToken(): Promise<string> {
    if (this.token && this.token.expiresAt > Date.now() + 30_000) return this.token.value;
    const basic = Buffer.from(`${env().MPESA_CONSUMER_KEY}:${env().MPESA_CONSUMER_SECRET}`).toString('base64');
    const res = await this.fetchJson('/oauth/v1/generate?grant_type=client_credentials', { headers: { Authorization: `Basic ${basic}` } }, false);
    if (!res.ok || !res.body?.access_token) throw new ServiceUnavailableException('The payment provider is unavailable. Try again shortly.');
    this.token = { value: res.body.access_token, expiresAt: Date.now() + Number(res.body.expires_in ?? 3000) * 1000 };
    return this.token.value;
  }

  private async fetchJson(path: string, init: RequestInit = {}, authed = true): Promise<{ ok: boolean; status: number; body: any }> {
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json', ...(init.headers as Record<string, string> | undefined) };
      if (authed) headers.Authorization = `Bearer ${await this.accessToken()}`;
      const res = await fetch(`${this.base}${path}`, { ...init, headers, signal: AbortSignal.timeout(20_000) });
      return { ok: res.ok, status: res.status, body: await res.json().catch(() => null) };
    } catch (e) {
      if (e instanceof ServiceUnavailableException) throw e;
      this.log.error(`Daraja request to ${path} failed: ${(e as Error).message}`);
      throw new ServiceUnavailableException('The payment provider is unavailable. Try again shortly.');
    }
  }

  private password(ts: string) { return Buffer.from(`${env().MPESA_SHORTCODE}${env().MPESA_PASSKEY}${ts}`).toString('base64'); }

  async stkPush(r: StkRequest): Promise<StkResponse> {
    const ts = timestamp();
    const res = await this.fetchJson('/mpesa/stkpush/v1/processrequest', {
      method: 'POST',
      body: JSON.stringify({
        BusinessShortCode: env().MPESA_SHORTCODE, Password: this.password(ts), Timestamp: ts, TransactionType: 'CustomerPayBillOnline',
        Amount: minorToWholeKsh(r.amountMinor), PartyA: r.phone.replace('+', ''), PartyB: env().MPESA_SHORTCODE, PhoneNumber: r.phone.replace('+', ''),
        CallBackURL: this.cb('mpesa'), AccountReference: r.accountRef.slice(0, 12), TransactionDesc: r.description.slice(0, 13),
      }),
    });
    if (!res.ok || String(res.body?.ResponseCode) !== '0') {
      this.log.warn(`STK push rejected: ${res.status} ${JSON.stringify(res.body)}`);
      throw new BadGatewayException(res.body?.CustomerMessage ?? res.body?.errorMessage ?? 'M-Pesa did not accept the payment request.');
    }
    return { merchantRequestId: res.body.MerchantRequestID, checkoutRequestId: res.body.CheckoutRequestID };
  }

  async stkQuery(checkoutRequestId: string): Promise<StkQueryResult> {
    const ts = timestamp();
    const res = await this.fetchJson('/mpesa/stkpushquery/v1/query', { method: 'POST', body: JSON.stringify({ BusinessShortCode: env().MPESA_SHORTCODE, Password: this.password(ts), Timestamp: ts, CheckoutRequestID: checkoutRequestId }) });
    const code = res.body?.ResultCode;
    if (res.ok && code !== undefined && code !== null) {
      const c = String(code);
      if (c === '0') return { state: 'SUCCESS', resultCode: c, resultDesc: res.body.ResultDesc };
      if (c === '1032') return { state: 'CANCELLED', resultCode: c, resultDesc: res.body.ResultDesc };
      return { state: 'FAILED', resultCode: c, resultDesc: res.body.ResultDesc };
    }
    // Daraja answers "still processing" with an error body rather than a result code.
    if (String(res.body?.errorCode) === '500.001.1001') return { state: 'PENDING', resultDesc: res.body?.errorMessage };
    return { state: 'UNKNOWN', resultDesc: res.body?.errorMessage };
  }

  async refund(r: RefundRequest): Promise<AsyncAck> {
    this.requireInitiator();
    const res = await this.fetchJson('/mpesa/reversal/v1/request', {
      method: 'POST',
      body: JSON.stringify({
        Initiator: env().MPESA_INITIATOR_NAME, SecurityCredential: env().MPESA_SECURITY_CREDENTIAL, CommandID: 'TransactionReversal', TransactionID: r.receiptNumber,
        Amount: minorToWholeKsh(r.amountMinor), ReceiverParty: env().MPESA_SHORTCODE, RecieverIdentifierType: '11',
        ResultURL: this.cb('mpesa-reversal-result'), QueueTimeOutURL: this.cb('mpesa-timeout'), Remarks: r.remarks.slice(0, 100), Occasion: r.refundId.slice(0, 100),
      }),
    });
    if (!res.ok || String(res.body?.ResponseCode) !== '0') throw new BadGatewayException(res.body?.errorMessage ?? res.body?.ResponseDescription ?? 'M-Pesa did not accept the reversal request.');
    return { originatorConversationId: res.body.OriginatorConversationID, conversationId: res.body.ConversationID };
  }

  async payout(r: PayoutRequest): Promise<AsyncAck> {
    this.requireInitiator();
    const res = await this.fetchJson('/mpesa/b2c/v1/paymentrequest', {
      method: 'POST',
      body: JSON.stringify({
        InitiatorName: env().MPESA_INITIATOR_NAME, SecurityCredential: env().MPESA_SECURITY_CREDENTIAL, CommandID: 'BusinessPayment', Amount: minorToWholeKsh(r.amountMinor),
        PartyA: env().MPESA_B2C_SHORTCODE, PartyB: r.phone.replace('+', ''), Remarks: r.remarks.slice(0, 100), Occasion: r.payoutId.slice(0, 100),
        QueueTimeOutURL: this.cb('mpesa-timeout'), ResultURL: this.cb('mpesa-b2c-result'),
      }),
    });
    if (!res.ok || String(res.body?.ResponseCode) !== '0') throw new BadGatewayException(res.body?.errorMessage ?? res.body?.ResponseDescription ?? 'M-Pesa did not accept the payout request.');
    return { originatorConversationId: res.body.OriginatorConversationID, conversationId: res.body.ConversationID };
  }

  private requireInitiator() {
    if (!env().MPESA_INITIATOR_NAME || !env().MPESA_SECURITY_CREDENTIAL || !env().MPESA_B2C_SHORTCODE) {
      throw new ServiceUnavailableException('Refunds and payouts are not configured: set MPESA_INITIATOR_NAME, MPESA_SECURITY_CREDENTIAL and MPESA_B2C_SHORTCODE.');
    }
  }
}
