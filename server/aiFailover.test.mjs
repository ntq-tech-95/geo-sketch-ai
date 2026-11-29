import { describe, expect, it } from 'vitest';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createAiFailoverHandler,
  geminiPayloadToOpenAI,
  parseKeyList,
} from './aiFailover.mjs';
import { createLicenseStore } from './licenseStore.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function makeMockResponse(status, bodyObj) {
  const raw = typeof bodyObj === 'string' ? bodyObj : JSON.stringify(bodyObj);
  return {
    ok: status >= 200 && status < 300,
    status,
    async text() {
      return raw;
    },
  };
}

describe('Server AI Key Rotation & Groq Failover', () => {
  it('parses and deduplicates comma/newline separated keys', () => {
    const keys = parseKeyList('key1, key2;\nkey1\nkey3', 'key2');
    expect(keys).toEqual(['key1', 'key2', 'key3']);
  });

  it('rotates to next Gemini key on 429 and puts exhausted key on cooldown', async () => {
    const calls = [];
    const mockFetch = async (url) => {
      calls.push(url);
      if (url.includes('key=gkey1')) {
        return makeMockResponse(429, { error: { message: 'Resource exhausted' } });
      }
      if (url.includes('key=gkey2')) {
        return makeMockResponse(200, {
          candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }],
        });
      }
      return makeMockResponse(500, { error: 'unexpected' });
    };

    const handler = createAiFailoverHandler(
      { GEMINI_API_KEYS: 'gkey1,gkey2' },
      mockFetch
    );
    expect(handler.getStatus()).toEqual({
      aiProxyConfigured: true,
      geminiKeyCount: 2,
      groqFallbackConfigured: false,
      groqKeyCount: 0,
    });

    const t0 = 1_000_000;
    const r1 = await handler.handleGeminiRequest({
      model: 'gemini-3.8-flash',
      payload: { contents: [{ role: 'user', parts: [{ text: 'Cho tam giác ABC' }] }] },
      now: t0,
    });
    expect(r1.status).toBe(200);
    expect(r1.provider).toBe('gemini');
    expect(calls).toHaveLength(2);
    expect(calls[0]).toContain('key=gkey1');
    expect(calls[1]).toContain('key=gkey2');

    // Second request 10s later should skip cooled-down gkey1 and go straight to gkey2
    const r2 = await handler.handleGeminiRequest({
      model: 'gemini-3.8-flash',
      payload: { contents: [{ role: 'user', parts: [{ text: 'Cho hình vuông ABCD' }] }] },
      now: t0 + 10_000,
    });
    expect(r2.status).toBe(200);
    expect(calls).toHaveLength(3);
    expect(calls[2]).toContain('key=gkey2');
  });

  it('automatically falls back to Groq when all Gemini keys hit 429 and returns Gemini-compatible JSON', async () => {
    const calls = [];
    const mockFetch = async (url, init) => {
      calls.push({ url, init });
      if (url.includes('generativelanguage.googleapis.com')) {
        return makeMockResponse(429, { error: { message: 'You exceeded your current quota' } });
      }
      if (url.includes('api.groq.com/openai/v1/chat/completions')) {
        const sent = JSON.parse(init.body);
        expect(sent.model).toBe('llama-3.3-70b-versatile');
        expect(sent.messages[0]).toEqual({ role: 'system', content: 'System instruction' });
        expect(sent.messages[1]).toEqual({ role: 'user', content: 'Cho tam giác ABC vuông tại A' });
        return makeMockResponse(200, {
          choices: [{ message: { content: '{"dimension":"2d","commands":[]}' } }],
        });
      }
      return makeMockResponse(500, { error: 'unexpected' });
    };

    const handler = createAiFailoverHandler(
      {
        GEMINI_API_KEYS: 'g1,g2',
        GROQ_API_KEY: 'gsk_test_123',
      },
      mockFetch
    );

    const res = await handler.handleGeminiRequest({
      model: 'gemini-3.8-flash',
      payload: {
        systemInstruction: { parts: [{ text: 'System instruction' }] },
        contents: [{ role: 'user', parts: [{ text: 'Cho tam giác ABC vuông tại A' }] }],
      },
      now: 2_000_000,
    });

    expect(res.status).toBe(200);
    expect(res.provider).toBe('groq-fallback');
    const parsed = JSON.parse(res.rawBody);
    expect(parsed.candidates[0].content.parts[0].text).toBe('{"dimension":"2d","commands":[]}');
    expect(parsed.ntqProxyMeta.provider).toBe('groq-fallback');
    expect(calls).toHaveLength(3); // g1 -> g2 -> groq
  });

  it('converts image inline_data to Groq vision payload and skips PDF', () => {
    const imgConverted = geminiPayloadToOpenAI({
      contents: [
        {
          role: 'user',
          parts: [
            { text: 'Đọc đề trong ảnh' },
            { inline_data: { mime_type: 'image/png', data: 'AAAA' } },
          ],
        },
      ],
    });
    expect(imgConverted.hasImage).toBe(true);
    expect(imgConverted.body.model).toBe('meta-llama/llama-4-scout-17b-16e-instruct');
    expect(imgConverted.body.messages[0].content[1]).toEqual({
      type: 'image_url',
      image_url: { url: 'data:image/png;base64,AAAA' },
    });

    const pdfConverted = geminiPayloadToOpenAI({
      contents: [
        {
          role: 'user',
          parts: [{ inline_data: { mime_type: 'application/pdf', data: 'BBBB' } }],
        },
      ],
    });
    expect(pdfConverted.unsupportedReason).toBe('pdf');
  });

  it('does not burn other keys or fallback to Groq on HTTP 400 bad request', async () => {
    let callCount = 0;
    const mockFetch = async () => {
      callCount++;
      return makeMockResponse(400, { error: { message: 'Invalid argument' } });
    };

    const handler = createAiFailoverHandler(
      { GEMINI_API_KEYS: 'g1,g2', GROQ_API_KEY: 'gsk_1' },
      mockFetch
    );
    const res = await handler.handleGeminiRequest({
      model: 'gemini-3.8-flash',
      payload: { contents: [{ role: 'user', parts: [{ text: 'hi' }] }] },
    });
    expect(res.status).toBe(400);
    expect(callCount).toBe(1);
  });

  it('persists and reloads licenses via Upstash Redis REST API when configured', async () => {
    const storeMem = new Map();
    const mockFetch = async (_url, init) => {
      const cmd = JSON.parse(init.body);
      if (cmd[0] === 'GET') {
        return { ok: true, status: 200, async json() { return { result: storeMem.get(cmd[1]) ?? null }; } };
      }
      if (cmd[0] === 'SET') {
        storeMem.set(cmd[1], cmd[2]);
        return { ok: true, status: 200, async json() { return { result: 'OK' }; } };
      }
      return { ok: false, status: 400, async text() { return 'bad'; } };
    };

    const licensesPath = path.join(__dirname, 'licenses.json');
    const tmpLicensesPath = path.join(os.tmpdir(), `geosketch-test-licenses-${Date.now()}.json`);
    const store = createLicenseStore({
      defaultFile: licensesPath,
      licensesFile: tmpLicensesPath,
      env: {
        UPSTASH_REDIS_REST_URL: 'https://demo.upstash.io',
        UPSTASH_REDIS_REST_TOKEN: 'tok_123',
        UPSTASH_LICENSES_KEY: 'test:licenses',
      },
      fetchImpl: mockFetch,
    });
    expect(store.getStorageMode()).toBe('upstash-redis');

    // First load seeds from local licenses.json into Redis
    const db1 = await store.loadDb();
    expect(db1.keys.length).toBeGreaterThanOrEqual(1);
    expect(storeMem.has('test:licenses')).toBe(true);

    // Save a new key and verify it reloads from Redis
    db1.keys.push({
      key: 'NTQ-TEST-999999',
      licensee: 'Thầy Test',
      tier: 'PRO',
      maxDevices: 3,
      devices: [],
      expiresAt: '2028-12-31',
    });
    await store.saveDb(db1);
    const db2 = await store.loadDb();
    expect(db2.keys.some((k) => k.key === 'NTQ-TEST-999999')).toBe(true);
  });
});
