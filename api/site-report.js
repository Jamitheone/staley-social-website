import { scan, normalize } from './_scan.js';
import { cors } from './_cors.js';
// POST { website } -> the instant report js/report-widget.js shows. It never touches leads: the widget saves the
// lead through /api/audit-lead on its own request, so a failed check can not lose one and a down CRM can not block a report.
// ponytail: limits live in this instance's memory, so a flood spread over many instances gets a multiple of them.
// Add a Vercel Firewall rate rule on /api/site-report if that ever happens.
const WINDOW = 10 * 60_000, PER_IP = 8, PER_INSTANCE = 120;
const hits = new Map(), seen = new Map();
let all = [];

export function allowed(ip, now = Date.now()) {
  const fresh = (list) => list.filter((t) => now - t < WINDOW);
  all = fresh(all);
  for (const [k, v] of hits) if (!fresh(v).length) hits.delete(k);
  const mine = fresh(hits.get(ip) || []);
  if (mine.length >= PER_IP || all.length >= PER_INSTANCE) return false;
  mine.push(now); all.push(now); hits.set(ip, mine);
  return true;
}

export default async function handler(req, res) {
  if (cors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  res.setHeader('Cache-Control', 'no-store');
  const { website, honey } = req.body || {};
  if (honey) return res.status(200).json({ ok: false, code: 'bad_url' }); // bot
  const ip = String(req.headers['x-real-ip'] || req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
  if (!allowed(ip)) return res.status(429).json({ ok: false, code: 'busy' });
  let key = '';
  try { key = normalize(website).href; } catch { /* scan() names the problem */ }
  const now = Date.now();
  for (const [k, v] of seen) if (now - v.at > WINDOW) seen.delete(k);
  if (key && seen.has(key)) return res.status(200).json(await seen.get(key).report); // same site again: no second visit to their server
  const report = scan(website);
  if (key) seen.set(key, { at: now, report });
  const out = await report;
  if (!out.ok) seen.delete(key); // a failure may be temporary, let them retry
  return res.status(200).json(out);
}
