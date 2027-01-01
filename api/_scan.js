// Website check behind /api/site-report. Reads ONE page and reports only what it measured.
// Returns codes and facts, never sentences: js/report-widget.js owns the English and Spanish wording.
// The address is typed by strangers, so every hop goes through safeUrl() + publicAddresses() and then
// connects to the exact address that was checked (a second DNS answer can never be used).
import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import zlib from 'node:zlib';

export const LIMITS = { totalMs: 9000, attemptMs: 5000, maxBytes: 1_500_000, redirects: 5, containers: 3 };
const UA = 'Mozilla/5.0 (compatible; StaleySocialSiteCheck/1.0; +https://thestaleysocial.com/audit.html)';

// ─── Address safety ───
const blocked4 = new net.BlockList();
for (const [a, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]]) blocked4.addSubnet(a, bits, 'ipv4');
blocked4.addAddress('168.63.129.16', 'ipv4'); // Azure's metadata address sits in public space
const global6 = new net.BlockList(); // IPv6 is allow-listed: only real internet space, which leaves out ::1, fc00::, fe80::, ::ffff:, 64:ff9b::
global6.addSubnet('2000::', 3, 'ipv6');
const blocked6 = new net.BlockList();
for (const [a, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]]) blocked6.addSubnet(a, bits, 'ipv6');

export function isPublicAddress(ip) {
  const v = net.isIP(ip);
  if (v === 4) return !blocked4.check(ip, 'ipv4');
  if (v === 6) return global6.check(ip, 'ipv6') && !blocked6.check(ip, 'ipv6');
  return false;
}

class ScanError extends Error { constructor(code, data) { super(code); this.code = code; this.data = data || {}; } }

export function safeUrl(raw, base) {
  let u;
  try { u = new URL(raw, base); } catch { throw new ScanError('bad_url'); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new ScanError('bad_url');
  if (u.username || u.password || u.port) throw new ScanError('blocked'); // URL drops :80 and :443 on the matching scheme
  return u;
}

const bareHost = (u) => u.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '');

async function publicAddresses(u, resolve) {
  const host = bareHost(u);
  const list = net.isIP(host) ? [{ address: host, family: net.isIP(host) }] : await resolve(host);
  if (!list.length) throw new ScanError('dns');
  if (!list.every((a) => isPublicAddress(a.address))) throw new ScanError('blocked');
  return [...list].sort((a, b) => a.family - b.family);
}

const realResolve = (host) => dns.promises.lookup(host, { all: true });

