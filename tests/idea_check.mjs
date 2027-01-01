// api/idea.js with fetch mocked (never hits the live store). Run: node tests/idea_check.mjs
import assert from 'node:assert';
import handler from '../api/idea.js';

async function run(body, method = 'POST', ok = true) {
  const calls = [];
  globalThis.fetch = async (url, opts) => { const { id, at, ...body } = JSON.parse(opts.body); assert(id && at); calls.push({ url, body }); return { ok, json: async () => ({ id }) }; }; // our server echoes the id
  const res = { code: 0, out: null, status(c) { this.code = c; return this; }, json(o) { this.out = o; return this; } };
  await handler({ method, body }, res);
  return { res, calls };
}

// the handlers wait between tries: jump the clock instead of waiting
let skew = 0; const now = Date.now; Date.now = () => now() + skew; globalThis.setTimeout = (f, ms = 0) => { skew += ms; setImmediate(f); };
let r = await run({ email: ' Kim@Z.com ', title: '  Invoice from\u0000 the board ', body: 'x'.repeat(5000) });
assert.equal(r.res.code, 200);
assert.equal(r.calls.length, 1);
assert(r.calls[0].url.endsWith('/lead'), 'must post to our own store only');
assert.deepEqual({ ...r.calls[0].body, body: undefined }, { form: 'idea', email: 'kim@z.com', title: 'Invoice from the board', body: undefined });
assert.equal(r.calls[0].body.body.length, 1000);

r = await run({ email: 'kim@z.com', idea: 7, title: 'ignored' });
assert.deepEqual(r.calls[0].body, { form: 'idea-vote', email: 'kim@z.com', idea: '7' });

for (const bad of [{ title: 'no email' }, { email: 'nope', title: 'bad email' }, { email: 'a@b.co', title: 'x' }, { email: 'a@b.co', idea: '1; drop' }]) {
  r = await run(bad);
  assert.equal(r.res.code, 400, JSON.stringify(bad));
  assert.equal(r.calls.length, 0, 'a refused request reached the store');
}
r = await run({ email: 'a@b.co', title: 'bot idea', honey: 'x' });
assert.equal(r.res.code, 200); assert.equal(r.calls.length, 0, 'honeypot hit was stored');
r = await run({ email: 'a@b.co', title: 'real idea' }, 'GET');
assert.equal(r.res.code, 405);
r = await run({ email: 'a@b.co', title: 'real idea' }, 'POST', false);
assert.equal(r.res.code, 502, 'a lost idea must not look saved');
console.log('idea_check: PASS');
