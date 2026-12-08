import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as XLSX from 'xlsx';
import {
  AdminRole,
  IncomingSourceType,
  ManualResolutionAction,
  OrderPaymentStatus,
  PaymentProvider,
  SyncStatus,
  VerificationStatus,
  type PaymentOrder,
  type PaymentSubmission,
} from '@trxverified/shared';
import { generateDeviceToken, hashDeviceToken } from '@/lib/auth/device';
import { signAppsScriptPayload } from '@/lib/auth/hmac';
import type { AuthenticatedAdmin } from '@/lib/auth/supabase';
import { InMemoryRepository } from '@/lib/db/in-memory-repository';
import { InMemorySheetsGateway } from '@/lib/sheets/gateway';
import { FORM_SYSTEM_COLUMNS, SHEET_TABS } from '@/lib/sheets/sync-engine';

const harnessState = vi.hoisted(() => ({
  repo: null as unknown as InMemoryRepository,
  sheets: null as InMemorySheetsGateway | null,
  currentAdmin: null as AuthenticatedAdmin | null,
  supabaseConfigured: true,
}));

vi.mock('@/lib/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/db')>();
  return {
    ...actual,
    getAuthoritativeRepository: () => harnessState.repo,
  };
});

vi.mock('@/lib/auth/supabase', () => ({
  getAuthenticatedAdmin: async (allowedRoles?: AdminRole[]) => {
    const admin = harnessState.currentAdmin;
    if (!admin) return null;
    if (allowedRoles && !allowedRoles.includes(admin.role)) return null;
    return admin;
  },
}));

vi.mock('@/lib/sheets/sync-engine', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/sheets/sync-engine')>();
  return {
    ...actual,
    createConfiguredSheetsGateway: () => harnessState.sheets,
    createConfiguredSheetsResolver: () => (harnessState.sheets ? () => harnessState.sheets : null),
  };
});

vi.mock('@/lib/env', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/env')>();
  return {
    ...actual,
    hasSupabaseConfig: () => harnessState.supabaseConfigured,
    hasGoogleSheetsConfig: () => harnessState.sheets !== null,
  };
});

import { GET as devicesGet, PATCH as devicesPatch, POST as devicesPost } from '@/app/api/admin/devices/route';
import { GET as ordersGet, POST as ordersPost } from '@/app/api/admin/orders/route';
import { GET as projectsGet, PATCH as projectsPatch, POST as projectsPost } from '@/app/api/admin/projects/route';
import {
  GET as receivingAccountsGet,
  POST as receivingAccountsPost,
} from '@/app/api/admin/receiving-accounts/route';
import { GET as reportsExportGet } from '@/app/api/admin/reports/export/route';
import { POST as statementImportPost } from '@/app/api/admin/statement-import/route';
import { POST as resolveVerificationPost } from '@/app/api/admin/verifications/[id]/resolve/route';
import { GET as dashboardSummaryGet } from '@/app/api/dashboard/summary/route';
import { GET as incomingGet, POST as incomingPost } from '@/app/api/incoming-transactions/route';
import { POST as matchingRunPost } from '@/app/api/matching/run/route';
import { GET as submissionsGet, POST as submissionsPost } from '@/app/api/submissions/route';
import { POST as syncRetryPost } from '@/app/api/sync/retry/route';
import { GET as syncStatusGet } from '@/app/api/sync/status/route';
import { GET as verificationsGet } from '@/app/api/verifications/route';

const TEST_WEBHOOK_SECRET = 'e2e-apps-script-webhook-secret-2026';

