export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Style3D {
  color: string;
  strokeWidth?: number;
  dashed?: 'auto' | 'always' | 'never';
  fillAlpha?: number;
  showLabel?: boolean;
}

export type Point3DDef =
  | { kind: 'free'; x: number; y: number; z: number }
  | { kind: 'midpoint'; p1: string; p2: string }
  | { kind: 'ratio'; p1: string; p2: string; t: number }
  | { kind: 'centroid'; p1: string; p2: string; p3: string }
  | { kind: 'centroid4'; p1: string; p2: string; p3: string; p4: string }
  | { kind: 'projection_line'; pointId: string; a: string; b: string }
  | { kind: 'intersection_lines'; a1: string; a2: string; b1: string; b2: string }
  | { kind: 'intersection_line_plane'; l1: string; l2: string; p1: string; p2: string; p3: string };

export type GeoObject3D =
  | {
      id: string;
      type: 'point3d';
      label: string;
      def: Point3DDef;
      style: Style3D;
      visible: boolean;
      stepIndex: number;
    }
  | {
      id: string;
      type: 'segment3d';
      label: string;
      p1: string;
      p2: string;
      style: Style3D;
      visible: boolean;
      stepIndex: number;
    }
  | {
      id: string;
      type: 'face3d';
      label: string;
      pointIds: string[];
      isCrossSection?: boolean;
      style: Style3D;
      visible: boolean;
      stepIndex: number;
    }
  | {
      id: string;
      type: 'sphere3d';
      label: string;
      centerId: string;
      radius: number;
      style: Style3D;
      visible: boolean;
      stepIndex: number;
    }
  | {
      id: string;
      type: 'cone_cylinder3d';
      label: string;
      variant: 'cone' | 'cylinder';
      bottomCenterId: string;
      topCenterId: string;
      radius: number;
      style: Style3D;
      visible: boolean;
      stepIndex: number;
    }
  | {
      id: string;
      type: 'right_angle3d';
      label: string;
      p1: string;
      vertex: string;
      p3: string;
      style: Style3D;
      visible: boolean;
      stepIndex: number;
    };

export interface Camera3D {
  yaw: number;   // radians around Z
  pitch: number; // radians elevation
  zoom: number;  // pixels per world unit
  panX: number;
  panY: number;
}
