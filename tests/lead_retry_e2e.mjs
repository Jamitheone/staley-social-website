// End to end: does a lead sent during an outage reach the CRM exactly once?   node tests/lead_retry_e2e.mjs
// Real pieces: our handlers, agents/track_server.py, booking.py, lead_reconcile.py, crm_core.py.
// Fakes: the tunnel (a proxy that can fail on demand), Vercel's Blob service, and the FormSubmit emails. Time runs 20x fast. Temp files, .invalid
// addresses, no mail, no real network. ARIS_DIR=<checkout> picks which ARIS code is tested (default ~/ARIS).
import assert from 'node:assert';
import http from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

const ARIS = process.env.ARIS_DIR || join(homedir(), 'ARIS'), AGENTS = join(ARIS, 'agents');
const PY = '/opt/homebrew/bin/python3', tmp = mkdtempSync(join(tmpdir(), 'outbox-'));
const LOG = join(tmp, 'site_leads.log'), DB = join(tmp, 'crm.db');
const env = { ...process.env, CRM_DB: DB, BOOKING_NO_SEND: '1', BOOKING_SECRET: 'test', PYTHONPATH: AGENTS, PYTHONUNBUFFERED: '1' };
const listen = (s) => new Promise((r) => s.listen(0, '127.0.0.1', () => r(s.address().port)));
const body = async (q) => { const c = []; for await (const x of q) c.push(x); return Buffer.concat(c); };
const realTimeout = setTimeout, sleep = (ms) => new Promise((r) => realTimeout(r, ms));
const FAST = 20, t0 = Date.now(), realNow = Date.now; Date.now = () => t0 + (realNow() - t0) * FAST;
globalThis.setTimeout = (f, ms, ...a) => realTimeout(f, ms / FAST, ...a);
const realAbort = AbortSignal.timeout.bind(AbortSignal); AbortSignal.timeout = (ms) => realAbort(Math.max(ms / FAST, 400));

// --- the Mac: real receiver on a spare port, temp log, temp database
const spare = http.createServer(); const macPort = await listen(spare); await new Promise((r) => spare.close(r));
let mac;
async function macOn() {
  mac = spawn(PY, ['-c', `import track_server as t, pathlib; t.PORT=${macPort}; t.SITE_LEADS=pathlib.Path(${JSON.stringify(LOG)}); t.OPENS_LOG=pathlib.Path(${JSON.stringify(join(tmp, 'opens.log'))}); t.run()`], { env, stdio: ['ignore', 'ignore', 'inherit'] });
  for (let i = 0; i < 50; i++) { try { await realFetch(`http://127.0.0.1:${macPort}/t`, { method: 'HEAD' }); return; } catch { await sleep(100); } }
  throw new Error('receiver did not start');
}
const macOff = () => new Promise((r) => { mac.once('exit', r); mac.kill(); });

// --- the tunnel
let mode = 'up';
const tunnel = http.createServer(async (q, s) => {
  if (q.url === '/interstitial') return s.end('<html>serveo</html>');
  const b = await body(q);
  if (mode === 'refused') return q.socket.destroy();
  if (mode === '502') { s.statusCode = 502; return s.end('Bad gateway'); }
  if (mode === '302') { s.writeHead(302, { Location: '/interstitial' }); return s.end(); }
  if (mode === 'fake200') return s.end('<html>serveo</html>');
  if (mode === 'hang') return; // never answers
  const up = http.request({ port: macPort, host: '127.0.0.1', path: q.url, method: q.method, headers: q.headers }, async (r) => {
    const out = await body(r);
    if (mode === 'midsend') return q.socket.destroy(); // the Mac saved it, the reply never gets back
    s.writeHead(r.statusCode, r.headers); s.end(out);
  });
  up.on('error', () => { s.statusCode = 502; s.end('Bad gateway'); }); // Mac off, tunnel host up
  up.end(b);
});
const tunnelPort = await listen(tunnel);
const realFetch = globalThis.fetch;
globalThis.fetch = (u, o) => {
  u = String(u);
  if (u.startsWith('https://track.thestaleysocial.com')) return realFetch(u.replace('https://track.thestaleysocial.com', `http://127.0.0.1:${tunnelPort}`), o);
  if (u.startsWith('http://127.0.0.1')) return realFetch(u, o);
  throw new Error('unexpected network call to ' + u);
};

