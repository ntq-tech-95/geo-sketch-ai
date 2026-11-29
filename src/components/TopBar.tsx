import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUpCircle,
  Axis3D,
  Box,
  ChevronDown,
  Circle,
  Compass,
  Crosshair,
  Download,
  Eye,
  FileText,
  FolderOpen,
  GitCommitHorizontal,
  Grid,
  Hand,
  Maximize2,
  Minimize2,
  Minus,
  MousePointer,
  MoveDiagonal,
  Pentagon,
  RotateCcw,
  Ruler,
  Save,
  Scissors,
  Settings,
  Slash,
  Sparkles,
  Spline,
  Square,
  Tag,
  Trash2,
  Triangle,
  Undo2,
  Video,
} from 'lucide-react';
import { Tool2D } from '../engine2d/types';
import { DownloadAppModal } from './DownloadAppModal';

interface TopBarProps {
  dimension: '2d' | '3d';
  onChangeDimension: (d: '2d' | '3d') => void;
  tool2d: Tool2D;
  onChangeTool2d: (t: Tool2D) => void;
  showGrid: boolean;
  onToggleGrid: () => void;
  showAxes: boolean;
  onToggleAxes: () => void;
  showLabels: boolean;
  onToggleLabels: () => void;
  showMeasures: boolean;
  onToggleMeasures: () => void;
  autoRotate3d: boolean;
  onToggleAutoRotate3d: () => void;
  onResetView: () => void;
  onUndo: () => void;
  canUndo: boolean;
  onClear: () => void;
  onExportPng: () => void;
  onExportPdf: () => void;
  isRecordingVideo: boolean;
  onToggleRecordVideo: () => void;
  onSaveProject: () => void;
  onOpenProjectClick: () => void;
  onOpenSettings: () => void;
  onOpenUpdater: () => void;
  updateAvailable: boolean;
  updateVersion?: string;
  hasApiKey: boolean;
  isLicensed: boolean;
  presentMode: boolean;
  onTogglePresentMode: () => void;
  onQuick3DPreset: (preset: 'pyramid_sq' | 'pyramid_tri' | 'prism' | 'cone' | 'cylinder' | 'sphere') => void;
}

interface ToolItem {
  id: Tool2D;
  label: string;
  desc: string;
  icon: React.ReactNode;
}

interface ToolGroup {
  groupId: string;
  groupLabel: string;
  items: ToolItem[];
}

