import type { NextRequest } from 'next/server';
import { getAuthenticatedAdmin } from '@/lib/auth/supabase';
import { getAuthoritativeRepository } from '@/lib/db';
import { apiError, apiSuccess } from '@/lib/http/response';
import { getDashboardSummary } from '@/lib/services/dashboard-service';

export async function GET(request: NextRequest) {
  const admin = await getAuthenticatedAdmin();
  if (!admin) {
    return apiError('UNAUTHORIZED', 'Admin authentication required', 401);
  }

  try {
    const projectId = new URL(request.url).searchParams.get('projectId') ?? undefined;
    const repo = getAuthoritativeRepository();
    const summary = await getDashboardSummary(repo, projectId);
    return apiSuccess(summary, 200);
  } catch (err) {
    console.error('[GET /api/dashboard/summary] Unexpected error:', err);
    return apiError('INTERNAL_ERROR', 'Failed to compute dashboard summary', 500);
  }
}
