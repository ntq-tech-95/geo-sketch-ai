import { PlanCommand } from './types';

export interface VerifiedGeometryTemplate {
  id: string;
  title: string;
  problemText: string;
  dimension: '2d' | '3d';
  commands: PlanCommand[];
  author?: string;
  updatedAt?: string;
  scope?: 'local' | 'cloud';
}

const LOCAL_STORAGE_KEY = 'geosketch_verified_templates_v1';

export function normalizeProblemForMatch(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[⊥┴]/g, ' vuong goc ')
    .replace(/[∥⫽]/g, ' song song ')
    .replace(/[△Δ]/g, ' tam giac ')
    .replace(/∠|widehat/g, ' goc ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeGeometryTerms(raw: string): Set<string> {
  const norm = normalizeProblemForMatch(raw);
  const tokens = norm.split(' ').filter((w) => w.length >= 2);
  return new Set(tokens);
}

/** Jaccard similarity over normalized Vietnamese geometry terms (0..1). */
export function scoreProblemSimilarity(a: string, b: string): number {
  const na = normalizeProblemForMatch(a);
  const nb = normalizeProblemForMatch(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;

  const ta = tokenizeGeometryTerms(a);
  const tb = tokenizeGeometryTerms(b);
  if (ta.size === 0 || tb.size === 0) return 0;

  let inter = 0;
  for (const w of ta) {
    if (tb.has(w)) inter++;
  }
  const union = ta.size + tb.size - inter;
  return union > 0 ? inter / union : 0;
}

/** Returns a verified template if the problem is an exact or near-identical match (>= 0.90). */
export function findExactVerifiedMatch(
  problemText: string,
  templates: VerifiedGeometryTemplate[]
): VerifiedGeometryTemplate | null {
  let best: { tpl: VerifiedGeometryTemplate; score: number } | null = null;
  for (const tpl of templates) {
    if (!tpl.commands || tpl.commands.length === 0) continue;
    const score = scoreProblemSimilarity(problemText, tpl.problemText);
    if (score >= 0.9 && (!best || score > best.score)) {
      best = { tpl, score };
    }
  }
  return best ? best.tpl : null;
}

/** Returns top-K similar verified templates for Few-Shot RAG prompting. */
export function findSimilarFewShotTemplates(
  problemText: string,
  templates: VerifiedGeometryTemplate[],
  limit = 2
): VerifiedGeometryTemplate[] {
  const scored: Array<{ tpl: VerifiedGeometryTemplate; score: number }> = [];
  for (const tpl of templates) {
    if (!tpl.commands || tpl.commands.length === 0) continue;
    const score = scoreProblemSimilarity(problemText, tpl.problemText);
    if (score >= 0.22) {
      scored.push({ tpl, score });
    }
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((s) => s.tpl);
}

/** Formats similar verified templates into a compact Few-Shot prompt section for AI. */
export function buildFewShotPromptBlock(
  problemText: string,
  templates: VerifiedGeometryTemplate[],
  limit = 2
): string {
  const similar = findSimilarFewShotTemplates(problemText, templates, limit);
  if (similar.length === 0) return '';
  const blocks = similar.map(
    (tpl, i) =>
      `Ví dụ chuẩn #${i + 1} (${tpl.dimension.toUpperCase()}):\nĐề: ${tpl.problemText.slice(0, 320)}\nLệnh chuẩn JSON: ${JSON.stringify(tpl.commands)}`
  );
  return `\n\nTư liệu hình vẽ đã kiểm chứng (hãy ưu tiên học theo cấu trúc lệnh chuẩn này nếu cùng dạng):\n${blocks.join('\n\n')}`;
}

export function loadLocalVerifiedTemplates(): VerifiedGeometryTemplate[] {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalVerifiedTemplate(
  entry: Omit<VerifiedGeometryTemplate, 'id' | 'updatedAt' | 'scope'>
): VerifiedGeometryTemplate[] {
  const list = loadLocalVerifiedTemplates();
  const norm = normalizeProblemForMatch(entry.problemText);
  const idx = list.findIndex((t) => normalizeProblemForMatch(t.problemText) === norm);
  const record: VerifiedGeometryTemplate = {
    id: idx >= 0 ? list[idx].id : `local_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title: (entry.title || entry.problemText).slice(0, 90),
    problemText: entry.problemText.trim(),
    dimension: entry.dimension,
    commands: entry.commands,
    author: entry.author || 'Máy cá nhân',
    updatedAt: new Date().toISOString(),
    scope: 'local',
  };
  if (idx >= 0) list[idx] = record;
  else list.unshift(record);
  const capped = list.slice(0, 200);
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(capped));
  } catch {
    // ignore storage quota
  }
  return capped;
}

export function deleteLocalVerifiedTemplate(id: string): VerifiedGeometryTemplate[] {
  const next = loadLocalVerifiedTemplates().filter((t) => t.id !== id);
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function mergeVerifiedTemplates(
  localList: VerifiedGeometryTemplate[],
  cloudList: VerifiedGeometryTemplate[]
): VerifiedGeometryTemplate[] {
  const seen = new Set<string>();
  const out: VerifiedGeometryTemplate[] = [];
  for (const item of [...localList, ...cloudList]) {
    const key = normalizeProblemForMatch(item.problemText);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

export async function fetchSharedTemplates(proxyUrl: string): Promise<VerifiedGeometryTemplate[]> {
  const clean = proxyUrl.trim().replace(/\/+$/, '');
  if (!clean) return [];
  try {
    const res = await fetch(`${clean}/api/templates`, { cache: 'no-store' });
    if (!res.ok) return [];
    const data = await res.json();
    if (!Array.isArray(data?.templates)) return [];
    return (data.templates as VerifiedGeometryTemplate[]).map((t) => ({ ...t, scope: 'cloud' as const }));
  } catch {
    return [];
  }
}

export async function uploadSharedTemplate(
  proxyUrl: string,
  licenseToken: string,
  entry: Omit<VerifiedGeometryTemplate, 'id' | 'updatedAt' | 'scope'>
): Promise<{ ok: boolean; error?: string; total?: number }> {
  const clean = proxyUrl.trim().replace(/\/+$/, '');
  if (!clean || !licenseToken.trim()) {
    return { ok: false, error: 'Chưa kích hoạt bản quyền NTQ TECH nên chỉ lưu cục bộ trên máy.' };
  }
  try {
    const res = await fetch(`${clean}/api/templates`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${licenseToken.trim()}`,
      },
      body: JSON.stringify(entry),
    });
    const data = await res.json();
    if (!res.ok) {
      return { ok: false, error: data?.error || `Lỗi đồng bộ (${res.status})` };
    }
    return { ok: true, total: data?.total };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Lỗi kết nối server tư liệu' };
  }
}
