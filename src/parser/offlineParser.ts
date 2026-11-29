import { dist, distPointToLine, distPointToSegment, dot, normalize, sub } from '../engine2d/math';
import { evaluateScene2D } from '../engine2d/solver';
import { normalizeDocumentMathText } from './fileImporter';
import { compilePlanCommands } from './planBuilder';
import { ConstructionPlan, PlanCommand } from './types';

function normalizeVN(text: string): string {
  const cleanedLatex = text
    .replace(/\\displaystyle\s*/g, '')
    .replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, '$1/$2')
    .replace(/\\(?:widehat|hat)\{([^{}]+)\}/g, 'góc $1')
    .replace(/\\angle\s*/g, 'góc ')
    .replace(/\\(?:triangle|Delta)\s*/g, 'tam giác ')
    .replace(/\\perp\s*/g, ' vuông góc với ')
    .replace(/\\parallel\s*/g, ' song song với ')
    .replace(/\\sim\b/g, ' đồng dạng ')
    .replace(/(\d+)\s*\^\s*\{?\s*(?:\\circ|[0o°])\s*\}?/g, '$1 độ ')
    .replace(/\\(?:sin|cos|tan|cot)\b/g, (m) => m.slice(1))
    .replace(/\\(?:left|right)\b/g, '')
    .replace(/\\([()[\]])/g, '')
    .replace(/\$/g, '');

  return normalizeDocumentMathText(cleanedLatex)
    .replace(/(\d+)\s*\^\s*[0o°]\b/g, '$1 độ ')
    .replace(/\s*,\s*([A-Z])/g, ', $1')
    .replace(/\bA4([A-Z]{2})\b/g, 'tam giác A$1')
    .replace(/\bAA([B-Z][A-Z])\b/g, 'tam giác A$1')
    .replace(/[Δ∆]\s*([A-Z]{3})\b/g, 'tam giác $1')
    .replace(/\btam\s+giac\b/gi, 'tam giác')
    .replace(/\bvuong\s+tai\b/gi, 'vuông tại')
    .replace(/\bcan\s+tai\b/gi, 'cân tại')
    .replace(/\bvuong\s+can\b/gi, 'vuông cân')
    .replace(/\bvuong\s+goc\b/gi, 'vuông góc')
    .replace(/\bduong\s+cao\b/gi, 'đường cao')
    .replace(/\bduong\s+tron\b/gi, 'đường tròn')
    .replace(/\bduong\s+kinh\b/gi, 'đường kính')
    .replace(/\bnoi\s+tiep\b/gi, 'nội tiếp')
    .replace(/\bngoai\s+tiep\b/gi, 'ngoại tiếp')
    .replace(/\btiep\s+tuyen\b/gi, 'tiếp tuyến')
    .replace(/\btrung\s+diem\b/gi, 'trung điểm')
    .replace(/\btrung\s+tuy[eêéèẽẹẻ]n\b/gi, 'trung tuyến')
    .replace(/\btruc\s+tam\b/gi, 'trực tâm')
    .replace(/\btrong\s+tam\b/gi, 'trọng tâm')
    .replace(/\bhinh\s+chop\b/gi, 'hình chóp')
    .replace(/\bhinh\s+vuong\b/gi, 'hình vuông')
    .replace(/\bhinh\s+chu\s+nhat\b/gi, 'hình chữ nhật')
    .replace(/\bhinh\s+binh\s+hanh\b/gi, 'hình bình hành')
    .replace(/\bhinh\s+thoi\b/gi, 'hình thoi')
    .replace(/\blang\s+tru\b/gi, 'lăng trụ')
    .replace(/\btu\s+dien\b/gi, 'tứ diện')
    .replace(/\bmat\s+phang\b/gi, 'mặt phẳng')
    .replace(/\bthiet\s+dien\b/gi, 'thiết diện')
    .replace(/\bsong\s+song\b/gi, 'song song')
    .replace(/\bdoi\s+xung\b/gi, 'đối xứng')
    .replace(/\bhinh\s+chieu\b/gi, 'hình chiếu')
    .replace(/\bcat\s+nhau\s+tai\b/gi, 'cắt nhau tại')
    .replace(/\bday\s+la\b/gi, 'đáy là')
    .replace(/\bla\s+(trung|hình|tam|trực|trọng|đường|giao|tâm)/gi, 'là $1')
    .replace(/\btai\b/gi, 'tại')
    .replace(/\bcua\b/gi, 'của')
    .replace(/\bvoi\b/gi, 'với')
    // Lowercase Vietnamese Title-Case words (e.g., "Qua", "Cho", "Đường") so uppercase [A-Z] point patterns never match Vietnamese syllables under case-insensitive flags
    .replace(
      /(^|[^A-Za-zÀ-ỹ])([A-ZĐÂĂÊÔƠƯ][a-zàáảãạâầấẩẫậăằắẳẵặđèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵ]+)/g,
      (_, pre: string, word: string) => `${pre}${word.toLowerCase()}`
    );
}

