'use client';

import { useEffect, useState } from 'react';
import {
  OrderPaymentStatus,
  VerificationStatus,
  type PaymentOrder,
  type PaymentSubmission,
  type Project,
} from '@trxverified/shared';
import { StatusBadge } from '@/components/StatusBadge';
import { LedgerTable, type LedgerColumn } from '@/components/ui/LedgerTable';
import { Toolbar } from '@/components/ui/Toolbar';
import { formatBdtLakh } from '@/lib/format-money';

export default function ReportsPage() {
  const [submissions, setSubmissions] = useState<PaymentSubmission[]>([]);
  const [orders, setOrders] = useState<PaymentOrder[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState('');

  useEffect(() => {
    Promise.all([
      fetch('/api/submissions?limit=200').then((r) => r.json()),
      fetch('/api/admin/orders').then((r) => r.json()),
      fetch('/api/admin/projects').then((r) => r.json()),
    ]).then(([s, o, p]) => {
      if (s.success) setSubmissions(s.data.items);
      if (o.success) setOrders(o.data.items);
      if (p.success) setProjects(p.data.items);
    });
  }, []);

  const filteredSubs = projectId
    ? submissions.filter((s) => s.project_id === projectId)
    : submissions;

  const byProvider = new Map<string, { count: number; verifiedMinor: number }>();
  for (const s of filteredSubs) {
    const entry = byProvider.get(s.provider) ?? { count: 0, verifiedMinor: 0 };
    entry.count += 1;
    if (s.verification_status === VerificationStatus.VERIFIED) {
      entry.verifiedMinor += s.submitted_amount;
    }
    byProvider.set(s.provider, entry);
  }

  const byProject = new Map<string, { name: string; count: number; verifiedMinor: number }>();
  const projectMap = new Map(projects.map((p) => [p.id, p.project_name]));
  for (const s of filteredSubs) {
    const entry = byProject.get(s.project_id) ?? {
      name: projectMap.get(s.project_id) ?? s.project_id,
      count: 0,
      verifiedMinor: 0,
    };
    entry.count += 1;
    if (s.verification_status === VerificationStatus.VERIFIED) {
      entry.verifiedMinor += s.submitted_amount;
    }
    byProject.set(s.project_id, entry);
  }

  const dueOrders = orders.filter(
    (o) =>
      o.due_amount > 0 &&
      o.payment_status !== OrderPaymentStatus.CANCELLED &&
      (!projectId || o.project_id === projectId)
  );
  const exportUrl = (format: 'csv' | 'xlsx') =>
    `/api/admin/reports/export?format=${format}${projectId ? `&projectId=${projectId}` : ''}`;

  const dueColumns: LedgerColumn<PaymentOrder>[] = [
    {
      key: 'ref',
      header: 'Order Reference',
      render: (o) => <span className="font-mono text-xs">{o.order_reference}</span>,
    },
    {
      key: 'customer',
      header: 'Customer',
      render: (o) => <span className="font-medium">{o.customer_name}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      render: (o) => <StatusBadge status={o.payment_status} />,
    },
    {
      key: 'due',
      header: 'Due Amount',
      align: 'right',
      render: (o) => (
        <span className="font-semibold tabular-nums text-amber-600 dark:text-amber-300">
          {formatBdtLakh(o.due_amount)}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <header className="trx-enter">
        <h1 className="text-2xl font-bold tracking-[-0.02em]">Reports &amp; Export</h1>
        <p className="text-sm text-[var(--text-muted)]">
          Provider-wise, project-wise, verified vs pending, and due payment summaries.
        </p>
      </header>

      <Toolbar
        actions={
          <>
            <a href={exportUrl('csv')} className="trx-btn px-4 py-2 text-xs">
              Export CSV
            </a>
            <a href={exportUrl('xlsx')} className="trx-cta px-4 py-2 text-xs">
              Export Excel (.xlsx)
            </a>
          </>
        }
      >
        <select
          value={projectId}
          onChange={(e) => setProjectId(e.target.value)}
          className="trx-input min-w-[220px] px-3 py-2 text-sm"
        >
          <option value="">All Projects</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.project_name}
            </option>
          ))}
        </select>
      </Toolbar>

      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <section className="trx-panel p-5">
          <h2 className="text-base font-semibold tracking-tight">Provider-wise Breakdown</h2>
          <div className="mt-3 divide-y divide-[var(--border)] text-sm">
            {[...byProvider.entries()].length === 0 ? (
              <p className="py-4 text-xs text-[var(--text-muted)]">No submission data yet.</p>
            ) : (
              [...byProvider.entries()].map(([prov, stats]) => (
                <div key={prov} className="flex items-center justify-between py-2.5">
                  <span>
                    <span className="font-mono text-xs font-semibold">{prov}</span>{' '}
                    <span className="text-xs text-[var(--text-muted)]">
                      ({stats.count} submissions)
                    </span>
                  </span>
                  <span className="font-semibold tabular-nums text-[var(--accent)]">
                    {formatBdtLakh(stats.verifiedMinor)}
                  </span>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="trx-panel p-5">
          <h2 className="text-base font-semibold tracking-tight">Project-wise Breakdown</h2>
          <div className="mt-3 divide-y divide-[var(--border)] text-sm">
            {[...byProject.entries()].length === 0 ? (
              <p className="py-4 text-xs text-[var(--text-muted)]">No project data yet.</p>
            ) : (
              [...byProject.entries()].map(([id, stats]) => (
                <div key={id} className="flex items-center justify-between py-2.5">
                  <span>
                    <span className="font-medium">{stats.name}</span>{' '}
                    <span className="text-xs text-[var(--text-muted)]">
                      ({stats.count} submissions)
                    </span>
                  </span>
                  <span className="font-semibold tabular-nums text-[var(--accent)]">
                    {formatBdtLakh(stats.verifiedMinor)}
                  </span>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      <section className="space-y-3">
        <h2 className="text-base font-semibold tracking-tight">Due Payment Report</h2>
        <LedgerTable
          columns={dueColumns}
          rows={dueOrders}
          rowKey={(o) => o.id}
          emptyText="All active orders are settled — zero due balances."
        />
      </section>
    </div>
  );
}
