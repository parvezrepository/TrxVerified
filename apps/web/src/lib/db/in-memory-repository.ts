import crypto from 'node:crypto';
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
 * Deterministic in-memory repository enforcing the exact same unique constraints
 * as PostgreSQL migrations (0001-0003) for fast unit and integration tests.
 */
export class InMemoryRepository implements DataRepository {
  public projects = new Map<string, Project>();
  public receivingAccounts = new Map<string, ReceivingAccount>();
  public receivingDevices = new Map<string, ReceivingDeviceWithHash>();
  public orders = new Map<string, PaymentOrder>();
  public submissions = new Map<string, PaymentSubmission>();
  public incomingTransactions = new Map<string, IncomingTransaction>();
  public verificationRecords = new Map<string, VerificationRecord>();
  public auditLogs: AuditLog[] = [];
  public syncJobs = new Map<string, SyncJob>();

  private now(): string {
    return new Date().toISOString();
  }

  async getProjectByCode(code: string): Promise<Project | null> {
    const normalized = code.trim().toUpperCase();
    for (const p of this.projects.values()) {
      if (p.project_code.toUpperCase() === normalized) return p;
    }
    return null;
  }

  async getProjectById(id: string): Promise<Project | null> {
    return this.projects.get(id) ?? null;
  }

