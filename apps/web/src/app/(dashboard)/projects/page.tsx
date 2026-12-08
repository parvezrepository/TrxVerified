'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  PaymentProvider,
  type Project,
  type ReceivingAccount,
  type ReceivingDevice,
} from '@trxverified/shared';
import { LedgerTable, type LedgerColumn } from '@/components/ui/LedgerTable';

export default function ProjectsAndDevicesPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [accounts, setAccounts] = useState<ReceivingAccount[]>([]);
  const [devices, setDevices] = useState<ReceivingDevice[]>([]);

  const [projectName, setProjectName] = useState('');
  const [projectCode, setProjectCode] = useState('');
  const [accProvider, setAccProvider] = useState<PaymentProvider>(PaymentProvider.BKASH);
  const [accAlias, setAccAlias] = useState('');
  const [accMasked, setAccMasked] = useState('');
  const [devId, setDevId] = useState('');
  const [devName, setDevName] = useState('');
  const [devAccId, setDevAccId] = useState('');
  const [issuedToken, setIssuedToken] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; text: string } | null>(
    null
  );

  const refreshAll = useCallback(async () => {
    const [p, a, d] = await Promise.all([
      fetch('/api/admin/projects').then((r) => r.json()),
      fetch('/api/admin/receiving-accounts').then((r) => r.json()),
      fetch('/api/admin/devices').then((r) => r.json()),
    ]);
    if (p.success) setProjects(p.data.items);
    if (a.success) setAccounts(a.data.items);
    if (d.success) setDevices(d.data.items);
  }, []);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  async function createProject(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const res = await fetch('/api/admin/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectName, projectCode }),
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      setFeedback({ type: 'error', text: json.error?.message ?? 'Failed to create project' });
      return;
    }
    setProjectName('');
    setProjectCode('');
    setFeedback({ type: 'success', text: `Project ${json.data.project.project_code} created.` });
    refreshAll();
  }

  async function createAccount(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const res = await fetch('/api/admin/receiving-accounts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        provider: accProvider,
        accountAlias: accAlias,
        accountIdentifierMasked: accMasked,
      }),
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      setFeedback({
        type: 'error',
        text: json.error?.message ?? 'Failed to add receiving account',
      });
      return;
    }
    setAccAlias('');
    setAccMasked('');
    setFeedback({
      type: 'success',
      text: `Receiving account ${json.data.account.account_alias} added.`,
    });
    refreshAll();
  }

  async function registerDevice(e: FormEvent) {
    e.preventDefault();
    setIssuedToken(null);
    setFeedback(null);
    const res = await fetch('/api/admin/devices', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        deviceId: devId,
        deviceName: devName,
        receivingAccountId: devAccId || null,
      }),
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      setFeedback({ type: 'error', text: json.error?.message ?? 'Failed to register device' });
      return;
    }
    setIssuedToken(json.data.plainTextTokenOnce);
    setDevId('');
    setDevName('');
    setFeedback({ type: 'success', text: `Device ${json.data.device.device_id} registered.` });
    refreshAll();
  }

  async function toggleDevice(device: ReceivingDevice) {
    setFeedback(null);
    const res = await fetch('/api/admin/devices', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: device.id, isActive: !device.is_active }),
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      setFeedback({ type: 'error', text: json.error?.message ?? 'Failed to update device status' });
      return;
    }
    refreshAll();
  }

  const deviceColumns: LedgerColumn<ReceivingDevice>[] = [
    {
      key: 'device_id',
      header: 'Device ID',
      render: (d) => <span className="font-mono text-xs font-semibold">{d.device_id}</span>,
    },
    {
      key: 'device_name',
      header: 'Device Name',
      render: (d) => <span className="font-medium">{d.device_name}</span>,
    },
    {
      key: 'last_seen',
      header: 'Last Seen',
      render: (d) => (
        <span className="font-mono text-xs text-[var(--text-muted)]">
          {d.last_seen_at ? new Date(d.last_seen_at).toLocaleString() : 'Never'}
        </span>
      ),
    },
    {
      key: 'state',
      header: 'Status',
      align: 'right',
      render: (d) => (
        <button
          type="button"
          onClick={() => toggleDevice(d)}
          className={`trx-btn px-3 py-1 text-xs ${
            d.is_active
              ? 'border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
              : 'border-rose-500/40 text-rose-700 dark:text-rose-300'
          }`}
        >
          {d.is_active ? 'Active (Disable)' : 'Disabled (Enable)'}
        </button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <header className="trx-enter">
        <h1 className="text-2xl font-bold tracking-[-0.02em]">
          Projects, Receiving Accounts &amp; Android Devices
        </h1>
        <p className="text-sm text-[var(--text-muted)]">
          Configure independent payment projects, masked receiving accounts (never PINs/passwords),
          and authorized Android receivers.
        </p>
      </header>

      {feedback && (
        <div
          role="alert"
          className={`trx-panel px-4 py-3 text-sm ${
            feedback.type === 'error'
              ? 'border-rose-500/45 bg-rose-500/12 text-rose-700 dark:text-rose-200'
              : 'border-emerald-500/45 bg-emerald-500/12 text-emerald-800 dark:text-emerald-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Projects */}
      <section className="trx-panel space-y-4 p-5">
        <h2 className="text-base font-semibold tracking-tight">Projects</h2>
        <form onSubmit={createProject} className="flex flex-wrap gap-2.5">
          <input
            required
            value={projectName}
            onChange={(e) => setProjectName(e.target.value)}
            placeholder="Project Name"
            className="trx-input px-3 py-2 text-sm"
          />
          <input
            required
            value={projectCode}
            onChange={(e) => setProjectCode(e.target.value)}
            placeholder="Code (e.g. TSHIRT_2026)"
            className="trx-input px-3 py-2 font-mono text-sm"
          />
          <button type="submit" className="trx-cta px-4 py-2 text-xs">
            Add Project
          </button>
        </form>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          {projects.map((p) => (
            <div key={p.id} className="trx-panel-sub p-3.5 text-sm">
              <div className="font-semibold">{p.project_name}</div>
              <div className="mt-0.5 font-mono text-xs text-[var(--text-muted)]">
                {p.project_code}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Receiving Accounts */}
      <section className="trx-panel space-y-4 p-5">
        <h2 className="text-base font-semibold tracking-tight">
          Receiving Accounts (Masked Identifiers Only)
        </h2>
        <form onSubmit={createAccount} className="flex flex-wrap gap-2.5">
          <select
            value={accProvider}
            onChange={(e) => setAccProvider(e.target.value as PaymentProvider)}
            className="trx-input px-3 py-2 text-sm"
          >
            {Object.values(PaymentProvider).map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
          <input
            required
            value={accAlias}
            onChange={(e) => setAccAlias(e.target.value)}
            placeholder="Alias (e.g. Club bKash)"
            className="trx-input px-3 py-2 text-sm"
          />
          <input
            required
            value={accMasked}
            onChange={(e) => setAccMasked(e.target.value)}
            placeholder="Masked ID (e.g. ****5678)"
            className="trx-input px-3 py-2 font-mono text-sm"
          />
          <button type="submit" className="trx-cta px-4 py-2 text-xs">
            Add Account
          </button>
        </form>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          {accounts.map((a) => (
            <div key={a.id} className="trx-panel-sub p-3.5 text-sm">
              <div className="font-semibold">
                {a.provider} — {a.account_alias}
              </div>
              <div className="mt-0.5 font-mono text-xs text-[var(--text-muted)]">
                {a.account_identifier_masked} ({a.currency})
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Authorized Android Devices */}
      <section className="trx-panel space-y-4 p-5">
        <h2 className="text-base font-semibold tracking-tight">
          Authorized Android Receiving Devices
        </h2>
        <form onSubmit={registerDevice} className="flex flex-wrap gap-2.5">
          <input
            required
            value={devId}
            onChange={(e) => setDevId(e.target.value)}
            placeholder="Device ID (e.g. DEV-PHONE-01)"
            className="trx-input px-3 py-2 font-mono text-sm"
          />
          <input
            required
            value={devName}
            onChange={(e) => setDevName(e.target.value)}
            placeholder="Device Name"
            className="trx-input px-3 py-2 text-sm"
          />
          <select
            value={devAccId}
            onChange={(e) => setDevAccId(e.target.value)}
            className="trx-input px-3 py-2 text-sm"
          >
            <option value="">Default Account (Optional)</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.provider} — {a.account_alias}
              </option>
            ))}
          </select>
          <button type="submit" className="trx-cta px-4 py-2 text-xs">
            Register Device
          </button>
        </form>

        {issuedToken && (
          <div
            role="alert"
            className="rounded-xl border border-amber-500/45 bg-amber-500/12 p-3.5 text-xs text-amber-900 dark:text-amber-200"
          >
            <p className="font-semibold">
              Copy this Bearer Token now into the Android Receiver app. It will never be shown
              again:
            </p>
            <code className="mt-1.5 block break-all font-mono">{issuedToken}</code>
          </div>
        )}

        <LedgerTable
          columns={deviceColumns}
          rows={devices}
          rowKey={(d) => d.id}
          emptyText="No Android receiver devices registered yet."
        />
      </section>
    </div>
  );
}
