/**
 * Volumetric 3D-shaded skeletal Indian Farmer renderer for the Login welcome stage.
 * Choreography timeline:
 *   0.00s - 1.85s : Full-body farmer walks forward along an illuminated path (walkProgress 0 -> 1)
 *   1.85s - 2.95s : Plants feet, raises both arms, joins palms in Namaskaram & bows respectfully
 *   > 2.95s       : Live idle breathing, eye blinking & reactive form kinematics (gaze, eye cover, peek)
 */

export type FarmerActiveField = 'idle' | 'shopId' | 'username' | 'password' | 'captcha';

export interface FarmerPoseParams {
  elapsedSec: number;
  activeField: FarmerActiveField;
  showPassword: boolean;
  usernameLength: number;
  isLoading: boolean;
  hasError: boolean;
  pointerX: number; // -1..1
  pointerY: number; // -1..1
  bowPulseElapsedSec: number | null;
}

export interface FarmerRigState {
  walkProgress: number; // 0 (background) -> 1 (foreground planted)
  namaskaramProgress: number; // 0 (arms relaxed at sides) -> 1 (palms joined)
  coverEyesProgress: number; // 0 -> 1 (both hands shielding eyes)
  peekProgress: number; // 0 -> 1 (right arm lowered to peek)
  bowAmount: number; // 0 -> 1
  headYaw: number; // -1..1
  gazeX: number; // -1..1
  gazeY: number; // -1..1
  concernAmount: number; // 0..1
}

export function createInitialRigState(reducedMotion: boolean): FarmerRigState {
  return {
    walkProgress: reducedMotion ? 1 : 0,
    namaskaramProgress: reducedMotion ? 1 : 0,
    coverEyesProgress: 0,
    peekProgress: 0,
    bowAmount: 0,
    headYaw: 0,
    gazeX: 0,
    gazeY: 0,
    concernAmount: 0,
  };
}

function clamp01(val: number): number {
  return Math.max(0, Math.min(1, val));
}

function smoothStep(t: number): number {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
}

function lerp(cur: number, target: number, alpha: number): number {
  return cur + (target - cur) * alpha;
}

const WALK_DURATION_SEC = 1.85;
const GREET_START_SEC = 1.8;
const GREET_END_SEC = 2.95;

export function stepFarmerRig(
  rig: FarmerRigState,
  params: FarmerPoseParams,
  dtSec: number,
  reducedMotion: boolean
): void {
  if (reducedMotion) {
    rig.walkProgress = 1;
    rig.namaskaramProgress = params.activeField === 'password' && !params.showPassword ? 0 : 1;
    rig.coverEyesProgress = params.activeField === 'password' ? 1 : 0;
    rig.peekProgress = params.activeField === 'password' && params.showPassword ? 1 : 0;
    rig.bowAmount = 0.2;
    rig.headYaw = 0;
    rig.gazeX = 0;
    rig.gazeY = 0;
    rig.concernAmount = params.hasError ? 1 : 0;
    return;
  }

  const walkT = smoothStep(params.elapsedSec / WALK_DURATION_SEC);
  const arriveT = smoothStep((params.elapsedSec - GREET_START_SEC) / (GREET_END_SEC - GREET_START_SEC));

  const hidingEyes = params.activeField === 'password' && !params.showPassword;
  const peeking = (params.activeField === 'password' && params.showPassword) || params.activeField === 'captcha';

  let targetNamaskaram = walkT >= 0.96 ? arriveT : 0;
  let targetCover = 0;
  let targetPeek = 0;

  if (params.elapsedSec >= GREET_START_SEC) {
    if (hidingEyes) {
      targetCover = 1;
      targetNamaskaram = 0.08;
    } else if (peeking) {
      targetCover = 1;
      targetPeek = 1;
      targetNamaskaram = 0.08;
    } else if (params.hasError) {
      targetNamaskaram = 0.45;
    }
  }

  let targetBow = 0;
  if (params.elapsedSec >= 2.05 && params.elapsedSec <= 3.15 && !hidingEyes) {
    const u = (params.elapsedSec - 2.05) / 1.1;
    targetBow = Math.sin(clamp01(u) * Math.PI) * 0.95;
  } else if (params.bowPulseElapsedSec !== null && params.bowPulseElapsedSec < 1.15) {
    targetBow = Math.sin(clamp01(params.bowPulseElapsedSec / 1.15) * Math.PI);
  } else if (params.isLoading) {
    targetBow = 0.45 + Math.sin(params.elapsedSec * 5) * 0.15;
  }

  let targetGazeX = params.pointerX * 0.65;
  let targetGazeY = params.pointerY * 0.45;
  let targetYaw = params.pointerX * 0.35;

  if (params.activeField === 'username' || params.activeField === 'shopId') {
    const typingProgress = clamp01(params.usernameLength / 14);
    targetYaw = 0.45;
    targetGazeX = 0.4 + typingProgress * 0.45;
    targetGazeY = 0.15;
  } else if (params.activeField === 'captcha') {
    targetYaw = 0.5;
    targetGazeX = 0.65;
    targetGazeY = 0.35;
  } else if (params.hasError) {
    targetYaw = Math.sin(params.elapsedSec * 12) * 0.25;
  }

  const alpha = Math.min(1, dtSec * 8.5);
  rig.walkProgress = walkT;
  rig.namaskaramProgress = lerp(rig.namaskaramProgress, targetNamaskaram, alpha);
  rig.coverEyesProgress = lerp(rig.coverEyesProgress, targetCover, alpha);
  rig.peekProgress = lerp(rig.peekProgress, targetPeek, alpha);
  rig.bowAmount = lerp(rig.bowAmount, targetBow, Math.min(1, dtSec * 6.5));
  rig.headYaw = lerp(rig.headYaw, targetYaw, alpha);
  rig.gazeX = lerp(rig.gazeX, targetGazeX, alpha);
  rig.gazeY = lerp(rig.gazeY, targetGazeY, alpha);
  rig.concernAmount = lerp(rig.concernAmount, params.hasError ? 1 : 0, alpha);
}

