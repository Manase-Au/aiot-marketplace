# A-IOT: Technical Services Marketplace

Full-stack platform for **A-IOT Technologies Limited** (Nairobi, Kenya). This repository is **Phases 1 to 4: Foundation, Marketplace, Financial system, Administration**.

Stack: React + Vite + Tailwind (web) / NestJS + Prisma + PostgreSQL (API) / shared Zod schemas and money utilities.

## What Phase 4 adds (full detail in `docs/ADMINISTRATION.md`)

| Area | Status |
|---|---|
| Admin dashboard: customer, engineer and job counts, transaction value, commission, engineer payable, refunds, charts (payments, commission, requests per month, jobs by status), attention list, recent activity | Built |
| Customers: search, detail (jobs, payments, sign-in history), suspend and reactivate (signs them out at once) | Built |
| Engineers: performance (ratings, offers, settled jobs); suspension releases un-answered offers; required documents configurable | Built |
| Disputes: 8 categories, evidence, messages, private admin notes, engineer response, decisions (dismiss, rework, refund), one appeal decided by a Super Admin | Built |
| Refunds after settlement (before the engineer is paid) come out of commission and the engineer balance proportionally; ledger and tests | Built |
| Reviews: one per paid job, 5 criteria, no editing, engineer can report, admin can hide or restore; ratings feed assignment ranking; privacy-limited public listing API | Built |
| Reports with CSV and PDF export (transactions, commissions, engineer earnings, payouts, refunds, monthly revenue, daily summary, reconciliation), audited, CSV formula-injection safe | Built |
| Invoices (gap-free numbers) and per-payment receipts as PDF | Built |
| Service catalogue management, policies, company profile, audit-log viewer (Super Admin) | Built |

**Not in Phase 4:** support-ticket inbox, corporate accounts and maintenance contracts, notification queue and templates, public engineer directory page, role-editor UI. Run the new SQL in `docs/SQL-NOTES.md` and re-seed for the new permissions. The public marketing pages list services from a static file; services added in the admin appear in the request form immediately but not on those pages.

## What Phase 3 adds (full detail in `docs/PAYMENTS.md`)

| Area | Status |
|---|---|
| M-Pesa STK Push deposit and final payment; callbacks stored verbatim, de-duplicated, then **verified with the provider** before any credit; amount cross-check; failed, cancelled, timed-out and late-success handling; reconciliation sweep | Built (Daraja implemented; sandbox simulator for development) |
| Deposit enforced: an engineer cannot be assigned until the deposit is confirmed by the provider | Built |
| Engineer completion report (before and after photos required), client confirmation or "report a problem" | Built |
| Final payment, commission (default 20%, per-category rules), earnings, whole-shilling rounding, spec example (KSh 10,000: 3,000 + 7,000; 8,000 / 2,000) tested | Built |
| Append-only balanced ledger with account balances | Built |
| Engineer earnings screen; payouts with request, separate Super Admin approval, provider confirmation before "Paid" | Built (B2C not exercised against Safaricom) |
| Refunds: only after an admin moves the job to refund-pending, different approver, provider confirmation, ledger and job status follow | Built (Reversal not exercised against Safaricom) |
| Admin Finance screen: ledger overview, payments, reconcile, refunds, payouts, deposit and commission settings | Built |

**Not in Phase 3:** card payments, invoices/receipt PDFs, CSV/PDF reports, provider-fee automation, post-settlement refunds and a full dispute workflow (Phase 4).

**Local development needs no Safaricom account:** the default `PAYMENTS_PROVIDER=sandbox` is a labelled simulator (an "Approve / Cancel on phone" panel appears on the job page). It is refused in production.

Run the additions in `docs/SQL-NOTES.md` (ledger immutability, whole-shilling and positive-amount checks, one open payment per job and purpose, one open payout per engineer) and re-seed for the new permissions.

## What Phase 2 adds

