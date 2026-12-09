import { beforeEach, describe, expect, it } from 'vitest';
import {
  OrderPaymentStatus,
  PaymentProvider,
  VerificationStatus,
} from '@trxverified/shared';
import { InMemoryRepository } from '@/lib/db';
import { ingestIncomingTransaction } from '@/lib/services/incoming-service';
import { ingestSubmission } from '@/lib/services/submission-service';

describe('Phase 4 Centralized Matching Engine (Cases 01–10 & Order Totals)', () => {
  let repo: InMemoryRepository;
  let projectId: string;
  let accountId: string;

  beforeEach(async () => {
    repo = new InMemoryRepository();
    const proj = await repo.createProject({
      project_name: 'University Payments',
      project_code: 'UNI_PAY',
      description: 'Tuition & event fees',
      is_active: true,
    });
    projectId = proj.id;

    const acc = await repo.createReceivingAccount({
      provider: PaymentProvider.BKASH,
      account_alias: 'Uni bKash',
      account_identifier_masked: '****9999',
      currency: 'BDT',
      project_id: projectId,
      is_active: true,
    });
    accountId = acc.id;
  });

  it('Case 01 & 07: Form submitted before notification -> PENDING then VERIFIED', async () => {
    const order = await repo.createOrder({
      order_reference: 'ORD-01',
      project_id: projectId,
      customer_name: 'Nadia',
      customer_email: null,
      customer_phone: null,
      customer_identifier: 'ID-101',
      total_amount: 50000,
      verified_amount: 0,
      due_amount: 50000,
      payment_status: OrderPaymentStatus.UNPAID,
    });

    const sub = await ingestSubmission(repo, {
      submissionId: 'SUB-CASE-01',
      projectCode: 'UNI_PAY',
      orderReference: 'ORD-01',
      name: 'Nadia',
      senderNumber: '+8801711000001',
      provider: 'bKash',
      submittedTrxId: 'TRX001',
      submittedAmount: '500.00',
      claimedReceiverAccount: '01800009999',
      formResponseRaw: {},
    });
    expect(sub.submission.verification_status).toBe(VerificationStatus.PENDING);

    await ingestIncomingTransaction(
      repo,
      {
        eventId: 'EVT-CASE-01',
        provider: 'BKASH',
        trxId: 'trx001',
        senderNumber: '01711000001',
        receivedAmount: '500',
        receivingAccountId: accountId,
        parsingConfidence: 0.99,
      },
      { actorType: 'ANDROID_DEVICE', actorId: 'DEV-1' }
    );

    const updatedSub = await repo.getSubmissionById(sub.submission.id);
    const updatedOrder = await repo.getOrderById(order.id);
    expect(updatedSub?.verification_status).toBe(VerificationStatus.VERIFIED);
    expect(updatedOrder?.verified_amount).toBe(50000);
    expect(updatedOrder?.due_amount).toBe(0);
    expect(updatedOrder?.payment_status).toBe(OrderPaymentStatus.PAID);
  });

  it('Case 06 & 08: Notification arrives before Form -> UNMATCHED then VERIFIED', async () => {
    const inc = await ingestIncomingTransaction(
      repo,
      {
        eventId: 'EVT-CASE-08',
        provider: 'BKASH',
        trxId: 'TRX008',
        senderNumber: '01722000002',
        receivedAmount: '750.00',
        receivingAccountId: accountId,
        parsingConfidence: 0.95,
      },
      { actorType: 'ANDROID_DEVICE', actorId: 'DEV-1' }
    );
    expect(inc.transaction.match_status).toBe(VerificationStatus.UNMATCHED);

    const sub = await ingestSubmission(repo, {
      submissionId: 'SUB-CASE-08',
      projectCode: 'UNI_PAY',
      name: 'Tariq',
      senderNumber: '01722000002',
      provider: 'bKash',
      submittedTrxId: 'TRX008',
      submittedAmount: '750.00',
      formResponseRaw: {},
    });
    expect(sub.submission.verification_status).toBe(VerificationStatus.VERIFIED);
    const refreshedInc = await repo.getIncomingById(inc.transaction.id);
    expect(refreshedInc?.match_status).toBe(VerificationStatus.VERIFIED);
  });

  it('Case 03: Amount mismatch -> NEEDS_REVIEW (never auto-verifies)', async () => {
    await ingestIncomingTransaction(
      repo,
      {
        eventId: 'EVT-CASE-03',
        provider: 'BKASH',
        trxId: 'TRX003',
        senderNumber: '01733000003',
        receivedAmount: '400.00',
        receivingAccountId: accountId,
        parsingConfidence: 0.98,
      },
      { actorType: 'ANDROID_DEVICE', actorId: 'DEV-1' }
    );

    const sub = await ingestSubmission(repo, {
      submissionId: 'SUB-CASE-03',
      projectCode: 'UNI_PAY',
      name: 'Rafi',
      senderNumber: '01733000003',
      provider: 'bKash',
      submittedTrxId: 'TRX003',
      submittedAmount: '500.00',
      formResponseRaw: {},
    });

    expect(sub.submission.verification_status).toBe(VerificationStatus.NEEDS_REVIEW);
    expect(sub.matchEvaluation?.verificationRecord.amount_match).toBe(false);
    expect(sub.matchEvaluation?.verificationRecord.verified_amount).toBe(0);
  });

  it('Case 04: Sender number mismatch -> NEEDS_REVIEW', async () => {
    await ingestIncomingTransaction(
      repo,
      {
        eventId: 'EVT-CASE-04',
        provider: 'BKASH',
        trxId: 'TRX004',
        senderNumber: '01744000099',
        receivedAmount: '500.00',
        receivingAccountId: accountId,
        parsingConfidence: 0.98,
      },
      { actorType: 'ANDROID_DEVICE', actorId: 'DEV-1' }
    );

    const sub = await ingestSubmission(repo, {
      submissionId: 'SUB-CASE-04',
      projectCode: 'UNI_PAY',
      name: 'Sadia',
      senderNumber: '01744000004',
      provider: 'bKash',
      submittedTrxId: 'TRX004',
      submittedAmount: '500.00',
      formResponseRaw: {},
    });

    expect(sub.submission.verification_status).toBe(VerificationStatus.NEEDS_REVIEW);
    expect(sub.matchEvaluation?.verificationRecord.sender_match).toBe(false);
  });

  it('Case 05: Duplicate TRX ID submission never double-verifies one incoming transaction', async () => {
    await ingestIncomingTransaction(
      repo,
      {
        eventId: 'EVT-CASE-05',
        provider: 'BKASH',
        trxId: 'TRXDUP5',
        senderNumber: '01755000005',
        receivedAmount: '500.00',
        receivingAccountId: accountId,
        parsingConfidence: 0.99,
      },
      { actorType: 'ANDROID_DEVICE', actorId: 'DEV-1' }
    );

    const s1 = await ingestSubmission(repo, {
      submissionId: 'SUB-DUP-1',
      projectCode: 'UNI_PAY',
      name: 'Payer 1',
      senderNumber: '01755000005',
      provider: 'bKash',
      submittedTrxId: 'TRXDUP5',
      submittedAmount: '500.00',
      formResponseRaw: {},
    });
    expect(s1.submission.verification_status).toBe(VerificationStatus.VERIFIED);

    const s2 = await ingestSubmission(repo, {
      submissionId: 'SUB-DUP-2',
      projectCode: 'UNI_PAY',
      name: 'Payer 2',
      senderNumber: '01755000005',
      provider: 'bKash',
      submittedTrxId: 'TRXDUP5',
      submittedAmount: '500.00',
      formResponseRaw: {},
    });
    expect(s2.submission.verification_status).toBe(VerificationStatus.DUPLICATE);
  });

  it('Case 09 & 10: Incomplete notification details -> NEEDS_REVIEW; Duplicate event -> idempotent', async () => {
    const inc1 = await ingestIncomingTransaction(
      repo,
      {
        eventId: 'EVT-INC-09',
        provider: 'BKASH',
        trxId: 'TRX009',
        senderNumber: null,
        receivedAmount: '500.00',
        receivingAccountId: accountId,
        parsingConfidence: 0.5,
      },
      { actorType: 'ANDROID_DEVICE', actorId: 'DEV-1' }
    );
    const incReplay = await ingestIncomingTransaction(
      repo,
      {
        eventId: 'EVT-INC-09',
        provider: 'BKASH',
        trxId: 'TRX009',
        receivedAmount: '500.00',
      },
      { actorType: 'ANDROID_DEVICE', actorId: 'DEV-1' }
    );
    expect(incReplay.created).toBe(false);
    expect(incReplay.transaction.id).toBe(inc1.transaction.id);

    const sub = await ingestSubmission(repo, {
      submissionId: 'SUB-CASE-09',
      projectCode: 'UNI_PAY',
      name: 'Mim',
      senderNumber: '01799000009',
      provider: 'bKash',
      submittedTrxId: 'TRX009',
      submittedAmount: '500.00',
      formResponseRaw: {},
    });
    expect(sub.submission.verification_status).toBe(VerificationStatus.NEEDS_REVIEW);
  });

  it('Order multi-payment math: partial -> paid -> overpaid', async () => {
    const order = await repo.createOrder({
      order_reference: 'ORD-MULTI',
      project_id: projectId,
      customer_name: 'Hasan',
      customer_email: null,
      customer_phone: null,
      customer_identifier: null,
      total_amount: 100000, // 1000.00 BDT
      verified_amount: 0,
      due_amount: 100000,
      payment_status: OrderPaymentStatus.UNPAID,
    });

    // Payment 1: 400.00 BDT
    await ingestIncomingTransaction(
      repo,
      {
        eventId: 'EVT-M1',
        provider: 'BKASH',
        trxId: 'TRXM1',
        senderNumber: '01711111111',
        receivedAmount: '400.00',
        receivingAccountId: accountId,
        parsingConfidence: 0.99,
      },
      { actorType: 'ANDROID_DEVICE', actorId: 'DEV-1' }
    );
    await ingestSubmission(repo, {
      submissionId: 'SUB-M1',
      projectCode: 'UNI_PAY',
      orderReference: 'ORD-MULTI',
      name: 'Hasan',
      senderNumber: '01711111111',
      provider: 'bKash',
      submittedTrxId: 'TRXM1',
      submittedAmount: '400.00',
      formResponseRaw: {},
    });

    let current = await repo.getOrderById(order.id);
    expect(current?.payment_status).toBe(OrderPaymentStatus.PARTIALLY_PAID);
    expect(current?.verified_amount).toBe(40000);
    expect(current?.due_amount).toBe(60000);

    // Payment 2: 600.00 BDT -> PAID
    await ingestIncomingTransaction(
      repo,
      {
        eventId: 'EVT-M2',
        provider: 'BKASH',
        trxId: 'TRXM2',
        senderNumber: '01711111111',
        receivedAmount: '600.00',
        receivingAccountId: accountId,
        parsingConfidence: 0.99,
      },
      { actorType: 'ANDROID_DEVICE', actorId: 'DEV-1' }
    );
    await ingestSubmission(repo, {
      submissionId: 'SUB-M2',
      projectCode: 'UNI_PAY',
      orderReference: 'ORD-MULTI',
      name: 'Hasan',
      senderNumber: '01711111111',
      provider: 'bKash',
      submittedTrxId: 'TRXM2',
      submittedAmount: '600.00',
      formResponseRaw: {},
    });

    current = await repo.getOrderById(order.id);
    expect(current?.payment_status).toBe(OrderPaymentStatus.PAID);
    expect(current?.due_amount).toBe(0);

    // Payment 3: 100.00 BDT -> OVERPAID
    await ingestIncomingTransaction(
      repo,
      {
        eventId: 'EVT-M3',
        provider: 'BKASH',
        trxId: 'TRXM3',
        senderNumber: '01711111111',
        receivedAmount: '100.00',
        receivingAccountId: accountId,
        parsingConfidence: 0.99,
      },
      { actorType: 'ANDROID_DEVICE', actorId: 'DEV-1' }
    );
    await ingestSubmission(repo, {
      submissionId: 'SUB-M3',
      projectCode: 'UNI_PAY',
      orderReference: 'ORD-MULTI',
      name: 'Hasan',
      senderNumber: '01711111111',
      provider: 'bKash',
      submittedTrxId: 'TRXM3',
      submittedAmount: '100.00',
      formResponseRaw: {},
    });

    current = await repo.getOrderById(order.id);
    expect(current?.payment_status).toBe(OrderPaymentStatus.OVERPAID);
    expect(current?.verified_amount).toBe(110000);
    expect(current?.due_amount).toBe(-10000);
  });

  it('Fixed project amount: auto-verifies exact amount (even when form omits amount) and flags mismatches', async () => {
    const tshirtProject = await repo.createProject({
      project_name: 'T-Shirt Pre-Order',
      project_code: 'TSHIRT_2026',
      description: 'Pre-order',
      fixed_amount: 50000, // 500.00 BDT
      payment_instructions: 'bKash Send Money: 01700000000',
      is_active: true,
    });

    // 1. User omits amount in Google Form ('0') and sends exact 500.00 BDT -> VERIFIED
    await ingestIncomingTransaction(
      repo,
      {
        eventId: 'EVT-TSHIRT-1',
        provider: 'BKASH',
        trxId: 'TRXTS1',
        senderNumber: '01711112222',
        receivedAmount: '500.00',
        receivingAccountId: accountId,
        parsingConfidence: 0.99,
      },
      { actorType: 'ANDROID_DEVICE', actorId: 'DEV-1' }
    );
    const okSub = await ingestSubmission(repo, {
      submissionId: 'SUB-TSHIRT-1',
      projectCode: 'TSHIRT_2026',
      name: 'Arif',
      senderNumber: '01711112222',
      provider: 'bKash',
      submittedTrxId: 'TRXTS1',
      submittedAmount: '0',
      formResponseRaw: {},
    });
    expect(okSub.submission.submitted_amount).toBe(50000);
    expect(okSub.submission.verification_status).toBe(VerificationStatus.VERIFIED);
    expect(okSub.matchEvaluation?.verificationRecord.verified_amount).toBe(50000);

    // 2. User sends 300.00 BDT and also claims 300.00 BDT -> NEEDS_REVIEW (fixed amount mismatch)
    await ingestIncomingTransaction(
      repo,
      {
        eventId: 'EVT-TSHIRT-2',
        provider: 'BKASH',
        trxId: 'TRXTS2',
        senderNumber: '01711113333',
        receivedAmount: '300.00',
        receivingAccountId: accountId,
        parsingConfidence: 0.99,
      },
      { actorType: 'ANDROID_DEVICE', actorId: 'DEV-1' }
    );
    const badSub = await ingestSubmission(repo, {
      submissionId: 'SUB-TSHIRT-2',
      projectCode: 'TSHIRT_2026',
      name: 'Babu',
      senderNumber: '01711113333',
      provider: 'bKash',
      submittedTrxId: 'TRXTS2',
      submittedAmount: '300.00',
      formResponseRaw: {},
    });
    expect(badSub.submission.verification_status).toBe(VerificationStatus.NEEDS_REVIEW);
    expect(badSub.matchEvaluation?.verificationRecord.amount_match).toBe(false);
    expect(badSub.matchEvaluation?.verificationRecord.verified_amount).toBe(0);

    // 3. Updating fixed_amount to null restores flexible amount matching
    const updatedProject = await repo.updateProject(tshirtProject.id, { fixed_amount: null });
    expect(updatedProject?.fixed_amount).toBeNull();

    // 4. Project with submissions cannot be deleted (HAS_RECORDS), while unused project/account/device can
    expect(await repo.deleteProject(tshirtProject.id)).toBe('HAS_RECORDS');

    const tempProj = await repo.createProject({
      project_name: 'Temp Unused',
      project_code: 'TEMP_UNUSED',
      description: null,
      is_active: true,
    });
    expect(await repo.deleteProject(tempProj.id)).toBe('DELETED');
    expect(await repo.deleteProject(tempProj.id)).toBe('NOT_FOUND');

    const tempAcc = await repo.createReceivingAccount({
      provider: PaymentProvider.BKASH,
      account_alias: 'Temp bKash',
      account_identifier_masked: '****1234',
      currency: 'BDT',
      project_id: null,
      is_active: true,
    });
    const tempDev = await repo.createDevice({
      device_id: 'DEV-TEMP-01',
      device_name: 'Temp Phone',
      token_hash: 'hash-temp',
      receiving_account_id: tempAcc.id,
      is_active: true,
    });
    expect(await repo.deleteReceivingAccount(tempAcc.id)).toBe(true);
    const devAfterAccDelete = await repo.findDeviceByDeviceId('DEV-TEMP-01');
    expect(devAfterAccDelete?.receiving_account_id).toBeNull();
    expect(await repo.deleteDevice(tempDev.id)).toBe(true);
    expect(await repo.deleteDevice(tempDev.id)).toBe(false);
  });
});
