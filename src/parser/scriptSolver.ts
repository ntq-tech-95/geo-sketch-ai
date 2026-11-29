import { angleBetweenDeg, cross, dist, dot, sub } from '../engine2d/math';
import { evaluateScene2D } from '../engine2d/solver';
import { Vec2 } from '../engine2d/types';
import { compilePlanCommands } from './planBuilder';
import { ConstructionPlan, PlanCommand } from './types';

const FORBIDDEN_SANDBOX_PATTERN =
  /\b(?:window|document|globalThis|self|fetch|XMLHttpRequest|WebSocket|eval|Function|import|require|process|localStorage|sessionStorage|cookie|navigator|location|Proxy|Reflect|__proto__|prototype|constructor)\b/i;

const MAX_COMMANDS = 120;

export function cleanGeometryScriptCode(raw: string): string {
  return raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/```(?:javascript|js|ts)?\s*/gi, '')
    .replace(/```/g, '')
    .trim();
}

function normPt(lbl: string): string {
  return String(lbl ?? '').trim().toUpperCase();
}

function resolveLineObj(
  aOrNamed: string,
  b?: string
): { kind: 'named_line'; label: string } | { kind: 'line'; p1: string; p2: string } {
  const s1 = String(aOrNamed ?? '').trim();
  if (s1.startsWith('@')) {
    return { kind: 'named_line', label: s1.slice(1).trim() };
  }
  const p1 = normPt(s1);
  const p2 = normPt(b ?? '');
  if (!p2 && p1.length === 2) {
    return { kind: 'line', p1: p1[0], p2: p1[1] };
  }
  if (!p2) {
    return { kind: 'named_line', label: s1 };
  }
  return { kind: 'line', p1, p2 };
}

/**
 * Execute an AI-generated or teacher-edited GeoSketch JavaScript construction script
 * inside a locked-down math sandbox, returning a parametric ConstructionPlan.
 */
