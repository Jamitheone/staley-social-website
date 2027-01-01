// Local preview of the site with its api/ routes: node tests/preview.mjs  then open http://localhost:4173/audit.html
// Nothing reaches the live CRM: leads go to an in-memory list, readable at /__leads. Switch the CRM off with /__crm?down=1.
// Use an email ending in .invalid, any other address still sends the real notice email from the browser.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
const root = new URL('..', import.meta.url).pathname, leads = [];
let down = false;
const real = globalThis.fetch;
globalThis.fetch = async (u, o) => {
  if (!String(u).startsWith('https://track.thestaleysocial.com/')) return real(u, o);
  if (down) throw new Error('CRM is switched off in this preview');
  if (String(u).endsWith('/lead')) { leads.push(JSON.parse(o.body)); return new Response(''); }
  return new Response('{}', { status: 503 });
};
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webp': 'image/webp', '.jpg': 'image/jpeg' };
http.createServer(async (q, s) => {
  const u = new URL(q.url, 'http://x');
  const json = (o, c = 200) => { s.writeHead(c, { 'Content-Type': 'application/json' }); s.end(JSON.stringify(o)); };
  try {
    if (u.pathname === '/__leads') return json(leads);
    if (u.pathname === '/__crm') { down = u.searchParams.get('down') === '1'; return json({ down }); }
    if (/^\/api\/[a-z-]+$/.test(u.pathname)) {
      const h = (await import('..' + u.pathname + '.js')).default;
      let raw = ''; for await (const c of q) raw += c;
      const res = { setHeader: (k, v) => s.setHeader(k, v), status(c) { s.statusCode = c; return this; }, json(o) { s.setHeader('Content-Type', 'application/json'); s.end(JSON.stringify(o)); return this; }, end: () => s.end() };
      return await h({ method: q.method, headers: q.headers, query: Object.fromEntries(u.searchParams), body: raw ? JSON.parse(raw) : {} }, res);
    }
    const f = normalize(u.pathname.endsWith('/') ? u.pathname + 'index.html' : u.pathname);
    const b = await readFile(join(root, f)); // URL already removed any ../
    s.writeHead(200, { 'Content-Type': MIME[extname(f)] || 'application/octet-stream' }); s.end(b);
  } catch (e) { json({ error: String(e.message) }, 404); }
}).listen(+process.env.PORT || 4173, '127.0.0.1', () => console.log('http://localhost:' + (process.env.PORT || 4173) + '/audit.html'));
