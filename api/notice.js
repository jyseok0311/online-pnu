// 부산대 공식 공지사항(MN095) 첫 페이지에서 최신 공지 제목·날짜·링크를 읽어 JSON으로 돌려준다.
const BASE = 'https://www.pusan.ac.kr/kor/CMS/Board/Board.do';
const SRC = BASE + '?mCode=MN095';

const clean = s => s.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

export function parseNotice(html) {
  const body = html.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1] || '';
  const items = [];
  for (const tr of body.match(/<tr[\s\S]*?<\/tr>/g) || []) {
    const a = tr.match(/<a href='([^']*board_seq=(\d+)[^']*)'>([\s\S]*?)<\/a>/);
    if (!a) continue;
    // 목록 제목은 잘려 있을 수 있어서, 첨부파일 아이콘 alt에 있는 전체 제목이 있으면 그걸 쓴다
    const full = tr.match(/alt="'([\s\S]*?)'의 첨부파일"/)?.[1];
    const title = full ? full.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim() : clean(a[3]);
    const date = tr.match(/<td class="date">([\d-]+)<\/td>/)?.[1] || '';
    const writer = clean(tr.match(/<td class="writer">([\s\S]*?)<\/td>/)?.[1] || '');
    if (title && !items.some(i => i.id === a[2])) items.push({ id: a[2], title, date, writer, url: `${BASE}?mCode=MN095&mode=view&board_seq=${a[2]}` });
  }
  return items.sort((x, y) => (y.date > x.date ? 1 : y.date < x.date ? -1 : +y.id - +x.id)).slice(0, 8);
}

export default async function handler(req, res) {
  try {
    const r = await fetch(SRC, { headers: { 'User-Agent': 'Mozilla/5.0 (online-pnu notice)' } });
    if (!r.ok) throw new Error('upstream ' + r.status);
    const items = parseNotice(await r.text());
    if (!items.length) throw new Error('no rows');
    res.setHeader('Cache-Control', 's-maxage=1800, stale-while-revalidate=7200');
    res.status(200).json({ ok: true, items, source: SRC });
  } catch (e) {
    res.setHeader('Cache-Control', 's-maxage=300');
    res.status(200).json({ ok: false, items: [], error: String(e.message || e), source: SRC });
  }
}
