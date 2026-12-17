import { NextResponse } from 'next/server';
import {
  checkSupabaseAvailable,
  getSupabaseHealthSnapshot,
  isLocalFallbackEnabled,
} from '@/lib/local-db/health';
import { hasSupabaseEnv } from '@/lib/supabase/server';

export async function GET() {
  const supabaseReachable = await checkSupabaseAvailable();
  const snapshot = getSupabaseHealthSnapshot();
  const localFallbackActive = isLocalFallbackEnabled() && !supabaseReachable;

  return NextResponse.json({
    status: 'ok',
    service: 'minmurasu-crm',
    mode: localFallbackActive ? 'local-fallback' : 'supabase',
    supabaseConfigured: hasSupabaseEnv(),
    supabaseReachable,
    localFallbackActive,
    fallbackReason: localFallbackActive ? snapshot.reason : null,
    timestamp: new Date().toISOString(),
  });
}
