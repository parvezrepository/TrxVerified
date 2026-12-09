import { AdminRole } from '@trxverified/shared';
import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { buildAuditLogRecord } from '@/lib/audit/logger';
import { getAuthenticatedAdmin } from '@/lib/auth/supabase';
import { getAuthoritativeRepository } from '@/lib/db';
import { apiError, apiSuccess } from '@/lib/http/response';

const ResetSchema = z.object({
  confirmText: z.literal('RESET'),
});

export async function POST(request: NextRequest) {
  const admin = await getAuthenticatedAdmin([AdminRole.ADMIN]);
  if (!admin) {
    return apiError('UNAUTHORIZED', 'Admin role required to reset ledger data', 401);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError('INVALID_JSON', 'Malformed JSON body', 400);
  }

  const parsed = ResetSchema.safeParse(body);
  if (!parsed.success) {
    return apiError('VALIDATION_ERROR', 'Type RESET to confirm ledger reset', 400);
  }

  try {
    const repo = getAuthoritativeRepository();
    const deleted = await repo.resetLedgerData();
    await repo.appendAuditLog(
      buildAuditLogRecord({
        entityType: 'system',
        entityId: 'LEDGER_RESET',
        previousStatus: 'ACTIVE',
        newStatus: 'RESET',
        action: 'LEDGER_DATA_RESET',
        actorType: 'ADMIN',
        actorId: admin.email,
        reason: `Cleared ${deleted.submissionsDeleted} submissions, ${deleted.incomingDeleted} incoming events, ${deleted.ordersDeleted} orders`,
      })
    );
    return apiSuccess({ reset: true, ...deleted }, 200);
  } catch (err) {
    console.error('[POST /api/admin/reset]', err);
    return apiError('INTERNAL_ERROR', 'Failed to reset ledger data', 500);
  }
}
