import {
  receiverAccountsMatch,
  VerificationStatus,
  type IncomingTransaction,
  type PaymentSubmission,
  type VerificationRecord,
} from '@trxverified/shared';
import { buildAuditLogRecord } from '@/lib/audit/logger';
import type { DataRepository } from '@/lib/db';
import { recalculateOrderTotals } from './order-totals';

export interface MatchEvaluation {
  submission: PaymentSubmission;
  incomingTransaction: IncomingTransaction | null;
  verificationRecord: VerificationRecord;
}

export interface MatchingSweepSummary {
  processed: number;
  verified: number;
  needsReview: number;
  duplicate: number;
  stillPending: number;
}

const DEFAULT_TIME_WINDOW_HOURS = 72;
const MIN_AUTO_VERIFY_CONFIDENCE = 0.7;

function withinTimeWindow(
  submittedAtIso: string,
  txTimestampIso: string | null,
  windowHours: number
): boolean {
  if (!txTimestampIso) return true;
  const subMs = Date.parse(submittedAtIso);
  const txMs = Date.parse(txTimestampIso);
  if (Number.isNaN(subMs) || Number.isNaN(txMs)) return true;
  return Math.abs(subMs - txMs) <= windowHours * 3600 * 1000;
}

async function recordSubmissionOutcome(params: {
  repo: DataRepository;
  submission: PaymentSubmission;
  incoming: IncomingTransaction | null;
  status: VerificationStatus;
  trxMatch: boolean;
  senderMatch: boolean;
  amountMatch: boolean;
  providerMatch: boolean;
  receiverMatch: boolean;
  method: string;
  reason: string;
  verifiedAmount: number;
}): Promise<MatchEvaluation> {
  const {
    repo,
    submission,
    incoming,
    status,
    trxMatch,
    senderMatch,
    amountMatch,
    providerMatch,
    receiverMatch,
    method,
    reason,
    verifiedAmount,
  } = params;

  const prevStatus = submission.verification_status;
  const updatedSubmission =
    prevStatus === status
      ? submission
      : (await repo.updateSubmissionStatus(submission.id, status)) ?? submission;

  const nowIso = new Date().toISOString();
  const verificationRecord = await repo.createVerificationRecord({
    submission_id: submission.id,
    incoming_transaction_id: incoming?.id ?? null,
    match_status: status,
    trx_match: trxMatch,
    sender_match: senderMatch,
    amount_match: amountMatch,
    provider_match: providerMatch,
    receiver_match: receiverMatch,
    verification_method: method,
    verification_reason: reason,
    verified_amount: status === VerificationStatus.VERIFIED ? verifiedAmount : 0,
    verified_at: status === VerificationStatus.VERIFIED ? nowIso : null,
  });

  if (incoming) {
    const nextIncomingStatus =
      status === VerificationStatus.VERIFIED
        ? VerificationStatus.VERIFIED
        : status === VerificationStatus.DUPLICATE
          ? incoming.match_status === VerificationStatus.VERIFIED
            ? VerificationStatus.VERIFIED
            : VerificationStatus.DUPLICATE
          : VerificationStatus.NEEDS_REVIEW;
    await repo.updateIncomingMatchStatus(incoming.id, nextIncomingStatus);
  }

  if (prevStatus !== status || status === VerificationStatus.VERIFIED) {
    await repo.appendAuditLog(
      buildAuditLogRecord({
        entityType: 'payment_submission',
        entityId: submission.id,
        previousStatus: prevStatus,
        newStatus: status,
        action: 'MATCHING_ENGINE_EVALUATED',
        actorType: 'SYSTEM',
        actorId: 'MATCHING_ENGINE',
        reason,
      })
    );
  }

  if (status === VerificationStatus.VERIFIED && submission.order_id) {
    await recalculateOrderTotals(repo, submission.order_id);
  }

  return {
    submission: updatedSubmission,
    incomingTransaction: incoming,
    verificationRecord,
  };
}

/**
 * Evaluates a single submission against incoming transactions (Cases 01–05, 07–09).
 */
