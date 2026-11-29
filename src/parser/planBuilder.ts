import { evaluateScene2D } from '../engine2d/solver';
import { ConstructionStep, GeoObject2D } from '../engine2d/types';
import { GeoObject3D } from '../engine3d/types';
import { ConstructionPlan, PlanCommand } from './types';

const PALETTE = {
  primary: '#38bdf8',
  point: '#f8fafc',
  accent: '#fbbf24',
  secondary: '#34d399',
  purple: '#c084fc',
  rose: '#fb7185',
  circle: '#60a5fa',
  aux: '#94a3b8',
};

export function compilePlanCommands(
  dimension: '2d' | '3d',
  title: string,
  problemText: string,
  commands: PlanCommand[],
  source: ConstructionPlan['source'],
  initialWarnings: string[] = []
): ConstructionPlan {
  const objects2d: GeoObject2D[] = [];
  const objects3d: GeoObject3D[] = [];
  const steps: ConstructionStep[] = [];
  const warnings: string[] = [...initialWarnings];

  const point2dIds = new Map<string, string>(); // label -> id
  const line2dByPair = new Map<string, string>(); // "A|B" -> id
  const infiniteLineByPair = new Map<string, string>(); // "A|B" -> hidden infinite line id for intersections
  const line2dByLabel = new Map<string, string>(); // "d" -> id
  const circle2dByCenter = new Map<string, string>(); // "O" -> id

  const point3dIds = new Map<string, string>(); // label -> id
  const segment3dPairs = new Set<string>();

  // Helper lines referenced by a later intersect2d are rendered ultra-cleanly (only finite segments stay prominent)
  const consumedNamedLines = new Set<string>();
  for (const c of commands) {
    if (c.cmd === 'intersect2d') {
      if (c.obj1.kind === 'named_line') consumedNamedLines.add(c.obj1.label);
      if (c.obj2.kind === 'named_line') consumedNamedLines.add(c.obj2.label);
    }
  }

  let uidCounter = 1;
  const uid = (prefix: string) => `${prefix}_${uidCounter++}`;
  const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

  const nextStep = (
    stepTitle: string,
    explanation: string,
    toolHint: ConstructionStep['toolHint'] = 'ruler'
  ): { stepIdx: number; stepObj: ConstructionStep } => {
    const stepIdx = steps.length;
    const stepObj: ConstructionStep = {
      id: uid('step'),
      index: stepIdx,
      title: stepTitle,
      explanation,
      objectIds: [],
      toolHint,
    };
    steps.push(stepObj);
    return { stepIdx, stepObj };
  };

  const ensureLine2D = (
    p1Label: string,
    p2Label: string,
    stepIdx: number,
    stepObj: ConstructionStep,
    opts?: {
      mode?: 'segment' | 'line' | 'ray';
      dashed?: boolean;
      color?: string;
      tickCount?: 0 | 1 | 2 | 3;
      addIfMissingOnly?: boolean;
      visible?: boolean;
    }
  ): string | null => {
    const id1 = point2dIds.get(p1Label);
    const id2 = point2dIds.get(p2Label);
    if (!id1 || !id2) return null;
    const key = pairKey(p1Label, p2Label);
    const existing = line2dByPair.get(key);
    if (existing && opts?.addIfMissingOnly) return existing;

    const id = uid('l2');
    const obj: GeoObject2D = {
      id,
      type: 'line',
      label: '',
      def: { kind: opts?.mode ?? 'segment', p1: id1, p2: id2 },
      style: {
        color: opts?.color ?? PALETTE.primary,
        strokeWidth: 2.2,
        dashed: opts?.dashed ?? false,
        tickCount: opts?.tickCount,
      },
      visible: opts?.visible ?? true,
      stepIndex: stepIdx,
    };
    objects2d.push(obj);
    if (!existing) line2dByPair.set(key, id);
    if (obj.visible) {
      stepObj.objectIds.push(id);
    }
    return id;
  };

  const addPoint2D = (
    label: string,
    def: Extract<GeoObject2D, { type: 'point' }>['def'],
    stepIdx: number,
    stepObj: ConstructionStep,
    color = PALETTE.point
  ): string => {
    const existing = point2dIds.get(label);
    if (existing) return existing;
    const id = uid('p2');
    objects2d.push({
      id,
      type: 'point',
      label,
      def,
      style: { color, showLabel: true, pointRadius: 5 },
      visible: true,
      stepIndex: stepIdx,
    });
    point2dIds.set(label, id);
    stepObj.objectIds.push(id);
    return id;
  };

  const addPoint3D = (
    label: string,
    def: Extract<GeoObject3D, { type: 'point3d' }>['def'],
    stepIdx: number,
    stepObj: ConstructionStep,
    color = PALETTE.point
  ): string => {
    const existing = point3dIds.get(label);
    if (existing) return existing;
    const id = uid('p3');
    objects3d.push({
      id,
      type: 'point3d',
      label,
      def,
      style: { color, showLabel: true },
      visible: true,
      stepIndex: stepIdx,
    });
    point3dIds.set(label, id);
    stepObj.objectIds.push(id);
    return id;
  };

  const addSegment3D = (
    l1: string,
    l2: string,
    stepIdx: number,
    stepObj: ConstructionStep,
    opts?: { dashed?: 'auto' | 'always' | 'never'; color?: string }
  ) => {
    const id1 = point3dIds.get(l1);
    const id2 = point3dIds.get(l2);
    if (!id1 || !id2) return;
    const key = pairKey(l1, l2);
    if (segment3dPairs.has(key)) return;
    segment3dPairs.add(key);
    const id = uid('s3');
    objects3d.push({
      id,
      type: 'segment3d',
      label: '',
      p1: id1,
      p2: id2,
      style: {
        color: opts?.color ?? PALETTE.primary,
        strokeWidth: 2.2,
        dashed: opts?.dashed ?? 'auto',
      },
      visible: true,
      stepIndex: stepIdx,
    });
    stepObj.objectIds.push(id);
  };

  for (const cmd of commands) {
    if (dimension === '2d') {
      switch (cmd.cmd) {
        case 'circle2d': {
          const { stepIdx, stepObj } = nextStep(
            cmd.stepTitle ?? `Dựng đường tròn (${cmd.center})`,
            cmd.explanation ?? `Xác định tâm ${cmd.center} và vẽ đường tròn theo giả thiết.`,
            'compass'
          );
          if (cmd.circumcircleOf) {
            const [a, b, c] = cmd.circumcircleOf;
            const idA = point2dIds.get(a);
            const idB = point2dIds.get(b);
            const idC = point2dIds.get(c);
            if (idA && idB && idC) {
              const cPosId = addPoint2D(cmd.center, { kind: 'circumcenter', p1: idA, p2: idB, p3: idC }, stepIdx, stepObj, PALETTE.accent);
              const cid = uid('c2');
              objects2d.push({
                id: cid,
                type: 'circle',
                label: `(${cmd.center})`,
                def: { kind: 'circumcircle', p1: idA, p2: idB, p3: idC },
                style: { color: PALETTE.circle, strokeWidth: 2 },
                visible: true,
                stepIndex: stepIdx,
              });
              circle2dByCenter.set(cmd.center, cid);
              stepObj.objectIds.push(cid);
              void cPosId;
            }
          } else if (cmd.incircleOf) {
            const [a, b, c] = cmd.incircleOf;
            const idA = point2dIds.get(a);
            const idB = point2dIds.get(b);
            const idC = point2dIds.get(c);
            if (idA && idB && idC) {
              addPoint2D(cmd.center, { kind: 'incenter', p1: idA, p2: idB, p3: idC }, stepIdx, stepObj, PALETTE.accent);
              const cid = uid('c2');
              objects2d.push({
                id: cid,
                type: 'circle',
                label: `(${cmd.center})`,
                def: { kind: 'incircle', p1: idA, p2: idB, p3: idC },
                style: { color: PALETTE.secondary, strokeWidth: 2 },
                visible: true,
                stepIndex: stepIdx,
              });
              circle2dByCenter.set(cmd.center, cid);
              stepObj.objectIds.push(cid);
            }
          } else if (cmd.diameter) {
            const [a, b] = cmd.diameter;
            const idA = addPoint2D(a, { kind: 'free', x: -3.2, y: 0 }, stepIdx, stepObj);
            const idB = addPoint2D(b, { kind: 'free', x: 3.2, y: 0 }, stepIdx, stepObj);
            addPoint2D(cmd.center, { kind: 'midpoint', p1: idA, p2: idB }, stepIdx, stepObj, PALETTE.accent);
            const cid = uid('c2');
            objects2d.push({
              id: cid,
              type: 'circle',
              label: `(${cmd.center})`,
              def: { kind: 'diameter', p1: idA, p2: idB },
              style: { color: PALETTE.circle, strokeWidth: 2 },
              visible: true,
              stepIndex: stepIdx,
            });
            circle2dByCenter.set(cmd.center, cid);
            stepObj.objectIds.push(cid);
            ensureLine2D(a, b, stepIdx, stepObj, { color: PALETTE.aux });
          } else {
            const centerId = addPoint2D(cmd.center, { kind: 'free', x: 0, y: 0 }, stepIdx, stepObj, PALETTE.accent);
            const r = cmd.radius ?? 3.2;
            const cid = uid('c2');
            if (cmd.through && point2dIds.has(cmd.through)) {
              objects2d.push({
                id: cid,
                type: 'circle',
                label: `(${cmd.center})`,
                def: { kind: 'center_point', centerId, throughId: point2dIds.get(cmd.through)! },
                style: { color: PALETTE.circle, strokeWidth: 2 },
                visible: true,
                stepIndex: stepIdx,
              });
            } else {
              objects2d.push({
                id: cid,
                type: 'circle',
                label: `(${cmd.center})`,
                def: { kind: 'center_radius', centerId, radius: r },
                style: { color: PALETTE.circle, strokeWidth: 2 },
                visible: true,
                stepIndex: stepIdx,
              });
            }
            circle2dByCenter.set(cmd.center, cid);
            stepObj.objectIds.push(cid);
          }
          break;
        }

        case 'triangle2d': {
          const [A, B, C] = cmd.labels;
          const variant = cmd.variant ?? 'acute';
          const descMap = {
            acute: `Dựng tam giác nhọn ${A}${B}${C} với 3 đỉnh ${A}, ${B}, ${C} và các cạnh nối liền.`,
            right_at_first: `Dựng tam giác ${A}${B}${C} vuông tại ${A}, đánh dấu ký hiệu góc vuông tại ${A}.`,
            isosceles: `Dựng tam giác ${A}${B}${C} cân tại ${A} (${A}${B} = ${A}${C}).`,
            equilateral: `Dựng tam giác đều ${A}${B}${C} có ba cạnh bằng nhau.`,
          };
          const { stepIdx, stepObj } = nextStep(
            cmd.stepTitle ?? `Dựng tam giác ${A}${B}${C}`,
            cmd.explanation ?? descMap[variant],
            'ruler'
          );

          let idA: string;
          let idB: string;
          let idC: string;

          if (cmd.inscribedIn && circle2dByCenter.has(cmd.inscribedIn)) {
            const cid = circle2dByCenter.get(cmd.inscribedIn)!;
            idA = addPoint2D(A, { kind: 'on_circle', circleId: cid, angle: (110 * Math.PI) / 180 }, stepIdx, stepObj);
            idB = addPoint2D(B, { kind: 'on_circle', circleId: cid, angle: (215 * Math.PI) / 180 }, stepIdx, stepObj);
            idC = addPoint2D(C, { kind: 'on_circle', circleId: cid, angle: (-35 * Math.PI) / 180 }, stepIdx, stepObj);
          } else if (variant === 'right_at_first') {
            idA = addPoint2D(A, { kind: 'free', x: -2.6, y: -1.8 }, stepIdx, stepObj);
            idB = addPoint2D(B, { kind: 'free', x: -2.6, y: 2.6 }, stepIdx, stepObj);
            idC = addPoint2D(C, { kind: 'free', x: 3.4, y: -1.8 }, stepIdx, stepObj);
          } else if (variant === 'isosceles') {
            idA = addPoint2D(A, { kind: 'free', x: 0, y: 3.0 }, stepIdx, stepObj);
            idB = addPoint2D(B, { kind: 'free', x: -2.8, y: -1.8 }, stepIdx, stepObj);
            idC = addPoint2D(C, { kind: 'free', x: 2.8, y: -1.8 }, stepIdx, stepObj);
          } else if (variant === 'equilateral') {
            idA = addPoint2D(A, { kind: 'free', x: 0, y: 3.0 }, stepIdx, stepObj);
            idB = addPoint2D(B, { kind: 'free', x: -2.77, y: -1.8 }, stepIdx, stepObj);
            idC = addPoint2D(C, { kind: 'free', x: 2.77, y: -1.8 }, stepIdx, stepObj);
          } else {
            idA = addPoint2D(A, { kind: 'free', x: -1.1, y: 2.8 }, stepIdx, stepObj);
            idB = addPoint2D(B, { kind: 'free', x: -3.2, y: -1.8 }, stepIdx, stepObj);
            idC = addPoint2D(C, { kind: 'free', x: 3.3, y: -1.8 }, stepIdx, stepObj);
          }

          const polyId = uid('poly2');
          objects2d.push({
            id: polyId,
            type: 'polygon',
            label: `${A}${B}${C}`,
            pointIds: [idA, idB, idC],
            style: { color: PALETTE.primary, fillAlpha: 0.08 },
            visible: true,
            stepIndex: stepIdx,
          });
          stepObj.objectIds.push(polyId);

          ensureLine2D(A, B, stepIdx, stepObj, {
            tickCount: variant === 'isosceles' || variant === 'equilateral' ? 1 : 0,
          });
          ensureLine2D(B, C, stepIdx, stepObj, {
            tickCount: variant === 'equilateral' ? 1 : 0,
          });
          ensureLine2D(C, A, stepIdx, stepObj, {
            tickCount: variant === 'isosceles' || variant === 'equilateral' ? 1 : 0,
          });

          if (variant === 'right_at_first') {
            const angId = uid('ang2');
            objects2d.push({
              id: angId,
              type: 'angle',
              label: '',
              p1: idB,
              vertex: idA,
              p3: idC,
              isRightAngle: true,
              style: { color: PALETTE.accent },
              visible: true,
              stepIndex: stepIdx,
            });
            stepObj.objectIds.push(angId);
          }
          break;
        }

        case 'quad2d': {
          const [A, B, C, D] = cmd.labels;
          const { stepIdx, stepObj } = nextStep(
            cmd.stepTitle ?? `Dựng tứ giác ${A}${B}${C}${D}`,
            cmd.explanation ?? `Xác định 4 đỉnh ${A}, ${B}, ${C}, ${D} và nối các cạnh tạo thành hình theo yêu cầu.`,
            'ruler'
          );

          let coords: [number, number][];
          switch (cmd.variant) {
            case 'square':
              coords = [[-2.4, 2.4], [2.4, 2.4], [2.4, -2.4], [-2.4, -2.4]];
              break;
            case 'rectangle':
              coords = [[-3.2, 2.0], [3.2, 2.0], [3.2, -2.0], [-3.2, -2.0]];
              break;
            case 'parallelogram':
              coords = cmd.obtuseFirst
                ? [[-1.8, -1.8], [3.4, -1.8], [2.2, 1.8], [-3.0, 1.8]] // BD > AC
                : [[-3.0, -1.8], [2.2, -1.8], [3.4, 1.8], [-1.8, 1.8]]; // Acute at A => AC > BD (textbook standard)
              break;
            case 'rhombus':
              coords = [[0, 2.8], [3.4, 0], [0, -2.8], [-3.4, 0]];
              break;
            case 'trapezoid_right':
              coords = [[-2.8, 2.1], [1.4, 2.1], [3.2, -1.9], [-2.8, -1.9]];
              break;
            case 'trapezoid_isosceles':
              coords = [[-1.8, 2.0], [1.8, 2.0], [3.4, -2.0], [-3.4, -2.0]];
              break;
            default:
              coords = [[-2.3, 2.3], [2.1, 2.6], [3.2, -1.8], [-3.0, -2.0]];
          }

          let ids: string[];
          if (cmd.variant === 'cyclic' && cmd.circleLabel && circle2dByCenter.has(cmd.circleLabel)) {
            const cid = circle2dByCenter.get(cmd.circleLabel)!;
            const angles = [135, 45, -35, -145];
            ids = cmd.labels.map((lbl, i) =>
              addPoint2D(lbl, { kind: 'on_circle', circleId: cid, angle: (angles[i] * Math.PI) / 180 }, stepIdx, stepObj)
            );
          } else {
            ids = cmd.labels.map((lbl, i) =>
              addPoint2D(lbl, { kind: 'free', x: coords[i][0], y: coords[i][1] }, stepIdx, stepObj)
            );
          }

          const polyId = uid('poly2');
          objects2d.push({
            id: polyId,
            type: 'polygon',
            label: `${A}${B}${C}${D}`,
            pointIds: ids,
            style: { color: PALETTE.primary, fillAlpha: 0.08 },
            visible: true,
            stepIndex: stepIdx,
          });
          stepObj.objectIds.push(polyId);

          ensureLine2D(A, B, stepIdx, stepObj);
          ensureLine2D(B, C, stepIdx, stepObj);
          ensureLine2D(C, D, stepIdx, stepObj);
          ensureLine2D(D, A, stepIdx, stepObj);

          if (cmd.variant === 'square' || cmd.variant === 'rectangle' || cmd.variant === 'trapezoid_right') {
            const angId = uid('ang2');
            objects2d.push({
              id: angId,
              type: 'angle',
              label: '',
              p1: ids[1],
              vertex: ids[0],
              p3: ids[3],
              isRightAngle: true,
              style: { color: PALETTE.accent },
              visible: true,
              stepIndex: stepIdx,
            });
            stepObj.objectIds.push(angId);
          }
          break;
        }

        case 'point_on_circle2d': {
          const cid = circle2dByCenter.get(cmd.circleCenter);
          if (!cid) {
            warnings.push(`Không tìm thấy đường tròn (${cmd.circleCenter}) để đặt điểm ${cmd.label}.`);
            break;
          }
          const { stepIdx, stepObj } = nextStep(
            cmd.stepTitle ?? `Lấy điểm ${cmd.label} trên (${cmd.circleCenter})`,
            cmd.explanation ?? `Chọn điểm ${cmd.label} nằm trên đường tròn (${cmd.circleCenter}).`,
            'pencil'
          );
          addPoint2D(
            cmd.label,
            { kind: 'on_circle', circleId: cid, angle: (cmd.angleDeg * Math.PI) / 180 },
            stepIdx,
            stepObj
          );
          break;
        }

        case 'point2d': {
          const { stepIdx, stepObj } = nextStep(
            cmd.stepTitle ?? `Lấy điểm ${cmd.label}`,
            cmd.explanation ?? `Đặt điểm ${cmd.label} trên mặt phẳng.`,
            'pencil'
          );
          addPoint2D(cmd.label, { kind: 'free', x: cmd.x, y: cmd.y }, stepIdx, stepObj, PALETTE.point);
          break;
        }

        case 'ratio2d': {
          const id1 = point2dIds.get(cmd.p1);
          const id2 = point2dIds.get(cmd.p2);
          if (!id1 || !id2) {
            warnings.push(`Thiếu điểm ${cmd.p1} hoặc ${cmd.p2} khi chia tỉ số ${cmd.label}.`);
            break;
          }
          const { stepIdx, stepObj } = nextStep(
            cmd.stepTitle ?? `Lấy điểm ${cmd.label} theo tỉ số từ ${cmd.p1}${cmd.p2}`,
            cmd.explanation ?? `Xác định ${cmd.label} sao cho ${cmd.p1}${cmd.label} = ${cmd.t}·${cmd.p1}${cmd.p2}.`,
            'ruler'
          );
          addPoint2D(cmd.label, { kind: 'ratio', p1: id1, p2: id2, t: cmd.t }, stepIdx, stepObj, PALETTE.secondary);
          ensureLine2D(cmd.p1, cmd.label, stepIdx, stepObj, { dashed: cmd.t < 0 || cmd.t > 1, color: PALETTE.aux });
          break;
        }

        case 'rotate2d': {
          const idP = point2dIds.get(cmd.point);
          const idC = point2dIds.get(cmd.center);
          if (!idP || !idC) {
            warnings.push(`Thiếu điểm ${cmd.point} hoặc ${cmd.center} khi quay góc tạo ${cmd.label}.`);
            break;
          }
          const { stepIdx, stepObj } = nextStep(
            cmd.stepTitle ?? `Dựng điểm ${cmd.label} tạo góc ${cmd.angleDeg}° tại ${cmd.center}`,
            cmd.explanation ?? `Quay ${cmd.point} quanh ${cmd.center} một góc ${cmd.angleDeg}° để được ${cmd.label}.`,
            'protractor'
          );
          addPoint2D(
            cmd.label,
            { kind: 'rotate', pointId: idP, centerId: idC, angleDeg: cmd.angleDeg },
            stepIdx,
            stepObj,
            PALETTE.accent
          );
          ensureLine2D(cmd.center, cmd.label, stepIdx, stepObj, { color: PALETTE.primary });
          break;
        }

        case 'segment2d': {
          const { stepIdx, stepObj } = nextStep(
            cmd.stepTitle ?? `Nối đoạn thẳng ${cmd.p1}${cmd.p2}`,
            cmd.explanation ?? `Dùng thước nối hai điểm ${cmd.p1} và ${cmd.p2}.`,
            'ruler'
          );
          if (!point2dIds.has(cmd.p1)) {
            addPoint2D(cmd.p1, { kind: 'free', x: -3.2, y: 0 }, stepIdx, stepObj);
          }
          if (!point2dIds.has(cmd.p2)) {
            addPoint2D(cmd.p2, { kind: 'free', x: 3.2, y: 0 }, stepIdx, stepObj);
          }
          ensureLine2D(cmd.p1, cmd.p2, stepIdx, stepObj, {
            mode: 'segment',
            dashed: cmd.dashed,
            color: cmd.color ?? PALETTE.secondary,
          });
          break;
        }

        case 'line2d': {
          const { stepIdx, stepObj } = nextStep(
            cmd.stepTitle ?? `Vẽ ${cmd.mode === 'ray' ? 'tia' : 'đường thẳng'} ${cmd.p1}${cmd.p2}`,
            cmd.explanation ?? `Vẽ ${cmd.mode === 'ray' ? 'tia' : 'đường thẳng'} đi qua ${cmd.p1} và ${cmd.p2}.`,
            'ruler'
          );
          ensureLine2D(cmd.p1, cmd.p2, stepIdx, stepObj, {
            mode: cmd.mode ?? 'line',
            dashed: cmd.dashed,
            color: PALETTE.aux,
          });
          break;
        }

        case 'midpoint2d': {
          const id1 = point2dIds.get(cmd.p1);
          const id2 = point2dIds.get(cmd.p2);
          if (!id1 || !id2) {
            warnings.push(`Thiếu điểm ${cmd.p1} hoặc ${cmd.p2} khi dựng trung điểm ${cmd.label}.`);
            break;
          }
          const { stepIdx, stepObj } = nextStep(
            cmd.stepTitle ?? `Lấy trung điểm ${cmd.label} của ${cmd.p1}${cmd.p2}`,
            cmd.explanation ?? `Chia đôi đoạn ${cmd.p1}${cmd.p2} để xác định trung điểm ${cmd.label}.`,
            'compass'
          );
          addPoint2D(cmd.label, { kind: 'midpoint', p1: id1, p2: id2 }, stepIdx, stepObj, PALETTE.secondary);
          break;
        }

        case 'altitude2d': {
          const fromId = point2dIds.get(cmd.from);
          const aId = point2dIds.get(cmd.to[0]);
          const bId = point2dIds.get(cmd.to[1]);
          if (!fromId || !aId || !bId) {
            warnings.push(`Không đủ đỉnh để dựng đường cao từ ${cmd.from} xuống ${cmd.to.join('')}.`);
            break;
          }
          const { stepIdx, stepObj } = nextStep(
            cmd.stepTitle ?? `Dựng đường cao ${cmd.from}${cmd.foot} ⊥ ${cmd.to[0]}${cmd.to[1]}`,
            cmd.explanation ??
              `Từ ${cmd.from}, hạ đường thẳng vuông góc với ${cmd.to[0]}${cmd.to[1]}, cắt tại chân đường cao ${cmd.foot}.`,
            'protractor'
          );
          const baseLineId = ensureLine2D(cmd.to[0], cmd.to[1], stepIdx, stepObj, { addIfMissingOnly: true });
          if (!baseLineId) break;
          const footId = addPoint2D(
            cmd.foot,
            { kind: 'projection', pointId: fromId, lineId: baseLineId },
            stepIdx,
            stepObj,
            PALETTE.accent
          );
          ensureLine2D(cmd.from, cmd.foot, stepIdx, stepObj, { color: PALETTE.rose });

          // Check whether foot lies outside segment [to[0], to[1]]; if so, add a subtle dashed extension segment
          let legPointId = aId;
          const localEv = evaluateScene2D(objects2d, true);
          const posA = localEv.points.get(aId)?.pos;
          const posB = localEv.points.get(bId)?.pos;
          const posFoot = localEv.points.get(footId)?.pos;
          if (posA && posB && posFoot) {
            const dx = posB.x - posA.x;
            const dy = posB.y - posA.y;
            const len2 = dx * dx + dy * dy;
            if (len2 > 1e-8) {
              const t = ((posFoot.x - posA.x) * dx + (posFoot.y - posA.y) * dy) / len2;
              if (t < -0.02) {
                ensureLine2D(cmd.to[0], cmd.foot, stepIdx, stepObj, { dashed: true, color: PALETTE.aux });
                legPointId = bId;
              } else if (t > 1.02) {
                ensureLine2D(cmd.to[1], cmd.foot, stepIdx, stepObj, { dashed: true, color: PALETTE.aux });
                legPointId = aId;
              } else {
                legPointId = t < 0.5 ? bId : aId;
              }
            }
          }

          const angId = uid('ang2');
          objects2d.push({
            id: angId,
            type: 'angle',
            label: '',
            p1: fromId,
            vertex: footId,
            p3: legPointId,
            isRightAngle: true,
            style: { color: PALETTE.accent },
            visible: true,
            stepIndex: stepIdx,
          });
          stepObj.objectIds.push(angId);
          break;
        }

        case 'perpendicular2d': {
          const pId = point2dIds.get(cmd.through);
          const aId = point2dIds.get(cmd.to[0]);
          const bId = point2dIds.get(cmd.to[1]);
          if (!pId || !aId || !bId) break;
          const { stepIdx, stepObj } = nextStep(
            cmd.stepTitle ?? `Kẻ đường thẳng qua ${cmd.through} vuông góc với ${cmd.to.join('')}`,
            cmd.explanation ?? `Từ ${cmd.through}, dựng đường thẳng vuông góc với ${cmd.to.join('')}.`,
            'protractor'
          );
          const targetId = ensureLine2D(cmd.to[0], cmd.to[1], stepIdx, stepObj, { addIfMissingOnly: true, visible: false });
          if (!targetId) break;
          const lid = uid('l2');
          const isInternalLabel = !cmd.lineLabel || /^(?:perp|par|pbis)_/i.test(cmd.lineLabel);
          const isSubtleGuide = Boolean(cmd.lineLabel && consumedNamedLines.has(cmd.lineLabel));
          objects2d.push({
            id: lid,
            type: 'line',
            label: cmd.lineLabel ?? '',
            def: { kind: 'perpendicular', pointId: pId, lineId: targetId },
            style: {
              color: isSubtleGuide ? 'rgba(192, 132, 252, 0.28)' : PALETTE.purple,
              strokeWidth: isSubtleGuide ? 1.1 : 1.7,
              dashed: true,
              showLabel: !isInternalLabel,
            },
            visible: true,
            stepIndex: stepIdx,
          });
          if (cmd.lineLabel) line2dByLabel.set(cmd.lineLabel, lid);
          stepObj.objectIds.push(lid);
          if (cmd.foot) {
            const footId = addPoint2D(cmd.foot, { kind: 'projection', pointId: pId, lineId: targetId }, stepIdx, stepObj, PALETTE.accent);
            const angId = uid('ang2');
            objects2d.push({
              id: angId,
              type: 'angle',
              label: '',
              p1: pId,
              vertex: footId,
              p3: aId,
              isRightAngle: true,
              style: { color: PALETTE.accent },
              visible: true,
              stepIndex: stepIdx,
            });
            stepObj.objectIds.push(angId);
          }
          break;
        }

        case 'parallel2d': {
          const pId = point2dIds.get(cmd.through);
          if (!pId || !point2dIds.has(cmd.to[0]) || !point2dIds.has(cmd.to[1])) break;
          const { stepIdx, stepObj } = nextStep(
            cmd.stepTitle ?? `Kẻ đường thẳng qua ${cmd.through} song song với ${cmd.to.join('')}`,
            cmd.explanation ?? `Từ ${cmd.through}, dựng đường thẳng song song với ${cmd.to.join('')}.`,
            'ruler'
          );
          const targetId = ensureLine2D(cmd.to[0], cmd.to[1], stepIdx, stepObj, { addIfMissingOnly: true, visible: false });
          if (!targetId) break;
          const lid = uid('l2');
          const isInternalLabel = !cmd.lineLabel || /^(?:perp|par|pbis)_/i.test(cmd.lineLabel);
          const isSubtleGuide = Boolean(cmd.lineLabel && consumedNamedLines.has(cmd.lineLabel));
          objects2d.push({
            id: lid,
            type: 'line',
            label: cmd.lineLabel ?? '',
            def: { kind: 'parallel', pointId: pId, lineId: targetId },
            style: {
              color: isSubtleGuide ? 'rgba(52, 211, 153, 0.28)' : PALETTE.secondary,
              strokeWidth: isSubtleGuide ? 1.1 : 1.7,
              dashed: true,
              showLabel: !isInternalLabel,
            },
            visible: true,
            stepIndex: stepIdx,
          });
          if (cmd.lineLabel) line2dByLabel.set(cmd.lineLabel, lid);
          stepObj.objectIds.push(lid);
          break;
        }

        case 'angle_bisector2d': {
          const id1 = point2dIds.get(cmd.p1);
          const idV = point2dIds.get(cmd.vertex);
          const id3 = point2dIds.get(cmd.p3);
          if (!id1 || !idV || !id3) break;
          const { stepIdx, stepObj } = nextStep(
            cmd.stepTitle ?? `Dựng tia phân giác góc ${cmd.p1}${cmd.vertex}${cmd.p3}`,
            cmd.explanation ?? `Đặt thước đo độ tại đỉnh ${cmd.vertex} và vẽ tia phân giác chia đôi góc.`,
            'angle_protractor'
          );
          const rayId = uid('l2');
          objects2d.push({
            id: rayId,
            type: 'line',
            label: '',
            def: { kind: 'angle_bisector', p1: id1, vertex: idV, p3: id3 },
            style: { color: PALETTE.purple, strokeWidth: 1.8, dashed: !cmd.foot },
            visible: true,
            stepIndex: stepIdx,
          });
          stepObj.objectIds.push(rayId);
          if (cmd.foot) {
            const oppId = ensureLine2D(cmd.p1, cmd.p3, stepIdx, stepObj, { addIfMissingOnly: true });
            if (oppId) {
              addPoint2D(cmd.foot, { kind: 'intersection', obj1: rayId, obj2: oppId, branch: 0 }, stepIdx, stepObj, PALETTE.accent);
              ensureLine2D(cmd.vertex, cmd.foot, stepIdx, stepObj, { color: PALETTE.purple });
            }
          }
          break;
        }

        case 'perp_bisector2d': {
          const id1 = point2dIds.get(cmd.p1);
          const id2 = point2dIds.get(cmd.p2);
          if (!id1 || !id2) break;
          const { stepIdx, stepObj } = nextStep(
            cmd.stepTitle ?? `Dựng đường trung trực của ${cmd.p1}${cmd.p2}`,
            cmd.explanation ?? `Dựng đường thẳng đi qua trung điểm của ${cmd.p1}${cmd.p2} và vuông góc với ${cmd.p1}${cmd.p2}.`,
            'compass'
          );
          const lid = uid('l2');
          objects2d.push({
            id: lid,
            type: 'line',
            label: cmd.lineLabel ?? '',
            def: { kind: 'perpendicular_bisector', p1: id1, p2: id2 },
            style: { color: PALETTE.purple, strokeWidth: 1.8, dashed: true },
            visible: true,
            stepIndex: stepIdx,
          });
          if (cmd.lineLabel) line2dByLabel.set(cmd.lineLabel, lid);
          stepObj.objectIds.push(lid);
          break;
        }

        case 'tangent2d': {
          const cid = circle2dByCenter.get(cmd.circleCenter);
          if (!cid) break;
          if (!point2dIds.has(cmd.from)) {
            const { stepIdx, stepObj } = nextStep(
              `Lấy điểm ${cmd.from} nằm ngoài (${cmd.circleCenter})`,
              `Chọn điểm ${cmd.from} bên ngoài đường tròn (${cmd.circleCenter}) để vẽ tiếp tuyến.`,
              'pencil'
            );
            addPoint2D(cmd.from, { kind: 'free', x: -5.4, y: 0.4 }, stepIdx, stepObj);
          }
          const fromId = point2dIds.get(cmd.from)!;
          const centerId = point2dIds.get(cmd.circleCenter)!;

          if (cmd.atPoint) {
            const { stepIdx, stepObj } = nextStep(
              cmd.stepTitle ?? `Vẽ tiếp tuyến tại ${cmd.from} của (${cmd.circleCenter})`,
              cmd.explanation ?? `Vẽ đường thẳng đi qua ${cmd.from} và vuông góc với bán kính ${cmd.circleCenter}${cmd.from}.`,
              'protractor'
            );
            const lid = uid('l2');
            objects2d.push({
              id: lid,
              type: 'line',
              label: cmd.lineLabel ?? '',
              def: { kind: 'tangent_at', pointId: fromId, circleId: cid },
              style: { color: PALETTE.rose, strokeWidth: 2 },
              visible: true,
              stepIndex: stepIdx,
            });
            if (cmd.lineLabel) line2dByLabel.set(cmd.lineLabel, lid);
            stepObj.objectIds.push(lid);
            ensureLine2D(cmd.circleCenter, cmd.from, stepIdx, stepObj, { color: PALETTE.aux, dashed: true });
          } else {
            const touches = cmd.touchPoints ?? ['A', 'B'];
            const { stepIdx, stepObj } = nextStep(
              cmd.stepTitle ?? `Vẽ tiếp tuyến từ ${cmd.from} đến (${cmd.circleCenter})`,
              cmd.explanation ??
                `Dựng đường tròn đường kính ${cmd.from}${cmd.circleCenter} cắt (${cmd.circleCenter}) tại tiếp điểm, rồi nối từ ${cmd.from} qua tiếp điểm.`,
              'compass'
            );
            const tNames = touches.slice(0, 2);
            tNames.forEach((tLbl, idx) => {
              const lid = uid('l2');
              objects2d.push({
                id: lid,
                type: 'line',
                label: '',
                def: { kind: 'tangent_from', pointId: fromId, circleId: cid, branch: idx === 0 ? 0 : 1 },
                style: { color: PALETTE.aux, strokeWidth: 1.4, dashed: true },
                visible: true,
                stepIndex: stepIdx,
              });
              stepObj.objectIds.push(lid);
              const tpId = addPoint2D(
                tLbl,
                { kind: 'intersection', obj1: lid, obj2: cid, branch: 0 },
                stepIdx,
                stepObj,
                PALETTE.accent
              );
              ensureLine2D(cmd.from, tLbl, stepIdx, stepObj, { color: PALETTE.rose, tickCount: tNames.length === 2 ? 1 : 0 });
              ensureLine2D(cmd.circleCenter, tLbl, stepIdx, stepObj, { color: PALETTE.aux, dashed: true });
              const angId = uid('ang2');
              objects2d.push({
                id: angId,
                type: 'angle',
                label: '',
                p1: fromId,
                vertex: tpId,
                p3: centerId,
                isRightAngle: true,
                style: { color: PALETTE.accent },
                visible: true,
                stepIndex: stepIdx,
              });
              stepObj.objectIds.push(angId);
            });
          }
          break;
        }

        case 'center_special2d': {
          const [a, b, c] = cmd.triangle;
          const idA = point2dIds.get(a);
          const idB = point2dIds.get(b);
          const idC = point2dIds.get(c);
          if (!idA || !idB || !idC) break;
          const kindLabel = {
            orthocenter: 'trực tâm',
            centroid: 'trọng tâm',
            circumcenter: 'tâm đường tròn ngoại tiếp',
            incenter: 'tâm đường tròn nội tiếp',
          }[cmd.kind];
          const { stepIdx, stepObj } = nextStep(
            cmd.stepTitle ?? `Xác định ${kindLabel} ${cmd.label} của tam giác ${a}${b}${c}`,
            cmd.explanation ?? `Xác định điểm ${cmd.label} là ${kindLabel} của tam giác ${a}${b}${c}.`,
            'compass'
          );
          addPoint2D(cmd.label, { kind: cmd.kind, p1: idA, p2: idB, p3: idC }, stepIdx, stepObj, PALETTE.accent);
          break;
        }

        case 'reflection2d': {
          const pId = point2dIds.get(cmd.point);
          if (!pId) break;
          if (cmd.acrossPoint && point2dIds.has(cmd.acrossPoint)) {
            const { stepIdx, stepObj } = nextStep(
              cmd.stepTitle ?? `Lấy ${cmd.label} đối xứng với ${cmd.point} qua ${cmd.acrossPoint}`,
              cmd.explanation ?? `Kéo dài ${cmd.point}${cmd.acrossPoint} lấy ${cmd.label} sao cho ${cmd.acrossPoint} là trung điểm của ${cmd.point}${cmd.label}.`,
              'compass'
            );
            addPoint2D(cmd.label, { kind: 'reflection_point', pointId: pId, centerId: point2dIds.get(cmd.acrossPoint)! }, stepIdx, stepObj, PALETTE.secondary);
            ensureLine2D(cmd.point, cmd.label, stepIdx, stepObj, { dashed: true, color: PALETTE.aux });
          } else if (cmd.acrossLine) {
            const { stepIdx, stepObj } = nextStep(
              cmd.stepTitle ?? `Lấy ${cmd.label} đối xứng với ${cmd.point} qua ${cmd.acrossLine.join('')}`,
              cmd.explanation ?? `Dựng điểm ${cmd.label} đối xứng với ${cmd.point} qua trục ${cmd.acrossLine.join('')}.`,
              'compass'
            );
            const lid = ensureLine2D(cmd.acrossLine[0], cmd.acrossLine[1], stepIdx, stepObj, { addIfMissingOnly: true });
            if (lid) {
              addPoint2D(cmd.label, { kind: 'reflection_line', pointId: pId, lineId: lid }, stepIdx, stepObj, PALETTE.secondary);
              ensureLine2D(cmd.point, cmd.label, stepIdx, stepObj, { dashed: true, color: PALETTE.aux });
            }
          }
          break;
        }

        case 'intersect2d': {
          const { stepIdx, stepObj } = nextStep(
            cmd.stepTitle ?? `Xác định giao điểm ${cmd.label}`,
            cmd.explanation ?? `Tìm giao điểm ${cmd.label} theo giả thiết đề bài.`,
            'pencil'
          );
          const ensureInfiniteLine2D = (p1Lbl: string, p2Lbl: string): string | null => {
            const id1 = point2dIds.get(p1Lbl);
            const id2 = point2dIds.get(p2Lbl);
            if (!id1 || !id2) return null;
            const key = pairKey(p1Lbl, p2Lbl);
            const existingInf = infiniteLineByPair.get(key);
            if (existingInf) return existingInf;
            const id = uid('l2inf');
            objects2d.push({
              id,
              type: 'line',
              label: '',
              def: { kind: 'line', p1: id1, p2: id2 },
              style: { color: PALETTE.aux, strokeWidth: 1, dashed: true },
              visible: false,
              stepIndex: stepIdx,
            });
            infiniteLineByPair.set(key, id);
            return id;
          };
          const resolveRef = (ref: typeof cmd.obj1): string | null => {
            if (ref.kind === 'circle') return circle2dByCenter.get(ref.center) ?? null;
            if (ref.kind === 'named_line') return line2dByLabel.get(ref.label) ?? null;
            // Always use a dedicated hidden infinite line so intersections beyond finite segment endpoints (extensions/rays) always succeed
            return ensureInfiniteLine2D(ref.p1, ref.p2);
          };
          const o1 = resolveRef(cmd.obj1);
          const o2 = resolveRef(cmd.obj2);
          if (!o1 || !o2) {
            warnings.push(`Không thể xác định giao điểm ${cmd.label} do thiếu đối tượng giao.`);
            break;
          }
          const excl = cmd.excludeLabel ? point2dIds.get(cmd.excludeLabel) : undefined;
          addPoint2D(
            cmd.label,
            { kind: 'intersection', obj1: o1, obj2: o2, branch: cmd.branch ?? 0, excludePointId: excl },
            stepIdx,
            stepObj,
            PALETTE.accent
          );
          break;
        }

        case 'right_angle2d': {
          const id1 = point2dIds.get(cmd.p1);
          const idV = point2dIds.get(cmd.vertex);
          const id3 = point2dIds.get(cmd.p3);
          if (!id1 || !idV || !id3) break;
          const attachStepIdx = Math.max(0, steps.length - 1);
          const angId = uid('ang2');
          objects2d.push({
            id: angId,
            type: 'angle',
            label: '',
            p1: id1,
            vertex: idV,
            p3: id3,
            isRightAngle: true,
            style: { color: PALETTE.accent },
            visible: true,
            stepIndex: attachStepIdx,
          });
          if (steps[attachStepIdx]) {
            steps[attachStepIdx].objectIds.push(angId);
          }
          break;
        }

        case 'label2d': {
          const cleanText = String(cmd.text || '').trim();
          if (!cleanText) break;
          let attachSegment: { p1: string; p2: string; offset?: number } | undefined;
          if (cmd.onSegment) {
            const id1 = point2dIds.get(cmd.onSegment[0]);
            const id2 = point2dIds.get(cmd.onSegment[1]);
            if (!id1 || !id2) break;
            attachSegment = { p1: id1, p2: id2, offset: 0.44 };
          }
          let targetStepIdx = Math.max(0, steps.length - 1);
          if (cmd.stepTitle) {
            const created = nextStep(
              cmd.stepTitle,
              cmd.explanation ?? `Gắn ký hiệu "${cleanText}" trên hình vẽ.`,
              'pencil'
            );
            targetStepIdx = created.stepIdx;
          }
          const txtId = uid('txt2');
          objects2d.push({
            id: txtId,
            type: 'text',
            label: cleanText,
            text: cleanText,
            pos: attachSegment ? undefined : { x: cmd.pos?.[0] ?? 0, y: cmd.pos?.[1] ?? 2.6 },
            attachSegment,
            fontSize: 13,
            style: { color: cmd.color || (attachSegment ? '#fef08a' : '#f8fafc'), showLabel: true },
            visible: true,
            stepIndex: targetStepIdx,
          });
          if (steps[targetStepIdx]) {
            steps[targetStepIdx].objectIds.push(txtId);
          }
          break;
        }
      }
    } else {
      // 3D commands
      switch (cmd.cmd) {
        case 'pyramid3d': {
          const base = cmd.base;
          const apex = cmd.apex;
          const { stepIdx: s1, stepObj: st1 } = nextStep(
            `Dựng mặt đáy ${base.join('')}`,
            `Vẽ đáy ${base.join('')} nằm trong mặt phẳng nằm ngang (nét đứt cho các cạnh khuất phía sau).`,
            'ruler'
          );

          const baseCoords: [number, number, number][] = [];
          if (base.length === 4) {
            if (cmd.baseType === 'square') {
              baseCoords.push([-1.8, -1.8, 0], [1.8, -1.8, 0], [1.8, 1.8, 0], [-1.8, 1.8, 0]);
            } else if (cmd.baseType === 'rectangle') {
              baseCoords.push([-2.2, -1.5, 0], [2.2, -1.5, 0], [2.2, 1.5, 0], [-2.2, 1.5, 0]);
            } else if (cmd.baseType === 'trapezoid_right') {
              baseCoords.push([-2.2, -1.5, 0], [2.2, -1.5, 0], [1.1, 1.5, 0], [-2.2, 1.5, 0]);
            } else {
              // parallelogram / rhombus (tilted nicely for 3D clarity)
              baseCoords.push([-2.4, -1.4, 0], [1.4, -1.4, 0], [2.4, 1.4, 0], [-1.4, 1.4, 0]);
            }
          } else {
            baseCoords.push([-2.0, -1.4, 0], [2.1, -1.2, 0], [0.2, 1.8, 0]);
          }

          base.forEach((lbl, idx) => {
            const [x, y, z] = baseCoords[idx] ?? [0, 0, 0];
            addPoint3D(lbl, { kind: 'free', x, y, z }, s1, st1);
          });
          for (let i = 0; i < base.length; i++) {
            addSegment3D(base[i], base[(i + 1) % base.length], s1, st1);
          }
          const baseFaceId = uid('f3');
          objects3d.push({
            id: baseFaceId,
            type: 'face3d',
            label: base.join(''),
            pointIds: base.map((l) => point3dIds.get(l)!),
            style: { color: PALETTE.primary, fillAlpha: 0.1 },
            visible: true,
            stepIndex: s1,
          });
          st1.objectIds.push(baseFaceId);

          // Step 2: Apex & height
          const { stepIdx: s2, stepObj: st2 } = nextStep(
            cmd.stepTitle ?? `Dựng đỉnh ${apex} và các cạnh bên hình chóp ${apex}.${base.join('')}`,
            cmd.explanation ??
              (cmd.heightMode === 'perp_first'
                ? `Từ ${base[0]}, dựng đường cao ${apex}${base[0]} vuông góc với mặt đáy, sau đó nối ${apex} với các đỉnh đáy.`
                : cmd.heightMode === 'regular_center'
                  ? `Xác định tâm đáy, dựng đường cao thẳng đứng lên đỉnh ${apex}, rồi nối các cạnh bên.`
                  : `Lấy đỉnh ${apex} ở phía trên mặt đáy và nối ${apex} với các đỉnh của đáy.`),
            'ruler'
          );

          let apexCoord: [number, number, number];
          if (cmd.heightMode === 'perp_first') {
            apexCoord = [baseCoords[0][0], baseCoords[0][1], 3.4];
          } else if (cmd.heightMode === 'regular_center') {
            const cx = baseCoords.reduce((s, p) => s + p[0], 0) / baseCoords.length;
            const cy = baseCoords.reduce((s, p) => s + p[1], 0) / baseCoords.length;
            apexCoord = [cx, cy, 3.4];
            if (cmd.baseCenterLabel) {
              if (base.length === 4) {
                addPoint3D(
                  cmd.baseCenterLabel,
                  {
                    kind: 'centroid4',
                    p1: point3dIds.get(base[0])!,
                    p2: point3dIds.get(base[1])!,
                    p3: point3dIds.get(base[2])!,
                    p4: point3dIds.get(base[3])!,
                  },
                  s2,
                  st2,
                  PALETTE.accent
                );
                addSegment3D(base[0], base[2], s2, st2, { dashed: 'always', color: PALETTE.aux });
                addSegment3D(base[1], base[3], s2, st2, { dashed: 'always', color: PALETTE.aux });
              } else {
                addPoint3D(
                  cmd.baseCenterLabel,
                  {
                    kind: 'centroid',
                    p1: point3dIds.get(base[0])!,
                    p2: point3dIds.get(base[1])!,
                    p3: point3dIds.get(base[2])!,
                  },
                  s2,
                  st2,
                  PALETTE.accent
                );
              }
            }
          } else {
            apexCoord = [-0.5, -0.3, 3.3];
          }

          const apexId = addPoint3D(apex, { kind: 'free', x: apexCoord[0], y: apexCoord[1], z: apexCoord[2] }, s2, st2, PALETTE.accent);
          for (const bLbl of base) {
            addSegment3D(apex, bLbl, s2, st2);
          }
          if (cmd.heightMode === 'regular_center' && cmd.baseCenterLabel) {
            addSegment3D(apex, cmd.baseCenterLabel, s2, st2, { dashed: 'always', color: PALETTE.rose });
          }

          // Side faces for automatic hidden-line occlusion
          for (let i = 0; i < base.length; i++) {
            const b1 = point3dIds.get(base[i])!;
            const b2 = point3dIds.get(base[(i + 1) % base.length])!;
            const fid = uid('f3');
            objects3d.push({
              id: fid,
              type: 'face3d',
              label: '',
              pointIds: [apexId, b1, b2],
              style: { color: PALETTE.primary, fillAlpha: 0.08 },
              visible: true,
              stepIndex: s2,
            });
            st2.objectIds.push(fid);
          }

          if (cmd.heightMode === 'perp_first') {
            const ra = uid('ra3');
            objects3d.push({
              id: ra,
              type: 'right_angle3d',
              label: '',
              p1: apexId,
              vertex: point3dIds.get(base[0])!,
              p3: point3dIds.get(base[1])!,
              style: { color: PALETTE.accent },
              visible: true,
              stepIndex: s2,
            });
            st2.objectIds.push(ra);
          }
          break;
        }

        case 'prism3d': {
          const { bottom, top, isRight } = cmd;
          const { stepIdx: s1, stepObj: st1 } = nextStep(
            `Dựng đáy dưới ${bottom.join('')}`,
            `Vẽ đa giác đáy dưới ${bottom.join('')} trong mặt phẳng nằm ngang.`,
            'ruler'
          );

          const coords: [number, number, number][] =
            bottom.length === 4
              ? [[-1.8, -1.5, 0], [1.8, -1.5, 0], [1.8, 1.5, 0], [-1.8, 1.5, 0]]
              : [[-2.0, -1.3, 0], [2.0, -1.1, 0], [0.1, 1.7, 0]];

          bottom.forEach((lbl, i) => addPoint3D(lbl, { kind: 'free', x: coords[i][0], y: coords[i][1], z: 0 }, s1, st1));
          for (let i = 0; i < bottom.length; i++) {
            addSegment3D(bottom[i], bottom[(i + 1) % bottom.length], s1, st1);
          }

          const { stepIdx: s2, stepObj: st2 } = nextStep(
            cmd.stepTitle ?? `Dựng các cạnh bên và đáy trên ${top.join('')}`,
            cmd.explanation ??
              (isRight
                ? `Dựng các cạnh bên thẳng đứng vuông góc với đáy, rồi nối tạo đáy trên ${top.join('')}.`
                : `Dựng các cạnh bên song song và bằng nhau, rồi nối tạo đáy trên ${top.join('')}.`),
            'ruler'
          );

          const dx = isRight ? 0 : 0.7;
          const dy = isRight ? 0 : 0.4;
          const topLabels = bottom.map((b, i) => top[i] ?? `${b}'`);
          topLabels.forEach((lbl, i) =>
            addPoint3D(lbl, { kind: 'free', x: coords[i][0] + dx, y: coords[i][1] + dy, z: 3.1 }, s2, st2)
          );
          for (let i = 0; i < topLabels.length; i++) {
            addSegment3D(topLabels[i], topLabels[(i + 1) % topLabels.length], s2, st2);
            addSegment3D(bottom[i], topLabels[i], s2, st2);
          }

          // Faces for hidden-edge calculation
          const addFace = (lbls: string[], stepI: number, stepO: ConstructionStep) => {
            const fid = uid('f3');
            objects3d.push({
              id: fid,
              type: 'face3d',
              label: '',
              pointIds: lbls.map((l) => point3dIds.get(l)!),
              style: { color: PALETTE.primary, fillAlpha: 0.08 },
              visible: true,
              stepIndex: stepI,
            });
            stepO.objectIds.push(fid);
          };
          addFace(bottom, s1, st1);
          addFace(topLabels, s2, st2);
          for (let i = 0; i < bottom.length; i++) {
            const j = (i + 1) % bottom.length;
            addFace([bottom[i], bottom[j], topLabels[j], topLabels[i]], s2, st2);
          }
          break;
        }

        case 'round_solid3d': {
          const { stepIdx, stepObj } = nextStep(
            cmd.stepTitle ?? `Dựng ${cmd.variant === 'cone' ? 'hình nón' : cmd.variant === 'cylinder' ? 'hình trụ' : 'mặt cầu'}`,
            cmd.explanation ?? `Dựng khối tròn xoay với tâm ${cmd.center}.`,
            'compass'
          );
          if (cmd.variant === 'sphere') {
            const cId = addPoint3D(cmd.center, { kind: 'free', x: 0, y: 0, z: 1.5 }, stepIdx, stepObj, PALETTE.accent);
            const sid = uid('sp3');
            objects3d.push({
              id: sid,
              type: 'sphere3d',
              label: `(${cmd.center})`,
              centerId: cId,
              radius: 2.2,
              style: { color: PALETTE.primary },
              visible: true,
              stepIndex: stepIdx,
            });
            stepObj.objectIds.push(sid);
          } else {
            const bId = addPoint3D(cmd.center, { kind: 'free', x: 0, y: 0, z: 0 }, stepIdx, stepObj, PALETTE.accent);
            const topLbl = cmd.apexOrTop ?? (cmd.variant === 'cone' ? 'S' : "O'");
            const tId = addPoint3D(topLbl, { kind: 'free', x: 0, y: 0, z: 3.2 }, stepIdx, stepObj, PALETTE.accent);
            const ccId = uid('cc3');
            objects3d.push({
              id: ccId,
              type: 'cone_cylinder3d',
              label: '',
              variant: cmd.variant,
              bottomCenterId: bId,
              topCenterId: tId,
              radius: 1.9,
              style: { color: PALETTE.primary },
              visible: true,
              stepIndex: stepIdx,
            });
            stepObj.objectIds.push(ccId);
            addSegment3D(cmd.center, topLbl, stepIdx, stepObj, { dashed: 'always', color: PALETTE.rose });
          }
          break;
        }

        case 'midpoint3d': {
          const id1 = point3dIds.get(cmd.p1);
          const id2 = point3dIds.get(cmd.p2);
          if (!id1 || !id2) break;
          const { stepIdx, stepObj } = nextStep(
            cmd.stepTitle ?? `Lấy trung điểm ${cmd.label} của ${cmd.p1}${cmd.p2}`,
            cmd.explanation ?? `Xác định trung điểm ${cmd.label} trên đoạn ${cmd.p1}${cmd.p2}.`,
            'compass'
          );
          addPoint3D(cmd.label, { kind: 'midpoint', p1: id1, p2: id2 }, stepIdx, stepObj, PALETTE.secondary);
          break;
        }

        case 'ratio_point3d': {
          const id1 = point3dIds.get(cmd.p1);
          const id2 = point3dIds.get(cmd.p2);
          if (!id1 || !id2) break;
          const { stepIdx, stepObj } = nextStep(
            cmd.stepTitle ?? `Lấy điểm ${cmd.label} trên ${cmd.p1}${cmd.p2}`,
            cmd.explanation ?? `Xác định điểm ${cmd.label} trên đoạn ${cmd.p1}${cmd.p2} theo tỉ lệ đề bài.`,
            'pencil'
          );
          addPoint3D(cmd.label, { kind: 'ratio', p1: id1, p2: id2, t: cmd.t }, stepIdx, stepObj, PALETTE.secondary);
          break;
        }

        case 'centroid3d': {
          const ids = cmd.points.map((l) => point3dIds.get(l)).filter((x): x is string => Boolean(x));
          if (ids.length === 3) {
            const { stepIdx, stepObj } = nextStep(
              cmd.stepTitle ?? `Xác định trọng tâm ${cmd.label} của ${cmd.points.join('')}`,
              cmd.explanation ?? `Lấy trọng tâm ${cmd.label} của tam giác ${cmd.points.join('')}.`,
              'compass'
            );
            addPoint3D(cmd.label, { kind: 'centroid', p1: ids[0], p2: ids[1], p3: ids[2] }, stepIdx, stepObj, PALETTE.accent);
          } else if (ids.length === 4) {
            const { stepIdx, stepObj } = nextStep(
              cmd.stepTitle ?? `Xác định tâm ${cmd.label} của ${cmd.points.join('')}`,
              cmd.explanation ?? `Lấy giao điểm hai đường chéo làm tâm ${cmd.label}.`,
              'ruler'
            );
            addPoint3D(cmd.label, { kind: 'centroid4', p1: ids[0], p2: ids[1], p3: ids[2], p4: ids[3] }, stepIdx, stepObj, PALETTE.accent);
          }
          break;
        }

        case 'projection3d': {
          const fromId = point3dIds.get(cmd.from);
          const aId = point3dIds.get(cmd.to[0]);
          const bId = point3dIds.get(cmd.to[1]);
          if (!fromId || !aId || !bId) break;
          const { stepIdx, stepObj } = nextStep(
            cmd.stepTitle ?? `Hạ ${cmd.from}${cmd.label} ⊥ ${cmd.to.join('')}`,
            cmd.explanation ?? `Trong mặt phẳng chứa ${cmd.from} và ${cmd.to.join('')}, kẻ ${cmd.from}${cmd.label} vuông góc với ${cmd.to.join('')}.`,
            'protractor'
          );
          const lblId = addPoint3D(cmd.label, { kind: 'projection_line', pointId: fromId, a: aId, b: bId }, stepIdx, stepObj, PALETTE.accent);
          addSegment3D(cmd.from, cmd.label, stepIdx, stepObj, { color: PALETTE.rose });
          const ra = uid('ra3');
          objects3d.push({
            id: ra,
            type: 'right_angle3d',
            label: '',
            p1: fromId,
            vertex: lblId,
            p3: aId,
            style: { color: PALETTE.accent },
            visible: true,
            stepIndex: stepIdx,
          });
          stepObj.objectIds.push(ra);
          break;
        }

        case 'intersect_lines3d': {
          const a1 = point3dIds.get(cmd.l1[0]);
          const a2 = point3dIds.get(cmd.l1[1]);
          const b1 = point3dIds.get(cmd.l2[0]);
          const b2 = point3dIds.get(cmd.l2[1]);
          if (!a1 || !a2 || !b1 || !b2) break;
          const { stepIdx, stepObj } = nextStep(
            cmd.stepTitle ?? `Xác định giao điểm ${cmd.label} = ${cmd.l1.join('')} ∩ ${cmd.l2.join('')}`,
            cmd.explanation ?? `Tìm giao điểm ${cmd.label} của hai đường thẳng đồng phẳng ${cmd.l1.join('')} và ${cmd.l2.join('')}.`,
            'ruler'
          );
          addPoint3D(cmd.label, { kind: 'intersection_lines', a1, a2, b1, b2 }, stepIdx, stepObj, PALETTE.accent);
          addSegment3D(cmd.l1[0], cmd.l1[1], stepIdx, stepObj, { color: PALETTE.aux });
          addSegment3D(cmd.l2[0], cmd.l2[1], stepIdx, stepObj, { color: PALETTE.aux });
          break;
        }

        case 'intersect_line_plane3d': {
          const l1 = point3dIds.get(cmd.line[0]);
          const l2 = point3dIds.get(cmd.line[1]);
          const p1 = point3dIds.get(cmd.plane[0]);
          const p2 = point3dIds.get(cmd.plane[1]);
          const p3 = point3dIds.get(cmd.plane[2]);
          if (!l1 || !l2 || !p1 || !p2 || !p3) break;
          const { stepIdx, stepObj } = nextStep(
            cmd.stepTitle ?? `Tìm giao điểm ${cmd.label} của ${cmd.line.join('')} với (${cmd.plane.join('')})`,
            cmd.explanation ?? `Xác định giao điểm ${cmd.label} của đường thẳng ${cmd.line.join('')} và mặt phẳng (${cmd.plane.join('')}).`,
            'ruler'
          );
          addPoint3D(cmd.label, { kind: 'intersection_line_plane', l1, l2, p1, p2, p3 }, stepIdx, stepObj, PALETTE.accent);
          break;
        }

        case 'segment3d': {
          const { stepIdx, stepObj } = nextStep(
            cmd.stepTitle ?? `Nối đoạn ${cmd.p1}${cmd.p2}`,
            cmd.explanation ?? `Nối hai điểm ${cmd.p1} và ${cmd.p2} trong không gian.`,
            'ruler'
          );
          addSegment3D(cmd.p1, cmd.p2, stepIdx, stepObj, {
            dashed: cmd.dashed ?? 'auto',
            color: cmd.color ?? PALETTE.secondary,
          });
          break;
        }

        case 'face3d': {
          const ids = cmd.pointIds.map((l) => point3dIds.get(l)).filter((x): x is string => Boolean(x));
          if (ids.length < 3) break;
          const { stepIdx, stepObj } = nextStep(
            cmd.stepTitle ?? `Tô mặt ${cmd.isCrossSection ? 'thiết diện' : 'phẳng'} (${cmd.pointIds.join('')})`,
            cmd.explanation ?? `Nối các cạnh khép kín tạo thành ${cmd.isCrossSection ? 'thiết diện' : 'mặt phẳng'} (${cmd.pointIds.join('')}).`,
            'pencil'
          );
          for (let i = 0; i < cmd.pointIds.length; i++) {
            addSegment3D(cmd.pointIds[i], cmd.pointIds[(i + 1) % cmd.pointIds.length], stepIdx, stepObj, {
              color: cmd.color ?? PALETTE.accent,
            });
          }
          const fid = uid('f3');
          objects3d.push({
            id: fid,
            type: 'face3d',
            label: cmd.pointIds.join(''),
            pointIds: ids,
            isCrossSection: cmd.isCrossSection ?? true,
            style: { color: cmd.color ?? PALETTE.accent, fillAlpha: 0.25 },
            visible: true,
            stepIndex: stepIdx,
          });
          stepObj.objectIds.push(fid);
          break;
        }
      }
    }
  }

  return {
    dimension,
    title,
    problemText,
    source,
    objects2d,
    objects3d,
    steps,
    commands,
    warnings,
  };
}
