import { Body, Controller, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Post, Query, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { IssueQuotationInput, adminTransitionSchema, assignSchema, issueQuotationSchema, jobListQuerySchema, messageSchema, reasonSchema } from '@aiot/shared';
import { AuthUser, CurrentUser, RequirePermissions, Roles } from '../common/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { MailService } from '../mail/mail.service';
import { JobsService } from './jobs.service';
import { QuotationsService } from './quotations.service';
import { AssignmentsService } from './assignments.service';
import { sendFile } from './http-helpers';

type ListQuery = z.infer<typeof jobListQuerySchema>;

/** What the client is told when an administrator moves their request. Internal notes are only shared for a cancellation. */
function clientUpdate(to: string, note?: string): { headline: string; detail?: string } | undefined {
  switch (to) {
    case 'UNDER_ASSESSMENT': return { headline: 'We are assessing your request', detail: 'A member of our team is reviewing the details and will send you a quotation.' };
    case 'AWAITING_QUOTATION': return { headline: 'We are preparing your quotation', detail: 'You will receive an email as soon as it is ready.' };
    case 'IN_PROGRESS': return { headline: 'Work on your request is under way' };
    case 'CANCELLED': return { headline: 'Your request was cancelled', detail: note ? `Reason: ${note}` : 'If you did not expect this, please contact us.' };
    case 'REFUND_PENDING': return { headline: 'We are arranging your refund', detail: 'We will email you again once the refund has been sent.' };
    case 'CLOSED': return { headline: 'Your request is now closed', detail: 'Thank you for choosing A-IOT.' };
    default: return undefined;
  }
}

@ApiTags('admin-jobs')
@Roles('ADMIN', 'SUPER_ADMIN')
@Controller('admin/jobs')
export class AdminJobsController {
  constructor(private prisma: PrismaService, private jobs: JobsService, private quotes: QuotationsService, private assignments: AssignmentsService, private audit: AuditService, private mail: MailService) {}

  @Get() @RequirePermissions('jobs.manage')
  async list(@Query(new ZodPipe(jobListQuerySchema)) q: ListQuery) {
    await this.assignments.expireOverdue();
    const where: Prisma.ServiceRequestWhereInput = {
      deletedAt: null,
      ...(q.status ? { status: q.status as never } : {}), ...(q.county ? { county: q.county } : {}), ...(q.clientId ? { clientId: q.clientId } : {}),
      ...(q.category ? { subcategory: { category: { slug: q.category } } } : {}),
      ...(q.engineerId ? { assignments: { some: { engineerId: q.engineerId } } } : {}),
      ...(q.q ? { OR: [{ reference: { contains: q.q, mode: 'insensitive' } }, { title: { contains: q.q, mode: 'insensitive' } }] } : {}),
    };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.serviceRequest.count({ where }),
      this.prisma.serviceRequest.findMany({
        where, orderBy: [{ isUrgent: 'desc' }, { createdAt: 'desc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize,
        select: { id: true, reference: true, title: true, status: true, severity: true, isUrgent: true, county: true, subCounty: true, createdAt: true, client: { select: { fullName: true } }, subcategory: { select: { name: true, category: { select: { name: true, slug: true } } } } },
      }),
    ]);
    return { total, page: q.page, pageSize: q.pageSize, items: rows };
  }

  @Get(':id') @RequirePermissions('jobs.manage')
  async detail(@Param('id', ParseUUIDPipe) id: string) {
    await this.assignments.expireOverdue(id);
    const job = await this.prisma.serviceRequest.findFirst({
      where: { id, deletedAt: null },
      include: {
        client: { select: { id: true, fullName: true, email: true, phone: true, clientProfile: { select: { accountType: true, corporateAccount: { select: { companyName: true } } } } } },
        subcategory: { include: { category: true } },
        history: { orderBy: { createdAt: 'asc' } },
        attachments: { where: { deletedAt: null }, select: { id: true, originalName: true, mimeType: true, sizeBytes: true, scanStatus: true, createdAt: true } },
        quotations: { orderBy: { issuedAt: 'desc' }, include: { items: { orderBy: { sortOrder: 'asc' } }, clarifications: { orderBy: { createdAt: 'asc' } } } },
        assignments: { orderBy: { assignedAt: 'desc' }, include: { engineer: { include: { user: { select: { fullName: true, phone: true } } } } } },
        payments: { orderBy: { createdAt: 'desc' }, select: { id: true, purpose: true, status: true, amountMinor: true, receiptNumber: true, reconciliation: true, createdAt: true } },
        refunds: { orderBy: { createdAt: 'desc' } },
        completion: true,
        earning: true,
      },
    });
    if (!job) throw new NotFoundException('Job not found');
    return job;
  }

  /** Manual admin moves are limited to assessment steps, cancellation, dispute outcomes (back to work, refund, close) and closing a finished job. Everything else is driven by the people or systems involved. */
  @Post(':id/transition') @HttpCode(200) @RequirePermissions('jobs.manage')
  async transition(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(adminTransitionSchema)) body: { to: 'UNDER_ASSESSMENT' | 'AWAITING_QUOTATION' | 'CANCELLED' | 'REFUND_PENDING' | 'IN_PROGRESS' | 'CLOSED'; note?: string }, @CurrentUser() admin: AuthUser) {
    const job = await this.prisma.serviceRequest.findFirst({ where: { id, deletedAt: null }, include: { client: { select: { email: true, fullName: true } } } });
    if (!job) throw new NotFoundException('Job not found');
    await this.prisma.$transaction(async (tx) => {
      await this.jobs.transition(tx, job, body.to, { id: admin.id, role: 'ADMIN' }, body.note, body.to === 'CANCELLED' ? { cancelReason: body.note } : {});
      if (body.to === 'CANCELLED') await tx.quotation.updateMany({ where: { jobId: id, status: 'ISSUED' }, data: { status: 'EXPIRED' } });
    });
    await this.audit.log({ actorId: admin.id, action: 'admin.job_transition', entityType: 'ServiceRequest', entityId: id, metadata: { to: body.to, note: body.note ?? null } });
    const update = clientUpdate(body.to, body.note);
    if (update) await this.mail.jobUpdate(job.client.email, job.client.fullName, job.reference, job.id, update.headline, update.detail);
    return { id, status: body.to };
  }

  @Post(':id/quotations') @RequirePermissions('jobs.manage', 'quotes.issue')
  issue(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(issueQuotationSchema)) body: IssueQuotationInput, @CurrentUser() admin: AuthUser) { return this.quotes.issueInitial(admin.id, id, body); }

  @Get(':id/candidates') @RequirePermissions('jobs.manage', 'jobs.assign')
  candidates(@Param('id', ParseUUIDPipe) id: string) { return this.assignments.candidates(id); }

  @Post(':id/assign') @RequirePermissions('jobs.manage', 'jobs.assign')
  assign(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(assignSchema)) body: { engineerId: string }, @CurrentUser() admin: AuthUser) { return this.assignments.assign(admin.id, id, body.engineerId); }

  @Post(':id/assignments/:aid/cancel') @HttpCode(200) @RequirePermissions('jobs.manage', 'jobs.assign')
  cancelAssignment(@Param('id', ParseUUIDPipe) id: string, @Param('aid', ParseUUIDPipe) aid: string, @Body(new ZodPipe(reasonSchema)) body: { reason: string }, @CurrentUser() admin: AuthUser) { return this.assignments.cancelAssignment(admin.id, id, aid, body.reason); }

  @Get(':id/attachments/:aid/download') @RequirePermissions('jobs.manage')
  async download(@Param('id', ParseUUIDPipe) id: string, @Param('aid', ParseUUIDPipe) aid: string, @CurrentUser() admin: AuthUser, @Res({ passthrough: true }) res: Response) {
    const { att, stream } = await this.jobs.attachmentStream(id, aid);
    await this.audit.log({ actorId: admin.id, action: 'admin.job_attachment_viewed', entityType: 'JobAttachment', entityId: aid, metadata: { jobId: id } });
    return sendFile(res, att, stream);
  }
}

@ApiTags('admin-jobs')
@Roles('ADMIN', 'SUPER_ADMIN')
@Controller('admin/quotations')
export class AdminQuotationsController {
  constructor(private quotes: QuotationsService) {}

  @Post(':id/reply') @RequirePermissions('jobs.manage')
  reply(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(messageSchema)) body: { message: string }, @CurrentUser() admin: AuthUser) { return this.quotes.replyAsAdmin(admin.id, id, body.message); }
}
