import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  getAvailableVoiceOptions,
  speakVietnameseStep,
  stopSpeaking,
  VoiceOption,
  VoicePreference,
} from './audio/voiceNarrator';
import { Canvas2D } from './components/Canvas2D';
import { Canvas3D } from './components/Canvas3D';
import { ProblemPanel } from './components/ProblemPanel';
import { SettingsModal } from './components/SettingsModal';
import { TeachingBar } from './components/TeachingBar';
import { TopBar } from './components/TopBar';
import { UpdateModal } from './components/UpdateModal';
import { computeFitView2D, evaluateScene2D } from './engine2d/solver';
import { ConstructionStep, GeoObject2D, Tool2D, ViewTransform2D } from './engine2d/types';
import { Camera3D, GeoObject3D } from './engine3d/types';
import { exportStepByStepLessonPdf } from './export/lessonPdf';
import { AI_PROVIDER_PRESETS, AIProviderId } from './parser/aiProvider';
import { ImportedFileResult, importProblemFile } from './parser/fileImporter';
import {
  collectPlanIssues,
  editPlanCommandsWithAI,
  polishGeometryTextWithAI,
  translateProblemToDslWithAI,
} from './parser/geminiService';
import { extractTextFromImageOcr } from './parser/ocrScanner';
import { parseProblemOffline } from './parser/offlineParser';
import { compilePlanCommands } from './parser/planBuilder';
import { applyQuickEditOffline, rebuildPlanFromQuickEdit } from './parser/planEditor';
import { SAMPLE_PROBLEMS, SampleProblem } from './parser/samples';
import {
  buildFewShotPromptBlock,
  deleteLocalVerifiedTemplate,
  fetchSharedTemplates,
  findExactVerifiedMatch,
  loadLocalVerifiedTemplates,
  mergeVerifiedTemplates,
  saveLocalVerifiedTemplate,
  uploadSharedTemplate,
  VerifiedGeometryTemplate,
} from './parser/templateLibrary';
import { ConstructionPlan, PlanCommand } from './parser/types';
import { APP_AUTHOR, exportCanvasWithWatermark } from './security/antiTamper';
import { LicenseStatus, loadSavedLicense } from './security/licenseClient';
import { checkForAppUpdate, CURRENT_APP_VERSION, UpdateCheckResult } from './security/updaterClient';

const DEFAULT_VIEW_2D: ViewTransform2D = { panX: 460, panY: 320, zoom: 56 };
const DEFAULT_CAM_3D: Camera3D = { yaw: 0.72, pitch: 0.36, zoom: 68, panX: 0, panY: 32 };

