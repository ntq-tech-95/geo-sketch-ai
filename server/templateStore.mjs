/**
 * NTQ TECH — Shared Verified Geometry Template Store (Upstash Redis + Local Fallback)
 *
 * Stores verified (problemText -> commands) pairs contributed by licensed users & admins,
 * enabling self-improving exact lookup and Few-Shot RAG for all GeoSketch AI users.
 */
import fs from 'node:fs';
import path from 'node:path';

const MAX_TEMPLATES = 500;

function normalizeKey(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function createTemplateStore(options) {
  const {
    templatesFile,
    env = process.env,
    fetchImpl = fetch,
  } = options;

  const upstashUrl = String(env.UPSTASH_REDIS_REST_URL || '').trim().replace(/\/+$/, '');
  const upstashToken = String(env.UPSTASH_REDIS_REST_TOKEN || '').trim();
  const redisKey = String(env.UPSTASH_TEMPLATES_KEY || 'geosketch:templates:v1').trim();
  const useUpstash = Boolean(upstashUrl && upstashToken);

  function readLocal() {
    try {
      if (fs.existsSync(templatesFile)) {
        const parsed = JSON.parse(fs.readFileSync(templatesFile, 'utf8'));
        return Array.isArray(parsed) ? parsed : [];
      }
    } catch {
      // ignore corrupted local cache
    }
    return [];
  }

  function writeLocal(list) {
    try {
      fs.mkdirSync(path.dirname(templatesFile), { recursive: true });
      fs.writeFileSync(templatesFile, JSON.stringify(list, null, 2), 'utf8');
    } catch {
      // ignore read-only FS when Upstash is active
    }
  }

  async function upstashCommand(cmdArray) {
    const res = await fetchImpl(upstashUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${upstashToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(cmdArray),
    });
    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`Upstash Templates lỗi (${res.status}): ${txt.slice(0, 160)}`);
    }
    return res.json();
  }

  async function listTemplates() {
    if (!useUpstash) return readLocal();
    try {
      const data = await upstashCommand(['GET', redisKey]);
      if (typeof data?.result === 'string' && data.result.trim()) {
        const parsed = JSON.parse(data.result);
        return Array.isArray(parsed) ? parsed : [];
      }
      return [];
    } catch (err) {
      console.warn('[NTQ TemplateStore] Fallback local:', err instanceof Error ? err.message : err);
      return readLocal();
    }
  }

  async function saveTemplates(list) {
    const capped = list.slice(0, MAX_TEMPLATES);
    writeLocal(capped);
    if (useUpstash) {
      await upstashCommand(['SET', redisKey, JSON.stringify(capped)]);
    }
    return capped;
  }

  async function upsertTemplate(entry) {
    const list = await listTemplates();
    const norm = normalizeKey(entry.problemText);
    const existingIdx = list.findIndex((t) => normalizeKey(t.problemText) === norm);
    const record = {
      id: existingIdx >= 0 ? list[existingIdx].id : `tpl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title: String(entry.title || entry.problemText).slice(0, 90),
      problemText: String(entry.problemText).trim(),
      dimension: entry.dimension === '3d' ? '3d' : '2d',
      commands: Array.isArray(entry.commands) ? entry.commands : [],
      author: String(entry.author || 'Giáo viên NTQ TECH').slice(0, 60),
      updatedAt: new Date().toISOString(),
    };
    if (existingIdx >= 0) {
      list[existingIdx] = record;
    } else {
      list.unshift(record);
    }
    await saveTemplates(list);
    return { record, updated: existingIdx >= 0, total: Math.min(list.length, MAX_TEMPLATES) };
  }

  async function deleteTemplate(id) {
    const list = await listTemplates();
    const next = list.filter((t) => t.id !== id);
    if (next.length === list.length) return false;
    await saveTemplates(next);
    return true;
  }

  return {
    listTemplates,
    upsertTemplate,
    deleteTemplate,
  };
}
