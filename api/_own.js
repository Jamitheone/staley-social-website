// Every form handler saves its lead through storeLead: our tracking server on the MacBook (agents/track_server.py
// /lead) through the serveo tunnel. The tunnel drops for a few seconds about 100 times a day, so a failed send is
// repeated for `patience` ms. Every try carries the same id, made once here, and the Mac stores an id once, so a send
// that died AFTER the Mac saved it can be repeated safely.
// Mac off for longer than that: the lead waits in a private Vercel Blob, one file per lead. Our Mac collects it through
// api/lead-outbox.js (agents/lead_outbox.py, every 30 min) and the cloud copy is deleted once the Mac confirms it.
// Last resort: the page's own FormSubmit email, which agents/lead_reconcile.py reads. (Resend below is a server-side
// version, dormant until RESEND_API_KEY is set.)
// storeLead returns 'own' | 'outbox' | 'backup' | false. Test addresses (.invalid) are never emailed.
import { randomUUID } from 'node:crypto';
const TRACK = 'https://track.thestaleysocial.com/lead';
const INBOX = 'thestaleysocial@gmail.com';

const PAUSE = 2000;
export async function storeLead(form, fields, patience = 12000) {
  const lead = { form, ...fields, id: randomUUID(), at: new Date().toISOString() };
  const end = Date.now() + patience;
  for (;;) {
    if (await sendOwn(lead)) return 'own';
    if (Date.now() + PAUSE > end) break;
    await new Promise((r) => setTimeout(r, PAUSE));
  }
  if (await toOutbox(lead)) return 'outbox';
  if (isTest(fields && fields.email)) return false;
  return (await backupLead(form, fields)) ? 'backup' : false;
}

async function sendOwn(lead) {
  try {
    const r = await fetch(TRACK, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(lead),
      redirect: 'manual', // a dropped serveo bind can answer 302 to its own page, and following that reads as a 200
      signal: AbortSignal.timeout(4000),
    });
    // only our server can echo the id back, so a 200 from anything else in between is not a saved lead
    if (r.ok && (await r.json()).id === lead.id) return true;
    console.error('own lead store refused', lead.form, r.status);
  } catch (e) {
    console.error('own lead store failed', lead.form, e && e.message);
  }
  return false;
}

// What may wait online: real lead forms, and only these fields. Free text that reads like someone's health details
// stays out (the form's email still has it).
// ponytail: a word list, so it can miss one or hold back a harmless one. None of these forms ask for health details.
const LEAD_FORMS = ['contact', 'audit', 'start', 'booking-request', 'ads-intake', 'brand-intake', 'blog-autopilot', 'visualizer-drops', 'ofb-contact'];
const PLAIN = ['form', 'id', 'at', 'name', 'firstName', 'lastName', 'contactName', 'email', 'phone', 'business', 'company', 'website', 'timeline', 'size', 'tier', 'ref', 'utm', 'start'];
const FREE = ['message', 'project', 'answers'];
const HEALTH = /\b(diagnos(is|ed|es)|medications?|prescri(bed|ptions?)|symptoms?|my (doctor|therapist|psychiatrist)|depress(ed|ion)|anxiety|bipolar|adhd|ptsd|suicid\w*|overdos\w*|(insurance|member) (id|number)|date of birth|dob|\d+ ?mg)\b|\b\d{3}-\d\d-\d{4}\b/i;
const held = '[Left out of online storage: may include health details. The form email has the full text.]';
const safe = (v) => typeof v === 'string' ? (HEALTH.test(v) ? held : v)
  : Array.isArray(v) ? v.map(safe) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, safe(x)])) : v;
export function forOutbox(lead) {
  if (!LEAD_FORMS.includes(lead.form)) return null;
  const out = {};
  for (const k of PLAIN) if (lead[k]) out[k] = lead[k];
  for (const k of FREE) if (lead[k]) out[k] = safe(lead[k]);
  return out;
}

// ponytail: written only when our Mac did not answer, because the free plan allows 2,000 writes + lists a month and
// locks for 30 days past that, never a charge (the Mac's pulls use about 1,490). Ceiling: about 500 outage leads a month.
async function toOutbox(lead) {
  const kept = forOutbox(lead), body = JSON.stringify(kept);
  if (!kept || Buffer.byteLength(body) > 65000) return false; // the Mac reads 64 KB at most
  try {
    const { put } = await import('@vercel/blob'); // loaded here so a broken package can never take the forms down
    await put(`leads/${lead.id}.json`, body, { access: 'private', contentType: 'application/json', abortSignal: AbortSignal.timeout(5000) });
    return true;
  } catch (e) {
    console.error('lead outbox failed', lead.form, e && e.message);
    return false;
  }
}

// ponytail: plain-text email of the whole lead, no template.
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

// Not stored by the server: besides the page's email copy the lead exists only in this log line, so it carries the whole lead.
export const leadLost = (form, fields) => console.error('LEAD LOST: own store, online storage and backup all failed', form, JSON.stringify(fields));
