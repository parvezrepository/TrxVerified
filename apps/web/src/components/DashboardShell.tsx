'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { createBrowserClient } from '@supabase/ssr';
import {
  BarChart3,
  CheckSquare,
  Droplets,
  FileSpreadsheet,
  FolderKanban,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Receipt,
  RefreshCw,
  Smartphone,
  Sun,
  X,
} from 'lucide-react';
import { BrandLogo } from '@/components/ui/BrandLogo';
import {
  QUEUE_COUNT_EVENT,
  ThemeModeProvider,
  useThemeMode,
} from '@/components/ui/ThemeContext';
import { fetchDashboardSummaryCached } from '@/lib/client/summary-cache';

interface NavItem {
  href: string;
  label: string;
  icon: ReactNode;
  showQueueBadge?: boolean;
}

const OPERATIONS_NAV: NavItem[] = [
  { href: '/', label: 'Overview', icon: <LayoutDashboard className="h-4 w-4" /> },
  { href: '/submissions', label: 'Submissions', icon: <FileSpreadsheet className="h-4 w-4" /> },
  { href: '/incoming', label: 'Incoming Events', icon: <Smartphone className="h-4 w-4" /> },
  {
    href: '/review',
    label: 'Manual Review',
    icon: <CheckSquare className="h-4 w-4" />,
    showQueueBadge: true,
  },
];

const LEDGER_NAV: NavItem[] = [
  { href: '/orders', label: 'Payment Orders', icon: <Receipt className="h-4 w-4" /> },
  { href: '/projects', label: 'Projects & Devices', icon: <FolderKanban className="h-4 w-4" /> },
  { href: '/reports', label: 'Reports & Export', icon: <BarChart3 className="h-4 w-4" /> },
  { href: '/sync', label: 'Sheets Sync', icon: <RefreshCw className="h-4 w-4" /> },
];

function initialsFromEmail(email: string): string {
  const local = email.split('@')[0] ?? 'OP';
  return local.slice(0, 2).toUpperCase();
}

