'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { z } from 'zod';
import { ArrowRight, Eye, EyeOff, Globe, HelpCircle, Loader2, Lock, Mail, MessageCircle, User, X } from 'lucide-react';
import { MurasuLogo } from '@/components/brand/murasu-logo';
import { ThemeToggle } from '@/components/layout/theme-toggle';
import { useToast } from '@/components/ui/toast-provider';
import { registerAccount } from '@/lib/actions/auth';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/client';
import { vibeFeedback } from '@/lib/vibe-feedback';

const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid work email address.'),
  password: z.string().min(8, 'Password must be at least 8 characters.'),
});

const registerSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Enter your full name.'),
    email: z.string().trim().email('Enter a valid work email address.'),
    password: z.string().min(8, 'Password must be at least 8 characters.'),
    confirmPassword: z.string().min(8, 'Confirm your password.'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword'],
  });

export default function LoginPage() {
  const router = useRouter();
  const toast = useToast();
  const [mode, setMode] = useState<'signin' | 'register'>('signin');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; text: string } | null>(null);
  const [localFallback, setLocalFallback] = useState<{
    active: boolean;
    reason: string | null;
    defaultAdminEmail: string | null;
  }>({ active: false, reason: null, defaultAdminEmail: null });

  const supabaseReady = isSupabaseConfigured();

  useEffect(() => {
    let cancelled = false;
    fetch('/api/auth/local', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((json: { fallbackActive?: boolean; reason?: string | null; defaultAdminEmail?: string | null } | null) => {
        if (!cancelled && json?.fallbackActive) {
          setLocalFallback({
            active: true,
            reason: json.reason ?? null,
            defaultAdminEmail: json.defaultAdminEmail ?? null,
          });
        }
      })
      .catch(() => {
        // Ignore status check error
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function signInViaLocalFallback(
    targetEmail: string,
    targetPassword: string,
    forceProbe = false
  ): Promise<{ ok: boolean; error?: string }> {
    const res = await fetch('/api/auth/local', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'signin',
        email: targetEmail,
        password: targetPassword,
        forceProbe,
      }),
    });
    const json = (await res.json().catch(() => ({}))) as { error?: string; success?: boolean };
    if (!res.ok || !json.success) {
      return { ok: false, error: json.error ?? 'Local fallback sign-in failed.' };
    }
    return { ok: true };
  }

  function switchMode(nextMode: 'signin' | 'register') {
    vibeFeedback.playPop();
    vibeFeedback.triggerHaptic(8);
    setMode(nextMode);
    setFeedback(null);
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFeedback(null);

    if (!supabaseReady && !localFallback.active) {
      // Probe local fallback availability on submit if Supabase env is absent
      const res = await fetch('/api/auth/local', { cache: 'no-store' }).catch(() => null);
      const status = (res && res.ok ? await res.json().catch(() => null) : null) as {
        fallbackActive?: boolean;
      } | null;
      if (!status?.fallbackActive) {
        setFeedback({
          type: 'error',
          text: 'Supabase is not configured yet and local fallback is disabled. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY to .env.local.',
        });
        return;
      }
    }

    if (mode === 'register') {
      const parsed = registerSchema.safeParse({ fullName, email, password, confirmPassword });
      if (!parsed.success) {
        setFeedback({ type: 'error', text: parsed.error.issues[0]?.message ?? 'Invalid registration details.' });
        return;
      }

      setIsLoading(true);
      try {
        const result = await registerAccount(parsed.data);
        if (result.error) {
          setFeedback({ type: 'error', text: result.error });
          toast.error(result.error);
          return;
        }

        if (result.requiresEmailConfirmation) {
          const msg = result.message ?? 'Account created! Check your email to confirm before signing in.';
          setFeedback({ type: 'success', text: msg });
          toast.info(msg);
          setPassword('');
          setConfirmPassword('');
          setMode('signin');
          return;
        }

        const successMsg = result.message ?? 'Account created. Signing you in...';
        setFeedback({ type: 'success', text: successMsg });
        toast.success(successMsg);

        if (result.usedLocalFallback || localFallback.active || !supabaseReady) {
          const localRes = await signInViaLocalFallback(parsed.data.email, parsed.data.password);
          if (!localRes.ok) {
            setFeedback({
              type: 'success',
              text: 'Account created locally! Please sign in with your new credentials.',
            });
            setMode('signin');
            return;
          }
          router.push('/');
          router.refresh();
          return;
        }

        const supabase = createClient();
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: parsed.data.email,
          password: parsed.data.password,
        });

        if (signInError) {
          setFeedback({
            type: 'success',
            text: 'Account created! Please sign in with your new credentials.',
          });
          setMode('signin');
          return;
        }

        router.push('/');
        router.refresh();
      } catch {
        setFeedback({ type: 'error', text: 'Unable to complete registration. Please try again.' });
      } finally {
        setIsLoading(false);
      }
      return;
    }

    const parsed = loginSchema.safeParse({ email, password });
    if (!parsed.success) {
      setFeedback({ type: 'error', text: parsed.error.issues[0]?.message ?? 'Invalid credentials.' });
      return;
    }

    setIsLoading(true);
    try {
      if (localFallback.active || !supabaseReady) {
        const localRes = await signInViaLocalFallback(parsed.data.email, parsed.data.password);
        if (!localRes.ok) {
          setFeedback({ type: 'error', text: localRes.error ?? 'Invalid credentials.' });
          toast.error(localRes.error ?? 'Invalid credentials.');
          return;
        }
        setFeedback({ type: 'success', text: 'Signed in via Local Fallback DB. Loading console...' });
        toast.success('Signed in (Local Fallback Mode)');
        router.push('/');
        router.refresh();
        return;
      }

      const supabase = createClient();
      const { error } = await supabase.auth.signInWithPassword({
        email: parsed.data.email,
        password: parsed.data.password,
      });

      if (error) {
        const isNetworkErr = /fetch failed|failed to fetch|network|timeout|502|503|504/i.test(
          error.message
        );
        if (isNetworkErr) {
          const localRes = await signInViaLocalFallback(
            parsed.data.email,
            parsed.data.password,
            true
          );
          if (localRes.ok) {
            setFeedback({
              type: 'success',
              text: 'Supabase unreachable — signed in via Local Fallback DB.',
            });
            toast.success('Signed in (Local Fallback Mode)');
            router.push('/');
            router.refresh();
            return;
          }
        }
        setFeedback({ type: 'error', text: error.message });
        toast.error(error.message);
        return;
      }

      setFeedback({ type: 'success', text: 'Authenticated. Loading MIN MURASU Growth Console...' });
      toast.success('Welcome back to MIN MURASU CRM!');
      router.push('/');
      router.refresh();
    } catch {
      // Browser fetch to Supabase threw (e.g., offline / DNS / CORS on paused project) -> try local fallback.
      const localRes = await signInViaLocalFallback(parsed.data.email, parsed.data.password, true).catch(
        () => ({ ok: false, error: 'Unable to reach authentication service. Please try again.' })
      );
      if (localRes.ok) {
        setFeedback({
          type: 'success',
          text: 'Supabase unreachable — signed in via Local Fallback DB.',
        });
        toast.success('Signed in (Local Fallback Mode)');
        router.push('/');
        router.refresh();
        return;
      }
      setFeedback({
        type: 'error',
        text: localRes.error ?? 'Unable to reach authentication service. Please try again.',
      });
    } finally {
      setIsLoading(false);
    }
  }

  async function handleGoogleSSO() {
    setFeedback(null);
    if (!supabaseReady) {
      setFeedback({
        type: 'error',
        text: 'Configure Supabase environment variables before using Google Workspace SSO.',
      });
      return;
    }

    const supabase = createClient();
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${window.location.origin}/auth/callback`,
      },
    });

    if (error) {
      setFeedback({ type: 'error', text: error.message });
    }
  }

  return (
    <div className="min-h-screen relative overflow-hidden">
      {/* Subtle geometric grid & brand ambient glow */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden">
        <div className="absolute inset-0 bg-brand-grid" />
        <div className="absolute -top-40 left-1/3 w-[680px] h-[340px] rounded-full bg-brand-blue/12 blur-3xl" />
        <div className="absolute bottom-0 right-0 w-[460px] h-[300px] rounded-full bg-brand-orange/10 blur-3xl" />
      </div>

      {/* Theme Toggle */}
      <div className="fixed top-4 right-4 z-20">
        <ThemeToggle />
      </div>

      <main className="relative z-10 min-h-screen flex items-center justify-center px-4 py-10 sm:px-6 lg:px-8">
        <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          {/* Left Column: MIN MURASU Agency Positioning */}
          <section className="hidden lg:flex lg:col-span-6 flex-col justify-between space-y-8 pr-4">
            <div className="space-y-6">
              <MurasuLogo size="lg" />

              <div className="space-y-3">
                <div className="inline-flex items-center gap-2 rounded-full border border-brand-whatsapp/30 bg-brand-whatsapp/10 px-3 py-1 text-xs font-medium text-emerald-700 dark:text-brand-whatsapp">
                  <span className="h-2 w-2 rounded-full bg-brand-whatsapp animate-pulse" />
                  Real-Time Campaign &amp; WhatsApp CRM Sync Active
                </div>
                <h1 className="font-display text-4xl font-extrabold tracking-tight text-brand-navy dark:text-white leading-[1.15]">
                  Turn Digital Attention Into Business Growth.
                </h1>
                <p className="text-sm leading-relaxed text-brand-slate dark:text-slate-300">
                  Sign in to your client growth console to monitor live campaign ROI, qualified lead pipelines, SEO/GEO rankings, and automated WhatsApp conversions.
                </p>
              </div>
            </div>

            <div className="rounded-2xl overflow-hidden border border-slate-200 dark:border-white/15 bg-white/80 dark:bg-brand-navy-surface/80 shadow-lg">
              <img
                src="/brand/min-murasu-banner.png"
                alt="MIN MURASU — The Digital Drum"
                className="w-full h-36 object-cover"
              />
            </div>

            <div className="grid grid-cols-2 gap-4 pt-1">
              <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-white/80 dark:bg-brand-navy-surface/80 backdrop-blur p-4">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-brand-blue">Growth Stack</p>
                <p className="mt-1 font-display text-sm font-bold text-brand-navy dark:text-white">
                  SEO · GEO · Meta &amp; Google Ads
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-white/80 dark:bg-brand-navy-surface/80 backdrop-blur p-4">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-brand-orange">Core Promise</p>
                <p className="mt-1 font-display text-sm font-bold text-brand-navy dark:text-white">
                  Zero Fabricated Proof
                </p>
              </div>
            </div>
          </section>

          {/* Right Column: Login Card */}
          <section className="lg:col-span-6 w-full max-w-md mx-auto">
            <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-brand-navy/95 backdrop-blur-xl shadow-xl shadow-brand-navy/10 dark:shadow-black/50 p-6 sm:p-8">
              <div className="flex lg:hidden justify-center mb-6">
                <MurasuLogo size="md" subtitle="minmurasu.digital" />
              </div>

              <div className="space-y-1.5 mb-5">
                <h2 className="font-display text-xl font-bold tracking-tight text-brand-navy dark:text-white">
                  {mode === 'register' ? 'Create Your Account' : 'Client & Growth Portal'}
                </h2>
                <p className="text-sm text-brand-slate dark:text-slate-300">
                  {mode === 'register'
                    ? 'Register to access the MIN MURASU Growth Console.'
                    : 'Sign in to view your campaigns, leads, and ROI telemetry.'}
                </p>
              </div>

              {localFallback.active && (
                <div className="mb-4 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-300 space-y-1">
                  <p className="font-semibold">Local Fallback DB Active (Supabase Offline)</p>
                  <p className="opacity-90">
                    Sign in with a local account{localFallback.defaultAdminEmail ? ` (default: ${localFallback.defaultAdminEmail})` : ''} or create one locally.
                  </p>
                </div>
              )}

              {/* Sign In / Register Switcher */}
              <div
                role="tablist"
                aria-label="Authentication mode"
                className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 dark:bg-brand-navy-dark/80 p-1 mb-5 border border-slate-200/80 dark:border-white/10"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'signin'}
                  onClick={() => switchMode('signin')}
                  className={`rounded-lg py-2 text-xs font-semibold transition cursor-pointer ${
                    mode === 'signin'
                      ? 'bg-white dark:bg-brand-navy-surface text-brand-navy dark:text-white shadow-xs'
                      : 'text-brand-slate dark:text-slate-400 hover:text-brand-navy dark:hover:text-white'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'register'}
                  onClick={() => switchMode('register')}
                  className={`rounded-lg py-2 text-xs font-semibold transition cursor-pointer ${
                    mode === 'register'
                      ? 'bg-white dark:bg-brand-navy-surface text-brand-navy dark:text-white shadow-xs'
                      : 'text-brand-slate dark:text-slate-400 hover:text-brand-navy dark:hover:text-white'
                  }`}
                >
                  Create Account
                </button>
              </div>

              <form onSubmit={handleSubmit} className="space-y-4" noValidate>
                {mode === 'register' && (
                  <div className="space-y-1.5">
                    <label
                      htmlFor="fullName"
                      className="block text-xs font-semibold uppercase tracking-wider text-brand-slate dark:text-slate-300"
                    >
                      Full Name
                    </label>
                    <div className="relative">
                      <User className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="fullName"
                        name="fullName"
                        type="text"
                        autoComplete="name"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        required
                        placeholder="Karthik Subramanian"
                        className="block w-full rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-brand-navy-dark/80 pl-10 pr-4 py-2.5 text-sm text-brand-navy dark:text-white placeholder-slate-400 focus:border-brand-blue focus:outline-none focus:ring-2 focus:ring-brand-blue/25 transition"
                      />
                    </div>
                  </div>
                )}

                <div className="space-y-1.5">
                  <label
                    htmlFor="email"
                    className="block text-xs font-semibold uppercase tracking-wider text-brand-slate dark:text-slate-300"
                  >
                    Work Email
                  </label>
                  <div className="relative">
                    <Mail className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="email"
                      name="email"
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                      placeholder="you@company.com"
                      className="block w-full rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-brand-navy-dark/80 pl-10 pr-4 py-2.5 text-sm text-brand-navy dark:text-white placeholder-slate-400 focus:border-brand-blue focus:outline-none focus:ring-2 focus:ring-brand-blue/25 transition"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="password"
                    className="block text-xs font-semibold uppercase tracking-wider text-brand-slate dark:text-slate-300"
                  >
                    Password
                  </label>
                  <div className="relative">
                    <Lock className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="password"
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      placeholder="••••••••••••••••"
                      className="block w-full rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-brand-navy-dark/80 pl-10 pr-11 py-2.5 text-sm text-brand-navy dark:text-white placeholder-slate-400 focus:border-brand-blue focus:outline-none focus:ring-2 focus:ring-brand-blue/25 transition"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute inset-y-0 right-0 flex items-center pr-3.5 text-slate-400 hover:text-brand-navy dark:hover:text-white transition cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                {mode === 'register' && (
                  <div className="space-y-1.5">
                    <label
                      htmlFor="confirmPassword"
                      className="block text-xs font-semibold uppercase tracking-wider text-brand-slate dark:text-slate-300"
                    >
                      Confirm Password
                    </label>
                    <div className="relative">
                      <Lock className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="confirmPassword"
                        name="confirmPassword"
                        type={showConfirmPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        required
                        placeholder="••••••••••••••••"
                        className="block w-full rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-brand-navy-dark/80 pl-10 pr-11 py-2.5 text-sm text-brand-navy dark:text-white placeholder-slate-400 focus:border-brand-blue focus:outline-none focus:ring-2 focus:ring-brand-blue/25 transition"
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword((prev) => !prev)}
                        aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                        className="absolute inset-y-0 right-0 flex items-center pr-3.5 text-slate-400 hover:text-brand-navy dark:hover:text-white transition cursor-pointer"
                      >
                        {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                )}

                {mode === 'signin' && (
                  <div className="flex items-center justify-between pt-0.5">
                    <label htmlFor="remember" className="inline-flex items-center gap-2.5 cursor-pointer select-none">
                      <input
                        id="remember"
                        name="remember"
                        type="checkbox"
                        checked={rememberMe}
                        onChange={(e) => setRememberMe(e.target.checked)}
                        className="h-4 w-4 rounded border-slate-300 dark:border-white/20 accent-[#F58220] cursor-pointer"
                      />
                      <span className="text-sm text-brand-slate dark:text-slate-300">Remember me</span>
                    </label>

                    <Link href="/forgot-password" className="text-sm font-semibold text-brand-blue hover:underline">
                      Forgot password?
                    </Link>
                  </div>
                )}

                {feedback && (
                  <p
                    role="alert"
                    className={`text-xs font-medium rounded-lg px-3 py-2 border ${
                      feedback.type === 'error'
                        ? 'border-rose-500/30 bg-rose-500/10 text-rose-500'
                        : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {feedback.text}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={isLoading}
                  className="btn-brand-primary w-full inline-flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm disabled:opacity-60 cursor-pointer"
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>{mode === 'register' ? 'Creating Account...' : 'Signing In...'}</span>
                    </>
                  ) : (
                    <>
                      <span>{mode === 'register' ? 'Create Account' : 'Sign In to Growth Console'}</span>
                      <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </button>
              </form>

              <div className="mt-6">
                <div className="relative flex items-center justify-center">
                  <div className="w-full border-t border-slate-200 dark:border-white/10" />
                  <span className="bg-white dark:bg-brand-navy px-3 text-[11px] font-medium uppercase tracking-wider text-slate-400 shrink-0">
                    Or continue with
                  </span>
                  <div className="w-full border-t border-slate-200 dark:border-white/10" />
                </div>

                <button
                  type="button"
                  onClick={handleGoogleSSO}
                  className="mt-4 w-full inline-flex items-center justify-center gap-2.5 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-brand-navy-dark/60 hover:bg-slate-100 dark:hover:bg-brand-navy-surface px-4 py-2.5 text-sm font-medium text-brand-navy dark:text-white transition cursor-pointer"
                >
                  <Globe className="h-4 w-4 text-brand-blue" />
                  <span>Google Workspace / Client SSO</span>
                </button>
              </div>

              <div className="mt-6 pt-5 border-t border-slate-200/80 dark:border-white/10 flex items-center justify-between text-xs text-brand-slate dark:text-slate-400">
                <button
                  type="button"
                  onClick={() => setOnboardingOpen(true)}
                  className="inline-flex items-center gap-1.5 font-medium text-brand-blue hover:underline cursor-pointer"
                >
                  <HelpCircle className="h-3.5 w-3.5" />
                  <span>Need onboarding help?</span>
                </button>
                <a
                  href="https://wa.me/919486772206?text=Hi%20MIN%20MURASU%2C%20I%20need%20onboarding%20help%20for%20the%20CRM%20Portal."
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 font-semibold text-emerald-600 dark:text-brand-whatsapp hover:underline"
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-brand-whatsapp" />
                  WhatsApp Desk
                </a>
              </div>
            </div>
          </section>
        </div>
      </main>

      {onboardingOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <div className="bg-white dark:bg-brand-navy rounded-2xl border border-slate-200 dark:border-white/15 shadow-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-brand-navy dark:text-white">
                Onboarding &amp; Portal Access
              </h3>
              <button
                type="button"
                onClick={() => setOnboardingOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-white cursor-pointer"
                aria-label="Close onboarding help"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs leading-relaxed text-brand-slate dark:text-slate-300">
              <p>
                <strong>Client Accounts:</strong> Your MIN MURASU Account Manager provisions your portal login and scopes it to your organization&apos;s campaigns, leads, and reports.
              </p>
              <p>
                <strong>Agency Team Members:</strong> Sign in with your work email or Google Workspace SSO, then ask a Super Admin to assign your role under <em>Administration → Team Members</em>.
              </p>
            </div>

            <div className="pt-2 flex flex-col sm:flex-row gap-2.5">
              <a
                href="https://wa.me/919486772206?text=Hi%20MIN%20MURASU%2C%20I%20need%20onboarding%20help%20for%20the%20CRM%20Portal."
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-brand-whatsapp hover:opacity-95 px-4 py-2.5 text-xs font-bold text-white transition"
              >
                <MessageCircle className="h-4 w-4" />
                Chat on WhatsApp
              </a>
              <a
                href="mailto:minmurasu.digital@gmail.com?subject=MIN%20MURASU%20CRM%20Onboarding%20Help"
                className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-white/15 px-4 py-2.5 text-xs font-semibold text-brand-navy dark:text-white hover:border-brand-blue transition"
              >
                <Mail className="h-4 w-4 text-brand-blue" />
                Email Support
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
