/**
 * NTQ TECH — GeoSketch AI License, Template & AI Proxy on Cloudflare Workers
 *
 * 100% free tier compatible (100,000 req/day, zero cold-sleep, zero 750h limit).
 * Uses the exact same Upstash Redis database (geosketch:licenses:v1 & geosketch:templates:v1),
 * Gemini multi-key rotation + Groq auto-failover, and /admin web dashboard.
 */

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS, HEAD',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Expose-Headers': 'X-NTQ-AI-Provider, X-NTQ-AI-Fallback-Note',
};

const WEB_APP_URL = 'https://ntq-tech-95.github.io/geo-sketch-ai/';
const VERSION_INFO = {
  vendor: 'NTQ TECH',
  product: 'GeoSketch AI',
  latestVersion: '1.0.7',
  publishedAt: '2026-12-18',
  releaseNotes:
    'GeoSketch AI v1.0.7 — NTQ TECH: Chuyển hệ thống AI Proxy & Quản trị bản quyền sang Cloudflare Workers (100.000 lượt/ngày, không ngủ đông, không giới hạn 750 giờ) và tự động đồng bộ máy người dùng sang máy chủ mới.',
  downloadUrlWin: 'https://github.com/ntq-tech-95/geo-sketch-ai/releases/latest',
  downloadUrlMac: 'https://github.com/ntq-tech-95/geo-sketch-ai/releases/latest',
};

const MAX_TEMPLATES = 500;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

// ─── Base64URL & Web Crypto HMAC-SHA256 ───────────────────────────────────────

function bytesToBase64Url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(str) {
  const pad = '='.repeat((4 - (str.length % 4)) % 4);
  const b64 = (str + pad).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToHex(bytes) {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function hmacSha256Bytes(secret, message) {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(message));
  return new Uint8Array(sig);
}

export async function signSessionToken(secret, payload) {
  const b64 = bytesToBase64Url(encoder.encode(JSON.stringify(payload)));
  const sig = bytesToBase64Url(await hmacSha256Bytes(secret, b64));
  return `${b64}.${sig}`;
}

export async function verifySessionToken(secret, token) {
  if (!token || !token.includes('.')) return null;
  const [b64, sig] = token.split('.');
  const expected = bytesToBase64Url(await hmacSha256Bytes(secret, b64));
  if (sig !== expected) return null;
  try {
    return JSON.parse(decoder.decode(base64UrlToBytes(b64)));
  } catch {
    return null;
  }
}

function timingSafeEqualStr(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function isAuthorizedAdmin(request, env) {
  const expected = String(env.ADMIN_TOKEN || '').trim();
  if (!expected) return false;
  const auth = request.headers.get('Authorization') || '';
  const provided = auth.replace(/^Bearer\s+/i, '').trim();
  return timingSafeEqualStr(provided, expected);
}

function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...CORS_HEADERS,
      ...extraHeaders,
    },
  });
}

// ─── Upstash Redis REST Helpers ───────────────────────────────────────────────

