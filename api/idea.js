import { storeLead } from './_own.js';
// Vercel serverless: the ideas board on /changelog. A new idea or a vote goes to our own lead store
// only (agents/track_server.py /lead). No GHL: an idea is not a sales lead. Ideas stay hidden until
// we approve them (agents/crm_gtm.py), so nothing a stranger types reaches the page on its own.
// Check: node tests/idea_check.mjs
const clean = (s, n) => String(s || '').replace(/[\x00-\x1f\x7f\s]+/g, ' ').trim().slice(0, n);

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const { email, title, body, idea, honey } = req.body || {};
  if (honey) return res.status(200).json({ ok: true }); // bot
  const em = clean(email, 200).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) return res.status(400).json({ error: 'Email required' });

  let stored;
  if (idea !== undefined && idea !== null && idea !== '') {
    if (!/^\d{1,9}$/.test(String(idea))) return res.status(400).json({ error: 'Bad idea id' });
    stored = await storeLead('idea-vote', { email: em, idea: String(idea) });
  } else {
    const t = clean(title, 120);
    if (t.length < 3) return res.status(400).json({ error: 'Idea required' });
    stored = await storeLead('idea', { email: em, title: t, body: clean(body, 1000) });
  }
  // our Mac is the only copy: say so honestly when it did not land
  return res.status(stored ? 200 : 502).json({ ok: stored });
}
