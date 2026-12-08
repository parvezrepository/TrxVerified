import {
  AdminRole,
  OrderCreateSchema,
  OrderPaymentStatus,
  parseAmountToMinorUnits,
} from '@trxverified/shared';
import type { NextRequest } from 'next/server';
import { getAuthenticatedAdmin } from '@/lib/auth/supabase';
import { getAuthoritativeRepository } from '@/lib/db';
import { apiError, apiSuccess } from '@/lib/http/response';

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