function DashboardShellInner({
  adminEmail,
  adminRole,
  children,
}: {
  adminEmail: string;
  adminRole: string;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { mode, isLiquid, calmDark, toggleMode, toggleCalmDark } = useThemeMode();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [reviewQueueCount, setReviewQueueCount] = useState<number>(0);

  useEffect(() => {
    let active = true;
    fetchDashboardSummaryCached()
      .then((j) => {
        if (active && j.success && j.data?.overview) {
          const ov = j.data.overview;
          setReviewQueueCount(
            (ov.needsReviewTransactions ?? 0) +
              (ov.duplicateTransactions ?? 0) +
              (ov.pendingTransactions ?? 0)
          );
        }
      })
      .catch(() => {
        // Keep 0 silently if offline
      });

    const onQueueEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<{ count?: number; delta?: number }>).detail;
      if (typeof detail?.count === 'number') {
        setReviewQueueCount(Math.max(0, detail.count));
      } else if (typeof detail?.delta === 'number') {
        setReviewQueueCount((prev) => Math.max(0, prev + detail.delta!));
      }
    };

    window.addEventListener(QUEUE_COUNT_EVENT, onQueueEvent);
    return () => {
      active = false;
      window.removeEventListener(QUEUE_COUNT_EVENT, onQueueEvent);
    };
  }, []);

  async function handleSignOut() {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (url && key) {
      const supabase = createBrowserClient(url, key);
      await supabase.auth.signOut();
    }
    router.push('/login');
    router.refresh();
  }

  const renderNavGroup = (title: string, items: NavItem[]) => (
    <div className="space-y-1">
      <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--text-faint)]">
        {title}
      </p>
      {items.map((item) => {
        const active = pathname === item.href;
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={() => setMobileOpen(false)}
            className={`group flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-sm font-medium transition-all duration-150 ${
              active
                ? 'bg-[var(--accent)]/15 text-[var(--accent)] border border-[var(--accent)]/30'
                : 'border border-transparent text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text)]'
            }`}
          >
            <span className="flex items-center gap-2.5 min-w-0">
              {item.icon}
              <span className="truncate">{item.label}</span>
            </span>
            {item.showQueueBadge && reviewQueueCount > 0 && (
              <span className="rounded-full border border-amber-500/40 bg-amber-500/18 px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-amber-700 dark:text-amber-200">
                {reviewQueueCount}
              </span>
            )}
          </Link>
        );
      })}
    </div>
  );

  return (
    <div className="relative min-h-screen text-[var(--text)]">
      {isLiquid && (
        <>
          <div className="liquid-sea" aria-hidden="true" />
          <div className="liquid-caustic liquid-caustic-a" aria-hidden="true" />
          <div className="liquid-caustic liquid-caustic-b" aria-hidden="true" />
        </>
      )}

      {/* Mobile Drawer Backdrop */}
      {mobileOpen && (
        <div
          onClick={() => setMobileOpen(false)}
          className="fixed inset-0 z-30 bg-black/50 backdrop-blur-sm lg:hidden"
          aria-hidden="true"
        />
      )}

      <div className="mx-auto flex min-h-screen max-w-[1600px] flex-col gap-4 p-3 sm:p-4 lg:flex-row lg:gap-5 lg:p-5">
        {/* Floating 248px Glass Sidebar */}
        <aside
          className={`trx-panel fixed inset-y-3 left-3 z-40 flex w-[248px] shrink-0 flex-col justify-between p-4 transition-transform duration-200 lg:sticky lg:top-5 lg:h-[calc(100vh-2.5rem)] lg:translate-x-0 ${
            mobileOpen ? 'translate-x-0' : '-translate-x-[280px]'
          }`}
        >
          <div className="space-y-5 overflow-y-auto pr-0.5">
            {/* Brand Header */}
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-3.5">
              <Link href="/" className="flex items-center gap-2.5">
                <BrandLogo className="h-6 w-6 shrink-0" />
                <div>
                  <span className="block text-sm font-bold tracking-tight">TRXVERIFIED</span>
                  <span className="block font-mono text-[10px] uppercase tracking-widest text-[var(--text-faint)]">
                    Recon Ledger
                  </span>
                </div>
              </Link>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--surface-muted)] lg:hidden"
                aria-label="Close navigation"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Live System Pill (pulse strictly on dot) */}
            <div className="trx-panel-sub flex items-center gap-2.5 px-3 py-2">
              <span className="relative flex h-2 w-2 shrink-0">
                <span className="trx-live-ring absolute inline-flex h-full w-full rounded-full bg-[var(--accent)]" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-[var(--accent)]" />
              </span>
              <span className="truncate font-mono text-[11px] font-medium text-[var(--text-muted)]">
                Sync Active · Receiver Online
              </span>
            </div>

            <nav className="space-y-5" aria-label="Primary navigation">
              {renderNavGroup('Operations', OPERATIONS_NAV)}
              {renderNavGroup('Ledger & Infrastructure', LEDGER_NAV)}
            </nav>
          </div>

          {/* Operator Footer */}
          <div className="mt-4 space-y-3 border-t border-[var(--border)] pt-3.5">
            {/* Calm / Liquid Theme Switcher */}
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={toggleMode}
                className="trx-btn flex-1 justify-between px-3 py-1.5 text-xs"
                aria-label="Switch UI theme between Calm and Liquid"
              >
                <span className="flex items-center gap-1.5">
                  <Droplets className="h-3.5 w-3.5 text-[var(--accent)]" />
                  <span>Theme</span>
                </span>
                <span className="font-mono text-[11px] font-semibold uppercase text-[var(--accent)]">
                  {mode === 'liquid' ? 'Liquid' : 'Calm'}
                </span>
              </button>

              {mode === 'calm' && (
                <button
                  type="button"
                  onClick={toggleCalmDark}
                  className="trx-btn px-2.5 py-1.5 text-xs"
                  aria-label="Toggle Calm Light or Dark mode"
                >
                  {calmDark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
                </button>
              )}
            </div>

            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--accent)]/40 bg-[var(--accent)]/15 font-mono text-xs font-semibold text-[var(--accent)]">
                {initialsFromEmail(adminEmail)}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate font-mono text-[11px] font-medium text-[var(--text)]">
                  {adminEmail}
                </p>
                <p className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                  Role: {adminRole}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleSignOut}
              className="trx-btn w-full py-1.5 text-xs"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </aside>

        {/* Main Column */}
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          {/* Mobile Top Bar */}
          <header className="trx-panel flex h-14 items-center justify-between px-4 lg:hidden">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                className="trx-btn p-2"
                aria-label="Open navigation"
              >
                <Menu className="h-4 w-4" />
              </button>
              <BrandLogo className="h-5 w-5" />
              <span className="text-sm font-bold tracking-tight">TRXVERIFIED</span>
            </div>

            <button
              type="button"
              onClick={toggleMode}
              className="trx-btn px-3 py-1 text-xs"
              aria-label="Toggle Calm or Liquid theme"
            >
              <Droplets className="h-3.5 w-3.5 text-[var(--accent)]" />
              <span className="font-mono uppercase">{mode}</span>
            </button>
          </header>

          <main className="min-w-0 flex-1 pb-6">{children}</main>
        </div>
      </div>
    </div>
  );
}

export function DashboardShell({
  adminEmail,
  adminRole,
  children,
}: {
  adminEmail: string;
  adminRole: string;
  children: ReactNode;
}) {
  return (
    <ThemeModeProvider>
      <DashboardShellInner adminEmail={adminEmail} adminRole={adminRole}>
        {children}
      </DashboardShellInner>
    </ThemeModeProvider>
  );
}
