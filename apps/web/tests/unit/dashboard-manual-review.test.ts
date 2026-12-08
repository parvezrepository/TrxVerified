import { beforeEach, describe, expect, it } from 'vitest';
import {
  ManualResolutionAction,
  OrderPaymentStatus,
  PaymentProvider,
  VerificationStatus,
} from '@trxverified/shared';
import { InMemoryRepository } from '@/lib/db';
import {
  generateSubmissionReportRows,
  getDashboardSummary,
  serializeReportCsv,
  serializeReportXlsxBuffer,
} from '@/lib/services/dashboard-service';
import { ingestIncomingTransaction } from '@/lib/services/incoming-service';
import { resolveVerificationCase } from '@/lib/services/manual-review-service';
import { ingestSubmission, ServiceError } from '@/lib/services/submission-service';
import { InMemorySheetsGateway } from '@/lib/sheets/gateway';

describe('Phase 6 Manual Review, Dashboard Summary & Reports', () => {
  let repo: InMemoryRepository;
  let sheets: InMemorySheetsGateway;
  let projectId: string;
  let orderId: string;

  beforeEach(async () => {
    repo = new InMemoryRepository();
    sheets = new InMemorySheetsGateway();
    const project = await repo.createProject({
      project_name: 'T-Shirt Batch 2026',
      project_code: 'TSHIRT_26',
      description: 'Merch',
      is_active: true,
    });
    projectId = project.id;

    const order = await repo.createOrder({
      order_reference: 'ORD-TS-1',
      project_id: projectId,
      customer_name: 'Zayed',
      customer_email: 'zayed@example.com',
      customer_phone: '01700000001',
      customer_identifier: null,
      total_amount: 50000,
      verified_amount: 0,
      due_amount: 50000,
      payment_status: OrderPaymentStatus.UNPAID,
    });
    orderId = order.id;
  });

  it('manually confirms an amount mismatch with actual received amount and records audit log', async () => {
    const inc = await ingestIncomingTransaction(
      repo,
      {
        eventId: 'EVT-REV-1',
        provider: 'BKASH',
        trxId: 'TRXREV1',
        senderNumber: '01700000001',
        receivedAmount: '400.00',
        parsingConfidence: 0.99,
      },
      { actorType: 'ANDROID_DEVICE', actorId: 'DEV-1' },
      sheets
    );

    const sub = await ingestSubmission(
      repo,
      {
        submissionId: 'SUB-REV-1',
        projectCode: 'TSHIRT_26',
        orderReference: 'ORD-TS-1',
        name: 'Zayed',
        senderNumber: '01700000001',
        provider: 'bKash',
        submittedTrxId: 'TRXREV1',
        submittedAmount: '500.00',
        formResponseRaw: { 'Submitted Amount': '500.00' },
      },
      sheets
    );
    expect(sub.submission.verification_status).toBe(VerificationStatus.NEEDS_REVIEW);

    const res = await resolveVerificationCase(
      repo,
      sub.submission.id,
      {
        action: ManualResolutionAction.CONFIRM,
        reason: 'Verified actual received amount of 400 BDT in merchant statement',
        incomingTransactionId: inc.transaction.id,
      },
      { userId: 'admin-uuid', email: 'admin@org.test' },
      sheets
    );

    expect(res.submissionStatus).toBe(VerificationStatus.VERIFIED);
    expect(res.verificationRecord.verified_amount).toBe(40000);

    // Order totals updated to PARTIALLY_PAID (400 / 500)
    const order = await repo.getOrderById(orderId);
    expect(order?.verified_amount).toBe(40000);
    expect(order?.due_amount).toBe(10000);
    expect(order?.payment_status).toBe(OrderPaymentStatus.PARTIALLY_PAID);

    // Original form_response_raw untouched
    const updatedSub = await repo.getSubmissionById(sub.submission.id);
    expect(updatedSub?.form_response_raw).toEqual({ 'Submitted Amount': '500.00' });

    // Audit log created
    const logs = await repo.listAuditLogs('payment_submission', sub.submission.id);
    expect(logs.some((l) => l.action === 'MANUAL_CONFIRM' && l.actor_id === 'admin@org.test')).toBe(
      true
    );

    // Single-use incoming transaction lock blocks confirming another submission with same incoming tx
    const sub2 = await ingestSubmission(
      repo,
      {
        submissionId: 'SUB-REV-2',
        projectCode: 'TSHIRT_26',
        name: 'Impostor',
        senderNumber: '01700000002',
        provider: 'bKash',
        submittedTrxId: 'TRXREV1',
        submittedAmount: '400.00',
        formResponseRaw: {},
      },
      sheets
    );
    await expect(
      resolveVerificationCase(
        repo,
        sub2.submission.id,
        {
          action: ManualResolutionAction.CONFIRM,
          reason: 'Attempt double verify',
          incomingTransactionId: inc.transaction.id,
        },
        { userId: 'admin-uuid', email: 'admin@org.test' },
        sheets
      )
    ).rejects.toBeInstanceOf(ServiceError);
  });

  it('computes dashboard summary and exports CSV and XLSX reports', async () => {
    await ingestSubmission(repo, {
      submissionId: 'SUB-RPT-1',
      projectCode: 'TSHIRT_26',
      orderReference: 'ORD-TS-1',
      name: 'Nabil',
      email: 'nabil@example.com',
      provider: PaymentProvider.NAGAD,
      submittedTrxId: 'NGD101',
      submittedAmount: '500.00',
      formResponseRaw: {},
    });

    const summary = await getDashboardSummary(repo, projectId);
    expect(summary.overview.totalOrders).toBe(1);
    expect(summary.overview.totalSubmissions).toBe(1);
    expect(summary.financial.totalExpectedMinor).toBe(50000);

    const rows = await generateSubmissionReportRows(repo, projectId);
    const csv = serializeReportCsv(rows);
    expect(csv).toContain('SUB-RPT-1');
    expect(csv).toContain('500.00');

    const xlsxBuf = serializeReportXlsxBuffer(rows);
    expect(xlsxBuf.byteLength).toBeGreaterThan(100);
  });
});
