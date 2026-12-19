// Owned booking calendar (M9). Thin proxy to our own stack: agents/booking.py via track_server
// GET /book/slots and POST /book. No GHL. If the Mac is unreachable the widget shows a call/text fallback.
const BASE = 'https://track.thestaleysocial.com';
export default async function handler(req, res) {
  try {
    if (req.method === 'GET') {
      const q = new URLSearchParams(); if (req.query && typeof req.query.t === 'string') q.set('t', req.query.t.slice(0, 64));
      const r = await fetch(`${BASE}/book/slots?${q}`, { signal: AbortSignal.timeout(6000) });
      res.setHeader('Cache-Control', 'no-store');
      return res.status(r.status).json(await r.json());
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'GET or POST only' });
    const b = req.body || {};
    const r = await fetch(`${BASE}/book`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ start: b.start, name: b.name, email: b.email, phone: b.phone, business: b.business, notes: b.notes, honey: b.honey, action: b.action, token: b.token }),
      signal: AbortSignal.timeout(20000), // confirmation emails are sent inline
    });
    return res.status(r.status).json(await r.json().catch(() => ({ ok: false })));
  } catch (e) {
    console.error('book proxy failed', e && e.message);
    return res.status(503).json({ ok: false, error: 'Booking is temporarily offline. Text (816) 652-8233 or email jameson@thestaleysocial.com.' });
  }
}