// ─── One GET, no redirects followed, capped in time and size ───
function getOnce(u, addresses, { signal, insecure, connect }) {
  return new Promise((resolve, reject) => {
    const lookup = (_h, o, cb) => (o && o.all ? cb(null, addresses) : cb(null, addresses[0].address, addresses[0].family));
    const req = (u.protocol === 'https:' ? https : http).request(u, {
      method: 'GET', agent: connect ? undefined : false, lookup, signal, rejectUnauthorized: !insecure, maxHeaderSize: 32768,
      ...(connect && { createConnection: () => connect(u) }), // tests only: the address checks above still run first
      headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml,*/*;q=0.8', 'Accept-Language': 'en-US,en;q=0.8', 'Accept-Encoding': 'gzip, br' },
    });
    req.on('error', reject);
    req.on('response', (res) => {
      const firstByte = Date.now();
      const done = (body, truncated) => { resolve({ status: res.statusCode, headers: res.headers, body, truncated, firstByte }); req.destroy(); };
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) return done('', false);
      const enc = String(res.headers['content-encoding'] || '').toLowerCase();
      const unzip = enc === 'gzip' || enc === 'x-gzip' || enc === 'deflate' ? zlib.createUnzip() : enc === 'br' ? zlib.createBrotliDecompress() : null;
      const out = unzip ? res.pipe(unzip) : res;
      const chunks = []; let size = 0;
      out.on('data', (c) => { // counted after decompression, so a zip bomb stops at the same cap
        chunks.push(c); size += c.length;
        if (size >= LIMITS.maxBytes) { out.pause(); done(Buffer.concat(chunks).subarray(0, LIMITS.maxBytes).toString('utf8'), true); }
      });
      out.on('end', () => done(Buffer.concat(chunks).toString('utf8'), false));
      out.on('error', reject); res.on('error', reject); res.on('aborted', () => reject(new ScanError('timeout')));
    });
    req.end();
  });
}

async function get(start, opts) {
  let u = start;
  for (let hop = 0; hop <= LIMITS.redirects; hop++) {
    const addresses = await publicAddresses(u, opts.resolve);
    opts.signal.throwIfAborted();
    const r = await getOnce(u, addresses, opts);
    if (!(r.status >= 300 && r.status < 400 && r.headers.location)) return { ...r, url: u };
    u = safeUrl(r.headers.location, u);
  }
  throw new ScanError('redirects');
}

const CERT_BAD = ['CERT_HAS_EXPIRED', 'ERR_TLS_CERT_ALTNAME_INVALID', 'DEPTH_ZERO_SELF_SIGNED_CERT', 'SELF_SIGNED_CERT_IN_CHAIN', 'CERT_NOT_YET_VALID'];
// Browsers repair a missing middle certificate, we do not, so this one is never called broken.
const CERT_UNSURE = ['UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'UNABLE_TO_GET_ISSUER_CERT', 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY'];

const reason = (e) => {
  if (e instanceof ScanError) return e.code;
  if (e.code === 'ENOTFOUND' || e.code === 'ENODATA') return 'dns';
  if (e.name === 'AbortError' || e.name === 'TimeoutError' || e.code === 'ABORT_ERR' || e.code === 'ETIMEDOUT' || e.code === 'EAI_AGAIN') return 'timeout';
  return 'no_connection';
};

// Secure address first, then plain http. Keeps which one worked and why the other did not.
async function openSite(first, opts) {
  const attempt = async (u, insecure) => {
    const t = Date.now();
    const signal = AbortSignal.any([opts.total, AbortSignal.timeout(LIMITS.attemptMs)]);
    const r = await race(get(u, { ...opts, signal, insecure }), signal);
    return { ...r, ms: r.firstByte - t };
  };
  const secure = new URL(first); secure.protocol = 'https:';
  let tls = null;
  try { return { ...(await attempt(secure, false)), tls }; } catch (e) {
    if (e instanceof ScanError && e.code !== 'timeout') throw e;
    if (reason(e) === 'dns') throw e;
    if (CERT_BAD.includes(e.code)) tls = 'bad'; else if (CERT_UNSURE.includes(e.code)) tls = 'unsure';
    // Certificate trouble: read the public page anyway so the other checks still run. Nothing is sent, only read.
    if (tls) return { ...(await attempt(secure, true)), tls };
  }
  const plain = new URL(first); plain.protocol = 'http:';
  return { ...(await attempt(plain, false)), tls };
}

const race = (p, signal) => { // DNS lookups ignore abort signals, so the clock is enforced here too
  p.catch(() => {});
  return Promise.race([p, new Promise((_, no) => {
    const stop = () => no(new ScanError('timeout'));
    if (signal.aborted) stop(); else signal.addEventListener('abort', stop, { once: true });
  })]);
};

// ─── Reading the page: a linear tokenizer, no backtracking a hostile page could stall ───
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (s) => s.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,8}));/gi, (m, d, h, n) => {
  if (n) return ENT[n.toLowerCase()] ?? m;
  const c = d ? +d : parseInt(h, 16);
  return c > 0 && c <= 0x10ffff ? String.fromCodePoint(c) : m;
});
const squash = (s) => decode(s).replace(/\s+/g, ' ').trim();
const RAW = new Set(['script', 'style', 'title', 'textarea', 'noscript']);

export function parse(html) {
  const low = html.replace(/[A-Z]+/g, (s) => s.toLowerCase()); // ASCII only: keeps every index lined up
  const name = /<(\/?)([a-z][a-z0-9:-]*)/y;
  const attr = /[\s/]*([^\s/>=][^\s/>=]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]*)))?/y;
  const tags = [], text = [], open = [];
  const say = (s) => { if (s) { text.push(s); for (const o of open) o.text.push(s); } };
  let i = 0;
  while (i < html.length) {
    const lt = html.indexOf('<', i);
    if (lt < 0) { say(html.slice(i)); break; }
    say(html.slice(i, lt));
    if (html.startsWith('<!--', lt)) { const e = html.indexOf('-->', lt + 4); if (e < 0) break; i = e + 3; continue; }
    name.lastIndex = lt;
    const m = name.exec(low);
    if (!m) {
      if (html[lt + 1] === '!' || html[lt + 1] === '?') { const e = html.indexOf('>', lt); if (e < 0) break; i = e + 1; } else { say('<'); i = lt + 1; }
      continue;
    }
    i = name.lastIndex;
    const tag = { name: m[2], attrs: {}, text: [] };
    for (;;) {
      attr.lastIndex = i;
      const a = attr.exec(html);
      if (!a) break;
      const k = a[1].toLowerCase();
      if (!Object.hasOwn(tag.attrs, k)) tag.attrs[k] = decode(a[2] ?? a[3] ?? a[4] ?? '');
      i = attr.lastIndex;
    }
    const gt = html.indexOf('>', i);
    i = gt < 0 ? html.length : gt + 1;
    if (m[1]) {
      if (tag.name === 'a' || tag.name === 'button') open.length = 0;
      say(' ');
      continue;
    }
    tags.push(tag);
    if (RAW.has(tag.name)) {
      const e = low.indexOf('</' + tag.name, i);
      tag.text.push(html.slice(i, e < 0 ? html.length : e));
      i = e < 0 ? html.length : e;
    } else if (tag.name === 'a' || tag.name === 'button') { open.length = 0; open.push(tag); } else say(' ');
  }
  for (const t of tags) t.text = t.text.join('');
  return { tags, text: squash(text.join('')) };
}

// ─── Checks. status: ok | fix | unknown ───
const LOCAL = /Business$|Store$|Shop$|Restaurant|Dentist|Physician|Clinic|Hospital|Pharmacy|Optician|Attorney|LegalService|Notary|Plumber|Electrician|Contractor|Locksmith|HousePainter|Salon|Spa$|Barber|Gym|Hotel|Motel|Lodging|Hostel|Resort|Campground|Bakery|Brewery|Winery|BarOrPub|Cafe|Coffee|Repair|Dealer|CarWash|AutoRental|GasStation|Bank|Insurance|Accounting|RealEstateAgent|TravelAgency|ChildCare|Library|Laundry|Cemetery|Funeral|Studio|Museum|Theater|Casino|GolfCourse|BowlingAlley|StadiumOrArena|ProfessionalService|EmergencyService|VeterinaryCare|MovingCompany|SelfStorage|RecyclingCenter|EmploymentAgency|Florist|Tattoo/;
const BOOK_TEXT = /\b(book|schedule|reserve|reservations?|appointments?|consult(ation)?s?|estimates?|quotes?|order|shop|buy|add to (cart|bag)|tickets?|get started|request (service|a|an)|free (trial|demo|inspection|assessment)|start (your|a) )\b|\b(agend\w*|reserv\w*|citas?|cotiz\w*|presupuestos?|pedir|ordenar)\b/i;
const BOOK_HOST = /calendly\.com|acuityscheduling|squareup\.com\/appointments|book\.squareup|square\.site\/book|vagaro|mindbody|joinblvd|boulevard\.io|aestheticrecord|janeapp|zocdoc|housecallpro|getjobber|jobber\.com|servicetitan|opentable|resy\.com|toasttab|booksy|fresha|setmore|simplybook|glossgenius|leadconnectorhq\.com\/widget\/booking|tidycal|\/\/(app\.)?cal\.com\/|own-booking/i;
const FORM_HOST = /typeform\.com|jotform|hsforms|hs-scripts|hbspt\.forms|leadconnectorhq\.com\/widget\/form|wufoo|formstack|docs\.google\.com\/forms|forms\.gle|paperform|cognitoforms|123formbuilder|formsubmit\.co|tally\.so/i;
const PHONE = /(?:^|[^\d])\(?[2-9]\d{2}\)?[\s.\-\u2013\u00a0]{0,2}[2-9]\d{2}[\s.\-\u2013\u00a0]\d{4}(?!\d)/;
const TAGS = [
  ['Google Analytics', /googletagmanager\.com\/gtag\/js\?id=G-|['"]G-[A-Z0-9]{6,12}['"]/],
  ['Google Ads', /\bAW-\d{6,}/],
  ['Meta pixel', /fbevents\.js|fbq\s*\(|facebook\.com\/tr\?|pys[-_]?facebook/i],
  ['TikTok pixel', /analytics\.tiktok\.com/],
  ['Microsoft Ads', /bat\.bing\.com/],
  ['LinkedIn tag', /snap\.licdn\.com/],
  ['Microsoft Clarity', /clarity\.ms\/tag/],
  ['Hotjar', /static\.hotjar\.com/],
  ['Plausible', /plausible\.io\/js/],
  ['Shopify analytics', /ShopifyAnalytics/],
  ['HubSpot', /js\.hs-analytics\.net|js\.hs-scripts\.com/],
];
const OLD_GA = /\bUA-\d{4,}-\d+\b/; // Universal Analytics: Google stopped collecting with it in July 2023
const findTags = (s) => TAGS.filter(([, re]) => re.test(s)).map(([n]) => n);

function schema(page, html) {
  const types = new Set(); let broken = 0, local = false;
  for (const t of page.tags) {
    if (t.name === 'script' && /ld\+json/i.test(t.attrs.type || '')) {
      let root;
      try { root = JSON.parse(t.text.trim().replace(/^<!--|-->$|^\/\*.*?\*\/|;$/g, '')); } catch { broken++; continue; }
      const stack = [root];
      while (stack.length) {
        const n = stack.pop();
        if (!n || typeof n !== 'object') continue;
        if (!Array.isArray(n)) {
          const ty = [].concat(n['@type'] || []).filter((x) => typeof x === 'string');
          ty.forEach((x) => types.add(x.replace(/^.*[/#]/, '').slice(0, 40)));
          if (ty.some((x) => LOCAL.test(x)) || (n.address && (n.telephone || n.openingHours || n.openingHoursSpecification || n.geo))) local = true;
        }
        for (const v of Object.values(n)) if (v && typeof v === 'object') stack.push(v);
      }
    }
    const it = t.attrs.itemtype;
    if (it && /schema\.org/i.test(it)) { const x = it.replace(/^.*[/#]/, '').slice(0, 40); types.add(x); if (LOCAL.test(x)) local = true; }
  }
  return { local, broken, types: [...types].slice(0, 6) };
}

async function tracking(html, missing, opts) {
  const found = new Set(findTags(html));
  const ids = [...new Set(html.match(/\bGTM-[A-Z0-9]{4,10}\b/g) || [])].slice(0, LIMITS.containers);
  const verdict = (s, code) => (OLD_GA.test(s) && !found.has('Google Analytics') ? ['fix', 'old_analytics', { tags: [...found] }] : ['ok', code, { tags: [...found] }]);
  if (!ids.length && OLD_GA.test(html)) return verdict(html, 'found');
  if (!ids.length) return found.size ? ['ok', 'found', { tags: [...found] }] : missing('none');
  // Tags often live inside Google Tag Manager and never show in the page, so read its public container too.
  const read = await Promise.all(ids.map(async (id) => {
    try {
      const r = await race(get(new URL('https://www.googletagmanager.com/gtm.js?id=' + id), { ...opts, signal: opts.total }), opts.total);
      return r.status === 200 && !r.truncated ? r.body : null;
    } catch { return null; }
  }));
  read.filter(Boolean).forEach((b) => findTags(b).forEach((n) => found.add(n)));
  const everything = html + read.join('');
  if (!read.includes(null) && OLD_GA.test(everything)) return verdict(everything, 'found_gtm');
  if (found.size) return ['ok', 'found_gtm', { tags: [...found] }];
  return read.includes(null) ? ['unknown', 'gtm_unread', {}] : ['unknown', 'gtm_empty', {}];
}

export async function readPage(r, opts) {
  const html = r.body, page = parse(html), { tags, text } = page;
  // Nearly empty source means the page is drawn by scripts, and a cut-off page was only half read.
  // In both cases "not found" is not proof, so it becomes "could not tell".
  const blind = r.truncated || text.length < 250;
  const missing = (code, data) => (blind ? ['unknown', 'blind', {}] : ['fix', code, data || {}]);
  const meta = (n) => tags.find((t) => t.name === 'meta' && (t.attrs.name || t.attrs.property || '').toLowerCase() === n && t.attrs.content);
  const links = tags.filter((t) => t.name === 'a' || t.name === 'button' || (t.name === 'input' && /submit|button/i.test(t.attrs.type || '')));
  const label = (t) => squash([t.text, t.attrs.value, t.attrs['aria-label'], t.attrs.title].filter(Boolean).join(' ')).slice(0, 200);
  const out = [];
  const add = (id, [status, code, data]) => out.push({ id, status, code, data: data || {} });

  const isHttps = r.url.protocol === 'https:';
  add('https', r.tls === 'bad' ? ['fix', 'bad_cert'] : r.tls === 'unsure' ? ['unknown', 'cert_unsure'] : isHttps ? ['ok', 'yes'] : ['fix', 'no']);

  const robots = [meta('robots')?.attrs.content, r.headers['x-robots-tag']].filter(Boolean).join(',');
  add('index', /\b(noindex|none)\b/i.test(robots) ? ['fix', 'noindex'] : ['ok', 'open']);

  const vp = meta('viewport');
  // Browsers treat initial-scale without a width as device-width, so only a hard pixel width is a fault.
  add('mobile', !vp ? missing('none') : /width\s*=\s*\d/i.test(vp.attrs.content) ? ['fix', 'fixed_width'] : ['ok', 'yes']);

  const titleTag = tags.find((t) => t.name === 'title');
  const title = titleTag ? squash(titleTag.text).slice(0, 200) : '';
  add('title', !title ? missing('none') : /^(home|home ?page|index|untitled.*|welcome|my site|website|inicio)$/i.test(title) ? ['fix', 'generic', { title }] : ['ok', 'yes', { title }]);

  const desc = squash(meta('description')?.attrs.content || '').slice(0, 320);
  add('description', desc ? ['ok', 'yes', { description: desc }] : missing('none'));

  const tel = links.find((t) => /^\s*(tel|sms):/i.test(t.attrs.href || ''));
  add('phone', tel ? ['ok', 'tap'] : PHONE.test(text) ? ['fix', 'text_only'] : missing('none'));

  const acts = links.filter((t) => BOOK_TEXT.test(label(t)) && !/^schedules?$/i.test(label(t)));
  const act = acts.find((t) => label(t).length <= 40) || acts[0]; // quote a real button before a long banner
  add('action', act ? ['ok', 'yes', { label: label(act).slice(0, 60) }] : BOOK_HOST.test(html) ? ['ok', 'tool'] : missing('none'));

  let inputs = 0, form = FORM_HOST.test(html);
  for (const t of tags) {
    if (t.name === 'form') inputs = 0;
    if (t.name === 'textarea' && !/recaptcha/i.test(t.attrs.name || t.attrs.id || '')) form = true;
    if (t.name === 'input' && /^(text|email|tel|)$/i.test(t.attrs.type || '') && ++inputs >= 2) form = true;
  }
  const contact = links.some((t) => /contact|contacto/i.test((t.attrs.href || '') + ' ' + label(t)));
  add('form', form ? ['ok', 'yes'] : contact ? ['ok', 'contact_page'] : missing('none'));

  const s = schema(page);
  add('schema', s.local ? ['ok', 'yes'] : s.broken ? ['unknown', 'unreadable'] : s.types.length ? missing('other', { types: s.types }) : missing('none'));

  add('tracking', await tracking(html, missing, opts));

  add('speed', [r.ms > 1800 ? 'fix' : 'ok', r.ms > 1800 ? 'slow' : 'fine', { seconds: Math.max(0.1, Math.round(r.ms / 100) / 10) }]);
  return out;
}

// What costs a visitor or a customer first. The widget shows the first three that need fixing.
const PRIORITY = ['https', 'index', 'mobile', 'phone', 'action', 'form', 'title', 'speed', 'tracking', 'description', 'schema'];
// A profile page is not a website, and grading Facebook's own code would say nothing about the business.
const PROFILE = /(^|\.)(facebook\.com|fb\.com|fb\.me|instagram\.com|tiktok\.com|linkedin\.com|x\.com|twitter\.com|yelp\.com|nextdoor\.com|g\.page|g\.co|maps\.app\.goo\.gl|goo\.gl|share\.google|linktr\.ee|youtube\.com)$|^(www\.|maps\.|business\.)?google\.[a-z.]{2,6}$/i;

export function normalize(raw) {
  let s = String(raw ?? '').trim();
  if (!s || s.length > 500 || /\s/.test(s)) throw new ScanError('bad_url');
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) { if (/^[a-z]+:(?!\d)/i.test(s)) throw new ScanError('bad_url'); s = 'https://' + s; }
  const u = safeUrl(s);
  const host = bareHost(u);
  if (!net.isIP(host) && !/\.[a-z0-9-]{2,}$/i.test(host)) throw new ScanError('bad_url');
  u.search = ''; u.hash = ''; // never carry a pasted token or tracking string to someone's server
  return u;
}

export async function scan(raw, { resolve = realResolve, connect } = {}) {
  let first;
  try {
    first = normalize(raw);
    if (PROFILE.test(bareHost(first))) throw new ScanError('profile');
    const opts = { resolve, connect, total: AbortSignal.timeout(LIMITS.totalMs) };
    let r, wwwOnly = false;
    try { r = await openSite(first, opts); } catch (e) {
      const host = bareHost(first);
      if (reason(e) !== 'dns' || net.isIP(host) || host.startsWith('www.')) throw e;
      const w = new URL(first); w.hostname = 'www.' + host;
      r = await openSite(w, opts); wwwOnly = true;
    }
    if (PROFILE.test(bareHost(r.url))) throw new ScanError('profile');
    const shown = { url: r.url.origin + r.url.pathname };
    const wall = /<title>\s*(just a moment|attention required|access denied|are you a robot|robot check|security check|verifying)/i.test(r.body.slice(0, 20000));
    if (wall || [401, 403, 405, 406, 429, 503].includes(r.status)) throw new ScanError('refused', { ...shown, status: r.status });
    if (r.status >= 400) throw new ScanError('http_error', { ...shown, status: r.status });
    if (!/html/i.test(r.headers['content-type'] || 'text/html') || !r.body.trim()) throw new ScanError('not_html', shown);
    if (r.body.length < 1500 && !parse(r.body).text) throw new ScanError('empty', shown); // parked domains and bare script redirects
    const checks = await readPage(r, opts);
    checks.unshift(wwwOnly ? { id: 'reach', status: 'fix', code: 'www_only', data: { host: bareHost(first) } } : { id: 'reach', status: 'ok', code: 'yes', data: {} });
    const rank = (c) => (c.id === 'reach' ? -1 : PRIORITY.indexOf(c.id));
    const top = checks.filter((c) => c.status === 'fix').sort((a, b) => rank(a) - rank(b)).slice(0, 3).map((c) => c.id);
    return { ok: true, ...shown, checkedAt: new Date().toISOString(), checks, top };
  } catch (e) {
    const code = reason(e);
    if (code === 'no_connection') console.error('site-report could not connect', e.code || e.message);
    return { ok: false, code, url: e.data?.url || (first ? first.origin + first.pathname : ''), status: e.data?.status };
  }
}
