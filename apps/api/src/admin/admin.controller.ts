import { BadRequestException, Body, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Query, Res, StreamableFile } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';
import { ENGINEER_STATUSES, ENGINEER_STATUS_TRANSITIONS, EngineerStatus, engineerStatusUpdateSchema } from '@aiot/shared';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { CryptoService } from '../common/crypto.service';
import { AuditService } from '../audit/audit.service';
import { MailService } from '../mail/mail.service';
import { SettingsService } from '../jobs/settings.service';
import { AssignmentsService } from '../jobs/assignments.service';
import { AuthUser, ClientIp, CurrentUser, RequirePermissions, Roles } from '../common/decorators';
import { ZodPipe } from '../common/zod.pipe';

const listQuery = z.object({
  status: z.enum(ENGINEER_STATUSES).optional(),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

@ApiTags('admin')
@Roles('ADMIN', 'SUPER_ADMIN')
@Controller('admin/engineers')
export class AdminController {
  constructor(private prisma: PrismaService, private storage: StorageService, private crypto: CryptoService, private audit: AuditService, private mail: MailService, private settings: SettingsService, private assignments: AssignmentsService) {}

  @Get() @RequirePermissions('engineers.review')
  async list(@Query(new ZodPipe(listQuery)) q: z.infer<typeof listQuery>) {
    const where: Prisma.EngineerProfileWhereInput = {
      deletedAt: null,
      ...(q.status ? { status: q.status } : {}),
      ...(q.q ? { OR: [{ user: { fullName: { contains: q.q, mode: 'insensitive' } } }, { user: { email: { contains: q.q, mode: 'insensitive' } } }] } : {}),
    };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.engineerProfile.count({ where }),
      this.prisma.engineerProfile.findMany({
        where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize,
        include: { user: { select: { fullName: true, email: true, phone: true, emailVerifiedAt: true } }, specialisations: { include: { specialisation: true } }, _count: { select: { documents: true } } },
      }),
    ]);
    return {
      page: q.page, pageSize: q.pageSize, total,
      items: rows.map((r) => ({
        id: r.id, status: r.status, fullName: r.user.fullName, email: r.user.email, phone: r.user.phone, emailVerified: !!r.user.emailVerifiedAt,
        county: r.county, subCounty: r.subCounty, yearsExperience: r.yearsExperience, documentCount: r._count.documents,
        specialisations: r.specialisations.map((s) => s.specialisation.name), appliedAt: r.createdAt,
      })),
    };
  }

  /** Reveals the decrypted ID number - a sensitive read, so it needs its own permission and is always audited. */
  @Get(':id') @RequirePermissions('engineers.review', 'engineers.view_identity')
  async detail(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() admin: AuthUser, @ClientIp() ip?: string) {
    const p = await this.prisma.engineerProfile.findFirst({
      where: { id, deletedAt: null },
      include: {
        user: { select: { fullName: true, email: true, phone: true, emailVerifiedAt: true } }, qualifications: true, licences: true,
        specialisations: { include: { specialisation: true } },
        documents: { where: { deletedAt: null }, select: { id: true, type: true, originalName: true, mimeType: true, sizeBytes: true, scanStatus: true, createdAt: true } },
      },
    });
    if (!p) throw new NotFoundException('Engineer not found');
    await this.audit.log({ actorId: admin.id, action: 'admin.engineer_identity_viewed', entityType: 'EngineerProfile', entityId: id, ip });
    const [rating, jobs, earnings] = await Promise.all([
      this.prisma.review.aggregate({ where: { engineerId: id, status: 'VISIBLE' }, _avg: { overall: true, technical: true, professionalism: true, punctuality: true, communication: true }, _count: true }),
      this.prisma.jobAssignment.groupBy({ by: ['status'], where: { engineerId: id }, _count: true }),
      this.prisma.engineerEarning.aggregate({ where: { engineerId: id }, _sum: { grossMinor: true, netMinor: true }, _count: true }),
    ]);
    const { nationalIdEnc, user, specialisations, ...rest } = p;
    return { ...rest, ...user, emailVerified: !!user.emailVerifiedAt, appliedAt: p.createdAt, nationalIdNumber: this.crypto.decrypt(nationalIdEnc), specialisations: specialisations.map((s) => s.specialisation.name), performance: { rating: rating._avg, reviews: rating._count, assignments: jobs.map((j) => ({ status: j.status, count: j._count })), completedJobs: earnings._count, grossMinor: earnings._sum.grossMinor ?? 0n, netMinor: earnings._sum.netMinor ?? 0n } };
  }

  @Get(':id/documents/:docId/download') @RequirePermissions('engineers.review', 'engineers.view_documents')
  async downloadDoc(@Param('id', ParseUUIDPipe) id: string, @Param('docId', ParseUUIDPipe) docId: string, @CurrentUser() admin: AuthUser, @ClientIp() ip: string | undefined, @Res({ passthrough: true }) res: Response) {
    const doc = await this.prisma.engineerDocument.findFirst({ where: { id: docId, engineerId: id, deletedAt: null } });
    if (!doc) throw new NotFoundException('Document not found');
    await this.audit.log({ actorId: admin.id, action: 'admin.engineer_document_viewed', entityType: 'EngineerDocument', entityId: docId, metadata: { engineerId: id, type: doc.type }, ip });
    res.set({ 'Content-Type': doc.mimeType, 'Content-Disposition': `attachment; filename="document-${doc.id}"`, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' });
    return new StreamableFile(await this.storage.stream(doc.storageKey));
  }

  @Patch(':id/status') @RequirePermissions('engineers.review', 'engineers.verify')
  async setStatus(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(engineerStatusUpdateSchema)) body: { status: EngineerStatus; note?: string }, @CurrentUser() admin: AuthUser, @ClientIp() ip?: string) {
    const p = await this.prisma.engineerProfile.findFirst({ where: { id, deletedAt: null }, include: { user: true } });
    if (!p) throw new NotFoundException('Engineer not found');

    const allowed = ENGINEER_STATUS_TRANSITIONS[p.status as EngineerStatus];
    if (!allowed.includes(body.status)) throw new BadRequestException(`An engineer who is ${p.status.toLowerCase().replace(/_/g, ' ')} cannot be moved to ${body.status.toLowerCase().replace(/_/g, ' ')}.`);
    if (['REJECTED', 'SUSPENDED'].includes(body.status) && !body.note) throw new BadRequestException('Add a note explaining the decision');
    if (body.status === 'VERIFIED') {
      const required = await this.settings.requiredDocuments();
      const have = new Set((await this.prisma.engineerDocument.findMany({ where: { engineerId: id, deletedAt: null }, select: { type: true } })).map((d) => d.type as string));
      const identity = required.filter((t) => t === 'NATIONAL_ID' || t === 'PASSPORT');
      const missing = [...(identity.length && !['NATIONAL_ID', 'PASSPORT'].some((t) => have.has(t)) ? ['ID or passport'] : []), ...required.filter((t) => t !== 'NATIONAL_ID' && t !== 'PASSPORT' && !have.has(t)).map((t) => t.toLowerCase().replace(/_/g, ' '))];
      if (missing.length) throw new BadRequestException(`Cannot verify yet. Missing: ${missing.join(', ')}.`);
    }

    await this.prisma.engineerProfile.update({ where: { id }, data: { status: body.status, reviewNote: body.note, reviewedById: admin.id, reviewedAt: new Date() } });
    await this.audit.log({ actorId: admin.id, action: 'admin.engineer_status_changed', entityType: 'EngineerProfile', entityId: id, metadata: { from: p.status, to: body.status, note: body.note ?? null }, ip });

    if (body.status === 'VERIFIED') await this.mail.send(p.user.email, 'You are verified on A-IOT', `Hello ${p.user.fullName},\n\nYour engineer profile has been verified. You can now receive job assignments once jobs open in your area.\n\nA-IOT Technologies Limited`);
    if (body.status === 'REJECTED') await this.mail.send(p.user.email, 'Update on your A-IOT application', `Hello ${p.user.fullName},\n\nWe could not verify your application yet.\n\nReason: ${body.note}\n\nYou can sign in, update your documents and reply to support to have it reviewed again.\n\nA-IOT Technologies Limited`);
    const side = ['SUSPENDED', 'DEACTIVATED'].includes(body.status) ? await this.assignments.releasePendingFor(id, admin.id) : undefined;
    return { id, status: body.status, ...(side ? { offersReleased: side.released, activeJobsToReview: side.activeJobs } : {}) };
  }
}