  async listProjects(): Promise<Project[]> {
    return [...this.projects.values()]
      .reverse()
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  async createProject(input: Omit<Project, 'id' | 'created_at' | 'updated_at'>): Promise<Project> {
    if (await this.getProjectByCode(input.project_code)) {
      throw new Error(`Duplicate project_code: ${input.project_code}`);
    }
    const ts = this.now();
    const record: Project = {
      ...input,
      fixed_amount: input.fixed_amount ?? null,
      payment_instructions: input.payment_instructions ?? null,
      strict_receiver_match: input.strict_receiver_match ?? false,
      google_sheet_id: input.google_sheet_id ?? null,
      google_sheet_tab: input.google_sheet_tab ?? null,
      id: crypto.randomUUID(),
      created_at: ts,
      updated_at: ts,
    };
    this.projects.set(record.id, record);
    return record;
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
    const existing = this.projects.get(id);
    if (!existing) return null;
    const updated: Project = { ...existing, ...patch, updated_at: this.now() };
    this.projects.set(id, updated);
    return updated;
  }

  async deleteProject(id: string): Promise<'DELETED' | 'NOT_FOUND' | 'HAS_RECORDS'> {
    if (!this.projects.has(id)) return 'NOT_FOUND';
    const hasOrders = [...this.orders.values()].some((o) => o.project_id === id);
    const hasSubmissions = [...this.submissions.values()].some((s) => s.project_id === id);
    if (hasOrders || hasSubmissions) return 'HAS_RECORDS';
    for (const [accId, acc] of this.receivingAccounts.entries()) {
      if (acc.project_id === id) {
        this.receivingAccounts.set(accId, { ...acc, project_id: null });
      }
    }
    this.projects.delete(id);
    return 'DELETED';
  }

  async listReceivingAccounts(projectId?: string): Promise<ReceivingAccount[]> {
    const all = [...this.receivingAccounts.values()];
    return projectId ? all.filter((a) => a.project_id === projectId || a.project_id === null) : all;
  }

  async findReceivingAccountById(id: string): Promise<ReceivingAccount | null> {
    return this.receivingAccounts.get(id) ?? null;
  }

  async findReceivingAccountByAlias(
    provider: PaymentProvider,
    alias: string
  ): Promise<ReceivingAccount | null> {
    const target = alias.trim().toLowerCase();
    for (const acc of this.receivingAccounts.values()) {
      if (acc.provider === provider && acc.account_alias.trim().toLowerCase() === target) {
        return acc;
      }
    }
    return null;
  }

  async createReceivingAccount(
    input: Omit<ReceivingAccount, 'id' | 'created_at'>
  ): Promise<ReceivingAccount> {
    const record: ReceivingAccount = { ...input, id: crypto.randomUUID(), created_at: this.now() };
    this.receivingAccounts.set(record.id, record);
    return record;
  }

  async updateReceivingAccount(
    id: string,
    patch: Partial<Pick<ReceivingAccount, 'project_id' | 'is_active'>>
  ): Promise<ReceivingAccount | null> {
    const existing = this.receivingAccounts.get(id);
    if (!existing) return null;
    const updated: ReceivingAccount = { ...existing, ...patch };
    this.receivingAccounts.set(id, updated);
    return updated;
  }

  async deleteReceivingAccount(id: string): Promise<boolean> {
    if (!this.receivingAccounts.has(id)) return false;
    for (const [devId, dev] of this.receivingDevices.entries()) {
      if (dev.receiving_account_id === id) {
        this.receivingDevices.set(devId, { ...dev, receiving_account_id: null });
      }
    }
    for (const [txId, tx] of this.incomingTransactions.entries()) {
      if (tx.receiving_account_id === id) {
        this.incomingTransactions.set(txId, { ...tx, receiving_account_id: null });
      }
    }
    this.receivingAccounts.delete(id);
    return true;
  }

  async findDeviceByDeviceId(deviceId: string): Promise<ReceivingDeviceWithHash | null> {
    for (const d of this.receivingDevices.values()) {
      if (d.device_id === deviceId) return d;
    }
    return null;
  }

  async listDevices(): Promise<ReceivingDevice[]> {
    return [...this.receivingDevices.values()].map(({ token_hash: _hash, ...rest }) => rest);
  }

  async createDevice(
    input: Omit<ReceivingDeviceWithHash, 'id' | 'created_at' | 'last_seen_at'>
  ): Promise<ReceivingDevice> {
    if (await this.findDeviceByDeviceId(input.device_id)) {
      throw new Error(`Duplicate device_id: ${input.device_id}`);
    }
    const full: ReceivingDeviceWithHash = {
      ...input,
      id: crypto.randomUUID(),
      last_seen_at: null,
      created_at: this.now(),
    };
    this.receivingDevices.set(full.id, full);
    const { token_hash: _hash, ...pub } = full;
    return pub;
  }

  async updateDeviceStatus(id: string, isActive: boolean): Promise<ReceivingDevice | null> {
    const existing = this.receivingDevices.get(id);
    if (!existing) return null;
    const updated = { ...existing, is_active: isActive };
    this.receivingDevices.set(id, updated);
    const { token_hash: _hash, ...pub } = updated;
    return pub;
  }

  async rotateDeviceToken(id: string, tokenHash: string): Promise<ReceivingDevice | null> {
    const existing = this.receivingDevices.get(id);
    if (!existing) return null;
    const updated = { ...existing, token_hash: tokenHash };
    this.receivingDevices.set(id, updated);
    const { token_hash: _hash, ...pub } = updated;
    return pub;
  }

  async deleteDevice(id: string): Promise<boolean> {
    return this.receivingDevices.delete(id);
  }

  async touchDeviceLastSeen(deviceId: string, seenAt: string): Promise<void> {
    const existing = await this.findDeviceByDeviceId(deviceId);
    if (existing) {
      this.receivingDevices.set(existing.id, { ...existing, last_seen_at: seenAt });
    }
  }

  async getOrderById(id: string): Promise<PaymentOrder | null> {
    return this.orders.get(id) ?? null;
  }

  async getOrderByReference(ref: string): Promise<PaymentOrder | null> {
    for (const o of this.orders.values()) {
      if (o.order_reference === ref) return o;
    }
    return null;
  }

  async listOrders(projectId?: string): Promise<PaymentOrder[]> {
    const all = [...this.orders.values()];
    return projectId ? all.filter((o) => o.project_id === projectId) : all;
  }

  async createOrder(input: Omit<PaymentOrder, 'id' | 'created_at' | 'updated_at'>): Promise<PaymentOrder> {
    if (await this.getOrderByReference(input.order_reference)) {
      throw new Error(`Duplicate order_reference: ${input.order_reference}`);
    }
    const ts = this.now();
    const record: PaymentOrder = { ...input, id: crypto.randomUUID(), created_at: ts, updated_at: ts };
    this.orders.set(record.id, record);
    return record;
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
    const existing = this.orders.get(id);
    if (!existing) return null;
    const updated: PaymentOrder = { ...existing, ...patch, updated_at: this.now() };
    this.orders.set(id, updated);
    return updated;
  }

  async deleteOrder(id: string): Promise<'DELETED' | 'NOT_FOUND' | 'HAS_SUBMISSIONS'> {
    if (!this.orders.has(id)) return 'NOT_FOUND';
    const hasSubs = [...this.submissions.values()].some((s) => s.order_id === id);
    if (hasSubs) return 'HAS_SUBMISSIONS';
    this.orders.delete(id);
    return 'DELETED';
  }

  async updateOrderTotals(
    id: string,
    patch: { verified_amount: number; due_amount: number; payment_status: OrderPaymentStatus }
  ): Promise<PaymentOrder | null> {
    const existing = this.orders.get(id);
    if (!existing) return null;
    const updated: PaymentOrder = { ...existing, ...patch, updated_at: this.now() };
    this.orders.set(id, updated);
    return updated;
  }

  async getSubmissionById(id: string): Promise<PaymentSubmission | null> {
    return this.submissions.get(id) ?? null;
  }

  async getSubmissionBySubmissionId(submissionId: string): Promise<PaymentSubmission | null> {
    for (const s of this.submissions.values()) {
      if (s.submission_id === submissionId) return s;
    }
    return null;
  }

  async listSubmissions(filter: SubmissionQueryFilter = {}): Promise<PaginatedResult<PaymentSubmission>> {
    const page = filter.page ?? 1;
    const limit = filter.limit ?? 25;
    let items = [...this.submissions.values()];

    if (filter.projectId) items = items.filter((s) => s.project_id === filter.projectId);
    if (filter.provider) items = items.filter((s) => s.provider === filter.provider);
    if (filter.statuses && filter.statuses.length > 0) {
      const allowed = new Set(filter.statuses);
      items = items.filter((s) => allowed.has(s.verification_status));
    } else if (filter.status) {
      items = items.filter((s) => s.verification_status === filter.status);
    }
    if (filter.from) items = items.filter((s) => s.submitted_at >= filter.from!);
    if (filter.to) items = items.filter((s) => s.submitted_at <= filter.to!);
    if (filter.q) {
      const q = filter.q.trim().toLowerCase();
      items = items.filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          (s.email?.toLowerCase().includes(q) ?? false) ||
          (s.sender_number?.toLowerCase().includes(q) ?? false) ||
          s.submitted_trx_id.toLowerCase().includes(q) ||
          s.submission_id.toLowerCase().includes(q)
      );
    }

    items.reverse().sort((a, b) => b.submitted_at.localeCompare(a.submitted_at));
    const total = items.length;
    const paged = items.slice((page - 1) * limit, page * limit);
    return { items: paged, total, page, limit };
  }

