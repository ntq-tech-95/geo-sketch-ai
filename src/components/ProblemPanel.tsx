import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Award,
  BookOpen,
  CheckCircle2,
  Cpu,
  Eye,
  EyeOff,
  FileText,
  GraduationCap,
  Image as ImageIcon,
  Lightbulb,
  Loader2,
  MessageSquarePlus,
  Send,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
  XCircle,
} from 'lucide-react';
import { dist } from '../engine2d/math';
import { GeoObject2D, Scene2DEvaluation } from '../engine2d/types';
import { GeoObject3D } from '../engine3d/types';
import { ImportedFileResult, importProblemFile } from '../parser/fileImporter';
import { AIProviderId } from '../parser/aiProvider';
import { checkPracticeConstruction, PracticeGradeResult } from '../parser/practiceChecker';
import { generateOfflineProofHints, generateProofWithGemini } from '../parser/proofHints';
import { SAMPLE_PROBLEMS, SampleProblem } from '../parser/samples';
import { VerifiedGeometryTemplate } from '../parser/templateLibrary';
import { ConstructionPlan, PlanCommand } from '../parser/types';
import { MathRichText } from './MathRichText';
import { StepEditorPanel } from './StepEditorPanel';

interface ProblemPanelProps {
  dimension: '2d' | '3d';
  problemText: string;
  onChangeProblemText: (t: string) => void;
  attachment: ImportedFileResult | null;
  onChangeAttachment: (att: ImportedFileResult | null) => void;
  onRunOffline: (overrideText?: string) => void;
  onRunOcrOffline: () => void;
  onScanImageWithAI: () => void;
  onPolishWithAI: () => void;
  planCommands: PlanCommand[];
  onApplyPlan: (plan: ConstructionPlan) => void;
  onTranslateToDslAI: () => Promise<{ dslText: string } | null>;
  onQuickEditFigure: (instruction: string) => Promise<string | null>;
  drawEngineMode: 'auto' | 'ai_first';
  onChangeDrawEngineMode: (mode: 'auto' | 'ai_first') => void;
  hasAnyAI: boolean;
  isLoadingAI: boolean;
  onReportError?: (msg: string | null) => void;
  ocrProgress: number | null;
  aiError: string | null;
  warnings: string[];
  onLoadSample: (sample: SampleProblem) => void;
  onStartPractice: (sample: SampleProblem) => void;
  activeSample: SampleProblem | null;
  practiceMode: boolean;
  onExitPractice: () => void;
  onLoadProjectText: (jsonText: string) => void;
  objects2d: GeoObject2D[];
  eval2d: Scene2DEvaluation;
  objects3d: GeoObject3D[];
  onToggleVisibility2d: (id: string) => void;
  onDeleteObject2d: (id: string) => void;
  onToggleVisibility3d: (id: string) => void;
  aiProvider: AIProviderId;
  aiBaseUrl: string;
  apiKey: string;
  geminiModel: string;
  proxyUrl: string;
  licenseToken?: string;
  onOpenSettings: () => void;
  verifiedTemplates: VerifiedGeometryTemplate[];
  onSaveVerifiedTemplate: () => Promise<string>;
  onLoadVerifiedTemplate: (tpl: VerifiedGeometryTemplate) => void;
  onDeleteLocalTemplate: (id: string) => void;
}

const GRADES: Array<'all' | 6 | 7 | 8 | 9 | 10 | 11 | 12> = ['all', 6, 7, 8, 9, 10, 11, 12];

