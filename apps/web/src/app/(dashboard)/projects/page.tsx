'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  formatMinorUnits,
  PaymentProvider,
  type Project,
  type ReceivingAccount,
  type ReceivingDevice,
} from '@trxverified/shared';
import { LedgerTable, type LedgerColumn } from '@/components/ui/LedgerTable';
import { invalidateDashboardSummaryCache } from '@/lib/client/summary-cache';
import { formatBdtLakh } from '@/lib/format-money';

export default function ProjectsAndDevicesPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [accounts, setAccounts] = useState<ReceivingAccount[]>([]);
  const [devices, setDevices] = useState<ReceivingDevice[]>([]);

  const [projectName, setProjectName] = useState('');
  const [projectCode, setProjectCode] = useState('');
  const [projectFixedAmount, setProjectFixedAmount] = useState('');
  const [projectInstructions, setProjectInstructions] = useState('');
  const [projectStrictMatch, setProjectStrictMatch] = useState(false);
  const [projectSheetId, setProjectSheetId] = useState('');
  const [editingProjectId, setEditingProjectId] = useState<string | null>(null);
  const [editFixedAmount, setEditFixedAmount] = useState('');
  const [editInstructions, setEditInstructions] = useState('');
  const [editStrictMatch, setEditStrictMatch] = useState(false);
  const [editSheetId, setEditSheetId] = useState('');
  const [accProvider, setAccProvider] = useState<PaymentProvider>(PaymentProvider.BKASH);
  const [accAlias, setAccAlias] = useState('');
  const [accMasked, setAccMasked] = useState('');
  const [accProjectId, setAccProjectId] = useState('');
  const [devId, setDevId] = useState('');
  const [devName, setDevName] = useState('');
  const [devAccId, setDevAccId] = useState('');
  const [issuedToken, setIssuedToken] = useState<string | null>(null);
  const [resetConfirmText, setResetConfirmText] = useState('');
  const [resettingLedger, setResettingLedger] = useState(false);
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
      body: JSON.stringify({
        projectName,
        projectCode,
        fixedAmount: projectFixedAmount.trim() || null,
        paymentInstructions: projectInstructions.trim() || null,
        strictReceiverMatch: projectStrictMatch,
        googleSheetId: projectSheetId.trim() || null,
      }),
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      setFeedback({ type: 'error', text: json.error?.message ?? 'Failed to create project' });
      return;
    }
    setProjectName('');
    setProjectCode('');
    setProjectFixedAmount('');
    setProjectInstructions('');
    setProjectStrictMatch(false);
    setProjectSheetId('');
    setFeedback({ type: 'success', text: `Project ${json.data.project.project_code} created.` });
    refreshAll();
  }

  function startEditProject(p: Project) {
    setEditingProjectId(p.id);
    setEditFixedAmount(
      p.fixed_amount != null && p.fixed_amount > 0 ? formatMinorUnits(p.fixed_amount) : ''
    );
    setEditInstructions(p.payment_instructions ?? '');
    setEditStrictMatch(Boolean(p.strict_receiver_match));
    setEditSheetId(p.google_sheet_id ?? '');
    setFeedback(null);
  }

  async function saveProjectAmount(e: FormEvent, projectId: string) {
    e.preventDefault();
    setFeedback(null);
    const res = await fetch('/api/admin/projects', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: projectId,
        fixedAmount: editFixedAmount.trim() || null,
        paymentInstructions: editInstructions.trim() || null,
        strictReceiverMatch: editStrictMatch,
        googleSheetId: editSheetId.trim() || null,
      }),
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      setFeedback({ type: 'error', text: json.error?.message ?? 'Failed to update project amount' });
      return;
    }
    setEditingProjectId(null);
    setFeedback({
      type: 'success',
      text: `Updated payment rules for ${json.data.project.project_code}.`,
    });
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
        projectId: accProjectId || null,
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
    setAccProjectId('');
    setFeedback({
      type: 'success',
      text: `Receiving account ${json.data.account.account_alias} added.`,
    });
    refreshAll();
  }

  async function linkAccountProject(accountId: string, nextProjectId: string) {
    setFeedback(null);
    const res = await fetch('/api/admin/receiving-accounts', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: accountId, projectId: nextProjectId || null }),
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      setFeedback({ type: 'error', text: json.error?.message ?? 'Failed to link account project' });
      return;
    }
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

  async function rotateDeviceToken(device: ReceivingDevice) {
    if (
      typeof window !== 'undefined' &&
      !window.confirm(`Rotate Bearer token for ${device.device_id}? The old token will stop working immediately.`)
    ) {
      return;
    }
    setIssuedToken(null);
    setFeedback(null);
    const res = await fetch('/api/admin/devices', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: device.id, action: 'ROTATE_TOKEN' }),
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      setFeedback({ type: 'error', text: json.error?.message ?? 'Failed to rotate device token' });
      return;
    }
    setIssuedToken(json.data.plainTextTokenOnce);
    setFeedback({
      type: 'success',
      text: `Rotated token for ${device.device_id}. Copy the new Bearer token below.`,
    });
    refreshAll();
  }

  async function toggleProjectActive(project: Project) {
    setFeedback(null);
    const res = await fetch('/api/admin/projects', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: project.id, isActive: !project.is_active }),
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      setFeedback({ type: 'error', text: json.error?.message ?? 'Failed to update project status' });
      return;
    }
    setFeedback({
      type: 'success',
      text: `Project ${project.project_code} ${!project.is_active ? 'enabled' : 'disabled'}.`,
    });
    refreshAll();
  }

  async function deleteResource(endpoint: string, id: string, label: string) {
    if (typeof window !== 'undefined' && !window.confirm(`Delete ${label}? This cannot be undone.`)) {
      return;
    }
    setFeedback(null);
    const res = await fetch(`${endpoint}?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
    const json = await res.json();
    if (!res.ok || !json.success) {
      setFeedback({ type: 'error', text: json.error?.message ?? `Failed to delete ${label}` });
      return;
    }
    setFeedback({ type: 'success', text: `Deleted ${label}.` });
    refreshAll();
  }

  async function handleResetLedger(e: FormEvent) {
    e.preventDefault();
    if (resetConfirmText.trim() !== 'RESET') {
      setFeedback({ type: 'error', text: 'Type RESET in the confirmation box to clear ledger data.' });
      return;
    }
    setResettingLedger(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmText: 'RESET' }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setFeedback({ type: 'error', text: json.error?.message ?? 'Failed to reset ledger data' });
        return;
      }
      invalidateDashboardSummaryCache();
      setResetConfirmText('');
      setFeedback({
        type: 'success',
        text: `Ledger reset complete (cleared ${json.data.submissionsDeleted} submissions, ${json.data.incomingDeleted} incoming events, ${json.data.ordersDeleted} orders). Projects & devices kept intact.`,
      });
    } finally {
      setResettingLedger(false);
    }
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
        <div className="flex justify-end gap-2">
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
          <button
            type="button"
            onClick={() => rotateDeviceToken(d)}
            className="trx-btn border-amber-500/40 px-2.5 py-1 text-xs text-amber-700 dark:text-amber-300"
          >
            Rotate Token
          </button>
          <button
            type="button"
            onClick={() => deleteResource('/api/admin/devices', d.id, `device ${d.device_id}`)}
            className="trx-btn border-rose-500/40 px-2.5 py-1 text-xs text-rose-700 dark:text-rose-300"
          >
            Delete
          </button>
        </div>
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
        <div>
          <h2 className="text-base font-semibold tracking-tight">Projects</h2>
          <p className="text-xs text-[var(--text-muted)]">
            Optionally set a Fixed Amount (BDT) and Send Money instructions so only exact-amount
            payments are auto-confirmed as VERIFIED.
          </p>
        </div>
        <form onSubmit={createProject} className="space-y-2.5">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-5">
            <input
              required
              value={projectName}
              onChange={(e) => setProjectName(e.target.value)}
              placeholder="Project Name (e.g. T-Shirt Pre-Order)"
              className="trx-input px-3 py-2 text-sm"
            />
            <input
              required
              value={projectCode}
              onChange={(e) => setProjectCode(e.target.value)}
              placeholder="Code (e.g. TSHIRT_2026)"
              className="trx-input px-3 py-2 font-mono text-sm"
            />
            <input
              type="number"
              min="1"
              step="0.01"
              value={projectFixedAmount}
              onChange={(e) => setProjectFixedAmount(e.target.value)}
              placeholder="Fixed Amount BDT (Optional)"
              className="trx-input px-3 py-2 text-sm"
            />
            <input
              value={projectInstructions}
              onChange={(e) => setProjectInstructions(e.target.value)}
              placeholder="Send Money No. (e.g. bKash: 017...)"
              className="trx-input px-3 py-2 text-sm"
            />
            <button type="submit" className="trx-cta px-4 py-2 text-xs">
              Add Project
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <input
              value={projectSheetId}
              onChange={(e) => setProjectSheetId(e.target.value)}
              placeholder="Google Sheet ID for /pay form (Optional)"
              className="trx-input min-w-[260px] flex-1 px-3 py-1.5 font-mono text-xs"
            />
            <label className="flex items-center gap-2 text-[var(--text-muted)]">
              <input
                type="checkbox"
                checked={projectStrictMatch}
                onChange={(e) => setProjectStrictMatch(e.target.checked)}
              />
              Strict project receiving account match
            </label>
          </div>
        </form>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {projects.map((p) => (
            <div key={p.id} className="trx-panel-sub space-y-2 p-3.5 text-sm">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-semibold">{p.project_name}</div>
                  <div className="mt-0.5 font-mono text-xs text-[var(--text-muted)]">
                    {p.project_code}
                  </div>
                </div>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                    p.fixed_amount != null && p.fixed_amount > 0
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                      : 'bg-slate-500/15 text-[var(--text-muted)]'
                  }`}
                >
                  {p.fixed_amount != null && p.fixed_amount > 0
                    ? `Fixed: ${formatBdtLakh(p.fixed_amount)}`
                    : 'Flexible'}
                </span>
              </div>

              {p.payment_instructions && (
                <div className="rounded-lg bg-[var(--surface-1)]/60 px-2.5 py-1.5 text-xs text-[var(--text-muted)]">
                  {p.payment_instructions}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <a
                  href={`/pay/${encodeURIComponent(p.project_code)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="font-mono text-[var(--accent)] hover:underline"
                >
                  /pay/{p.project_code}
                </a>
                {p.strict_receiver_match && (
                  <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                    Strict Account
                  </span>
                )}
              </div>

              {editingProjectId === p.id ? (
                <form onSubmit={(e) => saveProjectAmount(e, p.id)} className="space-y-2 pt-1">
                  <input
                    type="number"
                    min="1"
                    step="0.01"
                    value={editFixedAmount}
                    onChange={(e) => setEditFixedAmount(e.target.value)}
                    placeholder="Fixed Amount BDT (blank = flexible)"
                    className="trx-input w-full px-2.5 py-1.5 text-xs"
                  />
                  <input
                    value={editInstructions}
                    onChange={(e) => setEditInstructions(e.target.value)}
                    placeholder="Send Money Number / Instructions"
                    className="trx-input w-full px-2.5 py-1.5 text-xs"
                  />
                  <input
                    value={editSheetId}
                    onChange={(e) => setEditSheetId(e.target.value)}
                    placeholder="Google Sheet ID (Optional)"
                    className="trx-input w-full px-2.5 py-1.5 font-mono text-xs"
                  />
                  <label className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
                    <input
                      type="checkbox"
                      checked={editStrictMatch}
                      onChange={(e) => setEditStrictMatch(e.target.checked)}
                    />
                    Require project-linked receiving account
                  </label>
                  <div className="flex gap-2">
                    <button type="submit" className="trx-cta px-3 py-1 text-xs">
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingProjectId(null)}
                      className="trx-btn px-3 py-1 text-xs"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => startEditProject(p)}
                    className="trx-btn px-2.5 py-1 text-[11px]"
                  >
                    {p.fixed_amount != null && p.fixed_amount > 0
                      ? 'Edit Fixed Amount'
                      : 'Set Fixed Amount'}
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleProjectActive(p)}
                    className={`trx-btn px-2.5 py-1 text-[11px] ${
                      p.is_active
                        ? 'border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
                        : 'border-amber-500/40 text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    {p.is_active ? 'Active' : 'Disabled'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      deleteResource('/api/admin/projects', p.id, `project ${p.project_code}`)
                    }
                    className="trx-btn border-rose-500/40 px-2.5 py-1 text-[11px] text-rose-700 dark:text-rose-300"
                  >
                    Delete
                  </button>
                </div>
              )}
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
          <select
            value={accProjectId}
            onChange={(e) => setAccProjectId(e.target.value)}
            className="trx-input px-3 py-2 text-sm"
          >
            <option value="">All Projects (Global)</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.project_code}
              </option>
            ))}
          </select>
          <button type="submit" className="trx-cta px-4 py-2 text-xs">
            Add Account
          </button>
        </form>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          {accounts.map((a) => (
            <div key={a.id} className="trx-panel-sub space-y-2 p-3.5 text-sm">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-semibold">
                    {a.provider} — {a.account_alias}
                  </div>
                  <div className="mt-0.5 font-mono text-xs text-[var(--text-muted)]">
                    {a.account_identifier_masked} ({a.currency})
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    deleteResource(
                      '/api/admin/receiving-accounts',
                      a.id,
                      `account ${a.account_alias}`
                    )
                  }
                  className="trx-btn border-rose-500/40 px-2.5 py-1 text-[11px] text-rose-700 dark:text-rose-300"
                >
                  Delete
                </button>
              </div>
              <select
                value={a.project_id ?? ''}
                onChange={(e) => linkAccountProject(a.id, e.target.value)}
                aria-label={`Project link for ${a.account_alias}`}
                className="trx-input w-full px-2.5 py-1 text-xs"
              >
                <option value="">Global (Any Project)</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    Project: {p.project_code}
                  </option>
                ))}
              </select>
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

      {/* Danger Zone: Reset Test / Ledger Data */}
      <section id="reset-ledger" className="trx-panel border-rose-500/35 space-y-3 p-5">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-rose-700 dark:text-rose-300">
            Reset Ledger / Clear Test Data
          </h2>
          <p className="text-xs text-[var(--text-muted)]">
            Clears all submissions, incoming events, verification records, orders, and sync jobs
            back to ৳ 0.00 while preserving your Projects, Receiving Accounts, Android Devices, and
            Audit Logs. (Clear existing Google Sheet rows manually if needed.)
          </p>
        </div>
        <form onSubmit={handleResetLedger} className="flex flex-wrap items-center gap-2.5">
          <input
            value={resetConfirmText}
            onChange={(e) => setResetConfirmText(e.target.value)}
            placeholder="Type RESET to confirm"
            className="trx-input px-3 py-2 font-mono text-xs"
          />
          <button
            type="submit"
            disabled={resettingLedger}
            className="trx-btn border-rose-500/50 bg-rose-500/15 px-4 py-2 text-xs font-semibold text-rose-700 dark:text-rose-200 disabled:opacity-50"
          >
            {resettingLedger ? 'Resetting...' : 'Reset All Submissions & Totals'}
          </button>
        </form>
      </section>
    </div>
  );
}
