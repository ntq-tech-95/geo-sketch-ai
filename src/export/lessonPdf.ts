import { renderScene2D } from '../engine2d/renderer';
import { evaluateScene2D } from '../engine2d/solver';
import { ConstructionStep, GeoObject2D, ViewTransform2D } from '../engine2d/types';
import { renderScene3D } from '../engine3d/renderer';
import { evaluateScene3D } from '../engine3d/solver';
import { Camera3D, GeoObject3D } from '../engine3d/types';
import { APP_COPYRIGHT } from '../security/antiTamper';

export interface LessonExportParams {
  dimension: '2d' | '3d';
  problemText: string;
  steps: ConstructionStep[];
  objects2d: GeoObject2D[];
  objects3d: GeoObject3D[];
  view2d: ViewTransform2D;
  cam3d: Camera3D;
  showGrid: boolean;
  showAxes: boolean;
  showLabels: boolean;
  showMeasures: boolean;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function exportStepByStepLessonPdf(params: LessonExportParams): void {
  const w = 640;
  const h = 400;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const eval2d = params.dimension === '2d' ? evaluateScene2D(params.objects2d) : null;
  const eval3d = params.dimension === '3d' ? evaluateScene3D(params.objects3d) : null;

  // Adjust 2D pan to fit the offscreen 640x400 canvas cleanly
  const offView2d: ViewTransform2D = {
    zoom: params.view2d.zoom * 0.72,
    panX: w / 2,
    panY: h / 2 + 12,
  };

  const stepList = params.steps.length > 0
    ? params.steps
    : [{ id: 's0', index: 0, title: 'Hình vẽ tổng thể', explanation: 'Hình học tương tác.', objectIds: [] }];

  const stepCardsHtml = stepList
    .map((step, idx) => {
      if (params.dimension === '2d' && eval2d) {
        renderScene2D(ctx, w, h, params.objects2d, eval2d, offView2d, {
          showGrid: params.showGrid,
          showAxes: params.showAxes,
          showLabels: params.showLabels,
          showMeasures: params.showMeasures,
          maxVisibleStep: step.index,
          highlightStep: step.index,
          selectedIds: new Set(),
          hoveredId: null,
          pulsePhase: 0.25,
        });
      } else if (params.dimension === '3d' && eval3d) {
        renderScene3D(ctx, w, h, params.objects3d, eval3d, { ...params.cam3d, zoom: params.cam3d.zoom * 0.75 }, {
          showGrid: params.showGrid,
          showAxes: params.showAxes,
          showLabels: params.showLabels,
          maxVisibleStep: step.index,
          highlightStep: step.index,
          pulsePhase: 0.25,
        });
      }
      const imgUrl = canvas.toDataURL('image/png');
      return `
        <div class="card">
          <div class="card-head">
            <span class="badge">Bước ${idx + 1}</span>
            <strong>${escapeHtml(step.title)}</strong>
          </div>
          <p class="desc">${escapeHtml(step.explanation)}</p>
          <img src="${imgUrl}" alt="Bước ${idx + 1}" />
        </div>
      `;
    })
    .join('');

  const html = `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8" />
<title>Giáo án Dựng hình — GeoSketch AI (${APP_COPYRIGHT})</title>
<style>
  body { font-family: "Segoe UI", Arial, sans-serif; color: #0f172a; margin: 24px; background: #fff; }
  header { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #0284c7; padding-bottom: 10px; margin-bottom: 16px; }
  h1 { font-size: 18px; margin: 0; color: #0369a1; }
  .author { font-size: 12px; font-weight: 700; color: #334155; }
  .problem { background: #f1f5f9; border-left: 4px solid #0284c7; padding: 10px 14px; border-radius: 6px; margin-bottom: 18px; font-size: 13px; line-height: 1.5; }
  .grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 14px; }
  .card { border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px; break-inside: avoid; }
  .card-head { display: flex; align-items: center; gap: 8px; font-size: 13px; margin-bottom: 4px; }
  .badge { background: #f59e0b; color: #0f172a; font-weight: 700; font-size: 11px; padding: 2px 7px; border-radius: 4px; }
  .desc { font-size: 12px; color: #475569; margin: 4px 0 8px; min-height: 28px; }
  img { width: 100%; border-radius: 6px; border: 1px solid #1e293b; display: block; }
  footer { margin-top: 20px; text-align: center; font-size: 11px; color: #64748b; border-top: 1px solid #e2e8f0; padding-top: 8px; }
  @media print { body { margin: 12mm; } }
</style>
</head>
<body>
  <header>
    <h1>GeoSketch AI — Phiếu Hướng Dẫn Dựng Hình Từng Bước (${params.dimension.toUpperCase()})</h1>
    <div class="author">${APP_COPYRIGHT}</div>
  </header>
  <div class="problem"><strong>Đề bài:</strong> ${escapeHtml(params.problemText || 'Hình vẽ tự do')}</div>
  <div class="grid">${stepCardsHtml}</div>
  <footer>Tài liệu giảng dạy được tạo tự động bởi GeoSketch AI • Tác giả: NTQ TECH</footer>
  <script>window.onload = function() { setTimeout(function(){ window.print(); }, 250); };</script>
</body>
</html>`;

  const win = window.open('', '_blank');
  if (win) {
    win.document.open();
    win.document.write(html);
    win.document.close();
  } else {
    const blob = new Blob([html], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `giao-an-ntqtech-${Date.now()}.html`;
    a.click();
    URL.revokeObjectURL(url);
  }
}
