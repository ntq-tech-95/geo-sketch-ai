import {
  add,
  circumcenterOf,
  dist,
  distPointToLine,
  distPointToSegment,
  dot,
  EPS,
  incenterOf,
  intersectCircles,
  intersectLineCircle,
  intersectLines,
  normalize,
  orthocenterOf,
  perp,
  projectPointOnLine,
  rotateAround,
  scale,
  sub,
} from './math';
import {
  EvaluatedCircle,
  EvaluatedLine,
  EvaluatedPoint,
  GeoObject2D,
  Scene2DEvaluation,
  Vec2,
  ViewTransform2D,
} from './types';

export function worldToScreen(w: Vec2, view: ViewTransform2D): Vec2 {
  return {
    x: view.panX + w.x * view.zoom,
    y: view.panY - w.y * view.zoom,
  };
}

export function screenToWorld(s: Vec2, view: ViewTransform2D): Vec2 {
  return {
    x: (s.x - view.panX) / view.zoom,
    y: (view.panY - s.y) / view.zoom,
  };
}

function getDependencies(obj: GeoObject2D): string[] {
  if (obj.type === 'point') {
    const d = obj.def;
    switch (d.kind) {
      case 'free':
        return [];
      case 'on_line':
        return [d.lineId];
      case 'on_circle':
        return [d.circleId];
      case 'midpoint':
      case 'ratio':
        return [d.p1, d.p2];
      case 'projection':
      case 'reflection_line':
        return [d.pointId, d.lineId];
      case 'intersection':
        return d.excludePointId ? [d.obj1, d.obj2, d.excludePointId] : [d.obj1, d.obj2];
      case 'circumcenter':
      case 'incenter':
      case 'orthocenter':
      case 'centroid':
        return [d.p1, d.p2, d.p3];
      case 'reflection_point':
      case 'rotate':
        return [d.pointId, d.centerId];
    }
  }
  if (obj.type === 'line') {
    const d = obj.def;
    switch (d.kind) {
      case 'segment':
      case 'line':
      case 'ray':
      case 'perpendicular_bisector':
        return [d.p1, d.p2];
      case 'perpendicular':
      case 'parallel':
        return [d.pointId, d.lineId];
      case 'angle_bisector':
        return [d.p1, d.vertex, d.p3];
      case 'tangent_at':
      case 'tangent_from':
        return [d.pointId, d.circleId];
    }
  }
  if (obj.type === 'circle') {
    const d = obj.def;
    switch (d.kind) {
      case 'center_point':
        return [d.centerId, d.throughId];
      case 'center_radius':
        return [d.centerId];
      case 'circumcircle':
      case 'incircle':
        return [d.p1, d.p2, d.p3];
      case 'diameter':
        return [d.p1, d.p2];
    }
  }
  if (obj.type === 'polygon') {
    return obj.pointIds;
  }
  if (obj.type === 'locus') {
    return [obj.targetPointId, obj.driverPointId];
  }
  if (obj.type === 'text') {
    return obj.attachSegment ? [obj.attachSegment.p1, obj.attachSegment.p2] : [];
  }
  return [obj.p1, obj.vertex, obj.p3];
}

export function topologicalOrder(objects: GeoObject2D[]): GeoObject2D[] {
  const byId = new Map(objects.map((o) => [o.id, o]));
  const visited = new Set<string>();
  const visiting = new Set<string>();
  const ordered: GeoObject2D[] = [];

  const visit = (id: string) => {
    if (visited.has(id) || visiting.has(id)) return;
    const obj = byId.get(id);
    if (!obj) return;
    visiting.add(id);
    for (const dep of getDependencies(obj)) {
      visit(dep);
    }
    visiting.delete(id);
    visited.add(id);
    ordered.push(obj);
  };

  for (const obj of objects) {
    visit(obj.id);
  }
  return ordered;
}

