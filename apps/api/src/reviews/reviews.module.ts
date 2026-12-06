import { Body, ConflictException, Controller, Get, HttpCode, Injectable, NotFoundException, Param, ParseUUIDPipe, Post, Module, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import { ReviewInput, reasonSchema, reviewModerationSchema, reviewSchema } from '@aiot/shared';
import { AuthUser, CurrentUser, Public, RequirePermissions, Roles } from '../common/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

const REVIEW_WINDOW_DAYS = 30;

@Injectable()
export class ReviewsService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  /** Only the client who booked the job, only once it is paid in full, once per job, within the review window. No edits. */
  async create(clientId: string, jobId: string, input: ReviewInput) {
    const job = await this.prisma.serviceRequest.findFirst({ where: { id: jobId, clientId, deletedAt: null }, include: { assignments: { where: { status: 'ACCEPTED' }, take: 1 }, earning: true } });
    if (!job) throw new NotFoundException('Job not found');
    if (!['PAYMENT_COMPLETED', 'CLOSED'].includes(job.status) || !job.earning) throw new ConflictException('You can review an engineer once the job has been paid in full.');
    if (Date.now() - job.earning.createdAt.getTime() > REVIEW_WINDOW_DAYS * 86_400_000) throw new ConflictException(`Reviews can be left within ${REVIEW_WINDOW_DAYS} days of completion.`);
    const engineerId = job.assignments[0]?.engineerId;
    if (!engineerId) throw new ConflictException('No engineer is recorded for this job.');
    if (await this.prisma.review.findUnique({ where: { jobId } })) throw new ConflictException('You have already reviewed this job.');
    try {
      const r = await this.prisma.review.create({ data: { jobId, clientId, engineerId, ...input } });
      await this.audit.log({ actorId: clientId, action: 'review.created', entityType: 'Review', entityId: r.id, metadata: { jobId } });
      return { id: r.id };
    } catch (e) { if ((e as { code?: string }).code === 'P2002') throw new ConflictException('You have already reviewed this job.'); throw e; }
  }

  forJobClient(clientId: string, jobId: string) {
    return this.prisma.review.findFirst({ where: { jobId, clientId }, select: { id: true, technical: true, professionalism: true, punctuality: true, communication: true, overall: true, comment: true, status: true, createdAt: true } });
  }

  async engineerSummary(userId: string) {
    const me = await this.prisma.engineerProfile.findFirstOrThrow({ where: { userId, deletedAt: null }, select: { id: true } });
    const [agg, items] = await Promise.all([
      this.prisma.review.aggregate({ where: { engineerId: me.id, status: 'VISIBLE' }, _avg: { overall: true, technical: true, professionalism: true, punctuality: true, communication: true }, _count: true }),
      this.prisma.review.findMany({ where: { engineerId: me.id, status: { not: 'HIDDEN' } }, orderBy: { createdAt: 'desc' }, take: 50, select: { id: true, overall: true, technical: true, professionalism: true, punctuality: true, communication: true, comment: true, status: true, createdAt: true, job: { select: { reference: true } } } }),
    ]);
    return { average: agg._avg, count: agg._count, items };
  }

  async report(userId: string, reviewId: string, reason: string) {
    const r = await this.prisma.review.findFirst({ where: { id: reviewId, engineer: { userId } } });
    if (!r) throw new NotFoundException('Review not found');
    const res = await this.prisma.review.updateMany({ where: { id: reviewId, status: 'VISIBLE' }, data: { status: 'REPORTED', reportReason: reason } });
    if (res.count !== 1) throw new ConflictException('This review has already been reported or hidden.');
    await this.audit.log({ actorId: userId, action: 'review.reported', entityType: 'Review', entityId: reviewId });
    return { id: reviewId, status: 'REPORTED' };
  }

  /** Reported reviews stay counted until an administrator decides; moderation can only hide or restore, never edit. */
  adminList(status?: string) {
    return this.prisma.review.findMany({ where: status ? { status: status as never } : { status: { in: ['REPORTED', 'HIDDEN'] } }, orderBy: { createdAt: 'desc' }, take: 100, include: { job: { select: { reference: true } }, client: { select: { fullName: true } }, engineer: { select: { user: { select: { fullName: true } } } } } });
  }

  async moderate(adminId: string, id: string, action: 'HIDE' | 'RESTORE', note: string) {
    const res = await this.prisma.review.updateMany({ where: { id }, data: { status: action === 'HIDE' ? 'HIDDEN' : 'VISIBLE', moderationNote: note, moderatedById: adminId } });
    if (res.count !== 1) throw new NotFoundException('Review not found');
    await this.audit.log({ actorId: adminId, action: `review.${action.toLowerCase()}`, entityType: 'Review', entityId: id, metadata: { note } });
    return { id, status: action === 'HIDE' ? 'HIDDEN' : 'VISIBLE' };
  }

  /** Public, privacy-limited view: first name and last initial only, no contact details, no review text. */
  async publicEngineers() {
    const rows = await this.prisma.engineerProfile.findMany({ where: { status: 'VERIFIED', deletedAt: null, user: { status: 'ACTIVE' } }, select: { id: true, county: true, yearsExperience: true, user: { select: { fullName: true } }, specialisations: { select: { specialisation: { select: { name: true } } } } }, take: 100 });
    const ratings = await this.prisma.review.groupBy({ by: ['engineerId'], where: { status: 'VISIBLE' }, _avg: { overall: true }, _count: true });
    return rows.map((r) => {
      const [first, ...rest] = r.user.fullName.split(' ');
      const rt = ratings.find((x) => x.engineerId === r.id);
      return { displayName: `${first}${rest.length ? ` ${rest[rest.length - 1][0]}.` : ''}`, county: r.county, yearsExperience: r.yearsExperience, specialisations: r.specialisations.map((s) => s.specialisation.name), rating: rt && rt._count >= 3 ? Number((rt._avg.overall ?? 0).toFixed(1)) : null, reviews: rt?._count ?? 0 };
    });
  }
}

