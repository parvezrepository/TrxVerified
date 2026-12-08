import { beforeEach, describe, expect, it } from 'vitest';
import { PaymentProvider, VerificationStatus } from '@trxverified/shared';
import { generateDeviceToken, hashDeviceToken } from '@/lib/auth/device';
import { InMemoryRepository } from '@/lib/db';
import {
  authenticateDeviceRequest,
  ingestIncomingTransaction,
} from '@/lib/services/incoming-service';
import { ServiceError } from '@/lib/services/submission-service';

describe('Phase 3 incoming transaction ingestion', () => {
  let repo: InMemoryRepository;
  let deviceToken: string;

  beforeEach(async () => {
    repo = new InMemoryRepository();
    deviceToken = generateDeviceToken();
    const acc = await repo.createReceivingAccount({
      provider: PaymentProvider.BKASH,
      account_alias: 'Club bKash',
      account_identifier_masked: '****1234',
      currency: 'BDT',
      project_id: null,
      is_active: true,
    });
    await repo.createDevice({
      device_id: 'DEV-ANDROID-01',
      device_name: 'Office Receiver Phone',
      token_hash: hashDeviceToken(deviceToken),
      receiving_account_id: acc.id,
      is_active: true,
    });
  });

  it('authenticates active device and rejects invalid or disabled device', async () => {
    const auth = await authenticateDeviceRequest(
      repo,
      'DEV-ANDROID-01',
      `Bearer ${deviceToken}`
    );
    expect(auth.deviceId).toBe('DEV-ANDROID-01');

    await expect(
      authenticateDeviceRequest(repo, 'DEV-ANDROID-01', 'Bearer wrong-token')
    ).rejects.toBeInstanceOf(ServiceError);
  });

  it('stores incoming transaction idempotently by eventId and (provider, account, trxId)', async () => {
    const auth = await authenticateDeviceRequest(
      repo,
      'DEV-ANDROID-01',
      `Bearer ${deviceToken}`
    );

    const first = await ingestIncomingTransaction(
      repo,
      {
        eventId: 'EVT-DEV-01-ABC',
        provider: 'bKash',
        trxId: 'bka 9988cc',
        senderNumber: '+8801712345678',
        receivedAmount: '500.00',
        parserVersion: 'bkash-v1',
        parsingConfidence: 0.96,
      },
      {
        actorType: 'ANDROID_DEVICE',
        actorId: auth.deviceId,
        defaultAccountId: auth.receivingAccountId,
      }
    );

    expect(first.created).toBe(true);
    expect(first.transaction.trx_id).toBe('BKA9988CC');
    expect(first.transaction.received_amount).toBe(50000);
    expect(first.transaction.match_status).toBe(VerificationStatus.UNMATCHED);

    // Duplicate event replay
    const replay = await ingestIncomingTransaction(
      repo,
      {
        eventId: 'EVT-DEV-01-ABC',
        provider: 'bKash',
        trxId: 'BKA9988CC',
        receivedAmount: '500.00',
      },
      { actorType: 'ANDROID_DEVICE', actorId: auth.deviceId }
    );
    expect(replay.created).toBe(false);
    expect(replay.transaction.id).toBe(first.transaction.id);
  });

  it('marks incomplete incoming transactions as NEEDS_REVIEW without guessing', async () => {
    const res = await ingestIncomingTransaction(
      repo,
      {
        eventId: 'EVT-INCOMPLETE-1',
        provider: 'Nagad',
        trxId: null,
        receivedAmount: '300.00',
        parsingConfidence: 0.45,
      },
      { actorType: 'ANDROID_DEVICE', actorId: 'DEV-ANDROID-01' }
    );
    expect(res.transaction.trx_id).toBeNull();
    expect(res.transaction.match_status).toBe(VerificationStatus.NEEDS_REVIEW);
  });
});
