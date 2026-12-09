import type {
  AdminRole,
  IncomingSourceType,
  OrderPaymentStatus,
  PaymentProvider,
  SyncStatus,
  VerificationStatus,
} from './enums';

/** Represents an independent payment collection project (e.g. event, tuition, merch). */
export interface Project {
  id: string;
  project_name: string;
  project_code: string;
  description: string | null;
  fixed_amount?: number | null; // Optional fixed amount per unit in minor units (e.g. poisha)
  payment_instructions?: string | null; // Optional Send Money number / payment instructions
  strict_receiver_match?: boolean; // When true, incoming tx must land on a project-linked receiving account
  google_sheet_id?: string | null; // Optional default spreadsheet ID for public /pay submissions
  google_sheet_tab?: string | null; // Optional default sheet tab name
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

/** Represents a masked receiving account configuration (never stores PINs/passwords). */
export interface ReceivingAccount {
  id: string;
  provider: PaymentProvider;
  account_alias: string;
  account_identifier_masked: string;
  currency: string;
  project_id: string | null;
  is_active: boolean;
  created_at: string;
}

/** Represents an authorized Android notification receiver device. */
export interface ReceivingDevice {
  id: string;
  device_id: string;
  device_name: string;
  receiving_account_id: string | null;
  is_active: boolean;
  last_seen_at: string | null;
  created_at: string;
}

/** Represents an order/invoice whose payment total can aggregate multiple verified payments. */
export interface PaymentOrder {
  id: string;
  order_reference: string;
  project_id: string;
  customer_name: string;
  customer_email: string | null;
  customer_phone: string | null;
  customer_identifier: string | null;
  total_amount: number; // Integer minor units (e.g. poisha)
  verified_amount: number; // Integer minor units
  due_amount: number; // Integer minor units
  payment_status: OrderPaymentStatus;
  created_at: string;
  updated_at: string;
}

/** Immutable user payment claim originating from Google Forms / Google Sheets. */
export interface PaymentSubmission {
  id: string;
  submission_id: string;
  order_id: string | null;
  project_id: string;
  name: string;
  email: string | null;
  customer_phone: string | null;
  customer_identifier: string | null;
  sender_number: string | null;
  provider: PaymentProvider;
  submitted_trx_id: string;
  submitted_amount: number; // Integer minor units
  quantity?: number; // Integer item quantity (defaults to 1)
  unit_amount?: number | null; // Snapshot of project fixed unit amount in minor units when applicable
  claimed_receiver_account: string | null;
  purpose: string | null;
  screenshot_url: string | null;
  form_response_raw: Record<string, unknown>;
  google_sheet_id: string | null;
  google_sheet_tab: string | null;
  google_sheet_row_reference: string | null;
  verification_status: VerificationStatus;
  synchronization_status: SyncStatus;
  submitted_at: string;
  created_at: string;
  updated_at: string;
}

/** Incoming payment event captured by Android NotificationListenerService or statement import. */
export interface IncomingTransaction {
  id: string;
  event_id: string;
  provider: PaymentProvider;
  trx_id: string | null;
  sender_number: string | null;
  received_amount: number | null; // Integer minor units (nullable if notification incomplete)
  currency: string;
  receiving_account_id: string | null;
  transaction_timestamp: string | null;
  source_type: IncomingSourceType;
  parser_version: string | null;
  parsing_confidence: number | null;
  match_status: VerificationStatus;
  raw_notification_redacted: string | null;
  received_at: string;
  created_at: string;
}

/** Audit-grade evaluation record linking a submission and an incoming transaction. */
export interface VerificationRecord {
  id: string;
  submission_id: string;
  incoming_transaction_id: string | null;
  match_status: VerificationStatus;
  trx_match: boolean;
  sender_match: boolean;
  amount_match: boolean;
  provider_match: boolean;
  receiver_match: boolean;
  verification_method: string;
  verification_reason: string;
  verified_amount: number; // Integer minor units
  verified_at: string | null;
  created_at: string;
}

/** Immutable audit trail for every status transition or manual admin action. */
export interface AuditLog {
  id: string;
  entity_type: string;
  entity_id: string;
  previous_status: string | null;
  new_status: string;
  action: string;
  actor_type: 'SYSTEM' | 'ADMIN' | 'ANDROID_DEVICE' | 'APPS_SCRIPT';
  actor_id: string;
  reason: string | null;
  created_at: string;
}

/** Background / retryable synchronization job tracking Google Sheets writebacks. */
export interface SyncJob {
  id: string;
  source_type: string;
  source_id: string;
  destination: string;
  operation: string;
  sync_status: SyncStatus;
  retry_count: number;
  last_error: string | null;
  next_retry_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AdminUserProfile {
  user_id: string;
  email: string;
  role: AdminRole;
  full_name: string | null;
  is_active: boolean;
  created_at: string;
}

export interface ApiMeta {
  requestId: string;
  timestamp: string;
}

export interface ApiResponse<T> {
  success: boolean;
  data: T | null;
  error: {
    code: string;
    message: string;
    details?: unknown;
  } | null;
  meta: ApiMeta;
}