export function evaluateScene2D(objects: GeoObject2D[], skipLoci = false): Scene2DEvaluation {
  const points = new Map<string, EvaluatedPoint>();
  const lines = new Map<string, EvaluatedLine>();
  const circles = new Map<string, EvaluatedCircle>();
  const loci = new Map<string, Vec2[]>();

  const ordered = topologicalOrder(objects);

  const getP = (id: string): Vec2 | null => {
    const p = points.get(id);
    return p && p.valid ? p.pos : null;
  };
  const getL = (id: string): EvaluatedLine | null => {
    const l = lines.get(id);
    return l && l.valid ? l : null;
  };
  const getC = (id: string): EvaluatedCircle | null => {
    const c = circles.get(id);
    return c && c.valid ? c : null;
  };

  for (const obj of ordered) {
    if (obj.type === 'point') {
      const d = obj.def;
      let pos: Vec2 = { x: 0, y: 0 };
      let valid = false;

      if (d.kind === 'free') {
        pos = { x: d.x, y: d.y };
        valid = true;
      } else if (d.kind === 'on_line') {
        const l = getL(d.lineId);
        if (l) {
          if (l.mode === 'segment' && l.end) {
            const clamped = Math.max(0, Math.min(1, d.t));
            pos = add(l.origin, scale(sub(l.end, l.origin), clamped));
          } else {
            const clamped = l.mode === 'ray' ? Math.max(0, d.t) : d.t;
            pos = add(l.origin, scale(l.dir, clamped));
          }
          valid = true;
        }
      } else if (d.kind === 'on_circle') {
        const c = getC(d.circleId);
        if (c) {
          pos = {
            x: c.center.x + c.radius * Math.cos(d.angle),
            y: c.center.y + c.radius * Math.sin(d.angle),
          };
          valid = true;
        }
      } else if (d.kind === 'midpoint') {
        const a = getP(d.p1);
        const b = getP(d.p2);
        if (a && b) {
          pos = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
          valid = true;
        }
      } else if (d.kind === 'ratio') {
        const a = getP(d.p1);
        const b = getP(d.p2);
        if (a && b) {
          pos = { x: a.x + d.t * (b.x - a.x), y: a.y + d.t * (b.y - a.y) };
          valid = true;
        }
      } else if (d.kind === 'projection') {
        const p = getP(d.pointId);
        const l = getL(d.lineId);
        if (p && l) {
          pos = projectPointOnLine(p, l.origin, l.dir).point;
          valid = true;
        }
      } else if (d.kind === 'circumcenter') {
        const a = getP(d.p1);
        const b = getP(d.p2);
        const c = getP(d.p3);
        if (a && b && c) {
          const cc = circumcenterOf(a, b, c);
          if (cc) {
            pos = cc.center;
            valid = true;
          }
        }
      } else if (d.kind === 'incenter') {
        const a = getP(d.p1);
        const b = getP(d.p2);
        const c = getP(d.p3);
        if (a && b && c) {
          const ic = incenterOf(a, b, c);
          if (ic) {
            pos = ic.center;
            valid = true;
          }
        }
      } else if (d.kind === 'orthocenter') {
        const a = getP(d.p1);
        const b = getP(d.p2);
        const c = getP(d.p3);
        if (a && b && c) {
          const oc = orthocenterOf(a, b, c);
          if (oc) {
            pos = oc;
            valid = true;
          }
        }
      } else if (d.kind === 'centroid') {
        const a = getP(d.p1);
        const b = getP(d.p2);
        const c = getP(d.p3);
        if (a && b && c) {
          pos = { x: (a.x + b.x + c.x) / 3, y: (a.y + b.y + c.y) / 3 };
          valid = true;
        }
      } else if (d.kind === 'reflection_point') {
        const p = getP(d.pointId);
        const c = getP(d.centerId);
        if (p && c) {
          pos = { x: 2 * c.x - p.x, y: 2 * c.y - p.y };
          valid = true;
        }
      } else if (d.kind === 'reflection_line') {
        const p = getP(d.pointId);
        const l = getL(d.lineId);
        if (p && l) {
          const proj = projectPointOnLine(p, l.origin, l.dir).point;
          pos = { x: 2 * proj.x - p.x, y: 2 * proj.y - p.y };
          valid = true;
        }
      } else if (d.kind === 'rotate') {
        const p = getP(d.pointId);
        const c = getP(d.centerId);
        if (p && c) {
          pos = rotateAround(p, c, d.angleDeg);
          valid = true;
        }
      } else if (d.kind === 'intersection') {
        const l1 = getL(d.obj1);
        const l2 = getL(d.obj2);
        const c1 = getC(d.obj1);
        const c2 = getC(d.obj2);
        const excl = d.excludePointId ? getP(d.excludePointId) : null;

        let candidates: Vec2[] = [];
        if (l1 && l2) {
          const res = intersectLines(l1.origin, l1.dir, l2.origin, l2.dir);
          if (res) {
            const ok1 =
              l1.mode === 'line' ||
              (l1.mode === 'ray' && res.t1 >= -EPS) ||
              (l1.mode === 'segment' && l1.end && res.t1 >= -EPS && res.t1 <= dist(l1.origin, l1.end) + EPS);
            const ok2 =
              l2.mode === 'line' ||
              (l2.mode === 'ray' && res.t2 >= -EPS) ||
              (l2.mode === 'segment' && l2.end && res.t2 >= -EPS && res.t2 <= dist(l2.origin, l2.end) + EPS);
            if (ok1 && ok2) candidates = [res.point];
          }
        } else if (l1 && c2) {
          const hits = intersectLineCircle(l1.origin, l1.dir, c2.center, c2.radius);
          candidates = hits
            .filter((h) => {
              if (l1.mode === 'line') return true;
              if (l1.mode === 'ray') return h.t >= -EPS;
              return l1.end ? h.t >= -EPS && h.t <= dist(l1.origin, l1.end) + EPS : true;
            })
            .map((h) => h.point);
        } else if (c1 && l2) {
          const hits = intersectLineCircle(l2.origin, l2.dir, c1.center, c1.radius);
          candidates = hits
            .filter((h) => {
              if (l2.mode === 'line') return true;
              if (l2.mode === 'ray') return h.t >= -EPS;
              return l2.end ? h.t >= -EPS && h.t <= dist(l2.origin, l2.end) + EPS : true;
            })
            .map((h) => h.point);
        } else if (c1 && c2) {
          candidates = intersectCircles(c1.center, c1.radius, c2.center, c2.radius);
        }

        if (candidates.length > 0) {
          if (excl && candidates.length > 1) {
            candidates.sort((u, v) => dist(v, excl) - dist(u, excl));
            pos = candidates[0];
            valid = true;
          } else {
            const chosen = candidates[d.branch] ?? candidates[0];
            if (!excl || dist(chosen, excl) > 1e-4) {
              pos = chosen;
              valid = true;
            }
          }
        }
      }

      points.set(obj.id, { pos, valid });
    } else if (obj.type === 'line') {
      const d = obj.def;
      let res: EvaluatedLine = { origin: { x: 0, y: 0 }, dir: { x: 1, y: 0 }, mode: 'line', valid: false };

      if (d.kind === 'segment' || d.kind === 'line' || d.kind === 'ray') {
        const a = getP(d.p1);
        const b = getP(d.p2);
        if (a && b) {
          const dir = normalize(sub(b, a));
          if (dir) {
            res = {
              origin: a,
              dir,
              end: d.kind === 'segment' ? b : undefined,
              mode: d.kind,
              valid: true,
            };
          }
        }
      } else if (d.kind === 'perpendicular') {
        const p = getP(d.pointId);
        const l = getL(d.lineId);
        if (p && l) {
          res = { origin: p, dir: perp(l.dir), mode: 'line', valid: true };
        }
      } else if (d.kind === 'parallel') {
        const p = getP(d.pointId);
        const l = getL(d.lineId);
        if (p && l) {
          res = { origin: p, dir: l.dir, mode: 'line', valid: true };
        }
      } else if (d.kind === 'perpendicular_bisector') {
        const a = getP(d.p1);
        const b = getP(d.p2);
        if (a && b) {
          const dir = normalize(sub(b, a));
          if (dir) {
            res = {
              origin: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
              dir: perp(dir),
              mode: 'line',
              valid: true,
            };
          }
        }
      } else if (d.kind === 'angle_bisector') {
        const a = getP(d.p1);
        const v = getP(d.vertex);
        const c = getP(d.p3);
        if (a && v && c) {
          const u1 = normalize(sub(a, v));
          const u2 = normalize(sub(c, v));
          if (u1 && u2) {
            const sumDir = normalize(add(u1, u2));
            res = {
              origin: v,
              dir: sumDir ?? perp(u1),
              mode: 'ray',
              valid: true,
            };
          }
        }
      } else if (d.kind === 'tangent_at') {
        const p = getP(d.pointId);
        const c = getC(d.circleId);
        if (p && c) {
          const rad = normalize(sub(p, c.center));
          if (rad) {
            res = { origin: p, dir: perp(rad), mode: 'line', valid: true };
          }
        }
      } else if (d.kind === 'tangent_from') {
        const p = getP(d.pointId);
        const c = getC(d.circleId);
        if (p && c) {
          const dPC = dist(p, c.center);
          if (dPC > c.radius - EPS) {
            const mid = { x: (p.x + c.center.x) / 2, y: (p.y + c.center.y) / 2 };
            const hits = intersectCircles(c.center, c.radius, mid, dPC / 2);
            const tp = hits[d.branch] ?? hits[0];
            if (tp) {
              const dir = normalize(sub(tp, p));
              if (dir) {
                res = { origin: p, dir, mode: 'line', valid: true };
              }
            }
          }
        }
      }

      lines.set(obj.id, res);
    } else if (obj.type === 'circle') {
      const d = obj.def;
      let res: EvaluatedCircle = { center: { x: 0, y: 0 }, radius: 1, valid: false };

      if (d.kind === 'center_point') {
        const c = getP(d.centerId);
        const t = getP(d.throughId);
        if (c && t) {
          const r = dist(c, t);
          if (r > EPS) res = { center: c, radius: r, valid: true };
        }
      } else if (d.kind === 'center_radius') {
        const c = getP(d.centerId);
        if (c && d.radius > EPS) {
          res = { center: c, radius: d.radius, valid: true };
        }
      } else if (d.kind === 'circumcircle') {
        const a = getP(d.p1);
        const b = getP(d.p2);
        const c = getP(d.p3);
        if (a && b && c) {
          const cc = circumcenterOf(a, b, c);
          if (cc) res = { center: cc.center, radius: cc.radius, valid: true };
        }
      } else if (d.kind === 'incircle') {
        const a = getP(d.p1);
        const b = getP(d.p2);
        const c = getP(d.p3);
        if (a && b && c) {
          const ic = incenterOf(a, b, c);
          if (ic) res = { center: ic.center, radius: ic.radius, valid: true };
        }
      } else if (d.kind === 'diameter') {
        const a = getP(d.p1);
        const b = getP(d.p2);
        if (a && b) {
          const r = dist(a, b) / 2;
          if (r > EPS) {
            res = {
              center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
              radius: r,
              valid: true,
            };
          }
        }
      }

      circles.set(obj.id, res);
    }
  }

  if (!skipLoci) {
    const baseObjs = objects.filter((o) => o.type !== 'locus');
    for (const obj of ordered) {
      if (obj.type !== 'locus') continue;
      const driver = baseObjs.find((o) => o.id === obj.driverPointId);
      if (!driver || driver.type !== 'point') continue;
      const samples: Vec2[] = [];
      const N = 72;
      if (driver.def.kind === 'on_circle') {
        const origDef = driver.def;
        for (let i = 0; i <= N; i++) {
          const ang = (i / N) * Math.PI * 2;
          const mutated: GeoObject2D[] = baseObjs.map((o) =>
            o.id === driver.id && o.type === 'point' ? { ...o, def: { ...origDef, angle: ang } } : o
          );
          const ev = evaluateScene2D(mutated, true).points.get(obj.targetPointId);
          if (ev?.valid) samples.push(ev.pos);
        }
      } else if (driver.def.kind === 'on_line') {
        const origDef = driver.def;
        const parentLine = lines.get(origDef.lineId);
        const tStart = parentLine?.mode === 'segment' ? 0 : parentLine?.mode === 'ray' ? 0 : -6;
        const tEnd = parentLine?.mode === 'segment' ? 1 : 6;
        for (let i = 0; i <= N; i++) {
          const t = tStart + ((tEnd - tStart) * i) / N;
          const mutated: GeoObject2D[] = baseObjs.map((o) =>
            o.id === driver.id && o.type === 'point' ? { ...o, def: { ...origDef, t } } : o
          );
          const ev = evaluateScene2D(mutated, true).points.get(obj.targetPointId);
          if (ev?.valid) samples.push(ev.pos);
        }
      }
      loci.set(obj.id, samples);
    }
  }

  return { points, lines, circles, loci };
}

