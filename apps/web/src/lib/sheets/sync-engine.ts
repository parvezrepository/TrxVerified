import {
  formatMinorUnits,
  OrderPaymentStatus,
  SyncStatus,
  VerificationStatus,
  type SyncJob,
} from '@trxverified/shared';
import type { DataRepository } from '@/lib/db';
import { fetchAllIncomingTransactions, fetchAllSubmissions } from '@/lib/db/pagination';
import { hasGoogleSheetsConfig } from '@/lib/env';
import {
  GoogleSheetsGateway,
  type CellUpdate,
  type SheetsGateway,
  type SheetsGatewayResolver,
} from './gateway';

export const SHEET_TABS = {
  FORM_RESPONSES: 'Form Responses',
  INCOMING_TRANSACTIONS: 'Incoming Transactions',
  VERIFICATION_RECORDS: 'Verification Records',
  SUMMARY: 'Summary',
} as const;

export const FORM_SYSTEM_COLUMNS = [
  'Submission ID',
  'Verification Status',
  'Verified Amount',
  'Actual Sender Number',
  'Actual Transaction ID',
  'Actual Receiving Account',
  'Verification Method',
  'Verification Reason',
  'Verified At',
  'Payment Status',
  'Due Amount',
  'Last Sync Status',
];

export const INCOMING_COLUMNS = [
  'Event ID',
  'Provider',
  'TRX ID',
  'Sender Number',
  'Received Amount',
  'Receiving Account',
  'Transaction Timestamp',
  'Source Type',
  'Match Status',
  'Processing Status',
];

export const VERIFICATION_COLUMNS = [
  'Verification ID',
  'Submission ID',
  'Incoming Transaction ID',
  'Submitted TRX ID',
  'Actual TRX ID',
  'Submitted Amount',
  'Verified Amount',
  'Match Result',
  'Verification Status',
  'Verification Reason',
  'Verified At',
];

export type SheetsTarget = SheetsGateway | SheetsGatewayResolver | null;

const gatewayCache = new Map<string, GoogleSheetsGateway>();

/** Builds a production GoogleSheetsGateway for the default env spreadsheet, or null. */
export function createConfiguredSheetsGateway(): SheetsGateway | null {
  if (!hasGoogleSheetsConfig() || !process.env.GOOGLE_SHEETS_SPREADSHEET_ID) return null;
  return createConfiguredSheetsResolver()?.(process.env.GOOGLE_SHEETS_SPREADSHEET_ID) ?? null;
}

/**
 * Builds a dynamic per-spreadsheet GoogleSheetsGateway resolver using the shared
 * Service Account credentials. Falls back to GOOGLE_SHEETS_SPREADSHEET_ID when omitted.
 */
export function createConfiguredSheetsResolver(): SheetsGatewayResolver | null {
  if (!hasGoogleSheetsConfig()) return null;
  const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL!;
  const privateKey = process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY!;
  const defaultSheetId = process.env.GOOGLE_SHEETS_SPREADSHEET_ID?.trim() || '';

  return (spreadsheetId?: string | null) => {
    const targetId = spreadsheetId?.trim() || defaultSheetId;
    if (!targetId) return null;

    const cacheKey = `${email}:${targetId}`;
    let gw = gatewayCache.get(cacheKey);
    if (!gw) {
      gw = new GoogleSheetsGateway(targetId, email, privateKey);
      gatewayCache.set(cacheKey, gw);
    }
    return gw;
  };
}

function resolveGateway(target: SheetsTarget, spreadsheetId?: string | null): SheetsGateway | null {
  if (!target) return null;
  if (typeof target === 'function') {
    return target(spreadsheetId);
  }
  return target;
}

function findRowByKey(rows: string[][], colNumber1Based: number, key: string): number | null {
  const idx = colNumber1Based - 1;
  for (let r = 1; r < rows.length; r++) {
    if ((rows[r]?.[idx] ?? '').trim() === key) {
      return r + 1;
    }
  }
  return null;
}

/**
 * Updates only system-managed verification columns on the submission's originating tab
 * (or `Form Responses` by default), matched by `Submission ID`.
 * Never overwrites original Google Form user-submitted fields.
 */
