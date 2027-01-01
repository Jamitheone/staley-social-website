"""Browser check for js/report-widget.js. Starts its own preview, no live CRM, no email (every address is .invalid).
Run: ~/ARIS/venvs/axis-browser/bin/python3 tests/report_widget_check.py [folder for screenshots]
Proves: one lead per submission, the report shows with the CRM down, a failed check keeps the lead, the plain form
works with scripts off, Spanish, keyboard only, no sideways scroll at 390 / 768 / 1280, stranger text stays text."""
import asyncio, json, os, subprocess, sys, time, urllib.request
from pathlib import Path
from playwright.async_api import async_playwright

ROOT, PORT = Path(__file__).resolve().parent.parent, 4179
URL = f"http://localhost:{PORT}"
SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else None
EVIL = "<img src=x onerror=window.__pwned=1>"
C = lambda i, s, c, **d: {"id": i, "status": s, "code": c, "data": d}
REPORT = {"ok": True, "url": "https://ace.example/", "checkedAt": "2026-12-31T20:00:00Z", "top": ["mobile", "phone", "title"], "checks": [
    C("reach", "ok", "yes"), C("https", "ok", "yes"), C("index", "ok", "open"), C("mobile", "fix", "none"), C("title", "fix", "generic", title=EVIL),
    C("description", "fix", "none"), C("phone", "fix", "text_only"), C("action", "ok", "yes", label="Get a quote"), C("form", "unknown", "blind"),
    C("schema", "ok", "yes"), C("tracking", "ok", "found_gtm", tags=["Google Analytics", "Meta pixel"]), C("speed", "ok", "fine", seconds=0.4)]}


def get(path):
    return json.loads(urllib.request.urlopen(URL + path, timeout=5).read())


