import crypto from 'node:crypto';

const DEFAULT_MAX_SKEW_MS = 5 * 60 * 1000;

/** Computes HMAC-SHA256 hex digest over `<timestamp>.<rawBody>`. */
export function signAppsScriptPayload(
  rawBody: string,
  timestampMs: string,
  secret: string
): string {
  return crypto
    .createHmac('sha256', secret)
    .update(`${timestampMs}.${rawBody}`, 'utf8')
    .digest('hex');
}

export interface HmacVerificationResult {
  valid: boolean;
  reason?: string;
}

/**
 * Verifies Google Apps Script webhook signature using constant-time comparison
 * and replay-window timestamp checks.
 */
export function verifyAppsScriptHmac(params: {
  rawBody: string;
  timestampHeader: string | null;
  signatureHeader: string | null;
  secret: string | undefined;
  nowMs?: number;
  maxSkewMs?: number;
}): HmacVerificationResult {
  const {
    rawBody,
    timestampHeader,
    signatureHeader,
    secret,
    nowMs = Date.now(),
    maxSkewMs = DEFAULT_MAX_SKEW_MS,
  } = params;

  if (!secret) {
    return { valid: false, reason: 'Webhook secret not configured on server' };
  }
  if (!timestampHeader || !signatureHeader) {
    return { valid: false, reason: 'Missing Apps Script authentication headers' };
  }

  const parsedTs = Number(timestampHeader);
  if (!Number.isFinite(parsedTs)) {
    return { valid: false, reason: 'Invalid timestamp header' };
  }

  if (Math.abs(nowMs - parsedTs) > maxSkewMs) {
    return { valid: false, reason: 'Webhook timestamp outside allowed skew window' };
  }

  const expectedHex = signAppsScriptPayload(rawBody, timestampHeader, secret);
  const providedHex = signatureHeader.trim().toLowerCase();

  if (expectedHex.length !== providedHex.length) {
    return { valid: false, reason: 'Invalid webhook signature' };
  }

  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const providedBuf = Buffer.from(providedHex, 'hex');
  if (expectedBuf.length !== providedBuf.length || expectedBuf.length === 0) {
    return { valid: false, reason: 'Malformed webhook signature' };
  }

  const matches = crypto.timingSafeEqual(expectedBuf, providedBuf);
  return matches ? { valid: true } : { valid: false, reason: 'Invalid webhook signature' };
}
