import { storeLead, leadLost } from './_own.js';
// Owned booking calendar (M9). Thin proxy to our own stack: agents/booking.py via track_server
// GET /book/slots and POST /book. No GHL. If the Mac does not answer, a new booking is
// saved as a 'booking-request' lead (_own.js) and the visitor is told it is not confirmed yet.
const BASE = 'https://track.thestaleysocial.com';
export default async function handler(req, res) {
  // real caller IP for our per-IP limits; only trusted by the Mac when BOOKING_PROXY_KEY matches on both sides
  const fwd = { 'X-Client-IP': String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() };
  if (process.env.BOOKING_PROXY_KEY) fwd['X-Proxy-Key'] = process.env.BOOKING_PROXY_KEY;
  try {
    if (req.method === 'GET') {
      const q = new URLSearchParams(); if (req.query && typeof req.query.t === 'string') q.set('t', req.query.t.slice(0, 64));
      const path = req.query && req.query.challenge ? 'challenge' : `slots?${q}`;
      const r = await fetch(`${BASE}/book/${path}`, { headers: fwd, redirect: 'manual', signal: AbortSignal.timeout(6000) });
      res.setHeader('Cache-Control', 'no-store');
      return res.status(r.status).json(await r.json());
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'GET or POST only' });
    const b = req.body || {};
    if (b.request) return await saveRequest(b, res); // the calendar never loaded: no time picked, just call me back
    try {
      const r = await fetch(`${BASE}/book`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...fwd },
        body: JSON.stringify({ start: b.start, name: b.name, email: b.email, phone: b.phone, business: b.business, notes: b.notes, honey: b.honey, action: b.action, token: b.token, pow: b.pow }),
        redirect: 'manual',
        signal: AbortSignal.timeout(20000), // confirmation emails are sent inline
      });
      return res.status(r.status).json(await r.json()); // not JSON = the tunnel answered, not our Mac
    } catch (e) {
      if (b.action && b.action !== 'book') throw e; // moving or cancelling needs the real calendar
      console.error('book proxy failed, saving as a request', e && e.message);
      return await saveRequest(b, res);
    }
  } catch (e) {
    console.error('book proxy failed', e && e.message);
    return res.status(503).json({ ok: false, error: 'Booking is temporarily offline. Text (816) 652-8233 or email jameson@thestaleysocial.com.' });
  }
}

// Never re-sent to /book: the first try may have booked it. The Mac drops this request if that booking exists
// (track_server.store_lead).
const clean = (s, n) => String(s ?? '').replace(/[\x00-\x1f\x7f]+/g, ' ').trim().slice(0, n);
async function saveRequest(b, res) {
  if (b.honey) return res.status(200).json({ ok: true }); // bot
  const name = clean(b.name, 120), email = clean(b.email, 200).toLowerCase();
  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ ok: false, error: 'Name and a valid email are required.' });
  const start = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(b.start) ? b.start : '';
  const fields = { name, contactName: name, email, phone: clean(b.phone, 40), business: clean(b.business, 160), start,
    answers: { requested_time_utc: start || 'none picked', notes: clean(b.notes, 1000) } };
  const stored = await storeLead('booking-request', fields);
  if (stored) return res.status(202).json({ ok: false, queued: true });
  leadLost('booking-request', fields);
  return res.status(503).json({ ok: false, error: 'Booking is temporarily offline. Text (816) 652-8233 or email jameson@thestaleysocial.com.' });
}
