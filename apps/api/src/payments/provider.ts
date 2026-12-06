export interface StkRequest { paymentId: string; amountMinor: bigint; phone: string; accountRef: string; description: string }
export interface StkResponse { merchantRequestId: string; checkoutRequestId: string }
export type QueryState = 'SUCCESS' | 'FAILED' | 'CANCELLED' | 'PENDING' | 'UNKNOWN';
export interface StkQueryResult { state: QueryState; resultCode?: string; resultDesc?: string }
export interface RefundRequest { refundId: string; receiptNumber: string; amountMinor: bigint; remarks: string }
export interface PayoutRequest { payoutId: string; amountMinor: bigint; phone: string; remarks: string }
export interface AsyncAck { originatorConversationId: string; conversationId?: string }

export const PAYMENT_PROVIDER = Symbol('PAYMENT_PROVIDER');

/**
 * The seam that lets providers be swapped without touching business logic. Implementations: DarajaProvider (real
 * Safaricom API) and SandboxProvider (local simulator, refused in production). A card gateway (Pesapal, Flutterwave)
 * would be a third implementation once onboarding approval and credentials exist.
 */
export interface PaymentProvider {
  readonly name: 'daraja' | 'sandbox';
  /** Asks the customer's phone to approve a payment. Money has NOT moved when this returns. */
  stkPush(req: StkRequest): Promise<StkResponse>;
  /** Authoritative server-to-provider check of a payment's outcome. This, not the callback body, decides success. */
  stkQuery(checkoutRequestId: string): Promise<StkQueryResult>;
  refund(req: RefundRequest): Promise<AsyncAck>;
  payout(req: PayoutRequest): Promise<AsyncAck>;
}
