/** Configurable business details. Nothing here is invented: set the VITE_* variables in apps/web/.env. */
export const site = {
  name: 'A-IOT',
  legalName: 'A-IOT Technologies Limited',
  tagline: 'Technology Support. Trusted Professionals. Reliable Solutions.',
  email: import.meta.env.VITE_CONTACT_EMAIL as string | undefined,
  phone: import.meta.env.VITE_CONTACT_PHONE as string | undefined,
  whatsapp: import.meta.env.VITE_WHATSAPP_NUMBER as string | undefined, // digits only, international format
  address: import.meta.env.VITE_COMPANY_ADDRESS as string | undefined,
  /** Add real customer quotes here once you have permission to publish them. The section stays hidden while this is empty. */
  testimonials: [] as { quote: string; name: string; role: string }[],
};
