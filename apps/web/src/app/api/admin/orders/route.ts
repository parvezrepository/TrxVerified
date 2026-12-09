import {
  AdminRole,
  OrderCreateSchema,
  OrderPatchSchema,
  OrderPaymentStatus,
  parseAmountToMinorUnits,
} from '@trxverified/shared';
import type { NextRequest } from 'next/server';
import { buildAuditLogRecord } from '@/lib/audit/logger';
import { getAuthenticatedAdmin } from '@/lib/auth/supabase';
import { getAuthoritativeRepository } from '@/lib/db';
import { parseDeleteTargetId } from '@/lib/http/parse-id';
import { apiError, apiSuccess } from '@/lib/http/response';
import { computeOrderPaymentTotals } from '@/lib/matching/order-totals';

export async function GET(request: NextRequest) {
  const admin = await getAuthenticatedAdmin();
  if (!admin) return apiError('UNAUTHORIZED', 'Admin authentication required', 401);

  try {
    const projectId = new URL(request.url).searchParams.get('projectId') ?? undefined;
    const repo = getAuthoritativeRepository();
    const items = await repo.listOrders(projectId);
    return apiSuccess({ items }, 200);
  } catch (err) {
    console.error('[GET /api/admin/orders]', err);
    return apiError('INTERNAL_ERROR', 'Failed to list orders', 500);
  }
}

export async function POST(request: NextRequest) {
  const admin = await getAuthenticatedAdmin([AdminRole.ADMIN, AdminRole.REVIEWER]);
  if (!admin) return apiError('UNAUTHORIZED', 'Admin or reviewer role required', 401);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError('INVALID_JSON', 'Malformed JSON body', 400);
  }

  const parsed = OrderCreateSchema.safeParse(body);
  if (!parsed.success) {
    return apiError('VALIDATION_ERROR', 'Invalid order payload', 400, parsed.error.flatten());
  }

  const totalMinor = parseAmountToMinorUnits(parsed.data.totalAmount);
  if (totalMinor === null) {
    return apiError('INVALID_AMOUNT', 'Invalid totalAmount', 400);
  }

  try {
    const repo = getAuthoritativeRepository();
    const order = await repo.createOrder({
      order_reference: parsed.data.orderReference,
      project_id: parsed.data.projectId,
      customer_name: parsed.data.customerName,
      customer_email: parsed.data.customerEmail || null,
      customer_phone: parsed.data.customerPhone ?? null,
      customer_identifier: parsed.data.customerIdentifier ?? null,
      total_amount: totalMinor,
      verified_amount: 0,
      due_amount: totalMinor,
      payment_status: OrderPaymentStatus.UNPAID,
    });
    return apiSuccess({ order }, 201);
  } catch (err) {
    console.error('[POST /api/admin/orders]', err);
    return apiError('INTERNAL_ERROR', 'Failed to create order', 500);
  }
}

export async function PATCH(request: NextRequest) {
  const admin = await getAuthenticatedAdmin([AdminRole.ADMIN, AdminRole.REVIEWER]);
  if (!admin) return apiError('UNAUTHORIZED', 'Admin or reviewer role required', 401);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError('INVALID_JSON', 'Malformed JSON body', 400);
  }

  const parsed = OrderPatchSchema.safeParse(body);
  if (!parsed.success) {
    return apiError('VALIDATION_ERROR', 'Invalid order update payload', 400, parsed.error.flatten());
  }

  try {
    const repo = getAuthoritativeRepository();
    const existing = await repo.getOrderById(parsed.data.id);
    if (!existing) return apiError('NOT_FOUND', 'Order not found', 404);

    let nextTotal = existing.total_amount;
    if (parsed.data.totalAmount !== undefined) {
      const minor = parseAmountToMinorUnits(parsed.data.totalAmount);
      if (minor === null) return apiError('INVALID_AMOUNT', 'Invalid totalAmount', 400);
      nextTotal = minor;
    }

    let nextStatus = existing.payment_status;
    let nextDue = existing.due_amount;

    if (parsed.data.cancel) {
      if (existing.verified_amount > 0) {
        return apiError(
          'CONFLICT',
          'Cannot cancel an order that already has verified payments. Use refund status instead.',
          409
        );
      }
      nextStatus = OrderPaymentStatus.CANCELLED;
      nextDue = 0;
    } else if (
      existing.payment_status !== OrderPaymentStatus.CANCELLED &&
      existing.payment_status !== OrderPaymentStatus.REFUND_PENDING &&
      existing.payment_status !== OrderPaymentStatus.REFUNDED
    ) {
      const calc = computeOrderPaymentTotals(nextTotal, existing.verified_amount);
      nextStatus = calc.paymentStatus;
      nextDue = calc.dueAmount;
    }

    const updated = await repo.updateOrder(existing.id, {
      ...(parsed.data.customerName !== undefined ? { customer_name: parsed.data.customerName } : {}),
      ...(parsed.data.customerPhone !== undefined ? { customer_phone: parsed.data.customerPhone } : {}),
      ...(parsed.data.customerEmail !== undefined
        ? { customer_email: parsed.data.customerEmail || null }
        : {}),
      ...(parsed.data.totalAmount !== undefined ? { total_amount: nextTotal } : {}),
      due_amount: nextDue,
      payment_status: nextStatus,
    });

    if (updated) {
      await repo.appendAuditLog(
        buildAuditLogRecord({
          entityType: 'payment_order',
          entityId: existing.id,
          previousStatus: existing.payment_status,
          newStatus: updated.payment_status,
          action: parsed.data.cancel ? 'ORDER_CANCELLED' : 'ORDER_UPDATED',
          actorType: 'ADMIN',
          actorId: admin.email,
          reason: parsed.data.reason ?? (parsed.data.cancel ? 'Cancelled by operator' : 'Order updated'),
        })
      );
    }

    return apiSuccess({ order: updated }, 200);
  } catch (err) {
    console.error('[PATCH /api/admin/orders]', err);
    return apiError('INTERNAL_ERROR', 'Failed to update order', 500);
  }
}

export async function DELETE(request: NextRequest) {
  const admin = await getAuthenticatedAdmin([AdminRole.ADMIN, AdminRole.REVIEWER]);
  if (!admin) return apiError('UNAUTHORIZED', 'Admin or reviewer role required', 401);

  const id = await parseDeleteTargetId(request);
  if (!id) return apiError('VALIDATION_ERROR', 'Valid order UUID id is required', 400);

  try {
    const repo = getAuthoritativeRepository();
    const res = await repo.deleteOrder(id);
    if (res === 'NOT_FOUND') return apiError('NOT_FOUND', 'Order not found', 404);
    if (res === 'HAS_SUBMISSIONS') {
      return apiError(
        'CONFLICT',
        'Cannot delete an order that has linked payment submissions. Cancel it instead.',
        409
      );
    }
    await repo.appendAuditLog(
      buildAuditLogRecord({
        entityType: 'payment_order',
        entityId: id,
        previousStatus: null,
        newStatus: 'DELETED',
        action: 'ORDER_DELETED',
        actorType: 'ADMIN',
        actorId: admin.email,
        reason: 'Unused order deleted by operator',
      })
    );
    return apiSuccess({ deleted: true, id }, 200);
  } catch (err) {
    console.error('[DELETE /api/admin/orders]', err);
    return apiError('INTERNAL_ERROR', 'Failed to delete order', 500);
  }
}
