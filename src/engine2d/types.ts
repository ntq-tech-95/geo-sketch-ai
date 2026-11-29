export interface Vec2 {
  x: number;
  y: number;
}

export interface Style2D {
  color: string;
  strokeWidth?: number;
  dashed?: boolean;
  fillAlpha?: number;
  showLabel?: boolean;
  labelOffset?: Vec2;
  pointRadius?: number;
  tickCount?: 0 | 1 | 2 | 3;
  arcCount?: 1 | 2 | 3;
}

export type Point2DDef =
  | { kind: 'free'; x: number; y: number }
  | { kind: 'on_line'; lineId: string; t: number }
  | { kind: 'on_circle'; circleId: string; angle: number }
  | { kind: 'midpoint'; p1: string; p2: string }
  | { kind: 'ratio'; p1: string; p2: string; t: number }
  | { kind: 'projection'; pointId: string; lineId: string }
  | { kind: 'intersection'; obj1: string; obj2: string; branch: 0 | 1; excludePointId?: string }
  | { kind: 'circumcenter'; p1: string; p2: string; p3: string }
  | { kind: 'incenter'; p1: string; p2: string; p3: string }
  | { kind: 'orthocenter'; p1: string; p2: string; p3: string }
  | { kind: 'centroid'; p1: string; p2: string; p3: string }
  | { kind: 'reflection_point'; pointId: string; centerId: string }
  | { kind: 'reflection_line'; pointId: string; lineId: string }
  | { kind: 'rotate'; pointId: string; centerId: string; angleDeg: number };

export type Line2DDef =
  | { kind: 'segment'; p1: string; p2: string }
  | { kind: 'line'; p1: string; p2: string }
  | { kind: 'ray'; p1: string; p2: string }
  | { kind: 'perpendicular'; pointId: string; lineId: string }
  | { kind: 'parallel'; pointId: string; lineId: string }
  | { kind: 'perpendicular_bisector'; p1: string; p2: string }
  | { kind: 'angle_bisector'; p1: string; vertex: string; p3: string }
  | { kind: 'tangent_at'; pointId: string; circleId: string }
  | { kind: 'tangent_from'; pointId: string; circleId: string; branch: 0 | 1 };

export type Circle2DDef =
  | { kind: 'center_point'; centerId: string; throughId: string }
  | { kind: 'center_radius'; centerId: string; radius: number }
  | { kind: 'circumcircle'; p1: string; p2: string; p3: string }
  | { kind: 'incircle'; p1: string; p2: string; p3: string }
  | { kind: 'diameter'; p1: string; p2: string };

export type GeoObject2D =
  | {
      id: string;
      type: 'point';
      label: string;
      def: Point2DDef;
      style: Style2D;
      visible: boolean;
      stepIndex: number;
    }
  | {
      id: string;
      type: 'line';
      label: string;
      def: Line2DDef;
      style: Style2D;
      visible: boolean;
      stepIndex: number;
    }
  | {
      id: string;
      type: 'circle';
      label: string;
      def: Circle2DDef;
      style: Style2D;
      visible: boolean;
      stepIndex: number;
    }
  | {
      id: string;
      type: 'polygon';
      label: string;
      pointIds: string[];
      style: Style2D;
      visible: boolean;
      stepIndex: number;
    }
  | {
      id: string;
      type: 'angle';
      label: string;
      p1: string;
      vertex: string;
      p3: string;
      isRightAngle?: boolean;
      showMeasure?: boolean;
      style: Style2D;
      visible: boolean;
      stepIndex: number;
    }
  | {
      id: string;
      type: 'locus';
      label: string;
      targetPointId: string;
      driverPointId: string;
      style: Style2D;
      visible: boolean;
      stepIndex: number;
    }
  | {
      id: string;
      type: 'text';
      label: string;
      text: string;
      pos?: Vec2;
      attachSegment?: { p1: string; p2: string; offset?: number };
      fontSize?: number;
      style: Style2D;
      visible: boolean;
      stepIndex: number;
    };

export interface EvaluatedPoint {
  pos: Vec2;
  valid: boolean;
}

export interface EvaluatedLine {
  origin: Vec2;
  dir: Vec2; // unit direction vector
  end?: Vec2; // present for segment
  mode: 'segment' | 'line' | 'ray';
  valid: boolean;
}

export interface EvaluatedCircle {
  center: Vec2;
  radius: number;
  valid: boolean;
}

export interface Scene2DEvaluation {
  points: Map<string, EvaluatedPoint>;
  lines: Map<string, EvaluatedLine>;
  circles: Map<string, EvaluatedCircle>;
  loci: Map<string, Vec2[]>;
}

export interface ConstructionStep {
  id: string;
  index: number;
  title: string;
  explanation: string;
  objectIds: string[];
  toolHint?: 'pencil' | 'ruler' | 'compass' | 'protractor' | 'angle_protractor' | 'ai';
}

export interface ViewTransform2D {
  panX: number; // screen px of world (0,0)
  panY: number; // screen px of world (0,0)
  zoom: number; // px per math unit
}

export type Tool2D =
  | 'select'
  | 'pan'
  | 'point'
  | 'segment'
  | 'line'
  | 'ray'
  | 'circle_cp'
  | 'polygon'
  | 'midpoint'
  | 'perpendicular'
  | 'parallel'
  | 'perpendicular_bisector'
  | 'angle_bisector'
  | 'tangent'
  | 'intersect'
  | 'angle'
  | 'locus'
  | 'equal_mark'
  | 'text_note';
