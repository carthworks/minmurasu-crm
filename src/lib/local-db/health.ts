export interface SupabaseHealthSnapshot {
  configured: boolean;
  reachable: boolean;
  fallbackEnabled: boolean;
  fallbackForced: boolean;
  fallbackActive: boolean;
  reason: string | null;
  checkedAt: string | null;
}

interface HealthState {
  reachable: boolean | null;
  checkedAtMs: number;
  reason: string | null;
}

const HEALTHY_TTL_MS = 30_000;
const UNHEALTHY_TTL_MS = 15_000;
const PROBE_TIMEOUT_MS = 2_500;

const state: HealthState = {
  reachable: null,
  checkedAtMs: 0,
  reason: null,
};

let inflightProbe: Promise<boolean> | null = null;

export function getSupabaseEnvKey(): string | undefined {
  return (
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  );
}

export function hasSupabaseEnv(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && getSupabaseEnvKey());
}

/**
 * Local fallback is enabled by default ('auto') so the app stays operational
 * when Supabase is unreachable or unconfigured.
 * Set LOCAL_DB_FALLBACK=off to disable fallback, or LOCAL_DB_FALLBACK=force to
 * always use the local database.
 */
export function isLocalFallbackEnabled(): boolean {
  const mode = (process.env.LOCAL_DB_FALLBACK ?? 'auto').trim().toLowerCase();
  return mode !== 'off' && mode !== 'false' && mode !== '0';
}

export function isLocalFallbackForced(): boolean {
  const mode = (process.env.LOCAL_DB_FALLBACK ?? 'auto').trim().toLowerCase();
  return mode === 'force' || mode === 'true' || mode === '1';
}

export function isSupabaseNetworkError(err: unknown): boolean {
  if (!err) return false;
  const msg =
    typeof err === 'string'
      ? err
      : err instanceof Error
        ? `${err.name} ${err.message} ${String((err as { cause?: unknown }).cause ?? '')}`
        : typeof err === 'object' && 'message' in err
          ? String((err as { message?: unknown }).message ?? '')
          : String(err);

  return /fetch failed|enotfound|econnrefused|econnreset|etimedout|ehostunreach|network|abort|timeout|socket hang up|502|503|504|520|521|522|523|524|525|526|540/i.test(
    msg
  );
}

export function isOutageStatus(status: number): boolean {
  return (
    status === 502 ||
    status === 503 ||
    status === 504 ||
    (status >= 520 && status <= 526) ||
    status === 540
  );
}

export function markSupabaseDown(reason: string): void {
  state.reachable = false;
  state.checkedAtMs = Date.now();
  state.reason = reason;
}

export function markSupabaseUp(): void {
  state.reachable = true;
  state.checkedAtMs = Date.now();
  state.reason = null;
}

export function resetHealthStateForTests(): void {
  state.reachable = null;
  state.checkedAtMs = 0;
  state.reason = null;
  inflightProbe = null;
}

/**
 * Returns true if Supabase is configured and reachable; false when unconfigured,
 * forced to local mode, or unreachable (tripping the circuit breaker).
 */
export async function checkSupabaseAvailable(options?: { force?: boolean }): Promise<boolean> {
  if (isLocalFallbackForced()) {
    state.reachable = false;
    state.reason = 'LOCAL_DB_FALLBACK=force';
    state.checkedAtMs = Date.now();
    return false;
  }

  if (!hasSupabaseEnv()) {
    state.reachable = false;
    state.reason = 'Supabase environment variables are not configured';
    state.checkedAtMs = Date.now();
    return false;
  }

  const now = Date.now();
  if (!options?.force && state.reachable !== null) {
    const ttl = state.reachable ? HEALTHY_TTL_MS : UNHEALTHY_TTL_MS;
    if (now - state.checkedAtMs < ttl) {
      return state.reachable;
    }
  }

  if (inflightProbe) return inflightProbe;

  inflightProbe = (async () => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL!.replace(/\/$/, '');
    const key = getSupabaseEnvKey()!;

    try {
      const res = await fetch(`${url}/auth/v1/health`, {
        method: 'GET',
        headers: { apikey: key },
        cache: 'no-store',
        signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
      });

      if (isOutageStatus(res.status)) {
        markSupabaseDown(`Supabase returned HTTP ${res.status}`);
        return false;
      }

      markSupabaseUp();
      return true;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Network error';
      markSupabaseDown(`Supabase unreachable: ${message}`);
      return false;
    } finally {
      inflightProbe = null;
    }
  })();

  return inflightProbe;
}

export function getSupabaseHealthSnapshot(): SupabaseHealthSnapshot {
  const configured = hasSupabaseEnv();
  const fallbackEnabled = isLocalFallbackEnabled();
  const fallbackForced = isLocalFallbackForced();
  const reachable = configured && !fallbackForced && state.reachable === true;
  const fallbackActive =
    fallbackEnabled && (fallbackForced || !configured || state.reachable === false);

  return {
    configured,
    reachable,
    fallbackEnabled,
    fallbackForced,
    fallbackActive,
    reason: state.reason,
    checkedAt: state.checkedAtMs ? new Date(state.checkedAtMs).toISOString() : null,
  };
}

/**
 * Wraps fetch for Supabase clients so slow/hung connections fail fast
 * and immediately trip the circuit breaker into local fallback mode.
 */
export function createMonitoredFetch(timeoutMs = 5_000): typeof fetch {
  return async (input, init) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    const onOuterAbort = () => controller.abort();
    init?.signal?.addEventListener('abort', onOuterAbort, { once: true });

    try {
      const res = await fetch(input, { ...init, signal: controller.signal });
      if (isOutageStatus(res.status)) {
        markSupabaseDown(`Supabase returned HTTP ${res.status}`);
      } else {
        markSupabaseUp();
      }
      return res;
    } catch (err) {
      if (isSupabaseNetworkError(err)) {
        const msg = err instanceof Error ? err.message : 'Network failure';
        markSupabaseDown(`Supabase request failed: ${msg}`);
      }
      throw err;
    } finally {
      clearTimeout(timer);
      init?.signal?.removeEventListener('abort', onOuterAbort);
    }
  };
}
