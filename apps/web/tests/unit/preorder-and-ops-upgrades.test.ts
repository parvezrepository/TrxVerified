import { beforeEach, describe, expect, it } from 'vitest';
import {
  OrderPaymentStatus,
  PaymentProvider,
  SyncStatus,
  VerificationStatus,
} from '@trxverified/shared';
import { generateDeviceToken, hashDeviceToken, verifyDeviceTokenHash } from '@/lib/auth/device';
import { InMemoryRepository } from '@/lib/db';
import { computeOrderPaymentTotals, recalculateOrderTotals } from '@/lib/matching/order-totals';
import { getDashboardSummary } from '@/lib/services/dashboard-service';
import { ingestIncomingTransaction } from '@/lib/services/incoming-service';
import { ingestSubmission } from '@/lib/services/submission-service';
import { executeSyncJob } from '@/lib/sheets/sync-engine';
import type { CellUpdate, SheetsGateway } from '@/lib/sheets/gateway';

class MemorySheetsGateway implements SheetsGateway {
  public tabs = new Map<string, string[][]>();

  async readRows(tabName: string): Promise<string[][]> {
    return (this.tabs.get(tabName) ?? []).map((r) => [...r]);
  }

  async ensureHeaders(tabName: string, requiredHeaders: string[]): Promise<Map<string, number>> {
    const rows = this.tabs.get(tabName) ?? [];
    if (rows.length === 0) rows.push([]);
    const headerRow = rows[0]!;
    const map = new Map<string, number>();
    let maxCol = 0;
    headerRow.forEach((h, i) => {
      if (h) {
        map.set(h, i + 1);
        maxCol = i + 1;
      }
    });
    for (const h of requiredHeaders) {
      if (!map.has(h)) {
        maxCol += 1;
        headerRow[maxCol - 1] = h;
        map.set(h, maxCol);
      }
    }
    this.tabs.set(tabName, rows);
    return map;
  }

  async batchUpdateCells(tabName: string, updates: CellUpdate[]): Promise<void> {
    const rows = this.tabs.get(tabName) ?? [];
    for (const u of updates) {
      while (rows.length < u.rowNumber) rows.push([]);
      const row = rows[u.rowNumber - 1]!;
      while (row.length < u.colNumber) row.push('');
      row[u.colNumber - 1] = String(u.value);
    }
    this.tabs.set(tabName, rows);
  }

  async appendRows(tabName: string, newRows: Array<Array<string | number>>): Promise<void> {
    const rows = this.tabs.get(tabName) ?? [];
    for (const r of newRows) rows.push(r.map((c) => String(c)));
    this.tabs.set(tabName, rows);
  }
}

