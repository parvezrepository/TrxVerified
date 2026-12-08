'use client';

import { useCallback, useEffect, useState } from 'react';
import type { SyncJob } from '@trxverified/shared';
import { StatusBadge } from '@/components/StatusBadge';
import { LedgerTable, type LedgerColumn } from '@/components/ui/LedgerTable';
import { Toolbar } from '@/components/ui/Toolbar';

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
  const [filterStatus, setFilterStatus] = useState('');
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
    return (
      <div className="trx-panel p-6 text-sm text-[var(--text-muted)]">
        Loading Google Sheets sync status...
      </div>
    );
  }

  const filteredJobs = filterStatus
    ? data.recentJobs.filter((j) => j.sync_status === filterStatus)
    : data.recentJobs;

  const columns: LedgerColumn<SyncJob>[] = [
    {
      key: 'operation',
      header: 'Operation',
      render: (j) => <span className="font-medium">{j.operation}</span>,
    },
    {
      key: 'source',
      header: 'Source ID',
      render: (j) => <span className="font-mono text-xs">{j.source_id}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      render: (j) => <StatusBadge status={j.sync_status} />,
    },
    {
      key: 'retries',
      header: 'Retries',
      align: 'right',
      render: (j) => <span className="font-mono text-xs tabular-nums">{j.retry_count}</span>,
    },
    {
      key: 'error',
      header: 'Last Error',
      render: (j) => (
        <span className="text-xs text-rose-600 dark:text-rose-300">{j.last_error ?? '—'}</span>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <header className="trx-enter">
        <h1 className="text-2xl font-bold tracking-[-0.02em]">Google Sheets Synchronization</h1>
        <p className="text-sm text-[var(--text-muted)]">
          Google Sheets API configured:{' '}
          <span className="font-mono font-semibold text-[var(--text)]">
            {data.sheetsConfigured ? 'YES' : 'NO (queued safely)'}
          </span>
        </p>
      </header>

      <Toolbar
        actions={
          <button type="button" onClick={handleRetry} className="trx-cta px-4 py-2 text-xs">
            Retry Failed / Pending Jobs
          </button>
        }
      >
        <select
          value={filterStatus}
          onChange={(e) => setFilterStatus(e.target.value)}
          className="trx-input min-w-[180px] px-3 py-2 text-sm"
        >
          <option value="">All Job Statuses</option>
          <option value="SYNCED">SYNCED</option>
          <option value="PENDING_SYNC">PENDING_SYNC</option>
          <option value="FAILED">FAILED</option>
        </select>
      </Toolbar>

      {msg && (
        <div
          role="alert"
          className="trx-panel border-emerald-500/40 bg-emerald-500/12 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200"
        >
          {msg}
        </div>
      )}

      <div className="trx-panel grid grid-cols-2 divide-y divide-[var(--border)] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        {[
          { label: 'Total Jobs', value: data.counts.total },
          { label: 'Synced', value: data.counts.synced },
          { label: 'Pending', value: data.counts.pending },
          { label: 'Failed', value: data.counts.failed },
        ].map((item) => (
          <div key={item.label} className="p-4">
            <div className="text-xs text-[var(--text-muted)]">{item.label}</div>
            <div className="mt-1.5 text-2xl font-bold tabular-nums">{item.value}</div>
          </div>
        ))}
      </div>

      {data.reconciliation.mismatches.length > 0 && (
        <section
          role="alert"
          className="trx-panel border-amber-500/45 bg-amber-500/12 p-4 text-sm text-amber-900 dark:text-amber-200"
        >
          <div className="font-semibold">
            Reconciliation Mismatches ({data.reconciliation.mismatches.length})
          </div>
          <ul className="mt-2 space-y-1 font-mono text-xs">
            {data.reconciliation.mismatches.slice(0, 20).map((m) => (
              <li key={m.submissionId}>
                {m.submissionId} [{m.spreadsheetId ?? 'default'} / {m.tabName ?? 'Form Responses'}
                ]: DB={m.dbStatus} vs Sheet={m.sheetStatus ?? 'MISSING'}
              </li>
            ))}
          </ul>
        </section>
      )}

      <LedgerTable
        columns={columns}
        rows={filteredJobs}
        rowKey={(j) => j.id}
        emptyText="No synchronization jobs recorded yet."
      />
    </div>
  );
}
