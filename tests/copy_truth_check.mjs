// Fails if copy for features that do not run (or the Google guarantee) comes back on the pages we sell from.
// Audit: vault/reference/what_we_sell_vs_what_runs_2026-12-29.md. Run: node tests/copy_truth_check.mjs
import { readFileSync, readdirSync } from 'node:fs';
const BANNED = [
  // commit A: features that do not run
  /60[- ]second/i, /\b60s\b/, /os-big-num">60/, /&middot; (60s|2m)/, /60 segundos/i, /under 60 seconds/i, /within 60 seconds/i, /in 60 s\b/i, /\b60 s\b/,
  /\bSMS\b/, /text(s)? and email/i, /texto y (un )?correo/i, /text going out/i, /text back/i,
  /call[- ]tracking/i, /tracking numbers/i, /rastreo de llamadas/i, /seguimiento de llamadas/i,
  /live (marketing )?dashboard/i, /panel (de marketing )?en vivo/i, /real[- ]time/i, /tiempo real/i, /ad spend, all/i,
  /review requests?/i, /solicitudes de rese/i, /rating climbs/i, /reviews on autopilot/i, /ask happy customers/i,
  /\$300 to \$600/, /close 2x/i, /2x more/i, /2 to 3x/i, /lose 70%/i,
  /email marketing \+/i, /email campaigns/i, /marketing \+ campaign/i, /campañas de (email|correo)/i, /memberships? (\+|and)|\+ memberships|paid memberships/i, /membresías/i, /full reporting/i, /reportes completos/i, /funnels? (\+|and) (website|site) builder/i,
];
const rules = BANNED;
const ALLOW = { 'ads-intake.html': [/call[- ]tracking/i] }; // ads-client intake question, not a plan promise
const files = readdirSync('.').filter(f => f.endsWith('.html') && f !== 'onboard.html');
let bad = 0;
for (const f of files) {
  const lines = readFileSync(f, 'utf8').split('\n');
  lines.forEach((l, i) => {
    // blog posts and onboard.html are out of scope; css/comments are not customer copy
    const body = l.replace(/<!--.*?-->/g, '').replace(/\.guarantee[\w-]*\s*[{,]/g, '');
    for (const r of rules) { if ((ALLOW[f] || []).some(a => a.source === r.source)) continue; const m = body.match(r); if (m && !/class="guarantee|\/\*|\.guarantee|guarantee-/.test(m.input.slice(Math.max(0, m.index - 30), m.index))) { bad++; console.log(`${f}:${i + 1}  ${r}  ->  ${l.trim().slice(Math.max(0, m.index - 40), m.index + 70)}`); } }
  });
}
if (bad) { console.error(`copy_truth_check: FAIL (${bad} removed phrase(s) are back)`); process.exit(1); }
console.log(`copy_truth_check: PASS (${files.length} pages)`);
