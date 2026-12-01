import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, ExternalLink, Laptop, Monitor, ShieldCheck, X } from 'lucide-react';
import { CURRENT_APP_VERSION } from '../security/updaterClient';

interface DownloadAppModalProps {
  open: boolean;
  onClose: () => void;
}

interface ReleaseLinks {
  version: string;
  winUrl: string;
  macArmUrl: string;
  macIntelUrl: string;
  releasePageUrl: string;
}

const REPO = 'ntq-tech-95/geo-sketch-ai';

function buildDefaultLinks(ver: string): ReleaseLinks {
  const cleanVer = ver.replace(/^v/i, '');
  const base = `https://github.com/${REPO}/releases/download/v${cleanVer}`;
  return {
    version: cleanVer,
    winUrl: `${base}/GeoSketch-AI-Setup-${cleanVer}.exe`,
    macArmUrl: `${base}/GeoSketch-AI-${cleanVer}-arm64.dmg`,
    macIntelUrl: `${base}/GeoSketch-AI-${cleanVer}-x64.dmg`,
    releasePageUrl: `https://github.com/${REPO}/releases/latest`,
  };
}

export const DownloadAppModal: React.FC<DownloadAppModalProps> = ({ open, onClose }) => {
  const [links, setLinks] = useState<ReleaseLinks>(() => buildDefaultLinks(CURRENT_APP_VERSION));
  const [detectedOs, setDetectedOs] = useState<'win' | 'mac' | 'other'>('win');

  useEffect(() => {
    const ua = navigator.userAgent.toLowerCase();
    if (ua.includes('mac')) setDetectedOs('mac');
    else if (ua.includes('win')) setDetectedOs('win');
    else setDetectedOs('other');
  }, []);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json' },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled || !data || !Array.isArray(data.assets)) return;
        const tag = String(data.tag_name || CURRENT_APP_VERSION).replace(/^v/i, '');
        const findAsset = (re: RegExp) =>
          (data.assets as Array<{ name: string; browser_download_url: string }>).find((a) => re.test(a.name))
            ?.browser_download_url;
        const fallback = buildDefaultLinks(tag);
        setLinks({
          version: tag,
          winUrl: findAsset(/Setup-.*\.exe$/i) || fallback.winUrl,
          macArmUrl: findAsset(/arm64\.dmg$/i) || fallback.macArmUrl,
          macIntelUrl: findAsset(/x64\.dmg$/i) || fallback.macIntelUrl,
          releasePageUrl: data.html_url || fallback.releasePageUrl,
        });
      })
      .catch(() => {
        // Fallback to CURRENT_APP_VERSION links
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  if (!open) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-slate-950/80 p-4 backdrop-blur-sm"
      onMouseDown={onClose}
    >
      <div
        className="my-auto max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-700/80 bg-slate-900 p-5 shadow-2xl"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Download className="h-5 w-5 text-sky-400" />
            <div>
              <h2 className="text-base font-bold text-white">Tải ứng dụng GeoSketch AI — NTQ TECH</h2>
              <p className="text-[11px] text-slate-400">
                Phiên bản mới nhất: <span className="font-mono font-bold text-sky-300">v{links.version}</span> • Tự động cập nhật 1 chạm
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 space-y-2.5">
          {/* Windows */}
          <div
            className={`rounded-xl border p-3.5 transition ${
              detectedOs === 'win'
                ? 'border-sky-500/60 bg-sky-500/10'
                : 'border-slate-800 bg-slate-950/60'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <Monitor className="h-5 w-5 text-sky-400" />
                <div>
                  <div className="flex items-center gap-2 text-xs font-bold text-white">
                    <span>Windows 10 / 11 (64-bit)</span>
                    {detectedOs === 'win' && (
                      <span className="rounded-full bg-sky-500/20 px-2 py-0.5 text-[10px] font-bold text-sky-300">
                        Khuyên dùng cho máy bạn
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                    GeoSketch-AI-Setup-{links.version}.exe
                  </div>
                </div>
              </div>
              <a
                href={links.winUrl}
                className="flex items-center gap-1.5 rounded-lg bg-sky-500 px-3.5 py-2 text-xs font-bold text-slate-950 transition hover:bg-sky-400"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Tải bản Windows</span>
              </a>
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-slate-400">
              • Chạy trực tiếp file <code className="text-slate-300">.exe</code> để cài (không cần gỡ bản cũ). Nếu Windows hiện cảnh báo SmartScreen, chọn <strong className="text-slate-200">More info → Run anyway</strong>.
            </p>
          </div>

          {/* macOS Apple Silicon */}
          <div
            className={`rounded-xl border p-3.5 transition ${
              detectedOs === 'mac'
                ? 'border-emerald-500/60 bg-emerald-500/10'
                : 'border-slate-800 bg-slate-950/60'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <Laptop className="h-5 w-5 text-emerald-400" />
                <div>
                  <div className="flex items-center gap-2 text-xs font-bold text-white">
                    <span>macOS — Chip Apple (M1 / M2 / M3 / M4)</span>
                    {detectedOs === 'mac' && (
                      <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                        Phổ biến trên Mac mới
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                    GeoSketch-AI-{links.version}-arm64.dmg
                  </div>
                </div>
              </div>
              <a
                href={links.macArmUrl}
                className="flex items-center gap-1.5 rounded-lg border border-emerald-500/50 bg-emerald-500/20 px-3.5 py-2 text-xs font-bold text-emerald-200 transition hover:bg-emerald-500/30"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Tải Mac M1–M4</span>
              </a>
            </div>
          </div>

          {/* macOS Intel */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <Laptop className="h-5 w-5 text-slate-400" />
                <div>
                  <div className="text-xs font-bold text-slate-200">macOS — Chip Intel (MacBook đời 2020 trở về trước)</div>
                  <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                    GeoSketch-AI-{links.version}-x64.dmg
                  </div>
                </div>
              </div>
              <a
                href={links.macIntelUrl}
                className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-200 transition hover:bg-slate-700"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Tải Mac Intel</span>
              </a>
            </div>
          </div>

          <div className="flex items-start gap-2 rounded-xl border border-slate-800 bg-slate-950/50 px-3 py-2.5 text-[11px] text-slate-400">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <span>
              <strong className="text-slate-200">Lưu ý:</strong> Bỏ qua các file kỹ thuật <code className="text-slate-300">.blockmap</code>, <code className="text-slate-300">.yml</code> và <code className="text-slate-300">Source code</code> trên GitHub (chỉ dùng cho cơ chế tự động cập nhật).
            </span>
          </div>
        </div>

        <div className="mt-4 flex items-center justify-between text-xs">
          <a
            href={links.releasePageUrl}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-1 text-slate-400 hover:text-sky-300"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>Xem tất cả bản phát hành trên GitHub</span>
          </a>
          <button
            onClick={onClose}
            className="rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-1.5 font-semibold text-slate-200 hover:bg-slate-700"
          >
            Đóng
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