@ApiTags('reviews')
@Controller()
export class ReviewsController {
  constructor(private reviews: ReviewsService) {}

  @Roles('CLIENT') @Post('jobs/:id/review') @Throttle({ default: { limit: 10, ttl: 3_600_000 } })
  create(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(reviewSchema)) body: ReviewInput) { return this.reviews.create(u.id, id, body); }

  @Roles('CLIENT') @Get('jobs/:id/review')
  mine(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.reviews.forJobClient(u.id, id); }

  @Roles('ENGINEER') @Get('engineers/me/reviews')
  summary(@CurrentUser() u: AuthUser) { return this.reviews.engineerSummary(u.id); }

  @Roles('ENGINEER') @Post('engineers/me/reviews/:id/report') @HttpCode(200)
  report(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(reasonSchema)) b: { reason: string }) { return this.reviews.report(u.id, id, b.reason); }

  @Roles('ADMIN', 'SUPER_ADMIN') @RequirePermissions('reviews.moderate') @Get('admin/reviews')
  list(@Query('status') status?: string) { return this.reviews.adminList(z.enum(['VISIBLE', 'REPORTED', 'HIDDEN']).optional().parse(status)); }

  @Roles('ADMIN', 'SUPER_ADMIN') @RequirePermissions('reviews.moderate') @Post('admin/reviews/:id/moderate') @HttpCode(200)
  moderate(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(reviewModerationSchema)) b: { action: 'HIDE' | 'RESTORE'; note: string }, @CurrentUser() a: AuthUser) { return this.reviews.moderate(a.id, id, b.action, b.note); }

  @Public() @Get('catalogue/engineers')
  publicList() { return this.reviews.publicEngineers(); }
}

@Module({ controllers: [ReviewsController], providers: [ReviewsService] })
export class ReviewsModule {}
