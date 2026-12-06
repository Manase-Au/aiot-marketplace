import { BadRequestException, Body, Controller, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { auditQuerySchema, categoryUpsertSchema, policiesSchema, subcategoryUpsertSchema, userStatusSchema } from '@aiot/shared';
import { AuthUser, CurrentUser, Public, RequirePermissions, Roles } from '../common/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { MailService } from '../mail/mail.service';
import { SettingsService } from '../jobs/settings.service';

const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
const eatMonthKey = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi', year: 'numeric', month: '2-digit' }).format(d).slice(0, 7);

// ============================================================================ dashboard
@ApiTags('admin-dashboard')
@Roles('ADMIN', 'SUPER_ADMIN')
@Controller('admin/dashboard')
export class AdminDashboardController {
  constructor(private prisma: PrismaService) {}

  @Get() @RequirePermissions('dashboard.view')
  async overview() {
    const now = new Date();
    const months: string[] = [];
    for (let i = 5; i >= 0; i--) months.push(eatMonthKey(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 15))));
    const since = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5, 1) - 3 * 3_600_000);

    const [clientTypes, clientTotal, engineers, jobs, paid, commission, owed, refunded, openDisputes, flagged, recent, payM, comM, jobM] = await Promise.all([
      this.prisma.clientProfile.groupBy({ by: ['accountType'], _count: true }),
      this.prisma.user.count({ where: { role: { name: 'CLIENT' }, deletedAt: null } }),
      this.prisma.engineerProfile.groupBy({ by: ['status'], where: { deletedAt: null }, _count: true }),
      this.prisma.serviceRequest.groupBy({ by: ['status'], where: { deletedAt: null }, _count: true }),
      this.prisma.payment.aggregate({ where: { status: 'SUCCEEDED' }, _sum: { amountMinor: true }, _count: true }),
      this.prisma.engineerEarning.aggregate({ _sum: { commissionMinor: true, grossMinor: true } }),
      this.prisma.engineerEarning.aggregate({ where: { status: { in: ['PENDING_PAYOUT', 'IN_PAYOUT'] } }, _sum: { netMinor: true } }),
      this.prisma.refund.aggregate({ where: { status: 'COMPLETED' }, _sum: { amountMinor: true } }),
      this.prisma.dispute.count({ where: { status: { in: ['OPEN', 'UNDER_REVIEW', 'APPEALED'] } } }),
      this.prisma.payment.count({ where: { OR: [{ reconciliation: 'MISMATCH' }, { providerMeta: { path: ['needsAttention'], not: Prisma.AnyNull } }] } }),
      this.prisma.auditLog.findMany({ orderBy: { createdAt: 'desc' }, take: 15, select: { id: true, action: true, entityType: true, createdAt: true, actor: { select: { fullName: true } } } }),
      this.prisma.$queryRaw<{ month: string; total: bigint }[]>`SELECT to_char(date_trunc('month', "completedAt" AT TIME ZONE 'Africa/Nairobi'), 'YYYY-MM') AS month, COALESCE(SUM("amountMinor"), 0)::bigint AS total FROM "Payment" WHERE "status" = 'SUCCEEDED' AND "completedAt" >= ${since} GROUP BY 1`,
      this.prisma.$queryRaw<{ month: string; total: bigint }[]>`SELECT to_char(date_trunc('month', "createdAt" AT TIME ZONE 'Africa/Nairobi'), 'YYYY-MM') AS month, COALESCE(SUM("commissionMinor"), 0)::bigint AS total FROM "EngineerEarning" WHERE "createdAt" >= ${since} GROUP BY 1`,
      this.prisma.$queryRaw<{ month: string; total: bigint }[]>`SELECT to_char(date_trunc('month', "createdAt" AT TIME ZONE 'Africa/Nairobi'), 'YYYY-MM') AS month, COUNT(*)::bigint AS total FROM "ServiceRequest" WHERE "createdAt" >= ${since} GROUP BY 1`,
    ]);

    const by = (rows: { month: string; total: bigint }[], m: string) => rows.find((r) => r.month === m)?.total ?? 0n;
    const count = (rows: { status: string; _count: number }[], ...s: string[]) => rows.filter((r) => s.includes(r.status)).reduce((n, r) => n + r._count, 0);
    const active = jobs.filter((j) => !['CLOSED', 'CANCELLED', 'REFUNDED', 'PAYMENT_COMPLETED', 'DRAFT'].includes(j.status)).reduce((n, j) => n + j._count, 0);

    return {
      clients: { total: clientTotal, individual: clientTypes.find((c) => c.accountType === 'INDIVIDUAL')?._count ?? 0, corporate: clientTypes.find((c) => c.accountType === 'BUSINESS')?._count ?? 0 },
      engineers: { total: engineers.reduce((n, e) => n + e._count, 0), verified: count(engineers, 'VERIFIED'), pending: count(engineers, 'PENDING_VERIFICATION', 'UNDER_REVIEW'), suspended: count(engineers, 'SUSPENDED') },
      jobs: { total: jobs.reduce((n, j) => n + j._count, 0), active, completed: count(jobs, 'PAYMENT_COMPLETED', 'CLOSED'), cancelled: count(jobs, 'CANCELLED'), disputed: count(jobs, 'DISPUTED'), byStatus: jobs.map((j) => ({ status: j.status, count: j._count })) },
      money: { transactionValueMinor: paid._sum.amountMinor ?? 0n, paymentsCount: paid._count, commissionMinor: commission._sum.commissionMinor ?? 0n, engineerPayableMinor: owed._sum.netMinor ?? 0n, refundedMinor: refunded._sum.amountMinor ?? 0n },
      attention: { openDisputes, pendingApplications: count(engineers, 'PENDING_VERIFICATION', 'UNDER_REVIEW'), paymentsNeedingAttention: flagged },
      monthly: months.map((m) => ({ month: m, paymentsMinor: by(payM, m), commissionMinor: by(comM, m), jobs: Number(by(jobM, m)) })),
      recent,
    };
  }
}

