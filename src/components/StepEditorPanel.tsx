import React, { useState } from 'react';
import { Code2, Cpu, Plus, Sparkles, Trash2, Wrench } from 'lucide-react';
import { commandsToDsl, compileDslToPlan, describeCommandVN } from '../parser/dslParser';
import { compilePlanCommands } from '../parser/planBuilder';
import { ConstructionPlan, PlanCommand } from '../parser/types';

type QuickAddKind =
  | 'triangle'
  | 'circle_diam'
  | 'on_circle'
  | 'midpoint'
  | 'altitude'
  | 'parallel'
  | 'intersect_lines'
  | 'intersect_circle'
  | 'tangent'
  | 'segment';

interface StepEditorPanelProps {
  dimension: '2d' | '3d';
  problemText: string;
  planCommands: PlanCommand[];
  onApplyPlan: (plan: ConstructionPlan) => void;
  onTranslateWithAI: () => Promise<{ dslText: string } | null>;
  isLoadingAI: boolean;
}

export const StepEditorPanel: React.FC<StepEditorPanelProps> = ({
  dimension,
  problemText,
  planCommands,
  onApplyPlan,
  onTranslateWithAI,
  isLoadingAI,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [showDsl, setShowDsl] = useState(false);
  const [dslText, setDslText] = useState('');

  const [addKind, setAddKind] = useState<QuickAddKind>('intersect_lines');
  const [p1, setP1] = useState('L');
  const [p2, setP2] = useState('O');
  const [p3, setP3] = useState('M');
  const [p4, setP4] = useState('A');
  const [p5, setP5] = useState('B');
  const [numVal, setNumVal] = useState('45');

  const rebuild = (nextCmds: PlanCommand[]) => {
    const plan = compilePlanCommands(dimension, 'Chỉnh bước thủ công (GeoSketch)', problemText, nextCmds, 'manual', []);
    onApplyPlan(plan);
  };

  const handleDeleteCmd = (idx: number) => {
    const next = planCommands.filter((_, i) => i !== idx);
    rebuild(next);
  };

  const u = (v: string) => v.trim().toUpperCase();

  const handleQuickAdd = () => {
    const a = u(p1);
    const b = u(p2);
    const c = u(p3);
    const d = u(p4);
    const e = u(p5);
    let added: PlanCommand[] = [];

    switch (addKind) {
      case 'triangle':
        if (a && b && c) added = [{ cmd: 'triangle2d', labels: [a, b, c], variant: 'acute' }];
        break;
      case 'circle_diam':
        if (a && b && c) added = [{ cmd: 'circle2d', center: a, diameter: [b, c] }];
        break;
      case 'on_circle':
        if (a && b) added = [{ cmd: 'point_on_circle2d', label: a, circleCenter: b, angleDeg: Number(numVal) || 45 }];
        break;
      case 'midpoint':
        if (a && b && c) added = [{ cmd: 'midpoint2d', label: a, p1: b, p2: c }];
        break;
      case 'altitude':
        if (a && b && c && d) added = [{ cmd: 'altitude2d', foot: a, from: b, to: [c, d] }];
        break;
      case 'parallel':
        if (a && b && c) added = [{ cmd: 'parallel2d', through: a, to: [b, c] }];
        break;
      case 'intersect_lines':
        if (a && b && c && d && e) {
          added = [
            { cmd: 'intersect2d', label: a, obj1: { kind: 'line', p1: b, p2: c }, obj2: { kind: 'line', p1: d, p2: e } },
            { cmd: 'segment2d', p1: b, p2: a },
            { cmd: 'segment2d', p1: d, p2: a },
          ];
        }
        break;
      case 'intersect_circle':
        if (a && b && c && d) {
          added = [
            { cmd: 'intersect2d', label: a, obj1: { kind: 'line', p1: b, p2: c }, obj2: { kind: 'circle', center: d }, excludeLabel: e || undefined },
          ];
        }
        break;
      case 'tangent':
        if (a && b) added = [{ cmd: 'tangent2d', from: a, circleCenter: b, touchPoints: c && d ? [c, d] : undefined }];
        break;
      case 'segment':
        if (a && b) added = [{ cmd: 'segment2d', p1: a, p2: b }];
        break;
    }

    if (added.length > 0) {
      rebuild([...planCommands, ...added]);
    }
  };

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950/75 p-2.5">
      <button
        type="button"
        onClick={() => {
          const next = !expanded;
          setExpanded(next);
          if (next) setDslText(commandsToDsl(planCommands));
        }}
        className="flex w-full items-center justify-between text-left text-[11px] font-bold text-slate-200 hover:text-sky-300"
      >
        <span className="flex items-center gap-1.5">
          <Wrench className="h-3.5 w-3.5 text-sky-400" />
          <span>Chỉnh từng bước &amp; Lệnh DSL ({planCommands.length} bước)</span>
        </span>
        <span className="text-[10px] text-slate-400">{expanded ? 'Thu gọn ▲' : 'Mở rộng ▼'}</span>
      </button>

      {expanded && (
        <div className="mt-2.5 space-y-2.5">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={isLoadingAI || !problemText.trim()}
              onClick={async () => {
                const res = await onTranslateWithAI();
                if (res?.dslText) {
                  setDslText(res.dslText);
                  setShowDsl(true);
                }
              }}
              className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-gradient-to-r from-indigo-500 to-purple-600 px-2 py-1.5 text-[11px] font-bold text-white hover:brightness-110 disabled:opacity-45"
            >
              <Sparkles className="h-3 w-3" />
              <span>{isLoadingAI ? 'AI đang dịch...' : 'AI Dịch đề → Lệnh DSL'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setDslText(commandsToDsl(planCommands));
                setShowDsl((v) => !v);
              }}
              className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-[11px] font-semibold text-slate-300 hover:text-white"
            >
              <Code2 className="h-3 w-3" />
              <span>{showDsl ? 'Danh sách' : 'Mã DSL'}</span>
            </button>
          </div>

          {showDsl ? (
            <div className="space-y-1.5">
              <textarea
                value={dslText}
                onChange={(e) => setDslText(e.target.value)}
                rows={5}
                placeholder={'PERP_DIAMETERS(O, A, B, C, D)\nON_ARC(M, O, B, C)\nINTERSECT(N, A, M, C, D)'}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 p-2 font-mono text-[11px] text-sky-200 outline-none focus:border-sky-500"
              />
              <button
                type="button"
                onClick={() => onApplyPlan(compileDslToPlan(dslText, problemText, 'manual'))}
                className="flex w-full items-center justify-center gap-1 rounded-lg bg-sky-500 px-2.5 py-1.5 text-[11px] font-bold text-slate-950 hover:bg-sky-400"
              >
                <Cpu className="h-3.5 w-3.5" />
                <span>Chạy lệnh DSL &amp; Vẽ</span>
              </button>
            </div>
          ) : (
            <>
              <div className="max-h-36 space-y-1 overflow-y-auto pr-0.5">
                {planCommands.map((cmd, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between gap-1.5 rounded border border-slate-800 bg-slate-900/90 px-2 py-1 text-[11px]"
                  >
                    <span className="truncate text-slate-200">
                      <strong className="text-sky-400">{idx + 1}.</strong> {describeCommandVN(cmd)}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleDeleteCmd(idx)}
                      className="shrink-0 text-slate-500 hover:text-rose-400"
                      title="Xóa bước này"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>

              {/* Quick + Add Step builder */}
              <div className="space-y-1.5 rounded-lg border border-slate-800 bg-slate-900/60 p-2">
                <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                  + Thêm bước bổ sung (GeoGebra)
                </div>
                <select
                  value={addKind}
                  onChange={(e) => setAddKind(e.target.value as QuickAddKind)}
                  className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-white outline-none"
                >
                  <option value="intersect_lines">Giao điểm 2 đường (VD: L = O,K ∩ A,M)</option>
                  <option value="altitude">Hạ vuông góc từ điểm xuống đoạn (VD: I ⊥ A,M từ C)</option>
                  <option value="midpoint">Trung điểm (M của A, B)</option>
                  <option value="on_circle">Điểm trên đường tròn (M trên (O), góc°)</option>
                  <option value="parallel">Qua P kẻ song song với A, B</option>
                  <option value="intersect_circle">Giao điểm đường &amp; tròn (E = A,D ∩ (O))</option>
                  <option value="tangent">Tiếp tuyến từ M tới (O)</option>
                  <option value="segment">Nối đoạn thẳng (A, B)</option>
                  <option value="triangle">Tam giác (A, B, C)</option>
                  <option value="circle_diam">Đường tròn (O) đường kính (A, B)</option>
                </select>
                <div className="flex flex-wrap gap-1">
                  <input value={p1} onChange={(e) => setP1(e.target.value)} maxLength={3} placeholder="Đ1" className="w-10 rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-center font-mono text-[11px] text-white" />
                  <input value={p2} onChange={(e) => setP2(e.target.value)} maxLength={3} placeholder="Đ2" className="w-10 rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-center font-mono text-[11px] text-white" />
                  {addKind !== 'segment' && addKind !== 'on_circle' && (
                    <input value={p3} onChange={(e) => setP3(e.target.value)} maxLength={3} placeholder="Đ3" className="w-10 rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-center font-mono text-[11px] text-white" />
                  )}
                  {(addKind === 'altitude' || addKind === 'intersect_lines' || addKind === 'intersect_circle' || addKind === 'tangent') && (
                    <input value={p4} onChange={(e) => setP4(e.target.value)} maxLength={3} placeholder="Đ4" className="w-10 rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-center font-mono text-[11px] text-white" />
                  )}
                  {(addKind === 'intersect_lines' || addKind === 'intersect_circle') && (
                    <input value={p5} onChange={(e) => setP5(e.target.value)} maxLength={3} placeholder="Đ5" className="w-10 rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-center font-mono text-[11px] text-white" />
                  )}
                  {addKind === 'on_circle' && (
                    <input value={numVal} onChange={(e) => setNumVal(e.target.value)} maxLength={4} placeholder="Góc°" className="w-12 rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-center font-mono text-[11px] text-white" />
                  )}
                  <button
                    type="button"
                    onClick={handleQuickAdd}
                    className="ml-auto inline-flex items-center gap-1 rounded bg-emerald-500 px-2.5 py-1 text-[11px] font-bold text-slate-950 hover:bg-emerald-400"
                  >
                    <Plus className="h-3 w-3" />
                    <span>Thêm</span>
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};