export async function syncSubmissionRowToSheet(
  repo: DataRepository,
  gateway: SheetsGateway,
  submissionUuid: string
): Promise<void> {
  const sub = await repo.getSubmissionById(submissionUuid);
  if (!sub) return;

  const targetTab = sub.google_sheet_tab?.trim() || SHEET_TABS.FORM_RESPONSES;
  const isPublicWebForm =
    sub.form_response_raw &&
    typeof sub.form_response_raw === 'object' &&
    (sub.form_response_raw as Record<string, unknown>).source === 'PUBLIC_PREORDER_FORM';
  const requiredHeaders = isPublicWebForm
    ? [
        'Timestamp',
        'Full Name',
        'Phone Number',
        'Payment Method',
        'Sender Number',
        'Transaction ID (TRX ID)',
        'Submitted Amount',
        'Quantity',
        'Notes',
        ...FORM_SYSTEM_COLUMNS,
      ]
    : FORM_SYSTEM_COLUMNS;

  const headerMap = await gateway.ensureHeaders(targetTab, requiredHeaders);
  const rows = await gateway.readRows(targetTab);
  const subIdCol = headerMap.get('Submission ID')!;
  let rowNumber = findRowByKey(rows, subIdCol, sub.submission_id);

  // Fallback for Apps Script calls before SpreadsheetApp.flush() commits Submission ID:
  // reuse the originating row_N if its Submission ID cell is still blank instead of appending a ghost row.
  if (!rowNumber && sub.google_sheet_row_reference) {
    const match = /^row_(\d+)$/.exec(sub.google_sheet_row_reference.trim());
    if (match) {
      const refRow = Number(match[1]);
      if (refRow >= 2 && refRow <= rows.length) {
        const existingIdInRefRow = (rows[refRow - 1]?.[subIdCol - 1] ?? '').trim();
        if (existingIdInRefRow === '') {
          rowNumber = refRow;
        }
      }
    }
  }

  // If the row is missing (e.g., seeded API submission or /pay/[projectCode] submission), append row safely
  if (!rowNumber) {
    const newRow = new Array(Math.max(headerMap.size, ...headerMap.values())).fill('');
    newRow[subIdCol - 1] = sub.submission_id;

    if (isPublicWebForm) {
      const raw = sub.form_response_raw as Record<string, unknown>;
      const publicFields: Record<string, string> = {
        Timestamp: sub.submitted_at,
        'Full Name': sub.name,
        'Phone Number': sub.customer_phone ?? '',
        'Payment Method': sub.provider,
        'Sender Number': sub.sender_number ?? '',
        'Transaction ID (TRX ID)': sub.submitted_trx_id,
        'Submitted Amount': formatMinorUnits(sub.submitted_amount),
        Quantity: String(sub.quantity ?? 1),
        Notes: typeof raw.notes === 'string' ? raw.notes : '',
      };
      for (const [header, val] of Object.entries(publicFields)) {
        const col = headerMap.get(header);
        if (col) newRow[col - 1] = val;
      }
    }

    await gateway.appendRows(targetTab, [newRow]);
    const refreshed = await gateway.readRows(targetTab);
    rowNumber = findRowByKey(refreshed, subIdCol, sub.submission_id);
  }
  if (!rowNumber) return;

  const latestVerif = await repo.getLatestVerificationBySubmission(sub.id);
  const incoming = latestVerif?.incoming_transaction_id
    ? await repo.getIncomingById(latestVerif.incoming_transaction_id)
    : null;
  const account = incoming?.receiving_account_id
    ? await repo.findReceivingAccountById(incoming.receiving_account_id)
    : null;
  const order = sub.order_id ? await repo.getOrderById(sub.order_id) : null;

  const valuesByHeader: Record<string, string> = {
    'Submission ID': sub.submission_id,
    'Verification Status': sub.verification_status,
    'Verified Amount': formatMinorUnits(latestVerif?.verified_amount ?? 0),
    'Actual Sender Number': incoming?.sender_number ?? '',
    'Actual Transaction ID': incoming?.trx_id ?? '',
    'Actual Receiving Account': account?.account_identifier_masked ?? account?.account_alias ?? '',
    'Verification Method': latestVerif?.verification_method ?? 'PENDING',
    'Verification Reason': latestVerif?.verification_reason ?? '',
    'Verified At': latestVerif?.verified_at ?? '',
    'Payment Status': order?.payment_status ?? '',
    'Due Amount': order ? formatMinorUnits(order.due_amount) : '',
    'Last Sync Status': SyncStatus.SYNCED,
  };

  const updates: CellUpdate[] = [];
  for (const [header, value] of Object.entries(valuesByHeader)) {
    const colNumber = headerMap.get(header);
    if (colNumber) {
      updates.push({ rowNumber, colNumber, value });
    }
  }
  await gateway.batchUpdateCells(targetTab, updates);
}

