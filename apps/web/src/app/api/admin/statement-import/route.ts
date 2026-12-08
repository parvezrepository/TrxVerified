import crypto from 'node:crypto';
import { AdminRole, IncomingSourceType } from '@trxverified/shared';
import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { getAuthenticatedAdmin } from '@/lib/auth/supabase';
import { getAuthoritativeRepository } from '@/lib/db';
import { apiError, apiSuccess } from '@/lib/http/response';
import { ingestIncomingTransaction } from '@/lib/services/incoming-service';
import { createConfiguredSheetsResolver } from '@/lib/sheets/sync-engine';

const StatementImportSchema = z.object({
  rows: z
    .array(
      z.object({
        provider: z.string().min(1),
        trxId: z.string().min(1),
        senderNumber: z.string().optional().nullable(),
        receivedAmount: z.union([z.string(), z.number()]),
        transactionTimestamp: z.string().optional().nullable(),
        receivingAccountAlias: z.string().optional().nullable(),
      })
    )
    .min(1)
    .max(200),
});

export async function POST(request: NextRequest) {
  const admin = await getAuthenticatedAdmin([AdminRole.ADMIN, AdminRole.REVIEWER]);
  if (!admin) return apiError('UNAUTHORIZED', 'Admin or reviewer role required', 401);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError('INVALID_JSON', 'Malformed JSON body', 400);
  }

  const parsed = StatementImportSchema.safeParse(body);
  if (!parsed.success) {
    return apiError('VALIDATION_ERROR', 'Invalid statement import rows', 400, parsed.error.flatten());
  }

  try {
    const repo = getAuthoritativeRepository();
    const gateway = createConfiguredSheetsResolver();
    let imported = 0;
    let duplicates = 0;

    for (const row of parsed.data.rows) {
      const eventHash = crypto
        .createHash('sha256')
        .update(`${row.provider}|${row.trxId}|${row.receivedAmount}`)
        .digest('hex')
        .slice(0, 16);

      const res = await ingestIncomingTransaction(
        repo,
        {
          eventId: `EVT-STMT-${eventHash}`,
          provider: row.provider,
          trxId: row.trxId,
          senderNumber: row.senderNumber ?? null,
          receivedAmount: row.receivedAmount,
          receivingAccountAlias: row.receivingAccountAlias ?? null,
          transactionTimestamp: row.transactionTimestamp ?? null,
          sourceType: IncomingSourceType.STATEMENT_IMPORT,
          parserVersion: 'admin-csv-v1',
          parsingConfidence: 1.0,
        },
        { actorType: 'ADMIN', actorId: admin.email },
        gateway
      );
      if (res.created) imported += 1;
      else duplicates += 1;
    }

    return apiSuccess({ imported, duplicates, totalProcessed: parsed.data.rows.length }, 200);
  } catch (err) {
    console.error('[POST /api/admin/statement-import]', err);
    return apiError('INTERNAL_ERROR', 'Failed to import statement rows', 500);
  }
}
