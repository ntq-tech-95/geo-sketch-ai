import { evaluateScene2D } from '../engine2d/solver';
import { evaluateScene3D } from '../engine3d/solver';
import { AI_PROVIDER_PRESETS, AIProviderId, callOpenAICompatible } from './aiProvider';
import { commandsToDsl, parseGeometryDsl } from './dslParser';
import { callGeminiWithRetry } from './geminiTransport';
import { extractTextFromImageOcr } from './ocrScanner';
import { findMissingHypothesisPoints, parseProblemOffline, verifyGeometricAssertions } from './offlineParser';
import { compilePlanCommands } from './planBuilder';
import { cleanGeometryScriptCode, runGeometryScript } from './scriptSolver';
import { ConstructionPlan, PlanCommand } from './types';

const SYSTEM_PROMPT = `Bạn là trợ lý chuyên gia hình học (2D & 3D) cho phần mềm GeoSketch AI.
Nhiệm vụ:
1. Nếu có ảnh/PDF: đọc CHÍNH XÁC NGUYÊN VĂN đề toán tiếng Việt vào "problemText" (giữ đúng tên điểm, ký hiệu vuông góc, song song, tỉ số).
2. Xuất DUY NHẤT JSON thuần (không viết <think>, không giải thích dài):
{
  "problemText": "Nguyên văn đề bài",
  "dimension": "2d" hoặc "3d",
  "title": "Tiêu đề ngắn",
  "commands": [...],
  "warnings": []
}

Lệnh 2D ("dimension":"2d"):
- triangle2d: {"cmd":"triangle2d","labels":["A","B","C"],"variant":"acute|right_at_first|isosceles|equilateral","inscribedIn":"O","stepTitle":"...","explanation":"..."} (Vuông tại B => labels:["B","A","C"], variant:"right_at_first")
- quad2d: {"cmd":"quad2d","labels":["A","B","C","D"],"variant":"square|rectangle|parallelogram|rhombus|trapezoid_right|trapezoid_isosceles|cyclic|general","circleLabel":"O"}
- circle2d: {"cmd":"circle2d","center":"O","radius":3.2} | {"circumcircleOf":["A","B","C"]} | {"diameter":["A","B"]}
- point_on_circle2d: {"cmd":"point_on_circle2d","label":"M","circleCenter":"O","angleDeg":60}
- midpoint2d: {"cmd":"midpoint2d","label":"M","p1":"A","p2":"B"}
- altitude2d: {"cmd":"altitude2d","from":"A","to":["B","C"],"foot":"H"}
- perpendicular2d: {"cmd":"perpendicular2d","through":"M","to":["B","C"],"foot":"H"}
- parallel2d: {"cmd":"parallel2d","through":"M","to":["B","C"]}
- angle_bisector2d: {"cmd":"angle_bisector2d","p1":"B","vertex":"A","p3":"C","intersectOpposite":true,"foot":"D"}
- perp_bisector2d: {"cmd":"perp_bisector2d","p1":"A","p2":"B"}
- tangent2d: {"cmd":"tangent2d","from":"M","circleCenter":"O","touchPoints":["A","B"]} hoặc {"from":"A","circleCenter":"O","atPoint":true}
- center_special2d: {"cmd":"center_special2d","kind":"orthocenter|centroid|circumcenter|incenter","label":"H","triangle":["A","B","C"]}
- reflection2d: {"cmd":"reflection2d","label":"D","point":"A","acrossPoint":"M"} hoặc acrossLine:["B","C"]
- intersect2d: {"cmd":"intersect2d","label":"E","obj1":{"kind":"line","p1":"A","p2":"D"},"obj2":{"kind":"circle","center":"O"},"excludeLabel":"A"}
- segment2d: {"cmd":"segment2d","p1":"M","p2":"N","dashed":false}

Lệnh 3D ("dimension":"3d"):
- pyramid3d: {"cmd":"pyramid3d","apex":"S","base":["A","B","C","D"],"baseType":"square|rectangle|parallelogram|rhombus|triangle|right_triangle|equilateral_triangle|trapezoid_right","heightMode":"perp_first|regular_center|slanted","baseCenterLabel":"O"}
- prism3d: {"cmd":"prism3d","bottom":["A","B","C"],"top":["A'","B'","C'"],"isRight":true,"baseType":"triangle|square|rectangle"}
- round_solid3d: {"cmd":"round_solid3d","variant":"cone|cylinder|sphere","center":"O","apexOrTop":"S"}
- midpoint3d, ratio_point3d (t:0..1), centroid3d (points:[...]), projection3d (from,to:[A,B]), intersect_lines3d (l1,l2), intersect_line_plane3d (line,plane), segment3d (p1,p2), face3d (pointIds,isCrossSection:true).

Ví dụ chuẩn:
{"problemText":"Cho tam giác ABC nhọn, đường cao AD, BE cắt nhau tại H.","dimension":"2d","title":"Tam giác ABC hai đường cao","commands":[{"cmd":"triangle2d","labels":["A","B","C"],"variant":"acute","stepTitle":"Dựng tam giác ABC"},{"cmd":"altitude2d","from":"A","to":["B","C"],"foot":"D","stepTitle":"Kẻ đường cao AD"},{"cmd":"altitude2d","from":"B","to":["A","C"],"foot":"E","stepTitle":"Kẻ đường cao BE"},{"cmd":"center_special2d","kind":"orthocenter","label":"H","triangle":["A","B","C"],"stepTitle":"Xác định trực tâm H"}]}`;

