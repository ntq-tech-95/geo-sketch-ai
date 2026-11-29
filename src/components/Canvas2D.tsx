import React, { useEffect, useRef, useState } from 'react';
import { dist, dot, projectPointOnLine, sub } from '../engine2d/math';
import { renderScene2D } from '../engine2d/renderer';
import { evaluateScene2D, hitTest2D, screenToWorld } from '../engine2d/solver';
import {
  ConstructionStep,
  GeoObject2D,
  Scene2DEvaluation,
  Tool2D,
  Vec2,
  ViewTransform2D,
} from '../engine2d/types';

interface Canvas2DProps {
  objects: GeoObject2D[];
  evalScene: Scene2DEvaluation;
  view: ViewTransform2D;
  onChangeView: (v: ViewTransform2D) => void;
  tool: Tool2D;
  showGrid: boolean;
  showAxes: boolean;
  showLabels: boolean;
  showMeasures: boolean;
  maxVisibleStep: number;
  highlightStep: number | null;
  activeStepIndex: number | null;
  activeStepToolHint?: ConstructionStep['toolHint'];
  showHandGuide: boolean;
  replayNonce: number;
  selectedIds: Set<string>;
  onSelectIds: (ids: Set<string>) => void;
  onUpdateObjects: (objs: GeoObject2D[], pushHistory?: boolean) => void;
  onAddConstructed: (newObjs: GeoObject2D[], step: Omit<ConstructionStep, 'id' | 'index'>) => void;
  canvasRefOut?: React.RefObject<HTMLCanvasElement | null>;
}

const NEXT_LABELS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

function pickNextPointLabel(objects: GeoObject2D[]): string {
  const used = new Set(objects.filter((o) => o.type === 'point').map((o) => o.label));
  for (const ch of NEXT_LABELS) {
    if (!used.has(ch)) return ch;
  }
  let i = 1;
  while (used.has(`P${i}`)) i++;
  return `P${i}`;
}

