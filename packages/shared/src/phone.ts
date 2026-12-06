/** Normalises Kenyan phone numbers to E.164 (+254XXXXXXXXX). Returns null when invalid. */
export function normalizeKenyanPhone(input: string): string | null {
  const digits = input.replace(/[\s\-().]/g, '');
  let national: string | null = null;
  if (/^\+254[17]\d{8}$/.test(digits)) national = digits.slice(4);
  else if (/^254[17]\d{8}$/.test(digits)) national = digits.slice(3);
  else if (/^0[17]\d{8}$/.test(digits)) national = digits.slice(1);
  return national ? `+254${national}` : null;
}
