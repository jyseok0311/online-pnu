// 추억 핀: 캠퍼스 자리마다 짧은 글을 남기고 모두가 본다.
// 저장소는 Vercel 마켓플레이스의 Upstash Redis (REST). 환경변수가 없으면(로컬 테스트) 메모리에 잠깐 둔다.
// 개인정보 보호: IP는 저장하지 않고, 도배 방지용으로 소금 친 해시만 짧게(TTL) 쓴다.
import { createHash, randomBytes } from 'node:crypto';

const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const SALT = process.env.PIN_SALT || 'online-pnu-pins';
const MAX_KEEP = 400, SHOW = 250, REPORT_HIDE = 3;
const BAD = /(시발|씨발|ㅅㅂ|ㅆㅂ|병신|ㅂㅅ|좆|개새|지랄|섹스|fuck|shit|bitch|sex|느금|니미|애미|애비|창녀|틀딱|한남|김치녀|https?:\/\/|www\.|\.com|\.kr|카톡|오픈채팅|텔레|010[-\s.]?\d{3,4}|\d{2,3}[-\s.]\d{3,4}[-\s.]\d{4})/i;

// --- 저장소: Upstash REST 파이프라인 / 메모리
const mem = globalThis.__pinsMem ||= { kv: new Map(), list: [], sets: new Map() };
async function redis(cmds) {
  if (!URL_) return cmds.map(memCmd);
  const r = await fetch(URL_ + '/pipeline', { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify(cmds) });
  if (!r.ok) throw new Error('kv ' + r.status);
  return (await r.json()).map(x => { if (x.error) throw new Error(x.error); return x.result; });
}
function memCmd([op, k, ...a]) {
  const S = mem.sets;
  switch (op) {
    case 'SET': mem.kv.set(k, a[0]); return 'OK';
    case 'GET': return mem.kv.get(k) ?? null;
    case 'MGET': return [k, ...a].map(x => mem.kv.get(x) ?? null);
    case 'DEL': mem.kv.delete(k); return 1;
    case 'INCR': { const v = (+mem.kv.get(k) || 0) + 1; mem.kv.set(k, String(v)); return v; }
    case 'EXPIRE': return 1;
    case 'LPUSH': mem.list.unshift(a[0]); return mem.list.length;
    case 'LTRIM': mem.list = mem.list.slice(+a[0], +a[1] + 1); return 'OK';
    case 'LRANGE': return mem.list.slice(+a[0], +a[1] + 1);
    case 'LREM': mem.list = mem.list.filter(x => x !== a[1]); return 1;
    case 'SADD': { if (!S.has(k)) S.set(k, new Set()); const n = S.get(k).size; S.get(k).add(a[0]); return S.get(k).size - n; }
    case 'SCARD': return S.get(k)?.size || 0;
    case 'SMEMBERS': return [...(S.get(k) || [])];
    case 'SISMEMBER': return S.get(k)?.has(a[0]) ? 1 : 0;
  }
  throw new Error('mem op ' + op);
}

const who = req => createHash('sha256').update(SALT + (String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket?.remoteAddress || '?')).digest('hex').slice(0, 20);
const clean = (s, n) => String(s || '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
async function body(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  let raw = ''; for await (const c of req) { raw += c; if (raw.length > 4000) break; }
  try { return JSON.parse(raw || '{}'); } catch { return {}; }
}
const send = (res, code, j) => { res.setHeader('Cache-Control', 'no-store'); res.status(code).json(j); };

export default async function handler(req, res) {
  try {
    if (req.method === 'GET') {
      const ids = (await redis([['LRANGE', 'pins', '0', String(SHOW - 1)]]))[0] || [];
      if (!ids.length) return send(res, 200, { ok: true, pins: [], store: URL_ ? 'kv' : 'mem' });
      const [vals, hidden] = await redis([['MGET', ...ids.map(i => 'pin:' + i)], ['SMEMBERS', 'pins:hidden']]);
      const hide = new Set(hidden || []);
      const pins = vals.map(v => { try { return JSON.parse(v); } catch { return null; } }).filter(p => p && !hide.has(p.id)).map(({ key, ...p }) => p);
      return send(res, 200, { ok: true, pins, store: URL_ ? 'kv' : 'mem' });
    }
    if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'method' });
    const b = await body(req), me = who(req);
    if (b.op === 'add') {
      const text = clean(b.text, 60), name = clean(b.name, 16) || '익명 효원인', x = +b.x, z = +b.z;
      if (text.length < 2) return send(res, 400, { ok: false, error: 'short' });
      if (BAD.test(text.replace(/\s/g, '')) || BAD.test(name.replace(/\s/g, ''))) return send(res, 400, { ok: false, error: 'bad' });
      if (!Number.isFinite(x) || !Number.isFinite(z) || Math.abs(x) > 1200 || Math.abs(z) > 1200) return send(res, 400, { ok: false, error: 'pos' });
      // 도배 방지: 1분 2개, 하루 10개
      const [m1, , d1] = await redis([['INCR', `rl:m:${me}`], ['EXPIRE', `rl:m:${me}`, '60'], ['INCR', `rl:d:${me}`]]);
      if (d1 === 1) await redis([['EXPIRE', `rl:d:${me}`, '86400']]);
      if (m1 > 2 || d1 > 10) return send(res, 429, { ok: false, error: 'rate' });
      const id = randomBytes(6).toString('hex'), key = randomBytes(9).toString('hex');
      const pin = { id, text, name, x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10, t: Date.now(), key };
      await redis([['SET', 'pin:' + id, JSON.stringify(pin)], ['LPUSH', 'pins', id], ['LTRIM', 'pins', '0', String(MAX_KEEP - 1)]]);
      const { key: _, ...pub } = pin;
      return send(res, 200, { ok: true, pin: pub, key });
    }
    if (b.op === 'report') {
      const id = clean(b.id, 20); if (!id) return send(res, 400, { ok: false });
      const [added, n] = await redis([['SADD', `rep:${id}`, me], ['SCARD', `rep:${id}`]]);
      if (n >= REPORT_HIDE) await redis([['SADD', 'pins:hidden', id]]);
      return send(res, 200, { ok: true, counted: !!added, hidden: n >= REPORT_HIDE });
    }
    if (b.op === 'delete') {
      const id = clean(b.id, 20), v = (await redis([['GET', 'pin:' + id]]))[0];
      const pin = v && JSON.parse(v);
      if (!pin || pin.key !== String(b.key || '')) return send(res, 403, { ok: false, error: 'key' });
      await redis([['DEL', 'pin:' + id], ['LREM', 'pins', '0', id]]);
      return send(res, 200, { ok: true });
    }
    return send(res, 400, { ok: false, error: 'op' });
  } catch (e) {
    return send(res, 500, { ok: false, error: String(e.message || e) });
  }
}
