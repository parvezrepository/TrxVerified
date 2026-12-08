import type { ReactNode } from 'react';

const STATUS_STYLES: Record<string, string> = {
  VERIFIED: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
  PAID: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
  SYNCED: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
  PENDING: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
  PENDING_SYNC: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
  PARTIALLY_PAID: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
  NEEDS_REVIEW: 'bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-500/30',
  DUPLICATE: 'bg-purple-500/15 text-purple-700 dark:text-purple-300 border-purple-500/30',
  OVERPAID: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30',
  UNMATCHED: 'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30',
  UNPAID: 'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30',
  REJECTED: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30',
  FAILED: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30',
};

export function StatusBadge({ status, label }: { status: string; label?: ReactNode }) {
  const cls =
    STATUS_STYLES[status] ??
    'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30';

  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold tracking-wide ${cls}`}
    >
      {label ?? status}
    </span>
  );
}
