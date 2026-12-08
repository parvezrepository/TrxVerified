import type { SVGProps } from 'react';

/** Minimal TRXVERIFIED ledger-tick mark: rounded square + check (1.75px stroke, accent colour). */
export function BrandLogo({ className = 'h-6 w-6', ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`text-[var(--accent)] ${className}`}
      aria-hidden="true"
      {...props}
    >
      <rect x="3.25" y="3.25" width="17.5" height="17.5" rx="4.5" />
      <path d="M8 12.25L10.75 15L16.25 9.25" />
    </svg>
  );
}
