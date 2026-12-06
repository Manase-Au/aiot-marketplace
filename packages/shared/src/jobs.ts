export const JOB_STATUSES = [
  'DRAFT', 'SUBMITTED', 'UNDER_ASSESSMENT', 'AWAITING_QUOTATION', 'QUOTATION_ISSUED', 'AWAITING_CLIENT_APPROVAL',
  'AWAITING_DEPOSIT', 'DEPOSIT_CONFIRMED', 'AWAITING_ENGINEER_ASSIGNMENT', 'ENGINEER_ASSIGNED', 'AWAITING_ENGINEER_ACCEPTANCE',
  'ACCEPTED', 'EN_ROUTE', 'ENGINEER_ARRIVED', 'IN_PROGRESS', 'AWAITING_PARTS', 'WORK_COMPLETED',
  'AWAITING_CLIENT_CONFIRMATION', 'AWAITING_FINAL_PAYMENT', 'PAYMENT_COMPLETED', 'CLOSED', 'CANCELLED',
  'DISPUTED', 'REFUND_PENDING', 'REFUNDED',
] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

/** SYSTEM = automated steps (payment provider confirmations, timeouts). It is never a user-callable actor. */
export type JobActor = 'CLIENT' | 'ENGINEER' | 'ADMIN' | 'SYSTEM';

const C: JobActor = 'CLIENT', E: JobActor = 'ENGINEER', A: JobActor = 'ADMIN', S: JobActor = 'SYSTEM';

/** The single source of truth for which status can follow which, and who may trigger it. Enforced server-side. */
export const JOB_TRANSITIONS: Record<JobStatus, Partial<Record<JobStatus, JobActor[]>>> = {
  DRAFT: { SUBMITTED: [C], CANCELLED: [C, A] },
  SUBMITTED: { UNDER_ASSESSMENT: [A], CANCELLED: [C, A] },
  UNDER_ASSESSMENT: { AWAITING_QUOTATION: [A], CANCELLED: [C, A] },
  AWAITING_QUOTATION: { QUOTATION_ISSUED: [A], CANCELLED: [C, A] },
  QUOTATION_ISSUED: { AWAITING_CLIENT_APPROVAL: [S], CANCELLED: [C, A] },
  AWAITING_CLIENT_APPROVAL: { AWAITING_DEPOSIT: [C], AWAITING_QUOTATION: [C, A], CANCELLED: [C, A] },
  AWAITING_DEPOSIT: { DEPOSIT_CONFIRMED: [S], AWAITING_QUOTATION: [A], CANCELLED: [C, A] },
  DEPOSIT_CONFIRMED: { AWAITING_ENGINEER_ASSIGNMENT: [S, A], REFUND_PENDING: [A] },
  AWAITING_ENGINEER_ASSIGNMENT: { ENGINEER_ASSIGNED: [A], REFUND_PENDING: [A] },
  ENGINEER_ASSIGNED: { AWAITING_ENGINEER_ACCEPTANCE: [S] },
  AWAITING_ENGINEER_ACCEPTANCE: { ACCEPTED: [E], AWAITING_ENGINEER_ASSIGNMENT: [E, A, S] },
  ACCEPTED: { EN_ROUTE: [E], ENGINEER_ARRIVED: [E], AWAITING_ENGINEER_ASSIGNMENT: [A], DISPUTED: [C, A] },
  EN_ROUTE: { ENGINEER_ARRIVED: [E], AWAITING_ENGINEER_ASSIGNMENT: [A], DISPUTED: [C, A] },
  ENGINEER_ARRIVED: { IN_PROGRESS: [E], DISPUTED: [C, A] },
  IN_PROGRESS: { AWAITING_PARTS: [E], WORK_COMPLETED: [E], DISPUTED: [C, A] },
  AWAITING_PARTS: { IN_PROGRESS: [E], DISPUTED: [C, A] },
  WORK_COMPLETED: { AWAITING_CLIENT_CONFIRMATION: [S] },
  AWAITING_CLIENT_CONFIRMATION: { AWAITING_FINAL_PAYMENT: [C], DISPUTED: [C, A] },
  AWAITING_FINAL_PAYMENT: { PAYMENT_COMPLETED: [S], DISPUTED: [C, A] },
  PAYMENT_COMPLETED: { CLOSED: [A, S], DISPUTED: [C, A] },
  DISPUTED: { REFUND_PENDING: [A], IN_PROGRESS: [A], AWAITING_CLIENT_CONFIRMATION: [A], PAYMENT_COMPLETED: [A], CLOSED: [A] },
  REFUND_PENDING: { REFUNDED: [S], CLOSED: [A] },
  REFUNDED: { CLOSED: [A] },
  CLOSED: {},
  CANCELLED: {},
};

export function canTransition(from: JobStatus, to: JobStatus, actor: JobActor): boolean {
  return !!JOB_TRANSITIONS[from]?.[to]?.includes(actor);
}

export function nextStatuses(from: JobStatus, actor: JobActor): JobStatus[] {
  return (Object.entries(JOB_TRANSITIONS[from]) as [JobStatus, JobActor[]][]).filter(([, a]) => a.includes(actor)).map(([s]) => s);
}

export const TERMINAL_JOB_STATUSES: JobStatus[] = ['CLOSED', 'CANCELLED', 'REFUNDED'];
export const isTerminal = (s: JobStatus) => TERMINAL_JOB_STATUSES.includes(s);

export const jobStatusLabel = (s: string) => s.toLowerCase().replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

/** Specialisations (slugs) that can serve each service category. "other" qualifies for every category. */
export const CATEGORY_SPECIALISATIONS: Record<string, string[]> = {
  'security-surveillance': ['cctv', 'biometrics', 'access-control'],
  'networking-infrastructure': ['networking-cabling', 'fibre-optic', 'router-switch'],
  'computer-hardware': ['computer-repair', 'printers'],
  'server-it-support': ['server-admin', 'cybersecurity', 'software-support'],
  'safety-building-technology': ['fire-alarm', 'access-control'],
  'telecom-audiovisual': ['telephony-pabx', 'tv-audiovisual'],
  'general-technical': ['software-support', 'computer-repair', 'networking-cabling'],
};
