import { PaginationFilterSchema } from '@trxverified/shared';
import type { NextRequest } from 'next/server';
import { getAuthenticatedAdmin } from '@/lib/auth/supabase';
import { getAuthoritativeRepository } from '@/lib/db';
import { hasSupabaseConfig } from '@/lib/env';
import { apiError, apiSuccess } from '@/lib/http/response';
import {
  authenticateDeviceRequest,
  ingestIncomingTransaction,
  queryIncomingTransactions,
} from '@/lib/services/incoming-service';
import { ServiceError } from '@/lib/services/submission-service';
import { createConfiguredSheetsResolver } from '@/lib/sheets/sync-engine';

export async function POST(request: NextRequest) {
  if (!hasSupabaseConfig()) {
    return apiError('SERVICE_UNAVAILABLE', 'Database is not configured', 503);
  }

  let jsonPayload: unknown;
  try {
    jsonPayload = await request.json();
  } catch {
    return apiError('INVALID_JSON', 'Malformed JSON payload', 400);
  }

  try {
    const repo = getAuthoritativeRepository();
    const deviceAuth = await authenticateDeviceRequest(
      repo,
      request.headers.get('x-device-id'),
      request.headers.get('authorization')
    );

    const result = await ingestIncomingTransaction(
      repo,
      jsonPayload,
      {
        actorType: 'ANDROID_DEVICE',
        actorId: deviceAuth.deviceId,
        defaultAccountId: deviceAuth.receivingAccountId,
      },
      createConfiguredSheetsResolver()
    );

    return apiSuccess(result, result.created ? 201 : 200);
  } catch (err) {
    if (err instanceof ServiceError) {
      return apiError(err.code, err.message, err.status, err.details);
    }
    console.error('[POST /api/incoming-transactions] Unexpected error:', err);
    return apiError('INTERNAL_ERROR', 'Failed to process incoming transaction', 500);
  }
}

export async function GET(request: NextRequest) {
  const admin = await getAuthenticatedAdmin();
  if (!admin) {
    return apiError('UNAUTHORIZED', 'Admin authentication required', 401);
  }

  const url = new URL(request.url);
  const parsedQuery = PaginationFilterSchema.safeParse(Object.fromEntries(url.searchParams));
  if (!parsedQuery.success) {
    return apiError('VALIDATION_ERROR', 'Invalid query parameters', 400, parsedQuery.error.flatten());
  }

  try {
    const repo = getAuthoritativeRepository();
    const result = await queryIncomingTransactions(repo, {
      q: parsedQuery.data.q,
      provider: parsedQuery.data.provider,
      matchStatus: parsedQuery.data.status,
      from: parsedQuery.data.from,
      to: parsedQuery.data.to,
      page: parsedQuery.data.page,
      limit: parsedQuery.data.limit,
    });
    return apiSuccess(result, 200);
  } catch (err) {
    console.error('[GET /api/incoming-transactions] Unexpected error:', err);
    return apiError('INTERNAL_ERROR', 'Failed to retrieve incoming transactions', 500);
  }
}
