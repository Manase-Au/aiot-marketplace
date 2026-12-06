import { randomBytes } from 'crypto';
process.env.WEB_ORIGIN = 'http://localhost:5173';
process.env.DATABASE_URL = 'postgresql://x';
process.env.JWT_ACCESS_SECRET = 'a'.repeat(40);
process.env.DATA_ENCRYPTION_KEY = randomBytes(32).toString('base64');
process.env.OTP_PEPPER = 'p'.repeat(20);

import { PaymentsService } from './payments.service';

const payment = (over: Partial<any> = {}) => ({ id: 'p1', status: 'INITIATED', checkoutRequestId: 'c1', amountMinor: 300_000n, ...over });

function build(queryState: string, extra: any = {}) {
  const prisma: any = { payment: { update: jest.fn().mockResolvedValue({}), updateMany: jest.fn().mockResolvedValue({ count: 1 }) } };
  const provider: any = { name: 'sandbox', stkQuery: jest.fn().mockResolvedValue({ state: queryState, resultCode: '0', resultDesc: 'x', ...extra }) };
  const audit: any = { log: jest.fn() };
  const svc = new PaymentsService(prisma, provider, {} as any, {} as any, {} as any, audit, { send: jest.fn() } as any);
  const confirm = jest.spyOn(svc as any, 'confirmSuccess').mockResolvedValue('CONFIRMED');
  jest.spyOn(svc as any, 'alertAdmin').mockResolvedValue(undefined);
  return { svc, prisma, provider, confirm, audit };
}

describe('PaymentsService.verifyAndApply (the callback is never trusted by itself)', () => {
  it('does nothing for payments that are already final', async () => {
    const { svc, provider } = build('SUCCESS');
    expect(await svc.verifyAndApply(payment({ status: 'SUCCEEDED' }))).toBe('ALREADY_FINAL');
    expect(provider.stkQuery).not.toHaveBeenCalled();
  });

  it('a callback claiming success is NOT credited when the provider still says pending', async () => {
    const { svc, confirm } = build('PENDING');
    expect(await svc.verifyAndApply(payment(), { callbackResultCode: '0', receipt: 'FAKE123', callbackAmountMinor: 300_000n })).toBe('PENDING');
    expect(confirm).not.toHaveBeenCalled();
  });

  it('a callback claiming success is NOT credited when the provider says it failed', async () => {
    const { svc, confirm, prisma } = build('FAILED', { resultCode: '1', resultDesc: 'insufficient' });
    expect(await svc.verifyAndApply(payment(), { callbackResultCode: '0' })).toBe('FAILED');
    expect(confirm).not.toHaveBeenCalled();
    expect(prisma.payment.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'FAILED' }) }));
  });

  it('credits only when the provider confirms, passing along the receipt', async () => {
    const { svc, confirm } = build('SUCCESS');
    expect(await svc.verifyAndApply(payment(), { callbackResultCode: '0', receipt: 'RCP1', callbackAmountMinor: 300_000n })).toBe('CONFIRMED');
    expect(confirm).toHaveBeenCalledWith('p1', 'RCP1');
  });

  it('refuses to credit when the callback amount differs from the amount requested', async () => {
    const { svc, confirm, prisma } = build('SUCCESS');
    expect(await svc.verifyAndApply(payment(), { callbackAmountMinor: 100_000n })).toBe('AMOUNT_MISMATCH');
    expect(confirm).not.toHaveBeenCalled();
    expect(prisma.payment.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ reconciliation: 'MISMATCH' }) }));
  });

  it('leaves the payment untouched if the provider cannot be reached', async () => {
    const { svc, provider, confirm } = build('SUCCESS');
    provider.stkQuery.mockRejectedValue(new Error('down'));
    expect(await svc.verifyAndApply(payment())).toBe('VERIFY_UNAVAILABLE');
    expect(confirm).not.toHaveBeenCalled();
  });

  it('a late success after a timeout is still honoured', async () => {
    const { svc, confirm } = build('SUCCESS');
    expect(await svc.verifyAndApply(payment({ status: 'TIMED_OUT' }), { receipt: 'LATE1' })).toBe('CONFIRMED');
    expect(confirm).toHaveBeenCalled();
  });
});
