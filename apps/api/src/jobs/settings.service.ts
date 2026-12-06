import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

/** Typed access to admin-configurable business settings, with safe defaults if a row is missing. */
@Injectable()
export class SettingsService {
  constructor(private prisma: PrismaService) {}

  private async get<T>(key: string, fallback: T): Promise<T> {
    const row = await this.prisma.systemSetting.findUnique({ where: { key } });
    return (row?.value as T | undefined) ?? fallback;
  }

  depositBps() { return this.get<number>('payments.deposit_bps', 3000); }
  assignmentResponseHours() { return this.get<number>('assignment.response_hours', 4); }
  minimumJobValueMinor() { return this.get<number>('jobs.minimum_value_minor', 50_000); }
  defaultCommissionBps() { return this.get<number>('payments.commission_bps', 2000); }
  minimumPayoutMinor() { return this.get<number>('payouts.minimum_minor', 10_000); }
  requiredDocuments() { return this.get<string[]>('engineers.required_documents', ['NATIONAL_ID']); }
  async policies() { return { cancellation: await this.get<string>('policies.cancellation', ''), refund: await this.get<string>('policies.refund', '') }; }
  company() { return this.get<{ kraPin?: string; address?: string; phone?: string; email?: string }>('company.profile', {}); }
  defaultTaxBps() { return this.get<number>('quotes.default_tax_bps', 0); }
}
