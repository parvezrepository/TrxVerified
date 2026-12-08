import { createSupabaseServiceClient } from '@/lib/auth/supabase';
import { hasSupabaseConfig } from '@/lib/env';
import type { DataRepository } from './repository';
import { SupabaseRepository } from './supabase-repository';

let cachedRepo: DataRepository | null = null;

/**
 * Returns the authoritative Supabase PostgreSQL repository.
 * Throws when Supabase server configuration is missing so unconfigured deployments fail closed.
 */
export function getAuthoritativeRepository(): DataRepository {
  if (!hasSupabaseConfig()) {
    throw new Error('Supabase server credentials are not configured');
  }
  if (!cachedRepo) {
    cachedRepo = new SupabaseRepository(createSupabaseServiceClient());
  }
  return cachedRepo;
}

export * from './repository';
export { InMemoryRepository } from './in-memory-repository';
export { SupabaseRepository } from './supabase-repository';
