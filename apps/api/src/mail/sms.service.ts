import { Injectable, Logger } from '@nestjs/common';

/**
 * SMS provider seam. Phase 1 ships only the 'log' driver, which prints the message to the server log
 * for development. Production needs a real provider adapter (e.g. Africa's Talking) implementing `send`.
 */
@Injectable()
export class SmsService {
  private readonly log = new Logger('SMS');
  async send(to: string, message: string): Promise<void> {
    this.log.warn(`[DEV SMS driver] to=${to} message="${message}"`);
  }
}
