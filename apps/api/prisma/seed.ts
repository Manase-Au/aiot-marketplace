import 'dotenv/config';
import { PrismaClient, RoleName } from '@prisma/client';
import * as argon2 from 'argon2';
import { SPECIALISATIONS, TERMS_VERSION, passwordSchema } from '@aiot/shared';

const prisma = new PrismaClient();

const PERMISSIONS: Record<string, string> = {
  'engineers.review': 'View engineer applications',
  'engineers.verify': 'Approve, reject, suspend and reactivate engineers',
  'engineers.view_documents': 'Open engineer identity and qualification documents',
  'engineers.view_identity': 'View decrypted national ID / passport numbers',
  'settings.manage': 'Change platform settings (deposit %, commission %, etc.)',
  'catalogue.manage': 'Create and edit service categories',
  'jobs.manage': 'View and manage all service requests',
  'jobs.assign': 'Assign, reassign and cancel engineer assignments',
  'quotes.issue': 'Prepare and issue quotations',
  'finance.view': 'View financial summaries, ledger, refunds and payouts',
  'payments.view': 'View customer payments',
  'payments.reconcile': 'Run payment reconciliation against the provider',
  'refunds.manage': 'Request and send refunds',
  'refunds.approve': 'Approve or reject refunds and confirm them manually',
  'payouts.manage': 'Create, send and cancel engineer payouts',
  'payouts.approve': 'Approve engineer payouts and confirm them manually',
  'dashboard.view': 'View the administrator dashboard',
  'users.manage': 'View customers and suspend or reactivate their accounts',
  'disputes.manage': 'Investigate disputes and add notes',
  'disputes.decide': 'Decide disputes',
  'reviews.moderate': 'Hide or restore reported reviews',
  'reports.view': 'Run and export financial and operational reports',
  'audit.view': 'View the audit log',
};

const ROLE_PERMISSIONS: Record<RoleName, string[]> = {
  CLIENT: [],
  ENGINEER: [],
  // Reviewers need the ID number to compare it with the uploaded document; every view is audited.
ADMIN: ['engineers.review', 'engineers.verify', 'engineers.view_documents', 'engineers.view_identity', 'catalogue.manage', 'jobs.manage', 'jobs.assign', 'quotes.issue', 'finance.view', 'payments.view', 'payments.reconcile', 'refunds.manage', 'payouts.manage', 'payouts.approve', 'dashboard.view', 'users.manage', 'disputes.manage', 'disputes.decide', 'reviews.moderate', 'reports.view'],   // approvals are Super Admin only (separation of duties)
  SUPER_ADMIN: Object.keys(PERMISSIONS),
};

const CATEGORIES: { slug: string; name: string; description: string; subs: string[] }[] = [
  { slug: 'security-surveillance', name: 'Security and surveillance', description: 'CCTV, biometric and access control systems for homes, shops and workplaces.',
    subs: ['CCTV installation', 'CCTV repair and maintenance', 'Biometric attendance systems', 'Access control systems', 'Alarm systems'] },
  { slug: 'networking-infrastructure', name: 'Networking and infrastructure', description: 'Structured cabling, fibre, routers, switches and Wi-Fi coverage.',
    subs: ['Structured cabling', 'Fibre optic installation', 'Router and switch configuration', 'Wi-Fi design and installation'] },
  { slug: 'computer-hardware', name: 'Computer and hardware support', description: 'Laptop and desktop repair, upgrades and printer maintenance.',
    subs: ['Laptop repair', 'Desktop repair', 'Hardware upgrades', 'Printer maintenance'] },
  { slug: 'server-it-support', name: 'Server and IT support', description: 'Server administration, cybersecurity and day-to-day IT support.',
    subs: ['Server setup and administration', 'Cybersecurity assessment', 'Backup and recovery', 'On-site IT support'] },
  { slug: 'safety-building-technology', name: 'Safety and building technology', description: 'Fire alarms, smoke detection and building technology systems.',
    subs: ['Fire alarm systems', 'Smoke detectors', 'Intercom and gate systems'] },
  { slug: 'telecom-audiovisual', name: 'Telecommunications and audiovisual systems', description: 'PABX and telephone systems, TV mounting and audiovisual setups.',
    subs: ['PABX and telephone systems', 'TV installation', 'Conference room audiovisual setup'] },
  { slug: 'general-technical', name: 'General technical support', description: 'Not sure what you need? Describe the problem and we will route it.',
    subs: ['General troubleshooting', 'Other technical services'] },
];

