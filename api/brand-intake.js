import { storeLead, isTest, leadLost } from './_own.js';
// Vercel serverless: Staley OS brand-intake form → our own lead store (backup path in _own.js).
// INFO ONLY — never auto-generates anything.
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });

  const { contactName, email, phone, business, answers, honey } = req.body || {};
  if (honey) return res.status(200).json({ ok: true }); // bot trap
  if (!email || !business) return res.status(400).json({ error: 'Missing required fields' });

  const fields = { contactName, email, phone, business, answers };
  const stored = await storeLead('brand-intake', fields);
  if (isTest(email)) return res.status(stored ? 200 : 502).json({ ok: !!stored, stored: !!stored, test: true });
  if (!stored) {
    leadLost('brand-intake', fields);
    return res.status(502).json({ error: 'Could not save your intake, please email jameson@thestaleysocial.com' });
  }
  return res.status(200).json({ ok: true, stored: true, via: stored });
}