/** Strip hidden reasoning blocks (<think>...</think>) and markdown fences before JSON parsing. */
export function extractCleanAIJson<T = Record<string, unknown>>(rawText: string): T {
  const withoutThink = rawText
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/```json\s*/gi, '')
    .replace(/```/g, '')
    .trim();
  const jsonMatch = withoutThink.match(/\{[\s\S]*\}/);
  return JSON.parse(jsonMatch ? jsonMatch[0] : withoutThink) as T;
}

function toPointArray(val: unknown, expectedLen?: number): string[] | undefined {
  if (Array.isArray(val)) {
    return val.map((v) => String(v).trim()).filter(Boolean);
  }
  if (typeof val === 'string') {
    const tokens = val.match(/[A-Z][0-9']*/g) ?? [];
    if (tokens.length > 0 && (!expectedLen || tokens.length >= expectedLen)) {
      return tokens;
    }
  }
  return undefined;
}

/** Repair common AI JSON schema slips before handing commands to compilePlanCommands. */
export function normalizeAICommands(rawCommands: unknown[]): PlanCommand[] {
  const out: PlanCommand[] = [];
  for (const item of rawCommands) {
    if (!item || typeof item !== 'object') continue;
    const c = { ...(item as Record<string, unknown>) };
    const cmd = typeof c.cmd === 'string' ? c.cmd.trim() : '';
    if (!cmd) continue;
    c.cmd = cmd;

    for (const key of ['labels', 'base', 'bottom', 'top', 'triangle', 'circumcircleOf', 'incircleOf', 'points', 'pointIds']) {
      if (key in c) {
        const arr = toPointArray(c[key]);
        if (arr) c[key] = arr;
      }
    }
    for (const pairKey of ['to', 'diameter', 'acrossLine', 'l1', 'l2', 'line', 'touchPoints']) {
      if (pairKey in c) {
        const arr = toPointArray(c[pairKey], 1);
        if (arr) c[pairKey] = pairKey === 'touchPoints' ? arr.slice(0, 2) : arr.slice(0, 2);
      }
    }
    if ('plane' in c) {
      const arr = toPointArray(c.plane, 3);
      if (arr) c.plane = arr.slice(0, 3);
    }

    if (cmd === 'triangle2d' && typeof c.variant === 'string') {
      const v = c.variant.toLowerCase();
      if (v === 'right' || v === 'right_triangle' || v === 'right_isosceles' || v === 'vuong') {
        c.variant = 'right_at_first';
      } else if (v === 'regular' || v === 'deu') {
        c.variant = 'equilateral';
      } else if (v === 'can') {
        c.variant = 'isosceles';
      }
    }

    if (cmd === 'quad2d' && typeof c.variant === 'string') {
      const v = c.variant.toLowerCase();
      if (v === 'trapezium' || v === 'trapezoid') c.variant = 'trapezoid_right';
    }

    if (cmd === 'pyramid3d' && typeof c.baseType === 'string') {
      const b = c.baseType.toLowerCase();
      if (b === 'right') c.baseType = 'right_triangle';
      else if (b === 'equilateral') c.baseType = 'equilateral_triangle';
    }

    out.push(c as unknown as PlanCommand);
  }
  return out;
}

export interface GeminiParseInput {
  provider?: AIProviderId;
  baseUrl?: string;
  apiKey: string;
  model?: string;
  proxyUrl?: string;
  licenseToken?: string;
  problemText?: string;
  fewShotContext?: string;
  attachment?: {
    base64Data: string;
    mimeType: string;
  };
}

export async function parseWithGemini(input: GeminiParseInput): Promise<ConstructionPlan> {
  const provider: AIProviderId = input.provider ?? 'gemini';
  const apiKey = input.apiKey.trim();
  const model = input.model?.trim() || AI_PROVIDER_PRESETS[provider].defaultModel;

  let rawText = '';

  if (provider !== 'gemini') {
    if (input.attachment?.mimeType === 'application/pdf') {
      throw new Error(
        `Nhà cung cấp ${provider.toUpperCase()} không nhận file PDF trực tiếp. Bạn hãy chụp màn hình trang đề PDF rồi Ctrl+V dán ảnh vào đây!`
      );
    }
    const userPrompt = input.attachment
      ? input.problemText?.trim()
        ? `Hãy đọc ảnh đề toán đính kèm kết hợp ghi chú sau để dựng hình:\n${input.problemText}`
        : 'Hãy đọc đề toán hình học trong ảnh này và xuất JSON các bước dựng hình theo đúng schema.'
      : input.problemText?.trim()
        ? `Đề bài toán:\n${input.problemText}\n\nHãy phân tích và trả về JSON các bước dựng hình theo đúng schema.`
        : '';
    if (!userPrompt) {
      throw new Error('Chưa có đề bài hoặc hình ảnh để phân tích.');
    }
    if (provider === 'groq' && apiKey.startsWith('AIza')) {
      throw new Error('Bạn đang dùng nhầm khóa Gemini (AIza...) cho Groq. Hãy vào Cài đặt dán Groq API Key (bắt đầu bằng gsk_) từ console.groq.com/keys.');
    }
    if ((provider === 'openai' || provider === 'openrouter') && apiKey.startsWith('AIza')) {
      throw new Error(`Bạn đang dùng nhầm khóa Gemini (AIza...) cho ${provider.toUpperCase()}. Hãy nhập đúng API Key của ${provider.toUpperCase()} trong Cài đặt.`);
    }
    try {
      rawText = await callOpenAICompatible({
        baseUrl: input.baseUrl || '',
        apiKey,
        proxyUrl: input.proxyUrl,
        model,
        systemPrompt: SYSTEM_PROMPT,
        userText: userPrompt,
        image: input.attachment,
        temperature: 0.15,
        jsonMode: true,
      });
    } catch (firstErr) {
      const errMsg = firstErr instanceof Error ? firstErr.message : '';
      // If selected OpenAI-compatible model does not accept image_url directly, read image text locally with OCR and send text to the AI chat model
      if (
        input.attachment?.mimeType?.startsWith('image/') &&
        /vision|image_url|multimodal|image.*not.*support|unsupported.*image|400|404|model_not_found/i.test(errMsg)
      ) {
        const ocrText = await extractTextFromImageOcr(input.attachment.base64Data, input.attachment.mimeType);
        if (!ocrText) throw firstErr;
        const combinedText = input.problemText?.trim()
          ? `${ocrText}\n\nGhi chú thêm: ${input.problemText}`
          : ocrText;
        rawText = await callOpenAICompatible({
          baseUrl: input.baseUrl || '',
          apiKey,
          proxyUrl: input.proxyUrl,
          model,
          systemPrompt: SYSTEM_PROMPT,
          userText: `Đề bài toán (đã trích xuất từ ảnh):\n${combinedText}\n\nHãy phân tích và trả về JSON các bước dựng hình theo đúng schema.`,
          temperature: 0.15,
          jsonMode: true,
        });
      } else {
        throw firstErr;
      }
    }
  } else {
    const useProxy = !apiKey && Boolean(input.proxyUrl?.trim() && input.licenseToken?.trim());
    if (!apiKey && !useProxy) {
      throw new Error('Vui lòng nhập API Key hoặc chọn Ollama Offline / kích hoạt Server NTQ TECH trong phần Cài đặt.');
    }

    const parts: Array<Record<string, unknown>> = [{ text: SYSTEM_PROMPT }];
    if (input.attachment) {
      parts.push({
        inlineData: {
          mimeType: input.attachment.mimeType,
          data: input.attachment.base64Data,
        },
      });
      parts.push({
        text: input.problemText?.trim()
          ? `Hãy đọc ảnh/tài liệu đính kèm kết hợp ghi chú sau để dựng hình: ${input.problemText}`
          : 'Hãy đọc đề toán hình học trong ảnh/tài liệu này và xuất JSON các bước dựng hình.',
      });
    } else if (input.problemText?.trim()) {
      parts.push({
        text: `Đề bài toán:\n${input.problemText}\n\nHãy phân tích và trả về JSON các bước dựng hình.`,
      });
    } else {
      throw new Error('Chưa có đề bài hoặc hình ảnh để phân tích.');
    }

    const payload = {
      contents: [{ role: 'user', parts }],
      generationConfig: {
        temperature: 0.15,
        responseMimeType: 'application/json',
      },
    };

    const data = (await callGeminiWithRetry({
      apiKey,
      proxyUrl: input.proxyUrl,
      licenseToken: input.licenseToken,
      model,
      fallbackModels: ['gemini-4-argon', 'gemini-4-carbon'],
      payload,
    })) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };

    rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
  }

  if (!rawText) {
    throw new Error('AI không trả về nội dung phân tích.');
  }

  const parsed = extractCleanAIJson<{
    problemText?: string;
    dimension?: '2d' | '3d';
    title?: string;
    commands?: unknown[];
    warnings?: string[];
  }>(rawText);

  const dimension = parsed.dimension === '3d' ? '3d' : '2d';
  const commands = Array.isArray(parsed.commands) ? normalizeAICommands(parsed.commands) : [];
  const finalProblem = parsed.problemText || input.problemText || 'Đề bài từ ảnh / file';
  const defaultTitle =
    parsed.title || (provider === 'gemini' ? 'Bài toán từ Gemini AI' : `Bài toán từ ${provider.toUpperCase()} AI`);

  const aiPlan = compilePlanCommands(
    dimension,
    defaultTitle,
    finalProblem,
    commands,
    'gemini',
    parsed.warnings ?? []
  );

  // Cross-check with deterministic Vietnamese geometry parser: if AI missed steps or objects on standard curriculum problems, upgrade accuracy with deterministic construction
  if (finalProblem.trim().length > 10) {
    const offlinePlan = parseProblemOffline(finalProblem);
    const aiObjs = aiPlan.objects2d.length + aiPlan.objects3d.length;
    const offlineObjs = offlinePlan.objects2d.length + offlinePlan.objects3d.length;
    if (
      aiObjs === 0 ||
      aiPlan.steps.length === 0 ||
      (offlineObjs > aiObjs && offlinePlan.steps.length >= 2 && offlinePlan.warnings.length <= aiPlan.warnings.length)
    ) {
      return {
        ...offlinePlan,
        title: defaultTitle,
        source: 'gemini',
        warnings: [
          `AI đã đọc đề và bộ giải hình học chuẩn hóa tự động dựng chính xác (${offlineObjs} đối tượng).`,
          ...offlinePlan.warnings,
        ],
      };
    }
  }

  return aiPlan;
}

const FAST_OCR_POLISH_PROMPT = `Bạn là trợ lý chuẩn hóa đề toán hình học tiếng Việt.
Nhiệm vụ DUY NHẤT:
- Nếu nhận được văn bản OCR thô (hoặc ảnh đề), hãy sửa chính tả tiếng Việt và ký hiệu hình học bị lỗi OCR (ví dụ: A4BC hoặc AABC -> tam giác ABC, can tai -> cân tại, trung tuyên -> trung tuyến).
- Chuyển các ký hiệu LaTeX rối như \\(\\displaystyle \\frac{EN}{HM}\\) thành công thức gọn (hoặc $...$ sạch sẽ nếu cần), KHÔNG để rác \\displaystyle.
- Giữ nguyên tên các điểm (A, B, C, H, M, N, I, O, S...), số đo và giả thiết bài toán.
- CHỈ trả về nguyên văn đề bài đã làm sạch bằng tiếng Việt (không giải bài, không bọc markdown, không viết <think>).`;

/** Extract raw OCR (if image without text) and clean Vietnamese geometry typos using fast AI, returning plain polished text only (no auto-draw). */
export async function polishGeometryTextWithAI(
  input: GeminiParseInput,
  onOcrProgress?: (pct: number) => void,
  forceScanAttachment = false
): Promise<string> {
  const provider: AIProviderId = input.provider ?? 'gemini';
  const apiKey = input.apiKey.trim();
  const baseModel = input.model?.trim() || AI_PROVIDER_PRESETS[provider].defaultModel;
  const textModel =
    provider === 'groq' && /qwen3\.8|vision/i.test(baseModel) ? 'llama-3.1-8b-instant' : baseModel;

  let workingText = forceScanAttachment ? '' : input.problemText?.trim() || '';

  if (input.attachment?.mimeType?.startsWith('image/') && (forceScanAttachment || !workingText)) {
    workingText = await extractTextFromImageOcr(input.attachment.base64Data, input.attachment.mimeType, onOcrProgress);
  }

  if (!workingText && input.attachment?.mimeType?.startsWith('image/')) {
    // Fallback to Vision AI plain-text transcription if local OCR extracted nothing
    if (provider === 'gemini') {
      const data = (await callGeminiWithRetry({
        apiKey,
        proxyUrl: input.proxyUrl,
        licenseToken: input.licenseToken,
        model: baseModel,
        fallbackModels: ['gemini-4-argon', 'gemini-4-carbon'],
        payload: {
          contents: [
            {
              role: 'user',
              parts: [
                { inlineData: { mimeType: input.attachment.mimeType, data: input.attachment.base64Data } },
                { text: `${FAST_OCR_POLISH_PROMPT}\nHãy đọc chính xác nguyên văn đề toán hình học từ ảnh này.` },
              ],
            },
          ],
          generationConfig: { temperature: 0.05 },
        },
      })) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
      const visionText = (data?.candidates?.[0]?.content?.parts?.[0]?.text ?? '').trim();
      if (visionText) return visionText;
    }
    throw new Error('Chưa đọc được chữ từ ảnh. Bạn hãy thử ảnh nét hơn hoặc nhập đề trực tiếp.');
  }

  if (!workingText) {
    throw new Error('Chưa có nội dung đề hoặc chưa quét ảnh OCR để sửa.');
  }

  if (provider !== 'gemini') {
    const resText = await callOpenAICompatible({
      baseUrl: input.baseUrl || '',
      apiKey,
      proxyUrl: input.proxyUrl,
      model: textModel,
      systemPrompt: FAST_OCR_POLISH_PROMPT,
      userText: workingText,
      temperature: 0.05,
      jsonMode: false,
    });
    const cleaned = resText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    return cleaned.length >= 10 ? cleaned : workingText;
  }

  const data = (await callGeminiWithRetry({
    apiKey,
    proxyUrl: input.proxyUrl,
    licenseToken: input.licenseToken,
    model: baseModel,
    fallbackModels: ['gemini-4-argon', 'gemini-4-carbon'],
    payload: {
      contents: [{ role: 'user', parts: [{ text: `${FAST_OCR_POLISH_PROMPT}\n\nĐề thô:\n${workingText}` }] }],
      generationConfig: { temperature: 0.05 },
    },
  })) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
  const cleaned = (data?.candidates?.[0]?.content?.parts?.[0]?.text ?? '').trim();
  return cleaned.length >= 10 ? cleaned : workingText;
}

/** Ultra-fast & free-tier friendly pipeline: extract raw OCR (if needed) -> 0.3s AI text polish -> deterministic offline geometry solver. */
export async function fastPolishAndDrawWithAI(
  input: GeminiParseInput,
  onOcrProgress?: (pct: number) => void
): Promise<ConstructionPlan> {
  const provider: AIProviderId = input.provider ?? 'gemini';
  if (input.attachment?.mimeType?.startsWith('image/') && !input.problemText?.trim()) {
    const ocrText = await extractTextFromImageOcr(input.attachment.base64Data, input.attachment.mimeType, onOcrProgress);
    if (!ocrText) {
      return parseWithGemini(input);
    }
    input = { ...input, problemText: ocrText };
  }
  const polished = await polishGeometryTextWithAI(input, onOcrProgress);

  // Step 3: Draw with deterministic offline geometry solver first for 100% Euclidean accuracy
  const offlinePlan = parseProblemOffline(polished);
  const hasRealContent =
    offlinePlan.steps.length >= 2 ||
    (offlinePlan.warnings.length === 0 && (offlinePlan.objects2d.length + offlinePlan.objects3d.length) > 0);

  if (hasRealContent) {
    return {
      ...offlinePlan,
      source: 'gemini',
      warnings: [
        `AI (${provider.toUpperCase()}) đã sửa chuẩn đề bài siêu nhanh & bộ giải hình học dựng chính xác.`,
        ...offlinePlan.warnings,
      ],
    };
  }

  // Step 4: If unusual phrasing outside offline rules, translate to DSL first or fall back to structured JSON
  return parseWithGemini({
    ...input,
    problemText: polished,
    attachment: undefined,
  });
}

const DSL_SYSTEM_PROMPT = `Bạn là bộ dịch Đề toán Hình học tiếng Việt sang Ngôn ngữ Lệnh Dựng Hình Tối giản (DSL) cho GeoSketch AI.
CHỈ xuất ra các dòng lệnh DSL (không viết <think>, không giải thích, không bọc JSON hay markdown).

Danh sách lệnh hợp lệ:
2D:
- TRIANGLE(A, B, C, acute|right_at_first|isosceles|equilateral)  [Nếu vuông tại B => TRIANGLE(B, A, C, right_at_first)]
- QUAD(A, B, C, D, square|rectangle|parallelogram|rhombus|trapezoid_right|trapezoid_isosceles|cyclic|general, O)
- CIRCLE(O, 3.2) | DIAMETER(O, A, B) | PERP_DIAMETERS(O, A, B, C, D)
- CIRCUMCIRCLE(O, A, B, C) | INCIRCLE(I, A, B, C)
- ON_CIRCLE(M, O, angleDeg) | ON_ARC(M, O, B, C)
- MIDPOINT(M, A, B)
- ALTITUDE(footH, fromA, B, C)
- PERP(throughP, A, B, lineName, footOpt)
- PARALLEL(throughP, A, B, lineName)
- BISECTOR(footD, vertexA, B, C) | PERP_BISECTOR(A, B)
- TANGENT(fromM, O, touchA, touchB) | TANGENT_AT(ptA, O)
- ORTHOCENTER(H, A, B, C) | CENTROID(G, A, B, C) | CIRCUMCENTER(O, A, B, C) | INCENTER(I, A, B, C)
- REFLECT(D, A, acrossPt) | REFLECT(D, A, lineB, lineC)
- INTERSECT(N, A, M, C, D) | INTERSECT_NAMED(L, lineName, A, M) | INTERSECT_CIRCLE(E, A, D, O, excludeA) | INTERSECT_CIRCLES(A, B, O1, O2)
- CIRCLE_THROUGH(O, A) | POINT(P, x, y) | RATIO(M, A, B, t) [t<0 là tia đối] | ROTATE(C, B, A, angleDeg)
- SEGMENT(A, B) | SEGMENT(A, B, dashed) | RIGHT_ANGLE(E, O, H)
- 3D: PYRAMID(S, ABCD, square|rectangle|parallelogram|rhombus|triangle|right_triangle|equilateral_triangle, perp_first|regular_center|slanted) | PRISM(ABC, A'B'C', true) | MIDPOINT3D(M, S, C) | RATIO3D(K, S, B, t) | PROJ3D(H, A, S, B) | INTERSECT3D(O, A, C, B, D) | SEGMENT3D(A, M) | FACE3D(A, M, N)

QUY TẮC BẮT BUỘC:
1. Mọi điểm dùng trong ALTITUDE, INTERSECT, SEGMENT... PHẢI được tạo ở dòng trước bằng DIAMETER, ON_CIRCLE, ON_ARC, TRIANGLE, QUAD, MIDPOINT...
2. Nếu đề cho "đường tròn (O) và đoạn/dây BC của nó", phải đặt cả B và C lên (O) bằng ON_CIRCLE(B, O, -145), ON_CIRCLE(C, O, -35), SEGMENT(B, C) trước khi vẽ điểm A trên cung BC hay đường cao từ A xuống BC.
3. Khi dùng PERP(O, O, H, lineName) và INTERSECT_NAMED(E, lineName, A, M), luôn thêm SEGMENT(O, E) và RIGHT_ANGLE(E, O, H) để hình rõ nét chuẩn SGK.
4. Nếu đề có đường thẳng ký hiệu tự do như l1 hoặc (d) qua 1 điểm D chưa rõ hướng, hãy đặt thêm 1 điểm phụ hợp lý hoặc dùng tiếp điểm/trung điểm liên quan, tuyệt đối KHÔNG bịa tên lệnh lạ ngoài danh sách.

Ví dụ 1: "Cho vòng tròn (O,R) có hai đường kính AB và CD vuông góc. M trên cung nhỏ BC, AM cắt CD tại N. Kẻ CH vuông góc AM tại H. DM cắt AB tại I. Qua O kẻ đường vuông góc OH cắt AM tại E."
PERP_DIAMETERS(O, A, B, C, D)
ON_ARC(M, O, B, C)
INTERSECT(N, A, M, C, D)
SEGMENT(A, M)
ALTITUDE(H, C, A, M)
INTERSECT(I, D, M, A, B)
SEGMENT(D, M)
PERP(O, O, H, perpOH)
INTERSECT_NAMED(E, perpOH, A, M)
SEGMENT(O, E)
SEGMENT(O, H)
RIGHT_ANGLE(E, O, H)

Ví dụ 2: "Cho đường tròn (O) và đoạn BC của nó. Điểm A trên cung lớn BC sao cho AB < AC. Ba đường cao AD, BL, CF của tam giác ABC."
CIRCLE(O, 3.2)
ON_CIRCLE(B, O, -145)
ON_CIRCLE(C, O, -35)
SEGMENT(B, C)
ON_CIRCLE(A, O, 132)
SEGMENT(A, B)
SEGMENT(A, C)
ALTITUDE(D, A, B, C)
ALTITUDE(L, B, A, C)
ALTITUDE(F, C, A, B)`;

/** Inspect a compiled plan against the geometric solver AND hypothesis point coverage to catch missing dependencies or degenerate intersections. */
export function collectPlanIssues(plan: ConstructionPlan, problemText?: string): string[] {
  const issues = [...plan.warnings];
  let validPoints = 0;
  if (plan.dimension === '2d') {
    const ev = evaluateScene2D(plan.objects2d, true);
    for (const obj of plan.objects2d) {
      if (obj.type === 'point') {
        if (!ev.points.get(obj.id)?.valid) {
          issues.push(`Điểm ${obj.label} không tính được tọa độ (thiếu đối tượng hoặc không cắt nhau).`);
        } else {
          validPoints++;
        }
      } else if (obj.type === 'circle' && !ev.circles.get(obj.id)?.valid) {
        issues.push(`Đường tròn ${obj.label} không hợp lệ.`);
      }
    }
  } else {
    const ev3 = evaluateScene3D(plan.objects3d);
    for (const obj of plan.objects3d) {
      if (obj.type === 'point3d') {
        if (!ev3.get(obj.id)) {
          issues.push(`Điểm 3D ${obj.label} không tính được tọa độ.`);
        } else {
          validPoints++;
        }
      }
    }
  }
  if (problemText && validPoints > 0) {
    const missingPts = findMissingHypothesisPoints(problemText, plan);
    if (missingPts.length > 0) {
      issues.push(`Chưa dựng đủ các điểm trong giả thiết: ${missingPts.join(', ')}.`);
    }
    const assertionFailures = verifyGeometricAssertions(problemText, plan);
    issues.push(...assertionFailures);
  }
  return Array.from(new Set(issues));
}

function scorePlanQuality(plan: ConstructionPlan, problemText: string): number {
  const issues = collectPlanIssues(plan, problemText);
  const validPtCount =
    plan.dimension === '2d'
      ? plan.objects2d.filter((o) => o.type === 'point').length
      : plan.objects3d.filter((o) => o.type === 'point3d').length;
  return validPtCount * 10 - issues.length * 16;
}

const SCRIPT_SYSTEM_PROMPT = `Bạn là kỹ sư toán học viết script JavaScript dựng hình 2D/3D cho phần mềm GeoSketch AI.
CHỈ xuất ra code JavaScript thuần gọi các hàm của đối tượng \`g\` (KHÔNG viết \`\`\`js, KHÔNG viết <think>, KHÔNG giải thích ngoài comment \`//\`).

API 2D của đối tượng \`g\`:
- g.pt(lbl, x, y): đặt điểm tại tọa độ (x, y)
- g.addVec(lbl, base, from, to): đặt lbl = base + (to - from) (rất hữu ích khi dựng đỉnh thứ 4 hình bình hành C = B + D - A!)
- g.triangle(A, B, C, variant?): variant = 'acute' | 'right_at_first' | 'isosceles' | 'equilateral' (Nếu vuông tại B => g.triangle('B','A','C','right_at_first'))
- g.quad(A, B, C, D, variant?, circleOrObtuse?): variant = 'square' | 'rectangle' | 'parallelogram' | 'rhombus' | 'trapezoid_right' | 'trapezoid_isosceles' | 'cyclic' | 'general'
- g.circle(O, rOrPoint): đường tròn (O) bán kính r hoặc đi qua điểm
- g.diameter(O, A, B) | g.perpDiameters(O, A, B, C, D) | g.circumcircle(O, A, B, C) | g.incircle(I, A, B, C)
- g.onCircle(M, O, angleDeg) | g.onArc(M, O, A, B, major?, frac?) [frac 0..1; AB < AC => frac=0.35]
- g.onSeg(M, A, B, t?): điểm trên đoạn AB (t=0.42; t<0 là tia đối từ A; ví dụ AM = 2MB => t = 2/3)
- g.mid(M, A, B): trung điểm M của AB
- g.altitude(footH, fromA, B, C): hạ đường cao từ A xuống đường thẳng BC, chân H (tự nối nét đứt nếu H nằm ngoài đoạn BC!)
- g.perp(lineName, throughP, A, B) | g.parallel(lineName, throughP, A, B) | g.perpBisector(lineName, A, B) -> trả về '@lineName'
- g.bisector(footD, vertexA, B, C)
- g.tangent(fromM, O, T1, T2) | g.tangentAt(lineName, A, O) -> trả về '@lineName'
- g.reflect(D, A, acrossPtOrL1, l2?) | g.rotate(C, pt, center, deg)
- g.center(H, 'orthocenter'|'centroid'|'circumcenter'|'incenter', A, B, C)
- g.intersectLL(N, A1, A2, B1, B2) [có thể truyền '@lineName', '' làm A1, A2]
- g.intersectLC(E, A1, A2, O, excludeOrBranch?) | g.intersectCC(A, B, O1, O2)
- g.seg(A, B, dashed?) | g.line(A, B, 'line'|'ray') | g.rightAngle(P1, Vertex, P3)

API Kiểm chứng toán học (BẮT BUỘC dùng cuối script để tự kiểm lỗi!):
- g.pos(A) -> {x, y} | g.dist(A, B) | g.dot(A, B, C, D) | g.angleDeg(P1, V, P3)
- g.assert(điều_kiện, 'Thông báo lỗi nếu sai')

API 3D:
- g.pyramid(S, 'ABCD', baseType, heightMode, center?) | g.prism('ABC', "A'B'C'", true) | g.round3d('cone'|'cylinder'|'sphere', 'O', 'S')
- g.mid3d(M, A, B) | g.ratio3d(K, A, B, t) | g.proj3d(H, A, B, C) | g.centroid3d(G, 'A', 'B', 'C') | g.intersect3d(O, A, C, B, D) | g.intersectPlane3d(I, A, B, P, Q, R) | g.seg3d(A, B) | g.face3d('A', 'M', 'N')

Ví dụ 1 (Có số đo cụ thể AB=4, AD=5, ∠BAD=60° và chân đường cao):
g.pt('A', -2, -1.8);
g.pt('B', 2, -1.8);
g.pt('D', -2 + 5 * Math.cos(Math.PI / 3), -1.8 + 5 * Math.sin(Math.PI / 3));
g.addVec('C', 'B', 'A', 'D');
g.seg('A','B'); g.seg('B','C'); g.seg('C','D'); g.seg('D','A');
g.altitude('H', 'C', 'A', 'D');
g.altitude('K', 'C', 'A', 'B');
g.seg('K','H');
g.assert(g.dist('A','C') > g.dist('B','D'), 'AC phai lon hon BD');
g.assert(Math.abs(g.dot('C','H','A','D')) < 1e-3, 'CH phai vuong goc AD');

Ví dụ 2 (Tam giác vuông + trung điểm + giao điểm):
g.triangle('A', 'B', 'C', 'right_at_first');
g.mid('E', 'A', 'C');
g.altitude('F', 'E', 'B', 'C');
g.seg('A', 'F'); g.seg('B', 'E');
g.intersectLL('O', 'A', 'F', 'B', 'E');
g.assert(Math.abs(g.angleDeg('B','A','C') - 90) < 0.1, 'Goc A phai bang 90 do');`;

/**
 * General Code-Execution Solver: asks AI to write a deterministic GeoSketch JS script with assertions,
 * executes it in a locked-down sandbox, checks all solver & geometric assertions, and runs up to
 * 2 automatic self-repair passes when any runtime error, missing point, or constraint mismatch occurs.
 */
export async function translateProblemToDslWithAI(input: GeminiParseInput): Promise<{
  plan: ConstructionPlan;
  dslText: string;
}> {
  const provider: AIProviderId = input.provider ?? 'gemini';
  const apiKey = input.apiKey.trim();
  const baseModel = input.model?.trim() || AI_PROVIDER_PRESETS[provider].defaultModel;
  const textModel = provider === 'groq' ? 'llama-3.3-70b-versatile' : baseModel;

  const text = input.problemText?.trim();
  if (!text) {
    throw new Error('Chưa có đề bài trong ô nhập để AI dịch lệnh dựng hình.');
  }

  const callModel = async (systemPrompt: string, userPrompt: string): Promise<string> => {
    const augmentedUserPrompt = input.fewShotContext
      ? `${userPrompt}${input.fewShotContext}`
      : userPrompt;
    if (provider !== 'gemini') {
      return callOpenAICompatible({
        baseUrl: input.baseUrl || '',
        apiKey,
        proxyUrl: input.proxyUrl,
        model: textModel,
        systemPrompt,
        userText: augmentedUserPrompt,
        temperature: 0.1,
        jsonMode: false,
      });
    }
    const data = (await callGeminiWithRetry({
      apiKey,
      proxyUrl: input.proxyUrl,
      licenseToken: input.licenseToken,
      model: baseModel,
      fallbackModels: ['gemini-4-argon', 'gemini-4-carbon'],
      payload: {
        contents: [{ role: 'user', parts: [{ text: `${systemPrompt}\n\n${augmentedUserPrompt}` }] }],
        generationConfig: { temperature: 0.1 },
      },
    })) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
    return data?.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
  };

  let bestPlan: ConstructionPlan | null = null;
  let bestScore = -Infinity;
  let lastScript = '';
  let lastFailureReason = '';

  // Attempt 1 (initial) + up to 2 automatic Self-Repair passes
  for (let attempt = 0; attempt < 3; attempt++) {
    const prompt =
      attempt === 0
        ? `Hãy viết đoạn script JavaScript ngắn gọn (dùng đối tượng \`g\`) dựng ĐẦY ĐỦ các điểm giả thiết, đoạn cần nối và câu kiểm tra \`g.assert(...)\` cho bài toán sau (chỉ xuất code JS thuần):\n\n${text}`
        : `Đề bài:\n${text}\n\nScript lần ${attempt} của bạn:\n${lastScript}\n\nKhi chạy & kiểm tra toán học gặp lỗi sau:\n${lastFailureReason}\n\nHãy sửa lại TOÀN BỘ script JS sao cho chạy không lỗi, đủ mọi điểm trong giả thiết và thỏa mãn toàn bộ \`g.assert(...)\`:`;

    let rawCode = '';
    try {
      rawCode = await callModel(SCRIPT_SYSTEM_PROMPT, prompt);
    } catch (apiErr) {
      if (attempt === 0) throw apiErr;
      break;
    }

    lastScript = cleanGeometryScriptCode(rawCode);

    try {
      const { plan } = runGeometryScript(
        lastScript,
        text,
        `Dựng từ AI Code Solver (${provider.toUpperCase()})`
      );
      const issues = collectPlanIssues(plan, text);
      const qScore = scorePlanQuality(plan, text);
      if (qScore > bestScore) {
        bestScore = qScore;
        bestPlan = { ...plan, warnings: issues };
      }
      if (issues.length === 0) {
        return {
          plan,
          dslText: commandsToDsl(plan.commands ?? []),
        };
      }
      lastFailureReason = issues.map((x) => `- ${x}`).join('\n');
    } catch (execErr) {
      lastFailureReason = `- ${execErr instanceof Error ? execErr.message : String(execErr)}`;
    }
  }

  // Fallback to DSL / JSON / Offline if script failed or compare quality against offline
  if (bestPlan && bestScore > -10) {
    const offlinePlan = parseProblemOffline(text);
    if (
      offlinePlan.dimension === bestPlan.dimension &&
      scorePlanQuality(offlinePlan, text) > bestScore + 4
    ) {
      return { plan: offlinePlan, dslText: commandsToDsl(offlinePlan.commands ?? []) };
    }
    return { plan: bestPlan, dslText: commandsToDsl(bestPlan.commands ?? []) };
  }

  // Last resort: try DSL prompt then JSON prompt
  const dslFallback = await callModel(
    DSL_SYSTEM_PROMPT,
    `Hãy dịch giả thiết đề bài sau thành các dòng lệnh DSL:\n\n${text}`
  );
  const parsed = parseGeometryDsl(dslFallback);
  if (parsed.commands.length > 0) {
    const dslPlan = compilePlanCommands(
      parsed.dimension,
      `Dựng từ AI DSL (${provider.toUpperCase()})`,
      text,
      parsed.commands,
      'gemini',
      parsed.warnings
    );
    return { plan: dslPlan, dslText: commandsToDsl(dslPlan.commands ?? []) };
  }

  const fallbackPlan = await parseWithGemini(input);
  return { plan: fallbackPlan, dslText: commandsToDsl(fallbackPlan.commands ?? []) };
}

/**
 * Surgically edit an existing figure's commands according to a short Vietnamese instruction
 * (e.g. "đổi góc vuông sang B", "nối thêm AC và OM", "chuyển M sang cung lớn").
 */
export async function editPlanCommandsWithAI(
  input: GeminiParseInput,
  currentCommands: PlanCommand[],
  instruction: string
): Promise<{ plan: ConstructionPlan; summary: string }> {
  const provider: AIProviderId = input.provider ?? 'gemini';
  const apiKey = input.apiKey.trim();
  const baseModel = input.model?.trim() || AI_PROVIDER_PRESETS[provider].defaultModel;
  const textModel = provider === 'groq' ? 'llama-3.3-70b-versatile' : baseModel;
  const currentDsl = commandsToDsl(currentCommands);

  const userPrompt = `Danh sách lệnh DSL hiện tại của hình vẽ:\n${currentDsl || '(chưa có lệnh)'}\n\nĐề bài gốc:\n${input.problemText || '(không có)'}\n\nYêu cầu sửa nhanh của giáo viên:\n"${instruction}"\n\nHãy xuất TOÀN BỘ danh sách lệnh DSL đã được cập nhật đúng theo yêu cầu sửa (giữ nguyên các phần đúng khác, chỉ xuất các dòng lệnh DSL thuần):`;

  let rawDsl = '';
  if (provider !== 'gemini') {
    rawDsl = await callOpenAICompatible({
      baseUrl: input.baseUrl || '',
      apiKey,
      proxyUrl: input.proxyUrl,
      model: textModel,
      systemPrompt: DSL_SYSTEM_PROMPT,
      userText: userPrompt,
      temperature: 0.1,
      jsonMode: false,
    });
  } else {
    const data = (await callGeminiWithRetry({
      apiKey,
      proxyUrl: input.proxyUrl,
      licenseToken: input.licenseToken,
      model: baseModel,
      fallbackModels: ['gemini-4-argon', 'gemini-4-carbon'],
      payload: {
        contents: [{ role: 'user', parts: [{ text: `${DSL_SYSTEM_PROMPT}\n\n${userPrompt}` }] }],
        generationConfig: { temperature: 0.1 },
      },
    })) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
    rawDsl = data?.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
  }

  const parsed = parseGeometryDsl(rawDsl);
  if (parsed.commands.length === 0) {
    throw new Error('AI chưa hiểu yêu cầu sửa nhanh này. Bạn hãy thử diễn đạt ngắn gọn hơn (VD: "nối AC", "đổi góc vuông sang B").');
  }
  const plan = compilePlanCommands(
    parsed.dimension,
    `AI đã chỉnh theo yêu cầu`,
    input.problemText || '',
    parsed.commands,
    'gemini',
    parsed.warnings
  );
  return { plan, summary: `AI (${provider.toUpperCase()}) đã cập nhật hình theo lệnh: "${instruction}".` };
}
