import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ManualResolutionAction,
  PaymentProvider,
  VerificationStatus,
} from '@trxverified/shared';
import { InMemoryRepository } from '@/lib/db/in-memory-repository';
import { ingestIncomingTransaction } from '@/lib/services/incoming-service';
import { resolveVerificationCase } from '@/lib/services/manual-review-service';
import { ingestSubmission } from '@/lib/services/submission-service';
import { InMemorySheetsGateway } from '@/lib/sheets/gateway';
import { SHEET_TABS } from '@/lib/sheets/sync-engine';

const REPO_ROOT = path.resolve(__dirname, '../../../..');

describe('Gate 2 Regression Probes', () => {
  it('BUG-01: rejecting a DUPLICATE submission must not downgrade an already-VERIFIED incoming transaction to NEEDS_REVIEW', async () => {
    const repo = new InMemoryRepository();
    const sheets = new InMemorySheetsGateway();

    const project = await repo.createProject({
      project_name: 'Regression Project',
      project_code: 'REG_2026',
      description: null,
      is_active: true,
    });
    const account = await repo.createReceivingAccount({
      provider: PaymentProvider.BKASH,
      account_alias: 'Main bKash',
      account_identifier_masked: '****1111',
      currency: 'BDT',
      project_id: project.id,
      is_active: true,
    });

    await ingestIncomingTransaction(
      repo,
      {
        eventId: 'EVT-REG-01',
        provider: 'BKASH',
        trxId: 'TRXREG01',
        senderNumber: '01711111111',
        receivedAmount: '500.00',
        receivingAccountId: account.id,
        parsingConfidence: 0.99,
      },
      { actorType: 'ANDROID_DEVICE', actorId: 'DEV-REG', defaultAccountId: account.id },
      sheets
    );

    const first = await ingestSubmission(
      repo,
      {
        submissionId: 'SUB-REG-01A',
        projectCode: 'REG_2026',
        name: 'Legit Payer',
        senderNumber: '01711111111',
        provider: 'bKash',
        submittedTrxId: 'TRXREG01',
        submittedAmount: '500.00',
        formResponseRaw: {},
      },
      sheets
    );
    expect(first.submission.verification_status).toBe(VerificationStatus.VERIFIED);

    const duplicate = await ingestSubmission(
      repo,
      {
        submissionId: 'SUB-REG-01B',
        projectCode: 'REG_2026',
        name: 'Duplicate Claimant',
        senderNumber: '01711111111',
        provider: 'bKash',
        submittedTrxId: 'TRXREG01',
        submittedAmount: '500.00',
        formResponseRaw: {},
      },
      sheets
    );
    expect(duplicate.submission.verification_status).toBe(VerificationStatus.DUPLICATE);

    const dupVerif = await repo.getLatestVerificationBySubmission(duplicate.submission.id);
    expect(dupVerif).not.toBeNull();
    expect(dupVerif?.incoming_transaction_id).toBeTruthy();

    // Admin rejects the duplicate claim using its verification record id
    const resolved = await resolveVerificationCase(
      repo,
      dupVerif!.id,
      {
        action: ManualResolutionAction.REJECT,
        reason: 'Duplicate claim by second submitter; original already verified',
      },
      { userId: 'admin-1', email: 'admin@trxverified.test' },
      sheets
    );
    expect(resolved.submissionStatus).toBe(VerificationStatus.REJECTED);

    // The incoming transaction is still VERIFIED for SUB-REG-01A and must remain VERIFIED
    const incomingAfter = await repo.getIncomingByEventId('EVT-REG-01');
    expect(incomingAfter?.match_status).toBe(VerificationStatus.VERIFIED);

    const incTab = sheets.tabs.get(SHEET_TABS.INCOMING_TRANSACTIONS) ?? [];
    const headers = incTab[0] ?? [];
    const matchStatusIdx = headers.indexOf('Match Status');
    expect(incTab[1]?.[matchStatusIdx]).toBe(VerificationStatus.VERIFIED);
  });

  it('BUG-02: CI r3-policy-check grep command must not fail on security-auth.test.ts regex literals', () => {
    const ciYml = fs.readFileSync(path.join(REPO_ROOT, '.github/workflows/ci.yml'), 'utf8');
    const securityTest = fs.readFileSync(
      path.join(REPO_ROOT, 'apps/web/tests/integration/security-auth.test.ts'),
      'utf8'
    );

    const normalizedCmd = ciYml.replace(/\\\r?\n\s*/g, ' ');
    expect(normalizedCmd).toMatch(/telegram\|whatsapp\|nodemailer\|resend\|sendgrid\|smtp\|twilio/i);

    // security-auth.test.ts contains the R3 regex literal itself; scanning `apps` without
    // excluding it causes CI r3-policy-check to exit 1 on every run.
    const testContainsKeywords =
      /(telegram|whatsapp|nodemailer|resend|sendgrid|smtp|twilio)/i.test(securityTest);
    if (testContainsKeywords) {
      const scansUnfilteredApps =
        /grep\s+[^\n]*\bapps\b/.test(normalizedCmd) &&
        !/--exclude=[^\s]*security-auth\.test\.ts|--exclude-dir=[^\s]*tests/.test(normalizedCmd);
      expect(scansUnfilteredApps).toBe(false);
    }
  });
});
