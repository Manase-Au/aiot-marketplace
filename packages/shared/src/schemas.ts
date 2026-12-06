import { z } from 'zod';
import { normalizeKenyanPhone } from './phone';
import { COUNTIES, DOCUMENT_TYPES, ENGINEER_STATUSES, SPECIALISATIONS } from './constants';

export const passwordSchema = z
  .string()
  .min(10, 'Use at least 10 characters')
  .max(128, 'Use at most 128 characters')
  .refine((v) => /[a-z]/.test(v), 'Include a lowercase letter')
  .refine((v) => /[A-Z]/.test(v), 'Include an uppercase letter')
  .refine((v) => /\d/.test(v), 'Include a number');

export const emailSchema = z.string().trim().toLowerCase().email('Enter a valid email address').max(254);

export const phoneSchema = z
  .string()
  .trim()
  .transform((v, ctx) => {
    const n = normalizeKenyanPhone(v);
    if (!n) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Enter a valid Kenyan phone number, e.g. 0712 345 678' });
      return z.NEVER;
    }
    return n;
  });

const fullName = z.string().trim().min(2, 'Enter your full name').max(120);
const countySchema = z.enum(COUNTIES as unknown as [string, ...string[]], { errorMap: () => ({ message: 'Select a county' }) });
const specSlugs = SPECIALISATIONS.map((s) => s.slug) as unknown as [string, ...string[]];

export const registerClientSchema = z.object({
  fullName,
  email: emailSchema,
  phone: phoneSchema,
  password: passwordSchema,
  accountType: z.enum(['INDIVIDUAL', 'BUSINESS']),
  companyName: z.string().trim().min(2).max(160).optional(),
  acceptTerms: z.literal(true, { errorMap: () => ({ message: 'You must accept the terms and privacy policy' }) }),
}).superRefine((v, ctx) => {
  if (v.accountType === 'BUSINESS' && !v.companyName) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['companyName'], message: 'Enter your company name' });
  }
});
export type RegisterClientInput = z.infer<typeof registerClientSchema>;

export const registerEngineerSchema = z.object({
  fullName,
  email: emailSchema,
  phone: phoneSchema,
  password: passwordSchema,
  nationalIdNumber: z.string().trim().min(5, 'Enter your ID or passport number').max(30),
  residentialLocation: z.string().trim().min(2).max(200),
  emergencyContactName: z.string().trim().max(120).optional(),
  emergencyContactPhone: phoneSchema.optional().or(z.literal('').transform(() => undefined)),
  highestQualification: z.string().trim().min(2).max(160),
  institution: z.string().trim().min(2).max(160),
  yearsExperience: z.coerce.number().int().min(0).max(60),
  previousEmployment: z.string().trim().max(1000).optional(),
  references: z.array(z.object({
    name: z.string().trim().min(2).max(120),
    phone: phoneSchema,
    relationship: z.string().trim().max(120).optional(),
  })).max(5).default([]),
  certifications: z.array(z.object({
    title: z.string().trim().min(2).max(160),
    institution: z.string().trim().max(160).optional(),
    year: z.coerce.number().int().min(1960).max(2100).optional(),
  })).max(20).default([]),
  licences: z.array(z.object({
    body: z.string().trim().min(2).max(160),
    licenceNumber: z.string().trim().min(2).max(80),
  })).max(10).default([]),
  specialisations: z.array(z.enum(specSlugs)).min(1, 'Select at least one specialisation'),
  county: countySchema,
  subCounty: z.string().trim().min(2).max(100),
  preferredLocations: z.array(z.string().trim().min(2).max(100)).max(20).default([]),
  maxTravelKm: z.coerce.number().int().min(1).max(500),
  availabilityNote: z.string().trim().max(500).optional(),
  acceptTerms: z.literal(true, { errorMap: () => ({ message: 'You must accept the engineer terms and privacy policy' }) }),
});
export type RegisterEngineerInput = z.infer<typeof registerEngineerSchema>;

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Enter your password').max(128),
  mfaCode: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code').optional(),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const forgotPasswordSchema = z.object({ email: emailSchema });
export const resetPasswordSchema = z.object({ token: z.string().min(20).max(200), password: passwordSchema });
export const verifyEmailSchema = z.object({ token: z.string().min(20).max(200) });
export const phoneOtpVerifySchema = z.object({ code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code') });
export const mfaConfirmSchema = z.object({ code: z.string().regex(/^\d{6}$/) });

export const contactSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: emailSchema,
  phone: phoneSchema.optional().or(z.literal('').transform(() => undefined)),
  topic: z.enum(['SUPPORT', 'CORPORATE', 'ENGINEER', 'OTHER']).default('SUPPORT'),
  message: z.string().trim().min(10, 'Tell us a little more').max(3000),
});
export type ContactInput = z.infer<typeof contactSchema>;

export const engineerStatusUpdateSchema = z.object({
  status: z.enum(ENGINEER_STATUSES),
  note: z.string().trim().max(1000).optional(),
});

export const uploadDocumentSchema = z.object({ type: z.enum(DOCUMENT_TYPES) });
