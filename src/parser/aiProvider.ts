export type AIProviderId = 'groq' | 'openrouter' | 'ollama' | 'openai' | 'gemini' | 'custom';

export interface AIProviderPreset {
  id: AIProviderId;
  name: string;
  baseUrl: string;
  defaultModel: string;
  suggestedModels: string[];
  requiresKey: boolean;
  keyHelpUrl?: string;
  note: string;
}

export const AI_PROVIDER_PRESETS: Record<AIProviderId, AIProviderPreset> = {
  groq: {
    id: 'groq',
    name: 'Groq (Miễn phí & Siêu nhanh — Khuyên dùng)',
    baseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'qwen/qwen3.8-27b',
    suggestedModels: [
      'qwen/qwen3.8-27b',
      'llama-3.3-70b-versatile',
      'openai/gpt-oss-120b',
      'llama-3.1-8b-instant',
    ],
    requiresKey: true,
    keyHelpUrl: 'https://console.groq.com/keys',
    note: 'Hạn mức miễn phí rất thoáng, đọc ảnh bằng Qwen 3.8 27B hoặc văn bản bằng Llama 3.3 70B cực nhanh.',
  },
  openrouter: {
    id: 'openrouter',
    name: 'OpenRouter (Nhiều model miễn phí)',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openrouter/free',
    suggestedModels: [
      'openrouter/free',
      'google/gemma-4-31b-it:free',
      'nvidia/nemotron-3.5-super-vl:free',
      'openai/gpt-4o-mini',
    ],
    requiresKey: true,
    keyHelpUrl: 'https://openrouter.ai/keys',
    note: 'openrouter/free tự động chọn model miễn phí (kể cả đọc ảnh) không cần thẻ tín dụng.',
  },
  ollama: {
    id: 'ollama',
    name: 'Ollama (Chạy Offline 100% trên máy — Không cần Key)',
    baseUrl: 'http://localhost:11434/v1',
    defaultModel: 'qwen2.5vl:7b',
    suggestedModels: ['qwen2.5vl:7b', 'llama3.2-vision', 'qwen2.5:7b'],
    requiresKey: false,
    keyHelpUrl: 'https://ollama.com/download',
    note: 'Cài Ollama trên máy và chạy lệnh: ollama pull qwen2.5vl:7b (hoàn toàn miễn phí, không giới hạn).',
  },
  openai: {
    id: 'openai',
    name: 'OpenAI (GPT-4o / GPT-4o-mini)',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    suggestedModels: ['gpt-4o-mini', 'gpt-4o'],
    requiresKey: true,
    keyHelpUrl: 'https://platform.openai.com/api-keys',
    note: 'Độ chính xác cao (yêu cầu tài khoản OpenAI đã nạp credit; nếu dùng miễn phí hãy chọn Groq hoặc OpenRouter :free).',
  },
  gemini: {
    id: 'gemini',
    name: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: 'gemini-3.8-flash',
    suggestedModels: ['gemini-3.8-flash', 'gemini-4-argon', 'gemini-4-carbon'],
    requiresKey: true,
    keyHelpUrl: 'https://aistudio.google.com/apikey',
    note: 'Hỗ trợ đọc ảnh, PDF và giọng đọc Tiếng Việt AI.',
  },
  custom: {
    id: 'custom',
    name: 'Tùy chỉnh (OpenAI-Compatible API)',
    baseUrl: 'http://localhost:1234/v1',
    defaultModel: 'local-model',
    suggestedModels: [],
    requiresKey: false,
    note: 'Dùng cho LM Studio, DeepSeek, vLLM hoặc server nội bộ chuẩn OpenAI.',
  },
};

export interface OpenAICompatRequest {
  baseUrl: string;
  apiKey?: string;
  proxyUrl?: string;
  model: string;
  systemPrompt?: string;
  userText: string;
  image?: { base64Data: string; mimeType: string };
  temperature?: number;
  jsonMode?: boolean;
}

