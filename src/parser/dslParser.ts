import { compilePlanCommands } from './planBuilder';
import { ConstructionPlan, PlanCommand } from './types';

function splitPts(token: string): string[] {
  return token.match(/[A-Z][0-9']*/gi)?.map((x) => x.toUpperCase()) ?? [];
}

function pairFromArgs(a: string, b?: string): [string, string] | null {
  if (b) {
    const p1 = splitPts(a)[0];
    const p2 = splitPts(b)[0];
    return p1 && p2 ? [p1, p2] : null;
  }
  const pts = splitPts(a);
  return pts.length >= 2 ? [pts[0], pts[1]] : null;
}

/**
 * Parse compact GeoGebra-style Geometry DSL lines into structured PlanCommands.
 * Works cleanly both for AI-generated DSL scripts and teacher-edited manual scripts.
 */
export function parseGeometryDsl(rawDsl: string): {
  dimension: '2d' | '3d';
  commands: PlanCommand[];
  warnings: string[];
} {
  const cleaned = rawDsl
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/```[a-z]*\s*/gi, '')
    .replace(/```/g, '')
    .trim();

  const lines = cleaned
    .split(/\r?\n|;/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#') && !l.startsWith('//'));

  let dimension: '2d' | '3d' = '2d';
  const commands: PlanCommand[] = [];
  const warnings: string[] = [];
  const pointAngles = new Map<string, number>();

  for (const line of lines) {
    const m = line.match(/^(?:[A-Z0-9_]+\s*=\s*)?([A-Z_0-9]+)\s*\((.*)\)\s*$/i);
    if (!m) continue;
    const op = m[1].toUpperCase();
    const args = m[2].split(',').map((s) => s.trim()).filter(Boolean);

    switch (op) {
      case 'DIMENSION':
      case 'DIM': {
        if ((args[0] || '').toLowerCase() === '3d') dimension = '3d';
        break;
      }

      case 'TRIANGLE':
      case 'TAMGIAC': {
        // Supports TRIANGLE(A, B, C, isosceles) or TRIANGLE(ABC, right_at_first)
        const pts = splitPts(args[0] + ' ' + (args[1] || '') + ' ' + (args[2] || ''));
        if (pts.length >= 3) {
          const variantRaw = (args.find((a) => /acute|right|isosceles|equilateral|vuong|can|deu|nhon/i.test(a)) || 'acute').toLowerCase();
          let variant: 'acute' | 'right_at_first' | 'isosceles' | 'equilateral' = 'acute';
          if (variantRaw.includes('right') || variantRaw.includes('vuong')) variant = 'right_at_first';
          else if (variantRaw.includes('iso') || variantRaw.includes('can')) variant = 'isosceles';
          else if (variantRaw.includes('equi') || variantRaw.includes('deu')) variant = 'equilateral';
          commands.push({ cmd: 'triangle2d', labels: [pts[0], pts[1], pts[2]], variant });
        }
        break;
      }

      case 'QUAD':
      case 'TUGIAC': {
        const allPts: string[] = [];
        for (const a of args) {
          if (/square|rect|para|rhomb|trap|cyclic|general/i.test(a)) break;
          allPts.push(...splitPts(a));
        }
        if (allPts.length >= 4) {
          const v = (args.find((a) => /square|rect|para|rhomb|trap|cyclic|general/i.test(a)) || 'general').toLowerCase();
          let variant: Extract<PlanCommand, { cmd: 'quad2d' }>['variant'] = 'general';
          if (v.includes('square')) variant = 'square';
          else if (v.includes('rect')) variant = 'rectangle';
          else if (v.includes('para')) variant = 'parallelogram';
          else if (v.includes('rhomb')) variant = 'rhombus';
          else if (v.includes('trap') && v.includes('iso')) variant = 'trapezoid_isosceles';
          else if (v.includes('trap')) variant = 'trapezoid_right';
          else if (v.includes('cyclic')) variant = 'cyclic';
          const circleLbl = args.find((a) => /^[A-Z]$/i.test(a) && !allPts.slice(0, 4).includes(a.toUpperCase()))?.toUpperCase();
          commands.push({
            cmd: 'quad2d',
            labels: [allPts[0], allPts[1], allPts[2], allPts[3]],
            variant,
            circleLabel: circleLbl,
          });
        }
        break;
      }

      case 'CIRCLE':
      case 'DUONGTRON': {
        const c = splitPts(args[0] || 'O')[0] || 'O';
        const r = Number(args[1]);
        commands.push({ cmd: 'circle2d', center: c, radius: Number.isFinite(r) && r > 0 ? r : 3.2 });
        break;
      }

      case 'CIRCLE_THROUGH': {
        // CIRCLE_THROUGH(O, A) -> circle centered at O passing through A
        const pts = splitPts(args.join(' '));
        if (pts.length >= 2) {
          commands.push({ cmd: 'circle2d', center: pts[0], through: pts[1] });
        }
        break;
      }

      case 'POINT':
      case 'POINT_AT':
      case 'DIEM': {
        // POINT(M, 5.2, 2.5)
        const lbl = splitPts(args[0] || '')[0];
        const x = Number(args[1]);
        const y = Number(args[2]);
        if (lbl) {
          commands.push({
            cmd: 'point2d',
            label: lbl,
            x: Number.isFinite(x) ? x : 5.2,
            y: Number.isFinite(y) ? y : 1.8,
          });
        }
        break;
      }

      case 'RATIO':
      case 'RATIO2D': {
        // RATIO(M, A, B, 0.5) -> AM = t * AB (t < 0 = opposite ray from A)
        const pts = splitPts(args.slice(0, 3).join(' '));
        const t = Number(args[3]);
        if (pts.length >= 3 && Number.isFinite(t)) {
          commands.push({ cmd: 'ratio2d', label: pts[0], p1: pts[1], p2: pts[2], t });
        }
        break;
      }

      case 'ROTATE':
      case 'ROTATE2D': {
        // ROTATE(C, B, A, 60) -> rotate B around A by 60 deg to get C
        const pts = splitPts(args.slice(0, 3).join(' '));
        const angleDeg = Number(args[3]);
        if (pts.length >= 3 && Number.isFinite(angleDeg)) {
          commands.push({ cmd: 'rotate2d', label: pts[0], point: pts[1], center: pts[2], angleDeg });
        }
        break;
      }

      case 'CIRCUMCIRCLE': {
        const c = splitPts(args[0] || 'O')[0] || 'O';
        const pts = splitPts(args.slice(1).join(' '));
        if (pts.length >= 3) {
          commands.push({ cmd: 'circle2d', center: c, circumcircleOf: [pts[0], pts[1], pts[2]] });
        }
        break;
      }

      case 'INCIRCLE': {
        const c = splitPts(args[0] || 'I')[0] || 'I';
        const pts = splitPts(args.slice(1).join(' '));
        if (pts.length >= 3) {
          commands.push({ cmd: 'circle2d', center: c, incircleOf: [pts[0], pts[1], pts[2]] });
        }
        break;
      }

      case 'DIAMETER':
      case 'DUONGKINH': {
        // DIAMETER(O, A, B) or DIAMETER(O, AB) or DIAMETER(A, B)
        const firstPts = splitPts(args[0] || '');
        let center = 'O';
        let diam: [string, string] | null = null;
        if (args.length >= 3) {
          center = firstPts[0] || 'O';
          diam = pairFromArgs(args[1], args[2]);
        } else if (args.length === 2) {
          const secondPts = splitPts(args[1]);
          if (secondPts.length >= 2) {
            center = firstPts[0] || 'O';
            diam = [secondPts[0], secondPts[1]];
          } else {
            diam = pairFromArgs(args[0], args[1]);
          }
        }
        if (diam) {
          pointAngles.set(diam[0], 180);
          pointAngles.set(diam[1], 0);
          commands.push({ cmd: 'circle2d', center, diameter: diam });
        }
        break;
      }

      case 'PERP_DIAMETER':
      case 'PERP_DIAMETERS': {
        // PERP_DIAMETERS(O, A, B, C, D)
        const pts = splitPts(args.join(' '));
        if (pts.length >= 5) {
          const [center, a, b, c, d] = pts;
          pointAngles.set(a, 180);
          pointAngles.set(b, 0);
          pointAngles.set(c, 90);
          pointAngles.set(d, -90);
          commands.push({ cmd: 'circle2d', center, diameter: [a, b] });
          commands.push({ cmd: 'point_on_circle2d', label: c, circleCenter: center, angleDeg: 90 });
          commands.push({ cmd: 'point_on_circle2d', label: d, circleCenter: center, angleDeg: -90 });
          commands.push({ cmd: 'altitude2d', from: c, to: [a, b], foot: center });
          commands.push({ cmd: 'segment2d', p1: center, p2: d });
        }
        break;
      }

      case 'ON_CIRCLE': {
        const lbl = splitPts(args[0] || '')[0];
        const c = splitPts(args[1] || 'O')[0] || 'O';
        const deg = Number(args[2]);
        if (lbl) {
          const finalDeg = Number.isFinite(deg) ? deg : 45;
          pointAngles.set(lbl, finalDeg);
          commands.push({ cmd: 'point_on_circle2d', label: lbl, circleCenter: c, angleDeg: finalDeg });
        }
        break;
      }

      case 'ON_ARC': {
        // ON_ARC(M, O, B, C, [frac])
        const pts = splitPts(args.join(' '));
        if (pts.length >= 4) {
          const [lbl, center, p1, p2] = pts;
          const a1 = pointAngles.get(p1) ?? 0;
          const a2 = pointAngles.get(p2) ?? 90;
          const diff = ((a2 - a1 + 540) % 360) - 180;
          const deg = a1 + diff * 0.42;
          pointAngles.set(lbl, deg);
          commands.push({ cmd: 'point_on_circle2d', label: lbl, circleCenter: center, angleDeg: deg });
        }
        break;
      }

      case 'MIDPOINT':
      case 'TRUNGDIEM': {
        const lbl = splitPts(args[0] || '')[0];
        const seg = pairFromArgs(args[1] || '', args[2]);
        if (lbl && seg) {
          commands.push({ cmd: 'midpoint2d', label: lbl, p1: seg[0], p2: seg[1] });
        }
        break;
      }

      case 'ALTITUDE':
      case 'PERP_FOOT':
      case 'DUONGCAO': {
        // ALTITUDE(footI, fromC, A, M) or ALTITUDE(fromA, B, C, footH)
        const pts = splitPts(args.join(' '));
        if (pts.length >= 4) {
          commands.push({ cmd: 'altitude2d', foot: pts[0], from: pts[1], to: [pts[2], pts[3]] });
        }
        break;
      }

      case 'PERP':
      case 'VUONGGOC': {
        const pts = splitPts(args.slice(0, 3).join(' '));
        if (pts.length >= 3) {
          const lineLbl = args[3]?.trim() || `perp_${pts[0]}_${pts[1]}${pts[2]}`;
          const foot = args[4] ? splitPts(args[4])[0] : undefined;
          commands.push({ cmd: 'perpendicular2d', through: pts[0], to: [pts[1], pts[2]], lineLabel: lineLbl, foot });
        }
        break;
      }

      case 'PARALLEL':
      case 'SONGSONG': {
        const pts = splitPts(args.slice(0, 3).join(' '));
        if (pts.length >= 3) {
          commands.push({ cmd: 'parallel2d', through: pts[0], to: [pts[1], pts[2]], lineLabel: args[3]?.trim() });
        }
        break;
      }

      case 'BISECTOR':
      case 'PHANGIAC': {
        // BISECTOR(footD, vertexA, B, C)
        const pts = splitPts(args.join(' '));
        if (pts.length >= 4) {
          commands.push({ cmd: 'angle_bisector2d', foot: pts[0], vertex: pts[1], p1: pts[2], p3: pts[3], intersectOpposite: true });
        }
        break;
      }

      case 'PERP_BISECTOR':
      case 'TRUNGTRUC': {
        const seg = pairFromArgs(args[0] || '', args[1]);
        if (seg) commands.push({ cmd: 'perp_bisector2d', p1: seg[0], p2: seg[1] });
        break;
      }

      case 'TANGENT':
      case 'TIEPTUYEN': {
        const pts = splitPts(args.join(' '));
        if (pts.length >= 2) {
          const [from, circleCenter, ...touch] = pts;
          commands.push({
            cmd: 'tangent2d',
            from,
            circleCenter,
            touchPoints: touch.length >= 2 ? [touch[0], touch[1]] : touch.length === 1 ? [touch[0]] : undefined,
          });
        }
        break;
      }

      case 'TANGENT_AT': {
        const pts = splitPts(args.join(' '));
        if (pts.length >= 2) {
          commands.push({ cmd: 'tangent2d', from: pts[0], circleCenter: pts[1], atPoint: true });
        }
        break;
      }

      case 'ORTHOCENTER':
      case 'CENTROID':
      case 'CIRCUMCENTER':
      case 'INCENTER': {
        const pts = splitPts(args.join(' '));
        if (pts.length >= 4) {
          commands.push({
            cmd: 'center_special2d',
            kind: op.toLowerCase() as 'orthocenter' | 'centroid' | 'circumcenter' | 'incenter',
            label: pts[0],
            triangle: [pts[1], pts[2], pts[3]],
          });
        }
        break;
      }

      case 'REFLECT':
      case 'DOIXUNG': {
        const pts = splitPts(args.join(' '));
        if (pts.length === 3) {
          commands.push({ cmd: 'reflection2d', label: pts[0], point: pts[1], acrossPoint: pts[2] });
        } else if (pts.length >= 4) {
          commands.push({ cmd: 'reflection2d', label: pts[0], point: pts[1], acrossLine: [pts[2], pts[3]] });
        }
        break;
      }

      case 'INTERSECT':
      case 'INTERSECT_LINES':
      case 'GIAODIEM': {
        // INTERSECT(N, A, M, C, D) or INTERSECT(N, AM, CD)
        const pts = splitPts(args.join(' '));
        if (pts.length >= 5) {
          commands.push({
            cmd: 'intersect2d',
            label: pts[0],
            obj1: { kind: 'line', p1: pts[1], p2: pts[2] },
            obj2: { kind: 'line', p1: pts[3], p2: pts[4] },
          });
          commands.push({ cmd: 'segment2d', p1: pts[1], p2: pts[0] });
          commands.push({ cmd: 'segment2d', p1: pts[3], p2: pts[0] });
        }
        break;
      }

      case 'INTERSECT_NAMED': {
        // INTERSECT_NAMED(L, lineLabel, A, M)
        const lbl = splitPts(args[0] || '')[0];
        const named = args[1]?.trim();
        const seg = pairFromArgs(args[2] || '', args[3]);
        if (lbl && named && seg) {
          commands.push({
            cmd: 'intersect2d',
            label: lbl,
            obj1: { kind: 'named_line', label: named },
            obj2: { kind: 'line', p1: seg[0], p2: seg[1] },
          });
        }
        break;
      }

      case 'INTERSECT_CIRCLE': {
        // INTERSECT_CIRCLE(E, A, D, O, [exclude], [branch])
        const pts = splitPts(args.slice(0, 5).join(' '));
        const br = Number(args[5]) === 1 ? 1 : 0;
        if (pts.length >= 4) {
          commands.push({
            cmd: 'intersect2d',
            label: pts[0],
            obj1: { kind: 'line', p1: pts[1], p2: pts[2] },
            obj2: { kind: 'circle', center: pts[3] },
            excludeLabel: pts[4],
            branch: br,
          });
        }
        break;
      }

      case 'INTERSECT_CIRCLES':
      case 'INTERSECT_CC': {
        // INTERSECT_CIRCLES(A, B, O1, O2) -> 2 intersection points OR INTERSECT_CC(A, O1, O2, 0|1)
        const lastNum = Number(args[args.length - 1]);
        if (args.length >= 4 && !Number.isFinite(lastNum) && splitPts(args[1]).length === 1 && splitPts(args[3]).length === 1) {
          const pts = splitPts(args.join(' '));
          if (pts.length >= 4) {
            commands.push({
              cmd: 'intersect2d',
              label: pts[0],
              obj1: { kind: 'circle', center: pts[2] },
              obj2: { kind: 'circle', center: pts[3] },
              branch: 0,
            });
            commands.push({
              cmd: 'intersect2d',
              label: pts[1],
              obj1: { kind: 'circle', center: pts[2] },
              obj2: { kind: 'circle', center: pts[3] },
              branch: 1,
            });
          }
        } else {
          const pts = splitPts(args.slice(0, 3).join(' '));
          const branch = lastNum === 1 ? 1 : 0;
          if (pts.length >= 3) {
            commands.push({
              cmd: 'intersect2d',
              label: pts[0],
              obj1: { kind: 'circle', center: pts[1] },
              obj2: { kind: 'circle', center: pts[2] },
              branch,
            });
          }
        }
        break;
      }

      case 'SEGMENT':
      case 'NOI': {
        const seg = pairFromArgs(args[0] || '', args[1]);
        if (seg) {
          const dashed = args.some((a) => /dash|dut/i.test(a));
          commands.push({ cmd: 'segment2d', p1: seg[0], p2: seg[1], dashed });
        }
        break;
      }

      case 'LINE': {
        const seg = pairFromArgs(args[0] || '', args[1]);
        if (seg) {
          const mode = /ray|tia/i.test(args[2] || '') ? 'ray' : 'line';
          commands.push({ cmd: 'line2d', p1: seg[0], p2: seg[1], mode });
        }
        break;
      }

      case 'RIGHT_ANGLE':
      case 'GOCVUONG': {
        const pts = splitPts(args.join(' '));
        if (pts.length >= 3) {
          commands.push({ cmd: 'right_angle2d', p1: pts[0], vertex: pts[1], p3: pts[2] });
        }
        break;
      }

      case 'PYRAMID':
      case 'CHOP': {
        dimension = '3d';
        const apex = splitPts(args[0] || 'S')[0] || 'S';
        const base = splitPts(args[1] || 'ABCD');
        if (base.length >= 3) {
          const baseType = (args[2] || (base.length === 4 ? 'square' : 'triangle')) as Extract<PlanCommand, { cmd: 'pyramid3d' }>['baseType'];
          const heightMode = (args[3] || 'perp_first') as Extract<PlanCommand, { cmd: 'pyramid3d' }>['heightMode'];
          const baseCenterLabel = args[4] ? splitPts(args[4])[0] : heightMode === 'regular_center' ? 'O' : undefined;
          commands.push({ cmd: 'pyramid3d', apex, base, baseType, heightMode, baseCenterLabel });
        }
        break;
      }

      case 'PRISM':
      case 'LANGTRU': {
        dimension = '3d';
        const bot = splitPts(args[0] || 'ABC');
        const top = splitPts(args[1] || "A'B'C'");
        const isRight = (args[2] || 'true').toLowerCase() !== 'false';
        if (bot.length >= 3 && top.length >= 3) {
          commands.push({ cmd: 'prism3d', bottom: bot, top, isRight, baseType: bot.length === 4 ? 'square' : 'triangle' });
        }
        break;
      }

      case 'MIDPOINT3D': {
        dimension = '3d';
        const pts = splitPts(args.join(' '));
        if (pts.length >= 3) commands.push({ cmd: 'midpoint3d', label: pts[0], p1: pts[1], p2: pts[2] });
        break;
      }

      case 'RATIO3D': {
        dimension = '3d';
        const pts = splitPts(args.slice(0, 3).join(' '));
        const t = Number(args[3]);
        if (pts.length >= 3 && Number.isFinite(t)) {
          commands.push({ cmd: 'ratio_point3d', label: pts[0], p1: pts[1], p2: pts[2], t });
        }
        break;
      }

      case 'PROJ3D': {
        dimension = '3d';
        const pts = splitPts(args.join(' '));
        if (pts.length >= 4) commands.push({ cmd: 'projection3d', label: pts[0], from: pts[1], to: [pts[2], pts[3]] });
        break;
      }

      case 'INTERSECT3D': {
        dimension = '3d';
        const pts = splitPts(args.join(' '));
        if (pts.length >= 5) commands.push({ cmd: 'intersect_lines3d', label: pts[0], l1: [pts[1], pts[2]], l2: [pts[3], pts[4]] });
        break;
      }

      case 'INTERSECT_PLANE3D': {
        dimension = '3d';
        const pts = splitPts(args.join(' '));
        if (pts.length >= 6) {
          commands.push({ cmd: 'intersect_line_plane3d', label: pts[0], line: [pts[1], pts[2]], plane: [pts[3], pts[4], pts[5]] });
        }
        break;
      }

      case 'SEGMENT3D': {
        dimension = '3d';
        const seg = pairFromArgs(args[0] || '', args[1]);
        if (seg) commands.push({ cmd: 'segment3d', p1: seg[0], p2: seg[1] });
        break;
      }

      case 'FACE3D': {
        dimension = '3d';
        const pts = splitPts(args.join(' '));
        if (pts.length >= 3) commands.push({ cmd: 'face3d', pointIds: pts, isCrossSection: true });
        break;
      }

      default:
        warnings.push(`Bỏ qua lệnh không nhận diện: ${line}`);
    }
  }

  return { dimension, commands, warnings };
}

export function compileDslToPlan(rawDsl: string, problemText: string, source: ConstructionPlan['source'] = 'manual'): ConstructionPlan {
  const { dimension, commands, warnings } = parseGeometryDsl(rawDsl);
  return compilePlanCommands(dimension, 'Dựng hình từ Lệnh DSL', problemText, commands, source, warnings);
}

/** Human-readable short Vietnamese label for each PlanCommand in the Visual Step Editor. */
export function describeCommandVN(c: PlanCommand): string {
  switch (c.cmd) {
    case 'triangle2d':
      return `Tam giác ${c.labels.join('')} (${c.variant ?? 'acute'})`;
    case 'quad2d':
      return `Tứ giác ${c.labels.join('')} (${c.variant})`;
    case 'circle2d':
      if (c.diameter) return `Đường tròn (${c.center}) đường kính ${c.diameter.join('')}`;
      if (c.circumcircleOf) return `Đường tròn (${c.center}) ngoại tiếp ${c.circumcircleOf.join('')}`;
      if (c.incircleOf) return `Đường tròn (${c.center}) nội tiếp ${c.incircleOf.join('')}`;
      return `Đường tròn (${c.center})`;
    case 'point_on_circle2d':
      return `Điểm ${c.label} thuộc (${c.circleCenter})`;
    case 'point2d':
      return `Điểm ${c.label}(${c.x}, ${c.y})`;
    case 'ratio2d':
      return `Điểm ${c.label}: ${c.p1}${c.label} = ${c.t}·${c.p1}${c.p2}`;
    case 'rotate2d':
      return `Quay ${c.point} quanh ${c.center} góc ${c.angleDeg}° → ${c.label}`;
    case 'midpoint2d':
      return `Trung điểm ${c.label} của ${c.p1}${c.p2}`;
    case 'altitude2d':
      return `Đường cao ${c.from}${c.foot} ⊥ ${c.to.join('')}`;
    case 'perpendicular2d':
      return `Qua ${c.through} kẻ đường ⊥ ${c.to.join('')}`;
    case 'parallel2d':
      return `Qua ${c.through} kẻ đường // ${c.to.join('')}`;
    case 'angle_bisector2d':
      return `Phân giác góc ${c.vertex} → chân ${c.foot ?? ''}`;
    case 'perp_bisector2d':
      return `Trung trực đoạn ${c.p1}${c.p2}`;
    case 'tangent2d':
      return `Tiếp tuyến từ ${c.from} tới (${c.circleCenter})`;
    case 'center_special2d':
      return `${c.kind} ${c.label} của Δ${c.triangle.join('')}`;
    case 'reflection2d':
      return `Đối xứng ${c.label} của ${c.point} qua ${c.acrossPoint ?? c.acrossLine?.join('') ?? ''}`;
    case 'intersect2d': {
      const d1 = c.obj1.kind === 'circle' ? `(${c.obj1.center})` : c.obj1.kind === 'named_line' ? c.obj1.label : `${c.obj1.p1}${c.obj1.p2}`;
      const d2 = c.obj2.kind === 'circle' ? `(${c.obj2.center})` : c.obj2.kind === 'named_line' ? c.obj2.label : `${c.obj2.p1}${c.obj2.p2}`;
      return `Giao điểm ${c.label} = ${d1} ∩ ${d2}`;
    }
    case 'segment2d':
      return `Nối đoạn ${c.p1}${c.p2}${c.dashed ? ' (nét đứt)' : ''}`;
    case 'line2d':
      return `Đường ${c.p1}${c.p2}`;
    case 'right_angle2d':
      return `Ký hiệu góc vuông ${c.p1}${c.vertex}${c.p3}`;
    case 'label2d':
      return c.onSegment ? `Ký hiệu "${c.text}" trên ${c.onSegment.join('')}` : `Chữ "${c.text}"`;
    case 'pyramid3d':
      return `Hình chóp ${c.apex}.${c.base.join('')}`;
    case 'prism3d':
      return `Lăng trụ ${c.bottom.join('')}.${c.top.join('')}`;
    case 'round_solid3d':
      return `Khối ${c.variant} tâm ${c.center}`;
    case 'midpoint3d':
      return `Trung điểm ${c.label} của ${c.p1}${c.p2}`;
    case 'ratio_point3d':
      return `Điểm ${c.label} chia ${c.p1}${c.p2} (t=${c.t.toFixed(2)})`;
    case 'centroid3d':
      return `Trọng tâm ${c.label} của ${c.points.join('')}`;
    case 'projection3d':
      return `Hình chiếu ${c.label} của ${c.from} lên ${c.to.join('')}`;
    case 'intersect_lines3d':
      return `Giao điểm ${c.label} = ${c.l1.join('')} ∩ ${c.l2.join('')}`;
    case 'intersect_line_plane3d':
      return `Giao điểm ${c.label} = ${c.line.join('')} ∩ (${c.plane.join('')})`;
    case 'segment3d':
      return `Nối cạnh ${c.p1}${c.p2}`;
    case 'face3d':
      return `Mặt (${c.pointIds.join('')})`;
  }
}

export function commandsToDsl(commands: PlanCommand[]): string {
  return commands
    .map((c) => {
      switch (c.cmd) {
        case 'triangle2d':
          return `TRIANGLE(${c.labels.join(', ')}, ${c.variant ?? 'acute'})`;
        case 'quad2d':
          return `QUAD(${c.labels.join(', ')}, ${c.variant}${c.circleLabel ? `, ${c.circleLabel}` : ''})`;
        case 'circle2d':
          if (c.diameter) return `DIAMETER(${c.center}, ${c.diameter[0]}, ${c.diameter[1]})`;
          if (c.circumcircleOf) return `CIRCUMCIRCLE(${c.center}, ${c.circumcircleOf.join(', ')})`;
          if (c.incircleOf) return `INCIRCLE(${c.center}, ${c.incircleOf.join(', ')})`;
          if (c.through) return `CIRCLE_THROUGH(${c.center}, ${c.through})`;
          return `CIRCLE(${c.center}, ${c.radius ?? 3.2})`;
        case 'point_on_circle2d':
          return `ON_CIRCLE(${c.label}, ${c.circleCenter}, ${Math.round(c.angleDeg)})`;
        case 'point2d':
          return `POINT(${c.label}, ${c.x}, ${c.y})`;
        case 'ratio2d':
          return `RATIO(${c.label}, ${c.p1}, ${c.p2}, ${c.t})`;
        case 'rotate2d':
          return `ROTATE(${c.label}, ${c.point}, ${c.center}, ${c.angleDeg})`;
        case 'midpoint2d':
          return `MIDPOINT(${c.label}, ${c.p1}, ${c.p2})`;
        case 'altitude2d':
          return `ALTITUDE(${c.foot}, ${c.from}, ${c.to[0]}, ${c.to[1]})`;
        case 'perpendicular2d':
          return `PERP(${c.through}, ${c.to[0]}, ${c.to[1]}${c.lineLabel ? `, ${c.lineLabel}` : ''})`;
        case 'parallel2d':
          return `PARALLEL(${c.through}, ${c.to[0]}, ${c.to[1]})`;
        case 'angle_bisector2d':
          return `BISECTOR(${c.foot ?? 'D'}, ${c.vertex}, ${c.p1}, ${c.p3})`;
        case 'perp_bisector2d':
          return `PERP_BISECTOR(${c.p1}, ${c.p2})`;
        case 'tangent2d':
          return c.atPoint
            ? `TANGENT_AT(${c.from}, ${c.circleCenter})`
            : `TANGENT(${c.from}, ${c.circleCenter}${c.touchPoints ? `, ${c.touchPoints.join(', ')}` : ''})`;
        case 'center_special2d':
          return `${c.kind.toUpperCase()}(${c.label}, ${c.triangle.join(', ')})`;
        case 'reflection2d':
          return `REFLECT(${c.label}, ${c.point}, ${c.acrossPoint ?? c.acrossLine?.join(', ') ?? ''})`;
        case 'intersect2d':
          if (c.obj1.kind === 'line' && c.obj2.kind === 'line') {
            return `INTERSECT(${c.label}, ${c.obj1.p1}, ${c.obj1.p2}, ${c.obj2.p1}, ${c.obj2.p2})`;
          }
          if (c.obj1.kind === 'line' && c.obj2.kind === 'circle') {
            return `INTERSECT_CIRCLE(${c.label}, ${c.obj1.p1}, ${c.obj1.p2}, ${c.obj2.center}${c.excludeLabel ? `, ${c.excludeLabel}` : ''})`;
          }
          if (c.obj1.kind === 'circle' && c.obj2.kind === 'circle') {
            return `INTERSECT_CC(${c.label}, ${c.obj1.center}, ${c.obj2.center}, ${c.branch ?? 0})`;
          }
          if (c.obj1.kind === 'named_line' && c.obj2.kind === 'line') {
            return `INTERSECT_NAMED(${c.label}, ${c.obj1.label}, ${c.obj2.p1}, ${c.obj2.p2})`;
          }
          return '';
        case 'segment2d':
          return `SEGMENT(${c.p1}, ${c.p2}${c.dashed ? ', dashed' : ''})`;
        case 'line2d':
          return `LINE(${c.p1}, ${c.p2}, ${c.mode ?? 'line'})`;
        case 'right_angle2d':
          return `RIGHT_ANGLE(${c.p1}, ${c.vertex}, ${c.p3})`;
        case 'pyramid3d':
          return `PYRAMID(${c.apex}, ${c.base.join('')}, ${c.baseType}, ${c.heightMode})`;
        case 'prism3d':
          return `PRISM(${c.bottom.join('')}, ${c.top.join('')}, ${c.isRight})`;
        case 'midpoint3d':
          return `MIDPOINT3D(${c.label}, ${c.p1}, ${c.p2})`;
        case 'ratio_point3d':
          return `RATIO3D(${c.label}, ${c.p1}, ${c.p2}, ${c.t})`;
        case 'projection3d':
          return `PROJ3D(${c.label}, ${c.from}, ${c.to[0]}, ${c.to[1]})`;
        case 'intersect_lines3d':
          return `INTERSECT3D(${c.label}, ${c.l1[0]}, ${c.l1[1]}, ${c.l2[0]}, ${c.l2[1]})`;
        case 'intersect_line_plane3d':
          return `INTERSECT_PLANE3D(${c.label}, ${c.line[0]}, ${c.line[1]}, ${c.plane.join('')})`;
        case 'segment3d':
          return `SEGMENT3D(${c.p1}, ${c.p2})`;
        case 'face3d':
          return `FACE3D(${c.pointIds.join(', ')})`;
        default:
          return '';
      }
    })
    .filter(Boolean)
    .join('\n');
}
