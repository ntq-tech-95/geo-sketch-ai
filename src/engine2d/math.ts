import { Vec2 } from './types';

export const EPS = 1e-7;

export function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function add(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x + b.x, y: a.y + b.y };
}

export function sub(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x - b.x, y: a.y - b.y };
}

export function scale(v: Vec2, s: number): Vec2 {
  return { x: v.x * s, y: v.y * s };
}

export function dot(a: Vec2, b: Vec2): number {
  return a.x * b.x + a.y * b.y;
}

export function cross(a: Vec2, b: Vec2): number {
  return a.x * b.y - a.y * b.x;
}

export function normalize(v: Vec2): Vec2 | null {
  const len = Math.hypot(v.x, v.y);
  if (len < EPS) return null;
  return { x: v.x / len, y: v.y / len };
}

export function perp(v: Vec2): Vec2 {
  return { x: -v.y, y: v.x };
}

export function projectPointOnLine(p: Vec2, origin: Vec2, dir: Vec2): { point: Vec2; t: number } {
  const t = dot(sub(p, origin), dir);
  return { point: add(origin, scale(dir, t)), t };
}

export function distPointToLine(p: Vec2, origin: Vec2, dir: Vec2): number {
  return Math.abs(cross(sub(p, origin), dir));
}

export function distPointToSegment(p: Vec2, a: Vec2, b: Vec2): number {
  const ab = sub(b, a);
  const len2 = dot(ab, ab);
  if (len2 < EPS * EPS) return dist(p, a);
  const t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / len2));
  const proj = add(a, scale(ab, t));
  return dist(p, proj);
}

export function intersectLines(
  o1: Vec2,
  d1: Vec2,
  o2: Vec2,
  d2: Vec2
): { point: Vec2; t1: number; t2: number } | null {
  const denom = cross(d1, d2);
  if (Math.abs(denom) < EPS) return null;
  const diff = sub(o2, o1);
  const t1 = cross(diff, d2) / denom;
  const t2 = cross(diff, d1) / denom;
  return {
    point: add(o1, scale(d1, t1)),
    t1,
    t2,
  };
}

export function intersectLineCircle(
  origin: Vec2,
  dir: Vec2,
  center: Vec2,
  radius: number
): { point: Vec2; t: number }[] {
  if (radius < EPS) return [];
  const oc = sub(origin, center);
  const b = dot(oc, dir);
  const c = dot(oc, oc) - radius * radius;
  const disc = b * b - c;
  if (disc < -EPS) return [];
  if (Math.abs(disc) <= EPS) {
    const t = -b;
    return [{ point: add(origin, scale(dir, t)), t }];
  }
  const sq = Math.sqrt(disc);
  const t1 = -b - sq;
  const t2 = -b + sq;
  return [
    { point: add(origin, scale(dir, t1)), t: t1 },
    { point: add(origin, scale(dir, t2)), t: t2 },
  ];
}

export function intersectCircles(
  c1: Vec2,
  r1: number,
  c2: Vec2,
  r2: number
): Vec2[] {
  const d = dist(c1, c2);
  if (d < EPS || d > r1 + r2 + EPS || d < Math.abs(r1 - r2) - EPS) {
    return [];
  }
  const a = (r1 * r1 - r2 * r2 + d * d) / (2 * d);
  const h2 = Math.max(0, r1 * r1 - a * a);
  const h = Math.sqrt(h2);
  const dir = normalize(sub(c2, c1));
  if (!dir) return [];
  const p = add(c1, scale(dir, a));
  if (h < EPS) return [p];
  const n = perp(dir);
  return [add(p, scale(n, h)), sub(p, scale(n, h))];
}

export function circumcenterOf(a: Vec2, b: Vec2, c: Vec2): { center: Vec2; radius: number } | null {
  const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
  if (Math.abs(d) < EPS) return null;
  const a2 = a.x * a.x + a.y * a.y;
  const b2 = b.x * b.x + b.y * b.y;
  const c2 = c.x * c.x + c.y * c.y;
  const ux = (a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / d;
  const uy = (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / d;
  const center = { x: ux, y: uy };
  return { center, radius: dist(center, a) };
}

export function incenterOf(a: Vec2, b: Vec2, c: Vec2): { center: Vec2; radius: number } | null {
  const la = dist(b, c);
  const lb = dist(a, c);
  const lc = dist(a, b);
  const perim = la + lb + lc;
  if (perim < EPS) return null;
  const center = {
    x: (la * a.x + lb * b.x + lc * c.x) / perim,
    y: (la * a.y + lb * b.y + lc * c.y) / perim,
  };
  const area = Math.abs(cross(sub(b, a), sub(c, a))) / 2;
  const radius = (2 * area) / perim;
  if (radius < EPS) return null;
  return { center, radius };
}

export function orthocenterOf(a: Vec2, b: Vec2, c: Vec2): Vec2 | null {
  const bc = normalize(sub(c, b));
  const ac = normalize(sub(c, a));
  if (!bc || !ac) return null;
  const h1Dir = perp(bc);
  const h2Dir = perp(ac);
  const res = intersectLines(a, h1Dir, b, h2Dir);
  return res ? res.point : null;
}

export function angleBetweenDeg(a: Vec2, vertex: Vec2, c: Vec2): number {
  const v1 = normalize(sub(a, vertex));
  const v2 = normalize(sub(c, vertex));
  if (!v1 || !v2) return 0;
  const cos = Math.max(-1, Math.min(1, dot(v1, v2)));
  return (Math.acos(cos) * 180) / Math.PI;
}

export function rotateAround(p: Vec2, center: Vec2, angleDeg: number): Vec2 {
  const rad = (angleDeg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const dx = p.x - center.x;
  const dy = p.y - center.y;
  return {
    x: center.x + dx * c - dy * s,
    y: center.y + dx * s + dy * c,
  };
}
