# SQL that Prisma cannot express

After `prisma migrate dev --name init`, create an empty migration and add these (then commit):

```bash
npx prisma migrate dev --create-only --name partial_indexes
```

```sql
-- Only one live assignment per job, even under concurrent admin clicks.
CREATE UNIQUE INDEX "JobAssignment_one_live_per_job"
  ON "JobAssignment" ("jobId") WHERE "status" IN ('PENDING', 'ACCEPTED');

-- Money can never go negative, whatever the application does.
ALTER TABLE "Quotation" ADD CONSTRAINT "Quotation_amounts_nonnegative"
  CHECK ("subtotalMinor" >= 0 AND "discountMinor" >= 0 AND "taxMinor" >= 0 AND "totalMinor" >= 0 AND "depositMinor" >= 0 AND "balanceMinor" >= 0);
ALTER TABLE "Quotation" ADD CONSTRAINT "Quotation_deposit_plus_balance"
  CHECK ("depositMinor" + "balanceMinor" = "totalMinor");
```

## Phase 3 additions

```sql
-- Ledger rows can never be changed or deleted by the application role.
CREATE OR REPLACE FUNCTION ledger_immutable() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION 'LedgerEntry is append-only'; END; $$ LANGUAGE plpgsql;
CREATE TRIGGER ledger_no_update BEFORE UPDATE OR DELETE ON "LedgerEntry" FOR EACH ROW EXECUTE FUNCTION ledger_immutable();

ALTER TABLE "LedgerEntry" ADD CONSTRAINT "LedgerEntry_positive" CHECK ("amountMinor" > 0);
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_positive_whole_shilling" CHECK ("amountMinor" > 0 AND "amountMinor" % 100 = 0);
ALTER TABLE "Payout"  ADD CONSTRAINT "Payout_positive_whole_shilling"  CHECK ("amountMinor" > 0 AND "amountMinor" % 100 = 0);
ALTER TABLE "Refund"  ADD CONSTRAINT "Refund_positive_whole_shilling"  CHECK ("amountMinor" > 0 AND "amountMinor" % 100 = 0);
ALTER TABLE "Quotation" ADD CONSTRAINT "Quotation_whole_shilling" CHECK ("totalMinor" % 100 = 0 AND "depositMinor" % 100 = 0);

-- At most one open (INITIATED) payment per job and purpose.
CREATE UNIQUE INDEX "Payment_one_open_per_job_purpose" ON "Payment" ("jobId", "purpose") WHERE "status" = 'INITIATED';
-- At most one open payout per engineer.
CREATE UNIQUE INDEX "Payout_one_open_per_engineer" ON "Payout" ("engineerId") WHERE "status" IN ('PENDING_APPROVAL', 'APPROVED', 'PROCESSING');
```
The trigger means a test database must be truncated with `TRUNCATE ... CASCADE` (allowed) rather than row deletes.

## Phase 4 additions

```sql
ALTER TABLE "Review" ADD CONSTRAINT "Review_ratings_range"
  CHECK ("technical" BETWEEN 1 AND 5 AND "professionalism" BETWEEN 1 AND 5 AND "punctuality" BETWEEN 1 AND 5 AND "communication" BETWEEN 1 AND 5 AND "overall" BETWEEN 1 AND 5);
-- One live (not closed/resolved) dispute per job at a time.
CREATE UNIQUE INDEX "Dispute_one_live_per_job" ON "Dispute" ("jobId") WHERE "status" IN ('OPEN', 'UNDER_REVIEW', 'APPEALED');
```
