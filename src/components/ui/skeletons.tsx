export function CardSkeleton() {
  return (
    <div className="p-5 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-brand-navy-surface/70 space-y-4 animate-shimmer">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-full bg-slate-200/80 dark:bg-white/10 shrink-0" />
        <div className="space-y-2 flex-1">
          <div className="h-3.5 w-1/3 rounded bg-slate-200/80 dark:bg-white/10" />
          <div className="h-2.5 w-1/4 rounded bg-slate-100 dark:bg-white/5" />
        </div>
      </div>
      <div className="space-y-2 pt-1">
        <div className="h-3 w-full rounded bg-slate-100 dark:bg-white/5" />
        <div className="h-3 w-4/5 rounded bg-slate-100 dark:bg-white/5" />
      </div>
      <div className="h-9 w-full rounded-xl bg-slate-100 dark:bg-white/5 mt-3" />
    </div>
  );
}

export function KpiGridSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="p-5 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-brand-navy-surface/70 space-y-3 animate-shimmer"
        >
          <div className="flex items-center justify-between">
            <div className="h-3 w-24 rounded bg-slate-200/80 dark:bg-white/10" />
            <div className="h-8 w-8 rounded-xl bg-slate-100 dark:bg-white/5" />
          </div>
          <div className="h-7 w-28 rounded-lg bg-slate-200/90 dark:bg-white/10" />
          <div className="h-2.5 w-36 rounded bg-slate-100 dark:bg-white/5" />
        </div>
      ))}
    </div>
  );
}

export function TableSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-brand-navy-surface/70 overflow-hidden animate-shimmer">
      <div className="px-5 py-4 border-b border-slate-200 dark:border-white/10 flex items-center justify-between">
        <div className="h-4 w-40 rounded bg-slate-200/80 dark:bg-white/10" />
        <div className="h-8 w-28 rounded-lg bg-slate-100 dark:bg-white/5" />
      </div>
      <div className="divide-y divide-slate-100 dark:divide-white/5">
        {Array.from({ length: rows }).map((_, idx) => (
          <div key={idx} className="px-5 py-3.5 flex items-center gap-4">
            <div className="h-8 w-8 rounded-full bg-slate-200/70 dark:bg-white/10 shrink-0" />
            <div className="h-3.5 flex-1 max-w-[200px] rounded bg-slate-200/70 dark:bg-white/10" />
            <div className="h-3.5 w-24 rounded bg-slate-100 dark:bg-white/5 hidden sm:block" />
            <div className="h-6 w-16 rounded-full bg-slate-100 dark:bg-white/5 ml-auto" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function DashboardSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading workspace">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="space-y-2 animate-shimmer">
          <div className="h-7 w-56 rounded-lg bg-slate-200/80 dark:bg-white/10" />
          <div className="h-3.5 w-80 max-w-full rounded bg-slate-100 dark:bg-white/5" />
        </div>
        <div className="h-10 w-36 rounded-xl bg-slate-200/80 dark:bg-white/10 animate-shimmer" />
      </div>

      <KpiGridSkeleton count={4} />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <CardSkeleton />
        <CardSkeleton />
      </div>

      <TableSkeleton rows={5} />
    </div>
  );
}
