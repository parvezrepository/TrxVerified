import { after } from 'next/server';

/**
 * Schedules a non-blocking background task via Next.js `after()` when inside a
 * Next.js request scope; falls back to awaiting inline in direct Vitest route tests.
 */
export async function scheduleAfterOrAwait(task: () => Promise<void>): Promise<void> {
  try {
    after(() => task());
  } catch {
    await task();
  }
}
