import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';
import { VariationInput, engineerProgressSchema, reasonSchema, variationSchema } from '@aiot/shared';
import { AuthUser, CurrentUser, Roles } from '../common/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { AssignmentsService } from './assignments.service';
import { QuotationsService } from './quotations.service';
import { JobsService } from './jobs.service';
import { sendFile } from './http-helpers';

const scopeQuery = z.object({ scope: z.enum(['pending', 'active', 'history']).default('pending') });

@ApiTags('engineer-jobs')
@Roles('ENGINEER')
@Controller('engineers/me')
export class EngineerJobsController {
  constructor(private assignments: AssignmentsService, private quotes: QuotationsService, private jobs: JobsService) {}

  @Get('assignments')
  list(@CurrentUser() u: AuthUser, @Query(new ZodPipe(scopeQuery)) q: z.infer<typeof scopeQuery>) { return this.assignments.listMine(u.id, q.scope); }

  @Post('assignments/:id/accept') @HttpCode(200)
  accept(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.assignments.accept(u.id, id); }

  @Post('assignments/:id/reject') @HttpCode(200)
  reject(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(reasonSchema)) body: { reason: string }) { return this.assignments.reject(u.id, id, body.reason); }

  @Post('assignments/:id/progress') @HttpCode(200)
  progress(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(engineerProgressSchema)) body: { to: 'EN_ROUTE' | 'ENGINEER_ARRIVED' | 'IN_PROGRESS' | 'AWAITING_PARTS' }) { return this.assignments.progress(u.id, id, body.to); }

  @Post('jobs/:jobId/variations')
  variation(@CurrentUser() u: AuthUser, @Param('jobId', ParseUUIDPipe) jobId: string, @Body(new ZodPipe(variationSchema)) body: VariationInput) { return this.quotes.issueVariation(u.id, jobId, body); }

  @Get('jobs/:jobId/attachments/:aid/download')
  async download(@CurrentUser() u: AuthUser, @Param('jobId', ParseUUIDPipe) jobId: string, @Param('aid', ParseUUIDPipe) aid: string, @Res({ passthrough: true }) res: Response) {
    await this.jobs.assertCanViewAttachments(u, jobId); // ACCEPTED assignment only
    const { att, stream } = await this.jobs.attachmentStream(jobId, aid);
    return sendFile(res, att, stream);
  }
}
