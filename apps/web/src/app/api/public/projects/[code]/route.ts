import { formatMinorUnits } from '@trxverified/shared';
import type { NextRequest } from 'next/server';
import { getAuthoritativeRepository } from '@/lib/db';
import { hasSupabaseConfig } from '@/lib/env';
import { apiError, apiSuccess } from '@/lib/http/response';

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ code: string }> }
) {
  if (!hasSupabaseConfig()) {
    return apiError('SERVICE_UNAVAILABLE', 'Database is not configured', 503);
  }

  const { code } = await context.params;
  if (!code || !code.trim()) {
    return apiError('VALIDATION_ERROR', 'Project code is required', 400);
  }

  try {
    const repo = getAuthoritativeRepository();
    const project = await repo.getProjectByCode(code);
    if (!project || !project.is_active) {
      return apiError('NOT_FOUND', 'Active project not found', 404);
    }

    const allAccounts = await repo.listReceivingAccounts(project.id);
    const activeAccounts = allAccounts.filter((a) =>
      project.strict_receiver_match ? a.is_active && a.project_id === project.id : a.is_active
    );

    return apiSuccess(
      {
        projectCode: project.project_code,
        projectName: project.project_name,
        description: project.description,
        fixedAmountMinor: project.fixed_amount ?? null,
        fixedAmountFormatted:
          project.fixed_amount != null && project.fixed_amount > 0
            ? formatMinorUnits(project.fixed_amount)
            : null,
        paymentInstructions: project.payment_instructions ?? null,
        strictReceiverMatch: Boolean(project.strict_receiver_match),
        receivingAccounts: activeAccounts.map((a) => ({
          id: a.id,
          provider: a.provider,
          accountAlias: a.account_alias,
          accountIdentifierMasked: a.account_identifier_masked,
          currency: a.currency,
        })),
      },
      200
    );
  } catch (err) {
    console.error('[GET /api/public/projects/[code]]', err);
    return apiError('INTERNAL_ERROR', 'Failed to load project checkout details', 500);
  }
}
