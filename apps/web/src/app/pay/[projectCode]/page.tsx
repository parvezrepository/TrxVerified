'use client';

import { use, useEffect, useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { formatMinorUnits, PaymentProvider } from '@trxverified/shared';
import { StatusBadge } from '@/components/StatusBadge';
import { BrandLogo } from '@/components/ui/BrandLogo';

interface PublicProjectDetails {
  projectCode: string;
  projectName: string;
  description: string | null;
  fixedAmountMinor: number | null;
  fixedAmountFormatted: string | null;
  paymentInstructions: string | null;
  strictReceiverMatch: boolean;
  receivingAccounts: Array<{
    id: string;
    provider: PaymentProvider;
    accountAlias: string;
    accountIdentifierMasked: string;
    currency: string;
  }>;
}

interface SubmissionSuccess {
  submissionId: string;
  verificationStatus: string;
  submittedAmount: string;
  quantity: number;
}

export default function PublicPreOrderPayPage({
  params,
}: {
  params: Promise<{ projectCode: string }>;
}) {
  const { projectCode } = use(params);
  const [project, setProject] = useState<PublicProjectDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [email, setEmail] = useState('');
  const [provider, setProvider] = useState<PaymentProvider>(PaymentProvider.BKASH);
  const [senderNumber, setSenderNumber] = useState('');
  const [submittedTrxId, setSubmittedTrxId] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [customAmount, setCustomAmount] = useState('');
  const [claimedReceiverAccount, setClaimedReceiverAccount] = useState('');
  const [notes, setNotes] = useState('');
  const [website, setWebsite] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<SubmissionSuccess | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetch(`/api/public/projects/${encodeURIComponent(projectCode)}`)
      .then((r) => r.json())
      .then((json) => {
        if (!active) return;
        if (!json.success) {
          setLoadError(json.error?.message ?? 'Project not found or inactive.');
        } else {
          setProject(json.data);
          if (json.data.receivingAccounts?.length > 0) {
            setClaimedReceiverAccount(json.data.receivingAccounts[0].accountAlias);
          }
        }
      })
      .catch(() => {
        if (active) setLoadError('Failed to load payment form.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [projectCode]);

  const totalFixedFormatted = useMemo(() => {
    if (!project?.fixedAmountMinor) return null;
    return formatMinorUnits(project.fixedAmountMinor * Math.max(1, quantity));
  }, [project, quantity]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!project) return;
    setSubmitting(true);
    setSubmitError(null);

    try {
      const res = await fetch('/api/public/submissions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectCode: project.projectCode,
          name,
          customerPhone,
          email: email.trim() || null,
          provider,
          senderNumber,
          submittedTrxId,
          submittedAmount: project.fixedAmountMinor ? undefined : customAmount,
          quantity,
          claimedReceiverAccount: claimedReceiverAccount.trim() || null,
          notes: notes.trim() || null,
          website,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setSubmitError(json.error?.message ?? 'Failed to submit payment claim.');
      } else {
        setSubmitted(json.data);
      }
    } catch {
      setSubmitError('Network error while submitting claim.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto min-h-screen max-w-xl px-4 py-10">
      <div className="mb-6 flex items-center justify-between">
        <BrandLogo />
        <Link href="/status" className="trx-btn px-3 py-1.5 text-xs">
          Check Status
        </Link>
      </div>

      {loading && (
        <div className="trx-panel p-6 text-center text-sm text-[var(--text-muted)]">
          Loading payment form...
        </div>
      )}

      {!loading && loadError && (
        <div className="trx-panel p-6 text-center text-sm text-rose-600 dark:text-rose-300">
          {loadError}
        </div>
      )}

      {!loading && project && submitted && (
        <section className="trx-panel space-y-4 p-6">
          <div className="flex items-center justify-between gap-2">
            <h1 className="text-xl font-bold">Payment Claim Submitted</h1>
            <StatusBadge status={submitted.verificationStatus} />
          </div>
          <p className="text-sm text-[var(--text-muted)]">
            Save your Submission ID below to track verification status anytime:
          </p>
          <div className="trx-panel-sub space-y-1 p-4 text-sm">
            <div className="font-mono text-sm font-bold">{submitted.submissionId}</div>
            <div className="text-xs text-[var(--text-muted)]">
              Amount: ৳ {submitted.submittedAmount} · Quantity: {submitted.quantity}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href={`/status?submissionId=${encodeURIComponent(submitted.submissionId)}`}
              className="trx-cta px-4 py-2 text-xs"
            >
              Track Live Status
            </Link>
            <button
              type="button"
              onClick={() => {
                setSubmitted(null);
                setSubmittedTrxId('');
              }}
              className="trx-btn px-4 py-2 text-xs"
            >
              Submit Another
            </button>
          </div>
        </section>
      )}

      {!loading && project && !submitted && (
        <section className="trx-panel space-y-5 p-6">
          <div>
            <div className="font-mono text-xs text-[var(--text-muted)]">{project.projectCode}</div>
            <h1 className="text-2xl font-bold tracking-[-0.02em]">{project.projectName}</h1>
            {project.description && (
              <p className="mt-1 text-sm text-[var(--text-muted)]">{project.description}</p>
            )}
          </div>

          <div className="trx-panel-sub space-y-2 p-4 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Send Money Instructions
              </span>
              {totalFixedFormatted && (
                <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 font-mono text-xs font-bold text-emerald-700 dark:text-emerald-300">
                  Total: ৳ {totalFixedFormatted}
                </span>
              )}
            </div>
            {project.paymentInstructions && (
              <p className="font-medium">{project.paymentInstructions}</p>
            )}
            {project.receivingAccounts.length > 0 && (
              <div className="space-y-1 text-xs text-[var(--text-muted)]">
                {project.receivingAccounts.map((acc) => (
                  <div key={acc.id}>
                    {acc.provider} — {acc.accountAlias} ({acc.accountIdentifierMasked})
                  </div>
                ))}
              </div>
            )}
            {totalFixedFormatted && (
              <p className="text-xs text-[var(--text-muted)]">
                Unit price: ৳ {project.fixedAmountFormatted} × {quantity} ={' '}
                <strong>৳ {totalFixedFormatted}</strong> (send exact total to auto-verify)
              </p>
            )}
          </div>

          <form onSubmit={handleSubmit} className="space-y-3">
            {/* Anti-spam honeypot */}
            <input
              type="text"
              tabIndex={-1}
              autoComplete="off"
              value={website}
              onChange={(e) => setWebsite(e.target.value)}
              className="hidden"
              aria-hidden="true"
            />

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Full Name"
                className="trx-input px-3 py-2.5 text-sm"
              />
              <input
                required
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder="Your Phone Number (01XXXXXXXXX)"
                className="trx-input px-3 py-2.5 text-sm"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Email (Optional)"
                className="trx-input px-3 py-2.5 text-sm"
              />
              <div className="flex items-center gap-2">
                <label className="text-xs text-[var(--text-muted)]" htmlFor="preorder-qty">
                  Quantity
                </label>
                <input
                  id="preorder-qty"
                  type="number"
                  min={1}
                  max={100}
                  value={quantity}
                  onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))}
                  className="trx-input w-full px-3 py-2.5 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <select
                value={provider}
                onChange={(e) => {
                  const nextProv = e.target.value as PaymentProvider;
                  setProvider(nextProv);
                  const matchingAcc = project.receivingAccounts.find((a) => a.provider === nextProv);
                  setClaimedReceiverAccount(matchingAcc ? matchingAcc.accountAlias : '');
                }}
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
                value={senderNumber}
                onChange={(e) => setSenderNumber(e.target.value)}
                placeholder="Sender bKash/Nagad Number"
                className="trx-input px-3 py-2.5 font-mono text-sm"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input
                required
                value={submittedTrxId}
                onChange={(e) => setSubmittedTrxId(e.target.value)}
                placeholder="Transaction ID (TRX ID)"
                className="trx-input px-3 py-2.5 font-mono text-sm"
              />
              {!project.fixedAmountMinor ? (
                <input
                  required
                  type="number"
                  min="1"
                  step="0.01"
                  value={customAmount}
                  onChange={(e) => setCustomAmount(e.target.value)}
                  placeholder="Amount Sent (BDT)"
                  className="trx-input px-3 py-2.5 text-sm"
                />
              ) : (
                <input
                  readOnly
                  value={`Fixed Total: ৳ ${totalFixedFormatted}`}
                  className="trx-input px-3 py-2.5 font-mono text-sm opacity-80"
                />
              )}
            </div>

            {project.receivingAccounts.length > 0 && (
              <select
                value={claimedReceiverAccount}
                onChange={(e) => setClaimedReceiverAccount(e.target.value)}
                className="trx-input w-full px-3 py-2.5 text-sm"
              >
                {project.receivingAccounts.map((acc) => (
                  <option key={acc.id} value={acc.accountAlias}>
                    Sent to: {acc.provider} — {acc.accountAlias} ({acc.accountIdentifierMasked})
                  </option>
                ))}
              </select>
            )}

            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Size / Variant / Delivery Note (Optional)"
              className="trx-input w-full px-3 py-2.5 text-sm"
            />

            {submitError && (
              <div
                role="alert"
                className="rounded-xl border border-rose-500/45 bg-rose-500/12 px-4 py-3 text-sm text-rose-700 dark:text-rose-200"
              >
                {submitError}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="trx-cta w-full px-4 py-2.5 text-sm"
            >
              {submitting ? 'Submitting Claim...' : 'Submit Payment Claim'}
            </button>
          </form>
        </section>
      )}
    </div>
  );
}
