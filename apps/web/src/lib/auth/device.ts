import crypto from 'node:crypto';

/** Generates a random opaque device token (returned once at registration). */
export function generateDeviceToken(): string {
  return `trxv_dev_${crypto.randomBytes(32).toString('hex')}`;
}

/** Hashes a raw device token with SHA-256 before database storage/lookup. */
export function hashDeviceToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken.trim(), 'utf8').digest('hex');
}

/** Constant-time token hash comparison. */
export function verifyDeviceTokenHash(rawToken: string, storedHash: string): boolean {
  const candidate = hashDeviceToken(rawToken);
  const a = Buffer.from(candidate, 'hex');
  const b = Buffer.from(storedHash, 'hex');
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

/** Extracts Bearer token from Authorization header. */
export function extractBearerToken(authHeader: string | null): string | null {
  if (!authHeader) return null;
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  return match?.[1]?.trim() || null;
}
