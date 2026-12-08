import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(3000),
  WEB_ORIGIN: z.string().url(),
  DATABASE_URL: z.string().min(1),
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  DATA_ENCRYPTION_KEY: z.string().refine((v) => Buffer.from(v, 'base64').length === 32, 'DATA_ENCRYPTION_KEY must be 32 bytes, base64 encoded'),
  OTP_PEPPER: z.string().min(16),
  ACCESS_TOKEN_TTL_MINUTES: z.coerce.number().default(15),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().default(14),
  SMTP_HOST: z.string().default('localhost'),
  SMTP_PORT: z.coerce.number().default(1025),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  MAIL_FROM: z.string().default('A-IOT <no-reply@example.com>'),
  CONTACT_NOTIFY_EMAIL: z.string().optional(),
  // 'log' only prints codes in the server log (development). 'africastalking' sends real text messages.
  SMS_DRIVER: z.enum(['log', 'africastalking']).default('log'),
  AT_USERNAME: z.string().optional(),   // your Africa's Talking app username ("sandbox" uses their simulator, which never reaches real phones)
  AT_API_KEY: z.string().optional(),
  AT_SENDER_ID: z.string().optional(),  // optional approved sender name; leave empty to use their shared sender
  UPLOAD_DIR: z.string().default('./uploads'),
  // 'local' keeps files on this machine's disk (fine on your PC; erased on free cloud servers). 's3' stores them in any
  // S3-compatible bucket (Backblaze B2, Cloudflare R2, Supabase Storage, AWS S3...), which survives restarts.
  STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  S3_ENDPOINT: z.string().url().optional(),   // e.g. https://s3.eu-central-003.backblazeb2.com  (leave empty for AWS S3)
  S3_REGION: z.string().default('auto'),      // e.g. eu-central-003 for Backblaze, "auto" for Cloudflare R2
  S3_BUCKET: z.string().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  MAX_UPLOAD_MB: z.coerce.number().default(10),

  // ---- payments ----
  // 'sandbox' is a clearly-labelled local simulator that is REFUSED in production. 'daraja' talks to Safaricom.
  PAYMENTS_PROVIDER: z.enum(['sandbox', 'daraja']).default('sandbox'),
  MPESA_ENV: z.enum(['sandbox', 'production']).default('sandbox'),
  MPESA_CONSUMER_KEY: z.string().optional(),
  MPESA_CONSUMER_SECRET: z.string().optional(),
  MPESA_SHORTCODE: z.string().optional(),
  MPESA_PASSKEY: z.string().optional(),
  /** Public HTTPS base URL Safaricom can reach, e.g. https://api.example.co.ke (use a tunnel in development). */
  PUBLIC_API_URL: z.string().url().optional(),
  /** Random string embedded in the callback URL path. Callbacks without it are rejected. */
  MPESA_CALLBACK_SECRET: z.string().min(24).optional(),
  /** Optional comma-separated list of source IPs allowed to call the callback endpoints (Safaricom publishes theirs). */
  MPESA_CALLBACK_ALLOWED_IPS: z.string().optional(),
  // Refunds (Transaction Reversal) and payouts (B2C) need extra Safaricom approvals.
  MPESA_INITIATOR_NAME: z.string().optional(),
  MPESA_SECURITY_CREDENTIAL: z.string().optional(),
  MPESA_B2C_SHORTCODE: z.string().optional(),
});

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;
/** Parsed once; the process refuses to start with missing or weak configuration. */
export function env(): Env {
  if (!cached) {
    const parsed = schema.safeParse(process.env);
    if (!parsed.success) {
      const msg = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
      throw new Error(`Invalid environment configuration:\n${msg}`);
    }
    if (parsed.data.NODE_ENV === 'production' && /change-me/i.test(JSON.stringify(parsed.data))) {
      throw new Error('Refusing to start in production with placeholder ("change-me") secrets.');
    }
    const d = parsed.data;
    if (d.NODE_ENV === 'production' && d.PAYMENTS_PROVIDER === 'sandbox') throw new Error('PAYMENTS_PROVIDER=sandbox is a simulator and cannot be used in production.');
    if (d.STORAGE_DRIVER === 's3') {
      const missing = (['S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'] as const).filter((k) => !d[k]);
      if (missing.length) throw new Error(`STORAGE_DRIVER=s3 requires: ${missing.join(', ')}`);
    }
    if (d.SMS_DRIVER === 'africastalking') {
      const missing = (['AT_USERNAME', 'AT_API_KEY'] as const).filter((k) => !d[k]);
      if (missing.length) throw new Error(`SMS_DRIVER=africastalking requires: ${missing.join(', ')}`);
    }
    if (d.PAYMENTS_PROVIDER === 'daraja') {
      const missing = (['MPESA_CONSUMER_KEY', 'MPESA_CONSUMER_SECRET', 'MPESA_SHORTCODE', 'MPESA_PASSKEY', 'PUBLIC_API_URL', 'MPESA_CALLBACK_SECRET'] as const).filter((k) => !d[k]);
      if (missing.length) throw new Error(`PAYMENTS_PROVIDER=daraja requires: ${missing.join(', ')}`);
    }
    cached = parsed.data;
  }
  return cached;
}
