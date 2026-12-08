import {
  PaymentProvider,
  SyncStatus,
  VerificationStatus,
  type IncomingTransaction,
  type PaymentSubmission,
} from '@trxverified/shared';
import type { DashboardSummaryData } from '@/lib/services/dashboard-service';

/**
 * Typed UI preview / empty-state fallback data matching exact backend shapes.
 * Used ONLY when an authenticated view needs fallback preview rows while live DB is empty or offline.
 */
export const MOCK_DASHBOARD_SUMMARY: DashboardSummaryData = {
  overview: {
    totalOrders: 18,
    totalSubmissions: 42,
    totalIncomingTransactions: 39,
    verifiedTransactions: 31,
    pendingTransactions: 5,
    needsReviewTransactions: 4,
    duplicateTransactions: 1,
    rejectedTransactions: 1,
    unmatchedIncomingTransactions: 3,
  },
  financial: {
    totalExpectedMinor: 15800000,
    totalVerifiedMinor: 12450000,
    totalDueMinor: 3350000,
    partiallyPaidMinor: 1450000,
    overpaidMinor: 50000,
  },
  sync: {
    syncedCount: 36,
    pendingCount: 4,
    failedCount: 2,
  },
};

export interface AttentionPreviewItem {
  id: string;
  submissionId: string;
  payerName: string;
  trxId: string;
  provider: PaymentProvider | string;
  amountMinor: number;
  status: VerificationStatus | SyncStatus | string;
  isMock?: boolean;
}

export const MOCK_ATTENTION_QUEUE: AttentionPreviewItem[] = [
  {
    id: 'mock-sub-1',
    submissionId: 'SUB-2026-0141',
    payerName: 'Nusrat Jahan',
    trxId: 'BKA9X48MNP',
    provider: PaymentProvider.BKASH,
    amountMinor: 250000,
    status: VerificationStatus.NEEDS_REVIEW,
    isMock: true,
  },
  {
    id: 'mock-sub-2',
    submissionId: 'SUB-2026-0142',
    payerName: 'Tariqul Islam',
    trxId: 'NGD7281KLM',
    provider: PaymentProvider.NAGAD,
    amountMinor: 150000,
    status: VerificationStatus.DUPLICATE,
    isMock: true,
  },
  {
    id: 'mock-sub-3',
    submissionId: 'SUB-2026-0143',
    payerName: 'Farhana Rahman',
    trxId: 'RKT5509QWE',
    provider: PaymentProvider.ROCKET,
    amountMinor: 500000,
    status: VerificationStatus.PENDING,
    isMock: true,
  },
  {
    id: 'mock-sub-4',
    submissionId: 'SUB-2026-0144',
    payerName: 'Mehedi Hasan',
    trxId: 'BKA4412VBN',
    provider: PaymentProvider.BKASH,
    amountMinor: 320000,
    status: VerificationStatus.VERIFIED,
    isMock: true,
  },
];

export const MOCK_REVIEW_SUBMISSIONS: PaymentSubmission[] = [
  {
    id: 'mock-rev-1',
    submission_id: 'SUB-2026-0141',
    project_id: 'mock-proj-1',
    order_id: null,
    name: 'Nusrat Jahan',
    email: 'nusrat@example.com',
    customer_phone: '01712345678',
    customer_identifier: 'STD-4410',
    sender_number: '01712345678',
    provider: PaymentProvider.BKASH,
    submitted_trx_id: 'BKA9X48MNP',
    submitted_amount: 250000,
    claimed_receiver_account: 'Primary bKash',
    purpose: 'UNIV_FEST_2026',
    screenshot_url: null,
    google_sheet_id: null,
    google_sheet_tab: 'Form responses 1',
    google_sheet_row_reference: 'row_14',
    submitted_at: '2026-12-09T03:12:00Z',
    verification_status: VerificationStatus.NEEDS_REVIEW,
    synchronization_status: SyncStatus.SYNCED,
    form_response_raw: {},
    created_at: '2026-12-09T03:12:00Z',
    updated_at: '2026-12-09T03:12:00Z',
  },
];

export const MOCK_UNMATCHED_INCOMING: IncomingTransaction[] = [
  {
    id: 'mock-inc-1',
    event_id: 'EVT-DEV01-BKA9X48MNQ',
    provider: PaymentProvider.BKASH,
    trx_id: 'BKA9X48MNQ',
    sender_number: '01712345678',
    received_amount: 245000,
    currency: 'BDT',
    receiving_account_id: null,
    transaction_timestamp: '2026-12-09T03:11:30Z',
    source_type: 'ANDROID_NOTIFICATION',
    parser_version: 'bkash-v1.1.0',
    parsing_confidence: 0.96,
    match_status: VerificationStatus.UNMATCHED,
    raw_notification_redacted: 'You have received Tk 2,450.00 from 01712345678. TrxID BKA9X48MNQ.',
    received_at: '2026-12-09T03:11:32Z',
    created_at: '2026-12-09T03:11:32Z',
  },
];
