// Focal for the web: pure timer logic, no DOM, no network. Runs in the page and in `node test.js`.
// Everything is computed from timestamps, so a throttled or sleeping tab cannot drift.
(function (root) {
  const DEFAULTS = { workMin: 50, breakMin: 5, stageMin: 2, grantMin: 15, maxGrants: 2, reasonMin: 15, cooldownSec: 20, autoNext: false };
  const dayKey = (ms) => { const d = new Date(ms); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const fresh = (now) => ({ day: dayKey(now), phase: 'idle', start: 0, overFrom: 0, breakStart: 0, grantUntil: 0, cardSince: 0, grants: 0, breaks: 0, focusSec: 0, told: '', log: [] });
  const clampCfg = (c) => { const o = Object.assign({}, DEFAULTS, c || {}); const n = (v, lo, hi, d) => (Number.isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : d);
    o.workMin = n(o.workMin, 1, 240, 50); o.breakMin = n(o.breakMin, 1, 60, 5); o.stageMin = n(o.stageMin, 0.5, 10, 2); o.maxGrants = Math.round(n(o.maxGrants, 0, 10, 2)); o.autoNext = !!o.autoNext; return o; };

  function view(s, cfg, now) {
    const v = { phase: s.phase, left: 0, over: 0, level: 0, stage: 0, breakLeft: 0, granted: false, grantLeft: 0, reason: '', focusMin: Math.floor(s.focusSec / 60), breaks: s.breaks, grantsLeft: Math.max(0, cfg.maxGrants - s.grants) };
    if (s.phase === 'work') {
      const worked = (now - s.start) / 1000, block = cfg.workMin * 60;
      v.left = Math.max(0, block - worked);
      v.granted = now < s.grantUntil; v.grantLeft = Math.max(0, (s.grantUntil - now) / 1000);
      if (worked >= block && !v.granted) {
        v.over = Math.max(0, (now - Math.max(s.overFrom, s.start + block * 1000)) / 1000);
        v.level = Math.min(5, v.over / (cfg.stageMin * 60)); v.stage = v.level <= 0 ? 1 : Math.min(5, Math.ceil(v.level));
        const past = Math.floor((worked - block) / 60);
        v.reason = (past >= 1 ? 'You worked ' + past + ' min past your ' + cfg.workMin + ' min block. ' : 'Your ' + cfg.workMin + ' min block is up. ') + 'Step away for ' + cfg.breakMin + ' min.';
        v.phase = 'over';
      }
    } else if (s.phase === 'break') { v.breakLeft = Math.max(0, cfg.breakMin * 60 - (now - s.breakStart) / 1000); }
    return v;
  }
  /// Advance state. Returns events the page turns into notifications: 'blockDone', 'breakDone'.
  function tick(s, cfg, now) {
    const ev = [];
    if (dayKey(now) !== s.day) { s.day = dayKey(now); s.grants = 0; s.breaks = 0; s.focusSec = 0; }
    const v = view(s, cfg, now);
    if (v.phase === 'over') { if (!s.cardSince) s.cardSince = now; if (s.told !== 'block' + s.start) { s.told = 'block' + s.start; ev.push('blockDone'); } }
    else if (s.phase === 'work') s.cardSince = 0;
    if (s.phase === 'break' && v.breakLeft <= 0) { s.phase = 'idle'; s.breaks += 1; ev.push('breakDone'); if (cfg.autoNext) start(s, now); }
    return ev;
  }
  function start(s, now) { s.phase = 'work'; s.start = now; s.overFrom = 0; s.grantUntil = 0; s.cardSince = 0; }
  function stop(s, now) { if (s.phase === 'work') s.focusSec += Math.max(0, (now - s.start) / 1000); s.phase = 'idle'; }
  /// Begin the break. `since` lets time already spent away (tab hidden) count toward it.
  function takeBreak(s, now, since) { if (s.phase === 'work') s.focusSec += Math.max(0, ((since || now) - s.start) / 1000); s.phase = 'break'; s.breakStart = since || now; s.grantUntil = 0; }
  /// Override: typed reason, cooldown after the card shows, daily cap. Returns '' on success or the refusal text.
  function grant(s, cfg, reason, now) {
    const v = view(s, cfg, now), r = String(reason || '').trim();
    if (v.phase !== 'over') return 'Nothing to override right now.';
    if (s.grants >= cfg.maxGrants) return 'Daily override limit reached (' + cfg.maxGrants + ').';
    if (r.length < cfg.reasonMin) return 'Give a real reason, at least ' + cfg.reasonMin + ' characters.';
    const waited = (now - s.cardSince) / 1000;
    if (s.cardSince && waited < cfg.cooldownSec) return 'Wait ' + Math.ceil(cfg.cooldownSec - waited) + ' more seconds.';
    s.grants += 1; s.grantUntil = now + cfg.grantMin * 60000; s.overFrom = s.grantUntil; s.cardSince = 0; s.told = '';
    s.log.push({ t: new Date(now).toISOString(), min: cfg.grantMin, reason: r }); if (s.log.length > 200) s.log.shift();
    return '';
  }
  const clock = (sec) => { sec = Math.max(0, Math.ceil(sec)); return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0'); };
  const api = { DEFAULTS, fresh, clampCfg, view, tick, start, stop, takeBreak, grant, clock, dayKey };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Focal = api;
})(typeof self !== 'undefined' ? self : this);
