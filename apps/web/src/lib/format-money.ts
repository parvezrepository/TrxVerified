const lakhFormatter = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/**
 * Formats integer minor units (poisha) into Bangladesh/South Asian lakh grouping:
 * e.g. 12450000 -> "৳ 1,24,500.00".
 */
export function formatBdtLakh(minorUnits: number): string {
  const safe = Number.isFinite(minorUnits) ? Math.trunc(minorUnits) : 0;
  const sign = safe < 0 ? '-' : '';
  const major = Math.abs(safe) / 100;
  return `${sign}৳ ${lakhFormatter.format(major)}`;
}
