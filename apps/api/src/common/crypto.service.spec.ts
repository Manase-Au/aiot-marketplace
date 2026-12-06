import { randomBytes } from 'crypto';

process.env.WEB_ORIGIN = 'http://localhost:5173';
process.env.DATABASE_URL = 'postgresql://x';
process.env.JWT_ACCESS_SECRET = 'a'.repeat(40);
process.env.DATA_ENCRYPTION_KEY = randomBytes(32).toString('base64');
process.env.OTP_PEPPER = 'p'.repeat(20);

import { CryptoService } from './crypto.service';

describe('CryptoService', () => {
  const c = new CryptoService();

  it('hashes passwords with argon2id and verifies them', async () => {
    const hash = await c.hashPassword('Correct-Horse-9');
    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(await c.verifyPassword(hash, 'Correct-Horse-9')).toBe(true);
    expect(await c.verifyPassword(hash, 'wrong-password-1A')).toBe(false);
  });

  it('never throws on a malformed hash', async () => {
    expect(await c.verifyPassword('not-a-hash', 'x')).toBe(false);
  });

  it('round-trips AES-256-GCM and uses a fresh IV every time', () => {
    const a = c.encrypt('12345678'); const b = c.encrypt('12345678');
    expect(a).not.toEqual(b);
    expect(c.decrypt(a)).toBe('12345678');
  });

  it('detects tampering with ciphertext', () => {
    const parts = c.encrypt('secret-id').split('.');
    const flipped = Buffer.from(parts[3], 'base64url'); flipped[0] ^= 1;
    parts[3] = flipped.toString('base64url');
    expect(() => c.decrypt(parts.join('.'))).toThrow();
  });

  it('produces unique 256-bit tokens and stable hashes', () => {
    expect(c.randomToken()).not.toEqual(c.randomToken());
    expect(c.randomToken().length).toBeGreaterThanOrEqual(43);
    expect(c.sha256('abc')).toEqual(c.sha256('abc'));
  });

  it('binds OTP hashes to the user', () => {
    expect(c.hashOtp('123456', 'u1')).not.toEqual(c.hashOtp('123456', 'u2'));
  });
});
