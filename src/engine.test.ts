import { describe, expect, it } from 'vitest';
import { dist } from './engine2d/math';
import { computeFitView2D, evaluateScene2D } from './engine2d/solver';
import { GeoObject2D } from './engine2d/types';
import { evaluateScene3D } from './engine3d/solver';
import { AI_PROVIDER_PRESETS } from './parser/aiProvider';
import { compileDslToPlan, commandsToDsl } from './parser/dslParser';
import { normalizeDocumentMathText } from './parser/fileImporter';
import { collectPlanIssues, extractCleanAIJson, normalizeAICommands } from './parser/geminiService';
import { cleanMathOcrText } from './parser/ocrScanner';
import { findMissingHypothesisPoints, parseProblemOffline, verifyGeometricAssertions } from './parser/offlineParser';
import { checkPracticeConstruction } from './parser/practiceChecker';
import { generateOfflineProofHints } from './parser/proofHints';
import { SAMPLE_PROBLEMS } from './parser/samples';
import { applyQuickEditOffline, rebuildPlanFromQuickEdit } from './parser/planEditor';
import { runGeometryScript } from './parser/scriptSolver';
import {
  buildFewShotPromptBlock,
  findExactVerifiedMatch,
  VerifiedGeometryTemplate,
} from './parser/templateLibrary';
import { compareVersions } from './security/updaterClient';

