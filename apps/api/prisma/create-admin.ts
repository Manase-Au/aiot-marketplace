/**
 * Creates an extra staff account (default role ADMIN) so that money actions can be requested by one person and approved by another.
 * Usage (from apps/api):
 *   npx ts-node --transpile-only prisma/create-admin.ts <email> <password> "<full name>" <phone> [ADMIN|SUPER_ADMIN]
 * Two-factor setup is forced on that account's first sign-in.
 */
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';
import { TERMS_VERSION, normalizeKenyanPhone, passwordSchema } from '@aiot/shared';

const prisma = new PrismaClient();

async function main() {
  const [emailArg, password, fullName, phoneArg, roleArg = 'ADMIN'] = process.argv.slice(2);
  if (!emailArg || !password || !fullName || !phoneArg) {
    throw new Error('Usage: npx ts-node --transpile-only prisma/create-admin.ts <email> <password> "<full name>" <phone> [ADMIN|SUPER_ADMIN]');
  }
  if (roleArg !== 'ADMIN' && roleArg !== 'SUPER_ADMIN') throw new Error('Role must be ADMIN or SUPER_ADMIN.');
  const email = emailArg.toLowerCase();
  const phone = normalizeKenyanPhone(phoneArg);
  if (!phone) throw new Error('Enter a valid Kenyan phone number, for example 0712345678. It must differ from every other account.');
  const policy = passwordSchema.safeParse(password);
  if (!policy.success) throw new Error(`Password too weak: ${policy.error.issues.map((i) => i.message).join(', ')}`);

  if (await prisma.user.findUnique({ where: { email } })) throw new Error(`An account with ${email} already exists.`);
  if (await prisma.user.findFirst({ where: { phone } })) throw new Error(`The phone number ${phone} is already used by another account.`);

  const role = await prisma.role.findUniqueOrThrow({ where: { name: roleArg } });
  await prisma.user.create({
    data: {
      email, phone, fullName,
      passwordHash: await argon2.hash(password, { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 }),
      roleId: role.id, emailVerifiedAt: new Date(), phoneVerifiedAt: new Date(), termsVersion: TERMS_VERSION, consentAcceptedAt: new Date(),
    },
  });
  console.log(`Created ${roleArg} ${email}. They must set up two-factor on first sign-in.`);
}

main().catch((e) => { console.error(e.message ?? e); process.exit(1); }).finally(() => prisma.$disconnect());
