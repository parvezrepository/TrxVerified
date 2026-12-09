import type { ApiResponse } from '@trxverified/shared';
import type { DashboardSummaryData } from '@/lib/services/dashboard-service';

const SUMMARY_TTL_MS = 3_000;

let cachedAt = 0;
let cachedData: ApiResponse<DashboardSummaryData> | null = null;
let inflight: Promise<ApiResponse<DashboardSummaryData>> | null = null;

/**
 * Deduplicates simultaneous `/api/dashboard/summary` fetches between DashboardShell
 * and Overview page within a short 3s window.
 */
export function fetchDashboardSummaryCached(): Promise<ApiResponse<DashboardSummaryData>> {
  const now = Date.now();
  if (cachedData && now - cachedAt < SUMMARY_TTL_MS) {
    return Promise.resolve(cachedData);
  }
  if (inflight) {
    return inflight;
  }

  inflight = fetch('/api/dashboard/summary')
    .then((res) => res.json() as Promise<ApiResponse<DashboardSummaryData>>)
    .then((json) => {
      if (json.success) {
        cachedData = json;
        cachedAt = Date.now();
      }
      return json;
    })
    .finally(() => {
      inflight = null;
    });

  return inflight;
}

export function invalidateDashboardSummaryCache(): void {
  cachedData = null;
  cachedAt = 0;
}
