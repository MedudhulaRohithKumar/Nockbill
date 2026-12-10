import React, { useEffect, useRef, useState } from 'react';
import {
  createInitialRigState,
  FarmerActiveField,
  renderFarmerFrame,
  stepFarmerRig,
} from './farmer3dRenderer';

export type LoginActiveField = FarmerActiveField;

export interface NamaskaramFarmerCompanionProps {
  activeField: LoginActiveField;
  showPassword: boolean;
  usernameLength: number;
  isLoading: boolean;
  hasError: boolean;
  loginMode: 'owner' | 'iam';
}

export const NamaskaramFarmerCompanion: React.FC<NamaskaramFarmerCompanionProps> = ({
  activeField,
  showPassword,
  usernameLength,
  isLoading,
  hasError,
  loginMode,
}) => {
  const [greetPulseCount, setGreetPulseCount] = useState(0);
  const [hasArrived, setHasArrived] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const pointerRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const bowPulseStartRef = useRef<number | null>(null);
  const propsRef = useRef<NamaskaramFarmerCompanionProps>({
    activeField,
    showPassword,
    usernameLength,
    isLoading,
    hasError,
    loginMode,
  });

  useEffect(() => {
    propsRef.current = {
      activeField,
      showPassword,
      usernameLength,
      isLoading,
      hasError,
      loginMode,
    };
  }, [activeField, showPassword, usernameLength, isLoading, hasError, loginMode]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reducedMotion = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
    const rig = createInitialRigState(reducedMotion);
    if (reducedMotion) {
      setHasArrived(true);
    }

    const syncCanvasSize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const targetW = Math.max(260, Math.round(rect.width * dpr));
      const targetH = Math.max(300, Math.round(rect.height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      return { logicalW: Math.max(260, rect.width), logicalH: Math.max(300, rect.height) };
    };

    let dims = syncCanvasSize();
    const startMs = performance.now();
    let prevMs = startMs;
    let arrivedNotified = reducedMotion;
    let rafId: number | null = null;

    const frame = (nowMs: number) => {
      const dtSec = Math.min(0.05, Math.max(0.001, (nowMs - prevMs) / 1000));
      prevMs = nowMs;
      const elapsedSec = (nowMs - startMs) / 1000;

      if (!arrivedNotified && elapsedSec >= 1.85) {
        arrivedNotified = true;
        setHasArrived(true);
      }

      const cur = propsRef.current;
      const bowPulseElapsedSec =
        bowPulseStartRef.current !== null ? (nowMs - bowPulseStartRef.current) / 1000 : null;

      stepFarmerRig(
        rig,
        {
          elapsedSec,
          activeField: cur.activeField,
          showPassword: cur.showPassword,
          usernameLength: cur.usernameLength,
          isLoading: cur.isLoading,
          hasError: cur.hasError,
          pointerX: pointerRef.current.x,
          pointerY: pointerRef.current.y,
          bowPulseElapsedSec,
        },
        dtSec,
        reducedMotion
      );

      renderFarmerFrame(ctx, dims.logicalW, dims.logicalH, rig, elapsedSec);

      if (!reducedMotion) {
        rafId = window.requestAnimationFrame(frame);
      }
    };

    const handleResize = () => {
      dims = syncCanvasSize();
    };
    window.addEventListener('resize', handleResize, { passive: true });
    rafId = window.requestAnimationFrame(frame);

    return () => {
      window.removeEventListener('resize', handleResize);
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, []);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
    pointerRef.current = {
      x: Math.max(-1, Math.min(1, nx)),
      y: Math.max(-1, Math.min(1, ny)),
    };
  };

  const handlePointerLeave = () => {
    pointerRef.current = { x: 0, y: 0 };
  };

  const handleGreetClick = () => {
    bowPulseStartRef.current = performance.now();
    setGreetPulseCount((c) => c + 1);
  };

  const isHidingEyes = activeField === 'password' && !showPassword;
  let speechTitle = hasArrived ? 'Namaskaram!' : 'Welcome...';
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
    speechLine = 'Password privacy active — your keystrokes stay hidden.';
  } else if (activeField === 'password' && showPassword) {
    speechTitle = 'Quick Peek!';
    speechLine = 'Password visibility is on — ensure your screen is private.';
  } else if (activeField === 'captcha') {
    speechTitle = 'Final Check!';
    speechLine = 'Enter the 6 characters from the security verification box.';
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
      ref={containerRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className="flex flex-col items-center text-center select-none w-full max-w-sm mx-auto"
      data-purpose="namaskaram-farmer-companion"
    >
      {/* Dynamic Speech Bubble */}
      <div
        key={`${speechTitle}-${hasError}-${isLoading}`}
        className={`relative mb-1 px-3.5 py-2 rounded-2xl border backdrop-blur-md shadow-xl transition-all duration-300 max-w-xs ${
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

      {/* Full-Body Walking & Namaskaram 3D Canvas Stage (Zero helper prompt text) */}
      <button
        type="button"
        onClick={handleGreetClick}
        aria-label="Animated 3D Indian farmer walking forward and greeting with Namaskaram"
        className="group relative flex items-center justify-center rounded-3xl focus:outline-none focus:ring-2 focus:ring-emerald-400/60 cursor-pointer"
      >
        <canvas
          ref={canvasRef}
          className="w-[270px] h-[300px] sm:w-[320px] sm:h-[350px] lg:w-[335px] lg:h-[375px] block"
        />
      </button>
    </div>
  );
};
