import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  checkSupabaseAvailable,
  getSupabaseHealthSnapshot,
  isLocalFallbackEnabled,
} from '@/lib/local-db/health';
import {
  DEFAULT_LOCAL_ADMIN_EMAIL,
  readLocalDb,
} from '@/lib/local-db/store';
import {
  LOCAL_SESSION_COOKIE,
  signLocalSessionToken,
  verifyPassword,
} from '@/lib/local-db/session';

const bodySchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('signin'),
    email: z.string().trim().email(),
    password: z.string().min(1),
    forceProbe: z.boolean().optional(),
  }),
  z.object({
    action: z.literal('signout'),
  }),
]);

export async function GET() {
  const supabaseUp = await checkSupabaseAvailable();
  const snapshot = getSupabaseHealthSnapshot();
  const fallbackActive = isLocalFallbackEnabled() && !supabaseUp;

  return NextResponse.json({
    fallbackActive,
    fallbackEnabled: snapshot.fallbackEnabled,
    supabaseReachable: snapshot.reachable,
    reason: fallbackActive ? snapshot.reason : null,
    defaultAdminEmail: fallbackActive ? DEFAULT_LOCAL_ADMIN_EMAIL : null,
  });
}

export async function POST(request: Request) {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid auth payload' }, { status: 400 });
  }

  if (parsed.data.action === 'signout') {
    const res = NextResponse.json({ success: true });
    res.cookies.delete(LOCAL_SESSION_COOKIE);
    return res;
  }

  if (!isLocalFallbackEnabled()) {
    return NextResponse.json(
      { error: 'Local fallback authentication is disabled.' },
      { status: 403 }
    );
  }

  // Verify Supabase is genuinely unreachable before accepting local fallback credentials
  // so local auth cannot bypass an active Supabase project.
  const supabaseUp = await checkSupabaseAvailable({ force: parsed.data.forceProbe });
  if (supabaseUp) {
    return NextResponse.json(
      { error: 'Supabase is online. Please sign in with your Supabase credentials.' },
      { status: 409 }
    );
  }

  const normalizedEmail = parsed.data.email.toLowerCase();
  const db = readLocalDb();
  const user = db.auth_users.find((u) => u.email.toLowerCase() === normalizedEmail);

  if (!user || !verifyPassword(parsed.data.password, user.password_hash)) {
    return NextResponse.json(
      { error: 'Invalid email or password (local fallback).' },
      { status: 401 }
    );
  }

  const token = signLocalSessionToken(user.id, user.email);
  const res = NextResponse.json({
    success: true,
    mode: 'local-fallback',
    user: { id: user.id, email: user.email },
  });

  res.cookies.set(LOCAL_SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 24 * 7,
  });

  return res;
}
