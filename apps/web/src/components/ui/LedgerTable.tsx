'use client';

import type { ReactNode } from 'react';

export interface LedgerColumn<T> {
  key: string;
  header: string;
  align?: 'left' | 'right';
  className?: string;
  render: (row: T) => ReactNode;
}

export interface LedgerTableProps<T> {
  columns: LedgerColumn<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  loading?: boolean;
  loadingText?: string;
  emptyText?: string;
  onRowClick?: (row: T) => void;
  pagination?: {
    page: number;
    pageSize: number;
    total: number;
    unitLabel?: string;
    onPageChange: (nextPage: number) => void;
  };
}

/**
 * Shared glass/calm ledger data table with sticky translucent header,
 * 120ms hover state, empty state, and optional pagination bar.
 */
export function LedgerTable<T>({
  columns,
  rows,
  rowKey,
  loading = false,
  loadingText = 'Loading records...',
  emptyText = 'No records found.',
  onRowClick,
  pagination,
}: LedgerTableProps<T>) {
  const colSpan = Math.max(columns.length, 1);
  const totalPages = pagination ? Math.max(1, Math.ceil(pagination.total / pagination.pageSize)) : 1;

  return (
    <div className="space-y-3">
      <div className="trx-panel overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 z-10 border-b border-[var(--border)] bg-[var(--surface-muted)]/90 backdrop-blur-md text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              <tr>
                {columns.map((col) => (
                  <th
                    key={col.key}
                    className={`px-4 py-3 ${col.align === 'right' ? 'text-right' : 'text-left'} ${
                      col.className ?? ''
                    }`}
                  >
                    {col.header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {loading ? (
                <tr>
                  <td colSpan={colSpan} className="px-4 py-8 text-center text-sm text-[var(--text-muted)]">
                    {loadingText}
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={colSpan} className="px-4 py-8 text-center text-sm text-[var(--text-muted)]">
                    {emptyText}
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
                  <tr
                    key={rowKey(row)}
                    onClick={onRowClick ? () => onRowClick(row) : undefined}
                    className={`transition-colors duration-[120ms] hover:bg-[var(--surface-muted)]/70 ${
                      onRowClick ? 'cursor-pointer' : ''
                    }`}
                  >
                    {columns.map((col) => (
                      <td
                        key={col.key}
                        className={`px-4 py-3 ${col.align === 'right' ? 'text-right' : 'text-left'} ${
                          col.className ?? ''
                        }`}
                      >
                        {col.render(row)}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {pagination && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
          <span className="font-mono">
            Showing {rows.length} of {pagination.total} {pagination.unitLabel ?? 'records'} · Page{' '}
            {pagination.page} of {totalPages}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={pagination.page <= 1}
              onClick={() => pagination.onPageChange(Math.max(1, pagination.page - 1))}
              className="trx-btn px-3 py-1.5 text-xs disabled:cursor-not-allowed disabled:opacity-40"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={pagination.page * pagination.pageSize >= pagination.total}
              onClick={() => pagination.onPageChange(pagination.page + 1)}
              className="trx-btn px-3 py-1.5 text-xs disabled:cursor-not-allowed disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
