'use client';

import { Suspense, useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { PaymentProvider } from '@trxverified/shared';
import { StatusBadge } from '@/components/StatusBadge';
import { BrandLogo } from '@/components/ui/BrandLogo';

interface PublicStatusResult {
  found: boolean;
  submissionId?: string;
  projectCode?: string | null;
  projectName?: string | null;
  provider?: string;
  verificationStatus?: string;
  submittedAmount?: string;
  verifiedAmount?: string;
  quantity?: number;
  submittedAt?: string;
  verifiedAt?: string | null;
  statusMessage?: string;
}

function StatusLookupInner() {
  const searchParams = useSearchParams();
  const initialSubId = searchParams.get('submissionId') ?? '';

  const [mode, setMode] = useState<'SUBMISSION_ID' | 'TRX_ID'>(
    initialSubId ? 'SUBMISSION_ID' : 'SUBMISSION_ID'
  );
  const [submissionId, setSubmissionId] = useState(initialSubId);
  const [provider, setProvider] = useState<PaymentProvider>(PaymentProvider.BKASH);
  const [trxId, setTrxId] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PublicStatusResult | null>(null);

  const performLookup = useCallback(async (params: URLSearchParams) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/public/status?${params.toString()}`);
      const json = await res.json();
      if (!res.ok || !json.success) {
        setError(json.error?.message ?? 'Unable to check status right now.');
        setResult(null);
      } else {
        setResult(json.data);
      }
    } catch {
      setError('Network error while checking status.');
      setResult(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initialSubId.trim()) {
      const params = new URLSearchParams({ submissionId: initialSubId.trim() });
      void performLookup(params);
    }
  }, [initialSubId, performLookup]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const params = new URLSearchParams();
    if (mode === 'SUBMISSION_ID') {
      if (!submissionId.trim()) return;
      params.set('submissionId', submissionId.trim());
    } else {
      if (!trxId.trim()) return;
      params.set('provider', provider);
      params.set('trxId', trxId.trim());
    }
    await performLookup(params);
  }

  return (
    <div className="mx-auto min-h-screen max-w-xl px-4 py-10">
      <div className="mb-6 flex items-center justify-between">
        <BrandLogo />
        <Link href="/login" className="trx-btn px-3 py-1.5 text-xs">
          Admin Console
        </Link>
      </div>

      <section className="trx-panel space-y-5 p-6">
        <div>
          <h1 className="text-2xl font-bold tracking-[-0.02em]">Payment Status Checker</h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Enter your Submission ID or Transaction ID (TRX ID) to check live verification status.
          </p>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setMode('SUBMISSION_ID')}
            className={`trx-btn px-3 py-1.5 text-xs ${
              mode === 'SUBMISSION_ID'
                ? 'border-[var(--accent)] bg-[var(--accent)]/15 font-semibold'
                : ''
            }`}
          >
            By Submission ID
          </button>
          <button
            type="button"
            onClick={() => setMode('TRX_ID')}
            className={`trx-btn px-3 py-1.5 text-xs ${
              mode === 'TRX_ID'
                ? 'border-[var(--accent)] bg-[var(--accent)]/15 font-semibold'
                : ''
            }`}
          >
            By TRX ID
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          {mode === 'SUBMISSION_ID' ? (
            <input
              required
              value={submissionId}
              onChange={(e) => setSubmissionId(e.target.value)}
              placeholder="Submission ID (e.g. SUB-20261209-ABCD1234)"
              className="trx-input w-full px-3 py-2.5 font-mono text-sm"
            />
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              <select
                value={provider}
                onChange={(e) => setProvider(e.target.value as PaymentProvider)}
                className="trx-input px-3 py-2.5 text-sm"
              >
                {Object.values(PaymentProvider).map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
              <input
                required
                value={trxId}
                onChange={(e) => setTrxId(e.target.value)}
                placeholder="Transaction ID (TRX ID)"
                className="trx-input px-3 py-2.5 font-mono text-sm sm:col-span-2"
              />
            </div>
          )}

          <button type="submit" disabled={loading} className="trx-cta w-full px-4 py-2.5 text-sm">
            {loading ? 'Checking...' : 'Check Status'}
          </button>
        </form>

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-rose-500/45 bg-rose-500/12 px-4 py-3 text-sm text-rose-700 dark:text-rose-200"
          >
            {error}
          </div>
        )}

        {result && !result.found && (
          <div className="trx-panel-sub px-4 py-4 text-sm text-[var(--text-muted)]">
            No matching payment submission found. Double-check your Submission ID or TRX ID.
          </div>
        )}

        {result && result.found && (
          <div className="trx-panel-sub space-y-2.5 p-4 text-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-xs font-semibold">{result.submissionId}</span>
              <StatusBadge status={result.verificationStatus ?? 'PENDING'} />
            </div>
            <p className="text-xs text-[var(--text-muted)]">{result.statusMessage}</p>
            <div className="grid grid-cols-2 gap-2 pt-1 text-xs">
              <div>
                <span className="text-[var(--text-muted)]">Project:</span>{' '}
                <span className="font-medium">{result.projectName ?? result.projectCode ?? '—'}</span>
              </div>
              <div>
                <span className="text-[var(--text-muted)]">Provider:</span>{' '}
                <span className="font-mono">{result.provider}</span>
              </div>
              <div>
                <span className="text-[var(--text-muted)]">Submitted:</span>{' '}
                <span className="font-semibold tabular-nums">৳ {result.submittedAmount}</span>
                {(result.quantity ?? 1) > 1 ? ` (Qty ${result.quantity})` : ''}
              </div>
              <div>
                <span className="text-[var(--text-muted)]">Verified:</span>{' '}
                <span className="font-semibold tabular-nums text-[var(--accent)]">
                  ৳ {result.verifiedAmount}
                </span>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

export default function PublicStatusPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-sm">Loading status checker...</div>}>
      <StatusLookupInner />
    </Suspense>
  );
}
