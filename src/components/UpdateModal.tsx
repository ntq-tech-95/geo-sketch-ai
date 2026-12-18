import React, { useState } from 'react';
import { ArrowUpCircle, CheckCircle2, Download, Loader2, RefreshCw, Sparkles, X } from 'lucide-react';
import { CURRENT_APP_VERSION, UpdateCheckResult } from '../security/updaterClient';

function formatReleaseNotes(raw?: string): string {
  if (!raw) return '';
  return raw
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\s*\/?(p|div|h[1-6]|tr|li|blockquote)\b[^>]*>/gi, '\n')
    .replace(/<\s*\/?(td|th)\b[^>]*>/gi, '  ')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

interface UpdateModalProps {
  open: boolean;
  onClose: () => void;
  status: UpdateCheckResult | null;
  checking: boolean;
  feedUrl: string;
  onChangeFeedUrl: (url: string) => void;
  onCheckNow: (feedUrl: string) => void;
  onDownloadDesktop: () => void;
  onInstallDesktop: () => void;
  onReloadWeb: () => void;
}

export const UpdateModal: React.FC<UpdateModalProps> = ({
  open,
  onClose,
  status,
  checking,
  feedUrl,
  onChangeFeedUrl,
  onCheckNow,
  onDownloadDesktop,
  onInstallDesktop,
  onReloadWeb,
}) => {
  const [localFeed, setLocalFeed] = useState(feedUrl);

  if (!open) return null;

  const isElectron = Boolean(window.geoSketchDesktop?.isElectron);
  const cleanNotes = formatReleaseNotes(status?.releaseNotes);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
      <div className="flex max-h-[88vh] w-full max-w-md flex-col rounded-2xl border border-slate-700/80 bg-slate-900 p-6 shadow-2xl">
        <div className="flex shrink-0 items-center justify-between">
          <div className="flex items-center gap-2">
            <ArrowUpCircle className="h-5 w-5 text-sky-400" />
            <h2 className="text-base font-bold text-white">Cập nhật Phần mềm — NTQ TECH</h2>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 min-h-0 flex-1 space-y-3.5 overflow-y-auto pr-1">
          <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/70 px-3.5 py-2.5 text-xs">
            <span className="text-slate-400">Phiên bản đang cài đặt:</span>
            <span className="font-mono font-bold text-sky-300">v{CURRENT_APP_VERSION}</span>
          </div>

          {checking ? (
            <div className="flex items-center gap-2.5 rounded-xl border border-sky-500/30 bg-sky-500/10 p-3.5 text-xs text-sky-200">
              <Loader2 className="h-4 w-4 animate-spin text-sky-400" />
              <span>Đang kiểm tra phiên bản mới từ máy chủ NTQ TECH...</span>
            </div>
          ) : status ? (
            <div
              className={`rounded-xl border p-3.5 text-xs ${
                status.state === 'available' || status.state === 'downloaded'
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                  : status.state === 'error'
                    ? 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                    : 'border-slate-800 bg-slate-950/70 text-slate-200'
              }`}
            >
              <div className="flex items-center gap-2 font-bold">
                {status.state === 'up-to-date' ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                ) : status.state === 'available' || status.state === 'downloaded' ? (
                  <Sparkles className="h-4 w-4 text-amber-400" />
                ) : null}
                <span>{status.message}</span>
              </div>

              {cleanNotes && (
                <p className="mt-2 max-h-40 overflow-y-auto whitespace-pre-wrap rounded-lg bg-slate-950/50 p-2 text-[11px] leading-relaxed text-slate-300">
                  {cleanNotes}
                </p>
              )}

              {status.state === 'downloading' && (
                <div className="mt-2.5">
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full bg-emerald-500 transition-all"
                      style={{ width: `${status.percent ?? 0}%` }}
                    />
                  </div>
                </div>
              )}
            </div>
          ) : null}

          {isElectron && (
            <div>
              <label className="block text-[11px] font-semibold text-slate-400">
                URL nguồn cập nhật Desktop (tùy chọn, mặc định dùng server cấu hình)
              </label>
              <input
                type="text"
                value={localFeed}
                onChange={(e) => {
                  setLocalFeed(e.target.value);
                  onChangeFeedUrl(e.target.value);
                }}
                placeholder="https://releases.ntqtech.vn/geosketch/"
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-200 outline-none focus:border-sky-500"
              />
            </div>
          )}
        </div>

        <div className="mt-5 flex shrink-0 flex-wrap justify-end gap-2 border-t border-slate-800/80 pt-3">
          <button
            onClick={() => onCheckNow(localFeed)}
            disabled={checking}
            className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-40"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`} />
            <span>Kiểm tra lại</span>
          </button>

          {status?.state === 'available' && !isElectron && (
            <button
              onClick={onReloadWeb}
              className="flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Cập nhật Web ngay</span>
            </button>
          )}

          {status?.state === 'available' && isElectron && (
            status.downloadUrl ? (
              <a
                href={status.downloadUrl}
                target="_blank"
                rel="noreferrer"
                onClick={(e) => {
                  if (window.geoSketchDesktop?.openExternal && status.downloadUrl) {
                    e.preventDefault();
                    void window.geoSketchDesktop.openExternal(status.downloadUrl);
                  }
                }}
                className="flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Tải bản mới</span>
              </a>
            ) : (
              <button
                onClick={onDownloadDesktop}
                className="flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Tải &amp; Cài đặt tự động</span>
              </button>
            )
          )}

          {status?.state === 'downloaded' && isElectron && (
            <button
              onClick={onInstallDesktop}
              className="flex items-center gap-1.5 rounded-lg bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Cài đặt &amp; Khởi động lại</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
