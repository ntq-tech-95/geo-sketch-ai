import { GeoObject3D, Vec3 } from './types';

const EPS = 1e-7;

export function add3(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

export function sub3(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

export function scale3(v: Vec3, s: number): Vec3 {
  return { x: v.x * s, y: v.y * s, z: v.z * s };
}

export function dot3(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function cross3(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

export function len3(v: Vec3): number {
  return Math.hypot(v.x, v.y, v.z);
}

export function norm3(v: Vec3): Vec3 | null {
  const l = len3(v);
  if (l < EPS) return null;
  return { x: v.x / l, y: v.y / l, z: v.z / l };
}

export function evaluateScene3D(objects: GeoObject3D[]): Map<string, Vec3> {
  const points = new Map<string, Vec3>();
  const byId = new Map(objects.map((o) => [o.id, o]));
  const visited = new Set<string>();
  const visiting = new Set<string>();

  const getDeps = (obj: GeoObject3D): string[] => {
    if (obj.type !== 'point3d') return [];
    const d = obj.def;
    switch (d.kind) {
      case 'free':
        return [];
      case 'midpoint':
      case 'ratio':
        return [d.p1, d.p2];
      case 'centroid':
        return [d.p1, d.p2, d.p3];
      case 'centroid4':
        return [d.p1, d.p2, d.p3, d.p4];
      case 'projection_line':
        return [d.pointId, d.a, d.b];
      case 'intersection_lines':
        return [d.a1, d.a2, d.b1, d.b2];
      case 'intersection_line_plane':
        return [d.l1, d.l2, d.p1, d.p2, d.p3];
    }
  };

  const resolve = (id: string) => {
    if (visited.has(id) || visiting.has(id)) return;
    const obj = byId.get(id);
    if (!obj || obj.type !== 'point3d') return;
    visiting.add(id);
    for (const dep of getDeps(obj)) resolve(dep);
    visiting.delete(id);
    visited.add(id);

    const d = obj.def;
    if (d.kind === 'free') {
      points.set(id, { x: d.x, y: d.y, z: d.z });
    } else if (d.kind === 'midpoint') {
      const a = points.get(d.p1);
      const b = points.get(d.p2);
      if (a && b) points.set(id, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 });
    } else if (d.kind === 'ratio') {
      const a = points.get(d.p1);
      const b = points.get(d.p2);
      if (a && b) {
        points.set(id, {
          x: a.x + d.t * (b.x - a.x),
          y: a.y + d.t * (b.y - a.y),
          z: a.z + d.t * (b.z - a.z),
        });
      }
    } else if (d.kind === 'centroid') {
      const a = points.get(d.p1);
      const b = points.get(d.p2);
      const c = points.get(d.p3);
      if (a && b && c) {
        points.set(id, {
          x: (a.x + b.x + c.x) / 3,
          y: (a.y + b.y + c.y) / 3,
          z: (a.z + b.z + c.z) / 3,
        });
      }
    } else if (d.kind === 'centroid4') {
      const a = points.get(d.p1);
      const b = points.get(d.p2);
      const c = points.get(d.p3);
      const e = points.get(d.p4);
      if (a && b && c && e) {
        points.set(id, {
          x: (a.x + b.x + c.x + e.x) / 4,
          y: (a.y + b.y + c.y + e.y) / 4,
          z: (a.z + b.z + c.z + e.z) / 4,
        });
      }
    } else if (d.kind === 'projection_line') {
      const p = points.get(d.pointId);
      const a = points.get(d.a);
      const b = points.get(d.b);
      if (p && a && b) {
        const ab = sub3(b, a);
        const ab2 = dot3(ab, ab);
        if (ab2 > EPS) {
          const t = dot3(sub3(p, a), ab) / ab2;
          points.set(id, add3(a, scale3(ab, t)));
        }
      }
    } else if (d.kind === 'intersection_lines') {
      const a1 = points.get(d.a1);
      const a2 = points.get(d.a2);
      const b1 = points.get(d.b1);
      const b2 = points.get(d.b2);
      if (a1 && a2 && b1 && b2) {
        const u = sub3(a2, a1);
        const v = sub3(b2, b1);
        const w = sub3(a1, b1);
        const a = dot3(u, u);
        const b = dot3(u, v);
        const c = dot3(v, v);
        const dd = dot3(u, w);
        const e = dot3(v, w);
        const denom = a * c - b * b;
        if (Math.abs(denom) > EPS) {
          const sc = (b * e - c * dd) / denom;
          const tc = (a * e - b * dd) / denom;
          const pA = add3(a1, scale3(u, sc));
          const pB = add3(b1, scale3(v, tc));
          points.set(id, scale3(add3(pA, pB), 0.5));
        }
      }
    } else if (d.kind === 'intersection_line_plane') {
      const l1 = points.get(d.l1);
      const l2 = points.get(d.l2);
      const p1 = points.get(d.p1);
      const p2 = points.get(d.p2);
      const p3 = points.get(d.p3);
      if (l1 && l2 && p1 && p2 && p3) {
        const normal = cross3(sub3(p2, p1), sub3(p3, p1));
        const dir = sub3(l2, l1);
        const denom = dot3(normal, dir);
        if (Math.abs(denom) > EPS) {
          const t = dot3(normal, sub3(p1, l1)) / denom;
          points.set(id, add3(l1, scale3(dir, t)));
        }
      }
    }
  };

  for (const obj of objects) {
    if (obj.type === 'point3d') resolve(obj.id);
  }
  return points;
}
