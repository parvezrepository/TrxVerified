'use client';

import { useState, type FormEvent } from 'react';
import { createBrowserClient } from '@supabase/ssr';
import { useRouter } from 'next/navigation';
import { Droplets, Eye, EyeOff, Lock, ShieldCheck } from 'lucide-react';
import { BrandLogo } from '@/components/ui/BrandLogo';
import { ThemeModeProvider, useThemeMode } from '@/components/ui/ThemeContext';

const LEDGER_SPECS = [
  { label: 'Auth Boundary', value: 'Supabase Admin Session' },
  { label: 'Webhook Integrity', value: 'HMAC-SHA256 Signed' },
  { label: 'MFS Channels', value: 'bKash · Nagad · Rocket · Upay · Bank' },
  { label: 'Audit Sync', value: 'Google Sheets Ledger Write-back' },
];

function AdminLoginContent() {
  const router = useRouter();
  const { mode, isLiquid, toggleMode } = useThemeMode();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErrorMsg(null);
    setLoading(true);

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    if (!supabaseUrl || !supabaseAnonKey) {
      setErrorMsg(
        'Supabase environment variables are not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.'
      );
      setLoading(false);
      return;
    }

    const supabase = createBrowserClient(supabaseUrl, supabaseAnonKey);
    const { error } = await supabase.auth.signInWithPassword({ email, password });

    if (error) {
      setErrorMsg(error.message);
      setLoading(false);
      return;
    }

    router.push('/');
    router.refresh();
  }

  return (
    <main className="relative flex min-h-screen flex-col justify-between px-4 py-6 text-[var(--text)] sm:px-8">
      {isLiquid && (
        <>
          <div className="liquid-sea" aria-hidden="true" />
          <div className="liquid-caustic liquid-caustic-a" aria-hidden="true" />
          <div className="liquid-caustic liquid-caustic-b" aria-hidden="true" />
        </>
      )}

      {/* Top Subtle Header Bar */}
      <div className="mx-auto flex w-full max-w-5xl items-center justify-between">
        <div className="flex items-center gap-2.5">
          <BrandLogo className="h-6 w-6" />
          <span className="text-sm font-bold tracking-tight">TRXVERIFIED</span>
        </div>

        <button
          type="button"
          onClick={toggleMode}
          className="trx-btn px-3 py-1.5 text-xs"
          aria-label="Toggle Calm or Liquid theme"
        >
          <Droplets className="h-3.5 w-3.5 text-[var(--accent)]" />
          <span className="font-mono uppercase">{mode}</span>
        </button>
      </div>

      {/* Asymmetric Architectural Split Panel */}
      <div className="mx-auto my-auto grid w-full max-w-5xl grid-cols-1 items-center gap-8 py-8 lg:grid-cols-12 lg:gap-12">
        {/* Left Brand & Ledger Spec Column */}
        <section className="trx-enter space-y-6 lg:col-span-6">
          <div className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface-muted)] px-3 py-1 font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />
            <span>Verification &amp; Reconciliation Ledger</span>
          </div>

          <div className="space-y-3">
            <h1 className="text-3xl font-bold tracking-[-0.02em] sm:text-4xl">
              Authoritative payment control without spreadsheet guesswork.
            </h1>
            <p className="text-sm leading-relaxed text-[var(--text-muted)]">
              Reconciles Google Form claims against encrypted mobile banking notification streams
              across bKash, Nagad, Rocket, Upay, and bank transfers.
            </p>
          </div>

          <div className="trx-panel divide-y divide-[var(--border)] overflow-hidden">
            {LEDGER_SPECS.map((spec) => (
              <div
                key={spec.label}
                className="flex items-center justify-between gap-4 px-4 py-3 text-xs"
              >
                <span className="font-medium text-[var(--text-muted)]">{spec.label}</span>
                <span className="font-mono text-right text-[var(--text)]">{spec.value}</span>
              </div>
            ))}
          </div>
        </section>

        {/* Right Sign-In Glass Panel */}
        <section
          className="trx-enter trx-panel w-full max-w-[440px] justify-self-center p-7 sm:p-8 lg:col-span-6 lg:justify-self-end"
          style={{ animationDelay: '60ms' }}
        >
          <div className="mb-6 space-y-1.5">
            <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--accent)]">
              TRXVERIFIED CONSOLE
            </p>
            <h2 className="text-2xl font-bold tracking-[-0.02em]">Admin Console Sign In</h2>
            <p className="text-sm text-[var(--text-muted)]">
              Authorized operators only. Sign in with your Supabase Admin account.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="email" className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Email Address
              </label>
              <input
                id="email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@organization.org"
                className="trx-input mt-1.5 w-full px-3.5 py-2.5 text-sm"
              />
            </div>

            <div>
              <label htmlFor="password" className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Password
              </label>
              <div className="relative mt-1.5">
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="trx-input w-full py-2.5 pl-3.5 pr-10 text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute inset-y-0 right-2.5 flex items-center text-[var(--text-muted)] hover:text-[var(--text)]"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-3.5 py-2.5 text-sm text-rose-700 dark:text-rose-200"
              >
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="trx-cta w-full px-4 py-2.5 text-sm disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Lock className="h-4 w-4" />
              <span>{loading ? 'Signing in...' : 'Sign In'}</span>
            </button>
          </form>

          <div className="mt-5 flex items-center gap-2 border-t border-[var(--border)] pt-4 text-xs text-[var(--text-muted)]">
            <ShieldCheck className="h-4 w-4 text-[var(--accent)] shrink-0" />
            <span>Session protected by Supabase SSR cookies and row-level security.</span>
          </div>
        </section>
      </div>

      <footer className="mx-auto flex w-full max-w-5xl items-center justify-between text-xs text-[var(--text-faint)]">
        <span className="font-mono">TRXVERIFIED · LEDGER OPERATIONS</span>
        <span className="font-mono">BDT (৳)</span>
      </footer>
    </main>
  );
}

export default function AdminLoginPage() {
  return (
    <ThemeModeProvider>
      <AdminLoginContent />
    </ThemeModeProvider>
  );
}
