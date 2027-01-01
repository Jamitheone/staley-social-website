import { storeLead, isTest, leadLost } from './_own.js';
import { cors } from './_cors.js';
// Vercel serverless: audit form → our own lead store (agents/track_server.py /lead), backup path in _own.js.
// Email notify is done client-side (browser → formsubmit); formsubmit 403s server-side POSTs.
export default async function handler(req, res) {
  if (cors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });

  const { firstName, lastName, email, business, website, phone, honey, ref } = req.body || {};
  // ponytail: slug only, it is stored as the referral source
  const referrer = typeof ref === 'string' ? ref.replace(/[^a-z0-9-]/gi, '').slice(0, 32) : '';
  if (honey) return res.status(200).json({ ok: true }); // bot
  if (!firstName || !email || !business || !website) {
    return res.status(400).json({ error: 'Missing required fields' });
  }

  const fields = { firstName, lastName, email, business, website, phone, ref: referrer };
  const stored = await storeLead('audit', fields);
  if (isTest(email)) return res.status(stored ? 200 : 502).json({ ok: !!stored, stored: !!stored, test: true });
  if (!stored) {
    leadLost('audit', fields);
    return res.status(502).json({ error: 'Could not save your request, please email jameson@thestaleysocial.com' });
  }
  return res.status(200).json({ ok: true, stored: true, via: stored });
}
