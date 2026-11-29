import { ActiveDrawTarget, easeInOutCubic, renderHandGuide } from '../engine2d/handAnimator';
import { ConstructionStep } from '../engine2d/types';
import { add3, cross3, dot3, norm3, scale3, sub3 } from './solver';
import { Camera3D, GeoObject3D, Vec3 } from './types';

export interface ProjectedPoint {
  sx: number;
  sy: number;
  depth: number; // higher = closer to viewer
}

export function project3D(p: Vec3, cam: Camera3D, cx: number, cy: number): ProjectedPoint {
  // Rotate around Z by yaw, then tilt by pitch
  const cosY = Math.cos(cam.yaw);
  const sinY = Math.sin(cam.yaw);
  const cosP = Math.cos(cam.pitch);
  const sinP = Math.sin(cam.pitch);

  // Camera view space:
  // right = (-sinY, cosY, 0)
  // depth (towards camera) = (cosY*cosP, sinY*cosP, sinP)
  // up = (-cosY*sinP, -sinY*sinP, cosP)
  const rx = -sinY * p.x + cosY * p.y;
  const ry = -cosY * sinP * p.x - sinY * sinP * p.y + cosP * p.z;
  const depth = cosY * cosP * p.x + sinY * cosP * p.y + sinP * p.z;

  // Mild perspective factor for natural depth
  const distCam = 24;
  const persp = distCam / Math.max(4, distCam - depth * 0.45);

  return {
    sx: cx + cam.panX + rx * cam.zoom * persp,
    sy: cy + cam.panY - ry * cam.zoom * persp,
    depth,
  };
}

