import { Module } from '@nestjs/common';
import { ClientJobsController, ClientQuotationsController } from './client-jobs.controller';
import { AdminJobsController, AdminQuotationsController } from './admin-jobs.controller';
import { EngineerJobsController } from './engineer-jobs.controller';
import { JobsService } from './jobs.service';
import { QuotationsService } from './quotations.service';
import { AssignmentsService } from './assignments.service';
import { SettingsService } from './settings.service';

@Module({
  controllers: [ClientJobsController, ClientQuotationsController, AdminJobsController, AdminQuotationsController, EngineerJobsController],
  providers: [JobsService, QuotationsService, AssignmentsService, SettingsService],
  exports: [JobsService, SettingsService, AssignmentsService],
})
export class JobsModule {}
