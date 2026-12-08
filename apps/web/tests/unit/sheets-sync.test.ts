import { beforeEach, describe, expect, it } from 'vitest';
import {
  PaymentProvider,
  SyncStatus,
  VerificationStatus,
} from '@trxverified/shared';
import { InMemoryRepository } from '@/lib/db';
import { ingestIncomingTransaction } from '@/lib/services/incoming-service';
import { ingestSubmission } from '@/lib/services/submission-service';
import { InMemorySheetsGateway } from '@/lib/sheets/gateway';
import {
  inspectSheetReconciliation,
  retryPendingSyncJobs,
  SHEET_TABS,
} from '@/lib/sheets/sync-engine';

describe('Phase 5 Google Sheets writeback & failure recovery', () => {
  let repo: InMemoryRepository;
  let sheets: InMemorySheetsGateway;
  let accountId: string;

  beforeEach(async () => {
    repo = new InMemoryRepository();
    sheets = new InMemorySheetsGateway();

    const project = await repo.createProject({
      project_name: 'Course Subscription',
      project_code: 'COURSE_2026',
      description: null,
      is_active: true,
    });
    const account = await repo.createReceivingAccount({
      provider: PaymentProvider.BKASH,
      account_alias: 'Course bKash',
      account_identifier_masked: '****4321',
      currency: 'BDT',
      project_id: project.id,
      is_active: true,
    });
    accountId = account.id;

    // Seed original Google Form Responses row with reordered headers
    sheets.tabs.set(SHEET_TABS.FORM_RESPONSES, [
      ['Full Name', 'Submitted Amount', 'Transaction ID (TRX ID)', 'Submission ID'],
      ['Farhan Ahmed', '500.00', 'TRX555', 'SUB-SHEET-01'],
    ]);
  });

  it('updates verification columns dynamically by header without overwriting original Form columns', async () => {
    await ingestSubmission(
      repo,
      {
        submissionId: 'SUB-SHEET-01',
        projectCode: 'COURSE_2026',
        name: 'Farhan Ahmed',
        senderNumber: '01711112222',
        provider: 'bKash',
        submittedTrxId: 'TRX555',
        submittedAmount: '500.00',
        formResponseRaw: { 'Full Name': 'Farhan Ahmed' },
      },
      sheets
    );

    await ingestIncomingTransaction(
      repo,
      {
        eventId: 'EVT-SHEET-01',
        provider: 'BKASH',
        trxId: 'TRX555',
        senderNumber: '01711112222',
        receivedAmount: '500.00',
        receivingAccountId: accountId,
        parsingConfidence: 0.99,
      },
      { actorType: 'ANDROID_DEVICE', actorId: 'DEV-1' },
      sheets
    );

    const formRows = sheets.tabs.get(SHEET_TABS.FORM_RESPONSES)!;
    const headers = formRows[0]!;
    const row = formRows[1]!;

    // Original columns untouched
    expect(row[0]).toBe('Farhan Ahmed');
    expect(row[1]).toBe('500.00');
    expect(row[2]).toBe('TRX555');

    // System-managed columns updated dynamically
    expect(row[headers.indexOf('Verification Status')]).toBe(VerificationStatus.VERIFIED);
    expect(row[headers.indexOf('Verified Amount')]).toBe('500.00');
    expect(row[headers.indexOf('Actual Transaction ID')]).toBe('TRX555');
    expect(row[headers.indexOf('Last Sync Status')]).toBe(SyncStatus.SYNCED);

    // Reconciliation check shows zero drift
    const diff = await inspectSheetReconciliation(repo, sheets);
    expect(diff.mismatches).toHaveLength(0);
    expect(sheets.tabs.get(SHEET_TABS.INCOMING_TRANSACTIONS)?.length).toBe(2);
    expect((sheets.tabs.get(SHEET_TABS.VERIFICATION_RECORDS)?.length ?? 0) >= 2).toBe(true);
    expect((sheets.tabs.get(SHEET_TABS.SUMMARY)?.length ?? 0) >= 12).toBe(true);
  });

  it('preserves verified DB state when Google Sheets API fails and recovers cleanly on retry without duplicates', async () => {
    await ingestSubmission(
      repo,
      {
        submissionId: 'SUB-SHEET-01',
        projectCode: 'COURSE_2026',
        name: 'Farhan Ahmed',
        senderNumber: '01711112222',
        provider: 'bKash',
        submittedTrxId: 'TRX555',
        submittedAmount: '500.00',
        formResponseRaw: {},
      },
      sheets
    );

    // Simulate Google Sheets API outage when incoming payment arrives
    sheets.simulateFailureMessage = '503 Google Sheets Unavailable';

    const inc = await ingestIncomingTransaction(
      repo,
      {
        eventId: 'EVT-FAIL-1',
        provider: 'BKASH',
        trxId: 'TRX555',
        senderNumber: '01711112222',
        receivedAmount: '500.00',
        receivingAccountId: accountId,
        parsingConfidence: 0.99,
      },
      { actorType: 'ANDROID_DEVICE', actorId: 'DEV-1' },
      sheets
    );

    // Authoritative DB MUST remain VERIFIED despite Sheets outage
    const subInDb = await repo.getSubmissionBySubmissionId('SUB-SHEET-01');
    expect(subInDb?.verification_status).toBe(VerificationStatus.VERIFIED);
    expect(subInDb?.synchronization_status).toBe(SyncStatus.FAILED);
    expect(inc.transaction.match_status).toBe(VerificationStatus.VERIFIED);

    const failedJobs = await repo.listSyncJobs(SyncStatus.FAILED);
    expect(failedJobs.length).toBeGreaterThanOrEqual(1);

    // Restore Google Sheets API and retry
    sheets.simulateFailureMessage = null;
    const retryRes = await retryPendingSyncJobs(repo, sheets);
    expect(retryRes.failed).toBe(0);
    expect(retryRes.succeeded).toBeGreaterThanOrEqual(1);

    const refreshedSub = await repo.getSubmissionBySubmissionId('SUB-SHEET-01');
    expect(refreshedSub?.synchronization_status).toBe(SyncStatus.SYNCED);

    // Ensure no duplicate rows were created during retry
    const formRows = sheets.tabs.get(SHEET_TABS.FORM_RESPONSES)!;
    expect(formRows.length).toBe(2);
    const incomingRows = sheets.tabs.get(SHEET_TABS.INCOMING_TRANSACTIONS)!;
    expect(incomingRows.length).toBe(2);
  });
});
