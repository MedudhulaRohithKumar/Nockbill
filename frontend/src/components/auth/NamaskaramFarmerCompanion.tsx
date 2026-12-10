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

type SequenceStage = 'walk1' | 'walk2' | 'namaskaram' | 'bow';

const STAGE_TRANSFORM: Record<SequenceStage, string> = {
  walk1: 'translate3d(0, 6px, 0) scale(0.84)',
  walk2: 'translate3d(0, 2px, 0) scale(0.94)',
  namaskaram: 'translate3d(0, 0, 0) scale(1)',
  bow: 'translate3d(0, 4px, 0) scale(1.01)',
};

export const NamaskaramFarmerCompanion: React.FC<NamaskaramFarmerCompanionProps> = ({
  activeField,
  showPassword,
  usernameLength,
  isLoading,
  hasError,
  loginMode,
}) => {
  const [sequenceStage, setSequenceStage] = useState<SequenceStage>(() => {
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
    ) {
      return 'namaskaram';
    }
    return 'walk1';
  });
  const [greetPulseCount, setGreetPulseCount] = useState(0);
  const bowTimeoutRef = useRef<number | null>(null);

  // Choreographed realistic arrival: Walk forward -> Approach raising hands -> Namaskaram -> Respectful Bow -> Settle
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) {
      setSequenceStage('namaskaram');
      return;
    }

    const t1 = window.setTimeout(() => setSequenceStage('walk2'), 750);
    const t2 = window.setTimeout(() => setSequenceStage('namaskaram'), 1550);
    const t3 = window.setTimeout(() => setSequenceStage('bow'), 2350);
    const t4 = window.setTimeout(() => setSequenceStage('namaskaram'), 3400);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
      window.clearTimeout(t4);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (bowTimeoutRef.current !== null) {
        window.clearTimeout(bowTimeoutRef.current);
      }
    };
  }, []);

  const handleGreetReplay = () => {
    setGreetPulseCount((c) => c + 1);
    setSequenceStage('bow');
    if (bowTimeoutRef.current !== null) {
      window.clearTimeout(bowTimeoutRef.current);
    }
    bowTimeoutRef.current = window.setTimeout(() => {
      setSequenceStage('namaskaram');
    }, 1050);
  };

  const isPrivacyLookAway = activeField === 'password' && !showPassword;
  const isLookingAtForm = activeField === 'username' || activeField === 'shopId' || activeField === 'captcha';

  let activeFrame: SequenceStage = sequenceStage;
  if (isPrivacyLookAway) {
    activeFrame = 'bow';
  } else if (isLoading && sequenceStage !== 'walk1') {
    activeFrame = 'bow';
  }

  let orientationTransform = STAGE_TRANSFORM[activeFrame];
  if (isLookingAtForm && activeFrame === 'namaskaram') {
    const leanDeg = Math.min(4.5, 2 + usernameLength * 0.18).toFixed(1);
    orientationTransform = `perspective(900px) rotateY(${leanDeg}deg) scale(1)`;
  }

  let speechTitle =
    sequenceStage === 'walk1' || sequenceStage === 'walk2' ? 'Welcome...' : 'Namaskaram!';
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

      {/* Photorealistic Farmer Walking Forward & Performing Namaskaram (Zero helper text) */}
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
          style={{ transform: orientationTransform }}
          className="relative w-44 h-44 sm:w-64 sm:h-64 lg:w-72 lg:h-72 transition-transform duration-700 ease-out"
        >
          <img
            src="/images/farmer_real_walk1.webp"
            alt="Indian farmer walking forward toward the store counter"
            width={512}
            height={512}
            decoding="async"
            {...({ fetchPriority: 'high' } as Record<string, string>)}
            className={`farmer-real-vignette absolute inset-0 w-full h-full object-contain drop-shadow-[0_22px_32px_rgba(0,0,0,0.6)] transition-opacity duration-500 ${
              activeFrame === 'walk1' ? 'opacity-100' : 'opacity-0 pointer-events-none'
            }`}
            aria-hidden={activeFrame !== 'walk1'}
          />

          <img
            src="/images/farmer_real_walk2.webp"
            alt="Indian farmer approaching and raising hands for Namaskaram greeting"
            width={512}
            height={512}
            decoding="async"
            className={`farmer-real-vignette absolute inset-0 w-full h-full object-contain drop-shadow-[0_22px_32px_rgba(0,0,0,0.6)] transition-opacity duration-500 ${
              activeFrame === 'walk2' ? 'opacity-100' : 'opacity-0 pointer-events-none'
            }`}
            aria-hidden={activeFrame !== 'walk2'}
          />

          <img
            src="/images/farmer_real_namaskaram.webp"
            alt="Indian farmer greeting warmly with joined Namaskaram hands"
            width={512}
            height={512}
            decoding="async"
            {...({ fetchPriority: 'high' } as Record<string, string>)}
            className={`farmer-real-vignette absolute inset-0 w-full h-full object-contain drop-shadow-[0_22px_32px_rgba(0,0,0,0.6)] transition-opacity duration-500 ${
              activeFrame === 'namaskaram' ? 'opacity-100' : 'opacity-0 pointer-events-none'
            }`}
            aria-hidden={activeFrame !== 'namaskaram'}
          />

          <img
            src="/images/farmer_real_bow.webp"
            alt="Indian farmer bowing politely in respectful Namaskaram"
            width={512}
            height={512}
            decoding="async"
            className={`farmer-real-vignette absolute inset-0 w-full h-full object-contain drop-shadow-[0_22px_32px_rgba(0,0,0,0.6)] transition-opacity duration-500 ${
              activeFrame === 'bow' ? 'opacity-100' : 'opacity-0 pointer-events-none'
            }`}
            aria-hidden={activeFrame !== 'bow'}
          />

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
