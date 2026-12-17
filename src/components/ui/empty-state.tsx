'use client';

import type { ReactNode } from 'react';
import { Plus, Sparkles } from 'lucide-react';

interface EmptyStateProps {
  icon?: ReactNode;
  title?: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
}

export function EmptyState({
  icon,
  title = 'No items found',
  description = 'Get started by creating your first record or adjusting your active filters.',
  actionLabel = 'Create New',
  onAction,
}: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center text-center p-8 sm:p-10 border border-dashed border-slate-300 dark:border-white/15 rounded-2xl bg-slate-50/70 dark:bg-brand-navy-surface/40 max-w-md mx-auto my-6">
      <div className="w-12 h-12 rounded-2xl bg-brand-blue/10 dark:bg-brand-blue/15 border border-brand-blue/20 flex items-center justify-center text-brand-blue mb-4">
        {icon ?? <Sparkles className="h-5 w-5" />}
      </div>
      <h3 className="font-display text-base font-bold text-brand-navy dark:text-white">{title}</h3>
      <p className="text-xs sm:text-sm text-brand-slate dark:text-slate-400 mt-1.5 mb-5 max-w-xs leading-relaxed">
        {description}
      </p>
      {onAction && (
        <button
          type="button"
          onClick={onAction}
          className="btn-brand-primary inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          <span>{actionLabel}</span>
        </button>
      )}
    </div>
  );
}
