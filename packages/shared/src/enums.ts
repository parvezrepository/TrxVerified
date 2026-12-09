/**
 * Canonical status enums and domain constants shared across backend,
 * frontend, database types, and integrations.
 */

export const VerificationStatus = {
  PENDING: 'PENDING',
  VERIFIED: 'VERIFIED',
  NEEDS_REVIEW: 'NEEDS_REVIEW',
  REJECTED: 'REJECTED',
  DUPLICATE: 'DUPLICATE',
  UNMATCHED: 'UNMATCHED',
} as const;
export type VerificationStatus = (typeof VerificationStatus)[keyof typeof VerificationStatus];

export const OrderPaymentStatus = {
  UNPAID: 'UNPAID',
  PARTIALLY_PAID: 'PARTIALLY_PAID',
  PAID: 'PAID',
  OVERPAID: 'OVERPAID',
  REFUND_PENDING: 'REFUND_PENDING',
  REFUNDED: 'REFUNDED',
  CANCELLED: 'CANCELLED',
} as const;
export type OrderPaymentStatus = (typeof OrderPaymentStatus)[keyof typeof OrderPaymentStatus];

export const SyncStatus = {
  PENDING_SYNC: 'PENDING_SYNC',
  SYNCING: 'SYNCING',
  SYNCED: 'SYNCED',
  FAILED: 'FAILED',
} as const;
export type SyncStatus = (typeof SyncStatus)[keyof typeof SyncStatus];

export const PaymentProvider = {
  BKASH: 'BKASH',
  NAGAD: 'NAGAD',
  ROCKET: 'ROCKET',
  BANK_TRANSFER: 'BANK_TRANSFER',
  OTHER: 'OTHER',
} as const;
export type PaymentProvider = (typeof PaymentProvider)[keyof typeof PaymentProvider];

export const IncomingSourceType = {
  ANDROID_NOTIFICATION: 'ANDROID_NOTIFICATION',
  STATEMENT_IMPORT: 'STATEMENT_IMPORT',
  OFFICIAL_API: 'OFFICIAL_API',
  MANUAL_ENTRY: 'MANUAL_ENTRY',
} as const;
export type IncomingSourceType = (typeof IncomingSourceType)[keyof typeof IncomingSourceType];

export const AdminRole = {
  ADMIN: 'admin',
  REVIEWER: 'reviewer',
  VIEWER: 'viewer',
} as const;
export type AdminRole = (typeof AdminRole)[keyof typeof AdminRole];

export const ManualResolutionAction = {
  CONFIRM: 'CONFIRM',
  REJECT: 'REJECT',
  MARK_NEEDS_REVIEW: 'MARK_NEEDS_REVIEW',
  RESOLVE_DUPLICATE: 'RESOLVE_DUPLICATE',
  RERUN_MATCH: 'RERUN_MATCH',
} as const;
export type ManualResolutionAction =
  (typeof ManualResolutionAction)[keyof typeof ManualResolutionAction];