// --- the Blob service
const blobs = new Map(); let blobUp = true, listCalls = 0, delFails = false;
const blobSrv = http.createServer(async (q, s) => {
  const u = new URL(q.url, `http://127.0.0.1:${blobPort}`), json = (c, o) => { s.writeHead(c, { 'content-type': 'application/json' }); s.end(JSON.stringify(o)); };
  const b = await body(q);
  if (!blobUp) return json(403, { error: { code: 'store_suspended' } });
  assert(String(q.headers.authorization).startsWith('Bearer vercel_blob_rw_'), 'SDK call without the token');
  const meta = (p) => ({ url: `http://127.0.0.1:${blobPort}/file/${p}`, downloadUrl: '', pathname: p, size: blobs.get(p).length, uploadedAt: new Date().toISOString(), contentType: 'application/json', contentDisposition: '', etag: 'x' });
  if (q.method === 'PUT') { assert.equal(q.headers['x-vercel-blob-access'], 'private', 'lead must be stored private'); const p = u.searchParams.get('pathname') || u.pathname.slice(1); blobs.set(p, b); return json(200, meta(p)); }
  if (u.pathname === '/delete') { if (delFails) return json(400, { error: { code: 'bad_request' } }); for (const p of JSON.parse(b).urls) blobs.delete(p.replace(/^.*\/file\//, '')); return json(200, null); }
  if (u.pathname.startsWith('/file/')) { const v = blobs.get(u.pathname.slice(6)); if (!v) return json(404, {}); s.writeHead(200, { 'content-type': 'application/json', 'content-length': v.length }); return s.end(v); }
  listCalls++; return json(200, { hasMore: false, blobs: [...blobs.keys()].filter((p) => p.startsWith(u.searchParams.get('prefix') || '')).map(meta) });
});
const blobPort = await listen(blobSrv);
Object.assign(process.env, { VERCEL_BLOB_API_URL: `http://127.0.0.1:${blobPort}`, BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_teststore_secret', VERCEL_BLOB_RETRIES: '0', LEAD_OUTBOX_KEY: 'test-key' });
delete process.env.RESEND_API_KEY;


// --- the site
const mod = async (f) => (await import(new URL(`../api/${f}.js`, import.meta.url))).default;
const H = { lead: await mod('site-lead'), audit: await mod('audit-lead'), book: await mod('book'), outbox: await mod('lead-outbox') };
const logged = []; console.error = (...a) => logged.push(a.join(' '));
async function call(h, method, b, query = {}, headers = {}) {
  const out = {}; const res = { setHeader() {}, status(c) { out.code = c; return this; }, json(j) { out.body = j; return this; } };
  await h({ method, body: b, query, headers }, res); return out;
}
const site = http.createServer(async (q, s) => {
  const b = await body(q); let r; try { r = await call(H.outbox, q.method, b.length ? JSON.parse(b) : undefined, {}, q.headers); } catch { r = { code: 500, body: {} }; }
  s.writeHead(r.code, { 'content-type': 'application/json' }); s.end(JSON.stringify(r.body));
});
const sitePort = await listen(site);
const pull = (extra = {}) => new Promise((ok) => {
  const p = spawn(PY, [join(AGENTS, 'lead_outbox.py')], { env: { ...env, LEAD_OUTBOX_KEY: 'test-key', LEAD_OUTBOX_URL: `http://127.0.0.1:${sitePort}/api/lead-outbox`, LEAD_LOCAL_URL: `http://127.0.0.1:${macPort}/lead`, LEAD_MIN_AGE: '0', SITE_LEADS: LOG, ...extra } });
  let out = ''; p.stdout.on('data', (d) => out += d); p.stderr.on('data', (d) => out += d); p.on('exit', (code) => ok({ code, out }));
});
// the form emails FormSubmit would have sent us, read by the real reconcile code
const mails = [];
const mail = (subject, f) => mails.push({ subject, f, id: `<${mails.length}@t>` });
const reconcile = (py = '') => JSON.parse(execFileSync(PY, ['-c', `
import sys, json, html, lead_reconcile as r
from datetime import datetime, timedelta, timezone
from email.utils import format_datetime
now=datetime.now(timezone.utc); r.START=now-timedelta(days=1); ${py}
M=json.load(sys.stdin)
raw=lambda m: ("From: FormSubmit <submissions@formsubmit.co>\\nSubject: "+m["subject"]+"\\nDate: "+format_datetime(now)+"\\nMessage-ID: "+m["id"]+"\\nContent-Type: text/html\\n\\n"+"".join("<strong>"+k+":</strong><br><pre>"+html.escape(v)+"</pre>" for k,v in m["f"].items())).encode()
sys.stdout, out = sys.stderr, sys.stdout
print(json.dumps(r.reconcile([raw(m) for m in M], now=now+timedelta(minutes=11))), file=out)`], { env: { ...env, SITE_LEADS: LOG, LEAD_LOCAL_URL: `http://127.0.0.1:${macPort}/lead` }, input: JSON.stringify(mails), stdio: ['pipe', 'pipe', 'ignore'] }));
const rows = () => existsSync(LOG) ? readFileSync(LOG, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : [];
const count = (em) => rows().filter((r) => r.email === em).length;
const table = [], pass = (what, sent, after) => table.push({ 'what happened': what, 'site said': sent, 'copies stored': after });

let r;
try {
  await macOn();
  // 1. every way the tunnel can fail, back up after 7 seconds (the usual drop): saved once, by the same request
  for (const m of ['up', '502', 'refused', '302', 'fake200', 'midsend', 'hang']) {
    const email = `${m}@lead.invalid`; mode = m; setTimeout(() => { mode = 'up'; }, 7000);
    const r = await call(H.lead, 'POST', { form: 'contact', email, message: 'hi' });
    assert.deepEqual([r.code, r.body.via], [200, 'own'], m + ' ' + JSON.stringify(r));
    assert.equal(count(email), 1, m + ' exactly once'); pass('7s drop: ' + m, 'saved', count(email));
    mode = 'up'; await sleep(7000 / FAST);
  }
  // 2. the longest drop seen on 12/31 (33 s), on a form where nobody is waiting
  mode = '502'; setTimeout(() => { mode = 'up'; }, 33000);
  assert.equal((await call(H.lead, 'POST', { form: 'contact', email: 'long@lead.invalid' })).body.via, 'own'); assert.equal(count('long@lead.invalid'), 1); pass('33s drop', 'saved', 1);

  // 3. Mac off: the visitor's form still emails us, and the reconcile job adds what is missing, once
  blobUp = false; await macOff(); const off = (i) => `off${i}@lead.example`;
  for (let i = 0; i < 3; i++) {
    const r = await call(H.audit, 'POST', { firstName: 'A', email: off(i), business: 'B & Co', website: 'b.co' });
    assert.equal(r.code, 502); mail('AUDIT REQUEST from thestaleysocial.com', { name: 'A', email: off(i), business: 'B & Co', website: 'b.co' });
  }
  assert(logged.some((l) => l.includes('LEAD LOST') && l.includes('B & Co')), 'whole lead is in the log line');
  assert.deepEqual(reconcile(), [0, 3], 'receiver still down must be visible');
  await macOn(); assert.deepEqual(reconcile(), [3, 0]); assert.deepEqual(reconcile(), [0, 0], 'second run adds nothing');
  for (let i = 0; i < 3; i++) assert.equal(count(off(i)), 1); assert.equal(rows().find((x) => x.email === off(0)).business, 'B & Co');
  pass('Mac AND storage off, added from email', 'told to email us', '1 each'); blobUp = true;
  // a lead that did arrive AND was emailed is not added again
  await call(H.audit, 'POST', { firstName: 'A', email: 'both@lead.example', business: 'B', website: 'b.co' }); mail('AUDIT REQUEST from thestaleysocial.com', { name: 'A', email: 'both@lead.example', business: 'B' });
  assert.deepEqual(reconcile(), [0, 0]); assert.equal(count('both@lead.example'), 1); pass('arrived and emailed', 'saved', 1);

  // 4. the same person sending twice is two leads, not a duplicate
  for (let i = 0; i < 2; i++) await call(H.lead, 'POST', { form: 'contact', email: 'twice@lead.invalid' });
  assert.equal(count('twice@lead.invalid'), 2);

  // 5. OFB's form through site-lead keeps its own fields, through a drop
  const ofb = { form: 'ofb-contact', name: 'Dana Fac', company: 'BigCo', phone: '555', email: 'ofb@lead.invalid', project: 'HQ', timeline: 'Q1', size: '40000', message: 'bid' };
  mode = 'midsend'; setTimeout(() => { mode = 'up'; }, 5000); assert.equal((await call(H.lead, 'POST', ofb)).body.via, 'own'); assert.equal(count('ofb@lead.invalid'), 1);
  const o = rows().find((x) => x.email === 'ofb@lead.invalid'); for (const k in ofb) assert.equal(o[k], ofb[k], k);

  // 8. bookings
  const bookings = () => JSON.parse(execFileSync(PY, ['-c', `import sqlite3,json;print(json.dumps(sqlite3.connect(${JSON.stringify(DB)}).execute("SELECT email,start_utc FROM bookings").fetchall()))`]));
  const grind = async () => { const ch = (await call(H.book, 'GET', null, { challenge: '1' })).body; for (let x = 0; ; x++) { const h = createHash('sha256').update(`${ch.c}:${x}`).digest(); if (h.readUInt32BE(0) >>> (32 - ch.bits) === 0) return { c: ch.c, x }; } };
  const slots = (await call(H.book, 'GET', null)).body.slots; assert(slots.length > 3, 'no slots');
  const ask = (email, start, pow) => ({ start, name: 'Test Person', email, pow });
  r = await call(H.book, 'POST', ask('b-up@lead.invalid', slots[0], await grind())); assert.equal(r.code, 200, JSON.stringify(r)); assert(r.body.ok);
  // dropped before it got there: saved as a request, not booked
  const drop = (m) => { mode = m; setTimeout(() => { mode = 'up'; }, 5000); };
  drop('502'); r = await call(H.book, 'POST', ask('b-down@lead.invalid', slots[1], null)); assert.deepEqual([r.code, r.body.queued], [202, true]);
  assert.equal(count('b-down@lead.invalid'), 1); assert.equal(rows().find((x) => x.email === 'b-down@lead.invalid').answers.requested_time_utc, slots[1]); pass('booking, tunnel down', 'request saved', 1);
  // dropped after the Mac booked it: one booking, no leftover request
  const pw = await grind(); drop('midsend'); r = await call(H.book, 'POST', ask('b-mid@lead.invalid', slots[2], pw)); assert.equal(r.code, 202);
  assert.equal(bookings().filter((b) => b[0] === 'b-mid@lead.invalid').length, 1); assert.equal(count('b-mid@lead.invalid'), 0); pass('booking, dropped after it booked', 'request saved', '1 booking, 0 extra');
  // calendar never loaded: request with no time. Cancelling during an outage is refused honestly. A real refusal is passed on.
  drop('502'); r = await call(H.book, 'POST', { request: true, name: 'No Time', email: 'b-none@lead.invalid' }); assert.equal(r.code, 202); assert.equal(count('b-none@lead.invalid'), 1);
  mode = '502'; assert.equal((await call(H.book, 'POST', { action: 'cancel', token: 'x' })).code, 503); mode = 'up';
  assert.equal((await call(H.book, 'POST', ask('b-nopow@lead.invalid', slots[3], null))).code, 400); assert.equal(count('b-nopow@lead.invalid'), 0);
  // Mac and storage off: 503, the widget then emails the request itself, and it is added once
  blobUp = false; await macOff(); r = await call(H.book, 'POST', ask('b-off@lead.example', slots[3], null)); assert.equal(r.code, 503); await macOn(); blobUp = true;
  mail('[LEAD BACKUP] booking-request: b-off@lead.example', { name: 'P', email: 'b-off@lead.example', message: 'Our own store was unreachable, x.\n\n' + JSON.stringify({ name: 'P', email: 'b-off@lead.example', start: slots[3] }) });
  assert.deepEqual(reconcile(), [1, 0]); assert.deepEqual(reconcile(), [0, 0]); assert.equal(rows().find((x) => x.email === 'b-off@lead.example').start, slots[3]); pass('booking, Mac and storage off, from email', 'request emailed', 1);

  // 9. Mac off, leads stored online: our form, OFB's, a booking request
  assert.equal(blobs.size, 0, 'a short drop must not use the online store'); await macOff();
  const ofb2 = { ...ofb, name: 'Pat Two', company: 'OtherCo', phone: '777', email: 'ofb-off@lead.invalid' };
  for (let i = 0; i < 3; i++) assert.equal((await call(H.lead, 'POST', { form: 'contact', email: `on${i}@lead.invalid`, message: 'hi' })).body.via, 'outbox');
  assert.deepEqual(await call(H.lead, 'POST', ofb2).then((x) => [x.code, x.body.via]), [200, 'outbox']);
  r = await call(H.book, 'POST', ask('b-on@lead.invalid', slots[3], null)); assert.deepEqual([r.code, r.body.queued], [202, true]); assert.equal(blobs.size, 5);
  let p = await pull(); assert.equal(p.code, 1, 'receiver down must be visible: ' + p.out); assert.equal(blobs.size, 5, 'cleared before it was saved');
  await macOn(); p = await pull(); assert.equal(p.code, 0, p.out); assert.equal(blobs.size, 0, 'not cleared'); await pull();
  for (const e of ['on0', 'on1', 'on2', 'ofb-off', 'b-on']) assert.equal(count(`${e}@lead.invalid`), 1, e);
  for (const k in ofb2) assert.equal(rows().find((x) => x.email === ofb2.email)[k], ofb2[k], k);
  pass('Mac off, 5 leads stored online (1 OFB)', 'saved', '1 each, store empty');
  // saved here but the clearing failed: offered again, still one copy
  await macOff(); await call(H.lead, 'POST', { form: 'contact', email: 'ack@lead.invalid' }); await macOn();
  delFails = true; assert.equal((await pull()).code, 1); assert.equal(blobs.size, 1); delFails = false; await pull(); assert.equal(count('ack@lead.invalid'), 1); assert.equal(blobs.size, 0); pass('pull died before clearing', 'saved', 1);
  // the same lead both stored online and emailed, in either order
  for (const first of ['online', 'email']) {
    const email = `${first}-first@lead.example`; await macOff(); await call(H.audit, 'POST', { firstName: 'A', email, business: 'B', website: 'b.co' }); mail('AUDIT REQUEST from thestaleysocial.com', { name: 'A', email, business: 'B' }); await macOn();
    if (first === 'email') assert.deepEqual(reconcile(), [1, 0]);
    assert.equal((await pull()).code, 0); assert.deepEqual(reconcile(), [0, 0]); assert.equal(count(email), 1, first); assert.equal(blobs.size, 0); pass(`stored online and emailed, ${first} first`, 'saved', 1);
  }
  // what goes online: only lead forms and lead fields, no health text
  const { forOutbox } = await import('../api/_own.js');
  const kept = forOutbox({ form: 'contact', id: 'i', at: 'a', email: 'x@y.co', junk: 'no', message: 'I was diagnosed with ADHD', answers: { a: 'need more leads', b: ['takes 50mg'] } });
  assert(!('junk' in kept) && !/ADHD|50mg/.test(JSON.stringify(kept)) && kept.answers.a === 'need more leads' && kept.email === 'x@y.co', JSON.stringify(kept));
  assert.equal(forOutbox({ form: 'idea', email: 'x@y.co' }), null);
  // the collecting address gives nothing away
  const before = listCalls;
  for (const k of [undefined, '', 'wrong']) assert.equal((await call(H.outbox, 'GET', null, {}, { 'x-outbox-key': k })).code, 404);
  const key = process.env.LEAD_OUTBOX_KEY; delete process.env.LEAD_OUTBOX_KEY; assert.equal((await call(H.outbox, 'GET', null, {}, { 'x-outbox-key': '' })).code, 404, 'unset key must not match'); process.env.LEAD_OUTBOX_KEY = key;
  assert.equal(listCalls, before, 'store touched without the key'); assert.equal((await call(H.outbox, 'POST', { done: ['../x'] }, {}, { 'x-outbox-key': 'test-key' })).code, 400);
  assert.equal((await pull({ LEAD_OUTBOX_KEY: 'wrong' })).code, 1, 'a wrong key must be visible');

  // 10. into the CRM (addresses changed, because the CRM skips .invalid): one contact per person, second sync adds none
  const log2 = join(tmp, 'crm.log'); writeFileSync(log2, readFileSync(LOG, 'utf8').replaceAll('.invalid', '.example'));
  const crm = JSON.parse(execFileSync(PY, ['-c', `
import crm_core as m, json
c=m.connect(${JSON.stringify(join(tmp, 'crm2.db'))}); m.create_client(c,"OFB",now=1); m.ensure_pipeline(c,"OFB Decommission",["New Lead"],now=1)
a=m.sync_site_leads(c,${JSON.stringify(log2)}); b=m.sync_site_leads(c,${JSON.stringify(log2)})
q=lambda s: c.execute(s).fetchall()
print(json.dumps({"first":a,"second":b,"contacts":[r[0] for r in q("SELECT email FROM contacts")],"opps":q("SELECT COUNT(*) FROM opportunities")[0][0],"ofb":q("SELECT COUNT(*) FROM opportunities WHERE pipeline='OFB Decommission'")[0][0]}))`], { env }));
  const people = new Set(rows().map((x) => x.email)).size;
  assert.deepEqual([crm.contacts.length, new Set(crm.contacts).size, crm.opps, crm.ofb, crm.second[0]], [people, people, people, 2, 0], JSON.stringify(crm));
  console.table(table);
  console.log(`lead retry e2e: ALL PASS. ${rows().length} saved leads, ${people} people, ${crm.opps} CRM opportunities, second sync added ${crm.second[0]}`);
} finally { mac.kill(); for (const x of [tunnel, blobSrv, site]) { x.close(); x.closeAllConnections(); } }
