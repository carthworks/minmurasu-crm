'use client';

import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { Check, Info, Loader2, X } from 'lucide-react';
import { vibeFeedback } from '@/lib/vibe-feedback';

export type ToastType = 'success' | 'error' | 'info' | 'loading';

export interface Toast {
  id: string;
  type: ToastType;
  message: string;
  duration?: number;
}

interface ToastContextValue {
  addToast: (type: ToastType, message: string, duration?: number) => string;
  dismissToast: (id: string) => void;
  success: (message: string, duration?: number) => string;
  error: (message: string, duration?: number) => string;
  info: (message: string, duration?: number) => string;
  loading: (message: string) => string;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const badgeStyles: Record<ToastType, string> = {
  success: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
  error: 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30',
  info: 'bg-sky-500/15 text-sky-600 dark:text-sky-400 border-sky-500/30',
  loading: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30',
};

function ToastIcon({ type }: { type: ToastType }) {
  switch (type) {
    case 'success':
      return <Check className="h-3.5 w-3.5" />;
    case 'error':
      return <X className="h-3.5 w-3.5" />;
    case 'info':
      return <Info className="h-3.5 w-3.5" />;
    case 'loading':
      return <Loader2 className="h-3.5 w-3.5 animate-spin" />;
  }
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const addToast = useCallback(
    (type: ToastType, message: string, duration = 4000) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { id, type, message, duration }]);

      if (type === 'success') {
        vibeFeedback.playSuccess();
        vibeFeedback.triggerHaptic(10);
      } else if (type === 'error') {
        vibeFeedback.triggerHaptic([15, 30, 15]);
      } else if (type === 'info') {
        vibeFeedback.playPop();
      }

      if (type !== 'loading' && duration > 0) {
        window.setTimeout(() => {
          setToasts((prev) => prev.filter((t) => t.id !== id));
        }, duration);
      }

      return id;
    },
    []
  );

  const value = useMemo<ToastContextValue>(
    () => ({
      addToast,
      dismissToast,
      success: (message, duration) => addToast('success', message, duration),
      error: (message, duration) => addToast('error', message, duration ?? 5500),
      info: (message, duration) => addToast('info', message, duration),
      loading: (message) => addToast('loading', message, 0),
    }),
    [addToast, dismissToast]
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="false"
        className="fixed bottom-20 md:bottom-5 right-4 left-4 sm:left-auto z-[100] flex flex-col gap-2.5 sm:w-96 pointer-events-none"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            role="status"
            className="pointer-events-auto animate-vibe-toast flex items-center gap-3 px-4 py-3 rounded-xl backdrop-blur-md bg-white/95 dark:bg-brand-navy/95 text-brand-navy dark:text-slate-100 border border-slate-200 dark:border-white/15 shadow-xl shadow-brand-navy/15 dark:shadow-black/40"
          >
            <span
              className={`flex items-center justify-center w-6 h-6 rounded-full border shrink-0 ${badgeStyles[toast.type]}`}
            >
              <ToastIcon type={toast.type} />
            </span>
            <p className="text-xs sm:text-sm font-medium leading-snug pr-1 flex-1">{toast.message}</p>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              className="text-slate-400 hover:text-brand-navy dark:hover:text-white p-1 rounded-md transition-colors active:scale-90 cursor-pointer"
              aria-label="Dismiss notification"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return ctx;
}
