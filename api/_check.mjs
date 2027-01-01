// Runnable check for the own-store-first lead handlers: node api/_check.mjs
// Mocks fetch, so nothing leaves the machine. Fails loudly if a handler blocks a lead it should keep,
// loses one silently, or emails a test address.
import assert from 'node:assert';
import { mkdtempSync, copyFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const tmp = mkdtempSync(join(tmpdir(), 'leadcheck-'));
writeFileSync(join(tmp, 'package.json'), '{"type":"module"}');
for (const f of ['_own.js', '_cors.js', 'start-lead.js', 'audit-lead.js', 'brand-intake.js', 'ads-intake.js', 'site-lead.js']) copyFileSync(join(here, f), join(tmp, f));
const load = async (f) => (await import(pathToFileURL(join(tmp, f)).href)).default;

// the handlers wait between tries: jump the clock instead of waiting
let skew = 0; const now = Date.now; Date.now = () => now() + skew; globalThis.setTimeout = (f, ms = 0) => { skew += ms; setImmediate(f); };
let own, backup, calls, errors;
globalThis.fetch = async (url, opts = {}) => {
  const u = String(url);
  calls.push({ u, body: opts.body });
  if (u.includes('track.thestaleysocial.com/lead')) {
    if (own === 'down') throw new Error('tunnel down');
    if (own === '502') return { ok: false, status: 502, text: async () => '' };
    return { ok: true, status: 200, json: async () => ({ id: JSON.parse(opts.body).id }), text: async () => '' }; // our server echoes the id
  }
  if (u.includes('api.resend.com')) {
    if (backup === 'down') throw new Error('resend down');
    return { ok: true, status: 200, json: async () => ({ id: 'e1' }), text: async () => '' };
  }
  if (u.includes('generativelanguage')) return { ok: false, status: 500, text: async () => '' };
  throw new Error('unexpected network call to ' + u); // GHL or anything else must never be called
};
console.error = (...a) => errors.push(a.join(' '));
const run = async (h, body) => {
  calls = []; errors = [];
  const out = {};
  const res = { status(c) { out.code = c; return this; }, json(j) { out.body = j; return this; } };
  await h({ method: 'POST', body }, res);
  return out;
};
const resend = () => calls.filter((c) => c.u.includes('api.resend.com'));

const forms = {
  'start-lead.js': { firstName: 'A', email: 'a@real.com', tier: '397' },
  'audit-lead.js': { firstName: 'A', email: 'a@real.com', business: 'B', website: 'b.com' },
  'brand-intake.js': { contactName: 'A B', email: 'a@real.com', business: 'B', answers: { q: 'x' } },
  'site-lead.js': { form: 'contact', email: 'a@real.com', message: 'hi' },
  'ads-intake.js': { contactName: 'A B', email: 'a@real.com', business: 'B', answers: { q: 'x' } },
};
for (const [f, body] of Object.entries(forms)) {
  const h = await load(f);
  // 1. tunnel up: our store takes it, no backup email
  delete process.env.RESEND_API_KEY; own = 'up';
  let r = await run(h, body);
  assert.deepEqual([r.code, r.body.ok, r.body.stored, r.body.via], [200, true, true, 'own'], f + ' tunnel up');
  assert(calls[0].u.includes('track.thestaleysocial.com/lead'), f + ' our store is asked first');
  assert.equal(resend().length, 0, f + ' no backup email when our store worked');
  // 2. tunnel down (throw or 502), backup up: kept by the backup, one email to our own inbox only
  process.env.RESEND_API_KEY = 'rk_test'; backup = 'up';
  for (const mode of ['down', '502']) {
    own = mode;
    r = await run(h, body);
    assert.deepEqual([r.code, r.body.ok, r.body.stored, r.body.via], [200, true, true, 'backup'], f + ' tunnel ' + mode + ', backup kept it');
    assert.equal(resend().length, 1, f + ' exactly one backup email');
    const sent = JSON.parse(resend()[0].body);
    assert.deepEqual(sent.to, ['thestaleysocial@gmail.com'], f + ' backup goes to our own inbox only');
    assert(sent.text.includes('a@real.com'), f + ' backup carries the lead');
  }
  // 3. both down: start-lead lets checkout continue but says stored:false; the others tell the visitor; failure is logged
  backup = 'down'; own = 'down';
  r = await run(h, body);
  if (f === 'start-lead.js') assert.deepEqual([r.code, r.body.ok, r.body.stored], [200, true, false], 'checkout is never blocked, stored:false');
  else assert.equal(r.code, 502, f + ' both down tells the visitor');
  assert(errors.some((e) => e.includes('LEAD LOST') && e.includes('a@real.com')), f + ' loss is logged with the lead');
  delete process.env.RESEND_API_KEY; // backup not configured at all behaves the same
  r = await run(h, body);
  assert(f === 'start-lead.js' ? r.body.stored === false : r.code === 502, f + ' no backup configured');
  // 4. test addresses: stored when up, NEVER emailed when down
  process.env.RESEND_API_KEY = 'rk_test'; backup = 'up'; own = 'up';
  r = await run(h, { ...body, email: 'check@store.invalid' });
  assert.deepEqual([r.code, r.body.test, r.body.stored], [200, true, true], f + ' test email stored');
  own = 'down';
  r = await run(h, { ...body, email: 'check@store.invalid' });
  assert.equal(r.code, 502, f + ' test email, tunnel down');
  assert.equal(resend().length, 0, f + ' test address is never emailed');
  // 5. bot trap + validation
  own = 'up';
  r = await run(h, { ...body, honey: 'x' });
  assert(r.code === 200 && calls.length === 0, f + ' bot trap stores nothing');
  r = await run(h, {});
  assert(r.code === 400 && calls.length === 0, f + ' missing fields');
}
console.log('lead handlers: ALL PASS (5 handlers x tunnel up / down+backup / both down / test addresses / validation)');
