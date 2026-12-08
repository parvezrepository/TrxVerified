import { SyncStatus } from '@trxverified/shared';
import { getAuthenticatedAdmin } from '@/lib/auth/supabase';
import { getAuthoritativeRepository } from '@/lib/db';
import { hasGoogleSheetsConfig } from '@/lib/env';
import { apiError, apiSuccess } from '@/lib/http/response';
import {
  createConfiguredSheetsResolver,
  inspectSheetReconciliation,
} from '@/lib/sheets/sync-engine';

export async function GET() {
  const admin = await getAuthenticatedAdmin();
  if (!admin) {
    return apiError('UNAUTHORIZED', 'Admin authentication required', 401);
  }

  try {
    const repo = getAuthoritativeRepository();
    const jobs = await repo.listSyncJobs();
    const gateway = createConfiguredSheetsResolver();
    const reconciliation = await inspectSheetReconciliation(repo, gateway);

    return apiSuccess(
      {
        sheetsConfigured: hasGoogleSheetsConfig(),
        counts: {
          total: jobs.length,
          synced: jobs.filter((j) => j.sync_status === SyncStatus.SYNCED).length,
          pending: jobs.filter((j) => j.sync_status === SyncStatus.PENDING_SYNC).length,
          failed: jobs.filter((j) => j.sync_status === SyncStatus.FAILED).length,
        },
        recentJobs: jobs.slice(0, 50),
        reconciliation,
      },
      200
    );
  } catch (err) {
    console.error('[GET /api/sync/status] Unexpected error:', err);
    return apiError('INTERNAL_ERROR', 'Failed to retrieve sync status', 500);
  }
}
