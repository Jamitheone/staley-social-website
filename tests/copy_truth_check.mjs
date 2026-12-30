// Fails if copy for features that do not run (or the Google guarantee) comes back on the pages we sell from.
// Audit: vault/reference/what_we_sell_vs_what_runs_2026-12-29.md. Run: node tests/copy_truth_check.mjs
import { readFileSync, readdirSync } from 'node:fs';
const BANNED = [
  // commit A: features that do not run
  /60[- ]second/i, /Dr\. Olga/, /Olga E\./, /Peyton B\./, /lifesaver/i, /24 leads/i, /Cold calling ain/i, /Just tell me what needs to be done/i, /That's incredible\. You/, /AI front desk/i, /crisis escalat/i, /escalated to 988|988 and 911/i, /patient pipeline/i, /review engine/i, /Health OS/, /do not touch patient records/i, /built and run by us/i, /current health clients/i, /provider portal/i, /in seconds, day or night/i, /answers inquiries in under a minute/i, /healthcare (and local[- ]service )?practices (round out|across the country)/i, /round out the roster/i, /AI-integrated[^.]{0,80}and healthcare practices/i, /automatic posting/i, /publicación automática/i, /Автоматическая публикация/, /run on autopilot/i, /team seats|seats for your team|accesos para tu equipo|cuentas de equipo/i, /advanced automations|automatizaciones avanzadas/i, /contracts and a community|contratos + comunidades|contratos y un espacio/i, /priority support|soporte prioritario/i, /\b60s\b/, /os-big-num">60/, /&middot; (60s|2m)/, /60 segundos/i, /under 60 seconds/i, /within 60 seconds/i, /in 60 s\b/i, /\b60 s\b/,
  /\bSMS\b/, /text(s)? and email/i, /texto y (un )?correo/i, /text going out/i, /text back/i,
  /call[- ]tracking/i, /tracking numbers/i, /rastreo de llamadas/i, /seguimiento de llamadas/i,
  /live (marketing )?dashboard/i, /panel (de marketing )?en vivo/i, /real[- ]time/i, /tiempo real/i, /ad spend, all/i,
  /review requests?/i, /solicitudes de rese/i, /rating climbs/i, /reviews on autopilot/i, /ask happy customers/i,
  /\$300 to \$600/, /close 2x/i, /2x more/i, /2 to 3x/i, /lose 70%/i,
  /email marketing \+/i, /email campaigns/i, /marketing \+ campaign/i, /campañas de (email|correo)/i, /memberships? (\+|and)|\+ memberships|paid memberships/i, /membresías/i, /full reporting/i, /reportes completos/i, /funnels? (\+|and) (website|site) builder/i,
  // commit B: Google guarantee (appended below by the guarantee commit)
];
const GUARANTEE = [
  /30% (more|más)/i, /month 2 (is )?(completely |totally )?free/i, /mes 2 es (totalmente )?gratis/i, /month 2 is FREE/i,
  /in the contract/i, /en el contrato/i, /Search Console/i, /engagement letter/i, /carta de contrataci/i,
  /puts results in writing/i, /work for free/i, /guaranteed/i, /we guarantee/i, /guarantees? (results|30)/i, /written (results )?guarantee/i, /results guarantee/i, /the (staley )?guarantee/i,
  /garantizad[oa]s?/i, /garantizamos/i, /garantía (staley|por escrito|de resultados|de rendimiento|del 30)/i, /resultados o el mes/i,
];
const WITH_B = process.env.COPY_CHECK_GUARANTEE !== '0';
const rules = WITH_B ? BANNED.concat(GUARANTEE) : BANNED;
const ALLOW = { 'blog/why-speed-to-lead-matters-more-than-ad-spend.html': [/real[- ]time/i], 'ads-intake.html': [/call[- ]tracking/i], 'kc-comets-report.html': [/Search Console/i] }; // not plan or guarantee promises (client intake question; Comets report names a real tool) // ads-client intake question, not a plan promise
const files = readdirSync('.').filter(f => f.endsWith('.html') && f !== 'onboard.html')
  .concat(readdirSync('blog').filter(f => f.endsWith('.html')).map(f => 'blog/' + f)); // blog too: template + posts must not carry the old promise
let bad = 0;
for (const f of files) {
  const lines = readFileSync(f, 'utf8').split('\n');
  lines.forEach((l, i) => {
    // blog posts and onboard.html are out of scope; css/comments are not customer copy
    const body = l.replace(/<!--.*?-->/g, '').replace(/class="[^"]*"/g, '');
    for (const r of rules) { if ((ALLOW[f] || []).some(a => a.source === r.source)) continue; const m = body.match(r); if (m) { bad++; console.log(`${f}:${i + 1}  ${r}  ->  ${l.trim().slice(Math.max(0, m.index - 40), m.index + 70)}`); } }
  });
}
if (bad) { console.error(`copy_truth_check: FAIL (${bad} removed phrase(s) are back)`); process.exit(1); }
console.log(`copy_truth_check: PASS (${files.length} pages${WITH_B ? ', incl. guarantee' : ''})`);
