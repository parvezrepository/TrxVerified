'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { formatMinorUnits } from '@trxverified/shared';
import { StatusBadge } from '@/components/StatusBadge';
import type { DashboardSummaryData } from '@/lib/services/dashboard-service';

export default function DashboardOverviewPage() {
  const [summary, setSummary] = useState<DashboardSummaryData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/dashboard/summary')
      .then((res) => res.json())
      .then((json) => {
        if (json.success) setSummary(json.data);
        else setError(json.error?.message ?? 'Failed to load summary');
      })
      .catch(() => setError('Unable to reach dashboard summary API'));
  }, []);

  if (error) {
    return (
      <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-400">
        {error}
      </div>
    );
  }

  if (!summary) {
    return <div className="text-sm text-[var(--text-muted)]">Loading authoritative metrics...</div>;
  }

  const statCards = [
    { label: 'Total Orders', value: summary.overview.totalOrders },
    { label: 'Total Submissions', value: summary.overview.totalSubmissions },
    { label: 'Incoming Transactions', value: summary.overview.totalIncomingTransactions },
    { label: 'Verified Transactions', value: summary.overview.verifiedTransactions },
    { label: 'Pending Transactions', value: summary.overview.pendingTransactions },
    { label: 'Needs Review', value: summary.overview.needsReviewTransactions },
    { label: 'Duplicate Claims', value: summary.overview.duplicateTransactions },
    { label: 'Unmatched Incoming', value: summary.overview.unmatchedIncomingTransactions },
  ];

  const financialCards = [
    { label: 'Total Expected', amount: summary.financial.totalExpectedMinor },
    { label: 'Total Verified', amount: summary.financial.totalVerifiedMinor },
    { label: 'Total Due', amount: summary.financial.totalDueMinor },
    { label: 'Partially Paid', amount: summary.financial.partiallyPaidMinor },
    { label: 'Overpaid', amount: summary.financial.overpaidMinor },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Operations Overview</h1>
          <p className="text-sm text-[var(--text-muted)]">
            Live verification &amp; reconciliation state from Supabase PostgreSQL
          </p>
        </div>
        <div className="flex gap-2">
          <Link
            href="/review"
            className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-500"
          >
            Open Manual Review ({summary.overview.needsReviewTransactions + summary.overview.duplicateTransactions})
          </Link>
        </div>
      </div>

      {/* Overview Stats */}
      <section className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {statCards.map((c) => (
          <div
            key={c.label}
            className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4"
          >
            <p className="text-xs font-medium text-[var(--text-muted)]">{c.label}</p>
            <p className="mt-2 text-2xl font-bold tabular-nums">{c.value}</p>
          </div>
        ))}
      </section>

      {/* Financial Summary */}
      <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
        <h2 className="text-base font-semibold">Financial Summary (BDT)</h2>
        <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-5">
          {financialCards.map((fc) => (
            <div
              key={fc.label}
              className="rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-3.5"
            >
              <p className="text-xs text-[var(--text-muted)]">{fc.label}</p>
              <p className="mt-1.5 text-lg font-bold tabular-nums">
                ৳ {formatMinorUnits(fc.amount)}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Google Sheets Sync Health */}
      <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold">Google Sheets Synchronization Health</h2>
            <p className="text-xs text-[var(--text-muted)]">
              Failed syncs are queued safely without affecting verified database records.
            </p>
          </div>
          <Link href="/sync" className="text-sm font-medium text-[var(--accent)] hover:underline">
            Manage Sync Jobs →
          </Link>
        </div>
        <div className="mt-4 flex flex-wrap gap-3">
          <StatusBadge status="SYNCED" label={`Synced: ${summary.sync.syncedCount}`} />
          <StatusBadge status="PENDING_SYNC" label={`Pending: ${summary.sync.pendingCount}`} />
          <StatusBadge status="FAILED" label={`Failed: ${summary.sync.failedCount}`} />
        </div>
      </section>
    </div>
  );
}
