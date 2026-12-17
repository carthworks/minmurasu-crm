import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import {
  checkSupabaseAvailable,
  createMonitoredFetch,
  getSupabaseEnvKey,
  isLocalFallbackEnabled,
  isSupabaseNetworkError,
  markSupabaseDown,
} from '@/lib/local-db/health';
import { LOCAL_SESSION_COOKIE, verifyLocalSessionToken } from '@/lib/local-db/session';

const PUBLIC_PATHS = [
  '/login',
  '/forgot-password',
  '/auth/callback',
  '/api/auth/local',
  '/api/health',
  '/api/webhooks/whatsapp',
  '/api/webhooks/leads',
];

function handleLocalAuthFallback(request: NextRequest, response: NextResponse): NextResponse {
  const pathname = request.nextUrl.pathname;
  const isPublicPath = PUBLIC_PATHS.some((path) => pathname.startsWith(path));

  const localToken = request.cookies.get(LOCAL_SESSION_COOKIE)?.value;
  const localSession = verifyLocalSessionToken(localToken);

  if (!localSession && !isPublicPath) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = '/login';
    loginUrl.searchParams.set('next', pathname);
    return NextResponse.redirect(loginUrl);
  }

  if (localSession && pathname === '/login') {
    const homeUrl = request.nextUrl.clone();
    homeUrl.pathname = '/';
    return NextResponse.redirect(homeUrl);
  }

  response.headers.set('x-murasu-db-mode', 'local-fallback');
  return response;
}

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = getSupabaseEnvKey();

  const supabaseUp = Boolean(url && key) && (await checkSupabaseAvailable());

  if (!supabaseUp) {
    if (isLocalFallbackEnabled()) {
      return handleLocalAuthFallback(request, supabaseResponse);
    }
    return supabaseResponse;
  }

  const supabase = createServerClient(url!, key!, {
    global: {
      fetch: createMonitoredFetch(4_000),
    },
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        supabaseResponse = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(name, value, options)
        );
      },
    },
  });

  let user = null;
  try {
    const result = await supabase.auth.getUser();
    if (result.error && isSupabaseNetworkError(result.error)) {
      markSupabaseDown(result.error.message || 'Supabase auth network failure');
      if (isLocalFallbackEnabled()) {
        return handleLocalAuthFallback(request, supabaseResponse);
      }
    }
    user = result.data.user;
  } catch (err) {
    if (isSupabaseNetworkError(err)) {
      markSupabaseDown(err instanceof Error ? err.message : 'Supabase auth exception');
      if (isLocalFallbackEnabled()) {
        return handleLocalAuthFallback(request, supabaseResponse);
      }
    }
  }

  const pathname = request.nextUrl.pathname;
  const isPublicPath = PUBLIC_PATHS.some((path) => pathname.startsWith(path));

  if (!user && !isPublicPath) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = '/login';
    loginUrl.searchParams.set('next', pathname);
    return NextResponse.redirect(loginUrl);
  }

  if (user && pathname === '/login') {
    const homeUrl = request.nextUrl.clone();
    homeUrl.pathname = '/';
    return NextResponse.redirect(homeUrl);
  }

  supabaseResponse.headers.set('x-murasu-db-mode', 'supabase');
  return supabaseResponse;
}
