import { normalizeDocumentMathText } from './fileImporter';

/** Clean common Vietnamese math OCR mistakes before feeding text to the offline geometry solver. */
export function cleanMathOcrText(raw: string): string {
  let s = normalizeDocumentMathText(raw);

  // Common Tesseract confusions in Vietnamese geometry statements
  s = s
    .replace(/\b(?:tam\s*gi[aáàảãạăắằẳẵặâấầẩẫậ]c|tam\s*gidc|tam\s*giac)\b/gi, 'tam giác')
    .replace(/\b(?:vu[oôóòỏõọốồổỗộớờởỡợ]ng|vu[eéè]ng|vudng)\b/gi, 'vuông')
    .replace(/\b(?:g[oóòỏõọôốồổỗộ]c|gdc)\b/gi, 'góc')
    .replace(/\b(?:[dđ][uưứừửữự][oơờởỡợ]ng|[dđ]u[dđ]ng|dudng)\s+(?:cao|tr[oò]n|th[aăẳ]ng|ph[aâ]n\s+gi[aá]c|trung\s+tr[uự]c)\b/gi, (m) =>
      m.replace(/^[^\s]+/i, 'đường')
    )
    .replace(/\bđường\s+tr[oò0]n\b/gi, 'đường tròn')
    .replace(/\btrung\s+(?:[dđ]i[eêếềểễệ]m|[dđ]i[eéè]m)\b/gi, 'trung điểm')
    .replace(/\btrung\s+tuy[eêéèẽẹẻ]n\b/gi, 'trung tuyến')
    .replace(/\bcan\s+tai\b/gi, 'cân tại')
    .replace(/\bh[iìíỉĩị]nh\s+(?:ch[oó]p|chdp)\b/gi, 'hình chóp')
    .replace(/\bh[iìíỉĩị]nh\s+vu[oô]ng\b/gi, 'hình vuông')
    .replace(/\bh[iìíỉĩị]nh\s+ch[uưữự]\s+nh[aâậ]t\b/gi, 'hình chữ nhật')
    .replace(/\bh[iìíỉĩị]nh\s+b[iì]nh\s+h[aà]nh\b/gi, 'hình bình hành')
    .replace(/\bn[oôộ]i\s+ti[eêế]p\b/gi, 'nội tiếp')
    .replace(/\bngo[aạ]i\s+ti[eêế]p\b/gi, 'ngoại tiếp')
    .replace(/\bti[eêế]p\s+tuy[eêế]n\b/gi, 'tiếp tuyến')
    .replace(/\btr[uự]c\s+t[aâ]m\b/gi, 'trực tâm')
    .replace(/\btr[oọ]ng\s+t[aâ]m\b/gi, 'trọng tâm')
    .replace(/\(([0o])\)/gi, '(O)')
    .replace(/\bA4([A-Z]{2})\b/g, 'tam giác A$1')
    .replace(/\bAA([B-Z][A-Z])\b/g, 'tam giác A$1')
    .replace(/[Δ∆]\s*([A-Z]{3})\b/g, 'tam giác $1')
    .replace(/\b([A-Z])\s*[,;]\s*([A-Z]{3,4})\b/g, '$1.$2')
    .replace(/\b([A-Z])\.\s+([A-Z]{3,4})\b/g, '$1.$2')
    .replace(/\|__|_\|_/g, ' vuông góc với ')
    .replace(/[|]/g, 'I')
    .replace(/(\d+)\s*\^\s*\{?\s*[0o°]\s*\}?|(\d+)\s*\^\s*\\circ/gi, '$1 độ ')
    .replace(/\b900\b/g, '90 độ')
    .replace(/\b600\b/g, '60 độ')
    .replace(/\s*,\s*([A-Z])/g, ', $1')
    .replace(/\s+\n/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();

  return s;
}

/** Upscale, invert dark screenshots, and boost contrast on an offscreen canvas so Tesseract reads math letters cleanly. */
async function preprocessImageForOcr(base64Data: string, mimeType: string): Promise<string> {
  const rawDataUrl = `data:${mimeType};base64,${base64Data}`;
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return rawDataUrl;
  }

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Không nạp được ảnh OCR'));
      el.src = rawDataUrl;
    });

    const w0 = img.width || 1;
    const h0 = img.height || 1;
    // Upscale small screenshots (to ~1500px wide) so individual math points A, B, C, H are crisp for OCR
    const scale = w0 < 1200 ? Math.min(2.6, 1500 / w0) : Math.min(1, 2200 / Math.max(w0, h0));
    const w = Math.max(1, Math.round(w0 * scale));
    const h = Math.max(1, Math.round(h0 * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return rawDataUrl;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);

    const imgData = ctx.getImageData(0, 0, w, h);
    const data = imgData.data;

    // Sample average luminance to detect dark-mode screenshots
    let lumaSum = 0;
    let samples = 0;
    for (let i = 0; i < data.length; i += 16) {
      lumaSum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      samples++;
    }
    const isDarkBg = samples > 0 && lumaSum / samples < 118;

    for (let i = 0; i < data.length; i += 4) {
      let lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      if (isDarkBg) lum = 255 - lum;
      // High-contrast stretch around text/paper boundary
      const stretched = Math.max(0, Math.min(255, Math.round((lum - 128) * 1.45 + 140)));
      data[i] = stretched;
      data[i + 1] = stretched;
      data[i + 2] = stretched;
    }

    ctx.putImageData(imgData, 0, 0);
    return canvas.toDataURL('image/png');
  } catch {
    return rawDataUrl;
  }
}

export async function extractTextFromImageOcr(
  base64Data: string,
  mimeType: string,
  onProgress?: (pct: number) => void
): Promise<string> {
  const { createWorker } = await import('tesseract.js');
  const preparedDataUrl = await preprocessImageForOcr(base64Data, mimeType);

  const worker = await createWorker('vie+eng', 1, {
    logger: (m: { status?: string; progress?: number }) => {
      if (m.status === 'recognizing text' && typeof m.progress === 'number') {
        onProgress?.(Math.round(m.progress * 100));
      }
    },
  });

  try {
    const {
      data: { text },
    } = await worker.recognize(preparedDataUrl);

    return cleanMathOcrText(text);
  } finally {
    await worker.terminate();
  }
}
