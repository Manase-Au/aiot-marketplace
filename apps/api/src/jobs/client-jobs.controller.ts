import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { memoryStorage } from 'multer';
import type { Response } from 'express';
import { z } from 'zod';
import { CreateJobInput, createJobSchema, jobListQuerySchema, messageSchema, reasonSchema } from '@aiot/shared';
import { AuthUser, CurrentUser, Roles } from '../common/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { env } from '../config/env';
import { JobsService } from './jobs.service';
import { QuotationsService } from './quotations.service';
import { sendFile } from './http-helpers';

const optionalReason = z.object({ reason: z.string().trim().max(500).optional() });
const listQuery = jobListQuerySchema.pick({ status: true, page: true, pageSize: true });

@ApiTags('jobs')
@Roles('CLIENT')
@Controller('jobs')
export class ClientJobsController {
  constructor(private jobs: JobsService) {}

  @Throttle({ default: { limit: 20, ttl: 3_600_000 } })
  @Post()
  create(@CurrentUser() u: AuthUser, @Body(new ZodPipe(createJobSchema)) body: CreateJobInput) { return this.jobs.create(u.id, body); }

  @Get()
  async list(@CurrentUser() u: AuthUser, @Query(new ZodPipe(listQuery)) q: z.infer<typeof listQuery>) {
    const [total, items] = await this.jobs.list(u.id, q.status, q.page, q.pageSize);
    return { total, page: q.page, pageSize: q.pageSize, items };
  }

  @Get(':id')
  detail(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.jobs.detailForClient(u.id, id); }

  @Post(':id/cancel') @HttpCode(200)
  cancel(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(optionalReason)) body: { reason?: string }) { return this.jobs.cancelByClient(u.id, id, body.reason); }

  @Post(':id/attachments') @Throttle({ default: { limit: 40, ttl: 3_600_000 } })
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: env().MAX_UPLOAD_MB * 5 * 1024 * 1024, files: 1 } }))
  async upload(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @UploadedFile() file?: Express.Multer.File) {
    await this.jobs.clientOwned(u.id, id);
    return this.jobs.addAttachment(u.id, id, file);
  }

  @Get(':id/attachments/:aid/download')
  async download(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Param('aid', ParseUUIDPipe) aid: string, @Res({ passthrough: true }) res: Response) {
    await this.jobs.assertCanViewAttachments(u, id);
    const { att, stream } = await this.jobs.attachmentStream(id, aid);
    return sendFile(res, att, stream);
  }
}

@ApiTags('quotations')
@Roles('CLIENT')
@Controller('quotations')
export class ClientQuotationsController {
  constructor(private quotes: QuotationsService) {}

  @Post(':id/accept') @HttpCode(200)
  accept(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.quotes.accept(u.id, id); }

  @Post(':id/reject') @HttpCode(200)
  reject(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(reasonSchema)) body: { reason: string }) { return this.quotes.reject(u.id, id, body.reason); }

  @Post(':id/clarify') @HttpCode(201) @Throttle({ default: { limit: 20, ttl: 3_600_000 } })
  clarify(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(messageSchema)) body: { message: string }) { return this.quotes.clarifyAsClient(u.id, id, body.message); }
}
