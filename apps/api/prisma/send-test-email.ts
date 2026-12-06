/**
 * Checks the email settings in apps/api/.env and sends one real test message.
 * Usage (from apps/api):   npx ts-node --transpile-only prisma/send-test-email.ts you@example.com
 */
import 'dotenv/config';
import * as nodemailer from 'nodemailer';

async function main() {
  const to = process.argv[2];
  if (!to) throw new Error('Usage: npx ts-node --transpile-only prisma/send-test-email.ts <your email address>');
  const host = process.env.SMTP_HOST ?? 'localhost';
  const port = Number(process.env.SMTP_PORT ?? 1025);
  const user = process.env.SMTP_USER;
  const from = process.env.MAIL_FROM ?? 'A-IOT <no-reply@example.com>';

  console.log(`Mail server : ${host}:${port}${user ? `  (signing in as ${user})` : '  (no sign-in)'}`);
  console.log(`From        : ${from}`);
  if (host === 'localhost' || host === '127.0.0.1') console.log('NOTE: this is the local test inbox (Mailpit). Nothing will reach a real mailbox until SMTP_HOST is changed.');

  const transport = nodemailer.createTransport({
    host, port, secure: port === 465, auth: user ? { user, pass: process.env.SMTP_PASS } : undefined,
    connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000,
  });
  await transport.verify();
  console.log('Connection and sign-in: OK');
  const info = await transport.sendMail({ from, to, subject: 'A-IOT test email', text: 'If you can read this, A-IOT can send email.\n\nA-IOT Technologies Limited' });
  console.log(`Sent to ${to}. Server reply: ${info.response}`);
}

main().catch((e) => { console.error('FAILED:', e.message ?? e); process.exit(1); });
