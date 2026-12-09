import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import type { AdminRole } from '@trxverified/shared';
import { hasSupabaseConfig } from '@/lib/env';

export interface AuthenticatedAdmin {
  userId: string;
  email: string;
  role: AdminRole;
  fullName: string | null;
}

/** Creates an authenticated Supabase SSR client bound to Next.js request cookies. */
export async function createSupabaseServerClient(): Promise<SupabaseClient> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error('Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY');
  }

  const cookieStore = await cookies();
  return createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet: Array<{ name: string; value: string; options: CookieOptions }>) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options)
          );
        } catch {
          // Server Components cannot mutate cookies during render; middleware handles refresh.
        }
      },
    },
  });
}

interface CachedAdminProfile {
  userId: string;
  email: string;
  role: AdminRole;
  fullName: string | null;
  expiresAt: number;
}

const ADMIN_PROFILE_TTL_MS = 30_000;
const adminProfileCache = new Map<string, CachedAdminProfile>();
let cachedServiceClient: SupabaseClient | null = null;

/**
 * Creates a server-only Supabase admin client using SUPABASE_SERVICE_ROLE_KEY.
 * Must NEVER be imported into client components.
 */
export function createSupabaseServiceClient(): SupabaseClient {
  if (cachedServiceClient) return cachedServiceClient;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    throw new Error('Missing Supabase service-role configuration');
  }
  cachedServiceClient = createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  return cachedServiceClient;
}

/**
 * Verifies the caller has an active Supabase session and belongs to `admin_users`.
 * Supports optional role restriction (e.g. `['admin', 'reviewer']`).
 */
export async function getAuthenticatedAdmin(
  allowedRoles?: AdminRole[]
): Promise<AuthenticatedAdmin | null> {
  if (!hasSupabaseConfig()) {
    return null;
  }

  try {
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return null;
    }

    const now = Date.now();
    const cached = adminProfileCache.get(user.id);
    if (cached && cached.expiresAt > now) {
      if (allowedRoles && !allowedRoles.includes(cached.role)) {
        return null;
      }
      return {
        userId: cached.userId,
        email: cached.email,
        role: cached.role,
        fullName: cached.fullName,
      };
    }

    const adminClient = createSupabaseServiceClient();
    const { data: profile, error: profileError } = await adminClient
      .from('admin_users')
      .select('user_id, email, role, full_name, is_active')
      .eq('user_id', user.id)
      .eq('is_active', true)
      .maybeSingle();

    if (profileError || !profile) {
      adminProfileCache.delete(user.id);
      return null;
    }

    const role = profile.role as AdminRole;
    adminProfileCache.set(user.id, {
      userId: profile.user_id,
      email: profile.email,
      role,
      fullName: profile.full_name,
      expiresAt: now + ADMIN_PROFILE_TTL_MS,
    });

    if (allowedRoles && !allowedRoles.includes(role)) {
      return null;
    }

    return {
      userId: profile.user_id,
      email: profile.email,
      role,
      fullName: profile.full_name,
    };
  } catch {
    // Fail closed if Supabase URL is invalid, unreachable, or throws during auth lookup.
    return null;
  }
}