| Area | Status |
|---|---|
| 5-step service request form (service, issue, location, files, review); backend-generated references `AIOT-2026-000001` (atomic per-year counter) | Built |
| Attachments: JPG/PNG/WebP/PDF up to 10 MB, MP4 up to 50 MB, max 12 per job, verified by magic bytes | Built |
| Job status machine: all 25 statuses, enforced transitions per actor, compare-and-set against races, full history | Built |
| Quotations: line items (labour, diagnostic, materials, equipment, transport, additional), discount, tax, deposit snapshot, expiry, accept / reject / ask a question, locked once accepted, revisions as new versions | Built |
| Variation quotations: engineer proposes extra work, client must approve before it can be charged | Built |
| Admin job management: search and filter, assessment steps, issue quotation, cancel | Built |
| Assignment: explainable candidate ranking, manual offer, response deadline, accept / decline / timeout back to the queue, withdraw and reassign | Built |
| Engineer: offers, accept / decline, progress (on my way, arrived, in progress, awaiting parts), customer contact and address released only after accepting | Built |
| Client tracking: status, next-step message, timeline, engineer name and profile after acceptance | Built |

**Not in Phase 2:** ratings, notifications beyond email, automatic matching, map pin (the form offers "use my current location").

Run the extra SQL in `docs/SQL-NOTES.md` after the first migration (one-live-assignment index and money CHECK constraints), and re-run `npm run db:seed` to add the new admin permissions (`jobs.manage`, `jobs.assign`, `quotes.issue`).

Settings read from the database (seeded): deposit 30% (`payments.deposit_bps`), engineer response window 4 hours, minimum job value KSh 500, default quotation tax 0%. **Set tax to 1600 only if A-IOT is VAT-registered; confirm with your accountant.**

## What Phase 1 contains

| Area | Status |
|---|---|
| Public site: Home, About, Services (+7 service pages), Become an Engineer, Corporate, Contact | Built |
| Client registration (individual / business), sign in, sign out, refresh-token rotation | Built |
| Engineer registration (4-step), `PENDING_VERIFICATION` on creation, document upload | Built |
| Admin engineer review: list, detail, document viewing, approve / reject / suspend, audited | Built (minimal UI) |
| Email verification, password reset, phone OTP (dev SMS driver) | Built |
| Admin MFA (TOTP), forced enrolment on first sign-in | Built |
| RBAC (roles + permissions in the database), audit log, login-event tracking, rate limiting, lockout | Built |
| Contact form (stored in DB, optional email notification) | Built |
| Money utilities (integer minor units, deposit and commission maths) | Built and tested |
| Jobs, quotations, payments (M-Pesa), ledger, payouts, refunds, disputes, reviews, corporate accounts, maps, notifications queue, reports | **Not in Phase 1.** See `docs/ROADMAP.md` |

Nothing in this repo fakes a payment, a payout or an M-Pesa confirmation. Payment code does not exist yet.

## Quick start (development)

Prerequisites: Node 20+, Docker.

```bash
npm install
npm run infra:up                       # Postgres, Redis, MinIO, Mailpit (http://localhost:8025)

cp .env.example apps/api/.env          # then edit: generate real secrets (commands are in the file)
cd apps/api
npx prisma generate
npx prisma migrate dev --name init     # creates and applies the first migration (commit the generated folder)
npm run prisma:seed                    # roles, permissions, 15 specialisations, 7 categories, settings, Super Admin
cd ../..

npm run dev:api                        # http://localhost:3000  (Swagger: /api/docs)
npm run dev:web                        # http://localhost:5173
```

Optional `apps/web/.env` (the site never invents contact details; these are all blank by default):
`VITE_CONTACT_EMAIL`, `VITE_CONTACT_PHONE`, `VITE_WHATSAPP_NUMBER`, `VITE_COMPANY_ADDRESS`, `VITE_API_URL`.

### First sign-in as Super Admin
1. Sign in at `/login` with `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD`.
2. You are taken through authenticator-app setup (QR code). Admin accounts cannot get a normal session without it.
3. You land on `/admin/engineers`. Update the placeholder phone number of the seeded admin in the database.

### Trying the engineer flow
Register at `/register/engineer`, upload an ID on the dashboard, then sign in as admin, open the application and move it to *Start review* then *Approve*. A verification email appears in Mailpit. OTP codes are printed in the API log (the `log` SMS driver).

## Tests

```bash
npm test                 # shared (money, phone) + API unit tests (crypto, guards, login/lockout/MFA logic)
npm run test:e2e         # needs a migrated + seeded Postgres; see header of apps/api/test/registration.e2e-spec.ts
```