/** Upserts an incoming transaction row on `Incoming Transactions` keyed by `Event ID`. */
export async function syncIncomingRowToSheet(
  repo: DataRepository,
  gateway: SheetsGateway,
  incomingUuid: string
): Promise<void> {
  const tx = await repo.getIncomingById(incomingUuid);
  if (!tx) return;

  const headerMap = await gateway.ensureHeaders(SHEET_TABS.INCOMING_TRANSACTIONS, INCOMING_COLUMNS);
  const rows = await gateway.readRows(SHEET_TABS.INCOMING_TRANSACTIONS);
  const eventCol = headerMap.get('Event ID')!;
  const existingRow = findRowByKey(rows, eventCol, tx.event_id);

  const account = tx.receiving_account_id
    ? await repo.findReceivingAccountById(tx.receiving_account_id)
    : null;

  const rowValues: Record<string, string> = {
    'Event ID': tx.event_id,
    Provider: tx.provider,
    'TRX ID': tx.trx_id ?? '',
    'Sender Number': tx.sender_number ?? '',
    'Received Amount': tx.received_amount !== null ? formatMinorUnits(tx.received_amount) : '',
    'Receiving Account': account?.account_identifier_masked ?? account?.account_alias ?? '',
    'Transaction Timestamp': tx.transaction_timestamp ?? '',
    'Source Type': tx.source_type,
    'Match Status': tx.match_status,
    'Processing Status': 'PROCESSED',
  };

  if (!existingRow) {
    const ordered = INCOMING_COLUMNS.map((h) => rowValues[h] ?? '');
    await gateway.appendRows(SHEET_TABS.INCOMING_TRANSACTIONS, [ordered]);
    return;
  }

  const updates: CellUpdate[] = [];
  for (const [header, value] of Object.entries(rowValues)) {
    const colNumber = headerMap.get(header);
    if (colNumber) updates.push({ rowNumber: existingRow, colNumber, value });
  }
  await gateway.batchUpdateCells(SHEET_TABS.INCOMING_TRANSACTIONS, updates);
}

/** Upserts a verification record row on `Verification Records` keyed by `Verification ID`. */
export async function syncVerificationRowToSheet(
  repo: DataRepository,
  gateway: SheetsGateway,
  verificationId: string
): Promise<void> {
  const vr = await repo.getVerificationRecordById(verificationId);
  if (!vr) return;

  const sub = await repo.getSubmissionById(vr.submission_id);
  const tx = vr.incoming_transaction_id ? await repo.getIncomingById(vr.incoming_transaction_id) : null;

  const headerMap = await gateway.ensureHeaders(SHEET_TABS.VERIFICATION_RECORDS, VERIFICATION_COLUMNS);
  const rows = await gateway.readRows(SHEET_TABS.VERIFICATION_RECORDS);
  const idCol = headerMap.get('Verification ID')!;
  const existingRow = findRowByKey(rows, idCol, vr.id);

  const matchResult = `TRX:${vr.trx_match} | AMT:${vr.amount_match} | SND:${vr.sender_match}`;
  const rowValues: Record<string, string> = {
    'Verification ID': vr.id,
    'Submission ID': sub?.submission_id ?? vr.submission_id,
    'Incoming Transaction ID': tx?.event_id ?? vr.incoming_transaction_id ?? '',
    'Submitted TRX ID': sub?.submitted_trx_id ?? '',
    'Actual TRX ID': tx?.trx_id ?? '',
    'Submitted Amount': sub ? formatMinorUnits(sub.submitted_amount) : '0.00',
    'Verified Amount': formatMinorUnits(vr.verified_amount),
    'Match Result': matchResult,
    'Verification Status': vr.match_status,
    'Verification Reason': vr.verification_reason,
    'Verified At': vr.verified_at ?? '',
  };

  if (!existingRow) {
    const ordered = VERIFICATION_COLUMNS.map((h) => rowValues[h] ?? '');
    await gateway.appendRows(SHEET_TABS.VERIFICATION_RECORDS, [ordered]);
    return;
  }

  const updates: CellUpdate[] = [];
  for (const [header, value] of Object.entries(rowValues)) {
    const colNumber = headerMap.get(header);
    if (colNumber) updates.push({ rowNumber: existingRow, colNumber, value });
  }
  await gateway.batchUpdateCells(SHEET_TABS.VERIFICATION_RECORDS, updates);
}

