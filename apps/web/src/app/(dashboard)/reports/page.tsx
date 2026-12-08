'use client';

import { useEffect, useState } from 'react';
import {
  formatMinorUnits,
  VerificationStatus,
  type PaymentOrder,
  type PaymentSubmission,
  type Project,
} from '@trxverified/shared';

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

  const exportUrl = (format: 'csv' | 'xlsx') =>
    `/api/admin/reports/export?format=${format}${projectId ? `&projectId=${projectId}` : ''}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Reports &amp; Export</h1>
          <p className="text-sm text-[var(--text-muted)]">
            Provider-wise, project-wise, verified vs pending, and due payment summaries.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <select
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm"
          >
            <option value="">All Projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.project_name}
              </option>
            ))}
          </select>
          <a
            href={exportUrl('csv')}
            className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-semibold hover:bg-[var(--surface-muted)]"
          >
            Export CSV
          </a>
          <a
            href={exportUrl('xlsx')}
            className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-500"
          >
            Export Excel (.xlsx)
          </a>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <h2 className="text-base font-semibold">Provider-wise Breakdown</h2>
          <div className="mt-3 space-y-2 text-sm">
            {[...byProvider.entries()].map(([prov, stats]) => (
              <div key={prov} className="flex justify-between border-b border-[var(--border)] pb-2">
                <span>
                  {prov} ({stats.count} submissions)
                </span>
                <span className="font-semibold tabular-nums">
                  ৳ {formatMinorUnits(stats.verifiedMinor)}
                </span>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <h2 className="text-base font-semibold">Project-wise Breakdown</h2>
          <div className="mt-3 space-y-2 text-sm">
            {[...byProject.entries()].map(([id, stats]) => (
              <div key={id} className="flex justify-between border-b border-[var(--border)] pb-2">
                <span>
                  {stats.name} ({stats.count} submissions)
                </span>
                <span className="font-semibold tabular-nums">
                  ৳ {formatMinorUnits(stats.verifiedMinor)}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>

      <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
        <h2 className="text-base font-semibold">Due Payment Report</h2>
        <div className="mt-3 space-y-2 text-sm">
          {orders
            .filter((o) => o.due_amount > 0)
            .map((o) => (
              <div
                key={o.id}
                className="flex justify-between border-b border-[var(--border)] pb-2"
              >
                <span>
                  {o.order_reference} — {o.customer_name} ({o.payment_status})
                </span>
                <span className="font-semibold text-amber-500 tabular-nums">
                  Due: ৳ {formatMinorUnits(o.due_amount)}
                </span>
              </div>
            ))}
        </div>
      </section>
    </div>
  );
}