export function resolveTextWorldPos2D(
  obj: Extract<GeoObject2D, { type: 'text' }>,
  evalScene: Scene2DEvaluation
): Vec2 | null {
  if (obj.attachSegment) {
    const a = evalScene.points.get(obj.attachSegment.p1);
    const b = evalScene.points.get(obj.attachSegment.p2);
    if (!a?.valid || !b?.valid) return obj.pos ?? null;
    const mid = { x: (a.pos.x + b.pos.x) / 2, y: (a.pos.y + b.pos.y) / 2 };
    const dir = normalize(sub(b.pos, a.pos));
    if (!dir) return mid;
    let n = perp(dir);

    // Push outward away from centroid of all evaluated points so length labels don't sit inside the shape
    let cx = 0;
    let cy = 0;
    let cnt = 0;
    for (const ep of evalScene.points.values()) {
      if (ep.valid) {
        cx += ep.pos.x;
        cy += ep.pos.y;
        cnt++;
      }
    }
    if (cnt >= 3) {
      const centroid = { x: cx / cnt, y: cy / cnt };
      const outVec = sub(mid, centroid);
      if (dot(outVec, n) < 0) {
        n = { x: -n.x, y: -n.y };
      }
    }
    const offset = obj.attachSegment.offset ?? 0.42;
    return { x: mid.x + n.x * offset, y: mid.y + n.y * offset };
  }
  return obj.pos ?? null;
}

