import { describe, expect, it } from 'vitest';
import { handleWorkerRequest } from './src/index.js';

function createMockFetch() {
  const redis = new Map();
  const calls = [];

  const mockFetch = async (url, init = {}) => {
    calls.push({ url, method: init.method || 'GET', body: init.body });

    // Mock Upstash Redis REST
    if (String(url).startsWith('https://mock.upstash.io')) {
      const cmd = JSON.parse(init.body);
      if (cmd[0] === 'GET') {
        return new Response(JSON.stringify({ result: redis.get(cmd[1]) ?? null }), { status: 200 });
      }
      if (cmd[0] === 'SET') {
        redis.set(cmd[1], cmd[2]);
        return new Response(JSON.stringify({ result: 'OK' }), { status: 200 });
      }
      return new Response('bad redis cmd', { status: 400 });
    }

    // Mock Gemini returning 429 to trigger Groq fallback
    if (String(url).includes('generativelanguage.googleapis.com')) {
      return new Response(JSON.stringify({ error: { message: 'Quota exceeded' } }), { status: 429 });
    }

    // Mock Groq chat completions
    if (String(url).includes('api.groq.com/openai/v1/chat/completions')) {
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: 'OK_FROM_GROQ' } }],
        }),
        { status: 200 }
      );
    }

    return new Response('not mocked', { status: 500 });
  };

  return { mockFetch, redis, calls };
}

const BASE_ENV = {
  UPSTASH_REDIS_REST_URL: 'https://mock.upstash.io',
  UPSTASH_REDIS_REST_TOKEN: 'tok_upstash',
  GEMINI_API_KEYS: 'gkey1,gkey2',
  GROQ_API_KEY: 'gsk_test_1',
  ADMIN_TOKEN: 'super-secret-admin',
  LICENSE_SECRET: 'test-license-secret',
};

describe('Cloudflare Worker GeoSketch AI Proxy', () => {
  it('responds to GET and HEAD /api/health and serves /admin HTML', async () => {
    const { mockFetch } = createMockFetch();
    const rGet = await handleWorkerRequest(new Request('https://worker.test/api/health'), BASE_ENV, mockFetch);
    expect(rGet.status).toBe(200);
    const data = await rGet.json();
    expect(data.ok).toBe(true);
    expect(data.runtime).toBe('cloudflare-workers');
    expect(data.geminiKeyCount).toBe(2);
    expect(data.groqKeyCount).toBe(1);

    const rHead = await handleWorkerRequest(
      new Request('https://worker.test/api/health', { method: 'HEAD' }),
      BASE_ENV,
      mockFetch
    );
    expect(rHead.status).toBe(200);

    const rAdmin = await handleWorkerRequest(new Request('https://worker.test/admin'), BASE_ENV, mockFetch);
    expect(rAdmin.status).toBe(200);
    expect(await rAdmin.text()).toContain('Cloudflare Workers');
  });

  it('supports full license lifecycle (create, activate, AI failover, reset_devices, templates)', async () => {
    const { mockFetch } = createMockFetch();

    // 1. Admin creates a new license key
    const createRes = await handleWorkerRequest(
      new Request('https://worker.test/api/admin/licenses', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${BASE_ENV.ADMIN_TOKEN}`,
        },
        body: JSON.stringify({ licensee: 'Thầy Quang', expiresAt: '2028-12-31', maxDevices: 2 }),
      }),
      BASE_ENV,
      mockFetch
    );
    expect(createRes.status).toBe(201);
    const created = await createRes.json();
    const key = created.license.key;
    expect(key).toMatch(/^NTQ-[A-F0-9]{8}-[A-F0-9]{6}$/);

    // 2. Client activates license and receives signed session token
    const actRes = await handleWorkerRequest(
      new Request('https://worker.test/api/license/activate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key, deviceId: 'DEV-01' }),
      }),
      BASE_ENV,
      mockFetch
    );
    expect(actRes.status).toBe(200);
    const act = await actRes.json();
    expect(act.valid).toBe(true);
    expect(act.token).toContain('.');

    // 3. Licensed client calls /api/ai/gemini -> rotates Gemini keys and falls back to Groq
    const aiRes = await handleWorkerRequest(
      new Request('https://worker.test/api/ai/gemini', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${act.token}`,
        },
        body: JSON.stringify({
          model: 'gemini-3.8-flash',
          payload: { contents: [{ role: 'user', parts: [{ text: 'Cho tam giác ABC' }] }] },
        }),
      }),
      BASE_ENV,
      mockFetch
    );
    expect(aiRes.status).toBe(200);
    expect(aiRes.headers.get('X-NTQ-AI-Provider')).toBe('groq-fallback');
    const aiJson = await aiRes.json();
    expect(aiJson.candidates[0].content.parts[0].text).toBe('OK_FROM_GROQ');

    // 4. Licensed client saves verified template to shared Upstash store
    const tplSave = await handleWorkerRequest(
      new Request('https://worker.test/api/templates', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${act.token}`,
        },
        body: JSON.stringify({
          title: 'Tam giác vuông',
          problemText: 'Cho tam giác ABC vuông tại A, đường cao AH.',
          dimension: '2d',
          commands: [{ cmd: 'triangle2d', labels: ['A', 'B', 'C'], variant: 'right_at_first' }],
        }),
      }),
      BASE_ENV,
      mockFetch
    );
    expect(tplSave.status).toBe(201);

    const tplList = await handleWorkerRequest(new Request('https://worker.test/api/templates'), BASE_ENV, mockFetch);
    const tplJson = await tplList.json();
    expect(tplJson.total).toBe(1);

    // 5. Admin resets devices back to 0
    const resetRes = await handleWorkerRequest(
      new Request('https://worker.test/api/admin/licenses', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${BASE_ENV.ADMIN_TOKEN}`,
        },
        body: JSON.stringify({ key, action: 'reset_devices' }),
      }),
      BASE_ENV,
      mockFetch
    );
    expect(resetRes.status).toBe(200);
    const resetJson = await resetRes.json();
    expect(resetJson.license.usedDevices).toBe(0);
  });
});
