// Browser backup for a lead our server could not store (the tunnel to the Mac was down).
// Server handlers answer stored:false in that case; the page then calls tssLeadBackup(form, fields).
// FormSubmit only accepts browser requests, which is why this runs here and not in api/.
// Resolves true when FormSubmit took it, within `ms` so a page redirect (checkout -> Square) is never held up for long.
window.tssLeadBackup = function (form, fields, ms) {
  var send = fetch('https://formsubmit.co/ajax/thestaleysocial@gmail.com', {
    method: 'POST', keepalive: true,
    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
    body: JSON.stringify({
      _subject: '[LEAD BACKUP] ' + form + ': ' + (fields.email || ''),
      name: fields.firstName || fields.name || '',
      email: fields.email || '',
      message: 'Our own store was unreachable, this lead came from the browser backup.\n\n' + JSON.stringify(fields, null, 2)
    })
  }).then(function (r) { return r.json(); }).then(function (j) { return String(j.success) === 'true'; }).catch(function () { return false; });
  return Promise.race([send, new Promise(function (r) { setTimeout(function () { r(false); }, ms || 3000); })]);
};
