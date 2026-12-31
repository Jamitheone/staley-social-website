import { storeLead, isTest, leadLost } from './_own.js';
// Second copy of the forms that email us through FormSubmit (contact, Blog Autopilot, Visualizer Drops).
// Until 12/2026 GHL's tracking script was silently that second copy: several leads it caught in December
// have no FormSubmit email. The page sends this with navigator.sendBeacon next to its normal submit, so it never blocks a visitor.
const FORMS = ['contact', 'blog-autopilot', 'visualizer-drops'];
const clean = (s, n) => String(s ?? '').replace(/[\x00-\x08\x0b-\x1f\x7f]+/g, ' ').trim().slice(0, n);

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const b = req.body || {};
  if (b.honey) return res.status(200).json({ ok: true }); // bot
  const email = clean(b.email, 200).toLowerCase();
  if (!FORMS.includes(b.form) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Missing required fields' });
  const fields = {
    firstName: clean(b.firstName, 80), lastName: clean(b.lastName, 80), email,
    business: clean(b.business, 160), message: clean(b.message, 4000),
  };
  const stored = await storeLead(b.form, fields);
  if (!stored && !isTest(email)) leadLost(b.form, fields);
  return res.status(stored ? 200 : 502).json({ ok: !!stored, stored: !!stored, via: stored || undefined, ...(isTest(email) && { test: true }) });
}
