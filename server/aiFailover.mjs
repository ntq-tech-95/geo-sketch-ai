/**
 * NTQ TECH — Server-side AI Key Rotation & Groq Failover for GeoSketch AI Proxy
 *
 * Supports:
 * - Multi-key round-robin rotation via GEMINI_API_KEYS (comma/newline separated) + GEMINI_API_KEY
 * - Automatic cooldown & instant failover on HTTP 429 / 503 / 401 / 403 / network errors
 * - Automatic fallback to Groq (GROQ_API_KEYS / GROQ_API_KEY) when all Gemini keys are exhausted,
 *   translating Gemini generateContent payloads/responses transparently so desktop/web clients need zero changes.
 */

export function parseKeyList(...values) {
  const seen = new Set();
  const out = [];
  for (const val of values) {
    if (typeof val !== 'string' || !val.trim()) continue;
    for (const part of val.split(/[\s,;]+/)) {
      const k = part.trim();
      if (k && !seen.has(k)) {
        seen.add(k);
        out.push(k);
      }
    }
  }
  return out;
}

export class KeyPool {
  constructor(keys = []) {
    this.keys = [...keys];
    this.cursor = 0;
    this.cooldownUntil = new Map();
  }

  get size() {
    return this.keys.length;
  }

  getCandidates(now = Date.now()) {
    const n = this.keys.length;
    if (n === 0) return { ready: [], cooling: [] };

    const rotated = [];
    const start = this.cursor % n;
    for (let i = 0; i < n; i++) {
      const idx = (start + i) % n;
      rotated.push({ key: this.keys[idx], index: idx });
    }

    const ready = [];
    const cooling = [];
    for (const item of rotated) {
      const until = this.cooldownUntil.get(item.key) || 0;
      if (until <= now) {
        ready.push(item);
      } else {
        cooling.push({ ...item, until });
      }
    }
    cooling.sort((a, b) => a.until - b.until);
    return { ready, cooling };
  }

  markSuccess(key) {
    this.cooldownUntil.delete(key);
    const idx = this.keys.indexOf(key);
    if (idx >= 0 && this.keys.length > 0) {
      this.cursor = (idx + 1) % this.keys.length;
    }
  }

  markCooldown(key, status, bodyText = '', now = Date.now()) {
    let durationMs = 60_000;
    if (status === 429) {
      durationMs = /exceeded your current quota|billing|limit:\s*0|daily|per day/i.test(bodyText)
        ? 15 * 60_000
        : 65_000;
    } else if (status === 401 || status === 403) {
      durationMs = 10 * 60_000;
    } else if (status >= 500 || status === 0) {
      durationMs = 30_000;
    }
    this.cooldownUntil.set(key, now + durationMs);
  }
}

export function isRetriableKeyError(status) {
  return status === 429 || status === 401 || status === 403 || status === 500 || status === 502 || status === 503 || status === 504;
}

export function geminiPayloadToOpenAI(payload = {}, options = {}) {
  const textModel = options.textModel || 'llama-3.3-70b-versatile';
  const visionModel = options.visionModel || 'meta-llama/llama-4-scout-17b-16e-instruct';
  const messages = [];
  let hasImage = false;

  const sysParts = payload?.systemInstruction?.parts || payload?.system_instruction?.parts;
  if (Array.isArray(sysParts)) {
    const sysText = sysParts
      .map((p) => (typeof p?.text === 'string' ? p.text : ''))
      .filter(Boolean)
      .join('\n');
    if (sysText.trim()) {
      messages.push({ role: 'system', content: sysText.trim() });
    }
  }

  const contents = Array.isArray(payload?.contents) ? payload.contents : [];
  for (const item of contents) {
    const role = item?.role === 'model' ? 'assistant' : 'user';
    const parts = Array.isArray(item?.parts) ? item.parts : [];
    const contentBlocks = [];
    const textOnly = [];
    let itemHasImage = false;

    for (const part of parts) {
      if (typeof part?.text === 'string' && part.text.length > 0) {
        textOnly.push(part.text);
        contentBlocks.push({ type: 'text', text: part.text });
      }
      const inline = part?.inline_data || part?.inlineData;
      if (inline && typeof inline.data === 'string') {
        const mime = String(inline.mime_type || inline.mimeType || 'image/png');
        if (mime === 'application/pdf') {
          return { unsupportedReason: 'pdf' };
        }
        if (mime.startsWith('image/')) {
          hasImage = true;
          itemHasImage = true;
          contentBlocks.push({
            type: 'image_url',
            image_url: { url: `data:${mime};base64,${inline.data}` },
          });
        }
      }
    }

    if (itemHasImage) {
      messages.push({ role, content: contentBlocks });
    } else if (textOnly.length > 0) {
      messages.push({ role, content: textOnly.join('\n') });
    }
  }

  if (messages.length === 0) {
    return { unsupportedReason: 'empty' };
  }

  const genCfg = payload?.generationConfig || payload?.generation_config || {};
  const body = {
    model: hasImage ? visionModel : textModel,
    messages,
  };
  if (typeof genCfg.temperature === 'number') {
    body.temperature = genCfg.temperature;
  }
  if (typeof genCfg.maxOutputTokens === 'number') {
    body.max_tokens = genCfg.maxOutputTokens;
  }

  return { body, hasImage };
}