// ============================================================================ customers
const clientsQuery = z.object({ q: z.string().trim().max(80).optional(), accountType: z.enum(['INDIVIDUAL', 'BUSINESS']).optional(), status: z.enum(['ACTIVE', 'SUSPENDED']).optional(), page: z.coerce.number().int().min(1).default(1) });

@ApiTags('admin-users')
@Roles('ADMIN', 'SUPER_ADMIN')
@Controller('admin')
export class AdminUsersController {
  constructor(private prisma: PrismaService, private audit: AuditService, private mail: MailService) {}

  @Get('clients') @RequirePermissions('users.manage')
  async list(@Query(new ZodPipe(clientsQuery)) q: z.infer<typeof clientsQuery>) {
    const where: Prisma.UserWhereInput = {
      role: { name: 'CLIENT' }, deletedAt: null, ...(q.status ? { status: q.status } : {}), ...(q.accountType ? { clientProfile: { accountType: q.accountType } } : {}),
      ...(q.q ? { OR: [{ fullName: { contains: q.q, mode: 'insensitive' } }, { email: { contains: q.q, mode: 'insensitive' } }, { phone: { contains: q.q } }, { clientProfile: { corporateAccount: { companyName: { contains: q.q, mode: 'insensitive' } } } }] } : {}),
    };
    const [total, items] = await this.prisma.$transaction([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * 30, take: 30, select: { id: true, fullName: true, email: true, phone: true, status: true, emailVerifiedAt: true, createdAt: true, lastLoginAt: true, clientProfile: { select: { accountType: true, corporateAccount: { select: { companyName: true } } } }, _count: { select: { jobs: true } } } }),
    ]);
    return { total, page: q.page, items };
  }

  @Get('clients/:id') @RequirePermissions('users.manage')
  async detail(@Param('id', ParseUUIDPipe) id: string) {
    const u = await this.prisma.user.findFirst({ where: { id, role: { name: 'CLIENT' }, deletedAt: null }, select: { id: true, fullName: true, email: true, phone: true, status: true, emailVerifiedAt: true, phoneVerifiedAt: true, createdAt: true, lastLoginAt: true, clientProfile: { select: { accountType: true, corporateAccount: { select: { companyName: true, kraPin: true, registrationNumber: true } } } } } });
    if (!u) throw new NotFoundException('Customer not found');
    const [jobs, paid, disputes, events] = await Promise.all([
      this.prisma.serviceRequest.findMany({ where: { clientId: id }, orderBy: { createdAt: 'desc' }, take: 50, select: { id: true, reference: true, title: true, status: true, createdAt: true } }),
      this.prisma.payment.aggregate({ where: { job: { clientId: id }, status: 'SUCCEEDED' }, _sum: { amountMinor: true }, _count: true }),
      this.prisma.dispute.count({ where: { openedById: id } }),
      this.prisma.loginEvent.findMany({ where: { userId: id }, orderBy: { createdAt: 'desc' }, take: 10, select: { success: true, reason: true, ip: true, createdAt: true } }),
    ]);
    return { ...u, jobs, payments: { count: paid._count, totalMinor: paid._sum.amountMinor ?? 0n }, disputes, recentLogins: events };
  }

  /** Customers only. Engineers are suspended through their verification status; admins cannot be changed here. */
  @Post('users/:id/status') @HttpCode(200) @RequirePermissions('users.manage')
  async setStatus(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(userStatusSchema)) b: { status: 'ACTIVE' | 'SUSPENDED'; note: string }, @CurrentUser() admin: AuthUser) {
    const u = await this.prisma.user.findFirst({ where: { id, role: { name: 'CLIENT' }, deletedAt: null } });
    if (!u) throw new NotFoundException('Customer not found');
    if (u.status === b.status) throw new BadRequestException(`This account is already ${b.status.toLowerCase()}.`);
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id }, data: { status: b.status } }),
      ...(b.status === 'SUSPENDED' ? [this.prisma.userSession.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } })] : []),   // sign them out everywhere
    ]);
    await this.audit.log({ actorId: admin.id, action: b.status === 'SUSPENDED' ? 'admin.user_suspended' : 'admin.user_reactivated', entityType: 'User', entityId: id, metadata: { note: b.note } });
    await this.mail.send(u.email, b.status === 'SUSPENDED' ? 'Your A-IOT account has been suspended' : 'Your A-IOT account is active again', b.status === 'SUSPENDED' ? `Hello ${u.fullName},\n\nYour account has been suspended. Reason: ${b.note}\n\nContact A-IOT support if you think this is a mistake.\n\nA-IOT Technologies Limited` : `Hello ${u.fullName},\n\nYour account is active again and you can sign in.\n\nA-IOT Technologies Limited`);
    return { id, status: b.status };
  }
}

