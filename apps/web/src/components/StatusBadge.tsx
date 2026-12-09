import type { ReactNode } from 'react';

/**
 * 13-status restrained mono uppercase hairline pills (zero purple/violet anywhere).
 */
const STATUS_STYLES: Record<string, string> = {
  VERIFIED:
    'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  PAID:
    'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  SYNCED:
    'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',

  PENDING:
    'border-amber-500/40 bg-amber-500/15 text-amber-800 dark:text-amber-300',
  PENDING_SYNC:
    'border-amber-500/40 bg-amber-500/15 text-amber-800 dark:text-amber-300',
  PARTIALLY_PAID:
    'border-amber-500/40 bg-amber-500/15 text-amber-800 dark:text-amber-300',
  NEEDS_REVIEW:
    'border-amber-500/45 bg-amber-500/18 text-amber-800 dark:text-amber-200',

  DUPLICATE:
    'border-sky-600/40 bg-sky-500/15 text-sky-800 dark:text-sky-300',
  OVERPAID:
    'border-orange-600/40 bg-orange-900/15 text-orange-800 dark:text-amber-200',

  UNMATCHED:
    'border-slate-500/35 bg-slate-500/12 text-slate-700 dark:text-slate-300',
  UNPAID:
    'border-slate-500/35 bg-slate-500/12 text-slate-700 dark:text-slate-300',

  REJECTED:
    'border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300',
  CANCELLED:
    'border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300',
  FAILED:
    'border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300',
};

export function StatusBadge({ status, label }: { status: string; label?: ReactNode }) {
  const cls =
    STATUS_STYLES[status] ??
    'border-slate-500/35 bg-slate-500/12 text-slate-700 dark:text-slate-300';

  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-wider ${cls}`}
    >
      {label ?? status}
    </span>
  );
}
