import { AdminRole } from '@trxverified/shared';
import type { NextRequest } from 'next/server';
import { getAuthenticatedAdmin } from '@/lib/auth/supabase';
import { getAuthoritativeRepository } from '@/lib/db';
import { scheduleAfterOrAwait } from '@/lib/http/after-task';
import { apiError, apiSuccess } from '@/lib/http/response';
import { resolveVerificationCase } from '@/lib/services/manual-review-service';
import { ServiceError } from '@/lib/services/submission-service';
import { createConfiguredSheetsResolver } from '@/lib/sheets/sync-engine';

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const admin = await getAuthenticatedAdmin([AdminRole.ADMIN, AdminRole.REVIEWER]);
  if (!admin) {
    return apiError('UNAUTHORIZED', 'Admin or reviewer authentication required', 401);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError('INVALID_JSON', 'Malformed JSON body', 400);
  }

  try {
    const { id } = await context.params;
    const repo = getAuthoritativeRepository();
    const result = await resolveVerificationCase(
      repo,
      id,
      body,
      { userId: admin.userId, email: admin.email },
      createConfiguredSheetsResolver(),
      scheduleAfterOrAwait
    );
    return apiSuccess(result, 200);
  } catch (err) {
    if (err instanceof ServiceError) {
      return apiError(err.code, err.message, err.status, err.details);
    }
    console.error('[POST /api/admin/verifications/:id/resolve] Unexpected error:', err);
    return apiError('INTERNAL_ERROR', 'Failed to resolve verification case', 500);
  }
}
