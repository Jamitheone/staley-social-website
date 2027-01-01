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
  var sel = null, byDay = {}, tok = new URLSearchParams(location.search).get('t') || '', mine = null, tries = 0;
  function fmtDay(d) { return new Date(d).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', timeZone: tz }); }
  function fmtT(d) { return new Date(d).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', timeZone: tz }); }
  function msg(cls, html) { var m = el.querySelector('.ob-msg'); if (!m) { m = document.createElement('div'); el.appendChild(m); } m.className = 'ob-msg ' + cls; m.innerHTML = html; }
  function load() {
    el.innerHTML = '<p>Loading open times...</p>';
    fetch('/api/book' + (tok ? '?t=' + encodeURIComponent(tok) : '')).then(function (r) { if (r.status === 404 && tok) { el.innerHTML = '<p>This booking was not found or has already passed. <a href="/book">Book a new time</a>.</p>'; throw 'gone'; } if (!r.ok) throw 0; return r.json(); }).then(function (d) {
      mine = d.booking || null; tries = 0;
      byDay = {}; d.slots.forEach(function (s) { (byDay[fmtDay(s)] = byDay[fmtDay(s)] || []).push(s); });
      var days = Object.keys(byDay);
      if (!days.length) { el.innerHTML = '<p>No open times right now. ' + fb + '</p>'; return; }
      el.innerHTML = (mine ? '<p><strong>Your call: ' + mine.local + '.</strong> Pick a new time below to move it, or <button type="button" class="ob" id="ob-cancel">cancel the call</button></p>' : '') + '<p><small>Times shown in your timezone (' + tz + ').</small></p><div class="ob-days" role="group" aria-label="Pick a day"></div><div class="ob-times" role="group" aria-label="Pick a time"></div><div class="ob-form"></div>';
      var cb = document.getElementById('ob-cancel'); if (cb) cb.onclick = function () { if (confirm('Cancel this call?')) act({ action: 'cancel', token: tok }, 'Your call is cancelled.'); };
      var dEl = el.querySelector('.ob-days');
      days.forEach(function (k) { var b = document.createElement('button'); b.type = 'button'; b.className = 'ob'; b.textContent = k; b.setAttribute('aria-pressed', 'false'); b.onclick = function () { pickDay(k, b); }; dEl.appendChild(b); });
    }).catch(function (e) { if (e === 'gone') return;
      if (++tries < 3) { setTimeout(load, 4000); return; } // the link to our calendar drops for a few seconds at a time
      if (tok) { el.innerHTML = '<p>Online booking is temporarily unavailable. ' + fb + '</p>'; return; }
      sel = null; el.innerHTML = '<p>The calendar is not loading right now. Leave your details and we will set a time with you, or ' + fb.charAt(0).toLowerCase() + fb.slice(1) + '</p><div class="ob-form"></div>'; form(); });
  }
  function pickDay(k, btn) {
    sel = null; el.querySelector('.ob-form').innerHTML = '';
    [].forEach.call(el.querySelectorAll('.ob-days .ob'), function (b) { b.setAttribute('aria-pressed', b === btn); });
    var t = el.querySelector('.ob-times'); t.innerHTML = '';
    byDay[k].forEach(function (s) { var b = document.createElement('button'); b.type = 'button'; b.className = 'ob'; b.textContent = fmtT(s); b.setAttribute('aria-pressed', 'false');
      b.onclick = function () { sel = s; [].forEach.call(t.children, function (x) { x.setAttribute('aria-pressed', x === b); }); form(); }; t.appendChild(b); });
  }
  function pow() { // proof of work: grind a server challenge so bulk POSTs are expensive (cheap for one human, ~1s)
    return fetch('/api/book?challenge=1').then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (ch) {
      var enc = new TextEncoder(), x = 0, bits = ch.bits;
      function ok(h) { var b = new Uint8Array(h), n = 0; for (var i = 0; i < b.length && n < bits; i++) { if (b[i] === 0) n += 8; else { n += Math.clz32(b[i]) - 24; break; } } return n >= bits; }
      function step() { return crypto.subtle.digest('SHA-256', enc.encode(ch.c + ':' + x)).then(function (h) { if (ok(h)) return { c: ch.c, x: x }; x++; return step(); }); }
      return step();
    });
  }
  function act(body, done) {
    fetch('/api/book', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (j) { return [r.status, j]; }); })
      .then(function (x) {
        if (x[1].ok) { el.innerHTML = '<div class="ob-msg ob-ok"><strong>' + done + '</strong>' + (x[1].local && body.action === 'reschedule' ? ' Now ' + x[1].local + '. A confirmation is on its way.' : '') + '</div>'; return; }
        if (x[0] === 409) { msg('ob-err', 'Someone just took that time. Pick another.'); load(); } else msg('ob-err', (x[1].error || 'Something went wrong.') + ' ' + fb);
      }).catch(function () { msg('ob-err', 'Could not reach booking. ' + fb); });
  }
  function form() {
    var f = el.querySelector('.ob-form');
    if (mine) { f.innerHTML = '<button class="btn btn-primary" type="button">Move my call to ' + fmtDay(sel) + ' at ' + fmtT(sel) + '</button>'; f.firstChild.onclick = function () { this.disabled = true; act({ action: 'reschedule', token: tok, start: sel }, 'Your call is moved.'); }; return; }
    f.innerHTML = '<form><label>Name<input name="name" required autocomplete="name"></label><label>Email<input name="email" type="email" required autocomplete="email"></label>' +
      '<label>Phone (optional)<input name="phone" type="tel" autocomplete="tel"></label><label>Business or website (optional)<input name="business"></label>' +
      '<label>Anything we should know? (optional)<textarea name="notes" rows="2"></textarea></label><input class="hp" name="honey" tabindex="-1" autocomplete="off" aria-hidden="true">' +
      '<button class="btn btn-primary" type="submit">' + (sel ? 'Book ' + fmtDay(sel) + ' at ' + fmtT(sel) : 'Ask for a call') + '</button></form>';
    f.querySelector('form').onsubmit = function (e) {
      e.preventDefault(); var fd = new FormData(e.target), body = sel ? { start: sel } : { request: true }; fd.forEach(function (v, k) { body[k] = v; });
      var btn = e.target.querySelector('button[type=submit]'); btn.disabled = true; btn.textContent = sel ? 'Booking...' : 'Sending...';
      // no challenge = the calendar is unreachable: send anyway, the server saves it as a request
      (sel ? pow().catch(function () { return null; }) : Promise.resolve(null)).then(function (p) { body.pow = p; return fetch('/api/book', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); })
        .then(function (r) { return r.json().then(function (j) { return [r.status, j]; }); })
        .then(function (x) { // our server could not reach the Mac at all: the request goes to our inbox from here
          if (x[0] !== 503 || !window.tssLeadBackup || body.honey) return x;
          return window.tssLeadBackup('booking-request', { name: body.name, email: body.email, phone: body.phone, business: body.business, start: body.start || '', notes: body.notes }, 10000)
            .then(function (ok) { return ok ? [202, { queued: true }] : x; });
        })
        .then(function (x) {
          if (x[1].ok) { if (window.gtag) { gtag('event', 'booking_complete', { page: location.pathname }); gtag('event', 'booking_confirmed'); } el.innerHTML = '<div class="ob-msg ob-ok"><strong>You\'re booked.</strong> ' + x[1].local + '. A confirmation is on its way to your email.</div>'; return; }
          if (x[1].queued) { if (window.gtag) gtag('event', 'booking_request', { page: location.pathname }); el.innerHTML = '<div class="ob-msg ob-ok"><strong>We have your request' + (sel ? ' for ' + fmtDay(sel) + ' at ' + fmtT(sel) : '') + '.</strong> It is not confirmed yet. We will reach out to confirm the time.</div>'; return; }
          btn.disabled = false; btn.textContent = 'Try again';
          if (x[0] === 409) { msg('ob-err', 'Someone just took that time. Pick another.'); load(); } else msg('ob-err', (x[1].error || 'Something went wrong.') + ' ' + fb);
        }).catch(function () { btn.disabled = false; btn.textContent = 'Try again'; msg('ob-err', 'Could not reach booking. ' + fb); });
    };
  }
  load();
})();
