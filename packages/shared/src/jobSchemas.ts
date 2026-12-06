import { z } from 'zod';
import { COUNTIES } from './constants';
import { phoneSchema } from './schemas';
import { QUOTE_ITEM_KINDS } from './quotation';

const county = z.enum(COUNTIES as unknown as [string, ...string[]], { errorMap: () => ({ message: 'Select a county' }) });

export const SEVERITIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;

export const createJobSchema = z.object({
  subcategoryId: z.string().uuid('Select a service'),
  title: z.string().trim().min(5, 'Give the job a short title').max(120),
  description: z.string().trim().min(20, 'Describe the problem in a little more detail').max(4000),
  equipmentType: z.string().trim().min(2, 'What equipment is involved?').max(120),
  equipmentBrand: z.string().trim().max(80).optional().or(z.literal('').transform(() => undefined)),
  equipmentModel: z.string().trim().max(80).optional().or(z.literal('').transform(() => undefined)),
  severity: z.enum(SEVERITIES),
  isUrgent: z.boolean().default(false),
  preferredDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a date').optional().or(z.literal('').transform(() => undefined)),
  preferredTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a time like 14:30').optional().or(z.literal('').transform(() => undefined)),
  county,
  subCounty: z.string().trim().min(2, 'Enter the sub-county').max(100),
  estate: z.string().trim().min(2, 'Enter the estate or neighbourhood').max(120),
  buildingName: z.string().trim().max(120).optional().or(z.literal('').transform(() => undefined)),
  physicalAddress: z.string().trim().min(5, 'Enter the physical address').max(300),
  latitude: z.coerce.number().min(-5).max(5.5).optional().or(z.literal('').transform(() => undefined)),   // Kenya's bounds, roughly
  longitude: z.coerce.number().min(33).max(42).optional().or(z.literal('').transform(() => undefined)),
  contactName: z.string().trim().min(2, 'Who should the engineer ask for?').max(120),
  contactPhone: phoneSchema,
});
export type CreateJobInput = z.infer<typeof createJobSchema>;

/** Money crosses the API as decimal strings ("1500.50"), never floats. */
const money = z.string().regex(/^\d{1,9}(\.\d{1,2})?$/, 'Enter an amount like 1500 or 1500.50');

export const quoteItemSchema = z.object({
  kind: z.enum(QUOTE_ITEM_KINDS),
  description: z.string().trim().min(2, 'Describe this line').max(200),
  quantity: z.coerce.number().int().min(1).max(10000),
  unitPrice: money,
});

export const issueQuotationSchema = z.object({
  items: z.array(quoteItemSchema).min(1, 'Add at least one line').max(40),
  discount: money.optional().or(z.literal('').transform(() => undefined)),
  taxPercent: z.coerce.number().min(0).max(100).default(0),
  validDays: z.coerce.number().int().min(1).max(30).default(7),
  notes: z.string().trim().max(1000).optional().or(z.literal('').transform(() => undefined)),
});
export type IssueQuotationInput = z.infer<typeof issueQuotationSchema>;

export const variationSchema = issueQuotationSchema.extend({
  reason: z.string().trim().min(10, 'Explain why extra work is needed').max(1000),
  validDays: z.coerce.number().int().min(1).max(7).default(3),
});
export type VariationInput = z.infer<typeof variationSchema>;

export const reasonSchema = z.object({ reason: z.string().trim().min(3, 'Add a short reason').max(500) });
export const messageSchema = z.object({ message: z.string().trim().min(3).max(1000) });
export const assignSchema = z.object({ engineerId: z.string().uuid() });
export const adminTransitionSchema = z.object({ to: z.enum(['UNDER_ASSESSMENT', 'AWAITING_QUOTATION', 'CANCELLED', 'REFUND_PENDING', 'IN_PROGRESS', 'CLOSED']), note: z.string().trim().max(500).optional() });
export const engineerProgressSchema = z.object({ to: z.enum(['EN_ROUTE', 'ENGINEER_ARRIVED', 'IN_PROGRESS', 'AWAITING_PARTS']) });
export const jobListQuerySchema = z.object({
  status: z.string().optional(), q: z.string().trim().max(60).optional(),
  county: z.string().optional(), category: z.string().optional(), engineerId: z.string().uuid().optional(), clientId: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
