import React, { useEffect, useRef, useState } from 'react';

export type LoginActiveField = 'idle' | 'shopId' | 'username' | 'password' | 'captcha';

export interface NamaskaramFarmerCompanionProps {
  activeField: LoginActiveField;
  showPassword: boolean;
  usernameLength: number;
  isLoading: boolean;
  hasError: boolean;
  loginMode: 'owner' | 'iam';
}

type FarmerPose = 'namaskaram' | 'hideEyes' | 'peek';

export const NamaskaramFarmerCompanion: React.FC<NamaskaramFarmerCompanionProps> = ({
  activeField,
  showPassword,
  usernameLength,
  isLoading,
  hasError,
  loginMode,
}) => {
  const [greetPulseCount, setGreetPulseCount] = useState(0);
  const [tilt, setTilt] = useState<{ rx: number; ry: number; tx: number; ty: number }>({
    rx: 0,
    ry: 0,
    tx: 0,
    ty: 0,
  });

  const stageRef = useRef<HTMLDivElement>(null);
  const targetTiltRef = useRef<{ rx: number; ry: number }>({ rx: 0, ry: 0 });
  const currentTiltRef = useRef<{ rx: number; ry: number }>({ rx: 0, ry: 0 });
  const rafRef = useRef<number | null>(null);

  const isHidingEyes = activeField === 'password' && !showPassword;
  const isPeeking = (activeField === 'password' && showPassword) || activeField === 'captcha';

  let activePose: FarmerPose = 'namaskaram';
  if (isHidingEyes) {
    activePose = 'hideEyes';
  } else if (isPeeking) {
    activePose = 'peek';
  }

  // Smooth spring animation driven by pointer tracking + active input focus
  useEffect(() => {
    let fieldRx = 0;
    let fieldRy = 0;

    if (activeField === 'username' || activeField === 'shopId') {
      const clampedLen = Math.min(18, Math.max(0, usernameLength));
      fieldRy = 4 + (clampedLen - 6) * 0.45;
      fieldRx = -2;
    } else if (activeField === 'password') {
      fieldRy = showPassword ? 6 : -3;
      fieldRx = 2;
    } else if (activeField === 'captcha') {
      fieldRy = 7;
      fieldRx = -3;
    } else if (greetPulseCount > 0) {
      fieldRx = -4;
      fieldRy = 0;
    }

    targetTiltRef.current = { rx: fieldRx, ry: fieldRy };
  }, [activeField, usernameLength, showPassword, greetPulseCount]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    if (reduced) return;

    let active = true;
    const tick = () => {
      if (!active) return;
      const cur = currentTiltRef.current;
      const tgt = targetTiltRef.current;
      const nextRx = cur.rx + (tgt.rx - cur.rx) * 0.14;
      const nextRy = cur.ry + (tgt.ry - cur.ry) * 0.14;

      if (Math.abs(nextRx - cur.rx) > 0.04 || Math.abs(nextRy - cur.ry) > 0.04) {
        currentTiltRef.current = { rx: nextRx, ry: nextRy };
        setTilt({
          rx: Number(nextRx.toFixed(2)),
          ry: Number(nextRy.toFixed(2)),
          tx: Number((nextRy * 0.55).toFixed(2)),
          ty: Number((-nextRx * 0.45).toFixed(2)),
        });
      }
      rafRef.current = window.requestAnimationFrame(tick);
    };

    rafRef.current = window.requestAnimationFrame(tick);
    return () => {
      active = false;
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width - 0.5;
    const ny = (e.clientY - rect.top) / rect.height - 0.5;
    targetTiltRef.current = {
      rx: Math.max(-10, Math.min(10, -ny * 18)),
      ry: Math.max(-12, Math.min(12, nx * 22)),
    };
  };

  const handlePointerLeave = () => {
    targetTiltRef.current = { rx: 0, ry: 0 };
  };

  let speechTitle = 'Namaskaram!';
  let speechLine =
    loginMode === 'iam'
      ? 'Counter Terminal Ready — enter Shop ID and Staff credentials.'
      : 'Welcome to NockBill! Sign in to run fast billing & inventory.';

  if (isLoading) {
    speechTitle = 'Opening Your Store...';
    speechLine = 'Verifying your credentials and preparing your live counter.';
  } else if (hasError) {
    speechTitle = 'Check Details & Retry';
    speechLine = 'Double-check your credentials or refresh the security code.';
  } else if (isHidingEyes) {
    speechTitle = 'Hands Over Eyes!';
    speechLine = 'Password privacy mode active — your keystrokes are hidden.';
  } else if (activeField === 'password' && showPassword) {
    speechTitle = 'Quick Peek!';
    speechLine = 'Password visibility is on — ensure your screen is private.';
  } else if (activeField === 'captcha') {
    speechTitle = 'Security Peek!';
    speechLine = 'Type the 6 characters shown in the verification box.';
  } else if (activeField === 'shopId') {
    speechTitle = 'Store Code Ready';
    speechLine = 'Enter your Shop Account ID (e.g. SHOP-00001) or GSTIN.';
  } else if (activeField === 'username') {
    speechTitle = 'Namaskaram, Partner!';
    speechLine =
      loginMode === 'iam'
        ? 'Enter your assigned staff username.'
        : 'Type your registered email, 10-digit mobile, or GSTIN.';
  } else if (greetPulseCount > 0) {
    speechTitle = 'Namaskaram Ji!';
    speechLine = 'Wishing you a brisk & prosperous counter day ahead!';
  }

  return (
    <div
      ref={stageRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className="farmer-3d-stage flex flex-col items-center text-center select-none w-full max-w-sm mx-auto"
      data-purpose="namaskaram-farmer-companion"
    >
      {/* Dynamic 3D Depth Speech Bubble */}
      <div
        key={`${activeField}-${showPassword}-${hasError}-${isLoading}-${greetPulseCount}`}
        className={`relative mb-2 sm:mb-2.5 px-3.5 py-2 rounded-2xl border backdrop-blur-md shadow-xl transition-all duration-300 max-w-xs ${
          hasError
            ? 'bg-rose-950/90 border-rose-400/50 text-rose-100'
            : isHidingEyes
            ? 'bg-emerald-950/90 border-amber-400/55 text-emerald-50'
            : 'bg-emerald-950/85 border-emerald-400/40 text-emerald-50'
        }`}
      >
        <p className="text-xs sm:text-sm font-black tracking-tight text-amber-300">
          {speechTitle}
        </p>
        <p className="text-[11px] text-emerald-100/90 mt-0.5 leading-snug">
          {speechLine}
        </p>
        <span
          aria-hidden="true"
          className="hidden sm:block absolute -bottom-1.5 left-1/2 -translate-x-1/2 w-3 h-3 rotate-45 bg-emerald-950 border-r border-b border-emerald-400/40"
        />
      </div>

      {/* Interactive 3D Character Portrait Stage */}
      <button
        type="button"
        onClick={() => setGreetPulseCount((c) => c + 1)}
        aria-label="Greet 3D Farmer Companion with Namaskaram"
        className="group relative flex flex-col items-center justify-center rounded-full p-1 focus:outline-none focus:ring-2 focus:ring-emerald-400/70 cursor-pointer"
      >
        {/* Warm Emerald & Gold Ambient Studio Glow */}
        <div
          aria-hidden="true"
          className={`absolute inset-4 rounded-full blur-2xl transition-all duration-500 pointer-events-none ${
            hasError
              ? 'bg-gradient-to-tr from-rose-500/30 via-amber-400/15 to-emerald-400/15'
              : 'bg-gradient-to-tr from-emerald-500/30 via-amber-400/20 to-emerald-300/25 group-hover:scale-110'
          }`}
        />

        {/* Rotating 3D Orbital Pedestal Ring */}
        <div
          aria-hidden="true"
          className={`farmer-3d-orbit-ring pointer-events-none absolute -bottom-1 w-48 sm:w-56 h-48 sm:h-56 rounded-full border-2 border-dashed ${
            isLoading ? 'border-amber-300/65' : 'border-emerald-400/35'
          }`}
        />

        {/* Interactive 3D Transform Container */}
        <div
          style={{
            transform: `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg) translate3d(${tilt.tx}px, ${tilt.ty}px, 14px)`,
          }}
          className={`farmer-3d-card relative w-52 h-52 sm:w-64 sm:h-64 lg:w-72 lg:h-72 ${
            activeField === 'idle' || greetPulseCount > 0 ? 'animate-farmer-float' : ''
          }`}
        >
          {/* Pose 1: 3D Namaskaram Greeting */}
          <img
            src="/images/farmer_3d_namaskaram.webp"
            alt="3D Indian farmer companion greeting with folded Namaskaram hands"
            width={512}
            height={512}
            decoding="async"
            {...({ fetchPriority: 'high' } as Record<string, string>)}
            className={`farmer-3d-feather-mask absolute inset-0 w-full h-full object-contain drop-shadow-[0_24px_34px_rgba(0,0,0,0.65)] transition-all duration-300 ${
              activePose === 'namaskaram'
                ? 'opacity-100 scale-100'
                : 'opacity-0 scale-95 pointer-events-none'
            }`}
            aria-hidden={activePose !== 'namaskaram'}
          />

          {/* Pose 2: 3D Privacy Hands Over Eyes */}
          <img
            src="/images/farmer_3d_hide_eyes.webp"
            alt="3D Indian farmer companion politely covering eyes while entering password"
            width={512}
            height={512}
            decoding="async"
            className={`farmer-3d-feather-mask absolute inset-0 w-full h-full object-contain drop-shadow-[0_24px_34px_rgba(0,0,0,0.65)] transition-all duration-300 ${
              activePose === 'hideEyes'
                ? 'opacity-100 scale-105'
                : 'opacity-0 scale-95 pointer-events-none'
            }`}
            aria-hidden={activePose !== 'hideEyes'}
          />

          {/* Pose 3: 3D Playful Peek */}
          <img
            src="/images/farmer_3d_peek.webp"
            alt="3D Indian farmer companion playfully peeking between fingers"
            width={512}
            height={512}
            decoding="async"
            className={`farmer-3d-feather-mask absolute inset-0 w-full h-full object-contain drop-shadow-[0_24px_34px_rgba(0,0,0,0.65)] transition-all duration-300 ${
              activePose === 'peek'
                ? 'opacity-100 scale-105'
                : 'opacity-0 scale-95 pointer-events-none'
            }`}
            aria-hidden={activePose !== 'peek'}
          />

          {/* Parallax 3D Golden Grain Sparkles & Privacy Shield Badge */}
          <span
            aria-hidden="true"
            className="farmer-3d-spark absolute top-6 left-4 w-2.5 h-2.5 rounded-full bg-amber-300 shadow-[0_0_12px_#fcd34d]"
          />
          <span
            aria-hidden="true"
            className="farmer-3d-spark absolute top-14 right-5 w-2 h-2 rounded-full bg-emerald-300 shadow-[0_0_10px_#6ee7b7] [animation-delay:0.9s]"
          />
          {isHidingEyes && (
            <span
              style={{ transform: 'translateZ(36px)' }}
              className="absolute bottom-3 left-1/2 -translate-x-1/2 px-2.5 py-0.5 rounded-full bg-amber-400 text-slate-950 font-mono text-[10px] font-black uppercase tracking-wider shadow-lg whitespace-nowrap"
            >
              Privacy Shield Active
            </span>
          )}
        </div>

        <span className="mt-1 inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full bg-emerald-900/70 border border-emerald-400/35 text-[10px] font-mono font-bold text-emerald-200 group-hover:bg-emerald-800/90 transition-colors">
          <span>Move cursor or tap • NockBill 3D Sathi</span>
        </span>
      </button>
    </div>
  );
};
