import { Injectable } from '@nestjs/common';
import * as argon2 from 'argon2';
import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'crypto';
import { env } from '../config/env';

@Injectable()
export class CryptoService {
  /** Argon2id with OWASP-recommended minimums (19 MiB, t=2, p=1). */
  hashPassword(password: string): Promise<string> {
    return argon2.hash(password, { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 });
  }

  async verifyPassword(hash: string, password: string): Promise<boolean> {
    try { return await argon2.verify(hash, password); } catch { return false; }
  }

  /** Opaque, URL-safe random token (256 bits). */
  randomToken(): string { return randomBytes(32).toString('base64url'); }

  /** Tokens are stored only as SHA-256 hashes, so a database leak does not leak usable tokens. */
  sha256(value: string): string { return createHash('sha256').update(value).digest('hex'); }

  hashOtp(code: string, userId: string): string {
    return createHash('sha256').update(`${env().OTP_PEPPER}:${userId}:${code}`).digest('hex');
  }

  safeEqual(a: string, b: string): boolean {
    const ab = Buffer.from(a); const bb = Buffer.from(b);
    return ab.length === bb.length && timingSafeEqual(ab, bb);
  }

  /** AES-256-GCM. Output format: v1.<iv>.<tag>.<ciphertext> (all base64url). */
  encrypt(plain: string): string {
    const key = Buffer.from(env().DATA_ENCRYPTION_KEY, 'base64');
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    return ['v1', iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), ct.toString('base64url')].join('.');
  }

  decrypt(payload: string): string {
    const [v, iv, tag, ct] = payload.split('.');
    if (v !== 'v1' || !iv || !tag || !ct) throw new Error('Unsupported ciphertext format');
    const key = Buffer.from(env().DATA_ENCRYPTION_KEY, 'base64');
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(ct, 'base64url')), decipher.final()]).toString('utf8');
  }
}
