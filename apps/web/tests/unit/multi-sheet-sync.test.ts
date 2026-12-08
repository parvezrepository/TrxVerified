import { beforeEach, describe, expect, it } from 'vitest';
import {
  OrderPaymentStatus,
  PaymentProvider,
  SyncStatus,
  VerificationStatus,
} from '@trxverified/shared';
import { InMemoryRepository } from '@/lib/db';
import { ingestIncomingTransaction } from '@/lib/services/incoming-service';
import { ingestSubmission } from '@/lib/services/submission-service';
import { MultiMemorySheetsGatewayRegistry } from '@/lib/sheets/gateway';
import {
  inspectSheetReconciliation,
  retryPendingSyncJobs,
  SHEET_TABS,
} from '@/lib/sheets/sync-engine';

describe('Multi-Form & Multi-Spreadsheet Dynamic Google Sheets Sync', () => {
  let repo: InMemoryRepository;
  let registry: MultiMemorySheetsGatewayRegistry;
  let accountId: string;

  beforeEach(async () => {
    repo = new InMemoryRepository();
    registry = new MultiMemorySheetsGatewayRegistry('CENTRAL_SHEET');

    await repo.createProject({
      project_name: 'University Fest 2026',
      project_code: 'FEST_26',
      description: null,
      is_active: true,
    });
    await repo.createProject({
      project_name: 'T-Shirt Batch 2026',
      project_code: 'TSHIRT_26',
      description: null,
      is_active: true,
    });

    const acc = await repo.createReceivingAccount({
      provider: PaymentProvider.BKASH,
      account_alias: 'Org bKash',
      account_identifier_masked: '****5678',
      currency: 'BDT',
      project_id: null,
      is_active: true,
    });
    accountId = acc.id;

    // Seed two separate Spreadsheets with custom Form tab names
    const sheetA = registry.getOrCreate('SPREADSHEET_A');
    sheetA.tabs.set('Form Responses 1', [
      ['Full Name', 'Submitted Amount', 'Transaction ID (TRX ID)', 'Submission ID'],
      ['Nadia Islam', '500.00', 'TRXA111', 'SUB-A-01'],
    ]);

    const sheetB = registry.getOrCreate('SPREADSHEET_B');
    sheetB.tabs.set('T-Shirt Orders', [
      ['Full Name', 'Submitted Amount', 'Transaction ID (TRX ID)', 'Submission ID'],
      ['Karim Uddin', '350.00', 'TRXB222', 'SUB-B-01'],
    ]);
  });

  it('routes submissions to each originating Spreadsheet & Tab with isolated Summary totals', async () => {
    await ingestSubmission(
      repo,
      {
        submissionId: 'SUB-A-01',
        projectCode: 'FEST_26',
        name: 'Nadia Islam',
        senderNumber: '01711111111',
        provider: 'bKash',
        submittedTrxId: 'TRXA111',
        submittedAmount: '500.00',
        googleSheetId: 'SPREADSHEET_A',
        googleSheetTab: 'Form Responses 1',
        formResponseRaw: { 'Full Name': 'Nadia Islam' },
      },
      registry.resolve
    );

    await ingestSubmission(
      repo,
      {
        submissionId: 'SUB-B-01',
        projectCode: 'TSHIRT_26',
        name: 'Karim Uddin',
        senderNumber: '01722222222',
        provider: 'bKash',
        submittedTrxId: 'TRXB222',
        submittedAmount: '350.00',
        googleSheetId: 'SPREADSHEET_B',
        googleSheetTab: 'T-Shirt Orders',
        formResponseRaw: { 'Full Name': 'Karim Uddin' },
      },
      registry.resolve
    );

    // Matching payments arrive
    await ingestIncomingTransaction(
      repo,
      {
        eventId: 'EVT-A-01',
        provider: 'BKASH',
        trxId: 'TRXA111',
        senderNumber: '01711111111',
        receivedAmount: '500.00',
        receivingAccountId: accountId,
        parsingConfidence: 0.99,
      },
      { actorType: 'ANDROID_DEVICE', actorId: 'DEV-1' },
      registry.resolve
    );

    await ingestIncomingTransaction(
      repo,
      {
        eventId: 'EVT-B-01',
        provider: 'BKASH',
        trxId: 'TRXB222',
        senderNumber: '01722222222',
        receivedAmount: '350.00',
        receivingAccountId: accountId,
        parsingConfidence: 0.99,
      },
      { actorType: 'ANDROID_DEVICE', actorId: 'DEV-1' },
      registry.resolve
    );

    const sheetA = registry.getOrCreate('SPREADSHEET_A');
    const rowsA = sheetA.tabs.get('Form Responses 1')!;
    const headersA = rowsA[0]!;
    expect(rowsA[1]![0]).toBe('Nadia Islam');
    expect(rowsA[1]![headersA.indexOf('Verification Status')]).toBe(VerificationStatus.VERIFIED);
    expect(rowsA[1]![headersA.indexOf('Last Sync Status')]).toBe(SyncStatus.SYNCED);

    const sheetB = registry.getOrCreate('SPREADSHEET_B');
    const rowsB = sheetB.tabs.get('T-Shirt Orders')!;
    const headersB = rowsB[0]!;
    expect(rowsB[1]![0]).toBe('Karim Uddin');
    expect(rowsB[1]![headersB.indexOf('Verification Status')]).toBe(VerificationStatus.VERIFIED);
    expect(rowsB[1]![headersB.indexOf('Verified Amount')]).toBe('350.00');

    // Summary on SPREADSHEET_B must reflect only SPREADSHEET_B's 1 submission
    const summaryB = sheetB.tabs.get(SHEET_TABS.SUMMARY)!;
    const totalSubsRowB = summaryB.find((r) => r[0] === 'Total Submissions');
    expect(totalSubsRowB?.[1]).toBe('1');

    // Multi-sheet reconciliation passes with zero drift
    const recon = await inspectSheetReconciliation(repo, registry.resolve);
    expect(recon.totalSubmissions).toBe(2);
    expect(recon.sheetRowsChecked).toBe(2);
    expect(recon.mismatches).toHaveLength(0);
  });

  it('isolates outage on one Spreadsheet and retries without cross-sheet corruption or duplicates', async () => {
    const festOrder = await repo.createOrder({
      order_reference: 'ORD-FEST-1',
      project_id: (await repo.getProjectByCode('FEST_26'))!.id,
      customer_name: 'Nadia Islam',
      customer_email: null,
      customer_phone: null,
      customer_identifier: null,
      total_amount: 50000,
      verified_amount: 0,
      due_amount: 50000,
      payment_status: OrderPaymentStatus.UNPAID,
    });

    const sheetB = registry.getOrCreate('SPREADSHEET_B');
    sheetB.simulateFailureMessage = '503 Sheet B unavailable';

    await ingestSubmission(
      repo,
      {
        submissionId: 'SUB-A-01',
        projectCode: 'FEST_26',
        orderReference: festOrder.order_reference,
        name: 'Nadia Islam',
        senderNumber: '01711111111',
        provider: 'bKash',
        submittedTrxId: 'TRXA111',
        submittedAmount: '500.00',
        googleSheetId: 'SPREADSHEET_A',
        googleSheetTab: 'Form Responses 1',
        formResponseRaw: {},
      },
      registry.resolve
    );

    await ingestSubmission(
      repo,
      {
        submissionId: 'SUB-B-01',
        projectCode: 'TSHIRT_26',
        name: 'Karim Uddin',
        senderNumber: '01722222222',
        provider: 'bKash',
        submittedTrxId: 'TRXB222',
        submittedAmount: '350.00',
        googleSheetId: 'SPREADSHEET_B',
        googleSheetTab: 'T-Shirt Orders',
        formResponseRaw: {},
      },
      registry.resolve
    );

    // Sheet A succeeds while Sheet B fails
    const subA = await repo.getSubmissionBySubmissionId('SUB-A-01');
    const subB = await repo.getSubmissionBySubmissionId('SUB-B-01');
    expect(subA?.synchronization_status).toBe(SyncStatus.SYNCED);
    expect(subB?.synchronization_status).toBe(SyncStatus.FAILED);

    // Reconciliation catches Sheet B mismatch cleanly
    sheetB.simulateFailureMessage = null;
    const reconBefore = await inspectSheetReconciliation(repo, registry.resolve);
    expect(reconBefore.mismatches.some((m) => m.submissionId === 'SUB-B-01')).toBe(true);

    const retry = await retryPendingSyncJobs(repo, registry.resolve);
    expect(retry.failed).toBe(0);

    const reconAfter = await inspectSheetReconciliation(repo, registry.resolve);
    expect(reconAfter.mismatches).toHaveLength(0);
    expect(sheetB.tabs.get('T-Shirt Orders')?.length).toBe(2);
  });
});
