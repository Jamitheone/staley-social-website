// Instant report checks, all offline: node tests/site_report_check.mjs
// Covers blocked addresses, redirects, dead and slow sites, hostile pages, honest wording codes, limits,
// and that the report works with the CRM down because it never talks to it.
import assert from 'node:assert';
import http from 'node:http';
import net from 'node:net';
import zlib from 'node:zlib';
import { scan, parse, normalize, isPublicAddress, LIMITS } from '../api/_scan.js';
import handler, { allowed } from '../api/site-report.js';
import auditLead from '../api/audit-lead.js';
console.error = () => {};

// ─── fake internet: every name below "resolves" to a public address, the socket goes to our local server ───
const PUB = [{ address: '93.184.216.34', family: 4 }];
const filler = '<p>' + 'We fix heating and cooling in Kansas City homes. '.repeat(12) + '</p>';
const good = `<html><head><title>Ace Heating</title><meta name="viewport" content="width=device-width"><meta name="description" content="Heat > cold">
<script type="application/ld+json">{"@type":"HVACBusiness","name":"Ace"}</script><script src="https://www.googletagmanager.com/gtm.js?id=GTM-ABC123"></script></head>
<body>${filler}<a href="tel:8165550100">Call</a><a href="/x">Get a free estimate</a><form><input name=n><input type=email><textarea></textarea></form></body></html>`;
const bare = `<html><head></head><body>${filler} (816) 555-2100</body></html>`;
const pages = {
  'good.test': good, 'bare.test': bare,
  'zoom.test': good.replace('width=device-width', 'initial-scale=1'), 'wide.test': good.replace('width=device-width', 'width=1024'),
  'sched.test': bare.replace('</body>', '<a href="/s">Schedule</a></body>'),
  'hidden.test': good.replace('<head>', '<head><meta name="robots" content="noindex">'),
  'spa.test': '<html><head><title>App</title></head><body><div id=root></div><script src=a.js></script>' + '<!-- -->'.repeat(300) + '</body></html>',
  'parked.test': '<html><body><script>location.href="/lander"</script></body></html>',
  'evil.test': bare.replace('<head>', '<head><title><img src=x onerror=alert(1)></title>'),
  'badjson.test': bare.replace('<head>', '<head><script type="application/ld+json">{oops}</script>'),
  'www.onlywww.test': good,
  'oldga.test': bare.replace('</body>', `<script>ga('create', 'UA-1234567-1')</script></body>`),
  'www.googletagmanager.com': 'var x="https://connect.facebook.net/en_US/fbevents.js";',
};
let asked = [];
const server = http.createServer((q, s) => {
  const h = q.headers.host.replace(/:80$/, ''); asked.push(h + q.url);
  const to = { 'hop.test': 'http://good.test/', 'inside.test': 'http://169.254.169.254/latest/meta-data/', 'inside2.test': 'http://private.test/', 'loop.test': 'http://loop.test/', 'file.test': 'file:///etc/passwd', 'port.test': 'http://good.test:8765/' }[h];
  if (to) { s.writeHead(302, { location: to }); return s.end(); }
  if (h === 'slow.test') return; // never answers
  if (h === 'drip.test') { s.writeHead(200, { 'content-type': 'text/html' }); const t = setInterval(() => s.write('x'), 20); q.socket.on('close', () => clearInterval(t)); return; }
  if (h === 'bomb.test') { s.writeHead(200, { 'content-type': 'text/html', 'content-encoding': 'gzip' }); return s.end(zlib.gzipSync(Buffer.alloc(40e6, 'a'))); }
  if (h === 'wall.test') { s.writeHead(403); return s.end('no'); }
  if (h === 'broken.test') { s.writeHead(500); return s.end('no'); }
  if (h === 'pdf.test') { s.writeHead(200, { 'content-type': 'application/pdf' }); return s.end('%PDF'); }
  s.writeHead(200, { 'content-type': 'text/html' }); s.end(pages[h] || good);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const resolve = async (h) => {
  if (h === 'private.test') return [{ address: '10.1.2.3', family: 4 }];
  if (h === 'mixed.test') return [...PUB, { address: '127.0.0.1', family: 4 }];
  if (h === 'onlywww.test' || h.endsWith('gone.test')) throw Object.assign(new Error('x'), { code: 'ENOTFOUND' });
  return PUB;
};
const dials = [];
const connect = (u) => { // https gets a closed door, so the scan falls back to http, except Tag Manager which we serve
  dials.push(u.hostname);
  if (u.hostname === 'www.googletagmanager.com' || u.protocol === 'http:' ) return net.connect(port, '127.0.0.1');
  return net.connect(1, '127.0.0.1');
};
const go = (site) => scan(site, { resolve, connect });
const by = (r, id) => { assert(r.ok, JSON.stringify(r)); const c = r.checks.find((x) => x.id === id); return c.status + ':' + c.code; };

// 1. private, loopback, link-local and metadata addresses, in every spelling
for (const ip of ['0.0.0.0', '10.0.0.1', '100.64.0.1', '127.0.0.1', '169.254.169.254', '172.16.0.1', '172.31.255.255', '192.168.1.1', '198.18.0.1', '224.0.0.1', '255.255.255.255', '168.63.129.16',
  '::', '::1', 'fc00::1', 'fd00:ec2::254', 'fe80::1', '::ffff:127.0.0.1', '::ffff:8.8.8.8', '64:ff9b::7f00:1', '2002:7f00:1::', '2001:db8::1', 'ff02::1', 'nonsense']) assert.equal(isPublicAddress(ip), false, ip);
for (const ip of ['8.8.8.8', '93.184.216.34', '172.15.0.1', '172.32.0.1', '2606:4700::1111']) assert.equal(isPublicAddress(ip), true, ip);
dials.length = 0;
for (const bad of ['127.0.0.1', 'http://[::1]/', '169.254.169.254', 'http://2130706433/', '0x7f.1', '0177.0.0.1', '127.0.0.1.', 'http://[::ffff:127.0.0.1]/', 'private.test', 'mixed.test', 'good.test:8765', 'http://u:p@good.test']) assert.equal((await go(bad)).code, 'blocked', bad);
for (const bad of ['', 'my shop', 'none', 'localhost', 'ftp://good.test', 'javascript:alert(1)', 'file:///etc/passwd', null, {}, 'x'.repeat(600)]) assert.equal((await go(bad)).code, 'bad_url', String(bad));
assert.equal(dials.length, 0, 'a refused address must never be dialled');
assert.equal(normalize('Good.test/a?token=1#x').href, 'https://good.test/a', 'query strings are dropped');
assert.equal((await go('facebook.com/mybiz')).code, 'profile');

// 2. redirects: followed when safe, checked on every hop
assert.equal((await go('hop.test')).url, 'http://good.test/');
for (const [h, code] of [['inside.test', 'blocked'], ['inside2.test', 'blocked'], ['port.test', 'blocked'], ['file.test', 'bad_url'], ['loop.test', 'redirects']]) assert.equal((await go(h)).code, code, h);
assert(!asked.some((a) => a.includes('meta-data')), 'metadata address was requested');

// 3. dead, refusing, erroring, non-html
assert.equal((await go('gone.test')).code, 'dns');
assert.equal(by(await go('onlywww.test'), 'reach'), 'fix:www_only');
assert.deepEqual([(await go('wall.test')).code, (await go('wall.test')).status], ['refused', 403]);
assert.equal((await go('broken.test')).code, 'http_error');
assert.equal((await go('parked.test')).code, 'empty');
assert.equal((await go('pdf.test')).code, 'not_html');

// 4. what it says about a page
let r = await go('good.test');
assert.deepEqual(r.checks.filter((c) => c.status !== 'ok').map((c) => c.id + ':' + c.code), ['https:no']);
assert.equal(by(r, 'tracking'), 'ok:found_gtm', 'a Meta pixel inside Tag Manager must be seen');
assert.deepEqual(r.checks.find((c) => c.id === 'tracking').data.tags, ['Meta pixel']);
assert.equal(r.checks.find((c) => c.id === 'description').data.description, 'Heat > cold', 'a > inside quotes must not end the tag');
r = await go('bare.test');
assert.deepEqual(r.top, ['https', 'mobile', 'phone']);
assert.equal(by(r, 'phone'), 'fix:text_only'); assert.equal(by(r, 'tracking'), 'fix:none'); assert.equal(by(r, 'schema'), 'fix:none');
assert.equal(by(await go('zoom.test'), 'mobile'), 'ok:yes', 'initial-scale alone is mobile friendly'); // edenwellnesskc.com, 12/31
assert.equal(by(await go('wide.test'), 'mobile'), 'fix:fixed_width');
assert.equal(by(await go('sched.test'), 'action'), 'fix:none', 'a game schedule is not a booking button'); // kccomets.com, 12/31
assert.equal(by(await go('hidden.test'), 'index'), 'fix:noindex');
assert.equal(by(await go('badjson.test'), 'schema'), 'unknown:unreadable');
assert.equal(by(await go('oldga.test'), 'tracking'), 'fix:old_analytics', 'the switched-off Google Analytics is not "analytics found"'); // kccomets.com, 12/31
r = await go('spa.test');
for (const id of ['mobile', 'description', 'phone', 'action', 'form', 'schema', 'tracking']) assert.equal(by(r, id), 'unknown:blind', 'script-built page: ' + id + ' is not proven missing');
assert.equal((await go('evil.test')).checks.find((c) => c.id === 'title').data.title, '<img src=x onerror=alert(1)>', 'kept as plain text, the widget prints it with textContent');

// 5. size and time caps, hostile markup
r = await go('bomb.test'); assert.equal(by(r, 'phone'), 'unknown:blind', 'zip bomb is cut off and not graded');
for (const nasty of ['<script>'.repeat(180000), '<a '.repeat(500000), '<a b="'.repeat(250000), '<!--'.repeat(370000), '<' + ' '.repeat(1.4e6), '<a x' + ' '.repeat(1.4e6), '<a>'.repeat(500000), '&#'.repeat(700000)]) {
  const t = Date.now(); parse(nasty); assert(Date.now() - t < 1500, 'parser stalled on ' + nasty.slice(0, 8));
}
Object.assign(LIMITS, { totalMs: 900, attemptMs: 500 });
const t0 = Date.now();
const [a, b] = await Promise.all([go('slow.test'), go('drip.test')]);
assert.deepEqual([a.code, b.code], ['timeout', 'timeout']);
assert(Date.now() - t0 < 2500, 'the clock must end a slow site');

// 6. the endpoint: limits, bot trap, and no contact with the lead store at all
const call = async (h, body, { method = 'POST', headers = {} } = {}) => {
  const o = { headers: {} };
  const res = { setHeader(k, v) { o.headers[k] = v; }, status(c) { o.code = c; return this; }, json(j) { o.body = j; return this; }, end() { return this; } };
  await h({ method, body, headers }, res); return o;
};
let fetched = 0; globalThis.fetch = async () => { fetched++; throw new Error('CRM down'); };
assert.equal((await call(handler, {}, { method: 'GET' })).code, 405);
let o = await call(handler, { website: '127.0.0.1' }, { headers: { 'x-real-ip': '1.1.1.1' } });
assert.deepEqual([o.code, o.body.code, fetched], [200, 'blocked', 0], 'a report never needs or touches the CRM');
for (let i = 0; i < 7; i++) await call(handler, { website: 'none' }, { headers: { 'x-real-ip': '1.1.1.1' } });
assert.equal((await call(handler, { website: 'none' }, { headers: { 'x-real-ip': '1.1.1.1' } })).code, 429);
assert.equal(allowed('2.2.2.2'), true, 'one noisy visitor does not block the next');
assert.equal(allowed('1.1.1.1', Date.now() + 11 * 60000), true, 'the limit clears after ten minutes');

// 7. other sites: only the ones we list, on both endpoints
process.env.REPORT_ORIGINS = 'https://ours.test';
for (const h of [handler, auditLead]) {
  o = await call(h, null, { method: 'OPTIONS', headers: { origin: 'https://ours.test' } });
  assert.deepEqual([o.code, o.headers['Access-Control-Allow-Origin']], [204, 'https://ours.test']);
  o = await call(h, null, { method: 'OPTIONS', headers: { origin: 'https://stranger.test' } });
  assert.equal(o.headers['Access-Control-Allow-Origin'], undefined);
}
server.closeAllConnections(); server.close();
console.log('site report: ALL PASS');

// 8. every result the scanner can produce has wording in both languages, and the copy follows our rules
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../js/report-widget.js', import.meta.url), 'utf8');
const T = new Function(src.slice(src.indexOf('var T = '), src.indexOf('/* end T */')) + 'return T')();
const scanSrc = readFileSync(new URL('../api/_scan.js', import.meta.url), 'utf8');
const shape = (o) => Object.keys(o).sort().flatMap((k) => (typeof o[k] === 'object' && !Array.isArray(o[k]) ? shape(o[k]).map((x) => k + '/' + x) : [k + ':' + (JSON.stringify(o[k]).match(/\{\w+\}/g) || []).sort()]));
assert.deepEqual(shape(T.en), shape(T.es), 'English and Spanish carry the same entries and the same blanks');
const codes = Object.keys(T.en.c).map((k) => k.split('.')[1] || k);
for (const [, c] of scanSrc.matchAll(/\['(?:ok|fix|unknown)', '(\w+)'/g)) assert(codes.includes(c), 'no wording for ' + c);
for (const [, c] of scanSrc.matchAll(/missing\('(\w+)'/g)) assert(codes.includes(c), 'no wording for ' + c);
for (const [, c] of scanSrc.matchAll(/ScanError\('(\w+)'/g)) assert(T.en.fail[c], 'no wording for ' + c);
assert(!/[\u2013\u2014]/.test(JSON.stringify(T)), 'no dashes in copy');
assert(!/innerHTML|insertAdjacentHTML|document\.write/.test(src), 'the widget never builds HTML from text');
console.log('widget wording: ALL PASS');
