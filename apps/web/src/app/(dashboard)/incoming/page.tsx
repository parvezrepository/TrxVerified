'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  formatMinorUnits,
  VerificationStatus,
  type IncomingTransaction,
} from '@trxverified/shared';
import { StatusBadge } from '@/components/StatusBadge';

export default function IncomingTransactionsPage() {
  const [items, setItems] = useState<IncomingTransaction[]>([]);
  const [filterStatus, setFilterStatus] = useState<string>('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const pageSize = 25;
  const [csvText, setCsvText] = useState('');
  const [importMsg, setImportMsg] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    const params = new URLSearchParams();
    params.set('page', String(page));
    params.set('limit', String(pageSize));
    if (filterStatus) params.set('status', filterStatus);
    if (q) params.set('q', q);
    const res = await fetch(`/api/incoming-transactions?${params.toString()}`);
    const json = await res.json();
    if (json.success) {
      setItems(json.data.items);
      setTotal(json.data.total ?? json.data.items.length);
    }
  }, [filterStatus, q, page]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function handleCsvImport() {
    setImportMsg(null);
    const lines = csvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 2) {
      setImportMsg('Provide header + at least 1 CSV row.');
      return;
    }
    const rows = lines.slice(1).map((line) => {
      const [provider = '', trxId = '', senderNumber = '', receivedAmount = '', transactionTimestamp = '', receivingAccountAlias = ''] =
        line.split(',').map((c) => c.trim());
      return {
        provider,
        trxId,
        senderNumber: senderNumber || null,
        receivedAmount,
        transactionTimestamp: transactionTimestamp || null,
        receivingAccountAlias: receivingAccountAlias || null,
      };
    });

    const res = await fetch('/api/admin/statement-import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rows }),
    });
    const json = await res.json();
    if (json.success) {
      setImportMsg(
        `Imported ${json.data.imported} new rows (${json.data.duplicates} duplicates skipped).`
      );
      setCsvText('');
      loadData();
    } else {
      setImportMsg(json.error?.message ?? 'Import failed');
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Incoming Transactions</h1>
        <p className="text-sm text-[var(--text-muted)]">
          Normalized events received from authorized Android devices and statement imports.
        </p>
      </div>

      <div className="flex flex-wrap gap-3">
        <input
          type="text"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
          placeholder="Search TRX ID, Event ID, Sender..."
          className="w-64 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm"
        />
        <select
          value={filterStatus}
          onChange={(e) => {
            setFilterStatus(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm"
        >
          <option value="">All Match Statuses</option>
          <option value={VerificationStatus.VERIFIED}>Matched (VERIFIED)</option>
          <option value={VerificationStatus.UNMATCHED}>UNMATCHED</option>
          <option value={VerificationStatus.DUPLICATE}>DUPLICATE</option>
          <option value={VerificationStatus.NEEDS_REVIEW}>NEEDS_REVIEW</option>
        </select>
      </div>

      <div className="overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--surface)]">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-[var(--border)] bg-[var(--surface-muted)] text-xs uppercase text-[var(--text-muted)]">
            <tr>
              <th className="px-4 py-3">Event ID</th>
              <th className="px-4 py-3">Provider</th>
              <th className="px-4 py-3">TRX ID</th>
              <th className="px-4 py-3">Sender</th>
              <th className="px-4 py-3">Amount</th>
              <th className="px-4 py-3">Source</th>
              <th className="px-4 py-3">Confidence</th>
              <th className="px-4 py-3">Match Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {items.map((tx) => (
              <tr key={tx.id}>
                <td className="px-4 py-3 font-mono text-xs">{tx.event_id}</td>
                <td className="px-4 py-3">{tx.provider}</td>
                <td className="px-4 py-3 font-mono text-xs">{tx.trx_id ?? 'N/A'}</td>
                <td className="px-4 py-3">{tx.sender_number ?? 'N/A'}</td>
                <td className="px-4 py-3 tabular-nums">
                  {tx.received_amount !== null ? `৳ ${formatMinorUnits(tx.received_amount)}` : 'N/A'}
                </td>
                <td className="px-4 py-3 text-xs">{tx.source_type}</td>
                <td className="px-4 py-3 text-xs">
                  {tx.parsing_confidence !== null ? `${Math.round(tx.parsing_confidence * 100)}%` : '—'}
                </td>
                <td className="px-4 py-3">
                  <StatusBadge status={tx.match_status} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Pagination Controls */}
      <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
        <span>
          Showing {items.length} of {total} incoming events (Page {page} of{' '}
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

      {/* Statement Import Fallback */}
      <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
        <h2 className="text-base font-semibold">Manual Statement CSV Import Fallback</h2>
        <p className="mt-1 text-xs text-[var(--text-muted)]">
          Format: <code>provider,trx_id,sender_number,amount,timestamp_iso,account_alias</code>
        </p>
        <textarea
          rows={4}
          value={csvText}
          onChange={(e) => setCsvText(e.target.value)}
          placeholder={'provider,trx_id,sender_number,amount,timestamp_iso,account_alias\nBKASH,TRX9988,01711223344,500.00,2026-12-08T10:00:00Z,Primary bKash'}
          className="mt-3 w-full rounded-lg border border-[var(--border)] bg-transparent p-3 font-mono text-xs"
        />
        <div className="mt-3 flex items-center gap-3">
          <button
            type="button"
            onClick={handleCsvImport}
            className="rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-500"
          >
            Import Statement Rows
          </button>
          {importMsg && <span className="text-xs text-[var(--text-muted)]">{importMsg}</span>}
        </div>
      </section>
    </div>
  );
}
