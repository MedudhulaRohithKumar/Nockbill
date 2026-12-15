import React, { useEffect, useRef, useState } from 'react';
import { RefreshCw, ShieldAlert, Clock, Mail, CalendarClock } from 'lucide-react';

export interface MaintenanceStatus {
  maintenance_mode: boolean;
  title: string;
  message: string;
  started_at_iso?: string | null;
  expected_end_iso?: string | null;
  expected_end_at?: string | null;
  duration_minutes?: number | null;
  auto_disable_at_end?: boolean;
}

interface MaintenanceScreenProps {
  status: MaintenanceStatus;
  checking: boolean;
  onRetry: () => void;
}

function formatLocalTimestamp(iso?: string | null): string | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function formatRemainingParts(msLeft: number): { hrs: string; mins: string; secs: string } {
  const totalSec = Math.max(0, Math.floor(msLeft / 1000));
  const hrs = String(Math.floor(totalSec / 3600)).padStart(2, '0');
  const mins = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0');
  const secs = String(totalSec % 60).padStart(2, '0');
  return { hrs, mins, secs };
}

export const MaintenanceScreen: React.FC<MaintenanceScreenProps> = ({
  status,
  checking,
  onRetry,
}) => {
  const endMs = status.expected_end_iso ? Date.parse(status.expected_end_iso) : Number.NaN;
  const hasValidEnd = Number.isFinite(endMs);
  const [remainingMs, setRemainingMs] = useState<number>(() =>
    hasValidEnd ? Math.max(0, endMs - Date.now()) : 0
  );
  const autoRetriedRef = useRef<boolean>(false);

  useEffect(() => {
    autoRetriedRef.current = false;
    if (!hasValidEnd) {
      setRemainingMs(0);
      return;
    }
    const tick = () => {
      const next = Math.max(0, endMs - Date.now());
      setRemainingMs(next);
      if (next === 0 && !autoRetriedRef.current) {
        autoRetriedRef.current = true;
        onRetry();
      }
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [endMs, hasValidEnd, onRetry]);

  const countdown = formatRemainingParts(remainingMs);
  const formattedStart = formatLocalTimestamp(status.started_at_iso);
  const formattedEnd = status.expected_end_at || formatLocalTimestamp(status.expected_end_iso);

  return (
    <main className="min-h-dvh w-full bg-[#07110e] text-slate-100 flex flex-col items-center justify-center px-4 py-10 relative overflow-hidden">
      <div
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_0%,rgba(16,185,129,0.16),transparent_60%)]"
        aria-hidden="true"
      />
      <div className="relative z-10 w-full max-w-lg rounded-2xl bg-[#0e1a16]/95 border border-emerald-900/60 shadow-2xl p-6 sm:p-8 space-y-6">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src="/favicon.svg"
              alt="NockBill Solutions Logo"
              className="w-10 h-10 rounded-xl shadow-md"
              width={40}
              height={40}
            />
            <div>
              <p className="text-base font-bold tracking-tight text-white">NockBill Solutions</p>
              <p className="text-xs text-emerald-400/90 font-mono">AGRO BILLING ERP</p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/15 border border-amber-400/40 text-amber-300 text-xs font-mono font-semibold">
            <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
            MAINTENANCE
          </span>
        </div>

        <div className="space-y-2.5 border-t border-emerald-900/50 pt-5">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
            {status.title || 'Scheduled Platform Maintenance'}
          </h1>
          <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
            {status.message ||
              'NockBill is currently undergoing scheduled maintenance. Your store records, invoices, and Khata ledgers are completely safe.'}
          </p>
        </div>

        {hasValidEnd && remainingMs > 0 && (
          <div className="rounded-xl bg-[#091310] border border-emerald-500/30 p-4 space-y-2">
            <div className="flex items-center justify-between text-xs font-mono text-emerald-300/90">
              <span className="inline-flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                ESTIMATED TIME REMAINING
              </span>
              {status.duration_minutes ? (
                <span className="text-slate-400">{status.duration_minutes} MIN WINDOW</span>
              ) : null}
            </div>
            <div className="grid grid-cols-3 gap-2 text-center pt-1" aria-live="polite">
              <div className="rounded-lg bg-[#0e1a16] border border-emerald-900/60 py-2">
                <p className="text-2xl font-mono font-bold text-white tabular-nums">{countdown.hrs}</p>
                <p className="text-[10px] font-mono uppercase tracking-wider text-slate-400">Hours</p>
              </div>
              <div className="rounded-lg bg-[#0e1a16] border border-emerald-900/60 py-2">
                <p className="text-2xl font-mono font-bold text-white tabular-nums">{countdown.mins}</p>
                <p className="text-[10px] font-mono uppercase tracking-wider text-slate-400">Minutes</p>
              </div>
              <div className="rounded-lg bg-[#0e1a16] border border-emerald-900/60 py-2">
                <p className="text-2xl font-mono font-bold text-emerald-400 tabular-nums">{countdown.secs}</p>
                <p className="text-[10px] font-mono uppercase tracking-wider text-slate-400">Seconds</p>
              </div>
            </div>
          </div>
        )}

        {(formattedEnd || formattedStart) && (
          <div className="rounded-xl bg-[#091310] border border-emerald-900/60 px-4 py-3 space-y-1.5 text-sm">
            {formattedStart && (
              <div className="flex items-center justify-between gap-2 text-slate-300">
                <span className="inline-flex items-center gap-2 text-xs text-slate-400">
                  <CalendarClock className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                  Started At
                </span>
                <strong className="font-mono text-xs text-slate-200">{formattedStart}</strong>
              </div>
            )}
            {formattedEnd && (
              <div className="flex items-center justify-between gap-2 text-emerald-300">
                <span className="inline-flex items-center gap-2 text-xs text-emerald-400/90">
                  <Clock className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                  Estimated Return
                </span>
                <strong className="font-mono text-xs text-white">{formattedEnd}</strong>
              </div>
            )}
          </div>
        )}

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-2">
          <button
            type="button"
            onClick={onRetry}
            disabled={checking}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-semibold text-sm transition-colors"
          >
            <RefreshCw className={`w-4 h-4 ${checking ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{checking ? 'Checking Status...' : 'Check Status & Refresh'}</span>
          </button>
          <a
            href="mailto:support@nockbill.com?subject=NockBill%20Maintenance%20Inquiry"
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#091310] hover:bg-emerald-950/60 border border-emerald-900/60 text-slate-200 text-sm font-medium transition-colors"
          >
            <Mail className="w-4 h-4 text-emerald-400" aria-hidden="true" />
            <span>Contact Support</span>
          </a>
        </div>

        <p className="text-xs text-slate-400 font-mono text-center pt-2 border-t border-emerald-900/40">
          Zero data loss guarantee • Automated encrypted backups active
        </p>
      </div>
    </main>
  );
};