export const Canvas2D: React.FC<Canvas2DProps> = ({
  objects,
  evalScene,
  view,
  onChangeView,
  tool,
  showGrid,
  showAxes,
  showLabels,
  showMeasures,
  maxVisibleStep,
  highlightStep,
  activeStepIndex,
  activeStepToolHint,
  showHandGuide,
  replayNonce,
  selectedIds,
  onSelectIds,
  onUpdateObjects,
  onAddConstructed,
  canvasRefOut,
}) => {
  const internalRef = useRef<HTMLCanvasElement | null>(null);
  const canvasRef = canvasRefOut ?? internalRef;
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [size, setSize] = useState({ width: 900, height: 600 });
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [mouseWorld, setMouseWorld] = useState<Vec2 | null>(null);
  const [pendingIds, setPendingIds] = useState<string[]>([]);
  const [pulsePhase, setPulsePhase] = useState(0);
  const [stepProgress, setStepProgress] = useState(1);
  const [textDraft, setTextDraft] = useState<{
    screenPos: Vec2;
    worldPos: Vec2;
    attachSegment?: { p1: string; p2: string; labelPair: string };
    editingId?: string;
    value: string;
    color: string;
  } | null>(null);

  const dragRef = useRef<{
    kind: 'pan' | 'point' | 'text';
    startScreen: Vec2;
    startPan: Vec2;
    pointId?: string;
    textId?: string;
    moved: boolean;
  } | null>(null);

  // Clear pending clicks when tool changes
  useEffect(() => {
    setPendingIds([]);
  }, [tool]);

  // Resize observer
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) {
          setSize({ width: Math.floor(width), height: Math.floor(height) });
        }
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Teaching step hand-drawing animation (0 -> 1 over ~1150ms)
  useEffect(() => {
    if (activeStepIndex === null || !showHandGuide) {
      setStepProgress(1);
      return;
    }
    setStepProgress(0);
    let raf = 0;
    const duration = 1400;
    const start = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      setStepProgress(p);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [activeStepIndex, replayNonce, showHandGuide]);

  // Teaching highlight pulse animation
  useEffect(() => {
    if (highlightStep === null) return;
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      setPulsePhase(((now - start) / 1400) % 1);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [highlightStep]);

  // Render frame
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.floor(size.width * dpr);
    canvas.height = Math.floor(size.height * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const previewPts: Vec2[] = [];
    for (const pid of pendingIds) {
      const ep = evalScene.points.get(pid);
      if (ep?.valid) previewPts.push(ep.pos);
    }

    renderScene2D(ctx, size.width, size.height, objects, evalScene, view, {
      showGrid,
      showAxes,
      showLabels,
      showMeasures,
      maxVisibleStep,
      highlightStep,
      activeStepIndex,
      activeStepProgress: stepProgress,
      activeStepToolHint,
      showHandGuide,
      selectedIds,
      hoveredId,
      pulsePhase,
      activeToolPreview:
        previewPts.length > 0
          ? { points: previewPts, mouseWorld, tool }
          : undefined,
    });
  }, [
    canvasRef,
    size,
    objects,
    evalScene,
    view,
    showGrid,
    showAxes,
    showLabels,
    showMeasures,
    maxVisibleStep,
    highlightStep,
    activeStepIndex,
    stepProgress,
    activeStepToolHint,
    showHandGuide,
    selectedIds,
    hoveredId,
    pulsePhase,
    pendingIds,
    mouseWorld,
    tool,
  ]);

  const getLocalPos = (e: React.MouseEvent): Vec2 => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const createOrPickPoint = (screenPos: Vec2, worldPos: Vec2, createdAccumulator: GeoObject2D[]): string => {
    const hit = hitTest2D(screenPos, objects, evalScene, view, maxVisibleStep);
    if (hit && hit.type === 'point') return hit.id;

    const label = pickNextPointLabel([...objects, ...createdAccumulator]);
    const id = `p2_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    let def: Extract<GeoObject2D, { type: 'point' }>['def'] = { kind: 'free', x: worldPos.x, y: worldPos.y };

    if (hit && hit.type === 'line') {
      const el = evalScene.lines.get(hit.id);
      if (el?.valid) {
        if (el.mode === 'segment' && el.end) {
          const ab = sub(el.end, el.origin);
          const len2 = dot(ab, ab);
          const t = len2 > 1e-8 ? Math.max(0, Math.min(1, dot(sub(worldPos, el.origin), ab) / len2)) : 0.5;
          def = { kind: 'on_line', lineId: hit.id, t };
        } else {
          const proj = projectPointOnLine(worldPos, el.origin, el.dir);
          def = { kind: 'on_line', lineId: hit.id, t: proj.t };
        }
      }
    } else if (hit && hit.type === 'circle') {
      const ec = evalScene.circles.get(hit.id);
      if (ec?.valid) {
        const ang = Math.atan2(worldPos.y - ec.center.y, worldPos.x - ec.center.x);
        def = { kind: 'on_circle', circleId: hit.id, angle: ang };
      }
    }

    const ptObj: GeoObject2D = {
      id,
      type: 'point',
      label,
      def,
      style: { color: '#f8fafc', showLabel: true, pointRadius: 5 },
      visible: true,
      stepIndex: 0,
    };
    createdAccumulator.push(ptObj);
    return id;
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    const sPos = getLocalPos(e);
    const wPos = screenToWorld(sPos, view);

    // Pan with middle mouse, alt+click, or pan tool
    if (e.button === 1 || tool === 'pan' || (e.button === 0 && e.altKey)) {
      dragRef.current = {
        kind: 'pan',
        startScreen: sPos,
        startPan: { x: view.panX, y: view.panY },
        moved: false,
      };
      return;
    }

    if (e.button !== 0) return;

    const hit = hitTest2D(sPos, objects, evalScene, view, maxVisibleStep);

    if (tool === 'select') {
      if (hit) {
        onSelectIds(new Set([hit.id]));
        if (hit.type === 'point' && (hit.def.kind === 'free' || hit.def.kind === 'on_line' || hit.def.kind === 'on_circle')) {
          dragRef.current = {
            kind: 'point',
            startScreen: sPos,
            startPan: { x: view.panX, y: view.panY },
            pointId: hit.id,
            moved: false,
          };
        } else if (hit.type === 'text') {
          dragRef.current = {
            kind: 'text',
            startScreen: sPos,
            startPan: { x: view.panX, y: view.panY },
            textId: hit.id,
            moved: false,
          };
        }
      } else {
        onSelectIds(new Set());
        dragRef.current = {
          kind: 'pan',
          startScreen: sPos,
          startPan: { x: view.panX, y: view.panY },
          moved: false,
        };
      }
      return;
    }

    if (tool === 'text_note') {
      if (hit && hit.type === 'text') {
        setTextDraft({
          screenPos: sPos,
          worldPos: wPos,
          editingId: hit.id,
          value: hit.text,
          color: hit.style.color || '#fef08a',
        });
        return;
      }
      if (hit && hit.type === 'line' && hit.def.kind === 'segment') {
        const segDef = hit.def;
        const el = evalScene.lines.get(hit.id);
        const p1Obj = objects.find((o) => o.id === segDef.p1);
        const p2Obj = objects.find((o) => o.id === segDef.p2);
        const labelPair = `${p1Obj?.label ?? ''}${p2Obj?.label ?? ''}`;
        const existing = objects.find(
          (o) =>
            o.type === 'text' &&
            o.attachSegment &&
            ((o.attachSegment.p1 === segDef.p1 && o.attachSegment.p2 === segDef.p2) ||
              (o.attachSegment.p1 === segDef.p2 && o.attachSegment.p2 === segDef.p1))
        );
        if (existing && existing.type === 'text') {
          setTextDraft({
            screenPos: sPos,
            worldPos: wPos,
            editingId: existing.id,
            attachSegment: { p1: segDef.p1, p2: segDef.p2, labelPair },
            value: existing.text,
            color: existing.style.color || '#fef08a',
          });
          return;
        }
        const rawLen = el?.valid && el.end ? dist(el.origin, el.end) : 0;
        const suggested = rawLen > 0 ? `${rawLen.toFixed(1).replace(/\.0$/, '')} cm` : '';
        setTextDraft({
          screenPos: sPos,
          worldPos: wPos,
          attachSegment: { p1: segDef.p1, p2: segDef.p2, labelPair },
          value: suggested,
          color: '#fef08a',
        });
        return;
      }
      setTextDraft({
        screenPos: sPos,
        worldPos: wPos,
        value: '',
        color: '#f8fafc',
      });
      return;
    }

    const tempObjs: GeoObject2D[] = [];
    const uid = (p: string) => `${p}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

    if (tool === 'point') {
      const pid = createOrPickPoint(sPos, wPos, tempObjs);
      if (tempObjs.length > 0) {
        const pt = tempObjs[0];
        onAddConstructed(tempObjs, {
          title: `Chấm điểm ${pt.label}`,
          explanation: `Tạo điểm ${pt.label} trên mặt phẳng làm việc.`,
          objectIds: [pid],
          toolHint: 'pencil',
        });
      }
      return;
    }

    if (tool === 'segment' || tool === 'line' || tool === 'ray' || tool === 'perpendicular_bisector') {
      const pid = createOrPickPoint(sPos, wPos, tempObjs);
      if (tempObjs.length > 0) {
        onAddConstructed(tempObjs, {
          title: `Lấy điểm ${tempObjs[0].label}`,
          explanation: `Xác định điểm ${tempObjs[0].label}.`,
          objectIds: [pid],
          toolHint: 'pencil',
        });
      }
      if (pendingIds.length === 0) {
        setPendingIds([pid]);
      } else {
        const p1 = pendingIds[0];
        if (p1 === pid) return;
        const lid = uid('l2');
        const kind = tool;
        const newLine: GeoObject2D = {
          id: lid,
          type: 'line',
          label: '',
          def: { kind, p1, p2: pid },
          style: {
            color: tool === 'perpendicular_bisector' ? '#c084fc' : '#38bdf8',
            strokeWidth: 2.2,
            dashed: tool === 'perpendicular_bisector',
          },
          visible: true,
          stepIndex: 0,
        };
        const titleMap = {
          segment: 'Vẽ đoạn thẳng',
          line: 'Vẽ đường thẳng',
          ray: 'Vẽ tia',
          perpendicular_bisector: 'Vẽ đường trung trực',
        };
        onAddConstructed([newLine], {
          title: titleMap[tool],
          explanation: `${titleMap[tool]} đi qua hai điểm đã chọn.`,
          objectIds: [lid],
          toolHint: tool === 'perpendicular_bisector' ? 'compass' : 'ruler',
        });
        setPendingIds([]);
      }
      return;
    }

    if (tool === 'circle_cp') {
      const pid = createOrPickPoint(sPos, wPos, tempObjs);
      if (tempObjs.length > 0) {
        onAddConstructed(tempObjs, {
          title: `Lấy điểm ${tempObjs[0].label}`,
          explanation: `Tạo điểm ${tempObjs[0].label}.`,
          objectIds: [pid],
          toolHint: 'pencil',
        });
      }
      if (pendingIds.length === 0) {
        setPendingIds([pid]);
      } else {
        const cId = pendingIds[0];
        if (cId === pid) return;
        const cid = uid('c2');
        const circ: GeoObject2D = {
          id: cid,
          type: 'circle',
          label: '',
          def: { kind: 'center_point', centerId: cId, throughId: pid },
          style: { color: '#60a5fa', strokeWidth: 2 },
          visible: true,
          stepIndex: 0,
        };
        onAddConstructed([circ], {
          title: 'Dựng đường tròn biết tâm và điểm qua',
          explanation: 'Đặt mũi nhọn compa tại tâm và mở bán kính tới điểm thứ hai để quay đường tròn.',
          objectIds: [cid],
          toolHint: 'compass',
        });
        setPendingIds([]);
      }
      return;
    }

    if (tool === 'midpoint') {
      if (!hit || hit.type !== 'point') return;
      if (pendingIds.length === 0) {
        setPendingIds([hit.id]);
      } else {
        const p1 = pendingIds[0];
        if (p1 === hit.id) return;
        const lbl = pickNextPointLabel(objects);
        const midId = uid('p2');
        const midPt: GeoObject2D = {
          id: midId,
          type: 'point',
          label: lbl,
          def: { kind: 'midpoint', p1, p2: hit.id },
          style: { color: '#34d399', showLabel: true, pointRadius: 5 },
          visible: true,
          stepIndex: 0,
        };
        onAddConstructed([midPt], {
          title: `Xác định trung điểm ${lbl}`,
          explanation: `Lấy điểm ${lbl} chia đôi đoạn nối hai điểm đã chọn.`,
          objectIds: [midId],
          toolHint: 'compass',
        });
        setPendingIds([]);
      }
      return;
    }

    if (tool === 'perpendicular' || tool === 'parallel') {
      if (pendingIds.length === 0) {
        if (hit && (hit.type === 'point' || hit.type === 'line')) {
          setPendingIds([hit.id]);
        }
      } else {
        const firstObj = objects.find((o) => o.id === pendingIds[0]);
        if (!firstObj || !hit) return;
        let ptId: string | null = null;
        let lineId: string | null = null;
        if (firstObj.type === 'point' && hit.type === 'line') {
          ptId = firstObj.id;
          lineId = hit.id;
        } else if (firstObj.type === 'line' && hit.type === 'point') {
          lineId = firstObj.id;
          ptId = hit.id;
        }
        if (ptId && lineId) {
          const lid = uid('l2');
          const newLine: GeoObject2D = {
            id: lid,
            type: 'line',
            label: '',
            def: { kind: tool, pointId: ptId, lineId },
            style: { color: tool === 'perpendicular' ? '#c084fc' : '#34d399', strokeWidth: 2, dashed: true },
            visible: true,
            stepIndex: 0,
          };
          onAddConstructed([newLine], {
            title: tool === 'perpendicular' ? 'Dựng đường thẳng vuông góc' : 'Dựng đường thẳng song song',
            explanation:
              tool === 'perpendicular'
                ? 'Qua điểm đã chọn, kẻ đường thẳng vuông góc với đường thẳng mục tiêu.'
                : 'Qua điểm đã chọn, kẻ đường thẳng song song với đường thẳng mục tiêu.',
            objectIds: [lid],
            toolHint: tool === 'perpendicular' ? 'protractor' : 'ruler',
          });
          setPendingIds([]);
        }
      }
      return;
    }

    if (tool === 'angle_bisector' || tool === 'angle') {
      if (!hit || hit.type !== 'point') return;
      const next = [...pendingIds, hit.id];
      if (next.length < 3) {
        setPendingIds(next);
      } else {
        const [p1, vertex, p3] = next;
        if (tool === 'angle_bisector') {
          const lid = uid('l2');
          const bis: GeoObject2D = {
            id: lid,
            type: 'line',
            label: '',
            def: { kind: 'angle_bisector', p1, vertex, p3 },
            style: { color: '#c084fc', strokeWidth: 2, dashed: true },
            visible: true,
            stepIndex: 0,
          };
          onAddConstructed([bis], {
            title: 'Vẽ tia phân giác của góc',
            explanation: 'Đặt thước đo độ tại đỉnh góc và dựng tia phân giác chia góc thành hai phần bằng nhau.',
            objectIds: [lid],
            toolHint: 'angle_protractor',
          });
        } else {
          const aid = uid('ang2');
          const ang: GeoObject2D = {
            id: aid,
            type: 'angle',
            label: '',
            p1,
            vertex,
            p3,
            showMeasure: true,
            style: { color: '#fbbf24' },
            visible: true,
            stepIndex: 0,
          };
          onAddConstructed([ang], {
            title: 'Đo góc',
            explanation: 'Hiển thị cung góc và số đo độ của góc đã chọn.',
            objectIds: [aid],
            toolHint: 'protractor',
          });
        }
        setPendingIds([]);
      }
      return;
    }

    if (tool === 'tangent') {
      if (pendingIds.length === 0) {
        if (hit && (hit.type === 'point' || hit.type === 'circle')) setPendingIds([hit.id]);
      } else {
        const first = objects.find((o) => o.id === pendingIds[0]);
        if (!first || !hit) return;
        let ptId: string | null = null;
        let circId: string | null = null;
        if (first.type === 'point' && hit.type === 'circle') {
          ptId = first.id;
          circId = hit.id;
        } else if (first.type === 'circle' && hit.type === 'point') {
          circId = first.id;
          ptId = hit.id;
        }
        if (ptId && circId) {
          const ep = evalScene.points.get(ptId);
          const ec = evalScene.circles.get(circId);
          if (ep?.valid && ec?.valid) {
            const onCircle = Math.abs(dist(ep.pos, ec.center) - ec.radius) < 0.15;
            if (onCircle) {
              const lid = uid('l2');
              onAddConstructed(
                [
                  {
                    id: lid,
                    type: 'line',
                    label: '',
                    def: { kind: 'tangent_at', pointId: ptId, circleId: circId },
                    style: { color: '#fb7185', strokeWidth: 2 },
                    visible: true,
                    stepIndex: 0,
                  },
                ],
                {
                  title: 'Vẽ tiếp tuyến tại tiếp điểm',
                  explanation: 'Vẽ đường thẳng qua điểm trên đường tròn và vuông góc với bán kính.',
                  objectIds: [lid],
                  toolHint: 'protractor',
                }
              );
            } else {
              const l1 = uid('l2');
              const l2 = uid('l2');
              onAddConstructed(
                [
                  {
                    id: l1,
                    type: 'line',
                    label: '',
                    def: { kind: 'tangent_from', pointId: ptId, circleId: circId, branch: 0 },
                    style: { color: '#fb7185', strokeWidth: 2 },
                    visible: true,
                    stepIndex: 0,
                  },
                  {
                    id: l2,
                    type: 'line',
                    label: '',
                    def: { kind: 'tangent_from', pointId: ptId, circleId: circId, branch: 1 },
                    style: { color: '#fb7185', strokeWidth: 2 },
                    visible: true,
                    stepIndex: 0,
                  },
                ],
                {
                  title: 'Vẽ hai tiếp tuyến đến đường tròn',
                  explanation: 'Từ điểm nằm ngoài đường tròn, dựng hai tiếp tuyến tiếp xúc với đường tròn.',
                  objectIds: [l1, l2],
                  toolHint: 'compass',
                }
              );
            }
          }
          setPendingIds([]);
        }
      }
      return;
    }

    if (tool === 'equal_mark') {
      if (!hit || hit.type !== 'line') return;
      const cur = hit.style.tickCount ?? 0;
      const nextTick = ((cur + 1) % 4) as 0 | 1 | 2 | 3;
      const updated = objects.map((o) =>
        o.id === hit.id ? { ...o, style: { ...o.style, tickCount: nextTick } } : o
      );
      onUpdateObjects(updated, true);
      return;
    }

    if (tool === 'locus') {
      if (!hit || hit.type !== 'point') return;
      if (pendingIds.length === 0) {
        setPendingIds([hit.id]);
      } else {
        const targetId = pendingIds[0];
        const driverId = hit.id;
        if (targetId === driverId) return;
        const driverObj = objects.find((o) => o.id === driverId);
        if (!driverObj || driverObj.type !== 'point' || (driverObj.def.kind !== 'on_circle' && driverObj.def.kind !== 'on_line')) {
          alert('Điểm dẫn (chọn thứ 2) phải là điểm nằm trên đường tròn hoặc đoạn/đường thẳng.');
          setPendingIds([]);
          return;
        }
        const lid = uid('loc2');
        const targetLbl = objects.find((o) => o.id === targetId)?.label ?? 'P';
        const driverLbl = driverObj.label;
        const locusObj: GeoObject2D = {
          id: lid,
          type: 'locus',
          label: `Quỹ tích ${targetLbl}`,
          targetPointId: targetId,
          driverPointId: driverId,
          style: { color: '#f472b6', strokeWidth: 2.4 },
          visible: true,
          stepIndex: 0,
        };
        onAddConstructed([locusObj], {
          title: `Dựng quỹ tích điểm ${targetLbl}`,
          explanation: `Cho điểm ${driverLbl} chuyển động trên quỹ đạo để vẽ tập hợp vị trí (quỹ tích) của điểm ${targetLbl}.`,
          objectIds: [lid],
          toolHint: 'pencil',
        });
        setPendingIds([]);
      }
      return;
    }

    if (tool === 'intersect') {
      if (!hit || (hit.type !== 'line' && hit.type !== 'circle')) return;
      if (pendingIds.length === 0) {
        setPendingIds([hit.id]);
      } else {
        const o1 = pendingIds[0];
        const o2 = hit.id;
        if (o1 === o2) return;
        const lbl1 = pickNextPointLabel(objects);
        const p1Id = uid('p2');
        const created: GeoObject2D[] = [
          {
            id: p1Id,
            type: 'point',
            label: lbl1,
            def: { kind: 'intersection', obj1: o1, obj2: o2, branch: 0 },
            style: { color: '#fbbf24', showLabel: true, pointRadius: 5 },
            visible: true,
            stepIndex: 0,
          },
        ];
        // Test if a second intersection exists
        const testEval = evaluateScene2D([...objects, ...created]);
        const p1Val = testEval.points.get(p1Id);
        const p2Id = uid('p2');
        const lbl2 = pickNextPointLabel([...objects, ...created]);
        const candidate2: GeoObject2D = {
          id: p2Id,
          type: 'point',
          label: lbl2,
          def: { kind: 'intersection', obj1: o1, obj2: o2, branch: 1 },
          style: { color: '#fbbf24', showLabel: true, pointRadius: 5 },
          visible: true,
          stepIndex: 0,
        };
        const testEval2 = evaluateScene2D([...objects, ...created, candidate2]);
        const p2Val = testEval2.points.get(p2Id);
        if (p1Val?.valid && p2Val?.valid && dist(p1Val.pos, p2Val.pos) > 1e-3) {
          created.push(candidate2);
        }
        onAddConstructed(created, {
          title: 'Xác định giao điểm',
          explanation: 'Tìm giao điểm của hai đối tượng hình học đã chọn.',
          objectIds: created.map((x) => x.id),
          toolHint: 'pencil',
        });
        setPendingIds([]);
      }
      return;
    }

    if (tool === 'polygon') {
      const pid = createOrPickPoint(sPos, wPos, tempObjs);
      if (tempObjs.length > 0) {
        onAddConstructed(tempObjs, {
          title: `Lấy đỉnh ${tempObjs[0].label}`,
          explanation: `Đặt đỉnh ${tempObjs[0].label} của đa giác.`,
          objectIds: [pid],
          toolHint: 'pencil',
        });
      }
      if (pendingIds.length >= 3 && pid === pendingIds[0]) {
        const polyId = uid('poly2');
        const created: GeoObject2D[] = [
          {
            id: polyId,
            type: 'polygon',
            label: 'Đa giác',
            pointIds: pendingIds,
            style: { color: '#38bdf8', fillAlpha: 0.1 },
            visible: true,
            stepIndex: 0,
          },
        ];
        for (let i = 0; i < pendingIds.length; i++) {
          created.push({
            id: uid('l2'),
            type: 'line',
            label: '',
            def: { kind: 'segment', p1: pendingIds[i], p2: pendingIds[(i + 1) % pendingIds.length] },
            style: { color: '#38bdf8', strokeWidth: 2.2 },
            visible: true,
            stepIndex: 0,
          });
        }
        onAddConstructed(created, {
          title: 'Khép kín đa giác',
          explanation: 'Nối các đỉnh liên tiếp tạo thành đa giác hoàn chỉnh.',
          objectIds: created.map((x) => x.id),
          toolHint: 'ruler',
        });
        setPendingIds([]);
      } else if (!pendingIds.includes(pid)) {
        setPendingIds([...pendingIds, pid]);
      }
    }
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    const sPos = getLocalPos(e);
    const wPos = screenToWorld(sPos, view);
    setMouseWorld(wPos);

    const drag = dragRef.current;
    if (!drag) {
      const hit = hitTest2D(sPos, objects, evalScene, view, maxVisibleStep);
      setHoveredId(hit ? hit.id : null);
      return;
    }

    if (drag.kind === 'pan') {
      const dx = sPos.x - drag.startScreen.x;
      const dy = sPos.y - drag.startScreen.y;
      onChangeView({ ...view, panX: drag.startPan.x + dx, panY: drag.startPan.y + dy });
      drag.moved = true;
    } else if (drag.kind === 'point' && drag.pointId) {
      drag.moved = true;
      const updated = objects.map((o) => {
        if (o.id !== drag.pointId || o.type !== 'point') return o;
        if (o.def.kind === 'free') {
          return { ...o, def: { kind: 'free' as const, x: wPos.x, y: wPos.y } };
        }
        if (o.def.kind === 'on_line') {
          const el = evalScene.lines.get(o.def.lineId);
          if (!el?.valid) return o;
          if (el.mode === 'segment' && el.end) {
            const ab = sub(el.end, el.origin);
            const len2 = dot(ab, ab);
            const t = len2 > 1e-8 ? Math.max(0, Math.min(1, dot(sub(wPos, el.origin), ab) / len2)) : 0.5;
            return { ...o, def: { ...o.def, t } };
          }
          const proj = projectPointOnLine(wPos, el.origin, el.dir);
          return { ...o, def: { ...o.def, t: el.mode === 'ray' ? Math.max(0, proj.t) : proj.t } };
        }
        if (o.def.kind === 'on_circle') {
          const ec = evalScene.circles.get(o.def.circleId);
          if (!ec?.valid) return o;
          const angle = Math.atan2(wPos.y - ec.center.y, wPos.x - ec.center.x);
          return { ...o, def: { ...o.def, angle } };
        }
        return o;
      });
      onUpdateObjects(updated, false);
    } else if (drag.kind === 'text' && drag.textId) {
      drag.moved = true;
      const updated = objects.map((o) => {
        if (o.id !== drag.textId || o.type !== 'text') return o;
        return { ...o, pos: { x: wPos.x, y: wPos.y }, attachSegment: undefined };
      });
      onUpdateObjects(updated, false);
    }
  };

  const handleMouseUp = () => {
    if ((dragRef.current?.kind === 'point' || dragRef.current?.kind === 'text') && dragRef.current.moved) {
      onUpdateObjects(objects, true);
    }
    dragRef.current = null;
  };

  const handleDoubleClick = (e: React.MouseEvent) => {
    const sPos = getLocalPos(e);
    const wPos = screenToWorld(sPos, view);
    const hit = hitTest2D(sPos, objects, evalScene, view, maxVisibleStep);
    if (hit && hit.type === 'text') {
      setTextDraft({
        screenPos: sPos,
        worldPos: wPos,
        editingId: hit.id,
        value: hit.text,
        color: hit.style.color || '#fef08a',
      });
    }
  };

  const commitTextDraft = () => {
    if (!textDraft) return;
    const trimmed = textDraft.value.trim();
    if (textDraft.editingId) {
      if (!trimmed) {
        onUpdateObjects(
          objects.filter((o) => o.id !== textDraft.editingId),
          true
        );
      } else {
        onUpdateObjects(
          objects.map((o) =>
            o.id === textDraft.editingId && o.type === 'text'
              ? { ...o, text: trimmed, label: trimmed, style: { ...o.style, color: textDraft.color } }
              : o
          ),
          true
        );
      }
      setTextDraft(null);
      return;
    }
    if (!trimmed) {
      setTextDraft(null);
      return;
    }
    const id = `txt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const newTextObj: GeoObject2D = {
      id,
      type: 'text',
      label: trimmed,
      text: trimmed,
      pos: textDraft.attachSegment ? undefined : textDraft.worldPos,
      attachSegment: textDraft.attachSegment
        ? { p1: textDraft.attachSegment.p1, p2: textDraft.attachSegment.p2, offset: 0.42 }
        : undefined,
      fontSize: 13,
      style: { color: textDraft.color, showLabel: true },
      visible: true,
      stepIndex: 0,
    };
    onAddConstructed([newTextObj], {
      title: textDraft.attachSegment?.labelPair
        ? `Ghi độ dài "${trimmed}" lên ${textDraft.attachSegment.labelPair}`
        : `Thêm ghi chú "${trimmed}"`,
      explanation: textDraft.attachSegment?.labelPair
        ? `Gắn ký hiệu độ dài ${trimmed} trên đoạn thẳng ${textDraft.attachSegment.labelPair}.`
        : `Thêm nhãn chữ "${trimmed}" trên hình vẽ.`,
      objectIds: [id],
      toolHint: 'pencil',
    });
    setTextDraft(null);
  };

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const sPos = getLocalPos(e);
    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
    const nextZoom = Math.max(12, Math.min(350, view.zoom * factor));
    const scaleRatio = nextZoom / view.zoom;
    onChangeView({
      zoom: nextZoom,
      panX: sPos.x - (sPos.x - view.panX) * scaleRatio,
      panY: sPos.y - (sPos.y - view.panY) * scaleRatio,
    });
  };

  const toolHintText: Record<Tool2D, string> = {
    select: 'Kéo điểm tự do hoặc điểm trên đường để kiểm chứng tính chất hình học động',
    pan: 'Kéo chuột để di chuyển mặt phẳng vẽ (hoặc giữ Alt + kéo)',
    point: 'Nhấp lên mặt phẳng, cạnh hoặc đường tròn để đặt điểm',
    segment: pendingIds.length ? 'Chọn điểm thứ 2 để hoàn thành đoạn thẳng' : 'Chọn điểm thứ 1 của đoạn thẳng',
    line: pendingIds.length ? 'Chọn điểm thứ 2 của đường thẳng' : 'Chọn điểm thứ 1 của đường thẳng',
    ray: pendingIds.length ? 'Chọn điểm hướng tia' : 'Chọn gốc của tia',
    circle_cp: pendingIds.length ? 'Chọn điểm trên đường tròn' : 'Chọn tâm đường tròn',
    polygon:
      pendingIds.length >= 3
        ? `Đã chọn ${pendingIds.length} đỉnh — nhấp lại đỉnh đầu tiên để khép kín đa giác`
        : 'Nhấp lần lượt các đỉnh của đa giác',
    midpoint: pendingIds.length ? 'Chọn điểm thứ 2 để lấy trung điểm' : 'Chọn điểm thứ 1',
    perpendicular: pendingIds.length ? 'Chọn đối tượng còn lại (điểm ↔ đường)' : 'Chọn điểm hoặc đường thẳng',
    parallel: pendingIds.length ? 'Chọn đối tượng còn lại (điểm ↔ đường)' : 'Chọn điểm hoặc đường thẳng',
    perpendicular_bisector: pendingIds.length ? 'Chọn đầu mút thứ 2' : 'Chọn đầu mút thứ 1 để dựng đường trung trực',
    angle_bisector: `Chọn 3 điểm (đỉnh góc ở giữa) — đã chọn ${pendingIds.length}/3`,
    tangent: pendingIds.length ? 'Chọn đối tượng còn lại (điểm ↔ đường tròn)' : 'Chọn điểm hoặc đường tròn',
    intersect: pendingIds.length ? 'Chọn đường/đường tròn thứ 2 để lấy giao điểm' : 'Chọn đường thẳng hoặc đường tròn thứ 1',
    angle: `Chọn 3 điểm (đỉnh góc ở giữa) để đo góc — đã chọn ${pendingIds.length}/3`,
    locus: pendingIds.length ? 'Chọn điểm dẫn (điểm chạy trên đường tròn hoặc đường thẳng)' : 'Chọn điểm phụ thuộc cần vẽ quỹ tích',
    equal_mark: 'Nhấp vào đoạn thẳng để đánh dấu/đổi số vạch bằng nhau (1, 2, 3 gạch)',
    text_note: 'Nhấp vào đoạn thẳng để ghi độ dài (vd: 6 cm, a), hoặc nhấp chỗ trống để viết chữ bất kỳ (nhấp đúp để sửa)',
  };

  return (
    <div ref={containerRef} className="relative h-full w-full overflow-hidden select-none">
      <canvas
        ref={canvasRef}
        className={`h-full w-full block ${
          tool === 'pan' ? 'cursor-grab active:cursor-grabbing' : hoveredId ? 'cursor-pointer' : 'cursor-crosshair'
        }`}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onDoubleClick={handleDoubleClick}
        onWheel={handleWheel}
      />
      {textDraft && (
        <div
          className="absolute z-30 w-64 rounded-xl border border-sky-500/60 bg-slate-900/95 p-2.5 shadow-2xl backdrop-blur"
          style={{
            left: Math.max(12, Math.min(size.width - 270, textDraft.screenPos.x + 10)),
            top: Math.max(12, Math.min(size.height - 150, textDraft.screenPos.y + 10)),
          }}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold text-sky-300">
            <span>
              {textDraft.attachSegment?.labelPair
                ? `Ký hiệu trên cạnh ${textDraft.attachSegment.labelPair}`
                : textDraft.editingId
                  ? 'Sửa nhãn / độ dài'
                  : 'Thêm chữ / ký hiệu trên hình'}
            </span>
            <button
              type="button"
              onClick={() => setTextDraft(null)}
              className="text-slate-400 hover:text-white"
            >
              ✕
            </button>
          </div>
          <input
            type="text"
            autoFocus
            value={textDraft.value}
            onChange={(e) => setTextDraft((prev) => (prev ? { ...prev, value: e.target.value } : null))}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commitTextDraft();
              } else if (e.key === 'Escape') {
                setTextDraft(null);
              }
            }}
            placeholder="VD: 6 cm, a, R = 5, S = 24 cm²..."
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white outline-none focus:border-sky-500"
          />
          <div className="mt-1.5 flex flex-wrap gap-1">
            {[' cm', '°', '²', '√', '⊥', '//', 'Δ', 'α'].map((sym) => (
              <button
                key={sym}
                type="button"
                onClick={() =>
                  setTextDraft((prev) => (prev ? { ...prev, value: `${prev.value}${sym}` } : null))
                }
                className="rounded border border-slate-700 bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-200 hover:border-sky-500 hover:text-white"
              >
                {sym.trim()}
              </button>
            ))}
          </div>
          <div className="mt-2 flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              {['#fef08a', '#38bdf8', '#f8fafc', '#4ade80', '#fb7185'].map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setTextDraft((prev) => (prev ? { ...prev, color: c } : null))}
                  className={`h-4 w-4 rounded-full border ${
                    textDraft.color === c ? 'scale-110 border-white ring-1 ring-sky-400' : 'border-slate-600'
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
            <div className="flex items-center gap-1.5">
              {textDraft.editingId && (
                <button
                  type="button"
                  onClick={() => {
                    onUpdateObjects(
                      objects.filter((o) => o.id !== textDraft.editingId),
                      true
                    );
                    setTextDraft(null);
                  }}
                  className="rounded-md border border-rose-500/40 bg-rose-500/15 px-2 py-1 text-[11px] font-semibold text-rose-300 hover:bg-rose-500/25"
                >
                  Xóa
                </button>
              )}
              <button
                type="button"
                onClick={commitTextDraft}
                className="rounded-md bg-sky-500 px-2.5 py-1 text-[11px] font-bold text-slate-950 hover:bg-sky-400"
              >
                Lưu
              </button>
            </div>
          </div>
        </div>
      )}
      <div className="pointer-events-none absolute top-3 left-3 rounded-lg border border-slate-700/70 bg-slate-900/80 px-3 py-1.5 text-xs text-slate-300 backdrop-blur">
        {toolHintText[tool]}
      </div>
      {mouseWorld && (
        <div className="pointer-events-none absolute top-3 right-3 rounded-lg border border-slate-700/70 bg-slate-900/80 px-2.5 py-1 font-mono text-[11px] text-slate-400 backdrop-blur">
          ({mouseWorld.x.toFixed(2)}, {mouseWorld.y.toFixed(2)})
        </div>
      )}
    </div>
  );
};
