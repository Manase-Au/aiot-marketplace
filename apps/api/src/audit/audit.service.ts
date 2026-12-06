import { Global, Injectable, Module } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class AuditService {
  constructor(private prisma: PrismaService) {}

  /** Records sensitive actions. Never put secrets or full personal documents in `metadata`. */
  async log(entry: { actorId?: string | null; action: string; entityType: string; entityId?: string; metadata?: Prisma.InputJsonValue; ip?: string }) {
    await this.prisma.auditLog.create({
      data: { actorId: entry.actorId ?? null, action: entry.action, entityType: entry.entityType, entityId: entry.entityId, metadata: entry.metadata, ip: entry.ip },
    });
  }
}

@Global()
@Module({ providers: [AuditService], exports: [AuditService] })
export class AuditModule {}