**Verification status of this delivery:** the shared-package tests (money and whole-shilling rounding, proportional refund split, phone, the job status machine, quotation totals and the ledger: 32 tests) were executed and pass. The API and web code was written without network access, so `npm install`, `tsc` type-checking, the API unit tests, the e2e test and the Vite build were **not run**. All files were checked to be free of syntax errors only. Expect to fix a few type or dependency-version issues on the first `npm run build`; treat the e2e suite as the acceptance gate for Phase 1.

## Architecture notes

- **Money** is `bigint` minor units and basis points (`packages/shared/src/money.ts`). Deposit + balance and commission + engineer share always sum exactly to the total. The spec examples (KSh 10,000 at 30% deposit; 80/20 split) are unit tests.
- **Auth:** Argon2id; 15-minute JWT access token held in memory only; 14-day opaque refresh token in an `httpOnly`, `SameSite=Strict` cookie, stored hashed, rotated on every use, with reuse detection that revokes all sessions. The guard re-reads the user's status and role from the database on every request, so suspensions take effect immediately.
- **Lockout:** 5 failed sign-ins locks the account for 15 minutes; unknown email and wrong password return identical errors and comparable timing.
- **Sensitive data:** national ID numbers are AES-256-GCM encrypted at the application layer (`DATA_ENCRYPTION_KEY`), engineers only ever see the last 4 digits, and an admin viewing the full number or any document writes an audit-log entry.
- **Uploads:** type is detected by magic bytes (PDF/JPG/PNG), size-limited, stored under random names in a private directory (never served statically), and returned only through authorised routes with `nosniff` and `attachment` headers.
- **Validation:** every request body is validated server-side with the same Zod schemas the forms use.
- **Responses:** `{ success: true, data }` / `{ success: false, message, errors? }`.
- Timestamps are stored in UTC; the UI formats them in `Africa/Nairobi`.

## Known gaps to close before any public launch