export function hitTest2D(
  screenPos: Vec2,
  objects: GeoObject2D[],
  evalScene: Scene2DEvaluation,
  view: ViewTransform2D,
  maxVisibleStep: number
): GeoObject2D | null {
  const worldPos = screenToWorld(screenPos, view);
  const tolWorld = 12 / view.zoom;

  // 1. Points first
  let bestPoint: { obj: GeoObject2D; d: number } | null = null;
  for (const obj of objects) {
    if (obj.type !== 'point' || !obj.visible || obj.stepIndex > maxVisibleStep) continue;
    const ep = evalScene.points.get(obj.id);
    if (!ep || !ep.valid) continue;
    const d = dist(worldPos, ep.pos);
    if (d <= tolWorld && (!bestPoint || d < bestPoint.d)) {
      bestPoint = { obj, d };
    }
  }
  if (bestPoint) return bestPoint.obj;

  // 2. Lines / Segments / Circles
  let bestCurve: { obj: GeoObject2D; d: number } | null = null;
  for (const obj of objects) {
    if (!obj.visible || obj.stepIndex > maxVisibleStep) continue;
    if (obj.type === 'text') {
      const tp = resolveTextWorldPos2D(obj, evalScene);
      if (!tp) continue;
      const d = dist(worldPos, tp);
      const textTol = Math.max(tolWorld * 1.8, 0.55);
      if (d <= textTol && (!bestCurve || d < bestCurve.d)) {
        bestCurve = { obj, d: d * 0.5 };
      }
    } else if (obj.type === 'line') {
      const el = evalScene.lines.get(obj.id);
      if (!el || !el.valid) continue;
      let d = Infinity;
      if (el.mode === 'segment' && el.end) {
        d = distPointToSegment(worldPos, el.origin, el.end);
      } else if (el.mode === 'ray') {
        const t = dot(sub(worldPos, el.origin), el.dir);
        d = t >= 0 ? distPointToLine(worldPos, el.origin, el.dir) : dist(worldPos, el.origin);
      } else {
        d = distPointToLine(worldPos, el.origin, el.dir);
      }
      if (d <= tolWorld && (!bestCurve || d < bestCurve.d)) {
        bestCurve = { obj, d };
      }
    } else if (obj.type === 'circle') {
      const ec = evalScene.circles.get(obj.id);
      if (!ec || !ec.valid) continue;
      const d = Math.abs(dist(worldPos, ec.center) - ec.radius);
      if (d <= tolWorld && (!bestCurve || d < bestCurve.d)) {
        bestCurve = { obj, d };
      }
    }
  }
  return bestCurve ? bestCurve.obj : null;
}

