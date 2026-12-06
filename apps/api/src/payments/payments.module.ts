import { Module } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { env } from '../config/env';
import { JobsModule } from '../jobs/jobs.module';
import { DarajaProvider } from './daraja.provider';
import { SandboxProvider } from './sandbox.provider';
import { PAYMENT_PROVIDER } from './provider';
import { LedgerService } from './ledger.service';
import { EarningsService } from './earnings.service';
import { PaymentsService } from './payments.service';
import { RefundsService } from './refunds.service';
import { PayoutsService } from './payouts.service';
import { CompletionService } from './completion.service';
import { AdminFinanceController } from './finance.controller';
import { CallbacksController, ClientPaymentsController, EngineerFinanceController, SandboxController } from './payments.controllers';

@Module({
  imports: [JobsModule],
  controllers: [ClientPaymentsController, EngineerFinanceController, CallbacksController, SandboxController, AdminFinanceController],
  providers: [
    { provide: PAYMENT_PROVIDER, inject: [PrismaService], useFactory: (prisma: PrismaService) => (env().PAYMENTS_PROVIDER === 'daraja' ? new DarajaProvider() : new SandboxProvider(prisma)) },
    LedgerService, EarningsService, PaymentsService, RefundsService, PayoutsService, CompletionService,
  ],
})
export class PaymentsModule {}