function splitClauses(text: string): string[] {
  // Do not split on dots inside solid notations like S.ABCD or ABC.A'B'C'
  return text
    .split(/\.(?=\s|$)|[;\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function detect3D(lower: string, raw: string): boolean {
  if (
    /hình chóp|tứ diện|lăng trụ|hình hộp|lập phương|hình nón|hình trụ|mặt cầu|thiết diện|mặt phẳng\s*\([a-z0-9']{3,4}\)/i.test(
      lower
    )
  ) {
    return true;
  }
  if (/\b[A-Z]\.[A-Z]{3,4}\b/.test(raw) || /\b[A-Z]{3,4}\.[A-Z]'[A-Z]'[A-Z]'/.test(raw)) {
    return true;
  }
  return false;
}

function extractPointChars(str: string): string[] {
  const matches = str.match(/[A-Z][0-9']*/g);
  return matches ?? [];
}

function parse2DProblem(raw: string): ConstructionPlan {
  const text = normalizeVN(raw);
  const clauses = splitClauses(text);
  const commands: PlanCommand[] = [];
  const warnings: string[] = [];

  const knownPoints = new Set<string>();
  const drawnSegments = new Set<string>();
  let mainTriangle: [string, string, string] | null = null;
  let mainCircleCenter: string | null = null;
  let lastCenterCandidate: string | null = null;
  const circlePointAngles = new Map<string, number>();

  const registerPoints = (pts: string[]) => pts.forEach((p) => knownPoints.add(p));
  const segKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const hasSeg = (a: string, b: string) => drawnSegments.has(segKey(a, b));
  const markSeg = (a: string, b: string) => drawnSegments.add(segKey(a, b));
  const emitSegment = (
    p1: string,
    p2: string,
    opts?: { dashed?: boolean; color?: string; stepTitle?: string; explanation?: string }
  ) => {
    if (p1 === p2 || hasSeg(p1, p2)) return;
    markSeg(p1, p2);
    commands.push({ cmd: 'segment2d', p1, p2, ...opts });
  };

  const findEdgeForPoint = (tri: [string, string, string], vertex: string): [string, string] | null => {
    const idx = tri.indexOf(vertex);
    if (idx === -1) return null;
    const others = tri.filter((_, i) => i !== idx);
    return [others[0], others[1]];
  };

  for (const clause of clauses) {
    const cl = clause.toLowerCase();

    // Ignore standalone sub-question markers & proof questions (unless followed by a geometric construction)
    if (
      (/^(?:chứng\s+minh|tính\s+|tìm\s+vị\s+trí|tìm\s+|gọi\s+s\s+là\s+diện\s+tích|cm:|vì\s+sao)/i.test(cl) ||
        /^[a-d]\)\s*(?:chứng\s+minh|tính|tìm)/i.test(cl)) &&
      !/gọi\s+[A-Z]|giao\s+điểm|kẻ\s+|vẽ\s+|hạ\s+|nối\s+[A-Z]{2}|hình\s+chiếu|trung\s+điểm|đối\s+xứng|cắt\s+.*(?:tại|ở)\s+[A-Z]/i.test(
        clause
      )
    ) {
      continue;
    }

    // 1. Triangle: "tam giác ABC (nhọn/vuông tại A/cân tại A/đều)" or "tam giác ABC (B = 90°)"
    const triMatch = clause.match(/tam\s+giác\s+(?:đều\s+|vuông\s+|cân\s+|nhọn\s+)?([A-Z])([A-Z])([A-Z])/);
    if (triMatch && !mainTriangle) {
      let [A, B, C] = [triMatch[1], triMatch[2], triMatch[3]];
      let variant: 'acute' | 'right_at_first' | 'isosceles' | 'equilateral' = 'acute';

      if (/tam\s+giác\s+đều|đều/.test(cl) && cl.indexOf('đều') > cl.indexOf('tam giác') - 1) {
        variant = 'equilateral';
      } else {
        const rightThree = clause.match(/(?:góc\s+)?([A-Z])([A-Z])([A-Z])\s*=\s*90\s*(?:độ|°)?/);
        const rightMatch =
          clause.match(/vuông(?:\s+cân)?\s+tại\s+([A-Z])/) ||
          clause.match(/\(\s*(?:góc\s+)?([A-Z])\s*=\s*90\s*(?:độ|°)?\s*\)/) ||
          clause.match(/(?:có|biết|với)\s+(?:góc\s+)?([A-Z])\s*=\s*90\s*(?:độ|°)?/);
        const isoMatch = clause.match(/cân\s+tại\s+([A-Z])/);
        if (rightThree) {
          variant = 'right_at_first';
          const v = rightThree[2].toUpperCase();
          const others = [A, B, C].filter((x) => x !== v);
          if (others.length === 2) [A, B, C] = [v, others[0], others[1]];
        } else if (rightMatch) {
          variant = 'right_at_first';
          const v = rightMatch[1].toUpperCase();
          const others = [A, B, C].filter((x) => x !== v);
          if (others.length === 2) [A, B, C] = [v, others[0], others[1]];
        } else if (isoMatch) {
          variant = 'isosceles';
          const v = isoMatch[1].toUpperCase();
          const others = [A, B, C].filter((x) => x !== v);
          if (others.length === 2) [A, B, C] = [v, others[0], others[1]];
        }
      }

      const inscMatch = clause.match(/nội\s+tiếp\s+(?:đường\s+tròn\s*)?\(([A-Z])\)/);
      mainTriangle = [A, B, C];
      const allThreeAlreadyPlaced = knownPoints.has(A) && knownPoints.has(B) && knownPoints.has(C);
      registerPoints([A, B, C]);

      if (allThreeAlreadyPlaced) {
        // Connect existing points (e.g. A, B, C already placed on circle (O)) without overwriting their circle coordinates
        emitSegment(A, B, { stepTitle: `Nối cạnh ${A}${B} của tam giác ${A}${B}${C}` });
        emitSegment(B, C, { stepTitle: `Nối cạnh ${B}${C} của tam giác ${A}${B}${C}` });
        emitSegment(C, A, { stepTitle: `Nối cạnh ${C}${A} của tam giác ${A}${B}${C}` });
      } else {
        markSeg(A, B);
        markSeg(B, C);
        markSeg(C, A);
        commands.push({
          cmd: 'triangle2d',
          labels: [A, B, C],
          variant,
        });
      }

      if (inscMatch) {
        const center = inscMatch[1];
        mainCircleCenter = center;
        registerPoints([center]);
        commands.push({
          cmd: 'circle2d',
          center,
          circumcircleOf: [A, B, C],
          stepTitle: `Dựng đường tròn (${center}) ngoại tiếp tam giác ${A}${B}${C}`,
          explanation: `Tìm giao điểm các đường trung trực để xác định tâm ${center} và vẽ đường tròn ngoại tiếp tam giác ${A}${B}${C}.`,
        });
      }
    }

    // 2. Circle standalone: "nửa đường tròn / đường tròn / vòng tròn (O, R)" + "hai đường kính AB và CD vuông góc với nhau"
    const circStandalone = clause.match(
      /(?:nửa\s+)?(?:đường|vòng)\s+tròn\s*(?:tâm\s*)?\(([A-Z])(?:\s*[;,]\s*[Rr0-9.]+)?\)|(?:nửa\s+)?(?:đường|vòng|hình)\s+tròn\s+tâm\s+([A-Z])/
    );
    const twoDiam = clause.match(
      /hai\s+đường\s+kính\s+([A-Z])([A-Z])\s*(?:và|,)\s*([A-Z])([A-Z])(?:\s+vuông\s+góc)?/
    );
    const circDiam = !twoDiam ? clause.match(/đường\s+kính\s+([A-Z])([A-Z])/) : null;
    const makeCenterCircle = !circStandalone && !circDiam && !twoDiam && /làm\s+tâm.*(?:đường|vòng|hình)\s+tròn/i.test(cl) && lastCenterCandidate;
    // Defer "vẽ đường tròn tâm I đi qua A" if this same clause defines I as a midpoint (so midpoint I is created first!)
    const deferredDerivedCircle =
      Boolean(circStandalone) && !twoDiam && !circDiam && /trung\s+điểm|đi\s+qua\s+[A-Z]/.test(clause) && knownPoints.size > 0;
    if ((circStandalone || circDiam || twoDiam || makeCenterCircle) && !deferredDerivedCircle && !mainCircleCenter && !/nội\s+tiếp/.test(cl)) {
      const center = circStandalone ? (circStandalone[1] || circStandalone[2]) : makeCenterCircle ? lastCenterCandidate! : 'O';
      mainCircleCenter = center;
      const centerAlreadyExists = knownPoints.has(center);
      registerPoints([center]);
      if (twoDiam) {
        const [, a, b, c, d] = twoDiam;
        registerPoints([a, b, c, d]);
        circlePointAngles.set(a, 180);
        circlePointAngles.set(b, 0);
        circlePointAngles.set(c, 90);
        circlePointAngles.set(d, -90);
        markSeg(a, b);
        markSeg(c, center);
        markSeg(center, d);
        markSeg(c, d);
        commands.push({
          cmd: 'circle2d',
          center,
          diameter: [a, b],
          stepTitle: `Dựng đường tròn (${center}) và đường kính ${a}${b}`,
          explanation: `Vẽ đường tròn tâm ${center} với đường kính ${a}${b} nằm ngang.`,
        });
        commands.push({
          cmd: 'point_on_circle2d',
          label: c,
          circleCenter: center,
          angleDeg: 90,
          stepTitle: `Xác định điểm ${c} của đường kính ${c}${d} ⊥ ${a}${b}`,
          explanation: `Đặt ${c} trên (${center}) sao cho ${center}${c} vuông góc với ${a}${b}.`,
        });
        commands.push({
          cmd: 'point_on_circle2d',
          label: d,
          circleCenter: center,
          angleDeg: -90,
          stepTitle: `Dựng đường kính ${c}${d} vuông góc với ${a}${b}`,
          explanation: `Lấy ${d} đối xứng với ${c} qua tâm ${center} và nối đoạn ${c}${d} vuông góc ${a}${b} tại ${center}.`,
        });
        commands.push({
          cmd: 'altitude2d',
          from: c,
          to: [a, b],
          foot: center,
          stepTitle: `Ký hiệu góc vuông ${c}${d} ⊥ ${a}${b} tại ${center}`,
          explanation: `Hai đường kính ${a}${b} và ${c}${d} vuông góc với nhau tại tâm ${center}.`,
        });
        commands.push({
          cmd: 'segment2d',
          p1: center,
          p2: d,
          stepTitle: `Nối bán kính ${center}${d}`,
          explanation: `Hoàn thiện đường kính ${c}${d}.`,
        });
      } else if (circDiam) {
        const p1 = circDiam[1];
        const p2 = circDiam[2];
        registerPoints([p1, p2]);
        circlePointAngles.set(p1, 180);
        circlePointAngles.set(p2, 0);
        markSeg(p1, p2);
        commands.push({
          cmd: 'circle2d',
          center,
          diameter: [p1, p2],
        });
      } else {
        commands.push({
          cmd: 'circle2d',
          center,
          radius: centerAlreadyExists && mainTriangle ? 0.85 : 3.2,
          stepTitle: `Vẽ hình tròn tâm ${center}`,
          explanation: `Đặt compa tại tâm ${center} và vẽ đường tròn tâm ${center}.`,
        });
        // Check if clause also gives a chord: "Cho đường tròn (O) và đoạn BC của nó" / "dây cung BC"
        const chordMatch = clause.match(/(?:đoạn(?:\s+thẳng)?|dây(?:\s+cung)?)\s+([A-Z])([A-Z])(?:\s+(?:của\s+nó|của\s+\([A-Z]\)|thuộc\s+\([A-Z]\)))?/);
        if (chordMatch) {
          const c1 = chordMatch[1].toUpperCase();
          const c2 = chordMatch[2].toUpperCase();
          if (!knownPoints.has(c1) && !knownPoints.has(c2) && c1 !== c2) {
            registerPoints([c1, c2]);
            circlePointAngles.set(c1, -145);
            circlePointAngles.set(c2, -35);
            commands.push({
              cmd: 'point_on_circle2d',
              label: c1,
              circleCenter: center,
              angleDeg: -145,
              stepTitle: `Lấy điểm ${c1} trên (${center})`,
            });
            commands.push({
              cmd: 'point_on_circle2d',
              label: c2,
              circleCenter: center,
              angleDeg: -35,
              stepTitle: `Lấy điểm ${c2} trên (${center}) và nối dây ${c1}${c2}`,
            });
            emitSegment(c1, c2);
          }
        }
      }
    }

    // 3. Quadrilateral: hình vuông, hình chữ nhật, hình bình hành, hình thoi, hình thang, tứ giác
    const quadMatch = clause.match(
      /(hình\s+vuông|hình\s+chữ\s+nhật|hình\s+bình\s+hành|hình\s+thoi|hình\s+thang(?:\s+vuông|\s+cân)?|tứ\s+giác)\s+([A-Z])([A-Z])([A-Z])([A-Z])/
    );
    if (quadMatch && !mainTriangle) {
      const kindStr = quadMatch[1].toLowerCase();
      const labels: [string, string, string, string] = [quadMatch[2], quadMatch[3], quadMatch[4], quadMatch[5]];
      registerPoints(labels);
      let variant: Extract<PlanCommand, { cmd: 'quad2d' }>['variant'] = 'general';
      if (kindStr.includes('vuông')) variant = kindStr.includes('thang') ? 'trapezoid_right' : 'square';
      else if (kindStr.includes('chữ nhật')) variant = 'rectangle';
      else if (kindStr.includes('bình hành')) variant = 'parallelogram';
      else if (kindStr.includes('thoi')) variant = 'rhombus';
      else if (kindStr.includes('thang')) variant = kindStr.includes('cân') ? 'trapezoid_isosceles' : 'trapezoid_right';
      else if (/nội\s+tiếp/.test(cl) && mainCircleCenter) variant = 'cyclic';

      markSeg(labels[0], labels[1]);
      markSeg(labels[1], labels[2]);
      markSeg(labels[2], labels[3]);
      markSeg(labels[3], labels[0]);
      commands.push({
        cmd: 'quad2d',
        labels,
        variant,
        circleLabel: mainCircleCenter ?? undefined,
        obtuseFirst: variant === 'parallelogram' && /\bBD\s*(?:>|lớn\s+hơn)\s*AC\b/.test(text),
      });
    }

    // 3b. Standalone segment: "vẽ đoạn thẳng AB" when no triangle/circle/quad yet
    const standaloneSeg = clause.match(/(?:vẽ|cho)\s+đoạn(?:\s+thẳng)?\s+([A-Z])([A-Z])/);
    if (standaloneSeg && knownPoints.size === 0) {
      const a = standaloneSeg[1].toUpperCase();
      const b = standaloneSeg[2].toUpperCase();
      registerPoints([a, b]);
      commands.push({
        cmd: 'segment2d',
        p1: a,
        p2: b,
        color: '#38bdf8',
        stepTitle: `Vẽ đoạn thẳng ${a}${b}`,
        explanation: `Đặt hai điểm ${a}, ${b} và dùng thước nối đoạn thẳng ${a}${b}.`,
      });
    }

    // 4. Tangents from external point: "từ M kẻ hai tiếp tuyến MA, MB" or "tiếp tuyến MA, MB"
    const tanTwo = clause.match(/tiếp\s+tuyến\s+([A-Z])([A-Z])\s*[,và]+\s*([A-Z])([A-Z])/);
    if (tanTwo && mainCircleCenter) {
      const from = tanTwo[1] === tanTwo[3] ? tanTwo[1] : tanTwo[2];
      const t1 = tanTwo[1] === from ? tanTwo[2] : tanTwo[1];
      const t2 = tanTwo[3] === from ? tanTwo[4] : tanTwo[3];
      registerPoints([from, t1, t2]);
      commands.push({
        cmd: 'tangent2d',
        from,
        circleCenter: mainCircleCenter,
        touchPoints: [t1, t2],
      });
      continue;
    }

    const tanAt = clause.match(
      /tiếp\s+tuyến\s+tại\s+([A-Z])(?:\s+của\s+(?:đường\s+tròn\s*)?\([A-Z]\))?(?:\s*,?\s*cắt\s+(?:tia\s+|đường\s+thẳng\s+|đoạn\s+)?([A-Z])([A-Z])\s+(?:tại|ở)\s+(?:điểm\s+)?([A-Z]))?/
    );
    if (tanAt && mainCircleCenter) {
      const pt = tanAt[1];
      const c1 = tanAt[2];
      const c2 = tanAt[3];
      const interLbl = tanAt[4];
      if (!knownPoints.has(pt)) {
        registerPoints([pt]);
        commands.push({ cmd: 'point_on_circle2d', label: pt, circleCenter: mainCircleCenter, angleDeg: 65 });
      }
      const tanName = `tan_${pt}`;
      commands.push({ cmd: 'tangent2d', from: pt, circleCenter: mainCircleCenter, atPoint: true, lineLabel: tanName });
      if (interLbl && c1 && c2 && knownPoints.has(c1) && knownPoints.has(c2) && !knownPoints.has(interLbl)) {
        registerPoints([interLbl]);
        commands.push({
          cmd: 'intersect2d',
          label: interLbl,
          obj1: { kind: 'named_line', label: tanName },
          obj2: { kind: 'line', p1: c1, p2: c2 },
          stepTitle: `Xác định giao điểm ${interLbl} của tiếp tuyến tại ${pt} với ${c1}${c2}`,
        });
        emitSegment(pt, interLbl);
      }
      continue;
    }

    // 5. Points on circle or arc: "lấy điểm C trên (O)" or "điểm M di động trên cung nhỏ BC"
    const onArc = clause.match(
      /(?:điểm\s+)?([A-Z])\s+(?:di\s+(?:động|chuyển)\s+|nằm\s+|lấy\s+)?(?:trên|thuộc)\s+cung(?:\s+(nhỏ|lớn))?\s+([A-Z])([A-Z])/
    );
    if (onArc && mainCircleCenter && !knownPoints.has(onArc[1])) {
      const pt = onArc[1].toUpperCase();
      const isMajor = (onArc[2] || '').toLowerCase() === 'lớn';
      const pArc1 = onArc[3].toUpperCase();
      const pArc2 = onArc[4].toUpperCase();
      const a1 = circlePointAngles.get(pArc1);
      const a2 = circlePointAngles.get(pArc2);
      let angleDeg = isMajor ? 125 : 42;
      if (a1 !== undefined && a2 !== undefined) {
        let diff = ((a2 - a1 + 540) % 360) - 180; // shortest signed arc in [-180, 180]
        if (isMajor) {
          diff = diff >= 0 ? diff - 360 : diff + 360;
        }
        // Handle "sao cho AB < AC" or "AB > AC" inequality hint along arc
        let frac = 0.42;
        if (new RegExp(`${pt}${pArc1}\\s*<\\s*${pt}${pArc2}`, 'i').test(clause)) {
          frac = 0.34; // closer to pArc1
        } else if (new RegExp(`${pt}${pArc1}\\s*>\\s*${pt}${pArc2}`, 'i').test(clause)) {
          frac = 0.66; // closer to pArc2
        }
        angleDeg = a1 + diff * frac;
      }
      registerPoints([pt]);
      circlePointAngles.set(pt, angleDeg);
      commands.push({
        cmd: 'point_on_circle2d',
        label: pt,
        circleCenter: mainCircleCenter,
        angleDeg,
        stepTitle: `Lấy điểm ${pt} trên cung ${isMajor ? 'lớn' : 'nhỏ'} ${pArc1}${pArc2}`,
        explanation: `Chọn điểm ${pt} thuộc cung ${pArc1}${pArc2} của đường tròn (${mainCircleCenter}).`,
      });
    }

    // 5b. Flexible relation: any mention of a point belonging to circle "(O)" / "đường tròn (O)" / "vòng tròn" (e.g., "trên (O) lấy điểm M", "gọi M thuộc (O)")
    const relOnCirc1 = clause.match(/(?:lấy|cho|gọi|điểm)\s+(?:điểm\s+)?([A-Z])\s+(?:bất\s+kỳ\s+|di\s+động\s+|nằm\s+)?(?:trên|thuộc)\s+(?:nửa\s+)?(?:đường\s+tròn|vòng\s+tròn|\(([A-Z])\))/);
    const relOnCirc2 = clause.match(/trên\s+(?:nửa\s+)?(?:đường\s+tròn|vòng\s+tròn|\(([A-Z])\))\s+(?:lấy|cho|gọi)\s+(?:điểm\s+)?([A-Z])/);
    const ptCirc = (relOnCirc1?.[1] || relOnCirc2?.[2])?.toUpperCase();
    const circRef: string | undefined = (relOnCirc1?.[2] || relOnCirc2?.[1] || mainCircleCenter || undefined)?.toUpperCase();
    if (ptCirc && mainCircleCenter && circRef === mainCircleCenter && !knownPoints.has(ptCirc)) {
      registerPoints([ptCirc]);
      const angleDeg = 55 + knownPoints.size * 42;
      circlePointAngles.set(ptCirc, angleDeg);
      commands.push({
        cmd: 'point_on_circle2d',
        label: ptCirc,
        circleCenter: mainCircleCenter,
        angleDeg,
      });
    }

    // Phase B: Derived points on existing shapes (Midpoints, Opposite rays, Segment ratios, Points on segments, Reflections)
    // Running point definitions before perpendiculars ensures "Từ trung điểm E của cạnh AC kẻ EF ⊥ BC" resolves E cleanly!
    const multiMid = clause.match(/([A-Z](?:\s*,\s*[A-Z])+)\s+(?:lần\s+lượt\s+)?là\s+trung\s+điểm\s+(?:của\s+)?([A-Z]{2}(?:\s*[,và]+\s*[A-Z]{2})+)/);
    if (multiMid) {
      const pts = extractPointChars(multiMid[1]);
      const segs = multiMid[2].match(/[A-Z]{2}/g) ?? [];
      pts.forEach((lbl, idx) => {
        const seg = segs[idx];
        if (seg && knownPoints.has(seg[0]) && knownPoints.has(seg[1]) && !knownPoints.has(lbl)) {
          registerPoints([lbl]);
          commands.push({ cmd: 'midpoint2d', label: lbl, p1: seg[0], p2: seg[1] });
        }
      });
    } else {
      for (const singleMid of clause.matchAll(
        /([A-Z])\s+(?:là\s+)?trung\s+điểm\s+(?:của\s+)?(?:đoạn(?:\s+thẳng)?\s+|cạnh\s+)?([A-Z])([A-Z])|trung\s+điểm\s+([A-Z])\s+(?:của\s+)?(?:đoạn(?:\s+thẳng)?\s+|cạnh\s+)?([A-Z])([A-Z])/g
      )) {
        const lbl = (singleMid[1] || singleMid[4])?.toUpperCase();
        const a = (singleMid[2] || singleMid[5])?.toUpperCase();
        const b = (singleMid[3] || singleMid[6])?.toUpperCase();
        if (lbl && a && b && knownPoints.has(a) && knownPoints.has(b) && !knownPoints.has(lbl)) {
          registerPoints([lbl]);
          commands.push({ cmd: 'midpoint2d', label: lbl, p1: a, p2: b });
        }
      }
    }

    // Opposite rays & segment ratios
    for (const oppM of clause.matchAll(
      /trên\s+tia\s+đối\s+(?:của\s+)?(?:tia\s+)?([A-Z])([A-Z])\s+(?:lấy|cho|vẽ)\s+(?:điểm\s+)?([A-Z])(?:\s+sao\s+cho\s+([A-Z])([A-Z])\s*=\s*(?:(\d+(?:\s*\/\s*\d+|\.\d+)?)\s*)?([A-Z])([A-Z]))?/g
    )) {
      const origin = oppM[1];
      const rayEnd = oppM[2];
      const newPt = oppM[3];
      if (knownPoints.has(origin) && knownPoints.has(rayEnd) && !knownPoints.has(newPt)) {
        let mag = 1.0;
        if (oppM[6]) {
          const rawNum = oppM[6].replace(/\s+/g, '');
          if (rawNum.includes('/')) {
            const [num, den] = rawNum.split('/').map(Number);
            if (den > 0) mag = num / den;
          } else {
            mag = Number(rawNum) || 1;
          }
        }
        registerPoints([newPt]);
        markSeg(origin, newPt);
        commands.push({ cmd: 'ratio2d', label: newPt, p1: origin, p2: rayEnd, t: -mag });
      }
    }

    for (const ratM of clause.matchAll(
      /trên\s+(?:đoạn(?:\s+thẳng)?|cạnh)\s+([A-Z])([A-Z])\s+(?:lấy|cho|vẽ)\s+(?:điểm\s+)?([A-Z])\s+sao\s+cho\s+([A-Z])([A-Z])\s*=\s*(\d+(?:\s*\/\s*\d+|\.\d+)?)\s*([A-Z])([A-Z])/g
    )) {
      const s1 = ratM[1];
      const s2 = ratM[2];
      const newPt = ratM[3];
      const lhs = ratM[4] + ratM[5];
      const rhs = ratM[7] + ratM[8];
      const rawK = ratM[6].replace(/\s+/g, '');
      const k = rawK.includes('/') ? Number(rawK.split('/')[0]) / Number(rawK.split('/')[1]) : Number(rawK);
      if (knownPoints.has(s1) && knownPoints.has(s2) && !knownPoints.has(newPt) && Number.isFinite(k) && k > 0) {
        let t = 0.5;
        if ((lhs === s1 + newPt || lhs === newPt + s1) && (rhs === s1 + s2 || rhs === s2 + s1)) {
          t = k;
        } else if ((lhs === s2 + newPt || lhs === newPt + s2) && (rhs === s1 + s2 || rhs === s2 + s1)) {
          t = 1 - k;
        } else if ((lhs === s1 + newPt || lhs === newPt + s1) && (rhs === s2 + newPt || rhs === newPt + s2)) {
          t = k / (k + 1);
        } else if ((lhs === s2 + newPt || lhs === newPt + s2) && (rhs === s1 + newPt || rhs === newPt + s1)) {
          t = 1 / (k + 1);
        }
        if (t > 0 && t < 1) {
          registerPoints([newPt]);
          markSeg(s1, s2);
          commands.push({ cmd: 'ratio2d', label: newPt, p1: s1, p2: s2, t });
        }
      }
    }

    // Generic point on segment/edge: "lấy điểm M trên cạnh AC", "trên cạnh AC lấy điểm M"
    for (const segPtM of clause.matchAll(
      /(?:lấy|cho|gọi|điểm)\s+(?:điểm\s+)?([A-Z])\s+(?:bất\s+kỳ\s+|di\s+động\s+)?(?:nằm\s+)?(?:trên|thuộc)\s+(?:cạnh|đoạn(?:\s+thẳng)?)\s+([A-Z])([A-Z])|(?:trên|thuộc)\s+(?:cạnh|đoạn(?:\s+thẳng)?)\s+([A-Z])([A-Z])\s+(?:lấy|cho|gọi)\s+(?:điểm\s+)?([A-Z])/g
    )) {
      const pt = (segPtM[1] || segPtM[6])?.toUpperCase();
      const s1 = (segPtM[2] || segPtM[4])?.toUpperCase();
      const s2 = (segPtM[3] || segPtM[5])?.toUpperCase();
      if (pt && s1 && s2 && knownPoints.has(s1) && knownPoints.has(s2) && !knownPoints.has(pt)) {
        registerPoints([pt]);
        markSeg(s1, s2);
        commands.push({
          cmd: 'ratio2d',
          label: pt,
          p1: s1,
          p2: s2,
          t: 0.42,
          stepTitle: `Lấy điểm ${pt} trên đoạn ${s1}${s2}`,
          explanation: `Chọn điểm ${pt} thuộc cạnh/đoạn ${s1}${s2}.`,
        });
      }
    }

    // Reflection: "D đối xứng với A qua M" or "D đối xứng với A qua BC"
    const refMatch = clause.match(/([A-Z])\s+đối\s+xứng\s+(?:với\s+)?([A-Z])\s+qua\s+([A-Z]{1,2})/);
    if (refMatch) {
      const [, lbl, pt, target] = refMatch;
      if (knownPoints.has(pt) && !knownPoints.has(lbl)) {
        registerPoints([lbl]);
        if (target.length === 1 && knownPoints.has(target)) {
          commands.push({ cmd: 'reflection2d', label: lbl, point: pt, acrossPoint: target });
        } else if (target.length === 2 && knownPoints.has(target[0]) && knownPoints.has(target[1])) {
          commands.push({ cmd: 'reflection2d', label: lbl, point: pt, acrossLine: [target[0], target[1]] });
        }
      }
    }

    // Phase C: Lines, altitudes, projections, perpendiculars, medians, bisectors, parallels & intersections (2-pass inside clause)
    for (let clausePass = 0; clausePass < 2; clausePass++) {
      const ptsBeforePass = knownPoints.size;

      const altMulti = clause.match(/đường\s+cao\s+([A-Z]{2}(?:\s*,\s*[A-Z]{2})*)/);
      if (altMulti && mainTriangle) {
        const pairs = altMulti[1].match(/[A-Z]{2}/g) ?? [];
        for (const pair of pairs) {
          const from = pair[0];
          const foot = pair[1];
          const edge = findEdgeForPoint(mainTriangle, from);
          if (edge && !knownPoints.has(foot)) {
            registerPoints([foot]);
            markSeg(from, foot);
            commands.push({ cmd: 'altitude2d', from, to: edge, foot });
          }
        }
      }

      for (const projM of clause.matchAll(
        /([A-Z])\s+là\s+hình\s+chiếu(?:\s+vuông\s+góc)?\s+của\s+(?:điểm\s+)?([A-Z])\s+(?:lên|xuống)\s+(?:đường\s+thẳng\s+|đoạn\s+|cạnh\s+)?([A-Z])([A-Z])/g
      )) {
        const pFoot = projM[1].toUpperCase();
        const pFrom = projM[2].toUpperCase();
        const e1 = projM[3].toUpperCase();
        const e2 = projM[4].toUpperCase();
        if (knownPoints.has(pFrom) && knownPoints.has(e1) && knownPoints.has(e2) && !knownPoints.has(pFoot)) {
          registerPoints([pFoot]);
          markSeg(pFrom, pFoot);
          commands.push({ cmd: 'altitude2d', from: pFrom, to: [e1, e2], foot: pFoot });
        }
      }

      for (const perpMatch of clause.matchAll(
        /(?:kẻ|hạ|vẽ|và|từ\s+[A-Z]\s+kẻ)?\s*(?:đoạn(?:\s+thẳng)?|đường(?:\s+thẳng)?)?\s*([A-Z])([A-Z])\s+vuông\s+góc\s+(?:với\s+)?([A-Z])([A-Z])/g
      )) {
        const pFrom = perpMatch[1].toUpperCase();
        const pFoot = perpMatch[2].toUpperCase();
        const e1 = perpMatch[3].toUpperCase();
        const e2 = perpMatch[4].toUpperCase();
        if (knownPoints.has(pFrom) && knownPoints.has(e1) && knownPoints.has(e2) && !knownPoints.has(pFoot)) {
          registerPoints([pFoot]);
          markSeg(pFrom, pFoot);
          commands.push({ cmd: 'altitude2d', from: pFrom, to: [e1, e2], foot: pFoot });
          emitSegment(e1, e2);
        }
      }

      for (const perpThrough of clause.matchAll(
        /(?:qua|từ)\s+(?:điểm\s+)?([A-Z])\s+kẻ\s+đường(?:\s+thẳng)?\s+vuông\s+góc\s+(?:với\s+)?([A-Z])([A-Z])(?:\s*,?\s*cắt\s+(?:tia\s+|đường\s+thẳng\s+)?([A-Z])([A-Z])\s+(?:tại|ở)\s+([A-Z]))?/g
      )) {
        const throughP = perpThrough[1].toUpperCase();
        const t1 = perpThrough[2].toUpperCase();
        const t2 = perpThrough[3].toUpperCase();
        const c1 = perpThrough[4]?.toUpperCase();
        const c2 = perpThrough[5]?.toUpperCase();
        const interLbl = perpThrough[6]?.toUpperCase();
        if (knownPoints.has(throughP) && knownPoints.has(t1) && knownPoints.has(t2)) {
          if (interLbl && c1 && c2 && knownPoints.has(c1) && knownPoints.has(c2) && !knownPoints.has(interLbl)) {
            const lineName = `perp_${throughP}_${t1}${t2}`;
            commands.push({
              cmd: 'perpendicular2d',
              through: throughP,
              to: [t1, t2],
              lineLabel: lineName,
            });
            registerPoints([interLbl]);
            commands.push({
              cmd: 'intersect2d',
              label: interLbl,
              obj1: { kind: 'named_line', label: lineName },
              obj2: { kind: 'line', p1: c1, p2: c2 },
              stepTitle: `Xác định giao điểm ${interLbl} trên ${c1}${c2}`,
              explanation: `Lấy giao điểm ${interLbl} của đường thẳng vừa kẻ với ${c1}${c2}.`,
            });
            emitSegment(throughP, interLbl, { stepTitle: `Nối đoạn ${throughP}${interLbl}` });
            emitSegment(t1, t2, { color: '#94a3b8' });
            if (throughP === t1 || throughP === t2) {
              const otherT = throughP === t1 ? t2 : t1;
              commands.push({ cmd: 'right_angle2d', p1: interLbl, vertex: throughP, p3: otherT });
            }
          } else if (clausePass === 0 && !interLbl) {
            commands.push({
              cmd: 'perpendicular2d',
              through: throughP,
              to: [t1, t2],
              lineLabel: `perp_${throughP}_${t1}${t2}`,
            });
          }
        }
      }

      if (mainTriangle) {
        const orthoM =
          clause.match(/cắt\s+nhau\s+tại\s+(?:một\s+)?(?:điểm\s+)?([A-Z])\b/) ||
          clause.match(/trực\s+tâm\s+(?:là\s+)?([A-Z])\b/) ||
          clause.match(/([A-Z])\s+là\s+trực\s+tâm/);
        if (orthoM && /trực\s+tâm|đường\s+cao/i.test(text)) {
          const lbl = orthoM[1];
          if (lbl && !knownPoints.has(lbl)) {
            registerPoints([lbl]);
            lastCenterCandidate = lbl;
            commands.push({ cmd: 'center_special2d', kind: 'orthocenter', label: lbl, triangle: mainTriangle });
          }
        }
        const centM = clause.match(/([A-Z])\s+là\s+trọng\s+tâm|trọng\s+tâm\s+([A-Z])/);
        if (centM) {
          const lbl = (centM[1] || centM[2])?.toUpperCase();
          if (lbl && !knownPoints.has(lbl)) {
            registerPoints([lbl]);
            lastCenterCandidate = lbl;
            commands.push({ cmd: 'center_special2d', kind: 'centroid', label: lbl, triangle: mainTriangle });
          }
        }
        const incM = clause.match(/([A-Z])\s+là\s+tâm\s+(?:đường\s+tròn\s+)?nội\s+tiếp|tâm\s+(?:đường\s+tròn\s+)?nội\s+tiếp\s+([A-Z])/);
        if (incM) {
          const lbl = (incM[1] || incM[2])?.toUpperCase();
          if (lbl && !knownPoints.has(lbl)) {
            registerPoints([lbl]);
            lastCenterCandidate = lbl;
            commands.push({ cmd: 'center_special2d', kind: 'incenter', label: lbl, triangle: mainTriangle });
          }
        }
      }

      const medMatch = clause.match(/trung\s+tuyến\s+([A-Z])([A-Z])/);
      if (medMatch && mainTriangle) {
        const [, from, foot] = medMatch;
        const edge = findEdgeForPoint(mainTriangle, from);
        if (edge && !knownPoints.has(foot)) {
          registerPoints([foot]);
          markSeg(from, foot);
          commands.push({ cmd: 'midpoint2d', label: foot, p1: edge[0], p2: edge[1] });
          commands.push({ cmd: 'segment2d', p1: from, p2: foot });
        }
      }

      const bisMatch = clause.match(/phân\s+giác\s+(?:trong\s+)?([A-Z])([A-Z])/);
      if (bisMatch && mainTriangle) {
        const [, v, foot] = bisMatch;
        const edge = findEdgeForPoint(mainTriangle, v);
        if (edge && !knownPoints.has(foot)) {
          registerPoints([foot]);
          markSeg(v, foot);
          commands.push({
            cmd: 'angle_bisector2d',
            p1: edge[0],
            vertex: v,
            p3: edge[1],
            intersectOpposite: true,
            foot,
          });
        }
      }

      if (clausePass === 0) {
        const pBisMatch = clause.match(/trung\s+trực\s+(?:của\s+)?(?:đoạn\s+)?([A-Z])([A-Z])/);
        if (pBisMatch && knownPoints.has(pBisMatch[1]) && knownPoints.has(pBisMatch[2])) {
          commands.push({ cmd: 'perp_bisector2d', p1: pBisMatch[1], p2: pBisMatch[2] });
        }

        for (const parMatch of clause.matchAll(
          /(?:qua|từ)\s+(?:trung\s+điểm\s+|điểm\s+)?([A-Z])[^.;\n]*?song\s+song\s+(?:với\s+)?(?:đường\s+thẳng\s+|đoạn\s+|cạnh\s+)?([A-Z])([A-Z])(?:\s*,?\s*cắt\s+(?:tia\s+|đường\s+thẳng\s+|đoạn\s+|cạnh\s+)?([A-Z])([A-Z])\s+(?:tại|ở)\s+(?:điểm\s+)?([A-Z]))?/g
        )) {
          const throughP = parMatch[1];
          const t1 = parMatch[2];
          const t2 = parMatch[3];
          const c1 = parMatch[4];
          const c2 = parMatch[5];
          const interLbl = parMatch[6];
          if (knownPoints.has(throughP) && knownPoints.has(t1) && knownPoints.has(t2)) {
            const parName = `par_${throughP}_${t1}${t2}`;
            commands.push({
              cmd: 'parallel2d',
              through: throughP,
              to: [t1, t2],
              lineLabel: parName,
            });
            if (interLbl && c1 && c2 && knownPoints.has(c1) && knownPoints.has(c2) && !knownPoints.has(interLbl)) {
              registerPoints([interLbl]);
              commands.push({
                cmd: 'intersect2d',
                label: interLbl,
                obj1: { kind: 'named_line', label: parName },
                obj2: { kind: 'line', p1: c1, p2: c2 },
                stepTitle: `Xác định giao điểm ${interLbl} trên ${c1}${c2}`,
              });
              emitSegment(throughP, interLbl);
            }
          }
        }
      }

      // Deferred circle through an existing/newly-derived center: "vẽ đường tròn tâm I đi qua A"
      if (deferredDerivedCircle && circStandalone) {
        const center = circStandalone[1] || circStandalone[2];
        const throughM = clause.match(/đi\s+qua\s+(?:điểm\s+)?([A-Z])/);
        if (center && knownPoints.has(center) && mainCircleCenter !== center) {
          mainCircleCenter = center;
          if (throughM && knownPoints.has(throughM[1])) {
            commands.push({
              cmd: 'circle2d',
              center,
              through: throughM[1],
              stepTitle: `Vẽ đường tròn tâm ${center} đi qua ${throughM[1]}`,
            });
          } else {
            commands.push({
              cmd: 'circle2d',
              center,
              radius: 2.2,
              stepTitle: `Vẽ đường tròn tâm ${center}`,
            });
          }
        }
      }

      const intCirc = clause.match(/(?:đường\s+thẳng\s+|tia\s+)?([A-Z])([A-Z])\s+cắt\s+(?:đường\s+tròn\s*)?\(([A-Z])\)\s+(?:tại|ở)\s+(?:điểm\s+(?:thứ\s+hai\s+)?)?([A-Z])/);
      if (intCirc) {
        const [, p1, p2, cLbl, res] = intCirc;
        if (knownPoints.has(p1) && knownPoints.has(p2) && mainCircleCenter === cLbl && !knownPoints.has(res)) {
          registerPoints([res]);
          emitSegment(p1, p2);
          commands.push({
            cmd: 'intersect2d',
            label: res,
            obj1: { kind: 'line', p1, p2 },
            obj2: { kind: 'circle', center: cLbl },
            excludeLabel: p2 === res ? p1 : p1,
          });
          emitSegment(p2, res);
        }
      }

      // Intersection of two lines: supports "AF và BE cắt nhau tại O", "H là giao điểm của DM và AB", "giao điểm của DM với AB là H", and "tia AM cắt CD tại N"
      const lineHits: Array<{ lbl: string; a1: string; a2: string; b1: string; b2: string; isRay: boolean }> = [];
      const intLine1 = clause.match(/([A-Z])\s+là\s+giao\s+điểm\s+(?:của\s+)?(đoạn\s+|đường\s+thẳng\s+|tia\s+)?([A-Z])([A-Z])\s+(?:và|với)\s+(?:đoạn\s+|đường\s+thẳng\s+|tia\s+)?([A-Z])([A-Z])/);
      if (intLine1) {
        lineHits.push({ lbl: intLine1[1], a1: intLine1[3], a2: intLine1[4], b1: intLine1[5], b2: intLine1[6], isRay: /tia/i.test(intLine1[2] || '') });
      }
      const intLine3 = clause.match(/giao\s+điểm\s+(?:của\s+)?(đoạn\s+|đường\s+thẳng\s+|tia\s+)?([A-Z])([A-Z])\s+(?:và|với)\s+(?:đoạn\s+|đường\s+thẳng\s+|tia\s+)?([A-Z])([A-Z])\s+là\s+([A-Z])/);
      if (intLine3) {
        lineHits.push({ lbl: intLine3[6], a1: intLine3[2], a2: intLine3[3], b1: intLine3[4], b2: intLine3[5], isRay: /tia/i.test(intLine3[1] || '') });
      }
      for (const bothCut of clause.matchAll(
        /(?:hai\s+(?:đoạn|đường(?:\s+thẳng)?|tia)\s+)?([A-Z])([A-Z])\s+(?:và|với)\s+([A-Z])([A-Z])\s+cắt\s+nhau\s+(?:tại|ở)\s+(?:điểm\s+)?([A-Z])/g
      )) {
        lineHits.push({ lbl: bothCut[5], a1: bothCut[1], a2: bothCut[2], b1: bothCut[3], b2: bothCut[4], isRay: false });
      }
      for (const intLine2 of clause.matchAll(/(tia\s+|đường\s+thẳng\s+)?([A-Z])([A-Z])\s+cắt\s+(?:tia\s+|đường\s+thẳng\s+)?([A-Z])([A-Z])\s+(?:tại|ở)\s+([A-Z])/g)) {
        lineHits.push({ lbl: intLine2[6], a1: intLine2[2], a2: intLine2[3], b1: intLine2[4], b2: intLine2[5], isRay: /tia/i.test(intLine2[1] || '') });
      }
      for (const hit of lineHits) {
        const lbl = hit.lbl.toUpperCase();
        const [a1, a2, b1, b2] = [hit.a1.toUpperCase(), hit.a2.toUpperCase(), hit.b1.toUpperCase(), hit.b2.toUpperCase()];
        if (!knownPoints.has(lbl) && knownPoints.has(a1) && knownPoints.has(a2) && knownPoints.has(b1) && knownPoints.has(b2)) {
          registerPoints([lbl]);
          commands.push({
            cmd: 'intersect2d',
            label: lbl,
            obj1: { kind: 'line', p1: a1, p2: a2 },
            obj2: { kind: 'line', p1: b1, p2: b2 },
            stepTitle: `Xác định giao điểm ${lbl} của ${a1}${a2} và ${b1}${b2}`,
            explanation: `Tìm giao điểm ${lbl} của hai đường thẳng ${a1}${a2} và ${b1}${b2}.`,
          });
          emitSegment(a1, a2, { stepTitle: `Nối đoạn thẳng ${a1}${a2}` });
          if (!hasSeg(b1, b2)) {
            emitSegment(b1, b2, { stepTitle: `Nối đoạn thẳng ${b1}${b2}` });
          }
          if (hit.isRay) {
            emitSegment(a2, lbl, { stepTitle: `Kéo dài tới giao điểm ${lbl}` });
          }
        }
      }

      if (knownPoints.size === ptsBeforePass) break;
    }

    // Explicit segment drawing: "nối AF và BE", "nối DE, EF", "nối M với N", "vẽ đoạn MN"
    for (const segM of clause.matchAll(/(?:nối|vẽ\s+đoạn)\s+([A-Z])\s+với\s+([A-Z])/g)) {
      const p1 = segM[1].toUpperCase();
      const p2 = segM[2].toUpperCase();
      if (knownPoints.has(p1) && knownPoints.has(p2)) {
        emitSegment(p1, p2);
      }
    }
    for (const multiSeg of clause.matchAll(/(?:nối|vẽ\s+đoạn)\s+([A-Z]{2}(?:\s*[,và]+\s*[A-Z]{2})*)/g)) {
      const pairs = multiSeg[1].match(/[A-Z]{2}/g) ?? [];
      for (const pair of pairs) {
        if (knownPoints.has(pair[0]) && knownPoints.has(pair[1])) {
          emitSegment(pair[0], pair[1]);
        }
      }
    }
  }

  // Subtle textbook completion: connect missing perimeter edges of named polygons in questions (e.g. "tứ giác OACH", "tam giác OIM") when all vertices already exist
  if (commands.length > 0) {
    for (const polyM of text.matchAll(/(?:tứ\s+giác(?:\s+nội\s+tiếp)?|tam\s+giác)\s+([A-Z]{3,4})\b/g)) {
      const verts = polyM[1].split('');
      if (verts.length >= 3 && verts.every((v) => knownPoints.has(v))) {
        for (let i = 0; i < verts.length; i++) {
          const u = verts[i];
          const v = verts[(i + 1) % verts.length];
          if (!hasSeg(u, v)) {
            emitSegment(u, v, { color: '#64748b', stepTitle: `Nối cạnh phụ ${u}${v} (${polyM[1]})` });
          }
        }
      }
    }
    for (const areaM of text.matchAll(/\bS_?([A-Z]{3})\b/g)) {
      const verts = areaM[1].split('');
      if (verts.every((v) => knownPoints.has(v))) {
        for (let i = 0; i < 3; i++) {
          const u = verts[i];
          const v = verts[(i + 1) % 3];
          if (!hasSeg(u, v)) {
            emitSegment(u, v, { color: '#64748b', stepTitle: `Nối cạnh ${u}${v} (${areaM[1]})` });
          }
        }
      }
    }
  }

  if (commands.length === 0) {
    warnings.push(
      'Bộ phân tích offline chưa nhận diện đủ mẫu câu trong đề này. Bạn hãy kiểm tra lại tên điểm in hoa (ví dụ A, B, C) hoặc diễn đạt ngắn gọn theo chuẩn SGK rồi bấm Vẽ hình (Offline).'
    );
    commands.push({
      cmd: 'triangle2d',
      labels: ['A', 'B', 'C'],
      variant: 'acute',
    });
  }

  // Auto-attach explicit segment length labels from problem text (e.g. "AB = 6 cm", "AC = 8cm", "AD = 5 cm")
  const labeledSegs = new Set<string>();
  for (const lenM of text.matchAll(/\b([A-Z])([A-Z])\s*=\s*(\d+(?:[.,]\d+)?\s*(?:cm|mm|dm|m|km))\b/g)) {
    const p1 = lenM[1];
    const p2 = lenM[2];
    const val = lenM[3].replace(/\s+/g, ' ').trim();
    const key = [p1, p2].sort().join('');
    if (p1 !== p2 && knownPoints.has(p1) && knownPoints.has(p2) && !labeledSegs.has(key)) {
      labeledSegs.add(key);
      commands.push({ cmd: 'label2d', onSegment: [p1, p2], text: val });
    }
  }

  const shortTitle = text.split(/[.\n]/)[0].slice(0, 68) || 'Bài toán Hình học phẳng 2D';
  return compilePlanCommands('2d', shortTitle, raw, commands, 'offline', warnings);
}

function parse3DProblem(raw: string): ConstructionPlan {
  const text = normalizeVN(raw);
  const lower = text.toLowerCase();
  const clauses = splitClauses(text);
  const commands: PlanCommand[] = [];
  const warnings: string[] = [];
  const knownPoints = new Set<string>();
  const register = (pts: string[]) => pts.forEach((p) => knownPoints.add(p));

  for (const clause of clauses) {
    const cl = clause.toLowerCase();

    // 1. Pyramid S.ABCD or S.ABC
    const pyrMatch = clause.match(/(?:hình\s+chóp(?:\s+đều|\s+tứ\s+giác|\s+tam\s+giác)?|tứ\s+diện(?:\s+đều)?)\s+(?:([A-Z])\.)?([A-Z]{3,4})/i);
    if (pyrMatch && knownPoints.size === 0) {
      const apex = pyrMatch[1] || pyrMatch[2][0];
      const baseStr = pyrMatch[1] ? pyrMatch[2] : pyrMatch[2].slice(1);
      const base = baseStr.split('');
      register([apex, ...base]);

      let baseType: Extract<PlanCommand, { cmd: 'pyramid3d' }>['baseType'] = base.length === 4 ? 'parallelogram' : 'triangle';
      if (/hình\s+vuông/.test(lower)) baseType = 'square';
      else if (/hình\s+chữ\s+nhật/.test(lower)) baseType = 'rectangle';
      else if (/hình\s+thoi/.test(lower)) baseType = 'rhombus';
      else if (/hình\s+thang\s+vuông/.test(lower)) baseType = 'trapezoid_right';
      else if (/tam\s+giác\s+vuông/.test(lower)) baseType = 'right_triangle';
      else if (/tam\s+giác\s+đều|tứ\s+diện\s+đều/.test(lower)) baseType = 'equilateral_triangle';

      let heightMode: Extract<PlanCommand, { cmd: 'pyramid3d' }>['heightMode'] = 'slanted';
      const perpVertex = base.find((b) => new RegExp(`${apex}${b}\\s+vuông\\s+góc`).test(text));
      if (perpVertex) {
        heightMode = 'perp_first';
        if (base[0] !== perpVertex) {
          const idx = base.indexOf(perpVertex);
          base.splice(idx, 1);
          base.unshift(perpVertex);
        }
      } else if (/chóp\s+(?:tứ\s+giác\s+|tam\s+giác\s+)?đều|tứ\s+diện\s+đều|SO\s+vuông\s+góc/i.test(text)) {
        heightMode = 'regular_center';
      }

      const centerLbl = heightMode === 'regular_center' ? 'O' : undefined;
      if (centerLbl) register([centerLbl]);

      commands.push({
        cmd: 'pyramid3d',
        apex,
        base,
        baseType,
        heightMode,
        baseCenterLabel: centerLbl,
      });
    }

    // 2. Prism / Box / Cube: "lăng trụ ABC.A'B'C'" or "lập phương ABCD.A'B'C'D'"
    const prismMatch = clause.match(
      /(?:lăng\s+trụ(?:\s+đứng)?|hình\s+hộp(?:\s+chữ\s+nhật)?|hình\s+lập\s+phương)\s+([A-Z]{3,4})\.([A-Z']{6,8})/
    );
    if (prismMatch && knownPoints.size === 0) {
      const bottom = prismMatch[1].split('');
      const top = prismMatch[2].match(/[A-Z]'?/g) ?? bottom.map((c) => `${c}'`);
      register([...bottom, ...top]);
      commands.push({
        cmd: 'prism3d',
        bottom,
        top,
        isRight: /đứng|chữ\s+nhật|lập\s+phương/.test(cl),
        baseType: bottom.length === 4 ? 'square' : 'triangle',
      });
    }

    // 3. Round solids
    if (/hình\s+nón/.test(cl) && knownPoints.size === 0) {
      register(['O', 'S']);
      commands.push({ cmd: 'round_solid3d', variant: 'cone', center: 'O', apexOrTop: 'S' });
    } else if (/hình\s+trụ/.test(cl) && knownPoints.size === 0) {
      register(['O', "O'"]);
      commands.push({ cmd: 'round_solid3d', variant: 'cylinder', center: 'O', apexOrTop: "O'" });
    } else if (/mặt\s+cầu|hình\s+cầu/.test(cl) && knownPoints.size === 0) {
      register(['O']);
      commands.push({ cmd: 'round_solid3d', variant: 'sphere', center: 'O' });
    }

    // 4. Intersection of diagonals: "O là tâm đáy" / "O = AC ∩ BD"
    const int3d = clause.match(/([A-Z]'?)\s+là\s+(?:tâm|giao\s+điểm(?:\s+của)?)\s*(?:đáy|([A-Z]'?)([A-Z]'?)\s*(?:và|với|giao)\s*([A-Z]'?)([A-Z]'?))/);
    if (int3d && !knownPoints.has(int3d[1])) {
      if (int3d[2] && knownPoints.has(int3d[2]) && knownPoints.has(int3d[3]) && knownPoints.has(int3d[4]) && knownPoints.has(int3d[5])) {
        register([int3d[1]]);
        commands.push({
          cmd: 'intersect_lines3d',
          label: int3d[1],
          l1: [int3d[2], int3d[3]],
          l2: [int3d[4], int3d[5]],
        });
      }
    }

    // 5. Midpoints 3D
    const multiMid = clause.match(/([A-Z](?:\s*,\s*[A-Z])+)\s+(?:lần\s+lượt\s+)?là\s+trung\s+điểm\s+(?:của\s+)?((?:[A-Z]'?){2}(?:\s*[,và]+\s*(?:[A-Z]'?){2})+)/);
    if (multiMid) {
      const pts = extractPointChars(multiMid[1]);
      const segs = multiMid[2].match(/(?:[A-Z]'?){2}/g) ?? [];
      pts.forEach((lbl, idx) => {
        const seg = segs[idx]?.match(/[A-Z]'?/g);
        if (seg && seg.length === 2 && knownPoints.has(seg[0]) && knownPoints.has(seg[1]) && !knownPoints.has(lbl)) {
          register([lbl]);
          commands.push({ cmd: 'midpoint3d', label: lbl, p1: seg[0], p2: seg[1] });
        }
      });
    } else {
      for (const singleMid of clause.matchAll(
        /([A-Z])\s+là\s+trung\s+điểm\s+(?:của\s+)?(?:cạnh\s+|đoạn\s+)?([A-Z]'?)([A-Z]'?)/g
      )) {
        const [, lbl, a, b] = singleMid;
        if (knownPoints.has(a) && knownPoints.has(b) && !knownPoints.has(lbl)) {
          register([lbl]);
          commands.push({ cmd: 'midpoint3d', label: lbl, p1: a, p2: b });
        }
      }
    }

    // 5b. Ratio point 3D: "SM = 1/3 SC" or "SM = 2/3 SC" or "SM = 2MC"
    const ratioFrac = clause.match(/([A-Z]'?)([A-Z])\s*=\s*(\d+)\s*\/\s*(\d+)\s*([A-Z]'?)([A-Z]'?)/);
    if (ratioFrac) {
      const [, pStart, lbl, numS, denS, s1, s2] = ratioFrac;
      const tVal = Number(numS) / Number(denS);
      if (knownPoints.has(s1) && knownPoints.has(s2) && !knownPoints.has(lbl) && tVal > 0 && tVal < 1) {
        const flipped = pStart === s2;
        register([lbl]);
        commands.push({ cmd: 'ratio_point3d', label: lbl, p1: s1, p2: s2, t: flipped ? 1 - tVal : tVal });
      }
    }

    // 6. Centroid 3D
    const cent3 = clause.match(/([A-Z])\s+là\s+trọng\s+tâm\s+(?:tam\s+giác\s+)?([A-Z]'?)([A-Z]'?)([A-Z]'?)/);
    if (cent3 && !knownPoints.has(cent3[1])) {
      const [, lbl, a, b, c] = cent3;
      if (knownPoints.has(a) && knownPoints.has(b) && knownPoints.has(c)) {
        register([lbl]);
        commands.push({ cmd: 'centroid3d', label: lbl, points: [a, b, c] });
      }
    }

    // 7. Projection 3D: "H là hình chiếu của A lên SB" or "kẻ AH ⊥ SB"
    const proj3 = clause.match(/([A-Z])\s+là\s+hình\s+chiếu\s+(?:vuông\s+góc\s+)?của\s+([A-Z])\s+(?:lên|xuống)\s+([A-Z]'?)([A-Z]'?)/);
    const perp3 = clause.match(/(?:kẻ|hạ)\s+([A-Z])([A-Z])\s+vuông\s+góc\s+(?:với\s+)?([A-Z]'?)([A-Z]'?)/);
    const pHit = proj3
      ? { lbl: proj3[1], from: proj3[2], a: proj3[3], b: proj3[4] }
      : perp3
        ? { lbl: perp3[2], from: perp3[1], a: perp3[3], b: perp3[4] }
        : null;
    if (pHit && !knownPoints.has(pHit.lbl) && knownPoints.has(pHit.from) && knownPoints.has(pHit.a) && knownPoints.has(pHit.b)) {
      register([pHit.lbl]);
      commands.push({ cmd: 'projection3d', label: pHit.lbl, from: pHit.from, to: [pHit.a, pHit.b] });
    }

    // 8. Cross section / plane highlight: "mặt phẳng (AMN)" or "thiết diện (MNPQ)"
    const planeM = clause.match(/(?:thiết\s+diện|mặt\s+phẳng)\s*\(([A-Z]{3,4})\)/);
    if (planeM) {
      const pts = planeM[1].split('');
      if (pts.every((p) => knownPoints.has(p))) {
        commands.push({ cmd: 'face3d', pointIds: pts, isCrossSection: true });
      }
    }
  }

  if (commands.length === 0) {
    warnings.push('Chưa nhận diện rõ cấu trúc 3D. Đang hiển thị hình chóp S.ABCD mẫu.');
    commands.push({
      cmd: 'pyramid3d',
      apex: 'S',
      base: ['A', 'B', 'C', 'D'],
      baseType: 'square',
      heightMode: 'perp_first',
    });
  }

  const shortTitle = text.split(/[.\n]/)[0].slice(0, 68) || 'Bài toán Hình học không gian 3D';
  return compilePlanCommands('3d', shortTitle, raw, commands, 'offline', warnings);
}

export function parseProblemOffline(problemText: string): ConstructionPlan {
  const cleaned = normalizeVN(problemText);
  const lower = cleaned.toLowerCase();
  if (detect3D(lower, cleaned)) {
    return parse3DProblem(problemText);
  }
  return parse2DProblem(problemText);
}

/**
 * Inspect construction clauses in the Vietnamese problem statement and list uppercase point labels
 * referenced in the givens/constructions that are missing from the compiled plan.
 */
export function findMissingHypothesisPoints(problemText: string, plan: ConstructionPlan): string[] {
  const normalized = normalizeVN(problemText);
  const clauses = splitClauses(normalized);
  const constructed = new Set<string>(
    plan.dimension === '2d'
      ? plan.objects2d.filter((o) => o.type === 'point').map((o) => o.label.toUpperCase())
      : plan.objects3d.filter((o) => o.type === 'point3d').map((o) => o.label.toUpperCase())
  );

  const expected = new Set<string>();
  let inQuestionBlock = false;
  for (const clause of clauses) {
    const cl = clause.toLowerCase();
    const hasConstructionVerb = /gọi\s+[A-Z]|giao\s+điểm|kẻ\s+|vẽ\s+|hạ\s+|dựng\s+|lấy\s+(?:điểm\s+)?[A-Z]|(?:tia|đoạn|đường(?:\s+thẳng)?)\s+[A-Z]{2}\s+cắt\s+|cắt\s+.*(?:tại|ở)\s+[A-Z]/.test(
      clause
    );
    if (/^(?:[a-d]\s*$|câu\s+[a-d]|[a-d]\s*[).:]\s*(?:chứng\s+minh|tính|tìm|vì\s+sao)|chứng\s+minh|tính\s+|tìm\s+vị\s+trí|tìm\s+|so\s+sánh|gọi\s+s\s+là|cm:|vì\s+sao)/i.test(cl)) {
      inQuestionBlock = true;
      if (!hasConstructionVerb) continue;
    } else if (hasConstructionVerb) {
      inQuestionBlock = false;
    } else if (inQuestionBlock) {
      continue;
    }

    const sanitized = clause
      .replace(/\(([A-Z])\s*[,;]\s*[Rr0-9.]+\)/g, '($1)')
      .replace(/\b(?:bán\s+kính|độ\s+dài|chu\s+vi|diện\s+tích|gọi)\s+[SR]\b/g, ' ')
      .replace(/\bS_?[A-Z]{2,4}\b/g, ' ')
      .replace(/\b(?:OK|SGK|THCS|THPT|AI|II|III|IV|VI|CM)\b/g, ' ');

    for (const tok of sanitized.matchAll(/(?<![A-Za-zÀ-ỹ])([A-Z]'?(?:[A-Z]'?){0,3})(?![A-Za-zÀ-ỹ])/g)) {
      const token = tok[1];
      for (const ch of token.match(/[A-Z]'?/g) ?? []) {
        if (ch === 'R' && /bán\s+kính|,\s*R|\(O,R\)/i.test(clause)) continue;
        expected.add(ch.toUpperCase());
      }
    }
  }

  return Array.from(expected).filter((lbl) => !constructed.has(lbl));
}

/**
 * Mathematically verify explicit geometric constraints from the problem statement
 * (perpendiculars, right triangles, midpoints, point-on-segment, diagonal inequalities)
 * against the evaluated 2D coordinates so wrong figures never silently pass.
 */
export function verifyGeometricAssertions(problemText: string, plan: ConstructionPlan): string[] {
  if (plan.dimension !== '2d') return [];
  const normalized = normalizeVN(problemText);
  const ev = evaluateScene2D(plan.objects2d, true);
  const ptByLabel = new Map<string, { x: number; y: number }>();
  for (const obj of plan.objects2d) {
    if (obj.type === 'point') {
      const res = ev.points.get(obj.id);
      if (res?.valid) ptByLabel.set(obj.label.toUpperCase(), res.pos);
    }
  }
  if (ptByLabel.size === 0) return [];

  const failures: string[] = [];
  const clauses = splitClauses(normalized);
  let inQuestionBlock = false;

  for (const clause of clauses) {
    const cl = clause.toLowerCase();
    const hasConstructionVerb = /gọi\s+[A-Z]|giao\s+điểm|kẻ\s+|vẽ\s+|hạ\s+|dựng\s+|lấy\s+(?:điểm\s+)?[A-Z]|(?:tia|đoạn|đường(?:\s+thẳng)?)\s+[A-Z]{2}\s+cắt\s+|cắt\s+.*(?:tại|ở)\s+[A-Z]/.test(
      clause
    );
    if (/^(?:[a-d]\s*$|câu\s+[a-d]|[a-d]\s*[).:]\s*(?:chứng\s+minh|tính|tìm|vì\s+sao)|chứng\s+minh|tính\s+|tìm\s+vị\s+trí|tìm\s+|so\s+sánh|cm:|vì\s+sao)/i.test(cl)) {
      inQuestionBlock = true;
      if (!hasConstructionVerb) continue;
    } else if (hasConstructionVerb) {
      inQuestionBlock = false;
    } else if (inQuestionBlock) {
      continue;
    }

    // 1. Right-triangle check
    const triM = clause.match(/tam\s+giác\s+(?:vuông\s+|cân\s+|nhọn\s+)?([A-Z])([A-Z])([A-Z])/);
    if (triM) {
      const verts = [triM[1], triM[2], triM[3]];
      const rightThree = clause.match(/(?:góc\s+)?([A-Z])([A-Z])([A-Z])\s*=\s*90\s*(?:độ|°)?/);
      const rightV =
        rightThree?.[2] ||
        clause.match(/vuông(?:\s+cân)?\s+tại\s+([A-Z])/)?.[1] ||
        clause.match(/\(\s*(?:góc\s+)?([A-Z])\s*=\s*90\s*(?:độ|°)?\s*\)/)?.[1] ||
        clause.match(/(?:có|biết|với)\s+(?:góc\s+)?([A-Z])\s*=\s*90\s*(?:độ|°)?/)?.[1];
      if (rightV && verts.includes(rightV)) {
        const others = verts.filter((v) => v !== rightV);
        const pV = ptByLabel.get(rightV);
        const p1 = ptByLabel.get(others[0]);
        const p2 = ptByLabel.get(others[1]);
        if (pV && p1 && p2) {
          const u1 = normalize(sub(p1, pV));
          const u2 = normalize(sub(p2, pV));
          if (u1 && u2 && Math.abs(dot(u1, u2)) > 0.04) {
            failures.push(`Góc tại đỉnh ${rightV} chưa vuông 90° như đề yêu cầu.`);
          }
        }
      }
    }

    // 2. Perpendicular segments check
    for (const perpM of clause.matchAll(/([A-Z])([A-Z])\s+vuông\s+góc\s+(?:với\s+)?([A-Z])([A-Z])/g)) {
      const a = ptByLabel.get(perpM[1]);
      const b = ptByLabel.get(perpM[2]);
      const c = ptByLabel.get(perpM[3]);
      const d = ptByLabel.get(perpM[4]);
      if (a && b && c && d) {
        const u1 = normalize(sub(b, a));
        const u2 = normalize(sub(d, c));
        if (u1 && u2 && Math.abs(dot(u1, u2)) > 0.04) {
          failures.push(`Quan hệ vuông góc ${perpM[1]}${perpM[2]} ⊥ ${perpM[3]}${perpM[4]} chưa chính xác.`);
        }
      }
    }

    // 3. Midpoint check
    for (const midM of clause.matchAll(
      /([A-Z])\s+(?:là\s+)?trung\s+điểm\s+(?:của\s+)?(?:đoạn(?:\s+thẳng)?\s+|cạnh\s+)?([A-Z])([A-Z])|trung\s+điểm\s+([A-Z])\s+(?:của\s+)?(?:đoạn(?:\s+thẳng)?\s+|cạnh\s+)?([A-Z])([A-Z])/g
    )) {
      const lbl = midM[1] || midM[4];
      const s1 = midM[2] || midM[5];
      const s2 = midM[3] || midM[6];
      const pm = ptByLabel.get(lbl);
      const pa = ptByLabel.get(s1);
      const pb = ptByLabel.get(s2);
      if (pm && pa && pb) {
        const mid = { x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2 };
        if (dist(pm, mid) > 0.08) {
          failures.push(`Điểm ${lbl} chưa nằm đúng trung điểm của ${s1}${s2}.`);
        }
      }
    }

    // 4. Point on segment check
    for (const segPt of clause.matchAll(
      /(?:lấy|cho|gọi|điểm)\s+(?:điểm\s+)?([A-Z])\s+(?:bất\s+kỳ\s+|di\s+động\s+)?(?:nằm\s+)?(?:trên|thuộc)\s+(?:cạnh|đoạn(?:\s+thẳng)?)\s+([A-Z])([A-Z])|(?:trên|thuộc)\s+(?:cạnh|đoạn(?:\s+thẳng)?)\s+([A-Z])([A-Z])\s+(?:lấy|cho|gọi)\s+(?:điểm\s+)?([A-Z])/g
    )) {
      const lbl = segPt[1] || segPt[6];
      const s1 = segPt[2] || segPt[4];
      const s2 = segPt[3] || segPt[5];
      const p = ptByLabel.get(lbl);
      const a = ptByLabel.get(s1);
      const b = ptByLabel.get(s2);
      if (p && a && b && distPointToSegment(p, a, b) > 0.08) {
        failures.push(`Điểm ${lbl} chưa nằm trên đoạn ${s1}${s2}.`);
      }
    }

    // 5. Line intersection check ("AF và BE cắt nhau tại O" or "AM cắt CD tại N", excluding "vuông góc/song song với OH cắt AM tại E")
    for (const cutM of clause.matchAll(
      /([A-Z])([A-Z])\s+(?:và|với)\s+([A-Z])([A-Z])\s+cắt\s+nhau\s+(?:tại|ở)\s+(?:điểm\s+)?([A-Z])|([A-Z])([A-Z])\s+cắt\s+(?:tia\s+|đường\s+thẳng\s+)?([A-Z])([A-Z])\s+(?:tại|ở)\s+([A-Z])/g
    )) {
      const l1a = cutM[1] || cutM[6];
      const l1b = cutM[2] || cutM[7];
      if (cutM[6] && new RegExp(`(?:vuông\\s+góc|song\\s+song)\\s+(?:với\\s+)?${l1a}${l1b}\\s*,?\\s*cắt`).test(clause)) {
        continue;
      }
      const a1 = ptByLabel.get(l1a);
      const a2 = ptByLabel.get(l1b);
      const b1 = ptByLabel.get(cutM[3] || cutM[8]);
      const b2 = ptByLabel.get(cutM[4] || cutM[9]);
      const inter = ptByLabel.get(cutM[5] || cutM[10]);
      if (a1 && a2 && b1 && b2 && inter) {
        const d1 = normalize(sub(a2, a1));
        const d2 = normalize(sub(b2, b1));
        if (d1 && d2 && (distPointToLine(inter, a1, d1) > 0.08 || distPointToLine(inter, b1, d2) > 0.08)) {
          failures.push(`Giao điểm ${cutM[5] || cutM[10]} chưa nằm đúng trên cả hai đường thẳng.`);
        }
      }
    }

    // 6. Diagonal inequality check ("AC lớn hơn BD" / "BD lớn hơn AC")
    const diagM = clause.match(/\b([A-Z])([A-Z])\s+lớn\s+hơn\s+(?:đường\s+chéo\s+|cạnh\s+)?([A-Z])([A-Z])/);
    if (diagM) {
      const p1 = ptByLabel.get(diagM[1]);
      const p2 = ptByLabel.get(diagM[2]);
      const q1 = ptByLabel.get(diagM[3]);
      const q2 = ptByLabel.get(diagM[4]);
      if (p1 && p2 && q1 && q2 && dist(p1, p2) <= dist(q1, q2)) {
        failures.push(`Độ dài ${diagM[1]}${diagM[2]} chưa lớn hơn ${diagM[3]}${diagM[4]}.`);
      }
    }
  }

  return Array.from(new Set(failures));
}
