import { hasGoogleSheetsConfig, hasSupabaseConfig } from '@/lib/env';
import { apiSuccess } from '@/lib/http/response';

export const dynamic = 'force-dynamic';

function parseMatchingWindowHours(): number {
  const raw = process.env.MATCHING_TIME_WINDOW_HOURS;
  if (!raw || raw.trim() === '') {
    return 72;
  }
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    return 72;
  }
  return parsed;
}

export async function GET() {
  return apiSuccess(
    {
      status: 'ok' as const,
      service: 'trxverified-web',
      supabaseConfigured: hasSupabaseConfig(),
      sheetsConfigured: hasGoogleSheetsConfig(),
      matchingWindowHours: parseMatchingWindowHours(),
    },
    200
  );
}
