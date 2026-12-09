import crypto from 'node:crypto';
import {
  formatMinorUnits,
  parseAmountToMinorUnits,
  PublicPreOrderSubmissionSchema,
} from '@trxverified/shared';
import type { NextRequest } from 'next/server';
import { getAuthoritativeRepository } from '@/lib/db';
import { hasSupabaseConfig } from '@/lib/env';
import { scheduleAfterOrAwait } from '@/lib/http/after-task';
import { checkRateLimit, getClientIp } from '@/lib/http/rate-limit';
import { apiError, apiSuccess } from '@/lib/http/response';
import { ingestSubmission, ServiceError } from '@/lib/services/submission-service';
import { createConfiguredSheetsResolver } from '@/lib/sheets/sync-engine';

function generatePublicSubmissionId(): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const randPart = crypto.randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase();
  return `SUB-${datePart}-${randPart}`;
}

export async function POST(request: NextRequest) {
  const ip = getClientIp(request);
  if (!checkRateLimit(`public-submit:${ip}`, 15, 60_000)) {
    return apiError('RATE_LIMITED', 'Too many submissions. Please wait a minute.', 429);
  }

  if (!hasSupabaseConfig()) {
    return apiError('SERVICE_UNAVAILABLE', 'Database is not configured', 503);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError('INVALID_JSON', 'Malformed JSON payload', 400);
  }

  const parsed = PublicPreOrderSubmissionSchema.safeParse(body);
  if (!parsed.success) {
    return apiError('VALIDATION_ERROR', 'Invalid pre-order form fields', 400, parsed.error.flatten());
  }

  const input = parsed.data;
  if (input.website && input.website.trim().length > 0) {
    return apiError('VALIDATION_ERROR', 'Submission rejected', 400);
  }

  try {
    const repo = getAuthoritativeRepository();
    const project = await repo.getProjectByCode(input.projectCode);
    if (!project || !project.is_active) {
      return apiError('PROJECT_NOT_FOUND', 'Active project not found', 404);
    }

    const quantity = input.quantity ?? 1;
    const hasFixed = project.fixed_amount != null && project.fixed_amount > 0;
    const submittedAmount = hasFixed
      ? formatMinorUnits(project.fixed_amount! * quantity)
      : input.submittedAmount ?? '';

    if (!submittedAmount || String(submittedAmount).trim() === '') {
      return apiError('VALIDATION_ERROR', 'Payment amount (BDT) is required for flexible projects', 400);
    }
    if (!hasFixed) {
      const minorCheck = parseAmountToMinorUnits(submittedAmount);
      if (minorCheck === null || minorCheck <= 0) {
        return apiError('VALIDATION_ERROR', 'Payment amount must be greater than 0 BDT', 400);
      }
    }

    const submissionId = generatePublicSubmissionId();
    const result = await ingestSubmission(
      repo,
      {
        submissionId,
        projectCode: project.project_code,
        name: input.name,
        email: input.email || null,
        customerPhone: input.customerPhone,
        senderNumber: input.senderNumber,
        provider: input.provider,
        submittedTrxId: input.submittedTrxId,
        submittedAmount,
        quantity,
        claimedReceiverAccount: input.claimedReceiverAccount || null,
        purpose: project.project_code,
        googleSheetId: project.google_sheet_id ?? null,
        googleSheetTab: project.google_sheet_tab ?? null,
        formResponseRaw: {
          source: 'PUBLIC_PREORDER_FORM',
          quantity,
          notes: input.notes ?? '',
        },
      },
      createConfiguredSheetsResolver(),
      scheduleAfterOrAwait
    );

    return apiSuccess(
      {
        submissionId: result.submission.submission_id,
        verificationStatus: result.submission.verification_status,
        submittedAmount: formatMinorUnits(result.submission.submitted_amount),
        quantity: result.submission.quantity ?? quantity,
      },
      201
    );
  } catch (err) {
    if (err instanceof ServiceError) {
      return apiError(err.code, err.message, err.status, err.details);
    }
    console.error('[POST /api/public/submissions]', err);
    return apiError('INTERNAL_ERROR', 'Failed to submit payment claim', 500);
  }
}
