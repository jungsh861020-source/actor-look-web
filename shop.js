// Vercel 서버리스 함수: /api/shop?q=검색어
// 네이버 쇼핑 검색 API(무료, 하루 25,000회)로 실제 판매 중인 상품을 찾아 가격 낮은 순으로 돌려줍니다.
// 키는 Vercel 환경 변수 NAVER_CLIENT_ID / NAVER_CLIENT_SECRET 에만 넣으세요.

const strip = s => String(s || '').replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'GET만 지원해요' });
  const id = process.env.NAVER_CLIENT_ID, secret = process.env.NAVER_CLIENT_SECRET;
  if (!id || !secret) return res.status(500).json({ error: 'NAVER_CLIENT_ID / NAVER_CLIENT_SECRET 환경 변수가 없어요' });
  const q = String(req.query?.q || '').trim().slice(0, 50);
  if (!q) return res.status(400).json({ error: '검색어가 없어요' });

  try {
    const url = 'https://openapi.naver.com/v1/search/shop.json?display=30&sort=sim&query=' + encodeURIComponent(q);
    const r = await fetch(url, { headers: { 'X-Naver-Client-Id': id, 'X-Naver-Client-Secret': secret } });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) return res.status(502).json({ error: data?.errorMessage || '네이버 쇼핑 응답 오류' });
    const items = (data.items || [])
      .map(x => ({ title: strip(x.title), link: x.link, image: x.image, price: Number(x.lprice) || 0, mall: x.mallName || '', brand: x.brand || '' }))
      .filter(x => x.price > 0 && /^https:\/\//.test(x.link))
      .sort((a, b) => a.price - b.price)
      .slice(0, 8);
    res.setHeader('Cache-Control', 's-maxage=600, stale-while-revalidate=1200'); // 10분 캐시
    return res.status(200).json({ query: q, items });
  } catch (e) {
    return res.status(502).json({ error: '네이버 쇼핑에 연결하지 못했어요' });
  }
}
