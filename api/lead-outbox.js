import { createHash, timingSafeEqual } from 'node:crypto';
// The Mac's side door to the lead outbox (see _own.js). Only agents/lead_outbox.py calls this.
//   GET                  -> { leads: [{ path, lead }] }, up to 20
//   POST { done: [path] } -> deletes leads the Mac has confirmed it saved
// Needs X-Outbox-Key = LEAD_OUTBOX_KEY. Wrong, missing or unset key: a plain 404, and Blob is never touched.
const sha = (s) => createHash('sha256').update(String(s)).digest();
const PATH = /^leads\/[0-9a-f-]{36}\.json$/;

export default async function handler(req, res) {
  const key = process.env.LEAD_OUTBOX_KEY;
  res.setHeader('Cache-Control', 'no-store');
  if (!key || !timingSafeEqual(sha(req.headers['x-outbox-key'] || ''), sha(key))) return res.status(404).json({ error: 'Not found' });
  const { list, get, del } = await import('@vercel/blob');
  if (req.method === 'POST') {
    const done = req.body && req.body.done;
    if (!Array.isArray(done) || !done.length || done.length > 20 || !done.every((p) => PATH.test(p))) return res.status(400).json({ error: 'Bad list' });
    await del(done);
    return res.status(200).json({ ok: true });
  }
  if (req.method !== 'GET') return res.status(405).json({ error: 'GET or POST only' });
  const { blobs } = await list({ prefix: 'leads/', limit: 20 });
  const leads = [];
  for (const b of blobs) {
    const r = await get(b.url, { access: 'private', useCache: false });
    if (r && r.stream) leads.push({ path: b.pathname, lead: await new Response(r.stream).json() });
  }
  return res.status(200).json({ leads });
}
