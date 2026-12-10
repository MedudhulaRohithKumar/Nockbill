import React, { useState } from 'react';

export type LoginActiveField = 'idle' | 'shopId' | 'username' | 'password' | 'captcha';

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

  const isHidingEyes = activeField === 'password' && !showPassword;
  const isPeeking = activeField === 'password' && showPassword;

  // Eye pupil tracking while entering username or shopId
  let pupilX = 0;
  let pupilY = 0;
  if (activeField === 'username' || activeField === 'shopId') {
    pupilX = Math.min(4, Math.max(-4, (usernameLength - 7) * 0.4));
    pupilY = 1.5;
  } else if (activeField === 'captcha') {
    pupilX = 2.5;
    pupilY = 2.5;
  } else if (isPeeking) {
    pupilX = 2;
    pupilY = 1;
  }

  let speechTitle = 'Namaskaram!';
  let speechLine =
    loginMode === 'iam'
      ? 'Welcome to the Counter Terminal. Sign in with your Shop ID and Staff credentials.'
      : 'Welcome back to NockBill! Sign in to manage billing, inventory, and farmers.';

  if (isLoading) {
    speechTitle = 'Opening Your Store...';
    speechLine = 'Verifying your credentials and preparing your live counter.';
  } else if (hasError) {
    speechTitle = 'Need Another Try?';
    speechLine = 'Please double-check your login details or refresh the verification code.';
  } else if (isHidingEyes) {
    speechTitle = 'Hands Over Eyes!';
    speechLine = 'Your password is safe and private—I am not looking.';
  } else if (isPeeking) {
    speechTitle = 'Quick Check!';
    speechLine = 'Password visibility is on—make sure nobody is looking over your shoulder.';
  } else if (activeField === 'shopId') {
    speechTitle = 'Store Code Ready';
    speechLine = 'Enter your Shop Account ID (e.g. SHOP-00001) or store GSTIN.';
  } else if (activeField === 'username') {
    speechTitle = 'Namaskaram, Partner!';
    speechLine =
      loginMode === 'iam'
        ? 'Enter your staff username assigned by your store owner.'
        : 'Type your registered email, 10-digit mobile number, or GSTIN.';
  } else if (activeField === 'captcha') {
    speechTitle = 'Final Check!';
    speechLine = 'Enter the 6 characters from the security image to enter.';
  } else if (greetPulseCount > 0) {
    speechTitle = 'Namaskaram Ji!';
    speechLine = 'Glad to see you! Wishing you a prosperous counter day ahead.';
  }

  return (
    <div
      className="flex flex-col items-center text-center select-none w-full max-w-md mx-auto"
      data-purpose="namaskaram-farmer-companion"
    >
      {/* Dynamic Speech Bubble */}
      <div
        key={`${activeField}-${showPassword}-${hasError}-${isLoading}-${greetPulseCount}`}
        className={`relative mb-3 sm:mb-4 px-4 py-3 rounded-2xl border backdrop-blur-md shadow-xl transition-all duration-300 max-w-xs sm:max-w-sm ${
          hasError
            ? 'bg-rose-950/85 border-rose-400/50 text-rose-100'
            : isHidingEyes
            ? 'bg-emerald-950/90 border-amber-400/50 text-emerald-50'
            : 'bg-emerald-950/85 border-emerald-400/40 text-emerald-50'
        }`}
      >
        <p className="text-xs sm:text-sm font-black tracking-tight text-amber-300">
          {speechTitle}
        </p>
        <p className="text-[11px] sm:text-xs text-emerald-100/90 mt-0.5 leading-snug">
          {speechLine}
        </p>
        <span
          aria-hidden="true"
          className="hidden sm:block absolute -bottom-2 left-1/2 -translate-x-1/2 w-3.5 h-3.5 rotate-45 bg-emerald-950 border-r border-b border-emerald-400/40"
        />
      </div>

      {/* Interactive Namaskaram Farmer Avatar */}
      <button
        type="button"
        onClick={() => setGreetPulseCount((c) => c + 1)}
        aria-label="Greet Farmer Companion with Namaskaram"
        className="group relative flex flex-col items-center justify-center rounded-3xl p-2 sm:p-4 focus:outline-none focus:ring-2 focus:ring-emerald-400/70 cursor-pointer"
      >
        {/* Warm Emerald & Gold Ambient Halo */}
        <div
          aria-hidden="true"
          className="absolute inset-4 rounded-full bg-gradient-to-tr from-emerald-500/25 via-amber-400/15 to-emerald-300/20 blur-2xl group-hover:scale-105 transition-transform duration-500 pointer-events-none"
        />

        <div className="relative w-44 h-44 sm:w-64 sm:h-64 lg:w-72 lg:h-72 animate-farmer-float">
          <svg
            viewBox="0 0 260 260"
            className="w-full h-full drop-shadow-[0_18px_28px_rgba(0,0,0,0.45)]"
            role="img"
            aria-label="Animated Indian farmer greeting with folded Namaskaram hands"
          >
            <defs>
              <linearGradient id="kurtaGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#fef9ec" />
                <stop offset="100%" stopColor="#e7dfcb" />
              </linearGradient>
              <linearGradient id="turbanGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#fbbf24" />
                <stop offset="55%" stopColor="#d97706" />
                <stop offset="100%" stopColor="#92400e" />
              </linearGradient>
              <linearGradient id="gamchaGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#10b981" />
                <stop offset="100%" stopColor="#047857" />
              </linearGradient>
              <linearGradient id="skinGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#e6a87c" />
                <stop offset="100%" stopColor="#c77e52" />
              </linearGradient>
            </defs>

            {/* Grounded Shadow Oval */}
            <ellipse cx="130" cy="242" rx="68" ry="10" fill="rgba(2, 24, 12, 0.45)" />

            {/* Golden Wheat / Rice Grain Accents Behind Shoulders */}
            <g opacity="0.72" stroke="#fcd34d" strokeWidth="2.4" strokeLinecap="round">
              <path d="M46 210 Q38 168 48 134" fill="none" />
              <ellipse cx="42" cy="146" rx="4" ry="8" fill="#fbbf24" transform="rotate(-22 42 146)" />
              <ellipse cx="49" cy="158" rx="4" ry="8" fill="#fbbf24" transform="rotate(18 49 158)" />
              <ellipse cx="41" cy="168" rx="4" ry="8" fill="#fbbf24" transform="rotate(-22 41 168)" />

              <path d="M214 210 Q222 168 212 134" fill="none" />
              <ellipse cx="218" cy="146" rx="4" ry="8" fill="#fbbf24" transform="rotate(22 218 146)" />
              <ellipse cx="211" cy="158" rx="4" ry="8" fill="#fbbf24" transform="rotate(-18 211 158)" />
              <ellipse cx="219" cy="168" rx="4" ry="8" fill="#fbbf24" transform="rotate(22 219 168)" />
            </g>

            {/* Torso / Kurta */}
            <g className={activeField === 'idle' || greetPulseCount > 0 ? 'animate-farmer-bow' : ''}>
              <path
                d="M66 238 C68 184 88 164 130 164 C172 164 192 184 194 238 Z"
                fill="url(#kurtaGrad)"
                stroke="#cbd5e1"
                strokeWidth="1.5"
              />
              {/* Kurta Placket */}
              <line x1="130" y1="168" x2="130" y2="210" stroke="#cbd5e1" strokeWidth="2" />
              <circle cx="130" cy="182" r="2" fill="#059669" />
              <circle cx="130" cy="194" r="2" fill="#059669" />

              {/* Traditional Green Gamcha Scarf Over Shoulders */}
              <path
                d="M84 170 C92 204 102 224 104 238 L86 238 C82 216 74 196 72 178 Z"
                fill="url(#gamchaGrad)"
              />
              <path
                d="M176 170 C168 204 158 224 156 238 L174 238 C178 216 186 196 188 178 Z"
                fill="url(#gamchaGrad)"
              />
              {/* Gold Border Stripes on Gamcha */}
              <line x1="87" y1="228" x2="103" y2="228" stroke="#fbbf24" strokeWidth="2.5" />
              <line x1="157" y1="228" x2="173" y2="228" stroke="#fbbf24" strokeWidth="2.5" />

              {/* Neck */}
              <rect x="118" y="144" width="24" height="24" rx="10" fill="url(#skinGrad)" />

              {/* Ears */}
              <ellipse cx="83" cy="116" rx="8" ry="12" fill="#d18859" />
              <ellipse cx="177" cy="116" rx="8" ry="12" fill="#d18859" />

              {/* Head / Face */}
              <rect x="86" y="68" width="88" height="86" rx="42" fill="url(#skinGrad)" />

              {/* Warm Cheeks */}
              <ellipse cx="101" cy="126" rx="8" ry="4.5" fill="#e07a5f" opacity="0.35" />
              <ellipse cx="159" cy="126" rx="8" ry="4.5" fill="#e07a5f" opacity="0.35" />

              {/* Tilak on Forehead */}
              <path d="M128 84 L132 84 L131 94 L129 94 Z" fill="#dc2626" />
              <circle cx="130" cy="96" r="1.8" fill="#fbbf24" />

              {/* Expressive Eyebrows */}
              <path
                d={hasError ? 'M100 101 Q110 105 119 100' : 'M100 102 Q110 96 119 101'}
                fill="none"
                stroke="#3f2718"
                strokeWidth="3.2"
                strokeLinecap="round"
              />
              <path
                d={hasError ? 'M141 100 Q150 105 160 101' : 'M141 101 Q150 96 160 102'}
                fill="none"
                stroke="#3f2718"
                strokeWidth="3.2"
                strokeLinecap="round"
              />

              {/* Eyes with Dynamic Pupil Tracking */}
              <g>
                <ellipse cx="110" cy="113" rx="8.5" ry="7.5" fill="#ffffff" />
                <circle cx={110 + pupilX} cy={113 + pupilY} r="4.2" fill="#1e293b" />
                <circle cx={111.5 + pupilX} cy={111.5 + pupilY} r="1.4" fill="#ffffff" />

                <ellipse cx="150" cy="113" rx="8.5" ry="7.5" fill="#ffffff" />
                <circle cx={150 + pupilX} cy={113 + pupilY} r="4.2" fill="#1e293b" />
                <circle cx={151.5 + pupilX} cy={111.5 + pupilY} r="1.4" fill="#ffffff" />
              </g>

              {/* Nose */}
              <path d="M130 112 Q134 122 128 125" fill="none" stroke="#9f5a33" strokeWidth="2.2" strokeLinecap="round" />

              {/* Friendly Mustache & Expression */}
              <path
                d="M113 132 Q122 126 130 132 Q138 126 147 132"
                fill="none"
                stroke="#291a10"
                strokeWidth="4.2"
                strokeLinecap="round"
              />
              {hasError ? (
                <path d="M121 141 Q130 137 139 141" fill="none" stroke="#7c2d12" strokeWidth="2.5" strokeLinecap="round" />
              ) : (
                <path d="M120 137 Q130 145 140 137" fill="none" stroke="#7c2d12" strokeWidth="2.5" strokeLinecap="round" />
              )}

              {/* Layered Festive Saffron & Emerald Pagdi (Turban) */}
              <g>
                <path
                  d="M78 90 C76 52 104 34 130 34 C156 34 184 52 182 90 C168 78 92 78 78 90 Z"
                  fill="url(#turbanGrad)"
                />
                <path
                  d="M80 78 Q130 52 180 78"
                  fill="none"
                  stroke="#fde68a"
                  strokeWidth="4"
                  strokeLinecap="round"
                  opacity="0.7"
                />
                <path
                  d="M84 68 Q130 42 174 66"
                  fill="none"
                  stroke="#047857"
                  strokeWidth="5"
                  strokeLinecap="round"
                />
                {/* Turban Crest Kalgi */}
                <ellipse cx="130" cy="36" rx="8" ry="12" fill="#10b981" stroke="#fde68a" strokeWidth="2" />
                <circle cx="130" cy="46" r="4" fill="#fbbf24" />
              </g>

              {/* Animated Arms & Hands: Folded Namaskaram OR Privacy Eye Shield */}
              {isHidingEyes || isPeeking ? (
                <g className="transition-all duration-300">
                  {/* Left Arm Shielding Left Eye */}
                  <path
                    d="M76 202 Q72 152 102 116"
                    fill="none"
                    stroke="url(#kurtaGrad)"
                    strokeWidth="18"
                    strokeLinecap="round"
                  />
                  <ellipse cx="107" cy="112" rx="14" ry="11" fill="url(#skinGrad)" stroke="#b4693e" strokeWidth="1.5" />

                  {/* Right Arm Shielding Right Eye (or lowering slightly when Show Password clicked) */}
                  <path
                    d={isPeeking ? 'M184 202 Q188 166 164 136' : 'M184 202 Q188 152 158 116'}
                    fill="none"
                    stroke="url(#kurtaGrad)"
                    strokeWidth="18"
                    strokeLinecap="round"
                  />
                  <ellipse
                    cx={isPeeking ? 160 : 153}
                    cy={isPeeking ? 134 : 112}
                    rx="14"
                    ry="11"
                    fill="url(#skinGrad)"
                    stroke="#b4693e"
                    strokeWidth="1.5"
                  />
                </g>
              ) : (
                /* Classic Namaskaram Folded Palms Gesture */
                <g className="transition-all duration-300">
                  {/* Left & Right Kurta Forearms coming inward */}
                  <path
                    d="M74 202 Q90 214 118 192"
                    fill="none"
                    stroke="url(#kurtaGrad)"
                    strokeWidth="18"
                    strokeLinecap="round"
                  />
                  <path
                    d="M186 202 Q170 214 142 192"
                    fill="none"
                    stroke="url(#kurtaGrad)"
                    strokeWidth="18"
                    strokeLinecap="round"
                  />
                  {/* Folded Palms Joined Together in Namaskaram */}
                  <path
                    d="M122 198 C120 176 125 162 130 158 C135 162 140 176 138 198 Z"
                    fill="url(#skinGrad)"
                    stroke="#9f5a33"
                    strokeWidth="1.6"
                  />
                  <line x1="130" y1="160" x2="130" y2="196" stroke="#9f5a33" strokeWidth="1.5" />
                  {/* Subtle Sparkle Rays Around Folded Hands */}
                  <line x1="108" y1="164" x2="102" y2="158" stroke="#fcd34d" strokeWidth="2" strokeLinecap="round" />
                  <line x1="152" y1="164" x2="158" y2="158" stroke="#fcd34d" strokeWidth="2" strokeLinecap="round" />
                  <line x1="130" y1="151" x2="130" y2="145" stroke="#fcd34d" strokeWidth="2" strokeLinecap="round" />
                </g>
              )}
            </g>
          </svg>
        </div>

        <span className="mt-1 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-900/60 border border-emerald-400/30 text-[10px] sm:text-[11px] font-mono font-bold text-emerald-200 group-hover:bg-emerald-800/80 transition-colors">
          <span>Tap to greet • NockBill Sathi</span>
        </span>
      </button>
    </div>
  );
};
