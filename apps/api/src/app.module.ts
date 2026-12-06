import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { env } from './config/env';
import { PrismaModule } from './prisma/prisma.service';
import { AuditModule } from './audit/audit.service';
import { MailModule } from './mail/mail.service';
import { CoreModule } from './common/core.module';
import { AuthGuard, PermissionsGuard, RolesGuard } from './common/guards';
import { EnvelopeInterceptor, ErrorFilter } from './common/http';
import { AuthModule } from './auth/auth.module';
import { EngineersModule } from './engineers/engineers.module';
import { AdminModule } from './admin/admin.module';
import { CatalogueModule } from './catalogue/catalogue.module';
import { ContactModule } from './contact/contact.module';
import { HealthModule } from './health/health.module';
import { JobsModule } from './jobs/jobs.module';
import { PaymentsModule } from './payments/payments.module';
import { DisputesModule } from './disputes/disputes.module';
import { ReviewsModule } from './reviews/reviews.module';
import { DocumentsModule } from './documents/documents.module';
import { ReportsModule } from './reports/reports.module';

@Module({
  imports: [
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 120 }]),
    JwtModule.register({ global: true, secret: env().JWT_ACCESS_SECRET, signOptions: { algorithm: 'HS256' } }),
    PrismaModule, AuditModule, MailModule, CoreModule,
    AuthModule, EngineersModule, AdminModule, CatalogueModule, ContactModule, HealthModule, JobsModule, PaymentsModule, DisputesModule, ReviewsModule, DocumentsModule, ReportsModule,
  ],
  providers: [
    // Order matters: throttle -> authenticate -> role check -> permission check.
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
    { provide: APP_INTERCEPTOR, useClass: EnvelopeInterceptor },
    { provide: APP_FILTER, useClass: ErrorFilter },
  ],
})
export class AppModule {}
