import React, { useEffect, useState } from 'react';
import { Check, CheckCircle2, Copy, ExternalLink, Key, Loader2, Monitor, RefreshCw, ShieldCheck, X } from 'lucide-react';
import { AI_PROVIDER_PRESETS, AIProviderId, fetchProviderModels } from '../parser/aiProvider';
import { activateLicenseKey, LicenseStatus } from '../security/licenseClient';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  provider: AIProviderId;
  baseUrl: string;
  keysByProvider: Partial<Record<AIProviderId, string>>;
  model: string;
  proxyUrl: string;
  license: LicenseStatus | null;
  onSaveLicense: (lic: LicenseStatus | null) => void;
  onSave: (
    provider: AIProviderId,
    baseUrl: string,
    keysByProvider: Partial<Record<AIProviderId, string>>,
    model: string,
    proxyUrl: string
  ) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  onClose,
  provider,
  baseUrl,
  keysByProvider,
  model,
  proxyUrl,
  license,
  onSaveLicense,
  onSave,
}) => {
  const [providerVal, setProviderVal] = useState<AIProviderId>(provider);
  const [baseUrlVal, setBaseUrlVal] = useState(baseUrl || AI_PROVIDER_PRESETS[provider].baseUrl);
  const [keysMap, setKeysMap] = useState<Partial<Record<AIProviderId, string>>>(keysByProvider);
  const [modelVal, setModelVal] = useState(model || AI_PROVIDER_PRESETS[provider].defaultModel);
  const [serverUrlVal, setServerUrlVal] = useState(proxyUrl || 'https://geosketch-ai.babebay1000.workers.dev');
  const [licenseInput, setLicenseInput] = useState(license?.key || '');
  const [activating, setActivating] = useState(false);
  const [licMsg, setLicMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [liveModels, setLiveModels] = useState<string[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);

  useEffect(() => {
    if (!open) return;
    setProviderVal(provider);
    setBaseUrlVal(baseUrl || AI_PROVIDER_PRESETS[provider].baseUrl);
    setKeysMap(keysByProvider);
    setModelVal(model || AI_PROVIDER_PRESETS[provider].defaultModel);
    setServerUrlVal(proxyUrl || 'https://geosketch-ai.babebay1000.workers.dev');
    setLicenseInput(license?.key || '');
  }, [open, provider, baseUrl, keysByProvider, model, proxyUrl, license?.key]);

  const openExternalLink = (url: string) => {
    if (window.geoSketchDesktop?.openExternal) {
      void window.geoSketchDesktop.openExternal(url);
    } else {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  };

  const handleCopyHelpUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      openExternalLink(url);
    }
  };

  if (!open) return null;

  const preset = AI_PROVIDER_PRESETS[providerVal];
  const currentKey = keysMap[providerVal] ?? '';

  const handleSelectProvider = (nextId: AIProviderId) => {
    setProviderVal(nextId);
    const nextPreset = AI_PROVIDER_PRESETS[nextId];
    setBaseUrlVal(nextPreset.baseUrl);
    setModelVal(nextPreset.defaultModel);
    setLiveModels([]);
  };

  const handleActivate = async () => {
    setActivating(true);
    setLicMsg(null);
    try {
      const res = await activateLicenseKey(serverUrlVal, licenseInput);
      onSaveLicense(res);
      setLicMsg({ ok: true, text: `Kích hoạt thành công cho: ${res.licensee} (Hạn: ${res.expiresAt})` });
    } catch (err) {
      setLicMsg({ ok: false, text: err instanceof Error ? err.message : 'Không kết nối được máy chủ bản quyền.' });
    } finally {
      setActivating(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
      <div className="flex max-h-[90vh] w-full max-w-lg flex-col rounded-2xl border border-slate-700/80 bg-slate-900 shadow-2xl">
        <div className="flex shrink-0 items-center justify-between border-b border-slate-800 px-6 py-4">
          <div className="flex items-center gap-2">
            <Key className="h-5 w-5 text-sky-400" />
            <h2 className="text-base font-bold text-white">Cài đặt AI Thuyết minh &amp; Bản quyền NTQ TECH</h2>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-4">
          {/* AI Provider Selector */}
          <div className="rounded-xl border border-sky-500/30 bg-slate-950/80 p-3.5 space-y-3">
            <div>
              <label className="block text-xs font-bold text-sky-300">
                Chọn Nhà cung cấp AI (Sửa lỗi OCR siêu tốc, Thuyết minh &amp; Gợi ý CM)
              </label>
              <select
                value={providerVal}
                onChange={(e) => handleSelectProvider(e.target.value as AIProviderId)}
                className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-white outline-none focus:border-sky-500"
              >
                {Object.values(AI_PROVIDER_PRESETS).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                <span>{preset.note}</span>
                {preset.keyHelpUrl && (
                  <div className="flex shrink-0 items-center gap-1.5">
                    <a
                      href={preset.keyHelpUrl}
                      target="_blank"
                      rel="noreferrer"
                      title={`Mở ${preset.keyHelpUrl}`}
                      onClick={(e) => {
                        if (window.geoSketchDesktop?.openExternal) {
                          e.preventDefault();
                          openExternalLink(preset.keyHelpUrl!);
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded border border-sky-500/40 bg-sky-500/10 px-2 py-0.5 font-semibold text-sky-300 hover:bg-sky-500/20"
                    >
                      Lấy Key / Tải <ExternalLink className="h-3 w-3" />
                    </a>
                    <button
                      type="button"
                      onClick={() => handleCopyHelpUrl(preset.keyHelpUrl!)}
                      title={`Sao chép link: ${preset.keyHelpUrl}`}
                      className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[10px] text-slate-300 hover:border-slate-500 hover:text-white"
                    >
                      {copiedUrl ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-400" />
                          <span className="text-emerald-400">Đã copy</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          <span>Copy link</span>
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>
            </div>

            {providerVal !== 'gemini' && (
              <div>
                <label className="block text-xs font-semibold text-slate-300">Base URL (Endpoint chuẩn OpenAI)</label>
                <input
                  type="text"
                  value={baseUrlVal}
                  onChange={(e) => setBaseUrlVal(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-xs text-slate-200 outline-none focus:border-sky-500"
                />
              </div>
            )}

            {preset.requiresKey && (
              <div>
                <label className="block text-xs font-semibold text-slate-300">
                  API Key riêng cho {providerVal.toUpperCase()}
                </label>
                <input
                  type="password"
                  value={currentKey}
                  onChange={(e) =>
                    setKeysMap((prev) => ({ ...prev, [providerVal]: e.target.value }))
                  }
                  placeholder={
                    providerVal === 'gemini'
                      ? 'Dán Gemini Key (AIzaSy...)'
                      : providerVal === 'groq'
                        ? 'Dán Groq Key miễn phí (gsk_...)'
                        : providerVal === 'openrouter'
                          ? 'Dán OpenRouter Key (sk-or-...)'
                          : 'Dán OpenAI Key (sk-...)'
                  }
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white placeholder-slate-500 outline-none focus:border-sky-500"
                />
              </div>
            )}

            <div>
              <div className="flex items-center justify-between">
                <label className="block text-xs font-semibold text-slate-300">Model</label>
                {providerVal !== 'gemini' && (
                  <button
                    type="button"
                    disabled={loadingModels}
                    onClick={async () => {
                      setLoadingModels(true);
                      const list = await fetchProviderModels(baseUrlVal, currentKey, serverUrlVal);
                      setLiveModels(list);
                      if (list.length > 0 && !list.includes(modelVal)) {
                        setModelVal(list[0]);
                      }
                      setLoadingModels(false);
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-400 hover:underline disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3 w-3 ${loadingModels ? 'animate-spin' : ''}`} />
                    <span>{liveModels.length > 0 ? `Đã tải ${liveModels.length} model` : 'Tải DS Model'}</span>
                  </button>
                )}
              </div>
              <input
                list="ai-models-datalist"
                value={modelVal}
                onChange={(e) => setModelVal(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-xs text-white outline-none focus:border-sky-500"
              />
              <datalist id="ai-models-datalist">
                {Array.from(new Set([...preset.suggestedModels, ...liveModels])).map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </div>
          </div>

          {/* NTQ TECH License Activation */}
          <div className="rounded-xl border border-emerald-500/30 bg-slate-950/80 p-3.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-bold text-emerald-300">
                <ShieldCheck className="h-4 w-4" />
                <span>Kích hoạt Bản quyền &amp; AI Proxy NTQ TECH</span>
              </div>
              {license?.valid && (
                <span className="inline-flex items-center gap-1 rounded bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                  <CheckCircle2 className="h-3 w-3" /> Đã kích hoạt ({license.tier})
                </span>
              )}
            </div>
            <div className="mt-2.5 space-y-2">
              <input
                type="text"
                value={serverUrlVal}
                onChange={(e) => setServerUrlVal(e.target.value)}
                placeholder="URL Server bản quyền (vd: https://geosketch-ai.babebay1000.workers.dev)"
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-200 outline-none focus:border-emerald-500"
              />
              <div className="flex gap-2">
                <input
                  type="text"
                  value={licenseInput}
                  onChange={(e) => setLicenseInput(e.target.value)}
                  placeholder="Nhập mã NTQ-XXXX-XXXX"
                  className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-xs text-white outline-none focus:border-emerald-500"
                />
                <button
                  onClick={handleActivate}
                  disabled={activating || !licenseInput.trim()}
                  className="flex items-center gap-1 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-40"
                >
                  {activating && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Kích hoạt</span>
                </button>
              </div>
              {licMsg && (
                <p className={`text-[11px] ${licMsg.ok ? 'text-emerald-300' : 'text-rose-300'}`}>{licMsg.text}</p>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs font-semibold text-indigo-300">
              <div className="flex items-center gap-2">
                <Monitor className="h-4 w-4" />
                <span>Chính sách bảo mật &amp; Điều khoản sử dụng</span>
              </div>
              <span className="rounded bg-sky-500/15 px-2 py-0.5 text-[10px] font-bold text-sky-300">
                © NTQ TECH
              </span>
            </div>
            <ul className="list-disc space-y-1 pl-4 text-[11px] leading-relaxed text-slate-400">
              <li>
                <strong className="text-slate-300">Xử lý AI:</strong> Khi dùng tính năng đọc đề/thuyết minh AI, nội dung đề toán hoặc ảnh chụp đề sẽ được gửi tới nhà cung cấp AI đã chọn (hoặc NTQ AI Proxy). Vui lòng không gửi ảnh chứa thông tin cá nhân nhạy cảm (CCCD, hồ sơ học sinh).
              </li>
              <li>
                <strong className="text-slate-300">Dữ liệu bản quyền:</strong> Kích hoạt key chỉ gửi mã khóa và mã định danh máy ẩn danh để xác thực số thiết bị hợp lệ theo Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15.
              </li>
              <li>
                <strong className="text-slate-300">Sở hữu trí tuệ:</strong> Phần mềm thuộc bản quyền NTQ TECH; API Key cá nhân được lưu cục bộ trên máy của bạn.
              </li>
            </ul>
          </div>
        </div>

        <div className="flex shrink-0 justify-end gap-2 border-t border-slate-800 bg-slate-900/95 px-6 py-3.5 rounded-b-2xl">
          <button
            onClick={onClose}
            className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800"
          >
            Hủy
          </button>
          <button
            onClick={() => {
              const cleaned: Partial<Record<AIProviderId, string>> = {};
              for (const [k, v] of Object.entries(keysMap)) {
                if (typeof v === 'string' && v.trim()) cleaned[k as AIProviderId] = v.trim();
              }
              onSave(providerVal, baseUrlVal.trim(), cleaned, modelVal.trim(), serverUrlVal.trim());
              onClose();
            }}
            className="rounded-lg bg-sky-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-sky-400"
          >
            Lưu cài đặt
          </button>
        </div>
      </div>
    </div>
  );
};
