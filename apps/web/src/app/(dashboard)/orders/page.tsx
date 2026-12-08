'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { formatMinorUnits, type PaymentOrder, type Project } from '@trxverified/shared';
import { StatusBadge } from '@/components/StatusBadge';

export default function OrdersPage() {
  const [orders, setOrders] = useState<PaymentOrder[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [orderReference, setOrderReference] = useState('');
  const [projectId, setProjectId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [totalAmount, setTotalAmount] = useState('');
  const [msg, setMsg] = useState<string | null>(null);

  const loadOrders = useCallback(async () => {
    const [oRes, pRes] = await Promise.all([
      fetch('/api/admin/orders').then((r) => r.json()),
      fetch('/api/admin/projects').then((r) => r.json()),
    ]);
    if (oRes.success) setOrders(oRes.data.items);
    if (pRes.success) {
      setProjects(pRes.data.items);
      if (!projectId && pRes.data.items.length > 0) setProjectId(pRes.data.items[0].id);
    }
  }, [projectId]);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setMsg(null);
    const res = await fetch('/api/admin/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderReference, projectId, customerName, totalAmount }),
    });
    const json = await res.json();
    if (json.success) {
      setOrderReference('');
      setCustomerName('');
      setTotalAmount('');
      setMsg('Payment order created.');
      loadOrders();
    } else {
      setMsg(json.error?.message ?? 'Failed to create order');
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Payment Orders</h1>
        <p className="text-sm text-[var(--text-muted)]">
          Multi-payment order reconciliation (UNPAID, PARTIALLY_PAID, PAID, OVERPAID).
        </p>
      </div>

      <form
        onSubmit={handleCreate}
        className="grid grid-cols-1 gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:grid-cols-5"
      >
        <input
          required
          value={orderReference}
          onChange={(e) => setOrderReference(e.target.value)}
          placeholder="Order Ref (e.g. ORD-1001)"
          className="rounded-lg border border-[var(--border)] bg-transparent px-3 py-2 text-sm"
        />
        <select
          value={projectId}
          onChange={(e) => setProjectId(e.target.value)}
          className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm"
        >
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.project_name}
            </option>
          ))}
        </select>
        <input
          required
          value={customerName}
          onChange={(e) => setCustomerName(e.target.value)}
          placeholder="Customer Name"
          className="rounded-lg border border-[var(--border)] bg-transparent px-3 py-2 text-sm"
        />
        <input
          required
          value={totalAmount}
          onChange={(e) => setTotalAmount(e.target.value)}
          placeholder="Expected Amount (BDT)"
          className="rounded-lg border border-[var(--border)] bg-transparent px-3 py-2 text-sm"
        />
        <button
          type="submit"
          className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-500"
        >
          Create Order
        </button>
        {msg && <p className="text-xs text-[var(--text-muted)] sm:col-span-5">{msg}</p>}
      </form>

      <div className="overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--surface)]">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-[var(--border)] bg-[var(--surface-muted)] text-xs uppercase text-[var(--text-muted)]">
            <tr>
              <th className="px-4 py-3">Order Reference</th>
              <th className="px-4 py-3">Customer</th>
              <th className="px-4 py-3">Expected</th>
              <th className="px-4 py-3">Verified</th>
              <th className="px-4 py-3">Due</th>
              <th className="px-4 py-3">Payment Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {orders.map((o) => (
              <tr key={o.id}>
                <td className="px-4 py-3 font-mono text-xs">{o.order_reference}</td>
                <td className="px-4 py-3">{o.customer_name}</td>
                <td className="px-4 py-3 tabular-nums">৳ {formatMinorUnits(o.total_amount)}</td>
                <td className="px-4 py-3 tabular-nums">৳ {formatMinorUnits(o.verified_amount)}</td>
                <td className="px-4 py-3 tabular-nums">৳ {formatMinorUnits(o.due_amount)}</td>
                <td className="px-4 py-3">
                  <StatusBadge status={o.payment_status} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
