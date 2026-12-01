import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAiFailoverHandler } from './aiFailover.mjs';
import { createLicenseStore } from './licenseStore.mjs';
import { createTemplateStore } from './templateStore.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '0.0.0.0';
const DEFAULT_LICENSES_FILE = path.join(__dirname, 'licenses.json');
const LICENSES_FILE = process.env.LICENSES_FILE || DEFAULT_LICENSES_FILE;
const DIST_DIR = path.join(__dirname, '..', 'dist');
const ADMIN_HTML_FILE = path.join(__dirname, 'admin.html');

const STATIC_MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
};

function serveStaticFile(res, filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const contentType = STATIC_MIME[ext] || 'application/octet-stream';
  const cacheControl = filePath.includes(`${path.sep}assets${path.sep}`)
    ? 'public, max-age=31536000, immutable'
    : 'no-cache';
  res.writeHead(200, {
    'Content-Type': contentType,
    'Cache-Control': cacheControl,
  });
  fs.createReadStream(filePath).pipe(res);
}

// Load optional .env file from project root or server/
for (const envPath of [path.join(__dirname, '..', '.env'), path.join(__dirname, '.env')]) {
  if (fs.existsSync(envPath)) {
    const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.+?)\s*$/);
      if (m && !process.env[m[1]]) {
        process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
      }
    }
  }
}

const aiFailover = createAiFailoverHandler(process.env);
const licenseStore = createLicenseStore({
  defaultFile: DEFAULT_LICENSES_FILE,
  licensesFile: LICENSES_FILE,
  env: process.env,
});
const templateStore = createTemplateStore({
  templatesFile: path.join(__dirname, 'templates.json'),
  env: process.env,
});

async function loadDb() {
  return licenseStore.loadDb();
}

async function saveDb(db) {
  return licenseStore.saveDb(db);
}