export function App() {
  const initialSample = SAMPLE_PROBLEMS.find((s) => s.id === 'lop9-tri-ortho') ?? SAMPLE_PROBLEMS[0];
  const initialPlan = useMemo(() => parseProblemOffline(initialSample.text), [initialSample]);

  const [dimension, setDimension] = useState<'2d' | '3d'>(initialPlan.dimension);
  const [problemText, setProblemText] = useState(initialSample.text);
  const [activeSample, setActiveSample] = useState<SampleProblem | null>(initialSample);
  const [practiceMode, setPracticeMode] = useState(false);
  const [attachment, setAttachment] = useState<ImportedFileResult | null>(null);

  const [objects2d, setObjects2d] = useState<GeoObject2D[]>(initialPlan.objects2d);
  const [history2d, setHistory2d] = useState<GeoObject2D[][]>([]);
  const [objects3d, setObjects3d] = useState<GeoObject3D[]>(initialPlan.objects3d);

  const [steps, setSteps] = useState<ConstructionStep[]>(initialPlan.steps);
  const [planCommands, setPlanCommands] = useState<PlanCommand[]>(initialPlan.commands ?? []);
  const [currentStepIndex, setCurrentStepIndex] = useState<number>(Math.max(0, initialPlan.steps.length - 1));
  const [isPlaying, setIsPlaying] = useState(false);
  const [playSpeed, setPlaySpeed] = useState(1700);
  const [highlightEnabled, setHighlightEnabled] = useState(true);
  const [showHandGuide, setShowHandGuide] = useState(true);
  const [voiceEnabled, setVoiceEnabled] = useState(false);
  const [voiceMissing, setVoiceMissing] = useState(false);
  const [voicePreference, setVoicePreference] = useState<VoicePreference>(
    () => (localStorage.getItem('geosketch_voice_pref') as VoicePreference) || 'auto'
  );
  const [voiceOptions, setVoiceOptions] = useState<VoiceOption[]>([]);
  const [isRecordingVideo, setIsRecordingVideo] = useState(false);
  const [replayNonce, setReplayNonce] = useState(0);

  const [tool2d, setTool2d] = useState<Tool2D>('select');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [view2d, setView2d] = useState<ViewTransform2D>(DEFAULT_VIEW_2D);
  const [cam3d, setCam3d] = useState<Camera3D>(DEFAULT_CAM_3D);

  const [showGrid, setShowGrid] = useState(true);
  const [showAxes, setShowAxes] = useState(true);
  const [showLabels, setShowLabels] = useState(true);
  const [showMeasures, setShowMeasures] = useState(false);
  const [autoRotate3d, setAutoRotate3d] = useState(false);
  const [presentMode, setPresentMode] = useState(false);

  const [warnings, setWarnings] = useState<string[]>(initialPlan.warnings);
  const [drawEngineMode, setDrawEngineMode] = useState<'auto' | 'ai_first'>(
    () => (localStorage.getItem('geosketch_draw_mode') as 'auto' | 'ai_first') || 'auto'
  );
  const [isLoadingAI, setIsLoadingAI] = useState(false);
  const [ocrProgress, setOcrProgress] = useState<number | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [aiProvider, setAiProvider] = useState<AIProviderId>(
    () => (localStorage.getItem('geosketch_ai_provider') as AIProviderId) || 'gemini'
  );
  const [aiBaseUrl, setAiBaseUrl] = useState(
    () => localStorage.getItem('geosketch_ai_base_url') || AI_PROVIDER_PRESETS.gemini.baseUrl
  );
  const [keysByProvider, setKeysByProvider] = useState<Partial<Record<AIProviderId, string>>>(() => {
    try {
      const raw = localStorage.getItem('geosketch_keys_by_provider');
      if (raw) return JSON.parse(raw) as Partial<Record<AIProviderId, string>>;
    } catch {
      // ignore
    }
    const legacy = localStorage.getItem('geosketch_gemini_key') ?? '';
    return legacy ? { gemini: legacy } : {};
  });
  const apiKey = keysByProvider[aiProvider] ?? '';
  const [geminiModel, setGeminiModel] = useState(() => {
    const savedProvider = (localStorage.getItem('geosketch_ai_provider') as AIProviderId) || 'gemini';
    const saved = localStorage.getItem('geosketch_gemini_model');
    if (
      !saved ||
      /^gemini-2\./i.test(saved) ||
      saved === 'meta-llama/llama-4-scout-17b-16e-instruct'
    ) {
      const nextDefault = AI_PROVIDER_PRESETS[savedProvider]?.defaultModel || 'gemini-3.8-flash';
      localStorage.setItem('geosketch_gemini_model', nextDefault);
      return nextDefault;
    }
    return saved;
  });
  const [proxyUrl, setProxyUrl] = useState(() => {
    const defaultCloudflare = import.meta.env.VITE_PROXY_URL || 'https://geosketch-ai.babebay1000.workers.dev';
    const saved = localStorage.getItem('geosketch_proxy_url');
    if (!saved || /geosketch-ai-proxy\.onrender\.com/i.test(saved)) {
      localStorage.setItem('geosketch_proxy_url', defaultCloudflare);
      return defaultCloudflare;
    }
    return saved;
  });
  const [license, setLicense] = useState<LicenseStatus | null>(() => loadSavedLicense());

  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [updateChecking, setUpdateChecking] = useState(false);
  const [updateStatus, setUpdateStatus] = useState<UpdateCheckResult | null>(null);
  const [updateFeedUrl, setUpdateFeedUrl] = useState(() => localStorage.getItem('geosketch_update_feed') ?? '');

  // Self-improving verified geometry templates (local + shared Upstash cloud)
  const [localTemplates, setLocalTemplates] = useState<VerifiedGeometryTemplate[]>(() =>
    loadLocalVerifiedTemplates()
  );
  const [cloudTemplates, setCloudTemplates] = useState<VerifiedGeometryTemplate[]>([]);
  const verifiedTemplates = useMemo(
    () => mergeVerifiedTemplates(localTemplates, cloudTemplates),
    [localTemplates, cloudTemplates]
  );

  useEffect(() => {
    let cancelled = false;
    fetchSharedTemplates(proxyUrl).then((list) => {
      if (!cancelled && list.length > 0) setCloudTemplates(list);
    });
    return () => {
      cancelled = true;
    };
  }, [proxyUrl]);

  const canvas2dRef = useRef<HTMLCanvasElement | null>(null);
  const canvas3dRef = useRef<HTMLCanvasElement | null>(null);
  const openProjectInputRef = useRef<HTMLInputElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<BlobPart[]>([]);

  const eval2d = useMemo(() => evaluateScene2D(objects2d), [objects2d]);

  const applyPlan = useCallback((plan: ConstructionPlan, autoStartStepPlayback = true) => {
    setPracticeMode(false);
    setDimension(plan.dimension);
    setProblemText(plan.problemText);
    if (plan.dimension === '2d') {
      setObjects2d(plan.objects2d);
      setHistory2d([]);
      setSelectedIds(new Set());
      const cw = canvas2dRef.current?.clientWidth || 880;
      const ch = canvas2dRef.current?.clientHeight || 580;
      const ev = evaluateScene2D(plan.objects2d);
      setView2d(computeFitView2D(plan.objects2d, ev, cw, ch));
    } else {
      setObjects3d(plan.objects3d);
      setCam3d(DEFAULT_CAM_3D);
    }
    setSteps(plan.steps);
    setPlanCommands(plan.commands ?? []);
    setWarnings(plan.warnings);
    setAiError(null);
    if (autoStartStepPlayback && plan.steps.length > 1) {
      setCurrentStepIndex(0);
      setIsPlaying(true);
    } else {
      setCurrentStepIndex(Math.max(0, plan.steps.length - 1));
      setIsPlaying(false);
    }
  }, []);

  // Auto-play timer for teaching mode
  useEffect(() => {
    if (!isPlaying || steps.length === 0) return;
    if (currentStepIndex >= steps.length - 1) {
      setIsPlaying(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setCurrentStepIndex((idx) => Math.min(steps.length - 1, idx + 1));
    }, playSpeed);
    return () => window.clearTimeout(timer);
  }, [isPlaying, currentStepIndex, steps.length, playSpeed]);

  // Subscribe to Electron auto-updater events & perform silent background update check on startup
  const runUpdateCheck = useCallback(
    async (customFeedUrl?: string) => {
      setUpdateChecking(true);
      const res = await checkForAppUpdate(proxyUrl, customFeedUrl ?? updateFeedUrl);
      setUpdateStatus(res);
      setUpdateChecking(false);
    },
    [proxyUrl, updateFeedUrl]
  );

  useEffect(() => {
    const off = window.geoSketchDesktop?.onUpdateStatus?.((payload) => {
      setUpdateStatus((prev) => ({
        state: payload.state === 'checking' ? prev?.state || 'up-to-date' : payload.state,
        currentVersion: CURRENT_APP_VERSION,
        latestVersion: payload.version || prev?.latestVersion || CURRENT_APP_VERSION,
        releaseNotes: payload.releaseNotes ?? prev?.releaseNotes,
        percent: payload.percent,
        isDesktopElectron: true,
        message: payload.message,
      }));
      if (payload.state !== 'checking') setUpdateChecking(false);
    });
    void runUpdateCheck();
    return () => off?.();
  }, [runUpdateCheck]);

  // Refresh available Vietnamese voice list (OS + Gemini AI voices)
  const hasAnyAI = Boolean(
    aiProvider === 'ollama' ||
      aiProvider === 'custom' ||
      apiKey.trim() ||
      (aiProvider === 'gemini' && proxyUrl.trim() && license?.token)
  );
  const hasGeminiVoiceAI = Boolean((keysByProvider.gemini ?? '').trim() || (proxyUrl.trim() && license?.token));
  useEffect(() => {
    const updateOpts = () => setVoiceOptions(getAvailableVoiceOptions(hasGeminiVoiceAI));
    updateOpts();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.addEventListener('voiceschanged', updateOpts);
      return () => window.speechSynthesis.removeEventListener('voiceschanged', updateOpts);
    }
  }, [hasGeminiVoiceAI]);

  // Vietnamese Voice Narration for active teaching step
  useEffect(() => {
    if (!voiceEnabled || steps.length === 0) {
      stopSpeaking();
      setVoiceMissing(false);
      return;
    }
    const step = steps[Math.max(0, Math.min(steps.length - 1, currentStepIndex))];
    if (!step) return;
    void speakVietnameseStep(
      `Bước ${currentStepIndex + 1}: ${step.title}. ${step.explanation}`,
      voicePreference,
      { apiKey: keysByProvider.gemini ?? '', proxyUrl, licenseToken: license?.token },
      (missing) => setVoiceMissing(missing)
    );
    return () => stopSpeaking();
  }, [voiceEnabled, voicePreference, currentStepIndex, replayNonce, steps, keysByProvider, proxyUrl, license]);

  // Keyboard navigation for steps
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'ArrowRight') {
        setIsPlaying(false);
        setCurrentStepIndex((i) => Math.min(Math.max(0, steps.length - 1), i + 1));
      } else if (e.key === 'ArrowLeft') {
        setIsPlaying(false);
        setCurrentStepIndex((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [steps.length]);

  const handleRunOffline = async (overrideText?: string) => {
    setAiError(null);
    const sourceText = typeof overrideText === 'string' ? overrideText : problemText;

    // 0. Exact / near-identical match from Self-Improving Verified Template Library (0ms, 100% accurate!)
    const exactTpl = findExactVerifiedMatch(sourceText, verifiedTemplates);
    if (exactTpl && exactTpl.commands.length > 0) {
      const tplPlan = compilePlanCommands(
        exactTpl.dimension,
        exactTpl.title,
        sourceText,
        exactTpl.commands,
        'manual',
        []
      );
      applyPlan(tplPlan, true);
      return;
    }

    const offlinePlan = parseProblemOffline(sourceText);
    const issues = collectPlanIssues(offlinePlan, sourceText);

    // In "auto" mode, render immediately (<5ms) only when ALL hypothesis points AND geometric assertions pass!
    if (drawEngineMode === 'auto' && issues.length === 0 && offlinePlan.steps.length > 0) {
      applyPlan(offlinePlan, true);
      return;
    }

    // Escalate to AI DSL + Mathematical Assertion Verify-and-Repair with Few-Shot RAG from verified library
    if (hasAnyAI && sourceText.trim()) {
      setIsLoadingAI(true);
      try {
        const fewShotContext = buildFewShotPromptBlock(sourceText, verifiedTemplates, 2);
        const { plan } = await translateProblemToDslWithAI({
          provider: aiProvider,
          baseUrl: aiBaseUrl,
          apiKey,
          model: geminiModel,
          proxyUrl,
          licenseToken: license?.token,
          problemText: sourceText,
          fewShotContext,
        });
        applyPlan(plan, true);
        return;
      } catch (err) {
        const aiErrMsg = err instanceof Error ? err.message : '';
        const mergedWarnings = Array.from(
          new Set([
            ...offlinePlan.warnings,
            ...issues,
            ...(aiErrMsg ? [`AI tự động chưa chạy được (${aiErrMsg}) — đang hiển thị bản Offline.`] : []),
          ])
        );
        applyPlan({ ...offlinePlan, warnings: mergedWarnings }, true);
        return;
      } finally {
        setIsLoadingAI(false);
      }
    }

    const warningsWithCoverage = Array.from(new Set([...offlinePlan.warnings, ...issues]));
    applyPlan({ ...offlinePlan, warnings: warningsWithCoverage }, true);
  };

  const handleRunOcrOffline = async () => {
    if (!attachment?.base64Data || !attachment.mimeType || attachment.kind !== 'image') return;
    setAiError(null);
    setOcrProgress(0);
    try {
      const text = await extractTextFromImageOcr(attachment.base64Data, attachment.mimeType, (pct) =>
        setOcrProgress(pct)
      );
      if (!text) {
        setAiError('OCR chưa đọc được chữ rõ từ ảnh này. Bạn hãy thử ảnh nét hơn hoặc nhập đề trực tiếp vào ô phía trên.');
        return;
      }
      // Only fill extracted text into editor so the user can review/edit or polish with AI before clicking Draw
      setProblemText(text);
      setWarnings([
        'Đã quét xong chữ từ ảnh vào ô đề bài. Hãy kiểm tra/tự sửa (hoặc bấm "Sửa đề bằng AI"), sau đó bấm "Vẽ hình" để dựng hình.',
      ]);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Lỗi khi chạy OCR trên ảnh.');
    } finally {
      setOcrProgress(null);
    }
  };

  const handlePolishWithAI = async (forceScanAttachment = false) => {
    if (forceScanAttachment && attachment?.kind !== 'image') return;
    const needsKey = AI_PROVIDER_PRESETS[aiProvider].requiresKey;
    const hasCreds = Boolean(apiKey.trim() || (aiProvider === 'gemini' && proxyUrl.trim() && license?.token));
    if (needsKey && !hasCreds) {
      if (forceScanAttachment && attachment?.kind === 'image') {
        await handleRunOcrOffline();
        return;
      }
      setSettingsOpen(true);
      return;
    }
    setIsLoadingAI(true);
    setAiError(null);
    try {
      const polished = await polishGeometryTextWithAI(
        {
          provider: aiProvider,
          baseUrl: aiBaseUrl,
          apiKey,
          model: geminiModel,
          proxyUrl,
          licenseToken: license?.token,
          problemText,
          attachment:
            attachment?.base64Data && attachment.mimeType
              ? { base64Data: attachment.base64Data, mimeType: attachment.mimeType }
              : undefined,
        },
        (pct) => setOcrProgress(pct),
        forceScanAttachment
      );
      setProblemText(polished);
      setWarnings([
        forceScanAttachment
          ? `Đã quét ảnh & AI (${aiProvider.toUpperCase()}) sửa chuẩn đề bài vào ô bên dưới. Hãy kiểm tra lại rồi bấm "3. Vẽ hình".`
          : `AI (${aiProvider.toUpperCase()}) đã sửa chuẩn đề bài vào ô phía trên. Hãy kiểm tra lại rồi bấm "3. Vẽ hình".`,
      ]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Lỗi khi sửa đề bằng AI.';
      setAiError(msg.replace('GEMINI_QUOTA_429: ', ''));
    } finally {
      setOcrProgress(null);
      setIsLoadingAI(false);
    }
  };

  const handleTranslateToDslWithAI = async (): Promise<{ dslText: string } | null> => {
    const needsKey = AI_PROVIDER_PRESETS[aiProvider].requiresKey;
    const hasCreds = Boolean(apiKey.trim() || (aiProvider === 'gemini' && proxyUrl.trim() && license?.token));
    if (needsKey && !hasCreds) {
      setSettingsOpen(true);
      return null;
    }
    setIsLoadingAI(true);
    setAiError(null);
    try {
      const fewShotContext = buildFewShotPromptBlock(problemText, verifiedTemplates, 2);
      const { plan, dslText } = await translateProblemToDslWithAI({
        provider: aiProvider,
        baseUrl: aiBaseUrl,
        apiKey,
        model: geminiModel,
        proxyUrl,
        licenseToken: license?.token,
        problemText,
        fewShotContext,
      });
      applyPlan(plan, true);
      return { dslText };
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Lỗi khi AI dịch sang lệnh DSL.');
      return null;
    } finally {
      setIsLoadingAI(false);
    }
  };

  const handleSaveVerifiedTemplate = async (): Promise<string> => {
    const cleanProblem = problemText.trim();
    if (cleanProblem.length < 8 || planCommands.length === 0) {
      return 'Cần có đề bài và ít nhất 1 bước dựng hình trước khi lưu mẫu chuẩn.';
    }
    const title = cleanProblem.split(/[.\n]/)[0].slice(0, 72) || 'Mẫu hình học chuẩn';
    const entry = {
      title,
      problemText: cleanProblem,
      dimension,
      commands: planCommands,
      author: license?.licensee || 'Máy cá nhân',
    };
    const nextLocal = saveLocalVerifiedTemplate(entry);
    setLocalTemplates(nextLocal);

    if (license?.token && proxyUrl.trim()) {
      const syncRes = await uploadSharedTemplate(proxyUrl, license.token, entry);
      if (syncRes.ok) {
        const refreshed = await fetchSharedTemplates(proxyUrl);
        if (refreshed.length > 0) setCloudTemplates(refreshed);
        return `Đã lưu vào máy & đồng bộ lên Kho Tư Liệu chung (${syncRes.total ?? refreshed.length} bài)!`;
      }
      return `Đã lưu vào máy cá nhân (chưa đồng bộ được Cloud: ${syncRes.error || 'lỗi mạng'}).`;
    }
    return 'Đã lưu vào Kho Tư Liệu trên máy! (Kích hoạt bản quyền NTQ TECH để đồng bộ kho chung.)';
  };

  const handleLoadVerifiedTemplate = (tpl: VerifiedGeometryTemplate) => {
    setProblemText(tpl.problemText);
    const plan = compilePlanCommands(tpl.dimension, tpl.title, tpl.problemText, tpl.commands, 'manual', []);
    applyPlan(plan, true);
  };

  const handleDeleteLocalTemplate = (id: string) => {
    setLocalTemplates(deleteLocalVerifiedTemplate(id));
  };

  const handleQuickEditFigure = async (instruction: string): Promise<string | null> => {
    const trimmed = instruction.trim();
    if (!trimmed) return null;
    setAiError(null);

    // 1. Instant deterministic offline quick-edit (<5ms, no API needed)
    const quick = applyQuickEditOffline(trimmed, planCommands, dimension);
    if (quick) {
      const nextPlan = rebuildPlanFromQuickEdit(dimension, problemText, quick.commands, quick.summary);
      applyPlan(nextPlan, false);
      return quick.summary;
    }

    // 2. Free-form Vietnamese edit via AI (surgically updates current figure commands)
    if (!hasAnyAI) {
      setAiError('Lệnh sửa tự do này cần AI Key trong Cài đặt, hoặc dùng mẫu ngắn như: "nối AC", "đổi góc vuông sang B", "xóa bước cuối".');
      return null;
    }

    setIsLoadingAI(true);
    try {
      const { plan, summary } = await editPlanCommandsWithAI(
        {
          provider: aiProvider,
          baseUrl: aiBaseUrl,
          apiKey,
          model: geminiModel,
          proxyUrl,
          licenseToken: license?.token,
          problemText,
        },
        planCommands,
        trimmed
      );
      applyPlan(plan, false);
      return summary;
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Lỗi khi AI sửa hình theo yêu cầu.');
      return null;
    } finally {
      setIsLoadingAI(false);
    }
  };

  const handleLoadSample = (sample: SampleProblem) => {
    setAttachment(null);
    setActiveSample(sample);
    const plan = parseProblemOffline(sample.text);
    applyPlan(plan, true);
  };

  const handleStartPractice = (sample: SampleProblem) => {
    setAttachment(null);
    setActiveSample(sample);
    setPracticeMode(true);
    setDimension('2d');
    setProblemText(sample.text);
    setObjects2d([]);
    setHistory2d([]);
    setSelectedIds(new Set());
    setSteps([]);
    setCurrentStepIndex(0);
    setIsPlaying(false);
    setWarnings([]);
    setTool2d('point');
  };

  const handleUpdateObjects2d = (next: GeoObject2D[], pushHistory = false) => {
    if (pushHistory) {
      setHistory2d((h) => [...h.slice(-24), objects2d]);
    }
    setObjects2d(next);
  };

  const handleAddConstructed2d = (newObjs: GeoObject2D[], stepMeta: Omit<ConstructionStep, 'id' | 'index'>) => {
    setHistory2d((h) => [...h.slice(-24), objects2d]);
    const nextStepIdx = steps.length;
    const stamped = newObjs.map((o) => ({ ...o, stepIndex: nextStepIdx }));
    const nextStep: ConstructionStep = {
      ...stepMeta,
      id: `step_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      index: nextStepIdx,
    };
    setObjects2d((prev) => [...prev, ...stamped]);
    setSteps((prev) => [...prev, nextStep]);
    setCurrentStepIndex(nextStepIdx);
    setIsPlaying(false);
  };

  const handleUndo2d = () => {
    if (history2d.length === 0) return;
    const prev = history2d[history2d.length - 1];
    setHistory2d((h) => h.slice(0, -1));
    setObjects2d(prev);
  };

  const handleClear = () => {
    setIsPlaying(false);
    if (dimension === '2d') {
      setHistory2d((h) => [...h.slice(-24), objects2d]);
      setObjects2d([]);
      setSelectedIds(new Set());
    } else {
      setObjects3d([]);
    }
    setSteps([]);
    setCurrentStepIndex(0);
    setWarnings([]);
  };

  const handleQuick3DPreset = (preset: 'pyramid_sq' | 'pyramid_tri' | 'prism' | 'cone' | 'cylinder' | 'sphere') => {
    const presetMap = {
      pyramid_sq: compilePlanCommands('3d', 'Hình chóp S.ABCD', 'Hình chóp S.ABCD có đáy là hình vuông, SA ⊥ đáy.', [
        { cmd: 'pyramid3d', apex: 'S', base: ['A', 'B', 'C', 'D'], baseType: 'square', heightMode: 'perp_first' },
      ], 'sample'),
      pyramid_tri: compilePlanCommands('3d', 'Hình chóp S.ABC', 'Hình chóp tam giác S.ABC có SA vuông góc với đáy.', [
        { cmd: 'pyramid3d', apex: 'S', base: ['A', 'B', 'C'], baseType: 'triangle', heightMode: 'perp_first' },
      ], 'sample'),
      prism: compilePlanCommands('3d', "Lăng trụ đứng ABC.A'B'C'", "Hình lăng trụ đứng tam giác ABC.A'B'C'.", [
        { cmd: 'prism3d', bottom: ['A', 'B', 'C'], top: ["A'", "B'", "C'"], isRight: true },
      ], 'sample'),
      cone: compilePlanCommands('3d', 'Hình nón đỉnh S', 'Hình nón tâm đáy O, đỉnh S.', [
        { cmd: 'round_solid3d', variant: 'cone', center: 'O', apexOrTop: 'S' },
      ], 'sample'),
      cylinder: compilePlanCommands('3d', 'Hình trụ tròn xoay', "Hình trụ có hai đáy tâm O và O'.", [
        { cmd: 'round_solid3d', variant: 'cylinder', center: 'O', apexOrTop: "O'" },
      ], 'sample'),
      sphere: compilePlanCommands('3d', 'Mặt cầu tâm O', 'Mặt cầu tâm O bán kính R.', [
        { cmd: 'round_solid3d', variant: 'sphere', center: 'O' },
      ], 'sample'),
    };
    applyPlan(presetMap[preset], true);
  };

  const handleExportPng = () => {
    const canvas = dimension === '2d' ? canvas2dRef.current : canvas3dRef.current;
    if (!canvas) return;
    exportCanvasWithWatermark(canvas, `geosketch-ntqtech-${dimension}-${Date.now()}.png`);
  };

  const handleExportPdf = () => {
    exportStepByStepLessonPdf({
      dimension,
      problemText,
      steps,
      objects2d,
      objects3d,
      view2d,
      cam3d,
      showGrid,
      showAxes,
      showLabels,
      showMeasures,
    });
  };

  const handleToggleRecordVideo = () => {
    if (isRecordingVideo && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setIsRecordingVideo(false);
      return;
    }
    const canvas = dimension === '2d' ? canvas2dRef.current : canvas3dRef.current;
    if (!canvas || typeof canvas.captureStream !== 'function' || typeof MediaRecorder === 'undefined') {
      alert('Trình duyệt hiện tại chưa hỗ trợ quay video canvas trực tiếp.');
      return;
    }
    const stream = canvas.captureStream(30);
    const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
      ? 'video/webm;codecs=vp9'
      : 'video/webm';
    const recorder = new MediaRecorder(stream, { mimeType: mime });
    recordedChunksRef.current = [];
    recorder.ondataavailable = (ev) => {
      if (ev.data.size > 0) recordedChunksRef.current.push(ev.data);
    };
    recorder.onstop = () => {
      const blob = new Blob(recordedChunksRef.current, { type: 'video/webm' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `geosketch-ntqtech-bai-giang-${Date.now()}.webm`;
      a.click();
      URL.revokeObjectURL(url);
    };
    mediaRecorderRef.current = recorder;
    recorder.start(200);
    setIsRecordingVideo(true);
    if (steps.length > 1) {
      setCurrentStepIndex(0);
      setIsPlaying(true);
    }
  };

  const handleSaveProject = () => {
    const payload = {
      version: 1,
      author: APP_AUTHOR,
      dimension,
      problemText,
      objects2d,
      objects3d,
      steps,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bai-giang-${dimension}.geosketch`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleLoadProjectText = (jsonText: string) => {
    try {
      const data = JSON.parse(jsonText);
      const dim = data.dimension === '3d' ? '3d' : '2d';
      setDimension(dim);
      setProblemText(data.problemText ?? '');
      setObjects2d(Array.isArray(data.objects2d) ? data.objects2d : []);
      setObjects3d(Array.isArray(data.objects3d) ? data.objects3d : []);
      const loadedSteps = Array.isArray(data.steps) ? data.steps : [];
      setSteps(loadedSteps);
      setCurrentStepIndex(Math.max(0, loadedSteps.length - 1));
      setIsPlaying(false);
    } catch {
      alert('File dự án không đúng định dạng .geosketch');
    }
  };

  const handleSaveSettings = (
    p: AIProviderId,
    bUrl: string,
    keysMap: Partial<Record<AIProviderId, string>>,
    m: string,
    pUrl: string
  ) => {
    setAiProvider(p);
    setAiBaseUrl(bUrl);
    setKeysByProvider(keysMap);
    setGeminiModel(m);
    setProxyUrl(pUrl);
    localStorage.setItem('geosketch_ai_provider', p);
    localStorage.setItem('geosketch_ai_base_url', bUrl);
    localStorage.setItem('geosketch_keys_by_provider', JSON.stringify(keysMap));
    if (keysMap.gemini) localStorage.setItem('geosketch_gemini_key', keysMap.gemini);
    localStorage.setItem('geosketch_gemini_model', m);
    localStorage.setItem('geosketch_proxy_url', pUrl);
  };

  const maxVisibleStep = steps.length > 0 ? currentStepIndex : 9999;
  const activeStepObj = steps.length > 0 ? steps[Math.max(0, Math.min(steps.length - 1, currentStepIndex))] : undefined;
  const activeStepIndexForAnim = steps.length > 0 ? currentStepIndex : null;
  const highlightStep = highlightEnabled && steps.length > 0 && isPlaying ? currentStepIndex : highlightEnabled && steps.length > 0 && currentStepIndex < steps.length - 1 ? currentStepIndex : null;

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-slate-950 text-slate-100">
      <input
        ref={openProjectInputRef}
        type="file"
        accept=".geosketch,.json"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          const res = await importProblemFile(f);
          if (res.textContent) handleLoadProjectText(res.textContent);
        }}
      />

      <TopBar
        dimension={dimension}
        onChangeDimension={(d) => {
          setIsPlaying(false);
          setDimension(d);
        }}
        tool2d={tool2d}
        onChangeTool2d={setTool2d}
        showGrid={showGrid}
        onToggleGrid={() => setShowGrid((v) => !v)}
        showAxes={showAxes}
        onToggleAxes={() => setShowAxes((v) => !v)}
        showLabels={showLabels}
        onToggleLabels={() => setShowLabels((v) => !v)}
        showMeasures={showMeasures}
        onToggleMeasures={() => setShowMeasures((v) => !v)}
        autoRotate3d={autoRotate3d}
        onToggleAutoRotate3d={() => setAutoRotate3d((v) => !v)}
        onResetView={() => {
          if (dimension === '2d') {
            const cw = canvas2dRef.current?.clientWidth || 880;
            const ch = canvas2dRef.current?.clientHeight || 580;
            setView2d(computeFitView2D(objects2d, eval2d, cw, ch));
          } else {
            setCam3d(DEFAULT_CAM_3D);
          }
        }}
        onUndo={handleUndo2d}
        canUndo={history2d.length > 0}
        onClear={handleClear}
        onExportPng={handleExportPng}
        onExportPdf={handleExportPdf}
        isRecordingVideo={isRecordingVideo}
        onToggleRecordVideo={handleToggleRecordVideo}
        onSaveProject={handleSaveProject}
        onOpenProjectClick={() => openProjectInputRef.current?.click()}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenUpdater={() => {
          setUpdateModalOpen(true);
          void runUpdateCheck();
        }}
        updateAvailable={updateStatus?.state === 'available' || updateStatus?.state === 'downloaded'}
        updateVersion={updateStatus?.latestVersion}
        hasApiKey={hasAnyAI}
        isLicensed={Boolean(license?.valid)}
        presentMode={presentMode}
        onTogglePresentMode={() => setPresentMode((v) => !v)}
        onQuick3DPreset={handleQuick3DPreset}
      />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {!presentMode && (
          <ProblemPanel
            dimension={dimension}
            problemText={problemText}
            onChangeProblemText={setProblemText}
            attachment={attachment}
            onChangeAttachment={setAttachment}
            onRunOffline={(t) => void handleRunOffline(t)}
            onRunOcrOffline={() => void handleRunOcrOffline()}
            onScanImageWithAI={() => void handlePolishWithAI(true)}
            onPolishWithAI={() => void handlePolishWithAI(false)}
            planCommands={planCommands}
            onApplyPlan={(p) => applyPlan(p, true)}
            drawEngineMode={drawEngineMode}
            onChangeDrawEngineMode={(mode) => {
              setDrawEngineMode(mode);
              localStorage.setItem('geosketch_draw_mode', mode);
            }}
            hasAnyAI={hasAnyAI}
            onTranslateToDslAI={handleTranslateToDslWithAI}
            onQuickEditFigure={handleQuickEditFigure}
            isLoadingAI={isLoadingAI}
            onReportError={setAiError}
            ocrProgress={ocrProgress}
            aiError={aiError}
            warnings={warnings}
            onLoadSample={handleLoadSample}
            onStartPractice={handleStartPractice}
            activeSample={activeSample}
            practiceMode={practiceMode}
            onExitPractice={() => {
              if (activeSample) handleLoadSample(activeSample);
              else setPracticeMode(false);
            }}
            onLoadProjectText={handleLoadProjectText}
            objects2d={objects2d}
            eval2d={eval2d}
            objects3d={objects3d}
            onToggleVisibility2d={(id) =>
              setObjects2d((prev) => prev.map((o) => (o.id === id ? { ...o, visible: !o.visible } : o)))
            }
            onDeleteObject2d={(id) => {
              setHistory2d((h) => [...h.slice(-24), objects2d]);
              setObjects2d((prev) => prev.filter((o) => o.id !== id));
            }}
            onToggleVisibility3d={(id) =>
              setObjects3d((prev) => prev.map((o) => (o.id === id ? { ...o, visible: !o.visible } : o)))
            }
            aiProvider={aiProvider}
            aiBaseUrl={aiBaseUrl}
            apiKey={apiKey}
            geminiModel={geminiModel}
            proxyUrl={proxyUrl}
            licenseToken={license?.token}
            onOpenSettings={() => setSettingsOpen(true)}
            verifiedTemplates={verifiedTemplates}
            onSaveVerifiedTemplate={handleSaveVerifiedTemplate}
            onLoadVerifiedTemplate={handleLoadVerifiedTemplate}
            onDeleteLocalTemplate={handleDeleteLocalTemplate}
          />
        )}

        <main className="relative min-w-0 flex-1 overflow-hidden">
          {dimension === '2d' ? (
            <Canvas2D
              objects={objects2d}
              evalScene={eval2d}
              view={view2d}
              onChangeView={setView2d}
              tool={tool2d}
              showGrid={showGrid}
              showAxes={showAxes}
              showLabels={showLabels}
              showMeasures={showMeasures}
              maxVisibleStep={maxVisibleStep}
              highlightStep={highlightStep}
              activeStepIndex={activeStepIndexForAnim}
              activeStepToolHint={activeStepObj?.toolHint}
              showHandGuide={showHandGuide}
              replayNonce={replayNonce}
              selectedIds={selectedIds}
              onSelectIds={setSelectedIds}
              onUpdateObjects={handleUpdateObjects2d}
              onAddConstructed={handleAddConstructed2d}
              canvasRefOut={canvas2dRef}
            />
          ) : (
            <Canvas3D
              objects={objects3d}
              camera={cam3d}
              onChangeCamera={setCam3d}
              onUpdateObjects={setObjects3d}
              showGrid={showGrid}
              showAxes={showAxes}
              showLabels={showLabels}
              maxVisibleStep={maxVisibleStep}
              highlightStep={highlightStep}
              activeStepIndex={activeStepIndexForAnim}
              activeStepToolHint={activeStepObj?.toolHint}
              showHandGuide={showHandGuide}
              replayNonce={replayNonce}
              autoRotate={autoRotate3d}
              canvasRefOut={canvas3dRef}
            />
          )}

          {presentMode && problemText.trim() && (
            <div className="pointer-events-none absolute bottom-3 left-3 max-w-xl rounded-xl border border-slate-700/80 bg-slate-900/85 px-3.5 py-2.5 text-xs leading-relaxed text-slate-200 shadow-lg backdrop-blur">
              <span className="font-bold text-sky-400">Đề bài: </span>
              {problemText}
            </div>
          )}
        </main>
      </div>

      <TeachingBar
        steps={steps}
        currentStepIndex={currentStepIndex}
        onChangeStep={(idx) => {
          setIsPlaying(false);
          setCurrentStepIndex(idx);
        }}
        isPlaying={isPlaying}
        onTogglePlay={() => {
          if (!isPlaying && currentStepIndex >= steps.length - 1) {
            setCurrentStepIndex(0);
          }
          setIsPlaying((p) => !p);
        }}
        playSpeed={playSpeed}
        onChangeSpeed={setPlaySpeed}
        highlightEnabled={highlightEnabled}
        onToggleHighlight={() => setHighlightEnabled((v) => !v)}
        showHandGuide={showHandGuide}
        onToggleHandGuide={() => setShowHandGuide((v) => !v)}
        voiceEnabled={voiceEnabled}
        voiceMissing={voiceMissing}
        onToggleVoice={() => setVoiceEnabled((v) => !v)}
        voicePreference={voicePreference}
        voiceOptions={voiceOptions}
        onChangeVoicePreference={(v) => {
          setVoicePreference(v);
          localStorage.setItem('geosketch_voice_pref', v);
        }}
        onReplayStep={() => {
          setIsPlaying(false);
          setReplayNonce((n) => n + 1);
        }}
      />

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        provider={aiProvider}
        baseUrl={aiBaseUrl}
        keysByProvider={keysByProvider}
        model={geminiModel}
        proxyUrl={proxyUrl}
        license={license}
        onSaveLicense={setLicense}
        onSave={handleSaveSettings}
      />

      <UpdateModal
        open={updateModalOpen}
        onClose={() => setUpdateModalOpen(false)}
        status={updateStatus}
        checking={updateChecking}
        feedUrl={updateFeedUrl}
        onChangeFeedUrl={(u) => {
          setUpdateFeedUrl(u);
          localStorage.setItem('geosketch_update_feed', u);
        }}
        onCheckNow={(u) => void runUpdateCheck(u)}
        onDownloadDesktop={() => {
          void window.geoSketchDesktop?.downloadUpdate?.();
        }}
        onInstallDesktop={() => {
          window.geoSketchDesktop?.installUpdate?.();
        }}
        onReloadWeb={() => {
          const url = new URL(window.location.href);
          url.searchParams.set('v', Date.now().toString());
          window.location.replace(url.toString());
        }}
      />
    </div>
  );
}

export default App;
