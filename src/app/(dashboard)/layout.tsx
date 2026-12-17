import { Suspense } from 'react';
import { DashboardShell } from '@/components/layout/dashboard-shell';
import { DashboardSkeleton } from '@/components/ui/skeletons';
import { getShellData } from '@/lib/queries/dashboard';

async function DashboardShellLoader({ children }: { children: React.ReactNode }) {
  const data = await getShellData();

  return (
    <DashboardShell
      userRole={data.userRole}
      userName={data.userName}
      clients={data.clients}
      unreadNotifications={data.unreadNotifications}
      fallbackActive={data.fallbackActive}
      fallbackReason={data.fallbackReason}
    >
      {children}
    </DashboardShell>
  );
}

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-background p-4 sm:p-6 lg:p-8 max-w-[1440px] mx-auto">
          <DashboardSkeleton />
        </div>
      }
    >
      <DashboardShellLoader>{children}</DashboardShellLoader>
    </Suspense>
  );
}
