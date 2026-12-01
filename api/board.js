// 부산대 홈페이지 게시판 몇 곳의 최신 글 제목·날짜·링크만 읽어 JSON으로 돌려준다 (본문·작성자·사진은 가져오지 않는다).
// ?b=lost     분실물정보(MN100): 찾아주세요/찾아가세요 구분 + 제목 + 날짜
// ?b=academic 학술행사(MN077): 제목 + 주최 기관 + 날짜
// ?b=anniv    개교 80주년 기념사업(MN307~MN313): 분과 + 사업명 + 진행 상태
const BASE = 'https://www.pusan.ac.kr/kor/CMS/Board/Board.do';
const UA = { headers: { 'User-Agent': 'Mozilla/5.0 (online-pnu board)' } };
const clean = s => String(s || '').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&middot;/g, '·').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
async function get(m) { const r = await fetch(`${BASE}?mCode=${m}`, UA); if (!r.ok) throw new Error(m + ' ' + r.status); return r.text(); }
const rows = html => (html.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1] || '').match(/<tr[\s\S]*?<\/tr>/g) || [];

export function parseLost(html) {
  const out = [];
  for (const tr of rows(html)) {
    const a = tr.match(/<a href='[^']*board_seq=(\d+)[^']*'>([\s\S]*?)<\/a>/); if (!a) continue;
    const kind = clean(tr.match(/<span class="r-stat[^"]*">([\s\S]*?)<\/span>/)?.[1]), date = tr.match(/<td class="date">([\d-]+)<\/td>/)?.[1] || '';
    out.push({ id: a[1], kind, title: clean(a[2]), date, url: `${BASE}?mCode=MN100&mode=view&mgr_seq=8&board_seq=${a[1]}` });
  }
  return out.slice(0, 8);
}
export function parseAcademic(html) {
  const out = [];
  for (const tr of rows(html)) {
    const a = tr.match(/<a href='[^']*board_seq=(\d+)[^']*'>([\s\S]*?)<\/a>/); if (!a) continue;
    out.push({ id: a[1], title: clean(a[2]), host: clean(tr.match(/<td class="writer">([\s\S]*?)<\/td>/)?.[1]), date: tr.match(/<td class="date">([\d-]+)<\/td>/)?.[1] || '', url: `${BASE}?mCode=MN077&mode=view&mgr_seq=2&board_seq=${a[1]}` });
  }
  return out.slice(0, 8);
}
const ANNIV = [['MN307', '행사'], ['MN308', '동행'], ['MN309', '기금'], ['MN310', '역사'], ['MN311', '학술'], ['MN312', '국제'], ['MN313', '홍보']];
export function parseAnniv(html, m, part) {
  const out = [];
  for (const li of html.match(/<li>\s*<div class="thum">[\s\S]*?class="rscMTit">[\s\S]*?<\/div>/g) || []) {
    const id = li.match(/board_seq=(\d+)/)?.[1], title = clean(String(li.match(/class="rscMTit">([\s\S]*?)<\/div>/)?.[1] || '').replace(/<([^<>]*[가-힣][^<>]*)>/g, '「$1」')), state = clean(li.match(/<p class="stitle">([\s\S]*?)<\/p>/)?.[1]);
    if (id && title) out.push({ id, part, title, state, url: `${BASE}?mCode=${m}&mode=view&board_seq=${id}` });
  }
  return out;
}

export default async function handler(req, res) {
  const b = String(req.query?.b || new URL(req.url, 'http://x').searchParams.get('b') || '');
  try {
    let items;
    if (b === 'lost') items = parseLost(await get('MN100'));
    else if (b === 'academic') items = parseAcademic(await get('MN077'));
    else if (b === 'anniv') items = (await Promise.allSettled(ANNIV.map(([m, p]) => get(m).then(h => parseAnniv(h, m, p))))).flatMap(r => r.status === 'fulfilled' ? r.value : []);
    else { res.setHeader('Cache-Control', 'no-store'); return res.status(400).json({ ok: false }); }
    res.setHeader('Cache-Control', 's-maxage=1800, stale-while-revalidate=7200');
    res.status(200).json({ ok: true, items });
  } catch (e) {
    res.setHeader('Cache-Control', 's-maxage=300');
    res.status(200).json({ ok: false, items: [], error: String(e.message || e) });
  }
}
