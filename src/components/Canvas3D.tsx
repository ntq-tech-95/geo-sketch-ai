import React, { useEffect, useRef, useState } from 'react';
import { ConstructionStep } from '../engine2d/types';
import { project3D, renderScene3D } from '../engine3d/renderer';
import { evaluateScene3D } from '../engine3d/solver';
import { Camera3D, GeoObject3D, Vec3 } from '../engine3d/types';

interface Canvas3DProps {
  objects: GeoObject3D[];
  camera: Camera3D;
  onChangeCamera: (c: Camera3D) => void;
  onUpdateObjects?: (objs: GeoObject3D[]) => void;
  showGrid: boolean;
  showAxes: boolean;
  showLabels: boolean;
  maxVisibleStep: number;
  highlightStep: number | null;
  activeStepIndex: number | null;
  activeStepToolHint?: ConstructionStep['toolHint'];
  showHandGuide: boolean;
  replayNonce: number;
  autoRotate: boolean;
  canvasRefOut?: React.RefObject<HTMLCanvasElement | null>;
}

export const Canvas3D: React.FC<Canvas3DProps> = ({
  objects,
  camera,
  onChangeCamera,
  onUpdateObjects,
  showGrid,
  showAxes,
  showLabels,
  maxVisibleStep,
  highlightStep,
  activeStepIndex,
  activeStepToolHint,
  showHandGuide,
  replayNonce,
  autoRotate,
  canvasRefOut,
}) => {
  const internalRef = useRef<HTMLCanvasElement | null>(null);
  const canvasRef = canvasRefOut ?? internalRef;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ width: 900, height: 600 });
  const [pulsePhase, setPulsePhase] = useState(0);
  const [stepProgress, setStepProgress] = useState(1);

  const dragRef = useRef<{
    mode: 'orbit' | 'pan' | 'point';
    startX: number;
    startY: number;
    startCam: Camera3D;
    pointId?: string;
    startPoint?: Vec3;
  } | null>(null);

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

  useEffect(() => {
    if (activeStepIndex === null || !showHandGuide) {
      setStepProgress(1);
      return;
    }
    setStepProgress(0);
    let raf = 0;
    const duration = 1300;
    const start = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      setStepProgress(p);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [activeStepIndex, replayNonce, showHandGuide]);

  useEffect(() => {
    if (highlightStep === null && !autoRotate) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      if (highlightStep !== null) {
        setPulsePhase((p) => (p + dt * 0.7) % 1);
      }
      if (autoRotate && !dragRef.current) {
        onChangeCamera({ ...camera, yaw: camera.yaw + dt * 0.38 });
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [highlightStep, autoRotate, camera, onChangeCamera]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.floor(size.width * dpr);
    canvas.height = Math.floor(size.height * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const pointsMap = evaluateScene3D(objects);
    renderScene3D(ctx, size.width, size.height, objects, pointsMap, camera, {
      showGrid,
      showAxes,
      showLabels,
      maxVisibleStep,
      highlightStep,
      activeStepIndex,
      activeStepProgress: stepProgress,
      activeStepToolHint,
      showHandGuide,
      pulsePhase,
    });
  }, [
    canvasRef,
    size,
    objects,
    camera,
    showGrid,
    showAxes,
    showLabels,
    maxVisibleStep,
    highlightStep,
    activeStepIndex,
    stepProgress,
    activeStepToolHint,
    showHandGuide,
    pulsePhase,
  ]);

  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.ctrlKey && e.button === 0 && onUpdateObjects) {
      const rect = canvasRef.current!.getBoundingClientRect();
      const lx = e.clientX - rect.left;
      const ly = e.clientY - rect.top;
      const pointsMap = evaluateScene3D(objects);
      const cx = size.width / 2;
      const cy = size.height / 2;
      for (const obj of objects) {
        if (obj.type !== 'point3d' || obj.def.kind !== 'free' || !obj.visible || obj.stepIndex > maxVisibleStep) continue;
        const pos = pointsMap.get(obj.id);
        if (!pos) continue;
        const sp = project3D(pos, camera, cx, cy);
        if (Math.hypot(lx - sp.sx, ly - sp.sy) <= 15) {
          dragRef.current = {
            mode: 'point',
            startX: e.clientX,
            startY: e.clientY,
            startCam: camera,
            pointId: obj.id,
            startPoint: { ...pos },
          };
          return;
        }
      }
    }

    dragRef.current = {
      mode: e.shiftKey || e.button === 2 || e.button === 1 ? 'pan' : 'orbit',
      startX: e.clientX,
      startY: e.clientY,
      startCam: camera,
    };
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (drag.mode === 'point' && drag.pointId && drag.startPoint && onUpdateObjects) {
      const sinY = Math.sin(camera.yaw);
      const cosY = Math.cos(camera.yaw);
      const dRight = dx / camera.zoom;
      const dZ = -dy / camera.zoom;
      const updated = objects.map((o) => {
        if (o.id !== drag.pointId || o.type !== 'point3d') return o;
        return {
          ...o,
          def: {
            kind: 'free' as const,
            x: drag.startPoint!.x - sinY * dRight,
            y: drag.startPoint!.y + cosY * dRight,
            z: drag.startPoint!.z + dZ,
          },
        };
      });
      onUpdateObjects(updated);
    } else if (drag.mode === 'orbit') {
      const nextPitch = Math.max(-1.45, Math.min(1.45, drag.startCam.pitch + dy * 0.008));
      onChangeCamera({
        ...drag.startCam,
        yaw: drag.startCam.yaw - dx * 0.009,
        pitch: nextPitch,
      });
    } else {
      onChangeCamera({
        ...drag.startCam,
        panX: drag.startCam.panX + dx,
        panY: drag.startCam.panY + dy,
      });
    }
  };

  const handleMouseUp = () => {
    dragRef.current = null;
  };

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.1 : 1 / 1.1;
    onChangeCamera({
      ...camera,
      zoom: Math.max(25, Math.min(240, camera.zoom * factor)),
    });
  };

  return (
    <div ref={containerRef} className="relative h-full w-full overflow-hidden select-none">
      <canvas
        ref={canvasRef}
        className="h-full w-full block cursor-grab active:cursor-grabbing"
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onWheel={handleWheel}
        onContextMenu={(e) => e.preventDefault()}
      />
      <div className="pointer-events-none absolute top-3 left-3 rounded-lg border border-slate-700/70 bg-slate-900/80 px-3 py-1.5 text-xs text-slate-300 backdrop-blur">
        Kéo chuột để xoay 3D • <kbd className="rounded bg-slate-800 px-1">Ctrl</kbd> + kéo đỉnh tự do để chỉnh chiều cao/vị trí • Cuộn để thu phóng
      </div>
    </div>
  );
};
