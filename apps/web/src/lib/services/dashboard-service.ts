import {
  formatMinorUnits,
  OrderPaymentStatus,
  SyncStatus,
  VerificationStatus,
} from '@trxverified/shared';
import * as XLSX from 'xlsx';
import type { DataRepository } from '@/lib/db';
import { fetchAllIncomingTransactions, fetchAllSubmissions } from '@/lib/db/pagination';

export interface DashboardSummaryData {
  overview: {
    totalOrders: number;
    totalSubmissions: number;
    totalIncomingTransactions: number;
    verifiedTransactions: number;
    pendingTransactions: number;
    needsReviewTransactions: number;
    duplicateTransactions: number;
    rejectedTransactions: number;
    unmatchedIncomingTransactions: number;
  };
  financial: {
    totalExpectedMinor: number;
    totalVerifiedMinor: number;
    totalDueMinor: number;
    partiallyPaidMinor: number;
    overpaidMinor: number;
  };
  sync: {
    pendingCount: number;
    failedCount: number;
    syncedCount: number;
  };
}

async function computeStandaloneVerifiedMinorFallback(
  repo: DataRepository,
  projectId?: string
): Promise<number> {
  const allSubs = await fetchAllSubmissions(repo, projectId);
  const standaloneVerified = allSubs.filter(
    (s) => !s.order_id && s.verification_status === VerificationStatus.VERIFIED
  );
  if (standaloneVerified.length === 0) return 0;

  const verifs = await Promise.all(
    standaloneVerified.map((s) => repo.getLatestVerificationBySubmission(s.id))
  );
  return standaloneVerified.reduce((sum, sub, idx) => {
    const vr = verifs[idx];
    const amt =
      vr && vr.match_status === VerificationStatus.VERIFIED
        ? vr.verified_amount
        : sub.submitted_amount;
    return sum + amt;
  }, 0);
}

/** Computes authoritative dashboard overview & financial summary directly from DB records. */
export async function getDashboardSummary(
  repo: DataRepository,
  projectId?: string
): Promise<DashboardSummaryData> {
  const [subStatuses, incStatuses, orders, syncStatuses, standaloneVerifiedMinor] = await Promise.all([
    repo.listSubmissionStatuses
      ? repo.listSubmissionStatuses(projectId)
      : fetchAllSubmissions(repo, projectId).then((list) => list.map((s) => s.verification_status)),
    repo.listIncomingStatuses
      ? repo.listIncomingStatuses()
      : fetchAllIncomingTransactions(repo).then((list) => list.map((i) => i.match_status)),
    repo.listOrders(projectId),
    repo.listSyncStatuses
      ? repo.listSyncStatuses()
      : repo.listSyncJobs().then((list) => list.map((j) => j.sync_status)),
    repo.getStandaloneVerifiedMinor
      ? repo.getStandaloneVerifiedMinor(projectId)
      : computeStandaloneVerifiedMinorFallback(repo, projectId),
  ]);

  const countSub = (status: VerificationStatus) =>
    subStatuses.filter((s) => s === status).length;

  const activeOrders = orders.filter((o) => o.payment_status !== OrderPaymentStatus.CANCELLED);
  const totalExpectedMinor =
    activeOrders.reduce((sum, o) => sum + o.total_amount, 0) + standaloneVerifiedMinor;
  const totalVerifiedMinor =
    activeOrders.reduce((sum, o) => sum + o.verified_amount, 0) + standaloneVerifiedMinor;
  const totalDueMinor = activeOrders.reduce((sum, o) => sum + Math.max(0, o.due_amount), 0);
  const partiallyPaidMinor = orders
    .filter((o) => o.payment_status === OrderPaymentStatus.PARTIALLY_PAID)
    .reduce((sum, o) => sum + o.verified_amount, 0);
  const overpaidMinor = orders
    .filter((o) => o.payment_status === OrderPaymentStatus.OVERPAID)
    .reduce((sum, o) => sum + Math.abs(Math.min(0, o.due_amount)), 0);

  return {
    overview: {
      totalOrders: orders.length,
      totalSubmissions: subStatuses.length,
      totalIncomingTransactions: incStatuses.length,
      verifiedTransactions: countSub(VerificationStatus.VERIFIED),
      pendingTransactions: countSub(VerificationStatus.PENDING),
      needsReviewTransactions: countSub(VerificationStatus.NEEDS_REVIEW),
      duplicateTransactions: countSub(VerificationStatus.DUPLICATE),
      rejectedTransactions: countSub(VerificationStatus.REJECTED),
      unmatchedIncomingTransactions: incStatuses.filter(
        (i) => i === VerificationStatus.UNMATCHED
      ).length,
    },
    financial: {
      totalExpectedMinor,
      totalVerifiedMinor,
      totalDueMinor,
      partiallyPaidMinor,
      overpaidMinor,
    },
    sync: {
      pendingCount: syncStatuses.filter((j) => j === SyncStatus.PENDING_SYNC).length,
      failedCount: syncStatuses.filter((j) => j === SyncStatus.FAILED).length,
      syncedCount: syncStatuses.filter((j) => j === SyncStatus.SYNCED).length,
    },
  };
}

export interface ReportRow {
  submissionId: string;
  projectCode: string;
  name: string;
  email: string;
  provider: string;
  submittedTrxId: string;
  submittedAmount: string;
  verificationStatus: string;
  syncStatus: string;
  submittedAt: string;
}

export async function generateSubmissionReportRows(
  repo: DataRepository,
  projectId?: string
): Promise<ReportRow[]> {
  const [projects, allSubs] = await Promise.all([
    repo.listProjects(),
    fetchAllSubmissions(repo, projectId),
  ]);
  const projectCodeById = new Map(projects.map((p) => [p.id, p.project_code]));

  return allSubs.map((s) => ({
    submissionId: s.submission_id,
    projectCode: projectCodeById.get(s.project_id) ?? s.project_id,
    name: s.name,
    email: s.email ?? '',
    provider: s.provider,
    submittedTrxId: s.submitted_trx_id,
    submittedAmount: formatMinorUnits(s.submitted_amount),
    verificationStatus: s.verification_status,
    syncStatus: s.synchronization_status,
    submittedAt: s.submitted_at,
  }));
}

function escapeCsvCell(value: string): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function serializeReportCsv(rows: ReportRow[]): string {
  const headers = [
    'Submission ID',
    'Project Code',
    'Name',
    'Email',
    'Provider',
    'Submitted TRX ID',
    'Submitted Amount',
    'Verification Status',
    'Sync Status',
    'Submitted At',
  ];
  const lines = [headers.join(',')];
  for (const r of rows) {
    lines.push(
      [
        r.submissionId,
        r.projectCode,
        r.name,
        r.email,
        r.provider,
        r.submittedTrxId,
        r.submittedAmount,
        r.verificationStatus,
        r.syncStatus,
        r.submittedAt,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }
  return lines.join('\n');
}

export function serializeReportXlsxBuffer(rows: ReportRow[]): Buffer {
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Payment Report');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}
