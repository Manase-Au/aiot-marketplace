import { randomBytes } from 'crypto';
process.env.WEB_ORIGIN = 'http://localhost:5173';
process.env.DATABASE_URL = 'postgresql://x';
process.env.JWT_ACCESS_SECRET = 'a'.repeat(40);
process.env.DATA_ENCRYPTION_KEY = randomBytes(32).toString('base64');
process.env.OTP_PEPPER = 'p'.repeat(20);
process.env.PAYMENTS_PROVIDER = 'daraja';
process.env.MPESA_ENV = 'sandbox';
process.env.MPESA_CONSUMER_KEY = 'key'; process.env.MPESA_CONSUMER_SECRET = 'secret';
process.env.MPESA_SHORTCODE = '174379'; process.env.MPESA_PASSKEY = 'passkey';
process.env.PUBLIC_API_URL = 'https://api.example.com'; process.env.MPESA_CALLBACK_SECRET = 'c'.repeat(32);

import { ServiceUnavailableException } from '@nestjs/common';
import { DarajaProvider } from './daraja.provider';

type Reply = { status?: number; body: unknown };
function mockFetch(handlers: Record<string, Reply | (() => Reply)>) {
  const calls: { url: string; init: any }[] = [];
  (global as any).fetch = jest.fn(async (url: string, init: any) => {
    calls.push({ url, init });
    const key = Object.keys(handlers).find((k) => url.includes(k));
    if (!key) throw new Error(`unexpected request ${url}`);
    const h = handlers[key]; const r = typeof h === 'function' ? h() : h;
    return { ok: (r.status ?? 200) < 400, status: r.status ?? 200, json: async () => r.body };
  });
  return calls;
}
const token = { 'oauth/v1/generate': { body: { access_token: 'tok', expires_in: '3599' } } };

describe('DarajaProvider', () => {
  it('sends an STK push with whole-shilling amount, plain phone, short refs and our secret callback URL', async () => {
    const calls = mockFetch({ ...token, 'stkpush/v1/processrequest': { body: { ResponseCode: '0', MerchantRequestID: 'm1', CheckoutRequestID: 'c1' } } });
    const r = await new DarajaProvider().stkPush({ paymentId: 'p', amountMinor: 300_000n, phone: '+254712345678', accountRef: 'AIOT000001-TOO-LONG', description: 'A-IOT deposit and more' });
    expect(r).toEqual({ merchantRequestId: 'm1', checkoutRequestId: 'c1' });
    const body = JSON.parse(calls.find((c) => c.url.includes('stkpush'))!.init.body);
    expect(body.Amount).toBe(3000);
    expect(body.PartyA).toBe('254712345678'); expect(body.PhoneNumber).toBe('254712345678');
    expect(body.AccountReference.length).toBeLessThanOrEqual(12); expect(body.TransactionDesc.length).toBeLessThanOrEqual(13);
    expect(body.CallBackURL).toBe(`https://api.example.com/api/v1/payments/callbacks/mpesa/${'c'.repeat(32)}`);
    expect(Buffer.from(body.Password, 'base64').toString()).toBe(`174379passkey${body.Timestamp}`);
    expect(calls.find((c) => c.url.includes('stkpush'))!.init.headers.Authorization).toBe('Bearer tok');
  });

  it('refuses to send a fractional-shilling amount', async () => {
    mockFetch({ ...token });
    await expect(new DarajaProvider().stkPush({ paymentId: 'p', amountMinor: 300_050n, phone: '+254712345678', accountRef: 'A', description: 'D' })).rejects.toThrow(/whole/);
  });

  it('turns a provider rejection into an error instead of a fake success', async () => {
    mockFetch({ ...token, 'stkpush/v1/processrequest': { status: 400, body: { errorMessage: 'Bad Request - Invalid PhoneNumber' } } });
    await expect(new DarajaProvider().stkPush({ paymentId: 'p', amountMinor: 100_00n, phone: '+254712345678', accountRef: 'A', description: 'D' })).rejects.toThrow(/Invalid PhoneNumber/);
  });

  it('maps query results: 0 success, 1032 cancelled, others failed, "being processed" pending, anything else unknown', async () => {
    const q = (body: unknown, status = 200) => { mockFetch({ ...token, 'stkpushquery': { status, body } }); return new DarajaProvider().stkQuery('c1'); };
    expect((await q({ ResultCode: '0', ResultDesc: 'ok' })).state).toBe('SUCCESS');
    expect((await q({ ResultCode: '1032', ResultDesc: 'cancelled' })).state).toBe('CANCELLED');
    expect((await q({ ResultCode: '1', ResultDesc: 'insufficient' })).state).toBe('FAILED');
    expect((await q({ errorCode: '500.001.1001', errorMessage: 'The transaction is being processed' }, 500)).state).toBe('PENDING');
    expect((await q({ something: 'else' }, 500)).state).toBe('UNKNOWN');
  });

  it('reports the provider as unavailable on network failure rather than guessing an outcome', async () => {
    (global as any).fetch = jest.fn(async () => { throw new Error('ECONNRESET'); });
    await expect(new DarajaProvider().stkQuery('c1')).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('will not attempt refunds or payouts without the initiator credentials', async () => {
    mockFetch({ ...token });
    await expect(new DarajaProvider().refund({ refundId: 'r', receiptNumber: 'ABC', amountMinor: 100_00n, remarks: 'x' })).rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(new DarajaProvider().payout({ payoutId: 'p', amountMinor: 100_00n, phone: '+254712345678', remarks: 'x' })).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