export const ProblemPanel: React.FC<ProblemPanelProps> = ({
  dimension,
  problemText,
  onChangeProblemText,
  attachment,
  onChangeAttachment,
  onRunOffline,
  onRunOcrOffline,
  onScanImageWithAI,
  onPolishWithAI,
  planCommands,
  onApplyPlan,
  onTranslateToDslAI,
  onQuickEditFigure,
  drawEngineMode,
  onChangeDrawEngineMode,
  hasAnyAI,
  isLoadingAI,
  onReportError,
  ocrProgress,
  aiError,
  warnings,
  onLoadSample,
  onStartPractice,
  activeSample,
  practiceMode,
  onExitPractice,
  onLoadProjectText,
  objects2d,
  eval2d,
  objects3d,
  onToggleVisibility2d,
  onDeleteObject2d,
  onToggleVisibility3d,
  aiProvider,
  aiBaseUrl,
  apiKey,
  geminiModel,
  proxyUrl,
  licenseToken,
  onOpenSettings,
  verifiedTemplates,
  onSaveVerifiedTemplate,
  onLoadVerifiedTemplate,
  onDeleteLocalTemplate,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [activeTab, setActiveTab] = useState<'problem' | 'objects' | 'proof'>('problem');
  const [gradeFilter, setGradeFilter] = useState<'all' | 6 | 7 | 8 | 9 | 10 | 11 | 12>('all');
  const [isDragging, setIsDragging] = useState(false);
  const [isImportingFile, setIsImportingFile] = useState(false);
  const [fileStatus, setFileStatus] = useState<string | null>(null);
  const [aiProof, setAiProof] = useState<string | null>(null);
  const [isLoadingProof, setIsLoadingProof] = useState(false);
  const [proofError, setProofError] = useState<string | null>(null);
  const [gradeResult, setGradeResult] = useState<PracticeGradeResult | null>(null);
  const [quickEditInput, setQuickEditInput] = useState('');
  const [quickEditStatus, setQuickEditStatus] = useState<string | null>(null);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [showSavedTemplates, setShowSavedTemplates] = useState(false);

  const handleSaveTemplateClick = async () => {
    setSavingTemplate(true);
    try {
      const msg = await onSaveVerifiedTemplate();
      setQuickEditStatus(msg);
    } finally {
      setSavingTemplate(false);
    }
  };

  const handleSubmitQuickEdit = async (overrideCmd?: string) => {
    const cmdText = (overrideCmd ?? quickEditInput).trim();
    if (!cmdText || isLoadingAI) return;
    setQuickEditStatus(null);
    const summary = await onQuickEditFigure(cmdText);
    if (summary) {
      setQuickEditStatus(summary);
      if (!overrideCmd) setQuickEditInput('');
    }
  };

  const offlineHints = useMemo(() => generateOfflineProofHints(problemText, dimension), [problemText, dimension]);
  const filteredSamples = useMemo(
    () => (gradeFilter === 'all' ? SAMPLE_PROBLEMS : SAMPLE_PROBLEMS.filter((s) => s.grade === gradeFilter)),
    [gradeFilter]
  );

  const handleGenerateProofAI = async () => {
    if (aiProvider !== 'ollama' && aiProvider !== 'custom' && !apiKey.trim() && !(proxyUrl.trim() && licenseToken)) {
      onOpenSettings();
      return;
    }
    setIsLoadingProof(true);
    setProofError(null);
    try {
      const res = await generateProofWithGemini(apiKey, geminiModel, problemText, proxyUrl, licenseToken, aiProvider, aiBaseUrl);
      setAiProof(res);
    } catch (err) {
      setProofError(err instanceof Error ? err.message : 'Lỗi khi tạo gợi ý chứng minh AI.');
    } finally {
      setIsLoadingProof(false);
    }
  };

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const file = files[0];
    setIsImportingFile(true);
    setFileStatus(null);
    onReportError?.(null);
    try {
      const res = await importProblemFile(file);
      if (res.kind === 'project' && res.textContent) {
        onLoadProjectText(res.textContent);
        setFileStatus(`Đã mở dự án: ${res.fileName}`);
        return;
      }
      if (res.kind === 'text' && res.textContent) {
        onChangeProblemText(res.textContent);
        onChangeAttachment(null);
        setFileStatus(`Đã đọc file "${res.fileName}" (${res.textContent.length} ký tự) vào ô đề bài. Hãy kiểm tra/sửa rồi bấm "Vẽ hình".`);
      } else {
        onChangeAttachment(res);
        if (res.textContent) {
          onChangeProblemText(res.textContent);
        }
        setFileStatus(`Đã tải "${res.fileName}". Bước 1: Bấm "Quét chữ từ ảnh (OCR)" để trích xuất đề.`);
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Không đọc được file.';
      if (onReportError) onReportError(errMsg);
      else alert(errMsg);
    } finally {
      setIsImportingFile(false);
    }
  };

  const handlePaste = async (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of Array.from(items)) {
      if (item.type.startsWith('image/')) {
        e.preventDefault();
        const file = item.getAsFile();
        if (file) {
          const res = await importProblemFile(file);
          onChangeAttachment(res);
        }
        break;
      }
    }
  };

  return (
    <aside className="flex h-full w-80 shrink-0 flex-col border-r border-slate-800 bg-slate-900/90 lg:w-96">
      {/* Tabs */}
      <div className="flex gap-1 border-b border-slate-800 p-1.5">
        <button
          onClick={() => setActiveTab('problem')}
          className={`flex flex-1 items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-semibold transition ${
            activeTab === 'problem' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Wand2 className="h-3.5 w-3.5 text-sky-400" />
          Đề & Mẫu 6–12
        </button>
        <button
          onClick={() => setActiveTab('objects')}
          className={`flex flex-1 items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-semibold transition ${
            activeTab === 'objects' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <BookOpen className="h-3.5 w-3.5 text-emerald-400" />
          Số đo ({dimension === '2d' ? objects2d.length : objects3d.length})
        </button>
        <button
          onClick={() => setActiveTab('proof')}
          className={`flex flex-1 items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-semibold transition ${
            activeTab === 'proof' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Lightbulb className="h-3.5 w-3.5 text-amber-400" />
          Gợi ý CM
        </button>
      </div>

      {activeTab === 'problem' ? (
        <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-3">
          {/* Student Practice Banner */}
          {practiceMode && activeSample && (
            <div className="rounded-xl border border-amber-500/50 bg-amber-500/10 p-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-amber-300">
                  <GraduationCap className="h-4 w-4" />
                  <span>Chế độ Học sinh Tự vẽ</span>
                </div>
                <button
                  onClick={() => {
                    setGradeResult(null);
                    onExitPractice();
                  }}
                  className="text-[11px] text-slate-300 underline hover:text-white"
                >
                  Xem đáp án mẫu
                </button>
              </div>
              <p className="mt-1 text-[11px] text-slate-200">
                Hãy dùng các công cụ 2D phía trên để tự dựng hình cho bài: <strong>{activeSample.title}</strong>, rồi bấm Chấm bài!
              </p>
              <button
                onClick={() => setGradeResult(checkPracticeConstruction(activeSample.checks, objects2d, eval2d))}
                className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400"
              >
                <Award className="h-4 w-4" />
                <span>Chấm bài tự động</span>
              </button>

              {gradeResult && (
                <div className="mt-2.5 space-y-1.5 rounded-lg border border-slate-700/80 bg-slate-950/85 p-2.5">
                  <div className="flex items-center justify-between text-xs font-bold">
                    <span className="text-slate-200">Kết quả chấm:</span>
                    <span className={gradeResult.score >= 8 ? 'text-emerald-400' : 'text-amber-300'}>
                      {gradeResult.score}/{gradeResult.maxScore} điểm
                    </span>
                  </div>
                  {gradeResult.items.map((it, idx) => (
                    <div key={idx} className="flex items-center gap-1.5 text-[11px]">
                      {it.passed ? (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                      ) : (
                        <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                      )}
                      <span className={it.passed ? 'text-emerald-200' : 'text-slate-400'}>{it.label}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Upload / Paste image or file dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              void handleFiles(e.dataTransfer.files);
            }}
            onClick={() => fileInputRef.current?.click()}
            className={`cursor-pointer rounded-xl border border-dashed p-3 text-center transition ${
              isDragging
                ? 'border-sky-400 bg-sky-500/10'
                : 'border-slate-700 bg-slate-950/60 hover:border-slate-500 hover:bg-slate-950'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,.txt,.md,.docx,.pdf,.json,.geosketch"
              className="hidden"
              onChange={(e) => {
                void handleFiles(e.target.files);
                e.target.value = '';
              }}
            />
            <div className="flex items-center justify-center gap-2 text-xs font-medium text-slate-300">
              {isImportingFile ? (
                <Loader2 className="h-4 w-4 animate-spin text-sky-400" />
              ) : (
                <Upload className="h-4 w-4 text-sky-400" />
              )}
              <span>{isImportingFile ? 'Đang đọc nội dung file...' : 'Tải ảnh đề, PDF, Word (.docx), .txt'}</span>
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              Hoặc kéo thả file vào đây • Dán ảnh chụp màn hình bằng <kbd className="rounded bg-slate-800 px-1">Ctrl+V</kbd>
            </p>
          </div>

          {fileStatus && (
            <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] text-emerald-200">
              {fileStatus}
            </div>
          )}

          {/* Attachment preview */}
          {attachment && (
            <div className="relative rounded-xl border border-indigo-500/40 bg-indigo-500/10 p-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2 text-xs font-medium text-indigo-200">
                  {attachment.kind === 'image' ? (
                    <ImageIcon className="h-4 w-4 shrink-0 text-indigo-400" />
                  ) : (
                    <FileText className="h-4 w-4 shrink-0 text-indigo-400" />
                  )}
                  <span className="truncate">{attachment.fileName}</span>
                </div>
                <button
                  onClick={() => onChangeAttachment(null)}
                  className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-rose-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
              {attachment.previewUrl && (
                <img
                  src={attachment.previewUrl}
                  alt="Ảnh đề toán"
                  className="mt-2 max-h-40 w-full rounded-lg border border-slate-700/80 bg-slate-950 object-contain"
                />
              )}
              {attachment.kind === 'image' && (
                <div className="mt-2 grid grid-cols-2 gap-1.5">
                  <button
                    onClick={() => {
                      setGradeResult(null);
                      onRunOcrOffline();
                    }}
                    disabled={isLoadingAI || ocrProgress !== null}
                    className="flex items-center justify-center gap-1 rounded-lg border border-sky-500/50 bg-sky-500/15 px-2 py-1.5 text-[11px] font-bold text-sky-200 transition hover:bg-sky-500/25 disabled:opacity-45"
                  >
                    {ocrProgress !== null && !isLoadingAI ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>OCR ({ocrProgress}%)</span>
                      </>
                    ) : (
                      <>
                        <Cpu className="h-3.5 w-3.5" />
                        <span>1. Quét OCR (Offline)</span>
                      </>
                    )}
                  </button>
                  <button
                    onClick={() => {
                      setGradeResult(null);
                      onScanImageWithAI();
                    }}
                    disabled={isLoadingAI || ocrProgress !== null}
                    title="Quét ảnh bằng OCR kết hợp AI tự động sửa chuẩn câu chữ đề toán vào ô bên dưới (chưa vẽ vội)"
                    className="flex items-center justify-center gap-1 rounded-lg bg-emerald-500 px-2 py-1.5 text-[11px] font-bold text-slate-950 shadow-sm transition hover:bg-emerald-400 disabled:opacity-45"
                  >
                    {isLoadingAI ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>{ocrProgress !== null ? `OCR ${ocrProgress}%` : 'AI sửa đề...'}</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-3.5 w-3.5" />
                        <span>Quét ảnh + AI sửa đề</span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Problem text input */}
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-300">
              Nhập hoặc chỉnh sửa đề bài toán:
            </label>
            <textarea
              value={problemText}
              onChange={(e) => onChangeProblemText(e.target.value)}
              onPaste={handlePaste}
              rows={4}
              placeholder="Ví dụ: Cho tam giác ABC nhọn nội tiếp đường tròn (O). Kẻ các đường cao AD, BE, CF cắt nhau tại H..."
              className="w-full resize-none rounded-xl border border-slate-700/80 bg-slate-950 p-2.5 text-xs leading-relaxed text-slate-100 placeholder-slate-500 outline-none focus:border-sky-500"
            />
            {/\\\(|\\\[|\$[^$\n]+\$|\\frac|\\angle|\\sin|\\cos/.test(problemText) && (
              <div className="mt-1.5 rounded-lg border border-slate-800 bg-slate-950/80 px-2.5 py-2 text-[11px] leading-relaxed text-slate-200">
                <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-sky-400">
                  Hiển thị công thức Toán chuẩn:
                </div>
                <div className="whitespace-pre-wrap">
                  <MathRichText text={problemText} />
                </div>
              </div>
            )}
          </div>

          {/* Draw strategy toggle + Explicit 3-step workflow */}
          <div className="flex items-center justify-between gap-1 rounded-lg border border-slate-800 bg-slate-950/75 p-1 text-[10px]">
            <button
              type="button"
              onClick={() => onChangeDrawEngineMode('auto')}
              className={`flex-1 rounded-md px-2 py-1 font-semibold transition ${
                drawEngineMode === 'auto'
                  ? 'bg-sky-500/20 text-sky-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Tự động (Nhanh + Kiểm chứng)
            </button>
            <button
              type="button"
              onClick={() => {
                if (!hasAnyAI) onOpenSettings();
                else onChangeDrawEngineMode('ai_first');
              }}
              className={`flex-1 rounded-md px-2 py-1 font-semibold transition ${
                drawEngineMode === 'ai_first' && hasAnyAI
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title={hasAnyAI ? 'Mọi đề bấm Vẽ hình đều đi qua AI DSL + Kiểm chứng toán học' : 'Cần cấu hình Groq / Gemini Key trong Cài đặt'}
            >
              Ưu tiên AI ({hasAnyAI ? aiProvider.toUpperCase() : 'Cài Key'})
            </button>
          </div>

          {/* Explicit 3-step workflow: Scan OCR -> Review/Edit or AI Fix -> Click Draw */}
          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={() => {
                setGradeResult(null);
                onPolishWithAI();
              }}
              disabled={isLoadingAI || ocrProgress !== null || (!problemText.trim() && !attachment)}
              title="Dùng AI miễn phí sửa chính tả OCR trong ô đề bài rồi bạn kiểm tra lại trước khi bấm Vẽ hình"
              className="flex items-center justify-center gap-1.5 rounded-xl border border-emerald-500/50 bg-emerald-500/15 px-3 py-2 text-xs font-bold text-emerald-300 transition hover:bg-emerald-500/25 disabled:opacity-40"
            >
              {isLoadingAI ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              <span>{isLoadingAI ? 'AI đang sửa chữ...' : '2. Sửa đề bằng AI'}</span>
            </button>
            <button
              onClick={() => {
                setGradeResult(null);
                onRunOffline();
              }}
              disabled={!problemText.trim() || isLoadingAI || ocrProgress !== null}
              className="flex items-center justify-center gap-1.5 rounded-xl bg-sky-500 px-3 py-2 text-xs font-bold text-slate-950 shadow-lg shadow-sky-500/20 transition hover:bg-sky-400 disabled:opacity-40"
            >
              <Cpu className="h-4 w-4" />
              <span>3. Vẽ hình</span>
            </button>
          </div>
          <p className="text-[10px] leading-snug text-slate-400">
            Quy trình 3 bước: <strong className="text-emerald-300">① Quét chữ / Tải file</strong> → <strong className="text-slate-200">② Tự sửa tay hoặc Sửa bằng AI</strong> → <strong className="text-sky-300">③ Bấm &quot;Vẽ hình&quot;</strong>.
          </p>

          {/* Interactive Chat-to-Edit right on the current figure */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/85 p-2">
            <div className="mb-1.5 flex items-center justify-between gap-1">
              <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-sky-300">
                <MessageSquarePlus className="h-3 w-3" />
                Chat sửa nhanh trên hình
              </span>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => void handleSaveTemplateClick()}
                  disabled={savingTemplate || planCommands.length === 0 || problemText.trim().length < 8}
                  title="Lưu hình vẽ chuẩn này vào Kho Tư Liệu (tự động giúp app vẽ đúng hơn cho các bài sau)"
                  className="rounded border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-40"
                >
                  {savingTemplate ? 'Đang lưu...' : '✓ Lưu mẫu chuẩn'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleSubmitQuickEdit('xóa bước cuối')}
                  disabled={isLoadingAI || planCommands.length === 0}
                  className="rounded bg-slate-800 px-1.5 py-0.5 text-[9px] font-semibold text-slate-300 hover:bg-slate-700 disabled:opacity-40"
                >
                  Xóa bước cuối
                </button>
              </div>
            </div>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={quickEditInput}
                onChange={(e) => setQuickEditInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleSubmitQuickEdit();
                  }
                }}
                placeholder='VD: "nối AC, OM", "đổi góc vuông sang B", "xóa điểm G"...'
                className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-[11px] text-slate-100 placeholder-slate-500 outline-none focus:border-sky-500"
              />
              <button
                type="button"
                onClick={() => void handleSubmitQuickEdit()}
                disabled={!quickEditInput.trim() || isLoadingAI}
                title="Áp dụng lệnh sửa ngay lên hình hiện tại"
                className="flex shrink-0 items-center justify-center rounded-lg bg-emerald-500 px-2.5 text-slate-950 transition hover:bg-emerald-400 disabled:opacity-40"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            </div>
            {quickEditStatus && (
              <div className="mt-1.5 text-[10px] font-medium text-emerald-300">✓ {quickEditStatus}</div>
            )}
          </div>

          {aiError && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-2.5 text-xs text-rose-300">
              {aiError}
            </div>
          )}

          {warnings.length > 0 && (
            <div className="space-y-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-2.5 text-[11px] text-amber-200">
              {warnings.map((w, i) => (
                <div key={i} className="flex items-start gap-1.5">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                  <span>{w}</span>
                </div>
              ))}
              {problemText.trim() && (
                <button
                  type="button"
                  disabled={isLoadingAI}
                  onClick={() => void onTranslateToDslAI()}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-indigo-500 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-indigo-400 disabled:opacity-45"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>{isLoadingAI ? 'AI đang giải & tự kiểm chứng...' : `Dùng AI viết Script & Tự kiểm tra (${aiProvider.toUpperCase()})`}</span>
                </button>
              )}
            </div>
          )}

          <StepEditorPanel
            dimension={dimension}
            problemText={problemText}
            planCommands={planCommands}
            onApplyPlan={onApplyPlan}
            onTranslateWithAI={onTranslateToDslAI}
            isLoadingAI={isLoadingAI}
          />

          {/* Verified Self-Improving Template Library */}
          {verifiedTemplates.length > 0 && (
            <div className="rounded-xl border border-emerald-500/25 bg-emerald-950/15 p-2.5">
              <button
                type="button"
                onClick={() => setShowSavedTemplates((v) => !v)}
                className="flex w-full items-center justify-between text-left text-[11px] font-bold uppercase tracking-wider text-emerald-300"
              >
                <span>Kho tư liệu chuẩn đã lưu ({verifiedTemplates.length})</span>
                <span className="text-[10px] font-normal text-emerald-400">
                  {showSavedTemplates ? 'Thu gọn ▲' : 'Mở rộng ▼'}
                </span>
              </button>
              {showSavedTemplates && (
                <div className="mt-2 max-h-48 space-y-1.5 overflow-y-auto pr-0.5">
                  {verifiedTemplates.map((tpl) => (
                    <div
                      key={tpl.id}
                      className="flex items-start justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/80 p-2 hover:border-emerald-500/40"
                    >
                      <button
                        type="button"
                        onClick={() => onLoadVerifiedTemplate(tpl)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="truncate text-[11px] font-semibold text-slate-100">{tpl.title}</div>
                        <div className="mt-0.5 flex items-center gap-1.5 text-[9px] text-slate-400">
                          <span className="rounded bg-slate-800 px-1 py-0.2 font-mono text-sky-300">
                            {tpl.dimension.toUpperCase()}
                          </span>
                          <span
                            className={`rounded px-1 py-0.2 font-semibold ${
                              tpl.scope === 'cloud'
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : 'bg-slate-800 text-slate-300'
                            }`}
                          >
                            {tpl.scope === 'cloud' ? 'Cloud chung' : 'Máy cá nhân'}
                          </span>
                          {tpl.author && <span className="truncate">• {tpl.author}</span>}
                        </div>
                      </button>
                      {tpl.scope !== 'cloud' && (
                        <button
                          type="button"
                          onClick={() => onDeleteLocalTemplate(tpl.id)}
                          title="Xóa khỏi máy cá nhân"
                          className="shrink-0 rounded p-1 text-slate-500 hover:bg-rose-500/15 hover:text-rose-300"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Curriculum Sample Library 6-12 */}
          <div className="mt-1">
            <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Kho bài mẫu Toán 6–12 ({filteredSamples.length})
            </div>

            <div className="mb-2 flex flex-wrap gap-1">
              {GRADES.map((g) => (
                <button
                  key={g}
                  onClick={() => setGradeFilter(g)}
                  className={`rounded-md px-2 py-0.5 text-[11px] font-semibold transition ${
                    gradeFilter === g
                      ? 'bg-sky-500 text-slate-950'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  {g === 'all' ? 'Tất cả' : `Lớp ${g}`}
                </button>
              ))}
            </div>

            <div className="space-y-1.5">
              {filteredSamples.map((s) => (
                <div
                  key={s.id}
                  className="rounded-xl border border-slate-800 bg-slate-950/70 p-2.5 transition hover:border-sky-500/40"
                >
                  <div className="flex items-center justify-between gap-2">
                    <button
                      onClick={() => {
                        setGradeResult(null);
                        onLoadSample(s);
                      }}
                      className="flex-1 text-left text-xs font-semibold text-slate-200 hover:text-sky-300"
                    >
                      {s.title}
                    </button>
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                        s.dimension === '3d'
                          ? 'bg-indigo-500/20 text-indigo-300'
                          : 'bg-sky-500/20 text-sky-300'
                      }`}
                    >
                      {s.dimension.toUpperCase()}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <span className="text-[10px] text-slate-400">{s.level}</span>
                    <div className="flex gap-1.5">
                      <button
                        onClick={() => {
                          setGradeResult(null);
                          onLoadSample(s);
                        }}
                        className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-sky-300 hover:bg-slate-700"
                      >
                        Dựng mẫu
                      </button>
                      {s.dimension === '2d' && (
                        <button
                          onClick={() => {
                            setGradeResult(null);
                            onStartPractice(s);
                          }}
                          className="rounded bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300 hover:bg-amber-500/25"
                        >
                          Thực hành
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : activeTab === 'objects' ? (
        <div className="flex-1 space-y-1.5 overflow-y-auto p-3">
          {dimension === '2d' ? (
            objects2d.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-500">Chưa có đối tượng 2D nào.</p>
            ) : (
              objects2d.map((obj) => {
                let detail = '';
                if (obj.type === 'point') {
                  const ep = eval2d.points.get(obj.id);
                  detail = ep?.valid ? `(${ep.pos.x.toFixed(2)}, ${ep.pos.y.toFixed(2)})` : 'không xác định';
                } else if (obj.type === 'line') {
                  const el = eval2d.lines.get(obj.id);
                  if (el?.valid && el.mode === 'segment' && el.end) {
                    const p1 = objects2d.find((x) => obj.def.kind === 'segment' && x.id === obj.def.p1)?.label ?? '';
                    const p2 = objects2d.find((x) => obj.def.kind === 'segment' && x.id === obj.def.p2)?.label ?? '';
                    detail = `${p1}${p2} = ${dist(el.origin, el.end).toFixed(2)}`;
                  } else {
                    detail = obj.def.kind;
                  }
                } else if (obj.type === 'circle') {
                  const ec = eval2d.circles.get(obj.id);
                  detail = ec?.valid ? `R = ${ec.radius.toFixed(2)}` : 'không xác định';
                } else if (obj.type === 'polygon') {
                  detail = `Đa giác ${obj.label}`;
                } else if (obj.type === 'locus') {
                  detail = 'Quỹ tích điểm';
                } else {
                  detail = 'Góc';
                }

                return (
                  <div
                    key={obj.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-800/80 bg-slate-950/60 px-2.5 py-1.5 text-xs"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: obj.style.color }}
                      />
                      <span className="truncate font-semibold text-slate-200">
                        {obj.label || (obj.type === 'line' ? 'Đoạn/Đường' : obj.type)}
                      </span>
                      <span className="truncate font-mono text-[11px] text-slate-400">{detail}</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => onToggleVisibility2d(obj.id)}
                        className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                        title="Hiện/ẩn"
                      >
                        {obj.visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                      </button>
                      <button
                        onClick={() => onDeleteObject2d(obj.id)}
                        className="rounded p-1 text-slate-500 hover:bg-slate-800 hover:text-rose-400"
                        title="Xóa"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })
            )
          ) : objects3d.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">Chưa có đối tượng 3D nào.</p>
          ) : (
            objects3d.map((obj) => (
              <div
                key={obj.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-slate-800/80 bg-slate-950/60 px-2.5 py-1.5 text-xs"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: obj.style.color }}
                  />
                  <span className="truncate font-semibold text-slate-200">
                    {obj.label || obj.type}
                  </span>
                </div>
                <button
                  onClick={() => onToggleVisibility3d(obj.id)}
                  className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                >
                  {obj.visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                </button>
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-3">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-300">
            Định lý & Hướng dẫn chứng minh (Offline)
          </div>
          <div className="space-y-2">
            {offlineHints.map((h, i) => (
              <div key={i} className="rounded-xl border border-slate-800 bg-slate-950/75 p-3">
                <div className="text-xs font-bold text-sky-300">{h.title}</div>
                <p className="mt-1 text-xs leading-relaxed text-slate-300">
                  <MathRichText text={h.content} />
                </p>
              </div>
            ))}
          </div>

          <div className="mt-1 border-t border-slate-800 pt-3">
            <button
              onClick={handleGenerateProofAI}
              disabled={isLoadingProof || !problemText.trim()}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 px-3 py-2 text-xs font-bold text-slate-950 shadow hover:brightness-110 disabled:opacity-40"
            >
              {isLoadingProof ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              <span>{isLoadingProof ? 'Đang soạn thuyết minh...' : `Thuyết minh & Giải chi tiết AI (${aiProvider.toUpperCase()})`}</span>
            </button>
            {proofError && (
              <div className="mt-2 rounded-lg border border-rose-500/40 bg-rose-500/10 p-2 text-xs text-rose-300">
                {proofError}
              </div>
            )}
            {aiProof && (
              <div className="mt-2.5 whitespace-pre-wrap rounded-xl border border-indigo-500/30 bg-slate-950/90 p-3 text-xs leading-relaxed text-slate-200">
                <MathRichText text={aiProof} />
              </div>
            )}
          </div>
        </div>
      )}
    </aside>
  );
};