// ============================================================================ service catalogue
@ApiTags('admin-catalogue')
@Roles('ADMIN', 'SUPER_ADMIN')
@Controller('admin/catalogue')
export class AdminCatalogueController {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  @Get() @RequirePermissions('catalogue.manage')
  list() { return this.prisma.serviceCategory.findMany({ orderBy: { sortOrder: 'asc' }, include: { subcategories: { orderBy: { sortOrder: 'asc' } } } }); }

  private async uniqueSlug(base: string, taken: (slug: string) => Promise<boolean>) {
    let slug = slugify(base) || 'service'; let n = 2;
    while (await taken(slug)) slug = `${slugify(base)}-${n++}`;
    return slug;
  }

  @Post('categories') @RequirePermissions('catalogue.manage')
  async createCategory(@Body(new ZodPipe(categoryUpsertSchema)) b: z.infer<typeof categoryUpsertSchema>, @CurrentUser() a: AuthUser) {
    const slug = await this.uniqueSlug(b.name, async (s) => !!(await this.prisma.serviceCategory.findUnique({ where: { slug: s } })));
    const max = await this.prisma.serviceCategory.aggregate({ _max: { sortOrder: true } });
    const c = await this.prisma.serviceCategory.create({ data: { ...b, slug, sortOrder: (max._max.sortOrder ?? 0) + 1 } });
    await this.audit.log({ actorId: a.id, action: 'catalogue.category_created', entityType: 'ServiceCategory', entityId: c.id });
    return c;
  }

