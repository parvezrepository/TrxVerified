import {
  IncomingTransactionCreateSchema,
  normalizePhoneNumber,
  normalizeProvider,
  normalizeTrxId,
  parseAmountToMinorUnits,
  VerificationStatus,
  type IncomingTransaction,
} from '@trxverified/shared';
import { buildAuditLogRecord } from '@/lib/audit/logger';
import { extractBearerToken, verifyDeviceTokenHash } from '@/lib/auth/device';
import type { DataRepository, IncomingQueryFilter, PaginatedResult } from '@/lib/db';
import { matchIncomingTransaction, type MatchEvaluation } from '@/lib/matching/engine';
import { executeSyncJob, type SheetsTarget } from '@/lib/sheets/sync-engine';
import { ServiceError } from './submission-service';

export interface AuthenticateDeviceResult {
  deviceId: string;
  receivingAccountId: string | null;
}

/**
 * Authenticates an authorized Android receiving device using `X-Device-Id`
 * and `Authorization: Bearer <token>` against SHA-256 hashes in `receiving_devices`.
 */
export async function authenticateDeviceRequest(
  repo: DataRepository,
  deviceIdHeader: string | null,
  authHeader: string | null
): Promise<AuthenticateDeviceResult> {
  const token = extractBearerToken(authHeader);
  if (!deviceIdHeader || !token) {
    throw new ServiceError('UNAUTHORIZED', 'Missing device credentials', 401);
  }

  const device = await repo.findDeviceByDeviceId(deviceIdHeader.trim());
  if (!device) {
    throw new ServiceError('UNAUTHORIZED', 'Unknown receiving device', 401);
  }
  if (!device.is_active) {
    throw new ServiceError('DEVICE_INACTIVE', 'Receiving device is disabled', 403);
  }
  if (!verifyDeviceTokenHash(token, device.token_hash)) {
    throw new ServiceError('UNAUTHORIZED', 'Invalid device token', 401);
  }

  await repo.touchDeviceLastSeen(device.device_id, new Date().toISOString());
  return {
    deviceId: device.device_id,
    receivingAccountId: device.receiving_account_id,
  };
}

export interface IngestIncomingResult {
  transaction: IncomingTransaction;
  created: boolean;
  matchEvaluations: MatchEvaluation[];
}

/**
 * Ingests a normalized incoming payment notification or statement entry idempotently.
 */
export async function ingestIncomingTransaction(
  repo: DataRepository,
  rawPayload: unknown,
  actor: { actorType: 'ANDROID_DEVICE' | 'ADMIN'; actorId: string; defaultAccountId?: string | null },
  sheetsGateway?: SheetsTarget
): Promise<IngestIncomingResult> {
  const parsed = IncomingTransactionCreateSchema.safeParse(rawPayload);
  if (!parsed.success) {
    throw new ServiceError(
      'VALIDATION_ERROR',
      'Invalid incoming transaction payload',
      400,
      parsed.error.flatten()
    );
  }

  const input = parsed.data;
  const provider = normalizeProvider(input.provider);
  if (!provider) {
    throw new ServiceError('INVALID_PROVIDER', 'Payment provider is required', 400);
  }

  let receivedAmountMinor: number | null = null;
  if (input.receivedAmount !== undefined && input.receivedAmount !== null && input.receivedAmount !== '') {
    receivedAmountMinor = parseAmountToMinorUnits(input.receivedAmount);
    if (receivedAmountMinor === null) {
      throw new ServiceError(
        'INVALID_AMOUNT',
        'Received amount must be a valid non-negative monetary value',
        400
      );
    }
  }

  let receivingAccountId = input.receivingAccountId ?? actor.defaultAccountId ?? null;
  if (!receivingAccountId && input.receivingAccountAlias) {
    const account = await repo.findReceivingAccountByAlias(provider, input.receivingAccountAlias);
    if (account) receivingAccountId = account.id;
  }

  const normalizedTrx = normalizeTrxId(input.trxId);
  const hasIncompleteDetails = !normalizedTrx || receivedAmountMinor === null;

  const { record, created } = await repo.insertIncomingTransaction({
    event_id: input.eventId,
    provider,
    trx_id: normalizedTrx,
    sender_number: normalizePhoneNumber(input.senderNumber),
    received_amount: receivedAmountMinor,
    currency: input.currency.toUpperCase(),
    receiving_account_id: receivingAccountId,
    transaction_timestamp: input.transactionTimestamp ?? null,
    source_type: input.sourceType,
    parser_version: input.parserVersion ?? null,
    parsing_confidence: input.parsingConfidence ?? null,
    match_status: hasIncompleteDetails ? VerificationStatus.NEEDS_REVIEW : VerificationStatus.UNMATCHED,
    raw_notification_redacted: input.rawNotificationRedacted ?? null,
    received_at: new Date().toISOString(),
  });

  let matchEvaluations: MatchEvaluation[] = [];
  if (created) {
    await repo.appendAuditLog(
      buildAuditLogRecord({
        entityType: 'incoming_transaction',
        entityId: record.id,
        previousStatus: null,
        newStatus: record.match_status,
        action: 'INCOMING_TRANSACTION_INGESTED',
        actorType: actor.actorType,
        actorId: actor.actorId,
        reason: hasIncompleteDetails
          ? 'Incoming transaction missing TRX ID or amount; marked NEEDS_REVIEW'
          : 'Incoming transaction stored awaiting match',
      })
    );

    if (!hasIncompleteDetails) {
      matchEvaluations = await matchIncomingTransaction(repo, record.id);
    }

    if (sheetsGateway !== undefined) {
      await executeSyncJob(repo, sheetsGateway, {
        sourceType: 'INCOMING',
        sourceId: record.id,
        operation: 'SYNC_INCOMING',
      });
      for (const ev of matchEvaluations) {
        await executeSyncJob(repo, sheetsGateway, {
          sourceType: 'SUBMISSION',
          sourceId: ev.submission.id,
          operation: 'SYNC_SUBMISSION',
        });
      }
    }
  }

  const latestTx = (await repo.getIncomingById(record.id)) ?? record;
  return { transaction: latestTx, created, matchEvaluations };
}

export async function queryIncomingTransactions(
  repo: DataRepository,
  filter: IncomingQueryFilter
): Promise<PaginatedResult<IncomingTransaction>> {
  return repo.listIncomingTransactions(filter);
}