/**
 * Synchronizes the `Summary` tab from authoritative database aggregates.
 * When `scopeSpreadsheetId` belongs to a specific form's spreadsheet (different from the
 * default central sheet), metrics are scoped to submissions/orders linked to that spreadsheet.
 */
export async function syncSummaryTabToSheet(
  repo: DataRepository,
  gateway: SheetsGateway,
  scopeSpreadsheetId?: string | null
): Promise<void> {
  await gateway.ensureHeaders(SHEET_TABS.SUMMARY, ['Metric', 'Value', 'Last Updated']);
  const [allSubs, allIncoming, orders] = await Promise.all([
    fetchAllSubmissions(repo),
    fetchAllIncomingTransactions(repo),
    repo.listOrders(),
  ]);

  const defaultSheetId = process.env.GOOGLE_SHEETS_SPREADSHEET_ID?.trim() || '';
  const targetScope = scopeSpreadsheetId?.trim();
  const isPerSheetScope = Boolean(targetScope && targetScope !== defaultSheetId);

  const scopedSubs = isPerSheetScope
    ? allSubs.filter((s) => s.google_sheet_id?.trim() === targetScope)
    : allSubs;

  const scopedOrderIds = new Set(scopedSubs.map((s) => s.order_id).filter(Boolean));
  const scopedOrders = (isPerSheetScope
    ? orders.filter((o) => scopedOrderIds.has(o.id))
    : orders
  ).filter((o) => o.payment_status !== OrderPaymentStatus.CANCELLED);

  let scopedIncomingCount = allIncoming.length;
  let unmatchedIncomingCount = allIncoming.filter(
    (i) => i.match_status === VerificationStatus.UNMATCHED
  ).length;

  if (isPerSheetScope) {
    const scopedSubIds = new Set(scopedSubs.map((s) => s.id));
    const verifPage = await repo.listVerificationRecords({ limit: 1000 });
    const linkedIncomingIds = new Set(
      verifPage.items
        .filter((v) => scopedSubIds.has(v.submission_id) && v.incoming_transaction_id)
        .map((v) => v.incoming_transaction_id!)
    );
    scopedIncomingCount = linkedIncomingIds.size;
    unmatchedIncomingCount = 0;
  }

  const countSub = (st: VerificationStatus) =>
    scopedSubs.filter((s) => s.verification_status === st).length;

  const standaloneVerifiedSubs = scopedSubs.filter(
    (s) => !s.order_id && s.verification_status === VerificationStatus.VERIFIED
  );
  const standaloneVerifiedMinor = standaloneVerifiedSubs.reduce(
    (acc, s) => acc + s.submitted_amount,
    0
  );

  const totalExpectedMinor =
    scopedOrders.reduce((acc, o) => acc + o.total_amount, 0) + standaloneVerifiedMinor;
  const totalVerifiedMinor =
    scopedOrders.reduce((acc, o) => acc + o.verified_amount, 0) + standaloneVerifiedMinor;
  const totalDueMinor = scopedOrders.reduce((acc, o) => acc + o.due_amount, 0);

  const metrics: Array<[string, string | number]> = [
    ['Total Submissions', scopedSubs.length],
    ['Total Incoming Transactions', scopedIncomingCount],
    ['Verified Payments', countSub(VerificationStatus.VERIFIED)],
    ['Pending Payments', countSub(VerificationStatus.PENDING)],
    [
      'Partially Paid Orders',
      scopedOrders.filter((o) => o.payment_status === OrderPaymentStatus.PARTIALLY_PAID).length,
    ],
    ['Rejected Transactions', countSub(VerificationStatus.REJECTED)],
    ['Duplicate Transactions', countSub(VerificationStatus.DUPLICATE)],
    ['Unmatched Incoming Transactions', unmatchedIncomingCount],
    ['Total Expected Amount', formatMinorUnits(totalExpectedMinor)],
    ['Total Verified Amount', formatMinorUnits(totalVerifiedMinor)],
    ['Total Due Amount', formatMinorUnits(totalDueMinor)],
  ];

  const nowIso = new Date().toISOString();
  const updates: CellUpdate[] = [];
  metrics.forEach(([label, value], i) => {
    const rowNumber = i + 2;
    updates.push(
      { rowNumber, colNumber: 1, value: label },
      { rowNumber, colNumber: 2, value },
      { rowNumber, colNumber: 3, value: nowIso }
    );
  });

  await gateway.batchUpdateCells(SHEET_TABS.SUMMARY, updates);
}

