export const COUNTIES = [
  'Baringo','Bomet','Bungoma','Busia','Elgeyo-Marakwet','Embu','Garissa','Homa Bay','Isiolo','Kajiado',
  'Kakamega','Kericho','Kiambu','Kilifi','Kirinyaga','Kisii','Kisumu','Kitui','Kwale','Laikipia',
  'Lamu','Machakos','Makueni','Mandera','Marsabit','Meru','Migori','Mombasa',"Murang'a",'Nairobi',
  'Nakuru','Nandi','Narok','Nyamira','Nyandarua','Nyeri','Samburu','Siaya','Taita-Taveta','Tana River',
  'Tharaka-Nithi','Trans Nzoia','Turkana','Uasin Gishu','Vihiga','Wajir','West Pokot',
] as const;

export const ROLE_NAMES = ['CLIENT', 'ENGINEER', 'ADMIN', 'SUPER_ADMIN'] as const;
export type RoleName = (typeof ROLE_NAMES)[number];

export const ENGINEER_STATUSES = [
  'PENDING_VERIFICATION','UNDER_REVIEW','VERIFIED','REJECTED','SUSPENDED','DEACTIVATED',
] as const;
export type EngineerStatus = (typeof ENGINEER_STATUSES)[number];

/** Allowed admin-driven transitions. Enforced server-side. */
export const ENGINEER_STATUS_TRANSITIONS: Record<EngineerStatus, EngineerStatus[]> = {
  PENDING_VERIFICATION: ['UNDER_REVIEW', 'REJECTED'],
  UNDER_REVIEW: ['VERIFIED', 'REJECTED', 'PENDING_VERIFICATION'],
  VERIFIED: ['SUSPENDED', 'DEACTIVATED'],
  REJECTED: ['UNDER_REVIEW'],
  SUSPENDED: ['VERIFIED', 'DEACTIVATED'],
  DEACTIVATED: [],
};

export const DOCUMENT_TYPES = [
  'NATIONAL_ID','PASSPORT','ACADEMIC_CERTIFICATE','PROFESSIONAL_CERTIFICATE',
  'PROFESSIONAL_LICENCE','EXPERIENCE_DOCUMENT','PROFILE_PHOTO',
] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

export const SPECIALISATIONS = [
  { slug: 'cctv', name: 'CCTV installation and maintenance' },
  { slug: 'biometrics', name: 'Biometric systems' },
  { slug: 'access-control', name: 'Access control' },
  { slug: 'computer-repair', name: 'Computer and laptop repairs' },
  { slug: 'networking-cabling', name: 'Networking and structured cabling' },
  { slug: 'fibre-optic', name: 'Fibre optic installation' },
  { slug: 'router-switch', name: 'Router and switch configuration' },
  { slug: 'server-admin', name: 'Server administration' },
  { slug: 'cybersecurity', name: 'Cybersecurity' },
  { slug: 'software-support', name: 'Software support' },
  { slug: 'printers', name: 'Printer maintenance' },
  { slug: 'telephony-pabx', name: 'Telephone and PABX systems' },
  { slug: 'fire-alarm', name: 'Fire alarm and smoke detector systems' },
  { slug: 'tv-audiovisual', name: 'TV installation and audiovisual systems' },
  { slug: 'other', name: 'Other approved technical services' },
] as const;

export const TERMS_VERSION = '2026-01';
