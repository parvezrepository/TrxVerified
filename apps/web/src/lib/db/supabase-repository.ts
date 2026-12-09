import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  AuditLog,
  IncomingTransaction,
  OrderPaymentStatus,
  PaymentOrder,
  PaymentProvider,
  PaymentSubmission,
  Project,
  ReceivingAccount,
  ReceivingDevice,
  SyncJob,
  SyncStatus,
  VerificationRecord,
  VerificationStatus,
} from '@trxverified/shared';
import type {
  DataRepository,
  IncomingQueryFilter,
  PaginatedResult,
  ReceivingDeviceWithHash,
  SubmissionQueryFilter,
} from './repository';

/**
 * Production Supabase PostgreSQL repository backed by service-role client
 * on the server after cryptographic or session authentication.
 */
export class SupabaseRepository implements DataRepository {
  constructor(private readonly db: SupabaseClient) {}

  async getProjectByCode(code: string): Promise<Project | null> {
    const { data, error } = await this.db
      .from('projects')
      .select('*')
      .ilike('project_code', code.trim())
      .maybeSingle();
    if (error) throw error;
    return data;
  }

  async getProjectById(id: string): Promise<Project | null> {
    const { data, error } = await this.db.from('projects').select('*').eq('id', id).maybeSingle();
    if (error) throw error;
    return data;
  }

