import React, { useState, useEffect } from 'react';

export interface OrbitalLoaderProps {
  progress?: number;
  label?: string;
  subtext?: string;
  fullscreen?: boolean;
}

export const OrbitalLoader: React.FC<OrbitalLoaderProps> = ({
  progress: externalProgress,
  label = 'Loading NockBill OS...',
  subtext = 'Initializing fast-counter modules & secure grid...',
  fullscreen = true,
}) => {
  const [internalProgress, setInternalProgress] = useState<number>(14);

  useEffect(() => {
    if (externalProgress !== undefined) return;
    const interval = setInterval(() => {
      setInternalProgress((prev) => {
        if (prev >= 98) return 98;
        const jump = Math.floor(Math.random() * 8) + 4;
        return Math.min(prev + jump, 98);
      });
    }, 160);
    return () => clearInterval(interval);
  }, [externalProgress]);

  const displayProgress = externalProgress !== undefined ? externalProgress : internalProgress;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex flex-col items-center justify-center select-none ${
        fullscreen
          ? 'fixed inset-0 z-50 min-h-screen w-full bg-[#031c10] text-white px-4'
          : 'w-full py-12 text-white'
      }`}
    >
      {/* ─── COMPACT ORBITAL ROTATING RINGS SYSTEM ─────────────────────────── */}
      <div className="relative w-20 h-20 sm:w-24 sm:h-24 flex items-center justify-center">
        {/* Outer Orbit Track */}
        <div className="absolute inset-0 rounded-full border border-emerald-500/20 border-dashed animate-[spin_16s_linear_infinite]" />

        {/* Orbit Ring 1 (Emerald Satellites - Clockwise) */}
        <div className="absolute inset-1.5 rounded-full border border-emerald-400/35 animate-[spin_7s_linear_infinite]">
          <span className="absolute -top-1 left-1/2 -translate-x-1/2 w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399]" />
          <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-1.5 h-1.5 rounded-full bg-emerald-300 shadow-[0_0_6px_#6ee7b7]" />
        </div>

        {/* Orbit Ring 2 (Teal Satellites - Counter-Clockwise, Tilted) */}
        <div
          className="absolute inset-3.5 rounded-full border border-teal-300/40 animate-[spin_4.5s_linear_infinite_reverse]"
          style={{ transform: 'rotate(45deg)' }}
        >
          <span className="absolute top-1/2 -left-1 -translate-y-1/2 w-1.5 h-1.5 rounded-full bg-teal-300 shadow-[0_0_8px_#5eead4]" />
          <span className="absolute top-1/2 -right-0.5 -translate-y-1/2 w-1 h-1 rounded-full bg-teal-200" />
        </div>

        {/* Orbit Ring 3 (Inner Amber Orbit) */}
        <div className="absolute inset-6 rounded-full border border-amber-300/40 border-dotted animate-[spin_3s_linear_infinite]">
          <span className="absolute -top-0.5 left-1/2 -translate-x-1/2 w-1.5 h-1.5 rounded-full bg-amber-300 shadow-[0_0_6px_#fcd34d]" />
        </div>

        {/* Pulsing Core Aura */}
        <div className="absolute w-10 h-10 rounded-full bg-emerald-500/25 blur-md animate-pulse" />

        {/* Center Progress Telemetry */}
        <div className="relative z-10 flex flex-col items-center justify-center text-center">
          <div className="font-mono text-base sm:text-lg font-black text-white tracking-tight drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)]">
            {Math.round(displayProgress)}
            <span className="text-emerald-400 text-[10px] ml-0.5 font-bold">%</span>
          </div>
          <span className="text-[8px] uppercase tracking-widest text-emerald-300 font-mono font-bold">
            SYNCING
          </span>
        </div>
      </div>

      {/* ─── TEXT TELEMETRY ─────────────────────────────────────────────────── */}
      <div className="mt-3.5 text-center space-y-0.5 px-4 max-w-xs">
        <h3 className="font-['Grandstander'] text-sm sm:text-base font-black text-white tracking-tight drop-shadow-sm">
          {label}
        </h3>
        <p className="font-mono text-[11px] text-emerald-200/80 leading-snug">
          {subtext}
        </p>
      </div>

      {/* Progress Bar Indicator */}
      <div className="w-32 sm:w-40 h-1 bg-emerald-950/80 rounded-full overflow-hidden mt-3 border border-emerald-800/60">
        <div
          className="h-full bg-gradient-to-r from-emerald-500 via-teal-400 to-emerald-300 transition-all duration-300 rounded-full"
          style={{ width: `${Math.min(100, Math.max(0, displayProgress))}%` }}
        />
      </div>
    </div>
  );
};
