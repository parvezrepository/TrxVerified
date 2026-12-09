import { AdminRole, DeviceCreateSchema } from '@trxverified/shared';
import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { buildAuditLogRecord } from '@/lib/audit/logger';
import { generateDeviceToken, hashDeviceToken } from '@/lib/auth/device';
import { getAuthenticatedAdmin } from '@/lib/auth/supabase';
import { getAuthoritativeRepository } from '@/lib/db';
import { parseDeleteTargetId } from '@/lib/http/parse-id';
import { apiError, apiSuccess } from '@/lib/http/response';

const DevicePatchSchema = z.object({
  id: z.string().uuid(),
  isActive: z.boolean().optional(),
  action: z.enum(['TOGGLE_STATUS', 'ROTATE_TOKEN']).optional(),
});

export async function GET() {
  const admin = await getAuthenticatedAdmin();
  if (!admin) return apiError('UNAUTHORIZED', 'Admin authentication required', 401);

  try {
    const repo = getAuthoritativeRepository();
    const items = await repo.listDevices();
    return apiSuccess({ items }, 200);
  } catch (err) {
    console.error('[GET /api/admin/devices]', err);
    return apiError('INTERNAL_ERROR', 'Failed to list receiving devices', 500);
  }
}

export async function POST(request: NextRequest) {
  const admin = await getAuthenticatedAdmin([AdminRole.ADMIN]);
  if (!admin) return apiError('UNAUTHORIZED', 'Admin role required', 401);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError('INVALID_JSON', 'Malformed JSON body', 400);
  }

  const parsed = DeviceCreateSchema.safeParse(body);
  if (!parsed.success) {
    return apiError('VALIDATION_ERROR', 'Invalid device payload', 400, parsed.error.flatten());
  }

  try {
    const repo = getAuthoritativeRepository();
    const rawToken = generateDeviceToken();
    const device = await repo.createDevice({
      device_id: parsed.data.deviceId,
      device_name: parsed.data.deviceName,
      token_hash: hashDeviceToken(rawToken),
      receiving_account_id: parsed.data.receivingAccountId ?? null,
      is_active: true,
    });
    // Plaintext token is returned ONCE on creation and never stored or retrievable again.
    return apiSuccess({ device, plainTextTokenOnce: rawToken }, 201);
  } catch (err) {
    console.error('[POST /api/admin/devices]', err);
    return apiError('INTERNAL_ERROR', 'Failed to register receiving device', 500);
  }
}

export async function PATCH(request: NextRequest) {
  const admin = await getAuthenticatedAdmin([AdminRole.ADMIN]);
  if (!admin) return apiError('UNAUTHORIZED', 'Admin role required', 401);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError('INVALID_JSON', 'Malformed JSON body', 400);
  }

  const parsed = DevicePatchSchema.safeParse(body);
  if (!parsed.success) {
    return apiError('VALIDATION_ERROR', 'Invalid device patch payload', 400, parsed.error.flatten());
  }

  try {
    const repo = getAuthoritativeRepository();
    if (parsed.data.action === 'ROTATE_TOKEN') {
      const rawToken = generateDeviceToken();
      const device = await repo.rotateDeviceToken(parsed.data.id, hashDeviceToken(rawToken));
      if (!device) return apiError('NOT_FOUND', 'Device not found', 404);
      await repo.appendAuditLog(
        buildAuditLogRecord({
          entityType: 'receiving_device',
          entityId: device.id,
          previousStatus: 'ACTIVE_TOKEN',
          newStatus: 'ROTATED_TOKEN',
          action: 'DEVICE_TOKEN_ROTATED',
          actorType: 'ADMIN',
          actorId: admin.email,
          reason: `Token rotated for ${device.device_id}`,
        })
      );
      return apiSuccess({ device, plainTextTokenOnce: rawToken }, 200);
    }

    if (parsed.data.isActive === undefined) {
      return apiError('VALIDATION_ERROR', 'isActive or action=ROTATE_TOKEN is required', 400);
    }

    const device = await repo.updateDeviceStatus(parsed.data.id, parsed.data.isActive);
    if (!device) return apiError('NOT_FOUND', 'Device not found', 404);
    return apiSuccess({ device }, 200);
  } catch (err) {
    console.error('[PATCH /api/admin/devices]', err);
    return apiError('INTERNAL_ERROR', 'Failed to update device status', 500);
  }
}

export async function DELETE(request: NextRequest) {
  const admin = await getAuthenticatedAdmin([AdminRole.ADMIN]);
  if (!admin) return apiError('UNAUTHORIZED', 'Admin role required', 401);

  const id = await parseDeleteTargetId(request);
  if (!id) return apiError('VALIDATION_ERROR', 'Valid device UUID id is required', 400);

  try {
    const repo = getAuthoritativeRepository();
    const deleted = await repo.deleteDevice(id);
    if (!deleted) return apiError('NOT_FOUND', 'Device not found', 404);
    return apiSuccess({ deleted: true, id }, 200);
  } catch (err) {
    console.error('[DELETE /api/admin/devices]', err);
    return apiError('INTERNAL_ERROR', 'Failed to delete device', 500);
  }
}
