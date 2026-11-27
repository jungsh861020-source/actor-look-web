// Vercel 서버리스 함수: /api/tryon
// 코디 정보를 받아 Cloudflare Workers AI(FLUX.1 schnell, 무료 하루 10,000 뉴런 ≈ 200장 안팎)로
// '가상의 모델'이 그 옷을 입은 실사풍 사진을 만듭니다. 실제 인물·배우 얼굴은 만들지 않습니다.
// 환경 변수: CF_ACCOUNT_ID, CF_API_TOKEN (Workers AI 권한)

const MODEL = process.env.CF_IMAGE_MODEL || '@cf/black-forest-labs/flux-1-schnell';
const SAFE = /^[a-zA-Z0-9 ,.'-]{1,60}$/;
const SCENES = {
  gp2: 'a bright modern law office with large windows',
  liar: 'a dim, cozy living room with a warm floor lamp',
  remarry: 'an elegant palace hallway with arches',
  drx: 'a clean hospital corridor',
  snow: 'a snowy rural train station platform',
  closet: 'a minimal bright studio with a light grey backdrop',
  street: 'a Seoul city street in late autumn'
};
const GENDER = { '여': 'woman', '남': 'man', '전체': 'person' };
const BODY = { '스트레이트': 'straight', '웨이브': 'curvy', '내추럴': 'athletic natural' };

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST만 지원해요' });
  const acc = process.env.CF_ACCOUNT_ID, token = process.env.CF_API_TOKEN;
  if (!acc || !token) return res.status(500).json({ error: 'CF_ACCOUNT_ID / CF_API_TOKEN 환경 변수가 없어요' });

  let b = req.body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch { b = {}; } }
  const items = (Array.isArray(b?.items) ? b.items : []).slice(0, 7).filter(x => typeof x === 'string' && SAFE.test(x));
  if (items.length < 2) return res.status(400).json({ error: '아이템 정보가 부족해요' });
  const who = GENDER[b?.gender] || 'person';
  const age = ['10', '20', '30', '40', '50'].includes(String(b?.age)) ? (b.age === '10' ? 'early 20s' : `${b.age}s`) : '30s';
  const body = BODY[b?.body] || 'average';
  const h = Math.max(145, Math.min(195, Number(b?.height) || 165));
  const scene = SCENES[b?.scene] || SCENES.street;

  const prompt = `Full-body fashion editorial photograph of a fictional Korean ${who} in their ${age}, ${body} body type, about ${h} cm tall, ` +
    `wearing ${items.join(', ')}. Standing naturally in ${scene}. Realistic photo, natural light, 50mm lens, sharp fabric detail, ` +
    `head to toe in frame. An original model, not any real person or celebrity.`;

  try {
    const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${acc}/ai/run/${MODEL}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt, steps: 6, seed: Math.floor(Math.random() * 1e9) })
    });
    const data = await r.json().catch(() => ({}));
    if (r.status === 429) return res.status(429).json({ error: '오늘 무료 생성량을 다 썼어요. 내일 다시 시도해 주세요.' });
    const img = data?.result?.image;
    if (!r.ok || !img) return res.status(502).json({ error: data?.errors?.[0]?.message || '이미지를 만들지 못했어요' });
    return res.status(200).json({ image: 'data:image/jpeg;base64,' + img, prompt });
  } catch (e) {
    return res.status(502).json({ error: 'Cloudflare Workers AI에 연결하지 못했어요' });
  }
}
