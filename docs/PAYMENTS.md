# Payments guide

## How a payment works (and why the browser is never trusted)

1. The client presses **Pay**. The server works out the amount itself from accepted quotations and confirmed payments (never from the request), creates a `Payment` row as `INITIATED`, and asks the provider to prompt the customer's phone (STK Push).
2. The customer approves on their phone. The provider calls our **callback**. We store the body verbatim and drop exact duplicates.
3. **The callback does not decide anything.** We call the provider's *query* API ourselves and only the provider's answer can move a payment to `SUCCEEDED`. The callback supplies the receipt number and an amount we cross-check. A mismatch is never credited; it is flagged.
4. Crediting is one database transaction: compare-and-set on the payment (only one caller can win), a balanced ledger posting, and the job's status change. A repeat callback, a poll and a sweep all arrive at the same single credit.
5. Unresolved payments are re-checked by polling, by "Reconcile" in Finance, and before a new attempt. After 10 minutes with no confirmation a payment becomes `TIMED_OUT`, but a late success within an hour is still honoured.
6. If money arrives for a job that is no longer waiting for it (for example cancelled meanwhile), the payment is recorded, flagged "needs attention" and an administrator decides on a refund.

## Money rules
- All amounts are integer minor units. M-Pesa moves **whole shillings**, so quotation totals are rounded **up** to a whole shilling (shown as a "rounding" line), deposits are rounded to the nearest shilling, and commissions to the nearest shilling. Database CHECK constraints enforce this (`docs/SQL-NOTES.md`).
- Final payment = accepted quotations (initial + approved variations) minus confirmed payments.
- At full payment the money is split once: commission (category rule, else the default) to A-IOT, the rest to the engineer's payable balance. The rate is snapshotted on the earning.
- Refunds are allowed only before settlement. After the engineer has been credited a refund needs the dispute workflow (Phase 4).

## Ledger
Append-only, balanced postings (`packages/shared/src/ledger.ts`). Accounts: `PROVIDER_CLEARING`, `CUSTOMER_FUNDS`, `AIOT_REVENUE`, `ENGINEER_PAYABLE`, `PROVIDER_FEES`. It exists for accounting and reconciliation. **It is not a payment service and does not hold funds.** Provider fees are supported by the ledger but are not posted automatically, because Daraja does not report a per-transaction fee; record them from your statements.

## Providers
| `PAYMENTS_PROVIDER` | What it is |
|---|---|
| `sandbox` | A local simulator so the whole flow can be built and tested without credentials. A person presses Approve/Cancel in the UI. **Startup refuses it in production.** Not M-Pesa. |
| `daraja` | Safaricom Daraja. STK Push and STK Query follow the published API. |

Card payments (Pesapal, Flutterwave) are **not implemented**: they need onboarding approval and credentials. They would be a third class implementing `PaymentProvider` (`apps/api/src/payments/provider.ts`); no business code changes.

## Connecting Daraja (sandbox first)
1. Create an app at developer.safaricom.co.ke and note the consumer key and secret. For STK use the sandbox shortcode `174379` and the passkey shown for it.
2. Expose your API over HTTPS (a tunnel such as ngrok in development) and set `PUBLIC_API_URL`.
3. Generate `MPESA_CALLBACK_SECRET` (`openssl rand -hex 24`). It becomes part of the callback URL, so only someone who knows it can post callbacks.
4. Set `PAYMENTS_PROVIDER=daraja`, `MPESA_ENV=sandbox` and the values in `.env.example`. The API refuses to start if any are missing.
5. Pay a deposit with a Daraja test number and watch `PaymentCallback` rows and the ledger.

## Going live (checklist)
- Safaricom production approval and a paybill/till in A-IOT's name; set `MPESA_ENV=production` with production credentials.
- **Legal review of the settlement arrangement** before real customer money flows: who the merchant of record is, how provider settlement reaches A-IOT's account, and how engineer payouts are authorised. A-IOT must not hold customer money outside an authorised arrangement. A Kenyan lawyer should confirm whether the model needs any licence or provider agreement.
- Restrict callbacks with `MPESA_CALLBACK_ALLOWED_IPS` (Safaricom publishes its source IPs) and keep the secret out of logs and proxies.
- Run a scheduled reconcile (cron calling `POST /admin/payments/reconcile` as a service account, or a Nest scheduler in Phase 6) every few minutes.
- Compare the ledger's "with the payment provider" figure with the provider portal daily.

## Refunds and payouts (read this before use)
- Implemented to the published Daraja shapes (Transaction Reversal, B2C) **but never run against Safaricom from this codebase**, and both need extra approvals, an initiator and a security credential (`MPESA_INITIATOR_NAME`, `MPESA_SECURITY_CREDENTIAL`, `MPESA_B2C_SHORTCODE`). Test each in the Daraja sandbox first. Without those variables the API says refunds/payouts are not configured rather than pretending.
- **Separation of duties:** an Admin requests; only a Super Admin approves, and never the same person who requested. A refund or payout is `COMPLETED`/`PAID` only when the provider's result callback says so, or when an approver confirms manually against the provider statement (audited).
- Payout phone numbers are the engineer's account phone and it must be OTP-verified. The OTP currently logs to the server console (no SMS provider yet), so wire a real SMS adapter before relying on this control.

## Not in Phase 3
Invoices and receipt PDFs, CSV/PDF financial reports, card payments, provider-fee automation, post-settlement refunds, formal disputes (clients can report a problem, which puts the job in `DISPUTED` for an admin to resolve by hand).
