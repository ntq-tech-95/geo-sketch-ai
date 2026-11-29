import { AIProviderId, callOpenAICompatible } from './aiProvider';
import { callGeminiWithRetry } from './geminiTransport';

export interface ProofHintItem {
  title: string;
  content: string;
}

export function generateOfflineProofHints(problemText: string, dimension: '2d' | '3d'): ProofHintItem[] {
  const lower = problemText.toLowerCase();
  const hints: ProofHintItem[] = [];

  if (dimension === '2d') {
    if (/đường cao.*cắt nhau|trực tâm/i.test(lower)) {
      hints.push({
        title: 'Tính chất trực tâm & tứ giác nội tiếp',
        content:
          'Các đường cao tạo góc 90° giúp chứng minh nhiều tứ giác nội tiếp (ví dụ tổng hai góc đối bằng 180° hoặc hai đỉnh kề cùng nhìn một cạnh dưới góc 90°).',
      });
    }
    if (/tiếp tuyến/i.test(lower)) {
      hints.push({
        title: 'Tính chất hai tiếp tuyến cắt nhau',
        content:
          'Nếu MA, MB là hai tiếp tuyến của (O) thì MA = MB, MO là tia phân giác ∠AMB, OM ⊥ AB tại trung điểm H của AB, và OA ⊥ MA, OB ⊥ MB.',
      });
    }
    if (/vuông tại.*đường cao/i.test(lower)) {
      hints.push({
        title: 'Hệ thức lượng trong tam giác vuông',
        content:
          'Tam giác ABC vuông tại A, đường cao AH: AB² = BH·BC, AC² = CH·BC, AH² = BH·CH, và AB·AC = AH·BC.',
      });
    }
    if (/trung điểm/i.test(lower)) {
      hints.push({
        title: 'Đường trung bình & trung tuyến',
        content:
          'Đoạn nối hai trung điểm của hai cạnh tam giác song song và bằng nửa cạnh thứ ba. Trong tam giác vuông, trung tuyến ứng với cạnh huyền bằng nửa cạnh huyền.',
      });
    }
    if (/nội tiếp/i.test(lower)) {
      hints.push({
        title: 'Góc nội tiếp & góc tạo bởi tiếp tuyến và dây cung',
        content:
          'Các góc nội tiếp cùng chắn một cung thì bằng nhau; góc nội tiếp chắn nửa đường tròn bằng 90°.',
      });
    }
  } else {
    if (/vuông góc với đáy|⊥\s*đáy|⊥\s*\(/i.test(lower)) {
      hints.push({
        title: 'Chứng minh đường thẳng vuông góc mặt phẳng',
        content:
          'Để chứng minh d ⊥ (P), chỉ ra d vuông góc với hai đường thẳng cắt nhau nằm trong (P). Nếu SA ⊥ (ABCD) thì SA vuông góc với mọi đường nằm trong đáy (AB, BC, CD, AD, AC, BD...).',
      });
    }
    if (/hình chiếu|ah\s*⊥\s*sb|vuông góc với s[bcd]/i.test(lower)) {
      hints.push({
        title: 'Phương pháp kẻ hình chiếu & góc giữa đường với mặt',
        content:
          'Kết hợp SA ⊥ BC và AB ⊥ BC ⇒ BC ⊥ (SAB) ⇒ BC ⊥ AH. Từ đó chứng minh được AH ⊥ (SBC) để tính khoảng cách từ A tới (SBC).',
      });
    }
    if (/trung điểm/i.test(lower)) {
      hints.push({
        title: 'Chứng minh song song trong không gian',
        content:
          'Dùng đường trung bình trong các mặt bên (ví dụ MN // BC) để chứng minh đường thẳng song song mặt phẳng hoặc tìm giao tuyến song song.',
      });
    }
    if (/thiết diện|mặt phẳng\s*\(/i.test(lower)) {
      hints.push({
        title: 'Tìm giao tuyến & thiết diện',
        content:
          'Xác định các điểm chung của mặt phẳng cắt với từng mặt của hình chóp/lăng trụ, hoặc dùng định lý giao tuyến song song để mở rộng mặt phẳng.',
      });
    }
  }

  if (hints.length === 0) {
    hints.push({
      title: 'Chiến lược phân tích hình học',
      content:
        'Ký hiệu đầy đủ các góc vuông, trung điểm và kéo các điểm tự do trên hình để kiểm chứng tính chất bất biến trước khi viết lời giải chi tiết.',
    });
  }

  return hints;
}

export async function generateProofWithGemini(
  apiKey: string,
  model: string,
  problemText: string,
  proxyUrl?: string,
  licenseToken?: string,
  provider: AIProviderId = 'gemini',
  baseUrl?: string
): Promise<string> {
  const cleanKey = apiKey.trim();
  const promptText = `Bạn là giáo viên Toán giỏi. Hãy đưa ra hướng dẫn phân tích & các bước chứng minh ngắn gọn, rõ ràng bằng tiếng Việt (phù hợp giảng dạy cho học sinh). Dùng ký hiệu toán học chuẩn trong $...$ (ví dụ $\\frac{EN}{HM} = \\frac{NH}{ME}$, $\\sin \\widehat{OMC}$) và tuyệt đối không viết thẻ <think>:\n\n${problemText}`;

  if (provider !== 'gemini') {
    const raw = await callOpenAICompatible({
      baseUrl: baseUrl || '',
      apiKey: cleanKey,
      proxyUrl,
      model: model || 'llama-3.3-70b-versatile',
      userText: promptText,
      temperature: 0.2,
      jsonMode: false,
    });
    return raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  }

  const useProxy = !cleanKey && Boolean(proxyUrl?.trim() && licenseToken?.trim());
  if (!cleanKey && !useProxy) {
    throw new Error('Vui lòng cấu hình nhà cung cấp AI hoặc kích hoạt bản quyền NTQ TECH trong Cài đặt.');
  }

  const payload = {
    contents: [
      {
        role: 'user',
        parts: [{ text: promptText }],
      },
    ],
    generationConfig: { temperature: 0.25 },
  };

  const data = (await callGeminiWithRetry({
    apiKey: cleanKey,
    proxyUrl,
    licenseToken,
    model: model || 'gemini-3.8-flash',
    fallbackModels: ['gemini-4-argon', 'gemini-4-carbon'],
    payload,
  })) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
  return data?.candidates?.[0]?.content?.parts?.[0]?.text ?? 'Không nhận được phản hồi từ AI.';
}