export function computeFitView2D(
  objects: GeoObject2D[],
  evalScene: Scene2DEvaluation,
  canvasWidth: number,
  canvasHeight: number
): ViewTransform2D {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let count = 0;

  for (const obj of objects) {
    if (!obj.visible) continue;
    if (obj.type === 'point') {
      const ep = evalScene.points.get(obj.id);
      if (ep?.valid) {
        minX = Math.min(minX, ep.pos.x);
        maxX = Math.max(maxX, ep.pos.x);
        minY = Math.min(minY, ep.pos.y);
        maxY = Math.max(maxY, ep.pos.y);
        count++;
      }
    } else if (obj.type === 'circle') {
      const ec = evalScene.circles.get(obj.id);
      if (ec?.valid) {
        minX = Math.min(minX, ec.center.x - ec.radius);
        maxX = Math.max(maxX, ec.center.x + ec.radius);
        minY = Math.min(minY, ec.center.y - ec.radius);
        maxY = Math.max(maxY, ec.center.y + ec.radius);
        count++;
      }
    }
  }

  if (count === 0 || !Number.isFinite(minX)) {
    return { panX: canvasWidth / 2, panY: canvasHeight / 2, zoom: 56 };
  }

  const spanX = Math.max(2, maxX - minX);
  const spanY = Math.max(2, maxY - minY);
  const pad = 90;
  const availW = Math.max(240, canvasWidth - pad * 2);
  const availH = Math.max(200, canvasHeight - pad * 2);
  const zoom = Math.max(24, Math.min(110, Math.min(availW / spanX, availH / spanY)));

  const cxWorld = (minX + maxX) / 2;
  const cyWorld = (minY + maxY) / 2;

  return {
    zoom,
    panX: canvasWidth / 2 - cxWorld * zoom,
    panY: canvasHeight / 2 + cyWorld * zoom,
  };
}
