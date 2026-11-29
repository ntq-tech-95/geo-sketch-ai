import { ActiveDrawTarget, easeInOutCubic, renderHandGuide } from './handAnimator';
import { angleBetweenDeg, distPointToSegment, normalize, perp, scale, sub } from './math';
import { resolveTextWorldPos2D, screenToWorld, worldToScreen } from './solver';
import { ConstructionStep, GeoObject2D, Scene2DEvaluation, Vec2, ViewTransform2D } from './types';

export interface Render2DOptions {
  showGrid: boolean;
  showAxes: boolean;
  showLabels: boolean;
  showMeasures?: boolean;
  maxVisibleStep: number;
  highlightStep: number | null; // highlight objects created in this step
  activeStepIndex?: number | null;
  activeStepProgress?: number; // 0..1
  activeStepToolHint?: ConstructionStep['toolHint'];
  showHandGuide?: boolean;
  selectedIds: Set<string>;
  hoveredId: string | null;
  activeToolPreview?: {
    points: Vec2[];
    mouseWorld: Vec2 | null;
    tool: string;
  };
  pulsePhase: number; // 0..1 for teaching highlight animation
}

function niceGridStep(zoom: number): number {
  const targetPx = 64;
  const raw = targetPx / zoom;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / pow;
  if (norm < 1.5) return 1 * pow;
  if (norm < 3.5) return 2 * pow;
  if (norm < 7.5) return 5 * pow;
  return 10 * pow;
}

function clipLineToBox(
  origin: Vec2,
  dir: Vec2,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  rayOnly: boolean
): [Vec2, Vec2] | null {
  let tMin = rayOnly ? 0 : -1e6;
  let tMax = 1e6;

  if (Math.abs(dir.x) > 1e-9) {
    const tx1 = (minX - origin.x) / dir.x;
    const tx2 = (maxX - origin.x) / dir.x;
    tMin = Math.max(tMin, Math.min(tx1, tx2));
    tMax = Math.min(tMax, Math.max(tx1, tx2));
  } else if (origin.x < minX || origin.x > maxX) {
    return null;
  }

  if (Math.abs(dir.y) > 1e-9) {
    const ty1 = (minY - origin.y) / dir.y;
    const ty2 = (maxY - origin.y) / dir.y;
    tMin = Math.max(tMin, Math.min(ty1, ty2));
    tMax = Math.min(tMax, Math.max(ty1, ty2));
  } else if (origin.y < minY || origin.y > maxY) {
    return null;
  }

  if (tMin > tMax) return null;
  return [
    { x: origin.x + dir.x * tMin, y: origin.y + dir.y * tMin },
    { x: origin.x + dir.x * tMax, y: origin.y + dir.y * tMax },
  ];
}

