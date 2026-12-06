import { ConflictException } from '@nestjs/common';
import { JobsService } from './jobs.service';

const svc = () => new JobsService({} as any, {} as any, {} as any, {} as any);
const tx = (count: number) => ({
  serviceRequest: { updateMany: jest.fn().mockResolvedValue({ count }) },
  jobStatusHistory: { create: jest.fn().mockResolvedValue({}) },
}) as any;

describe('JobsService.transition', () => {
  it('applies a valid transition, records history, and updates the caller copy', async () => {
    const t = tx(1); const job = { id: 'j1', status: 'SUBMITTED' };
    await svc().transition(t, job, 'UNDER_ASSESSMENT', { id: 'a1', role: 'ADMIN' }, 'looking');
    expect(job.status).toBe('UNDER_ASSESSMENT');
    expect(t.serviceRequest.updateMany).toHaveBeenCalledWith({ where: { id: 'j1', status: 'SUBMITTED' }, data: { status: 'UNDER_ASSESSMENT' } });
    expect(t.jobStatusHistory.create).toHaveBeenCalledTimes(1);
  });

  it('rejects an invalid transition without touching the database', async () => {
    const t = tx(1);
    await expect(svc().transition(t, { id: 'j1', status: 'AWAITING_DEPOSIT' }, 'ENGINEER_ASSIGNED', { id: 'a1', role: 'ADMIN' })).rejects.toBeInstanceOf(ConflictException);
    expect(t.serviceRequest.updateMany).not.toHaveBeenCalled();
  });

  it('rejects the wrong actor (a client cannot confirm a deposit)', async () => {
    await expect(svc().transition(tx(1), { id: 'j1', status: 'AWAITING_DEPOSIT' }, 'DEPOSIT_CONFIRMED', { id: 'c1', role: 'CLIENT' })).rejects.toBeInstanceOf(ConflictException);
  });

  it('fails safely when another request changed the job first (compare-and-set)', async () => {
    const t = tx(0);
    await expect(svc().transition(t, { id: 'j1', status: 'SUBMITTED' }, 'UNDER_ASSESSMENT', { id: 'a1', role: 'ADMIN' })).rejects.toThrow(/just updated/);
    expect(t.jobStatusHistory.create).not.toHaveBeenCalled();
  });
});