function pointInPolygon2D(px: number, py: number, poly: { sx: number; sy: number }[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].sx;
    const yi = poly[i].sy;
    const xj = poly[j].sx;
    const yj = poly[j].sy;
    const intersect = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export interface Render3DOptions {
  showGrid: boolean;
  showAxes: boolean;
  showLabels: boolean;
  maxVisibleStep: number;
  highlightStep: number | null;
  activeStepIndex?: number | null;
  activeStepProgress?: number;
  activeStepToolHint?: ConstructionStep['toolHint'];
  showHandGuide?: boolean;
  pulsePhase: number;
}

export function renderScene3D(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  objects: GeoObject3D[],
  pointsMap: Map<string, Vec3>,
  cam: Camera3D,
  opts: Render3DOptions
) {
  ctx.save();
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = '#090f1e';
  ctx.fillRect(0, 0, width, height);

  const cx = width / 2;
  const cy = height / 2;
  const proj = (p: Vec3) => project3D(p, cam, cx, cy);

  // Reference XY floor grid
  if (opts.showGrid) {
    ctx.lineWidth = 1;
    for (let i = -5; i <= 5; i++) {
      ctx.strokeStyle = i === 0 ? 'rgba(148, 163, 184, 0.22)' : 'rgba(148, 163, 184, 0.08)';
      const a1 = proj({ x: i, y: -5, z: 0 });
      const b1 = proj({ x: i, y: 5, z: 0 });
      ctx.beginPath();
      ctx.moveTo(a1.sx, a1.sy);
      ctx.lineTo(b1.sx, b1.sy);
      ctx.stroke();

      const a2 = proj({ x: -5, y: i, z: 0 });
      const b2 = proj({ x: 5, y: i, z: 0 });
      ctx.beginPath();
      ctx.moveTo(a2.sx, a2.sy);
      ctx.lineTo(b2.sx, b2.sy);
      ctx.stroke();
    }
  }

  // 3D Axes (X red, Y green, Z blue)
  if (opts.showAxes) {
    const o = proj({ x: 0, y: 0, z: 0 });
    const axes: { vec: Vec3; color: string; name: string }[] = [
      { vec: { x: 4.5, y: 0, z: 0 }, color: '#f87171', name: 'x' },
      { vec: { x: 0, y: 4.5, z: 0 }, color: '#4ade80', name: 'y' },
      { vec: { x: 0, y: 0, z: 4.5 }, color: '#60a5fa', name: 'z' },
    ];
    ctx.font = '600 12px Inter, sans-serif';
    for (const ax of axes) {
      const tip = proj(ax.vec);
      ctx.strokeStyle = ax.color;
      ctx.globalAlpha = 0.65;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(o.sx, o.sy);
      ctx.lineTo(tip.sx, tip.sy);
      ctx.stroke();
      ctx.fillStyle = ax.color;
      ctx.fillText(ax.name, tip.sx + 5, tip.sy + 4);
    }
    ctx.globalAlpha = 1;
  }

  const visibleObjs = objects.filter((o) => o.visible && o.stepIndex <= opts.maxVisibleStep);
  const stepProg = opts.activeStepProgress ?? 1;
  const isAnimatingStep = opts.activeStepIndex !== null && opts.activeStepIndex !== undefined && stepProg < 1;

  const activeStepSegIds = isAnimatingStep
    ? visibleObjs.filter((o) => o.type === 'segment3d' && o.stepIndex === opts.activeStepIndex).map((o) => o.id)
    : [];
  const activeSegIndexMap = new Map<string, number>();
  activeStepSegIds.forEach((id, idx) => activeSegIndexMap.set(id, idx));

  let drawTargetSeg3d: ActiveDrawTarget | null = null;
  let drawTargetSeg3dProgress = stepProg;
  let drawTargetPt3d: ActiveDrawTarget | null = null;

  // Collect faces for occlusion & depth sorting
  const faces = visibleObjs.filter((o): o is Extract<GeoObject3D, { type: 'face3d' }> => o.type === 'face3d');

  // Compute centroid of solid to orient normals outward if needed
  let solidCentroid: Vec3 = { x: 0, y: 0, z: 0 };
  let ptCount = 0;
  for (const [, p] of pointsMap) {
    solidCentroid = add3(solidCentroid, p);
    ptCount++;
  }
  if (ptCount > 0) solidCentroid = scale3(solidCentroid, 1 / ptCount);

  const viewDir: Vec3 = {
    x: Math.cos(cam.yaw) * Math.cos(cam.pitch),
    y: Math.sin(cam.yaw) * Math.cos(cam.pitch),
    z: Math.sin(cam.pitch),
  };

  interface PreparedFace {
    obj: Extract<GeoObject3D, { type: 'face3d' }>;
    pts3: Vec3[];
    pts2: ProjectedPoint[];
    avgDepth: number;
    frontFacing: boolean;
  }

  const preparedFaces: PreparedFace[] = [];
  for (const f of faces) {
    const pts3: Vec3[] = [];
    for (const pid of f.pointIds) {
      const v = pointsMap.get(pid);
      if (v) pts3.push(v);
    }
    if (pts3.length < 3) continue;
    const pts2 = pts3.map(proj);
    const avgDepth = pts2.reduce((s, p) => s + p.depth, 0) / pts2.length;

    let normal = cross3(sub3(pts3[1], pts3[0]), sub3(pts3[2], pts3[0]));
    const faceCenter = scale3(
      pts3.reduce((acc, v) => add3(acc, v), { x: 0, y: 0, z: 0 }),
      1 / pts3.length
    );
    if (!f.isCrossSection && dot3(normal, sub3(faceCenter, solidCentroid)) < 0) {
      normal = scale3(normal, -1);
    }
    const frontFacing = dot3(normal, viewDir) > 0;
    preparedFaces.push({ obj: f, pts3, pts2, avgDepth, frontFacing });
  }

  preparedFaces.sort((a, b) => a.avgDepth - b.avgDepth);

  // Draw faces back-to-front
  for (const pf of preparedFaces) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(pf.pts2[0].sx, pf.pts2[0].sy);
    for (let i = 1; i < pf.pts2.length; i++) ctx.lineTo(pf.pts2[i].sx, pf.pts2[i].sy);
    ctx.closePath();
    ctx.fillStyle = pf.obj.style.color;
    ctx.globalAlpha = pf.obj.isCrossSection
      ? pf.obj.style.fillAlpha ?? 0.28
      : pf.frontFacing
        ? pf.obj.style.fillAlpha ?? 0.1
        : (pf.obj.style.fillAlpha ?? 0.1) * 0.45;
    ctx.fill();
    if (pf.obj.isCrossSection) {
      ctx.globalAlpha = 0.85;
      ctx.strokeStyle = pf.obj.style.color;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.restore();
  }

  // Draw spheres, cones, cylinders
  for (const obj of visibleObjs) {
    if (obj.type === 'sphere3d') {
      const c = pointsMap.get(obj.centerId);
      if (!c) continue;
      const pc = proj(c);
      const edge = proj({ x: c.x - Math.sin(cam.yaw) * obj.radius, y: c.y + Math.cos(cam.yaw) * obj.radius, z: c.z });
      const rPx = Math.hypot(edge.sx - pc.sx, edge.sy - pc.sy);
      ctx.save();
      ctx.strokeStyle = opts.highlightStep === obj.stepIndex ? '#fbbf24' : obj.style.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(pc.sx, pc.sy, rPx, 0, Math.PI * 2);
      ctx.stroke();
      // Equator ellipse
      const eqPts: ProjectedPoint[] = [];
      for (let i = 0; i <= 48; i++) {
        const th = (i / 48) * Math.PI * 2;
        eqPts.push(proj({ x: c.x + obj.radius * Math.cos(th), y: c.y + obj.radius * Math.sin(th), z: c.z }));
      }
      ctx.setLineDash([5, 4]);
      ctx.globalAlpha = 0.65;
      ctx.beginPath();
      eqPts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.sx, p.sy) : ctx.lineTo(p.sx, p.sy)));
      ctx.stroke();
      ctx.restore();
    } else if (obj.type === 'cone_cylinder3d') {
      const b = pointsMap.get(obj.bottomCenterId);
      const t = pointsMap.get(obj.topCenterId);
      if (!b || !t) continue;
      const axis = norm3(sub3(t, b));
      if (!axis) continue;
      // Pick two orthogonal basis vectors perpendicular to axis
      const ref: Vec3 = Math.abs(axis.z) < 0.9 ? { x: 0, y: 0, z: 1 } : { x: 1, y: 0, z: 0 };
      const u = norm3(cross3(axis, ref))!;
      const v = norm3(cross3(axis, u))!;

      const drawCircle3D = (center: Vec3, dashedBack: boolean) => {
        const N = 64;
        for (let i = 0; i < N; i++) {
          const a1 = (i / N) * Math.PI * 2;
          const a2 = ((i + 1) / N) * Math.PI * 2;
          const p1 = add3(center, add3(scale3(u, obj.radius * Math.cos(a1)), scale3(v, obj.radius * Math.sin(a1))));
          const p2 = add3(center, add3(scale3(u, obj.radius * Math.cos(a2)), scale3(v, obj.radius * Math.sin(a2))));
          const mid = scale3(add3(p1, p2), 0.5);
          const isBack = dot3(sub3(mid, center), viewDir) < 0;
          const s1 = proj(p1);
          const s2 = proj(p2);
          ctx.save();
          ctx.strokeStyle = opts.highlightStep === obj.stepIndex ? '#fbbf24' : obj.style.color;
          ctx.lineWidth = 2;
          if (dashedBack && isBack) ctx.setLineDash([6, 5]);
          ctx.beginPath();
          ctx.moveTo(s1.sx, s1.sy);
          ctx.lineTo(s2.sx, s2.sy);
          ctx.stroke();
          ctx.restore();
        }
      };

      drawCircle3D(b, true);
      if (obj.variant === 'cylinder') {
        drawCircle3D(t, false);
      }

      // Silhouette generators: find points on base circle perpendicular to viewDir
      const sideDir = norm3(cross3(axis, viewDir));
      if (sideDir) {
        for (const sign of [-1, 1]) {
          const bEdge = add3(b, scale3(sideDir, sign * obj.radius));
          const tEdge = obj.variant === 'cone' ? t : add3(t, scale3(sideDir, sign * obj.radius));
          const sb = proj(bEdge);
          const st = proj(tEdge);
          ctx.save();
          ctx.strokeStyle = opts.highlightStep === obj.stepIndex ? '#fbbf24' : obj.style.color;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(sb.sx, sb.sy);
          ctx.lineTo(st.sx, st.sy);
          ctx.stroke();
          ctx.restore();
        }
      }
    }
  }

  // Segment occlusion test: check if edge is hidden behind any front-facing face
  const isSegmentHidden = (p1Id: string, p2Id: string, a: Vec3, b: Vec3): boolean => {
    const mid3 = scale3(add3(a, b), 0.5);
    const mid2 = proj(mid3);

    // Check if edge belongs to a front-facing solid face
    let belongsToAnyFace = false;
    let belongsToFrontFace = false;
    for (const pf of preparedFaces) {
      if (pf.obj.isCrossSection) continue;
      const ids = pf.obj.pointIds;
      let adjacent = false;
      for (let i = 0; i < ids.length; i++) {
        const u = ids[i];
        const v = ids[(i + 1) % ids.length];
        if ((u === p1Id && v === p2Id) || (u === p2Id && v === p1Id)) {
          adjacent = true;
          break;
        }
      }
      if (adjacent) {
        belongsToAnyFace = true;
        if (pf.frontFacing) belongsToFrontFace = true;
      }
    }
    if (belongsToAnyFace && !belongsToFrontFace) return true;
    if (belongsToFrontFace) return false;

    // For interior / auxiliary segments, test if midpoint projects inside a closer front-facing face
    for (const pf of preparedFaces) {
      if (pf.obj.isCrossSection || !pf.frontFacing) continue;
      if (pf.obj.pointIds.includes(p1Id) && pf.obj.pointIds.includes(p2Id)) continue;
      if (pointInPolygon2D(mid2.sx, mid2.sy, pf.pts2)) {
        // Compute plane depth at mid2 approx via avgDepth or plane equation
        const normal = cross3(sub3(pf.pts3[1], pf.pts3[0]), sub3(pf.pts3[2], pf.pts3[0]));
        const denom = dot3(normal, viewDir);
        if (Math.abs(denom) > 1e-6) {
          const t = dot3(normal, sub3(pf.pts3[0], mid3)) / denom;
          if (t > 0.05) return true;
        }
      }
    }
    return false;
  };

  // Draw segments
  for (const obj of visibleObjs) {
    if (obj.type !== 'segment3d') continue;
    const a = pointsMap.get(obj.p1);
    const b = pointsMap.get(obj.p2);
    if (!a || !b) continue;

    const sa = proj(a);
    const sb = proj(b);
    const dashed =
      obj.style.dashed === 'always'
        ? true
        : obj.style.dashed === 'never'
          ? false
          : isSegmentHidden(obj.p1, obj.p2, a, b);

    ctx.save();
    const isStepFocus = opts.highlightStep !== null && obj.stepIndex === opts.highlightStep;
    const isActiveStep = isAnimatingStep && obj.stepIndex === opts.activeStepIndex;

    let localSegProg = 1;
    if (isActiveStep && activeStepSegIds.length > 0) {
      const idx = activeSegIndexMap.get(obj.id) ?? 0;
      const n = activeStepSegIds.length;
      const rawLocal = stepProg * n - idx;
      if (rawLocal <= 0) {
        ctx.restore();
        continue;
      }
      localSegProg = Math.min(1, rawLocal);
      if (localSegProg < 1 || (!drawTargetSeg3d && idx === n - 1)) {
        drawTargetSeg3d = {
          kind: 'segment',
          p1: { x: sa.sx, y: sa.sy },
          p2: { x: sb.sx, y: sb.sy },
        };
        drawTargetSeg3dProgress = localSegProg;
      }
    }

    const easedSeg = easeInOutCubic(localSegProg);
    const endX = isActiveStep ? sa.sx + (sb.sx - sa.sx) * easedSeg : sb.sx;
    const endY = isActiveStep ? sa.sy + (sb.sy - sa.sy) * easedSeg : sb.sy;

    ctx.strokeStyle = isStepFocus ? '#fbbf24' : obj.style.color;
    ctx.lineWidth = (obj.style.strokeWidth ?? 2.1) + (isStepFocus ? 1 : 0);
    if (dashed) {
      ctx.setLineDash([7, 5]);
      ctx.globalAlpha = 0.78;
    }
    ctx.beginPath();
    ctx.moveTo(sa.sx, sa.sy);
    ctx.lineTo(endX, endY);
    ctx.stroke();
    ctx.restore();
  }

  // Draw 3D right angles
  for (const obj of visibleObjs) {
    if (obj.type !== 'right_angle3d') continue;
    const a = pointsMap.get(obj.p1);
    const v = pointsMap.get(obj.vertex);
    const c = pointsMap.get(obj.p3);
    if (!a || !v || !c) continue;
    const u1 = norm3(sub3(a, v));
    const u2 = norm3(sub3(c, v));
    if (!u1 || !u2) continue;
    const size = 0.35;
    const p1 = proj(add3(v, scale3(u1, size)));
    const p2 = proj(add3(v, add3(scale3(u1, size), scale3(u2, size))));
    const p3 = proj(add3(v, scale3(u2, size)));
    ctx.save();
    ctx.strokeStyle = obj.style.color || '#f59e0b';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(p1.sx, p1.sy);
    ctx.lineTo(p2.sx, p2.sy);
    ctx.lineTo(p3.sx, p3.sy);
    ctx.stroke();
    ctx.restore();
  }

  // Draw points sorted back-to-front
  const ptsList = visibleObjs
    .filter((o): o is Extract<GeoObject3D, { type: 'point3d' }> => o.type === 'point3d')
    .map((o) => {
      const w = pointsMap.get(o.id);
      return w ? { obj: o, p: proj(w) } : null;
    })
    .filter((x): x is { obj: Extract<GeoObject3D, { type: 'point3d' }>; p: ProjectedPoint } => x !== null)
    .sort((a, b) => a.p.depth - b.p.depth);

  for (const { obj, p } of ptsList) {
    if (isAnimatingStep && obj.stepIndex === opts.activeStepIndex) {
      drawTargetPt3d = { kind: 'point', p1: { x: p.sx, y: p.sy } };
    }
    const isStepFocus = opts.highlightStep !== null && obj.stepIndex === opts.highlightStep;
    const r = isStepFocus ? 6 : 4.5;

    ctx.save();
    if (isStepFocus) {
      const pulseR = r + 5 + Math.sin(opts.pulsePhase * Math.PI * 2) * 3;
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.8)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.sx, p.sy, pulseR, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = isStepFocus ? '#fbbf24' : obj.style.color;
    ctx.beginPath();
    ctx.arc(p.sx, p.sy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#090f1e';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    if (opts.showLabels && (obj.style.showLabel ?? true) && obj.label) {
      ctx.font = '700 13px Inter, sans-serif';
      const lx = p.sx + 8;
      const ly = p.sy - 8;
      const w = ctx.measureText(obj.label).width;
      ctx.fillStyle = 'rgba(9, 15, 30, 0.84)';
      ctx.beginPath();
      ctx.roundRect(lx - 3, ly - 12, w + 6, 16, 4);
      ctx.fill();
      ctx.fillStyle = isStepFocus ? '#fde68a' : '#f8fafc';
      ctx.fillText(obj.label, lx, ly);
    }
    ctx.restore();
  }

  if (opts.showHandGuide && isAnimatingStep) {
    if (drawTargetSeg3d) {
      renderHandGuide(ctx, drawTargetSeg3d, opts.activeStepToolHint, drawTargetSeg3dProgress);
    } else if (drawTargetPt3d) {
      renderHandGuide(ctx, drawTargetPt3d, opts.activeStepToolHint, stepProg);
    }
  }

  ctx.restore();
}
