import type { NextRequest } from 'next/server';
import { z } from 'zod';

const IdSchema = z.string().uuid();

/**
 * Extracts and validates a UUID `id` from either `?id=<uuid>` query parameter
 * or `{ id: "<uuid>" }` JSON request body for admin DELETE routes.
 */
export async function parseDeleteTargetId(request: NextRequest): Promise<string | null> {
  const queryId = new URL(request.url).searchParams.get('id');
  if (queryId) {
    const parsed = IdSchema.safeParse(queryId);
    return parsed.success ? parsed.data : null;
  }

  try {
    const body = (await request.json()) as { id?: unknown };
    const parsed = IdSchema.safeParse(body?.id);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