function drawGroundAndAura(
  ctx: CanvasRenderingContext2D,
  cx: number,
  groundY: number,
  scale: number,
  namaskaramGlow: number,
  walkStride: number
): void {
  // Subtle perspective path leading from background up to farmer feet
  const pathGrad = ctx.createLinearGradient(cx, groundY - 95, cx, groundY + 35);
  pathGrad.addColorStop(0, 'rgba(16, 185, 129, 0.0)');
  pathGrad.addColorStop(0.55, 'rgba(16, 185, 129, 0.08)');
  pathGrad.addColorStop(1, 'rgba(52, 211, 153, 0.14)');
  ctx.fillStyle = pathGrad;
  ctx.beginPath();
  ctx.moveTo(cx - 34, groundY - 90);
  ctx.lineTo(cx + 34, groundY - 90);
  ctx.lineTo(cx + 128, groundY + 26);
  ctx.lineTo(cx - 128, groundY + 26);
  ctx.closePath();
  ctx.fill();

  // Soft golden aura bloom behind torso when palms join
  if (namaskaramGlow > 0.05) {
    const aura = ctx.createRadialGradient(cx, groundY - 140 * scale, 10, cx, groundY - 140 * scale, 125 * scale);
    aura.addColorStop(0, `rgba(251, 191, 36, ${0.22 * namaskaramGlow})`);
    aura.addColorStop(0.55, `rgba(16, 185, 129, ${0.12 * namaskaramGlow})`);
    aura.addColorStop(1, 'rgba(4, 27, 18, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(cx, groundY - 140 * scale, 125 * scale, 0, Math.PI * 2);
    ctx.fill();
  }

  // Ground contact shadow ellipse
  const shadowRx = (54 + Math.abs(walkStride) * 8) * scale;
  const shadowGrad = ctx.createRadialGradient(cx, groundY + 2, 4, cx, groundY + 2, shadowRx);
  shadowGrad.addColorStop(0, 'rgba(1, 14, 9, 0.72)');
  shadowGrad.addColorStop(0.6, 'rgba(1, 14, 9, 0.34)');
  shadowGrad.addColorStop(1, 'rgba(1, 14, 9, 0)');
  ctx.fillStyle = shadowGrad;
  ctx.beginPath();
  ctx.ellipse(cx, groundY + 2, shadowRx, 14 * scale, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawLegWithJutti(
  ctx: CanvasRenderingContext2D,
  hipX: number,
  hipY: number,
  footX: number,
  footY: number,
  sideSign: -1 | 1,
  scale: number
): void {
  const legW = 23 * scale;
  const grad = ctx.createLinearGradient(hipX - legW, hipY, hipX + legW, footY);
  grad.addColorStop(0, '#f8f5ec');
  grad.addColorStop(0.55, '#e7e0cf');
  grad.addColorStop(1, '#c8bfa8');

  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(hipX - legW * 0.56, hipY);
  ctx.quadraticCurveTo(hipX - legW * 0.62, (hipY + footY) * 0.5, footX - legW * 0.35, footY - 8 * scale);
  ctx.lineTo(footX + legW * 0.35, footY - 8 * scale);
  ctx.quadraticCurveTo(hipX + legW * 0.58, (hipY + footY) * 0.5, hipX + legW * 0.56, hipY);
  ctx.closePath();
  ctx.fill();

  // Traditional tan leather Jutti shoe with slight curved toe
  const shoeGrad = ctx.createLinearGradient(footX - 14 * scale, footY - 10 * scale, footX + 16 * scale, footY + 4 * scale);
  shoeGrad.addColorStop(0, '#9a4f25');
  shoeGrad.addColorStop(0.5, '#78350f');
  shoeGrad.addColorStop(1, '#451a03');
  ctx.fillStyle = shoeGrad;
  ctx.beginPath();
  ctx.ellipse(footX + sideSign * 4 * scale, footY - 4 * scale, 15 * scale, 7.2 * scale, sideSign * 0.08, 0, Math.PI * 2);
  ctx.fill();

  // Golden jutti stitch highlight
  ctx.strokeStyle = 'rgba(251, 191, 36, 0.55)';
  ctx.lineWidth = Math.max(1, 1.4 * scale);
  ctx.beginPath();
  ctx.arc(footX + sideSign * 5 * scale, footY - 5 * scale, 9 * scale, Math.PI * 1.05, Math.PI * 1.9);
  ctx.stroke();
}

function drawTorsoAndGamcha(
  ctx: CanvasRenderingContext2D,
  torsoCx: number,
  waistY: number,
  shoulderY: number,
  bowOffsetY: number,
  sway: number,
  scale: number
): void {
  const halfShoulder = 44 * scale;
  const halfWaist = 35 * scale;
  const sy = shoulderY + bowOffsetY;
  const wy = waistY + bowOffsetY * 0.4;

  // Dhoti / lower skirt overlap around waist
  const dhotiGrad = ctx.createLinearGradient(torsoCx - halfWaist, wy - 6 * scale, torsoCx + halfWaist, wy + 46 * scale);
  dhotiGrad.addColorStop(0, '#ffffff');
  dhotiGrad.addColorStop(0.5, '#ede7d6');
  dhotiGrad.addColorStop(1, '#cfc5ad');
  ctx.fillStyle = dhotiGrad;
  ctx.beginPath();
  ctx.moveTo(torsoCx - halfWaist, wy - 4 * scale);
  ctx.lineTo(torsoCx + halfWaist, wy - 4 * scale);
  ctx.quadraticCurveTo(torsoCx + 40 * scale, wy + 25 * scale, torsoCx + 36 * scale, wy + 44 * scale);
  ctx.quadraticCurveTo(torsoCx, wy + 50 * scale, torsoCx - 36 * scale, wy + 44 * scale);
  ctx.quadraticCurveTo(torsoCx - 40 * scale, wy + 25 * scale, torsoCx - halfWaist, wy - 4 * scale);
  ctx.closePath();
  ctx.fill();

  // Dhoti green/gold border accent
  ctx.strokeStyle = '#047857';
  ctx.lineWidth = 2.4 * scale;
  ctx.beginPath();
  ctx.moveTo(torsoCx - 34 * scale, wy + 39 * scale);
  ctx.quadraticCurveTo(torsoCx, wy + 44 * scale, torsoCx + 34 * scale, wy + 39 * scale);
  ctx.stroke();

  // Volumetric cream Kurta body (warm top-left lit, shadowed right edge)
  const kurtaGrad = ctx.createLinearGradient(torsoCx - halfShoulder, sy, torsoCx + halfShoulder, wy + 12 * scale);
  kurtaGrad.addColorStop(0, '#fffdf7');
  kurtaGrad.addColorStop(0.55, '#f2ead9');
  kurtaGrad.addColorStop(1, '#cfc3ab');
  ctx.fillStyle = kurtaGrad;
  ctx.beginPath();
  ctx.moveTo(torsoCx - halfShoulder, sy + 8 * scale);
  ctx.quadraticCurveTo(torsoCx, sy - 6 * scale, torsoCx + halfShoulder, sy + 8 * scale);
  ctx.lineTo(torsoCx + halfWaist + 4 * scale, wy + 18 * scale);
  ctx.quadraticCurveTo(torsoCx, wy + 25 * scale, torsoCx - halfWaist - 4 * scale, wy + 18 * scale);
  ctx.closePath();
  ctx.fill();

  // Kurta center placket & emerald buttons
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = Math.max(1, 1.5 * scale);
  ctx.beginPath();
  ctx.moveTo(torsoCx, sy + 4 * scale);
  ctx.lineTo(torsoCx, sy + 46 * scale);
  ctx.stroke();
  for (let i = 0; i < 3; i += 1) {
    ctx.fillStyle = '#059669';
    ctx.beginPath();
    ctx.arc(torsoCx, sy + (18 + i * 11) * scale, 2.2 * scale, 0, Math.PI * 2);
    ctx.fill();
  }

  // Flowing Emerald & Gold Gamcha draped across both shoulders
  const gamchaGrad = ctx.createLinearGradient(torsoCx - 36 * scale, sy, torsoCx + 36 * scale, wy + 30 * scale);
  gamchaGrad.addColorStop(0, '#10b981');
  gamchaGrad.addColorStop(0.55, '#059669');
  gamchaGrad.addColorStop(1, '#064e3b');
  ctx.fillStyle = gamchaGrad;

  // Left drape
  ctx.beginPath();
  ctx.moveTo(torsoCx - 34 * scale, sy + 3 * scale);
  ctx.quadraticCurveTo(torsoCx - 36 * scale + sway * 5 * scale, sy + 45 * scale, torsoCx - 30 * scale + sway * 9 * scale, wy + 28 * scale);
  ctx.lineTo(torsoCx - 16 * scale + sway * 8 * scale, wy + 28 * scale);
  ctx.quadraticCurveTo(torsoCx - 20 * scale, sy + 40 * scale, torsoCx - 16 * scale, sy + 4 * scale);
  ctx.closePath();
  ctx.fill();

  // Right drape
  ctx.beginPath();
  ctx.moveTo(torsoCx + 16 * scale, sy + 4 * scale);
  ctx.quadraticCurveTo(torsoCx + 20 * scale, sy + 40 * scale, torsoCx + 16 * scale + sway * 8 * scale, wy + 28 * scale);
  ctx.lineTo(torsoCx + 30 * scale + sway * 9 * scale, wy + 28 * scale);
  ctx.quadraticCurveTo(torsoCx + 36 * scale + sway * 5 * scale, sy + 45 * scale, torsoCx + 34 * scale, sy + 3 * scale);
  ctx.closePath();
  ctx.fill();

  // Golden gamcha zari border stripes
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = Math.max(1.2, 2.1 * scale);
  ctx.beginPath();
  ctx.moveTo(torsoCx - 29 * scale + sway * 8 * scale, wy + 21 * scale);
  ctx.lineTo(torsoCx - 17 * scale + sway * 8 * scale, wy + 21 * scale);
  ctx.moveTo(torsoCx + 17 * scale + sway * 8 * scale, wy + 21 * scale);
  ctx.lineTo(torsoCx + 29 * scale + sway * 8 * scale, wy + 21 * scale);
  ctx.stroke();
}

function drawHeadAndTurban(
  ctx: CanvasRenderingContext2D,
  headX: number,
  headY: number,
  rig: FarmerRigState,
  blinkAmt: number,
  scale: number
): void {
  const yawShift = rig.headYaw * 8 * scale;

  // Neck shadow & volume
  const neckGrad = ctx.createLinearGradient(headX - 11 * scale, headY + 22 * scale, headX + 11 * scale, headY + 46 * scale);
  neckGrad.addColorStop(0, '#c77e52');
  neckGrad.addColorStop(1, '#9c5935');
  ctx.fillStyle = neckGrad;
  ctx.beginPath();
  ctx.roundRect(headX - 10 * scale, headY + 24 * scale, 20 * scale, 20 * scale, 8 * scale);
  ctx.fill();

  // Ears
  ctx.fillStyle = '#c98054';
  ctx.beginPath();
  ctx.ellipse(headX - 31 * scale + yawShift * 0.25, headY + 4 * scale, 6 * scale, 9.5 * scale, 0, 0, Math.PI * 2);
  ctx.ellipse(headX + 31 * scale + yawShift * 0.25, headY + 4 * scale, 6 * scale, 9.5 * scale, 0, 0, Math.PI * 2);
  ctx.fill();

  // 3D Sculpted Face oval
  const faceGrad = ctx.createRadialGradient(
    headX - 10 * scale + yawShift * 0.5,
    headY - 8 * scale,
    6 * scale,
    headX,
    headY + 6 * scale,
    40 * scale
  );
  faceGrad.addColorStop(0, '#f3be94');
  faceGrad.addColorStop(0.6, '#df9969');
  faceGrad.addColorStop(1, '#ae6840');
  ctx.fillStyle = faceGrad;
  ctx.beginPath();
  ctx.ellipse(headX, headY + 2 * scale, 31 * scale, 34 * scale, 0, 0, Math.PI * 2);
  ctx.fill();

  // Subtle cheek blush
  ctx.fillStyle = 'rgba(217, 101, 72, 0.25)';
  ctx.beginPath();
  ctx.ellipse(headX - 16 * scale + yawShift * 0.7, headY + 12 * scale, 6.5 * scale, 3.8 * scale, 0, 0, Math.PI * 2);
  ctx.ellipse(headX + 16 * scale + yawShift * 0.7, headY + 12 * scale, 6.5 * scale, 3.8 * scale, 0, 0, Math.PI * 2);
  ctx.fill();

  // Forehead Tilak
  ctx.fillStyle = '#dc2626';
  ctx.beginPath();
  ctx.ellipse(headX + yawShift * 0.85, headY - 12 * scale, 2.2 * scale, 5 * scale, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fbbf24';
  ctx.beginPath();
  ctx.arc(headX + yawShift * 0.85, headY - 6 * scale, 1.5 * scale, 0, Math.PI * 2);
  ctx.fill();

  // Expressive Eyes & Eyebrows
  const eyeCenterY = headY + 1 * scale;
  const lx = headX - 12 * scale + yawShift * 0.8;
  const rx = headX + 12 * scale + yawShift * 0.8;
  const openH = Math.max(0.7, (1 - blinkAmt) * 5.2 * scale);

  for (const ex of [lx, rx]) {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(ex, eyeCenterY, 6.5 * scale, openH, 0, 0, Math.PI * 2);
    ctx.fill();

    if (blinkAmt < 0.75) {
      const px = ex + rig.gazeX * 2.6 * scale;
      const py = eyeCenterY + rig.gazeY * 1.8 * scale;
      ctx.fillStyle = '#2d1c10';
      ctx.beginPath();
      ctx.arc(px, py, 3.2 * scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(px - 1 * scale, py - 1 * scale, 1.1 * scale, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Eyebrows
  ctx.strokeStyle = '#24140a';
  ctx.lineWidth = Math.max(1.8, 2.7 * scale);
  ctx.lineCap = 'round';
  const browTilt = rig.concernAmount * 3 * scale;
  ctx.beginPath();
  ctx.moveTo(lx - 6.5 * scale, eyeCenterY - 8.5 * scale + browTilt);
  ctx.quadraticCurveTo(lx, eyeCenterY - 12 * scale, lx + 6 * scale, eyeCenterY - 8.5 * scale - browTilt * 0.4);
  ctx.moveTo(rx - 6 * scale, eyeCenterY - 8.5 * scale - browTilt * 0.4);
  ctx.quadraticCurveTo(rx, eyeCenterY - 12 * scale, rx + 6.5 * scale, eyeCenterY - 8.5 * scale + browTilt);
  ctx.stroke();

  // Nose bridge highlight & tip
  ctx.fillStyle = 'rgba(255, 224, 198, 0.35)';
  ctx.beginPath();
  ctx.ellipse(headX + yawShift * 0.9, headY + 9 * scale, 3.6 * scale, 5.2 * scale, 0, 0, Math.PI * 2);
  ctx.fill();

  // Neat Indian Farmer Mustache
  ctx.fillStyle = '#1f1209';
  ctx.beginPath();
  ctx.moveTo(headX - 15 * scale + yawShift * 0.85, headY + 18 * scale);
  ctx.quadraticCurveTo(headX - 6 * scale + yawShift * 0.85, headY + 11 * scale, headX + yawShift * 0.85, headY + 16.5 * scale);
  ctx.quadraticCurveTo(headX + 6 * scale + yawShift * 0.85, headY + 11 * scale, headX + 15 * scale + yawShift * 0.85, headY + 18 * scale);
  ctx.quadraticCurveTo(headX + 7 * scale + yawShift * 0.85, headY + 21 * scale, headX + yawShift * 0.85, headY + 18.5 * scale);
  ctx.quadraticCurveTo(headX - 7 * scale + yawShift * 0.85, headY + 21 * scale, headX - 15 * scale + yawShift * 0.85, headY + 18 * scale);
  ctx.fill();

  // Warm Smile (softens when concernAmount > 0.5)
  ctx.strokeStyle = '#7c2d12';
  ctx.lineWidth = Math.max(1.5, 2.2 * scale);
  ctx.beginPath();
  const smileCurve = lerp(5.5 * scale, -2.5 * scale, rig.concernAmount);
  ctx.moveTo(headX - 8 * scale + yawShift * 0.8, headY + 22.5 * scale);
  ctx.quadraticCurveTo(headX + yawShift * 0.8, headY + 22.5 * scale + smileCurve, headX + 8 * scale + yawShift * 0.8, headY + 22.5 * scale);
  ctx.stroke();

  // 3D Saffron-Gold Layered Pagdi Turban
  const turbGrad = ctx.createRadialGradient(headX - 14 * scale, headY - 38 * scale, 8 * scale, headX + 4 * scale, headY - 26 * scale, 52 * scale);
  turbGrad.addColorStop(0, '#fcd34d');
  turbGrad.addColorStop(0.5, '#d97706');
  turbGrad.addColorStop(1, '#78350f');
  ctx.fillStyle = turbGrad;
  ctx.beginPath();
  ctx.moveTo(headX - 35 * scale, headY - 12 * scale);
  ctx.bezierCurveTo(headX - 42 * scale, headY - 46 * scale, headX - 16 * scale, headY - 56 * scale, headX + yawShift * 0.4, headY - 56 * scale);
  ctx.bezierCurveTo(headX + 20 * scale, headY - 56 * scale, headX + 42 * scale, headY - 44 * scale, headX + 35 * scale, headY - 12 * scale);
  ctx.quadraticCurveTo(headX + yawShift * 0.5, headY - 24 * scale, headX - 35 * scale, headY - 12 * scale);
  ctx.closePath();
  ctx.fill();

  // Pagdi Criss-Cross Zari Ribbons & Emerald Kalgi Crest
  ctx.strokeStyle = '#fde68a';
  ctx.lineWidth = Math.max(1.8, 3.2 * scale);
  ctx.beginPath();
  ctx.moveTo(headX - 33 * scale, headY - 22 * scale);
  ctx.quadraticCurveTo(headX, headY - 40 * scale, headX + 32 * scale, headY - 22 * scale);
  ctx.moveTo(headX - 24 * scale, headY - 40 * scale);
  ctx.quadraticCurveTo(headX + 8 * scale, headY - 26 * scale, headX + 34 * scale, headY - 28 * scale);
  ctx.stroke();

  ctx.fillStyle = '#10b981';
  ctx.strokeStyle = '#fde68a';
  ctx.lineWidth = Math.max(1.2, 1.8 * scale);
  ctx.beginPath();
  ctx.ellipse(headX + yawShift * 0.4, headY - 53 * scale, 5.5 * scale, 9.5 * scale, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}

function drawArticulatedArm(
  ctx: CanvasRenderingContext2D,
  shoulderX: number,
  shoulderY: number,
  elbowX: number,
  elbowY: number,
  wristX: number,
  wristY: number,
  scale: number,
  drawOpenPalm: boolean
): void {
  // Cotton Kurta Sleeve (shoulder -> elbow -> wrist)
  const sleeveGrad = ctx.createLinearGradient(shoulderX, shoulderY, wristX, wristY);
  sleeveGrad.addColorStop(0, '#fcf9f0');
  sleeveGrad.addColorStop(0.6, '#eae2d0');
  sleeveGrad.addColorStop(1, '#cfc5ad');
  ctx.strokeStyle = sleeveGrad;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 15.5 * scale;
  ctx.beginPath();
  ctx.moveTo(shoulderX, shoulderY);
  ctx.lineTo(elbowX, elbowY);
  ctx.lineTo(wristX, wristY);
  ctx.stroke();

  // Subtle sleeve cuff line
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
  ctx.lineWidth = Math.max(1, 1.5 * scale);
  ctx.beginPath();
  ctx.arc(wristX, wristY, 7.5 * scale, 0, Math.PI * 2);
  ctx.stroke();

  // Hand / Sculpted Palm
  const skinGrad = ctx.createRadialGradient(wristX - 2 * scale, wristY - 2 * scale, 2, wristX, wristY, 13 * scale);
  skinGrad.addColorStop(0, '#f3be94');
  skinGrad.addColorStop(1, '#bd7549');
  ctx.fillStyle = skinGrad;
  ctx.beginPath();
  if (drawOpenPalm) {
    ctx.ellipse(wristX, wristY - 3 * scale, 9.5 * scale, 12.5 * scale, 0, 0, Math.PI * 2);
  } else {
    ctx.arc(wristX, wristY, 7.5 * scale, 0, Math.PI * 2);
  }
  ctx.fill();
}

function drawNamaskaramPalms(
  ctx: CanvasRenderingContext2D,
  palmX: number,
  palmY: number,
  scale: number,
  alpha: number
): void {
  if (alpha <= 0.1) return;
  ctx.save();
  ctx.globalAlpha = clamp01(alpha);

  const skinGrad = ctx.createLinearGradient(palmX - 10 * scale, palmY - 22 * scale, palmX + 10 * scale, palmY + 14 * scale);
  skinGrad.addColorStop(0, '#f5c49b');
  skinGrad.addColorStop(0.55, '#de9767');
  skinGrad.addColorStop(1, '#ad643a');

  // Left & Right joined hands forming vertical Namaskaram mudra
  ctx.fillStyle = skinGrad;
  ctx.strokeStyle = '#8b4a26';
  ctx.lineWidth = Math.max(1, 1.4 * scale);
  ctx.beginPath();
  ctx.moveTo(palmX - 10 * scale, palmY + 12 * scale);
  ctx.bezierCurveTo(palmX - 12 * scale, palmY - 8 * scale, palmX - 5 * scale, palmY - 22 * scale, palmX, palmY - 25 * scale);
  ctx.bezierCurveTo(palmX + 5 * scale, palmY - 22 * scale, palmX + 12 * scale, palmY - 8 * scale, palmX + 10 * scale, palmY + 12 * scale);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Center crease where both palms meet cleanly
  ctx.beginPath();
  ctx.moveTo(palmX, palmY - 23 * scale);
  ctx.lineTo(palmX, palmY + 11 * scale);
  ctx.stroke();

  // Subtle golden gratitude rays around joined palms
  ctx.strokeStyle = 'rgba(252, 211, 77, 0.78)';
  ctx.lineWidth = Math.max(1.2, 1.8 * scale);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(palmX, palmY - 30 * scale);
  ctx.lineTo(palmX, palmY - 37 * scale);
  ctx.moveTo(palmX - 16 * scale, palmY - 20 * scale);
  ctx.lineTo(palmX - 23 * scale, palmY - 25 * scale);
  ctx.moveTo(palmX + 16 * scale, palmY - 20 * scale);
  ctx.lineTo(palmX + 23 * scale, palmY - 25 * scale);
  ctx.stroke();

  ctx.restore();
}

export function renderFarmerFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  rig: FarmerRigState,
  elapsedSec: number
): void {
  ctx.clearRect(0, 0, width, height);

  const baseScale = Math.min(width / 290, height / 355);
  const depthScale = lerp(0.54, 1.0, rig.walkProgress) * baseScale;
  const cx = width * 0.5;
  const groundY = lerp(height * 0.66, height * 0.91, rig.walkProgress);

  const walkingFactor = clamp01(1 - (rig.walkProgress - 0.9) / 0.1);
  const strideAngle = elapsedSec * 9.5;
  const walkStride = Math.sin(strideAngle) * walkingFactor;
  const stepBounce = Math.abs(Math.sin(strideAngle)) * 7 * depthScale * walkingFactor;
  const breathY = Math.sin(elapsedSec * 2.4) * 1.8 * depthScale * (1 - walkingFactor);
  const bowDrop = rig.bowAmount * 11 * depthScale;

  const hipY = groundY - 96 * depthScale - stepBounce + breathY * 0.4;
  const shoulderY = hipY - 76 * depthScale;
  const headX = cx + Math.sin(strideAngle) * 2 * depthScale * walkingFactor + rig.headYaw * 3 * depthScale;
  const headY = shoulderY - 40 * depthScale + bowDrop * 1.15;

  // Periodic natural eye blink every ~3.2s
  const blinkCycle = elapsedSec % 3.2;
  const blinkAmt = blinkCycle < 0.14 ? Math.sin((blinkCycle / 0.14) * Math.PI) : 0;

  drawGroundAndAura(ctx, cx, groundY, depthScale, rig.namaskaramProgress, walkStride);

  // Legs (animated stepping stride during walk -> planted stance at foreground)
  const leftFootX = cx - 19 * depthScale + walkStride * 10 * depthScale;
  const rightFootX = cx + 19 * depthScale - walkStride * 10 * depthScale;
  const leftFootY = groundY - Math.max(0, Math.cos(strideAngle)) * 11 * depthScale * walkingFactor;
  const rightFootY = groundY - Math.max(0, -Math.cos(strideAngle)) * 11 * depthScale * walkingFactor;

  drawLegWithJutti(ctx, cx - 16 * depthScale, hipY, leftFootX, leftFootY, -1, depthScale);
  drawLegWithJutti(ctx, cx + 16 * depthScale, hipY, rightFootX, rightFootY, 1, depthScale);

  const gamchaSway = walkStride * 0.9 + Math.sin(elapsedSec * 1.8) * 0.25;
  drawTorsoAndGamcha(ctx, cx, hipY, shoulderY, bowDrop * 0.65, gamchaSway, depthScale);
  drawHeadAndTurban(ctx, headX, headY, rig, blinkAmt, depthScale);

  // Articulated Arms (Walking swing -> Raised Namaskaram -> Eye Shield / Peek)
  const lShoulderX = cx - 40 * depthScale;
  const rShoulderX = cx + 40 * depthScale;
  const armShoulderY = shoulderY + 12 * depthScale + bowDrop * 0.65;

  // Walk / Rest positions
  const lRestWristX = cx - 50 * depthScale - walkStride * 16 * depthScale;
  const lRestWristY = hipY + 18 * depthScale - Math.abs(walkStride) * 8 * depthScale;
  const rRestWristX = cx + 50 * depthScale + walkStride * 16 * depthScale;
  const rRestWristY = hipY + 18 * depthScale - Math.abs(walkStride) * 8 * depthScale;

  // Joined Namaskaram chest target
  const mudraX = cx;
  const mudraY = armShoulderY + 26 * depthScale + bowDrop * 0.35;

  // Privacy Eye-Shield target (left hand covers viewer-left eye, right hand covers viewer-right eye OR lowers to peek)
  const eyeY = headY + 2 * depthScale;
  const lShieldX = headX - 13 * depthScale;
  const rShieldX = headX + 13 * depthScale;
  const rPeekX = headX + 26 * depthScale;
  const rPeekY = eyeY + 26 * depthScale;

  const lActiveCoverX = lShieldX;
  const lActiveCoverY = eyeY;
  const rActiveCoverX = lerp(rShieldX, rPeekX, rig.peekProgress);
  const rActiveCoverY = lerp(eyeY, rPeekY, rig.peekProgress);

  let lWristX = lerp(lRestWristX, mudraX - 4 * depthScale, rig.namaskaramProgress);
  let lWristY = lerp(lRestWristY, mudraY, rig.namaskaramProgress);
  let rWristX = lerp(rRestWristX, mudraX + 4 * depthScale, rig.namaskaramProgress);
  let rWristY = lerp(rRestWristY, mudraY, rig.namaskaramProgress);

  lWristX = lerp(lWristX, lActiveCoverX, rig.coverEyesProgress);
  lWristY = lerp(lWristY, lActiveCoverY, rig.coverEyesProgress);
  rWristX = lerp(rWristX, rActiveCoverX, rig.coverEyesProgress);
  rWristY = lerp(rWristY, rActiveCoverY, rig.coverEyesProgress);

  const lElbowX = lerp(cx - 56 * depthScale, cx - 58 * depthScale, Math.max(rig.namaskaramProgress, rig.coverEyesProgress));
  const lElbowY = lerp(armShoulderY + 34 * depthScale, armShoulderY + 40 * depthScale, rig.namaskaramProgress);
  const rElbowX = lerp(cx + 56 * depthScale, cx + 58 * depthScale, Math.max(rig.namaskaramProgress, rig.coverEyesProgress));
  const rElbowY = lerp(armShoulderY + 34 * depthScale, armShoulderY + 40 * depthScale, rig.namaskaramProgress);

  const showOpenShieldPalms = rig.coverEyesProgress > 0.35;
  drawArticulatedArm(ctx, lShoulderX, armShoulderY, lElbowX, lElbowY, lWristX, lWristY, depthScale, showOpenShieldPalms);
  drawArticulatedArm(ctx, rShoulderX, armShoulderY, rElbowX, rElbowY, rWristX, rWristY, depthScale, showOpenShieldPalms);

  const palmBlend = rig.namaskaramProgress * (1 - rig.coverEyesProgress);
  drawNamaskaramPalms(ctx, mudraX, mudraY - 4 * depthScale, depthScale, palmBlend);
}
