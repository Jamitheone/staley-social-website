import { storeLead, isTest, leadLost } from './_own.js';
// Vercel serverless: self-serve checkout on-ramp. Captures the signup in our own store BEFORE handing off
// to Square, so no payer is anonymous and abandoned carts are nurture-able.
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });

  const { firstName, lastName, email, business, phone, honey, tier, utm, ref } = req.body || {};
  if (honey) return res.status(200).json({ ok: true }); // bot
  if (!firstName || !email) {
    return res.status(400).json({ error: 'Missing required fields' });
  }
  // ponytail: tier is one of three known values; anything else drops to 197
  const t = ['197', '397', '797'].includes(String(tier)) ? String(tier) : '197';
  const src = typeof utm === 'string' ? utm.replace(/[^a-z0-9_-]/gi, '').slice(0, 40) : '';

  // client referral slug: same sanitize + tags as audit-lead.js, so one tag search finds every referral
  const referrer = typeof ref === 'string' ? ref.replace(/[^a-z0-9-]/gi, '').slice(0, 32) : '';

  const fields = { firstName, lastName, email, business, phone, tier: t, utm: src, ref: referrer };
  const stored = await storeLead('start', fields, 8000);
  if (isTest(email)) return res.status(stored ? 200 : 502).json({ ok: !!stored, stored: !!stored, test: true });
  if (!stored) leadLost('start', fields);
  // never block the checkout: Square still collects the buyer's email at payment. stored:false tells the page
  // to send the lead by the browser backup (js/lead-backup.js).
  return res.status(200).json({ ok: true, stored: !!stored, via: stored || null });
}
