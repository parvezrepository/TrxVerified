'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Check,
  RefreshCw,
  SkipForward,
  Split,
  XCircle,
} from 'lucide-react';
import {
  ManualResolutionAction,
  VerificationStatus,
  type IncomingTransaction,
  type PaymentOrder,
  type PaymentSubmission,
} from '@trxverified/shared';
import { StatusBadge } from '@/components/StatusBadge';
import { QUEUE_COUNT_EVENT } from '@/components/ui/ThemeContext';
import { invalidateDashboardSummaryCache } from '@/lib/client/summary-cache';
import { formatBdtLakh } from '@/lib/format-money';
import { MOCK_REVIEW_SUBMISSIONS, MOCK_UNMATCHED_INCOMING } from '@/lib/mock-data';

export default function ManualReviewPage() {
  const [queue, setQueue] = useState<PaymentSubmission[]>([]);
  const [unmatchedIncoming, setUnmatchedIncoming] = useState<IncomingTransaction[]>([]);
  const [ordersById, setOrdersById] = useState<Record<string, PaymentOrder>>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [usingMockFallback, setUsingMockFallback] = useState(false);

  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [incomingSelections, setIncomingSelections] = useState<Record<string, string>>({});
  const [amountOverrides, setAmountOverrides] = useState<Record<string, string>>({});
  const [copiedTrx, setCopiedTrx] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadQueue = useCallback(async () => {
    try {
      const [subsRes, unm, ord] = await Promise.all([
        fetch(
          `/api/submissions?statuses=${VerificationStatus.NEEDS_REVIEW},${VerificationStatus.DUPLICATE},${VerificationStatus.PENDING}&limit=200`
        ).then((r) => r.json()),
        fetch(`/api/incoming-transactions?status=${VerificationStatus.UNMATCHED}&limit=100`).then(
          (r) => r.json()
        ),
        fetch('/api/admin/orders').then((r) => r.json()).catch(() => null),
      ]);

      const merged: PaymentSubmission[] = subsRes.success ? subsRes.data.items : [];

      if (merged.length > 0) {
        const firstId = merged[0]?.id ?? null;
        setQueue(merged);
        setSelectedId((curr) => (curr && merged.some((m) => m.id === curr) ? curr : firstId));
        setUsingMockFallback(false);
        window.dispatchEvent(
          new CustomEvent(QUEUE_COUNT_EVENT, { detail: { count: merged.length } })
        );
      } else {
        setQueue([]);
        setSelectedId(null);
        setUsingMockFallback(false);
        window.dispatchEvent(new CustomEvent(QUEUE_COUNT_EVENT, { detail: { count: 0 } }));
      }

      if (unm.success) {
        setUnmatchedIncoming(unm.data.items);
      }
      if (ord?.success && Array.isArray(ord.data?.items)) {
        const map: Record<string, PaymentOrder> = {};
        for (const o of ord.data.items as PaymentOrder[]) {
          map[o.id] = o;
        }
        setOrdersById(map);
      }
    } catch {
      // Offline / preview fallback cleanly isolated to mock-data.ts
      setQueue(MOCK_REVIEW_SUBMISSIONS);
      setUnmatchedIncoming(MOCK_UNMATCHED_INCOMING);
      setSelectedId(MOCK_REVIEW_SUBMISSIONS[0]?.id ?? null);
      setUsingMockFallback(true);
    }
  }, []);

  useEffect(() => {
    loadQueue();
  }, [loadQueue]);

  const activeItem = useMemo(
    () => queue.find((item) => item.id === selectedId) ?? queue[0] ?? null,
    [queue, selectedId]
  );

  const selectedIncoming = useMemo(() => {
    if (!activeItem) return null;
    const chosenId = incomingSelections[activeItem.id];
    if (chosenId) {
      return unmatchedIncoming.find((t) => t.id === chosenId) ?? null;
    }
    // Auto-surface closest candidate matching TRX or sender if available
    const normSubTrx = (activeItem.submitted_trx_id || '').trim().toUpperCase();
    return (
      unmatchedIncoming.find(
        (t) =>
          (t.trx_id && normSubTrx && t.trx_id.toUpperCase() === normSubTrx) ||
          (t.sender_number &&
            activeItem.sender_number &&
            t.sender_number === activeItem.sender_number)
      ) ?? null
    );
  }, [activeItem, incomingSelections, unmatchedIncoming]);

  const duplicateClaimant = useMemo(() => {
    if (!activeItem || activeItem.verification_status !== VerificationStatus.DUPLICATE) {
      return null;
    }
    const normTrx = (activeItem.submitted_trx_id || '').trim().toUpperCase();
    if (!normTrx) return null;
    return (
      queue.find(
        (other) =>
          other.id !== activeItem.id &&
          (other.submitted_trx_id || '').trim().toUpperCase() === normTrx
      ) ?? null
    );
  }, [activeItem, queue]);

  function advanceNext(currentId: string) {
    if (queue.length <= 1) {
      setSelectedId(null);
      return;
    }
    const idx = queue.findIndex((i) => i.id === currentId);
    const next = queue[(idx + 1) % queue.length];
    setSelectedId(next?.id ?? null);
  }

  async function resolveCase(
    subId: string,
    action: ManualResolutionAction,
    requirePartialAmount = false
  ) {
    setFeedback(null);
    const reason = (reasons[subId] ?? '').trim();
    if (reason.length < 3) {
      setFeedback({
        type: 'err',
        text: 'A mandatory audit reason (at least 3 characters) is required.',
      });
      return;
    }

    const overrideAmt = (amountOverrides[subId] ?? '').trim();
    if (requirePartialAmount && !overrideAmt) {
      setFeedback({
        type: 'err',
        text: 'Enter the verified partial amount in BDT before marking as Partial.',
      });
      return;
    }

    if (usingMockFallback) {
      setQueue((prev) => {
        const remaining = prev.filter((p) => p.id !== subId);
        setSelectedId(remaining[0]?.id ?? null);
        window.dispatchEvent(
          new CustomEvent(QUEUE_COUNT_EVENT, { detail: { count: remaining.length } })
        );
        return remaining;
      });
      setFeedback({ type: 'ok', text: `Preview resolution (${action}) applied.` });
      return;
    }

    const selectedIncomingId = (incomingSelections[subId] ?? '').trim();
    const payload: Record<string, unknown> = { action, reason };
    if (selectedIncomingId) payload.incomingTransactionId = selectedIncomingId;
    if (overrideAmt) payload.verifiedAmount = overrideAmt;

    setSubmitting(true);
    try {
      const res = await fetch(`/api/admin/verifications/${subId}/resolve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!json.success) {
        setFeedback({ type: 'err', text: json.error?.message ?? 'Resolution failed' });
        return;
      }
      setFeedback({
        type: 'ok',
        text: `Updated submission to ${json.data.submissionStatus} (audit log recorded).`,
      });
      invalidateDashboardSummaryCache();

      const resolvedStatus = json.data.submissionStatus as VerificationStatus;
      const leavesQueue =
        resolvedStatus === VerificationStatus.VERIFIED ||
        resolvedStatus === VerificationStatus.REJECTED;

      if (leavesQueue) {
        setQueue((prev) => {
          const remaining = prev.filter((item) => item.id !== subId);
          setSelectedId((curr) => (curr === subId ? (remaining[0]?.id ?? null) : curr));
          window.dispatchEvent(
            new CustomEvent(QUEUE_COUNT_EVENT, { detail: { count: remaining.length } })
          );
          return remaining;
        });
        if (selectedIncomingId) {
          setUnmatchedIncoming((prev) => prev.filter((tx) => tx.id !== selectedIncomingId));
        }
        void loadQueue();
      } else {
        await loadQueue();
      }
    } finally {
      setSubmitting(false);
    }
  }

  function copyClaimTrx(trx: string) {
    if (!trx) return;
    navigator.clipboard?.writeText(trx).catch(() => {});
    setCopiedTrx(true);
    window.setTimeout(() => setCopiedTrx(false), 1400);
  }

  // Compute Claim vs Proof mismatch flags (rendered as translucent amber wash + warning icon, never red)
  const linkedOrder = activeItem?.order_id ? ordersById[activeItem.order_id] : null;
  const trxMismatch =
    Boolean(activeItem && selectedIncoming?.trx_id) &&
    (activeItem?.submitted_trx_id || '').trim().toUpperCase() !==
      (selectedIncoming?.trx_id || '').trim().toUpperCase();
  const providerMismatch =
    Boolean(activeItem && selectedIncoming) &&
    activeItem?.provider !== selectedIncoming?.provider;
  const amountMismatch =
    Boolean(activeItem && selectedIncoming?.received_amount !== null && selectedIncoming) &&
    activeItem?.submitted_amount !== selectedIncoming?.received_amount;
  const phoneMismatch =
    Boolean(activeItem?.sender_number && selectedIncoming?.sender_number) &&
    activeItem?.sender_number !== selectedIncoming?.sender_number;

  return (
    <div className="space-y-5">
      <header className="trx-enter flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-[-0.02em]">Manual Review Queue</h1>
          <p className="text-sm text-[var(--text-muted)]">
            Compare submitted claims against incoming SMS/statement proofs. Every resolution writes
            an immutable audit entry.
          </p>
        </div>
        <span className="trx-panel-sub px-3 py-1.5 font-mono text-xs font-semibold tabular-nums text-[var(--text)]">
          {queue.length} in queue
        </span>
      </header>

      {feedback && (
        <div
          role="alert"
          className={`trx-panel px-4 py-3 text-sm ${
            feedback.type === 'err'
              ? 'border-amber-500/45 bg-amber-500/12 text-amber-800 dark:text-amber-200'
              : 'border-emerald-500/40 bg-emerald-500/12 text-emerald-800 dark:text-emerald-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {queue.length === 0 || !activeItem ? (
        <div className="trx-panel p-8 text-center text-sm text-[var(--text-muted)]">
          No pending or flagged submissions require manual review.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Left Queue Rail */}
          <aside
            aria-label="Flagged claims queue"
            className="trx-panel flex max-h-[680px] flex-col overflow-hidden lg:col-span-4"
          >
            <div className="border-b border-[var(--border)] px-4 py-3">
              <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Pending &amp; Flagged Claims ({queue.length})
              </p>
            </div>
            <div className="divide-y divide-[var(--border)] overflow-y-auto">
              {queue.map((item) => {
                const isSelected = item.id === activeItem.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedId(item.id)}
                    className={`w-full px-4 py-3.5 text-left transition-colors duration-[120ms] ${
                      isSelected
                        ? 'bg-[var(--accent)]/12 border-l-2 border-l-[var(--accent)]'
                        : 'hover:bg-[var(--surface-muted)]/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-semibold">{item.name}</span>
                      <StatusBadge status={item.verification_status} />
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
                      <span className="font-mono truncate">
                        {item.submitted_trx_id || 'MISSING TRX'}
                      </span>
                      <span className="font-semibold tabular-nums text-[var(--text)]">
                        {formatBdtLakh(item.submitted_amount)}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </aside>

          {/* Right Claim vs Proof Compare Panel */}
          <section className="trx-panel space-y-5 p-5 lg:col-span-8">
            {/* Case Header */}
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border)] pb-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-semibold text-[var(--accent)]">
                    {activeItem.submission_id}
                  </span>
                  <StatusBadge status={activeItem.verification_status} />
                </div>
                <h2 className="mt-1 text-xl font-bold tracking-tight">{activeItem.name}</h2>
                <p className="mt-0.5 font-mono text-xs text-[var(--text-muted)]">
                  Submitted {new Date(activeItem.submitted_at).toLocaleString()}
                </p>
              </div>

              <button
                type="button"
                onClick={() => advanceNext(activeItem.id)}
                className="trx-btn px-3 py-1.5 text-xs"
              >
                <SkipForward className="h-3.5 w-3.5" />
                <span>Skip</span>
              </button>
            </div>

            {/* Duplicate TRX Alert Strip */}
            {activeItem.verification_status === VerificationStatus.DUPLICATE && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-sky-500/40 bg-sky-500/12 px-4 py-3 text-xs text-sky-900 dark:text-sky-200"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-sky-500" />
                <div>
                  <span className="font-semibold">Duplicate TRX Claim Detected:</span> TRX{' '}
                  <span className="font-mono font-semibold">
                    {activeItem.submitted_trx_id || 'N/A'}
                  </span>{' '}
                  is also claimed by{' '}
                  <span className="font-semibold">
                    {duplicateClaimant
                      ? `${duplicateClaimant.name} (${duplicateClaimant.submission_id})`
                      : 'an earlier verified or pending submission'}
                  </span>
                  .
                </div>
              </div>
            )}

            {/* Side-by-Side Comparison Matrix */}
            <div className="space-y-2.5">
              <div className="grid grid-cols-12 gap-2 px-3 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                <div className="col-span-3">Field</div>
                <div className="col-span-4">Submitted Claim</div>
                <div className="col-span-5">Incoming Proof</div>
              </div>

              {[
                {
                  field: 'TRX ID',
                  mismatch: trxMismatch || !activeItem.submitted_trx_id,
                  claim: (
                    <span className="inline-flex items-center gap-1.5 font-mono text-xs">
                      <span>{activeItem.submitted_trx_id || 'MISSING'}</span>
                      {activeItem.submitted_trx_id && (
                        <button
                          type="button"
                          onClick={() => copyClaimTrx(activeItem.submitted_trx_id)}
                          aria-label="Copy claimed TRX ID"
                          className="text-[var(--text-faint)] hover:text-[var(--accent)]"
                        >
                          {copiedTrx ? (
                            <Check className="h-3.5 w-3.5 text-[var(--accent)]" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </button>
                      )}
                    </span>
                  ),
                  proof: (
                    <span className="font-mono text-xs">
                      {selectedIncoming?.trx_id ?? 'No incoming proof selected'}
                    </span>
                  ),
                },
                {
                  field: 'Provider',
                  mismatch: providerMismatch,
                  claim: <span className="font-mono text-xs">{activeItem.provider}</span>,
                  proof: (
                    <span className="font-mono text-xs">
                      {selectedIncoming?.provider ?? '—'}
                    </span>
                  ),
                },
                {
                  field: 'Amount',
                  mismatch: amountMismatch,
                  claim: (
                    <div className="space-y-0.5 text-xs">
                      <div className="font-semibold tabular-nums">
                        {formatBdtLakh(activeItem.submitted_amount)}
                      </div>
                      {linkedOrder && (
                        <div className="font-mono text-[11px] text-[var(--text-muted)]">
                          Expected {formatBdtLakh(linkedOrder.total_amount)} · Due{' '}
                          {formatBdtLakh(linkedOrder.due_amount)}
                        </div>
                      )}
                    </div>
                  ),
                  proof: (
                    <span className="font-semibold tabular-nums text-xs">
                      {selectedIncoming && selectedIncoming.received_amount !== null
                        ? formatBdtLakh(selectedIncoming.received_amount)
                        : '—'}
                    </span>
                  ),
                },
                {
                  field: 'Phone',
                  mismatch: phoneMismatch,
                  claim: (
                    <span className="font-mono text-xs">
                      {activeItem.sender_number ?? activeItem.customer_phone ?? 'N/A'}
                    </span>
                  ),
                  proof: (
                    <span className="font-mono text-xs">
                      {selectedIncoming?.sender_number ?? '—'}
                    </span>
                  ),
                },
                {
                  field: 'Sheet Row',
                  mismatch: false,
                  claim: (
                    <span className="font-mono text-xs text-[var(--text-muted)]">
                      {activeItem.google_sheet_tab ?? 'Form Responses'} ·{' '}
                      {activeItem.google_sheet_row_reference ?? 'N/A'}
                    </span>
                  ),
                  proof: (
                    <span className="font-mono text-xs text-[var(--text-muted)]">
                      {selectedIncoming
                        ? `${selectedIncoming.source_type} (${selectedIncoming.event_id.slice(0, 14)})`
                        : 'Unlinked'}
                    </span>
                  ),
                },
              ].map((row) => (
                <div
                  key={row.field}
                  className={`grid grid-cols-1 gap-2 rounded-xl border px-3.5 py-2.5 sm:grid-cols-12 sm:items-center ${
                    row.mismatch
                      ? 'border-amber-500/45 bg-amber-500/12'
                      : 'border-[var(--border)] bg-[var(--surface-muted)]/60'
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-muted)] sm:col-span-3">
                    {row.mismatch && (
                      <AlertTriangle
                        className="h-3.5 w-3.5 shrink-0 text-amber-500"
                        aria-label="Field mismatch"
                      />
                    )}
                    <span>{row.field}</span>
                  </div>
                  <div className="sm:col-span-4">{row.claim}</div>
                  <div className="sm:col-span-5">{row.proof}</div>
                </div>
              ))}
            </div>

            {/* Proof Linker & Partial Override */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                  Link Unmatched Incoming Proof
                </label>
                <select
                  aria-label="Link unmatched incoming transaction"
                  value={incomingSelections[activeItem.id] ?? ''}
                  onChange={(e) =>
                    setIncomingSelections((prev) => ({
                      ...prev,
                      [activeItem.id]: e.target.value,
                    }))
                  }
                  className="trx-input w-full px-3 py-2 text-xs"
                >
                  <option value="">
                    Auto / Select Unmatched Event ({unmatchedIncoming.length} available)
                  </option>
                  {unmatchedIncoming.map((tx) => (
                    <option key={tx.id} value={tx.id}>
                      {tx.provider} · TRX={tx.trx_id ?? 'N/A'} ·{' '}
                      {tx.received_amount !== null ? formatBdtLakh(tx.received_amount) : 'N/A'} ·{' '}
                      {tx.sender_number ?? 'N/A'}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                  Verified Amount Override (BDT)
                </label>
                <input
                  type="text"
                  aria-label="Override verified amount"
                  value={amountOverrides[activeItem.id] ?? ''}
                  onChange={(e) =>
                    setAmountOverrides((prev) => ({ ...prev, [activeItem.id]: e.target.value }))
                  }
                  placeholder="Optional partial/verified amount (e.g. 400.00)"
                  className="trx-input w-full px-3 py-2 text-xs"
                />
              </div>
            </div>

            {/* Operator Note & Resolution Actions */}
            <div className="space-y-3 border-t border-[var(--border)] pt-4">
              <div>
                <label className="mb-1 block font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                  Mandatory Operator Audit Note
                </label>
                <input
                  type="text"
                  value={reasons[activeItem.id] ?? ''}
                  onChange={(e) =>
                    setReasons((prev) => ({ ...prev, [activeItem.id]: e.target.value }))
                  }
                  placeholder="e.g. Verified bKash TRX typo against SMS event or bank statement"
                  className="trx-input w-full px-3.5 py-2.5 text-sm"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() =>
                    resolveCase(
                      activeItem.id,
                      activeItem.verification_status === VerificationStatus.DUPLICATE
                        ? ManualResolutionAction.RESOLVE_DUPLICATE
                        : ManualResolutionAction.CONFIRM
                    )
                  }
                  className="trx-cta px-4 py-2 text-xs disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Approve &amp; Verify</span>
                </button>

                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => resolveCase(activeItem.id, ManualResolutionAction.CONFIRM, true)}
                  className="trx-btn border-amber-500/40 bg-amber-500/12 px-3.5 py-2 text-xs text-amber-800 dark:text-amber-200 disabled:opacity-50"
                >
                  <Split className="h-3.5 w-3.5" />
                  <span>Mark Partial</span>
                </button>

                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => resolveCase(activeItem.id, ManualResolutionAction.REJECT)}
                  className="trx-btn border-rose-500/40 bg-rose-500/12 px-3.5 py-2 text-xs text-rose-700 dark:text-rose-200 disabled:opacity-50"
                >
                  <XCircle className="h-3.5 w-3.5" />
                  <span>Reject Claim</span>
                </button>

                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => resolveCase(activeItem.id, ManualResolutionAction.RERUN_MATCH)}
                  className="trx-btn px-3.5 py-2 text-xs disabled:opacity-50"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Re-run Match</span>
                </button>
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
