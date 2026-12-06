import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { memoryStorage } from 'multer';
import type { Response } from 'express';
import { z } from 'zod';
import { appealSchema, disputeCategoryLabel, disputeCreateSchema, disputeDecisionSchema, disputeMessageSchema, disputeNoteSchema, DISPUTE_CATEGORIES } from '@aiot/shared';
import { AuthUser, CurrentUser, RequirePermissions, Roles } from '../common/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { env } from '../config/env';
import { sendFile } from '../jobs/http-helpers';
import { DisputesService } from './disputes.service';

void disputeCategoryLabel;
const upload = () => FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: env().MAX_UPLOAD_MB * 5 * 1024 * 1024, files: 1 } });
const listQuery = z.object({ status: z.string().optional(), category: z.enum(DISPUTE_CATEGORIES).optional(), page: z.coerce.number().int().min(1).default(1) });

// ----------------------------------------------------------------------------- client and engineer
@ApiTags('disputes')
@Controller()
export class PartyDisputesController {
  constructor(private disputes: DisputesService) {}

  @Roles('CLIENT') @Post('jobs/:id/disputes') @Throttle({ default: { limit: 5, ttl: 3_600_000 } })
  open(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(disputeCreateSchema)) body: { category: string; description: string }) { return this.disputes.open(u.id, id, body); }

  @Roles('CLIENT') @Get('jobs/:id/disputes')
  forJob(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.disputes.forJobClient(u.id, id); }

  @Roles('CLIENT') @Post('disputes/:id/appeal') @HttpCode(200)
  appeal(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(appealSchema)) body: { note: string }) { return this.disputes.appeal(u.id, id, body.note); }

  @Roles('ENGINEER') @Get('engineers/me/disputes')
  mine(@CurrentUser() u: AuthUser) { return this.disputes.forEngineer(u.id); }

  @Roles('CLIENT', 'ENGINEER') @Post('disputes/:id/messages') @Throttle({ default: { limit: 30, ttl: 3_600_000 } })
  message(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(disputeMessageSchema)) body: { body: string }) { return this.disputes.addMessage(u, id, body.body); }

  @Roles('CLIENT', 'ENGINEER') @Post('disputes/:id/evidence') @UseInterceptors(upload()) @Throttle({ default: { limit: 30, ttl: 3_600_000 } })
  evidence(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @UploadedFile() file?: Express.Multer.File) { return this.disputes.addEvidence(u, id, file); }

  @Roles('CLIENT', 'ENGINEER') @Get('disputes/:id/evidence/:eid/download')
  async download(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Param('eid', ParseUUIDPipe) eid: string, @Res({ passthrough: true }) res: Response) {
    const { att, stream } = await this.disputes.evidenceStream(u, id, eid); return sendFile(res, att, stream);
  }
}

// ----------------------------------------------------------------------------- admin
@ApiTags('admin-disputes')
@Roles('ADMIN', 'SUPER_ADMIN')
@Controller('admin/disputes')
export class AdminDisputesController {
  constructor(private disputes: DisputesService) {}

  @Get() @RequirePermissions('disputes.manage')
  async list(@Query(new ZodPipe(listQuery)) q: z.infer<typeof listQuery>) { const [total, items] = await this.disputes.list(q); return { total, page: q.page, items }; }

  @Get(':id') @RequirePermissions('disputes.manage')
  detail(@Param('id', ParseUUIDPipe) id: string) { return this.disputes.detail(id); }

  @Post(':id/review') @HttpCode(200) @RequirePermissions('disputes.manage')
  review(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() a: AuthUser) { return this.disputes.startReview(a.id, id); }

  @Post(':id/notes') @RequirePermissions('disputes.manage')
  note(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(disputeNoteSchema)) b: { body: string; internal: boolean }, @CurrentUser() a: AuthUser) { return this.disputes.addMessage(a, id, b.body, b.internal); }

  @Post(':id/evidence') @UseInterceptors(upload()) @RequirePermissions('disputes.manage')
  evidence(@CurrentUser() a: AuthUser, @Param('id', ParseUUIDPipe) id: string, @UploadedFile() file?: Express.Multer.File) { return this.disputes.addEvidence(a, id, file); }

  @Get(':id/evidence/:eid/download') @RequirePermissions('disputes.manage')
  async download(@CurrentUser() a: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Param('eid', ParseUUIDPipe) eid: string, @Res({ passthrough: true }) res: Response) {
    const { att, stream } = await this.disputes.evidenceStream(a, id, eid); return sendFile(res, att, stream);
  }

  @Post(':id/decide') @HttpCode(200) @RequirePermissions('disputes.decide')
  decide(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(disputeDecisionSchema)) b: { decision: 'DISMISSED' | 'REWORK' | 'REFUND_FULL' | 'REFUND_PARTIAL'; note: string; refundAmount?: string }, @CurrentUser() a: AuthUser) {
    return this.disputes.decide(a.id, id, b, a.role === 'SUPER_ADMIN');
  }
}