describe('TRXVERIFIED Phase 7 — 20 Mandatory End-to-End Integration Tests', () => {
  let defaultProjectId: string;
  let defaultAccountId: string;
  let defaultDeviceId: string;
  let defaultDeviceToken: string;

  async function postSignedSubmission(
    payload: Record<string, unknown>,
    overrides?: {
      rawBody?: string;
      timestampHeader?: string | null;
      signatureHeader?: string | null;
      omitHeaders?: boolean;
    }
  ) {
    const rawBody = overrides?.rawBody ?? JSON.stringify(payload);
    const ts =
      overrides?.timestampHeader !== undefined ? overrides.timestampHeader : String(Date.now());
    const sig =
      overrides?.signatureHeader !== undefined
        ? overrides.signatureHeader
        : ts
          ? signAppsScriptPayload(rawBody, ts, TEST_WEBHOOK_SECRET)
          : null;

    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (!overrides?.omitHeaders) {
      if (ts !== null) headers['x-apps-script-timestamp'] = ts;
      if (sig !== null) headers['x-apps-script-signature'] = sig;
    }

    const req = new NextRequest('http://localhost/api/submissions', {
      method: 'POST',
      headers,
      body: rawBody,
    });
    return submissionsPost(req);
  }

  async function postDeviceIncoming(
    payload: Record<string, unknown>,
    deviceId = defaultDeviceId,
    token = defaultDeviceToken
  ) {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (deviceId) headers['x-device-id'] = deviceId;
    if (token) headers.authorization = `Bearer ${token}`;

    const req = new NextRequest('http://localhost/api/incoming-transactions', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    return incomingPost(req);
  }

  async function createOrderViaApi(orderReference: string, totalAmount: string | number, projectId = defaultProjectId) {
    const req = new NextRequest('http://localhost/api/admin/orders', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        orderReference,
        projectId,
        customerName: 'Test Customer',
        totalAmount,
      }),
    });
    const res = await ordersPost(req);
    expect(res.status).toBe(201);
    const json = await res.json();
    return json.data.order as PaymentOrder;
  }

  beforeEach(async () => {
    process.env.APPS_SCRIPT_WEBHOOK_SECRET = TEST_WEBHOOK_SECRET;
    harnessState.repo = new InMemoryRepository();
    harnessState.sheets = new InMemorySheetsGateway();
    harnessState.supabaseConfigured = true;
    harnessState.currentAdmin = {
      userId: 'admin-e2e-uuid',
      email: 'admin@trxverified.test',
      role: AdminRole.ADMIN,
      fullName: 'E2E Admin',
    };

    const project = await harnessState.repo.createProject({
      project_name: 'University Annual Fest 2026',
      project_code: 'UNIV_FEST_2026',
      description: 'E2E default project',
      is_active: true,
    });
    defaultProjectId = project.id;

    const account = await harnessState.repo.createReceivingAccount({
      provider: PaymentProvider.BKASH,
      account_alias: 'Primary bKash',
      account_identifier_masked: '****9999',
      currency: 'BDT',
      project_id: defaultProjectId,
      is_active: true,
    });
    defaultAccountId = account.id;

    defaultDeviceId = 'DEV-E2E-01';
    defaultDeviceToken = generateDeviceToken();
    await harnessState.repo.createDevice({
      device_id: defaultDeviceId,
      device_name: 'Pixel 7 E2E Receiver',
      token_hash: hashDeviceToken(defaultDeviceToken),
      receiving_account_id: defaultAccountId,
      is_active: true,
    });
  });

  it('E2E-01: Happy Path Form First -> Notification Second (VERIFIED + PAID + 4-Tab Sync)', async () => {
    const order = await createOrderViaApi('ORD-E2E-01', '1000.00');
    expect(order.payment_status).toBe(OrderPaymentStatus.UNPAID);

    const subRes = await postSignedSubmission({
      submissionId: 'SUB-E2E-01',
      projectCode: 'UNIV_FEST_2026',
      orderReference: 'ORD-E2E-01',
      name: 'Nadia Islam',
      email: 'nadia@example.com',
      senderNumber: '01711000001',
      provider: 'bKash',
      submittedTrxId: 'TRX01A',
      submittedAmount: '1000.00',
      claimedReceiverAccount: '01800009999',
      formResponseRaw: { Name: 'Nadia Islam', Amount: '1000.00' },
    });
    expect(subRes.status).toBe(201);
    const subJson = await subRes.json();
    expect(subJson.success).toBe(true);
    expect(subJson.data.submission.verification_status).toBe(VerificationStatus.PENDING);

    const incRes = await postDeviceIncoming({
      eventId: 'EVT-E2E-01',
      provider: 'BKASH',
      trxId: 'TRX01A',
      senderNumber: '01711000001',
      receivedAmount: '1000.00',
      receivingAccountId: defaultAccountId,
      parsingConfidence: 0.99,
      transactionTimestamp: new Date().toISOString(),
    });
    expect(incRes.status).toBe(201);
    const incJson = await incRes.json();
    expect(incJson.success).toBe(true);
    expect(incJson.data.transaction.match_status).toBe(VerificationStatus.VERIFIED);

    // Authoritative DB assertions
    const dbSub = await harnessState.repo.getSubmissionBySubmissionId('SUB-E2E-01');
    const dbInc = await harnessState.repo.getIncomingByEventId('EVT-E2E-01');
    const dbVerif = await harnessState.repo.getLatestVerificationBySubmission(dbSub!.id);
    const dbOrder = await harnessState.repo.getOrderById(order.id);

    expect(dbSub?.verification_status).toBe(VerificationStatus.VERIFIED);
    expect(dbInc?.match_status).toBe(VerificationStatus.VERIFIED);
    expect(dbVerif?.trx_match).toBe(true);
    expect(dbVerif?.sender_match).toBe(true);
    expect(dbVerif?.amount_match).toBe(true);
    expect(dbVerif?.provider_match).toBe(true);
    expect(dbVerif?.receiver_match).toBe(true);
    expect(dbVerif?.verified_amount).toBe(100000);
    expect(dbOrder?.payment_status).toBe(OrderPaymentStatus.PAID);
    expect(dbOrder?.verified_amount).toBe(100000);
    expect(dbOrder?.due_amount).toBe(0);

    // Audit trail assertions
    const actions = new Set(harnessState.repo.auditLogs.map((l) => l.action));
    expect(actions.has('SUBMISSION_INGESTED')).toBe(true);
    expect(actions.has('INCOMING_TRANSACTION_INGESTED')).toBe(true);
    expect(actions.has('MATCHING_ENGINE_EVALUATED')).toBe(true);
    expect(actions.has('ORDER_TOTALS_RECALCULATED')).toBe(true);

    // All 4 Sheets tabs updated & zero reconciliation drift
    const sheets = harnessState.sheets!;
    expect(sheets.tabs.get(SHEET_TABS.FORM_RESPONSES)?.length).toBe(2);
    expect(sheets.tabs.get(SHEET_TABS.INCOMING_TRANSACTIONS)?.length).toBe(2);
    expect((sheets.tabs.get(SHEET_TABS.VERIFICATION_RECORDS)?.length ?? 0) >= 2).toBe(true);
    expect((sheets.tabs.get(SHEET_TABS.SUMMARY)?.length ?? 0) >= 12).toBe(true);

    const syncRes = await syncStatusGet();
    const syncJson = await syncRes.json();
    expect(syncJson.data.reconciliation.mismatches).toEqual([]);
  });

  it('E2E-02: Reverse Arrival Notification First -> Form Second (UNMATCHED -> VERIFIED)', async () => {
    const nagadAcc = await harnessState.repo.createReceivingAccount({
      provider: PaymentProvider.NAGAD,
      account_alias: 'Primary Nagad',
      account_identifier_masked: '****8888',
      currency: 'BDT',
      project_id: defaultProjectId,
      is_active: true,
    });

    const incRes = await postDeviceIncoming({
      eventId: 'EVT-E2E-02',
      provider: 'NAGAD',
      trxId: 'NGD02B',
      senderNumber: '01822000002',
      receivedAmount: '750.00',
      receivingAccountId: nagadAcc.id,
      parsingConfidence: 0.99,
    });
    expect(incRes.status).toBe(201);
    const incJson = await incRes.json();
    expect(incJson.data.transaction.match_status).toBe(VerificationStatus.UNMATCHED);

    const subRes = await postSignedSubmission({
      submissionId: 'SUB-E2E-02',
      projectCode: 'UNIV_FEST_2026',
      name: 'Tariq Hasan',
      senderNumber: '01822000002',
      provider: 'Nagad',
      submittedTrxId: 'NGD02B',
      submittedAmount: '750.00',
      formResponseRaw: {},
    });
    expect(subRes.status).toBe(201);
    const subJson = await subRes.json();
    expect(subJson.data.submission.verification_status).toBe(VerificationStatus.VERIFIED);

    const dbInc = await harnessState.repo.getIncomingByEventId('EVT-E2E-02');
    expect(dbInc?.match_status).toBe(VerificationStatus.VERIFIED);

    const incTab = harnessState.sheets!.tabs.get(SHEET_TABS.INCOMING_TRANSACTIONS)!;
    const headers = incTab[0]!;
    const matchStatusIdx = headers.indexOf('Match Status');
    expect(incTab).toHaveLength(2);
    expect(incTab[1]![matchStatusIdx]).toBe(VerificationStatus.VERIFIED);
  });

  it('E2E-03: Pending Retention When Notification Has Not Arrived', async () => {
    const order = await createOrderViaApi('ORD-E2E-03', '500.00');

    const subRes = await postSignedSubmission({
      submissionId: 'SUB-E2E-03',
      projectCode: 'UNIV_FEST_2026',
      orderReference: 'ORD-E2E-03',
      name: 'Farhana',
      senderNumber: '01733000001',
      provider: 'bKash',
      submittedTrxId: 'TRX03PEND',
      submittedAmount: '500.00',
      formResponseRaw: {},
    });
    expect(subRes.status).toBe(201);
    const subJson = await subRes.json();
    expect(subJson.data.submission.verification_status).toBe(VerificationStatus.PENDING);

    const dbOrder = await harnessState.repo.getOrderById(order.id);
    expect(dbOrder?.payment_status).toBe(OrderPaymentStatus.UNPAID);
    expect(dbOrder?.verified_amount).toBe(0);
    expect(dbOrder?.due_amount).toBe(50000);

    const summaryRes = await dashboardSummaryGet(
      new NextRequest('http://localhost/api/dashboard/summary')
    );
    expect(summaryRes.status).toBe(200);
    const summaryJson = await summaryRes.json();
    expect(summaryJson.data.overview.pendingTransactions).toBe(1);

    const listRes = await submissionsGet(
      new NextRequest('http://localhost/api/submissions?status=PENDING')
    );
    expect(listRes.status).toBe(200);
    const listJson = await listRes.json();
    expect(listJson.data.items).toHaveLength(1);
    expect(listJson.data.items[0].submission_id).toBe('SUB-E2E-03');

    const summaryTab = harnessState.sheets!.tabs.get(SHEET_TABS.SUMMARY)!;
    const pendingRow = summaryTab.find((r) => r[0] === 'Pending Payments');
    expect(pendingRow?.[1]).toBe('1');
  });

  it('E2E-04: Amount Mismatch (NEEDS_REVIEW, Never Auto-Verifies)', async () => {
    const order = await createOrderViaApi('ORD-E2E-04', '500.00');

    await postDeviceIncoming({
      eventId: 'EVT-E2E-04',
      provider: 'BKASH',
      trxId: 'TRX04AMT',
      senderNumber: '01744000001',
      receivedAmount: '400.00',
      receivingAccountId: defaultAccountId,
      parsingConfidence: 0.99,
    });

    const subRes = await postSignedSubmission({
      submissionId: 'SUB-E2E-04',
      projectCode: 'UNIV_FEST_2026',
      orderReference: 'ORD-E2E-04',
      name: 'Rafi',
      senderNumber: '01744000001',
      provider: 'bKash',
      submittedTrxId: 'TRX04AMT',
      submittedAmount: '500.00',
      formResponseRaw: {},
    });
    expect(subRes.status).toBe(201);
    const subJson = await subRes.json();
    expect(subJson.data.submission.verification_status).toBe(VerificationStatus.NEEDS_REVIEW);

    const dbInc = await harnessState.repo.getIncomingByEventId('EVT-E2E-04');
    const dbVerif = await harnessState.repo.getLatestVerificationBySubmission(
      subJson.data.submission.id
    );
    const dbOrder = await harnessState.repo.getOrderById(order.id);

    expect(dbInc?.match_status).toBe(VerificationStatus.NEEDS_REVIEW);
    expect(dbVerif?.trx_match).toBe(true);
    expect(dbVerif?.amount_match).toBe(false);
    expect(dbVerif?.verified_amount).toBe(0);
    expect(dbOrder?.payment_status).toBe(OrderPaymentStatus.UNPAID);
    expect(dbOrder?.due_amount).toBe(50000);

    const formTab = harnessState.sheets!.tabs.get(SHEET_TABS.FORM_RESPONSES)!;
    const headers = formTab[0]!;
    const row = formTab[1]!;
    expect(row[headers.indexOf('Verification Status')]).toBe(VerificationStatus.NEEDS_REVIEW);
    expect(row[headers.indexOf('Verified Amount')]).toBe('0.00');
  });

  it('E2E-05: Sender Number Mismatch & Missing Sender (NEEDS_REVIEW)', async () => {
    await postDeviceIncoming({
      eventId: 'EVT-E2E-05A',
      provider: 'BKASH',
      trxId: 'TRX05SND',
      senderNumber: '01744000099',
      receivedAmount: '500.00',
      receivingAccountId: defaultAccountId,
      parsingConfidence: 0.99,
    });
    const subARes = await postSignedSubmission({
      submissionId: 'SUB-E2E-05A',
      projectCode: 'UNIV_FEST_2026',
      name: 'Sadia A',
      senderNumber: '01744000004',
      provider: 'bKash',
      submittedTrxId: 'TRX05SND',
      submittedAmount: '500.00',
      formResponseRaw: {},
    });
    const subAJson = await subARes.json();
    expect(subAJson.data.submission.verification_status).toBe(VerificationStatus.NEEDS_REVIEW);
    const verifA = await harnessState.repo.getLatestVerificationBySubmission(
      subAJson.data.submission.id
    );
    expect(verifA?.sender_match).toBe(false);
    expect(verifA?.verified_amount).toBe(0);

    await postDeviceIncoming({
      eventId: 'EVT-E2E-05B',
      provider: 'BKASH',
      trxId: 'TRX05NOSND',
      senderNumber: null,
      receivedAmount: '500.00',
      receivingAccountId: defaultAccountId,
      parsingConfidence: 0.99,
    });
    const subBRes = await postSignedSubmission({
      submissionId: 'SUB-E2E-05B',
      projectCode: 'UNIV_FEST_2026',
      name: 'Sadia B',
      senderNumber: '01744000005',
      provider: 'bKash',
      submittedTrxId: 'TRX05NOSND',
      submittedAmount: '500.00',
      formResponseRaw: {},
    });
    const subBJson = await subBRes.json();
    expect(subBJson.data.submission.verification_status).toBe(VerificationStatus.NEEDS_REVIEW);
    const verifB = await harnessState.repo.getLatestVerificationBySubmission(
      subBJson.data.submission.id
    );
    expect(verifB?.sender_match).toBe(false);
    expect(verifB?.verified_amount).toBe(0);
  });

  it('E2E-06: Duplicate TRX Claim & Single-Use Transaction Lock (409 CONFLICT)', async () => {
    const incRes = await postDeviceIncoming({
      eventId: 'EVT-E2E-06',
      provider: 'BKASH',
      trxId: 'TRX06DUP',
      senderNumber: '01755000001',
      receivedAmount: '500.00',
      receivingAccountId: defaultAccountId,
      parsingConfidence: 0.99,
    });
    const incId = (await incRes.json()).data.transaction.id as string;

    const sub1Res = await postSignedSubmission({
      submissionId: 'SUB-E2E-06A',
      projectCode: 'UNIV_FEST_2026',
      name: 'Legit Payer',
      senderNumber: '01755000001',
      provider: 'bKash',
      submittedTrxId: 'TRX06DUP',
      submittedAmount: '500.00',
      formResponseRaw: {},
    });
    expect((await sub1Res.json()).data.submission.verification_status).toBe(
      VerificationStatus.VERIFIED
    );

    const sub2Res = await postSignedSubmission({
      submissionId: 'SUB-E2E-06B',
      projectCode: 'UNIV_FEST_2026',
      name: 'Duplicate Claimant',
      senderNumber: '01755000001',
      provider: 'bKash',
      submittedTrxId: 'TRX06DUP',
      submittedAmount: '500.00',
      formResponseRaw: {},
    });
    const sub2 = (await sub2Res.json()).data.submission as PaymentSubmission;
    expect(sub2.verification_status).toBe(VerificationStatus.DUPLICATE);

    const resolveReq = new NextRequest(
      `http://localhost/api/admin/verifications/${sub2.id}/resolve`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action: ManualResolutionAction.CONFIRM,
          reason: 'Attempting to link already-used incoming transaction',
          incomingTransactionId: incId,
        }),
      }
    );
    const resolveRes = await resolveVerificationPost(resolveReq, {
      params: Promise.resolve({ id: sub2.id }),
    });
    expect(resolveRes.status).toBe(409);
    const resolveJson = await resolveRes.json();
    expect(resolveJson.error.code).toBe('CONFLICT');
    expect(resolveJson.error.message).toContain(
      'Linked incoming transaction is already verified for another submission'
    );
  });

  it('E2E-07: Competing Pending Submissions for Same TRX ID Both Marked DUPLICATE', async () => {
    const subARes = await postSignedSubmission({
      submissionId: 'SUB-E2E-07A',
      projectCode: 'UNIV_FEST_2026',
      name: 'Claimant A',
      senderNumber: '01766000001',
      provider: 'bKash',
      submittedTrxId: 'TRX07COMP',
      submittedAmount: '500.00',
      formResponseRaw: {},
    });
    expect((await subARes.json()).data.submission.verification_status).toBe(
      VerificationStatus.PENDING
    );

    const subBRes = await postSignedSubmission({
      submissionId: 'SUB-E2E-07B',
      projectCode: 'UNIV_FEST_2026',
      name: 'Claimant B',
      senderNumber: '01766000001',
      provider: 'bKash',
      submittedTrxId: 'TRX07COMP',
      submittedAmount: '500.00',
      formResponseRaw: {},
    });
    expect(subBRes.status).toBe(201);

    const incRes = await postDeviceIncoming({
      eventId: 'EVT-E2E-07',
      provider: 'BKASH',
      trxId: 'TRX07COMP',
      senderNumber: '01766000001',
      receivedAmount: '500.00',
      receivingAccountId: defaultAccountId,
      parsingConfidence: 0.99,
    });
    expect(incRes.status).toBe(201);
    const incId = (await incRes.json()).data.transaction.id as string;

    const dbA = await harnessState.repo.getSubmissionBySubmissionId('SUB-E2E-07A');
    const dbB = await harnessState.repo.getSubmissionBySubmissionId('SUB-E2E-07B');
    expect(dbA?.verification_status).toBe(VerificationStatus.DUPLICATE);
    expect(dbB?.verification_status).toBe(VerificationStatus.DUPLICATE);

    const verifiedLock = await harnessState.repo.findVerifiedRecordByIncomingId(incId);
    expect(verifiedLock).toBeNull();
  });

  it('E2E-08: Missing TRX ID & Incomplete / Low-Confidence Notification (NEEDS_REVIEW)', async () => {
    const subBlankRes = await postSignedSubmission({
      submissionId: 'SUB-E2E-08A',
      projectCode: 'UNIV_FEST_2026',
      name: 'No Trx User',
      senderNumber: '01788000001',
      provider: 'bKash',
      submittedTrxId: '   ',
      submittedAmount: '500.00',
      formResponseRaw: {},
    });
    const subBlank = (await subBlankRes.json()).data.submission as PaymentSubmission;
    expect(subBlank.verification_status).toBe(VerificationStatus.NEEDS_REVIEW);

    const incMissingTrxRes = await postDeviceIncoming({
      eventId: 'EVT-E2E-08B',
      provider: 'BKASH',
      trxId: null,
      senderNumber: '01788000002',
      receivedAmount: '500.00',
      receivingAccountId: defaultAccountId,
      parsingConfidence: 0.45,
    });
    expect((await incMissingTrxRes.json()).data.transaction.match_status).toBe(
      VerificationStatus.NEEDS_REVIEW
    );

    await postDeviceIncoming({
      eventId: 'EVT-E2E-08C',
      provider: 'BKASH',
      trxId: 'TRX08LOW',
      senderNumber: '01788000003',
      receivedAmount: '500.00',
      receivingAccountId: defaultAccountId,
      parsingConfidence: 0.55,
    });
    const subLowRes = await postSignedSubmission({
      submissionId: 'SUB-E2E-08C',
      projectCode: 'UNIV_FEST_2026',
      name: 'Low Conf User',
      senderNumber: '01788000003',
      provider: 'bKash',
      submittedTrxId: 'TRX08LOW',
      submittedAmount: '500.00',
      formResponseRaw: {},
    });
    const subLow = (await subLowRes.json()).data.submission as PaymentSubmission;
    expect(subLow.verification_status).toBe(VerificationStatus.NEEDS_REVIEW);

    const verifLow = await harnessState.repo.getLatestVerificationBySubmission(subLow.id);
    expect(verifLow?.verified_amount).toBe(0);

    const reasonsText = harnessState.repo.auditLogs.map((l) => l.reason ?? '').join(' | ');
    expect(reasonsText).toMatch(/missing|incomplete|low-confidence/i);
  });

  it('E2E-09: Receiving Account Mismatch & 72h Timestamp Window Exceeded (NEEDS_REVIEW)', async () => {
    const otherAccount = await harnessState.repo.createReceivingAccount({
      provider: PaymentProvider.BKASH,
      account_alias: 'Secondary bKash',
      account_identifier_masked: '****1234',
      currency: 'BDT',
      project_id: defaultProjectId,
      is_active: true,
    });

    await postDeviceIncoming({
      eventId: 'EVT-E2E-09A',
      provider: 'BKASH',
      trxId: 'TRX09RCV',
      senderNumber: '01799000001',
      receivedAmount: '500.00',
      receivingAccountId: otherAccount.id,
      parsingConfidence: 0.99,
    });
    const subARes = await postSignedSubmission({
      submissionId: 'SUB-E2E-09A',
      projectCode: 'UNIV_FEST_2026',
      name: 'Receiver Mismatch',
      senderNumber: '01799000001',
      provider: 'bKash',
      submittedTrxId: 'TRX09RCV',
      submittedAmount: '500.00',
      claimedReceiverAccount: '01800009999',
      formResponseRaw: {},
    });
    const subA = (await subARes.json()).data.submission as PaymentSubmission;
    expect(subA.verification_status).toBe(VerificationStatus.NEEDS_REVIEW);
    const verifA = await harnessState.repo.getLatestVerificationBySubmission(subA.id);
    expect(verifA?.receiver_match).toBe(false);

    const submittedAt = new Date();
    const txTime96hEarlier = new Date(submittedAt.getTime() - 96 * 3600 * 1000);
    await postDeviceIncoming({
      eventId: 'EVT-E2E-09B',
      provider: 'BKASH',
      trxId: 'TRX09TIME',
      senderNumber: '01799000002',
      receivedAmount: '500.00',
      receivingAccountId: defaultAccountId,
      transactionTimestamp: txTime96hEarlier.toISOString(),
      parsingConfidence: 0.99,
    });
    const subBRes = await postSignedSubmission({
      submissionId: 'SUB-E2E-09B',
      projectCode: 'UNIV_FEST_2026',
      name: 'Late Claim',
      senderNumber: '01799000002',
      provider: 'bKash',
      submittedTrxId: 'TRX09TIME',
      submittedAmount: '500.00',
      submittedAt: submittedAt.toISOString(),
      formResponseRaw: {},
    });
    const subB = (await subBRes.json()).data.submission as PaymentSubmission;
    expect(subB.verification_status).toBe(VerificationStatus.NEEDS_REVIEW);
    const verifB = await harnessState.repo.getLatestVerificationBySubmission(subB.id);
    expect(verifB?.verification_reason).toContain('72h tolerance window');
  });

  it('E2E-10: Multi-Payment Order Totals (UNPAID -> PARTIALLY_PAID -> PAID -> OVERPAID)', async () => {
    const order = await createOrderViaApi('ORD-E2E-10', '1000.00');
    expect(order.due_amount).toBe(100000);

    const pay = async (idx: number, amount: string) => {
      await postDeviceIncoming({
        eventId: `EVT-E2E-10-${idx}`,
        provider: 'BKASH',
        trxId: `TRX10P${idx}`,
        senderNumber: '01710000001',
        receivedAmount: amount,
        receivingAccountId: defaultAccountId,
        parsingConfidence: 0.99,
      });
      await postSignedSubmission({
        submissionId: `SUB-E2E-10-${idx}`,
        projectCode: 'UNIV_FEST_2026',
        orderReference: 'ORD-E2E-10',
        name: 'Installment Payer',
        senderNumber: '01710000001',
        provider: 'bKash',
        submittedTrxId: `TRX10P${idx}`,
        submittedAmount: amount,
        formResponseRaw: {},
      });
    };

    await pay(1, '400.00');
    let current = await harnessState.repo.getOrderById(order.id);
    expect(current?.payment_status).toBe(OrderPaymentStatus.PARTIALLY_PAID);
    expect(current?.verified_amount).toBe(40000);
    expect(current?.due_amount).toBe(60000);

    await pay(2, '600.00');
    current = await harnessState.repo.getOrderById(order.id);
    expect(current?.payment_status).toBe(OrderPaymentStatus.PAID);
    expect(current?.verified_amount).toBe(100000);
    expect(current?.due_amount).toBe(0);

    await pay(3, '100.00');
    current = await harnessState.repo.getOrderById(order.id);
    expect(current?.payment_status).toBe(OrderPaymentStatus.OVERPAID);
    expect(current?.verified_amount).toBe(110000);
    expect(current?.due_amount).toBe(-10000);

    const ordersRes = await ordersGet(new NextRequest('http://localhost/api/admin/orders'));
    const ordersJson = await ordersRes.json();
    const listedOrder = (ordersJson.data.items as PaymentOrder[]).find((o) => o.id === order.id);
    expect(listedOrder?.payment_status).toBe(OrderPaymentStatus.OVERPAID);

    const summaryRes = await dashboardSummaryGet(
      new NextRequest('http://localhost/api/dashboard/summary')
    );
    const summaryJson = await summaryRes.json();
    expect(summaryJson.data.financial.overpaidMinor).toBe(10000);
  });

  it('E2E-11: Apps Script HMAC-SHA256 Security, Skew Replay Guard & Submission Idempotency', async () => {
    const validPayload = {
      submissionId: 'SUB-E2E-11',
      projectCode: 'UNIV_FEST_2026',
      name: 'Signed Caller',
      senderNumber: '01711110011',
      provider: 'bKash',
      submittedTrxId: 'TRX11SEC',
      submittedAmount: '500.00',
      formResponseRaw: {},
    };

    const missingHeadersRes = await postSignedSubmission(validPayload, { omitHeaders: true });
    expect(missingHeadersRes.status).toBe(401);
    expect((await missingHeadersRes.json()).success).toBe(false);

    const nowTs = String(Date.now());
    const validSig = signAppsScriptPayload(JSON.stringify(validPayload), nowTs, TEST_WEBHOOK_SECRET);
    const tamperedRes = await postSignedSubmission(validPayload, {
      rawBody: JSON.stringify({ ...validPayload, submittedAmount: '1.00' }),
      timestampHeader: nowTs,
      signatureHeader: validSig,
    });
    expect(tamperedRes.status).toBe(401);

    const badSigRes = await postSignedSubmission(validPayload, {
      timestampHeader: nowTs,
      signatureHeader: '00'.repeat(32),
    });
    expect(badSigRes.status).toBe(401);

    const staleTs = String(Date.now() - 6 * 60 * 1000);
    const staleRes = await postSignedSubmission(validPayload, {
      timestampHeader: staleTs,
      signatureHeader: signAppsScriptPayload(JSON.stringify(validPayload), staleTs, TEST_WEBHOOK_SECRET),
    });
    expect(staleRes.status).toBe(401);

    const firstRes = await postSignedSubmission(validPayload);
    expect(firstRes.status).toBe(201);
    const firstJson = await firstRes.json();
    expect(firstJson.data.created).toBe(true);

    const replayRes = await postSignedSubmission(validPayload);
    expect(replayRes.status).toBe(200);
    const replayJson = await replayRes.json();
    expect(replayJson.data.created).toBe(false);
    expect((await harnessState.repo.listSubmissions()).total).toBe(1);
  });

  it('E2E-12: Android Device Auth, Inactive Device 403, Last-Seen Update & Dual Idempotency', async () => {
    const missingTokenRes = await postDeviceIncoming(
      {
        eventId: 'EVT-E2E-12-BAD',
        provider: 'BKASH',
        trxId: 'TRX12BAD',
        receivedAmount: '500.00',
      },
      defaultDeviceId,
      'trxv_dev_wrong_token'
    );
    expect(missingTokenRes.status).toBe(401);

    const regReq = new NextRequest('http://localhost/api/admin/devices', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        deviceId: 'DEV-E2E-12',
        deviceName: 'Dedicated E2E Phone',
        receivingAccountId: defaultAccountId,
      }),
    });
    const regRes = await devicesPost(regReq);
    expect(regRes.status).toBe(201);
    const regJson = await regRes.json();
    const deviceUuid = regJson.data.device.id as string;
    const token = regJson.data.plainTextTokenOnce as string;

    const disableRes = await devicesPatch(
      new NextRequest('http://localhost/api/admin/devices', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: deviceUuid, isActive: false }),
      })
    );
    expect(disableRes.status).toBe(200);

    const disabledCall = await postDeviceIncoming(
      {
        eventId: 'EVT-E2E-12-DISABLED',
        provider: 'BKASH',
        trxId: 'TRX12IDEM',
        receivedAmount: '500.00',
      },
      'DEV-E2E-12',
      token
    );
    expect(disabledCall.status).toBe(403);
    expect((await disabledCall.json()).error.code).toBe('DEVICE_INACTIVE');

    await devicesPatch(
      new NextRequest('http://localhost/api/admin/devices', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: deviceUuid, isActive: true }),
      })
    );

    const firstRes = await postDeviceIncoming(
      {
        eventId: 'EVT-E2E-12',
        provider: 'BKASH',
        trxId: 'TRX12IDEM',
        senderNumber: '01712000012',
        receivedAmount: '500.00',
        parsingConfidence: 0.99,
      },
      'DEV-E2E-12',
      token
    );
    expect(firstRes.status).toBe(201);
    expect((await firstRes.json()).data.created).toBe(true);

    const updatedDevice = await harnessState.repo.findDeviceByDeviceId('DEV-E2E-12');
    expect(updatedDevice?.last_seen_at).not.toBeNull();

    const eventReplay = await postDeviceIncoming(
      {
        eventId: 'EVT-E2E-12',
        provider: 'BKASH',
        trxId: 'TRX12IDEM',
        receivedAmount: '500.00',
      },
      'DEV-E2E-12',
      token
    );
    expect(eventReplay.status).toBe(200);
    expect((await eventReplay.json()).data.created).toBe(false);

    const trxReplay = await postDeviceIncoming(
      {
        eventId: 'EVT-E2E-12-SECOND-EVENT',
        provider: 'BKASH',
        trxId: 'TRX12IDEM',
        receivedAmount: '500.00',
      },
      'DEV-E2E-12',
      token
    );
    expect(trxReplay.status).toBe(200);
    expect((await trxReplay.json()).data.created).toBe(false);

    expect((await harnessState.repo.listIncomingTransactions()).total).toBe(1);
  });

  it('E2E-13: Cross-Format Normalization Parity (TRX, Phone, Currency, Provider, Receiver)', async () => {
    const subRes = await postSignedSubmission({
      submissionId: 'SUB-E2E-13',
      projectCode: 'UNIV_FEST_2026',
      name: 'Normalization Parity',
      provider: 'bKash Personal',
      submittedTrxId: ' bka 13\u200Bxyz ',
      senderNumber: '+880 1712-345678',
      submittedAmount: '৳ 1,250.5',
      claimedReceiverAccount: '01800009999',
      formResponseRaw: {},
    });
    expect(subRes.status).toBe(201);
    const sub = (await subRes.json()).data.submission as PaymentSubmission;
    expect(sub.provider).toBe(PaymentProvider.BKASH);
    expect(sub.submitted_trx_id).toBe('BKA13XYZ');
    expect(sub.sender_number).toBe('01712345678');
    expect(sub.submitted_amount).toBe(125050);

    const incRes = await postDeviceIncoming({
      eventId: 'EVT-E2E-13',
      provider: 'BKASH',
      trxId: 'BKA13XYZ',
      senderNumber: '1712345678',
      receivedAmount: 1250.5,
      receivingAccountId: defaultAccountId,
      parsingConfidence: 0.99,
    });
    expect(incRes.status).toBe(201);
    const incJson = await incRes.json();
    expect(incJson.data.transaction.sender_number).toBe('01712345678');
    expect(incJson.data.transaction.received_amount).toBe(125050);

    const refreshedSub = await harnessState.repo.getSubmissionBySubmissionId('SUB-E2E-13');
    expect(refreshedSub?.verification_status).toBe(VerificationStatus.VERIFIED);
  });

  it('E2E-14: Google Sheets 4-Tab Non-Destructive Sync & Reordered Headers', async () => {
    harnessState.sheets!.tabs.set(SHEET_TABS.FORM_RESPONSES, [
      [
        'Timestamp',
        'Email',
        'Full Name',
        'Submitted Amount',
        'Transaction ID (TRX ID)',
        'Submission ID',
        'Extra Note',
      ],
      [
        '2026-12-08T10:00:00Z',
        'tasnim@example.com',
        'Tasnim',
        '500.00',
        'TRX14SHEET',
        'SUB-E2E-14',
        'VIP Guest',
      ],
    ]);

    await postSignedSubmission({
      submissionId: 'SUB-E2E-14',
      projectCode: 'UNIV_FEST_2026',
      name: 'Tasnim',
      email: 'tasnim@example.com',
      senderNumber: '01714000014',
      provider: 'bKash',
      submittedTrxId: 'TRX14SHEET',
      submittedAmount: '500.00',
      formResponseRaw: { 'Extra Note': 'VIP Guest' },
    });

    await postDeviceIncoming({
      eventId: 'EVT-E2E-14',
      provider: 'BKASH',
      trxId: 'TRX14SHEET',
      senderNumber: '01714000014',
      receivedAmount: '500.00',
      receivingAccountId: defaultAccountId,
      parsingConfidence: 0.99,
    });

    const formTab = harnessState.sheets!.tabs.get(SHEET_TABS.FORM_RESPONSES)!;
    const headers = formTab[0]!;
    const row = formTab[1]!;

    // Original columns untouched
    expect(row[0]).toBe('2026-12-08T10:00:00Z');
    expect(row[1]).toBe('tasnim@example.com');
    expect(row[2]).toBe('Tasnim');
    expect(row[3]).toBe('500.00');
    expect(row[4]).toBe('TRX14SHEET');
    expect(row[5]).toBe('SUB-E2E-14');
    expect(row[6]).toBe('VIP Guest');

    // All 12 system columns populated by header name
    for (const col of FORM_SYSTEM_COLUMNS) {
      expect(headers.indexOf(col)).toBeGreaterThanOrEqual(0);
    }
    expect(row[headers.indexOf('Verification Status')]).toBe(VerificationStatus.VERIFIED);
    expect(row[headers.indexOf('Verified Amount')]).toBe('500.00');
    expect(row[headers.indexOf('Last Sync Status')]).toBe(SyncStatus.SYNCED);

    expect(harnessState.sheets!.tabs.get(SHEET_TABS.INCOMING_TRANSACTIONS)?.length).toBe(2);
    expect((harnessState.sheets!.tabs.get(SHEET_TABS.VERIFICATION_RECORDS)?.length ?? 0) >= 2).toBe(
      true
    );
    expect((harnessState.sheets!.tabs.get(SHEET_TABS.SUMMARY)?.length ?? 0) >= 12).toBe(true);

    const statusRes = await syncStatusGet();
    const statusJson = await statusRes.json();
    expect(statusJson.data.reconciliation.mismatches).toEqual([]);
  });

  it('E2E-15: Google Sheets Outage Isolation & Idempotent Retry Recovery', async () => {
    const order = await createOrderViaApi('ORD-E2E-15', '500.00');

    await postSignedSubmission({
      submissionId: 'SUB-E2E-15',
      projectCode: 'UNIV_FEST_2026',
      orderReference: 'ORD-E2E-15',
      name: 'Outage User',
      senderNumber: '01715000015',
      provider: 'bKash',
      submittedTrxId: 'TRX15RETRY',
      submittedAmount: '500.00',
      formResponseRaw: {},
    });

    harnessState.sheets!.simulateFailureMessage = '503 Sheets Down';

    await postDeviceIncoming({
      eventId: 'EVT-E2E-15',
      provider: 'BKASH',
      trxId: 'TRX15RETRY',
      senderNumber: '01715000015',
      receivedAmount: '500.00',
      receivingAccountId: defaultAccountId,
      parsingConfidence: 0.99,
    });

    const dbSub = await harnessState.repo.getSubmissionBySubmissionId('SUB-E2E-15');
    const dbOrder = await harnessState.repo.getOrderById(order.id);
    expect(dbSub?.verification_status).toBe(VerificationStatus.VERIFIED);
    expect(dbSub?.synchronization_status).toBe(SyncStatus.FAILED);
    expect(dbOrder?.payment_status).toBe(OrderPaymentStatus.PAID);

    const failedJobs = await harnessState.repo.listSyncJobs(SyncStatus.FAILED);
    expect(failedJobs.length).toBeGreaterThanOrEqual(1);
    expect(failedJobs[0]!.retry_count).toBeGreaterThanOrEqual(1);
    expect(failedJobs[0]!.next_retry_at).not.toBeNull();

    // Clear outage and retry
    harnessState.sheets!.simulateFailureMessage = null;
    const retryRes = await syncRetryPost();
    expect(retryRes.status).toBe(200);
    const retryJson = await retryRes.json();
    expect(retryJson.data.succeeded).toBeGreaterThanOrEqual(1);
    expect(retryJson.data.failed).toBe(0);

    const refreshedSub = await harnessState.repo.getSubmissionBySubmissionId('SUB-E2E-15');
    expect(refreshedSub?.synchronization_status).toBe(SyncStatus.SYNCED);
    expect(harnessState.sheets!.tabs.get(SHEET_TABS.FORM_RESPONSES)?.length).toBe(2);
    expect(harnessState.sheets!.tabs.get(SHEET_TABS.INCOMING_TRANSACTIONS)?.length).toBe(2);
  });

  it('E2E-16: Manual Review Actions (CONFIRM, REJECT, RESOLVE_DUPLICATE, RERUN_MATCH)', async () => {
    const orderPartial = await createOrderViaApi('ORD-E2E-16A', '500.00');
    const rawSnapshot = { 'Submitted Amount': '500.00', Note: 'Original Claim' };

    // 1 & 2: CONFIRM amount mismatch (400 received on 500 order)
    const incAmtRes = await postDeviceIncoming({
      eventId: 'EVT-E2E-16-AMT',
      provider: 'BKASH',
      trxId: 'TRX16AMT',
      senderNumber: '01716000001',
      receivedAmount: '400.00',
      receivingAccountId: defaultAccountId,
      parsingConfidence: 0.99,
    });
    const incAmtId = (await incAmtRes.json()).data.transaction.id as string;

    const subAmtRes = await postSignedSubmission({
      submissionId: 'SUB-E2E-16-AMT',
      projectCode: 'UNIV_FEST_2026',
      orderReference: 'ORD-E2E-16A',
      name: 'Partial Confirm',
      senderNumber: '01716000001',
      provider: 'bKash',
      submittedTrxId: 'TRX16AMT',
      submittedAmount: '500.00',
      formResponseRaw: rawSnapshot,
    });
    const subAmt = (await subAmtRes.json()).data.submission as PaymentSubmission;
    expect(subAmt.verification_status).toBe(VerificationStatus.NEEDS_REVIEW);

    // Validation check: reason < 3 chars -> 400
    const badReasonRes = await resolveVerificationPost(
      new NextRequest(`http://localhost/api/admin/verifications/${subAmt.id}/resolve`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: ManualResolutionAction.CONFIRM, reason: 'ok' }),
      }),
      { params: Promise.resolve({ id: subAmt.id }) }
    );
    expect(badReasonRes.status).toBe(400);

    const confirmRes = await resolveVerificationPost(
      new NextRequest(`http://localhost/api/admin/verifications/${subAmt.id}/resolve`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action: ManualResolutionAction.CONFIRM,
          reason: 'Confirmed 400 BDT actual receipt',
          incomingTransactionId: incAmtId,
        }),
      }),
      { params: Promise.resolve({ id: subAmt.id }) }
    );
    expect(confirmRes.status).toBe(200);
    expect((await confirmRes.json()).data.submissionStatus).toBe(VerificationStatus.VERIFIED);
    expect((await harnessState.repo.getOrderById(orderPartial.id))?.payment_status).toBe(
      OrderPaymentStatus.PARTIALLY_PAID
    );

    // 3: REJECT bogus claim
    const subRejectRes = await postSignedSubmission({
      submissionId: 'SUB-E2E-16-REJ',
      projectCode: 'UNIV_FEST_2026',
      name: 'Bogus Claim',
      senderNumber: '01716000002',
      provider: 'bKash',
      submittedTrxId: 'TRX16FAKE',
      submittedAmount: '500.00',
      formResponseRaw: rawSnapshot,
    });
    const subReject = (await subRejectRes.json()).data.submission as PaymentSubmission;

    const rejectRes = await resolveVerificationPost(
      new NextRequest(`http://localhost/api/admin/verifications/${subReject.id}/resolve`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action: ManualResolutionAction.REJECT,
          reason: 'No matching bank or bKash credit found',
        }),
      }),
      { params: Promise.resolve({ id: subReject.id }) }
    );
    expect(rejectRes.status).toBe(200);
    const rejectJson = await rejectRes.json();
    expect(rejectJson.data.submissionStatus).toBe(VerificationStatus.REJECTED);
    expect(rejectJson.data.verificationRecord.verified_amount).toBe(0);

    // 4: RESOLVE_DUPLICATE on duplicate winner
    const subDupARes = await postSignedSubmission({
      submissionId: 'SUB-E2E-16-DUPA',
      projectCode: 'UNIV_FEST_2026',
      name: 'Winner',
      senderNumber: '01716000003',
      provider: 'bKash',
      submittedTrxId: 'TRX16DUP',
      submittedAmount: '500.00',
      formResponseRaw: rawSnapshot,
    });
    const subDupA = (await subDupARes.json()).data.submission as PaymentSubmission;
    await postSignedSubmission({
      submissionId: 'SUB-E2E-16-DUPB',
      projectCode: 'UNIV_FEST_2026',
      name: 'Loser',
      senderNumber: '01716000003',
      provider: 'bKash',
      submittedTrxId: 'TRX16DUP',
      submittedAmount: '500.00',
      formResponseRaw: rawSnapshot,
    });
    const incDupRes = await postDeviceIncoming({
      eventId: 'EVT-E2E-16-DUP',
      provider: 'BKASH',
      trxId: 'TRX16DUP',
      senderNumber: '01716000003',
      receivedAmount: '500.00',
      receivingAccountId: defaultAccountId,
      parsingConfidence: 0.99,
    });
    const incDupId = (await incDupRes.json()).data.transaction.id as string;

    const resolveDupRes = await resolveVerificationPost(
      new NextRequest(`http://localhost/api/admin/verifications/${subDupA.id}/resolve`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action: ManualResolutionAction.RESOLVE_DUPLICATE,
          reason: 'Verified original payer phone and form timestamp',
          incomingTransactionId: incDupId,
        }),
      }),
      { params: Promise.resolve({ id: subDupA.id }) }
    );
    expect(resolveDupRes.status).toBe(200);
    expect((await resolveDupRes.json()).data.submissionStatus).toBe(VerificationStatus.VERIFIED);

    // 5: RERUN_MATCH on PENDING submission after incoming arrives
    const subRerunRes = await postSignedSubmission({
      submissionId: 'SUB-E2E-16-RERUN',
      projectCode: 'UNIV_FEST_2026',
      name: 'Rerun Payer',
      senderNumber: '01716000004',
      provider: 'bKash',
      submittedTrxId: 'TRX16RERUN',
      submittedAmount: '500.00',
      formResponseRaw: rawSnapshot,
    });
    const subRerun = (await subRerunRes.json()).data.submission as PaymentSubmission;
    expect(subRerun.verification_status).toBe(VerificationStatus.PENDING);

    await harnessState.repo.insertIncomingTransaction({
      event_id: 'EVT-E2E-16-RERUN',
      provider: PaymentProvider.BKASH,
      trx_id: 'TRX16RERUN',
      sender_number: '01716000004',
      received_amount: 50000,
      currency: 'BDT',
      receiving_account_id: defaultAccountId,
      transaction_timestamp: new Date().toISOString(),
      source_type: IncomingSourceType.ANDROID_NOTIFICATION,
      parser_version: '1.0.0',
      parsing_confidence: 0.99,
      match_status: VerificationStatus.UNMATCHED,
      raw_notification_redacted: null,
      received_at: new Date().toISOString(),
    });

    const rerunRes = await resolveVerificationPost(
      new NextRequest(`http://localhost/api/admin/verifications/${subRerun.id}/resolve`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action: ManualResolutionAction.RERUN_MATCH,
          reason: 'Re-running matcher after delayed incoming notification',
        }),
      }),
      { params: Promise.resolve({ id: subRerun.id }) }
    );
    expect(rerunRes.status).toBe(200);
    expect((await rerunRes.json()).data.submissionStatus).toBe(VerificationStatus.VERIFIED);

    // form_response_raw preserved & audit logs carry admin email
    const dbConfirmSub = await harnessState.repo.getSubmissionById(subAmt.id);
    expect(dbConfirmSub?.form_response_raw).toEqual(rawSnapshot);
    expect(
      harnessState.repo.auditLogs.some(
        (l) =>
          l.entity_id === subAmt.id &&
          l.action === 'MANUAL_CONFIRM' &&
          l.actor_id === 'admin@trxverified.test' &&
          l.reason === 'Confirmed 400 BDT actual receipt'
      )
    ).toBe(true);
  });

  it('E2E-17: Admin RBAC Matrix (unauthenticated, viewer, reviewer, admin)', async () => {
    const subRes = await postSignedSubmission({
      submissionId: 'SUB-E2E-17',
      projectCode: 'UNIV_FEST_2026',
      name: 'RBAC Target',
      senderNumber: '01717000001',
      provider: 'bKash',
      submittedTrxId: 'TRX17RBAC',
      submittedAmount: '500.00',
      formResponseRaw: {},
    });
    const subId = (await subRes.json()).data.submission.id as string;

    const roles: Array<{ label: string; admin: AuthenticatedAdmin | null }> = [
      { label: 'unauthenticated', admin: null },
      {
        label: 'viewer',
        admin: { userId: 'u-view', email: 'viewer@trxverified.test', role: AdminRole.VIEWER, fullName: 'Viewer' },
      },
      {
        label: 'reviewer',
        admin: {
          userId: 'u-rev',
          email: 'reviewer@trxverified.test',
          role: AdminRole.REVIEWER,
          fullName: 'Reviewer',
        },
      },
      {
        label: 'admin',
        admin: { userId: 'u-adm', email: 'admin@trxverified.test', role: AdminRole.ADMIN, fullName: 'Admin' },
      },
    ];

    let orderSeq = 0;
    let projSeq = 0;
    let devSeq = 0;

    for (const r of roles) {
      harnessState.currentAdmin = r.admin;
      const isAuthed = r.admin !== null;
      const canOperate = r.admin?.role === AdminRole.REVIEWER || r.admin?.role === AdminRole.ADMIN;
      const isAdmin = r.admin?.role === AdminRole.ADMIN;

      // Read endpoints
      const readResponses = await Promise.all([
        submissionsGet(new NextRequest('http://localhost/api/submissions')),
        incomingGet(new NextRequest('http://localhost/api/incoming-transactions')),
        verificationsGet(new NextRequest('http://localhost/api/verifications')),
        dashboardSummaryGet(new NextRequest('http://localhost/api/dashboard/summary')),
        syncStatusGet(),
        reportsExportGet(new NextRequest('http://localhost/api/admin/reports/export?format=csv')),
        projectsGet(),
        devicesGet(),
        receivingAccountsGet(new NextRequest('http://localhost/api/admin/receiving-accounts')),
        ordersGet(new NextRequest('http://localhost/api/admin/orders')),
      ]);
      for (const res of readResponses) {
        expect(res.status, `${r.label} read route`).toBe(isAuthed ? 200 : 401);
      }

      // Operational mutation endpoints (reviewer + admin)
      const matchRes = await matchingRunPost(
        new NextRequest('http://localhost/api/matching/run', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ mode: 'SWEEP_PENDING' }),
        })
      );
      expect(matchRes.status, `${r.label} matching/run`).toBe(canOperate ? 200 : 401);

      const resolveRes = await resolveVerificationPost(
        new NextRequest(`http://localhost/api/admin/verifications/${subId}/resolve`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            action: ManualResolutionAction.MARK_NEEDS_REVIEW,
            reason: `RBAC test by ${r.label}`,
          }),
        }),
        { params: Promise.resolve({ id: subId }) }
      );
      expect(resolveRes.status, `${r.label} resolve`).toBe(canOperate ? 200 : 401);

      const retryRes = await syncRetryPost();
      expect(retryRes.status, `${r.label} sync/retry`).toBe(canOperate ? 200 : 401);

      const stmtRes = await statementImportPost(
        new NextRequest('http://localhost/api/admin/statement-import', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            rows: [{ provider: 'BKASH', trxId: 'TRX17STMT', receivedAmount: '100.00' }],
          }),
        })
      );
      expect(stmtRes.status, `${r.label} statement-import`).toBe(canOperate ? 200 : 401);

      const ordRes = await ordersPost(
        new NextRequest('http://localhost/api/admin/orders', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            orderReference: `ORD-RBAC-${++orderSeq}`,
            projectId: defaultProjectId,
            customerName: 'RBAC Order',
            totalAmount: '100.00',
          }),
        })
      );
      expect(ordRes.status, `${r.label} POST orders`).toBe(canOperate ? 201 : 401);

      // Admin-only mutation endpoints
      const projPostRes = await projectsPost(
        new NextRequest('http://localhost/api/admin/projects', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            projectName: `RBAC Proj ${++projSeq}`,
            projectCode: `RBAC_P_${projSeq}`,
          }),
        })
      );
      expect(projPostRes.status, `${r.label} POST projects`).toBe(isAdmin ? 201 : 401);

      const projPatchRes = await projectsPatch(
        new NextRequest('http://localhost/api/admin/projects', {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ id: defaultProjectId, description: `Patched by ${r.label}` }),
        })
      );
      expect(projPatchRes.status, `${r.label} PATCH projects`).toBe(isAdmin ? 200 : 401);

      const accPostRes = await receivingAccountsPost(
        new NextRequest('http://localhost/api/admin/receiving-accounts', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            provider: PaymentProvider.NAGAD,
            accountAlias: `RBAC Acc ${projSeq}`,
            accountIdentifierMasked: '****7777',
          }),
        })
      );
      expect(accPostRes.status, `${r.label} POST receiving-accounts`).toBe(isAdmin ? 201 : 401);

      const devPostRes = await devicesPost(
        new NextRequest('http://localhost/api/admin/devices', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            deviceId: `DEV-RBAC-${++devSeq}`,
            deviceName: 'RBAC Device',
          }),
        })
      );
      expect(devPostRes.status, `${r.label} POST devices`).toBe(isAdmin ? 201 : 401);

      const existingDev = await harnessState.repo.findDeviceByDeviceId(defaultDeviceId);
      const devPatchRes = await devicesPatch(
        new NextRequest('http://localhost/api/admin/devices', {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ id: existingDev!.id, isActive: true }),
        })
      );
      expect(devPatchRes.status, `${r.label} PATCH devices`).toBe(isAdmin ? 200 : 401);
    }
  });

  it('E2E-18: Statement CSV Import Fallback & SWEEP_PENDING Matching', async () => {
    await postSignedSubmission({
      submissionId: 'SUB-E2E-18A',
      projectCode: 'UNIV_FEST_2026',
      name: 'Statement User',
      senderNumber: '01718000001',
      provider: 'bKash',
      submittedTrxId: 'TRX18STMT',
      submittedAmount: '500.00',
      formResponseRaw: {},
    });

    const stmtRow = {
      provider: 'BKASH',
      trxId: 'TRX18STMT',
      senderNumber: '01718000001',
      receivedAmount: '500.00',
      receivingAccountAlias: 'Primary bKash',
    };
    const stmtRes = await statementImportPost(
      new NextRequest('http://localhost/api/admin/statement-import', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ rows: [stmtRow, stmtRow] }),
      })
    );
    expect(stmtRes.status).toBe(200);
    const stmtJson = await stmtRes.json();
    expect(stmtJson.data.imported).toBe(1);
    expect(stmtJson.data.duplicates).toBe(1);

    const dbSubA = await harnessState.repo.getSubmissionBySubmissionId('SUB-E2E-18A');
    expect(dbSubA?.verification_status).toBe(VerificationStatus.VERIFIED);
    const stmtIncs = await harnessState.repo.findIncomingByProviderAndTrx(
      PaymentProvider.BKASH,
      'TRX18STMT'
    );
    expect(stmtIncs[0]?.source_type).toBe(IncomingSourceType.STATEMENT_IMPORT);

    await postSignedSubmission({
      submissionId: 'SUB-E2E-18B',
      projectCode: 'UNIV_FEST_2026',
      name: 'Sweep User',
      senderNumber: '01718000002',
      provider: 'bKash',
      submittedTrxId: 'TRX18SWEEP',
      submittedAmount: '300.00',
      formResponseRaw: {},
    });

    await harnessState.repo.insertIncomingTransaction({
      event_id: 'EVT-E2E-18B',
      provider: PaymentProvider.BKASH,
      trx_id: 'TRX18SWEEP',
      sender_number: '01718000002',
      received_amount: 30000,
      currency: 'BDT',
      receiving_account_id: defaultAccountId,
      transaction_timestamp: new Date().toISOString(),
      source_type: IncomingSourceType.ANDROID_NOTIFICATION,
      parser_version: '1.0.0',
      parsing_confidence: 0.99,
      match_status: VerificationStatus.UNMATCHED,
      raw_notification_redacted: null,
      received_at: new Date().toISOString(),
    });

    const sweepRes = await matchingRunPost(
      new NextRequest('http://localhost/api/matching/run', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mode: 'SWEEP_PENDING' }),
      })
    );
    expect(sweepRes.status).toBe(200);
    const sweepJson = await sweepRes.json();
    expect(sweepJson.data.summary.processed).toBeGreaterThanOrEqual(1);
    expect(sweepJson.data.summary.verified).toBeGreaterThanOrEqual(1);

    const dbSubB = await harnessState.repo.getSubmissionBySubmissionId('SUB-E2E-18B');
    expect(dbSubB?.verification_status).toBe(VerificationStatus.VERIFIED);
  });

  it('E2E-19: Dashboard Summary Aggregates & CSV/XLSX Export Integrity', async () => {
    const partialOrder = await createOrderViaApi('ORD-E2E-19-PART', '1000.00');
    const overpaidOrder = await createOrderViaApi('ORD-E2E-19-OVER', '500.00');

    // VERIFIED on partialOrder (400 / 1000 -> PARTIALLY_PAID)
    await postDeviceIncoming({
      eventId: 'EVT-19-1',
      provider: 'BKASH',
      trxId: 'TRX19V1',
      senderNumber: '01719000001',
      receivedAmount: '400.00',
      receivingAccountId: defaultAccountId,
      parsingConfidence: 0.99,
    });
    await postSignedSubmission({
      submissionId: 'SUB-19-VER',
      projectCode: 'UNIV_FEST_2026',
      orderReference: partialOrder.order_reference,
      name: 'Hasan, Jr.',
      email: 'hasan@example.com',
      senderNumber: '01719000001',
      provider: 'bKash',
      submittedTrxId: 'TRX19V1',
      submittedAmount: '400.00',
      formResponseRaw: {},
    });

    // VERIFIED on overpaidOrder (600 / 500 -> OVERPAID)
    await postDeviceIncoming({
      eventId: 'EVT-19-2',
      provider: 'BKASH',
      trxId: 'TRX19V2',
      senderNumber: '01719000002',
      receivedAmount: '600.00',
      receivingAccountId: defaultAccountId,
      parsingConfidence: 0.99,
    });
    await postSignedSubmission({
      submissionId: 'SUB-19-OVER',
      projectCode: 'UNIV_FEST_2026',
      orderReference: overpaidOrder.order_reference,
      name: 'Over Payer',
      senderNumber: '01719000002',
      provider: 'bKash',
      submittedTrxId: 'TRX19V2',
      submittedAmount: '600.00',
      formResponseRaw: {},
    });

    // PENDING
    await postSignedSubmission({
      submissionId: 'SUB-19-PEND',
      projectCode: 'UNIV_FEST_2026',
      name: 'Pending Payer',
      senderNumber: '01719000003',
      provider: 'bKash',
      submittedTrxId: 'TRX19PEND',
      submittedAmount: '200.00',
      formResponseRaw: {},
    });

    // NEEDS_REVIEW (blank trx)
    await postSignedSubmission({
      submissionId: 'SUB-19-NR',
      projectCode: 'UNIV_FEST_2026',
      name: 'Review Payer',
      senderNumber: '01719000004',
      provider: 'bKash',
      submittedTrxId: '',
      submittedAmount: '150.00',
      formResponseRaw: {},
    });

    // DUPLICATE (reuses TRX19V1)
    await postSignedSubmission({
      submissionId: 'SUB-19-DUP',
      projectCode: 'UNIV_FEST_2026',
      name: 'Dup Payer',
      senderNumber: '01719000001',
      provider: 'bKash',
      submittedTrxId: 'TRX19V1',
      submittedAmount: '400.00',
      formResponseRaw: {},
    });

    // REJECTED via manual review
    const rejSubRes = await postSignedSubmission({
      submissionId: 'SUB-19-REJ',
      projectCode: 'UNIV_FEST_2026',
      name: 'Reject Payer',
      senderNumber: '01719000005',
      provider: 'bKash',
      submittedTrxId: 'TRX19FAKE',
      submittedAmount: '100.00',
      formResponseRaw: {},
    });
    const rejSubId = (await rejSubRes.json()).data.submission.id as string;
    await resolveVerificationPost(
      new NextRequest(`http://localhost/api/admin/verifications/${rejSubId}/resolve`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: ManualResolutionAction.REJECT, reason: 'Invalid TRX' }),
      }),
      { params: Promise.resolve({ id: rejSubId }) }
    );

    const summaryRes = await dashboardSummaryGet(
      new NextRequest('http://localhost/api/dashboard/summary')
    );
    const summaryJson = await summaryRes.json();
    expect(summaryJson.data.overview).toMatchObject({
      totalOrders: 2,
      totalSubmissions: 6,
      verifiedTransactions: 2,
      pendingTransactions: 1,
      needsReviewTransactions: 1,
      duplicateTransactions: 1,
      rejectedTransactions: 1,
    });
    expect(summaryJson.data.financial).toMatchObject({
      totalExpectedMinor: 150000,
      totalVerifiedMinor: 100000,
      totalDueMinor: 60000,
      partiallyPaidMinor: 40000,
      overpaidMinor: 10000,
    });

    const csvRes = await reportsExportGet(
      new NextRequest('http://localhost/api/admin/reports/export?format=csv')
    );
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers.get('content-type')).toContain('text/csv');
    const csvText = await csvRes.text();
    expect(csvText).toContain('Submission ID,Project Code,Name,Email,Provider,Submitted TRX ID');
    expect(csvText).toContain('"Hasan, Jr."');

    const xlsxRes = await reportsExportGet(
      new NextRequest('http://localhost/api/admin/reports/export?format=xlsx')
    );
    expect(xlsxRes.status).toBe(200);
    expect(xlsxRes.headers.get('content-type')).toBe(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    const xlsxBuf = Buffer.from(await xlsxRes.arrayBuffer());
    const workbook = XLSX.read(xlsxBuf, { type: 'buffer' });
    expect(workbook.SheetNames).toContain('Payment Report');
    const parsedRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(
      workbook.Sheets['Payment Report']!
    );
    expect(parsedRows).toHaveLength(6);
    expect(parsedRows.some((r) => r.submissionId === 'SUB-19-VER' && r.name === 'Hasan, Jr.')).toBe(
      true
    );
  });

  it('E2E-20: Multi-Project Isolation, Device Token Secrecy & Android Payload Compatibility', async () => {
    const proj2Res = await projectsPost(
      new NextRequest('http://localhost/api/admin/projects', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          projectName: 'T-Shirt Merch 2026',
          projectCode: 'TSHIRT_2026',
          description: 'Second isolated project',
        }),
      })
    );
    expect(proj2Res.status).toBe(201);
    const proj2Id = (await proj2Res.json()).data.project.id as string;

    await createOrderViaApi('ORD-20-FEST', '500.00', defaultProjectId);
    await createOrderViaApi('ORD-20-TSHIRT', '300.00', proj2Id);

    await postSignedSubmission({
      submissionId: 'SUB-20-FEST',
      projectCode: 'UNIV_FEST_2026',
      orderReference: 'ORD-20-FEST',
      name: 'Fest Payer',
      senderNumber: '01720000001',
      provider: 'bKash',
      submittedTrxId: 'TRX20FEST',
      submittedAmount: '500.00',
      formResponseRaw: {},
    });
    await postSignedSubmission({
      submissionId: 'SUB-20-TSHIRT',
      projectCode: 'TSHIRT_2026',
      orderReference: 'ORD-20-TSHIRT',
      name: 'Tshirt Payer',
      senderNumber: '01720000002',
      provider: 'bKash',
      submittedTrxId: 'TRX20TSHIRT',
      submittedAmount: '300.00',
      formResponseRaw: {},
    });

    // Register Android device & check secrecy on list
    const devRegRes = await devicesPost(
      new NextRequest('http://localhost/api/admin/devices', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          deviceId: 'DEV-ANDROID-20',
          deviceName: 'Android Prod Receiver',
          receivingAccountId: defaultAccountId,
        }),
      })
    );
    expect(devRegRes.status).toBe(201);
    const devRegJson = await devRegRes.json();
    const rawToken = devRegJson.data.plainTextTokenOnce as string;
    expect(rawToken.startsWith('trxv_dev_')).toBe(true);

    const devListRes = await devicesGet();
    const devListJson = await devListRes.json();
    const listedDev = (devListJson.data.items as Array<Record<string, unknown>>).find(
      (d) => d.device_id === 'DEV-ANDROID-20'
    );
    expect(listedDev).toBeDefined();
    expect('token_hash' in listedDev!).toBe(false);
    expect('plainTextTokenOnce' in listedDev!).toBe(false);

    // Exact JSON shape produced by Android BackendApiClient.kt
    const androidPayload = {
      eventId: 'EVT-ANDROID-20',
      provider: 'BKASH',
      trxId: 'TRX20TSHIRT',
      senderNumber: '01720000002',
      receivedAmount: '300.00',
      currency: 'BDT',
      transactionTimestamp: new Date().toISOString(),
      sourceType: 'ANDROID_NOTIFICATION',
      parserVersion: '1.0.0',
      parsingConfidence: 0.99,
      rawNotificationRedacted: 'You have received Tk 300.00 from 01720000002. TrxID TRX20TSHIRT',
    };
    const androidRes = await postDeviceIncoming(androidPayload, 'DEV-ANDROID-20', rawToken);
    expect(androidRes.status).toBe(201);

    // Project isolation on summary, submissions list, and CSV export
    const sumFestRes = await dashboardSummaryGet(
      new NextRequest(`http://localhost/api/dashboard/summary?projectId=${defaultProjectId}`)
    );
    const sumFestJson = await sumFestRes.json();
    expect(sumFestJson.data.overview.totalOrders).toBe(1);
    expect(sumFestJson.data.overview.totalSubmissions).toBe(1);
    expect(sumFestJson.data.overview.pendingTransactions).toBe(1);

    const sumTshirtRes = await dashboardSummaryGet(
      new NextRequest(`http://localhost/api/dashboard/summary?projectId=${proj2Id}`)
    );
    const sumTshirtJson = await sumTshirtRes.json();
    expect(sumTshirtJson.data.overview.totalOrders).toBe(1);
    expect(sumTshirtJson.data.overview.totalSubmissions).toBe(1);
    expect(sumTshirtJson.data.overview.verifiedTransactions).toBe(1);

    const exportTshirtRes = await reportsExportGet(
      new NextRequest(`http://localhost/api/admin/reports/export?format=csv&projectId=${proj2Id}`)
    );
    const exportCsv = await exportTshirtRes.text();
    expect(exportCsv).toContain('SUB-20-TSHIRT');
    expect(exportCsv).not.toContain('SUB-20-FEST');
  });
});
