import { AdminRole, ReceivingAccountCreateSchema } from '@trxverified/shared';
import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { getAuthenticatedAdmin } from '@/lib/auth/supabase';
import { getAuthoritativeRepository } from '@/lib/db';
import { parseDeleteTargetId } from '@/lib/http/parse-id';
import { apiError, apiSuccess } from '@/lib/http/response';

const ReceivingAccountPatchSchema = z.object({
  id: z.string().uuid(),
  projectId: z.string().uuid().nullable().optional(),
  isActive: z.boolean().optional(),
});

export async function GET(request: NextRequest) {
  const admin = await getAuthenticatedAdmin();
  if (!admin) return apiError('UNAUTHORIZED', 'Admin authentication required', 401);

  try {
    const projectId = new URL(request.url).searchParams.get('projectId') ?? undefined;
    const repo = getAuthoritativeRepository();
    const items = await repo.listReceivingAccounts(projectId);
    return apiSuccess({ items }, 200);
  } catch (err) {
    console.error('[GET /api/admin/receiving-accounts]', err);
    return apiError('INTERNAL_ERROR', 'Failed to list receiving accounts', 500);
  }
}

export async function POST(request: NextRequest) {
  const admin = await getAuthenticatedAdmin([AdminRole.ADMIN]);
  if (!admin) return apiError('UNAUTHORIZED', 'Admin role required', 401);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError('INVALID_JSON', 'Malformed JSON body', 400);
  }

  const parsed = ReceivingAccountCreateSchema.safeParse(body);
  if (!parsed.success) {
    return apiError('VALIDATION_ERROR', 'Invalid receiving account payload', 400, parsed.error.flatten());
  }

  try {
    const repo = getAuthoritativeRepository();
    const account = await repo.createReceivingAccount({
      provider: parsed.data.provider,
      account_alias: parsed.data.accountAlias,
      account_identifier_masked: parsed.data.accountIdentifierMasked,
      currency: parsed.data.currency.toUpperCase(),
      project_id: parsed.data.projectId ?? null,
      is_active: parsed.data.isActive,
    });
    return apiSuccess({ account }, 201);
  } catch (err) {
    console.error('[POST /api/admin/receiving-accounts]', err);
    return apiError('INTERNAL_ERROR', 'Failed to create receiving account', 500);
  }
}

export async function PATCH(request: NextRequest) {
  const admin = await getAuthenticatedAdmin([AdminRole.ADMIN]);
  if (!admin) return apiError('UNAUTHORIZED', 'Admin role required', 401);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError('INVALID_JSON', 'Malformed JSON body', 400);
  }

  const parsed = ReceivingAccountPatchSchema.safeParse(body);
  if (!parsed.success) {
    return apiError('VALIDATION_ERROR', 'Invalid receiving account update payload', 400, parsed.error.flatten());
  }

  try {
    const repo = getAuthoritativeRepository();
    const account = await repo.updateReceivingAccount(parsed.data.id, {
      ...(parsed.data.projectId !== undefined ? { project_id: parsed.data.projectId } : {}),
      ...(parsed.data.isActive !== undefined ? { is_active: parsed.data.isActive } : {}),
    });
    if (!account) return apiError('NOT_FOUND', 'Receiving account not found', 404);
    return apiSuccess({ account }, 200);
  } catch (err) {
    console.error('[PATCH /api/admin/receiving-accounts]', err);
    return apiError('INTERNAL_ERROR', 'Failed to update receiving account', 500);
  }
}

export async function DELETE(request: NextRequest) {
  const admin = await getAuthenticatedAdmin([AdminRole.ADMIN]);
  if (!admin) return apiError('UNAUTHORIZED', 'Admin role required', 401);

  const id = await parseDeleteTargetId(request);
  if (!id) return apiError('VALIDATION_ERROR', 'Valid receiving account UUID id is required', 400);

  try {
    const repo = getAuthoritativeRepository();
    const deleted = await repo.deleteReceivingAccount(id);
    if (!deleted) return apiError('NOT_FOUND', 'Receiving account not found', 404);
    return apiSuccess({ deleted: true, id }, 200);
  } catch (err) {
    console.error('[DELETE /api/admin/receiving-accounts]', err);
    return apiError('INTERNAL_ERROR', 'Failed to delete receiving account', 500);
  }
}
