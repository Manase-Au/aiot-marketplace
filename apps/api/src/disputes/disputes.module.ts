import { Module } from '@nestjs/common';
import { JobsModule } from '../jobs/jobs.module';
import { DisputesService } from './disputes.service';
import { AdminDisputesController, PartyDisputesController } from './disputes.controllers';

@Module({ imports: [JobsModule], controllers: [PartyDisputesController, AdminDisputesController], providers: [DisputesService] })
export class DisputesModule {}
