'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  formatMinorUnits,
  PaymentProvider,
  VerificationStatus,
  type IncomingTransaction,
  type PaymentSubmission,
  type Project,
  type VerificationRecord,
} from '@trxverified/shared';
import { StatusBadge } from '@/components/StatusBadge';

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

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Submission Management</h1>
        <p className="text-sm text-[var(--text-muted)]">
          Search user payment claims, inspect verification evidence, and verify sync status.
        </p>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:grid-cols-3 lg:grid-cols-6">
        <input
          type="text"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
          placeholder="Name, Email, Sender, TRX ID..."
          className="rounded-lg border border-[var(--border)] bg-transparent px-3 py-2 text-sm sm:col-span-2"
        />
        <select
          value={provider}
          onChange={(e) => {
            setProvider(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm"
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
          className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm"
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
          className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm"
        >
          <option value="">All Statuses</option>
          {Object.values(VerificationStatus).map((st) => (
            <option key={st} value={st}>
              {st}
            </option>
          ))}
        </select>
        <div className="flex gap-2">
          <input
            type="date"
            value={from}
            onChange={(e) => {
              setFrom(e.target.value);
              setPage(1);
            }}
            aria-label="From date"
            className="w-full rounded-lg border border-[var(--border)] bg-transparent px-2 py-2 text-xs"
          />
          <input
            type="date"
            value={to}
            onChange={(e) => {
              setTo(e.target.value);
              setPage(1);
            }}
            aria-label="To date"
            className="w-full rounded-lg border border-[var(--border)] bg-transparent px-2 py-2 text-xs"
          />
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--surface)]">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-[var(--border)] bg-[var(--surface-muted)] text-xs uppercase text-[var(--text-muted)]">
            <tr>
              <th className="px-4 py-3">Submission ID</th>
              <th className="px-4 py-3">Payer</th>
              <th className="px-4 py-3">Provider</th>
              <th className="px-4 py-3">TRX ID</th>
              <th className="px-4 py-3">Amount</th>
              <th className="px-4 py-3">Verification</th>
              <th className="px-4 py-3">Sheets Sync</th>
              <th className="px-4 py-3">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {loading ? (
              <tr>
                <td colSpan={8} className="px-4 py-6 text-center text-[var(--text-muted)]">
                  Loading submissions...
                </td>
              </tr>
            ) : items.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-6 text-center text-[var(--text-muted)]">
                  No submissions found.
                </td>
              </tr>
            ) : (
              items.map((sub) => (
                <tr key={sub.id} className="hover:bg-[var(--surface-muted)]/50">
                  <td className="px-4 py-3 font-mono text-xs">{sub.submission_id}</td>
                  <td className="px-4 py-3">
                    <div className="font-medium">{sub.name}</div>
                    <div className="text-xs text-[var(--text-muted)]">
                      {sub.sender_number ?? sub.customer_phone ?? sub.email ?? '—'}
                    </div>
                  </td>
                  <td className="px-4 py-3">{sub.provider}</td>
                  <td className="px-4 py-3 font-mono text-xs">
                    {sub.submitted_trx_id || <span className="text-rose-400">MISSING</span>}
                  </td>
                  <td className="px-4 py-3 tabular-nums">
                    ৳ {formatMinorUnits(sub.submitted_amount)}
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={sub.verification_status} />
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={sub.synchronization_status} />
                  </td>
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => inspectSubmission(sub)}
                      className="text-xs font-semibold text-[var(--accent)] hover:underline"
                    >
                      Inspect
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination Controls */}
      <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
        <span>
          Showing {items.length} of {total} submissions (Page {page} of{' '}
          {Math.max(1, Math.ceil(total / pageSize))})
        </span>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="rounded border border-[var(--border)] px-3 py-1 disabled:opacity-40"
          >
            Previous
          </button>
          <button
            type="button"
            disabled={page * pageSize >= total}
            onClick={() => setPage((p) => p + 1)}
            className="rounded border border-[var(--border)] px-3 py-1 disabled:opacity-40"
          >
            Next
          </button>
        </div>
      </div>

      {/* Verification Details Drawer / Panel */}
      {selected && (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <div className="flex items-start justify-between">
            <div>
              <h2 className="text-lg font-bold">
                Verification Details — {selected.submission_id}
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Original Google Form data is preserved immutably below.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelected(null)}
              className="rounded border border-[var(--border)] px-2.5 py-1 text-xs"
            >
              Close
            </button>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 text-sm md:grid-cols-2">
            <div className="space-y-1.5 rounded-lg border border-[var(--border)] p-4">
              <h3 className="text-xs font-semibold uppercase text-[var(--text-muted)]">
                Submitted Claim
              </h3>
              <p>User: {selected.name} ({selected.email ?? 'N/A'})</p>
              <p>Provider: {selected.provider}</p>
              <p>Submitted TRX ID: {selected.submitted_trx_id || 'MISSING'}</p>
              <p>Submitted Amount: ৳ {formatMinorUnits(selected.submitted_amount)}</p>
              <p>Submitted Sender: {selected.sender_number ?? 'N/A'}</p>
              <p>Claimed Receiver: {selected.claimed_receiver_account ?? 'N/A'}</p>
              <p className="font-mono text-xs text-[var(--text-muted)]">
                Sheet: {selected.google_sheet_id ?? 'Default'} / {selected.google_sheet_tab ?? 'Form Responses'}
              </p>
            </div>

            <div className="space-y-1.5 rounded-lg border border-[var(--border)] p-4">
              <h3 className="text-xs font-semibold uppercase text-[var(--text-muted)]">
                Verification Outcome
              </h3>
              <p>
                Status: <StatusBadge status={selected.verification_status} />
              </p>
              <p>
                Actual TRX ID: {selectedDetails?.incomingTransaction?.trx_id ?? 'Not matched'}
              </p>
              <p>
                Verified Amount: ৳{' '}
                {formatMinorUnits(selectedDetails?.verified_amount ?? 0)}
              </p>
              <p>
                Actual Sender: {selectedDetails?.incomingTransaction?.sender_number ?? 'N/A'}
              </p>
              <p>Reason: {selectedDetails?.verification_reason ?? 'Pending evaluation'}</p>
              <p>
                Sheets Sync: <StatusBadge status={selected.synchronization_status} />
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
