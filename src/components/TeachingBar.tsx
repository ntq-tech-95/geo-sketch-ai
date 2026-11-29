import React from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Compass,
  FastForward,
  Hand,
  Layers,
  Pause,
  Pencil,
  Play,
  RefreshCw,
  RotateCcw,
  Ruler,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { VoiceOption, VoicePreference } from '../audio/voiceNarrator';
import { ConstructionStep } from '../engine2d/types';

interface TeachingBarProps {
  steps: ConstructionStep[];
  currentStepIndex: number; // -1 means nothing shown yet? Let's keep 0..steps.length-1, or steps.length-1 = all
  onChangeStep: (idx: number) => void;
  isPlaying: boolean;
  onTogglePlay: () => void;
  playSpeed: number;
  onChangeSpeed: (s: number) => void;
  highlightEnabled: boolean;
  onToggleHighlight: () => void;
  showHandGuide: boolean;
  onToggleHandGuide: () => void;
  voiceEnabled: boolean;
  voiceMissing?: boolean;
  onToggleVoice: () => void;
  voicePreference: VoicePreference;
  voiceOptions: VoiceOption[];
  onChangeVoicePreference: (v: VoicePreference) => void;
  onReplayStep: () => void;
}

export const TeachingBar: React.FC<TeachingBarProps> = ({
  steps,
  currentStepIndex,
  onChangeStep,
  isPlaying,
  onTogglePlay,
  playSpeed,
  onChangeSpeed,
  highlightEnabled,
  onToggleHighlight,
  showHandGuide,
  onToggleHandGuide,
  voiceEnabled,
  voiceMissing,
  onToggleVoice,
  voicePreference,
  voiceOptions,
  onChangeVoicePreference,
  onReplayStep,
}) => {
  if (steps.length === 0) {
    return (
      <div className="flex items-center justify-between border-t border-slate-800 bg-slate-900/95 px-4 py-2.5 text-xs text-slate-400">
        <span>Chế độ Dựng hình Từng Bước: Hãy nhập đề bài, tải ảnh/file hoặc vẽ hình ở trên để tạo các bước giảng dạy.</span>
        <span className="shrink-0 font-semibold text-slate-300">© 2026 NTQ TECH</span>
      </div>
    );
  }

  const clampedIdx = Math.max(0, Math.min(steps.length - 1, currentStepIndex));
  const activeStep = steps[clampedIdx];

  const toolBadge = (hint?: ConstructionStep['toolHint']) => {
    switch (hint) {
      case 'compass':
        return (
          <span className="inline-flex items-center gap-1 rounded-full bg-indigo-500/20 px-2 py-0.5 text-[11px] text-indigo-300">
            <Compass className="h-3 w-3" /> Compa
          </span>
        );
      case 'protractor':
        return (
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2 py-0.5 text-[11px] text-amber-300">
            <Ruler className="h-3 w-3" /> Ê-ke vuông góc
          </span>
        );
      case 'angle_protractor':
        return (
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2 py-0.5 text-[11px] text-amber-300">
            <Compass className="h-3 w-3" /> Thước đo độ
          </span>
        );
      case 'ai':
        return (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[11px] text-emerald-300">
            <Sparkles className="h-3 w-3" /> AI
          </span>
        );
      case 'pencil':
        return (
          <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/20 px-2 py-0.5 text-[11px] text-sky-300">
            <Pencil className="h-3 w-3" /> Chấm điểm
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/20 px-2 py-0.5 text-[11px] text-sky-300">
            <Ruler className="h-3 w-3" /> Thước thẳng
          </span>
        );
    }
  };

  return (
    <div className="flex flex-col gap-2 border-t border-slate-800 bg-slate-900/95 px-4 py-2.5 backdrop-blur">
      {/* Top row: Step explanation + controls */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex min-w-[260px] flex-1 items-start gap-3">
          <div className="flex h-8 shrink-0 items-center justify-center rounded-lg bg-amber-500/20 px-2.5 text-xs font-bold text-amber-300 ring-1 ring-amber-500/40">
            Bước {clampedIdx + 1}/{steps.length}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="truncate text-sm font-semibold text-white">{activeStep.title}</span>
              {toolBadge(activeStep.toolHint)}
            </div>
            <p className="mt-0.5 text-xs text-slate-300 line-clamp-2">{activeStep.explanation}</p>
          </div>
        </div>

        {/* Playback Controls */}
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            onClick={() => onChangeStep(0)}
            disabled={clampedIdx === 0}
            title="Về bước 1"
            className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700 disabled:opacity-35"
          >
            <RotateCcw className="h-4 w-4" />
          </button>
          <button
            onClick={() => onChangeStep(Math.max(0, clampedIdx - 1))}
            disabled={clampedIdx === 0}
            title="Bước trước (←)"
            className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-200 hover:bg-slate-700 disabled:opacity-35"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            onClick={onTogglePlay}
            className="flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-amber-500 to-orange-500 px-3 py-1.5 text-xs font-bold text-slate-950 shadow hover:brightness-110"
          >
            {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            <span>{isPlaying ? 'Tạm dừng' : 'Tự động dựng'}</span>
          </button>
          <button
            onClick={() => onChangeStep(Math.min(steps.length - 1, clampedIdx + 1))}
            disabled={clampedIdx >= steps.length - 1}
            title="Bước tiếp theo (→)"
            className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-200 hover:bg-slate-700 disabled:opacity-35"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <button
            onClick={() => onChangeStep(steps.length - 1)}
            disabled={clampedIdx >= steps.length - 1}
            title="Hiện toàn bộ hình"
            className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-700 disabled:opacity-35"
          >
            <FastForward className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Tất cả</span>
          </button>

          <select
            value={playSpeed}
            onChange={(e) => onChangeSpeed(Number(e.target.value))}
            title="Tốc độ giảng dạy"
            className="rounded-lg border border-slate-700 bg-slate-800 px-2 py-1.5 text-xs text-slate-200 outline-none"
          >
            <option value={2600}>0.7x Chậm</option>
            <option value={1700}>1.0x Chuẩn</option>
            <option value={1000}>1.5x Nhanh</option>
          </select>

          <button
            onClick={onReplayStep}
            title="Vẽ lại bước này bằng tay & thước"
            className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
          >
            <RefreshCw className="h-3.5 w-3.5 text-sky-400" />
            <span className="hidden lg:inline">Vẽ lại bước</span>
          </button>

          <button
            onClick={onToggleHandGuide}
            title="Bật/tắt hình ảnh tay cầm thước, compa, ê-ke hướng dẫn học sinh"
            className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs transition ${
              showHandGuide
                ? 'border border-sky-500/40 bg-sky-500/15 text-sky-300'
                : 'border border-slate-700 bg-slate-800 text-slate-400'
            }`}
          >
            <Hand className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Tay cầm thước</span>
          </button>

          <button
            onClick={onToggleVoice}
            title="Bật/tắt giọng đọc thuyết minh tiếng Việt theo từng bước"
            className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs transition ${
              voiceEnabled
                ? voiceMissing
                  ? 'border border-amber-500/40 bg-amber-500/15 text-amber-300'
                  : 'border border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                : 'border border-slate-700 bg-slate-800 text-slate-400'
            }`}
          >
            {voiceEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
            <span className="hidden xl:inline">{voiceMissing ? 'Thiếu giọng VI' : 'Đọc bước'}</span>
          </button>

          {voiceEnabled && (
            <select
              value={voicePreference}
              onChange={(e) => onChangeVoicePreference(e.target.value as VoicePreference)}
              title="Chọn giọng đọc người Việt"
              className="max-w-[175px] rounded-lg border border-slate-700 bg-slate-800 px-2 py-1.5 text-xs text-slate-200 outline-none"
            >
              {voiceOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          )}

          <button
            onClick={onToggleHighlight}
            title="Làm nổi bật nét vừa dựng ở bước hiện tại"
            className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs transition ${
              highlightEnabled
                ? 'border border-amber-500/40 bg-amber-500/15 text-amber-300'
                : 'border border-slate-700 bg-slate-800 text-slate-400'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Nhấn mạnh</span>
          </button>
        </div>
      </div>

      {voiceEnabled && voiceMissing && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-[11px] text-amber-200">
          Máy hiện chưa cài gói giọng Tiếng Việt (<code>vi-VN</code>). Để nghe giọng đọc người Việt ngay: (1) Mở phần mềm bằng <strong>Microsoft Edge</strong> (có sẵn giọng nữ Hoài My / nam Nam Minh), hoặc (2) Nhập <strong>Gemini API Key</strong> để dùng giọng <strong>Cô giáo / Thầy giáo Việt AI</strong>, hoặc (3) Cài Speech Tiếng Việt trong Windows Settings.
        </div>
      )}

      {/* Step pills timeline */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto pb-0.5">
          {steps.map((s, idx) => {
            const isCurrent = idx === clampedIdx;
            const isPast = idx < clampedIdx;
            return (
              <button
                key={s.id}
                onClick={() => onChangeStep(idx)}
                className={`shrink-0 rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
                  isCurrent
                    ? 'bg-amber-500 text-slate-950 font-bold shadow'
                    : isPast
                      ? 'bg-sky-500/15 text-sky-300 hover:bg-sky-500/25'
                      : 'bg-slate-800/80 text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                }`}
              >
                {idx + 1}. {s.title.length > 26 ? `${s.title.slice(0, 26)}…` : s.title}
              </button>
            );
          })}
        </div>
        <span className="hidden shrink-0 text-[11px] font-semibold text-slate-400 md:inline">
          © NTQ TECH
        </span>
      </div>
    </div>
  );
};
