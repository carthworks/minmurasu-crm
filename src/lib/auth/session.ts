import { cache } from 'react';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import {
  isLocalFallbackEnabled,
  isSupabaseNetworkError,
  markSupabaseDown,
} from '@/lib/local-db/health';
import { pickMembership, type UserContext, type UserRole } from '@/lib/auth/rbac';
import type { SupabaseClient } from '@supabase/supabase-js';

async function resolveContextWithClient(supabase: SupabaseClient): Promise<UserContext | null> {
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError && isSupabaseNetworkError(authError)) {
    throw authError;
  }

  if (!user) return null;

  const [{ data: profile }, { data: memberships, error }] = await Promise.all([
    supabase.from('profiles').select('full_name, email').eq('id', user.id).maybeSingle(),
    supabase
      .from('organization_members')
      .select('organization_id, role, client_id, created_at')
      .eq('profile_id', user.id)
      .eq('is_active', true)
      .order('created_at', { ascending: true }),
  ]);

  if (error) {
    if (isSupabaseNetworkError(error)) {
      throw error;
    }
    console.error('[session] membership lookup failed', error.code);
    return null;
  }

  const membership = pickMembership(memberships);
  if (!membership) return null;

  return {
    userId: user.id,
    email: profile?.email ?? user.email ?? '',
    fullName: profile?.full_name ?? user.email ?? 'User',
    organizationId: membership.organization_id,
    role: membership.role as UserRole,
    clientId: membership.client_id,
  };
}

/**
 * The signed-in user's profile and active organization membership.
 *
 * Memoized per request with React `cache`, so the layout, page and actions in one
 * request share a single auth + membership lookup.
 *
 * Automatically retries against the local fallback store if Supabase fails mid-request.
 */
export const getCurrentUserContext = cache(async (): Promise<UserContext | null> => {
  if (!isSupabaseConfigured()) return null;

  const supabase = await createClient();
  try {
    return await resolveContextWithClient(supabase);
  } catch (err) {
    if (isSupabaseNetworkError(err) && isLocalFallbackEnabled()) {
      markSupabaseDown(err instanceof Error ? err.message : 'Session lookup failed');
      const fallbackClient = await createClient();
      try {
        return await resolveContextWithClient(fallbackClient);
      } catch {
        return null;
      }
    }
    console.error('[session] unexpected error resolving user context', err);
    return null;
  }
});
