'use client';

import { useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { HardDrive } from 'lucide-react';
import { Sidebar } from '@/components/layout/sidebar';
import { Topbar } from '@/components/layout/topbar';
import { MobileBottomNav } from '@/components/layout/mobile-bottom-nav';
import type { UserRole } from '@/lib/auth/rbac';

interface DashboardShellProps {
  children: React.ReactNode;
  userRole: UserRole;
  userName: string;
  clients: { id: string; name: string }[];
  unreadNotifications: number;
  fallbackActive?: boolean;
  fallbackReason?: string | null;
}

export function DashboardShell({
  children,
  userRole,
  userName,
  clients,
  unreadNotifications,
  fallbackActive = false,
  fallbackReason = null,
}: DashboardShellProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const router = useRouter();
  const searchParams = useSearchParams();

  const selectedClientId = searchParams.get('clientId') ?? 'all';
  const [searchQuery, setSearchQuery] = useState(searchParams.get('q') ?? '');

  function handleClientChange(clientId: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (clientId === 'all') {
      params.delete('clientId');
    } else {
      params.set('clientId', clientId);
    }
    router.push(`?${params.toString()}`);
  }

  function handleSearchChange(q: string) {
    setSearchQuery(q);
    const params = new URLSearchParams(searchParams.toString());
    if (!q.trim()) {
      params.delete('q');
    } else {
      params.set('q', q.trim());
    }
    router.replace(`?${params.toString()}`);
  }

  return (
    <div className="h-screen overflow-hidden flex">
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-900/50 backdrop-blur-xs lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <Sidebar
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        userRole={userRole}
        userName={userName}
      />

      <div className="flex-1 flex flex-col min-w-0 h-full overflow-y-auto">
        <Topbar
          onOpenSidebar={() => setSidebarOpen(true)}
          clients={clients}
          selectedClientId={selectedClientId}
          onClientChange={handleClientChange}
          searchQuery={searchQuery}
          onSearchChange={handleSearchChange}
          unreadNotifications={unreadNotifications}
        />

        {fallbackActive && (
          <div
            role="status"
            className="bg-amber-500/12 border-b border-amber-500/30 px-4 sm:px-6 py-2 flex items-center justify-between gap-3 text-xs text-amber-900 dark:text-amber-200"
          >
            <div className="flex items-center gap-2 min-w-0">
              <HardDrive className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
              <span className="font-semibold shrink-0">Local Fallback DB Active</span>
              <span className="truncate opacity-85">
                Supabase is unreachable{fallbackReason ? ` (${fallbackReason})` : ''}. Reads &amp; writes are persisted locally until Supabase recovers.
              </span>
            </div>
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6 lg:p-8 pb-24 lg:pb-8 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>

      <MobileBottomNav onOpenSidebar={() => setSidebarOpen(true)} />
    </div>
  );
}
