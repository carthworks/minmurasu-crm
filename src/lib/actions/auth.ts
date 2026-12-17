'use server';

import { z } from 'zod';
import { createAdminClient, createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import { isLocalFallbackEnabled, isSupabaseNetworkError, markSupabaseDown } from '@/lib/local-db/health';

const registerSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Enter your full name.').max(120, 'Full name is too long.'),
    email: z.string().trim().email('Enter a valid work email address.').toLowerCase(),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters.')
      .max(128, 'Password must be 128 characters or fewer.'),
    confirmPassword: z.string(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword'],
  });

export interface RegisterResult {
  success?: boolean;
  requiresEmailConfirmation?: boolean;
  usedLocalFallback?: boolean;
  message?: string;
  error?: string;
}

export async function registerAccount(input: {
  fullName: string;
  email: string;
  password: string;
  confirmPassword: string;
}): Promise<RegisterResult> {
  const parsed = registerSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Invalid registration details.' };
  }

  if (!isSupabaseConfigured()) {
    return {
      error:
        'Supabase is not configured yet. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (or NEXT_PUBLIC_SUPABASE_ANON_KEY) to .env.local.',
    };
  }

  const { fullName, email, password } = parsed.data;
  const adminBundle = await createAdminClient();

  // Preferred path: provision auth user, profile, and organization membership atomically on the server.
  if (adminBundle) {
    let { client: admin, isLocal } = adminBundle;

    let { data: created, error: createErr } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName },
    });

    // If Supabase failed mid-request with a network error, trip the breaker and retry locally.
    if (!isLocal && createErr && isSupabaseNetworkError(createErr) && isLocalFallbackEnabled()) {
      markSupabaseDown(createErr.message || 'Supabase register network error');
      const localBundle = await createAdminClient();
      if (localBundle) {
        admin = localBundle.client;
        isLocal = localBundle.isLocal;
        const retried = await admin.auth.admin.createUser({
          email,
          password,
          email_confirm: true,
          user_metadata: { full_name: fullName },
        });
        created = retried.data;
        createErr = retried.error;
      }
    }

    if (createErr || !created.user) {
      const msg = createErr?.message ?? 'Failed to create account.';
      if (/fetch failed|enotfound|econnrefused|network/i.test(msg)) {
        return {
          error:
            'Could not connect to Supabase. Verify NEXT_PUBLIC_SUPABASE_URL in .env.local and ensure your Supabase project is active (not paused or deleted).',
        };
      }
      if (/already been registered|already exists|duplicate/i.test(msg)) {
        return { error: 'An account with this email already exists. Please sign in instead.' };
      }
      return { error: msg };
    }

    const userId = created.user.id;

    const { error: profErr } = await admin.from('profiles').upsert({
      id: userId,
      email,
      full_name: fullName,
    });
    if (profErr) {
      await admin.auth.admin.deleteUser(userId);
      return { error: 'Unable to initialize user profile. Please try again.' };
    }

    // Find the primary organization or create a default workspace if this is a fresh database.
    let { data: org } = await admin
      .from('organizations')
      .select('id')
      .is('deleted_at', null)
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle();

    if (!org) {
      const { data: createdOrg, error: orgErr } = await admin
        .from('organizations')
        .insert({
          name: 'MIN MURASU',
          slug: 'min-murasu',
          domain: 'minmurasu.digital',
        })
        .select('id')
        .single();

      if (orgErr || !createdOrg) {
        await admin.auth.admin.deleteUser(userId);
        return { error: 'Unable to initialize workspace organization.' };
      }
      org = createdOrg;
    }

    // Bootstrap the very first user in an empty workspace as super_admin; subsequent sign-ups get least-privilege team_member.
    const { count: existingMembersCount } = await admin
      .from('organization_members')
      .select('id', { count: 'exact', head: true })
      .eq('organization_id', org.id)
      .eq('is_active', true);

    const assignedRole = (existingMembersCount ?? 0) === 0 ? 'super_admin' : 'team_member';

    const { error: memErr } = await admin.from('organization_members').upsert(
      {
        organization_id: org.id,
        profile_id: userId,
        role: assignedRole,
        is_active: true,
      },
      { onConflict: 'organization_id,profile_id' }
    );

    if (memErr) {
      await admin.auth.admin.deleteUser(userId);
      return { error: 'Unable to assign workspace membership. Please try again.' };
    }

    await admin.from('audit_logs').insert({
      organization_id: org.id,
      actor_id: userId,
      action: 'member.registered',
      entity_type: 'organization_member',
      entity_id: userId,
      details: { email, role: assignedRole, mode: isLocal ? 'local-fallback' : 'supabase' },
    });

    return {
      success: true,
      requiresEmailConfirmation: false,
      usedLocalFallback: isLocal,
      message: isLocal
        ? 'Account created in local fallback mode! Signing you in...'
        : 'Account created! Signing you into the MIN MURASU Growth Console...',
    };
  }

  // Fallback path when service role key is not configured: use standard Supabase signUp.
  const supabase = await createClient();
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: { full_name: fullName },
      emailRedirectTo: `${appUrl}/auth/callback`,
    },
  });

  if (error) {
    if (/fetch failed|enotfound|econnrefused|network/i.test(error.message)) {
      return {
        error:
          'Could not connect to Supabase. Verify NEXT_PUBLIC_SUPABASE_URL in .env.local and ensure your Supabase project is active (not paused or deleted).',
      };
    }
    return { error: error.message };
  }

  const requiresConfirmation = !data.session;
  return {
    success: true,
    requiresEmailConfirmation: requiresConfirmation,
    message: requiresConfirmation
      ? 'Account created! Check your email to confirm your address before signing in.'
      : 'Account created! Signing you in...',
  };
}
