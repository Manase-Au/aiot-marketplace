import { Module } from '@nestjs/common';
import { AdminController } from './admin.controller';
import { AdminAuditController, AdminCatalogueController, AdminDashboardController, AdminUsersController, PoliciesController } from './admin-extras.controller';
import { JobsModule } from '../jobs/jobs.module';

@Module({ imports: [JobsModule], controllers: [AdminController, AdminDashboardController, AdminUsersController, AdminCatalogueController, AdminAuditController, PoliciesController] })
export class AdminModule {}
