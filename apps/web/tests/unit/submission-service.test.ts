import { beforeEach, describe, expect, it } from 'vitest';
import { PaymentProvider, VerificationStatus } from '@trxverified/shared';
import { InMemoryRepository } from '@/lib/db';
import { ingestSubmission, ServiceError } from '@/lib/services/submission-service';

describe('Phase 2 submission ingestion service', () => {
  let repo: InMemoryRepository;

  beforeEach(async () => {
    repo = new InMemoryRepository();
    await repo.createProject({
      project_name: 'University Fest',
      project_code: 'UNIV_FEST_2026',
      description: 'Annual fest',
      is_active: true,
    });
  });

  it('normalizes fields, preserves form_response_raw, and handles idempotent replay', async () => {
    const rawForm = {
      'Full Name': 'Ayesha Rahman',
      'Transaction ID (TRX ID)': ' bka 7788aa ',
      'Submitted Amount': '500.00',
    };

    const first = await ingestSubmission(repo, {
      submissionId: 'SUB-20261208-11223344',
      projectCode: 'UNIV_FEST_2026',
      name: 'Ayesha Rahman',
      email: 'ayesha@example.com',
      senderNumber: '+880 1711-223344',
      provider: 'bKash Personal',
      submittedTrxId: ' bka 7788aa ',
      submittedAmount: '500.00',
      formResponseRaw: rawForm,
    });

    expect(first.created).toBe(true);
    expect(first.submission.provider).toBe(PaymentProvider.BKASH);
    expect(first.submission.submitted_trx_id).toBe('BKA7788AA');
    expect(first.submission.sender_number).toBe('01711223344');
    expect(first.submission.submitted_amount).toBe(50000);
    expect(first.submission.verification_status).toBe(VerificationStatus.PENDING);
    expect(first.submission.form_response_raw).toEqual(rawForm);

    // Replay same submissionId -> no duplicate created
    const replay = await ingestSubmission(repo, {
      submissionId: 'SUB-20261208-11223344',
      projectCode: 'UNIV_FEST_2026',
      name: 'Ayesha Rahman',
      provider: 'bKash',
      submittedTrxId: 'BKA7788AA',
      submittedAmount: '500.00',
      formResponseRaw: rawForm,
    });

    expect(replay.created).toBe(false);
    expect(replay.submission.id).toBe(first.submission.id);
    expect((await repo.listSubmissions()).total).toBe(1);
  });

  it('flags submissions missing TRX ID as NEEDS_REVIEW', async () => {
    const res = await ingestSubmission(repo, {
      submissionId: 'SUB-20261208-MISSINGTRX',
      projectCode: 'UNIV_FEST_2026',
      name: 'Kamal Hasan',
      provider: 'Nagad',
      submittedTrxId: '   ',
      submittedAmount: '250',
      formResponseRaw: {},
    });

    expect(res.submission.submitted_trx_id).toBe('');
    expect(res.submission.verification_status).toBe(VerificationStatus.NEEDS_REVIEW);
  });

  it('rejects unknown project codes with 404 ServiceError', async () => {
    await expect(
      ingestSubmission(repo, {
        submissionId: 'SUB-20261208-BADPROJ',
        projectCode: 'UNKNOWN_PROJ',
        name: 'Test',
        provider: 'bKash',
        submittedTrxId: 'TRX123',
        submittedAmount: '100',
        formResponseRaw: {},
      })
    ).rejects.toBeInstanceOf(ServiceError);
  });
});
