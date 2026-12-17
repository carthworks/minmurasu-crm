'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Briefcase, Home, Menu, MessageCircle, Plus } from 'lucide-react';
import { vibeFeedback } from '@/lib/vibe-feedback';

interface MobileBottomNavProps {
  onOpenSidebar: () => void;
}

export function MobileBottomNav({ onOpenSidebar }: MobileBottomNavProps) {
  const pathname = usePathname();

  const handleTap = () => {
    vibeFeedback.playPop();
    vibeFeedback.triggerHaptic(8);
  };

  const navItemClass = (active: boolean) =>
    `flex flex-col items-center justify-center gap-0.5 min-w-[52px] py-1 text-[11px] font-medium transition-all active:scale-90 ${
      active
        ? 'text-brand-orange'
        : 'text-brand-slate dark:text-slate-400 hover:text-brand-navy dark:hover:text-white'
    }`;

  return (
    <nav
      aria-label="Mobile quick navigation"
      className="lg:hidden fixed bottom-0 left-0 right-0 z-40 px-3 pt-2 pb-safe bg-white/90 dark:bg-brand-navy-dark/90 backdrop-blur-xl border-t border-slate-200/80 dark:border-white/10 flex items-center justify-around shadow-lg shadow-brand-navy/5"
    >
      <Link href="/" onClick={handleTap} className={navItemClass(pathname === '/')}>
        <Home className="h-5 w-5" />
        <span>Home</span>
      </Link>

      <Link
        href="/clients"
        onClick={handleTap}
        className={navItemClass(pathname.startsWith('/clients'))}
      >
        <Briefcase className="h-5 w-5" />
        <span>Clients</span>
      </Link>

      <Link
        href="/leads"
        onClick={handleTap}
        aria-label="Leads & Quick Add"
        className="flex items-center justify-center -mt-4 h-12 w-12 rounded-full btn-brand-primary shadow-lg shadow-brand-orange/35 active:scale-90"
      >
        <Plus className="h-5 w-5" />
      </Link>

      <Link
        href="/whatsapp"
        onClick={handleTap}
        className={navItemClass(pathname.startsWith('/whatsapp'))}
      >
        <MessageCircle className="h-5 w-5" />
        <span>WhatsApp</span>
      </Link>

      <button
        type="button"
        onClick={() => {
          handleTap();
          onOpenSidebar();
        }}
        className={navItemClass(false)}
        aria-label="Open full navigation menu"
      >
        <Menu className="h-5 w-5" />
        <span>Menu</span>
      </button>
    </nav>
  );
}
