import { OrderPaymentStatus, VerificationStatus, type PaymentOrder } from '@trxverified/shared';
import { buildAuditLogRecord } from '@/lib/audit/logger';
import type { DataRepository } from '@/lib/db';

/**
 * Pure deterministic order payment calculation using integer minor units (e.g. poisha).
 */
export function computeOrderPaymentTotals(
  totalAmountMinor: number,
  verifiedAmountMinor: number
): {
  verifiedAmount: number;
  dueAmount: number;
  paymentStatus: OrderPaymentStatus;
} {
  const safeTotal = Math.max(0, Math.trunc(totalAmountMinor));
  const safeVerified = Math.max(0, Math.trunc(verifiedAmountMinor));
  const dueAmount = safeTotal - safeVerified;

  let paymentStatus: OrderPaymentStatus;
  if (safeVerified === 0) {
    paymentStatus = OrderPaymentStatus.UNPAID;
  } else if (safeVerified < safeTotal) {
    paymentStatus = OrderPaymentStatus.PARTIALLY_PAID;
  } else if (safeVerified === safeTotal) {
    paymentStatus = OrderPaymentStatus.PAID;
  } else {
    paymentStatus = OrderPaymentStatus.OVERPAID;
  }

  return { verifiedAmount: safeVerified, dueAmount, paymentStatus };
}

/**
 * Recomputes an order's verified_amount, due_amount, and payment_status
 * from all VERIFIED submissions linked to that order.
 */
export async function recalculateOrderTotals(
  repo: DataRepository,
  orderId: string,
  actorId = 'MATCHING_ENGINE'
): Promise<PaymentOrder | null> {
  const order = await repo.getOrderById(orderId);
  if (!order) return null;

  // Preserve manual refund and cancelled lifecycle states
  if (
    order.payment_status === OrderPaymentStatus.REFUND_PENDING ||
    order.payment_status === OrderPaymentStatus.REFUNDED ||
    order.payment_status === OrderPaymentStatus.CANCELLED
  ) {
    return order;
  }

  const allOrderSubs = await repo.listSubmissionsByOrderId(orderId);
  const orderSubs = allOrderSubs.filter(
    (s) => s.verification_status === VerificationStatus.VERIFIED
  );

  let verifiedSum = 0;
  for (const sub of orderSubs) {
    const latestVerif = await repo.getLatestVerificationBySubmission(sub.id);
    if (latestVerif && latestVerif.match_status === VerificationStatus.VERIFIED) {
      verifiedSum += latestVerif.verified_amount;
    }
  }

  const next = computeOrderPaymentTotals(order.total_amount, verifiedSum);
  const updated = await repo.updateOrderTotals(order.id, {
    verified_amount: next.verifiedAmount,
    due_amount: next.dueAmount,
    payment_status: next.paymentStatus,
  });

  if (updated && updated.payment_status !== order.payment_status) {
    await repo.appendAuditLog(
      buildAuditLogRecord({
        entityType: 'payment_order',
        entityId: order.id,
        previousStatus: order.payment_status,
        newStatus: updated.payment_status,
        action: 'ORDER_TOTALS_RECALCULATED',
        actorType: 'SYSTEM',
        actorId,
        reason: `Verified minor units=${next.verifiedAmount}, Due=${next.dueAmount}`,
      })
    );
  }

  return updated;
}
