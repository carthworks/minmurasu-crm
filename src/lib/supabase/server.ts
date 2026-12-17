import { createServerClient } from '@supabase/ssr';
import { createClient as createSupabaseAdmin, type SupabaseClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { connection } from 'next/server';
import {
  checkSupabaseAvailable,
  createMonitoredFetch,
  getSupabaseEnvKey,
  getSupabaseHealthSnapshot,
  hasSupabaseEnv,
  isLocalFallbackEnabled,
} from '@/lib/local-db/health';
import { createLocalClient, type CookieAdapter } from '@/lib/local-db/client';

export { hasSupabaseEnv, getSupabaseHealthSnapshot };

/**
 * True when either Supabase is configured OR local DB fallback is enabled.
 * Keeps all dashboard pages and server actions operational during Supabase outages.
 */
export function isSupabaseConfigured(): boolean {
  return hasSupabaseEnv() || isLocalFallbackEnabled();
}

export async function isLocalFallbackActive(): Promise<boolean> {
  if (!isLocalFallbackEnabled()) return false;
  const available = await checkSupabaseAvailable();
  return !available;
}

async function buildServerCookieAdapter(): Promise<CookieAdapter | undefined> {
  try {
    const cookieStore = await cookies();
    return {
      get: (name: string) => cookieStore.get(name)?.value,
      set: (name: string, value: string, options?: Record<string, unknown>) => {
        try {
          cookieStore.set(name, value, options);
        } catch {
          // Called from a Server Component; middleware/API route handles cookie mutation.
        }
      },
      delete: (name: string) => {
        try {
          cookieStore.delete(name);
        } catch {
          // Ignored in Server Component context
        }
      },
    };
  } catch {
    return undefined;
  }
}

export async function createClient(): Promise<SupabaseClient> {
  try {
    await connection();
  } catch {
    // Ignored outside Server Component request lifecycle
  }

  const supabaseUp = await checkSupabaseAvailable();

  if (!supabaseUp) {
    if (isLocalFallbackEnabled()) {
      const cookieAdapter = await buildServerCookieAdapter();
      return createLocalClient({ cookies: cookieAdapter });
    }
    throw new Error(
      'Supabase is unavailable and local fallback is disabled (LOCAL_DB_FALLBACK=off).'
    );
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const key = getSupabaseEnvKey()!;
  const cookieStore = await cookies();

  return createServerClient(url, key, {
    global: {
      fetch: createMonitoredFetch(5_000),
    },
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options)
          );
        } catch {
          // Called from a Server Component; middleware handles session refresh.
        }
      },
    },
  });
}

/**
 * Server-only admin client (service role). Falls back to the local DB client
 * when Supabase is unreachable or service keys are missing (if fallback is enabled).
 */
export async function createAdminClient(): Promise<{
  client: SupabaseClient;
  isLocal: boolean;
} | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;

  const supabaseUp = Boolean(url && serviceKey) && (await checkSupabaseAvailable());
  if (supabaseUp && url && serviceKey) {
    const client = createSupabaseAdmin(url, serviceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
      global: { fetch: createMonitoredFetch(5_000) },
    });
    return { client, isLocal: false };
  }

  if (isLocalFallbackEnabled()) {
    const cookieAdapter = await buildServerCookieAdapter();
    return { client: createLocalClient({ cookies: cookieAdapter }), isLocal: true };
  }

  return null;
}
