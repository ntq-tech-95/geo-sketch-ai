import { ConstructionStep, GeoObject2D } from '../engine2d/types';
import { GeoObject3D } from '../engine3d/types';

export interface ConstructionPlan {
  dimension: '2d' | '3d';
  title: string;
  problemText: string;
  source: 'offline' | 'gemini' | 'sample' | 'manual';
  objects2d: GeoObject2D[];
  objects3d: GeoObject3D[];
  steps: ConstructionStep[];
  commands?: PlanCommand[];
  warnings: string[];
}

export type PlanCommand =
  | {
      cmd: 'triangle2d';
      labels: [string, string, string];
      variant?: 'acute' | 'right_at_first' | 'isosceles' | 'equilateral';
      inscribedIn?: string;
      stepTitle?: string;
      explanation?: string;
    }
  | {
      cmd: 'quad2d';
      labels: [string, string, string, string];
      variant: 'square' | 'rectangle' | 'parallelogram' | 'rhombus' | 'trapezoid_right' | 'trapezoid_isosceles' | 'cyclic' | 'general';
      circleLabel?: string;
      obtuseFirst?: boolean;
      stepTitle?: string;
      explanation?: string;
    }
  | {
      cmd: 'circle2d';
      center: string;
      through?: string;
      radius?: number;
      diameter?: [string, string];
      circumcircleOf?: [string, string, string];
      incircleOf?: [string, string, string];
      stepTitle?: string;
      explanation?: string;
    }
  | {
      cmd: 'point_on_circle2d';
      label: string;
      circleCenter: string;
      angleDeg: number;
      stepTitle?: string;
      explanation?: string;
    }
  | {
      cmd: 'point2d';
      label: string;
      x: number;
      y: number;
      stepTitle?: string;
      explanation?: string;
    }
  | {
      cmd: 'ratio2d';
      label: string;
      p1: string;
      p2: string;
      t: number;
      stepTitle?: string;
      explanation?: string;
    }
  | {
      cmd: 'rotate2d';
      label: string;
      point: string;
      center: string;
      angleDeg: number;
      stepTitle?: string;
      explanation?: string;
    }
  | {
      cmd: 'segment2d';
      p1: string;
      p2: string;
      dashed?: boolean;
      color?: string;
      stepTitle?: string;
      explanation?: string;
    }
  | {
      cmd: 'line2d';
      p1: string;
      p2: string;
      mode?: 'line' | 'ray';
      dashed?: boolean;
      stepTitle?: string;
      explanation?: string;
    }
  | {
      cmd: 'midpoint2d';
      label: string;
      p1: string;
      p2: string;
      stepTitle?: string;
      explanation?: string;
    }
  | {
      cmd: 'altitude2d';
      from: string;
      to: [string, string];
      foot: string;
      stepTitle?: string;
      explanation?: string;
    }
  | {
      cmd: 'perpendicular2d';
      through: string;
      to: [string, string];
      foot?: string;
      lineLabel?: string;
      stepTitle?: string;
      explanation?: string;
    }
  | {
      cmd: 'parallel2d';
      through: string;
      to: [string, string];
      lineLabel?: string;
      stepTitle?: string;
      explanation?: string;
    }
  | {
      cmd: 'angle_bisector2d';
      p1: string;
      vertex: string;
      p3: string;
      intersectOpposite?: boolean;
      foot?: string;
      stepTitle?: string;
      explanation?: string;
    }
  | {
      cmd: 'perp_bisector2d';
      p1: string;
      p2: string;
      lineLabel?: string;
      stepTitle?: string;
      explanation?: string;
    }
  | {
      cmd: 'tangent2d';
      from: string;
      circleCenter: string;
      touchPoints?: [string, string] | [string];
      atPoint?: boolean;
      lineLabel?: string;
      stepTitle?: string;
      explanation?: string;
    }
  | {
      cmd: 'center_special2d';
      kind: 'orthocenter' | 'centroid' | 'circumcenter' | 'incenter';
      label: string;
      triangle: [string, string, string];
      stepTitle?: string;
      explanation?: string;
    }
  | {
      cmd: 'reflection2d';
      label: string;
      point: string;
      acrossPoint?: string;
      acrossLine?: [string, string];
      stepTitle?: string;
      explanation?: string;
    }
  | {
      cmd: 'intersect2d';
      label: string;
      obj1: { kind: 'line'; p1: string; p2: string } | { kind: 'named_line'; label: string } | { kind: 'circle'; center: string };
      obj2: { kind: 'line'; p1: string; p2: string } | { kind: 'named_line'; label: string } | { kind: 'circle'; center: string };
      excludeLabel?: string;
      branch?: 0 | 1;
      stepTitle?: string;
      explanation?: string;
    }
  | {
      cmd: 'right_angle2d';
      p1: string;
      vertex: string;
      p3: string;
      stepTitle?: string;
      explanation?: string;
    }
  | {
      cmd: 'label2d';
      text: string;
      onSegment?: [string, string];
      pos?: [number, number];
      color?: string;
      stepTitle?: string;
      explanation?: string;
    }
  | {
      cmd: 'pyramid3d';
      apex: string;
      base: string[];
      baseType: 'square' | 'rectangle' | 'parallelogram' | 'rhombus' | 'triangle' | 'right_triangle' | 'equilateral_triangle' | 'trapezoid_right';
      heightMode: 'perp_first' | 'regular_center' | 'slanted';
      baseCenterLabel?: string;
      stepTitle?: string;
      explanation?: string;
    }
  | {
      cmd: 'prism3d';
      bottom: string[];
      top: string[];
      isRight: boolean;
      baseType?: 'triangle' | 'square' | 'rectangle';
      stepTitle?: string;
      explanation?: string;
    }
  | {
      cmd: 'round_solid3d';
      variant: 'cone' | 'cylinder' | 'sphere';
      center: string;
      apexOrTop?: string;
      stepTitle?: string;
      explanation?: string;
    }
  | {
      cmd: 'midpoint3d';
      label: string;
      p1: string;
      p2: string;
      stepTitle?: string;
      explanation?: string;
    }
  | {
      cmd: 'ratio_point3d';
      label: string;
      p1: string;
      p2: string;
      t: number;
      stepTitle?: string;
      explanation?: string;
    }
  | {
      cmd: 'centroid3d';
      label: string;
      points: string[];
      stepTitle?: string;
      explanation?: string;
    }
  | {
      cmd: 'projection3d';
      label: string;
      from: string;
      to: [string, string];
      stepTitle?: string;
      explanation?: string;
    }
  | {
      cmd: 'intersect_lines3d';
      label: string;
      l1: [string, string];
      l2: [string, string];
      stepTitle?: string;
      explanation?: string;
    }
  | {
      cmd: 'intersect_line_plane3d';
      label: string;
      line: [string, string];
      plane: [string, string, string];
      stepTitle?: string;
      explanation?: string;
    }
  | {
      cmd: 'segment3d';
      p1: string;
      p2: string;
      dashed?: 'auto' | 'always' | 'never';
      color?: string;
      stepTitle?: string;
      explanation?: string;
    }
  | {
      cmd: 'face3d';
      pointIds: string[];
      isCrossSection?: boolean;
      color?: string;
      stepTitle?: string;
      explanation?: string;
    };

export interface RawAIPlanResponse {
  dimension: '2d' | '3d';
  title: string;
  commands: PlanCommand[];
  warnings?: string[];
}