export function openAIResponseToGemini(openaiJson, meta = {}) {
  const rawContent = openaiJson?.choices?.[0]?.message?.content;
  let text = '';
  if (typeof rawContent === 'string') {
    text = rawContent;
  } else if (Array.isArray(rawContent)) {
    text = rawContent
      .map((block) => (typeof block?.text === 'string' ? block.text : ''))
      .filter(Boolean)
      .join('\n');
  }

  return {
    candidates: [
      {
        content: {
          role: 'model',
          parts: [{ text }],
        },
        finishReason: 'STOP',
      },
    ],
    ntqProxyMeta: meta,
  };
}

export function createAiFailoverHandler(env = process.env, fetchImpl = fetch) {
  const geminiPool = new KeyPool(parseKeyList(env.GEMINI_API_KEYS, env.GEMINI_API_KEY));
  const groqPool = new KeyPool(parseKeyList(env.GROQ_API_KEYS, env.GROQ_API_KEY));
  const groqBaseUrl = String(env.GROQ_BASE_URL || 'https://api.groq.com/openai/v1').replace(/\/+$/, '');
  const groqTextModel = String(env.GROQ_TEXT_MODEL || 'llama-3.3-70b-versatile').trim();
  const groqVisionModel = String(
    env.GROQ_VISION_MODEL || 'meta-llama/llama-4-scout-17b-16e-instruct'
  ).trim();

  function getStatus() {
    return {
      aiProxyConfigured: geminiPool.size > 0 || groqPool.size > 0,
      geminiKeyCount: geminiPool.size,
      groqFallbackConfigured: groqPool.size > 0,
      groqKeyCount: groqPool.size,
    };
  }

  const groqTextModels = Array.from(
    new Set([
      groqTextModel,
      'llama-3.1-8b-instant',
      'qwen/qwen3.8-27b',
      'openai/gpt-oss-120b',
      'llama-3.3-70b-versatile',
    ])
  );
  const groqVisionModels = Array.from(
    new Set([
      groqVisionModel,
      'qwen/qwen3.8-27b',
      'meta-llama/llama-4-scout-17b-16e-instruct',
    ])
  );
  const deadGroqModels = new Set();
  let discoveredGroqModel = null;
  const geminiTimeoutMs = Number(env.AI_UPSTREAM_TIMEOUT_MS || 15_000);

  function withTimeoutSignal(ms) {
    return typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(ms)
      : undefined;
  }

  async function discoverLiveGroqModel(apiKey) {
    if (discoveredGroqModel && !deadGroqModels.has(discoveredGroqModel)) {
      return discoveredGroqModel;
    }
    try {
      const res = await fetchImpl(`${groqBaseUrl}/models`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: withTimeoutSignal(8_000),
      });
      if (!res.ok) return null;
      const json = JSON.parse(await res.text());
      const ids = (Array.isArray(json?.data) ? json.data : [])
        .map((m) => String(m?.id || ''))
        .filter(
          (id) =>
            id &&
            !deadGroqModels.has(id) &&
            !/whisper|tts|guard|safeguard|embed|orpheus|playai|prompt-guard|compound/i.test(id)
        );
      // Prefer llama / qwen / gpt-oss chat models
      const preferred =
        ids.find((id) => /llama-3\.3|llama-3\.1|qwen|gpt-oss/i.test(id)) || ids[0] || null;
      if (preferred) discoveredGroqModel = preferred;
      return preferred;
    } catch {
      return null;
    }
  }

  async function tryGroqFallback(payload, now) {
    if (groqPool.size === 0) return { ok: false, reason: 'no_groq_key' };

    const converted = geminiPayloadToOpenAI(payload, {
      textModel: groqTextModel,
      visionModel: groqVisionModel,
    });
    if (converted.unsupportedReason) {
      return { ok: false, reason: `unsupported_${converted.unsupportedReason}` };
    }

    const { ready, cooling } = groqPool.getCandidates(now);
    const candidates = ready.length > 0 ? ready : cooling.slice(0, 1);
    let lastReason = 'groq_failed';

    const baseModels = converted.hasImage ? groqVisionModels : groqTextModels;

    for (const item of candidates) {
      const modelsToTry = baseModels.filter((m) => !deadGroqModels.has(m));
      if (discoveredGroqModel && !modelsToTry.includes(discoveredGroqModel) && !deadGroqModels.has(discoveredGroqModel)) {
        modelsToTry.unshift(discoveredGroqModel);
      }

      let triedDiscovery = false;
      for (let mi = 0; mi < modelsToTry.length; mi++) {
        const currentModel = modelsToTry[mi];
        try {
          const res = await fetchImpl(`${groqBaseUrl}/chat/completions`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${item.key}`,
            },
            body: JSON.stringify({ ...converted.body, model: currentModel }),
            signal: withTimeoutSignal(geminiTimeoutMs),
          });
          const raw = await res.text();
          if (res.ok) {
            groqPool.markSuccess(item.key);
            const parsed = JSON.parse(raw);
            const geminiShape = openAIResponseToGemini(parsed, {
              provider: 'groq-fallback',
              model: currentModel,
              keyIndex: item.index,
            });
            return {
              ok: true,
              result: {
                status: 200,
                rawBody: JSON.stringify(geminiShape),
                provider: 'groq-fallback',
                modelUsed: currentModel,
              },
            };
          }
          lastReason = `groq_http_${res.status}`;
          console.warn(
            `[NTQ AI Failover] Groq key #${item.index} model=${currentModel} lỗi HTTP ${res.status}: ${raw.slice(0, 180)}`
          );
          if (res.status === 404 || (res.status === 400 && /model.*decommissioned|model.*not found/i.test(raw))) {
            deadGroqModels.add(currentModel);
            if (mi === modelsToTry.length - 1 && !triedDiscovery) {
              triedDiscovery = true;
              const live = await discoverLiveGroqModel(item.key);
              if (live && !modelsToTry.includes(live)) {
                modelsToTry.push(live);
              }
            }
            continue;
          }
          if (isRetriableKeyError(res.status)) {
            groqPool.markCooldown(item.key, res.status, raw, now);
            break; // try next Groq key
          }
          return { ok: false, reason: lastReason };
        } catch (err) {
          lastReason = `groq_err_${err instanceof Error ? err.name : 'network'}`;
          console.warn(
            `[NTQ AI Failover] Groq key #${item.index} lỗi kết nối:`,
            err instanceof Error ? err.message : err
          );
          groqPool.markCooldown(item.key, 0, 'network error', now);
          break;
        }
      }
    }
    return { ok: false, reason: lastReason };
  }

  async function handleGeminiRequest({ model, payload = {}, now = Date.now() }) {
    if (geminiPool.size === 0 && groqPool.size === 0) {
      return {
        status: 503,
        rawBody: JSON.stringify({
          error: 'Server chưa cấu hình GEMINI_API_KEYS / GEMINI_API_KEY hoặc GROQ_API_KEY.',
        }),
        provider: 'none',
      };
    }

    let lastStatus = 503;
    let lastRawBody = JSON.stringify({ error: 'Không có AI key khả dụng trên server.' });
    let shouldTryGroq = geminiPool.size === 0;

    if (geminiPool.size > 0) {
      const { ready, cooling } = geminiPool.getCandidates(now);
      // If all Gemini keys are cooling down and Groq fallback exists, go straight to Groq
      const candidates = ready.length > 0 ? ready : groqPool.size > 0 ? [] : cooling.slice(0, 1);
      if (candidates.length === 0) {
        shouldTryGroq = true;
      }

      for (const item of candidates) {
        const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          model
        )}:generateContent?key=${encodeURIComponent(item.key)}`;
        try {
          const upstream = await fetchImpl(geminiUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
            signal: withTimeoutSignal(geminiTimeoutMs),
          });
          const raw = await upstream.text();
          if (upstream.ok) {
            geminiPool.markSuccess(item.key);
            return {
              status: upstream.status,
              rawBody: raw,
              provider: 'gemini',
              modelUsed: model,
              keyIndex: item.index,
            };
          }

          lastStatus = upstream.status;
          lastRawBody = raw;

          if (isRetriableKeyError(upstream.status)) {
            geminiPool.markCooldown(item.key, upstream.status, raw, now);
            shouldTryGroq = true;
            continue;
          }

          // Non-retriable client error (e.g. 400 invalid payload, 404 unknown model) -> return immediately
          return {
            status: upstream.status,
            rawBody: raw,
            provider: 'gemini',
            modelUsed: model,
            keyIndex: item.index,
          };
        } catch (err) {
          geminiPool.markCooldown(item.key, 0, String(err), now);
          lastStatus = 502;
          lastRawBody = JSON.stringify({
            error: err instanceof Error ? err.message : 'Lỗi kết nối Gemini',
          });
          shouldTryGroq = true;
        }
      }
    }

    let fallbackNote = '';
    if (shouldTryGroq && groqPool.size > 0) {
      const groqAttempt = await tryGroqFallback(payload, now);
      if (groqAttempt.ok && groqAttempt.result) {
        return groqAttempt.result;
      }
      fallbackNote = groqAttempt.reason || 'groq_failed';
    }

    return {
      status: lastStatus,
      rawBody: lastRawBody,
      provider: 'gemini',
      modelUsed: model,
      fallbackNote,
    };
  }

  return {
    getStatus,
    handleGeminiRequest,
  };
}
