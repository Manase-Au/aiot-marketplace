# Administration guide (Phase 4)

## Who can do what
| Role | Can |
|---|---|
| **Admin** | Dashboard, jobs and quotations, assignment, engineer review and suspension, customers (suspend/reactivate), dispute investigation and decisions, review moderation, reports, service catalogue, **request** refunds and payouts, reconcile payments |
| **Super Admin** | Everything an Admin can, plus **approve** refunds and payouts, decide **appeals**, change deposit/commission/policies/company details, view the **audit log** |

Requesting and approving are deliberately different people for refunds and payouts.

## Disputes
1. A customer opens a dispute from the job page. Allowed from the moment an engineer accepts until 14 days after full payment. One live dispute per job. The job moves to **Disputed** and the engineer is emailed.
2. Customer, engineer and admins can add messages and evidence (photos, video, PDF). **Internal admin notes are never visible to the customer or engineer.** The engineer never sees the customer's contact details.
3. An admin takes it into **review**, then **decides**:
   - *Dismiss*: the job returns to where it was (awaiting confirmation, or paid).
   - *Rework*: the job returns to *In progress* and the engineer submits a fresh completion report. Not possible after the job was paid in full.
   - *Refund (full or partial)*: the job moves to *Refund pending*. **A decision does not move money.** An admin requests the refund, a Super Admin approves it, and it is only completed when M-Pesa confirms (`docs/PAYMENTS.md`).
4. The customer can **appeal once**, within 7 days, while the job is still in a state that can be re-disputed. A Super Admin decides the appeal and that decision is final.

### Refunds after the engineer has been credited
Allowed while the engineer's earning is still unpaid: the refund comes out of A-IOT's commission and the engineer's balance **in the proportions they were originally split** (recorded as a `SETTLED_REFUND` ledger posting). If the engineer has already been paid out (or a payout is in progress) the refund is refused with an explanation: cancel the payout first, or recover the money from the engineer outside the platform. Earnings under dispute or with a refund in flight are excluded from payouts.

## Reviews
One per job, only by the client who booked it, only after full payment, within 30 days, **no editing**. Engineers can report a review; admins can only **hide or restore** it (with a reason, audited). Public engineer listings show first name and last initial, county, specialisations and a rating once there are three reviews. Ratings feed the assignment ranking (up to +/-10 points, explained in the candidate list).

## Reports (Reports page, CSV and PDF)
Transactions, commissions, engineer earnings, payouts, refunds, monthly revenue, daily summary and **payment reconciliation**. Dates are East Africa Time. CSV cells that start with `= + - @` are neutralised so a spreadsheet cannot run them. Every export is written to the audit log. The reconciliation report compares the ledger's "with the payment provider" balance to confirmed payments minus refunds minus payouts and flags stuck items; compare the same figure with your provider portal.

## Invoices and receipts
Customers download a **receipt** for each confirmed payment and an **invoice** once the job is paid in full. Invoice numbers (`INV-2026-000001`) are gap-free and assigned once. Set your KRA PIN, address, phone and email under *Services and settings*; they appear on invoices only if you fill them in, and nothing is invented. **Check the invoice wording and VAT treatment with your accountant** before issuing real invoices.

## Suspending people
- **Customers:** Customers page. Signs them out everywhere immediately and emails the reason.
- **Engineers:** Engineers page (status change). Un-answered job offers return to the queue automatically; any jobs they have already accepted are listed for you to review and reassign deliberately.

## Services and settings
Add, rename and deactivate service categories and services. Deactivating hides them from new requests only. Choose which documents an engineer must upload before they can be verified. Policy text (cancellation, refund) is blank until you write it, and appears to customers only once saved.

## Not in Phase 4
Support tickets/complaints inbox, corporate accounts and maintenance contracts (Phase 5), notification templates and the notification queue (Phase 5), a public engineer directory page (the privacy-limited API exists at `GET /catalogue/engineers`), role editor UI (roles and permissions are in the database and seed), scheduled reconciliation, S3 storage and virus scanning.
