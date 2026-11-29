import { dist, dot, normalize, sub } from '../engine2d/math';
import { GeoObject2D, Scene2DEvaluation } from '../engine2d/types';
import { PracticeRule } from './samples';

export interface PracticeCheckItemResult {
  label: string;
  passed: boolean;
}

export interface PracticeGradeResult {
  score: number;
  maxScore: number;
  items: PracticeCheckItemResult[];
}

function evaluateRule(
  rule: PracticeRule['kind'],
  objects: GeoObject2D[],
  evalScene: Scene2DEvaluation
): boolean {
  const lines = objects.filter((o): o is Extract<GeoObject2D, { type: 'line' }> => o.type === 'line' && o.visible);
  const points = objects.filter((o): o is Extract<GeoObject2D, { type: 'point' }> => o.type === 'point' && o.visible);
  const circles = objects.filter((o): o is Extract<GeoObject2D, { type: 'circle' }> => o.type === 'circle' && o.visible);
  const polygons = objects.filter((o) => o.type === 'polygon' && o.visible);

  switch (rule) {
    case 'has_segment':
      return lines.some((l) => l.def.kind === 'segment');

    case 'has_triangle': {
      if (polygons.some((p) => p.type === 'polygon' && p.pointIds.length >= 3)) return true;
      const segs = lines.filter((l) => l.def.kind === 'segment');
      return segs.length >= 3;
    }

    case 'has_quad': {
      if (polygons.some((p) => p.type === 'polygon' && p.pointIds.length >= 4)) return true;
      const segs = lines.filter((l) => l.def.kind === 'segment');
      return segs.length >= 4;
    }

    case 'has_circle':
      return circles.some((c) => evalScene.circles.get(c.id)?.valid);

    case 'has_midpoint': {
      if (points.some((p) => p.def.kind === 'midpoint')) return true;
      // Also detect geometric midpoint of any segment
      for (const l of lines) {
        const el = evalScene.lines.get(l.id);
        if (!el?.valid || el.mode !== 'segment' || !el.end) continue;
        const midX = (el.origin.x + el.end.x) / 2;
        const midY = (el.origin.y + el.end.y) / 2;
        for (const p of points) {
          const ep = evalScene.points.get(p.id);
          if (ep?.valid && dist(ep.pos, { x: midX, y: midY }) < 0.12) return true;
        }
      }
      return false;
    }

    case 'has_perpendicular': {
      if (
        lines.some((l) => l.def.kind === 'perpendicular' || l.def.kind === 'perpendicular_bisector') ||
        points.some((p) => p.def.kind === 'projection' || p.def.kind === 'orthocenter')
      ) {
        return true;
      }
      // Geometric check: any two evaluated lines/segments orthogonal within ~3°
      const evalLines = lines
        .map((l) => evalScene.lines.get(l.id))
        .filter((x): x is NonNullable<typeof x> => Boolean(x?.valid));
      for (let i = 0; i < evalLines.length; i++) {
        for (let j = i + 1; j < evalLines.length; j++) {
          if (Math.abs(dot(evalLines[i].dir, evalLines[j].dir)) < 0.05) return true;
        }
      }
      return false;
    }

    case 'has_parallel': {
      if (lines.some((l) => l.def.kind === 'parallel')) return true;
      const evalLines = lines
        .map((l) => evalScene.lines.get(l.id))
        .filter((x): x is NonNullable<typeof x> => Boolean(x?.valid));
      for (let i = 0; i < evalLines.length; i++) {
        for (let j = i + 1; j < evalLines.length; j++) {
          const d = Math.abs(dot(evalLines[i].dir, evalLines[j].dir));
          if (d > 0.996) {
            // ensure not collinear
            const diff = normalize(sub(evalLines[j].origin, evalLines[i].origin));
            if (diff && Math.abs(dot(diff, evalLines[i].dir)) < 0.98) return true;
          }
        }
      }
      return false;
    }

    case 'has_bisector':
      return lines.some((l) => l.def.kind === 'angle_bisector');

    case 'has_tangent':
      return lines.some((l) => l.def.kind === 'tangent_at' || l.def.kind === 'tangent_from');

    case 'has_intersection':
      return points.some((p) => p.def.kind === 'intersection');

    case 'has_angle':
      return objects.some((o) => o.type === 'angle' && o.visible);
  }
}

export function checkPracticeConstruction(
  rules: PracticeRule[] | undefined,
  objects: GeoObject2D[],
  evalScene: Scene2DEvaluation
): PracticeGradeResult {
  const effectiveRules: PracticeRule[] =
    rules && rules.length > 0
      ? rules
      : [
          { kind: 'has_segment', label: 'Có dựng các đoạn thẳng cơ bản' },
          { kind: 'has_perpendicular', label: 'Có yếu tố vuông góc (nếu đề yêu cầu)' },
        ];

  const items = effectiveRules.map((r) => ({
    label: r.label,
    passed: evaluateRule(r.kind, objects, evalScene),
  }));

  const passedCount = items.filter((i) => i.passed).length;
  const score = Math.round((passedCount / items.length) * 10);

  return {
    score,
    maxScore: 10,
    items,
  };
}
