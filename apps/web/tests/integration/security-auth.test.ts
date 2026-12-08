import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  extractBearerToken,
  generateDeviceToken,
  hashDeviceToken,
  verifyDeviceTokenHash,
} from '@/lib/auth/device';
import { signAppsScriptPayload, verifyAppsScriptHmac } from '@/lib/auth/hmac';

const REPO_ROOT = path.resolve(__dirname, '../../../..');

function collectFilesRecursive(dirPath: string): string[] {
  if (!fs.existsSync(dirPath)) return [];
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    if (
      entry.name === 'node_modules' ||
      entry.name === '.next' ||
      entry.name === 'build' ||
      entry.name === '.gradle' ||
      entry.name === '.git' ||
      entry.name === '.idea' ||
      entry.name === 'dist'
    ) {
      continue;
    }
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectFilesRecursive(full));
    } else if (entry.isFile()) {
      files.push(full);
    }
  }
  return files;
}

describe('Phase 7 Security & Auth Contract Tests', () => {
  describe('Apps Script HMAC-SHA256 verification edge cases & ApiClient.gs parity', () => {
    const secret = 'prod-like-apps-script-hmac-secret-64chars';
    const rawBody = JSON.stringify({ submissionId: 'SUB-SEC-01', amount: '500.00' });
    const nowMs = 1_765_000_000_000;

    it('rejects missing secret, missing headers, and invalid/non-numeric timestamps', () => {
      const sig = signAppsScriptPayload(rawBody, String(nowMs), secret);

      expect(
        verifyAppsScriptHmac({
          rawBody,
          timestampHeader: String(nowMs),
          signatureHeader: sig,
          secret: undefined,
          nowMs,
        })
      ).toEqual({ valid: false, reason: 'Webhook secret not configured on server' });

      expect(
        verifyAppsScriptHmac({
          rawBody,
          timestampHeader: '',
          signatureHeader: sig,
          secret,
          nowMs,
        })
      ).toEqual({ valid: false, reason: 'Missing Apps Script authentication headers' });

      expect(
        verifyAppsScriptHmac({
          rawBody,
          timestampHeader: String(nowMs),
          signatureHeader: null,
          secret,
          nowMs,
        })
      ).toEqual({ valid: false, reason: 'Missing Apps Script authentication headers' });

      for (const badTs of ['not-a-number', 'NaN', 'Infinity']) {
        expect(
          verifyAppsScriptHmac({
            rawBody,
            timestampHeader: badTs,
            signatureHeader: sig,
            secret,
            nowMs,
          })
        ).toEqual({ valid: false, reason: 'Invalid timestamp header' });
      }
    });

    it('enforces exact +/- 5 minute replay skew window boundaries', () => {
      const ts = String(nowMs);
      const sig = signAppsScriptPayload(rawBody, ts, secret);

      expect(
        verifyAppsScriptHmac({
          rawBody,
          timestampHeader: ts,
          signatureHeader: sig,
          secret,
          nowMs: nowMs + 300_000,
        }).valid
      ).toBe(true);

      expect(
        verifyAppsScriptHmac({
          rawBody,
          timestampHeader: ts,
          signatureHeader: sig,
          secret,
          nowMs: nowMs - 300_000,
        }).valid
      ).toBe(true);

      expect(
        verifyAppsScriptHmac({
          rawBody,
          timestampHeader: ts,
          signatureHeader: sig,
          secret,
          nowMs: nowMs + 300_001,
        }).valid
      ).toBe(false);

      expect(
        verifyAppsScriptHmac({
          rawBody,
          timestampHeader: ts,
          signatureHeader: sig,
          secret,
          nowMs: nowMs - 300_001,
        }).valid
      ).toBe(false);
    });

    it('accepts uppercase hex signatures and rejects wrong-length, non-hex, or tampered bodies', () => {
      const ts = String(nowMs);
      const sig = signAppsScriptPayload(rawBody, ts, secret);

      expect(
        verifyAppsScriptHmac({
          rawBody,
          timestampHeader: ts,
          signatureHeader: `  ${sig.toUpperCase()}  `,
          secret,
          nowMs,
        }).valid
      ).toBe(true);

      expect(
        verifyAppsScriptHmac({
          rawBody,
          timestampHeader: ts,
          signatureHeader: 'deadbeef',
          secret,
          nowMs,
        }).valid
      ).toBe(false);

      expect(
        verifyAppsScriptHmac({
          rawBody,
          timestampHeader: ts,
          signatureHeader: 'zz'.repeat(32),
          secret,
          nowMs,
        }).valid
      ).toBe(false);

      expect(
        verifyAppsScriptHmac({
          rawBody: rawBody.replace('500.00', '999.00'),
          timestampHeader: ts,
          signatureHeader: sig,
          secret,
          nowMs,
        }).valid
      ).toBe(false);
    });

    it('maintains byte-for-byte signing parity with integrations/apps-script/ApiClient.gs', () => {
      const apiClientGs = fs.readFileSync(
        path.join(REPO_ROOT, 'integrations/apps-script/ApiClient.gs'),
        'utf8'
      );

      expect(apiClientGs).toContain("var signingInput = timestampMs + '.' + rawBody;");
      expect(apiClientGs).toContain(
        'Utilities.computeHmacSha256Signature(signingInput, cfg.webhookSecret)'
      );
      expect(apiClientGs).toContain("'X-Apps-Script-Timestamp': timestampMs");
      expect(apiClientGs).toContain("'X-Apps-Script-Signature': signatureHex");

      // Replicate Apps Script signed-byte (-128..127) to hex conversion (`bytesToHex_`)
      const ts = String(nowMs);
      const digestBytes = crypto
        .createHmac('sha256', secret)
        .update(`${ts}.${rawBody}`, 'utf8')
        .digest();
      const signedInt8 = Array.from(digestBytes, (b) => (b > 127 ? b - 256 : b));
      const appsScriptHex = signedInt8
        .map((b) => {
          const v = (b < 0 ? b + 256 : b).toString(16);
          return v.length === 1 ? `0${v}` : v;
        })
        .join('');

      expect(appsScriptHex).toBe(signAppsScriptPayload(rawBody, ts, secret));
      expect(
        verifyAppsScriptHmac({
          rawBody,
          timestampHeader: ts,
          signatureHeader: appsScriptHex,
          secret,
          nowMs,
        }).valid
      ).toBe(true);
    });
  });

  describe('Android device Bearer token generation, hashing, and extraction', () => {
    it('generates unique 73-character trxv_dev_* tokens and deterministic SHA-256 hashes', () => {
      const t1 = generateDeviceToken();
      const t2 = generateDeviceToken();

      expect(t1).toMatch(/^trxv_dev_[0-9a-f]{64}$/);
      expect(t2).toMatch(/^trxv_dev_[0-9a-f]{64}$/);
      expect(t1).not.toBe(t2);

      const h1 = hashDeviceToken(t1);
      expect(h1).toMatch(/^[0-9a-f]{64}$/);
      expect(hashDeviceToken(`  ${t1}  `)).toBe(h1);
    });

    it('validates hashes in constant time and safely rejects malformed hashes', () => {
      const token = generateDeviceToken();
      const storedHash = hashDeviceToken(token);

      expect(verifyDeviceTokenHash(token, storedHash)).toBe(true);
      expect(verifyDeviceTokenHash(`${token}x`, storedHash)).toBe(false);
      expect(verifyDeviceTokenHash(token, '')).toBe(false);
      expect(verifyDeviceTokenHash(token, 'short-bad-hash')).toBe(false);
      expect(verifyDeviceTokenHash(token, 'zz'.repeat(32))).toBe(false);
    });

    it('extracts Bearer tokens case-insensitively and rejects non-Bearer schemes', () => {
      const token = generateDeviceToken();
      expect(extractBearerToken(`Bearer ${token}`)).toBe(token);
      expect(extractBearerToken(`bearer   ${token}  `)).toBe(token);
      expect(extractBearerToken('Bearer ')).toBeNull();
      expect(extractBearerToken(`Basic ${token}`)).toBeNull();
      expect(extractBearerToken('')).toBeNull();
      expect(extractBearerToken(null)).toBeNull();
    });
  });

  describe('Repository-wide secret hygiene & R3 prohibited notification channel scan', () => {
    it('contains zero hardcoded secrets in web, apps-script, and android sources', () => {
      const dirsToScan = [
        path.join(REPO_ROOT, 'apps/web/src'),
        path.join(REPO_ROOT, 'integrations/apps-script'),
        path.join(REPO_ROOT, 'apps/android/app/src'),
      ];

      const secretPatterns: Array<{ name: string; regex: RegExp }> = [
        { name: 'PEM private key', regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
        { name: 'Hardcoded device token', regex: /trxv_dev_[0-9a-f]{32,}/ },
        { name: 'Hardcoded Stripe live key', regex: /sk_live_[0-9A-Za-z]{16,}/ },
        { name: 'Hardcoded GitHub PAT', regex: /ghp_[0-9A-Za-z]{20,}/ },
        {
          name: 'Hardcoded JWT token',
          regex: /eyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{15,}/,
        },
      ];

      for (const dir of dirsToScan) {
        for (const file of collectFilesRecursive(dir)) {
          const content = fs.readFileSync(file, 'utf8');
          for (const pat of secretPatterns) {
            expect(content, `${pat.name} found in ${file}`).not.toMatch(pat.regex);
          }
        }
      }
    });

    it('enforces R3: zero Telegram bots, WhatsApp alerts, or admin email/SMTP/Twilio alert channels', () => {
      const scanRoots = [
        path.join(REPO_ROOT, 'apps'),
        path.join(REPO_ROOT, 'packages'),
        path.join(REPO_ROOT, 'supabase'),
        path.join(REPO_ROOT, 'integrations'),
      ];

      const prohibitedRegex = /\b(telegram|whatsapp|nodemailer|resend|sendgrid|smtp|twilio)\b/i;

      for (const root of scanRoots) {
        for (const file of collectFilesRecursive(root)) {
          // Exclude test files themselves from triggering on the regex keyword scan
          if (
            file.includes('security-auth.test.ts') ||
            file.includes('gate2-regressions.test.ts')
          ) {
            continue;
          }
          const ext = path.extname(file).toLowerCase();
          if (
            [
              '.png',
              '.jpg',
              '.jpeg',
              '.webp',
              '.ico',
              '.jar',
              '.keystore',
              '.lock',
              '.bin',
              '.apk',
              '.dex',
              '.class',
              '.db',
            ].includes(ext)
          ) {
            continue;
          }
          const content = fs.readFileSync(file, 'utf8');
          expect(content, `Prohibited channel reference in ${file}`).not.toMatch(prohibitedRegex);
        }
      }
    });
  });
});
