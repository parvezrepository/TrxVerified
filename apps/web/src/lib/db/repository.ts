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

export interface SubmissionQueryFilter {
  q?: string;
  provider?: PaymentProvider;
  projectId?: string;
  status?: VerificationStatus;
  statuses?: VerificationStatus[];
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
}

export interface IncomingQueryFilter {
  q?: string;
  provider?: PaymentProvider;
  matchStatus?: VerificationStatus;
  receivingAccountId?: string;
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
}

export interface ReceivingDeviceWithHash extends ReceivingDevice {
  token_hash: string;
}

/**
 * Authoritative persistence interface implemented by SupabaseRepository (production)
 * and InMemoryRepository (deterministic unit/integration tests).
 */
export interface DataRepository {
  // Projects
  getProjectByCode(code: string): Promise<Project | null>;
  getProjectById(id: string): Promise<Project | null>;
  listProjects(): Promise<Project[]>;
  createProject(input: Omit<Project, 'id' | 'created_at' | 'updated_at'>): Promise<Project>;
  updateProject(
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
  ): Promise<Project | null>;
  deleteProject(id: string): Promise<'DELETED' | 'NOT_FOUND' | 'HAS_RECORDS'>;

  // Receiving Accounts
  listReceivingAccounts(projectId?: string): Promise<ReceivingAccount[]>;
  findReceivingAccountById(id: string): Promise<ReceivingAccount | null>;
  findReceivingAccountByAlias(provider: PaymentProvider, alias: string): Promise<ReceivingAccount | null>;
  createReceivingAccount(input: Omit<ReceivingAccount, 'id' | 'created_at'>): Promise<ReceivingAccount>;
  updateReceivingAccount(
    id: string,
    patch: Partial<Pick<ReceivingAccount, 'project_id' | 'is_active'>>
  ): Promise<ReceivingAccount | null>;
  deleteReceivingAccount(id: string): Promise<boolean>;

  // Receiving Devices
  findDeviceByDeviceId(deviceId: string): Promise<ReceivingDeviceWithHash | null>;
  listDevices(): Promise<ReceivingDevice[]>;
  createDevice(input: Omit<ReceivingDeviceWithHash, 'id' | 'created_at' | 'last_seen_at'>): Promise<ReceivingDevice>;
  updateDeviceStatus(id: string, isActive: boolean): Promise<ReceivingDevice | null>;
  rotateDeviceToken(id: string, tokenHash: string): Promise<ReceivingDevice | null>;
  deleteDevice(id: string): Promise<boolean>;
  touchDeviceLastSeen(deviceId: string, seenAt: string): Promise<void>;

  // Orders
  getOrderById(id: string): Promise<PaymentOrder | null>;
  getOrderByReference(ref: string): Promise<PaymentOrder | null>;
  listOrders(projectId?: string): Promise<PaymentOrder[]>;
  createOrder(input: Omit<PaymentOrder, 'id' | 'created_at' | 'updated_at'>): Promise<PaymentOrder>;
  updateOrder(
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
  ): Promise<PaymentOrder | null>;
  deleteOrder(id: string): Promise<'DELETED' | 'NOT_FOUND' | 'HAS_SUBMISSIONS'>;
  updateOrderTotals(
    id: string,
    patch: { verified_amount: number; due_amount: number; payment_status: OrderPaymentStatus }
  ): Promise<PaymentOrder | null>;

  // Submissions
  getSubmissionById(id: string): Promise<PaymentSubmission | null>;
  getSubmissionBySubmissionId(submissionId: string): Promise<PaymentSubmission | null>;
  listSubmissions(filter?: SubmissionQueryFilter): Promise<PaginatedResult<PaymentSubmission>>;
  listSubmissionsByOrderId(orderId: string): Promise<PaymentSubmission[]>;
  findSubmissionsByProviderAndTrx(provider: PaymentProvider, trxId: string): Promise<PaymentSubmission[]>;
  upsertSubmission(
    input: Omit<PaymentSubmission, 'id' | 'created_at' | 'updated_at'>
  ): Promise<{ record: PaymentSubmission; created: boolean }>;
  updateSubmissionStatus(id: string, status: VerificationStatus): Promise<PaymentSubmission | null>;
  updateSubmissionSyncStatus(id: string, syncStatus: SyncStatus): Promise<PaymentSubmission | null>;

  // Incoming Transactions
  getIncomingById(id: string): Promise<IncomingTransaction | null>;
  getIncomingByEventId(eventId: string): Promise<IncomingTransaction | null>;
  findIncomingByProviderAndTrx(provider: PaymentProvider, trxId: string): Promise<IncomingTransaction[]>;
  listIncomingTransactions(filter?: IncomingQueryFilter): Promise<PaginatedResult<IncomingTransaction>>;
  insertIncomingTransaction(
    input: Omit<IncomingTransaction, 'id' | 'created_at'>
  ): Promise<{ record: IncomingTransaction; created: boolean }>;
  updateIncomingMatchStatus(id: string, status: VerificationStatus): Promise<IncomingTransaction | null>;

  // Verification Records
  getVerificationRecordById(id: string): Promise<VerificationRecord | null>;
  listVerificationRecords(filter?: {
    submissionId?: string;
    incomingTransactionId?: string;
    status?: VerificationStatus;
    page?: number;
    limit?: number;
  }): Promise<PaginatedResult<VerificationRecord>>;
  getLatestVerificationBySubmission(submissionUuid: string): Promise<VerificationRecord | null>;
  findVerifiedRecordByIncomingId(incomingUuid: string): Promise<VerificationRecord | null>;
  createVerificationRecord(input: Omit<VerificationRecord, 'id' | 'created_at'>): Promise<VerificationRecord>;
  updateVerificationRecord(
    id: string,
    patch: Partial<Omit<VerificationRecord, 'id' | 'submission_id' | 'created_at'>>
  ): Promise<VerificationRecord | null>;

  // Audit Logs
  appendAuditLog(input: Omit<AuditLog, 'id' | 'created_at'>): Promise<AuditLog>;
  listAuditLogs(entityType?: string, entityId?: string): Promise<AuditLog[]>;

  // Sync Jobs
  createSyncJob(input: Omit<SyncJob, 'id' | 'created_at' | 'updated_at'>): Promise<SyncJob>;
  getSyncJobById(id: string): Promise<SyncJob | null>;
  listSyncJobs(status?: SyncStatus): Promise<SyncJob[]>;
  updateSyncJob(
    id: string,
    patch: Partial<Pick<SyncJob, 'sync_status' | 'retry_count' | 'last_error' | 'next_retry_at'>>
  ): Promise<SyncJob | null>;

  // Lightweight aggregate status projections (optional fast-path for dashboard summary)
  listSubmissionStatuses?(projectId?: string): Promise<VerificationStatus[]>;
  getStandaloneVerifiedMinor?(projectId?: string): Promise<number>;
  listIncomingStatuses?(): Promise<VerificationStatus[]>;
  listSyncStatuses?(): Promise<SyncStatus[]>;

  // Admin maintenance: clears transactional ledger data while preserving projects, accounts, devices, and audit logs
  resetLedgerData(): Promise<{
    submissionsDeleted: number;
    incomingDeleted: number;
    ordersDeleted: number;
  }>;
}
