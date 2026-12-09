import {
  normalizePhoneNumber,
  normalizeProvider,
  normalizeTrxId,
  parseAmountToMinorUnits,
  SubmissionCreateSchema,
  SyncStatus,
  VerificationStatus,
  type PaymentSubmission,
} from '@trxverified/shared';
import { buildAuditLogRecord } from '@/lib/audit/logger';
import type { DataRepository, PaginatedResult, SubmissionQueryFilter } from '@/lib/db';
import { matchSubmission, type MatchEvaluation } from '@/lib/matching/engine';
import type { SheetsTarget } from '@/lib/sheets/sync-engine';
import { executeSyncJob } from '@/lib/sheets/sync-engine';

export class ServiceError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status: number,
    public readonly details?: unknown
  ) {
    super(message);
  }
}

export interface IngestSubmissionResult {
  submission: PaymentSubmission;
  created: boolean;
  matchEvaluation?: MatchEvaluation | null;
}

/**
 * Ingests a Google Form / Apps Script payment submission idempotently,
 * normalizing fields while preserving the original raw response payload.
 */
export async function ingestSubmission(
  repo: DataRepository,
  rawPayload: unknown,
  sheetsGateway?: SheetsTarget,
  scheduleBackgroundSync?: (task: () => Promise<void>) => Promise<void> | void
): Promise<IngestSubmissionResult> {
  const parsed = SubmissionCreateSchema.safeParse(rawPayload);
  if (!parsed.success) {
    throw new ServiceError(
      'VALIDATION_ERROR',
      'Invalid submission payload',
      400,
      parsed.error.flatten()
    );
  }

  const input = parsed.data;
  const amountMinor = parseAmountToMinorUnits(input.submittedAmount);
  if (amountMinor === null) {
    throw new ServiceError(
      'INVALID_AMOUNT',
      'Submitted amount must be a valid non-negative monetary value with up to 2 decimals',
      400
    );
  }

  // Idempotent fast-path check before project resolution
  const existing = await repo.getSubmissionBySubmissionId(input.submissionId);
  if (existing) {
    return { submission: existing, created: false };
  }

  let project = await repo.getProjectByCode(input.projectCode);
  if (!project) {
    const allProjects = await repo.listProjects();
    project =
      allProjects.find(
        (p) => p.project_name.trim().toLowerCase() === input.projectCode.trim().toLowerCase()
      ) ?? null;
  }

  if (!project || !project.is_active) {
    throw new ServiceError(
      'PROJECT_NOT_FOUND',
      `Active project not found for code/purpose: ${input.projectCode}`,
      404
    );
  }

  let orderId: string | null = null;
  if (input.orderReference) {
    const order = await repo.getOrderByReference(input.orderReference);
    if (order) {
      orderId = order.id;
    }
  }

  const provider = normalizeProvider(input.provider);
  if (!provider) {
    throw new ServiceError('INVALID_PROVIDER', 'Payment provider is required', 400);
  }

  const normalizedTrx = normalizeTrxId(input.submittedTrxId) ?? '';
  const initialStatus =
    normalizedTrx.length === 0 ? VerificationStatus.NEEDS_REVIEW : VerificationStatus.PENDING;

  const quantity = Math.max(1, Math.trunc(input.quantity ?? 1));
  const unitFixedAmount =
    project.fixed_amount != null && project.fixed_amount > 0 ? project.fixed_amount : null;

  // When a project enforces a fixed unit amount and the form omitted an amount field (0),
  // default the claim amount to (quantity * fixed_amount).
  const effectiveSubmittedAmount =
    amountMinor === 0 && unitFixedAmount !== null ? unitFixedAmount * quantity : amountMinor;

  const { record, created } = await repo.upsertSubmission({
    submission_id: input.submissionId,
    order_id: orderId,
    project_id: project.id,
    name: input.name,
    email: input.email || null,
    customer_phone: normalizePhoneNumber(input.customerPhone),
    customer_identifier: input.customerIdentifier ?? null,
    sender_number: normalizePhoneNumber(input.senderNumber),
    provider,
    submitted_trx_id: normalizedTrx,
    submitted_amount: effectiveSubmittedAmount,
    quantity,
    unit_amount: unitFixedAmount,
    claimed_receiver_account: input.claimedReceiverAccount ?? null,
    purpose: input.purpose ?? null,
    screenshot_url: input.screenshotUrl || null,
    form_response_raw: input.formResponseRaw,
    google_sheet_id: input.googleSheetId ?? project.google_sheet_id ?? null,
    google_sheet_tab: input.googleSheetTab ?? project.google_sheet_tab ?? null,
    google_sheet_row_reference: input.googleSheetRowReference ?? null,
    verification_status: initialStatus,
    synchronization_status: SyncStatus.PENDING_SYNC,
    submitted_at: input.submittedAt ?? new Date().toISOString(),
  });

  if (created) {
    await repo.appendAuditLog(
      buildAuditLogRecord({
        entityType: 'payment_submission',
        entityId: record.id,
        previousStatus: null,
        newStatus: record.verification_status,
        action: 'SUBMISSION_INGESTED',
        actorType: 'APPS_SCRIPT',
        actorId: input.submissionId,
        reason:
          normalizedTrx.length === 0
            ? 'Submitted without Transaction ID; flagged for manual review'
            : 'Initial form submission stored',
      })
    );

    const evaluation = await matchSubmission(repo, record.id);
    if (sheetsGateway !== undefined) {
      const runSync = async () => {
        await executeSyncJob(repo, sheetsGateway, {
          sourceType: 'SUBMISSION',
          sourceId: record.id,
          operation: 'SYNC_SUBMISSION',
        });
      };
      if (scheduleBackgroundSync) {
        await scheduleBackgroundSync(runSync);
      } else {
        await runSync();
      }
    }
    const refreshed = (await repo.getSubmissionById(record.id)) ?? evaluation?.submission ?? record;
    return {
      submission: refreshed,
      created: true,
      matchEvaluation: evaluation,
    };
  }

  return { submission: record, created: false, matchEvaluation: null };
}

/** Lists filtered submissions for the Admin Dashboard. */
export async function querySubmissions(
  repo: DataRepository,
  filter: SubmissionQueryFilter
): Promise<PaginatedResult<PaymentSubmission>> {
  return repo.listSubmissions(filter);
}
