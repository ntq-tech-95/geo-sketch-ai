import { callGeminiWithRetry } from '../parser/geminiTransport';

export type VoicePreference =
  | 'auto'
  | 'gemini:Kore'
  | 'gemini:Aoede'
  | 'gemini:Puck'
  | 'gemini:Charon'
  | `os:${string}`;

export interface VoiceOption {
  id: VoicePreference;
  label: string;
}

const audioCache = new Map<string, string>();
let activeAudio: HTMLAudioElement | null = null;
let speakRequestId = 0;

export function getBrowserVietnameseVoices(): SpeechSynthesisVoice[] {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  return window.speechSynthesis
    .getVoices()
    .filter((v) => v.lang.toLowerCase().startsWith('vi'));
}

export function getAvailableVoiceOptions(hasGeminiOrProxy: boolean): VoiceOption[] {
  const opts: VoiceOption[] = [
    { id: 'auto', label: 'Tự động (Giọng Việt máy / AI)' },
  ];
  const osVoices = getBrowserVietnameseVoices();
  for (const v of osVoices) {
    opts.push({
      id: `os:${v.voiceURI}`,
      label: `${v.name} (Thiết bị)`,
    });
  }
  if (hasGeminiOrProxy) {
    opts.push(
      { id: 'gemini:Kore', label: 'Cô giáo Việt (AI - Kore)' },
      { id: 'gemini:Aoede', label: 'Cô giáo Việt (AI - Aoede)' },
      { id: 'gemini:Puck', label: 'Thầy giáo Việt (AI - Puck)' },
      { id: 'gemini:Charon', label: 'Thầy giáo Việt (AI - Charon)' }
    );
  }
  return opts;
}

function pcmBase64ToWavUrl(base64: string, mimeType: string): string {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }

  // If already wav/mp3/ogg, use directly
  if (/wav|mpeg|mp3|ogg|webm/i.test(mimeType)) {
    return URL.createObjectURL(new Blob([bytes], { type: mimeType }));
  }

  // Extract sample rate (default 24000 for Gemini TTS L16 PCM)
  const rateMatch = mimeType.match(/rate=(\d+)/i);
  const sampleRate = rateMatch ? Number(rateMatch[1]) : 24000;
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;

  const buffer = new ArrayBuffer(44 + bytes.length);
  const view = new DataView(buffer);
  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + bytes.length, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeStr(36, 'data');
  view.setUint32(40, bytes.length, true);

  new Uint8Array(buffer, 44).set(bytes);
  return URL.createObjectURL(new Blob([buffer], { type: 'audio/wav' }));
}

async function fetchGeminiTtsUrl(
  text: string,
  voiceName: string,
  opts: { apiKey?: string; proxyUrl?: string; licenseToken?: string }
): Promise<string> {
  const cacheKey = `${voiceName}::${text}`;
  const cached = audioCache.get(cacheKey);
  if (cached) return cached;

  const payload = {
    contents: [
      {
        role: 'user',
        parts: [
          {
            text: `Đọc rõ ràng, truyền cảm bằng giọng người Việt Nam chuẩn cho học sinh nghe:\n${text}`,
          },
        ],
      },
    ],
    generationConfig: {
      responseModalities: ['AUDIO'],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName },
        },
      },
    },
  };

  const data = (await callGeminiWithRetry({
    apiKey: opts.apiKey,
    proxyUrl: opts.proxyUrl,
    licenseToken: opts.licenseToken,
    model: 'gemini-3.8-flash-tts',
    fallbackModels: ['gemini-3.8-flash-lite-tts'],
    payload,
  })) as { candidates?: Array<{ content?: { parts?: Array<{ inlineData?: { data?: string; mimeType?: string } }> } }> };

  const inline = data?.candidates?.[0]?.content?.parts?.[0]?.inlineData;
  if (!inline?.data) {
    throw new Error('Không có dữ liệu âm thanh trả về');
  }
  const wavUrl = pcmBase64ToWavUrl(inline.data, inline.mimeType || 'audio/L16;rate=24000');
  audioCache.set(cacheKey, wavUrl);
  return wavUrl;
}

export function stopSpeaking(): void {
  speakRequestId++;
  if (activeAudio) {
    activeAudio.pause();
    activeAudio.currentTime = 0;
    activeAudio = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

export async function speakVietnameseStep(
  text: string,
  preference: VoicePreference,
  aiConfig: { apiKey?: string; proxyUrl?: string; licenseToken?: string },
  onVoiceMissing?: (missing: boolean) => void
): Promise<void> {
  stopSpeaking();
  const myReq = speakRequestId;
  const hasAI = Boolean(aiConfig.apiKey?.trim() || (aiConfig.proxyUrl?.trim() && aiConfig.licenseToken?.trim()));

  // 1. Explicit Gemini Vietnamese TTS voice
  if (preference.startsWith('gemini:')) {
    const voiceName = preference.slice('gemini:'.length) || 'Kore';
    try {
      const url = await fetchGeminiTtsUrl(text, voiceName, aiConfig);
      if (myReq !== speakRequestId) return;
      onVoiceMissing?.(false);
      activeAudio = new Audio(url);
      await activeAudio.play();
      return;
    } catch {
      // Fallback to browser vi-VN voice if AI fails
    }
  }

  // 2. Browser / OS Vietnamese voice
  const tryBrowserVoice = async (): Promise<boolean> => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
    const synth = window.speechSynthesis;
    let viVoices = getBrowserVietnameseVoices();
    if (viVoices.length === 0) {
      // Wait briefly in case voices are loading asynchronously
      await new Promise<void>((resolve) => {
        const timer = window.setTimeout(resolve, 250);
        const onChange = () => {
          window.clearTimeout(timer);
          synth.removeEventListener('voiceschanged', onChange);
          resolve();
        };
        synth.addEventListener('voiceschanged', onChange);
      });
      viVoices = getBrowserVietnameseVoices();
    }
    if (myReq !== speakRequestId) return true;
    if (viVoices.length === 0) return false;

    let chosen = viVoices.find((v) => /hoaimy|namminh|google|natural|vietnam/i.test(`${v.name} ${v.voiceURI}`)) ?? viVoices[0];
    if (preference.startsWith('os:')) {
      const targetUri = preference.slice(3);
      chosen = viVoices.find((v) => v.voiceURI === targetUri) ?? chosen;
    }

    onVoiceMissing?.(false);
    const utter = new SpeechSynthesisUtterance(text);
    utter.voice = chosen;
    utter.lang = chosen.lang || 'vi-VN';
    utter.rate = 1.0;
    synth.speak(utter);
    return true;
  };

  const spokeOs = await tryBrowserVoice();
  if (spokeOs || myReq !== speakRequestId) return;

  // 3. Auto fallback to Gemini Vietnamese TTS if no OS vi-VN voice exists
  if (hasAI) {
    try {
      const url = await fetchGeminiTtsUrl(text, 'Kore', aiConfig);
      if (myReq !== speakRequestId) return;
      onVoiceMissing?.(false);
      activeAudio = new Audio(url);
      await activeAudio.play();
      return;
    } catch {
      // Fall through to missing notice
    }
  }

  onVoiceMissing?.(true);
}