/**
 * Executes a Google Sheets sync job safely. Failures never revert verified DB records;
 * instead the job is marked FAILED with an exponential-backoff retry timestamp.
 */
export async function executeSyncJob(
  repo: DataRepository,
  gatewayOrResolver: SheetsTarget,
  params: {
    sourceType: 'SUBMISSION' | 'INCOMING' | 'VERIFICATION' | 'SUMMARY';
    sourceId: string;
    operation: 'SYNC_SUBMISSION' | 'SYNC_INCOMING' | 'SYNC_VERIFICATION' | 'SYNC_SUMMARY';
    existingJobId?: string;
  }
): Promise<SyncJob> {
  let job = params.existingJobId ? await repo.getSyncJobById(params.existingJobId) : null;
  if (!job) {
    job = await repo.createSyncJob({
      source_type: params.sourceType,
      source_id: params.sourceId,
      destination: 'GOOGLE_SHEETS',
      operation: params.operation,
      sync_status: SyncStatus.PENDING_SYNC,
      retry_count: 0,
      last_error: null,
      next_retry_at: null,
    });
  }

  let targetSpreadsheetId: string | null = null;
  if (params.sourceType === 'SUBMISSION') {
    const sub = await repo.getSubmissionById(params.sourceId);
    targetSpreadsheetId = sub?.google_sheet_id ?? null;
  } else if (params.sourceType === 'VERIFICATION') {
    const vr = await repo.getVerificationRecordById(params.sourceId);
    if (vr) {
      const sub = await repo.getSubmissionById(vr.submission_id);
      targetSpreadsheetId = sub?.google_sheet_id ?? null;
    }
  }

  const gateway = resolveGateway(gatewayOrResolver, targetSpreadsheetId);
  if (!gateway) {
    const reason = !gatewayOrResolver
      ? 'Google Sheets credentials not configured'
      : 'No Google Spreadsheet ID configured for target or default env';
    const updated = await repo.updateSyncJob(job.id, {
      sync_status: SyncStatus.PENDING_SYNC,
      last_error: reason,
      next_retry_at: new Date(Date.now() + 60_000).toISOString(),
    });
    return updated ?? job;
  }

  await repo.updateSyncJob(job.id, { sync_status: SyncStatus.SYNCING });

  try {
    if (params.sourceType === 'SUBMISSION') {
      const latestVerif = await repo.getLatestVerificationBySubmission(params.sourceId);
      const syncTasks: Array<Promise<void>> = [
        syncSubmissionRowToSheet(repo, gateway, params.sourceId),
        syncSummaryTabToSheet(repo, gateway, targetSpreadsheetId),
      ];
      if (latestVerif) {
        syncTasks.push(syncVerificationRowToSheet(repo, gateway, latestVerif.id));
        if (latestVerif.incoming_transaction_id) {
          syncTasks.push(syncIncomingRowToSheet(repo, gateway, latestVerif.incoming_transaction_id));
        }
      }
      await Promise.all(syncTasks);
      await repo.updateSubmissionSyncStatus(params.sourceId, SyncStatus.SYNCED);
    } else if (params.sourceType === 'INCOMING') {
      await Promise.all([
        syncIncomingRowToSheet(repo, gateway, params.sourceId),
        syncSummaryTabToSheet(repo, gateway, targetSpreadsheetId),
      ]);
    } else if (params.sourceType === 'VERIFICATION') {
      await Promise.all([
        syncVerificationRowToSheet(repo, gateway, params.sourceId),
        syncSummaryTabToSheet(repo, gateway, targetSpreadsheetId),
      ]);
    } else {
      await syncSummaryTabToSheet(repo, gateway, targetSpreadsheetId);
    }

    const done = await repo.updateSyncJob(job.id, {
      sync_status: SyncStatus.SYNCED,
      last_error: null,
      next_retry_at: null,
    });
    return done ?? job;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Google Sheets sync error';
    const nextRetryCount = job.retry_count + 1;
    const backoffMs = Math.min(3600_000, 15_000 * 2 ** Math.min(nextRetryCount, 8));

    const failed = await repo.updateSyncJob(job.id, {
      sync_status: SyncStatus.FAILED,
      retry_count: nextRetryCount,
      last_error: message,
      next_retry_at: new Date(Date.now() + backoffMs).toISOString(),
    });

    if (params.sourceType === 'SUBMISSION') {
      await repo.updateSubmissionSyncStatus(params.sourceId, SyncStatus.FAILED);
    }
    return failed ?? job;
  }
}

