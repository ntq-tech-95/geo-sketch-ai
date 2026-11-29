export interface GeminiTransportConfig {
  apiKey?: string;
  proxyUrl?: string;
  licenseToken?: string;
  model: string;
  fallbackModels?: string[];
  payload: Record<string, unknown>;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const REQUEST_TIMEOUT_MS = 22_000;

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = REQUEST_TIMEOUT_MS): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('TIMEOUT');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function callGeminiWithRetry(cfg: GeminiTransportConfig): Promise<Record<string, unknown>> {
  const cleanKey = cfg.apiKey?.trim() || '';
  const useProxy = !cleanKey && Boolean(cfg.proxyUrl?.trim() && cfg.licenseToken?.trim());
  if (!cleanKey && !useProxy) {
    throw new Error('Vui lòng nhập Gemini API Key hoặc kích hoạt bản quyền NTQ TECH trong phần Cài đặt.');
  }

  const allCandidates = Array.from(
    new Set([cfg.model, ...(cfg.fallbackModels ?? [])].filter((m) => m.trim().length > 0))
  );
  // Proxy already rotates keys and falls back to Groq on the server side, so cap client loops to avoid long hangs
  const candidates = useProxy ? allCandidates.slice(0, 2) : allCandidates;
  const maxAttemptsPerModel = useProxy ? 1 : 2;

  let lastStatus = 0;
  let lastErrorText = '';

  for (const model of candidates) {
    for (let attempt = 0; attempt < maxAttemptsPerModel; attempt++) {
      let res: Response;
      try {
        if (useProxy) {
          const cleanProxy = cfg.proxyUrl!.trim().replace(/\/+$/, '');
          res = await fetchWithTimeout(`${cleanProxy}/api/ai/gemini`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${cfg.licenseToken}`,
            },
            body: JSON.stringify({ model, payload: cfg.payload }),
          });
        } else {
          const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
            model
          )}:generateContent?key=${encodeURIComponent(cleanKey)}`;
          res = await fetchWithTimeout(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(cfg.payload),
          });
        }
      } catch (err) {
        if (err instanceof Error && err.message === 'TIMEOUT') {
          lastStatus = 504;
          lastErrorText = 'Kết nối AI quá thời gian chờ (22 giây).';
          break;
        }
        throw err;
      }

      if (res.ok) {
        return (await res.json()) as Record<string, unknown>;
      }

      lastStatus = res.status;
      lastErrorText = await res.text();

      // Model not found on this key -> try next fallback model immediately
      if (res.status === 404) {
        break;
      }

      // Billing / Daily quota exhausted -> stop burning retries immediately
      if (res.status === 429) {
        if (/exceeded your current quota|billing|limit:\s*0/i.test(lastErrorText)) {
          break;
        }
        await sleep(1200);
        continue;
      }

      // Temporary server overload -> brief retry then fallback
      if (res.status === 503) {
        await sleep(attempt === 0 ? 900 : 1400);
        continue;
      }

      throw new Error(`Gemini API lỗi (${res.status}): ${lastErrorText.slice(0, 220)}`);
    }
  }

  if (lastStatus === 429) {
    throw new Error(
      'GEMINI_QUOTA_429: API Key của bạn đã hết hạn mức miễn phí (429) trên Google AI Studio.'
    );
  }
  if (lastStatus === 503 || lastStatus === 504) {
    throw new Error(
      lastStatus === 504
        ? 'Máy chủ AI phản hồi quá chậm (quá 22 giây). Bạn vui lòng thử lại hoặc bấm "3. Vẽ hình" ở chế độ Tự động (Offline).'
        : 'Máy chủ Google Gemini đang quá tải tạm thời (503). Bạn vui lòng thử lại sau hoặc dùng chế độ Offline/OCR.'
    );
  }
  throw new Error(`Gemini API lỗi (${lastStatus}): ${lastErrorText.slice(0, 220)}`);
}
