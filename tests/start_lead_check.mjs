// api/start-lead.js with fetch mocked (never hits our server): the referral slug, utm and tier must reach our own
// lead store sanitized (that is how crm_core finds a referral), and an unknown tier falls back to 197.
// Run: node tests/start_lead_check.mjs   (outage cases live in api/_check.mjs)
import assert from 'node:assert';
import handler from '../api/start-lead.js';

async function run(body) {
  const calls = [];
  globalThis.fetch = async (url, opts) => {
    assert(String(url).includes('track.thestaleysocial.com/lead'), 'only our own store is called: ' + url);
    calls.push(JSON.parse(opts.body));
    return { ok: true, status: 200, json: async () => ({ id: calls.at(-1).id }) }; // our server echoes the id
  };
  const res = { code: 0, status(c) { this.code = c; return this; }, json() { return this; } };
  await handler({ method: 'POST', body }, res);
  return { res, lead: calls[0] };
}

const base = { firstName: 'Test', email: 't@example.com', tier: '397' };

let r = await run({ ...base, utm: 'efp', ref: 'efp' });
assert.equal(r.res.code, 200);
assert.deepEqual([r.lead.form, r.lead.tier, r.lead.utm, r.lead.ref], ['start', '397', 'efp', 'efp']);

r = await run({ ...base, ref: '<script>x</script>' });
assert.equal(r.lead.ref, 'scriptxscript', 'ref must be sanitized');

r = await run({ ...base, tier: '5' });
assert.equal(r.lead.tier, '197', 'unknown tier falls back');

r = await run(base);
assert.equal(r.lead.ref, '');
console.log('start_lead_check: PASS');
