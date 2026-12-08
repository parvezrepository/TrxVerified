import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PaymentProvider, SyncStatus, VerificationStatus } from '@trxverified/shared';
import { InMemoryRepository } from '@/lib/db';
import { ingestSubmission } from '@/lib/services/submission-service';
import { MultiMemorySheetsGatewayRegistry } from '@/lib/sheets/gateway';

const cronState = vi.hoisted(() => ({
  repo: null as unknown as InMemoryRepository,
  registry: null as unknown as MultiMemorySheetsGatewayRegistry,
  supabaseConfigured: true,
}));

vi.mock('@/lib/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/db')>();
  return {
    ...actual,
    getAuthoritativeRepository: () => cronState.repo,
  };
});

vi.mock('@/lib/sheets/sync-engine', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/sheets/sync-engine')>();
  return {
    ...actual,
    createConfiguredSheetsResolver: () => cronState.registry.resolve,
  };
});

vi.mock('@/lib/env', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/env')>();
  return {
    ...actual,
    hasSupabaseConfig: () => cronState.supabaseConfigured,
  };
});

import { GET as cronGet } from '@/app/api/cron/sync-retry/route';

describe('Vercel Cron /api/cron/sync-retry', () => {
  const originalSecret = process.env.CRON_SECRET;

  beforeEach(async () => {
    cronState.repo = new InMemoryRepository();
    cronState.registry = new MultiMemorySheetsGatewayRegistry('CENTRAL');
    cronState.supabaseConfigured = true;
    process.env.CRON_SECRET = 'test-cron-secret-1234567890';

    await cronState.repo.createProject({
      project_name: 'Cron Test Project',
      project_code: 'CRON_26',
      description: null,
      is_active: true,
    });
    await cronState.repo.createReceivingAccount({
      provider: PaymentProvider.BKASH,
      account_alias: 'Primary bKash',
      account_identifier_masked: '****1111',
      currency: 'BDT',
      project_id: null,
      is_active: true,
    });
  });

  afterEach(() => {
    if (originalSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = originalSecret;
  });

  it('fails closed with 401 when CRON_SECRET is missing, short, or invalid', async () => {
    const noHeaderReq = new NextRequest('http://localhost/api/cron/sync-retry');
    const r1 = await cronGet(noHeaderReq);
    expect(r1.status).toBe(401);

    const badReq = new NextRequest('http://localhost/api/cron/sync-retry', {
      headers: { authorization: 'Bearer wrong-secret-00000000' },
    });
    const r2 = await cronGet(badReq);
    expect(r2.status).toBe(401);

    process.env.CRON_SECRET = 'short';
    const shortReq = new NextRequest('http://localhost/api/cron/sync-retry', {
      headers: { authorization: 'Bearer short' },
    });
    const r3 = await cronGet(shortReq);
    expect(r3.status).toBe(401);
  });

  it('recovers failed Sheets sync jobs when invoked with valid CRON_SECRET', async () => {
    const sheet = cronState.registry.getOrCreate('SHEET_CRON');
    sheet.simulateFailureMessage = 'Temporary 503';

    await ingestSubmission(
      cronState.repo,
      {
        submissionId: 'SUB-CRON-1',
        projectCode: 'CRON_26',
        name: 'Cron User',
        senderNumber: '01712345678',
        provider: 'bKash',
        submittedTrxId: 'TRXCRON1',
        submittedAmount: '300.00',
        googleSheetId: 'SHEET_CRON',
        googleSheetTab: 'Form Responses',
        formResponseRaw: {},
      },
      cronState.registry.resolve
    );

    const beforeSub = await cronState.repo.getSubmissionBySubmissionId('SUB-CRON-1');
    expect(beforeSub?.synchronization_status).toBe(SyncStatus.FAILED);
    expect(beforeSub?.verification_status).toBe(VerificationStatus.PENDING);

    sheet.simulateFailureMessage = null;

    const req = new NextRequest('http://localhost/api/cron/sync-retry', {
      headers: { authorization: 'Bearer test-cron-secret-1234567890' },
    });
    const res = await cronGet(req);
    expect(res.status).toBe(200);

    const json = (await res.json()) as {
      success: boolean;
      data: { syncSummary: { retried: number; succeeded: number; failed: number } };
    };
    expect(json.success).toBe(true);
    expect(json.data.syncSummary.succeeded).toBeGreaterThanOrEqual(1);
    expect(json.data.syncSummary.failed).toBe(0);

    const afterSub = await cronState.repo.getSubmissionBySubmissionId('SUB-CRON-1');
    expect(afterSub?.synchronization_status).toBe(SyncStatus.SYNCED);
  });
});
