// 주간 랭킹: 테니스 최고 랠리(개인) + 단과대학 대항전(투어 완주·스탬프 완주·방문 점수)
// 저장소는 추억 핀·방문 통계와 같은 Upstash Redis(REST). 환경변수가 없으면(로컬 테스트) 메모리에 잠깐 둔다.
// 개인정보: 기기마다 임의로 만든 id와 직접 정한 별명만 저장한다. 키는 30일 뒤 지운다.
const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const TTL = String(60 * 60 * 24 * 30);
const BAD = /(시발|씨발|ㅅㅂ|ㅆㅂ|병신|ㅂㅅ|좆|개새|지랄|섹스|fuck|shit|bitch|sex|느금|니미|애미|애비|https?:\/\/|www\.|010)/i;
const POINTS = { tour: 3, stamp: 5, visit: 1 };

const mem = globalThis.__rankMem ||= { z: new Map(), h: new Map(), s: new Map() };
async function redis(cmds) {
  if (!URL_) return cmds.map(memCmd);
  const r = await fetch(URL_ + '/pipeline', { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify(cmds) });
  if (!r.ok) throw new Error('kv ' + r.status);
  return (await r.json()).map(x => { if (x.error) throw new Error(x.error); return x.result; });
}
function memCmd([op, k, ...a]) {
  const H = () => { if (!mem.h.has(k)) mem.h.set(k, new Map()); return mem.h.get(k); };
  switch (op) {
    case 'ZADD': { if (!mem.z.has(k)) mem.z.set(k, new Map()); const z = mem.z.get(k), v = +a[1], m = a[2]; if (!(z.get(m) >= v)) z.set(m, v); return 1; } // ZADD k GT v m
    case 'ZREVRANGE': return [...(mem.z.get(k) || new Map())].sort((p, q) => q[1] - p[1]).slice(+a[0], +a[1] + 1).flatMap(([m, v]) => [m, String(v)]);
    case 'HSET': H().set(a[0], a[1]); return 1;
    case 'HMGET': return a.map(f => H().get(f) ?? null);
    case 'HINCRBY': { const v = (+H().get(a[0]) || 0) + +a[1]; H().set(a[0], String(v)); return v; }
    case 'HGETALL': return [...H()].flat();
    case 'SADD': { if (!mem.s.has(k)) mem.s.set(k, new Set()); const s = mem.s.get(k), n = s.size; s.add(a[0]); return s.size - n; }
    case 'EXPIRE': return 1;
  }
  throw new Error('mem op ' + op);
}
// 한국 시간 기준 그 주 월요일 날짜를 주 이름으로 쓴다
function week() { const d = new Date(Date.now() + 9 * 3600e3); const w = (d.getUTCDay() + 6) % 7; d.setUTCDate(d.getUTCDate() - w); return d.toISOString().slice(0, 10); }
const today = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const clean = (s, n) => String(s || '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
async function body(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  let raw = ''; for await (const c of req) { raw += c; if (raw.length > 800) break; }
  try { return JSON.parse(raw || '{}'); } catch { return {}; }
}
const send = (res, code, j, cache = 'no-store') => { res.setHeader('Cache-Control', cache); res.status(code).json(j); };

export default async function handler(req, res) {
  try {
    const wk = week();
    if (req.method === 'POST') {
      const b = await body(req), id = String(b.id || ''), k = String(b.k || '');
      if (!/^[a-z0-9]{8,20}$/.test(id)) return send(res, 400, { ok: false });
      let name = clean(b.name, 16); if (!name || BAD.test(name.replace(/\s/g, ''))) name = '익명 효원인';
      const dept = clean(b.dept, 16), okDept = /^[가-힣·\s]{2,16}$/.test(dept);
      const cmds = [['HSET', `rk:${wk}:name`, id, name], ['EXPIRE', `rk:${wk}:name`, TTL]];
      if (okDept) cmds.push(['HSET', `rk:${wk}:udept`, id, dept], ['EXPIRE', `rk:${wk}:udept`, TTL]);
      if (k === 'tennis' || k === 'sugang') {
        const v = Math.floor(+b.v); if (!(v >= 1 && v <= (k === 'tennis' ? 300 : 1000))) return send(res, 400, { ok: false });
        cmds.push(['ZADD', `rk:${wk}:${k}`, 'GT', String(v), id], ['EXPIRE', `rk:${wk}:${k}`, TTL]);
        await redis(cmds); return send(res, 200, { ok: true });
      }
      if (!POINTS[k]) return send(res, 400, { ok: false });
      if (!okDept) { await redis(cmds); return send(res, 200, { ok: true, dept: false }); }
      // 같은 사람은 투어·스탬프는 주 1번, 방문은 하루 1번만 점수
      const onceKey = k === 'visit' ? `rk:${today()}:visit` : `rk:${wk}:${k}`;
      const [added] = await redis([['SADD', onceKey, id], ['EXPIRE', onceKey, TTL]]);
      if (added) cmds.push(['HINCRBY', `rk:${wk}:dept`, dept, String(POINTS[k])], ['EXPIRE', `rk:${wk}:dept`, TTL]);
      await redis(cmds);
      return send(res, 200, { ok: true, added: !!added });
    }
    if (req.method !== 'GET') return send(res, 405, { ok: false });
    const [top, deptFlat, sgTop] = await redis([['ZREVRANGE', `rk:${wk}:tennis`, '0', '9', 'WITHSCORES'], ['HGETALL', `rk:${wk}:dept`], ['ZREVRANGE', `rk:${wk}:sugang`, '0', '9', 'WITHSCORES']]);
    const board = async z => {
      const ids = []; for (let i = 0; i < (z || []).length; i += 2) ids.push([z[i], +z[i + 1]]);
      let names = [], depts = [];
      if (ids.length) [names, depts] = await redis([['HMGET', `rk:${wk}:name`, ...ids.map(x => x[0])], ['HMGET', `rk:${wk}:udept`, ...ids.map(x => x[0])]]);
      return ids.map(([, v], i) => ({ name: names[i] || '익명 효원인', dept: depts[i] || '', v }));
    };
    const tennis = await board(top), sugang = await board(sgTop);
    const dept = []; for (let i = 0; i < (deptFlat || []).length; i += 2) dept.push({ dept: deptFlat[i], v: +deptFlat[i + 1] });
    dept.sort((a, b) => b.v - a.v);
    return send(res, 200, { ok: true, week: wk, tennis, sugang, dept: dept.slice(0, 12), store: URL_ ? 'kv' : 'mem' }, 'public, s-maxage=60, stale-while-revalidate=300');
  } catch (e) {
    return send(res, 500, { ok: false, error: 'rank' });
  }
}