/** Retries all FAILED or PENDING_SYNC jobs without creating duplicate sheet rows. */
export async function retryPendingSyncJobs(
  repo: DataRepository,
  gatewayOrResolver: SheetsTarget
): Promise<{ retried: number; succeeded: number; failed: number }> {
  const [failedJobs, pendingJobs] = await Promise.all([
    repo.listSyncJobs(SyncStatus.FAILED),
    repo.listSyncJobs(SyncStatus.PENDING_SYNC),
  ]);

  const queue = [...failedJobs, ...pendingJobs];
  let succeeded = 0;
  let failed = 0;

  for (const job of queue) {
    const res = await executeSyncJob(repo, gatewayOrResolver, {
      sourceType: job.source_type as 'SUBMISSION' | 'INCOMING' | 'VERIFICATION' | 'SUMMARY',
      sourceId: job.source_id,
      operation: job.operation as
        | 'SYNC_SUBMISSION'
        | 'SYNC_INCOMING'
        | 'SYNC_VERIFICATION'
        | 'SYNC_SUMMARY',
      existingJobId: job.id,
    });
    if (res.sync_status === SyncStatus.SYNCED) succeeded += 1;
    else failed += 1;
  }

  return { retried: queue.length, succeeded, failed };
}

export interface SheetReconciliationMismatch {
  submissionId: string;
  dbStatus: string;
  sheetStatus: string | null;
  spreadsheetId?: string | null;
  tabName?: string;
}

/**
 * Compares Supabase submission statuses against each connected Spreadsheet & Tab
 * (`google_sheet_id` + `google_sheet_tab`) to detect drift across one or many forms.
 */
export async function inspectSheetReconciliation(
  repo: DataRepository,
  gatewayOrResolver: SheetsTarget
): Promise<{
  totalSubmissions: number;
  sheetRowsChecked: number;
  mismatches: SheetReconciliationMismatch[];
}> {
  const allSubs = await fetchAllSubmissions(repo);
  if (!gatewayOrResolver) {
    return { totalSubmissions: allSubs.length, sheetRowsChecked: 0, mismatches: [] };
  }

  const defaultSheetId = process.env.GOOGLE_SHEETS_SPREADSHEET_ID?.trim() || null;
  const groups = new Map<
    string,
    { spreadsheetId: string | null; tabName: string; items: typeof allSubs }
  >();

  for (const s of allSubs) {
    const spreadsheetId = s.google_sheet_id?.trim() || defaultSheetId;
    const tabName = s.google_sheet_tab?.trim() || SHEET_TABS.FORM_RESPONSES;
    const key = `${spreadsheetId ?? 'DEFAULT'}::${tabName}`;
    let group = groups.get(key);
    if (!group) {
      group = { spreadsheetId, tabName, items: [] };
      groups.set(key, group);
    }
    group.items.push(s);
  }

  let sheetRowsChecked = 0;
  const mismatches: SheetReconciliationMismatch[] = [];

  for (const group of groups.values()) {
    const gateway = resolveGateway(gatewayOrResolver, group.spreadsheetId);
    if (!gateway) {
      for (const s of group.items) {
        mismatches.push({
          submissionId: s.submission_id,
          dbStatus: s.verification_status,
          sheetStatus: null,
          spreadsheetId: group.spreadsheetId,
          tabName: group.tabName,
        });
      }
      continue;
    }

    const headerMap = await gateway.ensureHeaders(group.tabName, FORM_SYSTEM_COLUMNS);
    const rows = await gateway.readRows(group.tabName);
    const idCol = headerMap.get('Submission ID')! - 1;
    const statusCol = headerMap.get('Verification Status')! - 1;

    const sheetStatusById = new Map<string, string>();
    for (let r = 1; r < rows.length; r++) {
      const sid = (rows[r]?.[idCol] ?? '').trim();
      if (sid) sheetStatusById.set(sid, (rows[r]?.[statusCol] ?? '').trim());
    }
    sheetRowsChecked += sheetStatusById.size;

    for (const s of group.items) {
      const sheetStatus = sheetStatusById.get(s.submission_id) ?? null;
      if (sheetStatus !== s.verification_status) {
        mismatches.push({
          submissionId: s.submission_id,
          dbStatus: s.verification_status,
          sheetStatus,
          spreadsheetId: group.spreadsheetId,
          tabName: group.tabName,
        });
      }
    }
  }

  return {
    totalSubmissions: allSubs.length,
    sheetRowsChecked,
    mismatches,
  };
}
