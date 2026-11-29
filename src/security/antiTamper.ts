export const APP_AUTHOR = 'NTQ TECH';
export const APP_COPYRIGHT = '© 2026 NTQ TECH';

/**
 * Hardens production web/desktop UI against casual inspection & page saving.
 * Disabled in development mode so debugging remains unobstructed.
 */
export function initAntiTamper(): void {
  if (!import.meta.env.PROD) return;

  // Block casual browser inspect / view-source / save-page shortcuts
  window.addEventListener(
    'keydown',
    (e) => {
      const k = e.key.toLowerCase();
      const ctrl = e.ctrlKey || e.metaKey;
      if (
        k === 'f12' ||
        (ctrl && e.shiftKey && (k === 'i' || k === 'j' || k === 'c')) ||
        (ctrl && (k === 'u' || k === 's'))
      ) {
        e.preventDefault();
      }
    },
    { capture: true }
  );

  // Disable right-click context menu outside text inputs
  window.addEventListener('contextmenu', (e) => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag !== 'TEXTAREA' && tag !== 'INPUT') {
      e.preventDefault();
    }
  });
}

/**
 * Exports a geometry canvas to PNG with a subtle NTQ TECH copyright watermark.
 */
export function exportCanvasWithWatermark(sourceCanvas: HTMLCanvasElement, filename: string): void {
  const out = document.createElement('canvas');
  out.width = sourceCanvas.width;
  out.height = sourceCanvas.height;
  const ctx = out.getContext('2d');
  if (!ctx) return;

  ctx.drawImage(sourceCanvas, 0, 0);

  const dpr = window.devicePixelRatio || 1;
  ctx.save();
  ctx.font = `600 ${Math.round(13 * dpr)}px Inter, sans-serif`;
  const text = `GeoSketch AI • ${APP_COPYRIGHT}`;
  const metrics = ctx.measureText(text);
  const padX = 12 * dpr;
  const padY = 8 * dpr;
  const boxW = metrics.width + padX * 2;
  const boxH = 26 * dpr;
  const x = out.width - boxW - 14 * dpr;
  const y = out.height - boxH - 12 * dpr;

  ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
  ctx.beginPath();
  ctx.roundRect(x, y, boxW, boxH, 6 * dpr);
  ctx.fill();

  ctx.fillStyle = 'rgba(226, 232, 240, 0.9)';
  ctx.fillText(text, x + padX, y + boxH - padY);
  ctx.restore();

  const url = out.toDataURL('image/png');
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
}
