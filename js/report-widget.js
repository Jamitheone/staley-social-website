// Our own "check my website" widget (replaces GoHighLevel's prospecting widget). One tag puts it on a page:
//   <script defer src="https://thestaleysocial.com/js/report-widget.js"></script>
// It mounts into <div id="own-report"> when the page has one (anything inside is the no-script fallback form),
// otherwise right after the script tag. On a site other than ours, first add that origin to REPORT_ORIGINS in Vercel.
// The lead is sent before the check and on its own request, so neither one can block or lose the other.
(function () {
  var me = document.currentScript, base = new URL(me.src).origin;
  var el = document.getElementById('own-report');
  if (!el) { el = document.createElement('div'); el.id = 'own-report'; me.parentNode.insertBefore(el, me.nextSibling); }
  if (el.dataset.ready) return; el.dataset.ready = '1';
  var plain = document.createDocumentFragment(); // the page's own form, kept with its listeners in case we need it back
  while (el.firstChild) plain.appendChild(el.firstChild);

  var T = {
    en: {
      business: 'Business name', website: 'Website', siteHint: 'No website yet? Type none.', first: 'First name', email: 'Email address', phone: 'Phone (optional)',
      go: 'Check my website', busy: 'Checking your website...', busyNote: 'This takes up to ten seconds.',
      heading: 'What we found on {site}', headingFail: 'We could not check {site}', headingNone: 'We have your request',
      count: '{ok} looked good, {fix} to fix, {unknown} we could not tell.',
      top: 'Fix these first', more: 'Also worth fixing', good: 'Looks good', unsure: 'We could not tell', clean: 'We found nothing to fix in this check. That is rare.',
      book: 'Book a free 15-minute call', bookNote: 'We will walk through this with you and answer questions.',
      again: 'Check another website', retry: 'Change the address or try again',
      scope: 'We read one page, once, from our server at {time}. This is a quick check of what is in the page, not a full audit, a search ranking or a page speed score.',
      saved: 'We have your request. A person will look at it too.',
      unsaved: 'Your details did not save on our side. Text (816) 652-8233 or email jameson@thestaleysocial.com and we will pick it up.',
      fail: {
        bad_url: 'That does not look like a web address. If you have no website yet, that is fine. Our call can start there.',
        blocked: 'That address is not a public website, so our checker will not open it.',
        profile: 'That is a profile or listing page, not your own website. Our quick check only reads websites.',
        dns: 'No website answers at that address. Check the spelling. If it is right, your domain may need attention.',
        timeout: 'The site did not answer in time. It may be slow or down right now, or it may be blocking our checker.',
        no_connection: 'The site did not accept our connection. It may be down right now, or it may be blocking our checker.',
        redirects: 'The address kept sending us to another address and never reached a page.',
        refused: 'The site turned our checker away (code {status}). That is usually bot protection, and your visitors may not see any problem.',
        http_error: 'The site answered with an error (code {status}) instead of a page. Open it yourself to see if visitors get the same.',
        empty: 'The page came back with almost nothing in it. It may be a parked domain or a page built only by scripts, which we can not read.',
        not_html: 'That address did not return a normal web page, so there was nothing to check.',
        busy: 'Too many checks came from your connection. Try again in ten minutes.',
        error: 'Our checker had a problem. That says nothing about your website.'
      },
      c: {
        'blind': ['{name}', 'The page is built by scripts or is very long, so its code does not show this either way.'],
        'reach.yes': ['Your website opens', ''],
        'reach.www_only': ['Your address only works with www', '{host} did not open until we added www. Point the plain address at your site so nobody hits a dead end.'],
        'https.yes': ['Secure connection', ''],
        'https.no': ['Your site did not open securely', 'The https address did not work for us, so browsers can label the page Not secure. Ask your host to turn on a certificate. Most include one free.'],
        'https.bad_cert': ['Your security certificate has a problem', 'It is expired or does not match your address. Browsers warn visitors before they get in. Renew it with your host.'],
        'https.cert_unsure': ['Security certificate', 'Part of the certificate chain was missing when we connected. Many browsers fill that in, some devices do not. Ask your host to check it.'],
        'index.open': ['Search engines are allowed in', ''],
        'index.noindex': ['Your page tells Google to stay away', 'It carries a noindex setting, which keeps it out of search results. If that was not on purpose, turn it off.'],
        'mobile.yes': ['Set up for phones', ''],
        'mobile.none': ['Not set up for phones', 'The page has no mobile viewport setting, so phones can show it shrunk down and hard to read. It is a small change for whoever manages your site.'],
        'mobile.fixed_width': ['Locked to a fixed width', 'The page asks phones to use a fixed width instead of their own screen size. Set it to the device width.'],
        'title.yes': ['Page title', '"{title}"'],
        'title.none': ['No page title', 'The title is the headline Google can show for you. Add one with what you do and where.'],
        'title.generic': ['Your page title says almost nothing', 'It reads "{title}". Replace it with what you do and where, since it is the headline Google can show.'],
        'description.yes': ['Search description', '"{description}"'],
        'description.none': ['No search description', 'Google may pick its own text from your page. Write one or two sentences that give people a reason to click.'],
        'phone.tap': ['Tap to call', ''],
        'phone.text_only': ['Your phone number is not a call link', 'We saw a number on the page, but no link that dials it. Make it a tap to call link.'],
        'phone.none': ['We did not see a phone number', 'None showed in the page code. If calls matter to you, put a tap to call number at the top.'],
        'action.yes': ['A clear next step', 'We saw "{label}".'],
        'action.tool': ['A booking or ordering tool', ''],
        'action.none': ['No clear next step', 'We did not see a button to book, order or ask for a quote in the page code. Give visitors one obvious thing to do.'],
        'form.yes': ['A way to send a message', ''],
        'form.contact_page': ['A link to your contact page', ''],
        'form.none': ['We did not see a contact form', 'There was no form or contact page link in the page code. A short form catches people who will not call.'],
        'schema.yes': ['Local business details for search engines', ''],
        'schema.other': ['Business details are only partly labeled', 'We saw some labels for search engines, but none we recognize as a local business. If you serve an area, add your address, hours and phone as local business data.'],
        'schema.none': ['Business details are not labeled for search engines', 'We saw no structured data. If you serve a local area, add your name, address, hours and phone as local business data.'],
        'schema.unreadable': ['Business details for search engines', 'The page has structured data, but part of it would not read. Ask whoever manages your site to test it.'],
        'tracking.found': ['Visitor tracking', 'We saw {tags}. We did not test whether it records correctly.'],
        'tracking.found_gtm': ['Visitor tracking', 'We saw {tags}, counting what is inside your Google Tag Manager. We did not test whether it records correctly.'],
        'tracking.none': ['We did not see visitor tracking', 'No common analytics or ad tags showed in the page code. They can load in ways we cannot see, so check your accounts first. If there are none, start with Google Analytics.'],
        'tracking.old_analytics': ['Your Google Analytics looks like the old version', 'We saw a Universal Analytics tag, which Google stopped collecting with in 2023, and did not see the current version. Check that your reports still show new visits.'],
        'tracking.gtm_unread': ['Visitor tracking', 'You have Google Tag Manager, but we could not read what is inside it.'],
        'tracking.gtm_empty': ['Visitor tracking', 'You have Google Tag Manager, but we did not recognize any analytics or ad tags inside it. Check your accounts to be sure.'],
        'speed.fine': ['Quick first response', 'Your server answered in {seconds} seconds.'],
        'speed.slow': ['Slow first response', 'Your server took {seconds} seconds to start answering us. It was one try, so check it again. If it stays slow, talk to your host.']
      },
      n: { mobile: 'Phone setup', title: 'Page title', description: 'Search description', phone: 'Phone number', action: 'Next step button', form: 'Contact form', schema: 'Business details for search engines', tracking: 'Visitor tracking' }
    },
    es: {
      business: 'Nombre del negocio', website: 'Sitio web', siteHint: '¿Aún no tienes sitio web? Escribe ninguno.', first: 'Nombre', email: 'Correo electrónico', phone: 'Teléfono (opcional)',
      go: 'Revisar mi sitio web', busy: 'Revisando tu sitio web...', busyNote: 'Tarda hasta diez segundos.',
      heading: 'Lo que encontramos en {site}', headingFail: 'No pudimos revisar {site}', headingNone: 'Tenemos tu solicitud',
      count: '{ok} se ven bien, {fix} por arreglar, {unknown} que no pudimos determinar.',
      top: 'Arregla esto primero', more: 'También conviene arreglar', good: 'Se ve bien', unsure: 'No pudimos determinarlo', clean: 'No encontramos nada que arreglar en esta revisión. Eso es poco común.',
      book: 'Agenda una llamada gratis de 15 minutos', bookNote: 'Repasamos esto contigo y respondemos tus preguntas.',
      again: 'Revisar otro sitio web', retry: 'Cambiar la dirección o intentar de nuevo',
      scope: 'Leímos una página, una vez, desde nuestro servidor a las {time}. Es una revisión rápida de lo que hay en la página, no una auditoría completa, una posición en buscadores ni un puntaje de velocidad.',
      saved: 'Tenemos tu solicitud. Una persona también la revisará.',
      unsaved: 'Tus datos no se guardaron de nuestro lado. Envía un mensaje al (816) 652-8233 o escribe a jameson@thestaleysocial.com y lo atendemos.',
      fail: {
        bad_url: 'Eso no parece una dirección web. Si aún no tienes sitio web, no hay problema. La llamada puede empezar por ahí.',
        blocked: 'Esa dirección no es un sitio web público, así que nuestro revisor no la abre.',
        profile: 'Esa es una página de perfil o una ficha, no tu propio sitio web. Nuestra revisión rápida solo lee sitios web.',
        dns: 'Ningún sitio web responde en esa dirección. Revisa cómo está escrita. Si está bien, puede que tu dominio necesite atención.',
        timeout: 'El sitio no respondió a tiempo. Puede estar lento o caído en este momento, o puede estar bloqueando nuestro revisor.',
        no_connection: 'El sitio no aceptó nuestra conexión. Puede estar caído en este momento, o puede estar bloqueando nuestro revisor.',
        redirects: 'La dirección nos envió de una a otra y nunca llegó a una página.',
        refused: 'El sitio rechazó nuestro revisor (código {status}). Suele ser protección contra bots, y puede que tus visitantes no vean ningún problema.',
        http_error: 'El sitio respondió con un error (código {status}) en lugar de una página. Ábrelo tú para ver si a tus visitantes les pasa lo mismo.',
        empty: 'La página llegó casi vacía. Puede ser un dominio estacionado o una página hecha solo con scripts, que no podemos leer.',
        not_html: 'Esa dirección no devolvió una página web normal, así que no había nada que revisar.',
        busy: 'Llegaron demasiadas revisiones desde tu conexión. Intenta de nuevo en diez minutos.',
        error: 'Nuestro revisor tuvo un problema. Eso no dice nada sobre tu sitio web.'
      },
      c: {
        'blind': ['{name}', 'La página se arma con scripts o es muy larga, así que su código no lo muestra ni en un sentido ni en otro.'],
        'reach.yes': ['Tu sitio web abre', ''],
        'reach.www_only': ['Tu dirección solo funciona con www', '{host} no abrió hasta que agregamos www. Dirige la dirección sin www a tu sitio para que nadie se quede sin entrar.'],
        'https.yes': ['Conexión segura', ''],
        'https.no': ['Tu sitio no abrió de forma segura', 'La dirección https no nos funcionó, así que los navegadores pueden marcar la página como No segura. Pide a tu hosting que active un certificado. La mayoría incluye uno gratis.'],
        'https.bad_cert': ['Tu certificado de seguridad tiene un problema', 'Está vencido o no coincide con tu dirección. Los navegadores advierten a los visitantes antes de entrar. Renuévalo con tu hosting.'],
        'https.cert_unsure': ['Certificado de seguridad', 'Faltaba una parte de la cadena del certificado cuando nos conectamos. Muchos navegadores la completan, algunos dispositivos no. Pide a tu hosting que lo revise.'],
        'index.open': ['Los buscadores pueden entrar', ''],
        'index.noindex': ['Tu página le dice a Google que no entre', 'Tiene un ajuste noindex, que la deja fuera de los resultados de búsqueda. Si no fue a propósito, desactívalo.'],
        'mobile.yes': ['Preparado para celulares', ''],
        'mobile.none': ['No está preparado para celulares', 'La página no tiene el ajuste viewport para móviles, así que los celulares pueden mostrarla reducida y difícil de leer. Es un cambio pequeño para quien administra tu sitio.'],
        'mobile.fixed_width': ['Fijado a un ancho único', 'La página pide a los celulares un ancho fijo en lugar del tamaño de su pantalla. Ajústalo al ancho del dispositivo.'],
        'title.yes': ['Título de la página', '"{title}"'],
        'title.none': ['Sin título de página', 'El título es el encabezado que Google puede mostrar. Agrega uno con lo que haces y dónde.'],
        'title.generic': ['El título de tu página casi no dice nada', 'Dice "{title}". Cámbialo por lo que haces y dónde, porque es el encabezado que Google puede mostrar.'],
        'description.yes': ['Descripción para buscadores', '"{description}"'],
        'description.none': ['Sin descripción para buscadores', 'Google puede elegir su propio texto de tu página. Escribe una o dos frases que den una razón para hacer clic.'],
        'phone.tap': ['Tocar para llamar', ''],
        'phone.text_only': ['Tu número de teléfono no es un enlace para llamar', 'Vimos un número en la página, pero ningún enlace que lo marque. Conviértelo en un enlace para llamar con un toque.'],
        'phone.none': ['No vimos un número de teléfono', 'No apareció ninguno en el código de la página. Si te importan las llamadas, pon arriba un número para llamar con un toque.'],
        'action.yes': ['Un siguiente paso claro', 'Vimos "{label}".'],
        'action.tool': ['Una herramienta de reservas o pedidos', ''],
        'action.none': ['Sin un siguiente paso claro', 'No vimos en el código de la página un botón para reservar, pedir o solicitar un presupuesto. Dales a tus visitantes una sola cosa evidente que hacer.'],
        'form.yes': ['Una forma de enviar un mensaje', ''],
        'form.contact_page': ['Un enlace a tu página de contacto', ''],
        'form.none': ['No vimos un formulario de contacto', 'No había formulario ni enlace a una página de contacto en el código. Un formulario corto capta a quienes no quieren llamar.'],
        'schema.yes': ['Datos de negocio local para buscadores', ''],
        'schema.other': ['Los datos de tu negocio están etiquetados solo en parte', 'Vimos algunas etiquetas para buscadores, pero ninguna que reconozcamos como negocio local. Si atiendes una zona, agrega dirección, horario y teléfono como datos de negocio local.'],
        'schema.none': ['Los datos de tu negocio no están etiquetados para buscadores', 'No vimos datos estructurados. Si atiendes una zona, agrega nombre, dirección, horario y teléfono como datos de negocio local.'],
        'schema.unreadable': ['Datos del negocio para buscadores', 'La página tiene datos estructurados, pero una parte no se pudo leer. Pide a quien administra tu sitio que los pruebe.'],
        'tracking.found': ['Medición de visitas', 'Vimos {tags}. No probamos si registra correctamente.'],
        'tracking.found_gtm': ['Medición de visitas', 'Vimos {tags}, contando lo que hay dentro de tu Google Tag Manager. No probamos si registra correctamente.'],
        'tracking.none': ['No vimos medición de visitas', 'No aparecieron etiquetas comunes de analítica ni de anuncios en el código de la página. Pueden cargarse de formas que no vemos, así que revisa primero tus cuentas. Si no hay ninguna, empieza con Google Analytics.'],
        'tracking.old_analytics': ['Tu Google Analytics parece ser la versión antigua', 'Vimos una etiqueta de Universal Analytics, con la que Google dejó de recopilar datos en 2023, y no vimos la versión actual. Revisa que tus informes sigan mostrando visitas nuevas.'],
        'tracking.gtm_unread': ['Medición de visitas', 'Tienes Google Tag Manager, pero no pudimos leer lo que hay dentro.'],
        'tracking.gtm_empty': ['Medición de visitas', 'Tienes Google Tag Manager, pero no reconocimos etiquetas de analítica ni de anuncios dentro. Revisa tus cuentas para confirmarlo.'],
        'speed.fine': ['Primera respuesta rápida', 'Tu servidor respondió en {seconds} segundos.'],
        'speed.slow': ['Primera respuesta lenta', 'Tu servidor tardó {seconds} segundos en empezar a respondernos. Fue un solo intento, así que vuelve a probar. Si sigue lento, habla con tu hosting.']
      },
      n: { mobile: 'Ajuste para celulares', title: 'Título de la página', description: 'Descripción para buscadores', phone: 'Número de teléfono', action: 'Botón de siguiente paso', form: 'Formulario de contacto', schema: 'Datos del negocio para buscadores', tracking: 'Medición de visitas' }
    }
  }; /* end T */

  var css = '#own-report{scroll-margin-top:calc(var(--nav-h,0px) + 70px);color:var(--text,#ebebf2);font-size:.95rem;line-height:1.6;text-align:left}#own-report *{box-sizing:border-box}' +
    '#own-report label{display:block;font-size:.88rem;font-weight:600;color:var(--text-2,#acacc6);margin:0 0 18px}#own-report label small{display:block;font-weight:400;margin-top:6px}' +
    '#own-report input{display:block;width:100%;margin-top:7px;padding:13px 15px;font:inherit;font-size:16px;font-weight:400;color:var(--text,#ebebf2);background:var(--bg-3,#14141f);border:1px solid rgba(255,255,255,.16);border-radius:var(--radius-sm,10px)}' +
    '#own-report .rw-row{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));column-gap:16px}#own-report .rw-hp{position:absolute;left:-9999px}' +
    '#own-report .rw-go{display:block;width:100%;padding:15px 20px;font:inherit;font-size:1rem;font-weight:600;line-height:1.35;text-align:center;text-decoration:none;color:#fff;background:var(--blue,#2d63d8);border:0;border-radius:100px;cursor:pointer}' +
    '#own-report .rw-go:hover{background:#2456c4}#own-report .rw-go[disabled]{opacity:.75;cursor:progress}' +
    '#own-report .rw-link{padding:10px 0;font:inherit;color:var(--text-2,#acacc6);background:none;border:0;text-decoration:underline;text-underline-offset:3px;cursor:pointer}' +
    '#own-report input:focus-visible,#own-report button:focus-visible,#own-report a:focus-visible{outline:2px solid #7ea2ff;outline-offset:3px}' +
    '#own-report .rw-h{font-size:1.3rem;line-height:1.25;font-weight:700;margin:0 0 8px;overflow-wrap:anywhere;outline:0}#own-report h4{font-size:1rem;font-weight:700;margin:28px 0 4px;color:inherit}' +
    '#own-report p{margin:0 0 12px}#own-report .rw-dim{color:var(--text-2,#acacc6)}#own-report .rw-small{font-size:.84rem;color:var(--text-2,#acacc6);margin-top:16px}' +
    '#own-report ol,#own-report ul{list-style:none;margin:0;padding:0}#own-report li{padding:12px 0;border-bottom:1px solid var(--border,rgba(255,255,255,.1));overflow-wrap:anywhere}#own-report li:last-child{border-bottom:0}' +
    '#own-report li strong{display:block;font-weight:600}#own-report li span{display:block;color:var(--text-2,#acacc6);font-size:.9rem}' +
    '#own-report ol{counter-reset:rw}#own-report ol li{position:relative;padding-left:34px;counter-increment:rw}#own-report ol li::before{content:counter(rw);position:absolute;left:0;top:10px;font-size:1.15rem;font-weight:700;color:#7ea2ff}' +
    '#own-report .rw-good li{padding:7px 0}#own-report .rw-cta{margin:26px 0 8px}#own-report .rw-warn{padding:12px 14px;border:1px solid #7ea2ff;border-radius:var(--radius-sm,10px)}';
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  var view = 'form', vals = {}, rep = null, saved = null, savedKey = '', when = null;
  function lang() { return /^es/i.test(document.documentElement.lang) ? 'es' : 'en'; }
  function say(s, d) { return s.replace(/\{(\w+)\}/g, function (m, k) { var v = d && d[k]; return v == null ? '' : Array.isArray(v) ? v.join(', ') : String(v); }); }
  // Everything from a visitor's or a stranger's site is set with textContent. Nothing here builds HTML from data.
  function h(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) { if (attrs[k] === true) n.setAttribute(k, ''); else if (attrs[k] !== false && attrs[k] != null) n.setAttribute(k, attrs[k]); });
    [].concat(kids == null ? [] : kids).forEach(function (c) { if (c) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return n;
  }
  function track(name) { if (window.gtag) window.gtag('event', name, { location: location.pathname }); }

  function form(t, busy) {
    function field(k, label, a) { a.name = k; a.value = vals[k] || ''; a.readonly = busy; return h('label', {}, [label, h('input', a), k === 'website' ? h('small', {}, t.siteHint) : null]); }
    var f = h('form', {}, [
      h('div', { class: 'rw-row' }, [
        field('business', t.business, { required: true, maxlength: 160, autocomplete: 'organization' }),
        field('website', t.website, { required: true, maxlength: 300, inputmode: 'url', autocapitalize: 'none', spellcheck: 'false', autocomplete: 'url' })]),
      h('div', { class: 'rw-row' }, [
        field('firstName', t.first, { required: true, maxlength: 80, autocomplete: 'given-name' }),
        field('email', t.email, { type: 'email', required: true, maxlength: 200, autocomplete: 'email' })]),
      field('phone', t.phone, { type: 'tel', maxlength: 40, autocomplete: 'tel' }),
      h('input', { class: 'rw-hp', name: 'honey', tabindex: '-1', autocomplete: 'off', 'aria-hidden': 'true' }),
      h('button', { class: 'rw-go', type: 'submit', disabled: busy }, busy ? t.busy : t.go)]);
    f.onsubmit = submit;
    return f;
  }

  function item(t, c) {
    var d = Object.assign({ name: t.n[c.id] || '' }, c.data), w = t.c[c.code === 'blind' ? 'blind' : c.id + '.' + c.code];
    if (!w) return null;
    var body = say(w[1], d);
    return h('li', {}, [h('strong', {}, say(w[0], d)), body ? h('span', {}, body) : null]);
  }
  function list(t, title, checks, kind) {
    return checks.length ? [h('h4', {}, title), h(kind || 'ul', { class: title === t.good ? 'rw-good' : null }, checks.map(function (c) { return item(t, c); }))] : [];
  }
  function report(t) {
    var by = function (s) { return (rep.checks || []).filter(function (c) { return c.status === s; }); }, fix = by('fix'), out = [];
    var site = String(rep.url || vals.website || '').replace(/^https?:\/\//, '').replace(/\/$/, '').slice(0, 120);
    if (rep.ok) {
      var top = rep.top.map(function (id) { return fix.find(function (c) { return c.id === id; }); }).filter(Boolean);
      out.push(h('p', { class: 'rw-h', role: 'heading', 'aria-level': '4', tabindex: '-1' }, say(t.heading, { site: site })),
        h('p', { class: 'rw-dim' }, say(t.count, { ok: by('ok').length, fix: fix.length, unknown: by('unknown').length })));
      out = out.concat(top.length ? list(t, t.top, top, 'ol') : [h('p', {}, t.clean)]);
    } else {
      var noSite = rep.code === 'bad_url' || !site;
      out.push(h('p', { class: 'rw-h', role: 'heading', 'aria-level': '4', tabindex: '-1' }, noSite ? t.headingNone : say(t.headingFail, { site: site })),
        h('p', {}, say(t.fail[rep.code] || t.fail.error, rep)));
    }
    if (saved === false) out.push(h('p', { class: 'rw-warn' }, t.unsaved)); else if (!rep.ok && saved) out.push(h('p', { class: 'rw-dim' }, t.saved));
    var cta = h('a', { class: 'rw-go', href: base + '/contact.html#book', target: '_blank', rel: 'noopener' }, t.book);
    cta.onclick = function () { track('site_report_book'); };
    out.push(h('div', { class: 'rw-cta' }, cta), h('p', { class: 'rw-small' }, t.bookNote));
    if (rep.ok) {
      out = out.concat(list(t, t.more, fix.filter(function (c) { return rep.top.indexOf(c.id) < 0; })), list(t, t.unsure, by('unknown')), list(t, t.good, by('ok')));
      out.push(h('p', { class: 'rw-small' }, say(t.scope, { time: when.toLocaleTimeString(lang(), { hour: 'numeric', minute: '2-digit' }) })));
    }
    var again = h('button', { class: 'rw-link', type: 'button' }, rep.ok ? t.again : t.retry);
    again.onclick = function () { view = 'form'; draw(); var i = el.querySelector('[name=website]'); i.focus(); i.select(); };
    out.push(again);
    return out;
  }

  var body = h('div'), live = h('div', { role: 'status', class: 'rw-small' });
  el.appendChild(body); el.appendChild(live);
  function draw() {
    var f = body.querySelector('form'), at = document.activeElement, name = f && f.contains(at) ? at.name : '';
    if (f && view === 'form') keep(f);
    var t = T[lang()];
    body.textContent = ''; live.textContent = view === 'busy' ? t.busyNote : '';
    [].concat(view === 'report' ? report(t) : form(t, view === 'busy')).forEach(function (n) { body.appendChild(n); });
    if (name && body.querySelector('[name=' + name + ']')) body.querySelector('[name=' + name + ']').focus();
  }
  function keep(f) { ['business', 'website', 'firstName', 'email', 'phone', 'honey'].forEach(function (k) { vals[k] = f.elements[k].value.trim(); }); }

  function post(url, data) {
    return fetch(url, { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(data) });
  }
  // Our CRM and a notice to our own inbox, side by side. Either one landing means the lead is kept.
  function saveLead() {
    var ref = new URLSearchParams(location.search).get('ref') || '';
    try { ref = ref || localStorage.getItem('tss_first_ref') || ''; } catch (e) {}
    if (!ref && location.origin !== base) ref = location.hostname.replace(/\./g, '-');
    var lead = { firstName: vals.firstName, lastName: '', email: vals.email, business: vals.business, website: vals.website, phone: vals.phone, honey: vals.honey, ref: ref };
    var crm = post(base + '/api/audit-lead', lead).then(function (r) { return r.ok; }).catch(function () { return false; });
    var mail = vals.honey || /\.invalid$/i.test(vals.email) ? Promise.resolve(false) : // test addresses never send mail
      post('https://formsubmit.co/ajax/thestaleysocial@gmail.com', {
        _subject: 'AUDIT REQUEST from thestaleysocial.com', _cc: 'gevongarner2003@gmail.com', name: vals.firstName, email: vals.email,
        business: vals.business, website: vals.website, phone: vals.phone, referred_by: ref || 'none'
      }).then(function (r) { return r.ok ? r.json() : {}; }).then(function (j) { return String(j.success) === 'true'; }).catch(function () { return false; });
    return Promise.all([crm, mail]).then(function (x) { return x[0] || x[1]; });
  }

  function submit(e) {
    e.preventDefault();
    if (view === 'busy') return;
    keep(e.target); view = 'busy'; rep = null; saved = null; draw();
    var key = (vals.email + '|' + vals.business + '|' + vals.website).toLowerCase(), lead;
    if (key === savedKey) { lead = Promise.resolve(true); } else {
      lead = saveLead(); savedKey = key; // set now, so a retry while the save is still running can not send a second one
      lead.then(function (ok) { if (ok) track('audit_request'); else if (savedKey === key) savedKey = ''; });
    }
    var site = Promise.race([
      post(base + '/api/site-report', { website: vals.website, honey: vals.honey }).then(function (r) { return r.json(); }),
      new Promise(function (_, no) { setTimeout(no, 20000); })
    ]).then(function (r) { return r && (r.ok ? r.checks && r.top : r.code) ? r : { ok: false, code: 'error' }; }).catch(function () { return { ok: false, code: 'error' }; });
    site.then(function (r) {
      rep = r; when = r.checkedAt ? new Date(r.checkedAt) : new Date(); view = 'report'; draw();
      var head = body.querySelector('.rw-h'); head.focus({ preventScroll: true });
      // Twice on purpose: if the page is still gliding from the tap, the browser adds the rest of that glide after the first jump.
      var show = function () { el.scrollIntoView({ behavior: 'instant' }); };
      show(); setTimeout(show, 150);
      if (r.ok) track('site_report_shown');
      lead.then(function (ok) {
        if (rep !== r || view !== 'report') return;
        saved = ok;
        if (!ok && !r.ok && plain.querySelector('form')) return usePlain(); // nothing worked: hand back the page's own form
        if (ok && r.ok) return; // nothing new to show, and a redraw would move the page under the reader
        draw();
        if (document.activeElement === document.body) body.querySelector('.rw-h').focus({ preventScroll: true });
      });
    });
  }
  function usePlain() {
    var f = plain.querySelector('form'), m = { 'first-name': 'firstName', email: 'email', business: 'business', website: 'website', phone: 'phone' };
    Object.keys(m).forEach(function (k) { if (f.elements[k]) f.elements[k].value = vals[m[k]] || ''; });
    body.textContent = ''; body.appendChild(h('p', { class: 'rw-warn' }, T[lang()].unsaved));
    watch.disconnect(); el.removeAttribute('id'); el.appendChild(plain); // without the id our input styles let go of the page's form
  }
  var watch = new MutationObserver(draw);
  watch.observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] }); // follows the site's EN / ES switch
  draw();
})();
