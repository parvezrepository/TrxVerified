'use client';

import { useCallback, useEffect, useState } from 'react';
import type { SyncJob } from '@trxverified/shared';
import { StatusBadge } from '@/components/StatusBadge';

interface SyncStatusResponse {
  sheetsConfigured: boolean;
  counts: { total: number; synced: number; pending: number; failed: number };
  recentJobs: SyncJob[];
  reconciliation: {
    totalSubmissions: number;
    sheetRowsChecked: number;
    mismatches: Array<{
      submissionId: string;
      dbStatus: string;
      sheetStatus: string | null;
      spreadsheetId?: string | null;
      tabName?: string;
    }>;
  };
}

export default function SyncStatusPage() {
  const [data, setData] = useState<SyncStatusResponse | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    const res = await fetch('/api/sync/status');
    const json = await res.json();
    if (json.success) setData(json.data);
  }, []);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  async function handleRetry() {
    setMsg(null);
    const res = await fetch('/api/sync/retry', { method: 'POST' });
    const json = await res.json();
    if (json.success) {
      setMsg(
        `Retried ${json.data.retried} jobs: ${json.data.succeeded} succeeded, ${json.data.failed} failed.`
      );
      loadStatus();
    }
  }

  if (!data) {
    return <div className="text-sm text-[var(--text-muted)]">Loading Google Sheets sync status...</div>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Google Sheets Synchronization</h1>
          <p className="text-sm text-[var(--text-muted)]">
            Google Sheets API configured: {data.sheetsConfigured ? 'YES' : 'NO (queued safely)'}
          </p>
        </div>
        <button
          type="button"
          onClick={handleRetry}
          className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-500"
        >
          Retry Failed / Pending Jobs
        </button>
      </div>

      {msg && (
        <div className="rounded-lg border border-teal-500/30 bg-teal-500/10 p-3 text-sm">{msg}</div>
      )}

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="text-xs text-[var(--text-muted)]">Total Jobs</div>
          <div className="mt-1 text-2xl font-bold">{data.counts.total}</div>
        </div>
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="text-xs text-[var(--text-muted)]">Synced</div>
          <div className="mt-1 text-2xl font-bold">{data.counts.synced}</div>
        </div>
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="text-xs text-[var(--text-muted)]">Pending</div>
          <div className="mt-1 text-2xl font-bold">{data.counts.pending}</div>
        </div>
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="text-xs text-[var(--text-muted)]">Failed</div>
          <div className="mt-1 text-2xl font-bold">{data.counts.failed}</div>
        </div>
      </div>

      {data.reconciliation.mismatches.length > 0 && (
        <section className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm">
          <div className="font-semibold">
            Reconciliation Mismatches ({data.reconciliation.mismatches.length})
          </div>
          <ul className="mt-2 space-y-1 font-mono text-xs">
            {data.reconciliation.mismatches.slice(0, 20).map((m) => (
              <li key={m.submissionId}>
                {m.submissionId} [{m.spreadsheetId ?? 'default'} / {m.tabName ?? 'Form Responses'}]: DB={m.dbStatus} vs Sheet={m.sheetStatus ?? 'MISSING'}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--surface)]">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-[var(--border)] bg-[var(--surface-muted)] text-xs uppercase text-[var(--text-muted)]">
            <tr>
              <th className="px-4 py-3">Operation</th>
              <th className="px-4 py-3">Source ID</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Retries</th>
              <th className="px-4 py-3">Last Error</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {data.recentJobs.map((j) => (
              <tr key={j.id}>
                <td className="px-4 py-3">{j.operation}</td>
                <td className="px-4 py-3 font-mono text-xs">{j.source_id}</td>
                <td className="px-4 py-3">
                  <StatusBadge status={j.sync_status} />
                </td>
                <td className="px-4 py-3">{j.retry_count}</td>
                <td className="px-4 py-3 text-xs text-rose-400">{j.last_error ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