function isAuthorizedAdmin(req) {
  const expected = (process.env.ADMIN_TOKEN || '').trim();
  if (!expected) return false;
  const provided = (req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
  if (provided.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(provided), Buffer.from(expected));
}

function signSessionToken(secret, payload) {
  const b64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(b64).digest('base64url');
  return `${b64}.${sig}`;
}

function verifySessionToken(secret, token) {
  if (!token || !token.includes('.')) return null;
  const [b64, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', secret).update(b64).digest('base64url');
  if (sig !== expected) return null;
  try {
    return JSON.parse(Buffer.from(b64, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  });
  res.end(JSON.stringify(data));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 15 * 1024 * 1024) {
        reject(new Error('Payload quá lớn'));
      }
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('JSON không hợp lệ'));
      }
    });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    });
    res.end();
    return;
  }

  const url = new URL(req.url || '/', `http://localhost:${PORT}`);

  if ((req.method === 'GET' || req.method === 'HEAD') && url.pathname === '/api/health') {
    if (req.method === 'HEAD') {
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
      });
      res.end();
      return;
    }
    const aiStatus = aiFailover.getStatus();
    sendJson(res, 200, {
      ok: true,
      vendor: 'NTQ TECH',
      service: 'GeoSketch AI License & AI Proxy',
      licenseStorage: licenseStore.getStorageMode(),
      ...aiStatus,
    });
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/version') {
    try {
      const verPath = path.join(__dirname, 'version.json');
      const info = fs.existsSync(verPath)
        ? JSON.parse(fs.readFileSync(verPath, 'utf8'))
        : { latestVersion: '1.0.0', releaseNotes: '' };
      sendJson(res, 200, {
        vendor: 'NTQ TECH',
        product: 'GeoSketch AI',
        ...info,
      });
    } catch (err) {
      sendJson(res, 500, { error: err instanceof Error ? err.message : 'Lỗi đọc phiên bản' });
    }
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/license/activate') {
    try {
      const body = await readJsonBody(req);
      const key = String(body.key || '').trim().toUpperCase();
      const deviceId = String(body.deviceId || 'unknown-device').trim();

      const db = await loadDb();
      const entry = db.keys.find((k) => k.key.toUpperCase() === key);
      if (!entry) {
        sendJson(res, 403, { valid: false, error: 'Mã bản quyền NTQ TECH không tồn tại.' });
        return;
      }
      if (entry.expiresAt && new Date(entry.expiresAt) < new Date()) {
        sendJson(res, 403, { valid: false, error: 'Mã bản quyền đã hết hạn.' });
        return;
      }
      if (!entry.devices.includes(deviceId)) {
        if (entry.devices.length >= (entry.maxDevices || 2)) {
          sendJson(res, 403, {
            valid: false,
            error: `Mã bản quyền đã đạt giới hạn ${entry.maxDevices || 2} thiết bị.`,
          });
          return;
        }
        entry.devices.push(deviceId);
        await saveDb(db);
      }

      const token = signSessionToken(db.secret, {
        key: entry.key,
        licensee: entry.licensee,
        tier: entry.tier,
        deviceId,
        iat: Date.now(),
      });

      sendJson(res, 200, {
        valid: true,
        licensee: entry.licensee,
        tier: entry.tier,
        expiresAt: entry.expiresAt,
        token,
      });
    } catch (err) {
      sendJson(res, 400, { valid: false, error: err instanceof Error ? err.message : 'Lỗi kích hoạt' });
    }
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/ai/gemini') {
    try {
      const db = await loadDb();
      const auth = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
      const claims = verifySessionToken(db.secret, auth);
      if (!claims) {
        sendJson(res, 401, { error: 'Cần kích hoạt bản quyền NTQ TECH hợp lệ để sử dụng AI Proxy.' });
        return;
      }

      const body = await readJsonBody(req);
      const model = String(body.model || 'gemini-3.8-flash');
      const result = await aiFailover.handleGeminiRequest({
        model,
        payload: body.payload || {},
      });

      const respHeaders = {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Expose-Headers': 'X-NTQ-AI-Provider, X-NTQ-AI-Fallback-Note',
        'X-NTQ-AI-Provider': result.provider || 'gemini',
      };
      if (result.fallbackNote) {
        respHeaders['X-NTQ-AI-Fallback-Note'] = result.fallbackNote;
      }
      res.writeHead(result.status, respHeaders);
      res.end(result.rawBody);
    } catch (err) {
      sendJson(res, 500, { error: err instanceof Error ? err.message : 'Lỗi AI Proxy' });
    }
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/ai/openai-compat') {
    try {
      const body = await readJsonBody(req);
      const targetUrl = String(body.url || '').trim();
      const upstreamMethod = body.method === 'GET' ? 'GET' : 'POST';
      const allowed =
        /^https:\/\//i.test(targetUrl) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//i.test(targetUrl);
      if (!allowed) {
        sendJson(res, 400, { error: 'URL AI Provider không hợp lệ.' });
        return;
      }

      const headers = { 'Content-Type': 'application/json' };
      if (body.apiKey && typeof body.apiKey === 'string' && body.apiKey.trim()) {
        headers.Authorization = `Bearer ${body.apiKey.trim()}`;
      }

      const upstream = await fetch(targetUrl, {
        method: upstreamMethod,
        headers,
        body: upstreamMethod === 'POST' ? JSON.stringify(body.payload || {}) : undefined,
      });

      const raw = await upstream.text();
      res.writeHead(upstream.status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
      });
      res.end(raw);
    } catch (err) {
      sendJson(res, 502, { error: err instanceof Error ? err.message : 'Lỗi kết nối AI Provider qua Proxy' });
    }
    return;
  }

  if (url.pathname === '/api/admin/licenses') {
    if (!process.env.ADMIN_TOKEN?.trim()) {
      sendJson(res, 503, { error: 'Server chưa cấu hình ADMIN_TOKEN để quản lý bản quyền từ xa.' });
      return;
    }
    if (!isAuthorizedAdmin(req)) {
      sendJson(res, 401, { error: 'ADMIN_TOKEN không hợp lệ.' });
      return;
    }

    if (req.method === 'GET') {
      const db = await loadDb();
      sendJson(res, 200, {
        storage: licenseStore.getStorageMode(),
        total: db.keys.length,
        keys: db.keys.map((k) => ({
          key: k.key,
          licensee: k.licensee,
          tier: k.tier,
          maxDevices: k.maxDevices,
          usedDevices: k.devices.length,
          expiresAt: k.expiresAt,
        })),
      });
      return;
    }

    if (req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const licensee = String(body.licensee || 'Khách hàng NTQ TECH').trim();
        const expiresAt = String(body.expiresAt || '2028-12-31').trim();
        const maxDevices = Math.max(1, Number(body.maxDevices || 2));
        const tier = String(body.tier || 'PRO').trim().toUpperCase();

        const db = await loadDb();
        const rawCode = crypto.randomBytes(4).toString('hex').toUpperCase();
        const sig = crypto
          .createHmac('sha256', db.secret)
          .update(`${rawCode}:${expiresAt}`)
          .digest('hex')
          .slice(0, 6)
          .toUpperCase();
        const key = `NTQ-${rawCode}-${sig}`;
        const entry = { key, licensee, tier, maxDevices, devices: [], expiresAt };
        db.keys.push(entry);
        await saveDb(db);
        sendJson(res, 201, { ok: true, license: entry });
      } catch (err) {
        sendJson(res, 400, { error: err instanceof Error ? err.message : 'Lỗi tạo bản quyền' });
      }
      return;
    }

    if (req.method === 'PATCH') {
      try {
        const body = await readJsonBody(req);
        const targetKey = String(body.key || '').trim().toUpperCase();
        const db = await loadDb();
        const entry = db.keys.find((k) => k.key.toUpperCase() === targetKey);
        if (!entry) {
          sendJson(res, 404, { error: 'Không tìm thấy mã bản quyền.' });
          return;
        }
        if (body.action === 'reset_devices') {
          entry.devices = [];
        }
        if (typeof body.expiresAt === 'string' && body.expiresAt.trim()) {
          entry.expiresAt = body.expiresAt.trim();
        }
        if (body.maxDevices !== undefined) {
          entry.maxDevices = Math.max(1, Number(body.maxDevices) || entry.maxDevices || 2);
        }
        await saveDb(db);
        sendJson(res, 200, {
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
        sendJson(res, 400, { error: err instanceof Error ? err.message : 'Lỗi cập nhật bản quyền' });
      }
      return;
    }

    if (req.method === 'DELETE') {
      try {
        const body = await readJsonBody(req);
        const targetKey = String(body.key || '').trim().toUpperCase();
        const db = await loadDb();
        const before = db.keys.length;
        db.keys = db.keys.filter((k) => k.key.toUpperCase() !== targetKey);
        if (db.keys.length === before) {
          sendJson(res, 404, { error: 'Không tìm thấy mã bản quyền.' });
          return;
        }
        await saveDb(db);
        sendJson(res, 200, { ok: true, deleted: targetKey });
      } catch (err) {
        sendJson(res, 400, { error: err instanceof Error ? err.message : 'Lỗi xóa bản quyền' });
      }
      return;
    }
  }

  // Shared Verified Geometry Templates (Self-Improving RAG Library)
  if (url.pathname === '/api/templates') {
    if (req.method === 'GET') {
      try {
        const templates = await templateStore.listTemplates();
        sendJson(res, 200, { ok: true, total: templates.length, templates });
      } catch (err) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : 'Lỗi đọc kho tư liệu' });
      }
      return;
    }

    if (req.method === 'POST') {
      try {
        const isAdmin = isAuthorizedAdmin(req);
        let author = 'Admin NTQ TECH';
        if (!isAdmin) {
          const db = await loadDb();
          const auth = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
          const claims = verifySessionToken(db.secret, auth);
          if (!claims) {
            sendJson(res, 401, { error: 'Cần kích hoạt bản quyền NTQ TECH hoặc quyền Admin để lưu mẫu vào kho chung.' });
            return;
          }
          author = String(claims.licensee || 'Thành viên PRO');
        }

        const body = await readJsonBody(req);
        const problemText = String(body.problemText || '').trim();
        const commands = Array.isArray(body.commands) ? body.commands : [];
        if (problemText.length < 8 || commands.length === 0) {
          sendJson(res, 400, { error: 'Cần có đầy đủ đề bài và ít nhất 1 bước dựng hình hợp lệ.' });
          return;
        }
        const saved = await templateStore.upsertTemplate({
          title: body.title,
          problemText,
          dimension: body.dimension === '3d' ? '3d' : '2d',
          commands,
          author,
        });
        sendJson(res, 201, { ok: true, ...saved });
      } catch (err) {
        sendJson(res, 400, { error: err instanceof Error ? err.message : 'Lỗi lưu mẫu tư liệu' });
      }
      return;
    }

    if (req.method === 'DELETE') {
      if (!isAuthorizedAdmin(req)) {
        sendJson(res, 401, { error: 'Chỉ Admin mới có quyền xóa mẫu khỏi kho chung.' });
        return;
      }
      try {
        const body = await readJsonBody(req);
        const deleted = await templateStore.deleteTemplate(String(body.id || ''));
        if (!deleted) {
          sendJson(res, 404, { error: 'Không tìm thấy mẫu cần xóa.' });
          return;
        }
        sendJson(res, 200, { ok: true });
      } catch (err) {
        sendJson(res, 400, { error: err instanceof Error ? err.message : 'Lỗi xóa mẫu' });
      }
      return;
    }
  }

  // Web Admin License Management Page (/admin)
  if (req.method === 'GET' && (url.pathname === '/admin' || url.pathname === '/admin/')) {
    if (fs.existsSync(ADMIN_HTML_FILE)) {
      serveStaticFile(res, ADMIN_HTML_FILE);
      return;
    }
  }

  // Serve built GeoSketch AI Web App from ../dist for non-API routes
  if (req.method === 'GET' && !url.pathname.startsWith('/api/') && fs.existsSync(DIST_DIR)) {
    const relPath = decodeURIComponent(url.pathname).replace(/^\/+/, '');
    const candidate = path.resolve(DIST_DIR, relPath || 'index.html');
    if (candidate.startsWith(DIST_DIR) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      serveStaticFile(res, candidate);
      return;
    }
    const indexHtml = path.join(DIST_DIR, 'index.html');
    if (fs.existsSync(indexHtml)) {
      serveStaticFile(res, indexHtml);
      return;
    }
  }

  sendJson(res, 404, { error: 'Không tìm thấy endpoint' });
});

server.listen(PORT, HOST, () => {
  const s = aiFailover.getStatus();
  console.log(
    `[NTQ TECH] GeoSketch AI License & AI Proxy đang chạy tại http://${HOST}:${PORT} (Gemini keys: ${s.geminiKeyCount}, Groq fallback keys: ${s.groqKeyCount})`
  );
});
