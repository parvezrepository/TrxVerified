'use client';

import { useCallback, useEffect, useState } from 'react';
import { VerificationStatus, type IncomingTransaction } from '@trxverified/shared';
import { StatusBadge } from '@/components/StatusBadge';
import { LedgerTable, type LedgerColumn } from '@/components/ui/LedgerTable';
import { Toolbar } from '@/components/ui/Toolbar';
import { formatBdtLakh } from '@/lib/format-money';

export default function IncomingTransactionsPage() {
  const [items, setItems] = useState<IncomingTransaction[]>([]);
  const [filterStatus, setFilterStatus] = useState<string>('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const pageSize = 25;
  const [loading, setLoading] = useState(true);
  const [csvText, setCsvText] = useState('');
  const [importMsg, setImportMsg] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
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
    setLoading(false);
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
      const [
        provider = '',
        trxId = '',
        senderNumber = '',
        receivedAmount = '',
        transactionTimestamp = '',
        receivingAccountAlias = '',
      ] = line.split(',').map((c) => c.trim());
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

  const columns: LedgerColumn<IncomingTransaction>[] = [
    {
      key: 'event_id',
      header: 'Event ID',
      render: (tx) => <span className="font-mono text-xs">{tx.event_id}</span>,
    },
    {
      key: 'provider',
      header: 'Provider',
      render: (tx) => (
        <span className="rounded-md border border-[var(--border)] bg-[var(--surface-muted)] px-2 py-0.5 font-mono text-[11px] uppercase">
          {tx.provider}
        </span>
      ),
    },
    {
      key: 'trx_id',
      header: 'TRX ID',
      render: (tx) => <span className="font-mono text-xs">{tx.trx_id ?? 'N/A'}</span>,
    },
    {
      key: 'sender',
      header: 'Sender',
      render: (tx) => <span className="font-mono text-xs">{tx.sender_number ?? 'N/A'}</span>,
    },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      render: (tx) => (
        <span className="font-semibold tabular-nums">
          {tx.received_amount !== null ? formatBdtLakh(tx.received_amount) : 'N/A'}
        </span>
      ),
    },
    {
      key: 'source',
      header: 'Source',
      render: (tx) => (
        <span className="font-mono text-xs text-[var(--text-muted)]">{tx.source_type}</span>
      ),
    },
    {
      key: 'confidence',
      header: 'Confidence',
      align: 'right',
      render: (tx) => (
        <span className="font-mono text-xs tabular-nums">
          {tx.parsing_confidence !== null ? `${Math.round(tx.parsing_confidence * 100)}%` : '—'}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Match Status',
      render: (tx) => <StatusBadge status={tx.match_status} />,
    },
  ];

  return (
    <div className="space-y-5">
      <header className="trx-enter">
        <h1 className="text-2xl font-bold tracking-[-0.02em]">Incoming Transactions</h1>
        <p className="text-sm text-[var(--text-muted)]">
          Normalized events received from authorized Android devices and statement imports.
        </p>
      </header>

      <Toolbar>
        <input
          type="text"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
          placeholder="Search TRX ID, Event ID, Sender..."
          className="trx-input min-w-[220px] flex-1 px-3 py-2 text-sm"
        />
        <select
          value={filterStatus}
          onChange={(e) => {
            setFilterStatus(e.target.value);
            setPage(1);
          }}
          className="trx-input px-3 py-2 text-sm"
        >
          <option value="">All Match Statuses</option>
          <option value={VerificationStatus.VERIFIED}>Matched (VERIFIED)</option>
          <option value={VerificationStatus.UNMATCHED}>UNMATCHED</option>
          <option value={VerificationStatus.DUPLICATE}>DUPLICATE</option>
          <option value={VerificationStatus.NEEDS_REVIEW}>NEEDS_REVIEW</option>
        </select>
      </Toolbar>

      <LedgerTable
        columns={columns}
        rows={items}
        rowKey={(tx) => tx.id}
        loading={loading}
        loadingText="Loading incoming events..."
        emptyText="No incoming events recorded yet."
        pagination={{
          page,
          pageSize,
          total,
          unitLabel: 'incoming events',
          onPageChange: setPage,
        }}
      />

      {/* Statement Import Fallback */}
      <section className="trx-panel p-5">
        <h2 className="text-base font-semibold tracking-tight">
          Manual Statement CSV Import Fallback
        </h2>
        <p className="mt-1 text-xs text-[var(--text-muted)]">
          Format:{' '}
          <code className="font-mono">
            provider,trx_id,sender_number,amount,timestamp_iso,account_alias
          </code>
        </p>
        <textarea
          rows={4}
          value={csvText}
          onChange={(e) => setCsvText(e.target.value)}
          placeholder={
            'provider,trx_id,sender_number,amount,timestamp_iso,account_alias\nBKASH,TRX9988,01711223344,500.00,2026-12-08T10:00:00Z,Primary bKash'
          }
          className="trx-input mt-3 w-full p-3 font-mono text-xs"
        />
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button type="button" onClick={handleCsvImport} className="trx-cta px-4 py-2 text-xs">
            Import Statement Rows
          </button>
          {importMsg && (
            <span role="status" className="text-xs text-[var(--text-muted)]">
              {importMsg}
            </span>
          )}
        </div>
      </section>
    </div>
  );
}
