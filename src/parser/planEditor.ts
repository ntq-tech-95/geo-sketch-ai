import { compilePlanCommands } from './planBuilder';
import { ConstructionPlan, PlanCommand } from './types';

export interface QuickEditResult {
  commands: PlanCommand[];
  summary: string;
}

function normCommandText(raw: string): string {
  return raw
    .trim()
    .replace(/[⊥┴]/g, ' vuông góc với ')
    .replace(/[∥⫽]/g, ' song song với ')
    .replace(/\s+/g, ' ')
    .replace(
      /(^|[^A-Za-zÀ-ỹ])([A-ZĐÂĂÊÔƠƯ][a-zàáảãạâầấẩẫậăằắẳẵặđèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵ]+)/g,
      (_, pre: string, word: string) => `${pre}${word.toLowerCase()}`
    );
}

/**
 * Deterministic instant (<5ms) natural-language quick editor operating directly
 * on the current figure's PlanCommand[] without redrawing from scratch.
 * Returns null if the request is free-form and should be handled by AI.
 */
export function applyQuickEditOffline(
  rawInstruction: string,
  currentCommands: PlanCommand[],
  dimension: '2d' | '3d'
): QuickEditResult | null {
  const text = normCommandText(rawInstruction);
  if (!text) return null;
  const cmds = currentCommands.map((c) => ({ ...c })) as PlanCommand[];

  // 1. Delete last step or numbered step: "xóa bước cuối", "bỏ bước 3"
  if (/(?:xóa|bỏ|hủy)\s+bước\s+(?:cuối|vừa\s+rồi)/.test(text)) {
    if (cmds.length === 0) return null;
    cmds.pop();
    return { commands: cmds, summary: 'Đã xóa bước dựng cuối cùng.' };
  }
  const delIdxM = text.match(/(?:xóa|bỏ)\s+bước\s+(\d+)/);
  if (delIdxM) {
    const idx = Number(delIdxM[1]) - 1;
    if (idx >= 0 && idx < cmds.length) {
      cmds.splice(idx, 1);
      return { commands: cmds, summary: `Đã xóa bước số ${idx + 1}.` };
    }
  }

  // 2. Delete segment: "xóa đoạn AC", "bỏ cạnh OM"
  const delSegM = text.match(/(?:xóa|bỏ|ẩn)\s+(?:đoạn(?:\s+thẳng)?|cạnh|đường(?:\s+thẳng)?)\s+([A-Z])([A-Z])/);
  if (delSegM) {
    const a = delSegM[1];
    const b = delSegM[2];
    const filtered = cmds.filter((c) => {
      if (c.cmd === 'segment2d' || c.cmd === 'line2d' || c.cmd === 'segment3d') {
        return !((c.p1 === a && c.p2 === b) || (c.p1 === b && c.p2 === a));
      }
      if (c.cmd === 'altitude2d') {
        return !((c.from === a && c.foot === b) || (c.from === b && c.foot === a));
      }
      return true;
    });
    if (filtered.length !== cmds.length) {
      return { commands: filtered, summary: `Đã xóa đoạn/đường ${a}${b}.` };
    }
  }

  // 3. Delete point: "xóa điểm G", "bỏ điểm H"
  const delPtM = text.match(/(?:xóa|bỏ|ẩn)\s+điểm\s+([A-Z]'?)/);
  if (delPtM) {
    const p = delPtM[1];
    const filtered = cmds.filter((c) => {
      if ('label' in c && c.label === p) return false;
      if ('foot' in c && c.foot === p) return false;
      if ((c.cmd === 'segment2d' || c.cmd === 'segment3d') && (c.p1 === p || c.p2 === p)) return false;
      return true;
    });
    if (filtered.length !== cmds.length) {
      return { commands: filtered, summary: `Đã xóa điểm ${p} và các nét gắn với ${p}.` };
    }
  }

  // 4. Change triangle right/isosceles/equilateral/acute vertex: "đổi góc vuông sang B", "vuông tại C", "cân tại A"
  const rightVertM = text.match(/(?:đổi\s+góc\s+vuông\s+(?:sang|về|tại)|vuông\s+tại)\s+([A-Z])/);
  const isoVertM = text.match(/(?:đổi\s+thành\s+)?cân\s+tại\s+([A-Z])/);
  if (dimension === '2d' && (rightVertM || isoVertM || /tam\s+giác\s+(?:đều|nhọn)/.test(text))) {
    const triIdx = cmds.findIndex((c) => c.cmd === 'triangle2d');
    if (triIdx !== -1) {
      const tri = cmds[triIdx] as Extract<PlanCommand, { cmd: 'triangle2d' }>;
      const verts = [...tri.labels] as [string, string, string];
      if (rightVertM) {
        const v = rightVertM[1];
        const others = verts.filter((x) => x !== v);
        if (others.length === 2) {
          cmds[triIdx] = { ...tri, labels: [v, others[0], others[1]], variant: 'right_at_first' };
          return { commands: cmds, summary: `Đã đổi tam giác sang vuông tại ${v}.` };
        }
      } else if (isoVertM) {
        const v = isoVertM[1];
        const others = verts.filter((x) => x !== v);
        if (others.length === 2) {
          cmds[triIdx] = { ...tri, labels: [v, others[0], others[1]], variant: 'isosceles' };
          return { commands: cmds, summary: `Đã đổi tam giác sang cân tại ${v}.` };
        }
      } else if (/tam\s+giác\s+đều/.test(text)) {
        cmds[triIdx] = { ...tri, variant: 'equilateral' };
        return { commands: cmds, summary: 'Đã đổi sang tam giác đều.' };
      } else if (/tam\s+giác\s+nhọn/.test(text)) {
        cmds[triIdx] = { ...tri, variant: 'acute' };
        return { commands: cmds, summary: 'Đã đổi sang tam giác nhọn.' };
      }
    }
  }

  // 5. Flip parallelogram diagonal slant: "đảo hình bình hành", "BD > AC", "AC > BD"
  if (dimension === '2d' && /đảo\s+hình\s+bình\s+hành|BD\s*(?:>|lớn\s+hơn)\s*AC|AC\s*(?:>|lớn\s+hơn)\s*BD/.test(text)) {
    const qIdx = cmds.findIndex((c) => c.cmd === 'quad2d' && c.variant === 'parallelogram');
    if (qIdx !== -1) {
      const q = cmds[qIdx] as Extract<PlanCommand, { cmd: 'quad2d' }>;
      const nextObtuse = /BD\s*(?:>|lớn\s+hơn)\s*AC/.test(text)
        ? true
        : /AC\s*(?:>|lớn\s+hơn)\s*BD/.test(text)
          ? false
          : !q.obtuseFirst;
      cmds[qIdx] = { ...q, obtuseFirst: nextObtuse };
      return {
        commands: cmds,
        summary: nextObtuse ? 'Đã đổi hướng hình bình hành (BD > AC).' : 'Đã đổi hướng hình bình hành (AC > BD).',
      };
    }
  }

  // 6. Move point on circle: "chuyển M sang cung lớn", "đổi M sang góc 120"
  const moveCircM = text.match(/(?:chuyển|đổi|xoay|dịch)\s+(?:điểm\s+)?([A-Z])\s+(?:sang|tới|thành|về)?\s*(?:góc\s*(-?\d+)|cung\s+(lớn|nhỏ))/);
  if (dimension === '2d' && moveCircM) {
    const lbl = moveCircM[1];
    const pIdx = cmds.findIndex((c) => c.cmd === 'point_on_circle2d' && c.label === lbl);
    if (pIdx !== -1) {
      const pc = cmds[pIdx] as Extract<PlanCommand, { cmd: 'point_on_circle2d' }>;
      const nextAngle = moveCircM[2] !== undefined ? Number(moveCircM[2]) : pc.angleDeg + 180;
      cmds[pIdx] = { ...pc, angleDeg: nextAngle };
      return { commands: cmds, summary: `Đã di chuyển điểm ${lbl} trên (${pc.circleCenter}) tới góc ${Math.round(nextAngle)}°.` };
    }
  }

  // 7. Add segments: "nối thêm AC, OM", "vẽ đoạn DE nét đứt"
  const addSegM = text.match(/(?:nối|vẽ|thêm)\s+(?:thêm\s+)?(?:đoạn(?:\s+thẳng)?\s+|cạnh\s+)?([A-Z]{2}(?:\s*[,và]+\s*[A-Z]{2})*)/);
  if (addSegM) {
    const pairs = addSegM[1].match(/[A-Z]{2}/g) ?? [];
    const dashed = /nét\s+đứt|đứt/.test(text);
    if (pairs.length > 0) {
      for (const pair of pairs) {
        if (dimension === '2d') {
          cmds.push({ cmd: 'segment2d', p1: pair[0], p2: pair[1], dashed });
        } else {
          cmds.push({ cmd: 'segment3d', p1: pair[0], p2: pair[1], dashed: dashed ? 'always' : 'auto' });
        }
      }
      return { commands: cmds, summary: `Đã nối thêm đoạn ${pairs.join(', ')}.` };
    }
  }

  // 8. Add midpoint: "thêm trung điểm K của BC", "lấy M là trung điểm AB"
  const addMidM =
    text.match(/(?:thêm|lấy|gọi|vẽ)\s+([A-Z])\s+(?:là\s+)?trung\s+điểm\s+(?:của\s+)?(?:đoạn\s+|cạnh\s+)?([A-Z])([A-Z])/) ||
    text.match(/(?:thêm|lấy|gọi|vẽ)\s+trung\s+điểm\s+([A-Z])\s+(?:của\s+)?(?:đoạn\s+|cạnh\s+)?([A-Z])([A-Z])/);
  if (addMidM) {
    const [, lbl, a, b] = addMidM;
    cmds.push(dimension === '2d' ? { cmd: 'midpoint2d', label: lbl, p1: a, p2: b } : { cmd: 'midpoint3d', label: lbl, p1: a, p2: b });
    return { commands: cmds, summary: `Đã thêm trung điểm ${lbl} của ${a}${b}.` };
  }

  // 9. Add altitude / perpendicular: "kẻ AH vuông góc BC", "hạ EF vuông góc BC"
  const addAltM = text.match(/(?:thêm|kẻ|hạ|vẽ)\s+(?:đường\s+cao\s+)?([A-Z])([A-Z])\s+vuông\s+góc\s+(?:với\s+)?([A-Z])([A-Z])/);
  if (dimension === '2d' && addAltM) {
    const [, from, foot, b, c] = addAltM;
    cmds.push({ cmd: 'altitude2d', from, foot, to: [b, c] });
    return { commands: cmds, summary: `Đã hạ ${from}${foot} ⊥ ${b}${c}.` };
  }

  // 10. Add parallel line: "qua M kẻ song song BC"
  const addParM = text.match(/(?:qua|từ)\s+(?:điểm\s+)?([A-Z]).*?song\s+song\s+(?:với\s+)?(?:đoạn\s+|cạnh\s+|đường\s+thẳng\s+)?([A-Z])([A-Z])/);
  if (dimension === '2d' && addParM) {
    const [, through, a, b] = addParM;
    cmds.push({ cmd: 'parallel2d', through, to: [a, b] });
    return { commands: cmds, summary: `Đã kẻ đường thẳng qua ${through} song song với ${a}${b}.` };
  }

  // 11. Add line intersection: "giao điểm P của AM và BC", "AM cắt BC tại P", "AF và BE cắt nhau tại O"
  const addIntM =
    text.match(/(?:thêm\s+)?(?:giao\s+điểm\s+)?([A-Z])\s+(?:là\s+giao\s+điểm\s+)?(?:của\s+)?([A-Z])([A-Z])\s+(?:và|với)\s+([A-Z])([A-Z])/) ||
    text.match(/([A-Z])([A-Z])\s+cắt\s+([A-Z])([A-Z])\s+(?:tại|ở)\s+([A-Z])/) ||
    text.match(/([A-Z])([A-Z])\s+(?:và|với)\s+([A-Z])([A-Z])\s+cắt\s+nhau\s+(?:tại|ở)\s+([A-Z])/);
  if (dimension === '2d' && addIntM) {
    let lbl: string, a1: string, a2: string, b1: string, b2: string;
    if (/giao\s+điểm/.test(text) && !/cắt/.test(text)) {
      [, lbl, a1, a2, b1, b2] = addIntM;
    } else {
      [, a1, a2, b1, b2, lbl] = addIntM;
    }
    cmds.push({
      cmd: 'intersect2d',
      label: lbl,
      obj1: { kind: 'line', p1: a1, p2: a2 },
      obj2: { kind: 'line', p1: b1, p2: b2 },
    });
    cmds.push({ cmd: 'segment2d', p1: a1, p2: a2 });
    cmds.push({ cmd: 'segment2d', p1: b1, p2: b2 });
    return { commands: cmds, summary: `Đã thêm giao điểm ${lbl} = ${a1}${a2} ∩ ${b1}${b2}.` };
  }

  // 12. Add point on segment: "lấy M trên AC", "thêm điểm M thuộc BC"
  const addOnSegM = text.match(/(?:thêm|lấy|đặt)\s+(?:điểm\s+)?([A-Z])\s+(?:trên|thuộc)\s+(?:cạnh\s+|đoạn\s+)?([A-Z])([A-Z])/);
  if (dimension === '2d' && addOnSegM) {
    const [, lbl, a, b] = addOnSegM;
    cmds.push({ cmd: 'ratio2d', label: lbl, p1: a, p2: b, t: 0.42 });
    return { commands: cmds, summary: `Đã đặt điểm ${lbl} trên đoạn ${a}${b}.` };
  }

  // 13. Add or update segment length/label: "ghi 6 cm lên AB", "ký hiệu AB = 6 cm", "AB = 6 cm"
  const segLabelM =
    rawInstruction.trim().match(/^(?:ghi|thêm|đặt|ký\s+hiệu|ki\s+hieu|nhãn|độ\s+dài)\s+(?:độ\s+dài\s+|nhãn\s+)?(.+?)\s+(?:lên|trên|cho)\s+(?:cạnh\s+|đoạn\s+)?([A-Z])([A-Z])$/i) ||
    rawInstruction.trim().match(/^(?:ghi|thêm|đặt|ký\s+hiệu|ki\s+hieu|độ\s+dài)?\s*(?:cạnh\s+|đoạn\s+)?([A-Z])([A-Z])\s*=\s*(.+)$/i);
  if (dimension === '2d' && segLabelM) {
    const isPrefixForm = /(?:lên|trên|cho)\s+(?:cạnh\s+|đoạn\s+)?[A-Z]{2}$/i.test(rawInstruction.trim());
    const a = (isPrefixForm ? segLabelM[2] : segLabelM[1]).toUpperCase();
    const b = (isPrefixForm ? segLabelM[3] : segLabelM[2]).toUpperCase();
    const labelText = (isPrefixForm ? segLabelM[1] : segLabelM[3]).replace(/^["']|["']$/g, '').trim();
    if (labelText && a !== b) {
      const idx = cmds.findIndex(
        (c) =>
          c.cmd === 'label2d' &&
          c.onSegment &&
          ((c.onSegment[0] === a && c.onSegment[1] === b) || (c.onSegment[0] === b && c.onSegment[1] === a))
      );
      if (idx >= 0) {
        cmds[idx] = { cmd: 'label2d', onSegment: [a, b], text: labelText };
      } else {
        cmds.push({ cmd: 'label2d', onSegment: [a, b], text: labelText });
      }
      return { commands: cmds, summary: `Đã ghi "${labelText}" lên đoạn ${a}${b}.` };
    }
  }

  // 14. Add free text annotation: "ghi chữ Tam giác vuông", "thêm text S = 24 cm²"
  const freeTextM = rawInstruction.trim().match(/^(?:ghi|viết|thêm)\s+(?:chữ|text|nhãn|ghi\s+chú)\s+(.+)$/i);
  if (dimension === '2d' && freeTextM) {
    const labelText = freeTextM[1].replace(/^["']|["']$/g, '').trim();
    if (labelText) {
      cmds.push({ cmd: 'label2d', text: labelText, pos: [0, 2.8] });
      return { commands: cmds, summary: `Đã thêm chữ "${labelText}" lên hình vẽ.` };
    }
  }

  // 15. Delete text/length label: "xóa nhãn AB", "xóa chữ 6 cm"
  const delLabelM = rawInstruction.trim().match(/^(?:xóa|bỏ)\s+(?:nhãn|chữ|text|ghi\s+chú|ký\s+hiệu|độ\s+dài)\s+(.+)$/i);
  if (dimension === '2d' && delLabelM) {
    const target = delLabelM[1].trim();
    const segPair = target.match(/^([A-Z])([A-Z])$/);
    const filtered = cmds.filter((c) => {
      if (c.cmd !== 'label2d') return true;
      if (segPair && c.onSegment) {
        return !((c.onSegment[0] === segPair[1] && c.onSegment[1] === segPair[2]) || (c.onSegment[0] === segPair[2] && c.onSegment[1] === segPair[1]));
      }
      return c.text.toLowerCase() !== target.toLowerCase();
    });
    if (filtered.length !== cmds.length) {
      return { commands: filtered, summary: `Đã xóa nhãn "${target}".` };
    }
  }

  return null;
}

export function rebuildPlanFromQuickEdit(
  dimension: '2d' | '3d',
  problemText: string,
  commands: PlanCommand[],
  summary: string
): ConstructionPlan {
  return compilePlanCommands(dimension, `Đã chỉnh: ${summary}`, problemText, commands, 'manual', []);
}
