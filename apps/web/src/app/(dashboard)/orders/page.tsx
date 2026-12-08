'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import type { PaymentOrder, Project } from '@trxverified/shared';
import { StatusBadge } from '@/components/StatusBadge';
import { LedgerTable, type LedgerColumn } from '@/components/ui/LedgerTable';
import { Toolbar } from '@/components/ui/Toolbar';
import { formatBdtLakh } from '@/lib/format-money';

export default function OrdersPage() {
  const [orders, setOrders] = useState<PaymentOrder[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [q, setQ] = useState('');
  const [orderReference, setOrderReference] = useState('');
  const [projectId, setProjectId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [totalAmount, setTotalAmount] = useState('');
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    const [oRes, pRes] = await Promise.all([
      fetch('/api/admin/orders').then((r) => r.json()),
      fetch('/api/admin/projects').then((r) => r.json()),
    ]);
    if (oRes.success) setOrders(oRes.data.items);
    if (pRes.success) {
      setProjects(pRes.data.items);
      if (!projectId && pRes.data.items.length > 0) setProjectId(pRes.data.items[0].id);
    }
    setLoading(false);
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

  const filteredOrders = useMemo(() => {
    const query = q.trim().toLowerCase();
    if (!query) return orders;
    return orders.filter(
      (o) =>
        o.order_reference.toLowerCase().includes(query) ||
        o.customer_name.toLowerCase().includes(query)
    );
  }, [orders, q]);

  const columns: LedgerColumn<PaymentOrder>[] = [
    {
      key: 'order_reference',
      header: 'Order Reference',
      render: (o) => <span className="font-mono text-xs">{o.order_reference}</span>,
    },
    {
      key: 'customer_name',
      header: 'Customer',
      render: (o) => <span className="font-medium">{o.customer_name}</span>,
    },
    {
      key: 'expected',
      header: 'Expected',
      align: 'right',
      render: (o) => <span className="tabular-nums">{formatBdtLakh(o.total_amount)}</span>,
    },
    {
      key: 'verified',
      header: 'Verified',
      align: 'right',
      render: (o) => (
        <span className="font-semibold tabular-nums text-[var(--accent)]">
          {formatBdtLakh(o.verified_amount)}
        </span>
      ),
    },
    {
      key: 'due',
      header: 'Due',
      align: 'right',
      render: (o) => <span className="tabular-nums">{formatBdtLakh(o.due_amount)}</span>,
    },
    {
      key: 'status',
      header: 'Payment Status',
      render: (o) => <StatusBadge status={o.payment_status} />,
    },
  ];

  return (
    <div className="space-y-5">
      <header className="trx-enter">
        <h1 className="text-2xl font-bold tracking-[-0.02em]">Payment Orders</h1>
        <p className="text-sm text-[var(--text-muted)]">
          Multi-payment order reconciliation (UNPAID, PARTIALLY_PAID, PAID, OVERPAID).
        </p>
      </header>

      <form onSubmit={handleCreate} className="trx-panel grid grid-cols-1 gap-3 p-4 sm:grid-cols-5">
        <input
          required
          value={orderReference}
          onChange={(e) => setOrderReference(e.target.value)}
          placeholder="Order Ref (e.g. ORD-1001)"
          className="trx-input px-3 py-2 text-sm"
        />
        <select
          value={projectId}
          onChange={(e) => setProjectId(e.target.value)}
          className="trx-input px-3 py-2 text-sm"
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
          className="trx-input px-3 py-2 text-sm"
        />
        <input
          required
          value={totalAmount}
          onChange={(e) => setTotalAmount(e.target.value)}
          placeholder="Expected Amount (BDT)"
          className="trx-input px-3 py-2 text-sm"
        />
        <button type="submit" className="trx-cta px-4 py-2 text-sm">
          Create Order
        </button>
        {msg && (
          <p role="status" className="text-xs text-[var(--text-muted)] sm:col-span-5">
            {msg}
          </p>
        )}
      </form>

      <Toolbar>
        <input
          type="text"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Filter by Order Ref or Customer..."
          className="trx-input min-w-[220px] flex-1 px-3 py-2 text-sm"
        />
      </Toolbar>

      <LedgerTable
        columns={columns}
        rows={filteredOrders}
        rowKey={(o) => o.id}
        loading={loading}
        loadingText="Loading payment orders..."
        emptyText="No payment orders created yet."
      />
    </div>
  );
}