1. **Malware scanning:** `StorageService.scan()` is a stub; files are recorded `NOT_SCANNED`. Wire ClamAV before accepting uploads in production.
2. **SMS:** only the development `log` driver exists. Add a provider adapter (for example Africa's Talking) behind `SmsService`.
3. **Notification queue:** email is sent inline with no retry. The Redis-backed queue is Phase 5.
4. **File storage** is local private disk. The S3/MinIO adapter comes with Phase 2 (MinIO is already in `docker-compose.yml`).
5. **TOTP replay protection** (reject a code already used within its window) is not implemented.
6. **Refresh endpoint CSRF:** relies on `SameSite=Strict`. Deploy web and API on the same registrable domain (for example `app.example.co.ke` and `api.example.co.ke`).
7. **Legal and compliance (not code):** have a Kenyan lawyer review the privacy policy, terms, ODPC registration, data-retention periods and the payment-settlement model before launch. Privacy policy and terms pages are **not written yet**; registration links to the concepts but not to documents.
8. **Public copy describes the finished service** (deposits, quotations, disputes). Do not launch the public site as-is until Phases 2 and 3 are live.
9. The seed creates the admin with a placeholder phone number (`+254700000000`); change it.
10. Testimonials are intentionally empty. Add real, permissioned quotes in `apps/web/src/lib/site.ts`.

## Repository layout

```
apps/api        NestJS API, Prisma schema + seed, unit and e2e tests
apps/web        React site, forms, dashboards
packages/shared Zod schemas, constants (47 counties, specialisations, status machine), money + phone utils
docs/           ROADMAP.md
infra/          (empty until Phase 6: Nginx, CI/CD, backups)
```

## API overview (all under `/api/v1`)

| Method | Path | Access |
|---|---|---|
| POST | `/auth/register/client`, `/auth/register/engineer` | public, throttled |
| POST | `/auth/login`, `/auth/refresh`, `/auth/logout` | public |
| GET | `/auth/me` | signed in |
| POST | `/auth/mfa/setup`, `/auth/mfa/confirm` | admin (setup token) |
| POST | `/auth/verify-email`, `/auth/forgot-password`, `/auth/reset-password` | public |
| POST | `/auth/resend-verification`, `/auth/phone/request-otp`, `/auth/phone/verify` | signed in |
| GET | `/engineers/me` | engineer |
| POST/GET/DELETE | `/engineers/me/documents`, `/engineers/me/documents/:id/download` | engineer |
| GET | `/admin/engineers`, `/admin/engineers/:id` | admin: `engineers.review` (+ `view_identity`) |
| GET | `/admin/engineers/:id/documents/:docId/download` | admin: `engineers.view_documents` |
| PATCH | `/admin/engineers/:id/status` | admin: `engineers.verify` |
| GET | `/catalogue/categories`, `/specialisations`, `/counties` | public |
| POST | `/contact` | public, throttled |
| GET | `/health` | public |
| POST/GET | `/jobs`, `/jobs/:id` | client |
| POST | `/jobs/:id/cancel`, `/jobs/:id/attachments` | client |
| POST | `/quotations/:id/accept`, `/reject`, `/clarify` | client |
| GET | `/admin/jobs`, `/admin/jobs/:id` | admin: `jobs.manage` |
| POST | `/admin/jobs/:id/transition`, `/quotations`, `/assign`, `/assignments/:aid/cancel` | admin: `jobs.manage` (+ `quotes.issue` / `jobs.assign`) |
| GET | `/admin/jobs/:id/candidates` | admin: `jobs.assign` |
| POST | `/admin/quotations/:id/reply` | admin |
| POST/GET | `/jobs/:id/payments`, `/payments/:id` | client |
| POST | `/jobs/:id/confirm-completion`, `/jobs/:id/report-issue` | client |
| POST | `/payments/callbacks/mpesa/:secret` (+ `mpesa-reversal-result`, `mpesa-b2c-result`, `mpesa-timeout`) | provider only (secret in path) |
| POST | `/payments/sandbox/:id/outcome`, `/payments/sandbox/simulate` | development only |
| GET | `/admin/finance/summary`, `/admin/finance/ledger`, `/admin/payments` | admin: `finance.view` / `payments.view` |
| POST | `/admin/payments/reconcile` | admin: `payments.reconcile` |
| POST | `/admin/refunds`, `/:id/process` · `/:id/approve`, `/reject`, `/confirm` | `refunds.manage` · `refunds.approve` (Super Admin) |
| POST | `/admin/payouts`, `/:id/process`, `/cancel` · `/:id/approve`, `/confirm` | `payouts.manage` · `payouts.approve` (Super Admin) |
| PUT | `/admin/finance/settings`, `/admin/finance/commission-rules` | `settings.manage` (Super Admin) |
| GET | `/admin/dashboard` | admin: `dashboard.view` |
| GET/POST | `/admin/clients`, `/admin/clients/:id`, `/admin/users/:id/status` | admin: `users.manage` |
| GET/POST | `/admin/disputes`, `/:id`, `/:id/review`, `/:id/notes`, `/:id/evidence`, `/:id/decide` | admin: `disputes.manage` / `disputes.decide` (appeals: Super Admin) |
| POST/GET | `/jobs/:id/disputes`, `/disputes/:id/messages`, `/evidence`, `/appeal` | client (engineer: messages and evidence, `/engineers/me/disputes`) |
| POST/GET | `/jobs/:id/review`, `/engineers/me/reviews`, `/engineers/me/reviews/:id/report`, `/admin/reviews`, `/:id/moderate` | client · engineer · admin: `reviews.moderate` |
| GET | `/catalogue/engineers`, `/catalogue/policies` | public |
| GET | `/jobs/:id/invoice.pdf`, `/payments/:id/receipt.pdf` | client (owner) or admin |
| GET | `/admin/reports?type=&from=&to=&format=json\|csv\|pdf` | admin: `reports.view` |
| GET/POST/PATCH | `/admin/catalogue`, `/categories`, `/subcategories` | admin: `catalogue.manage` |
| GET/PUT | `/admin/policies` | admin read · Super Admin write |
| GET | `/admin/audit` | Super Admin |
| GET | `/engineers/me/earnings` | engineer |
| POST | `/engineers/me/jobs/:jobId/photos`, `/completion` | engineer (accepted assignment) |
| GET | `/engineers/me/assignments?scope=pending\|active\|history` | engineer |
| POST | `/engineers/me/assignments/:id/accept`, `/reject`, `/progress` | engineer (verified) |
| POST | `/engineers/me/jobs/:jobId/variations` | engineer (accepted assignment) |

Full interactive docs: `/api/docs` (non-production).