const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

async function main() {
  for (const [key, description] of Object.entries(PERMISSIONS)) {
    await prisma.permission.upsert({ where: { key }, update: { description }, create: { key, description } });
  }
  for (const name of Object.keys(ROLE_PERMISSIONS) as RoleName[]) {
    const role = await prisma.role.upsert({ where: { name }, update: {}, create: { name } });
    await prisma.rolePermission.deleteMany({ where: { roleId: role.id } });
    for (const key of ROLE_PERMISSIONS[name]) {
      const perm = await prisma.permission.findUniqueOrThrow({ where: { key } });
      await prisma.rolePermission.create({ data: { roleId: role.id, permissionId: perm.id } });
    }
  }

  for (const s of SPECIALISATIONS) {
    await prisma.specialisation.upsert({ where: { slug: s.slug }, update: { name: s.name }, create: { slug: s.slug, name: s.name } });
  }

  for (const [i, c] of CATEGORIES.entries()) {
    const cat = await prisma.serviceCategory.upsert({
      where: { slug: c.slug }, update: { name: c.name, description: c.description, sortOrder: i },
      create: { slug: c.slug, name: c.name, description: c.description, sortOrder: i },
    });
    for (const [j, name] of c.subs.entries()) {
      await prisma.serviceSubcategory.upsert({
        where: { categoryId_slug: { categoryId: cat.id, slug: slugify(name) } }, update: { name, sortOrder: j },
        create: { categoryId: cat.id, slug: slugify(name), name, sortOrder: j },
      });
    }
  }

  // Business defaults. Phase 3 reads these; administrators change them in the admin settings screen.
  const defaults: Record<string, unknown> = {
    'payments.deposit_bps': 3000,            // 30%
    'payments.commission_bps': 2000,         // 20% A-IOT, 80% engineer
    'assignment.response_hours': 4,
    'jobs.minimum_value_minor': 50000,       // KSh 500.00
    'engineers.required_documents': ['NATIONAL_ID'],   // identity (ID or passport) is always satisfied by either
    'payouts.minimum_minor': 10000,          // KSh 100.00
    'quotes.default_tax_bps': 0,             // set to 1600 only if A-IOT is VAT-registered: confirm with your accountant
  };
  for (const [key, value] of Object.entries(defaults)) {
    await prisma.systemSetting.upsert({ where: { key }, update: {}, create: { key, value: value as never } });
  }

  // Super Admin - credentials come from the environment, never from source code.
  const email = process.env.SEED_ADMIN_EMAIL?.toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!email || !password) { console.log('SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD not set - skipping Super Admin creation.'); return; }
  if (!passwordSchema.safeParse(password).success) throw new Error('SEED_ADMIN_PASSWORD does not meet the password policy.');
  if (process.env.NODE_ENV === 'production' && /changethis/i.test(password)) throw new Error('Refusing to seed a placeholder admin password in production.');

  const role = await prisma.role.findUniqueOrThrow({ where: { name: 'SUPER_ADMIN' } });
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) { console.log(`Super Admin ${email} already exists - left unchanged.`); return; }
  await prisma.user.create({
    data: {
      email, phone: '+254700000000', fullName: process.env.SEED_ADMIN_NAME ?? 'A-IOT Super Admin',
      passwordHash: await argon2.hash(password, { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 }),
      roleId: role.id, emailVerifiedAt: new Date(), termsVersion: TERMS_VERSION, consentAcceptedAt: new Date(),
    },
  });
  console.log(`Created Super Admin ${email}. Two-factor setup is forced on first sign-in. Change the placeholder phone number in the database.`);
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