  async listProjects(): Promise<Project[]> {
    const { data, error } = await this.db
      .from('projects')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) throw error;
    return data ?? [];
  }

  async createProject(input: Omit<Project, 'id' | 'created_at' | 'updated_at'>): Promise<Project> {
    const { data, error } = await this.db.from('projects').insert(input).select('*').single();
    if (error) throw error;
    return data;
  }

  async updateProject(
    id: string,
    patch: Partial<
      Pick<
        Project,
        | 'project_name'
        | 'description'
        | 'fixed_amount'
        | 'payment_instructions'
        | 'strict_receiver_match'
        | 'google_sheet_id'
        | 'google_sheet_tab'
        | 'is_active'
      >
    >
  ): Promise<Project | null> {
    const { data, error } = await this.db
      .from('projects')
      .update(patch)
      .eq('id', id)
      .select('*')
      .maybeSingle();
    if (error) throw error;
    return data;
  }

  async deleteProject(id: string): Promise<'DELETED' | 'NOT_FOUND' | 'HAS_RECORDS'> {
    const existing = await this.getProjectById(id);
    if (!existing) return 'NOT_FOUND';

    const [{ count: orderCount, error: orderErr }, { count: subCount, error: subErr }] =
      await Promise.all([
        this.db.from('payment_orders').select('id', { count: 'exact', head: true }).eq('project_id', id),
        this.db
          .from('payment_submissions')
          .select('id', { count: 'exact', head: true })
          .eq('project_id', id),
      ]);
    if (orderErr) throw orderErr;
    if (subErr) throw subErr;
    if ((orderCount ?? 0) > 0 || (subCount ?? 0) > 0) return 'HAS_RECORDS';

    const { error } = await this.db.from('projects').delete().eq('id', id);
    if (error) {
      if (error.code === '23503') return 'HAS_RECORDS';
      throw error;
    }
    return 'DELETED';
  }

  async listReceivingAccounts(projectId?: string): Promise<ReceivingAccount[]> {
    let query = this.db.from('receiving_accounts').select('*').order('created_at', { ascending: false });
    if (projectId) {
      query = query.or(`project_id.eq.${projectId},project_id.is.null`);
    }
    const { data, error } = await query;
    if (error) throw error;
    return data ?? [];
  }

  async findReceivingAccountById(id: string): Promise<ReceivingAccount | null> {
    const { data, error } = await this.db
      .from('receiving_accounts')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (error) throw error;
    return data;
  }

  async findReceivingAccountByAlias(
    provider: PaymentProvider,
    alias: string
  ): Promise<ReceivingAccount | null> {
    const { data, error } = await this.db
      .from('receiving_accounts')
      .select('*')
      .eq('provider', provider)
      .ilike('account_alias', alias.trim())
      .maybeSingle();
    if (error) throw error;
    return data;
  }

  async createReceivingAccount(
    input: Omit<ReceivingAccount, 'id' | 'created_at'>
  ): Promise<ReceivingAccount> {
    const { data, error } = await this.db
      .from('receiving_accounts')
      .insert(input)
      .select('*')
      .single();
    if (error) throw error;
    return data;
  }

  async updateReceivingAccount(
    id: string,
    patch: Partial<Pick<ReceivingAccount, 'project_id' | 'is_active'>>
  ): Promise<ReceivingAccount | null> {
    const { data, error } = await this.db
      .from('receiving_accounts')
      .update(patch)
      .eq('id', id)
      .select('*')
      .maybeSingle();
    if (error) throw error;
    return data;
  }

  async deleteReceivingAccount(id: string): Promise<boolean> {
    const { data, error } = await this.db
      .from('receiving_accounts')
      .delete()
      .eq('id', id)
      .select('id')
      .maybeSingle();
    if (error) throw error;
    return Boolean(data);
  }

  async findDeviceByDeviceId(deviceId: string): Promise<ReceivingDeviceWithHash | null> {
    const { data, error } = await this.db
      .from('receiving_devices')
      .select('*')
      .eq('device_id', deviceId)
      .maybeSingle();
    if (error) throw error;
    return data;
  }

  async listDevices(): Promise<ReceivingDevice[]> {
    const { data, error } = await this.db
      .from('receiving_devices')
      .select('id, device_id, device_name, receiving_account_id, is_active, last_seen_at, created_at')
      .order('created_at', { ascending: false });
    if (error) throw error;
    return data ?? [];
  }

  async createDevice(
    input: Omit<ReceivingDeviceWithHash, 'id' | 'created_at' | 'last_seen_at'>
  ): Promise<ReceivingDevice> {
    const { data, error } = await this.db
      .from('receiving_devices')
      .insert(input)
      .select('id, device_id, device_name, receiving_account_id, is_active, last_seen_at, created_at')
      .single();
    if (error) throw error;
    return data;
  }

  async updateDeviceStatus(id: string, isActive: boolean): Promise<ReceivingDevice | null> {
    const { data, error } = await this.db
      .from('receiving_devices')
      .update({ is_active: isActive })
      .eq('id', id)
      .select('id, device_id, device_name, receiving_account_id, is_active, last_seen_at, created_at')
      .maybeSingle();
    if (error) throw error;
    return data;
  }

  async rotateDeviceToken(id: string, tokenHash: string): Promise<ReceivingDevice | null> {
    const { data, error } = await this.db
      .from('receiving_devices')
      .update({ token_hash: tokenHash })
      .eq('id', id)
      .select('id, device_id, device_name, receiving_account_id, is_active, last_seen_at, created_at')
      .maybeSingle();
    if (error) throw error;
    return data;
  }

  async deleteDevice(id: string): Promise<boolean> {
    const { data, error } = await this.db
      .from('receiving_devices')
      .delete()
      .eq('id', id)
      .select('id')
      .maybeSingle();
    if (error) throw error;
    return Boolean(data);
  }

  async touchDeviceLastSeen(deviceId: string, seenAt: string): Promise<void> {
    await this.db
      .from('receiving_devices')
      .update({ last_seen_at: seenAt })
      .eq('device_id', deviceId);
  }

  async getOrderById(id: string): Promise<PaymentOrder | null> {
    const { data, error } = await this.db.from('payment_orders').select('*').eq('id', id).maybeSingle();
    if (error) throw error;
    return data;
  }

  async getOrderByReference(ref: string): Promise<PaymentOrder | null> {
    const { data, error } = await this.db
      .from('payment_orders')
      .select('*')
      .eq('order_reference', ref)
      .maybeSingle();
    if (error) throw error;
    return data;
  }

  async listOrders(projectId?: string): Promise<PaymentOrder[]> {
    let query = this.db.from('payment_orders').select('*').order('created_at', { ascending: false });
    if (projectId) query = query.eq('project_id', projectId);
    const { data, error } = await query;
    if (error) throw error;
    return data ?? [];
  }

  async createOrder(
    input: Omit<PaymentOrder, 'id' | 'created_at' | 'updated_at'>
  ): Promise<PaymentOrder> {
    const { data, error } = await this.db.from('payment_orders').insert(input).select('*').single();
    if (error) throw error;
    return data;
  }

  async updateOrder(
    id: string,
    patch: Partial<
      Pick<
        PaymentOrder,
        | 'customer_name'
        | 'customer_phone'
        | 'customer_email'
        | 'total_amount'
        | 'due_amount'
        | 'payment_status'
      >
    >
  ): Promise<PaymentOrder | null> {
    const { data, error } = await this.db
      .from('payment_orders')
      .update(patch)
      .eq('id', id)
      .select('*')
      .maybeSingle();
    if (error) throw error;
    return data;
  }

  async deleteOrder(id: string): Promise<'DELETED' | 'NOT_FOUND' | 'HAS_SUBMISSIONS'> {
    const existing = await this.getOrderById(id);
    if (!existing) return 'NOT_FOUND';

    const { count, error: countErr } = await this.db
      .from('payment_submissions')
      .select('id', { count: 'exact', head: true })
      .eq('order_id', id);
    if (countErr) throw countErr;
    if ((count ?? 0) > 0) return 'HAS_SUBMISSIONS';

    const { error } = await this.db.from('payment_orders').delete().eq('id', id);
    if (error) {
      if (error.code === '23503') return 'HAS_SUBMISSIONS';
      throw error;
    }
    return 'DELETED';
  }

  async updateOrderTotals(
    id: string,
    patch: { verified_amount: number; due_amount: number; payment_status: OrderPaymentStatus }
  ): Promise<PaymentOrder | null> {
    const { data, error } = await this.db
      .from('payment_orders')
      .update(patch)
      .eq('id', id)
      .select('*')
      .maybeSingle();
    if (error) throw error;
    return data;
  }

  async getSubmissionById(id: string): Promise<PaymentSubmission | null> {
    const { data, error } = await this.db
      .from('payment_submissions')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (error) throw error;
    return data;
  }

  async getSubmissionBySubmissionId(submissionId: string): Promise<PaymentSubmission | null> {
    const { data, error } = await this.db
      .from('payment_submissions')
      .select('*')
      .eq('submission_id', submissionId)
      .maybeSingle();
    if (error) throw error;
    return data;
  }

  async listSubmissions(
    filter: SubmissionQueryFilter = {}
  ): Promise<PaginatedResult<PaymentSubmission>> {
    const page = filter.page ?? 1;
    const limit = filter.limit ?? 25;
    const fromIdx = (page - 1) * limit;
    const toIdx = fromIdx + limit - 1;

    let query = this.db
      .from('payment_submissions')
      .select('*', { count: 'exact' })
      .order('submitted_at', { ascending: false })
      .range(fromIdx, toIdx);

    if (filter.projectId) query = query.eq('project_id', filter.projectId);
    if (filter.provider) query = query.eq('provider', filter.provider);
    if (filter.statuses && filter.statuses.length > 0) {
      query = query.in('verification_status', filter.statuses);
    } else if (filter.status) {
      query = query.eq('verification_status', filter.status);
    }
    if (filter.from) query = query.gte('submitted_at', filter.from);
    if (filter.to) query = query.lte('submitted_at', filter.to);
    if (filter.q) {
      const escaped = filter.q.replace(/[%_]/g, '');
      query = query.or(
        `name.ilike.%${escaped}%,email.ilike.%${escaped}%,sender_number.ilike.%${escaped}%,submitted_trx_id.ilike.%${escaped}%,submission_id.ilike.%${escaped}%`
      );
    }

    const { data, count, error } = await query;
    if (error) throw error;
    return { items: data ?? [], total: count ?? 0, page, limit };
  }

  async findSubmissionsByProviderAndTrx(
    provider: PaymentProvider,
    trxId: string
  ): Promise<PaymentSubmission[]> {
    const { data, error } = await this.db
      .from('payment_submissions')
      .select('*')
      .eq('provider', provider)
      .eq('submitted_trx_id', trxId);
    if (error) throw error;
    return data ?? [];
  }

  async listSubmissionsByOrderId(orderId: string): Promise<PaymentSubmission[]> {
    const { data, error } = await this.db
      .from('payment_submissions')
      .select('*')
      .eq('order_id', orderId);
    if (error) throw error;
    return data ?? [];
  }

  async upsertSubmission(
    input: Omit<PaymentSubmission, 'id' | 'created_at' | 'updated_at'>
  ): Promise<{ record: PaymentSubmission; created: boolean }> {
    const existing = await this.getSubmissionBySubmissionId(input.submission_id);
    if (existing) return { record: existing, created: false };

    const { data, error } = await this.db
      .from('payment_submissions')
      .insert(input)
      .select('*')
      .single();

    if (error) {
      if (error.code === '23505') {
        const retryExisting = await this.getSubmissionBySubmissionId(input.submission_id);
        if (retryExisting) return { record: retryExisting, created: false };
      }
      throw error;
    }
    return { record: data, created: true };
  }

  async updateSubmissionStatus(
    id: string,
    status: VerificationStatus
  ): Promise<PaymentSubmission | null> {
    const { data, error } = await this.db
      .from('payment_submissions')
      .update({ verification_status: status })
      .eq('id', id)
      .select('*')
      .maybeSingle();
    if (error) throw error;
    return data;
  }

  async updateSubmissionSyncStatus(
    id: string,
    syncStatus: SyncStatus
  ): Promise<PaymentSubmission | null> {
    const { data, error } = await this.db
      .from('payment_submissions')
      .update({ synchronization_status: syncStatus })
      .eq('id', id)
      .select('*')
      .maybeSingle();
    if (error) throw error;
    return data;
  }

  async getIncomingById(id: string): Promise<IncomingTransaction | null> {
    const { data, error } = await this.db
      .from('incoming_transactions')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (error) throw error;
    return data;
  }

  async getIncomingByEventId(eventId: string): Promise<IncomingTransaction | null> {
    const { data, error } = await this.db
      .from('incoming_transactions')
      .select('*')
      .eq('event_id', eventId)
      .maybeSingle();
    if (error) throw error;
    return data;
  }

  async findIncomingByProviderAndTrx(
    provider: PaymentProvider,
    trxId: string
  ): Promise<IncomingTransaction[]> {
    const { data, error } = await this.db
      .from('incoming_transactions')
      .select('*')
      .eq('provider', provider)
      .eq('trx_id', trxId);
    if (error) throw error;
    return data ?? [];
  }

  async listIncomingTransactions(
    filter: IncomingQueryFilter = {}
  ): Promise<PaginatedResult<IncomingTransaction>> {
    const page = filter.page ?? 1;
    const limit = filter.limit ?? 25;
    const fromIdx = (page - 1) * limit;
    const toIdx = fromIdx + limit - 1;

    let query = this.db
      .from('incoming_transactions')
      .select('*', { count: 'exact' })
      .order('received_at', { ascending: false })
      .range(fromIdx, toIdx);

    if (filter.provider) query = query.eq('provider', filter.provider);
    if (filter.matchStatus) query = query.eq('match_status', filter.matchStatus);
    if (filter.receivingAccountId) {
      query = query.eq('receiving_account_id', filter.receivingAccountId);
    }
    if (filter.from) query = query.gte('received_at', filter.from);
    if (filter.to) query = query.lte('received_at', filter.to);
    if (filter.q) {
      const escaped = filter.q.replace(/[%_]/g, '');
      query = query.or(
        `trx_id.ilike.%${escaped}%,sender_number.ilike.%${escaped}%,event_id.ilike.%${escaped}%`
      );
    }

    const { data, count, error } = await query;
    if (error) throw error;
    return { items: data ?? [], total: count ?? 0, page, limit };
  }

  async insertIncomingTransaction(
    input: Omit<IncomingTransaction, 'id' | 'created_at'>
  ): Promise<{ record: IncomingTransaction; created: boolean }> {
    const byEvent = await this.getIncomingByEventId(input.event_id);
    if (byEvent) return { record: byEvent, created: false };

    const { data, error } = await this.db
      .from('incoming_transactions')
      .insert(input)
      .select('*')
      .single();

    if (error) {
      if (error.code === '23505') {
        const retryEvent = await this.getIncomingByEventId(input.event_id);
        if (retryEvent) return { record: retryEvent, created: false };
        if (input.trx_id) {
          const sameTrx = await this.findIncomingByProviderAndTrx(input.provider, input.trx_id);
          const match = sameTrx.find(
            (t) => (t.receiving_account_id ?? null) === (input.receiving_account_id ?? null)
          );
          if (match) return { record: match, created: false };
        }
      }
      throw error;
    }
    return { record: data, created: true };
  }

  async updateIncomingMatchStatus(
    id: string,
    status: VerificationStatus
  ): Promise<IncomingTransaction | null> {
    const { data, error } = await this.db
      .from('incoming_transactions')
      .update({ match_status: status })
      .eq('id', id)
      .select('*')
      .maybeSingle();
    if (error) throw error;
    return data;
  }

  async getVerificationRecordById(id: string): Promise<VerificationRecord | null> {
    const { data, error } = await this.db
      .from('verification_records')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (error) throw error;
    return data;
  }

  async listVerificationRecords(filter?: {
    submissionId?: string;
    incomingTransactionId?: string;
    status?: VerificationStatus;
    page?: number;
    limit?: number;
  }): Promise<PaginatedResult<VerificationRecord>> {
    const page = filter?.page ?? 1;
    const limit = filter?.limit ?? 25;
    const fromIdx = (page - 1) * limit;
    const toIdx = fromIdx + limit - 1;

    let query = this.db
      .from('verification_records')
      .select('*', { count: 'exact' })
      .order('created_at', { ascending: false })
      .range(fromIdx, toIdx);

    if (filter?.submissionId) query = query.eq('submission_id', filter.submissionId);
    if (filter?.incomingTransactionId) {
      query = query.eq('incoming_transaction_id', filter.incomingTransactionId);
    }
    if (filter?.status) query = query.eq('match_status', filter.status);

    const { data, count, error } = await query;
    if (error) throw error;
    return { items: data ?? [], total: count ?? 0, page, limit };
  }

  async getLatestVerificationBySubmission(
    submissionUuid: string
  ): Promise<VerificationRecord | null> {
    const { data, error } = await this.db
      .from('verification_records')
      .select('*')
      .eq('submission_id', submissionUuid)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    return data;
  }

  async findVerifiedRecordByIncomingId(incomingUuid: string): Promise<VerificationRecord | null> {
    const { data, error } = await this.db
      .from('verification_records')
      .select('*')
      .eq('incoming_transaction_id', incomingUuid)
      .eq('match_status', 'VERIFIED')
      .maybeSingle();
    if (error) throw error;
    return data;
  }

  async createVerificationRecord(
    input: Omit<VerificationRecord, 'id' | 'created_at'>
  ): Promise<VerificationRecord> {
    const { data, error } = await this.db
      .from('verification_records')
      .insert(input)
      .select('*')
      .single();
    if (error) throw error;
    return data;
  }

  async updateVerificationRecord(
    id: string,
    patch: Partial<Omit<VerificationRecord, 'id' | 'submission_id' | 'created_at'>>
  ): Promise<VerificationRecord | null> {
    const { data, error } = await this.db
      .from('verification_records')
      .update(patch)
      .eq('id', id)
      .select('*')
      .maybeSingle();
    if (error) throw error;
    return data;
  }

  async appendAuditLog(input: Omit<AuditLog, 'id' | 'created_at'>): Promise<AuditLog> {
    const { data, error } = await this.db.from('audit_logs').insert(input).select('*').single();
    if (error) throw error;
    return data;
  }

  async listAuditLogs(entityType?: string, entityId?: string): Promise<AuditLog[]> {
    let query = this.db.from('audit_logs').select('*').order('created_at', { ascending: false });
    if (entityType) query = query.eq('entity_type', entityType);
    if (entityId) query = query.eq('entity_id', entityId);
    const { data, error } = await query.limit(200);
    if (error) throw error;
    return data ?? [];
  }

  async createSyncJob(input: Omit<SyncJob, 'id' | 'created_at' | 'updated_at'>): Promise<SyncJob> {
    const { data, error } = await this.db.from('sync_jobs').insert(input).select('*').single();
    if (error) throw error;
    return data;
  }

  async getSyncJobById(id: string): Promise<SyncJob | null> {
    const { data, error } = await this.db.from('sync_jobs').select('*').eq('id', id).maybeSingle();
    if (error) throw error;
    return data;
  }

  async listSyncJobs(status?: SyncStatus): Promise<SyncJob[]> {
    let query = this.db.from('sync_jobs').select('*').order('created_at', { ascending: false });
    if (status) query = query.eq('sync_status', status);
    const { data, error } = await query.limit(200);
    if (error) throw error;
    return data ?? [];
  }

  async updateSyncJob(
    id: string,
    patch: Partial<Pick<SyncJob, 'sync_status' | 'retry_count' | 'last_error' | 'next_retry_at'>>
  ): Promise<SyncJob | null> {
    const { data, error } = await this.db
      .from('sync_jobs')
      .update(patch)
      .eq('id', id)
      .select('*')
      .maybeSingle();
    if (error) throw error;
    return data;
  }

  async listSubmissionStatuses(projectId?: string): Promise<VerificationStatus[]> {
    let query = this.db.from('payment_submissions').select('verification_status');
    if (projectId) query = query.eq('project_id', projectId);
    const { data, error } = await query;
    if (error) throw error;
    return (data ?? []).map((r) => r.verification_status as VerificationStatus);
  }

  async getStandaloneVerifiedMinor(projectId?: string): Promise<number> {
    let query = this.db
      .from('payment_submissions')
      .select('id, submitted_amount')
      .eq('verification_status', 'VERIFIED')
      .is('order_id', null);
    if (projectId) query = query.eq('project_id', projectId);

    const { data: subs, error: subErr } = await query;
    if (subErr) throw subErr;
    if (!subs || subs.length === 0) return 0;

    const subIds = subs.map((s) => s.id as string);
    const { data: verifs, error: verifErr } = await this.db
      .from('verification_records')
      .select('submission_id, verified_amount, created_at')
      .in('submission_id', subIds)
      .eq('match_status', 'VERIFIED')
      .order('created_at', { ascending: false });
    if (verifErr) throw verifErr;

    const latestVerifiedBySub = new Map<string, number>();
    for (const v of verifs ?? []) {
      const sid = v.submission_id as string;
      if (!latestVerifiedBySub.has(sid)) {
        latestVerifiedBySub.set(sid, Number(v.verified_amount ?? 0));
      }
    }

    return subs.reduce(
      (sum, s) =>
        sum + (latestVerifiedBySub.get(s.id as string) ?? Number(s.submitted_amount ?? 0)),
      0
    );
  }

  async listIncomingStatuses(): Promise<VerificationStatus[]> {
    const { data, error } = await this.db.from('incoming_transactions').select('match_status');
    if (error) throw error;
    return (data ?? []).map((r) => r.match_status as VerificationStatus);
  }

  async listSyncStatuses(): Promise<SyncStatus[]> {
    const { data, error } = await this.db.from('sync_jobs').select('sync_status');
    if (error) throw error;
    return (data ?? []).map((r) => r.sync_status as SyncStatus);
  }

  async resetLedgerData(): Promise<{
    submissionsDeleted: number;
    incomingDeleted: number;
    ordersDeleted: number;
  }> {
    const [
      { count: subCount },
      { count: incCount },
      { count: ordCount },
    ] = await Promise.all([
      this.db.from('payment_submissions').select('id', { count: 'exact', head: true }),
      this.db.from('incoming_transactions').select('id', { count: 'exact', head: true }),
      this.db.from('payment_orders').select('id', { count: 'exact', head: true }),
    ]);

    const notNullFilter = '00000000-0000-0000-0000-000000000000';
    const { error: e1 } = await this.db
      .from('verification_records')
      .delete()
      .neq('id', notNullFilter);
    if (e1) throw e1;

    const { error: e2 } = await this.db.from('sync_jobs').delete().neq('id', notNullFilter);
    if (e2) throw e2;

    const { error: e3 } = await this.db
      .from('payment_submissions')
      .delete()
      .neq('id', notNullFilter);
    if (e3) throw e3;

    const { error: e4 } = await this.db
      .from('incoming_transactions')
      .delete()
      .neq('id', notNullFilter);
    if (e4) throw e4;

    const { error: e5 } = await this.db.from('payment_orders').delete().neq('id', notNullFilter);
    if (e5) throw e5;

    return {
      submissionsDeleted: subCount ?? 0,
      incomingDeleted: incCount ?? 0,
      ordersDeleted: ordCount ?? 0,
    };
  }
}
