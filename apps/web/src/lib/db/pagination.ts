import type { IncomingTransaction, PaymentSubmission } from '@trxverified/shared';
import type { DataRepository } from './repository';

const PAGE_SIZE = 500;

/** Fetches all submissions across pages so aggregates and reconciliation never truncate. */
export async function fetchAllSubmissions(
  repo: DataRepository,
  projectId?: string
): Promise<PaymentSubmission[]> {
  const results: PaymentSubmission[] = [];
  let page = 1;
  while (true) {
    const batch = await repo.listSubmissions({ projectId, page, limit: PAGE_SIZE });
    results.push(...batch.items);
    if (results.length >= batch.total || batch.items.length < PAGE_SIZE) {
      break;
    }
    page += 1;
  }
  return results;
}

/** Fetches all incoming transactions across pages. */
export async function fetchAllIncomingTransactions(
  repo: DataRepository
): Promise<IncomingTransaction[]> {
  const results: IncomingTransaction[] = [];
  let page = 1;
  while (true) {
    const batch = await repo.listIncomingTransactions({ page, limit: PAGE_SIZE });
    results.push(...batch.items);
    if (results.length >= batch.total || batch.items.length < PAGE_SIZE) {
      break;
    }
    page += 1;
  }
  return results;
}
