import { z } from 'zod';
import { phoneSchema } from './schemas';

export const PAYMENT_PURPOSES = ['DEPOSIT', 'FINAL'] as const;
export const PAYMENT_STATUSES = ['INITIATED', 'SUCCEEDED', 'FAILED', 'CANCELLED', 'TIMED_OUT'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];
export const isFinalPaymentStatus = (s: PaymentStatus) => s !== 'INITIATED';

export const initiatePaymentSchema = z.object({ purpose: z.enum(PAYMENT_PURPOSES), phone: phoneSchema });
export type InitiatePaymentInput = z.infer<typeof initiatePaymentSchema>;

export const completionReportSchema = z.object({
  workSummary: z.string().trim().min(10, 'Summarise the work in a sentence or two').max(2000),
  diagnosis: z.string().trim().min(5, 'Describe what was wrong').max(2000),
  workPerformed: z.string().trim().min(10, 'Describe the work you did').max(3000),
  materialsUsed: z.string().trim().max(2000).optional().or(z.literal('').transform(() => undefined)),
  notes: z.string().trim().max(2000).optional().or(z.literal('').transform(() => undefined)),
});
export type CompletionReportInput = z.infer<typeof completionReportSchema>;

export const refundCreateSchema = z.object({
  jobId: z.string().uuid(),
  paymentId: z.string().uuid(),
  amount: z.string().regex(/^\d{1,9}$/, 'Refund amounts are whole shillings'),
  reason: z.string().trim().min(5).max(1000),
  disputeId: z.string().uuid().optional(),
});
export type RefundCreateInput = z.infer<typeof refundCreateSchema>;

export const decisionSchema = z.object({ note: z.string().trim().max(500).optional() });
export const manualConfirmSchema = z.object({ providerReference: z.string().trim().min(5).max(60), note: z.string().trim().min(5).max(500) });
export const payoutCreateSchema = z.object({ engineerId: z.string().uuid() });
export const attachmentTagSchema = z.object({ tag: z.enum(['BEFORE', 'AFTER', 'OTHER']) });
export const commissionRuleSchema = z.object({ categorySlug: z.string().min(2).max(80), commissionPercent: z.coerce.number().min(0).max(100) });
export const settingUpdateSchema = z.object({
  depositPercent: z.coerce.number().min(0).max(100).optional(),
  defaultCommissionPercent: z.coerce.number().min(0).max(100).optional(),
  assignmentResponseHours: z.coerce.number().int().min(1).max(72).optional(),
  minimumJobValue: z.string().regex(/^\d{1,9}$/).optional(),
});
