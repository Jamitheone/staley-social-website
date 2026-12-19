// Owned booking widget: mounts into <div id="own-booking">. Slots + booking via /api/book (our own stack).
(function () {
  var el = document.getElementById('own-booking'); if (!el) return;
  var tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  var fb = 'Text <a href="sms:+18166528233">(816) 652-8233</a> or email <a href="mailto:jameson@thestaleysocial.com">jameson@thestaleysocial.com</a> and we will set a time.';
  var css = '#own-booking{color:var(--text-1,#fff)}#own-booking .ob-days,#own-booking .ob-times{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0 20px}' +
    '#own-booking button.ob{background:var(--bg-3,#1a1a24);color:inherit;border:1px solid var(--border,#333);border-radius:8px;padding:10px 14px;cursor:pointer;font:inherit}' +
    '#own-booking button.ob[aria-pressed=true]{border-color:var(--blue,#4f8cff);background:rgba(79,140,255,.15)}#own-booking button.ob:focus-visible{outline:2px solid var(--blue,#4f8cff);outline-offset:2px}' +
    '#own-booking input,#own-booking textarea{width:100%;box-sizing:border-box;background:var(--bg-3,#1a1a24);color:inherit;border:1px solid var(--border,#333);border-radius:8px;padding:12px;margin:6px 0 14px;font:inherit}' +
    '#own-booking .ob-msg{padding:14px;border-radius:8px;margin-top:12px}#own-booking .ob-err{background:rgba(255,80,80,.12)}#own-booking .ob-ok{background:rgba(80,200,120,.14)}#own-booking .hp{position:absolute;left:-9999px}';
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
  var sel = null, byDay = {};
  function fmtDay(d) { return new Date(d).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', timeZone: tz }); }
  function fmtT(d) { return new Date(d).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', timeZone: tz }); }
  function msg(cls, html) { var m = el.querySelector('.ob-msg'); if (!m) { m = document.createElement('div'); el.appendChild(m); } m.className = 'ob-msg ' + cls; m.innerHTML = html; }
  function load() {
    el.innerHTML = '<p>Loading open times...</p>';
    fetch('/api/book').then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (d) {
      byDay = {}; d.slots.forEach(function (s) { (byDay[fmtDay(s)] = byDay[fmtDay(s)] || []).push(s); });
      var days = Object.keys(byDay);
      if (!days.length) { el.innerHTML = '<p>No open times right now. ' + fb + '</p>'; return; }
      el.innerHTML = '<p><small>Times shown in your timezone (' + tz + ').</small></p><div class="ob-days" role="group" aria-label="Pick a day"></div><div class="ob-times" role="group" aria-label="Pick a time"></div><div class="ob-form"></div>';
      var dEl = el.querySelector('.ob-days');
      days.forEach(function (k) { var b = document.createElement('button'); b.type = 'button'; b.className = 'ob'; b.textContent = k; b.setAttribute('aria-pressed', 'false'); b.onclick = function () { pickDay(k, b); }; dEl.appendChild(b); });
    }).catch(function () { el.innerHTML = '<p>Online booking is temporarily unavailable. ' + fb + '</p>'; });
  }
  function pickDay(k, btn) {
    sel = null; el.querySelector('.ob-form').innerHTML = '';
    [].forEach.call(el.querySelectorAll('.ob-days .ob'), function (b) { b.setAttribute('aria-pressed', b === btn); });
    var t = el.querySelector('.ob-times'); t.innerHTML = '';
    byDay[k].forEach(function (s) { var b = document.createElement('button'); b.type = 'button'; b.className = 'ob'; b.textContent = fmtT(s); b.setAttribute('aria-pressed', 'false');
      b.onclick = function () { sel = s; [].forEach.call(t.children, function (x) { x.setAttribute('aria-pressed', x === b); }); form(); }; t.appendChild(b); });
  }
  function form() {
    var f = el.querySelector('.ob-form');
    f.innerHTML = '<form><label>Name<input name="name" required autocomplete="name"></label><label>Email<input name="email" type="email" required autocomplete="email"></label>' +
      '<label>Phone (optional)<input name="phone" type="tel" autocomplete="tel"></label><label>Business or website (optional)<input name="business"></label>' +
      '<label>Anything we should know? (optional)<textarea name="notes" rows="2"></textarea></label><input class="hp" name="honey" tabindex="-1" autocomplete="off" aria-hidden="true">' +
      '<button class="btn btn-primary" type="submit">Book ' + fmtDay(sel) + ' at ' + fmtT(sel) + '</button></form>';
    f.querySelector('form').onsubmit = function (e) {
      e.preventDefault(); var fd = new FormData(e.target), body = { start: sel }; fd.forEach(function (v, k) { body[k] = v; });
      var btn = e.target.querySelector('button[type=submit]'); btn.disabled = true; btn.textContent = 'Booking...';
      fetch('/api/book', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
        .then(function (r) { return r.json().then(function (j) { return [r.status, j]; }); })
        .then(function (x) {
          if (x[1].ok) { if (window.gtag) gtag('event', 'booking_confirmed'); el.innerHTML = '<div class="ob-msg ob-ok"><strong>You\'re booked.</strong> ' + x[1].local + '. A confirmation is on its way to your email.</div>'; return; }
          btn.disabled = false; btn.textContent = 'Try again';
          if (x[0] === 409) { msg('ob-err', 'Someone just took that time. Pick another.'); load(); } else msg('ob-err', (x[1].error || 'Something went wrong.') + ' ' + fb);
        }).catch(function () { btn.disabled = false; btn.textContent = 'Try again'; msg('ob-err', 'Could not reach booking. ' + fb); });
    };
  }
  load();
})();