  @Patch('categories/:id') @RequirePermissions('catalogue.manage')
  async updateCategory(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(categoryUpsertSchema.partial())) b: Partial<z.infer<typeof categoryUpsertSchema>>, @CurrentUser() a: AuthUser) {
    const c = await this.prisma.serviceCategory.update({ where: { id }, data: b }).catch(() => { throw new NotFoundException('Category not found'); });
    await this.audit.log({ actorId: a.id, action: 'catalogue.category_updated', entityType: 'ServiceCategory', entityId: id, metadata: b as Prisma.InputJsonObject });
    return c;
  }

  @Post('categories/:id/subcategories') @RequirePermissions('catalogue.manage')
  async createSub(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(subcategoryUpsertSchema)) b: z.infer<typeof subcategoryUpsertSchema>, @CurrentUser() a: AuthUser) {
    if (!(await this.prisma.serviceCategory.findUnique({ where: { id } }))) throw new NotFoundException('Category not found');
    const slug = await this.uniqueSlug(b.name, async (s) => !!(await this.prisma.serviceSubcategory.findUnique({ where: { categoryId_slug: { categoryId: id, slug: s } } })));
    const max = await this.prisma.serviceSubcategory.aggregate({ where: { categoryId: id }, _max: { sortOrder: true } });
    const s = await this.prisma.serviceSubcategory.create({ data: { ...b, categoryId: id, slug, sortOrder: (max._max.sortOrder ?? 0) + 1 } });
    await this.audit.log({ actorId: a.id, action: 'catalogue.subcategory_created', entityType: 'ServiceSubcategory', entityId: s.id });
    return s;
  }

  @Patch('subcategories/:id') @RequirePermissions('catalogue.manage')
  async updateSub(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(subcategoryUpsertSchema.partial())) b: Partial<z.infer<typeof subcategoryUpsertSchema>>, @CurrentUser() a: AuthUser) {
    const s = await this.prisma.serviceSubcategory.update({ where: { id }, data: b }).catch(() => { throw new NotFoundException('Service not found'); });
    await this.audit.log({ actorId: a.id, action: 'catalogue.subcategory_updated', entityType: 'ServiceSubcategory', entityId: id, metadata: b as Prisma.InputJsonObject });
    return s;
  }
}

// ============================================================================ audit log
@ApiTags('admin-audit')
@Roles('SUPER_ADMIN')
@Controller('admin/audit')
export class AdminAuditController {
  constructor(private prisma: PrismaService) {}

  @Get() @RequirePermissions('audit.view')
  async list(@Query(new ZodPipe(auditQuerySchema)) q: z.infer<typeof auditQuerySchema>) {
    const where: Prisma.AuditLogWhereInput = { ...(q.action ? { action: { startsWith: q.action } } : {}), ...(q.actorId ? { actorId: q.actorId } : {}) };
    const [total, items] = await this.prisma.$transaction([
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * 50, take: 50, include: { actor: { select: { fullName: true, email: true } } } }),
    ]);
    return { total, page: q.page, items };
  }
}

// ============================================================================ policies and company profile
@ApiTags('admin-policies')
@Controller()
export class PoliciesController {
  constructor(private prisma: PrismaService, private settings: SettingsService, private audit: AuditService) {}

  /** Public: shown to customers on the job page. Empty until A-IOT publishes its own wording. */
  @Public() @Get('catalogue/policies')
  publicPolicies() { return this.settings.policies(); }

  @Roles('ADMIN', 'SUPER_ADMIN') @RequirePermissions('catalogue.manage') @Get('admin/policies')
  async get() { return { ...(await this.settings.policies()), requiredDocuments: await this.settings.requiredDocuments(), company: await this.settings.company() }; }

  @Roles('SUPER_ADMIN') @RequirePermissions('settings.manage') @Put('admin/policies')
  async put(@Body(new ZodPipe(policiesSchema)) b: z.infer<typeof policiesSchema>, @CurrentUser() a: AuthUser) {
    const entries: [string, unknown][] = [];
    if (b.cancellation !== undefined) entries.push(['policies.cancellation', b.cancellation]);
    if (b.refund !== undefined) entries.push(['policies.refund', b.refund]);
    if (b.requiredDocuments) entries.push(['engineers.required_documents', b.requiredDocuments]);
    if (b.company) entries.push(['company.profile', b.company]);
    for (const [key, value] of entries) await this.prisma.systemSetting.upsert({ where: { key }, update: { value: value as never, updatedById: a.id }, create: { key, value: value as never, updatedById: a.id } });
    await this.audit.log({ actorId: a.id, action: 'admin.policies_changed', entityType: 'SystemSetting', metadata: { keys: entries.map(([k]) => k) } });
    return { updated: entries.map(([k]) => k) };
  }
}
