'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { formatMinorUnits, OrderPaymentStatus, type PaymentOrder, type Project } from '@trxverified/shared';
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
  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  const [editCustomerName, setEditCustomerName] = useState('');
  const [editTotalAmount, setEditTotalAmount] = useState('');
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
      if (pRes.data.items.length > 0) {
        setProjectId((curr) => curr || pRes.data.items[0].id);
      }
    }
    setLoading(false);
  }, []);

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

  async function handleEditSave(orderId: string) {
    setMsg(null);
    const res = await fetch('/api/admin/orders', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: orderId,
        customerName: editCustomerName,
        totalAmount: editTotalAmount,
      }),
    });
    const json = await res.json();
    if (json.success) {
      setEditingOrderId(null);
      setMsg('Payment order updated.');
      loadOrders();
    } else {
      setMsg(json.error?.message ?? 'Failed to update order');
    }
  }

  async function handleCancelOrder(order: PaymentOrder) {
    if (
      typeof window !== 'undefined' &&
      !window.confirm(`Cancel order ${order.order_reference}?`)
    ) {
      return;
    }
    setMsg(null);
    const res = await fetch('/api/admin/orders', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: order.id, cancel: true }),
    });
    const json = await res.json();
    if (json.success) {
      setMsg(`Order ${order.order_reference} cancelled.`);
      loadOrders();
    } else {
      setMsg(json.error?.message ?? 'Failed to cancel order');
    }
  }

  async function handleDeleteOrder(order: PaymentOrder) {
    if (
      typeof window !== 'undefined' &&
      !window.confirm(`Delete order ${order.order_reference}? This cannot be undone.`)
    ) {
      return;
    }
    setMsg(null);
    const res = await fetch(`/api/admin/orders?id=${encodeURIComponent(order.id)}`, {
      method: 'DELETE',
    });
    const json = await res.json();
    if (json.success) {
      setMsg(`Order ${order.order_reference} deleted.`);
      loadOrders();
    } else {
      setMsg(json.error?.message ?? 'Failed to delete order');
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
      render: (o) =>
        editingOrderId === o.id ? (
          <input
            value={editCustomerName}
            onChange={(e) => setEditCustomerName(e.target.value)}
            className="trx-input px-2 py-1 text-xs"
          />
        ) : (
          <span className="font-medium">{o.customer_name}</span>
        ),
    },
    {
      key: 'expected',
      header: 'Expected',
      align: 'right',
      render: (o) =>
        editingOrderId === o.id ? (
          <input
            value={editTotalAmount}
            onChange={(e) => setEditTotalAmount(e.target.value)}
            className="trx-input w-24 px-2 py-1 text-right text-xs"
          />
        ) : (
          <span className="tabular-nums">{formatBdtLakh(o.total_amount)}</span>
        ),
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
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (o) =>
        editingOrderId === o.id ? (
          <div className="flex justify-end gap-1.5">
            <button
              type="button"
              onClick={() => handleEditSave(o.id)}
              className="trx-cta px-2.5 py-1 text-[11px]"
            >
              Save
            </button>
            <button
              type="button"
              onClick={() => setEditingOrderId(null)}
              className="trx-btn px-2.5 py-1 text-[11px]"
            >
              Close
            </button>
          </div>
        ) : (
          <div className="flex justify-end gap-1.5">
            <button
              type="button"
              onClick={() => {
                setEditingOrderId(o.id);
                setEditCustomerName(o.customer_name);
                setEditTotalAmount(formatMinorUnits(o.total_amount));
              }}
              className="trx-btn px-2 py-1 text-[11px]"
            >
              Edit
            </button>
            {o.payment_status !== OrderPaymentStatus.CANCELLED && o.verified_amount === 0 && (
              <button
                type="button"
                onClick={() => handleCancelOrder(o)}
                className="trx-btn border-amber-500/40 px-2 py-1 text-[11px] text-amber-700 dark:text-amber-300"
              >
                Cancel
              </button>
            )}
            <button
              type="button"
              onClick={() => handleDeleteOrder(o)}
              className="trx-btn border-rose-500/40 px-2 py-1 text-[11px] text-rose-700 dark:text-rose-300"
            >
              Delete
            </button>
          </div>
        ),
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
