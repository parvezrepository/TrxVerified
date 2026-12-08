'use client';

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
} from 'react';
import { formatBdtLakh } from '@/lib/format-money';

export interface LiquidLedgerHandle {
  splash: (normalizedX?: number, strength?: number) => void;
}

export interface LiquidLedgerProps {
  totalExpectedMinor: number;
  totalVerifiedMinor: number;
  totalDueMinor: number;
  partiallyPaidMinor: number;
  overpaidMinor: number;
  isLiquid: boolean;
}

interface Ripple {
  xRatio: number;
  amplitude: number;
  phase: number;
  decay: number;
}

export const LEDGER_SPLASH_EVENT = 'trxverified:ledger-splash';

/**
 * Signature Financial Ledger Strip:
 * Unified single panel with hairline dividers and, in Liquid mode, a real Canvas 2D
 * dual-sine water surface reacting to pointer movement and primary CTA splash() events.
 */
export const LiquidLedger = forwardRef<LiquidLedgerHandle, LiquidLedgerProps>(
  function LiquidLedger(
    {
      totalExpectedMinor,
      totalVerifiedMinor,
      totalDueMinor,
      partiallyPaidMinor,
      overpaidMinor,
      isLiquid,
    },
    ref
  ) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const ripplesRef = useRef<Ripple[]>([]);

    const triggerSplash = (normalizedX = 0.72, strength = 14) => {
      ripplesRef.current.push({
        xRatio: Math.max(0.05, Math.min(0.95, normalizedX)),
        amplitude: strength,
        phase: 0,
        decay: 0.94,
      });
      if (ripplesRef.current.length > 12) {
        ripplesRef.current.shift();
      }
    };

    useImperativeHandle(ref, () => ({
      splash: triggerSplash,
    }));

    useEffect(() => {
      const onSplashEvent = () => triggerSplash(0.8, 16);
      window.addEventListener(LEDGER_SPLASH_EVENT, onSplashEvent);
      return () => window.removeEventListener(LEDGER_SPLASH_EVENT, onSplashEvent);
    }, []);

    useEffect(() => {
      if (!isLiquid) return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const reducedMotion =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      let rafId = 0;
      let width = 0;
      let height = 0;
      let dpr = 1;

      const resize = () => {
        const rect = canvas.getBoundingClientRect();
        dpr = Math.min(window.devicePixelRatio || 1, 2);
        width = Math.max(1, Math.floor(rect.width));
        height = Math.max(1, Math.floor(rect.height));
        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(height * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      };

      resize();
      const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
      ro?.observe(canvas);

      const drawWave = (timeMs: number) => {
        ctx.clearRect(0, 0, width, height);
        const baseY = height * 0.7; // water rises ~30% of strip height
        const t = timeMs * 0.0014;

        // Back sine layer (soft depth)
        ctx.beginPath();
        ctx.moveTo(0, height);
        for (let x = 0; x <= width; x += 6) {
          const y =
            baseY +
            Math.sin(x * 0.014 - t * 1.1) * 4.5 +
            Math.cos(x * 0.025 + t * 0.6) * 2.0;
          ctx.lineTo(x, y);
        }
        ctx.lineTo(width, height);
        ctx.closePath();
        ctx.fillStyle = 'rgba(10, 110, 90, 0.36)';
        ctx.fill();

        // Front sine layer + interactive decaying ripples
        ctx.beginPath();
        ctx.moveTo(0, height);
        const crestPoints: Array<{ x: number; y: number }> = [];

        for (let x = 0; x <= width; x += 4) {
          let rippleOffset = 0;
          const nx = x / Math.max(width, 1);
          for (const rip of ripplesRef.current) {
            const dist = Math.abs(nx - rip.xRatio);
            if (dist < 0.28) {
              const envelope = Math.exp(-dist * 12);
              rippleOffset += Math.sin(dist * 38 - rip.phase) * rip.amplitude * envelope;
            }
          }

          const y =
            baseY +
            Math.sin(x * 0.018 + t * 1.6) * 5.2 +
            Math.sin(x * 0.032 - t * 0.9) * 2.2 +
            rippleOffset;
          crestPoints.push({ x, y });
          ctx.lineTo(x, y);
        }
        ctx.lineTo(width, height);
        ctx.closePath();

        const grad = ctx.createLinearGradient(0, baseY - 12, 0, height);
        grad.addColorStop(0, 'rgba(46, 230, 168, 0.34)');
        grad.addColorStop(1, 'rgba(10, 110, 90, 0.50)');
        ctx.fillStyle = grad;
        ctx.fill();

        // Bright water surface crest line
        const firstCrest = crestPoints[0];
        if (firstCrest && crestPoints.length > 1) {
          ctx.beginPath();
          ctx.moveTo(firstCrest.x, firstCrest.y);
          for (let i = 1; i < crestPoints.length; i++) {
            const pt = crestPoints[i];
            if (pt) ctx.lineTo(pt.x, pt.y);
          }
          ctx.strokeStyle = 'rgba(95, 245, 192, 0.72)';
          ctx.lineWidth = 1.35;
          ctx.stroke();
        }

        // Advance and prune ripples
        for (const rip of ripplesRef.current) {
          rip.phase += 0.24;
          rip.amplitude *= rip.decay;
        }
        ripplesRef.current = ripplesRef.current.filter((r) => r.amplitude > 0.25);
      };

      if (reducedMotion) {
        drawWave(0);
      } else {
        const tick = (now: number) => {
          drawWave(now);
          rafId = window.requestAnimationFrame(tick);
        };
        rafId = window.requestAnimationFrame(tick);
      }

      return () => {
        if (rafId) window.cancelAnimationFrame(rafId);
        ro?.disconnect();
      };
    }, [isLiquid]);

    const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
      if (!isLiquid) return;
      const rect = e.currentTarget.getBoundingClientRect();
      const xRatio = (e.clientX - rect.left) / Math.max(rect.width, 1);
      triggerSplash(xRatio, 5.5);
    };

    const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
      if (!isLiquid) return;
      const rect = e.currentTarget.getBoundingClientRect();
      const xRatio = (e.clientX - rect.left) / Math.max(rect.width, 1);
      triggerSplash(xRatio, 13);
    };

    const cells = [
      {
        label: 'Total Verified',
        amount: totalVerifiedMinor,
        emphasized: true,
        tone: 'text-[var(--accent)]',
      },
      {
        label: 'Total Expected',
        amount: totalExpectedMinor,
        emphasized: false,
        tone: 'text-[var(--text)]',
      },
      {
        label: 'Total Due',
        amount: totalDueMinor,
        emphasized: false,
        tone: totalDueMinor > 0 ? 'text-amber-500 dark:text-amber-300' : 'text-[var(--text)]',
      },
      {
        label: 'Partially Paid',
        amount: partiallyPaidMinor,
        emphasized: false,
        tone: 'text-[var(--text)]',
      },
      {
        label: 'Overpaid',
        amount: overpaidMinor,
        emphasized: false,
        tone: 'text-[var(--text-muted)]',
      },
    ];

    return (
      <section
        aria-label="Financial Summary Ledger"
        onPointerMove={handlePointerMove}
        onPointerDown={handlePointerDown}
        className="trx-panel relative overflow-hidden"
      >
        {isLiquid && (
          <canvas
            ref={canvasRef}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full"
          />
        )}

        <div className="relative z-10 grid grid-cols-1 divide-y divide-[var(--border)] sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-5 lg:divide-x">
          {cells.map((cell) => (
            <div
              key={cell.label}
              className={`px-5 py-5 transition-colors duration-150 ${
                cell.emphasized ? 'bg-[var(--accent)]/[0.06]' : ''
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  {cell.label}
                </p>
                {cell.emphasized && (
                  <span className="rounded-full border border-[var(--accent)]/40 bg-[var(--accent)]/15 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-[var(--accent)]">
                    Settled
                  </span>
                )}
              </div>
              <p
                className={`mt-2 tabular-nums tracking-tight ${
                  cell.emphasized ? 'text-2xl font-bold' : 'text-xl font-semibold'
                } ${cell.tone}`}
              >
                {formatBdtLakh(cell.amount)}
              </p>
            </div>
          ))}
        </div>
      </section>
    );
  }
);
