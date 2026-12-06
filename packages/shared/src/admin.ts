import { z } from 'zod';

export const DISPUTE_CATEGORIES = ['ENGINEER_NO_SHOW', 'INCOMPLETE_WORK', 'POOR_WORKMANSHIP', 'INCORRECT_DIAGNOSIS', 'EQUIPMENT_DAMAGE', 'UNAPPROVED_CHARGES', 'MISCONDUCT', 'OTHER'] as const;
export const DISPUTE_DECISIONS = ['DISMISSED', 'REWORK', 'REFUND_FULL', 'REFUND_PARTIAL'] as const;
export const disputeCategoryLabel = (c: string) => ({ ENGINEER_NO_SHOW: 'Engineer did not arrive', INCOMPLETE_WORK: 'Engineer did not finish the work', POOR_WORKMANSHIP: 'Poor workmanship', INCORRECT_DIAGNOSIS: 'Incorrect diagnosis', EQUIPMENT_DAMAGE: 'Equipment damaged', UNAPPROVED_CHARGES: 'Charges I did not approve', MISCONDUCT: 'Misconduct', OTHER: 'Something else' } as Record<string, string>)[c] ?? c;

export const disputeCreateSchema = z.object({ category: z.enum(DISPUTE_CATEGORIES), description: z.string().trim().min(20, 'Please describe what happened (at least a couple of sentences)').max(4000) });
export const disputeMessageSchema = z.object({ body: z.string().trim().min(2).max(3000) });
export const disputeNoteSchema = z.object({ body: z.string().trim().min(2).max(3000), internal: z.boolean().default(true) });
export const disputeDecisionSchema = z.object({
  decision: z.enum(DISPUTE_DECISIONS),
  note: z.string().trim().min(10, 'Explain the decision').max(3000),
  refundAmount: z.string().regex(/^\d{1,9}$/, 'Whole shillings').optional(),
});
export const appealSchema = z.object({ note: z.string().trim().min(20, 'Tell us why you disagree').max(3000) });

export const reviewSchema = z.object({
  technical: z.coerce.number().int().min(1).max(5), professionalism: z.coerce.number().int().min(1).max(5),
  punctuality: z.coerce.number().int().min(1).max(5), communication: z.coerce.number().int().min(1).max(5), overall: z.coerce.number().int().min(1).max(5),
  comment: z.string().trim().max(2000).optional().or(z.literal('').transform(() => undefined)),
});
export type ReviewInput = z.infer<typeof reviewSchema>;
export const reviewModerationSchema = z.object({ action: z.enum(['HIDE', 'RESTORE']), note: z.string().trim().min(5).max(500) });

export const userStatusSchema = z.object({ status: z.enum(['ACTIVE', 'SUSPENDED']), note: z.string().trim().min(5, 'Add a reason').max(500) });

export const categoryUpsertSchema = z.object({ name: z.string().trim().min(2).max(80), description: z.string().trim().min(5).max(300), active: z.boolean().default(true) });
export const subcategoryUpsertSchema = z.object({ name: z.string().trim().min(2).max(80), description: z.string().trim().max(300).optional(), active: z.boolean().default(true) });
export const policiesSchema = z.object({
  cancellation: z.string().trim().max(3000).optional(), refund: z.string().trim().max(3000).optional(),
  requiredDocuments: z.array(z.enum(['NATIONAL_ID', 'PASSPORT', 'ACADEMIC_CERTIFICATE', 'PROFESSIONAL_CERTIFICATE', 'PROFESSIONAL_LICENCE', 'EXPERIENCE_DOCUMENT'])).optional(),
  company: z.object({ kraPin: z.string().trim().max(20).optional(), address: z.string().trim().max(300).optional(), phone: z.string().trim().max(30).optional(), email: z.string().trim().max(120).optional() }).optional(),
});

export const REPORT_TYPES = ['transactions', 'commissions', 'engineer-earnings', 'payouts', 'refunds', 'monthly-revenue', 'daily-summary', 'reconciliation'] as const;
export const reportQuerySchema = z.object({
  type: z.enum(REPORT_TYPES),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  format: z.enum(['json', 'csv', 'pdf']).default('json'),
});
export const auditQuerySchema = z.object({ action: z.string().trim().max(80).optional(), actorId: z.string().uuid().optional(), page: z.coerce.number().int().min(1).default(1) });
