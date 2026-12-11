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

const FRAME_SIZE = 320;
const GRID_COLS = 6;
const TOTAL_FRAMES = 36;
const NAMASKARAM_FRAME = 24;
const BOW_FRAME = 35;
const WALK_DURATION_SEC = 1.35;
const INTRO_BOW_DURATION_SEC = 1.25;
const REPLAY_BOW_DURATION_SEC = 1.15;

const SPRITE_SHEET_SRC = '/images/farmer_namaskaram_sheet.webp';
const POSTER_SRC = '/images/farmer_real_namaskaram.webp';

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

function drawFrameCell(
  ctx: CanvasRenderingContext2D,
  sheet: HTMLImageElement,
  frameIndex: number,
  destW: number,
  destH: number,
  alpha: number
): void {
  const idx = clamp(Math.round(frameIndex), 0, TOTAL_FRAMES - 1);
  const col = idx % GRID_COLS;
  const row = Math.floor(idx / GRID_COLS);
  ctx.globalAlpha = alpha;
  ctx.drawImage(
    sheet,
    col * FRAME_SIZE,
    row * FRAME_SIZE,
    FRAME_SIZE,
    FRAME_SIZE,
    0,
    0,
    destW,
    destH
  );
}

export const NamaskaramFarmerCompanion: React.FC<NamaskaramFarmerCompanionProps> = ({
  activeField,
  showPassword,
  usernameLength,
  isLoading,
  hasError,
  loginMode,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const sheetImgRef = useRef<HTMLImageElement | null>(null);

  const [sheetReady, setSheetReady] = useState(false);
  const [introComplete, setIntroComplete] = useState(false);
  const [greetPulseCount, setGreetPulseCount] = useState(0);
  const [reducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  });

  const isPrivacyLookAway = activeField === 'password' && !showPassword;
  const isLookingAtForm =
    activeField === 'username' || activeField === 'shopId' || activeField === 'captcha';

  // Store reactive props in ref so typing never restarts the 60 FPS animation loop
  const livePropsRef = useRef({
    activeField,
    showPassword,
    usernameLength,
    isLoading,
    isPrivacyLookAway,
    isLookingAtForm,
  });
  livePropsRef.current = {
    activeField,
    showPassword,
    usernameLength,
    isLoading,
    isPrivacyLookAway,
    isLookingAtForm,
  };

  const replayStartRef = useRef<number | null>(null);
  const introDoneNotifiedRef = useRef(false);

  // Preload 6x6 optical-flow sprite sheet asynchronously while instant poster renders
  useEffect(() => {
    if (typeof window === 'undefined' || reducedMotion) {
      setIntroComplete(true);
      return;
    }

    let cancelled = false;
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      if (cancelled) return;
      sheetImgRef.current = img;
      setSheetReady(true);
    };
    img.src = SPRITE_SHEET_SRC;

    return () => {
      cancelled = true;
    };
  }, [reducedMotion]);

  // Keep canvas backing store sharp at device pixel ratio without resizing inside rAF
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || reducedMotion) return;

    const syncCanvasSize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.max(200, Math.round(rect.width * dpr));
      const targetH = Math.max(200, Math.round(rect.height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
    };

    syncCanvasSize();
    const observer =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncCanvasSize) : null;
    observer?.observe(canvas);
    window.addEventListener('resize', syncCanvasSize);

    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', syncCanvasSize);
    };
  }, [reducedMotion, sheetReady]);

  // Continuous 60 FPS spring-smoothed sprite + kinematic walk/bow renderer
  useEffect(() => {
    if (typeof window === 'undefined' || reducedMotion || !sheetReady) return;
    const canvas = canvasRef.current;
    const sheet = sheetImgRef.current;
    if (!canvas || !sheet) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let startTs: number | null = null;
    let lastTs: number | null = null;
    let curFrame = 0;
    let curScale = 0.78;
    let curBobY = 0;
    let curSwayDeg = 0;
    let curYawDeg = 0;

    const renderTick = (nowMs: number) => {
      if (document.hidden) {
        lastTs = nowMs;
        rafId = window.requestAnimationFrame(renderTick);
        return;
      }

      if (startTs === null) startTs = nowMs;
      if (lastTs === null) lastTs = nowMs;
      const dt = clamp((nowMs - lastTs) / 1000, 0.001, 0.05);
      lastTs = nowMs;
      const elapsed = (nowMs - startTs) / 1000;

      if (!introDoneNotifiedRef.current && elapsed >= WALK_DURATION_SEC * 0.78) {
        introDoneNotifiedRef.current = true;
        setIntroComplete(true);
      }

      const propsNow = livePropsRef.current;
      let targetFrame = NAMASKARAM_FRAME;
      let targetScale = 1;
      let targetBobY = 0;
      let targetSwayDeg = 0;
      let targetYawDeg = 0;
      let frameLerpSpeed = 14;

      if (elapsed < WALK_DURATION_SEC) {
        const u = clamp(elapsed / WALK_DURATION_SEC, 0, 1);
        const easeOut = 1 - Math.pow(1 - u, 3);
        const gaitEnvelope = Math.sin(u * Math.PI);
        targetFrame = easeOut * NAMASKARAM_FRAME;
        targetScale = 0.78 + 0.22 * easeOut;
        targetBobY = -Math.abs(Math.sin(u * Math.PI * 3)) * 5.5 * gaitEnvelope;
        targetSwayDeg = Math.sin(u * Math.PI * 3) * 1.3 * gaitEnvelope;
        frameLerpSpeed = 24;
      } else if (elapsed < WALK_DURATION_SEC + INTRO_BOW_DURATION_SEC) {
        const b = clamp((elapsed - WALK_DURATION_SEC) / INTRO_BOW_DURATION_SEC, 0, 1);
        const bowCurve = 0.5 - 0.5 * Math.cos(b * Math.PI * 2);
        targetFrame = NAMASKARAM_FRAME + bowCurve * (BOW_FRAME - NAMASKARAM_FRAME);
        targetScale = 1 + bowCurve * 0.015;
        targetBobY = bowCurve * 3.5;
        frameLerpSpeed = 22;
      } else {
        // Living subtle breathing + gentle interactive form response
        const breath = Math.sin((elapsed - 2.6) * 2.1);
        targetScale = 1 + 0.006 * breath;
        targetBobY = breath * 1.1;

        if (propsNow.isPrivacyLookAway) {
          targetFrame = BOW_FRAME;
          targetScale = 1.01;
          targetBobY = 3.5;
          frameLerpSpeed = 12;
        } else if (propsNow.isLoading) {
          targetFrame = BOW_FRAME - 1;
          targetScale = 1.01;
          targetBobY = 3;
          frameLerpSpeed = 11;
        } else if (replayStartRef.current !== null) {
          const replayElapsed = (nowMs - replayStartRef.current) / 1000;
          if (replayElapsed <= REPLAY_BOW_DURATION_SEC) {
            const rb = clamp(replayElapsed / REPLAY_BOW_DURATION_SEC, 0, 1);
            const bowCurve = 0.5 - 0.5 * Math.cos(rb * Math.PI * 2);
            targetFrame = NAMASKARAM_FRAME + bowCurve * (BOW_FRAME - NAMASKARAM_FRAME);
            targetScale = 1 + bowCurve * 0.015;
            targetBobY = bowCurve * 3.5;
            frameLerpSpeed = 22;
          } else {
            replayStartRef.current = null;
          }
        } else {
          // Subtle living head nod pulse every ~5.2s keeping frames close to crisp Namaskaram
          const idleClock = (elapsed - 2.6) % 5.2;
          if (idleClock > 4.25) {
            const np = (idleClock - 4.25) / 0.95;
            const nodBell = 0.5 - 0.5 * Math.cos(np * Math.PI * 2);
            targetFrame = NAMASKARAM_FRAME + nodBell * 1.8;
            targetBobY += nodBell * 1.6;
          }
        }

        if (propsNow.isLookingAtForm && !propsNow.isPrivacyLookAway) {
          targetYawDeg = Math.min(4.5, 2 + propsNow.usernameLength * 0.18);
        }
      }

      const alphaF = 1 - Math.exp(-frameLerpSpeed * dt);
      const alphaK = 1 - Math.exp(-12 * dt);
      curFrame += (targetFrame - curFrame) * alphaF;
      curScale += (targetScale - curScale) * alphaK;
      curBobY += (targetBobY - curBobY) * alphaK;
      curSwayDeg += (targetSwayDeg - curSwayDeg) * alphaK;
      curYawDeg += (targetYawDeg - curYawDeg) * alphaK;

      const cw = canvas.width;
      const ch = canvas.height;
      ctx.clearRect(0, 0, cw, ch);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';

      // Sub-frame temporal blend between adjacent optical-flow frames for true 60 FPS smoothness
      const frameBase = Math.floor(curFrame);
      const frac = curFrame - frameBase;
      drawFrameCell(ctx, sheet, frameBase, cw, ch, 1);
      if (frac > 0.01 && frameBase < TOTAL_FRAMES - 1) {
        drawFrameCell(ctx, sheet, frameBase + 1, cw, ch, frac);
      }
      ctx.globalAlpha = 1;

      if (stageRef.current) {
        const sStr = Number.isFinite(curScale) ? curScale.toFixed(4) : '1';
        const yStr = Number.isFinite(curBobY) ? curBobY.toFixed(2) : '0';
        const rZ = Number.isFinite(curSwayDeg) ? curSwayDeg.toFixed(2) : '0';
        const rY = Number.isFinite(curYawDeg) ? curYawDeg.toFixed(2) : '0';
        stageRef.current.style.transform = `perspective(900px) translate3d(0, ${yStr}px, 0) rotateZ(${rZ}deg) rotateY(${rY}deg) scale(${sStr})`;
      }

      rafId = window.requestAnimationFrame(renderTick);
    };

    rafId = window.requestAnimationFrame(renderTick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [reducedMotion, sheetReady]);

  const handleGreetReplay = () => {
    setGreetPulseCount((c) => c + 1);
    if (typeof performance !== 'undefined') {
      replayStartRef.current = performance.now();
    }
  };

  let speechTitle = introComplete || reducedMotion ? 'Namaskaram!' : 'Welcome...';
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
  } else if (isPrivacyLookAway) {
    speechTitle = 'Looking Away Politely';
    speechLine = 'Password privacy active — your keystrokes stay hidden.';
  } else if (activeField === 'password' && showPassword) {
    speechTitle = 'Quick Check!';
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
      className="flex flex-col items-center text-center select-none w-full max-w-sm mx-auto"
      data-purpose="namaskaram-farmer-companion"
    >
      {/* Dynamic Speech Bubble */}
      <div
        key={`${speechTitle}-${hasError}-${isLoading}`}
        className={`relative mb-2 px-3.5 py-2 rounded-2xl border backdrop-blur-md shadow-xl transition-all duration-300 max-w-xs ${
          hasError
            ? 'bg-rose-950/90 border-rose-400/50 text-rose-100'
            : isPrivacyLookAway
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

      {/* Smooth 60 FPS Optical-Flow Photorealistic Farmer Companion */}
      <button
        type="button"
        onClick={handleGreetReplay}
        aria-label="Indian farmer walking forward and greeting with Namaskaram"
        className="group relative flex items-center justify-center rounded-full p-1 focus:outline-none focus:ring-2 focus:ring-emerald-400/60 cursor-pointer"
      >
        <div
          aria-hidden="true"
          className="absolute inset-4 rounded-full bg-gradient-to-tr from-emerald-500/20 via-amber-400/15 to-emerald-300/20 blur-2xl pointer-events-none"
        />

        <div
          ref={stageRef}
          className="relative w-44 h-44 sm:w-64 sm:h-64 lg:w-72 lg:h-72 will-change-transform"
        >
          {/* Instant first-paint & reduced-motion poster */}
          <img
            src={POSTER_SRC}
            alt="Indian farmer greeting warmly with joined Namaskaram hands"
            width={512}
            height={512}
            decoding="async"
            {...({ fetchPriority: 'high' } as Record<string, string>)}
            className={`farmer-real-vignette absolute inset-0 w-full h-full object-contain drop-shadow-[0_22px_32px_rgba(0,0,0,0.6)] transition-opacity duration-300 ${
              sheetReady && !reducedMotion ? 'opacity-0 pointer-events-none' : 'opacity-100'
            }`}
          />

          {/* 60 FPS sub-frame blended motion sprite canvas */}
          {!reducedMotion && (
            <canvas
              ref={canvasRef}
              aria-hidden={!sheetReady}
              className={`farmer-real-vignette absolute inset-0 w-full h-full drop-shadow-[0_22px_32px_rgba(0,0,0,0.6)] transition-opacity duration-300 ${
                sheetReady ? 'opacity-100' : 'opacity-0 pointer-events-none'
              }`}
            />
          )}

          {isPrivacyLookAway && (
            <span className="absolute bottom-3 left-1/2 -translate-x-1/2 px-2.5 py-0.5 rounded-full bg-amber-400 text-slate-950 font-mono text-[10px] font-black uppercase tracking-wider shadow-lg whitespace-nowrap">
              Privacy Mode Active
            </span>
          )}
        </div>
      </button>
    </div>
  );
};
