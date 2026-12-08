import crypto from 'node:crypto';
import type { NextRequest } from 'next/server';
import { extractBearerToken } from '@/lib/auth/device';
import { getAuthoritativeRepository } from '@/lib/db';
import { hasSupabaseConfig } from '@/lib/env';
import { apiError, apiSuccess } from '@/lib/http/response';
import { runPendingMatchingSweep } from '@/lib/matching/engine';
import {
  createConfiguredSheetsResolver,
  retryPendingSyncJobs,
} from '@/lib/sheets/sync-engine';

function verifyCronSecret(authHeader: string | null, expectedSecret: string | undefined): boolean {
  if (!expectedSecret || expectedSecret.length < 16) return false;
  const provided = extractBearerToken(authHeader);
  if (!provided) return false;

  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expectedSecret, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function GET(request: NextRequest) {
  if (!verifyCronSecret(request.headers.get('authorization'), process.env.CRON_SECRET)) {
    return apiError('UNAUTHORIZED', 'Valid CRON_SECRET bearer token required', 401);
  }

  if (!hasSupabaseConfig()) {
    return apiError('SERVICE_UNAVAILABLE', 'Database is not configured', 503);
  }

  try {
    const repo = getAuthoritativeRepository();
    const matchingSummary = await runPendingMatchingSweep(repo);
    const syncSummary = await retryPendingSyncJobs(repo, createConfiguredSheetsResolver());

    return apiSuccess(
      {
        matchingSummary,
        syncSummary,
      },
      200
    );
  } catch (err) {
    console.error('[GET /api/cron/sync-retry] Unexpected error:', err);
    return apiError('INTERNAL_ERROR', 'Cron sync-retry execution failed', 500);
  }
}
