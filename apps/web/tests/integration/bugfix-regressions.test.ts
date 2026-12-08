import { beforeEach, describe, expect, it } from 'vitest';
import {
  ManualResolutionAction,
  OrderPaymentStatus,
  PaymentProvider,
  VerificationStatus,
} from '@trxverified/shared';
import { InMemoryRepository } from '@/lib/db';
import { fetchAllSubmissions } from '@/lib/db/pagination';
import { ingestIncomingTransaction } from '@/lib/services/incoming-service';
import { resolveVerificationCase } from '@/lib/services/manual-review-service';
import { ingestSubmission, ServiceError } from '@/lib/services/submission-service';

describe('Debugging & Error Recovery Regression Tests', () => {
  let repo: InMemoryRepository;
  let projectId: string;

  beforeEach(async () => {
    repo = new InMemoryRepository();
    const project = await repo.createProject({
      project_name: 'Regression Test Project',
      project_code: 'REG_2026',
      description: null,
      is_active: true,
    });
    projectId = project.id;
  });

  it('Bug 3: resolves linked incoming_transaction_id when confirming by submission.id without explicit incomingTransactionId', async () => {
    const order = await repo.createOrder({
      order_reference: 'ORD-REG-3',
      project_id: projectId,
      customer_name: 'Tariqul',
      customer_email: null,
      customer_phone: null,
      customer_identifier: null,
      total_amount: 50000,
      verified_amount: 0,
      due_amount: 50000,
      payment_status: OrderPaymentStatus.UNPAID,
    });

    const inc = await ingestIncomingTransaction(
      repo,
      {
        eventId: 'EVT-REG-3',
        provider: 'BKASH',
        trxId: 'TRXREG3',
        senderNumber: '01711000003',
        receivedAmount: '400.00',
        parsingConfidence: 0.98,
      },
      { actorType: 'ANDROID_DEVICE', actorId: 'DEV-1' }
    );

    const sub = await ingestSubmission(repo, {
      submissionId: 'SUB-REG-3',
      projectCode: 'REG_2026',
      orderReference: 'ORD-REG-3',
      name: 'Tariqul',
      senderNumber: '01711000003',
      provider: 'bKash',
      submittedTrxId: 'TRXREG3',
      submittedAmount: '500.00',
      formResponseRaw: {},
    });
    expect(sub.submission.verification_status).toBe(VerificationStatus.NEEDS_REVIEW);

    // Confirm using submission.id directly (as /review UI does) without passing incomingTransactionId
    const res = await resolveVerificationCase(
      repo,
      sub.submission.id,
      {
        action: ManualResolutionAction.CONFIRM,
        reason: 'Confirmed actual received amount from merchant portal',
      },
      { userId: 'admin-1', email: 'admin@org.test' }
    );

    expect(res.submissionStatus).toBe(VerificationStatus.VERIFIED);
    expect(res.verificationRecord.incoming_transaction_id).toBe(inc.transaction.id);
    expect(res.verificationRecord.verified_amount).toBe(40000);

    const refreshedInc = await repo.getIncomingById(inc.transaction.id);
    expect(refreshedInc?.match_status).toBe(VerificationStatus.VERIFIED);

    const refreshedOrder = await repo.getOrderById(order.id);
    expect(refreshedOrder?.verified_amount).toBe(40000);
    expect(refreshedOrder?.due_amount).toBe(10000);
    expect(refreshedOrder?.payment_status).toBe(OrderPaymentStatus.PARTIALLY_PAID);

    // Attempting to confirm another submission using the same incoming transaction must fail with 409 CONFLICT
    const impostor = await ingestSubmission(repo, {
      submissionId: 'SUB-REG-3B',
      projectCode: 'REG_2026',
      name: 'Impostor',
      senderNumber: '01799999999',
      provider: 'bKash',
      submittedTrxId: 'TRXREG3',
      submittedAmount: '400.00',
      formResponseRaw: {},
    });
    await expect(
      resolveVerificationCase(
        repo,
        impostor.submission.id,
        {
          action: ManualResolutionAction.CONFIRM,
          reason: 'Should conflict',
          incomingTransactionId: inc.transaction.id,
        },
        { userId: 'admin-1', email: 'admin@org.test' }
      )
    ).rejects.toBeInstanceOf(ServiceError);
  });

  it('Bug 4: recalculates order totals accurately even when global submission count exceeds 500', async () => {
    const order = await repo.createOrder({
      order_reference: 'ORD-SCALE-1',
      project_id: projectId,
      customer_name: 'Scale Payer',
      customer_email: null,
      customer_phone: null,
      customer_identifier: null,
      total_amount: 50000, // 500.00 BDT
      verified_amount: 0,
      due_amount: 50000,
      payment_status: OrderPaymentStatus.UNPAID,
    });

    // Older payment 1 (250.00 BDT)
    await ingestIncomingTransaction(
      repo,
      {
        eventId: 'EVT-SCALE-1',
        provider: 'BKASH',
        trxId: 'TRXSCALE1',
        senderNumber: '01711110001',
        receivedAmount: '250.00',
        parsingConfidence: 0.99,
      },
      { actorType: 'ANDROID_DEVICE', actorId: 'DEV-1' }
    );
    await ingestSubmission(repo, {
      submissionId: 'SUB-SCALE-OLD',
      projectCode: 'REG_2026',
      orderReference: 'ORD-SCALE-1',
      name: 'Scale Payer',
      senderNumber: '01711110001',
      provider: 'bKash',
      submittedTrxId: 'TRXSCALE1',
      submittedAmount: '250.00',
      submittedAt: '2026-12-01T00:00:00.000Z',
      formResponseRaw: {},
    });

    // Insert 520 unrelated submissions to exceed old limit: 500 window
    for (let i = 0; i < 520; i++) {
      await repo.upsertSubmission({
        submission_id: `SUB-FILL-${i}`,
        order_id: null,
        project_id: projectId,
        name: `Filler ${i}`,
        email: null,
        customer_phone: null,
        customer_identifier: null,
        sender_number: '01700000000',
        provider: PaymentProvider.BKASH,
        submitted_trx_id: `FILLTRX${i}`,
        submitted_amount: 1000,
        claimed_receiver_account: null,
        purpose: null,
        screenshot_url: null,
        form_response_raw: {},
        google_sheet_id: null,
        google_sheet_tab: null,
        google_sheet_row_reference: null,
        verification_status: VerificationStatus.PENDING,
        synchronization_status: 'PENDING_SYNC',
        submitted_at: new Date(Date.UTC(2026, 11, 2, 0, 0, i)).toISOString(),
      });
    }

    // Newer payment 2 (250.00 BDT) on the same order -> must total 500.00 (PAID), not 250.00!
    await ingestIncomingTransaction(
      repo,
      {
        eventId: 'EVT-SCALE-2',
        provider: 'BKASH',
        trxId: 'TRXSCALE2',
        senderNumber: '01711110001',
        receivedAmount: '250.00',
        parsingConfidence: 0.99,
      },
      { actorType: 'ANDROID_DEVICE', actorId: 'DEV-1' }
    );
    await ingestSubmission(repo, {
      submissionId: 'SUB-SCALE-NEW',
      projectCode: 'REG_2026',
      orderReference: 'ORD-SCALE-1',
      name: 'Scale Payer',
      senderNumber: '01711110001',
      provider: 'bKash',
      submittedTrxId: 'TRXSCALE2',
      submittedAmount: '250.00',
      submittedAt: '2026-12-08T00:00:00.000Z',
      formResponseRaw: {},
    });

    const refreshedOrder = await repo.getOrderById(order.id);
    expect(refreshedOrder?.verified_amount).toBe(50000);
    expect(refreshedOrder?.due_amount).toBe(0);
    expect(refreshedOrder?.payment_status).toBe(OrderPaymentStatus.PAID);

    const allSubs = await fetchAllSubmissions(repo);
    expect(allSubs.length).toBe(522);
  });
});