export async function matchSubmission(
  repo: DataRepository,
  submissionIdUuid: string,
  timeWindowHours = DEFAULT_TIME_WINDOW_HOURS
): Promise<MatchEvaluation | null> {
  const submission = await repo.getSubmissionById(submissionIdUuid);
  if (!submission) return null;

  // Do not alter finalized statuses automatically
  if (
    submission.verification_status === VerificationStatus.VERIFIED ||
    submission.verification_status === VerificationStatus.REJECTED
  ) {
    const existing = await repo.getLatestVerificationBySubmission(submission.id);
    if (existing) {
      return { submission, incomingTransaction: null, verificationRecord: existing };
    }
  }

  // Case 09: Submission lacks a Transaction ID -> NEEDS_REVIEW
  if (!submission.submitted_trx_id) {
    return recordSubmissionOutcome({
      repo,
      submission,
      incoming: null,
      status: VerificationStatus.NEEDS_REVIEW,
      trxMatch: false,
      senderMatch: false,
      amountMatch: false,
      providerMatch: true,
      receiverMatch: false,
      method: 'AUTO_MATCHER',
      reason: 'Submission is missing Transaction ID; manual review required',
      verifiedAmount: 0,
    });
  }

  // Check duplicate submissions claiming the same (provider, trx_id)
  const siblingSubmissions = (
    await repo.findSubmissionsByProviderAndTrx(submission.provider, submission.submitted_trx_id)
  ).filter((s) => s.verification_status !== VerificationStatus.REJECTED);

  const incomingCandidates = await repo.findIncomingByProviderAndTrx(
    submission.provider,
    submission.submitted_trx_id
  );

  // Case 02: TRX ID not found yet -> PENDING (supports Form arriving before Notification)
  if (incomingCandidates.length === 0) {
    if (siblingSubmissions.length > 1) {
      return recordSubmissionOutcome({
        repo,
        submission,
        incoming: null,
        status: VerificationStatus.DUPLICATE,
        trxMatch: false,
        senderMatch: false,
        amountMatch: false,
        providerMatch: true,
        receiverMatch: false,
        method: 'AUTO_MATCHER',
        reason: 'Multiple submissions share the same provider and Transaction ID',
        verifiedAmount: 0,
      });
    }

    return recordSubmissionOutcome({
      repo,
      submission,
      incoming: null,
      status: VerificationStatus.PENDING,
      trxMatch: false,
      senderMatch: false,
      amountMatch: false,
      providerMatch: true,
      receiverMatch: false,
      method: 'AUTO_MATCHER',
      reason: 'No matching incoming transaction found yet; awaiting notification',
      verifiedAmount: 0,
    });
  }

  // Filter candidate if multiple receiving accounts exist and submission claimed a receiver
  let candidate = incomingCandidates[0]!;
  if (incomingCandidates.length > 1 && submission.claimed_receiver_account) {
    for (const tx of incomingCandidates) {
      if (tx.receiving_account_id) {
        const acc = await repo.findReceivingAccountById(tx.receiving_account_id);
        if (
          acc &&
          (receiverAccountsMatch(submission.claimed_receiver_account, acc.account_identifier_masked) ||
            receiverAccountsMatch(submission.claimed_receiver_account, acc.account_alias))
        ) {
          candidate = tx;
          break;
        }
      }
    }
  }

  // Case 05: Incoming transaction already verified for another submission -> DUPLICATE
  const alreadyVerified = await repo.findVerifiedRecordByIncomingId(candidate.id);
  if (alreadyVerified && alreadyVerified.submission_id !== submission.id) {
    return recordSubmissionOutcome({
      repo,
      submission,
      incoming: candidate,
      status: VerificationStatus.DUPLICATE,
      trxMatch: true,
      senderMatch: false,
      amountMatch: false,
      providerMatch: true,
      receiverMatch: false,
      method: 'AUTO_MATCHER',
      reason: 'Incoming transaction already confirmed another submission (duplicate claim)',
      verifiedAmount: 0,
    });
  }

  // Case 05b: Multiple active submissions compete for the same unverified TRX ID -> DUPLICATE
  if (siblingSubmissions.length > 1) {
    for (const sibling of siblingSubmissions) {
      if (sibling.id !== submission.id && sibling.verification_status !== VerificationStatus.DUPLICATE) {
        await recordSubmissionOutcome({
          repo,
          submission: sibling,
          incoming: candidate,
          status: VerificationStatus.DUPLICATE,
          trxMatch: true,
          senderMatch: false,
          amountMatch: false,
          providerMatch: true,
          receiverMatch: false,
          method: 'AUTO_MATCHER',
          reason: 'Multiple submissions claim the same Transaction ID; manual resolution required',
          verifiedAmount: 0,
        });
      }
    }
    return recordSubmissionOutcome({
      repo,
      submission,
      incoming: candidate,
      status: VerificationStatus.DUPLICATE,
      trxMatch: true,
      senderMatch: false,
      amountMatch: false,
      providerMatch: true,
      receiverMatch: false,
      method: 'AUTO_MATCHER',
      reason: 'Multiple submissions claim the same Transaction ID; manual resolution required',
      verifiedAmount: 0,
    });
  }

  // Case 09: Incomplete incoming notification details or low confidence -> NEEDS_REVIEW
  const incompleteIncoming =
    !candidate.trx_id ||
    candidate.received_amount === null ||
    (candidate.parsing_confidence !== null && candidate.parsing_confidence < MIN_AUTO_VERIFY_CONFIDENCE);

  const project = await repo.getProjectById(submission.project_id);
  const unitFixedAmount =
    project?.fixed_amount !== undefined && project?.fixed_amount !== null && project.fixed_amount > 0
      ? project.fixed_amount
      : null;
  const quantity = submission.quantity && submission.quantity > 0 ? Math.trunc(submission.quantity) : 1;
  const expectedFixedTotal = unitFixedAmount !== null ? unitFixedAmount * quantity : null;

  const trxMatch = Boolean(candidate.trx_id && candidate.trx_id === submission.submitted_trx_id);
  const providerMatch = candidate.provider === submission.provider;
  const amountMatch = expectedFixedTotal !== null
    ? candidate.received_amount !== null &&
      candidate.received_amount === expectedFixedTotal &&
      (submission.submitted_amount === 0 || submission.submitted_amount === expectedFixedTotal)
    : candidate.received_amount !== null && candidate.received_amount === submission.submitted_amount;

  // Sender validation: both present & equal; missing sender cannot auto-verify
  const senderMatch = Boolean(
    submission.sender_number &&
      candidate.sender_number &&
      submission.sender_number === candidate.sender_number
  );

  // Receiving account validation (claimed account + optional strict project-account routing)
  let receiverMatch = true;
  let receiverMismatchReason = 'Claimed receiving account does not match actual receiving account';

  const actualAccount = candidate.receiving_account_id
    ? await repo.findReceivingAccountById(candidate.receiving_account_id)
    : null;

  if (submission.claimed_receiver_account) {
    if (!actualAccount) {
      receiverMatch = false;
    } else {
      receiverMatch =
        receiverAccountsMatch(submission.claimed_receiver_account, actualAccount.account_identifier_masked) ||
        receiverAccountsMatch(submission.claimed_receiver_account, actualAccount.account_alias);
    }
  }

  if (receiverMatch && project?.strict_receiver_match) {
    if (!actualAccount || !actualAccount.is_active || actualAccount.project_id !== project.id) {
      receiverMatch = false;
      receiverMismatchReason =
        'Incoming transaction arrived on a receiving account not strictly linked to this project';
    }
  }

  const timeValid = withinTimeWindow(
    submission.submitted_at,
    candidate.transaction_timestamp,
    timeWindowHours
  );

  if (incompleteIncoming) {
    return recordSubmissionOutcome({
      repo,
      submission,
      incoming: candidate,
      status: VerificationStatus.NEEDS_REVIEW,
      trxMatch,
      senderMatch,
      amountMatch,
      providerMatch,
      receiverMatch,
      method: 'AUTO_MATCHER',
      reason: 'Incoming notification has incomplete or low-confidence fields',
      verifiedAmount: 0,
    });
  }

  // Case 03: Amount mismatch -> NEEDS_REVIEW
  if (!amountMatch) {
    const mismatchReason =
      expectedFixedTotal !== null
        ? `Fixed project amount mismatch (${quantity} x ${unitFixedAmount}): expected ${expectedFixedTotal} minor units, submitted ${submission.submitted_amount}, received ${candidate.received_amount}`
        : `Amount mismatch: submitted ${submission.submitted_amount} minor units vs received ${candidate.received_amount}`;
    return recordSubmissionOutcome({
      repo,
      submission,
      incoming: candidate,
      status: VerificationStatus.NEEDS_REVIEW,
      trxMatch,
      senderMatch,
      amountMatch: false,
      providerMatch,
      receiverMatch,
      method: 'AUTO_MATCHER',
      reason: mismatchReason,
      verifiedAmount: 0,
    });
  }

  // Case 04: Sender mismatch or missing sender -> NEEDS_REVIEW
  if (!senderMatch) {
    return recordSubmissionOutcome({
      repo,
      submission,
      incoming: candidate,
      status: VerificationStatus.NEEDS_REVIEW,
      trxMatch,
      senderMatch: false,
      amountMatch,
      providerMatch,
      receiverMatch,
      method: 'AUTO_MATCHER',
      reason: `Sender number mismatch or missing (${submission.sender_number ?? 'N/A'} vs ${candidate.sender_number ?? 'N/A'})`,
      verifiedAmount: 0,
    });
  }

  if (!receiverMatch) {
    return recordSubmissionOutcome({
      repo,
      submission,
      incoming: candidate,
      status: VerificationStatus.NEEDS_REVIEW,
      trxMatch,
      senderMatch,
      amountMatch,
      providerMatch,
      receiverMatch: false,
      method: 'AUTO_MATCHER',
      reason: receiverMismatchReason,
      verifiedAmount: 0,
    });
  }

  if (!timeValid) {
    return recordSubmissionOutcome({
      repo,
      submission,
      incoming: candidate,
      status: VerificationStatus.NEEDS_REVIEW,
      trxMatch,
      senderMatch,
      amountMatch,
      providerMatch,
      receiverMatch,
      method: 'AUTO_MATCHER',
      reason: `Timestamp difference exceeds ${timeWindowHours}h tolerance window`,
      verifiedAmount: 0,
    });
  }

  // Case 01: Exact Match -> VERIFIED
  return recordSubmissionOutcome({
    repo,
    submission,
    incoming: candidate,
    status: VerificationStatus.VERIFIED,
    trxMatch,
    senderMatch,
    amountMatch,
    providerMatch,
    receiverMatch,
    method: 'AUTO_MATCHER',
    reason: 'Exact match across TRX ID, provider, amount, sender, and receiving account',
    verifiedAmount: candidate.received_amount!,
  });
}

