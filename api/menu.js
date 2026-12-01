// 부산대 공식 식단 페이지에서 금정회관 학생 식당의 오늘 메뉴를 읽어 JSON으로 돌려준다.
const SRC = 'https://www.pusan.ac.kr/kor/CMS/MenuMgr/menuListOnBuilding.do?mCode=MN202';
const PLACE = { campus_gb: 'PUSAN', building_gb: 'R001', restaurant_code: 'PG002' };

const clean = s => s.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ')
  .split('\n').map(t => t.trim()).filter(Boolean);

// 한국 시간 기준 오늘 날짜 (YYYY.MM.DD)
function todayKST() {
  const d = new Date(Date.now() + 9 * 3600 * 1000);
  return `${d.getUTCFullYear()}.${String(d.getUTCMonth() + 1).padStart(2, '0')}.${String(d.getUTCDate()).padStart(2, '0')}`;
}

export function parseMenu(html, date) {
  const dates = [...html.matchAll(/class="date">\s*([\d.]+)/g)].map(m => m[1]);
  const col = dates.indexOf(date);
  const body = html.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1] || '';
  const meals = [];
  if (col < 0) return { date, dates, meals };
  for (const tr of body.match(/<tr>[\s\S]*?<\/tr>/g) || []) {
    const [meal, time = ''] = clean(tr.match(/<th[^>]*>([\s\S]*?)<\/th>/)?.[1] || '');
    const td = (tr.match(/<td>[\s\S]*?<\/td>/g) || [])[col] || '';
    const items = (td.match(/<li>[\s\S]*?<\/li>/g) || []).map(li => {
      const title = clean(li.match(/<h3[^>]*>([\s\S]*?)<\/h3>/)?.[1] || '').join(' ');
      const dishes = clean(li.match(/<p>([\s\S]*?)<\/p>/)?.[1] || '');
      const price = title.match(/([\d,]+)\s*원/)?.[1].replace(/,/g, '');
      return { title, price: price ? +price : null, dishes };
    }).filter(it => it.dishes.length);
    if (meal) meals.push({ meal, time, items });
  }
  return { date, dates, meals };
}

export default async function handler(req, res) {
  const date = todayKST();
  try {
    const r = await fetch(SRC, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'Mozilla/5.0 (online-pnu menu)' },
      body: new URLSearchParams({ ...PLACE, menu_date: '', mobile_mode: '' }),
    });
    if (!r.ok) throw new Error('upstream ' + r.status);
    const { meals } = parseMenu(await r.text(), date);
    res.setHeader('Cache-Control', 's-maxage=1800, stale-while-revalidate=3600');
    res.status(200).json({ ok: true, restaurant: '금정회관 학생 식당', date, meals, source: SRC });
  } catch (e) {
    res.setHeader('Cache-Control', 's-maxage=300');
    res.status(200).json({ ok: false, restaurant: '금정회관 학생 식당', date, meals: [], error: String(e.message || e) });
  }
}
