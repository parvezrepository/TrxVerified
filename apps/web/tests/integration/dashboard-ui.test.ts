import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  OrderPaymentStatus,
  SyncStatus,
  VerificationStatus,
} from '@trxverified/shared';

vi.mock('next/navigation', () => ({
  usePathname: () => '/submissions',
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({
    push: vi.fn(),
    refresh: vi.fn(),
    replace: vi.fn(),
    back: vi.fn(),
  }),
}));

vi.mock('@supabase/ssr', () => ({
  createBrowserClient: vi.fn(() => ({
    auth: {
      signInWithPassword: vi.fn(),
      signOut: vi.fn(),
    },
  })),
}));

// apps/web/tsconfig.json uses jsx: "preserve" without @vitejs/plugin-react in vitest,
// so Vitest transforms .tsx via classic React.createElement requiring globalThis.React.
(globalThis as { React?: typeof React }).React = React;

const { default: AdminLoginPage } = await import('@/app/(auth)/login/page');
const { default: IncomingTransactionsPage } = await import('@/app/(dashboard)/incoming/page');
const { default: OrdersPage } = await import('@/app/(dashboard)/orders/page');
const { default: DashboardOverviewPage } = await import('@/app/(dashboard)/page');
const { default: ProjectsAndDevicesPage } = await import('@/app/(dashboard)/projects/page');
const { default: ReportsPage } = await import('@/app/(dashboard)/reports/page');
const { default: ManualReviewPage } = await import('@/app/(dashboard)/review/page');
const { default: SubmissionsPage } = await import('@/app/(dashboard)/submissions/page');
const { default: SyncStatusPage } = await import('@/app/(dashboard)/sync/page');
const { default: PublicStatusPage } = await import('@/app/status/page');
const { DashboardShell } = await import('@/components/DashboardShell');
const { StatusBadge } = await import('@/components/StatusBadge');

describe('Phase 7 Dashboard UI Component & SSR Render Verification', () => {
  it('renders StatusBadge cleanly for every VerificationStatus, OrderPaymentStatus, and SyncStatus', () => {
    const allStatuses = [
      ...Object.values(VerificationStatus),
      ...Object.values(OrderPaymentStatus),
      ...Object.values(SyncStatus),
    ];

    for (const status of allStatuses) {
      const html = renderToStaticMarkup(React.createElement(StatusBadge, { status }));
      expect(html).toContain(status);
      expect(html).toContain('<span');
    }

    const customHtml = renderToStaticMarkup(
      React.createElement(StatusBadge, { status: 'VERIFIED', label: 'Synced: 4' })
    );
    expect(customHtml).toContain('Synced: 4');
  });

  it('renders DashboardShell with all 8 navigation links, active role, email, and Sign Out button', () => {
    const html = renderToStaticMarkup(
      React.createElement(DashboardShell, {
        adminEmail: 'ops-admin@trxverified.org',
        adminRole: 'admin',
        children: React.createElement('div', null, 'Child Panel Content'),
      })
    );

    const expectedRoutes = [
      'href="/"',
      'href="/submissions"',
      'href="/incoming"',
      'href="/review"',
      'href="/orders"',
      'href="/projects"',
      'href="/reports"',
      'href="/sync"',
    ];

    for (const route of expectedRoutes) {
      expect(html).toContain(route);
    }

    expect(html).toContain('TRXVERIFIED');
    expect(html).toContain('ops-admin@trxverified.org');
    expect(html).toContain('Role: admin');
    expect(html).toContain('Sign Out');
    expect(html).toContain('Child Panel Content');
  });

  it('renders AdminLoginPage with email/password inputs and Sign In submit button', () => {
    const html = renderToStaticMarkup(React.createElement(AdminLoginPage));
    expect(html).toContain('Admin Console Sign In');
    expect(html).toContain('type="email"');
    expect(html).toContain('type="password"');
    expect(html).toContain('Sign In');
  });

  it('renders all 8 Dashboard pages cleanly without runtime exceptions', () => {
    const pages: Array<{ name: string; component: () => React.ReactNode; expectedText: string }> = [
      {
        name: 'DashboardOverviewPage',
        component: DashboardOverviewPage,
        expectedText: 'Loading authoritative metrics...',
      },
      {
        name: 'SubmissionsPage',
        component: SubmissionsPage,
        expectedText: 'Submission Management',
      },
      {
        name: 'IncomingTransactionsPage',
        component: IncomingTransactionsPage,
        expectedText: 'Incoming Transactions',
      },
      {
        name: 'ManualReviewPage',
        component: ManualReviewPage,
        expectedText: 'Manual Review Queue',
      },
      {
        name: 'OrdersPage',
        component: OrdersPage,
        expectedText: 'Payment Orders',
      },
      {
        name: 'ProjectsAndDevicesPage',
        component: ProjectsAndDevicesPage,
        expectedText: 'Projects, Receiving Accounts &amp; Android Devices',
      },
      {
        name: 'ReportsPage',
        component: ReportsPage,
        expectedText: 'Reports &amp; Export',
      },
      {
        name: 'SyncStatusPage',
        component: SyncStatusPage,
        expectedText: 'Loading Google Sheets sync status...',
      },
    ];

    for (const page of pages) {
      const html = renderToStaticMarkup(React.createElement(page.component));
      expect(html.length, `${page.name} rendered empty HTML`).toBeGreaterThan(20);
      expect(html, `${page.name} missing expected heading/state`).toContain(page.expectedText);
    }

    const statusHtml = renderToStaticMarkup(React.createElement(PublicStatusPage));
    expect(statusHtml.length).toBeGreaterThan(20);
  });
});
