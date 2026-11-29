import { ConstructionStep, Vec2 } from './types';

export interface ActiveDrawTarget {
  kind: 'segment' | 'circle' | 'point' | 'right_angle';
  p1: Vec2; // screen px (start or center)
  p2?: Vec2; // screen px (end for segment/right_angle)
  baseDir?: Vec2; // screen unit dir of base line for ê-ke
  radiusPx?: number;
}

export function easeInOutCubic(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function makeSkinGradient(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number) {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  g.addColorStop(0, '#ffe6d0');
  g.addColorStop(0.55, '#f6c8a5');
  g.addColorStop(1, '#e3a57e');
  return g;
}

function drawTaperedFinger(
  ctx: CanvasRenderingContext2D,
  length: number,
  baseR: number,
  tipR: number,
  withNail = true
) {
  ctx.beginPath();
  ctx.moveTo(0, -baseR);
  ctx.bezierCurveTo(length * 0.45, -baseR * 0.95, length * 0.85, -tipR * 1.05, length, -tipR);
  ctx.arc(length, 0, tipR, -Math.PI / 2, Math.PI / 2);
  ctx.bezierCurveTo(length * 0.85, tipR * 1.05, length * 0.45, baseR * 0.95, 0, baseR);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  if (withNail) {
    ctx.save();
    ctx.fillStyle = 'rgba(255, 245, 238, 0.65)';
    ctx.beginPath();
    ctx.ellipse(length - tipR * 0.6, 0, tipR * 0.85, tipR * 0.62, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

/**
 * Unified anatomical right hand holding a sleek pencil whose tip lands exactly at (tipX, tipY).
 */
function drawHandWithPencil(ctx: CanvasRenderingContext2D, tipX: number, tipY: number, tiltAngle = -0.78) {
  ctx.save();
  ctx.translate(tipX, tipY);
  ctx.rotate(tiltAngle);

  const skinStroke = 'rgba(154, 96, 56, 0.72)';

  // 1. Back layer: palm + tucked lower fingers (middle, ring, pinky)
  ctx.save();
  ctx.shadowColor = 'rgba(2, 6, 23, 0.45)';
  ctx.shadowBlur = 12;
  ctx.shadowOffsetY = 5;

  // Wrist & forearm sleeve
  ctx.fillStyle = '#1e293b';
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.roundRect(72, -14, 42, 34, 8);
  ctx.fill();
  ctx.stroke();

  // White shirt collar accent
  ctx.fillStyle = '#e2e8f0';
  ctx.beginPath();
  ctx.roundRect(67, -13, 8, 32, 3);
  ctx.fill();

  // Palm & back of hand
  ctx.fillStyle = makeSkinGradient(ctx, 20, -14, 72, 22);
  ctx.strokeStyle = skinStroke;
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(68, -11);
  ctx.bezierCurveTo(50, -16, 36, -12, 28, -5);
  ctx.bezierCurveTo(22, 4, 24, 18, 36, 22);
  ctx.bezierCurveTo(48, 25, 62, 21, 68, 17);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Tucked ring & pinky curl under palm
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  ctx.fillStyle = '#e8b08a';
  ctx.beginPath();
  ctx.ellipse(36, 15, 11, 5.5, 0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(44, 19, 9.5, 4.8, 0.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // 2. Pencil (tip precisely at 0,0)
  ctx.save();
  // Graphite tip
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(8, -2.6);
  ctx.lineTo(8, 2.6);
  ctx.closePath();
  ctx.fill();

  // Wood cone
  ctx.fillStyle = '#fde68a';
  ctx.beginPath();
  ctx.moveTo(7, -2.3);
  ctx.lineTo(18, -4.4);
  ctx.lineTo(18, 4.4);
  ctx.lineTo(7, 2.3);
  ctx.closePath();
  ctx.fill();

  // Sleek indigo-gold stylus/pencil barrel
  const bodyGrad = ctx.createLinearGradient(0, -4.5, 0, 4.5);
  bodyGrad.addColorStop(0, '#fcd34d');
  bodyGrad.addColorStop(0.5, '#f59e0b');
  bodyGrad.addColorStop(1, '#d97706');
  ctx.fillStyle = bodyGrad;
  ctx.strokeStyle = '#92400e';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.rect(18, -4.4, 72, 8.8);
  ctx.fill();
  ctx.stroke();

  // Ferrule + eraser at tail
  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(90, -4.4, 6, 8.8);
  ctx.fillStyle = '#fb7185';
  ctx.beginPath();
  ctx.roundRect(96, -4.4, 7, 8.8, [0, 3, 3, 0]);
  ctx.fill();
  ctx.restore();

  // 3. Front layer: index finger & thumb naturally gripping the pencil
  ctx.save();
  ctx.strokeStyle = skinStroke;
  ctx.lineWidth = 1.25;

  // Index finger resting along top side of pencil
  ctx.save();
  ctx.translate(54, -9);
  ctx.rotate(Math.PI - 0.16);
  ctx.fillStyle = makeSkinGradient(ctx, 0, -5, 34, 5);
  drawTaperedFinger(ctx, 32, 5.2, 3.8, true);
  ctx.restore();

  // Thumb curving from below onto the grip
  ctx.save();
  ctx.translate(48, 12);
  ctx.rotate(Math.PI + 0.34);
  ctx.fillStyle = makeSkinGradient(ctx, 0, -5, 28, 5);
  drawTaperedFinger(ctx, 27, 5.8, 4.2, true);
  ctx.restore();

  ctx.restore();
  ctx.restore();
}

/**
 * Clean flat teacher hand pressing gently on a ruler, set-square, or protractor.
 */
function drawFlatHoldingHand(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.globalAlpha = 0.92;

  const skinStroke = 'rgba(154, 96, 56, 0.72)';

  ctx.shadowColor = 'rgba(2, 6, 23, 0.42)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 4;

  // Sleeve & wrist
  ctx.fillStyle = '#1e293b';
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.roundRect(30, -14, 34, 28, 7);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#e2e8f0';
  ctx.beginPath();
  ctx.roundRect(26, -13, 6, 26, 2);
  ctx.fill();

  // Palm base
  ctx.fillStyle = makeSkinGradient(ctx, 0, -14, 28, 14);
  ctx.strokeStyle = skinStroke;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(27, -12);
  ctx.bezierCurveTo(14, -15, 2, -14, -3, -9);
  ctx.bezierCurveTo(-5, -2, -5, 6, -1, 11);
  ctx.bezierCurveTo(6, 15, 18, 14, 27, 11);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;

  // 4 fingers (index, middle, ring, pinky) + thumb
  const fingers: { ox: number; oy: number; ang: number; len: number; r0: number; r1: number }[] = [
    { ox: 10, oy: 10, ang: Math.PI - 0.55, len: 20, r0: 4.5, r1: 3.3 }, // thumb
    { ox: -1, oy: 7, ang: Math.PI - 0.08, len: 24, r0: 4.0, r1: 2.9 },  // index
    { ox: -2, oy: 1.5, ang: Math.PI, len: 27, r0: 4.1, r1: 3.0 },       // middle
    { ox: -1, oy: -4, ang: Math.PI + 0.06, len: 24, r0: 3.8, r1: 2.8 }, // ring
    { ox: 1, oy: -9, ang: Math.PI + 0.14, len: 19, r0: 3.5, r1: 2.6 },  // pinky
  ];

  for (const f of fingers) {
    ctx.save();
    ctx.translate(f.ox, f.oy);
    ctx.rotate(f.ang);
    ctx.fillStyle = makeSkinGradient(ctx, 0, -f.r0, f.len, f.r0);
    drawTaperedFinger(ctx, f.len, f.r0, f.r1, true);
    ctx.restore();
  }

  ctx.restore();
}

/**
 * Clean pinching hand holding the compass top handle.
 */
function drawCompassHand(ctx: CanvasRenderingContext2D, knobX: number, knobY: number) {
  ctx.save();
  ctx.translate(knobX, knobY);
  const skinStroke = 'rgba(154, 96, 56, 0.72)';

  ctx.shadowColor = 'rgba(2, 6, 23, 0.42)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 4;

  // Forearm & sleeve extending up-right
  ctx.save();
  ctx.rotate(-0.55);
  ctx.fillStyle = '#1e293b';
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.roundRect(42, -12, 34, 24, 6);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#e2e8f0';
  ctx.beginPath();
  ctx.roundRect(38, -11, 5, 22, 2);
  ctx.fill();

  // Palm
  ctx.fillStyle = makeSkinGradient(ctx, 14, -10, 40, 10);
  ctx.strokeStyle = skinStroke;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.ellipse(26, 0, 15, 11, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  ctx.strokeStyle = skinStroke;
  ctx.lineWidth = 1.2;

  // Index & thumb pinching the compass knob cleanly at (0,0)
  ctx.save();
  ctx.translate(22, -16);
  ctx.rotate(Math.PI - 0.5);
  ctx.fillStyle = makeSkinGradient(ctx, 0, -4, 24, 4);
  drawTaperedFinger(ctx, 22, 4.4, 3.2, true);
  ctx.restore();

  ctx.save();
  ctx.translate(20, 4);
  ctx.rotate(Math.PI + 0.25);
  ctx.fillStyle = makeSkinGradient(ctx, 0, -4, 22, 4);
  drawTaperedFinger(ctx, 20, 4.6, 3.4, true);
  ctx.restore();

  ctx.restore();
}

// Removed unused flat holding hand so only the pencil/compass hand appears on screen
void drawFlatHoldingHand;

function drawRuler(ctx: CanvasRenderingContext2D, a: Vec2, b: Vec2) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const segLen = Math.hypot(dx, dy);
  if (segLen < 8) return;

  const angle = Math.atan2(dy, dx);
  const pad = 28;
  const rulerLen = Math.max(segLen + pad * 2, 160);
  const rulerW = 34;

  ctx.save();
  ctx.translate(a.x, a.y);
  ctx.rotate(angle);

  ctx.fillStyle = 'rgba(56, 189, 248, 0.2)';
  ctx.strokeStyle = 'rgba(125, 211, 252, 0.85)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(-pad, 2, rulerLen, rulerW, 4);
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = 'rgba(224, 242, 254, 0.85)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = -pad + 10; x < rulerLen - pad - 6; x += 8) {
    const isMajor = Math.round((x + pad - 10) / 8) % 5 === 0;
    ctx.moveTo(x, 2);
    ctx.lineTo(x, 2 + (isMajor ? 10 : 5));
  }
  ctx.stroke();
  ctx.restore();
}

function drawSetSquare(ctx: CanvasRenderingContext2D, foot: Vec2, tip: Vec2, baseDir?: Vec2) {
  const perpDx = tip.x - foot.x;
  const perpDy = tip.y - foot.y;
  const perpLen = Math.hypot(perpDx, perpDy);
  if (perpLen < 10) return;

  const ux = perpDx / perpLen;
  const uy = perpDy / perpLen;
  let bx = baseDir ? baseDir.x : -uy;
  let by = baseDir ? baseDir.y : ux;
  const bLen = Math.hypot(bx, by) || 1;
  bx /= bLen;
  by /= bLen;

  const legA = Math.max(115, perpLen * 0.92);
  const legB = 95;

  const pCorner = { x: foot.x + bx * 2, y: foot.y + by * 2 };
  const pTop = { x: pCorner.x + ux * legA, y: pCorner.y + uy * legA };
  const pBase = { x: pCorner.x + bx * legB, y: pCorner.y + by * legB };

  ctx.save();
  ctx.fillStyle = 'rgba(52, 211, 153, 0.2)';
  ctx.strokeStyle = 'rgba(110, 231, 183, 0.9)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(pCorner.x, pCorner.y);
  ctx.lineTo(pTop.x, pTop.y);
  ctx.lineTo(pBase.x, pBase.y);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  const cx = (pCorner.x + pTop.x + pBase.x) / 3;
  const cy = (pCorner.y + pTop.y + pBase.y) / 3;
  ctx.fillStyle = 'rgba(15, 23, 42, 0.45)';
  ctx.beginPath();
  ctx.moveTo(pCorner.x + (cx - pCorner.x) * 0.35, pCorner.y + (cy - pCorner.y) * 0.35);
  ctx.lineTo(pTop.x + (cx - pTop.x) * 0.35, pTop.y + (cy - pTop.y) * 0.35);
  ctx.lineTo(pBase.x + (cx - pBase.x) * 0.35, pBase.y + (cy - pBase.y) * 0.35);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawCompass(ctx: CanvasRenderingContext2D, center: Vec2, radiusPx: number, angleRad: number) {
  const tipX = center.x + radiusPx * Math.cos(angleRad);
  const tipY = center.y + radiusPx * Math.sin(angleRad);

  const midX = (center.x + tipX) / 2;
  const apexHeight = Math.max(70, Math.min(130, radiusPx * 0.85));
  const apexX = midX;
  const apexY = Math.min(center.y, tipY) - apexHeight;

  ctx.save();
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(apexX, apexY);
  ctx.lineTo(center.x, center.y);
  ctx.stroke();

  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(center.x, center.y - 8);
  ctx.lineTo(center.x, center.y);
  ctx.stroke();

  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(apexX, apexY);
  ctx.lineTo(tipX, tipY - 10);
  ctx.stroke();

  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(tipX, tipY - 10);
  ctx.lineTo(tipX, tipY);
  ctx.stroke();

  ctx.fillStyle = '#38bdf8';
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(apexX, apexY, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#64748b';
  ctx.beginPath();
  ctx.roundRect(apexX - 3, apexY - 24, 6, 18, 3);
  ctx.fill();
  ctx.restore();

  drawCompassHand(ctx, apexX, apexY - 20);
}

function drawAngleProtractor(ctx: CanvasRenderingContext2D, vertex: Vec2, armEnd: Vec2) {
  const angle = Math.atan2(armEnd.y - vertex.y, armEnd.x - vertex.x);
  const r = 74;

  ctx.save();
  ctx.translate(vertex.x, vertex.y);
  ctx.rotate(angle);

  ctx.fillStyle = 'rgba(251, 191, 36, 0.16)';
  ctx.strokeStyle = 'rgba(252, 211, 77, 0.9)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(0, 0, r, -Math.PI, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = 'rgba(15, 23, 42, 0.45)';
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.45, -Math.PI, 0);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = 'rgba(254, 243, 199, 0.85)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let deg = 0; deg <= 180; deg += 15) {
    const rad = (-deg * Math.PI) / 180;
    const inner = deg % 45 === 0 ? r - 13 : r - 7;
    ctx.moveTo(Math.cos(rad) * inner, Math.sin(rad) * inner);
    ctx.lineTo(Math.cos(rad) * r, Math.sin(rad) * r);
  }
  ctx.stroke();
  ctx.restore();
}

export function renderHandGuide(
  ctx: CanvasRenderingContext2D,
  target: ActiveDrawTarget,
  toolHint: ConstructionStep['toolHint'],
  progress: number
) {
  const p = easeInOutCubic(progress);
  if (progress <= 0 || progress >= 0.995) return;

  if (target.kind === 'circle' && target.radiusPx && target.radiusPx > 8) {
    const sweepAngle = -Math.PI / 2 + p * Math.PI * 2;
    drawCompass(ctx, target.p1, target.radiusPx, sweepAngle);
    return;
  }

  if (target.kind === 'segment' && target.p2) {
    const a = target.p1;
    const b = target.p2;
    if (toolHint === 'protractor') {
      drawSetSquare(ctx, b, a, target.baseDir);
    } else if (toolHint === 'angle_protractor') {
      drawAngleProtractor(ctx, a, b);
    } else {
      drawRuler(ctx, a, b);
    }
    const curX = a.x + (b.x - a.x) * p;
    const curY = a.y + (b.y - a.y) * p;
    drawHandWithPencil(ctx, curX, curY, -0.78);
    return;
  }

  if (target.kind === 'point') {
    const approach = 1 - Math.min(1, p * 1.4);
    const tipX = target.p1.x + approach * 24;
    const tipY = target.p1.y - approach * 20;
    drawHandWithPencil(ctx, tipX, tipY, -0.78);
  }
}
