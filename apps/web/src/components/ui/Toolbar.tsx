import type { ReactNode } from 'react';

/**
 * Shared glass/calm toolbar container for search inputs, filters, and action buttons.
 */
export function Toolbar({
  children,
  actions,
  className = '',
}: {
  children: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`trx-panel flex flex-wrap items-center justify-between gap-3 p-3.5 ${className}`}
    >
      <div className="flex flex-1 flex-wrap items-center gap-2.5">{children}</div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