describe('Pre-order & Operations Upgrades (Features 1–6)', () => {
  let repo: InMemoryRepository;

  beforeEach(() => {
    repo = new InMemoryRepository();
  });

  it('1. Quantity x Fixed Amount verifies multi-item pre-orders and blocks underpayment', async () => {
    const proj = await repo.createProject({
      project_name: 'T-Shirt Pre-Order',
      project_code: 'TSHIRT_QTY',
      description: '500 BDT per shirt',
      fixed_amount: 50000,
      is_active: true,
    });

    const acc = await repo.createReceivingAccount({
      provider: PaymentProvider.BKASH,
      account_alias: 'T-Shirt bKash',
      account_identifier_masked: '****5678',
      currency: 'BDT',
      project_id: proj.id,
      is_active: true,
    });

    // 2 shirts -> 1000.00 BDT
    await ingestIncomingTransaction(
      repo,
      {
        eventId: 'EVT-QTY-OK',
        provider: 'BKASH',
        trxId: 'TRX_QTY_2',
        senderNumber: '01711000111',
        receivedAmount: '1000.00',
        receivingAccountId: acc.id,
        parsingConfidence: 0.99,
      },
      { actorType: 'ANDROID_DEVICE', actorId: 'DEV-1' }
    );

    const ok = await ingestSubmission(repo, {
      submissionId: 'SUB-QTY-OK',
      projectCode: 'TSHIRT_QTY',
      name: 'Nabil',
      senderNumber: '01711000111',
      provider: 'bKash',
      submittedTrxId: 'TRX_QTY_2',
      submittedAmount: '0', // omitted in form -> defaults to 2 * 500.00
      quantity: 2,
      formResponseRaw: {},
    });
    expect(ok.submission.submitted_amount).toBe(100000);
    expect(ok.submission.quantity).toBe(2);
    expect(ok.submission.verification_status).toBe(VerificationStatus.VERIFIED);

    // 2 shirts claimed, only 500.00 BDT received -> NEEDS_REVIEW
    await ingestIncomingTransaction(
      repo,
      {
        eventId: 'EVT-QTY-SHORT',
        provider: 'BKASH',
        trxId: 'TRX_QTY_SHORT',
        senderNumber: '01711000222',
        receivedAmount: '500.00',
        receivingAccountId: acc.id,
        parsingConfidence: 0.99,
      },
      { actorType: 'ANDROID_DEVICE', actorId: 'DEV-1' }
    );

    const short = await ingestSubmission(repo, {
      submissionId: 'SUB-QTY-SHORT',
      projectCode: 'TSHIRT_QTY',
      name: 'Rony',
      senderNumber: '01711000222',
      provider: 'bKash',
      submittedTrxId: 'TRX_QTY_SHORT',
      submittedAmount: '1000.00',
      quantity: 2,
      formResponseRaw: {},
    });
    expect(short.submission.verification_status).toBe(VerificationStatus.NEEDS_REVIEW);
  });

  it('2. Order Edit, Cancel (excluded from dashboard totals), and Delete guard work safely', async () => {
    const proj = await repo.createProject({
      project_name: 'Orders Test',
      project_code: 'ORD_PROJ',
      description: null,
      is_active: true,
    });

    const ord1 = await repo.createOrder({
      order_reference: 'ORD-EDIT-1',
      project_id: proj.id,
      customer_name: 'Old Name',
      customer_email: null,
      customer_phone: null,
      customer_identifier: null,
      total_amount: 50000,
      verified_amount: 0,
      due_amount: 50000,
      payment_status: OrderPaymentStatus.UNPAID,
    });

    // Edit total amount
    const next = computeOrderPaymentTotals(80000, ord1.verified_amount);
    const updated = await repo.updateOrder(ord1.id, {
      customer_name: 'New Name',
      total_amount: 80000,
      due_amount: next.dueAmount,
      payment_status: next.paymentStatus,
    });
    expect(updated?.customer_name).toBe('New Name');
    expect(updated?.due_amount).toBe(80000);

    // Cancel order -> excluded from expected/due summary and preserved across recalculation
    await repo.updateOrder(ord1.id, {
      due_amount: 0,
      payment_status: OrderPaymentStatus.CANCELLED,
    });
    const recalc = await recalculateOrderTotals(repo, ord1.id);
    expect(recalc?.payment_status).toBe(OrderPaymentStatus.CANCELLED);

    const summary = await getDashboardSummary(repo, proj.id);
    expect(summary.financial.totalExpectedMinor).toBe(0);
    expect(summary.financial.totalDueMinor).toBe(0);

    // Linked submission blocks deletion; unlinked order deletes cleanly
    await ingestSubmission(repo, {
      submissionId: 'SUB-ORD-LINK',
      projectCode: 'ORD_PROJ',
      orderReference: 'ORD-EDIT-1',
      name: 'New Name',
      provider: 'BKASH',
      submittedTrxId: 'TRXLINK1',
      submittedAmount: '800.00',
      formResponseRaw: {},
    });
    expect(await repo.deleteOrder(ord1.id)).toBe('HAS_SUBMISSIONS');

    const ordUnused = await repo.createOrder({
      order_reference: 'ORD-UNUSED',
      project_id: proj.id,
      customer_name: 'Unused',
      customer_email: null,
      customer_phone: null,
      customer_identifier: null,
      total_amount: 10000,
      verified_amount: 0,
      due_amount: 10000,
      payment_status: OrderPaymentStatus.UNPAID,
    });
    expect(await repo.deleteOrder(ordUnused.id)).toBe('DELETED');
  });

  it('3. Strict project receiving account matching rejects cross-project incoming transactions', async () => {
    const projA = await repo.createProject({
      project_name: 'Project A',
      project_code: 'PROJ_A',
      description: null,
      strict_receiver_match: true,
      is_active: true,
    });
    const projB = await repo.createProject({
      project_name: 'Project B',
      project_code: 'PROJ_B',
      description: null,
      is_active: true,
    });

    const accB = await repo.createReceivingAccount({
      provider: PaymentProvider.BKASH,
      account_alias: 'B bKash',
      account_identifier_masked: '****2222',
      currency: 'BDT',
      project_id: projB.id,
      is_active: true,
    });

    await ingestIncomingTransaction(
      repo,
      {
        eventId: 'EVT-CROSS',
        provider: 'BKASH',
        trxId: 'TRXCROSS1',
        senderNumber: '01755000111',
        receivedAmount: '500.00',
        receivingAccountId: accB.id,
        parsingConfidence: 0.99,
      },
      { actorType: 'ANDROID_DEVICE', actorId: 'DEV-B' }
    );

    const sub = await ingestSubmission(repo, {
      submissionId: 'SUB-CROSS-1',
      projectCode: projA.project_code,
      name: 'Cross Payer',
      senderNumber: '01755000111',
      provider: 'BKASH',
      submittedTrxId: 'TRXCROSS1',
      submittedAmount: '500.00',
      formResponseRaw: {},
    });

    expect(sub.submission.verification_status).toBe(VerificationStatus.NEEDS_REVIEW);
    expect(sub.matchEvaluation?.verificationRecord.receiver_match).toBe(false);
  });

  it('4. Public /pay submission populates full Google Sheet columns & Device token rotation invalidates old token', async () => {
    await repo.createProject({
      project_name: 'Public Sheet Merch',
      project_code: 'MERCH_PUB',
      description: null,
      fixed_amount: 45000,
      google_sheet_id: 'sheet-merch-1',
      google_sheet_tab: 'Form Responses',
      is_active: true,
    });

    const sheets = new MemorySheetsGateway();
    const res = await ingestSubmission(
      repo,
      {
        submissionId: 'SUB-PUB-01',
        projectCode: 'MERCH_PUB',
        name: 'Tasnim',
        customerPhone: '01811223344',
        senderNumber: '01811223344',
        provider: 'NAGAD',
        submittedTrxId: 'NGDPUB01',
        submittedAmount: '900.00',
        quantity: 2,
        googleSheetId: 'sheet-merch-1',
        googleSheetTab: 'Form Responses',
        formResponseRaw: { source: 'PUBLIC_PREORDER_FORM', quantity: 2, notes: 'Size L' },
      },
      sheets
    );

    const job = await executeSyncJob(repo, sheets, {
      sourceType: 'SUBMISSION',
      sourceId: res.submission.id,
      operation: 'SYNC_SUBMISSION',
    });
    expect(job.sync_status).toBe(SyncStatus.SYNCED);

    const rows = await sheets.readRows('Form Responses');
    const headers = rows[0]!;
    const dataRow = rows[1]!;
    expect(dataRow[headers.indexOf('Full Name')]).toBe('Tasnim');
    expect(dataRow[headers.indexOf('Quantity')]).toBe('2');
    expect(dataRow[headers.indexOf('Notes')]).toBe('Size L');
    expect(dataRow[headers.indexOf('Submitted Amount')]).toBe('900.00');

    // Token rotation
    const oldToken = generateDeviceToken();
    const oldHash = hashDeviceToken(oldToken);
    const dev = await repo.createDevice({
      device_id: 'DEV-ROT-1',
      device_name: 'Samsung',
      token_hash: oldHash,
      receiving_account_id: null,
      is_active: true,
    });

    const newToken = generateDeviceToken();
    const newHash = hashDeviceToken(newToken);
    await repo.rotateDeviceToken(dev.id, newHash);

    const stored = await repo.findDeviceByDeviceId('DEV-ROT-1');
    expect(stored).not.toBeNull();
    expect(verifyDeviceTokenHash(oldToken, stored!.token_hash)).toBe(false);
    expect(verifyDeviceTokenHash(newToken, stored!.token_hash)).toBe(true);
  });

  it('5. Sheet sync reuses originating row_N when Submission ID is not yet flushed, preventing duplicate rows', async () => {
    await repo.createProject({
      project_name: 'Form Race Test',
      project_code: 'RACE_TEST',
      description: null,
      is_active: true,
    });

    const sheets = new MemorySheetsGateway();
    // Simulate a Google Form row already at row 2 with blank Submission ID (unflushed Apps Script write)
    await sheets.appendRows('Form responses 4', [
      ['Timestamp', 'Full Name', 'Transaction ID (TRX ID)', 'Submission ID', 'Verification Status'],
      ['09/12/2026 16:45:54', 'Hasan', 'QWERTYUIO', '', ''],
    ]);

    const res = await ingestSubmission(
      repo,
      {
        submissionId: 'SUB-RACE-001',
        projectCode: 'RACE_TEST',
        name: 'Hasan',
        provider: 'BKASH',
        submittedTrxId: 'QWERTYUIO',
        submittedAmount: '500.00',
        googleSheetTab: 'Form responses 4',
        googleSheetRowReference: 'row_2',
        formResponseRaw: {},
      },
      sheets
    );

    expect(res.submission.verification_status).toBe(VerificationStatus.PENDING);
    const rows = await sheets.readRows('Form responses 4');
    expect(rows.length).toBe(2); // Header + Row 2 only (no duplicate Row 3)
    const headers = rows[0]!;
    expect(rows[1]![headers.indexOf('Submission ID')]).toBe('SUB-RACE-001');
    expect(rows[1]![headers.indexOf('Verification Status')]).toBe(VerificationStatus.PENDING);
  });

  it('6. Standalone VERIFIED submissions count in dashboard financial totals and resetLedgerData clears transactions while preserving projects/devices', async () => {
    const proj = await repo.createProject({
      project_name: 'Reset Test Project',
      project_code: 'RESET_PROJ',
      description: null,
      fixed_amount: 1000, // 10.00 BDT
      is_active: true,
    });
    const dev = await repo.createDevice({
      device_id: 'DEV-RESET-1',
      device_name: 'Pixel',
      token_hash: 'hash-keep',
      receiving_account_id: null,
      is_active: true,
    });

    await ingestIncomingTransaction(
      repo,
      {
        eventId: 'EVT-STANDALONE-1',
        provider: 'BKASH',
        trxId: 'TRXSTAND1',
        senderNumber: '01700001111',
        receivedAmount: '10.00',
        parsingConfidence: 0.99,
      },
      { actorType: 'ANDROID_DEVICE', actorId: dev.device_id }
    );
    await ingestSubmission(repo, {
      submissionId: 'SUB-STANDALONE-1',
      projectCode: proj.project_code,
      name: 'Standalone Payer',
      senderNumber: '01700001111',
      provider: 'BKASH',
      submittedTrxId: 'TRXSTAND1',
      submittedAmount: '10.00',
      formResponseRaw: {},
    });

    const summaryBefore = await getDashboardSummary(repo);
    expect(summaryBefore.overview.verifiedTransactions).toBe(1);
    expect(summaryBefore.financial.totalVerifiedMinor).toBe(1000);
    expect(summaryBefore.financial.totalExpectedMinor).toBe(1000);

    const resetStats = await repo.resetLedgerData();
    expect(resetStats.submissionsDeleted).toBe(1);
    expect(resetStats.incomingDeleted).toBe(1);

    const summaryAfter = await getDashboardSummary(repo);
    expect(summaryAfter.overview.totalSubmissions).toBe(0);
    expect(summaryAfter.overview.totalIncomingTransactions).toBe(0);
    expect(summaryAfter.financial.totalVerifiedMinor).toBe(0);

    // Projects & devices are preserved
    expect(await repo.getProjectByCode('RESET_PROJ')).not.toBeNull();
    expect(await repo.findDeviceByDeviceId('DEV-RESET-1')).not.toBeNull();
  });
});
