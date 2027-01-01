// Lets js/report-widget.js run on another site of ours. Same-origin pages never need this.
// Allow a site by adding its origin to REPORT_ORIGINS in Vercel, comma separated (https://example.com,https://www.example.com).
// Returns true when the request was a preflight and is already answered.
export function cors(req, res) {
  const origin = req.headers && req.headers.origin;
  const allowed = (process.env.REPORT_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (origin && allowed.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Vary', 'Origin');
  }
  if (req.method !== 'OPTIONS') return false;
  res.status(204).end();
  return true;
}
