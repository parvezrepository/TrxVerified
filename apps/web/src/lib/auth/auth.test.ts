import { describe, expect, it } from 'vitest';
import {
  extractBearerToken,
  generateDeviceToken,
  hashDeviceToken,
  verifyDeviceTokenHash,
} from './device';
import { signAppsScriptPayload, verifyAppsScriptHmac } from './hmac';

describe('Phase 1 security helpers', () => {
  it('verifies valid Apps Script HMAC signature within timestamp window', () => {
    const secret = 'super-secret-webhook-key-for-testing';
    const rawBody = JSON.stringify({ submissionId: 'SUB-123' });
    const now = 1700000000000;
    const sig = signAppsScriptPayload(rawBody, String(now), secret);

    const res = verifyAppsScriptHmac({
      rawBody,
      timestampHeader: String(now),
      signatureHeader: sig,
      secret,
      nowMs: now + 10_000,
    });
    expect(res.valid).toBe(true);
  });

  it('rejects tampered body, expired timestamp, or wrong signature', () => {
    const secret = 'super-secret-webhook-key-for-testing';
    const now = 1700000000000;
    const sig = signAppsScriptPayload('{"a":1}', String(now), secret);

    expect(
      verifyAppsScriptHmac({
        rawBody: '{"a":2}',
        timestampHeader: String(now),
        signatureHeader: sig,
        secret,
        nowMs: now,
      }).valid
    ).toBe(false);

    expect(
      verifyAppsScriptHmac({
        rawBody: '{"a":1}',
        timestampHeader: String(now),
        signatureHeader: sig,
        secret,
        nowMs: now + 10 * 60 * 1000,
      }).valid
    ).toBe(false);
  });

  it('generates, hashes, and verifies Android device tokens safely', () => {
    const token = generateDeviceToken();
    expect(token.startsWith('trxv_dev_')).toBe(true);

    const hash = hashDeviceToken(token);
    expect(hash).not.toBe(token);
    expect(verifyDeviceTokenHash(token, hash)).toBe(true);
    expect(verifyDeviceTokenHash('trxv_dev_wrong', hash)).toBe(false);
    expect(extractBearerToken(`Bearer ${token}`)).toBe(token);
    expect(extractBearerToken('Basic abc')).toBeNull();
  });
});
