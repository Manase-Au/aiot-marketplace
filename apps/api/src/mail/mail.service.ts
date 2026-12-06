import { Global, Injectable, Logger, Module } from '@nestjs/common';
import * as nodemailer from 'nodemailer';
import { env } from '../config/env';
import { SmsService } from './sms.service';

@Injectable()
export class MailService {
  private readonly log = new Logger('Mail');
  private transport = nodemailer.createTransport({
    host: env().SMTP_HOST, port: env().SMTP_PORT, secure: env().SMTP_PORT === 465,
    auth: env().SMTP_USER ? { user: env().SMTP_USER, pass: env().SMTP_PASS } : undefined,
    // A slow or unreachable mail server must never hold up the app for minutes.
    connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000,
  });

  /**
   * Delivery happens in the background so that nobody waits for the mail server: the caller returns at once,
   * one retry follows after 15 seconds, and a final failure is logged. Phase 5 moves this onto a Redis-backed
   * queue (see docs/ROADMAP.md); callers will not change.
   */
  async send(to: string, subject: string, text: string): Promise<void> {
    void this.deliver(to, subject, text, 0);
  }

  private async deliver(to: string, subject: string, text: string, attempt: number): Promise<void> {
    try {
      await this.transport.sendMail({ from: env().MAIL_FROM, to, subject, text });
      this.log.log(`Sent "${subject}" to ${to}`);
    } catch (err) {
      if (attempt < 1) { setTimeout(() => void this.deliver(to, subject, text, attempt + 1), 15_000); return; }
      this.log.error(`Failed to send "${subject}" to ${to}: ${(err as Error).message}`);
    }
  }

  /** A status update about one service request, with a link straight to it. */
  jobUpdate(to: string, name: string, reference: string, jobId: string, headline: string, detail?: string) {
    return this.send(to, `${headline} (${reference})`,
      `Hello ${name},\n\n${headline}.${detail ? `\n\n${detail}` : ''}\n\nRequest ${reference}: ${env().WEB_ORIGIN}/jobs/${jobId}\n\nA-IOT Technologies Limited`);
  }

  verifyEmail(to: string, name: string, link: string) {
    return this.send(to, 'Verify your A-IOT email address',
      `Hello ${name},\n\nConfirm your email address to finish setting up your A-IOT account:\n${link}\n\nThe link expires in 24 hours. If you did not create an account, ignore this message.\n\nA-IOT Technologies Limited`);
  }
  resetPassword(to: string, name: string, link: string) {
    return this.send(to, 'Reset your A-IOT password',
      `Hello ${name},\n\nUse this link to choose a new password:\n${link}\n\nThe link expires in 1 hour. If you did not ask for this, you can ignore this message and your password stays the same.\n\nA-IOT Technologies Limited`);
  }
}

@Global()
@Module({ providers: [MailService, SmsService], exports: [MailService, SmsService] })
export class MailModule {}
