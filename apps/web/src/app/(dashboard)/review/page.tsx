'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  formatMinorUnits,
  ManualResolutionAction,
  VerificationStatus,
  type IncomingTransaction,
  type PaymentSubmission,
} from '@trxverified/shared';
import { StatusBadge } from '@/components/StatusBadge';

export default function ManualReviewPage() {
  const [queue, setQueue] = useState<PaymentSubmission[]>([]);
  const [unmatchedIncoming, setUnmatchedIncoming] = useState<IncomingTransaction[]>([]);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [incomingSelections, setIncomingSelections] = useState<Record<string, string>>({});
  const [amountOverrides, setAmountOverrides] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadQueue = useCallback(async () => {
    const [nr, dup, pend, unm] = await Promise.all([
      fetch(`/api/submissions?status=${VerificationStatus.NEEDS_REVIEW}&limit=100`).then((r) => r.json()),
      fetch(`/api/submissions?status=${VerificationStatus.DUPLICATE}&limit=100`).then((r) => r.json()),
      fetch(`/api/submissions?status=${VerificationStatus.PENDING}&limit=100`).then((r) => r.json()),
      fetch(`/api/incoming-transactions?status=${VerificationStatus.UNMATCHED}&limit=100`).then((r) =>
        r.json()
      ),
    ]);

    const merged: PaymentSubmission[] = [
      ...(nr.success ? nr.data.items : []),
      ...(dup.success ? dup.data.items : []),
      ...(pend.success ? pend.data.items : []),
    ];
    setQueue(merged);
    if (unm.success) {
      setUnmatchedIncoming(unm.data.items);
    }
  }, []);

  useEffect(() => {
    loadQueue();
  }, [loadQueue]);

  async function resolveCase(subId: string, action: ManualResolutionAction) {
    setFeedback(null);
    const reason = (reasons[subId] ?? '').trim();
    if (reason.length < 3) {
      setFeedback('A mandatory audit reason (at least 3 characters) is required.');
      return;
    }

    const selectedIncomingId = (incomingSelections[subId] ?? '').trim();
    const overrideAmt = (amountOverrides[subId] ?? '').trim();

    const payload: Record<string, unknown> = { action, reason };
    if (selectedIncomingId) payload.incomingTransactionId = selectedIncomingId;
    if (overrideAmt) payload.verifiedAmount = overrideAmt;

    const res = await fetch(`/api/admin/verifications/${subId}/resolve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const json = await res.json();
    if (!json.success) {
      setFeedback(json.error?.message ?? 'Resolution failed');
      return;
    }
    setFeedback(`Updated submission to ${json.data.submissionStatus} (audit log recorded).`);
    loadQueue();
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Manual Review Queue</h1>
        <p className="text-sm text-[var(--text-muted)]">
          Resolve uncertain, mismatched, or duplicate claims. Link unmatched incoming events to fix user TRX typos; every action creates an immutable audit log.
        </p>
      </div>

      {feedback && (
        <div className="rounded-lg border border-teal-500/30 bg-teal-500/10 px-4 py-2.5 text-sm">
          {feedback}
        </div>
      )}

      <div className="space-y-4">
        {queue.length === 0 ? (
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 text-sm text-[var(--text-muted)]">
            No pending or flagged submissions require manual review.
          </div>
        ) : (
          queue.map((item) => (
            <div
              key={item.id}
              className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-mono text-xs font-semibold">{item.submission_id}</span>
                  <h3 className="text-base font-bold">
                    {item.name} — {item.provider} (৳ {formatMinorUnits(item.submitted_amount)})
                  </h3>
                  <p className="text-xs text-[var(--text-muted)]">
                    TRX: {item.submitted_trx_id || 'MISSING'} | Sender:{' '}
                    {item.sender_number ?? 'N/A'} | Claimed Receiver:{' '}
                    {item.claimed_receiver_account ?? 'N/A'}
                  </p>
                </div>
                <StatusBadge status={item.verification_status} />
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <select
                  aria-label="Link unmatched incoming transaction"
                  value={incomingSelections[item.id] ?? ''}
                  onChange={(e) =>
                    setIncomingSelections((prev) => ({ ...prev, [item.id]: e.target.value }))
                  }
                  className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs"
                >
                  <option value="">
                    Link Unmatched Incoming Event (optional — {unmatchedIncoming.length} available)
                  </option>
                  {unmatchedIncoming.map((tx) => (
                    <option key={tx.id} value={tx.id}>
                      {tx.provider} | TRX={tx.trx_id ?? 'N/A'} | ৳{' '}
                      {tx.received_amount !== null ? formatMinorUnits(tx.received_amount) : 'N/A'} |{' '}
                      Sender={tx.sender_number ?? 'N/A'}
                    </option>
                  ))}
                </select>

                <input
                  type="text"
                  aria-label="Override verified amount"
                  value={amountOverrides[item.id] ?? ''}
                  onChange={(e) =>
                    setAmountOverrides((prev) => ({ ...prev, [item.id]: e.target.value }))
                  }
                  placeholder="Optional verified amount override in BDT (e.g. 400.00)"
                  className="rounded-lg border border-[var(--border)] bg-transparent px-3 py-2 text-xs"
                />
              </div>

              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="text"
                  value={reasons[item.id] ?? ''}
                  onChange={(e) =>
                    setReasons((prev) => ({ ...prev, [item.id]: e.target.value }))
                  }
                  placeholder="Mandatory audit reason (e.g. Verified against bank statement)"
                  className="flex-1 rounded-lg border border-[var(--border)] bg-transparent px-3 py-2 text-sm"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => resolveCase(item.id, ManualResolutionAction.CONFIRM)}
                    className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
                  >
                    Confirm
                  </button>
                  <button
                    type="button"
                    onClick={() => resolveCase(item.id, ManualResolutionAction.REJECT)}
                    className="rounded-lg bg-rose-600 px-3 py-2 text-xs font-semibold text-white hover:bg-rose-500"
                  >
                    Reject
                  </button>
                  <button
                    type="button"
                    onClick={() => resolveCase(item.id, ManualResolutionAction.RESOLVE_DUPLICATE)}
                    className="rounded-lg bg-purple-600 px-3 py-2 text-xs font-semibold text-white hover:bg-purple-500"
                  >
                    Resolve Duplicate
                  </button>
                  <button
                    type="button"
                    onClick={() => resolveCase(item.id, ManualResolutionAction.RERUN_MATCH)}
                    className="rounded-lg border border-[var(--border)] px-3 py-2 text-xs font-semibold hover:bg-[var(--surface-muted)]"
                  >
                    Re-run Match
                  </button>
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