/**
 * Triggered when an incoming transaction arrives: attempts to match PENDING submissions
 * sharing the same provider + TRX ID (Case 07 & Case 06).
 */
export async function matchIncomingTransaction(
  repo: DataRepository,
  incomingUuid: string,
  timeWindowHours = DEFAULT_TIME_WINDOW_HOURS
): Promise<MatchEvaluation[]> {
  const incoming = await repo.getIncomingById(incomingUuid);
  if (!incoming || !incoming.trx_id) return [];

  const submissions = await repo.findSubmissionsByProviderAndTrx(
    incoming.provider,
    incoming.trx_id
  );
  const candidates = submissions.filter(
    (s) =>
      s.verification_status === VerificationStatus.PENDING ||
      s.verification_status === VerificationStatus.NEEDS_REVIEW
  );

  if (candidates.length === 0) {
    return [];
  }

  const results: MatchEvaluation[] = [];
  for (const sub of candidates) {
    const res = await matchSubmission(repo, sub.id, timeWindowHours);
    if (res) results.push(res);
  }
  return results;
}

/**
 * Sweeps all PENDING submissions and attempts matching against incoming transactions.
 */
export async function runPendingMatchingSweep(
  repo: DataRepository,
  timeWindowHours = DEFAULT_TIME_WINDOW_HOURS
): Promise<MatchingSweepSummary> {
  const pending = await repo.listSubmissions({
    status: VerificationStatus.PENDING,
    limit: 200,
  });

  const summary: MatchingSweepSummary = {
    processed: 0,
    verified: 0,
    needsReview: 0,
    duplicate: 0,
    stillPending: 0,
  };

  for (const sub of pending.items) {
    const res = await matchSubmission(repo, sub.id, timeWindowHours);
    if (!res) continue;
    summary.processed += 1;
    switch (res.submission.verification_status) {
      case VerificationStatus.VERIFIED:
        summary.verified += 1;
        break;
      case VerificationStatus.NEEDS_REVIEW:
        summary.needsReview += 1;
        break;
      case VerificationStatus.DUPLICATE:
        summary.duplicate += 1;
        break;
      case VerificationStatus.PENDING:
        summary.stillPending += 1;
        break;
    }
  }

  return summary;
}
