import {
  ManualResolutionAction,
  parseAmountToMinorUnits,
  ResolveVerificationSchema,
  VerificationStatus,
  type VerificationRecord,
} from '@trxverified/shared';
import { buildAuditLogRecord } from '@/lib/audit/logger';
import type { DataRepository } from '@/lib/db';
import { matchSubmission } from '@/lib/matching/engine';
import { recalculateOrderTotals } from '@/lib/matching/order-totals';
import { executeSyncJob, type SheetsTarget } from '@/lib/sheets/sync-engine';
import { ServiceError } from './submission-service';

export interface ResolveVerificationResult {
  verificationRecord: VerificationRecord;
  submissionStatus: VerificationStatus;
}

/**
 * Allows authorized Admins/Reviewers to manually resolve uncertain, duplicate, or pending
 * verification cases with mandatory reason, immutable audit logging, order recalculation,
 * and Google Sheets synchronization. Never modifies original Form response fields.
 */
export async function resolveVerificationCase(
  repo: DataRepository,
  idParam: string,
  rawBody: unknown,
  actor: { userId: string; email: string },
  sheetsGateway?: SheetsTarget,
  scheduleBackgroundSync?: (task: () => Promise<void>) => Promise<void> | void
): Promise<ResolveVerificationResult> {
  const parsed = ResolveVerificationSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ServiceError(
      'VALIDATION_ERROR',
      'Invalid manual resolution payload',
      400,
      parsed.error.flatten()
    );
  }

  const input = parsed.data;

  // Support resolving either by verification_record.id or payment_submission.id
  const matchedVerification = await repo.getVerificationRecordById(idParam);
  const submission = matchedVerification
    ? await repo.getSubmissionById(matchedVerification.submission_id)
    : await repo.getSubmissionById(idParam);

  if (!submission) {
    throw new ServiceError('NOT_FOUND', 'Verification case or submission not found', 404);
  }

  const existingRecord =
    matchedVerification ?? (await repo.getLatestVerificationBySubmission(submission.id));

  const prevStatus = submission.verification_status;

  if (input.action === ManualResolutionAction.RERUN_MATCH) {
    const evalRes = await matchSubmission(repo, submission.id);
    if (!evalRes) {
      throw new ServiceError('NOT_FOUND', 'Submission could not be re-matched', 404);
    }
    await repo.appendAuditLog(
      buildAuditLogRecord({
        entityType: 'payment_submission',
        entityId: submission.id,
        previousStatus: prevStatus,
        newStatus: evalRes.submission.verification_status,
        action: 'MANUAL_RERUN_MATCH',
        actorType: 'ADMIN',
        actorId: actor.email,
        reason: input.reason,
      })
    );
    if (sheetsGateway !== undefined) {
      const runSync = async () => {
        await executeSyncJob(repo, sheetsGateway, {
          sourceType: 'SUBMISSION',
          sourceId: submission.id,
          operation: 'SYNC_SUBMISSION',
        });
      };
      if (scheduleBackgroundSync) {
        await scheduleBackgroundSync(runSync);
      } else {
        await runSync();
      }
    }
    return {
      verificationRecord: evalRes.verificationRecord,
      submissionStatus: evalRes.submission.verification_status,
    };
  }

  const linkedIncomingId =
    input.incomingTransactionId ?? existingRecord?.incoming_transaction_id ?? null;

  let nextStatus: VerificationStatus;
  let verifiedAmountMinor = 0;

  if (
    input.action === ManualResolutionAction.CONFIRM ||
    input.action === ManualResolutionAction.RESOLVE_DUPLICATE
  ) {
    if (linkedIncomingId) {
      const alreadyVerified = await repo.findVerifiedRecordByIncomingId(linkedIncomingId);
      if (alreadyVerified && alreadyVerified.submission_id !== submission.id) {
        throw new ServiceError(
          'CONFLICT',
          'Linked incoming transaction is already verified for another submission',
          409
        );
      }
      const incoming = await repo.getIncomingById(linkedIncomingId);
      if (input.verifiedAmount !== undefined && input.verifiedAmount !== null) {
        const parsedAmt = parseAmountToMinorUnits(input.verifiedAmount);
        if (parsedAmt === null) {
          throw new ServiceError('INVALID_AMOUNT', 'Invalid verifiedAmount', 400);
        }
        verifiedAmountMinor = parsedAmt;
      } else if (incoming?.received_amount !== null && incoming?.received_amount !== undefined) {
        verifiedAmountMinor = incoming.received_amount;
      } else {
        verifiedAmountMinor = submission.submitted_amount;
      }
    } else {
      if (input.verifiedAmount !== undefined && input.verifiedAmount !== null) {
        const parsedAmt = parseAmountToMinorUnits(input.verifiedAmount);
        if (parsedAmt === null) {
          throw new ServiceError('INVALID_AMOUNT', 'Invalid verifiedAmount', 400);
        }
        verifiedAmountMinor = parsedAmt;
      } else {
        verifiedAmountMinor = submission.submitted_amount;
      }
    }
    nextStatus = VerificationStatus.VERIFIED;
  } else if (input.action === ManualResolutionAction.REJECT) {
    nextStatus = VerificationStatus.REJECTED;
    verifiedAmountMinor = 0;
  } else {
    nextStatus = VerificationStatus.NEEDS_REVIEW;
    verifiedAmountMinor = 0;
  }

  const nowIso = new Date().toISOString();
  const statusUpdates: Array<Promise<unknown>> = [
    repo.updateSubmissionStatus(submission.id, nextStatus),
  ];
  if (linkedIncomingId) {
    if (nextStatus === VerificationStatus.VERIFIED) {
      statusUpdates.push(repo.updateIncomingMatchStatus(linkedIncomingId, VerificationStatus.VERIFIED));
    } else {
      const verifiedForOther = await repo.findVerifiedRecordByIncomingId(linkedIncomingId);
      if (!verifiedForOther || verifiedForOther.submission_id === submission.id) {
        statusUpdates.push(
          repo.updateIncomingMatchStatus(linkedIncomingId, VerificationStatus.NEEDS_REVIEW)
        );
      }
    }
  }
  await Promise.all(statusUpdates);

  const [verificationRecord] = await Promise.all([
    repo.createVerificationRecord({
      submission_id: submission.id,
      incoming_transaction_id: linkedIncomingId,
      match_status: nextStatus,
      trx_match: existingRecord?.trx_match ?? Boolean(linkedIncomingId),
      sender_match: existingRecord?.sender_match ?? false,
      amount_match: existingRecord?.amount_match ?? verifiedAmountMinor === submission.submitted_amount,
      provider_match: existingRecord?.provider_match ?? true,
      receiver_match: existingRecord?.receiver_match ?? true,
      verification_method: `ADMIN_${input.action}`,
      verification_reason: input.reason,
      verified_amount: verifiedAmountMinor,
      verified_at: nextStatus === VerificationStatus.VERIFIED ? nowIso : null,
    }),
    repo.appendAuditLog(
      buildAuditLogRecord({
        entityType: 'payment_submission',
        entityId: submission.id,
        previousStatus: prevStatus,
        newStatus: nextStatus,
        action: `MANUAL_${input.action}`,
        actorType: 'ADMIN',
        actorId: actor.email,
        reason: input.reason,
      })
    ),
  ]);

  if (submission.order_id) {
    await recalculateOrderTotals(repo, submission.order_id, actor.email);
  }

  if (sheetsGateway !== undefined) {
    const runSync = async () => {
      await executeSyncJob(repo, sheetsGateway, {
        sourceType: 'SUBMISSION',
        sourceId: submission.id,
        operation: 'SYNC_SUBMISSION',
      });
    };
    if (scheduleBackgroundSync) {
      await scheduleBackgroundSync(runSync);
    } else {
      await runSync();
    }
  }

  return {
    verificationRecord,
    submissionStatus: nextStatus,
  };
}
