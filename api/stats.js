// 방문 통계: 개인정보 없이 날짜별 방문 수와 기능별 사용 횟수만 센다.
// 저장소는 추억 핀과 같은 Upstash Redis(REST). 환경변수가 없으면(로컬 테스트) 메모리에 잠깐 둔다.
// 개인정보 보호: IP·기기 정보는 저장하지 않는다. 하루 중복 방문을 빼려고 소금 친 해시만 그날 집합에 넣고 40일 뒤 지운다.
import { createHash } from 'node:crypto';

const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const SALT = process.env.STATS_SALT || process.env.PIN_SALT || 'online-pnu-stats';
const TTL = 60 * 60 * 24 * 40, DAYS = 14;
const FEATS = new Set(['viewfix', 'glLost', 'wish', 'meet', 'rec', 'clip', 'invite', 'news', 'costume', 'story', 'visit', 'tour', 'cafe', 'cvs', 'ride', 'tennis', 'bus', 'room', 'photo', 'pin', 'grad', 'nav', 'tm', 'quiz', 'focus', 'meal', 'cert', 'guest', 'bell', 'pet', 'page', 'wave', 'en', 'mobile', 'sugang', 'dorm', 'seat', 'vote', 'leaf', 'catdex', 'hike', 'campus2', 'fest', 'goal', 'fresh', 'freshDone', 'radio', 'tt', 'stepfree', 'hq', 'news', 'board', 'nums', 'way', 'recap', 'chal', 'bung', 'tip', 'act', 'save', 'a2hs', 'npin', 'sanjini', 'ig']);

const mem = globalThis.__statsMem ||= { h: new Map(), s: new Map() };
async function redis(cmds) {
  if (!URL_) return cmds.map(memCmd);
  const r = await fetch(URL_ + '/pipeline', { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify(cmds) });
  if (!r.ok) throw new Error('kv ' + r.status);
  return (await r.json()).map(x => { if (x.error) throw new Error(x.error); return x.result; });
}
function memCmd([op, k, ...a]) {
  switch (op) {
    case 'HINCRBY': { const h = mem.h.get(k) || new Map(); const v = (h.get(a[0]) || 0) + +a[1]; h.set(a[0], v); mem.h.set(k, h); return v; }
    case 'HGETALL': return [...(mem.h.get(k) || new Map())].flat().map(String);
    case 'SADD': { const s = mem.s.get(k) || new Set(); const n = s.size; s.add(a[0]); mem.s.set(k, s); return s.size - n; }
    case 'SCARD': return mem.s.get(k)?.size || 0;
    case 'EXPIRE': return 1;
  }
  throw new Error('mem op ' + op);
}
// 한국 시간 기준 날짜
const day = (offset = 0) => new Date(Date.now() + 9 * 3600e3 - offset * 864e5).toISOString().slice(0, 10);
const who = req => createHash('sha256').update(SALT + day() + (String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket?.remoteAddress || '?') + (req.headers['user-agent'] || '')).digest('hex').slice(0, 16);
async function body(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  let raw = ''; for await (const c of req) { raw += c; if (raw.length > 500) break; }
  try { return JSON.parse(raw || '{}'); } catch { return {}; }
}

export default async function handler(req, res) {
  try {
    if (req.method === 'POST') {
      const { f } = await body(req);
      const fs = (Array.isArray(f) ? f : [f]).map(String).filter(x => FEATS.has(x)).slice(0, 8);
      if (!fs.length) { res.setHeader('Cache-Control', 'no-store'); return res.status(400).json({ ok: false }); }
      const d = day(), cmds = [];
      for (const x of fs) cmds.push(['HINCRBY', 'st:' + d, x, '1']);
      cmds.push(['EXPIRE', 'st:' + d, String(TTL)]);
      if (fs.includes('visit')) cmds.push(['SADD', 'st:u:' + d, who(req)], ['EXPIRE', 'st:u:' + d, String(TTL)]);
      await redis(cmds);
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).json({ ok: true });
    }
    if (req.method !== 'GET') return res.status(405).json({ ok: false });
    const days = [...Array(DAYS)].map((_, i) => day(i));
    const out = await redis(days.flatMap(d => [['HGETALL', 'st:' + d], ['SCARD', 'st:u:' + d]]));
    const rows = days.map((d, i) => {
      const flat = out[i * 2] || [], f = {};
      for (let k = 0; k < flat.length; k += 2) f[flat[k]] = +flat[k + 1];
      return { d, uniq: +out[i * 2 + 1] || 0, f };
    });
    res.setHeader('Cache-Control', 'public, s-maxage=120, stale-while-revalidate=600');
    return res.status(200).json({ ok: true, store: URL_ ? 'kv' : 'mem', days: rows });
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(500).json({ ok: false, error: 'stats' });
  }
}
