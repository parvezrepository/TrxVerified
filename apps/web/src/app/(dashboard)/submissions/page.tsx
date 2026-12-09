'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  PaymentProvider,
  VerificationStatus,
  type IncomingTransaction,
  type PaymentSubmission,
  type Project,
  type VerificationRecord,
} from '@trxverified/shared';
import { StatusBadge } from '@/components/StatusBadge';
import { LedgerTable, type LedgerColumn } from '@/components/ui/LedgerTable';
import { Toolbar } from '@/components/ui/Toolbar';
import { formatBdtLakh } from '@/lib/format-money';

interface EnrichedVerification extends VerificationRecord {
  submission: PaymentSubmission | null;
  incomingTransaction: IncomingTransaction | null;
}

export default function SubmissionsPage() {
  const [items, setItems] = useState<PaymentSubmission[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [selected, setSelected] = useState<PaymentSubmission | null>(null);
  const [selectedDetails, setSelectedDetails] = useState<EnrichedVerification | null>(null);

  const [q, setQ] = useState('');
  const [provider, setProvider] = useState('');
  const [projectId, setProjectId] = useState('');
  const [status, setStatus] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const pageSize = 25;
  const [loading, setLoading] = useState(true);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [syncFeedback, setSyncFeedback] = useState<string | null>(null);

  const fetchSubmissions = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams();
    params.set('page', String(page));
    params.set('limit', String(pageSize));
    if (q) params.set('q', q);
    if (provider) params.set('provider', provider);
    if (projectId) params.set('projectId', projectId);
    if (status) params.set('status', status);
    if (from) params.set('from', new Date(from).toISOString());
    if (to) params.set('to', new Date(to).toISOString());

    const res = await fetch(`/api/submissions?${params.toString()}`);
    const json = await res.json();
    if (json.success) {
      setItems(json.data.items);
      setTotal(json.data.total ?? json.data.items.length);
    }
    setLoading(false);
  }, [q, provider, projectId, status, from, to, page]);

  useEffect(() => {
    fetch('/api/admin/projects')
      .then((r) => r.json())
      .then((j) => {
        if (j.success) setProjects(j.data.items);
      });
  }, []);

  useEffect(() => {
    fetchSubmissions();
  }, [fetchSubmissions]);

  async function inspectSubmission(sub: PaymentSubmission) {
    setSelected(sub);
    setSelectedDetails(null);
    const res = await fetch(`/api/verifications?submissionId=${sub.id}&limit=1`);
    const json = await res.json();
    if (json.success && json.data.items.length > 0) {
      setSelectedDetails(json.data.items[0]);
    }
  }

  async function resyncSubmission(sub: PaymentSubmission) {
    setSyncingId(sub.id);
    setSyncFeedback(null);
    try {
      const res = await fetch('/api/sync/submission', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ submissionId: sub.id }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setSyncFeedback(json.error?.message ?? `Failed to sync ${sub.submission_id}`);
      } else {
        setSyncFeedback(
          `Synced ${sub.submission_id}: ${json.data.job.sync_status}${
            json.data.job.last_error ? ` (${json.data.job.last_error})` : ''
          }`
        );
        await fetchSubmissions();
      }
    } finally {
      setSyncingId(null);
    }
  }

  const columns: LedgerColumn<PaymentSubmission>[] = [
    {
      key: 'submission_id',
      header: 'Submission ID',
      render: (sub) => <span className="font-mono text-xs">{sub.submission_id}</span>,
    },
    {
      key: 'payer',
      header: 'Payer',
      render: (sub) => (
        <div>
          <div className="font-medium">{sub.name}</div>
          <div className="font-mono text-xs text-[var(--text-muted)]">
            {sub.sender_number ?? sub.customer_phone ?? sub.email ?? '—'}
          </div>
        </div>
      ),
    },
    {
      key: 'provider',
      header: 'Provider',
      render: (sub) => (
        <span className="rounded-md border border-[var(--border)] bg-[var(--surface-muted)] px-2 py-0.5 font-mono text-[11px] uppercase">
          {sub.provider}
        </span>
      ),
    },
    {
      key: 'trx',
      header: 'TRX ID',
      render: (sub) => (
        <span className="font-mono text-xs">
          {sub.submitted_trx_id || <span className="text-amber-500">MISSING</span>}
        </span>
      ),
    },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      render: (sub) => (
        <span className="font-semibold tabular-nums">
          {formatBdtLakh(sub.submitted_amount)}
          {(sub.quantity ?? 1) > 1 && (
            <span className="ml-1 font-mono text-[10px] text-[var(--text-muted)]">
              (x{sub.quantity})
            </span>
          )}
        </span>
      ),
    },
    {
      key: 'verification',
      header: 'Verification',
      render: (sub) => <StatusBadge status={sub.verification_status} />,
    },
    {
      key: 'sync',
      header: 'Sheets Sync',
      render: (sub) => <StatusBadge status={sub.synchronization_status} />,
    },
    {
      key: 'action',
      header: 'Action',
      align: 'right',
      render: (sub) => (
        <div className="flex justify-end gap-2">
          <button
            type="button"
            disabled={syncingId === sub.id}
            onClick={(e) => {
              e.stopPropagation();
              void resyncSubmission(sub);
            }}
            className="trx-btn px-2 py-0.5 text-[11px]"
          >
            {syncingId === sub.id ? 'Syncing...' : 'Re-sync'}
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              inspectSubmission(sub);
            }}
            className="font-mono text-xs font-semibold text-[var(--accent)] hover:underline"
          >
            Inspect
          </button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <header className="trx-enter">
        <h1 className="text-2xl font-bold tracking-[-0.02em]">Submission Management</h1>
        <p className="text-sm text-[var(--text-muted)]">
          Search user payment claims, inspect verification evidence, and verify sync status.
        </p>
      </header>

      {syncFeedback && (
        <div role="status" className="trx-panel px-4 py-2.5 text-xs text-[var(--text-muted)]">
          {syncFeedback}
        </div>
      )}

      <Toolbar>
        <input
          type="text"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
          placeholder="Name, Email, Sender, TRX ID..."
          className="trx-input min-w-[210px] flex-1 px-3 py-2 text-sm"
        />
        <select
          value={provider}
          onChange={(e) => {
            setProvider(e.target.value);
            setPage(1);
          }}
          className="trx-input px-3 py-2 text-sm"
        >
          <option value="">All Providers</option>
          {Object.values(PaymentProvider).map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
        <select
          value={projectId}
          onChange={(e) => {
            setProjectId(e.target.value);
            setPage(1);
          }}
          className="trx-input px-3 py-2 text-sm"
        >
          <option value="">All Projects</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.project_name}
            </option>
          ))}
        </select>
        <select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
          className="trx-input px-3 py-2 text-sm"
        >
          <option value="">All Statuses</option>
          {Object.values(VerificationStatus).map((st) => (
            <option key={st} value={st}>
              {st}
            </option>
          ))}
        </select>
        <div className="flex items-center gap-2">
          <input
            type="date"
            value={from}
            onChange={(e) => {
              setFrom(e.target.value);
              setPage(1);
            }}
            aria-label="From date"
            className="trx-input px-2.5 py-2 text-xs"
          />
          <input
            type="date"
            value={to}
            onChange={(e) => {
              setTo(e.target.value);
              setPage(1);
            }}
            aria-label="To date"
            className="trx-input px-2.5 py-2 text-xs"
          />
        </div>
      </Toolbar>

      <LedgerTable
        columns={columns}
        rows={items}
        rowKey={(sub) => sub.id}
        loading={loading}
        loadingText="Loading submissions..."
        emptyText="No submissions found."
        onRowClick={inspectSubmission}
        pagination={{
          page,
          pageSize,
          total,
          unitLabel: 'submissions',
          onPageChange: setPage,
        }}
      />

      {selected && (
        <section className="trx-enter trx-panel p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold tracking-tight">
                Verification Details — <span className="font-mono">{selected.submission_id}</span>
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Original Google Form data is preserved immutably below.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelected(null)}
              className="trx-btn px-3 py-1 text-xs"
            >
              Close
            </button>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 text-sm md:grid-cols-2">
            <div className="trx-panel-sub space-y-1.5 p-4">
              <h3 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Submitted Claim
              </h3>
              <p>
                User: {selected.name} ({selected.email ?? 'N/A'})
              </p>
              <p>Provider: {selected.provider}</p>
              <p className="font-mono text-xs">
                Submitted TRX ID: {selected.submitted_trx_id || 'MISSING'}
              </p>
              <p className="tabular-nums">
                Submitted Amount: {formatBdtLakh(selected.submitted_amount)}
              </p>
              <p className="font-mono text-xs">
                Submitted Sender: {selected.sender_number ?? 'N/A'}
              </p>
              <p>Claimed Receiver: {selected.claimed_receiver_account ?? 'N/A'}</p>
              <p className="font-mono text-xs text-[var(--text-muted)]">
                Sheet: {selected.google_sheet_id ?? 'Default'} /{' '}
                {selected.google_sheet_tab ?? 'Form Responses'}
              </p>
            </div>

            <div className="trx-panel-sub space-y-1.5 p-4">
              <h3 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Verification Outcome
              </h3>
              <p>
                Status: <StatusBadge status={selected.verification_status} />
              </p>
              <p className="font-mono text-xs">
                Actual TRX ID: {selectedDetails?.incomingTransaction?.trx_id ?? 'Not matched'}
              </p>
              <p className="tabular-nums">
                Verified Amount: {formatBdtLakh(selectedDetails?.verified_amount ?? 0)}
              </p>
              <p className="font-mono text-xs">
                Actual Sender: {selectedDetails?.incomingTransaction?.sender_number ?? 'N/A'}
              </p>
              <p>Reason: {selectedDetails?.verification_reason ?? 'Pending evaluation'}</p>
              <p>
                Sheets Sync: <StatusBadge status={selected.synchronization_status} />
              </p>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
