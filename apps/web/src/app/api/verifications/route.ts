import { VerificationStatus } from '@trxverified/shared';
import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { getAuthenticatedAdmin } from '@/lib/auth/supabase';
import { getAuthoritativeRepository } from '@/lib/db';
import { apiError, apiSuccess } from '@/lib/http/response';

const VerificationsQuerySchema = z.object({
  submissionId: z.string().uuid().optional(),
  incomingTransactionId: z.string().uuid().optional(),
  status: z.nativeEnum(VerificationStatus).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(25),
});

export async function GET(request: NextRequest) {
  const admin = await getAuthenticatedAdmin();
  if (!admin) {
    return apiError('UNAUTHORIZED', 'Admin authentication required', 401);
  }

  const url = new URL(request.url);
  const parsed = VerificationsQuerySchema.safeParse(Object.fromEntries(url.searchParams));
  if (!parsed.success) {
    return apiError('VALIDATION_ERROR', 'Invalid query parameters', 400, parsed.error.flatten());
  }

  try {
    const repo = getAuthoritativeRepository();
    const records = await repo.listVerificationRecords(parsed.data);

    // Enrich with submission & incoming transaction metadata
    const enriched = await Promise.all(
      records.items.map(async (vr) => {
        const submission = await repo.getSubmissionById(vr.submission_id);
        const incomingTransaction = vr.incoming_transaction_id
          ? await repo.getIncomingById(vr.incoming_transaction_id)
          : null;
        return {
          ...vr,
          submission,
          incomingTransaction,
        };
      })
    );

    return apiSuccess(
      {
        items: enriched,
        total: records.total,
        page: records.page,
        limit: records.limit,
      },
      200
    );
  } catch (err) {
    console.error('[GET /api/verifications] Unexpected error:', err);
    return apiError('INTERNAL_ERROR', 'Failed to retrieve verification records', 500);
  }
}
