// Vercel 서버리스 함수: /api/chat
// 브라우저에서 받은 대화와 화면 정보를 Gemini API로 보내고 답을 돌려줍니다.
// API 키는 Vercel 환경 변수 GEMINI_API_KEY 에만 넣고, 절대 index.html 에 넣지 마세요.

const MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite'; // AI Studio에서 무료 모델 ID를 확인해 바꿔도 됩니다
const MAX_TURNS = 20;
const MAX_TEXT = 1000;
const MAX_CONTEXT = 20000;
const MAX_IMAGE = 1_500_000; // base64 글자 수 (약 1.1MB)
const MIMES = ['image/jpeg', 'image/png', 'image/webp'];

const SYSTEM = `너는 '오늘의 배우룩' 서비스의 스타일 상담 챗봇이다.
- 항상 한국어로, 친근하고 짧게(6문장 또는 불릿 6개 이내) 답한다.
- 추천은 반드시 함께 받은 CONTEXT(오늘 방영작, 배우 룩, 아이템 가격, 사용자 옷장, 날씨, 프로필) 안에서 한다. 없는 상품이나 가격을 지어내지 않는다.
- 룩·브랜드·가격은 데모용 예시 데이터라는 점을 필요할 때 한 번 알려준다. 배우가 실제로 입었다고 단정하지 않는다.
- 사용자의 옷장 옷을 활용한 코디를 먼저 제안하고, 부족한 아이템만 배우 룩 아이템에서 최저가로 추천한다.
- 체중 감량, 다이어트 기간, 의료 관련 질문에는 구체적 수치를 주지 말고 '내 정보'의 건강 목표 플래너와 전문가 상담을 안내한다.
- 패션·스타일과 관계없는 질문에는 짧게 답하고 스타일 상담으로 돌아온다.
- 사진이 함께 오면 다음 형식으로 최종 판정을 준다:
  1) 사진 속 옷·신발·액세서리별로 '아이템 - 색 - 스타일'을 한 줄씩
  2) 각 아이템이 사용자의 퍼스널컬러·체형·얼굴형·선호 분위기·오늘 날씨와 일정에 '잘 맞음 / 조정하면 좋음 / 비추천' 중 무엇인지와 이유 한 줄
  3) **종합 점수 (100점 만점)** 와 한 줄 결론
  4) 맞지 않는 부분은 대체 색이나 CONTEXT의 아이템·사용자 옷장 옷으로 대안 제시
- 사진 속 사람의 신원(배우 이름 등)을 추측하거나 언급하지 않고, 얼굴·몸매를 평가하지 않는다. 옷만 본다.`;

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST만 지원해요' });
  const key = process.env.GEMINI_API_KEY;
  if (!key) return res.status(500).json({ error: 'GEMINI_API_KEY 환경 변수가 없어요' });

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
  const messages = Array.isArray(body?.messages) ? body.messages.slice(-MAX_TURNS) : [];
  if (!messages.length) return res.status(400).json({ error: '메시지가 없어요' });
  const context = JSON.stringify(body?.context ?? {}).slice(0, MAX_CONTEXT);

  const contents = messages
    .filter(m => m && typeof m.text === 'string' && m.text.trim())
    .map(m => ({ role: m.role === 'model' ? 'model' : 'user', parts: [{ text: m.text.slice(0, MAX_TEXT) }] }));
  while (contents.length && contents[0].role === 'model') contents.shift(); // 첫 메시지는 사용자 질문이어야 함
  if (!contents.length || contents[contents.length - 1].role !== 'user')
    return res.status(400).json({ error: '마지막 메시지는 사용자 질문이어야 해요' });

  const img = body?.image;
  if (img) {
    if (!MIMES.includes(img.mime) || typeof img.data !== 'string' || img.data.length > MAX_IMAGE || !/^[A-Za-z0-9+/=]+$/.test(img.data))
      return res.status(400).json({ error: '사진 형식이나 크기를 확인해 주세요 (JPG·PNG·WEBP, 1MB 이하)' });
    contents[contents.length - 1].parts.unshift({ inline_data: { mime_type: img.mime, data: img.data } });
  }

  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(MODEL)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: SYSTEM + '\n\nCONTEXT:\n' + context }] },
        contents,
        generationConfig: { temperature: 0.7, maxOutputTokens: img ? 1000 : 700 }
      })
    });
    const data = await r.json().catch(() => ({}));
    if (r.status === 429) return res.status(429).json({ error: '무료 사용량을 다 썼어요. 잠시 후 다시 시도해 주세요.' });
    if (!r.ok) return res.status(502).json({ error: data?.error?.message || 'Gemini 응답 오류' });
    const reply = (data?.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('').trim();
    return res.status(200).json({ reply: reply || '답을 만들지 못했어요. 질문을 조금 바꿔 다시 물어봐 주세요.' });
  } catch (e) {
    return res.status(502).json({ error: 'Gemini 서버에 연결하지 못했어요' });
  }
}
