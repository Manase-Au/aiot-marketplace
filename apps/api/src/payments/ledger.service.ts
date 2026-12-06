import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import { LedgerLine, LedgerType, accountBalances, isBalanced } from '@aiot/shared';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class LedgerService {
  constructor(private prisma: PrismaService) {}

  /** Writes one balanced, append-only posting inside the caller's transaction. An unbalanced posting throws and rolls everything back. */
  async post(tx: Prisma.TransactionClient, p: { type: LedgerType; lines: LedgerLine[]; jobId?: string; paymentId?: string; refundId?: string; payoutId?: string; engineerId?: string; memo?: string }): Promise<string> {
    if (!isBalanced(p.lines)) throw new Error('Refusing to write an unbalanced ledger posting');
    const postingId = randomUUID();
    await tx.ledgerEntry.createMany({
      data: p.lines.map((l) => ({ postingId, type: p.type as never, account: l.account as never, direction: l.direction as never, amountMinor: l.amountMinor, jobId: p.jobId, paymentId: p.paymentId, refundId: p.refundId, payoutId: p.payoutId, engineerId: p.engineerId, memo: p.memo })),
    });
    return postingId;
  }

  async balances() {
    const rows = await this.prisma.ledgerEntry.groupBy({ by: ['account', 'direction'], _sum: { amountMinor: true } });
    return accountBalances(rows.map((r) => ({ account: r.account as never, direction: r.direction as never, amountMinor: r._sum.amountMinor ?? 0n })));
  }
}