async function postOpenAICompatJson(
  targetUrl: string,
  headers: Record<string, string>,
  bodyObj: Record<string, unknown>,
  apiKey?: string,
  proxyUrl?: string
): Promise<{ ok: boolean; status: number; text: string }> {
  const bodyStr = JSON.stringify(bodyObj);

  if (typeof window !== 'undefined' && window.geoSketchDesktop?.aiPost) {
    return window.geoSketchDesktop.aiPost({ url: targetUrl, headers, body: bodyStr });
  }

  try {
    const controller = new AbortController();
    const timeoutId = globalThis.setTimeout(() => controller.abort(), 35000);
    try {
      const res = await fetch(targetUrl, {
        method: 'POST',
        headers,
        body: bodyStr,
        signal: controller.signal,
      });
      return { ok: res.ok, status: res.status, text: await res.text() };
    } finally {
      globalThis.clearTimeout(timeoutId);
    }
  } catch (networkErr) {
    const cleanProxy = proxyUrl?.trim().replace(/\/+$/, '');
    if (cleanProxy) {
      const relayRes = await fetch(`${cleanProxy}/api/ai/openai-compat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: targetUrl,
          method: 'POST',
          apiKey: apiKey?.trim() || '',
          payload: bodyObj,
        }),
      });
      return { ok: relayRes.ok, status: relayRes.status, text: await relayRes.text() };
    }
    if (networkErr instanceof DOMException && networkErr.name === 'AbortError') {
      throw new Error('Yêu cầu AI quá thời gian (35s). Hãy thử lại hoặc dùng nút "Quét ảnh không cần Key (OCR + Tự vẽ)" cho nhanh.');
    }
    throw networkErr;
  }
}

function isUsefulChatModel(id: string): boolean {
  return !/(whisper|tts|orpheus|guard|embedding|moderation|dall-e|audio|realtime|transcribe|safeguard)/i.test(id);
}

export async function fetchProviderModels(
  baseUrl: string,
  apiKey?: string,
  proxyUrl?: string
): Promise<string[]> {
  const cleanBase = baseUrl.trim().replace(/\/+$/, '');
  if (!cleanBase) return [];
  const targetUrl = `${cleanBase}/models`;
  const headers: Record<string, string> = {};
  if (apiKey?.trim()) {
    headers.Authorization = `Bearer ${apiKey.trim()}`;
  }

  let text = '';
  try {
    const res = await fetch(targetUrl, { method: 'GET', headers });
    if (res.ok) text = await res.text();
  } catch {
    const cleanProxy = proxyUrl?.trim().replace(/\/+$/, '');
    if (cleanProxy) {
      const relayRes = await fetch(`${cleanProxy}/api/ai/openai-compat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: targetUrl, method: 'GET', apiKey: apiKey?.trim() || '' }),
      });
      if (relayRes.ok) text = await relayRes.text();
    }
  }

  if (!text) return [];
  try {
    const parsed = JSON.parse(text) as { data?: Array<{ id?: string }> };
    const ids = (parsed.data ?? [])
      .map((m) => m.id?.trim() || '')
      .filter((id) => Boolean(id) && isUsefulChatModel(id));
    return Array.from(new Set(ids));
  } catch {
    return [];
  }
}

function pickBestFallbackModel(
  liveIds: string[],
  cleanBase: string,
  currentModel: string,
  needsVision: boolean
): string[] {
  const staticFallbacks = cleanBase.includes('groq.com')
    ? ['qwen/qwen3.8-27b', 'llama-3.3-70b-versatile', 'openai/gpt-oss-120b', 'llama-3.1-8b-instant']
    : cleanBase.includes('openrouter.ai')
      ? ['openrouter/free', 'google/gemma-4-31b-it:free', 'nvidia/nemotron-3.5-super-vl:free']
      : cleanBase.includes('openai.com')
        ? ['gpt-4o-mini', 'gpt-4o']
        : [];

  const merged = Array.from(new Set([...liveIds, ...staticFallbacks])).filter(
    (m) => m && m !== currentModel
  );
  if (!needsVision) {
    merged.sort((a, b) => {
      const score = (id: string) =>
        (/qwen3\.8|llama-3\.3-70b|gpt-oss-120b|gpt-4o|free$/i.test(id) ? 2 : 0) +
        (/versatile|instruct|mini/i.test(id) ? 1 : 0);
      return score(b) - score(a);
    });
  } else {
    merged.sort((a, b) => {
      const score = (id: string) =>
        (/vision|vl|qwen3\.8|gemma-4|gpt-4o|free$/i.test(id) ? 4 : 0) +
        (/120b|70b|27b/i.test(id) ? 1 : 0);
      return score(b) - score(a);
    });
  }
  return merged.slice(0, 3);
}

