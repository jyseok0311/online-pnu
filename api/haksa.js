// 부산대 공식 학사일정 페이지(MN076)에서 앞으로의 일정 목록을 읽어 JSON으로 돌려준다.
const SRC = 'https://www.pusan.ac.kr/kor/CMS/Haksailjung/view.do?mCode=MN076';

const clean = s => s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
const iso = d => d.replace(/\./g, '-');

export function parseHaksa(html) {
  const body = html.match(/class="tbl-type01 acacal-tbl"[\s\S]*?<tbody>([\s\S]*?)<\/tbody>/)?.[1] || '';
  const items = [];
  for (const tr of body.match(/<tr>[\s\S]*?<\/tr>/g) || []) {
    const term = clean(tr.match(/<th[^>]*>([\s\S]*?)<\/th>/)?.[1] || '');
    const text = clean(tr.match(/<td[^>]*>([\s\S]*?)<\/td>/)?.[1] || '');
    const m = term.match(/(\d{4}\.\d\d\.\d\d)\s*-\s*(\d{4}\.\d\d\.\d\d)/);
    if (m && text) items.push({ s: iso(m[1]), e: iso(m[2]), t: text });
  }
  return items;
}

export default async function handler(req, res) {
  try {
    const r = await fetch(SRC, { headers: { 'User-Agent': 'Mozilla/5.0 (online-pnu calendar)' } });
    if (!r.ok) throw new Error('upstream ' + r.status);
    const items = parseHaksa(await r.text());
    if (!items.length) throw new Error('no rows');
    res.setHeader('Cache-Control', 's-maxage=21600, stale-while-revalidate=86400');
    res.status(200).json({ ok: true, items, source: SRC });
  } catch (e) {
    res.setHeader('Cache-Control', 's-maxage=600');
    res.status(200).json({ ok: false, items: [], error: String(e.message || e), source: SRC });
  }
}