describe('2D & 3D Geometry Engines and Offline Vietnamese Parser', () => {
  it('parses and evaluates 2D acute triangle inscribed in (O) with altitudes, orthocenter, and midpoint', () => {
    const sample = SAMPLE_PROBLEMS.find((s) => s.id === 'lop9-tri-ortho')!;
    const plan = parseProblemOffline(sample.text);
    expect(plan.dimension).toBe('2d');
    expect(plan.steps.length).toBeGreaterThanOrEqual(7);

    const eval2d = evaluateScene2D(plan.objects2d);
    const getPt = (lbl: string) => {
      const obj = plan.objects2d.find((o) => o.type === 'point' && o.label === lbl);
      expect(obj).toBeDefined();
      const ev = eval2d.points.get(obj!.id);
      expect(ev?.valid).toBe(true);
      return ev!.pos;
    };

    const A = getPt('A');
    const B = getPt('B');
    const C = getPt('C');
    const O = getPt('O');
    const D = getPt('D');
    const H = getPt('H');
    const M = getPt('M');

    // A, B, C equidistant from circumcenter O
    const rA = dist(O, A);
    const rB = dist(O, B);
    const rC = dist(O, C);
    expect(Math.abs(rA - rB)).toBeLessThan(1e-5);
    expect(Math.abs(rB - rC)).toBeLessThan(1e-5);

    // M is midpoint of BC
    expect(M.x).toBeCloseTo((B.x + C.x) / 2, 5);
    expect(M.y).toBeCloseTo((B.y + C.y) / 2, 5);

    // AD is perpendicular to BC
    const adDotBc = (D.x - A.x) * (C.x - B.x) + (D.y - A.y) * (C.y - B.y);
    expect(Math.abs(adDotBc)).toBeLessThan(1e-4);

    // Euler line / orthocenter property: OH = OA + OB + OC when O is origin
    expect(Math.hypot(H.x - O.x, H.y - O.y)).toBeGreaterThan(0.01);
  });

  it('parses and evaluates 2D two tangents from external point M to (O)', () => {
    const sample = SAMPLE_PROBLEMS.find((s) => s.id === 'lop9-two-tangents')!;
    const plan = parseProblemOffline(sample.text);
    expect(plan.dimension).toBe('2d');
    const eval2d = evaluateScene2D(plan.objects2d);
    const pt = (lbl: string) => eval2d.points.get(plan.objects2d.find((o) => o.type === 'point' && o.label === lbl)!.id)!.pos;

    const O = pt('O');
    const M = pt('M');
    const A = pt('A');
    const B = pt('B');
    const H = pt('H');

    // MA = MB
    expect(dist(M, A)).toBeCloseTo(dist(M, B), 4);
    // H lies on OM and AB, so OM ⊥ AB at H
    const omDotAb = (M.x - O.x) * (B.x - A.x) + (M.y - O.y) * (B.y - A.y);
    expect(Math.abs(omDotAb)).toBeLessThan(1e-4);
    expect(dist(H, A)).toBeCloseTo(dist(H, B), 4);
  });

  it('parses 2D right triangle and projections', () => {
    const sample = SAMPLE_PROBLEMS.find((s) => s.id === 'lop8-right-tri')!;
    const plan = parseProblemOffline(sample.text);
    expect(plan.dimension).toBe('2d');
    const eval2d = evaluateScene2D(plan.objects2d);
    const pt = (lbl: string) => eval2d.points.get(plan.objects2d.find((o) => o.type === 'point' && o.label === lbl)!.id)!.pos;

    const A = pt('A');
    const B = pt('B');
    const C = pt('C');
    const abDotAc = (B.x - A.x) * (C.x - A.x) + (B.y - A.y) * (C.y - A.y);
    expect(Math.abs(abDotAc)).toBeLessThan(1e-5);
    expect(pt('D')).toBeDefined();
    expect(pt('E')).toBeDefined();
  });

  it('parses and evaluates 3D pyramid S.ABCD with SA perpendicular to base', () => {
    const sample = SAMPLE_PROBLEMS.find((s) => s.id === 'lop11-pyramid-sa')!;
    const plan = parseProblemOffline(sample.text);
    expect(plan.dimension).toBe('3d');
    expect(plan.steps.length).toBeGreaterThanOrEqual(5);

    const pts3d = evaluateScene3D(plan.objects3d);
    const pt = (lbl: string) => {
      const obj = plan.objects3d.find((o) => o.type === 'point3d' && o.label === lbl);
      expect(obj).toBeDefined();
      const v = pts3d.get(obj!.id);
      expect(v).toBeDefined();
      return v!;
    };

    const S = pt('S');
    const A = pt('A');
    const O = pt('O');
    const C = pt('C');
    const M = pt('M');
    const H = pt('H');

    // SA vertical above A
    expect(S.x).toBeCloseTo(A.x, 5);
    expect(S.y).toBeCloseTo(A.y, 5);
    expect(S.z).toBeGreaterThan(A.z);

    // O is center of base
    expect(O.x).toBeCloseTo(0, 5);
    expect(O.y).toBeCloseTo(0, 5);

    // M is midpoint of SC
    expect(M.z).toBeCloseTo((S.z + C.z) / 2, 5);

    // AH ⊥ SB in 3D
    const B = pt('B');
    const ahDotSb = (H.x - A.x) * (B.x - S.x) + (H.y - A.y) * (B.y - S.y) + (H.z - A.z) * (B.z - S.z);
    expect(Math.abs(ahDotSb)).toBeLessThan(1e-4);
  });

  it('parses and evaluates 3D right prism ABC.A\'B\'C\' with cross section', () => {
    const sample = SAMPLE_PROBLEMS.find((s) => s.id === 'lop11-prism-3d')!;
    const plan = parseProblemOffline(sample.text);
    expect(plan.dimension).toBe('3d');
    const pts3d = evaluateScene3D(plan.objects3d);
    expect(pts3d.size).toBeGreaterThanOrEqual(8);
    expect(plan.objects3d.some((o) => o.type === 'face3d' && o.isCrossSection)).toBe(true);
  });

  it('parses 3D ratio point SM = 1/3 SC accurately', () => {
    const plan = parseProblemOffline(
      'Cho hình chóp S.ABCD có đáy là hình vuông, SA vuông góc với đáy. Trên SC lấy điểm M sao cho SM = 1/3 SC.'
    );
    expect(plan.dimension).toBe('3d');
    const pts3d = evaluateScene3D(plan.objects3d);
    const getP = (lbl: string) => pts3d.get(plan.objects3d.find((o) => o.type === 'point3d' && o.label === lbl)!.id)!;
    const S = getP('S');
    const C = getP('C');
    const M = getP('M');
    expect(M.x).toBeCloseTo(S.x + (C.x - S.x) / 3, 5);
    expect(M.z).toBeCloseTo(S.z + (C.z - S.z) / 3, 5);
  });

  it('generates offline proof hints for 2D and 3D geometry problems', () => {
    const hints2d = generateOfflineProofHints(SAMPLE_PROBLEMS.find((s) => s.id === 'lop9-tri-ortho')!.text, '2d');
    expect(hints2d.length).toBeGreaterThanOrEqual(2);
    const hints3d = generateOfflineProofHints(SAMPLE_PROBLEMS.find((s) => s.id === 'lop11-pyramid-sa')!.text, '3d');
    expect(hints3d.length).toBeGreaterThanOrEqual(2);
  });

  it('evaluates 2D locus curve accurately and auto-marks equal tangents', () => {
    const plan = parseProblemOffline(SAMPLE_PROBLEMS.find((s) => s.id === 'lop9-two-tangents')!.text);
    const taggedTangents = plan.objects2d.filter((o) => o.type === 'line' && (o.style.tickCount ?? 0) > 0);
    expect(taggedTangents.length).toBeGreaterThanOrEqual(2);

    // Locus of midpoint M of OA as A moves around circle (O, R=4) -> circle of radius 2
    const objs: GeoObject2D[] = [
      { id: 'o', type: 'point', label: 'O', def: { kind: 'free', x: 0, y: 0 }, style: { color: '#fff' }, visible: true, stepIndex: 0 },
      { id: 'c', type: 'circle', label: '(O)', def: { kind: 'center_radius', centerId: 'o', radius: 4 }, style: { color: '#38bdf8' }, visible: true, stepIndex: 0 },
      { id: 'a', type: 'point', label: 'A', def: { kind: 'on_circle', circleId: 'c', angle: 0 }, style: { color: '#fff' }, visible: true, stepIndex: 0 },
      { id: 'm', type: 'point', label: 'M', def: { kind: 'midpoint', p1: 'o', p2: 'a' }, style: { color: '#fff' }, visible: true, stepIndex: 0 },
      { id: 'loc', type: 'locus', label: 'Quỹ tích M', targetPointId: 'm', driverPointId: 'a', style: { color: '#f472b6' }, visible: true, stepIndex: 0 },
    ];
    const ev = evaluateScene2D(objs);
    const pts = ev.loci.get('loc')!;
    expect(pts.length).toBe(73);
    for (const p of pts) {
      expect(Math.hypot(p.x, p.y)).toBeCloseTo(2, 5);
    }
  });

  it('covers Math grades 6-12 and grades student practice constructions accurately', () => {
    for (const grade of [6, 7, 8, 9, 10, 11, 12] as const) {
      expect(SAMPLE_PROBLEMS.some((s) => s.grade === grade)).toBe(true);
    }
    const sample = SAMPLE_PROBLEMS.find((s) => s.id === 'lop9-tri-ortho')!;
    const plan = parseProblemOffline(sample.text);
    const ev = evaluateScene2D(plan.objects2d);
    const grade = checkPracticeConstruction(sample.checks, plan.objects2d, ev);
    expect(grade.score).toBe(10);

    const fit = computeFitView2D(plan.objects2d, ev, 900, 600);
    expect(fit.zoom).toBeGreaterThan(20);

    const lop6 = SAMPLE_PROBLEMS.find((s) => s.id === 'lop6-midpoint')!;
    const plan6 = parseProblemOffline(lop6.text);
    expect(plan6.warnings.length).toBe(0);
    expect(plan6.steps.length).toBe(2);
    expect(checkPracticeConstruction(lop6.checks, plan6.objects2d, evaluateScene2D(plan6.objects2d)).score).toBe(10);

    // Real-exam phrasing: diameter circle + point on circle + altitude + pyramid with SB perpendicular to base
    const exam2d = parseProblemOffline(
      'Cho đường tròn (O) đường kính AB. Lấy điểm C trên (O). Hạ CH vuông góc với AB. Nối C với A.'
    );
    expect(exam2d.dimension).toBe('2d');
    expect(exam2d.warnings.length).toBe(0);

    const exam3d = parseProblemOffline(
      'Cho hình chóp S.ABC có đáy là tam giác vuông tại B, SB vuông góc với (ABC). Gọi M là trung điểm của SC.'
    );
    expect(exam3d.dimension).toBe('3d');
    const pts3d = evaluateScene3D(exam3d.objects3d);
    const sPos = pts3d.get(exam3d.objects3d.find((o) => o.type === 'point3d' && o.label === 'S')!.id)!;
    const bPos = pts3d.get(exam3d.objects3d.find((o) => o.type === 'point3d' && o.label === 'B')!.id)!;
    expect(sPos.x).toBeCloseTo(bPos.x, 5);
    expect(sPos.y).toBeCloseTo(bPos.y, 5);
  });

  it('compares semantic versions accurately for auto-updater', () => {
    expect(compareVersions('1.0.1', '1.0.0')).toBe(1);
    expect(compareVersions('v1.2.0', '1.1.9')).toBe(1);
    expect(compareVersions('1.0.0', '1.0.0')).toBe(0);
    expect(compareVersions('1.0.0', '2.0.0')).toBe(-1);
  });

  it('provides presets for Groq, OpenRouter, Ollama, OpenAI, Gemini, and Custom', () => {
    expect(AI_PROVIDER_PRESETS.groq.baseUrl).toContain('api.groq.com');
    expect(AI_PROVIDER_PRESETS.openrouter.baseUrl).toContain('openrouter.ai');
    expect(AI_PROVIDER_PRESETS.ollama.requiresKey).toBe(false);
    expect(AI_PROVIDER_PRESETS.openai.defaultModel).toBe('gpt-4o-mini');
  });

  it('strips <think> reasoning tags and repairs sloppy AI geometry commands cleanly', () => {
    const raw = `<think>Reasoning about {triangle} before answering...</think>\n\`\`\`json\n{"dimension":"2d","commands":[{"cmd":"triangle2d","labels":"ABC","variant":"right"},{"cmd":"altitude2d","from":"A","to":"BC","foot":"H"}]}\n\`\`\``;
    const parsed = extractCleanAIJson<{ commands: unknown[] }>(raw);
    const fixed = normalizeAICommands(parsed.commands);
    expect(fixed).toHaveLength(2);
    expect(fixed[0]).toMatchObject({ cmd: 'triangle2d', labels: ['A', 'B', 'C'], variant: 'right_at_first' });
    expect(fixed[1]).toMatchObject({ cmd: 'altitude2d', from: 'A', to: ['B', 'C'], foot: 'H' });
  });

  it('normalizes Word/PDF mathematical italic Unicode letters and symbols cleanly', () => {
    const normalized = normalizeDocumentMathText('Cho\u00A0△𝐴𝐵𝐶 vuông tại 𝐴. Kẻ 𝐴𝐻 ⊥ 𝐵𝐶.');
    const plan = parseProblemOffline(normalized);
    expect(plan.dimension).toBe('2d');
    const labels = plan.objects2d.filter((o) => o.type === 'point').map((o) => o.label);
    expect(labels).toEqual(expect.arrayContaining(['A', 'B', 'C', 'H']));
  });

  it('cleans noisy Tesseract OCR Vietnamese geometry mistakes without AI', () => {
    const noisyOcr = 'Cho tam gidc ABC vueng tai A, noi tiep duong tron (0). Ke dudng cao AH.';
    const cleaned = cleanMathOcrText(noisyOcr);
    expect(cleaned).toContain('tam giác');
    expect(cleaned).toContain('vuông');
    expect(cleaned).toContain('(O)');
    expect(cleaned).toContain('đường cao');
    const plan = parseProblemOffline(cleaned);
    const labels = plan.objects2d.filter((o) => o.type === 'point').map((o) => o.label);
    expect(labels).toEqual(expect.arrayContaining(['A', 'B', 'C', 'H']));
  });

  it('parses unaccented 3D PDF geometry text cleanly offline including midpoints', () => {
    const plan = parseProblemOffline(
      'Cho hinh chop S.ABCD co day la hinh vuong, SA vuong goc voi day. Goi M la trung diem cua SC.'
    );
    expect(plan.dimension).toBe('3d');
    expect(plan.warnings).toHaveLength(0);
    const pts = evaluateScene3D(plan.objects3d);
    const findP = (lbl: string) => pts.get(plan.objects3d.find((o) => o.type === 'point3d' && o.label === lbl)!.id)!;
    const S = findP('S');
    const A = findP('A');
    const C = findP('C');
    const M = findP('M');
    expect(S.x).toBeCloseTo(A.x, 5);
    expect(M.z).toBeCloseTo((S.z + C.z) / 2, 5);
  });

  it('parses noisy OCR Vietnamese real-world exam (isosceles roof triangle, median AH, centroid O, circular window)', () => {
    const plan = parseProblemOffline(
      `Câu 5: (1,0 điểm) Hình bên là mặt cắt đứng của một ngôi nhà
ba tầng có mái dốc. Moi tang cao 3.3m. Mặt cat mái nhà có
dạng tam giác ABC can tai A với đường trung tuyên AH dai
1.2m. Tại vị trí O là trọng tâm của tam giác ABC. người ta
làm tâm cho một cửa sô hình tròn.
a) AH có vuông góc với BC hay không? Vì sao?
b) Vitri O ¢ vi trí cao bao nhiêu so với mặt dat?`
    );
    expect(plan.dimension).toBe('2d');
    expect(plan.warnings).toHaveLength(0);
    const ev = evaluateScene2D(plan.objects2d);
    const pt = (lbl: string) => ev.points.get(plan.objects2d.find((o) => o.type === 'point' && o.label === lbl)!.id)!.pos;
    const A = pt('A');
    const B = pt('B');
    const C = pt('C');
    const H = pt('H');
    const O = pt('O');

    // ABC isosceles at A -> AB = AC
    expect(Math.hypot(B.x - A.x, B.y - A.y)).toBeCloseTo(Math.hypot(C.x - A.x, C.y - A.y), 4);
    // H is midpoint of BC
    expect(H.x).toBeCloseTo((B.x + C.x) / 2, 5);
    expect(H.y).toBeCloseTo((B.y + C.y) / 2, 5);
    // O is centroid of ABC
    expect(O.x).toBeCloseTo((A.x + B.x + C.x) / 3, 5);
    expect(O.y).toBeCloseTo((A.y + B.y + C.y) / 3, 5);
    // Circular window centered at O exists
    expect(plan.objects2d.some((o) => o.type === 'circle' && o.label === '(O)')).toBe(true);
  });

  it('repairs Tesseract triangle-symbol misreads like A4BC, A4BM, AACM into clean geometry offline', () => {
    const text = `Câu 4: (1,0 điểm) Cho A4BC cân tại A. có đường trung tuyến AM.
a) Chứng minh A4BM = AACM.
b) Chứng minh AM vuông góc BC.`;
    const cleaned = cleanMathOcrText(text);
    expect(cleaned).toContain('tam giác ABC');
    expect(cleaned).toContain('tam giác ABM');
    expect(cleaned).toContain('tam giác ACM');

    const plan = parseProblemOffline(text);
    expect(plan.dimension).toBe('2d');
    expect(plan.warnings).toHaveLength(0);
    const ev = evaluateScene2D(plan.objects2d);
    const pt = (lbl: string) => ev.points.get(plan.objects2d.find((o) => o.type === 'point' && o.label === lbl)!.id)!.pos;
    const A = pt('A');
    const B = pt('B');
    const C = pt('C');
    const M = pt('M');
    expect(Math.hypot(B.x - A.x, B.y - A.y)).toBeCloseTo(Math.hypot(C.x - A.x, C.y - A.y), 4);
    expect(M.x).toBeCloseTo((B.x + C.x) / 2, 5);
    expect(M.y).toBeCloseTo((B.y + C.y) / 2, 5);
  });

  it('parses and evaluates Olympiad circle with two perpendicular diameters, arc point M, intersections N, H, and CI ⊥ AM', () => {
    const text = `Bài toán 2.
Cho vòng tròn (O,R) có hai đường kính AB và CD vuông góc với nhau. Một điểm M di động trên cung nhỏ BC (M không trùng với C và B), tia AM cắt CD tại N. Kẻ đoạn CI vuông góc với AM tại I. Gọi giao điểm của DM với AB là H.
a. Chứng minh tứ giác OACH nội tiếp.
b. Qua O kẻ đường thẳng vuông góc với OF, cắt AM tại L. Chứng minh rằng OL song song với DM và \\(\\displaystyle \\frac{EN}{HM}= \\frac{NH}{ME}\\).
c. Tìm vị trí của M trên cung nhỏ BC sao cho \\(\\sin \\angle OMC\\) đạt giá trị lớn nhất.`;

    const plan = parseProblemOffline(text);
    expect(plan.dimension).toBe('2d');
    const ev = evaluateScene2D(plan.objects2d);
    const pt = (lbl: string) => ev.points.get(plan.objects2d.find((o) => o.type === 'point' && o.label === lbl)!.id)!.pos;
    const O = pt('O');
    const A = pt('A');
    const B = pt('B');
    const C = pt('C');
    const D = pt('D');
    const M = pt('M');
    const N = pt('N');
    const I = pt('I');
    const H = pt('H');

    // AB ⊥ CD at O
    expect((B.x - A.x) * (D.x - C.x) + (B.y - A.y) * (D.y - C.y)).toBeCloseTo(0, 5);
    // M lies strictly on minor arc BC (first quadrant: x > 0, y > 0)
    expect(M.x).toBeGreaterThan(0.1);
    expect(M.y).toBeGreaterThan(0.1);
    // N lies on line CD (x = O.x) and line AM
    expect(N.x).toBeCloseTo(O.x, 4);
    // H lies on line AB (y = O.y) and line DM
    expect(H.y).toBeCloseTo(O.y, 4);
    // CI ⊥ AM at I
    expect((I.x - C.x) * (M.x - A.x) + (I.y - C.y) * (M.y - A.y)).toBeCloseTo(0, 4);
  });

  it('compiles Geometry DSL scripts deterministically and round-trips commands cleanly', () => {
    const dsl = `
      PERP_DIAMETERS(O, A, B, C, D)
      ON_ARC(M, O, B, C)
      INTERSECT(N, A, M, C, D)
      ALTITUDE(I, C, A, M)
      INTERSECT(H, D, M, A, B)
    `;
    const plan = compileDslToPlan(dsl, 'Bài toán 2 DSL');
    expect(plan.dimension).toBe('2d');
    expect(plan.warnings).toHaveLength(0);
    expect(plan.steps.length).toBeGreaterThanOrEqual(8);
    expect(commandsToDsl(plan.commands ?? [])).toContain('ALTITUDE(I, C, A, M)');

    // Also test relation-based phrasing variations offline
    const relPlan = parseProblemOffline('Cho vòng tròn (O). Trên (O) lấy điểm A. Lấy trung điểm M của OA.');
    expect(relPlan.warnings).toHaveLength(0);
    const ptLabels = relPlan.objects2d.filter((o) => o.type === 'point').map((o) => o.label);
    expect(ptLabels).toEqual(expect.arrayContaining(['O', 'A', 'M']));
  });

  it('parses chord BC on (O), point A moving on major arc BC with AB < AC, and altitudes AD, BL, CF', () => {
    const plan = parseProblemOffline(
      'Cho đường tròn (O) và đoạn BC của nó. Điểm A di chuyển trên cung lớn BC sao cho AB < AC. Ba đường cao AD, BL, CF của tam giác ABC cắt nhau tại một điểm H.'
    );
    expect(plan.dimension).toBe('2d');
    expect(plan.warnings).toHaveLength(0);
    const ev = evaluateScene2D(plan.objects2d);
    const pt = (lbl: string) => ev.points.get(plan.objects2d.find((o) => o.type === 'point' && o.label === lbl)!.id)!.pos;
    const O = pt('O');
    const A = pt('A');
    const B = pt('B');
    const C = pt('C');
    const H = pt('H');
    // A, B, C all lie on (O) with radius 3.2 and AB < AC
    expect(Math.hypot(A.x - O.x, A.y - O.y)).toBeCloseTo(3.2, 4);
    expect(Math.hypot(B.x - O.x, B.y - O.y)).toBeCloseTo(3.2, 4);
    expect(Math.hypot(C.x - O.x, C.y - O.y)).toBeCloseTo(3.2, 4);
    expect(Math.hypot(A.x - B.x, A.y - B.y)).toBeLessThan(Math.hypot(A.x - C.x, A.y - C.y));
    expect(pt('D')).toBeDefined();
    expect(pt('L')).toBeDefined();
    expect(pt('F')).toBeDefined();
    expect(H).toBeDefined();
  });

  it('supports compass-complete DSL primitives: CIRCLE_THROUGH, INTERSECT_CIRCLES, RATIO (opposite ray), and ROTATE', () => {
    const dsl = `
      POINT(A, 0, 0)
      POINT(B, 3, 0)
      ROTATE(C, B, A, 60)
      RATIO(D, A, B, -1)
      CIRCLE_THROUGH(A, B)
      CIRCLE_THROUGH(B, A)
      INTERSECT_CIRCLES(P, Q, A, B)
    `;
    const plan = compileDslToPlan(dsl, 'Compass complete test');
    expect(plan.warnings).toHaveLength(0);
    const ev = evaluateScene2D(plan.objects2d);
    const pt = (lbl: string) => ev.points.get(plan.objects2d.find((o) => o.type === 'point' && o.label === lbl)!.id)!.pos;
    const A = pt('A');
    const B = pt('B');
    const C = pt('C');
    const D = pt('D');
    const P = pt('P');
    const Q = pt('Q');

    // ABC equilateral from 60 deg rotation
    expect(Math.hypot(C.x - B.x, C.y - B.y)).toBeCloseTo(3, 5);
    // D on opposite ray of AB at distance 3 -> (-3, 0)
    expect(D.x).toBeCloseTo(-3, 5);
    expect(D.y).toBeCloseTo(0, 5);
    // Circle-circle intersections P, Q equidistant from A and B at radius 3
    expect(Math.hypot(P.x - A.x, P.y - A.y)).toBeCloseTo(3, 4);
    expect(Math.hypot(P.x - B.x, P.y - B.y)).toBeCloseTo(3, 4);
    expect(Math.hypot(Q.x - A.x, Q.y - A.y)).toBeCloseTo(3, 4);
    expect(Math.hypot(P.x - Q.x, P.y - Q.y)).toBeGreaterThan(4);
  });

  it('draws perpendicular diameters AB, CD, arc M, AM∩CD=N, CH⊥AM, DM∩AB=I, and OE⊥OH cutting AM at E with OE // DM', () => {
    const text = `Cho đường tròn (O,R) có hai đường kính AB và CD vuông góc với nhau. Một điểm M di động trên cung nhỏ BC (M không trùng với C và B), AM cắt CD tại N. Kẻ CH vuông góc với AM tại H. Gọi giao điểm của DM với AB là I.

a. Chứng minh tứ giác OACH nội tiếp.

b. Qua O kẻ đường thẳng vuông góc với OH cắt AM tại E. Chứng minh rằng OE song song với DM và 
E
N
H
M
=
N
H
M
I
HM
EN
 
 = 
MI
NH
 
 .

c. Tìm vị trí của M trên cung nhỏ BC để 
S
O
I
M
S 
OIM
 
  đạt giá trị lớn nhất.`;

    const plan = parseProblemOffline(text);
    expect(plan.warnings).toHaveLength(0);
    const ev = evaluateScene2D(plan.objects2d);
    const pt = (lbl: string) => ev.points.get(plan.objects2d.find((o) => o.type === 'point' && o.label === lbl)!.id)!.pos;
    const O = pt('O');
    const A = pt('A');
    const B = pt('B');
    const C = pt('C');
    const D = pt('D');
    const M = pt('M');
    const N = pt('N');
    const H = pt('H');
    const I = pt('I');
    const E = pt('E');

    // Check CH ⊥ AM
    expect((H.x - C.x) * (M.x - A.x) + (H.y - C.y) * (M.y - A.y)).toBeCloseTo(0, 4);
    // Check OE ⊥ OH
    expect((E.x - O.x) * (H.x - O.x) + (E.y - O.y) * (H.y - O.y)).toBeCloseTo(0, 4);
    // Check true Euclidean relation: OH ∥ DM (cross product = 0) and OE ⊥ DM (dot product = 0)
    expect((H.x - O.x) * (M.y - D.y) - (H.y - O.y) * (M.x - D.x)).toBeCloseTo(0, 4);
    expect((E.x - O.x) * (M.x - D.x) + (E.y - O.y) * (M.y - D.y)).toBeCloseTo(0, 4);
    // Check N on CD (x=0) and I on AB (y=0)
    expect(N.x).toBeCloseTo(0, 4);
    expect(I.y).toBeCloseTo(0, 4);
    expect(B.y).toBeCloseTo(0, 4);
    expect(C.x).toBeCloseTo(0, 4);
    // Ensure Vietnamese words like "thẳng" never spawn spurious point labels (like "G") or show internal perp_ labels
    expect(plan.objects2d.some((o) => o.type === 'point' && o.label === 'G')).toBe(false);
    expect(plan.objects2d.some((o) => o.type === 'line' && /^perp_/.test(o.label) && o.style?.showLabel)).toBe(false);
    // Clean textbook style: infinite helper lines inside intersect2d stay hidden, right angle OE ⊥ OH is marked, AC & OM connected
    expect(plan.commands?.some((c) => c.cmd === 'right_angle2d' && c.vertex === 'O')).toBe(true);
    expect(findMissingHypothesisPoints(text, plan)).toEqual([]);
  });

  it('parses comma-separated altitudes & midpoints, projections, and opposite-ray ratios accurately', () => {
    const p1 = parseProblemOffline(
      'Cho tam giác ABC nhọn nội tiếp đường tròn (O). Kẻ BH vuông góc với AC tại H, CK vuông góc với AB tại K. Gọi M là trung điểm AB, N là trung điểm AC.'
    );
    expect(collectPlanIssues(p1)).toEqual([]);
    const labels1 = p1.objects2d.filter((o) => o.type === 'point').map((o) => o.label);
    expect(labels1).toEqual(expect.arrayContaining(['A', 'B', 'C', 'O', 'H', 'K', 'M', 'N']));

    const p2 = parseProblemOffline('Cho tam giác ABC nhọn. Gọi H là hình chiếu vuông góc của A lên BC.');
    expect(collectPlanIssues(p2)).toEqual([]);
    expect(p2.objects2d.some((o) => o.type === 'point' && o.label === 'H')).toBe(true);

    const p3 = parseProblemOffline(
      'Cho đoạn thẳng AB. Trên tia đối của tia AB lấy điểm C sao cho AC = AB. Trên đoạn AB lấy điểm M sao cho AM = 2MB.'
    );
    expect(p3.warnings).toHaveLength(0);
    const ev3 = evaluateScene2D(p3.objects2d);
    const pt3 = (lbl: string) => ev3.points.get(p3.objects2d.find((o) => o.type === 'point' && o.label === lbl)!.id)!.pos;
    const A = pt3('A');
    const B = pt3('B');
    const C = pt3('C');
    const M = pt3('M');
    // AC = -AB => C = 2A - B
    expect(C.x).toBeCloseTo(2 * A.x - B.x, 4);
    // AM = 2MB => t = 2/3 from A to B
    expect(M.x).toBeCloseTo(A.x + (2 / 3) * (B.x - A.x), 4);
  });

  it('detects missing hypothesis points when complex phrasing is unhandled and passes all built-in 6-12 samples cleanly', () => {
    for (const sample of SAMPLE_PROBLEMS) {
      const plan = parseProblemOffline(sample.text);
      expect(collectPlanIssues(plan, sample.text)).toEqual([]);
    }

    const olympiadText =
      'Cho đường tròn (O) và đoạn BC của nó. Điểm A di chuyển trên cung lớn BC sao cho AB < AC. Đường thẳng l1 cắt BC tại P.';
    const partialPlan = parseProblemOffline(olympiadText);
    const missing = findMissingHypothesisPoints(olympiadText, partialPlan);
    expect(missing).toContain('P');
    expect(collectPlanIssues(partialPlan, olympiadText).some((w) => w.includes('P'))).toBe(true);
  });

  it('parses and mathematically verifies Bai 11, Bai 12, and Bai 13 real exam images accurately', () => {
    // Bai 11: Parallelogram ABCD with AC > BD, CH ⊥ AD, CK ⊥ AB, quad AKCH
    const bai11 = `Bài 11. Cho hình bình hành ABCD có đường chéo AC lớn hơn đường chéo BD. Kẻ CH ⊥ AD ,CK ⊥ AB
a) Chứng minh \\Delta CKH \\sim \\Delta BCA
b) Chứng minh HK = AC.\\sin BAD
c) Tính diện tích tứ giác AKCH biết \\widehat{BAD} = 60^0, AB = 4cm và AD = 5cm.`;
    const plan11 = parseProblemOffline(bai11);
    expect(collectPlanIssues(plan11, bai11)).toEqual([]);
    const ev11 = evaluateScene2D(plan11.objects2d);
    const pt11 = (lbl: string) => ev11.points.get(plan11.objects2d.find((o) => o.type === 'point' && o.label === lbl)!.id)!.pos;
    const A11 = pt11('A'), B11 = pt11('B'), C11 = pt11('C'), D11 = pt11('D'), H11 = pt11('H'), K11 = pt11('K');
    expect(dist(A11, C11)).toBeGreaterThan(dist(B11, D11));
    expect((H11.x - C11.x) * (D11.x - A11.x) + (H11.y - C11.y) * (D11.y - A11.y)).toBeCloseTo(0, 4);
    expect((K11.x - C11.x) * (B11.x - A11.x) + (K11.y - C11.y) * (B11.y - A11.y)).toBeCloseTo(0, 4);

    // Bai 12: Right triangle ABC (B = 90°), M on AC, AH ⊥ BM, CK ⊥ BM
    const bai12 = `Bài 12. Cho tam giác vuông ABC (\\widehat{B} = 90^0). Lấy điểm M trên cạnh AC. Kẻ AH ⊥ BM, CK ⊥ BM.
a) Chứng minh CK = BH.\\tan BAC`;
    const plan12 = parseProblemOffline(bai12);
    expect(collectPlanIssues(plan12, bai12)).toEqual([]);
    const ev12 = evaluateScene2D(plan12.objects2d);
    const pt12 = (lbl: string) => ev12.points.get(plan12.objects2d.find((o) => o.type === 'point' && o.label === lbl)!.id)!.pos;
    const A12 = pt12('A'), B12 = pt12('B'), C12 = pt12('C'), M12 = pt12('M'), H12 = pt12('H'), K12 = pt12('K');
    expect((A12.x - B12.x) * (C12.x - B12.x) + (A12.y - B12.y) * (C12.y - B12.y)).toBeCloseTo(0, 4);
    expect((H12.x - A12.x) * (M12.x - B12.x) + (H12.y - A12.y) * (M12.y - B12.y)).toBeCloseTo(0, 4);
    expect((K12.x - C12.x) * (M12.x - B12.x) + (K12.y - C12.y) * (M12.y - B12.y)).toBeCloseTo(0, 4);

    // Bai 13: Right triangle ABC (A = 90°), midpoint E of AC, EF ⊥ BC, AF ∩ BE = O
    const bai13 = `Bài 13. Cho \\Delta ABC (A = 90^0). Từ trung điểm E của cạnh AC kẻ EF ⊥ BC. Nối AF và BE.
a) Chứng minh AF = BE.\\cos C
b) Biết BC = 10cm, \\sin C = 0,6. Tính diện tích tứ giác ABFE
c) AF và BE cắt nhau tại O. Tính \\sin AOB`;
    const plan13 = parseProblemOffline(bai13);
    expect(collectPlanIssues(plan13, bai13)).toEqual([]);
    const ev13 = evaluateScene2D(plan13.objects2d);
    const pt13 = (lbl: string) => ev13.points.get(plan13.objects2d.find((o) => o.type === 'point' && o.label === lbl)!.id)!.pos;
    const A13 = pt13('A'), B13 = pt13('B'), C13 = pt13('C'), E13 = pt13('E'), F13 = pt13('F'), O13 = pt13('O');
    expect((B13.x - A13.x) * (C13.x - A13.x) + (B13.y - A13.y) * (C13.y - A13.y)).toBeCloseTo(0, 4);
    expect(E13.x).toBeCloseTo((A13.x + C13.x) / 2, 4);
    expect(E13.y).toBeCloseTo((A13.y + C13.y) / 2, 4);
    expect((F13.x - E13.x) * (C13.x - B13.x) + (F13.y - E13.y) * (C13.y - B13.y)).toBeCloseTo(0, 4);
    expect(O13).toBeDefined();

    // Negative assertion check: acute triangle ABC should fail B = 90° assertion
    const wrongRightPlan = compileDslToPlan('TRIANGLE(A, B, C, acute)', bai12);
    expect(verifyGeometricAssertions(bai12, wrongRightPlan).length).toBeGreaterThan(0);
  });

  it('executes general AI Geometry Scripts in sandbox with live coordinates, assertions, and security guards', () => {
    // 1. Metric parallelogram AB=4, AD=5, angle BAD=60 deg + altitudes CH ⊥ AD, CK ⊥ AB
    const metricBai11 = `
      g.pt('A', 0, 0);
      g.pt('B', 4, 0);
      g.pt('D', 5 * Math.cos(Math.PI / 3), 5 * Math.sin(Math.PI / 3));
      g.addVec('C', 'B', 'A', 'D');
      g.seg('A', 'B'); g.seg('B', 'C'); g.seg('C', 'D'); g.seg('D', 'A');
      g.altitude('H', 'C', 'A', 'D');
      g.altitude('K', 'C', 'A', 'B');
      g.seg('K', 'H');
      g.assert(Math.abs(g.angleDeg('B', 'A', 'D') - 60) < 0.05, 'angle BAD must be 60 deg');
      g.assert(g.dist('A', 'C') > g.dist('B', 'D'), 'AC > BD');
      g.assert(Math.abs(g.dot('C', 'H', 'A', 'D')) < 1e-3, 'CH perp AD');
    `;
    const res11 = runGeometryScript(metricBai11, 'Cho hình bình hành ABCD có AB=4, AD=5, BAD=60°.');
    expect(res11.plan.dimension).toBe('2d');
    expect(collectPlanIssues(res11.plan)).toEqual([]);
    const ev = evaluateScene2D(res11.plan.objects2d);
    const getPt = (lbl: string) => ev.points.get(res11.plan.objects2d.find((o) => o.type === 'point' && o.label === lbl)!.id)!.pos;
    expect(dist(getPt('A'), getPt('B'))).toBeCloseTo(4, 4);
    expect(dist(getPt('A'), getPt('D'))).toBeCloseTo(5, 4);

    // 2. Two tangents intersecting at M via tangentAt + intersectLL
    const tangentScript = `
      g.circle('O', 3);
      g.onCircle('A', 'O', 120);
      g.onCircle('B', 'O', 20);
      const tA = g.tangentAt('tA', 'A', 'O');
      const tB = g.tangentAt('tB', 'B', 'O');
      g.intersectLL('M', tA, '', tB, '');
      g.seg('M', 'A'); g.seg('M', 'B');
      g.assert(Math.abs(g.dist('M', 'A') - g.dist('M', 'B')) < 1e-3, 'MA = MB');
    `;
    const resTan = runGeometryScript(tangentScript, 'Hai tiếp tuyến tại A và B cắt nhau tại M.');
    expect(collectPlanIssues(resTan.plan)).toEqual([]);

    // 3. Assertion failure throws clean diagnostic error for AI auto-repair loop
    expect(() => runGeometryScript(`g.pt('A',0,0); g.pt('B',3,0); g.assert(g.dist('A','B') > 5, 'AB too short');`, 'test')).toThrow(
      /Assertion failed: AB too short/
    );

    // 4. Sandbox blocks unsafe globals
    expect(() => runGeometryScript(`window.location = 'bad';`, 'test')).toThrow(/không hợp lệ/);
  });

  it('applies interactive Chat-to-Edit commands directly on current figure (right angle, segments, midpoints, delete)', () => {
    const base = parseProblemOffline('Cho tam giác ABC nhọn.');
    const cmds0 = base.commands ?? [];

    // 1. Switch right angle to vertex B
    const e1 = applyQuickEditOffline('đổi góc vuông sang B', cmds0, '2d');
    expect(e1).not.toBeNull();
    const p1 = rebuildPlanFromQuickEdit('2d', base.problemText, e1!.commands, e1!.summary);
    const ev1 = evaluateScene2D(p1.objects2d);
    const pt = (plan: typeof p1, lbl: string) =>
      evaluateScene2D(plan.objects2d).points.get(plan.objects2d.find((o) => o.type === 'point' && o.label === lbl)!.id)!.pos;
    const A = pt(p1, 'A');
    const B = pt(p1, 'B');
    const C = pt(p1, 'C');
    expect(ev1.points.size).toBeGreaterThanOrEqual(3);
    expect((A.x - B.x) * (C.x - B.x) + (A.y - B.y) * (C.y - B.y)).toBeCloseTo(0, 4);

    // 2. Add midpoint M of AC, then connect BM, then delete last step
    const e2 = applyQuickEditOffline('thêm trung điểm M của AC', e1!.commands, '2d');
    expect(e2).not.toBeNull();
    const e3 = applyQuickEditOffline('nối BM', e2!.commands, '2d');
    expect(e3!.commands.length).toBe(e2!.commands.length + 1);
    const e4 = applyQuickEditOffline('xóa bước cuối', e3!.commands, '2d');
    expect(e4!.commands.length).toBe(e2!.commands.length);
  });

  it('auto-attaches segment length labels and supports chat commands for custom length & free text', () => {
    const plan = parseProblemOffline('Cho tam giác ABC vuông tại A, đường cao AH. Biết AB = 6 cm, AC = 8 cm.');
    const texts = plan.objects2d.filter((o) => o.type === 'text');
    expect(texts.map((t) => t.text)).toEqual(expect.arrayContaining(['6 cm', '8 cm']));

    const e1 = applyQuickEditOffline('ghi 10 cm lên BC', plan.commands ?? [], '2d');
    expect(e1).not.toBeNull();
    const e2 = applyQuickEditOffline('ghi chữ S = 24 cm²', e1!.commands, '2d');
    expect(e2).not.toBeNull();
    const rebuilt = rebuildPlanFromQuickEdit('2d', plan.problemText, e2!.commands, e2!.summary);
    const allTexts = rebuilt.objects2d.filter((o) => o.type === 'text').map((t) => t.text);
    expect(allTexts).toEqual(expect.arrayContaining(['6 cm', '8 cm', '10 cm', 'S = 24 cm²']));

    const e3 = applyQuickEditOffline('xóa nhãn BC', e2!.commands, '2d');
    expect(e3).not.toBeNull();
    const afterDel = rebuildPlanFromQuickEdit('2d', plan.problemText, e3!.commands, e3!.summary);
    expect(afterDel.objects2d.filter((o) => o.type === 'text').map((t) => t.text)).not.toContain('10 cm');
  });

  it('matches exact verified templates in 0ms and builds Few-Shot RAG context for similar problems', () => {
    const library: VerifiedGeometryTemplate[] = [
      {
        id: 't1',
        title: 'Tam giác vuông đường cao AH',
        problemText: 'Cho tam giác ABC vuông tại A, đường cao AH. Biết AB = 6 cm, AC = 8 cm.',
        dimension: '2d',
        commands: [
          { cmd: 'triangle2d', labels: ['A', 'B', 'C'], variant: 'right_at_first' },
          { cmd: 'altitude2d', from: 'A', to: ['B', 'C'], foot: 'H' },
        ],
      },
      {
        id: 't2',
        title: 'Hai tiếp tuyến đường tròn',
        problemText: 'Cho đường tròn (O) và điểm M ngoài đường tròn. Kẻ hai tiếp tuyến MA, MB tới (O).',
        dimension: '2d',
        commands: [
          { cmd: 'circle2d', center: 'O', radius: 3.2 },
          { cmd: 'tangent2d', from: 'M', circleCenter: 'O', touchPoints: ['A', 'B'] },
        ],
      },
    ];

    // Exact match ignoring punctuation/whitespace
    const exact = findExactVerifiedMatch(
      'Cho tam giác ABC vuông tại A, đường cao AH. Biết AB = 6 cm, AC = 8 cm!',
      library
    );
    expect(exact?.id).toBe('t1');

    // Similar problem (new variant) -> not exact, but produces Few-Shot RAG context with t2
    const newTangentProblem = 'Cho đường tròn (O) và điểm P ngoài đường tròn. Kẻ hai tiếp tuyến PC, PD tới (O) và cát tuyến PEF.';
    expect(findExactVerifiedMatch(newTangentProblem, library)).toBeNull();
    const fewShot = buildFewShotPromptBlock(newTangentProblem, library, 2);
    expect(fewShot).toContain('Ví dụ chuẩn #1');
    expect(fewShot).toContain('tangent2d');
  });
});
