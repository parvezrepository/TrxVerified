import { AdminRole, MatchingRunSchema } from '@trxverified/shared';
import type { NextRequest } from 'next/server';
import { getAuthenticatedAdmin } from '@/lib/auth/supabase';
import { getAuthoritativeRepository } from '@/lib/db';
import { hasSupabaseConfig } from '@/lib/env';
import { apiError, apiSuccess } from '@/lib/http/response';
import {
  matchIncomingTransaction,
  matchSubmission,
  runPendingMatchingSweep,
} from '@/lib/matching/engine';

export async function POST(request: NextRequest) {
  const admin = await getAuthenticatedAdmin([AdminRole.ADMIN, AdminRole.REVIEWER]);
  if (!admin) {
    return apiError('UNAUTHORIZED', 'Admin or reviewer authentication required', 401);
  }

  if (!hasSupabaseConfig()) {
    return apiError('SERVICE_UNAVAILABLE', 'Database is not configured', 503);
  }

  let body: unknown = {};
  try {
    const text = await request.text();
    body = text ? JSON.parse(text) : {};
  } catch {
    return apiError('INVALID_JSON', 'Malformed JSON body', 400);
  }

  const parsed = MatchingRunSchema.safeParse(body);
  if (!parsed.success) {
    return apiError('VALIDATION_ERROR', 'Invalid matching run request', 400, parsed.error.flatten());
  }

  try {
    const repo = getAuthoritativeRepository();
    const { mode, submissionId, incomingTransactionId } = parsed.data;

    if (mode === 'SINGLE_SUBMISSION') {
      if (!submissionId) {
        return apiError('VALIDATION_ERROR', 'submissionId is required for SINGLE_SUBMISSION', 400);
      }
      const evaluation = await matchSubmission(repo, submissionId);
      if (!evaluation) {
        return apiError('NOT_FOUND', 'Submission not found', 404);
      }
      return apiSuccess({ mode, evaluation }, 200);
    }

    if (mode === 'SINGLE_INCOMING') {
      if (!incomingTransactionId) {
        return apiError(
          'VALIDATION_ERROR',
          'incomingTransactionId is required for SINGLE_INCOMING',
          400
        );
      }
      const evaluations = await matchIncomingTransaction(repo, incomingTransactionId);
      return apiSuccess({ mode, evaluations }, 200);
    }

    const summary = await runPendingMatchingSweep(repo);
    return apiSuccess({ mode: 'SWEEP_PENDING', summary }, 200);
  } catch (err) {
    console.error('[POST /api/matching/run] Unexpected error:', err);
    return apiError('INTERNAL_ERROR', 'Failed to run matching engine', 500);
  }
}
