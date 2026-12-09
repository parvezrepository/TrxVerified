import { z } from 'zod';
import {
  IncomingSourceType,
  ManualResolutionAction,
  PaymentProvider,
  VerificationStatus,
} from './enums';

const amountInputSchema = z.union([z.string().min(1), z.number().nonnegative()]);
const optionalAmountInputSchema = z.union([z.string(), z.number().nonnegative()]).optional().nullable();

export const SubmissionCreateSchema = z.object({
  submissionId: z.string().trim().min(4).max(128),
  projectCode: z.string().trim().min(1).max(64),
  orderReference: z.string().trim().max(128).optional().nullable(),
  name: z.string().trim().min(1).max(200),
  email: z.string().trim().email().optional().nullable().or(z.literal('')),
  customerPhone: z.string().trim().max(40).optional().nullable(),
  customerIdentifier: z.string().trim().max(128).optional().nullable(),
  senderNumber: z.string().trim().max(40).optional().nullable(),
  provider: z.string().trim().min(1).max(64),
  submittedTrxId: z.string().trim().max(128).optional().nullable(),
  submittedAmount: amountInputSchema,
  quantity: z.coerce.number().int().min(1).max(1000).default(1),
  claimedReceiverAccount: z.string().trim().max(128).optional().nullable(),
  purpose: z.string().trim().max(255).optional().nullable(),
  screenshotUrl: z.string().trim().url().optional().nullable().or(z.literal('')),
  googleSheetId: z.string().trim().max(255).optional().nullable(),
  googleSheetTab: z.string().trim().max(128).optional().nullable(),
  googleSheetRowReference: z.string().trim().max(64).optional().nullable(),
  submittedAt: z.string().datetime({ offset: true }).optional(),
  formResponseRaw: z.record(z.unknown()).default({}),
});
export type SubmissionCreateInput = z.infer<typeof SubmissionCreateSchema>;

export const IncomingTransactionCreateSchema = z.object({
  eventId: z.string().trim().min(4).max(160),
  provider: z.string().trim().min(1).max(64),
  trxId: z.string().trim().max(128).optional().nullable(),
  senderNumber: z.string().trim().max(40).optional().nullable(),
  receivedAmount: amountInputSchema.optional().nullable(),
  currency: z.string().trim().min(3).max(8).default('BDT'),
  receivingAccountId: z.string().uuid().optional().nullable(),
  receivingAccountAlias: z.string().trim().max(128).optional().nullable(),
  transactionTimestamp: z.string().datetime({ offset: true }).optional().nullable(),
  sourceType: z
    .nativeEnum(IncomingSourceType)
    .default(IncomingSourceType.ANDROID_NOTIFICATION),
  parserVersion: z.string().trim().max(64).optional().nullable(),
  parsingConfidence: z.number().min(0).max(1).optional().nullable(),
  rawNotificationRedacted: z.string().max(1000).optional().nullable(),
});
export type IncomingTransactionCreateInput = z.infer<typeof IncomingTransactionCreateSchema>;

export const MatchingRunSchema = z.object({
  mode: z.enum(['SINGLE_SUBMISSION', 'SINGLE_INCOMING', 'SWEEP_PENDING']).default('SWEEP_PENDING'),
  submissionId: z.string().uuid().optional(),
  incomingTransactionId: z.string().uuid().optional(),
});
export type MatchingRunInput = z.infer<typeof MatchingRunSchema>;

export const ResolveVerificationSchema = z.object({
  action: z.nativeEnum(ManualResolutionAction),
  reason: z.string().trim().min(3).max(1000),
  incomingTransactionId: z.string().uuid().optional().nullable(),
  verifiedAmount: amountInputSchema.optional().nullable(),
});
export type ResolveVerificationInput = z.infer<typeof ResolveVerificationSchema>;

export const ProjectCreateSchema = z.object({
  projectName: z.string().trim().min(2).max(120),
  projectCode: z
    .string()
    .trim()
    .min(2)
    .max(64)
    .regex(/^[A-Z0-9_-]+$/i, 'Project code must be alphanumeric with _ or -'),
  description: z.string().trim().max(500).optional().nullable(),
  fixedAmount: optionalAmountInputSchema,
  paymentInstructions: z.string().trim().max(500).optional().nullable(),
  strictReceiverMatch: z.boolean().default(false),
  googleSheetId: z.string().trim().max(255).optional().nullable(),
  googleSheetTab: z.string().trim().max(128).optional().nullable(),
  isActive: z.boolean().default(true),
});

export const PublicPreOrderSubmissionSchema = z.object({
  projectCode: z.string().trim().min(1).max(64),
  name: z.string().trim().min(1).max(200),
  customerPhone: z.string().trim().min(6).max(40),
  email: z.string().trim().email().optional().nullable().or(z.literal('')),
  provider: z.nativeEnum(PaymentProvider),
  senderNumber: z.string().trim().min(6).max(40),
  submittedTrxId: z.string().trim().min(3).max(128),
  submittedAmount: optionalAmountInputSchema,
  quantity: z.coerce.number().int().min(1).max(1000).default(1),
  claimedReceiverAccount: z.string().trim().max(128).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
  website: z.string().max(100).optional(), // Anti-spam honeypot field (must stay empty)
});

export const OrderPatchSchema = z.object({
  id: z.string().uuid(),
  customerName: z.string().trim().min(1).max(200).optional(),
  customerPhone: z.string().trim().max(40).nullable().optional(),
  customerEmail: z.string().trim().email().nullable().optional().or(z.literal('')),
  totalAmount: amountInputSchema.optional(),
  cancel: z.boolean().optional(),
  reason: z.string().trim().max(500).optional(),
});

export const ReceivingAccountCreateSchema = z.object({
  provider: z.nativeEnum(PaymentProvider),
  accountAlias: z.string().trim().min(2).max(120),
  accountIdentifierMasked: z.string().trim().min(2).max(64),
  currency: z.string().trim().min(3).max(8).default('BDT'),
  projectId: z.string().uuid().optional().nullable(),
  isActive: z.boolean().default(true),
});

export const OrderCreateSchema = z.object({
  orderReference: z.string().trim().min(2).max(128),
  projectId: z.string().uuid(),
  customerName: z.string().trim().min(1).max(200),
  customerEmail: z.string().trim().email().optional().nullable().or(z.literal('')),
  customerPhone: z.string().trim().max(40).optional().nullable(),
  customerIdentifier: z.string().trim().max(128).optional().nullable(),
  totalAmount: amountInputSchema,
});

export const DeviceCreateSchema = z.object({
  deviceId: z.string().trim().min(3).max(128),
  deviceName: z.string().trim().min(2).max(120),
  receivingAccountId: z.string().uuid().optional().nullable(),
});

export const PaginationFilterSchema = z.object({
  q: z.string().trim().max(128).optional(),
  provider: z.nativeEnum(PaymentProvider).optional(),
  projectId: z.string().uuid().optional(),
  status: z.nativeEnum(VerificationStatus).optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(25),
});