export async function callOpenAICompatible(req: OpenAICompatRequest): Promise<string> {
  const cleanBase = req.baseUrl.trim().replace(/\/+$/, '');
  if (!cleanBase) {
    throw new Error('Chưa nhập URL của nhà cung cấp AI.');
  }

  const messages: Array<Record<string, unknown>> = [];
  if (req.systemPrompt) {
    messages.push({ role: 'system', content: req.systemPrompt });
  }

  if (req.image) {
    messages.push({
      role: 'user',
      content: [
        { type: 'text', text: req.userText },
        {
          type: 'image_url',
          image_url: { url: `data:${req.image.mimeType};base64,${req.image.base64Data}` },
        },
      ],
    });
  } else {
    messages.push({ role: 'user', content: req.userText });
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (req.apiKey?.trim()) {
    headers.Authorization = `Bearer ${req.apiKey.trim()}`;
  }

  let selectedModel = req.model.trim();
  // Text-only requests on Groq work fastest and most reliably on non-thinking Llama 3.3 70B instead of vision/thinking models
  if (!req.image && cleanBase.includes('groq.com') && /qwen|vision|gpt-oss|deepseek-r1/i.test(selectedModel)) {
    selectedModel = 'llama-3.3-70b-versatile';
  }

  const body: Record<string, unknown> = {
    model: selectedModel,
    messages,
    temperature: req.temperature ?? 0.1,
    max_tokens: 3000,
  };
  if (req.jsonMode) {
    body.response_format = { type: 'json_object' };
  }
  if (/qwen3|deepseek-r1|gpt-oss/i.test(selectedModel)) {
    body.reasoning_effort = 'low';
  }

  const targetUrl = `${cleanBase}/chat/completions`;
  let res = await postOpenAICompatJson(targetUrl, headers, body, req.apiKey, req.proxyUrl);

  // Some providers/models reject response_format or reasoning_effort -> retry cleanly without them
  if (!res.ok && res.status === 400 && (req.jsonMode || 'reasoning_effort' in body)) {
    delete body.response_format;
    delete body.reasoning_effort;
    res = await postOpenAICompatJson(targetUrl, headers, body, req.apiKey, req.proxyUrl);
  }

  // If the configured model is deprecated / missing (404 or model_not_found), automatically discover active models and retry
  if (
    !res.ok &&
    (res.status === 404 || /model_not_found|does not exist|decommissioned|deprecated/i.test(res.text))
  ) {
    const liveIds = await fetchProviderModels(cleanBase, req.apiKey, req.proxyUrl);
    const candidates = pickBestFallbackModel(liveIds, cleanBase, String(body.model), Boolean(req.image));
    for (const candidate of candidates) {
      const retryBody = { ...body, model: candidate };
      let retryRes = await postOpenAICompatJson(targetUrl, headers, retryBody, req.apiKey, req.proxyUrl);
      if (!retryRes.ok && req.jsonMode && retryRes.status === 400) {
        delete (retryBody as Record<string, unknown>).response_format;
        retryRes = await postOpenAICompatJson(targetUrl, headers, retryBody, req.apiKey, req.proxyUrl);
      }
      if (retryRes.ok) {
        res = retryRes;
        break;
      }
      if (retryRes.status !== 404 && !/model_not_found|does not exist|decommissioned/i.test(retryRes.text)) {
        res = retryRes;
        break;
      }
    }
  }

  if (!res.ok) {
    const errText = res.text;
    if (res.status === 401) {
      throw new Error(
        `API Key không hợp lệ (401). Hãy kiểm tra lại đúng loại key của nhà cung cấp đang chọn (ví dụ Groq bắt đầu bằng "gsk_", OpenRouter bằng "sk-or-", OpenAI bằng "sk-", Gemini bằng "AIza...").`
      );
    }
    if (res.status === 429) {
      throw new Error(
        `Hết hạn mức hoặc chưa nạp credit (429): ${errText.slice(0, 160)}. Nếu muốn dùng miễn phí, hãy chuyển sang Groq hoặc OpenRouter (:free) trong Cài đặt.`
      );
    }
    throw new Error(`AI Provider lỗi (${res.status}): ${errText.slice(0, 220)}`);
  }

  const extractMessageText = (rawJson: string): string => {
    const data = JSON.parse(rawJson) as {
      choices?: Array<{
        message?: {
          content?: string | Array<{ text?: string }>;
          reasoning_content?: string;
        };
      }>;
    };
    const msg = data?.choices?.[0]?.message;
    let raw = '';
    if (typeof msg?.content === 'string') {
      raw = msg.content;
    } else if (Array.isArray(msg?.content)) {
      raw = msg.content.map((p) => p?.text ?? '').join('');
    }
    const stripped = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    return stripped ? raw.trim() : '';
  };

  let content = extractMessageText(res.text);
  // Some reasoning/preview models exhaust tokens in <think> or return empty content -> automatically retry on clean fast fallback model
  if (!content) {
    const fallbackModel = cleanBase.includes('groq.com')
      ? 'llama-3.3-70b-versatile'
      : cleanBase.includes('openrouter.ai')
        ? 'google/gemma-4-31b-it:free'
        : '';
    if (fallbackModel && body.model !== fallbackModel) {
      const fallbackBody: Record<string, unknown> = {
        model: fallbackModel,
        messages,
        temperature: req.temperature ?? 0.1,
        max_tokens: 3000,
      };
      if (req.jsonMode && !cleanBase.includes('openrouter.ai')) {
        fallbackBody.response_format = { type: 'json_object' };
      }
      const fallbackRes = await postOpenAICompatJson(targetUrl, headers, fallbackBody, req.apiKey, req.proxyUrl);
      if (fallbackRes.ok) {
        content = extractMessageText(fallbackRes.text);
      }
    }
  }

  if (!content) {
    throw new Error('Nhà cung cấp AI không trả về nội dung (hãy thử chọn model llama-3.3-70b-versatile trong Cài đặt).');
  }
  return content;
}
