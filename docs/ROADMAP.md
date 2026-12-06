# Roadmap

Phases follow the master specification. Each phase ends with its own tests passing before the next begins.

## Phase 2: Marketplace (delivered, see README)
Remaining from the original Phase 2 scope: S3/MinIO storage adapter and ClamAV scanning (moved to Phase 6 hardening unless you need them earlier).

Original scope:
Job requests (5-step form, backend-generated `AIOT-2026-000001` references), attachments, job status state machine with enforced transitions and history, quotations + variations, manual assignment with accept/reject and response deadlines, job tracking, S3/MinIO storage adapter, ClamAV scanning.

## Phase 3: Financial system (delivered, see README and docs/PAYMENTS.md)
Remaining: card gateway adapter, invoices and receipts, provider-fee automation.

Original scope:
Payment provider interface with Daraja (STK Push, server-side callbacks, duplicate-callback protection, timeout handling, reconciliation) and a card gateway adapter; deposit enforcement before dispatch; transaction ledger; commission rules per category; engineer earnings and payouts (never marked paid until settlement is confirmed); refunds linked to the original payment. Needs: Safaricom Daraja credentials, a provider onboarding approval, and a legally reviewed settlement arrangement (A-IOT must not hold customer funds without appropriate authorisation).

## Phase 4: Administration (delivered, see README and docs/ADMINISTRATION.md)
Remaining: support-ticket inbox, role-editor UI.

Original scope:
Dashboard with charts, customer and engineer management, disputes and evidence, reports with CSV/PDF export, system configuration UI (deposit %, commission %, categories, policies), role-based admin permissions UI.

## Phase 5: Advanced
Corporate accounts (branches, members, invoices, maintenance agreements), Google Maps location pins and navigation, automated engineer matching with explainable scores, Redis notification queue with retries (in-app, email, SMS, WhatsApp), reviews and ratings.

## Phase 6: Production
Security testing, performance work, Nginx + HTTPS, CI/CD, automated Postgres backups and restore drills, monitoring and error logging, user guides (admin, engineer, client), deployment guide.
