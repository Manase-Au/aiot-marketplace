import { z } from 'zod';
import { COUNTIES, SPECIALISATIONS } from './constants';
import { phoneSchema } from './schemas';

const specSlugs = SPECIALISATIONS.map((s) => s.slug) as unknown as [string, ...string[]];

/**
 * What an engineer may change about their own profile. Name, email, phone and the ID number are NOT here:
 * the name and ID must match the documents an administrator verified, the phone has its own code-confirmed flow.
 */
export const engineerProfileUpdateSchema = z.object({
  residentialLocation: z.string().trim().min(2, 'Enter where you live').max(200),
  emergencyContactName: z.string().trim().max(120).optional(),
  emergencyContactPhone: phoneSchema.optional().or(z.literal('').transform(() => undefined)),
  highestQualification: z.string().trim().min(2, 'Enter your highest qualification').max(160),
  institution: z.string().trim().min(2, 'Enter your institution').max(160),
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
  county: z.enum(COUNTIES as unknown as [string, ...string[]], { errorMap: () => ({ message: 'Select a county' }) }),
  subCounty: z.string().trim().min(2, 'Enter your sub-county or area').max(100),
  preferredLocations: z.array(z.string().trim().min(2).max(100)).max(20).default([]),
  maxTravelKm: z.coerce.number().int().min(1).max(500),
  availabilityNote: z.string().trim().max(500).optional(),
});
export type EngineerProfileUpdate = z.infer<typeof engineerProfileUpdateSchema>;
