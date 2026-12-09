import { PaginationFilterSchema, VerificationStatus } from '@trxverified/shared';
import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { getAuthenticatedAdmin } from '@/lib/auth/supabase';
import { verifyAppsScriptHmac } from '@/lib/auth/hmac';
import { getAuthoritativeRepository } from '@/lib/db';
import { hasSupabaseConfig } from '@/lib/env';
import { apiError, apiSuccess } from '@/lib/http/response';
import { ingestSubmission, querySubmissions, ServiceError } from '@/lib/services/submission-service';
import { createConfiguredSheetsResolver } from '@/lib/sheets/sync-engine';

export async function POST(request: NextRequest) {
  let rawBody = '';
  try {
    rawBody = await request.text();
  } catch {
    return apiError('INVALID_BODY', 'Unable to read request body', 400);
  }

  const auth = verifyAppsScriptHmac({
    rawBody,
    timestampHeader: request.headers.get('x-apps-script-timestamp'),
    signatureHeader: request.headers.get('x-apps-script-signature'),
    secret: process.env.APPS_SCRIPT_WEBHOOK_SECRET,
  });

  if (!auth.valid) {
    return apiError('UNAUTHORIZED', auth.reason ?? 'Unauthorized webhook caller', 401);
  }

  if (!hasSupabaseConfig()) {
    return apiError('SERVICE_UNAVAILABLE', 'Database is not configured', 503);
  }

  let jsonPayload: unknown;
  try {
    jsonPayload = JSON.parse(rawBody);
  } catch {
    return apiError('INVALID_JSON', 'Malformed JSON payload', 400);
  }

  try {
    const repo = getAuthoritativeRepository();
    const result = await ingestSubmission(repo, jsonPayload, createConfiguredSheetsResolver());
    return apiSuccess(result, result.created ? 201 : 200);
  } catch (err) {
    if (err instanceof ServiceError) {
      return apiError(err.code, err.message, err.status, err.details);
    }
    console.error('[POST /api/submissions] Unexpected error:', err);
    return apiError('INTERNAL_ERROR', 'Failed to process submission', 500);
  }
}

export async function GET(request: NextRequest) {
  const admin = await getAuthenticatedAdmin();
  if (!admin) {
    return apiError('UNAUTHORIZED', 'Admin authentication required', 401);
  }

  const url = new URL(request.url);
  const rawParams = Object.fromEntries(url.searchParams);
  const parsedQuery = PaginationFilterSchema.safeParse(rawParams);
  if (!parsedQuery.success) {
    return apiError('VALIDATION_ERROR', 'Invalid query parameters', 400, parsedQuery.error.flatten());
  }

  let statuses: VerificationStatus[] | undefined;
  const rawStatuses = url.searchParams.get('statuses');
  if (rawStatuses) {
    const parsedStatuses = z
      .array(z.nativeEnum(VerificationStatus))
      .safeParse(rawStatuses.split(',').map((s) => s.trim()).filter(Boolean));
    if (!parsedStatuses.success) {
      return apiError('VALIDATION_ERROR', 'Invalid statuses parameter', 400);
    }
    statuses = parsedStatuses.data;
  }

  try {
    const repo = getAuthoritativeRepository();
    const result = await querySubmissions(repo, {
      ...parsedQuery.data,
      ...(statuses ? { statuses } : {}),
    });
    return apiSuccess(result, 200);
  } catch (err) {
    console.error('[GET /api/submissions] Unexpected error:', err);
    return apiError('INTERNAL_ERROR', 'Failed to retrieve submissions', 500);
  }
}
