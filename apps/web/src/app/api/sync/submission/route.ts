import { AdminRole } from '@trxverified/shared';
import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { getAuthenticatedAdmin } from '@/lib/auth/supabase';
import { getAuthoritativeRepository } from '@/lib/db';
import { apiError, apiSuccess } from '@/lib/http/response';
import { createConfiguredSheetsResolver, executeSyncJob } from '@/lib/sheets/sync-engine';

const SyncSubmissionSchema = z.object({
  submissionId: z.string().uuid(),
});

export async function POST(request: NextRequest) {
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

  const parsed = SyncSubmissionSchema.safeParse(body);
  if (!parsed.success) {
    return apiError('VALIDATION_ERROR', 'Valid submission UUID is required', 400, parsed.error.flatten());
  }

  try {
    const repo = getAuthoritativeRepository();
    const submission = await repo.getSubmissionById(parsed.data.submissionId);
    if (!submission) {
      return apiError('NOT_FOUND', 'Submission not found', 404);
    }

    const job = await executeSyncJob(repo, createConfiguredSheetsResolver(), {
      sourceType: 'SUBMISSION',
      sourceId: submission.id,
      operation: 'SYNC_SUBMISSION',
    });
    const refreshed = (await repo.getSubmissionById(submission.id)) ?? submission;

    return apiSuccess({ job, submission: refreshed }, 200);
  } catch (err) {
    console.error('[POST /api/sync/submission]', err);
    return apiError('INTERNAL_ERROR', 'Failed to sync submission to Google Sheets', 500);
  }
}
