import JSZip from 'jszip';

export interface ImportedFileResult {
  kind: 'text' | 'image' | 'pdf' | 'project';
  fileName: string;
  textContent?: string;
  base64Data?: string;
  mimeType?: string;
  previewUrl?: string;
}

function mapMathCodePoint(cp: number): string | null {
  // Mathematical Alphanumeric Symbols (Bold, Italic, Serif, Sans-Serif, Script, Monospace, etc.)
  const upperRanges = [
    0x1d400, 0x1d434, 0x1d468, 0x1d49c, 0x1d4d0, 0x1d504, 0x1d538, 0x1d56c,
    0x1d5a0, 0x1d5d4, 0x1d608, 0x1d63c, 0x1d670,
  ];
  for (const start of upperRanges) {
    if (cp >= start && cp < start + 26) {
      return String.fromCharCode(65 + (cp - start));
    }
    const lowerStart = start + 26;
    if (cp >= lowerStart && cp < lowerStart + 26) {
      return String.fromCharCode(97 + (cp - lowerStart));
    }
  }
  const digitRanges = [0x1d7ce, 0x1d7d8, 0x1d7e2, 0x1d7ec, 0x1d7f6];
  for (const start of digitRanges) {
    if (cp >= start && cp < start + 10) {
      return String.fromCharCode(48 + (cp - start));
    }
  }
  if (cp === 0x210e) return 'h'; // Planck constant italic h
  return null;
}

/** Normalize Word equations, PDF math Unicode italics, non-breaking spaces, and Vietnamese geometry symbols. */
export function normalizeDocumentMathText(raw: string): string {
  let mapped = '';
  for (const ch of raw) {
    const cp = ch.codePointAt(0);
    if (cp !== undefined && ((cp >= 0x1d400 && cp <= 0x1d7ff) || cp === 0x210e)) {
      mapped += mapMathCodePoint(cp) ?? ch;
    } else {
      mapped += ch;
    }
  }
  return mapped
    .replace(/^\uFEFF/, '')
    .replace(/[\u00A0\u2007\u202F]/g, ' ')
    .replace(/\u200B/g, '')
    .replace(/[′’‘]/g, "'")
    .replace(/[–—]/g, '-')
    .replace(/△/g, ' tam giác ')
    .replace(/∠/g, ' góc ')
    .replace(/[⊥┴]/g, ' vuông góc với ')
    .replace(/[∥⫽]/g, ' song song với ')
    .replace(/∩/g, ' giao ')
    .replace(/°/g, ' độ ')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Extract text from Word document.xml including regular runs (w:t) and Word OMML equations (m:t). */
export function extractDocxXmlText(docXml: string): string {
  const parser = new DOMParser();
  const xml = parser.parseFromString(docXml, 'application/xml');
  const paragraphs = Array.from(xml.getElementsByTagName('w:p'));

  const walkNode = (node: Element, out: string[]) => {
    const tag = node.tagName;
    if (tag === 'w:t' || tag === 'm:t') {
      if (node.textContent) out.push(node.textContent);
      return;
    }
    if (tag === 'w:br' || tag === 'w:cr') {
      out.push('\n');
      return;
    }
    if (tag === 'w:tab') {
      out.push(' ');
      return;
    }
    for (const child of Array.from(node.children)) {
      walkNode(child, out);
    }
  };

  const lines = paragraphs
    .map((p) => {
      const parts: string[] = [];
      walkNode(p, parts);
      return parts.join('');
    })
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  return normalizeDocumentMathText(lines.join('\n'));
}

function decodeTextBuffer(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return normalizeDocumentMathText(new TextDecoder('utf-16le').decode(bytes.subarray(2)));
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return normalizeDocumentMathText(new TextDecoder('utf-16be').decode(bytes.subarray(2)));
  }
  return normalizeDocumentMathText(new TextDecoder('utf-8').decode(bytes));
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  let binary = '';
  const bytes = new Uint8Array(buffer);
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/** Resize & compress large images (max 1280px, JPEG 0.85) so AI vision uploads 5-15x faster while keeping math text legible. */
async function compressImageBlobForAI(blob: Blob, fallbackMime: string): Promise<{ base64Data: string; mimeType: string; previewUrl: string }> {
  const previewUrl = URL.createObjectURL(blob);
  const fallbackRead = async () => ({
    base64Data: arrayBufferToBase64(await blob.arrayBuffer()),
    mimeType: blob.type || fallbackMime || 'image/png',
    previewUrl,
  });

  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return fallbackRead();
  }

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Không tải được ảnh'));
      el.src = previewUrl;
    });

    const MAX_SIDE = 1280;
    const scale = Math.min(1, MAX_SIDE / Math.max(img.width || 1, img.height || 1));
    const targetW = Math.max(1, Math.round((img.width || 1) * scale));
    const targetH = Math.max(1, Math.round((img.height || 1) * scale));

    if (scale === 1 && blob.size > 0 && blob.size <= 180 * 1024) {
      return fallbackRead();
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return fallbackRead();

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx === -1) return fallbackRead();
    return {
      base64Data: dataUrl.slice(commaIdx + 1),
      mimeType: 'image/jpeg',
      previewUrl,
    };
  } catch {
    return fallbackRead();
  }
}