export function runGeometryScript(
  rawCode: string,
  problemText: string,
  title = 'Dựng hình từ AI Code Solver'
): { plan: ConstructionPlan; scriptCode: string } {
  const scriptCode = cleanGeometryScriptCode(rawCode);
  if (!scriptCode) {
    throw new Error('Script dựng hình rỗng.');
  }
  if (FORBIDDEN_SANDBOX_PATTERN.test(scriptCode)) {
    throw new Error('Script chứa từ khóa không hợp lệ trong môi trường toán học an toàn.');
  }

  let dimension: '2d' | '3d' = '2d';
  const commands: PlanCommand[] = [];
  const warnings: string[] = [];
  const drawnPairs = new Set<string>();
  const knownPts = new Set<string>();

  const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const pushCmd = (cmd: PlanCommand) => {
    if (commands.length >= MAX_COMMANDS) {
      throw new Error(`Vượt quá giới hạn ${MAX_COMMANDS} bước dựng (kiểm tra vòng lặp vô hạn).`);
    }
    commands.push(cmd);
  };
  const registerPts = (...pts: string[]) => pts.forEach((p) => p && knownPts.add(p));
  const markPair = (a: string, b: string) => drawnPairs.add(pairKey(a, b));
  const emitSegIfNew = (a: string, b: string, dashed = false, color?: string, note?: string) => {
    const p1 = normPt(a);
    const p2 = normPt(b);
    if (!p1 || !p2 || p1 === p2) return;
    const k = pairKey(p1, p2);
    if (drawnPairs.has(k)) return;
    drawnPairs.add(k);
    pushCmd({ cmd: 'segment2d', p1, p2, dashed, color, stepTitle: note });
  };

  const evaluateCurrentPoints = (): Map<string, Vec2> => {
    const tempPlan = compilePlanCommands('2d', title, problemText, commands, 'gemini', []);
    const ev = evaluateScene2D(tempPlan.objects2d, true);
    const out = new Map<string, Vec2>();
    for (const obj of tempPlan.objects2d) {
      if (obj.type === 'point') {
        const res = ev.points.get(obj.id);
        if (res?.valid) out.set(obj.label.toUpperCase(), res.pos);
      }
    }
    return out;
  };

  const requirePos = (label: string): Vec2 => {
    const lbl = normPt(label);
    const map = evaluateCurrentPoints();
    const pos = map.get(lbl);
    if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.y)) {
      throw new Error(`Điểm ${lbl} chưa tồn tại hoặc không tính được tọa độ.`);
    }
    return pos;
  };

  let helperLineIdx = 1;

  const g = {
    set3D() {
      dimension = '3d';
    },

    // --- 2D Core Primitives ---
    pt(label: string, x: number, y: number, note?: string) {
      const lbl = normPt(label);
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        throw new Error(`Tọa độ điểm ${lbl} không hợp lệ (${x}, ${y}).`);
      }
      registerPts(lbl);
      pushCmd({ cmd: 'point2d', label: lbl, x: Number(x), y: Number(y), stepTitle: note });
    },

    addVec(label: string, base: string, from: string, to: string, note?: string) {
      const pBase = requirePos(base);
      const pFrom = requirePos(from);
      const pTo = requirePos(to);
      g.pt(label, pBase.x + (pTo.x - pFrom.x), pBase.y + (pTo.y - pFrom.y), note);
    },

    triangle(
      a: string,
      b: string,
      c: string,
      variant: 'acute' | 'right_at_first' | 'isosceles' | 'equilateral' = 'acute',
      inscribedIn?: string,
      note?: string
    ) {
      const A = normPt(a);
      const B = normPt(b);
      const C = normPt(c);
      registerPts(A, B, C);
      markPair(A, B);
      markPair(B, C);
      markPair(C, A);
      pushCmd({
        cmd: 'triangle2d',
        labels: [A, B, C],
        variant,
        inscribedIn: inscribedIn ? normPt(inscribedIn) : undefined,
        stepTitle: note,
      });
    },

    quad(
      a: string,
      b: string,
      c: string,
      d: string,
      variant:
        | 'square'
        | 'rectangle'
        | 'parallelogram'
        | 'rhombus'
        | 'trapezoid_right'
        | 'trapezoid_isosceles'
        | 'cyclic'
        | 'general' = 'general',
      circleOrObtuse?: string | boolean,
      obtuseFirst = false,
      note?: string
    ) {
      const A = normPt(a);
      const B = normPt(b);
      const C = normPt(c);
      const D = normPt(d);
      registerPts(A, B, C, D);
      markPair(A, B);
      markPair(B, C);
      markPair(C, D);
      markPair(D, A);
      const circleLabel = typeof circleOrObtuse === 'string' ? normPt(circleOrObtuse) : undefined;
      const isObtuse = typeof circleOrObtuse === 'boolean' ? circleOrObtuse : obtuseFirst;
      pushCmd({
        cmd: 'quad2d',
        labels: [A, B, C, D],
        variant,
        circleLabel,
        obtuseFirst: isObtuse,
        stepTitle: note,
      });
    },

    circle(center: string, radiusOrThrough: number | string = 3.2, note?: string) {
      const O = normPt(center);
      registerPts(O);
      if (typeof radiusOrThrough === 'string') {
        const P = normPt(radiusOrThrough);
        pushCmd({ cmd: 'circle2d', center: O, through: P, stepTitle: note });
      } else {
        const r = Number.isFinite(radiusOrThrough) && radiusOrThrough > 0 ? radiusOrThrough : 3.2;
        pushCmd({ cmd: 'circle2d', center: O, radius: r, stepTitle: note });
      }
    },

    diameter(center: string, a: string, b: string, note?: string) {
      const O = normPt(center);
      const A = normPt(a);
      const B = normPt(b);
      registerPts(O, A, B);
      markPair(A, B);
      pushCmd({ cmd: 'circle2d', center: O, diameter: [A, B], stepTitle: note });
    },

    perpDiameters(center: string, a: string, b: string, c: string, d: string) {
      const O = normPt(center);
      const A = normPt(a);
      const B = normPt(b);
      const C = normPt(c);
      const D = normPt(d);
      registerPts(O, A, B, C, D);
      markPair(A, B);
      markPair(C, D);
      markPair(C, O);
      markPair(O, D);
      pushCmd({ cmd: 'circle2d', center: O, diameter: [A, B], stepTitle: `Dựng đường tròn (${O}) và đường kính ${A}${B}` });
      pushCmd({ cmd: 'point_on_circle2d', label: C, circleCenter: O, angleDeg: 90, stepTitle: `Lấy điểm ${C} sao cho ${O}${C} ⊥ ${A}${B}` });
      pushCmd({ cmd: 'point_on_circle2d', label: D, circleCenter: O, angleDeg: -90, stepTitle: `Dựng đường kính ${C}${D} ⊥ ${A}${B}` });
      pushCmd({ cmd: 'altitude2d', from: C, to: [A, B], foot: O, stepTitle: `Ký hiệu góc vuông ${C}${D} ⊥ ${A}${B} tại ${O}` });
      pushCmd({ cmd: 'segment2d', p1: O, p2: D, stepTitle: `Nối bán kính ${O}${D}` });
    },

    circumcircle(center: string, a: string, b: string, c: string, note?: string) {
      const O = normPt(center);
      registerPts(O);
      pushCmd({ cmd: 'circle2d', center: O, circumcircleOf: [normPt(a), normPt(b), normPt(c)], stepTitle: note });
    },

    incircle(center: string, a: string, b: string, c: string, note?: string) {
      const I = normPt(center);
      registerPts(I);
      pushCmd({ cmd: 'circle2d', center: I, incircleOf: [normPt(a), normPt(b), normPt(c)], stepTitle: note });
    },

    onCircle(label: string, center: string, angleDeg = 55, note?: string) {
      const lbl = normPt(label);
      const O = normPt(center);
      registerPts(lbl);
      pushCmd({ cmd: 'point_on_circle2d', label: lbl, circleCenter: O, angleDeg, stepTitle: note });
    },

    onArc(label: string, center: string, pArc1: string, pArc2: string, major = false, frac = 0.42) {
      const lbl = normPt(label);
      const O = normPt(center);
      const A = normPt(pArc1);
      const B = normPt(pArc2);
      const map = evaluateCurrentPoints();
      const posO = map.get(O);
      const posA = map.get(A);
      const posB = map.get(B);
      let angleDeg = major ? 125 : 42;
      if (posO && posA && posB) {
        const a1 = (Math.atan2(posA.y - posO.y, posA.x - posO.x) * 180) / Math.PI;
        const a2 = (Math.atan2(posB.y - posO.y, posB.x - posO.x) * 180) / Math.PI;
        let diff = ((a2 - a1 + 540) % 360) - 180;
        if (major) {
          diff = diff >= 0 ? diff - 360 : diff + 360;
        }
        angleDeg = a1 + diff * frac;
      }
      registerPts(lbl);
      pushCmd({
        cmd: 'point_on_circle2d',
        label: lbl,
        circleCenter: O,
        angleDeg,
        stepTitle: `Lấy điểm ${lbl} trên cung ${major ? 'lớn' : 'nhỏ'} ${A}${B}`,
      });
    },

    onSeg(label: string, a: string, b: string, t = 0.42, note?: string) {
      const lbl = normPt(label);
      const p1 = normPt(a);
      const p2 = normPt(b);
      registerPts(lbl);
      emitSegIfNew(p1, p2);
      markPair(p1, lbl);
      pushCmd({ cmd: 'ratio2d', label: lbl, p1, p2, t, stepTitle: note });
    },

    mid(label: string, a: string, b: string, note?: string) {
      const lbl = normPt(label);
      const p1 = normPt(a);
      const p2 = normPt(b);
      registerPts(lbl);
      pushCmd({ cmd: 'midpoint2d', label: lbl, p1, p2, stepTitle: note });
    },

    altitude(foot: string, from: string, b: string, c: string, note?: string) {
      const f = normPt(foot);
      const fr = normPt(from);
      const p1 = normPt(b);
      const p2 = normPt(c);
      registerPts(f);
      markPair(fr, f);
      pushCmd({ cmd: 'altitude2d', from: fr, to: [p1, p2], foot: f, stepTitle: note });
    },

    perp(lineName: string, through: string, a: string, b: string, foot?: string, note?: string) {
      const lname = String(lineName || `perp_${helperLineIdx++}`).trim();
      const th = normPt(through);
      const p1 = normPt(a);
      const p2 = normPt(b);
      const ft = foot ? normPt(foot) : undefined;
      if (ft) {
        registerPts(ft);
        markPair(th, ft);
      }
      pushCmd({ cmd: 'perpendicular2d', through: th, to: [p1, p2], foot: ft, lineLabel: lname, stepTitle: note });
      return `@${lname}`;
    },

    parallel(lineName: string, through: string, a: string, b: string, note?: string) {
      const lname = String(lineName || `par_${helperLineIdx++}`).trim();
      pushCmd({ cmd: 'parallel2d', through: normPt(through), to: [normPt(a), normPt(b)], lineLabel: lname, stepTitle: note });
      return `@${lname}`;
    },

    perpBisector(lineName: string, a: string, b: string, note?: string) {
      const lname = String(lineName || `pbis_${helperLineIdx++}`).trim();
      pushCmd({ cmd: 'perp_bisector2d', p1: normPt(a), p2: normPt(b), lineLabel: lname, stepTitle: note });
      return `@${lname}`;
    },

    bisector(foot: string, vertex: string, b: string, c: string, note?: string) {
      const ft = normPt(foot);
      const v = normPt(vertex);
      registerPts(ft);
      markPair(v, ft);
      pushCmd({ cmd: 'angle_bisector2d', p1: normPt(b), vertex: v, p3: normPt(c), intersectOpposite: true, foot: ft, stepTitle: note });
    },

    tangent(from: string, circleCenter: string, touch1?: string, touch2?: string, note?: string) {
      const fr = normPt(from);
      const O = normPt(circleCenter);
      registerPts(fr);
      if (touch1 && touch2) {
        const t1 = normPt(touch1);
        const t2 = normPt(touch2);
        registerPts(t1, t2);
        markPair(fr, t1);
        markPair(fr, t2);
        pushCmd({ cmd: 'tangent2d', from: fr, circleCenter: O, touchPoints: [t1, t2], stepTitle: note });
      } else {
        pushCmd({ cmd: 'tangent2d', from: fr, circleCenter: O, atPoint: true, lineLabel: touch1, stepTitle: note });
      }
    },

    tangentAt(lineName: string, pointOnCircle: string, circleCenter: string, note?: string) {
      const lname = String(lineName || `tan_${pointOnCircle}`).trim();
      pushCmd({
        cmd: 'tangent2d',
        from: normPt(pointOnCircle),
        circleCenter: normPt(circleCenter),
        atPoint: true,
        lineLabel: lname,
        stepTitle: note,
      });
      return `@${lname}`;
    },

    reflect(label: string, pt: string, acrossPtOrLine1: string, l2?: string, note?: string) {
      const lbl = normPt(label);
      registerPts(lbl);
      if (l2) {
        pushCmd({ cmd: 'reflection2d', label: lbl, point: normPt(pt), acrossLine: [normPt(acrossPtOrLine1), normPt(l2)], stepTitle: note });
      } else {
        pushCmd({ cmd: 'reflection2d', label: lbl, point: normPt(pt), acrossPoint: normPt(acrossPtOrLine1), stepTitle: note });
      }
    },

    rotate(label: string, pt: string, center: string, angleDeg: number, note?: string) {
      const lbl = normPt(label);
      registerPts(lbl);
      markPair(normPt(center), lbl);
      pushCmd({ cmd: 'rotate2d', label: lbl, point: normPt(pt), center: normPt(center), angleDeg: Number(angleDeg), stepTitle: note });
    },

    center(label: string, kind: 'orthocenter' | 'centroid' | 'circumcenter' | 'incenter', a: string, b: string, c: string, note?: string) {
      const lbl = normPt(label);
      registerPts(lbl);
      pushCmd({ cmd: 'center_special2d', kind, label: lbl, triangle: [normPt(a), normPt(b), normPt(c)], stepTitle: note });
    },

    intersectLL(label: string, a1: string, a2: string, b1: string, b2 = '', note?: string) {
      const lbl = normPt(label);
      const obj1 = resolveLineObj(a1, a2);
      const obj2 = resolveLineObj(b1, b2);
      registerPts(lbl);
      pushCmd({ cmd: 'intersect2d', label: lbl, obj1, obj2, stepTitle: note });
      if (obj1.kind === 'line') emitSegIfNew(obj1.p1, obj1.p2);
      if (obj2.kind === 'line') emitSegIfNew(obj2.p1, obj2.p2);
    },

    intersectLC(label: string, a1: string, a2: string, circleCenter: string, excludeOrBranch?: string | 0 | 1, note?: string) {
      const lbl = normPt(label);
      const obj1 = resolveLineObj(a1, a2);
      const O = normPt(circleCenter);
      const excludeLabel = typeof excludeOrBranch === 'string' ? normPt(excludeOrBranch) : undefined;
      const branch = typeof excludeOrBranch === 'number' ? (excludeOrBranch === 1 ? 1 : 0) : 0;
      registerPts(lbl);
      pushCmd({
        cmd: 'intersect2d',
        label: lbl,
        obj1,
        obj2: { kind: 'circle', center: O },
        excludeLabel,
        branch,
        stepTitle: note,
      });
      if (obj1.kind === 'line') emitSegIfNew(obj1.p1, lbl);
    },

    intersectCC(label1: string, label2OrBranch: string | 0 | 1, c1: string, c2: string, note?: string) {
      const O1 = normPt(c1);
      const O2 = normPt(c2);
      if (typeof label2OrBranch === 'string') {
        const p1 = normPt(label1);
        const p2 = normPt(label2OrBranch);
        registerPts(p1, p2);
        pushCmd({ cmd: 'intersect2d', label: p1, obj1: { kind: 'circle', center: O1 }, obj2: { kind: 'circle', center: O2 }, branch: 0, stepTitle: note });
        pushCmd({ cmd: 'intersect2d', label: p2, obj1: { kind: 'circle', center: O1 }, obj2: { kind: 'circle', center: O2 }, branch: 1, stepTitle: note });
      } else {
        const p1 = normPt(label1);
        registerPts(p1);
        pushCmd({
          cmd: 'intersect2d',
          label: p1,
          obj1: { kind: 'circle', center: O1 },
          obj2: { kind: 'circle', center: O2 },
          branch: label2OrBranch === 1 ? 1 : 0,
          stepTitle: note,
        });
      }
    },

    seg(a: string, b: string, dashed = false, color?: string, note?: string) {
      emitSegIfNew(a, b, dashed, color, note);
    },

    line(a: string, b: string, mode: 'line' | 'ray' = 'line', note?: string) {
      pushCmd({ cmd: 'line2d', p1: normPt(a), p2: normPt(b), mode, stepTitle: note });
    },

    rightAngle(p1: string, vertex: string, p3: string) {
      pushCmd({ cmd: 'right_angle2d', p1: normPt(p1), vertex: normPt(vertex), p3: normPt(p3) });
    },

    // --- 3D Primitives ---
    pyramid(
      apex: string,
      base: string | string[],
      baseType: Extract<PlanCommand, { cmd: 'pyramid3d' }>['baseType'] = 'square',
      heightMode: Extract<PlanCommand, { cmd: 'pyramid3d' }>['heightMode'] = 'perp_first',
      baseCenterLabel?: string
    ) {
      dimension = '3d';
      const basePts = Array.isArray(base) ? base.map(normPt) : base.match(/[A-Z]'?/gi)?.map((s) => s.toUpperCase()) ?? ['A', 'B', 'C', 'D'];
      pushCmd({
        cmd: 'pyramid3d',
        apex: normPt(apex),
        base: basePts,
        baseType,
        heightMode,
        baseCenterLabel: baseCenterLabel ? normPt(baseCenterLabel) : undefined,
      });
    },

    prism(bottom: string | string[], top: string | string[], isRight = true, baseType: 'triangle' | 'square' | 'rectangle' = 'triangle') {
      dimension = '3d';
      const botPts = Array.isArray(bottom) ? bottom.map(normPt) : bottom.match(/[A-Z]'?/gi)?.map((s) => s.toUpperCase()) ?? ['A', 'B', 'C'];
      const topPts = Array.isArray(top) ? top.map(normPt) : top.match(/[A-Z]'?/gi)?.map((s) => s.toUpperCase()) ?? botPts.map((x) => `${x}'`);
      pushCmd({ cmd: 'prism3d', bottom: botPts, top: topPts, isRight, baseType });
    },

    round3d(variant: 'cone' | 'cylinder' | 'sphere', center = 'O', apexOrTop?: string) {
      dimension = '3d';
      pushCmd({ cmd: 'round_solid3d', variant, center: normPt(center), apexOrTop: apexOrTop ? normPt(apexOrTop) : undefined });
    },

    mid3d(label: string, a: string, b: string) {
      dimension = '3d';
      pushCmd({ cmd: 'midpoint3d', label: normPt(label), p1: normPt(a), p2: normPt(b) });
    },

    ratio3d(label: string, a: string, b: string, t: number) {
      dimension = '3d';
      pushCmd({ cmd: 'ratio_point3d', label: normPt(label), p1: normPt(a), p2: normPt(b), t: Number(t) });
    },

    proj3d(label: string, from: string, a: string, b: string) {
      dimension = '3d';
      pushCmd({ cmd: 'projection3d', label: normPt(label), from: normPt(from), to: [normPt(a), normPt(b)] });
    },

    centroid3d(label: string, ...pts: string[]) {
      dimension = '3d';
      pushCmd({ cmd: 'centroid3d', label: normPt(label), points: pts.map(normPt) });
    },

    intersect3d(label: string, a1: string, a2: string, b1: string, b2: string) {
      dimension = '3d';
      pushCmd({ cmd: 'intersect_lines3d', label: normPt(label), l1: [normPt(a1), normPt(a2)], l2: [normPt(b1), normPt(b2)] });
    },

    intersectPlane3d(label: string, l1: string, l2: string, p1: string, p2: string, p3: string) {
      dimension = '3d';
      pushCmd({
        cmd: 'intersect_line_plane3d',
        label: normPt(label),
        line: [normPt(l1), normPt(l2)],
        plane: [normPt(p1), normPt(p2), normPt(p3)],
      });
    },

    seg3d(a: string, b: string, dashed: 'auto' | 'always' | 'never' = 'auto') {
      dimension = '3d';
      pushCmd({ cmd: 'segment3d', p1: normPt(a), p2: normPt(b), dashed });
    },

    face3d(...pts: string[]) {
      dimension = '3d';
      pushCmd({ cmd: 'face3d', pointIds: pts.map(normPt), isCrossSection: true });
    },

    // --- Live Quantitative Queries & Mathematical Assertions ---
    pos(label: string): Vec2 {
      return requirePos(label);
    },

    dist(a: string, b: string): number {
      return dist(requirePos(a), requirePos(b));
    },

    dot(a: string, b: string, c: string, d: string): number {
      const pa = requirePos(a);
      const pb = requirePos(b);
      const pc = requirePos(c);
      const pd = requirePos(d);
      return dot(sub(pb, pa), sub(pd, pc));
    },

    cross(a: string, b: string, c: string, d: string): number {
      const pa = requirePos(a);
      const pb = requirePos(b);
      const pc = requirePos(c);
      const pd = requirePos(d);
      return cross(sub(pb, pa), sub(pd, pc));
    },

    angleDeg(p1: string, vertex: string, p3: string): number {
      return angleBetweenDeg(requirePos(p1), requirePos(vertex), requirePos(p3));
    },

    assert(condition: boolean, message = 'Ràng buộc hình học không thỏa mãn') {
      if (!condition) {
        throw new Error(`Assertion failed: ${message}`);
      }
    },
  };

  try {
    const runner = new Function(
      'g',
      'Math',
      'Number',
      'String',
      'Array',
      'Object',
      'Boolean',
      'window',
      'document',
      'globalThis',
      'self',
      'fetch',
      `"use strict";\n${scriptCode}`
    );
    runner(g, Math, Number, String, Array, Object, Boolean, undefined, undefined, undefined, undefined, undefined);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Lỗi chạy script dựng hình: ${msg}`);
  }

  if (commands.length === 0) {
    throw new Error('Script dựng hình chạy xong nhưng không tạo đối tượng nào.');
  }

  const plan = compilePlanCommands(dimension, title, problemText, commands, 'gemini', warnings);
  return { plan, scriptCode };
}