  async findSubmissionsByProviderAndTrx(
    provider: PaymentProvider,
    trxId: string
  ): Promise<PaymentSubmission[]> {
    return [...this.submissions.values()].filter(
      (s) => s.provider === provider && s.submitted_trx_id === trxId
    );
  }

  async listSubmissionsByOrderId(orderId: string): Promise<PaymentSubmission[]> {
    return [...this.submissions.values()].filter((s) => s.order_id === orderId);
  }

  async upsertSubmission(
    input: Omit<PaymentSubmission, 'id' | 'created_at' | 'updated_at'>
  ): Promise<{ record: PaymentSubmission; created: boolean }> {
    const existing = await this.getSubmissionBySubmissionId(input.submission_id);
    if (existing) {
      return { record: existing, created: false };
    }
    const ts = this.now();
    const record: PaymentSubmission = {
      ...input,
      id: crypto.randomUUID(),
      created_at: ts,
      updated_at: ts,
    };
    this.submissions.set(record.id, record);
    return { record, created: true };
  }

  async updateSubmissionStatus(
    id: string,
    status: VerificationStatus
  ): Promise<PaymentSubmission | null> {
    const existing = this.submissions.get(id);
    if (!existing) return null;
    const updated: PaymentSubmission = {
      ...existing,
      verification_status: status,
      updated_at: this.now(),
    };
    this.submissions.set(id, updated);
    return updated;
  }