/** Extract text from selectable PDFs locally, or render scanned PDFs page 1 as a compressed image for OCR/Vision AI. */
async function extractFromPdf(file: File): Promise<ImportedFileResult> {
  const [pdfjsLib, workerMod] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjsLib.GlobalWorkerOptions.workerSrc = workerMod.default;

  const data = new Uint8Array(await file.arrayBuffer());
  const pdf = await pdfjsLib.getDocument({ data }).promise;
  const maxTextPages = Math.min(pdf.numPages, 5);
  const pageTexts: string[] = [];

  for (let p = 1; p <= maxTextPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    let line = '';
    for (const rawItem of content.items as Array<{ str?: string; hasEOL?: boolean }>) {
      if (typeof rawItem.str === 'string') {
        line += rawItem.str;
        line += rawItem.hasEOL ? '\n' : ' ';
      }
    }
    const cleaned = normalizeDocumentMathText(line);
    if (cleaned) pageTexts.push(cleaned);
  }

  const combinedText = pageTexts.join('\n').trim();
  if (combinedText.length >= 15) {
    return {
      kind: 'text',
      fileName: file.name,
      textContent: combinedText,
    };
  }

  // Scanned PDF (image-only): render page 1 to JPEG for OCR Offline or Vision AI
  const page1 = await pdf.getPage(1);
  const baseViewport = page1.getViewport({ scale: 1 });
  const renderScale = Math.min(2.2, 1280 / Math.max(baseViewport.width || 1, baseViewport.height || 1));
  const viewport = page1.getViewport({ scale: Math.max(1, renderScale) });

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Không khởi tạo được bộ render PDF.');
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page1.render({ canvasContext: ctx, viewport, canvas }).promise;
  const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) {
    throw new Error('Không xuất được ảnh từ trang PDF.');
  }
  return {
    kind: 'image',
    fileName: `${file.name} (Trang 1/${pdf.numPages})`,
    base64Data: dataUrl.slice(commaIdx + 1),
    mimeType: 'image/jpeg',
    previewUrl: dataUrl,
  };
}

export async function importProblemFile(file: File): Promise<ImportedFileResult> {
  const lower = file.name.toLowerCase();

  if (lower.endsWith('.json') || lower.endsWith('.geosketch')) {
    const textContent = decodeTextBuffer(await file.arrayBuffer());
    return { kind: 'project', fileName: file.name, textContent };
  }

  if (lower.endsWith('.txt') || lower.endsWith('.md')) {
    const textContent = decodeTextBuffer(await file.arrayBuffer());
    if (!textContent) {
      throw new Error('File văn bản (.txt) trống hoặc không có nội dung.');
    }
    return { kind: 'text', fileName: file.name, textContent };
  }

  if (lower.endsWith('.doc') && !lower.endsWith('.docx')) {
    throw new Error('Định dạng Word cũ (.doc) không hỗ trợ đọc trực tiếp. Hãy lưu thành .docx (Word mới) hoặc chụp ảnh màn hình rồi nhấn Ctrl+V.');
  }

  if (lower.endsWith('.docx')) {
    const buf = await file.arrayBuffer();
    const zip = await JSZip.loadAsync(buf);
    const docXml = await zip.file('word/document.xml')?.async('string');
    if (!docXml) {
      throw new Error('Không tìm thấy nội dung văn bản trong file .docx.');
    }
    const textContent = extractDocxXmlText(docXml);
    if (textContent.length >= 15) {
      return {
        kind: 'text',
        fileName: file.name,
        textContent,
      };
    }

    // If Word document only contains a pasted screenshot (e.g., word/media/image1.png)
    const mediaFile = Object.values(zip.files).find(
      (f) => !f.dir && /^word\/media\/.+\.(png|jpe?g|webp|bmp|gif)$/i.test(f.name)
    );
    if (mediaFile) {
      const imgBuf = await mediaFile.async('arraybuffer');
      const ext = mediaFile.name.split('.').pop()?.toLowerCase() || 'png';
      const mime = ext === 'jpg' ? 'image/jpeg' : `image/${ext}`;
      const blob = new Blob([imgBuf], { type: mime });
      const { base64Data, mimeType, previewUrl } = await compressImageBlobForAI(blob, mime);
      return {
        kind: 'image',
        fileName: `${file.name} (Ảnh trong Word)`,
        base64Data,
        mimeType,
        previewUrl,
        textContent: textContent || undefined,
      };
    }

    if (!textContent) {
      throw new Error('File Word (.docx) không có chữ hoặc ảnh đề bài.');
    }
    return { kind: 'text', fileName: file.name, textContent };
  }

  if (file.type.startsWith('image/') || /\.(png|jpe?g|webp|bmp|gif)$/.test(lower)) {
    const { base64Data, mimeType, previewUrl } = await compressImageBlobForAI(file, file.type || 'image/png');
    return {
      kind: 'image',
      fileName: file.name,
      base64Data,
      mimeType,
      previewUrl,
    };
  }

  if (lower.endsWith('.pdf') || file.type === 'application/pdf') {
    return extractFromPdf(file);
  }

  // Fallback as plain text
  const textContent = decodeTextBuffer(await file.arrayBuffer());
  if (!textContent) {
    throw new Error('Không đọc được nội dung từ file đã chọn.');
  }
  return { kind: 'text', fileName: file.name, textContent };
}
