// 부산대 홈페이지 「PNU 포커스」(MN109)와 「PNU 리서치」(MN270) 최신 글의 제목·링크만 읽어 JSON으로 돌려준다.
// 본문·사진은 가져오지 않는다(저작권). 화면에서는 제목을 보여 주고 원문으로 연결한다.
const BASE = 'https://www.pusan.ac.kr/kor/CMS/Board/Board.do';
const UA = { headers: { 'User-Agent': 'Mozilla/5.0 (online-pnu news)' } };
const clean = s => String(s || '').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lsquo;|&rsquo;/g, "'").replace(/&ldquo;|&rdquo;/g, '"').replace(/&middot;/g, '·').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

export function parseFocus(html) {
  const out = [];
  for (const li of html.match(/<li>\s*<a href='\?mCode=MN109[\s\S]*?<\/li>/g) || []) {
    const id = li.match(/board_seq=(\d+)/)?.[1], title = clean(li.match(/<span class="tit-main">\s*<span>([\s\S]*?)<\/span>/)?.[1]);
    const sub = clean(li.match(/<span class="tit-sub">([\s\S]*?)<\/span>/)?.[1]);
    if (id && title && !out.some(x => x.id === id)) out.push({ id, title, sub, url: `${BASE}?mCode=MN109&mode=view&mgr_seq=12&board_seq=${id}` });
  }
  return out.slice(0, 8);
}
export function parseResearch(html) {
  const out = [];
  // 목록 카드마다 숨은 card-info(학과·제목)가 붙어 있다
  for (const li of html.match(/<li>\s*<div class="thum">[\s\S]*?class="rscMTit">[\s\S]*?<\/div>/g) || []) {
    const id = li.match(/board_seq=(\d+)/)?.[1], title = clean(li.match(/class="rscMTit">([\s\S]*?)<\/div>/)?.[1]);
    const dept = clean(li.match(/class="rscDept">([\s\S]*?)<\/div>/)?.[1]);
    if (id && title && !out.some(x => x.id === id)) out.push({ id, title, dept, url: `${BASE}?mCode=MN270&mode=view&board_seq=${id}` });
  }
  return out.slice(0, 8);
}
async function get(mCode) { const r = await fetch(`${BASE}?mCode=${mCode}`, UA); if (!r.ok) throw new Error(mCode + ' ' + r.status); return r.text(); }

export default async function handler(req, res) {
  const [f, r] = await Promise.allSettled([get('MN109').then(parseFocus), get('MN270').then(parseResearch)]);
  const focus = f.status === 'fulfilled' ? f.value : [], research = r.status === 'fulfilled' ? r.value : [];
  const ok = !!(focus.length || research.length);
  res.setHeader('Cache-Control', ok ? 's-maxage=1800, stale-while-revalidate=7200' : 's-maxage=300');
  res.status(200).json({ ok, focus, research, source: { focus: `${BASE}?mCode=MN109`, research: `${BASE}?mCode=MN270` } });
}
