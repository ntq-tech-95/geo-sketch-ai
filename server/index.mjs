import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8787);
const LICENSES_FILE = path.join(__dirname, 'licenses.json');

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

function loadDb() {
  return JSON.parse(fs.readFileSync(LICENSES_FILE, 'utf8'));
}

function saveDb(db) {
  fs.writeFileSync(LICENSES_FILE, JSON.stringify(db, null, 2), 'utf8');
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
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    });
    res.end();
    return;
  }

  const url = new URL(req.url || '/', `http://localhost:${PORT}`);

  if (req.method === 'GET' && url.pathname === '/api/health') {
    sendJson(res, 200, {
      ok: true,
      vendor: 'NTQ TECH',
      service: 'GeoSketch AI License & AI Proxy',
      aiProxyConfigured: Boolean(process.env.GEMINI_API_KEY),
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

      const db = loadDb();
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
        saveDb(db);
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
      const db = loadDb();
      const auth = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
      const claims = verifySessionToken(db.secret, auth);
      if (!claims) {
        sendJson(res, 401, { error: 'Cần kích hoạt bản quyền NTQ TECH hợp lệ để sử dụng AI Proxy.' });
        return;
      }

      const serverKey = process.env.GEMINI_API_KEY;
      if (!serverKey) {
        sendJson(res, 503, { error: 'Server chưa cấu hình biến môi trường GEMINI_API_KEY.' });
        return;
      }

      const body = await readJsonBody(req);
      const model = String(body.model || 'gemini-3.8-flash');
      const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model
      )}:generateContent?key=${encodeURIComponent(serverKey)}`;

      const upstream = await fetch(geminiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body.payload || {}),
      });

      const raw = await upstream.text();
      res.writeHead(upstream.status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
      });
      res.end(raw);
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

  sendJson(res, 404, { error: 'Không tìm thấy endpoint' });
});

server.listen(PORT, () => {
  console.log(`[NTQ TECH] GeoSketch AI License & AI Proxy đang chạy tại http://localhost:${PORT}`);
});
