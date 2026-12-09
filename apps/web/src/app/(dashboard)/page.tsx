'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Check, Copy, RotateCcw } from 'lucide-react';
import type { PaymentSubmission } from '@trxverified/shared';
import { StatusBadge } from '@/components/StatusBadge';
import {
  LEDGER_SPLASH_EVENT,
  LiquidLedger,
  type LiquidLedgerHandle,
} from '@/components/ui/LiquidLedger';
import { QUEUE_COUNT_EVENT, useThemeMode } from '@/components/ui/ThemeContext';
import {
  fetchDashboardSummaryCached,
  invalidateDashboardSummaryCache,
} from '@/lib/client/summary-cache';
import { formatBdtLakh } from '@/lib/format-money';
import type { AttentionPreviewItem } from '@/lib/mock-data';
import type { DashboardSummaryData } from '@/lib/services/dashboard-service';

export default function DashboardOverviewPage() {
  const { isLiquid } = useThemeMode();
  const ledgerRef = useRef<LiquidLedgerHandle | null>(null);
  const [summary, setSummary] = useState<DashboardSummaryData | null>(null);
  const [attentionRows, setAttentionRows] = useState<AttentionPreviewItem[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resetting, setResetting] = useState(false);

  const loadOverview = useCallback(async () => {
    try {
      const [sumJson, subJson] = await Promise.all([
        fetchDashboardSummaryCached(),
        fetch('/api/submissions?limit=5').then((res) => res.json()).catch(() => null),
      ]);
      if (sumJson.success) {
        setSummary(sumJson.data);
        const ov = sumJson.data?.overview;
        if (ov) {
          window.dispatchEvent(
            new CustomEvent(QUEUE_COUNT_EVENT, {
              detail: {
                count:
                  (ov.needsReviewTransactions ?? 0) +
                  (ov.duplicateTransactions ?? 0) +
                  (ov.pendingTransactions ?? 0),
              },
            })
          );
        }
      } else {
        setError(sumJson.error?.message ?? 'Failed to load summary');
      }

      if (subJson?.success && Array.isArray(subJson.data?.items) && subJson.data.items.length > 0) {
        const mapped: AttentionPreviewItem[] = (subJson.data.items as PaymentSubmission[])
          .slice(0, 5)
          .map((sub) => ({
            id: sub.id,
            submissionId: sub.submission_id,
            payerName: sub.name,
            trxId: sub.submitted_trx_id || 'MISSING',
            provider: sub.provider,
            amountMinor: sub.submitted_amount,
            status: sub.verification_status,
          }));
        setAttentionRows(mapped);
      } else {
        setAttentionRows([]);
      }
    } catch {
      setError('Unable to reach dashboard summary API');
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  async function handleResetLedger() {
    if (typeof window === 'undefined') return;
    const typed = window.prompt(
      'Reset all submissions, incoming events, orders, and sync jobs to 0?\n(Projects, Receiving Accounts, and Android Devices will NOT be deleted.)\n\nType RESET to confirm:'
    );
    if (typed !== 'RESET') return;

    setResetting(true);
    try {
      const res = await fetch('/api/admin/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmText: 'RESET' }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        window.alert(json.error?.message ?? 'Failed to reset ledger data');
        return;
      }
      invalidateDashboardSummaryCache();
      await loadOverview();
    } finally {
      setResetting(false);
    }
  }

  function copyTrx(trxId: string, rowId: string) {
    if (!trxId || trxId === 'MISSING') return;
    navigator.clipboard?.writeText(trxId).catch(() => {});
    setCopiedId(rowId);
    window.setTimeout(() => {
      setCopiedId((curr) => (curr === rowId ? null : curr));
    }, 1500);
  }

  function handlePrimaryCtaClick() {
    ledgerRef.current?.splash(0.82, 16);
    window.dispatchEvent(new CustomEvent(LEDGER_SPLASH_EVENT));
  }

  if (error) {
    return (
      <div
        role="alert"
        className="trx-panel border-rose-500/40 bg-rose-500/10 p-4 text-sm text-rose-700 dark:text-rose-200"
      >
        {error}
      </div>
    );
  }

  if (!summary) {
    return (
      <div className="trx-panel p-6 text-sm text-[var(--text-muted)]">
        Loading authoritative metrics...
      </div>
    );
  }

  const statTiles = [
    { label: 'Total Orders', value: summary.overview.totalOrders, href: '/orders' },
    { label: 'Total Submissions', value: summary.overview.totalSubmissions, href: '/submissions' },
    { label: 'Incoming Events', value: summary.overview.totalIncomingTransactions, href: '/incoming' },
    { label: 'Verified Payments', value: summary.overview.verifiedTransactions, href: '/submissions' },
    { label: 'Pending Verification', value: summary.overview.pendingTransactions, href: '/review' },
    { label: 'Needs Review', value: summary.overview.needsReviewTransactions, href: '/review' },
    { label: 'Duplicate Claims', value: summary.overview.duplicateTransactions, href: '/review' },
    { label: 'Unmatched Incoming', value: summary.overview.unmatchedIncomingTransactions, href: '/incoming' },
  ];

  const reviewTotal =
    summary.overview.needsReviewTransactions +
    summary.overview.duplicateTransactions +
    summary.overview.pendingTransactions;

  const syncTotal = summary.sync.syncedCount + summary.sync.pendingCount + summary.sync.failedCount;
  const syncedPct = syncTotal > 0 ? Math.round((summary.sync.syncedCount / syncTotal) * 100) : 0;
  const pendingPct = syncTotal > 0 ? Math.round((summary.sync.pendingCount / syncTotal) * 100) : 0;
  const failedPct =
    syncTotal > 0 && summary.sync.failedCount > 0 ? Math.max(0, 100 - syncedPct - pendingPct) : 0;

  return (
    <div className="space-y-5">
      {/* Header */}
      <header className="trx-enter flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-[-0.02em]">Operations Overview</h1>
          <p className="text-sm text-[var(--text-muted)]">
            Live verification &amp; reconciliation state · 72h matching window
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="trx-panel-sub inline-flex items-center gap-2 px-3 py-1.5 font-mono text-xs text-[var(--text-muted)]">
            <span className="relative flex h-2 w-2">
              <span className="trx-live-ring absolute inline-flex h-full w-full rounded-full bg-[var(--accent)]" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-[var(--accent)]" />
            </span>
            <span>PostgreSQL Live</span>
          </div>

          <button
            type="button"
            disabled={resetting}
            onClick={handleResetLedger}
            className="trx-btn border-rose-500/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300 disabled:opacity-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>{resetting ? 'Resetting...' : 'Reset Totals'}</span>
          </button>

          <Link
            href="/review"
            onClick={handlePrimaryCtaClick}
            className="trx-cta px-4 py-2 text-sm"
          >
            <span>Open Manual Review ({reviewTotal})</span>
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </header>

      {/* Signature Liquid Ledger Strip */}
      <div className="trx-enter" style={{ animationDelay: '45ms' }}>
        <LiquidLedger
          ref={ledgerRef}
          totalExpectedMinor={summary.financial.totalExpectedMinor}
          totalVerifiedMinor={summary.financial.totalVerifiedMinor}
          totalDueMinor={summary.financial.totalDueMinor}
          partiallyPaidMinor={summary.financial.partiallyPaidMinor}
          overpaidMinor={summary.financial.overpaidMinor}
          isLiquid={isLiquid}
        />
      </div>

      {/* 4x2 Pipeline Glass Tiles (numbers only, zero decorative icon boxes) */}
      <section
        aria-label="Pipeline metrics"
        className="trx-enter grid grid-cols-2 gap-3.5 sm:grid-cols-4"
        style={{ animationDelay: '90ms' }}
      >
        {statTiles.map((tile) => (
          <Link
            key={tile.label}
            href={tile.href}
            className="trx-panel block p-4 hover:border-[var(--accent)]/50"
          >
            <p className="text-xs font-medium text-[var(--text-muted)]">{tile.label}</p>
            <p className="mt-2.5 text-2xl font-bold tabular-nums tracking-tight">
              {tile.value}
            </p>
          </Link>
        ))}
      </section>

      {/* Operational Split: Sync Health + Attention Queue Preview */}
      <div
        className="trx-enter grid grid-cols-1 gap-4 lg:grid-cols-12"
        style={{ animationDelay: '135ms' }}
      >
        {/* Left: Sheets Sync Health */}
        <section className="trx-panel flex flex-col justify-between p-5 lg:col-span-5">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold tracking-tight">
                  Google Sheets Sync Health
                </h2>
                <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                  Failed writes queue safely without blocking database commits.
                </p>
              </div>
              <Link
                href="/sync"
                className="shrink-0 font-mono text-xs font-semibold text-[var(--accent)] hover:underline"
              >
                Manage →
              </Link>
            </div>

            {/* Flowing Wave Progress Bar */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between font-mono text-[11px] text-[var(--text-muted)]">
                <span>Delivery Rate</span>
                <span className="tabular-nums text-[var(--text)]">{syncedPct}% Synced</span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--surface-muted)]">
                <div className="flex h-full w-full">
                  <div
                    className="trx-sync-wave h-full transition-all duration-300"
                    style={{ width: `${syncedPct}%` }}
                  />
                  {pendingPct > 0 && (
                    <div
                      className="h-full bg-amber-500/75"
                      style={{ width: `${pendingPct}%` }}
                    />
                  )}
                  {failedPct > 0 && (
                    <div
                      className="h-full bg-rose-500/75"
                      style={{ width: `${failedPct}%` }}
                    />
                  )}
                </div>
              </div>
            </div>

            {/* Sync Breakdown Rows */}
            <div className="divide-y divide-[var(--border)]">
              <div className="flex items-center justify-between py-2.5 text-sm">
                <span className="text-[var(--text-muted)]">Synchronized Rows</span>
                <StatusBadge status="SYNCED" label={`Synced: ${summary.sync.syncedCount}`} />
              </div>
              <div className="flex items-center justify-between py-2.5 text-sm">
                <span className="text-[var(--text-muted)]">Retry Queue</span>
                <StatusBadge
                  status="PENDING_SYNC"
                  label={`Pending: ${summary.sync.pendingCount}`}
                />
              </div>
              <div className="flex items-center justify-between py-2.5 text-sm">
                <span className="text-[var(--text-muted)]">Failed Attempts</span>
                <StatusBadge status="FAILED" label={`Failed: ${summary.sync.failedCount}`} />
              </div>
            </div>
          </div>
        </section>

        {/* Right: Attention Queue Preview */}
        <section className="trx-panel p-5 lg:col-span-7">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold tracking-tight">Attention Queue Preview</h2>
              <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                Latest payment claims from Supabase.
              </p>
            </div>
            <Link
              href="/submissions"
              className="font-mono text-xs font-semibold text-[var(--accent)] hover:underline"
            >
              View All →
            </Link>
          </div>

          {attentionRows.length === 0 ? (
            <div className="trx-panel-sub px-4 py-6 text-center text-xs text-[var(--text-muted)]">
              No submissions recorded yet. Incoming Google Form claims will appear here
              automatically.
            </div>
          ) : (
            <div className="divide-y divide-[var(--border)]">
              {attentionRows.map((row) => {
              const isCopied = copiedId === row.id;
              return (
                <div
                  key={row.id}
                  className="group flex flex-wrap items-center justify-between gap-3 py-3 transition-colors duration-[120ms] hover:bg-[var(--surface-muted)]/60 rounded-lg px-2 -mx-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-semibold">{row.payerName}</span>
                      <span className="rounded-md border border-[var(--border)] bg-[var(--surface-muted)] px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase text-[var(--text-muted)]">
                        {row.provider}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 font-mono text-xs text-[var(--text-muted)]">
                      <span>{row.trxId}</span>
                      {row.trxId !== 'MISSING' && (
                        <button
                          type="button"
                          onClick={() => copyTrx(row.trxId, row.id)}
                          className="inline-flex items-center rounded p-0.5 text-[var(--text-faint)] opacity-70 transition-opacity hover:text-[var(--accent)] group-hover:opacity-100"
                          aria-label={`Copy TRX ID ${row.trxId}`}
                        >
                          {isCopied ? (
                            <Check className="h-3.5 w-3.5 text-[var(--accent)]" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    <span className="text-right text-sm font-semibold tabular-nums">
                      {formatBdtLakh(row.amountMinor)}
                    </span>
                    <StatusBadge status={row.status} />
                  </div>
                </div>
              );
            })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
