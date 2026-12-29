// Our own lead store comes first. Every form handler posts the lead to our tracking server
// (agents/track_server.py /lead, one JSON line per submit). GHL is gone (locked 12/18/2026), so there is no
// third copy; instead, when our store fails (the serveo tunnel to the Mac drops often), the lead goes down a
// second path that does not touch the Mac:
//   1. server: Resend REST to our own inbox, dormant until RESEND_API_KEY is set in Vercel (one paste). FormSubmit
//      cannot be used here, it only accepts browser requests (verified 12/29: server-side POSTs time out/403).
//   2. browser: js/lead-backup.js posts to FormSubmit when a handler answers stored:false (checkout.html does).
// storeLead returns 'own' | 'backup' | false. Test addresses (.invalid) never use the backup, so nothing real is emailed.
const TRACK = 'https://track.thestaleysocial.com/lead';
const INBOX = 'thestaleysocial@gmail.com';

export async function storeLead(form, fields) {
  try {
    const r = await fetch(TRACK, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ form, ...fields }),
      signal: AbortSignal.timeout(4000),
    });
    if (r.ok) return 'own';
    console.error('own lead store refused', form, r.status);
  } catch (e) {
    console.error('own lead store failed', form, e && e.message);
  }
  if (isTest(fields && fields.email)) return false;
  return (await backupLead(form, fields)) ? 'backup' : false;
}

// ponytail: plain-text email of the whole lead, no template. Swap for a durable queue if volume ever warrants.
async function backupLead(form, fields) {
  const key = process.env.RESEND_API_KEY;
  if (!key) return false;
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: process.env.LEAD_BACKUP_FROM || 'onboarding@resend.dev',
        to: [INBOX],
        subject: `[LEAD BACKUP] ${form}: ${String(fields.email || '').slice(0, 80)}`,
        text: 'Our own store was unreachable, so this lead came by the backup path.\n\n' + JSON.stringify({ form, ...fields }, null, 2),
      }),
      signal: AbortSignal.timeout(5000),
    });
    if (!r.ok) console.error('lead backup refused', form, r.status);
    return r.ok;
  } catch (e) {
    console.error('lead backup failed', form, e && e.message);
    return false;
  }
}

// .invalid is a reserved test domain: store it in our own store, never email it.
// Live oracle: POST a @x.invalid email, expect { ok: true, stored: true, test: true }.
export const isTest = (email) => /\.invalid$/i.test(String(email || '').trim());

// Both stores failed: the lead exists only in this log line, so it carries the whole lead.
export const leadLost = (form, fields) => console.error('LEAD LOST: own store and backup both failed', form, JSON.stringify(fields));
