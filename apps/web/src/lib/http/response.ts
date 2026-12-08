import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import type { ApiResponse } from '@trxverified/shared';

function buildMeta(requestId?: string) {
  return {
    requestId: requestId ?? `req_${crypto.randomUUID()}`,
    timestamp: new Date().toISOString(),
  };
}

/** Returns a standardized success JSON response following API_CONTRACTS.md. */
export function apiSuccess<T>(
  data: T,
  status = 200,
  requestId?: string
): NextResponse<ApiResponse<T>> {
  return NextResponse.json(
    {
      success: true,
      data,
      error: null,
      meta: buildMeta(requestId),
    },
    { status }
  );
}

/** Returns a standardized error JSON response without leaking sensitive internals. */
export function apiError(
  code: string,
  message: string,
  status = 400,
  details?: unknown,
  requestId?: string
): NextResponse<ApiResponse<null>> {
  return NextResponse.json(
    {
      success: false,
      data: null,
      error: {
        code,
        message,
        ...(details !== undefined ? { details } : {}),
      },
      meta: buildMeta(requestId),
    },
    { status }
  );
}
