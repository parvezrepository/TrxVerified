import fs from 'node:fs';
import path from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import {
  OrderPaymentStatus,
  PaymentProvider,
  SyncStatus,
  VerificationStatus,
} from '@trxverified/shared';
import { SupabaseRepository } from '@/lib/db/supabase-repository';

const REPO_ROOT = path.resolve(__dirname, '../../../..');

function readSql(relativePath: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, relativePath), 'utf8');
}

describe('Phase 1 & 7 Database Schema & Migration Contracts', () => {
  const sql0001 = readSql('supabase/migrations/0001_init_enums_and_core_tables.sql');
  const sql0002 = readSql('supabase/migrations/0002_indexes_constraints_triggers.sql');
  const sql0003 = readSql('supabase/migrations/0003_rls_policies.sql');
  const sql0004 = readSql('supabase/migrations/0004_project_fixed_amount.sql');
  const sql0005 = readSql('supabase/migrations/0005_preorder_and_account_routing.sql');
  const seedSql = readSql('supabase/seed.sql');

  it('defines canonical verification_status, order_payment_status, and sync_status enums', () => {
    const allSchemaSql = `${sql0001}\n${sql0004}\n${sql0005}`;
    for (const status of Object.values(VerificationStatus)) {
      expect(sql0001).toContain(`'${status}'`);
    }
    for (const status of Object.values(OrderPaymentStatus)) {
      expect(allSchemaSql).toContain(`'${status}'`);
    }
    for (const status of Object.values(SyncStatus)) {
      expect(sql0001).toContain(`'${status}'`);
    }
  });

  it('creates all 10 core tables with BIGINT minor-unit money columns and non-negative CHECK constraints', () => {
    const coreTables = [
      'projects',
      'receiving_accounts',
      'receiving_devices',
      'admin_users',
      'payment_orders',
      'payment_submissions',
      'incoming_transactions',
      'verification_records',
      'audit_logs',
      'sync_jobs',
    ];

    for (const table of coreTables) {
      expect(sql0001).toMatch(new RegExp(`CREATE TABLE ${table}\\s*\\(`, 'i'));
    }

    // Monetary columns must be BIGINT (never FLOAT/NUMERIC)
    expect(sql0001).toMatch(/total_amount BIGINT NOT NULL CHECK \(total_amount >= 0\)/);
    expect(sql0001).toMatch(/verified_amount BIGINT NOT NULL DEFAULT 0 CHECK \(verified_amount >= 0\)/);
    expect(sql0001).toMatch(/due_amount BIGINT NOT NULL DEFAULT 0/);
    expect(sql0001).toMatch(/submitted_amount BIGINT NOT NULL CHECK \(submitted_amount >= 0\)/);
    expect(sql0001).toMatch(
      /received_amount BIGINT CHECK \(received_amount IS NULL OR received_amount >= 0\)/
    );
    expect(sql0001).toMatch(/retry_count INTEGER NOT NULL DEFAULT 0 CHECK \(retry_count >= 0\)/);
    expect(sql0001).toMatch(
      /parsing_confidence >= 0 AND parsing_confidence <= 1/
    );
  });

  it('enforces null-safe incoming TRX uniqueness and single-use verified incoming transaction lock', () => {
    expect(sql0002).toContain('CREATE UNIQUE INDEX uq_incoming_provider_account_trx');
    expect(sql0002).toContain(
      "COALESCE(receiving_account_id, '00000000-0000-0000-0000-000000000000'::uuid)"
    );
    expect(sql0002).toContain("WHERE trx_id IS NOT NULL AND trx_id <> ''");

    expect(sql0002).toContain('CREATE UNIQUE INDEX uq_single_verified_incoming_tx');
    expect(sql0002).toContain('ON verification_records (incoming_transaction_id)');
    expect(sql0002).toContain(
      "WHERE match_status = 'VERIFIED' AND incoming_transaction_id IS NOT NULL"
    );
  });

  it('enables RLS on all 10 tables, defines admin role helpers, and keeps audit_logs append-only', () => {
    const coreTables = [
      'projects',
      'receiving_accounts',
      'receiving_devices',
      'admin_users',
      'payment_orders',
      'payment_submissions',
      'incoming_transactions',
      'verification_records',
      'audit_logs',
      'sync_jobs',
    ];

    for (const table of coreTables) {
      expect(sql0003).toContain(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY;`);
    }

    expect(sql0003).toContain('CREATE OR REPLACE FUNCTION is_active_admin_user()');
    expect(sql0003).toContain('CREATE OR REPLACE FUNCTION is_admin_or_reviewer()');

    // Audit logs must only have SELECT and INSERT policies (never UPDATE/DELETE/FOR ALL)
    const auditPolicies = sql0003
      .split(/\r?\n/)
      .filter((line) => line.includes('ON audit_logs'));
    expect(auditPolicies).toHaveLength(2);
    expect(auditPolicies.some((l) => l.includes('FOR SELECT'))).toBe(true);
    expect(auditPolicies.some((l) => l.includes('FOR INSERT'))).toBe(true);
    expect(auditPolicies.some((l) => /FOR (UPDATE|DELETE|ALL)/i.test(l))).toBe(false);
  });

  it('includes idempotent seed data for default projects and masked receiving account', () => {
    expect(seedSql).toContain('UNIV_FEST_2026');
    expect(seedSql).toContain('GENERAL_SERVICE');
    expect(seedSql).toContain('****0001');
    expect(seedSql).toContain('ON CONFLICT');
  });
});

interface QueryResponse {
  data: unknown;
  error: { code?: string; message?: string } | null;
  count?: number | null;
}

class MockQueryBuilder {
  public calls: Array<{ method: string; args: unknown[] }> = [];
  private response: QueryResponse;

  constructor(response: QueryResponse) {
    this.response = response;
  }

  private record(method: string, ...args: unknown[]): this {
    this.calls.push({ method, args });
    return this;
  }

  select(...args: unknown[]): this {
    return this.record('select', ...args);
  }
  insert(...args: unknown[]): this {
    return this.record('insert', ...args);
  }
  update(...args: unknown[]): this {
    return this.record('update', ...args);
  }
  eq(...args: unknown[]): this {
    return this.record('eq', ...args);
  }
  ilike(...args: unknown[]): this {
    return this.record('ilike', ...args);
  }
  gte(...args: unknown[]): this {
    return this.record('gte', ...args);
  }
  lte(...args: unknown[]): this {
    return this.record('lte', ...args);
  }
  or(...args: unknown[]): this {
    return this.record('or', ...args);
  }
  order(...args: unknown[]): this {
    return this.record('order', ...args);
  }
  range(...args: unknown[]): this {
    return this.record('range', ...args);
  }
  limit(...args: unknown[]): this {
    return this.record('limit', ...args);
  }
  maybeSingle(): Promise<QueryResponse> {
    this.calls.push({ method: 'maybeSingle', args: [] });
    return Promise.resolve(this.response);
  }
  single(): Promise<QueryResponse> {
    this.calls.push({ method: 'single', args: [] });
    return Promise.resolve(this.response);
  }
  then<TResult1 = QueryResponse, TResult2 = never>(
    onfulfilled?: ((value: QueryResponse) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    return Promise.resolve(this.response).then(onfulfilled, onrejected);
  }
}

describe('SupabaseRepository contract tests against deterministic mock client', () => {
  it('handles 23505 unique-constraint fallback cleanly on upsertSubmission', async () => {
    const existingRow = {
      id: 'sub-uuid-1',
      submission_id: 'SUB-23505',
      order_id: null,
      project_id: 'proj-1',
      name: 'Ayesha',
      email: null,
      customer_phone: null,
      customer_identifier: null,
      sender_number: '01711112222',
      provider: PaymentProvider.BKASH,
      submitted_trx_id: 'TRX23505',
      submitted_amount: 50000,
      claimed_receiver_account: null,
      purpose: null,
      screenshot_url: null,
      form_response_raw: {},
      google_sheet_id: null,
      google_sheet_tab: null,
      google_sheet_row_reference: null,
      verification_status: VerificationStatus.PENDING,
      synchronization_status: SyncStatus.PENDING_SYNC,
      submitted_at: '2026-12-08T10:00:00.000Z',
      created_at: '2026-12-08T10:00:00.000Z',
      updated_at: '2026-12-08T10:00:00.000Z',
    };

    const builders = [
      // 1. Initial getSubmissionBySubmissionId -> null
      new MockQueryBuilder({ data: null, error: null }),
      // 2. Insert collides with 23505
      new MockQueryBuilder({ data: null, error: { code: '23505', message: 'duplicate key' } }),
      // 3. Retry getSubmissionBySubmissionId -> returns concurrent winner
      new MockQueryBuilder({ data: existingRow, error: null }),
    ];
    let idx = 0;
    const mockDb = {
      from: vi.fn(() => builders[idx++]),
    } as unknown as SupabaseClient;

    const repo = new SupabaseRepository(mockDb);
    const result = await repo.upsertSubmission({
      submission_id: 'SUB-23505',
      order_id: null,
      project_id: 'proj-1',
      name: 'Ayesha',
      email: null,
      customer_phone: null,
      customer_identifier: null,
      sender_number: '01711112222',
      provider: PaymentProvider.BKASH,
      submitted_trx_id: 'TRX23505',
      submitted_amount: 50000,
      claimed_receiver_account: null,
      purpose: null,
      screenshot_url: null,
      form_response_raw: {},
      google_sheet_id: null,
      google_sheet_tab: null,
      google_sheet_row_reference: null,
      verification_status: VerificationStatus.PENDING,
      synchronization_status: SyncStatus.PENDING_SYNC,
      submitted_at: '2026-12-08T10:00:00.000Z',
    });

    expect(result.created).toBe(false);
    expect(result.record).toEqual(existingRow);
  });

  it('handles 23505 fallback via provider+account+trx on insertIncomingTransaction', async () => {
    const existingIncoming = {
      id: 'inc-uuid-1',
      event_id: 'EVT-ORIGINAL',
      provider: PaymentProvider.BKASH,
      trx_id: 'TRXINC23505',
      sender_number: '01722223333',
      received_amount: 75000,
      currency: 'BDT',
      receiving_account_id: 'acc-1',
      transaction_timestamp: '2026-12-08T10:00:00.000Z',
      source_type: 'ANDROID_NOTIFICATION' as const,
      parser_version: '1.0.0',
      parsing_confidence: 0.99,
      match_status: VerificationStatus.UNMATCHED,
      raw_notification_redacted: 'redacted',
      received_at: '2026-12-08T10:00:00.000Z',
      created_at: '2026-12-08T10:00:00.000Z',
    };

    const builders = [
      // 1. getIncomingByEventId('EVT-NEW') -> null
      new MockQueryBuilder({ data: null, error: null }),
      // 2. insert hits 23505 on uq_incoming_provider_account_trx
      new MockQueryBuilder({ data: null, error: { code: '23505', message: 'duplicate key' } }),
      // 3. retry getIncomingByEventId('EVT-NEW') -> null
      new MockQueryBuilder({ data: null, error: null }),
      // 4. findIncomingByProviderAndTrx('BKASH', 'TRXINC23505') -> returns existing row
      new MockQueryBuilder({ data: [existingIncoming], error: null }),
    ];
    let idx = 0;
    const mockDb = {
      from: vi.fn(() => builders[idx++]),
    } as unknown as SupabaseClient;

    const repo = new SupabaseRepository(mockDb);
    const result = await repo.insertIncomingTransaction({
      event_id: 'EVT-NEW',
      provider: PaymentProvider.BKASH,
      trx_id: 'TRXINC23505',
      sender_number: '01722223333',
      received_amount: 75000,
      currency: 'BDT',
      receiving_account_id: 'acc-1',
      transaction_timestamp: '2026-12-08T10:00:00.000Z',
      source_type: 'ANDROID_NOTIFICATION',
      parser_version: '1.0.0',
      parsing_confidence: 0.99,
      match_status: VerificationStatus.UNMATCHED,
      raw_notification_redacted: 'redacted',
      received_at: '2026-12-08T10:00:00.000Z',
    });

    expect(result.created).toBe(false);
    expect(result.record).toEqual(existingIncoming);
  });

  it('escapes % and _ wildcards in search queries and applies exact pagination ranges', async () => {
    const subBuilder = new MockQueryBuilder({ data: [], error: null, count: 0 });
    const incBuilder = new MockQueryBuilder({ data: [], error: null, count: 0 });

    let call = 0;
    const mockDb = {
      from: vi.fn(() => (call++ === 0 ? subBuilder : incBuilder)),
    } as unknown as SupabaseClient;

    const repo = new SupabaseRepository(mockDb);
    await repo.listSubmissions({ q: '100%_TRX', page: 3, limit: 15 });
    await repo.listIncomingTransactions({ q: '50%_EVT', page: 2, limit: 10 });

    const subRangeCall = subBuilder.calls.find((c) => c.method === 'range');
    expect(subRangeCall?.args).toEqual([30, 44]);
    const subOrCall = subBuilder.calls.find((c) => c.method === 'or');
    expect(String(subOrCall?.args[0])).not.toContain('100%_TRX');
    expect(String(subOrCall?.args[0])).toContain('%100TRX%');

    const incRangeCall = incBuilder.calls.find((c) => c.method === 'range');
    expect(incRangeCall?.args).toEqual([10, 19]);
    const incOrCall = incBuilder.calls.find((c) => c.method === 'or');
    expect(String(incOrCall?.args[0])).not.toContain('50%_EVT');
    expect(String(incOrCall?.args[0])).toContain('%50EVT%');
  });
});
