import { PaymentProvider } from './enums';

const ZERO_WIDTH_REGEX = /[\u200B-\u200D\uFEFF]/g;

/**
 * Normalizes a Transaction ID (TRX ID) by trimming, removing whitespace/zero-width
 * characters, and uppercasing. Returns null when empty.
 */
export function normalizeTrxId(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.replace(ZERO_WIDTH_REGEX, '').replace(/\s+/g, '').toUpperCase();
  return cleaned.length > 0 ? cleaned : null;
}

/**
 * Normalizes phone numbers with special handling for Bangladesh MSISDNs:
 * - "+8801712-345678", "8801712345678", "1712345678" -> "01712345678"
 * - Other numbers strip formatting and retain leading "+" if international.
 */
export function normalizePhoneNumber(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.replace(ZERO_WIDTH_REGEX, '').trim();
  if (!trimmed) return null;

  const hasLeadingPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return null;

  // Bangladesh mobile format normalization -> 11-digit local 01XXXXXXXXX
  if (digits.startsWith('8801') && digits.length === 13) {
    return `0${digits.slice(3)}`;
  }
  if (digits.startsWith('01') && digits.length === 11) {
    return digits;
  }
  if (digits.startsWith('1') && digits.length === 10) {
    return `0${digits}`;
  }

  return hasLeadingPlus ? `+${digits}` : digits;
}

const PROVIDER_PATTERNS: Array<{ match: RegExp; provider: PaymentProvider }> = [
  { match: /\bb\s*kash\b|bkash/i, provider: PaymentProvider.BKASH },
  { match: /\bnagad\b/i, provider: PaymentProvider.NAGAD },
  { match: /\brocket\b|dbbl/i, provider: PaymentProvider.ROCKET },
  {
    match: /\bbank\b|eft|npsb|beftn|rtgs|city\s*bank|brac|ebl|islami|ibbl|dutch/i,
    provider: PaymentProvider.BANK_TRANSFER,
  },
];

/**
 * Normalizes a provider label (e.g. "bKash Personal", "DBBL Rocket") to canonical PaymentProvider.
 */
export function normalizeProvider(raw: string | null | undefined): PaymentProvider | null {
  if (!raw) return null;
  const cleaned = raw.replace(ZERO_WIDTH_REGEX, '').trim();
  if (!cleaned) return null;

  const upper = cleaned.toUpperCase().replace(/[\s-]+/g, '_');
  if (upper in PaymentProvider) {
    return PaymentProvider[upper as keyof typeof PaymentProvider];
  }

  for (const entry of PROVIDER_PATTERNS) {
    if (entry.match.test(cleaned)) {
      return entry.provider;
    }
  }

  return PaymentProvider.OTHER;
}

/**
 * Converts a monetary amount (e.g. "1,250.50", "৳ 500", 500) into integer minor units
 * (poisha/cents, 100 minor units = 1 major unit) without IEEE-754 float precision bugs.
 * Rejects negative values or >2 fractional digits.
 */
export function parseAmountToMinorUnits(input: string | number | null | undefined): number | null {
  if (input === null || input === undefined) return null;

  let text = typeof input === 'number' ? input.toString() : input;
  text = text.replace(ZERO_WIDTH_REGEX, '').trim();
  if (!text) return null;

  // Strip common currency symbols, "BDT", "Tk", and thousands commas
  const sanitized = text
    .replace(/(?:BDT|TK|TAKA|৳|\$|USD)/gi, '')
    .replace(/,/g, '')
    .trim();

  if (!/^\d+(?:\.\d{1,2})?$/.test(sanitized)) {
    return null;
  }

  const [wholePart = '0', fracPart = ''] = sanitized.split('.');
  const minor = Number(wholePart) * 100 + Number(fracPart.padEnd(2, '0'));

  if (!Number.isSafeInteger(minor) || minor < 0) {
    return null;
  }
  return minor;
}

/**
 * Formats integer minor units into fixed 2-decimal display string (e.g. 50050 -> "500.50").
 */
export function formatMinorUnits(minorUnits: number): string {
  const sign = minorUnits < 0 ? '-' : '';
  const abs = Math.abs(Math.trunc(minorUnits));
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, '0');
  return `${sign}${whole}.${frac}`;
}

/**
 * Compares two normalized receiver account strings or masked suffix digits.
 * Supports matching full number "01812345678" against masked "***5678" when at least 4 digits match.
 */
export function receiverAccountsMatch(
  claimed: string | null | undefined,
  actualMaskedOrAlias: string | null | undefined
): boolean {
  if (!claimed || !actualMaskedOrAlias) return false;
  const normClaimed = claimed.replace(/\s+/g, '').toUpperCase();
  const normActual = actualMaskedOrAlias.replace(/\s+/g, '').toUpperCase();
  if (normClaimed === normActual) return true;

  const claimedDigits = claimed.replace(/\D/g, '');
  const actualDigits = actualMaskedOrAlias.replace(/\D/g, '');
  if (claimedDigits.length >= 4 && actualDigits.length >= 4) {
    const suffixLen = Math.min(claimedDigits.length, actualDigits.length, 6);
    if (suffixLen >= 4) {
      return claimedDigits.slice(-suffixLen) === actualDigits.slice(-suffixLen);
    }
  }
  return false;
}
