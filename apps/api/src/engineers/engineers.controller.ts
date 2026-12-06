import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Param, ParseUUIDPipe, Post, Put, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags } from '@nestjs/swagger';
import { StreamableFile } from '@nestjs/common';
import { memoryStorage } from 'multer';
import type { Response } from 'express';
import { Prisma } from '@prisma/client';
import { EngineerProfileUpdate, TERMINAL_JOB_STATUSES, engineerProfileUpdateSchema, uploadDocumentSchema } from '@aiot/shared';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { AuditService } from '../audit/audit.service';
import { AuthUser, CurrentUser, Roles } from '../common/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { env } from '../config/env';

const MAX_DOCS = 30;

@ApiTags('engineers')
@Roles('ENGINEER')
@Controller('engineers/me')
export class EngineersController {
  constructor(private prisma: PrismaService, private storage: StorageService, private audit: AuditService) {}

  private async profileId(userId: string): Promise<string> {
    const p = await this.prisma.engineerProfile.findFirst({ where: { userId, deletedAt: null }, select: { id: true } });
    if (!p) throw new ForbiddenException('No engineer profile on this account');
    return p.id;
  }

  @Get()
  async overview(@CurrentUser() user: AuthUser) {
    const p = await this.prisma.engineerProfile.findFirstOrThrow({
      where: { userId: user.id, deletedAt: null },
      include: {
        specialisations: { include: { specialisation: true } }, qualifications: true, licences: true,
        documents: { where: { deletedAt: null }, orderBy: { createdAt: 'desc' }, select: { id: true, type: true, originalName: true, sizeBytes: true, createdAt: true } },
      },
    });
    return {
      id: p.id, status: p.status, reviewNote: p.reviewNote, county: p.county, subCounty: p.subCounty,
      maxTravelKm: p.maxTravelKm, yearsExperience: p.yearsExperience, highestQualification: p.highestQualification,
      nationalIdLast4: p.nationalIdLast4, // the full number is never returned to the engineer's browser
      specialisations: p.specialisations.map((s) => ({ slug: s.specialisation.slug, name: s.specialisation.name })),
      qualifications: p.qualifications, licences: p.licences, documents: p.documents,
    };
  }

  /** Everything the engineer may edit about themselves, shaped like the edit form. The full ID number is never sent. */
  @Get('profile')
  async profile(@CurrentUser() user: AuthUser) {
    const p = await this.prisma.engineerProfile.findFirstOrThrow({
      where: { userId: user.id, deletedAt: null },
      include: {
        user: { select: { fullName: true, email: true, phone: true } },
        specialisations: { include: { specialisation: true } },
        qualifications: { orderBy: { createdAt: 'asc' } }, licences: { orderBy: { createdAt: 'asc' } },
      },
    });
    return {
      status: p.status, fullName: p.user.fullName, email: p.user.email, phone: p.user.phone, nationalIdLast4: p.nationalIdLast4,
      residentialLocation: p.residentialLocation, emergencyContactName: p.emergencyContactName ?? '', emergencyContactPhone: p.emergencyContactPhone ?? '',
      highestQualification: p.highestQualification, institution: p.institution, yearsExperience: p.yearsExperience, previousEmployment: p.previousEmployment ?? '',
      references: (Array.isArray(p.references) ? p.references : []) as { name: string; phone: string; relationship?: string }[],
      certifications: p.qualifications.map((q) => ({ title: q.title, institution: q.institution ?? '', year: q.year })),
      licences: p.licences.map((l) => ({ body: l.body, licenceNumber: l.licenceNumber })),
      specialisations: p.specialisations.map((s) => s.specialisation.slug),
      county: p.county, subCounty: p.subCounty, preferredLocations: p.preferredLocations, maxTravelKm: p.maxTravelKm, availabilityNote: p.availabilityNote ?? '',
    };
  }

