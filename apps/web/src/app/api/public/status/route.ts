import {
  formatMinorUnits,
  normalizeProvider,
  normalizeTrxId,
  VerificationStatus,
} from '@trxverified/shared';
import type { NextRequest } from 'next/server';
import { getAuthoritativeRepository } from '@/lib/db';
import { hasSupabaseConfig } from '@/lib/env';
import { checkRateLimit, getClientIp } from '@/lib/http/rate-limit';
import { apiError, apiSuccess } from '@/lib/http/response';

const SAFE_STATUS_MESSAGES: Record<VerificationStatus, string> = {
  [VerificationStatus.VERIFIED]: 'Payment verified and confirmed.',
  [VerificationStatus.PENDING]: 'Submission received; awaiting incoming payment confirmation.',
  [VerificationStatus.NEEDS_REVIEW]: 'Payment claim is queued for manual organizer review.',
  [VerificationStatus.DUPLICATE]: 'Duplicate Transaction ID detected; queued for organizer review.',
  [VerificationStatus.REJECTED]: 'Payment claim was rejected by the organizer.',
  [VerificationStatus.UNMATCHED]: 'No matching payment record found yet.',
};

/**
 * Public, PII-redacted payment status lookup by `submissionId` or (`provider` + `trxId`).
 * Never exposes payer name, email, phone numbers, sender number, or raw form payloads.
 */
export async function GET(request: NextRequest) {
  const ip = getClientIp(request);
  if (!checkRateLimit(`public-status:${ip}`, 40, 60_000)) {
    return apiError('RATE_LIMITED', 'Too many status requests. Please wait a minute.', 429);
  }

  if (!hasSupabaseConfig()) {
    return apiError('SERVICE_UNAVAILABLE', 'Database is not configured', 503);
  }

  const url = new URL(request.url);
  const submissionIdParam = url.searchParams.get('submissionId')?.trim();
  const trxIdParam = normalizeTrxId(url.searchParams.get('trxId'));
  const providerParam = url.searchParams.get('provider');

  if (!submissionIdParam && !trxIdParam) {
    return apiError(
      'VALIDATION_ERROR',
      'Provide either submissionId or (provider + trxId) to check payment status.',
      400
    );
  }

  try {
    const repo = getAuthoritativeRepository();
    let submission = submissionIdParam
      ? await repo.getSubmissionBySubmissionId(submissionIdParam)
      : null;

    if (!submission && trxIdParam) {
      const normalizedProvider = normalizeProvider(providerParam || 'BKASH');
      if (!normalizedProvider) {
        return apiError('VALIDATION_ERROR', 'Valid payment provider is required with trxId.', 400);
      }
      const matches = await repo.findSubmissionsByProviderAndTrx(normalizedProvider, trxIdParam);
      if (matches.length > 0) {
        matches.sort((a, b) => b.submitted_at.localeCompare(a.submitted_at));
        submission = matches[0]!;
      }
    }

    if (!submission) {
      return apiSuccess({ found: false }, 200);
    }

    const [project, latestVerif] = await Promise.all([
      repo.getProjectById(submission.project_id),
      repo.getLatestVerificationBySubmission(submission.id),
    ]);

    return apiSuccess(
      {
        found: true,
        submissionId: submission.submission_id,
        projectCode: project?.project_code ?? null,
        projectName: project?.project_name ?? null,
        provider: submission.provider,
        verificationStatus: submission.verification_status,
        submittedAmount: formatMinorUnits(submission.submitted_amount),
        verifiedAmount: formatMinorUnits(latestVerif?.verified_amount ?? 0),
        quantity: submission.quantity ?? 1,
        submittedAt: submission.submitted_at,
        verifiedAt: latestVerif?.verified_at ?? null,
        statusMessage:
          SAFE_STATUS_MESSAGES[submission.verification_status] ??
          'Status unavailable; contact organizer.',
      },
      200
    );
  } catch (err) {
    console.error('[GET /api/public/status]', err);
    return apiError('INTERNAL_ERROR', 'Failed to lookup payment status', 500);
  }
}