export function renderScene2D(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  objects: GeoObject2D[],
  evalScene: Scene2DEvaluation,
  view: ViewTransform2D,
  opts: Render2DOptions
) {
  ctx.save();
  ctx.clearRect(0, 0, width, height);

  // Background
  ctx.fillStyle = '#0b1120';
  ctx.fillRect(0, 0, width, height);

  const topLeft = screenToWorld({ x: 0, y: 0 }, view);
  const bottomRight = screenToWorld({ x: width, y: height }, view);
  const minX = Math.min(topLeft.x, bottomRight.x) - 1;
  const maxX = Math.max(topLeft.x, bottomRight.x) + 1;
  const minY = Math.min(topLeft.y, bottomRight.y) - 1;
  const maxY = Math.max(topLeft.y, bottomRight.y) + 1;

  // Grid
  if (opts.showGrid) {
    const step = niceGridStep(view.zoom);
    const subStep = step / 5;

    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.055)';
    ctx.beginPath();
    for (let x = Math.floor(minX / subStep) * subStep; x <= maxX; x += subStep) {
      const sx = worldToScreen({ x, y: 0 }, view).x;
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, height);
    }
    for (let y = Math.floor(minY / subStep) * subStep; y <= maxY; y += subStep) {
      const sy = worldToScreen({ x: 0, y }, view).y;
      ctx.moveTo(0, sy);
      ctx.lineTo(width, sy);
    }
    ctx.stroke();

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.beginPath();
    for (let x = Math.floor(minX / step) * step; x <= maxX; x += step) {
      const sx = worldToScreen({ x, y: 0 }, view).x;
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, height);
    }
    for (let y = Math.floor(minY / step) * step; y <= maxY; y += step) {
      const sy = worldToScreen({ x: 0, y }, view).y;
      ctx.moveTo(0, sy);
      ctx.lineTo(width, sy);
    }
    ctx.stroke();
  }

  // Axes
  if (opts.showAxes) {
    const originScreen = worldToScreen({ x: 0, y: 0 }, view);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, originScreen.y);
    ctx.lineTo(width, originScreen.y);
    ctx.moveTo(originScreen.x, 0);
    ctx.lineTo(originScreen.x, height);
    ctx.stroke();

    const step = niceGridStep(view.zoom);
    ctx.fillStyle = 'rgba(148, 163, 184, 0.65)';
    ctx.font = '11px Inter, sans-serif';
    for (let x = Math.floor(minX / step) * step; x <= maxX; x += step) {
      if (Math.abs(x) < 1e-6) continue;
      const sx = worldToScreen({ x, y: 0 }, view).x;
      ctx.fillText(Number(x.toFixed(2)).toString(), sx + 3, Math.min(height - 14, Math.max(14, originScreen.y + 14)));
    }
    for (let y = Math.floor(minY / step) * step; y <= maxY; y += step) {
      if (Math.abs(y) < 1e-6) continue;
      const sy = worldToScreen({ x: 0, y }, view).y;
      ctx.fillText(Number(y.toFixed(2)).toString(), Math.min(width - 28, Math.max(6, originScreen.x + 6)), sy - 4);
    }
  }

  const visibleObjs = objects.filter((o) => o.visible && o.stepIndex <= opts.maxVisibleStep);
  const stepProg = opts.activeStepProgress ?? 1;
  const easedProg = easeInOutCubic(stepProg);
  const isAnimatingStep = opts.activeStepIndex !== null && opts.activeStepIndex !== undefined && stepProg < 1;

  // Count active-step lines so multi-edge shapes (triangles, quads) draw edge-by-edge sequentially
  const activeStepLineIds = isAnimatingStep
    ? visibleObjs.filter((o) => o.type === 'line' && o.stepIndex === opts.activeStepIndex).map((o) => o.id)
    : [];
  const activeLineIndexMap = new Map<string, number>();
  activeStepLineIds.forEach((id, idx) => activeLineIndexMap.set(id, idx));

  let drawTargetCircle: ActiveDrawTarget | null = null;
  let drawTargetLine: ActiveDrawTarget | null = null;
  let drawTargetLineProgress = stepProg;
  let drawTargetPoint: ActiveDrawTarget | null = null;
  const drawnCirclesScreen: Array<{ c: Vec2; r: number }> = [];
  const drawnSegmentsScreen: Array<[Vec2, Vec2]> = [];

  const isHighlighted = (obj: GeoObject2D) =>
    opts.selectedIds.has(obj.id) ||
    opts.hoveredId === obj.id ||
    (opts.highlightStep !== null && obj.stepIndex === opts.highlightStep);

  // 1. Polygons
  for (const obj of visibleObjs) {
    if (obj.type !== 'polygon') continue;
    const pts: Vec2[] = [];
    let ok = true;
    for (const pid of obj.pointIds) {
      const ep = evalScene.points.get(pid);
      if (!ep || !ep.valid) {
        ok = false;
        break;
      }
      pts.push(worldToScreen(ep.pos, view));
    }
    if (!ok || pts.length < 3) continue;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.closePath();
    ctx.fillStyle = obj.style.color;
    ctx.globalAlpha = obj.style.fillAlpha ?? 0.12;
    ctx.fill();
    ctx.restore();
  }

  // 2. Angles
  for (const obj of visibleObjs) {
    if (obj.type !== 'angle') continue;
    const a = evalScene.points.get(obj.p1);
    const v = evalScene.points.get(obj.vertex);
    const c = evalScene.points.get(obj.p3);
    if (!a?.valid || !v?.valid || !c?.valid) continue;

    const sa = worldToScreen(a.pos, view);
    const sv = worldToScreen(v.pos, view);
    const sc = worldToScreen(c.pos, view);

    const deg = angleBetweenDeg(a.pos, v.pos, c.pos);
    const rightAngle = obj.isRightAngle || Math.abs(deg - 90) < 0.8;
    const u1 = normalize(sub(sa, sv));
    const u2 = normalize(sub(sc, sv));
    if (!u1 || !u2) continue;

    ctx.save();
    ctx.strokeStyle = obj.style.color || '#f59e0b';
    ctx.lineWidth = 1.6;
    if (rightAngle) {
      const size = 14;
      const p1 = { x: sv.x + u1.x * size, y: sv.y + u1.y * size };
      const p2 = { x: p1.x + u2.x * size, y: p1.y + u2.y * size };
      const p3 = { x: sv.x + u2.x * size, y: sv.y + u2.y * size };
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.lineTo(p3.x, p3.y);
      ctx.stroke();
      ctx.fillStyle = obj.style.color || '#f59e0b';
      ctx.globalAlpha = 0.18;
      ctx.beginPath();
      ctx.moveTo(sv.x, sv.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.lineTo(p3.x, p3.y);
      ctx.closePath();
      ctx.fill();
    } else {
      const r = 24;
      let a1 = Math.atan2(u1.y, u1.x);
      let a2 = Math.atan2(u2.y, u2.x);
      let diff = a2 - a1;
      while (diff > Math.PI) diff -= 2 * Math.PI;
      while (diff < -Math.PI) diff += 2 * Math.PI;
      const ccw = diff < 0;
      const arcs = obj.style.arcCount ?? 1;
      for (let k = 0; k < arcs; k++) {
        ctx.beginPath();
        ctx.arc(sv.x, sv.y, r + k * 5, a1, a2, ccw);
        ctx.stroke();
      }

      if (obj.showMeasure) {
        const midAng = a1 + diff / 2;
        ctx.fillStyle = '#fde68a';
        ctx.font = '600 11px Inter, sans-serif';
        ctx.fillText(
          `${deg.toFixed(1)}°`,
          sv.x + Math.cos(midAng) * (r + 12) - 10,
          sv.y + Math.sin(midAng) * (r + 12) + 4
        );
      }
    }
    ctx.restore();
  }

  // 2.5 Loci (Quỹ tích)
  for (const obj of visibleObjs) {
    if (obj.type !== 'locus') continue;
    const pts = evalScene.loci.get(obj.id);
    if (!pts || pts.length < 2) continue;
    ctx.save();
    ctx.strokeStyle = obj.style.color || '#f472b6';
    ctx.lineWidth = obj.style.strokeWidth ?? 2.2;
    ctx.setLineDash([6, 4]);
    ctx.shadowColor = obj.style.color || '#f472b6';
    ctx.shadowBlur = 8;
    ctx.beginPath();
    pts.forEach((wp, idx) => {
      const sp = worldToScreen(wp, view);
      if (idx === 0) ctx.moveTo(sp.x, sp.y);
      else ctx.lineTo(sp.x, sp.y);
    });
    ctx.stroke();
    ctx.restore();
  }

  // 3. Circles
  for (const obj of visibleObjs) {
    if (obj.type !== 'circle') continue;
    const ec = evalScene.circles.get(obj.id);
    if (!ec || !ec.valid) continue;
    const sc = worldToScreen(ec.center, view);
    const sr = ec.radius * view.zoom;
    drawnCirclesScreen.push({ c: sc, r: sr });
    const hl = isHighlighted(obj);
    const isActiveStep = isAnimatingStep && obj.stepIndex === opts.activeStepIndex;

    if (isActiveStep && !drawTargetCircle) {
      drawTargetCircle = { kind: 'circle', p1: sc, radiusPx: sr };
    }

    ctx.save();
    if (hl) {
      ctx.shadowColor = '#38bdf8';
      ctx.shadowBlur = 12;
    }
    ctx.strokeStyle = opts.highlightStep === obj.stepIndex ? '#fbbf24' : obj.style.color;
    ctx.lineWidth = (obj.style.strokeWidth ?? 2) + (hl ? 1.2 : 0);
    if (obj.style.dashed) ctx.setLineDash([7, 5]);
    ctx.beginPath();
    const startAng = -Math.PI / 2;
    const endAng = isActiveStep ? startAng + Math.PI * 2 * easedProg : startAng + Math.PI * 2;
    ctx.arc(sc.x, sc.y, sr, startAng, endAng);
    ctx.stroke();
    ctx.restore();
  }

  // 4. Lines / Segments / Rays
  for (const obj of visibleObjs) {
    if (obj.type !== 'line') continue;
    const el = evalScene.lines.get(obj.id);
    if (!el || !el.valid) continue;
    let pA: Vec2;
    let pB: Vec2;
    if (el.mode === 'segment' && el.end) {
      pA = el.origin;
      pB = el.end;
    } else {
      const clipped = clipLineToBox(el.origin, el.dir, minX, maxX, minY, maxY, el.mode === 'ray');
      if (!clipped) continue;
      [pA, pB] = clipped;
    }
    const sA = worldToScreen(pA, view);
    const sB = worldToScreen(pB, view);
    drawnSegmentsScreen.push([sA, sB]);
    const hl = isHighlighted(obj);
    const isActiveStep = isAnimatingStep && obj.stepIndex === opts.activeStepIndex;

    let localLineProg = 1;
    if (isActiveStep && activeStepLineIds.length > 0) {
      const idx = activeLineIndexMap.get(obj.id) ?? 0;
      const n = activeStepLineIds.length;
      const rawLocal = stepProg * n - idx;
      if (rawLocal <= 0) continue; // not started yet
      localLineProg = Math.min(1, rawLocal);
      if (localLineProg < 1 || (!drawTargetLine && idx === n - 1)) {
        drawTargetLine = { kind: 'segment', p1: sA, p2: sB };
        drawTargetLineProgress = localLineProg;
      }
    }

    const easedLine = easeInOutCubic(localLineProg);
    const drawEnd = isActiveStep
      ? { x: sA.x + (sB.x - sA.x) * easedLine, y: sA.y + (sB.y - sA.y) * easedLine }
      : sB;

    ctx.save();
    if (hl) {
      ctx.shadowColor = '#38bdf8';
      ctx.shadowBlur = 10;
    }
    ctx.strokeStyle = opts.highlightStep === obj.stepIndex ? '#fbbf24' : obj.style.color;
    ctx.lineWidth = (obj.style.strokeWidth ?? 2.2) + (hl ? 1.2 : 0);
    if (obj.style.dashed) ctx.setLineDash([7, 5]);
    ctx.beginPath();
    ctx.moveTo(sA.x, sA.y);
    ctx.lineTo(drawEnd.x, drawEnd.y);
    ctx.stroke();

    // Equal segment hash ticks (1, 2, or 3)
    const ticks = obj.style.tickCount ?? 0;
    if (ticks > 0 && el.mode === 'segment' && localLineProg >= 0.99) {
      const segDx = sB.x - sA.x;
      const segDy = sB.y - sA.y;
      const segLen = Math.hypot(segDx, segDy);
      if (segLen > 12) {
        const ux = segDx / segLen;
        const uy = segDy / segLen;
        const nx = -uy;
        const ny = ux;
        const midX = (sA.x + sB.x) / 2;
        const midY = (sA.y + sB.y) / 2;
        const spacing = 5;
        const tickHalf = 6;
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 1.8;
        ctx.setLineDash([]);
        for (let t = 0; t < ticks; t++) {
          const offset = (t - (ticks - 1) / 2) * spacing;
          const cx = midX + ux * offset;
          const cy = midY + uy * offset;
          ctx.beginPath();
          ctx.moveTo(cx - nx * tickHalf, cy - ny * tickHalf);
          ctx.lineTo(cx + nx * tickHalf, cy + ny * tickHalf);
          ctx.stroke();
        }
      }
    }

    if (opts.showMeasures && el.mode === 'segment' && el.end && localLineProg >= 0.99) {
      const len = Math.hypot(el.end.x - el.origin.x, el.end.y - el.origin.y);
      const mid = { x: (sA.x + sB.x) / 2, y: (sA.y + sB.y) / 2 };
      const txt = len.toFixed(2);
      ctx.font = '600 11px monospace';
      const w = ctx.measureText(txt).width;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
      ctx.beginPath();
      ctx.roundRect(mid.x - w / 2 - 4, mid.y - 9, w + 8, 16, 4);
      ctx.fill();
      ctx.fillStyle = '#38bdf8';
      ctx.fillText(txt, mid.x - w / 2, mid.y + 3);
    }

    if (opts.showLabels && obj.style.showLabel && obj.label) {
      const mid = { x: (sA.x + sB.x) / 2, y: (sA.y + sB.y) / 2 };
      ctx.fillStyle = '#cbd5e1';
      ctx.font = 'italic 600 12px Inter, sans-serif';
      ctx.fillText(obj.label, mid.x + 6, mid.y - 6);
    }
    ctx.restore();
  }

  // 5. Active tool preview
  if (opts.activeToolPreview && opts.activeToolPreview.mouseWorld) {
    const { points, mouseWorld, tool } = opts.activeToolPreview;
    if (points.length >= 1) {
      const s0 = worldToScreen(points[0], view);
      const sm = worldToScreen(mouseWorld, view);
      ctx.save();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.7)';
      ctx.lineWidth = 1.8;
      ctx.setLineDash([5, 5]);
      if (tool === 'circle_cp') {
        const r = Math.hypot(sm.x - s0.x, sm.y - s0.y);
        ctx.beginPath();
        ctx.arc(s0.x, s0.y, r, 0, Math.PI * 2);
        ctx.stroke();
      } else if (tool === 'segment' || tool === 'line' || tool === 'ray' || tool === 'polygon') {
        ctx.beginPath();
        ctx.moveTo(s0.x, s0.y);
        for (let i = 1; i < points.length; i++) {
          const si = worldToScreen(points[i], view);
          ctx.lineTo(si.x, si.y);
        }
        ctx.lineTo(sm.x, sm.y);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  // 6. Points on top (collect dot screen coords & avoid colliding labels with lines, circles, dots, and other labels)
  const visiblePointScreens: Vec2[] = [];
  for (const obj of visibleObjs) {
    if (obj.type !== 'point') continue;
    const ep = evalScene.points.get(obj.id);
    if (ep?.valid) visiblePointScreens.push(worldToScreen(ep.pos, view));
  }
  const placedLabelBoxes: Array<{ x: number; y: number; w: number; h: number }> = [];

  const pickBestLabelPosition = (sp: Vec2, w: number, h: number): { lx: number; ly: number } => {
    const dirsDeg = [-45, -135, 45, 135, -90, 90, 0, 180, -20, -160, 20, 160];
    let bestScore = -Infinity;
    let bestPos = { lx: sp.x + 8, ly: sp.y - 8 };

    for (const deg of dirsDeg) {
      const rad = (deg * Math.PI) / 180;
      const distR = 17;
      const cx = sp.x + Math.cos(rad) * distR;
      const cy = sp.y + Math.sin(rad) * distR;
      const lx = cx - w / 2;
      const ly = cy + h * 0.35;
      const box = { x: lx - 3, y: ly - 12, w: w + 6, h: 16 };

      let minLineClearance = 30;
      for (const [a, b] of drawnSegmentsScreen) {
        const d = distPointToSegment({ x: cx, y: cy }, a, b);
        if (d < minLineClearance) minLineClearance = d;
      }

      let minCircleClearance = 24;
      for (const cir of drawnCirclesScreen) {
        const d = Math.abs(Math.hypot(cx - cir.c.x, cy - cir.c.y) - cir.r);
        if (d < minCircleClearance) minCircleClearance = d;
      }

      let overlapPenalty = 0;
      for (const pt of visiblePointScreens) {
        const dPt = Math.hypot(cx - pt.x, cy - pt.y);
        if (dPt < 13) overlapPenalty += 500;
      }
      for (const other of placedLabelBoxes) {
        const sepX = Math.max(box.x, other.x) < Math.min(box.x + box.w, other.x + other.w);
        const sepY = Math.max(box.y, other.y) < Math.min(box.y + box.h, other.y + other.h);
        if (sepX && sepY) overlapPenalty += 800;
      }

      const outOfBounds = box.x < 4 || box.y < 4 || box.x + box.w > width - 4 || box.y + box.h > height - 4 ? 400 : 0;
      const score = minLineClearance * 1.4 + minCircleClearance - overlapPenalty - outOfBounds;
      if (score > bestScore) {
        bestScore = score;
        bestPos = { lx, ly };
      }
    }
    return bestPos;
  };

  for (const obj of visibleObjs) {
    if (obj.type !== 'point') continue;
    const ep = evalScene.points.get(obj.id);
    if (!ep || !ep.valid) continue;
    const sp = worldToScreen(ep.pos, view);
    if (isAnimatingStep && obj.stepIndex === opts.activeStepIndex) {
      drawTargetPoint = { kind: 'point', p1: sp };
    }
    const hl = isHighlighted(obj);
    const isStepFocus = opts.highlightStep !== null && obj.stepIndex === opts.highlightStep;
    const r = (obj.style.pointRadius ?? 5) + (hl ? 1.5 : 0);

    ctx.save();
    if (isStepFocus) {
      const pulseR = r + 5 + Math.sin(opts.pulsePhase * Math.PI * 2) * 3;
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.75)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, pulseR, 0, Math.PI * 2);
      ctx.stroke();
    } else if (hl) {
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.7)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, r + 4, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.fillStyle = isStepFocus ? '#fbbf24' : obj.style.color;
    ctx.beginPath();
    ctx.arc(sp.x, sp.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    if (opts.showLabels && (obj.style.showLabel ?? true) && obj.label) {
      ctx.font = '700 13px Inter, sans-serif';
      const w = ctx.measureText(obj.label).width;
      const pos = obj.style.labelOffset
        ? { lx: sp.x + obj.style.labelOffset.x, ly: sp.y + obj.style.labelOffset.y }
        : pickBestLabelPosition(sp, w, 13);
      placedLabelBoxes.push({ x: pos.lx - 3, y: pos.ly - 12, w: w + 6, h: 16 });
      ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
      ctx.beginPath();
      ctx.roundRect(pos.lx - 3, pos.ly - 12, w + 6, 16, 4);
      ctx.fill();
      ctx.fillStyle = isStepFocus ? '#fde68a' : '#f8fafc';
      ctx.fillText(obj.label, pos.lx, pos.ly);
    }
    ctx.restore();
  }

  // 6b. Custom length annotations & free text labels
  for (const obj of visibleObjs) {
    if (obj.type !== 'text' || !obj.text.trim()) continue;
    const wp = resolveTextWorldPos2D(obj, evalScene);
    if (!wp) continue;
    const sp = worldToScreen(wp, view);
    const hl = isHighlighted(obj);
    const isStepFocus = opts.highlightStep !== null && obj.stepIndex === opts.highlightStep;
    const fontSize = obj.fontSize ?? 13;

    ctx.save();
    ctx.font = `700 ${fontSize}px Inter, sans-serif`;
    const lines = obj.text.split('\n');
    const maxW = Math.max(...lines.map((l) => ctx.measureText(l).width), 16);
    const lineH = fontSize + 4;
    const boxW = maxW + 14;
    const boxH = lines.length * lineH + 8;
    const bx = sp.x - boxW / 2;
    const by = sp.y - boxH / 2;

    ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
    ctx.strokeStyle = isStepFocus
      ? '#fbbf24'
      : hl
        ? '#38bdf8'
        : obj.attachSegment
          ? 'rgba(251, 191, 36, 0.55)'
          : 'rgba(148, 163, 184, 0.55)';
    ctx.lineWidth = hl || isStepFocus ? 2 : 1.2;
    ctx.beginPath();
    ctx.roundRect(bx, by, boxW, boxH, 6);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = isStepFocus ? '#fde68a' : obj.style.color || '#fef08a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    lines.forEach((line, idx) => {
      const ly = by + 4 + lineH * (idx + 0.5);
      ctx.fillText(line, sp.x, ly);
    });
    ctx.restore();
  }

  // 7. Animated Hand + Ruler / Compass / Set-Square Guide
  if (opts.showHandGuide && isAnimatingStep) {
    if (drawTargetCircle) {
      renderHandGuide(ctx, drawTargetCircle, opts.activeStepToolHint, stepProg);
    } else if (drawTargetLine) {
      renderHandGuide(ctx, drawTargetLine, opts.activeStepToolHint, drawTargetLineProgress);
    } else if (drawTargetPoint) {
      renderHandGuide(ctx, drawTargetPoint, opts.activeStepToolHint, stepProg);
    }
  }

  // Scale helper for unused imports check
  void perp;
  void scale;

  ctx.restore();
}
