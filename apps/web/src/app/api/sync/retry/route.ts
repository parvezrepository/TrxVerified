import { AdminRole } from '@trxverified/shared';
import { getAuthenticatedAdmin } from '@/lib/auth/supabase';
import { getAuthoritativeRepository } from '@/lib/db';
import { apiError, apiSuccess } from '@/lib/http/response';
import {
  createConfiguredSheetsResolver,
  retryPendingSyncJobs,
} from '@/lib/sheets/sync-engine';

export async function POST() {
  const admin = await getAuthenticatedAdmin([AdminRole.ADMIN, AdminRole.REVIEWER]);
  if (!admin) {
    return apiError('UNAUTHORIZED', 'Admin or reviewer authentication required', 401);
  }

  try {
    const repo = getAuthoritativeRepository();
    const gateway = createConfiguredSheetsResolver();
    const summary = await retryPendingSyncJobs(repo, gateway);
    return apiSuccess(summary, 200);
  } catch (err) {
    console.error('[POST /api/sync/retry] Unexpected error:', err);
    return apiError('INTERNAL_ERROR', 'Failed to retry sync jobs', 500);
  }
}