async function upstashCmd(env, cmdArray, fetchImpl = fetch) {
  const url = String(env.UPSTASH_REDIS_REST_URL || '').trim().replace(/\/+$/, '');
  const token = String(env.UPSTASH_REDIS_REST_TOKEN || '').trim();
  if (!url || !token) {
    throw new Error('Worker chưa cấu hình UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN.');
  }
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(cmdArray),
  });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Upstash Redis lỗi (${res.status}): ${txt.slice(0, 160)}`);
  }
  return res.json();
}

async function loadLicenseDb(env, fetchImpl = fetch) {
  const key = String(env.UPSTASH_LICENSES_KEY || 'geosketch:licenses:v1').trim();
  const data = await upstashCmd(env, ['GET', key], fetchImpl);
  let db = { secret: 'NTQ-TECH-2026-GEOSKETCH-SECRET-KEY', keys: [] };
  if (typeof data?.result === 'string' && data.result.trim()) {
    db = JSON.parse(data.result);
  }
  if (env.LICENSE_SECRET && String(env.LICENSE_SECRET).trim()) {
    db.secret = String(env.LICENSE_SECRET).trim();
  }
  if (!Array.isArray(db.keys)) db.keys = [];
  return db;
}

async function saveLicenseDb(env, db, fetchImpl = fetch) {
  const key = String(env.UPSTASH_LICENSES_KEY || 'geosketch:licenses:v1').trim();
  await upstashCmd(env, ['SET', key, JSON.stringify(db)], fetchImpl);
}

async function loadTemplates(env, fetchImpl = fetch) {
  const key = String(env.UPSTASH_TEMPLATES_KEY || 'geosketch:templates:v1').trim();
  const data = await upstashCmd(env, ['GET', key], fetchImpl);
  if (typeof data?.result === 'string' && data.result.trim()) {
    const parsed = JSON.parse(data.result);
    return Array.isArray(parsed) ? parsed : [];
  }
  return [];
}

async function saveTemplates(env, list, fetchImpl = fetch) {
  const key = String(env.UPSTASH_TEMPLATES_KEY || 'geosketch:templates:v1').trim();
  const capped = list.slice(0, MAX_TEMPLATES);
  await upstashCmd(env, ['SET', key, JSON.stringify(capped)], fetchImpl);
  return capped;
}

// ─── AI Key Rotation & Groq Failover ──────────────────────────────────────────

function parseKeyList(...values) {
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

function isRetriableKeyError(status) {
  return status === 429 || status === 401 || status === 403 || status === 500 || status === 502 || status === 503 || status === 504;
}

function geminiPayloadToOpenAI(payload = {}, options = {}) {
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
    if (sysText.trim()) messages.push({ role: 'system', content: sysText.trim() });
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
        if (mime === 'application/pdf') return { unsupportedReason: 'pdf' };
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

    if (itemHasImage) messages.push({ role, content: contentBlocks });
    else if (textOnly.length > 0) messages.push({ role, content: textOnly.join('\n') });
  }

  if (messages.length === 0) return { unsupportedReason: 'empty' };

  const genCfg = payload?.generationConfig || payload?.generation_config || {};
  const body = { model: hasImage ? visionModel : textModel, messages };
  if (typeof genCfg.temperature === 'number') body.temperature = genCfg.temperature;
  if (typeof genCfg.maxOutputTokens === 'number') body.max_tokens = genCfg.maxOutputTokens;
  return { body, hasImage };
}

function openAIResponseToGemini(openaiJson, meta = {}) {
  const rawContent = openaiJson?.choices?.[0]?.message?.content;
  let text = '';
  if (typeof rawContent === 'string') text = rawContent;
  else if (Array.isArray(rawContent)) {
    text = rawContent
      .map((b) => (typeof b?.text === 'string' ? b.text : ''))
      .filter(Boolean)
      .join('\n');
  }
  return {
    candidates: [{ content: { role: 'model', parts: [{ text }] }, finishReason: 'STOP' }],
    ntqProxyMeta: meta,
  };
}

function withTimeoutSignal(ms) {
  return typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
    ? AbortSignal.timeout(ms)
    : undefined;
}

async function handleGeminiWithFailover(env, model, payload, fetchImpl = fetch) {
  const geminiKeys = parseKeyList(env.GEMINI_API_KEYS, env.GEMINI_API_KEY);
  const groqKeys = parseKeyList(env.GROQ_API_KEYS, env.GROQ_API_KEY);
  const groqBaseUrl = String(env.GROQ_BASE_URL || 'https://api.groq.com/openai/v1').replace(/\/+$/, '');
  const timeoutMs = Number(env.AI_UPSTREAM_TIMEOUT_MS || 15_000);

  if (geminiKeys.length === 0 && groqKeys.length === 0) {
    return {
      status: 503,
      rawBody: JSON.stringify({ error: 'Worker chưa cấu hình GEMINI_API_KEYS / GROQ_API_KEY.' }),
      provider: 'none',
    };
  }

  let lastStatus = 503;
  let lastRawBody = JSON.stringify({ error: 'Không có AI key khả dụng.' });
  let shouldTryGroq = geminiKeys.length === 0;

  for (let i = 0; i < geminiKeys.length; i++) {
    const key = geminiKeys[i];
    const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent?key=${encodeURIComponent(key)}`;
    try {
      const upstream = await fetchImpl(geminiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: withTimeoutSignal(timeoutMs),
      });
      const raw = await upstream.text();
      if (upstream.ok) {
        return { status: upstream.status, rawBody: raw, provider: 'gemini' };
      }
      lastStatus = upstream.status;
      lastRawBody = raw;
      if (isRetriableKeyError(upstream.status)) {
        shouldTryGroq = true;
        continue;
      }
      return { status: upstream.status, rawBody: raw, provider: 'gemini' };
    } catch (err) {
      lastStatus = 502;
      lastRawBody = JSON.stringify({ error: err instanceof Error ? err.message : 'Lỗi kết nối Gemini' });
      shouldTryGroq = true;
    }
  }

  let fallbackNote = '';
  if (shouldTryGroq && groqKeys.length > 0) {
    const textModels = Array.from(
      new Set([
        String(env.GROQ_TEXT_MODEL || 'llama-3.3-70b-versatile').trim(),
        'llama-3.1-8b-instant',
        'qwen/qwen3.8-27b',
        'openai/gpt-oss-120b',
      ])
    );
    const visionModels = Array.from(
      new Set([
        String(env.GROQ_VISION_MODEL || 'meta-llama/llama-4-scout-17b-16e-instruct').trim(),
        'qwen/qwen3.8-27b',
      ])
    );
    const converted = geminiPayloadToOpenAI(payload, {
      textModel: textModels[0],
      visionModel: visionModels[0],
    });
    if (!converted.unsupportedReason) {
      const models = [...(converted.hasImage ? visionModels : textModels)];
      for (let ki = 0; ki < groqKeys.length; ki++) {
        const gKey = groqKeys[ki];
        let triedDiscovery = false;
        for (let mi = 0; mi < models.length; mi++) {
          const curModel = models[mi];
          try {
            const res = await fetchImpl(`${groqBaseUrl}/chat/completions`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${gKey}`,
              },
              body: JSON.stringify({ ...converted.body, model: curModel }),
              signal: withTimeoutSignal(timeoutMs),
            });
            const raw = await res.text();
            if (res.ok) {
              const geminiShape = openAIResponseToGemini(JSON.parse(raw), {
                provider: 'groq-fallback',
                model: curModel,
                keyIndex: ki,
              });
              return {
                status: 200,
                rawBody: JSON.stringify(geminiShape),
                provider: 'groq-fallback',
              };
            }
            fallbackNote = `groq_http_${res.status}`;
            if (res.status === 404 || (res.status === 400 && /model.*decommissioned|model.*not found/i.test(raw))) {
              if (mi === models.length - 1 && !triedDiscovery) {
                triedDiscovery = true;
                try {
                  const mRes = await fetchImpl(`${groqBaseUrl}/models`, {
                    method: 'GET',
                    headers: { Authorization: `Bearer ${gKey}` },
                    signal: withTimeoutSignal(8_000),
                  });
                  if (mRes.ok) {
                    const mJson = JSON.parse(await mRes.text());
                    const live = (Array.isArray(mJson?.data) ? mJson.data : [])
                      .map((m) => String(m?.id || ''))
                      .find(
                        (id) =>
                          id &&
                          !models.includes(id) &&
                          !/whisper|tts|guard|safeguard|embed|orpheus|playai|compound/i.test(id)
                      );
                    if (live) models.push(live);
                  }
                } catch {
                  // ignore discovery error
                }
              }
              continue;
            }
            if (isRetriableKeyError(res.status)) break;
            break;
          } catch {
            fallbackNote = 'groq_network_err';
            break;
          }
        }
      }
    } else {
      fallbackNote = `unsupported_${converted.unsupportedReason}`;
    }
  }

  return { status: lastStatus, rawBody: lastRawBody, provider: 'gemini', fallbackNote };
}

// ─── Embedded /admin HTML Page ────────────────────────────────────────────────

const ADMIN_HTML = `<!doctype html>
<html lang="vi">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Quản trị Bản quyền — GeoSketch AI (NTQ TECH)</title>
    <style>
      * { box-sizing: border-box; }
      body { margin: 0; font-family: Inter, system-ui, -apple-system, sans-serif; background: #020617; color: #e2e8f0; min-height: 100vh; padding: 24px 16px; }
      .wrap { max-width: 920px; margin: 0 auto; }
      .header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 20px; }
      h1 { margin: 0; font-size: 20px; color: #f8fafc; }
      .badge { display: inline-block; padding: 3px 8px; border-radius: 999px; font-size: 11px; font-weight: 700; background: rgba(56, 189, 248, 0.15); color: #38bdf8; border: 1px solid rgba(56, 189, 248, 0.35); }
      .card { background: #0f172a; border: 1px solid #1e293b; border-radius: 14px; padding: 18px; margin-bottom: 16px; }
      .row { display: flex; flex-wrap: wrap; gap: 10px; align-items: end; }
      .field { display: flex; flex-direction: column; gap: 5px; flex: 1; min-width: 150px; }
      label { font-size: 12px; color: #94a3b8; font-weight: 600; }
      input, select { background: #020617; color: #f8fafc; border: 1px solid #334155; border-radius: 8px; padding: 9px 11px; font-size: 13px; outline: none; }
      input:focus, select:focus { border-color: #38bdf8; }
      button { border: 0; border-radius: 8px; padding: 9px 14px; font-size: 13px; font-weight: 700; cursor: pointer; }
      .btn-primary { background: #38bdf8; color: #020617; }
      .btn-green { background: #10b981; color: #022c22; }
      .btn-ghost { background: #1e293b; color: #cbd5e1; border: 1px solid #334155; }
      .btn-danger { background: rgba(244, 63, 94, 0.15); color: #fda4af; border: 1px solid rgba(244, 63, 94, 0.35); padding: 5px 9px; font-size: 12px; }
      .btn-copy { background: rgba(56, 189, 248, 0.15); color: #7dd3fc; border: 1px solid rgba(56, 189, 248, 0.35); padding: 5px 9px; font-size: 12px; }
      .btn-warn { background: rgba(245, 158, 11, 0.15); color: #fcd34d; border: 1px solid rgba(245, 158, 11, 0.35); padding: 5px 9px; font-size: 12px; }
      .msg { margin-top: 10px; font-size: 13px; padding: 9px 12px; border-radius: 8px; display: none; }
      .msg.ok { display: block; background: rgba(16, 185, 129, 0.15); color: #6ee7b7; border: 1px solid rgba(16, 185, 129, 0.35); }
      .msg.err { display: block; background: rgba(244, 63, 94, 0.15); color: #fda4af; border: 1px solid rgba(244, 63, 94, 0.35); }
      table { width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 13px; }
      th, td { text-align: left; padding: 10px 8px; border-bottom: 1px solid #1e293b; }
      th { color: #94a3b8; font-size: 12px; font-weight: 600; }
      code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; background: #020617; padding: 3px 7px; border-radius: 6px; color: #fde68a; border: 1px solid #334155; }
      .note { font-size: 12px; color: #6ee7b7; line-height: 1.5; margin-top: 8px; }
      a.back { color: #38bdf8; text-decoration: none; font-size: 13px; font-weight: 600; }
    </style>
  </head>
  <body>
    <div class="wrap">
      <div class="header">
        <div><h1>Quản trị Bản quyền GeoSketch AI <span class="badge">NTQ TECH • Cloudflare</span></h1></div>
        <a class="back" href="${WEB_APP_URL}">← Quay lại GeoSketch AI Web</a>
      </div>
      <div class="card">
        <div class="row">
          <div class="field">
            <label for="token">ADMIN_TOKEN (cấu hình trong Variables &amp; Secrets trên Cloudflare)</label>
            <input id="token" type="password" placeholder="Dán ADMIN_TOKEN tại đây..." />
          </div>
          <button class="btn-primary" id="btnLoad">Kết nối &amp; Tải danh sách</button>
        </div>
        <div id="authMsg" class="msg"></div>
      </div>
      <div class="card">
        <div style="font-weight:700; margin-bottom:12px; color:#f8fafc;">Cấp mã bản quyền mới</div>
        <div class="row">
          <div class="field" style="flex:2;"><label for="licensee">Tên người dùng / Trường học</label><input id="licensee" type="text" placeholder="VD: Thầy Nguyễn Văn A" /></div>
          <div class="field"><label for="expiresAt">Hạn sử dụng</label><input id="expiresAt" type="date" value="2027-12-31" /></div>
          <div class="field" style="max-width:120px;"><label for="maxDevices">Số thiết bị</label><input id="maxDevices" type="number" min="1" max="50" value="3" /></div>
          <div class="field" style="max-width:110px;"><label for="tier">Gói</label><select id="tier"><option value="PRO">PRO</option><option value="SCHOOL">SCHOOL</option></select></div>
          <button class="btn-green" id="btnCreate">+ Tạo Key</button>
        </div>
        <div id="createMsg" class="msg"></div>
        <div class="note">✓ Đang chạy trên <strong>Cloudflare Workers + Upstash Redis</strong> — 100.000 lượt/ngày, không bao giờ ngủ đông hay bị khóa 750 giờ.</div>
      </div>
      <div class="card">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <div style="font-weight:700; color:#f8fafc;">Danh sách mã bản quyền (<span id="totalCount">0</span>)</div>
          <button class="btn-ghost" id="btnRefresh">Làm mới</button>
        </div>
        <div style="overflow-x:auto;">
          <table>
            <thead><tr><th>Mã bản quyền</th><th>Chủ sở hữu</th><th>Gói</th><th>Thiết bị</th><th>Hạn dùng</th><th>Thao tác</th></tr></thead>
            <tbody id="tbody"><tr><td colspan="6" style="color:#64748b;">Nhập ADMIN_TOKEN rồi bấm "Kết nối &amp; Tải danh sách".</td></tr></tbody>
          </table>
        </div>
      </div>
    </div>
    <script>
      const tokenInput = document.getElementById('token');
      const authMsg = document.getElementById('authMsg');
      const createMsg = document.getElementById('createMsg');
      const tbody = document.getElementById('tbody');
      const totalCount = document.getElementById('totalCount');
      const savedToken = sessionStorage.getItem('ntq_admin_token');
      if (savedToken) tokenInput.value = savedToken;
      function showMsg(el, ok, text) { el.className = 'msg ' + (ok ? 'ok' : 'err'); el.textContent = text; }
      function getToken() { const t = tokenInput.value.trim(); if (t) sessionStorage.setItem('ntq_admin_token', t); return t; }
      async function loadLicenses() {
        const t = getToken();
        if (!t) { showMsg(authMsg, false, 'Vui lòng nhập ADMIN_TOKEN.'); return; }
        try {
          const res = await fetch('/api/admin/licenses', { headers: { Authorization: 'Bearer ' + t } });
          const data = await res.json();
          if (!res.ok) { showMsg(authMsg, false, data.error || 'Lỗi xác thực'); return; }
          showMsg(authMsg, true, 'Đã kết nối thành công! Tổng cộng ' + data.total + ' mã bản quyền.');
          totalCount.textContent = data.total;
          tbody.innerHTML = '';
          if (!data.keys || data.keys.length === 0) {
            tbody.innerHTML = '<tr><td colspan="6" style="color:#64748b;">Chưa có mã bản quyền nào.</td></tr>';
            return;
          }
          for (const k of data.keys) {
            const tr = document.createElement('tr');
            tr.innerHTML = '<td><code>' + k.key + '</code></td><td>' + (k.licensee || '') + '</td><td><span class="badge">' + (k.tier || 'PRO') + '</span></td><td>' + (k.usedDevices ?? 0) + ' / ' + (k.maxDevices ?? 2) + '</td><td>' + (k.expiresAt || '') + '</td><td style="display:flex;gap:6px;flex-wrap:wrap;"><button class="btn-copy" data-copy="' + k.key + '">Copy</button><button class="btn-warn" data-reset="' + k.key + '">Reset máy</button><button class="btn-danger" data-del="' + k.key + '">Xóa</button></td>';
            tbody.appendChild(tr);
          }
        } catch (err) { showMsg(authMsg, false, 'Lỗi kết nối: ' + err.message); }
      }
      document.getElementById('btnLoad').addEventListener('click', loadLicenses);
      document.getElementById('btnRefresh').addEventListener('click', loadLicenses);
      document.getElementById('btnCreate').addEventListener('click', async () => {
        const t = getToken();
        if (!t) { showMsg(createMsg, false, 'Hãy nhập ADMIN_TOKEN trước.'); return; }
        const licensee = document.getElementById('licensee').value.trim() || 'Khách hàng NTQ TECH';
        const expiresAt = document.getElementById('expiresAt').value || '2027-12-31';
        const maxDevices = Number(document.getElementById('maxDevices').value || 3);
        const tier = document.getElementById('tier').value || 'PRO';
        const res = await fetch('/api/admin/licenses', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + t },
          body: JSON.stringify({ licensee, expiresAt, maxDevices, tier }),
        });
        const data = await res.json();
        if (!res.ok) { showMsg(createMsg, false, data.error || 'Lỗi tạo key'); return; }
        showMsg(createMsg, true, 'Đã tạo key mới: ' + data.license.key);
        try { await navigator.clipboard.writeText(data.license.key); } catch {}
        document.getElementById('licensee').value = '';
        loadLicenses();
      });
      tbody.addEventListener('click', async (e) => {
        const copyKey = e.target.getAttribute('data-copy');
        if (copyKey) { try { await navigator.clipboard.writeText(copyKey); e.target.textContent = 'Đã copy!'; setTimeout(() => (e.target.textContent = 'Copy'), 1200); } catch {} return; }
        const resetKey = e.target.getAttribute('data-reset');
        if (resetKey) {
          if (!confirm('Reset thiết bị về 0 cho mã ' + resetKey + '?')) return;
          const res = await fetch('/api/admin/licenses', { method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + getToken() }, body: JSON.stringify({ key: resetKey, action: 'reset_devices' }) });
          if (res.ok) { showMsg(authMsg, true, 'Đã reset thiết bị về 0 cho mã ' + resetKey); loadLicenses(); }
          return;
        }
        const delKey = e.target.getAttribute('data-del');
        if (delKey) {
          if (!confirm('Xóa mã ' + delKey + '?')) return;
          const res = await fetch('/api/admin/licenses', { method: 'DELETE', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + getToken() }, body: JSON.stringify({ key: delKey }) });
          if (res.ok) loadLicenses();
        }
      });
      if (savedToken) loadLicenses();
    </script>
  </body>
</html>`;

// ─── Main Worker Fetch Handler ────────────────────────────────────────────────

export async function handleWorkerRequest(request, env, fetchImpl = fetch) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const url = new URL(request.url);
  const pathname = url.pathname;

  // 1. Health Check (GET & HEAD)
  if ((request.method === 'GET' || request.method === 'HEAD') && pathname === '/api/health') {
    if (request.method === 'HEAD') {
      return new Response(null, { status: 200, headers: { 'Content-Type': 'application/json', ...CORS_HEADERS } });
    }
    const geminiKeys = parseKeyList(env.GEMINI_API_KEYS, env.GEMINI_API_KEY);
    const groqKeys = parseKeyList(env.GROQ_API_KEYS, env.GROQ_API_KEY);
    const hasUpstash = Boolean(env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN);
    return jsonResponse({
      ok: true,
      vendor: 'NTQ TECH',
      runtime: 'cloudflare-workers',
      service: 'GeoSketch AI License & AI Proxy',
      licenseStorage: hasUpstash ? 'upstash-redis' : 'unconfigured',
      aiProxyConfigured: geminiKeys.length > 0 || groqKeys.length > 0,
      geminiKeyCount: geminiKeys.length,
      groqFallbackConfigured: groqKeys.length > 0,
      groqKeyCount: groqKeys.length,
    });
  }

  // 2. Version Info
  if (request.method === 'GET' && pathname === '/api/version') {
    return jsonResponse(VERSION_INFO);
  }

  // 3. License Activation
  if (request.method === 'POST' && pathname === '/api/license/activate') {
    try {
      const body = await request.json();
      const key = String(body.key || '').trim().toUpperCase();
      const deviceId = String(body.deviceId || 'unknown-device').trim();

      const db = await loadLicenseDb(env, fetchImpl);
      const entry = db.keys.find((k) => k.key.toUpperCase() === key);
      if (!entry) {
        return jsonResponse({ valid: false, error: 'Mã bản quyền NTQ TECH không tồn tại.' }, 403);
      }
      if (entry.expiresAt && new Date(entry.expiresAt) < new Date()) {
        return jsonResponse({ valid: false, error: 'Mã bản quyền đã hết hạn.' }, 403);
      }
      if (!Array.isArray(entry.devices)) entry.devices = [];
      if (!entry.devices.includes(deviceId)) {
        if (entry.devices.length >= (entry.maxDevices || 2)) {
          return jsonResponse(
            { valid: false, error: `Mã bản quyền đã đạt giới hạn ${entry.maxDevices || 2} thiết bị.` },
            403
          );
        }
        entry.devices.push(deviceId);
        await saveLicenseDb(env, db, fetchImpl);
      }

      const token = await signSessionToken(db.secret, {
        key: entry.key,
        licensee: entry.licensee,
        tier: entry.tier,
        deviceId,
        iat: Date.now(),
      });

      return jsonResponse({
        valid: true,
        licensee: entry.licensee,
        tier: entry.tier,
        expiresAt: entry.expiresAt,
        token,
      });
    } catch (err) {
      return jsonResponse({ valid: false, error: err instanceof Error ? err.message : 'Lỗi kích hoạt' }, 400);
    }
  }

  // 4. AI Gemini Proxy (Multi-key Rotation + Groq Failover)
  if (request.method === 'POST' && pathname === '/api/ai/gemini') {
    try {
      const db = await loadLicenseDb(env, fetchImpl);
      const auth = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
      const claims = await verifySessionToken(db.secret, auth);
      if (!claims) {
        return jsonResponse({ error: 'Cần kích hoạt bản quyền NTQ TECH hợp lệ để sử dụng AI Proxy.' }, 401);
      }

      const body = await request.json();
      const model = String(body.model || 'gemini-3.8-flash');
      const result = await handleGeminiWithFailover(env, model, body.payload || {}, fetchImpl);

      const extraHeaders = { 'X-NTQ-AI-Provider': result.provider || 'gemini' };
      if (result.fallbackNote) extraHeaders['X-NTQ-AI-Fallback-Note'] = result.fallbackNote;
      return new Response(result.rawBody, {
        status: result.status,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          ...CORS_HEADERS,
          ...extraHeaders,
        },
      });
    } catch (err) {
      return jsonResponse({ error: err instanceof Error ? err.message : 'Lỗi AI Proxy' }, 500);
    }
  }

  // 5. OpenAI-Compatible Relay
  if (request.method === 'POST' && pathname === '/api/ai/openai-compat') {
    try {
      const body = await request.json();
      const targetUrl = String(body.url || '').trim();
      const upstreamMethod = body.method === 'GET' ? 'GET' : 'POST';
      if (!/^https:\/\//i.test(targetUrl)) {
        return jsonResponse({ error: 'URL AI Provider phải bắt đầu bằng https://' }, 400);
      }
      const headers = { 'Content-Type': 'application/json' };
      if (body.apiKey && typeof body.apiKey === 'string' && body.apiKey.trim()) {
        headers.Authorization = `Bearer ${body.apiKey.trim()}`;
      }
      const upstream = await fetchImpl(targetUrl, {
        method: upstreamMethod,
        headers,
        body: upstreamMethod === 'POST' ? JSON.stringify(body.payload || {}) : undefined,
      });
      const raw = await upstream.text();
      return new Response(raw, {
        status: upstream.status,
        headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS },
      });
    } catch (err) {
      return jsonResponse({ error: err instanceof Error ? err.message : 'Lỗi kết nối AI Provider' }, 502);
    }
  }

  // 6. Remote Admin License Management (/api/admin/licenses)
  if (pathname === '/api/admin/licenses') {
    if (!env.ADMIN_TOKEN || !String(env.ADMIN_TOKEN).trim()) {
      return jsonResponse({ error: 'Worker chưa cấu hình ADMIN_TOKEN.' }, 503);
    }
    if (!isAuthorizedAdmin(request, env)) {
      return jsonResponse({ error: 'ADMIN_TOKEN không hợp lệ.' }, 401);
    }

    if (request.method === 'GET') {
      const db = await loadLicenseDb(env, fetchImpl);
      return jsonResponse({
        storage: 'upstash-redis',
        total: db.keys.length,
        keys: db.keys.map((k) => ({
          key: k.key,
          licensee: k.licensee,
          tier: k.tier,
          maxDevices: k.maxDevices,
          usedDevices: Array.isArray(k.devices) ? k.devices.length : 0,
          expiresAt: k.expiresAt,
        })),
      });
    }

    if (request.method === 'POST') {
      try {
        const body = await request.json();
        const licensee = String(body.licensee || 'Khách hàng NTQ TECH').trim();
        const expiresAt = String(body.expiresAt || '2028-12-31').trim();
        const maxDevices = Math.max(1, Number(body.maxDevices || 2));
        const tier = String(body.tier || 'PRO').trim().toUpperCase();

        const db = await loadLicenseDb(env, fetchImpl);
        const rand = new Uint8Array(4);
        crypto.getRandomValues(rand);
        const rawCode = bytesToHex(rand).toUpperCase();
        const sig = bytesToHex(await hmacSha256Bytes(db.secret, `${rawCode}:${expiresAt}`))
          .slice(0, 6)
          .toUpperCase();
        const key = `NTQ-${rawCode}-${sig}`;
        const entry = { key, licensee, tier, maxDevices, devices: [], expiresAt };
        db.keys.push(entry);
        await saveLicenseDb(env, db, fetchImpl);
        return jsonResponse({ ok: true, license: entry }, 201);
      } catch (err) {
        return jsonResponse({ error: err instanceof Error ? err.message : 'Lỗi tạo bản quyền' }, 400);
      }
    }

    if (request.method === 'PATCH') {
      try {
        const body = await request.json();
        const targetKey = String(body.key || '').trim().toUpperCase();
        const db = await loadLicenseDb(env, fetchImpl);
        const entry = db.keys.find((k) => k.key.toUpperCase() === targetKey);
        if (!entry) return jsonResponse({ error: 'Không tìm thấy mã bản quyền.' }, 404);
        if (body.action === 'reset_devices') entry.devices = [];
        if (typeof body.expiresAt === 'string' && body.expiresAt.trim()) entry.expiresAt = body.expiresAt.trim();
        if (body.maxDevices !== undefined) entry.maxDevices = Math.max(1, Number(body.maxDevices) || entry.maxDevices || 2);
        await saveLicenseDb(env, db, fetchImpl);
        return jsonResponse({
          ok: true,
          license: {
            key: entry.key,
            licensee: entry.licensee,
            tier: entry.tier,
            maxDevices: entry.maxDevices,
            usedDevices: entry.devices.length,
            expiresAt: entry.expiresAt,
          },
        });
      } catch (err) {
        return jsonResponse({ error: err instanceof Error ? err.message : 'Lỗi cập nhật bản quyền' }, 400);
      }
    }

    if (request.method === 'DELETE') {
      try {
        const body = await request.json();
        const targetKey = String(body.key || '').trim().toUpperCase();
        const db = await loadLicenseDb(env, fetchImpl);
        const before = db.keys.length;
        db.keys = db.keys.filter((k) => k.key.toUpperCase() !== targetKey);
        if (db.keys.length === before) return jsonResponse({ error: 'Không tìm thấy mã bản quyền.' }, 404);
        await saveLicenseDb(env, db, fetchImpl);
        return jsonResponse({ ok: true, deleted: targetKey });
      } catch (err) {
        return jsonResponse({ error: err instanceof Error ? err.message : 'Lỗi xóa bản quyền' }, 400);
      }
    }
  }

  // 7. Shared Verified Geometry Templates (/api/templates)
  if (pathname === '/api/templates') {
    if (request.method === 'GET') {
      try {
        const templates = await loadTemplates(env, fetchImpl);
        return jsonResponse({ ok: true, total: templates.length, templates });
      } catch (err) {
        return jsonResponse({ error: err instanceof Error ? err.message : 'Lỗi đọc kho tư liệu' }, 500);
      }
    }

    if (request.method === 'POST') {
      try {
        const isAdmin = isAuthorizedAdmin(request, env);
        let author = 'Admin NTQ TECH';
        if (!isAdmin) {
          const db = await loadLicenseDb(env, fetchImpl);
          const auth = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
          const claims = await verifySessionToken(db.secret, auth);
          if (!claims) {
            return jsonResponse(
              { error: 'Cần kích hoạt bản quyền NTQ TECH hoặc quyền Admin để lưu mẫu vào kho chung.' },
              401
            );
          }
          author = String(claims.licensee || 'Thành viên PRO');
        }

        const body = await request.json();
        const problemText = String(body.problemText || '').trim();
        const commands = Array.isArray(body.commands) ? body.commands : [];
        if (problemText.length < 8 || commands.length === 0) {
          return jsonResponse({ error: 'Cần có đầy đủ đề bài và ít nhất 1 bước dựng hình hợp lệ.' }, 400);
        }

        const list = await loadTemplates(env, fetchImpl);
        const norm = problemText.toLowerCase().replace(/\s+/g, ' ');
        const idx = list.findIndex((t) => String(t.problemText || '').toLowerCase().replace(/\s+/g, ' ').trim() === norm);
        const record = {
          id: idx >= 0 ? list[idx].id : `tpl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          title: String(body.title || problemText).slice(0, 90),
          problemText,
          dimension: body.dimension === '3d' ? '3d' : '2d',
          commands,
          author,
          updatedAt: new Date().toISOString(),
        };
        if (idx >= 0) list[idx] = record;
        else list.unshift(record);
        const savedList = await saveTemplates(env, list, fetchImpl);
        return jsonResponse({ ok: true, record, updated: idx >= 0, total: savedList.length }, 201);
      } catch (err) {
        return jsonResponse({ error: err instanceof Error ? err.message : 'Lỗi lưu mẫu tư liệu' }, 400);
      }
    }

    if (request.method === 'DELETE') {
      if (!isAuthorizedAdmin(request, env)) {
        return jsonResponse({ error: 'Chỉ Admin mới có quyền xóa mẫu khỏi kho chung.' }, 401);
      }
      try {
        const body = await request.json();
        const list = await loadTemplates(env, fetchImpl);
        const next = list.filter((t) => t.id !== String(body.id || ''));
        if (next.length === list.length) return jsonResponse({ error: 'Không tìm thấy mẫu cần xóa.' }, 404);
        await saveTemplates(env, next, fetchImpl);
        return jsonResponse({ ok: true });
      } catch (err) {
        return jsonResponse({ error: err instanceof Error ? err.message : 'Lỗi xóa mẫu' }, 400);
      }
    }
  }

  // 8. Admin Web UI
  if (request.method === 'GET' && (pathname === '/admin' || pathname === '/admin/')) {
    return new Response(ADMIN_HTML, {
      status: 200,
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' },
    });
  }

  // 9. Root redirect -> GitHub Pages Web App
  if (request.method === 'GET' && pathname === '/') {
    return Response.redirect(WEB_APP_URL, 302);
  }

  return jsonResponse({ error: 'Không tìm thấy endpoint' }, 404);
}

export default {
  async fetch(request, env) {
    return handleWorkerRequest(request, env);
  },
};
