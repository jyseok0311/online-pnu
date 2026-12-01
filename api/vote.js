// 오늘 학식 별점: 메뉴마다 별점(1~5) 합계와 사람 수만 저장한다.
// 저장소는 추억 핀·방문 통계와 같은 Upstash Redis(REST). 환경변수가 없으면(로컬 테스트) 메모리에 잠깐 둔다.
// 개인정보: 기기마다 임의로 만든 id로 같은 메뉴에 두 번 별점을 주지 못하게만 막고, 사흘 뒤 지운다.
const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const TTL = String(60 * 60 * 24 * 3), MAX_MENUS = 60;

const mem = globalThis.__voteMem ||= { h: new Map(), s: new Map() };
async function redis(cmds) {
  if (!URL_) return cmds.map(memCmd);
  const r = await fetch(URL_ + '/pipeline', { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify(cmds) });
  if (!r.ok) throw new Error('kv ' + r.status);
  return (await r.json()).map(x => { if (x.error) throw new Error(x.error); return x.result; });
}
function memCmd([op, k, ...a]) {
  const H = () => { if (!mem.h.has(k)) mem.h.set(k, new Map()); return mem.h.get(k); };
  switch (op) {
    case 'HINCRBY': { const v = (+H().get(a[0]) || 0) + +a[1]; H().set(a[0], String(v)); return v; }
    case 'HGETALL': return [...H()].flat();
    case 'HLEN': return H().size;
    case 'HEXISTS': return H().has(a[0]) ? 1 : 0;
    case 'SADD': { if (!mem.s.has(k)) mem.s.set(k, new Set()); const s = mem.s.get(k), n = s.size; s.add(a[0]); return s.size - n; }
    case 'EXPIRE': return 1;
  }
  throw new Error('mem op ' + op);
}
const today = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const clean = s => String(s || '').replace(/[\u0000-\u001f\u007f<>|]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
async function body(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  let raw = ''; for await (const c of req) { raw += c; if (raw.length > 600) break; }
  try { return JSON.parse(raw || '{}'); } catch { return {}; }
}
const send = (res, code, j, cache = 'no-store') => { res.setHeader('Cache-Control', cache); res.status(code).json(j); };

export default async function handler(req, res) {
  try {
    const d = today(), key = `vt:${d}`;
    if (req.method === 'POST') {
      const b = await body(req), id = String(b.id || ''), m = clean(b.m), s = Math.floor(+b.s);
      if (!/^[a-z0-9]{8,20}$/.test(id) || !m || !(s >= 1 && s <= 5)) return send(res, 400, { ok: false });
      const [has, len] = await redis([['HEXISTS', key, m + '|n'], ['HLEN', key]]);
      if (!has && len >= MAX_MENUS * 2) return send(res, 429, { ok: false });
      const [added] = await redis([['SADD', `${key}:u`, id + '|' + m], ['EXPIRE', `${key}:u`, TTL]]);
      if (added) await redis([['HINCRBY', key, m + '|s', String(s)], ['HINCRBY', key, m + '|n', '1'], ['EXPIRE', key, TTL]]);
      const flat = await redis([['HGETALL', key]]);
      const h = {}; for (let i = 0; i < flat[0].length; i += 2) h[flat[0][i]] = +flat[0][i + 1];
      return send(res, 200, { ok: true, added: !!added, sum: h[m + '|s'] || 0, n: h[m + '|n'] || 0 });
    }
    if (req.method !== 'GET') return send(res, 405, { ok: false });
    const [flat] = await redis([['HGETALL', key]]);
    const votes = {};
    for (let i = 0; i < (flat || []).length; i += 2) {
      const f = flat[i], v = +flat[i + 1], cut = f.lastIndexOf('|'), m = f.slice(0, cut), k = f.slice(cut + 1);
      (votes[m] ||= { sum: 0, n: 0 })[k === 's' ? 'sum' : 'n'] = v;
    }
    return send(res, 200, { ok: true, day: d, votes, store: URL_ ? 'kv' : 'mem' }, 'public, s-maxage=30, stale-while-revalidate=120');
  } catch (e) {
    return send(res, 500, { ok: false, error: 'vote' });
  }
}