  async updateSubmissionSyncStatus(
    id: string,
    syncStatus: SyncStatus
  ): Promise<PaymentSubmission | null> {
    const existing = this.submissions.get(id);
    if (!existing) return null;
    const updated: PaymentSubmission = {
      ...existing,
      synchronization_status: syncStatus,
      updated_at: this.now(),
    };
    this.submissions.set(id, updated);
    return updated;
  }

  async getIncomingById(id: string): Promise<IncomingTransaction | null> {
    return this.incomingTransactions.get(id) ?? null;
  }

  async getIncomingByEventId(eventId: string): Promise<IncomingTransaction | null> {
    for (const tx of this.incomingTransactions.values()) {
      if (tx.event_id === eventId) return tx;
    }
    return null;
  }

  async findIncomingByProviderAndTrx(
    provider: PaymentProvider,
    trxId: string
  ): Promise<IncomingTransaction[]> {
    return [...this.incomingTransactions.values()].filter(
      (tx) => tx.provider === provider && tx.trx_id === trxId
    );
  }

  async listIncomingTransactions(
    filter: IncomingQueryFilter = {}
  ): Promise<PaginatedResult<IncomingTransaction>> {
    const page = filter.page ?? 1;
    const limit = filter.limit ?? 25;
    let items = [...this.incomingTransactions.values()];

    if (filter.provider) items = items.filter((t) => t.provider === filter.provider);
    if (filter.matchStatus) items = items.filter((t) => t.match_status === filter.matchStatus);
    if (filter.receivingAccountId) {
      items = items.filter((t) => t.receiving_account_id === filter.receivingAccountId);
    }
    if (filter.from) items = items.filter((t) => t.received_at >= filter.from!);
    if (filter.to) items = items.filter((t) => t.received_at <= filter.to!);
    if (filter.q) {
      const q = filter.q.trim().toLowerCase();
      items = items.filter(
        (t) =>
          (t.trx_id?.toLowerCase().includes(q) ?? false) ||
          (t.sender_number?.toLowerCase().includes(q) ?? false) ||
          t.event_id.toLowerCase().includes(q)
      );
    }

    items.reverse().sort((a, b) => b.received_at.localeCompare(a.received_at));
    const total = items.length;
    return { items: items.slice((page - 1) * limit, page * limit), total, page, limit };
  }

  async insertIncomingTransaction(
    input: Omit<IncomingTransaction, 'id' | 'created_at'>
  ): Promise<{ record: IncomingTransaction; created: boolean }> {
    const byEvent = await this.getIncomingByEventId(input.event_id);
    if (byEvent) return { record: byEvent, created: false };

    // Null-safe uniqueness check matching uq_incoming_provider_account_trx
    if (input.trx_id) {
      const normalizedAccount = input.receiving_account_id ?? '00000000-0000-0000-0000-000000000000';
      for (const tx of this.incomingTransactions.values()) {
        const existingAccount = tx.receiving_account_id ?? '00000000-0000-0000-0000-000000000000';
        if (
          tx.provider === input.provider &&
          existingAccount === normalizedAccount &&
          tx.trx_id === input.trx_id
        ) {
          return { record: tx, created: false };
        }
      }
    }

    const record: IncomingTransaction = {
      ...input,
      id: crypto.randomUUID(),
      created_at: this.now(),
    };
    this.incomingTransactions.set(record.id, record);
    return { record, created: true };
  }

  async updateIncomingMatchStatus(
    id: string,
    status: VerificationStatus
  ): Promise<IncomingTransaction | null> {
    const existing = this.incomingTransactions.get(id);
    if (!existing) return null;
    const updated: IncomingTransaction = { ...existing, match_status: status };
    this.incomingTransactions.set(id, updated);
    return updated;
  }

  async getVerificationRecordById(id: string): Promise<VerificationRecord | null> {
    return this.verificationRecords.get(id) ?? null;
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
    let items = [...this.verificationRecords.values()];
    if (filter?.submissionId) items = items.filter((v) => v.submission_id === filter.submissionId);
    if (filter?.incomingTransactionId) {
      items = items.filter((v) => v.incoming_transaction_id === filter.incomingTransactionId);
    }
    if (filter?.status) items = items.filter((v) => v.match_status === filter.status);
    items.reverse().sort((a, b) => b.created_at.localeCompare(a.created_at));
    return {
      items: items.slice((page - 1) * limit, page * limit),
      total: items.length,
      page,
      limit,
    };
  }

