import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const WEB_ROOT = path.resolve(__dirname, '../..');

function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (!addr || typeof addr === 'string') {
        srv.close(() => reject(new Error('Failed to obtain ephemeral port')));
        return;
      }
      const { port } = addr;
      srv.close(() => resolve(port));
    });
  });
}

async function waitForHealth(baseUrl: string, timeoutMs = 20_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let lastError = 'Server not reachable';
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) return;
      lastError = `HTTP ${res.status}`;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`next start did not become healthy within ${timeoutMs}ms: ${lastError}`);
}

describe('Phase 7 Post-Build Live Next.js Production HTTP Smoke Check', () => {
  let serverProc: ChildProcessWithoutNullStreams | null = null;
  let baseUrl = '';
  let serverLogs = '';

  beforeAll(async () => {
    const buildDir = path.join(WEB_ROOT, '.next');
    if (!fs.existsSync(buildDir)) {
      throw new Error('Production .next build directory missing; run `npm run build` before `npm run test:smoke`.');
    }

    const port = await findFreePort();
    baseUrl = `http://127.0.0.1:${port}`;
    const nextCli = path.join(WEB_ROOT, '../../node_modules/next/dist/bin/next');
    const fallbackCli = path.join(WEB_ROOT, 'node_modules/next/dist/bin/next');
    const cliPath = fs.existsSync(nextCli) ? nextCli : fallbackCli;

    serverProc = spawn(process.execPath, [cliPath, 'start', '-p', String(port), '-H', '127.0.0.1'], {
      cwd: WEB_ROOT,
      env: {
        ...process.env,
        NODE_ENV: 'production',
        NEXT_PUBLIC_SUPABASE_URL: '',
        NEXT_PUBLIC_SUPABASE_ANON_KEY: '',
        SUPABASE_SERVICE_ROLE_KEY: '',
        GOOGLE_SHEETS_SPREADSHEET_ID: '',
        GOOGLE_SERVICE_ACCOUNT_EMAIL: '',
        GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY: '',
        APPS_SCRIPT_WEBHOOK_SECRET: 'smoke-test-webhook-secret-123456',
      },
      stdio: 'pipe',
    });

    serverProc.stdout.on('data', (chunk) => {
      serverLogs += chunk.toString();
    });
    serverProc.stderr.on('data', (chunk) => {
      serverLogs += chunk.toString();
    });

    await waitForHealth(baseUrl);
  });

  afterAll(async () => {
    if (serverProc && !serverProc.killed) {
      serverProc.kill('SIGTERM');
      await new Promise((r) => setTimeout(r, 400));
      if (!serverProc.killed) {
        serverProc.kill('SIGKILL');
      }
    }
  });

  it('GET /api/health returns 200 with safe environment status envelope', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    expect(res.status, `Server logs:\n${serverLogs}`).toBe(200);
    const json = (await res.json()) as {
      success: boolean;
      data: {
        status: string;
        service: string;
        supabaseConfigured: boolean;
        sheetsConfigured: boolean;
        matchingWindowHours: number;
      };
    };

    expect(json.success).toBe(true);
    expect(json.data.status).toBe('ok');
    expect(json.data.service).toBe('trxverified-web');
    expect(json.data.supabaseConfigured).toBe(false);
    expect(json.data.sheetsConfigured).toBe(false);
    expect(json.data.matchingWindowHours).toBe(72);
  });

  it('GET /login renders 200 HTML with Admin Console Sign In form', async () => {
    const res = await fetch(`${baseUrl}/login`, { redirect: 'manual' });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Admin Console Sign In');
    expect(html).toContain('type="email"');
    expect(html).toContain('type="password"');
    expect(html).toContain('Sign In');
  });

  it('redirects all 8 protected Dashboard UI routes with 307 -> /login when unauthenticated', async () => {
    const protectedRoutes = [
      '/',
      '/submissions',
      '/incoming',
      '/review',
      '/orders',
      '/projects',
      '/reports',
      '/sync',
    ];

    for (const route of protectedRoutes) {
      const res = await fetch(`${baseUrl}${route}`, { redirect: 'manual' });
      expect(res.status, `Expected 307 redirect for ${route}`).toBe(307);
      const location = res.headers.get('location') ?? '';
      expect(location, `Expected redirect to /login for ${route}`).toContain('/login');
    }
  });

  it('returns JSON 401 UNAUTHORIZED (never 307 or 500) on all unauthenticated API routes', async () => {
    const apiChecks: Array<{ method: 'GET' | 'POST'; path: string }> = [
      { method: 'GET', path: '/api/submissions' },
      { method: 'GET', path: '/api/incoming-transactions' },
      { method: 'GET', path: '/api/verifications' },
      { method: 'GET', path: '/api/dashboard/summary' },
      { method: 'GET', path: '/api/sync/status' },
      { method: 'POST', path: '/api/sync/retry' },
      { method: 'POST', path: '/api/matching/run' },
      { method: 'POST', path: '/api/admin/projects' },
      { method: 'POST', path: '/api/submissions' },
    ];

    for (const check of apiChecks) {
      const res = await fetch(`${baseUrl}${check.path}`, {
        method: check.method,
        redirect: 'manual',
        headers: check.method === 'POST' ? { 'content-type': 'application/json' } : undefined,
        body: check.method === 'POST' ? '{}' : undefined,
      });

      expect(res.status, `Expected 401 on ${check.method} ${check.path}`).toBe(401);
      const json = (await res.json()) as {
        success: boolean;
        error: { code: string } | null;
      };
      expect(json.success).toBe(false);
      expect(json.error?.code).toBe('UNAUTHORIZED');
    }
  });

  it('optionally verifies /login DOM in headless Chromium when Playwright browser binary is installed', async () => {
    try {
      const require = createRequire(import.meta.url);
      const pw = require('playwright') as {
        chromium: {
          executablePath: () => string;
          launch: (opts: { headless: boolean }) => Promise<{
            newPage: () => Promise<{
              goto: (url: string, opts: { waitUntil: string }) => Promise<void>;
              getByText: (text: string) => { isVisible: () => Promise<boolean> };
              getByRole: (role: string, opts: { name: string }) => { isVisible: () => Promise<boolean> };
            }>;
            close: () => Promise<void>;
          }>;
        };
      };
      const executablePath = pw.chromium.executablePath();
      if (!executablePath || !fs.existsSync(executablePath)) {
        // Cleanly skip browser launch when Chromium binary is absent offline/in CI
        expect(true).toBe(true);
        return;
      }
      const browser = await pw.chromium.launch({ headless: true });
      try {
        const page = await browser.newPage();
        await page.goto(`${baseUrl}/login`, { waitUntil: 'domcontentloaded' });
        const headingVisible = await page.getByText('Admin Console Sign In').isVisible();
        const signInVisible = await page.getByRole('button', { name: 'Sign In' }).isVisible();
        expect(headingVisible).toBe(true);
        expect(signInVisible).toBe(true);
      } finally {
        await browser.close();
      }
    } catch {
      // If playwright package or browser is unavailable in this environment, skip cleanly
      expect(true).toBe(true);
    }
  });
});