def leads(mail):
    return [x for x in get("/__leads") if x["email"] == mail]


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        outside = []

        async def page(w=1280, answer=REPORT, lang="en-US", **kw):
            c = await b.new_context(viewport={"width": w, "height": 900}, locale=lang, reduced_motion="reduce", **kw)

            async def gate(r):
                u = r.request.url
                if "/api/site-report" in u and answer is not None:
                    await asyncio.sleep(0.3)
                    return await (r.abort() if answer == "dead" else r.fulfill(json=answer))
                if "/api/audit-lead" in u: await asyncio.sleep(0.7)  # slower than the report, as it is when the CRM is far away
                if u.startswith(URL) or "fonts.g" in u:
                    return await r.continue_()
                outside.append(u)
                await r.abort()
            await c.route("**/*", gate)
            c.set_default_timeout(6000)
            pg = await c.new_page(); pg.on("pageerror", lambda e: print("PAGE ERROR", e))
            await pg.goto(URL + "/audit.html", wait_until="domcontentloaded")
            return pg

        async def fill(pg, mail, site="ace.example"):
            for k, v in {"business": "Ace Heating", "website": site, "firstName": "Kim", "email": mail}.items():
                await pg.fill(f"#own-report [name={k}]", v)

        async def wide(pg):
            return await pg.evaluate("document.documentElement.scrollWidth > innerWidth")

        # CRM up: three widths, one lead each even when submit fires three times
        async def width(w):
            pg = await page(w)
            m = f"w{w}@check.invalid"
            await fill(pg, m)
            if SHOTS: await pg.locator(".contact-form").screenshot(path=SHOTS / f"form-{w}.png")
            # a page still gliding when a fast report lands must not carry the heading out of sight
            await pg.evaluate("scrollBy({top: document.querySelector('#own-report').getBoundingClientRect().top - 400, behavior: 'instant'}); setTimeout(() => scrollBy({top: 1500, behavior: 'smooth'}), 120)")
            await pg.evaluate("for (let i = 0; i < 3; i++) document.querySelector('#own-report form').requestSubmit()")
            await pg.wait_for_selector("#own-report ol li")
            assert await pg.locator("#own-report ol li").count() == 3
            assert EVIL in await pg.inner_text("#own-report") and not await pg.evaluate("window.__pwned"), "page text must stay text"
            assert not await wide(pg), f"sideways scroll at {w}"
            assert await pg.evaluate("document.activeElement.className") == "rw-h", "focus moves to the result"
            await asyncio.sleep(0.9)
            assert await pg.evaluate("(r => r.top > document.querySelector('.nav').getBoundingClientRect().bottom && r.bottom < innerHeight / 2)(document.querySelector('.rw-h').getBoundingClientRect())"), f"heading under the nav at {w}"
            assert len(leads(m)) == 1, leads(m)
            # same details again: a new check, not a new lead
            await pg.click("#own-report .rw-link"); await pg.click("#own-report .rw-go")
            await pg.wait_for_selector("#own-report ol li"); await asyncio.sleep(0.9)
            assert len(leads(m)) == 1, "checking again must not add a lead"
            if SHOTS:
                await pg.evaluate("document.activeElement.blur()")
                await pg.evaluate("scrollTo(0, 0)"); await asyncio.sleep(0.2)
                await pg.screenshot(path=SHOTS / f"report-{w}.png", full_page=True)
        await asyncio.gather(*(width(w) for w in (390, 768, 1280)))

        async def dead_checker():
            pg = await page(answer="dead"); await fill(pg, "dead@check.invalid"); await pg.click("#own-report .rw-go")
            
            await pg.wait_for_selector("text=Our checker had a problem"); await pg.wait_for_selector("text=We have your request")
            assert len(leads("dead@check.invalid")) == 1, "a failed check keeps the lead"

        async def spanish():
            pg = await page(390, lang="es-MX"); await pg.wait_for_selector("text=Revisar mi sitio web")
            await fill(pg, "es@check.invalid"); await pg.click("#own-report .rw-go"); await pg.wait_for_selector("text=Arregla esto primero")
            assert not await wide(pg)
            if SHOTS: await pg.locator(".contact-form").screenshot(path=SHOTS / "report-es-390.png")
            await pg.evaluate("document.querySelector('[data-lang=en]').click()"); await pg.wait_for_selector("text=Fix these first")

        async def keyboard():
            pg = await page(); await pg.focus("#own-report [name=business]")
            for v in ("Ace", "ace.example", "Kim", "keys@check.invalid", ""):
                await pg.keyboard.type(v); await pg.keyboard.press("Tab")
            assert await pg.evaluate("document.activeElement.type") == "submit", "Tab order ends on the button, skipping the bot trap"
            await pg.keyboard.press("Enter"); await pg.wait_for_selector("#own-report ol li")
            await pg.keyboard.press("Tab")
            assert "contact.html#book" in await pg.evaluate("document.activeElement.href"), "next Tab is the booking link"

        async def no_scripts():
            pg = await page(java_script_enabled=False)
            assert await pg.locator("#audit-form [name=website]").is_visible() and await pg.locator("#audit-form").get_attribute("action")

        async def real_scan():  # the whole path, scanner included
            pg = await page(answer=None); await fill(pg, "real@check.invalid", "127.0.0.1"); await pg.click("#own-report .rw-go")
            await pg.wait_for_selector("text=not a public website")
        async def other_site():  # one script tag on a page from a different origin that we allowed
            pg = await page()
            await pg.context.route(f"http://127.0.0.1:{PORT}/**", lambda r: r.continue_())
            await pg.context.route(URL + "/api/site-report", lambda r: r.continue_())
            await pg.goto(f"http://127.0.0.1:{PORT}/__crm")  # a bare page with none of our css
            await pg.evaluate("u => { document.body.style.background = '#111'; const s = document.createElement('script'); s.src = u; document.body.append(s) }", URL + "/js/report-widget.js")
            await fill(pg, "embed@check.invalid", "127.0.0.1"); await pg.click("#own-report .rw-go")
            await pg.wait_for_selector("text=not a public website"); await pg.wait_for_selector("text=We have your request")
            got = leads("embed@check.invalid"); assert len(got) == 1 and got[0]["ref"] == "127-0-0-1", got
        await asyncio.gather(other_site(), dead_checker(), spanish(), keyboard(), no_scripts(), real_scan())

        # CRM down: the report still shows and says the details did not save; nothing at all working brings the plain form back
        get("/__crm?down=1")
        pg = await page(); await fill(pg, "down@check.invalid"); await pg.click("#own-report .rw-go")
        await pg.wait_for_selector("#own-report ol li"); await pg.wait_for_selector("text=did not save")
        pg = await page(answer="dead"); await fill(pg, "both@check.invalid"); await pg.click("#own-report .rw-go")
        await pg.wait_for_selector("#audit-form"); assert await pg.input_value("#audit-form [name=business]") == "Ace Heating"
        assert not any("formsubmit" in u for u in outside), "a test address must never send mail"
        await b.close()
    print("report widget: ALL PASS")


if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True)
srv = subprocess.Popen(["node", str(ROOT / "tests/preview.mjs")], env={**os.environ, "PORT": str(PORT), "REPORT_ORIGINS": f"http://127.0.0.1:{PORT}"}, stdout=subprocess.DEVNULL)
try:
    for _ in range(50):
        try: get("/__leads"); break
        except OSError: time.sleep(0.1)
    asyncio.run(asyncio.wait_for(main(), 90))
finally:
    srv.terminate()
