export interface GeminiTransportConfig {
  apiKey?: string;
  proxyUrl?: string;
  licenseToken?: string;
  model: string;
  fallbackModels?: string[];
  payload: Record<string, unknown>;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function callGeminiWithRetry(cfg: GeminiTransportConfig): Promise<Record<string, unknown>> {
  const cleanKey = cfg.apiKey?.trim() || '';
  const useProxy = !cleanKey && Boolean(cfg.proxyUrl?.trim() && cfg.licenseToken?.trim());
  if (!cleanKey && !useProxy) {
    throw new Error('Vui lòng nhập Gemini API Key hoặc kích hoạt bản quyền NTQ TECH trong phần Cài đặt.');
  }

  const candidates = Array.from(
    new Set([cfg.model, ...(cfg.fallbackModels ?? [])].filter((m) => m.trim().length > 0))
  );

  let lastStatus = 0;
  let lastErrorText = '';

  for (const model of candidates) {
    for (let attempt = 0; attempt < 2; attempt++) {
      let res: Response;
      if (useProxy) {
        const cleanProxy = cfg.proxyUrl!.trim().replace(/\/+$/, '');
        res = await fetch(`${cleanProxy}/api/ai/gemini`, {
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
        res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(cfg.payload),
        });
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
  if (lastStatus === 503) {
    throw new Error(
      'Máy chủ Google Gemini đang quá tải tạm thời (503). Bạn vui lòng thử lại sau hoặc dùng chế độ Offline/OCR.'
    );
  }
  throw new Error(`Gemini API lỗi (${lastStatus}): ${lastErrorText.slice(0, 220)}`);
}