  /**
   * Saves the engineer's own details. Contact, area and availability changes apply at once. Changing what an administrator vetted
   * (qualification, institution, certifications, licences, specialisations) on a VERIFIED engineer sends the profile back to
   * UNDER_REVIEW, so nobody can add a skill or licence without it being checked. That is refused while they hold a live offer or job,
   * because an engineer under review cannot finish work.
   */
  @Put('profile')
  async updateProfile(@CurrentUser() user: AuthUser, @Body(new ZodPipe(engineerProfileUpdateSchema)) body: EngineerProfileUpdate) {
    const cur = await this.prisma.engineerProfile.findFirstOrThrow({
      where: { userId: user.id, deletedAt: null },
      include: { specialisations: { include: { specialisation: true } }, qualifications: true, licences: true },
    });
    if (cur.status === 'SUSPENDED' || cur.status === 'DEACTIVATED') throw new ForbiddenException('Your account is not active. Contact A-IOT support to update your profile.');

    const specs = await this.prisma.specialisation.findMany({ where: { slug: { in: body.specialisations }, active: true } });
    if (specs.length !== new Set(body.specialisations).size) throw new BadRequestException('One or more specialisations are not available');

    const low = (v?: string | null) => (v ?? '').trim().toLowerCase();
    const vetted = (v: { specs: string[]; qual: string; inst: string; certs: { title: string; institution?: string | null; year?: number | null }[]; lics: { body: string; licenceNumber: string }[] }) => JSON.stringify({
      s: [...v.specs].sort(), q: low(v.qual), i: low(v.inst),
      c: v.certs.map((c) => `${low(c.title)}|${low(c.institution)}|${c.year ?? ''}`).sort(),
      l: v.lics.map((l) => `${low(l.body)}|${low(l.licenceNumber)}`).sort(),
    });
    const changedVetted = vetted({ specs: cur.specialisations.map((s) => s.specialisation.slug), qual: cur.highestQualification, inst: cur.institution, certs: cur.qualifications, lics: cur.licences })
      !== vetted({ specs: body.specialisations, qual: body.highestQualification, inst: body.institution, certs: body.certifications, lics: body.licences });
    const sendForReview = cur.status === 'VERIFIED' && changedVetted;

    if (sendForReview) {
      const live = await this.prisma.jobAssignment.count({
        where: { engineerId: cur.id, OR: [{ status: 'PENDING' }, { status: 'ACCEPTED', job: { status: { notIn: TERMINAL_JOB_STATUSES } } }] },
      });
      if (live > 0) throw new BadRequestException('You have a job offer or a job in progress. Finish or decline it before changing your qualification, certifications, licences or specialisations.');
    }

    await this.prisma.$transaction([
      this.prisma.engineerProfile.update({
        where: { id: cur.id },
        data: {
          residentialLocation: body.residentialLocation, emergencyContactName: body.emergencyContactName || null, emergencyContactPhone: body.emergencyContactPhone || null,
          highestQualification: body.highestQualification, institution: body.institution, yearsExperience: body.yearsExperience, previousEmployment: body.previousEmployment || null,
          references: body.references as unknown as Prisma.InputJsonValue,
          county: body.county, subCounty: body.subCounty, preferredLocations: body.preferredLocations, maxTravelKm: body.maxTravelKm, availabilityNote: body.availabilityNote || null,
          ...(sendForReview ? { status: 'UNDER_REVIEW' as const } : {}),
        },
      }),
      this.prisma.engineerQualification.deleteMany({ where: { engineerId: cur.id } }),
      this.prisma.engineerQualification.createMany({ data: body.certifications.map((c) => ({ engineerId: cur.id, title: c.title, institution: c.institution || null, year: c.year ?? null })) }),
      this.prisma.engineerLicense.deleteMany({ where: { engineerId: cur.id } }),
      this.prisma.engineerLicense.createMany({ data: body.licences.map((l) => ({ engineerId: cur.id, body: l.body, licenceNumber: l.licenceNumber })) }),
      this.prisma.engineerSpecialisation.deleteMany({ where: { engineerId: cur.id } }),
      this.prisma.engineerSpecialisation.createMany({ data: specs.map((s) => ({ engineerId: cur.id, specialisationId: s.id })) }),
    ]);
    await this.audit.log({ actorId: user.id, action: 'engineer.profile_updated', entityType: 'EngineerProfile', entityId: cur.id, metadata: { vettedDetailsChanged: changedVetted, sentForReview: sendForReview } });
    return { saved: true, sentForReview: sendForReview };
  }

  @Post('documents')
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: env().MAX_UPLOAD_MB * 5 * 1024 * 1024, files: 1 } }))
  async upload(@CurrentUser() user: AuthUser, @UploadedFile() file: Express.Multer.File | undefined, @Body() body: unknown) {
    if (!file) throw new BadRequestException('Choose a file to upload');
    const parsed = uploadDocumentSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Select a document type');
    const engineerId = await this.profileId(user.id);
    if ((await this.prisma.engineerDocument.count({ where: { engineerId, deletedAt: null } })) >= MAX_DOCS) {
      throw new BadRequestException(`You can keep up to ${MAX_DOCS} documents. Remove one first.`);
    }
    const stored = await this.storage.save(`engineers/${engineerId}`, file);
    const doc = await this.prisma.engineerDocument.create({
      data: { engineerId, type: parsed.data.type, originalName: file.originalname.slice(0, 200), ...stored },
      select: { id: true, type: true, originalName: true, sizeBytes: true, createdAt: true },
    });
    await this.audit.log({ actorId: user.id, action: 'engineer.document_uploaded', entityType: 'EngineerDocument', entityId: doc.id, metadata: { type: doc.type } });
    return doc;
  }

  @Get('documents/:id/download')
  async download(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Res({ passthrough: true }) res: Response) {
    const engineerId = await this.profileId(user.id);
    const doc = await this.prisma.engineerDocument.findFirst({ where: { id, engineerId, deletedAt: null } });
    if (!doc) throw new ForbiddenException('Document not found');
    res.set({ 'Content-Type': doc.mimeType, 'Content-Disposition': `attachment; filename="document-${doc.id}"`, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' });
    return new StreamableFile(await this.storage.stream(doc.storageKey));
  }

  @Delete('documents/:id')
  async remove(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    const engineerId = await this.profileId(user.id);
    const result = await this.prisma.engineerDocument.updateMany({ where: { id, engineerId, deletedAt: null }, data: { deletedAt: new Date() } });
    if (!result.count) throw new ForbiddenException('Document not found');
    await this.audit.log({ actorId: user.id, action: 'engineer.document_removed', entityType: 'EngineerDocument', entityId: id });
    return { removed: true };
  }
}