  async getLatestVerificationBySubmission(submissionUuid: string): Promise<VerificationRecord | null> {
    const matches = [...this.verificationRecords.values()]
      .filter((v) => v.submission_id === submissionUuid)
      .reverse()
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    return matches[0] ?? null;
  }

  async findVerifiedRecordByIncomingId(incomingUuid: string): Promise<VerificationRecord | null> {
    for (const v of this.verificationRecords.values()) {
      if (v.incoming_transaction_id === incomingUuid && v.match_status === 'VERIFIED') {
        return v;
      }
    }
    return null;
  }

  async createVerificationRecord(
    input: Omit<VerificationRecord, 'id' | 'created_at'>
  ): Promise<VerificationRecord> {
    if (input.match_status === 'VERIFIED' && input.incoming_transaction_id) {
      const existing = await this.findVerifiedRecordByIncomingId(input.incoming_transaction_id);
      if (existing) {
        throw new Error('Unique constraint violation: incoming transaction already verified');
      }
    }
    const record: VerificationRecord = {
      ...input,
      id: crypto.randomUUID(),
      created_at: this.now(),
    };
    this.verificationRecords.set(record.id, record);
    return record;
  }

  async updateVerificationRecord(
    id: string,
    patch: Partial<Omit<VerificationRecord, 'id' | 'submission_id' | 'created_at'>>
  ): Promise<VerificationRecord | null> {
    const existing = this.verificationRecords.get(id);
    if (!existing) return null;
    const updated: VerificationRecord = { ...existing, ...patch };
    if (updated.match_status === 'VERIFIED' && updated.incoming_transaction_id) {
      const clash = await this.findVerifiedRecordByIncomingId(updated.incoming_transaction_id);
      if (clash && clash.id !== id) {
        throw new Error('Unique constraint violation: incoming transaction already verified');
      }
    }
    this.verificationRecords.set(id, updated);
    return updated;
  }

  async appendAuditLog(input: Omit<AuditLog, 'id' | 'created_at'>): Promise<AuditLog> {
    const record: AuditLog = { ...input, id: crypto.randomUUID(), created_at: this.now() };
    this.auditLogs.push(record);
    return record;
  }

  async listAuditLogs(entityType?: string, entityId?: string): Promise<AuditLog[]> {
    return this.auditLogs
      .filter((a) => (!entityType || a.entity_type === entityType) && (!entityId || a.entity_id === entityId))
      .reverse()
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  async createSyncJob(input: Omit<SyncJob, 'id' | 'created_at' | 'updated_at'>): Promise<SyncJob> {
    const ts = this.now();
    const record: SyncJob = { ...input, id: crypto.randomUUID(), created_at: ts, updated_at: ts };
    this.syncJobs.set(record.id, record);
    return record;
  }

  async getSyncJobById(id: string): Promise<SyncJob | null> {
    return this.syncJobs.get(id) ?? null;
  }

  async listSyncJobs(status?: SyncStatus): Promise<SyncJob[]> {
    const all = [...this.syncJobs.values()];
    const filtered = status ? all.filter((j) => j.sync_status === status) : all;
    return filtered.reverse().sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  async updateSyncJob(
    id: string,
    patch: Partial<Pick<SyncJob, 'sync_status' | 'retry_count' | 'last_error' | 'next_retry_at'>>
  ): Promise<SyncJob | null> {
    const existing = this.syncJobs.get(id);
    if (!existing) return null;
    const updated: SyncJob = { ...existing, ...patch, updated_at: this.now() };
    this.syncJobs.set(id, updated);
    return updated;
  }

  async resetLedgerData(): Promise<{
    submissionsDeleted: number;
    incomingDeleted: number;
    ordersDeleted: number;
  }> {
    const submissionsDeleted = this.submissions.size;
    const incomingDeleted = this.incomingTransactions.size;
    const ordersDeleted = this.orders.size;
    this.verificationRecords.clear();
    this.syncJobs.clear();
    this.submissions.clear();
    this.incomingTransactions.clear();
    this.orders.clear();
    return { submissionsDeleted, incomingDeleted, ordersDeleted };
  }
}