const TOOL_GROUPS_2D: ToolGroup[] = [
  {
    groupId: 'move',
    groupLabel: 'Chọn & Di chuyển',
    items: [
      { id: 'select', label: 'Chọn / Kéo', desc: 'Kéo điểm tự do để kiểm chứng', icon: <MousePointer className="h-4 w-4" /> },
      { id: 'pan', label: 'Di chuyển bảng', desc: 'Kéo trượt vùng nhìn', icon: <Hand className="h-4 w-4" /> },
    ],
  },
  {
    groupId: 'points',
    groupLabel: 'Điểm',
    items: [
      { id: 'point', label: 'Điểm mới', desc: 'Chấm điểm tự do hoặc trên đường', icon: <Crosshair className="h-4 w-4" /> },
      { id: 'midpoint', label: 'Trung điểm', desc: 'Trung điểm của 2 điểm', icon: <GitCommitHorizontal className="h-4 w-4" /> },
      { id: 'intersect', label: 'Giao điểm (∩)', desc: 'Giao của 2 đường / đường tròn', icon: <span className="text-xs font-bold">∩</span> },
    ],
  },
  {
    groupId: 'lines',
    groupLabel: 'Đường & Đa giác',
    items: [
      { id: 'segment', label: 'Đoạn thẳng', desc: 'Nối 2 điểm thành đoạn thẳng', icon: <Minus className="h-4 w-4" /> },
      { id: 'line', label: 'Đường thẳng', desc: 'Đường thẳng vô hạn qua 2 điểm', icon: <Slash className="h-4 w-4" /> },
      { id: 'ray', label: 'Tia', desc: 'Tia xuất phát từ gốc qua 1 điểm', icon: <MoveDiagonal className="h-4 w-4" /> },
      { id: 'polygon', label: 'Đa giác', desc: 'Nối nhiều đỉnh khép kín', icon: <Pentagon className="h-4 w-4" /> },
    ],
  },
  {
    groupId: 'construct',
    groupLabel: 'Dựng hình ⊥ / //',
    items: [
      { id: 'perpendicular', label: 'Vuông góc (⊥)', desc: 'Qua điểm kẻ đường vuông góc', icon: <span className="text-xs font-bold">⊥</span> },
      { id: 'parallel', label: 'Song song (//)', desc: 'Qua điểm kẻ đường song song', icon: <span className="text-xs font-bold">//</span> },
      { id: 'perpendicular_bisector', label: 'Trung trực', desc: 'Đường trung trực đoạn thẳng', icon: <Scissors className="h-4 w-4" /> },
      { id: 'angle_bisector', label: 'Phân giác', desc: 'Tia phân giác góc 3 điểm', icon: <Triangle className="h-4 w-4" /> },
    ],
  },
  {
    groupId: 'circles',
    groupLabel: 'Đường tròn',
    items: [
      { id: 'circle_cp', label: 'Đường tròn (Tâm & Điểm)', desc: 'Dựng đường tròn qua 1 điểm', icon: <Circle className="h-4 w-4" /> },
      { id: 'tangent', label: 'Tiếp tuyến', desc: 'Tiếp tuyến từ điểm đến đường tròn', icon: <Compass className="h-4 w-4" /> },
    ],
  },
  {
    groupId: 'measure',
    groupLabel: 'Đo & Quỹ tích',
    items: [
      { id: 'angle', label: 'Đo góc (∠)', desc: 'Hiển thị số đo góc 3 điểm', icon: <span className="text-xs font-bold">∠</span> },
      { id: 'equal_mark', label: 'Ký hiệu bằng nhau (=)', desc: 'Đánh dấu 1-3 vạch bằng nhau', icon: <span className="text-xs font-bold">＝</span> },
      { id: 'text_note', label: 'Ghi độ dài / Chữ (T)', desc: 'Gắn độ dài lên cạnh hoặc viết chữ bất kỳ trên hình', icon: <span className="text-xs font-extrabold">T</span> },
      { id: 'locus', label: 'Quỹ tích điểm', desc: 'Vẽ quỹ tích khi điểm dẫn chạy', icon: <Spline className="h-4 w-4" /> },
    ],
  },
];

export const TopBar: React.FC<TopBarProps> = ({
  dimension,
  onChangeDimension,
  tool2d,
  onChangeTool2d,
  showGrid,
  onToggleGrid,
  showAxes,
  onToggleAxes,
  showLabels,
  onToggleLabels,
  showMeasures,
  onToggleMeasures,
  autoRotate3d,
  onToggleAutoRotate3d,
  onResetView,
  onUndo,
  canUndo,
  onClear,
  onExportPng,
  onExportPdf,
  isRecordingVideo,
  onToggleRecordVideo,
  onSaveProject,
  onOpenProjectClick,
  onOpenSettings,
  onOpenUpdater,
  updateAvailable,
  updateVersion,
  hasApiKey,
  isLicensed,
  presentMode,
  onTogglePresentMode,
  onQuick3DPreset,
}) => {
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const [downloadModalOpen, setDownloadModalOpen] = useState(false);
  const stripRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (stripRef.current && !stripRef.current.contains(e.target as Node)) {
        setOpenGroup(null);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  return (
    <header className="relative z-30 flex flex-col border-b border-slate-800 bg-slate-900/95 backdrop-blur">
      {/* Row 1: Brand + Mode + File/View/Settings */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-sky-500 to-indigo-600 shadow-lg shadow-sky-500/20">
              <Sparkles className="h-4 w-4 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <span className="text-sm font-bold tracking-tight text-white">GeoSketch AI</span>
                <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-bold text-sky-300 ring-1 ring-sky-500/30">
                  NTQ TECH
                </span>
                {isLicensed && (
                  <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300 ring-1 ring-emerald-500/30">
                    PRO
                  </span>
                )}
              </div>
              <div className="text-[10px] text-slate-400">Tác giả: NTQ TECH • Hình học Động 2D & 3D</div>
            </div>
          </div>

          <div className="ml-2 flex rounded-lg border border-slate-700/80 bg-slate-950 p-0.5">
            <button
              onClick={() => onChangeDimension('2d')}
              className={`rounded-md px-3 py-1 text-xs font-semibold transition ${
                dimension === '2d'
                  ? 'bg-sky-500 text-slate-950 shadow'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              2D Phẳng
            </button>
            <button
              onClick={() => onChangeDimension('3d')}
              className={`flex items-center gap-1 rounded-md px-3 py-1 text-xs font-semibold transition ${
                dimension === '3d'
                  ? 'bg-indigo-500 text-white shadow'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Box className="h-3.5 w-3.5" />
              3D Không gian
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <button
            onClick={onToggleGrid}
            title="Bật/tắt lưới tọa độ"
            className={`flex items-center gap-1 rounded-md px-2 py-1.5 text-xs transition ${
              showGrid ? 'bg-slate-800 text-sky-400' : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
            }`}
          >
            <Grid className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Lưới</span>
          </button>
          <button
            onClick={onToggleAxes}
            title="Bật/tắt trục tọa độ"
            className={`flex items-center gap-1 rounded-md px-2 py-1.5 text-xs transition ${
              showAxes ? 'bg-slate-800 text-sky-400' : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
            }`}
          >
            <Axis3D className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Trục</span>
          </button>
          <button
            onClick={onToggleLabels}
            title="Hiện/ẩn tên điểm"
            className={`flex items-center gap-1 rounded-md px-2 py-1.5 text-xs transition ${
              showLabels ? 'bg-slate-800 text-sky-400' : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
            }`}
          >
            <Tag className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Nhãn</span>
          </button>

          {dimension === '2d' && (
            <button
              onClick={onToggleMeasures}
              title="Hiện/ẩn số đo độ dài các đoạn thẳng"
              className={`flex items-center gap-1 rounded-md px-2 py-1.5 text-xs transition ${
                showMeasures ? 'bg-slate-800 text-sky-400' : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
              }`}
            >
              <Ruler className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Số đo</span>
            </button>
          )}

          {dimension === '3d' && (
            <button
              onClick={onToggleAutoRotate3d}
              title="Tự động xoay khối 3D"
              className={`flex items-center gap-1 rounded-md px-2 py-1.5 text-xs transition ${
                autoRotate3d ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/40' : 'text-slate-400 hover:bg-slate-800'
              }`}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Tự xoay</span>
            </button>
          )}

          <button
            onClick={onResetView}
            title="Thu phóng vừa khung hình"
            className="flex items-center gap-1 rounded-md px-2 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
          >
            <Eye className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Vừa khung</span>
          </button>

          <div className="mx-1 h-4 w-px bg-slate-800" />

          {dimension === '2d' && (
            <button
              onClick={onUndo}
              disabled={!canUndo}
              title="Hoàn tác"
              className="flex items-center gap-1 rounded-md px-2 py-1.5 text-xs text-slate-300 hover:bg-slate-800 disabled:opacity-35"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            onClick={onClear}
            title="Xóa toàn bộ hình hiện tại"
            className="flex items-center gap-1 rounded-md px-2 py-1.5 text-xs text-rose-400 hover:bg-rose-500/10"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>

          <div className="mx-1 h-4 w-px bg-slate-800" />

          <button
            onClick={onOpenProjectClick}
            title="Mở file bài toán (.geosketch, .json)"
            className="flex items-center gap-1 rounded-md px-2 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">Mở</span>
          </button>
          <button
            onClick={onSaveProject}
            title="Lưu bài giảng (.geosketch)"
            className="flex items-center gap-1 rounded-md px-2 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
          >
            <Save className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">Lưu</span>
          </button>
          <button
            onClick={onExportPng}
            title="Xuất hình ảnh PNG"
            className="flex items-center gap-1 rounded-md px-2 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">PNG</span>
          </button>

          <button
            onClick={onExportPdf}
            title="In / Xuất Giáo án từng bước ra PDF"
            className="flex items-center gap-1 rounded-md px-2 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
          >
            <FileText className="h-3.5 w-3.5 text-amber-400" />
            <span className="hidden xl:inline">Giáo án PDF</span>
          </button>

          <button
            onClick={onToggleRecordVideo}
            title={isRecordingVideo ? 'Dừng quay và tải video bài giảng (.webm)' : 'Quay video bài giảng từ bảng vẽ (.webm)'}
            className={`flex items-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium transition ${
              isRecordingVideo
                ? 'bg-rose-500 text-white animate-pulse'
                : 'text-slate-300 hover:bg-slate-800'
            }`}
          >
            {isRecordingVideo ? <Square className="h-3 w-3 fill-current" /> : <Video className="h-3.5 w-3.5 text-rose-400" />}
            <span className="hidden lg:inline">{isRecordingVideo ? 'Dừng quay' : 'Video'}</span>
          </button>

          <button
            onClick={onTogglePresentMode}
            title="Chế độ trình chiếu dạy học (ẩn bảng nhập đề)"
            className={`flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium transition ${
              presentMode
                ? 'bg-amber-500 text-slate-950'
                : 'border border-slate-700 bg-slate-800/80 text-slate-200 hover:bg-slate-700'
            }`}
          >
            {presentMode ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            <span>{presentMode ? 'Thoát trình chiếu' : 'Giảng dạy'}</span>
          </button>

          {!window.geoSketchDesktop?.isElectron && (
            <button
              type="button"
              onClick={() => setDownloadModalOpen(true)}
              title="Tải bản cài đặt Windows (.exe) & macOS (.dmg) — tự chọn đúng file cho máy bạn"
              className="flex items-center gap-1 rounded-md border border-sky-500/50 bg-sky-500/20 px-2.5 py-1.5 text-xs font-semibold text-sky-200 transition hover:bg-sky-500/30 hover:text-white"
            >
              <Download className="h-3.5 w-3.5 text-sky-300" />
              <span>Tải App</span>
            </button>
          )}

          <button
            onClick={onOpenUpdater}
            title="Kiểm tra và cập nhật phần mềm tự động"
            className={`relative flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium transition ${
              updateAvailable
                ? 'border border-amber-400/60 bg-amber-500/20 text-amber-200 animate-pulse'
                : 'border border-slate-700 bg-slate-800/80 text-slate-200 hover:bg-slate-700'
            }`}
          >
            <ArrowUpCircle className={`h-3.5 w-3.5 ${updateAvailable ? 'text-amber-300' : 'text-sky-400'}`} />
            <span className="hidden md:inline">
              {updateAvailable && updateVersion ? `Cập nhật v${updateVersion}` : 'Cập nhật'}
            </span>
          </button>

          <button
            onClick={onOpenSettings}
            title="Cài đặt Gemini AI, Bản quyền NTQ TECH & Desktop"
            className={`flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium transition ${
              hasApiKey
                ? 'border border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                : 'border border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
            }`}
          >
            <Settings className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{hasApiKey ? 'AI Sẵn sàng' : 'Cài đặt / Key'}</span>
          </button>
        </div>
      </div>

      {/* Row 2: GeoGebra-style Grouped Toolstrip */}
      <div ref={stripRef} className="flex flex-wrap items-center gap-1.5 border-t border-slate-800/80 bg-slate-950/60 px-3 py-1.5">
        {dimension === '2d' ? (
          TOOL_GROUPS_2D.map((grp) => {
            const activeItem = grp.items.find((it) => it.id === tool2d) ?? grp.items[0];
            const isGroupActive = grp.items.some((it) => it.id === tool2d);
            const isOpen = openGroup === grp.groupId;

            return (
              <div key={grp.groupId} className="relative">
                <div
                  className={`flex items-center rounded-lg border transition ${
                    isGroupActive
                      ? 'border-sky-500/60 bg-sky-500/15 text-sky-200 shadow-sm shadow-sky-500/10'
                      : 'border-slate-800 bg-slate-900/90 text-slate-300 hover:border-slate-700 hover:text-white'
                  }`}
                >
                  <button
                    onClick={() => {
                      onChangeTool2d(activeItem.id);
                      setOpenGroup(null);
                    }}
                    title={`${grp.groupLabel}: ${activeItem.label}`}
                    className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium"
                  >
                    {activeItem.icon}
                    <span>{activeItem.label}</span>
                  </button>
                  <button
                    onClick={() => setOpenGroup(isOpen ? null : grp.groupId)}
                    title={`Mở nhóm ${grp.groupLabel}`}
                    className="border-l border-slate-800/80 px-1.5 py-1.5 text-slate-400 hover:text-white"
                  >
                    <ChevronDown className={`h-3.5 w-3.5 transition ${isOpen ? 'rotate-180' : ''}`} />
                  </button>
                </div>

                {isOpen && (
                  <div className="absolute left-0 top-full z-50 mt-1.5 w-60 rounded-xl border border-slate-700/80 bg-slate-900 p-1.5 shadow-2xl">
                    <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      {grp.groupLabel}
                    </div>
                    {grp.items.map((item) => (
                      <button
                        key={item.id}
                        onClick={() => {
                          onChangeTool2d(item.id);
                          setOpenGroup(null);
                        }}
                        className={`flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition ${
                          tool2d === item.id
                            ? 'bg-sky-500/20 text-sky-200'
                            : 'text-slate-200 hover:bg-slate-800'
                        }`}
                      >
                        <div className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded bg-slate-800 text-sky-400">
                          {item.icon}
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold">{item.label}</div>
                          <div className="text-[10px] text-slate-400">{item.desc}</div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })
        ) : (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs font-medium text-slate-400">Dựng nhanh khối 3D:</span>
            {[
              { id: 'pyramid_sq' as const, label: 'Chóp S.ABCD' },
              { id: 'pyramid_tri' as const, label: 'Chóp S.ABC' },
              { id: 'prism' as const, label: "Lăng trụ ABC.A'B'C'" },
              { id: 'cone' as const, label: 'Hình nón' },
              { id: 'cylinder' as const, label: 'Hình trụ' },
              { id: 'sphere' as const, label: 'Mặt cầu' },
            ].map((item) => (
              <button
                key={item.id}
                onClick={() => onQuick3DPreset(item.id)}
                className="shrink-0 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-300 hover:border-indigo-500/50 hover:bg-indigo-500/15 hover:text-indigo-200"
              >
                {item.label}
              </button>
            ))}
          </div>
        )}
      </div>
      <DownloadAppModal open={downloadModalOpen} onClose={() => setDownloadModalOpen(false)} />
    </header>
  );
};
