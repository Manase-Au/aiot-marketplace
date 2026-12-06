import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ContactInput, contactSchema } from '@aiot/shared';
import { PrismaService } from '../prisma/prisma.service';
import { MailService } from '../mail/mail.service';
import { ClientIp, Public } from '../common/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { env } from '../config/env';

@ApiTags('contact')
@Controller('contact')
export class ContactController {
  constructor(private prisma: PrismaService, private mail: MailService) {}

  @Public() @Throttle({ default: { limit: 5, ttl: 3_600_000 } }) @HttpCode(201)
  @Post()
  async submit(@Body(new ZodPipe(contactSchema)) body: ContactInput, @ClientIp() ip?: string) {
    await this.prisma.contactMessage.create({ data: { ...body, ip } });
    if (env().CONTACT_NOTIFY_EMAIL) {
      await this.mail.send(env().CONTACT_NOTIFY_EMAIL!, `New A-IOT enquiry (${body.topic})`, `From: ${body.name} <${body.email}> ${body.phone ?? ''}\n\n${body.message}`);
    }
    return { received: true };
  }
}
