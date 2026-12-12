"""Run with Python 3.10+, Playwright and Chrome. All interactions use a local server."""
import asyncio
import functools
import json
import threading
from contextlib import contextmanager
from datetime import datetime, timezone
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.async_api import async_playwright, expect

ROOT = Path(__file__).resolve().parents[1]


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


@contextmanager
def server():
    handler = functools.partial(QuietHandler, directory=str(ROOT))
    http = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    thread = threading.Thread(target=http.serve_forever, daemon=True)
    thread.start()
    try:
        yield f"http://127.0.0.1:{http.server_port}"
    finally:
        http.shutdown()
        thread.join()
        http.server_close()


async def run():
    root = ROOT
    checks, errors = [], []
    (root / "media").mkdir(exist_ok=True)
    (root / "evidence").mkdir(exist_ok=True)
    with server() as url:
        async with async_playwright() as pw:
            browser = await pw.chromium.launch(channel="chrome", headless=True)
            version = browser.version
            ctx = await browser.new_context(viewport={"width": 1280, "height": 900}, locale="en-US", timezone_id="UTC")
            page = await ctx.new_page()
            page.on("pageerror", lambda exc: errors.append(str(exc)))
            await page.goto(url)
            await expect(page.locator("#outcome")).to_have_text("Which outcome do you need?")
            await expect(page.locator("#events li")).to_have_count(1)
            checks.append("Ambiguous first request asks before any stock tool runs")
            await page.get_by_role("button", name="Record sound", exact=True).click()
            await expect(page.locator("#proposal")).to_contain_text("AUD-01")
            await page.locator("#end").fill("2027-01-16")
            await expect(page.get_by_role("button", name="Confirm library hold")).to_have_count(0)
            await expect(page.locator("#state-label")).to_have_text("Request changed")
            await page.locator("#end").fill("2027-01-14")
            await expect(page.get_by_role("button", name="Confirm library hold")).to_be_visible()
            await page.locator("#operations summary").first.click()
            await page.get_by_role("button", name="Record desk loan").click()
            await expect(page.locator("#desk-status")).to_contain_text("AUD-01")
            await page.get_by_role("button", name="Record desk loan").click()
            await expect(page.locator("#alert")).to_contain_text("already out")
            checks.append("Separate desk loan writes stock and a duplicate window is rejected")
            await page.locator("#operations summary").first.click()
            await page.get_by_role("button", name="Confirm library hold").click()
            await expect(page.locator("#state-label")).to_have_text("Conflict recovered")
            await expect(page.locator("#proposal")).to_contain_text("AUD-02")
            await expect(page.get_by_role("button", name="Confirm library hold")).to_be_visible()
            checks.append("Rechecked stale offer, proposed AUD-02 and required a fresh confirmation")
            await page.evaluate("window.scrollTo(0,0)")
            await page.locator("#decision-heading").evaluate("(el)=>el.blur()")
            await page.screenshot(path=str(root / "media/planner-recovery.png"), animations="disabled")
            await page.get_by_role("button", name="Confirm library hold").click()
            await expect(page.locator("#outcome")).to_have_text("Your equipment is on hold")
            await page.reload()
            await expect(page.locator("#outcome")).to_have_text("Your equipment is on hold")
            await expect(page.locator("#proposal")).to_contain_text("AUD-02")
            checks.append("Reload restores the saved plan and confirmed local hold")
            await page.locator("#example").select_option("projection")
            await page.locator("#start-button").click()
            await expect(page.locator("#proposal")).to_contain_text("3 days later")
            await expect(page.locator("#proposal")).to_contain_text("Jan 15, 2027")
            await page.get_by_role("button", name="Confirm library hold").click()
            await expect(page.locator("#state-label")).to_have_text("Hold recorded")
            await page.get_by_role("button", name="Release this hold").click()
            await expect(page.locator("#state-label")).to_have_text("Hold released")
            checks.append("Booked January 15–17 instead of January 12–14, then released it")
            await page.locator("#operations summary").first.click()
            await page.get_by_role("button", name="Open hold AUD-02").click()
            await expect(page.locator("#state-label")).to_have_text("Hold recorded")
            await page.get_by_role("button", name="Release this hold").click()
            await expect(page.locator("#state-label")).to_have_text("Hold released")
            await page.get_by_role("button", name="Return AUD-01").click()
            await expect(page.locator("#desk-status")).to_contain_text("AUD-01 returned")
            checks.append("Opened an earlier hold after switching requests and returned both kinds of loan")
            await page.locator("#example").select_option("outside")
            await page.locator("#start-button").click()
            await expect(page.locator("#state-label")).to_have_text("Outside the catalog")
            await page.locator("#end").fill("2027-01-11")
            await page.locator("#start-button").click()
            await expect(page.locator("#alert")).to_contain_text("Return must be later")
            checks.append("Unsupported item and reversal of dates both have legible outcomes")
            # Give two real pages their own connections to an isolated IndexedDB database.
            # Gated release on the same future monotonic instant makes both tabs submit from
            # the identical proposal. IDB serializes the overlapping write transactions.
            peer = await ctx.new_page()
            peer.on("pageerror", lambda exc: errors.append(str(exc)))
            await peer.goto(url)
            await expect(peer.locator("#state-label")).to_have_text("Clarification needed")
            setup = """async id => {
              const store = await import('./store.mjs');
              const db = await store.openDesk('borrow-desk-qa-race');
              const plan = await store.create(db,{request:'An interview microphone for our podcast',start:'2027-01-12',end:'2027-01-14'});
              globalThis.testDesk = {store,db,plan};
              return plan.proposal.itemId;
            }"""
            assert await asyncio.gather(page.evaluate(setup, 1), peer.evaluate(setup, 2)) == ["AUD-01", "AUD-01"]
            now = await page.evaluate("Date.now()")
            confirm = """async at => {
              const {store,db,plan}=globalThis.testDesk;
              await new Promise(resolve=>setTimeout(resolve,Math.max(0,at-Date.now())));
              const x=await store.change(db,{id:plan.id,revision:plan.revision,action:'confirm'});
              globalThis.testDesk.result=x;
              return {state:x.state,item:x.proposal.itemId};
            }"""
            results = await asyncio.gather(page.evaluate(confirm, now + 160), peer.evaluate(confirm, now + 160))
            assert sorted((r["state"], r["item"]) for r in results) == [("held", "AUD-01"), ("proposal", "AUD-02")], results
            retry = """async () => {
              const {store,db,plan}=globalThis.testDesk;
              const x=await store.change(db,{id:plan.id,revision:plan.revision,action:'confirm'});
              const data=await store.inventory(db);
              return [x.state,data.loans.filter(l=>l.kind==='hold').map(l=>l.itemId)];
            }"""
            for p in (page, peer):
                retried = await p.evaluate(retry)
                assert retried[1] == ["AUD-01"], retried
            checks.append("Concurrent real tabs: one AUD-01 hold, one AUD-02 counteroffer; retry wrote no duplicate")
            await page.get_by_role("link", name="Watch the narrated demo").click()
            await page.wait_for_function("document.querySelector('video').readyState >= 1")
            media = await page.locator('video').evaluate("""async v => {
              v.muted=true;v.textTracks[0].mode='hidden';await v.play();
              await new Promise(resolve=>setTimeout(resolve,350));v.pause();
              return {duration:v.duration,width:v.videoWidth,height:v.videoHeight,played:v.currentTime,cues:v.textTracks[0].cues?.length};
            }""")
            assert 55 < media['duration'] < 70 and media['width'] == 1280 and media['height'] == 840, media
            assert media['played'] > 0 and media['cues'] == 6, media
            checks.append("Public-format watch page played the local H.264 walkthrough and loaded six English caption cues")
            await ctx.close()
            mobile = await browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, device_scale_factor=1, locale="en-US")
            phone = await mobile.new_page()
            phone.on("pageerror", lambda exc: errors.append(str(exc)))
            await phone.goto(url)
            await phone.get_by_role("button", name="Take still photographs").click()
            await expect(phone.locator("#proposal")).to_contain_text("CAM-01")
            assert await phone.evaluate("document.documentElement.scrollWidth <= innerWidth")
            await phone.get_by_role("button", name="Confirm library hold").click()
            await expect(phone.locator("#state-label")).to_have_text("Hold recorded")
            checks.append("390px mobile viewport: selected camera and confirmed a hold without horizontal overflow")
            await mobile.close()
            await browser.close()
    assert not errors, errors
    out = {"utc": datetime.now(timezone.utc).isoformat(), "browser": "Chrome " + version,
           "desktopViewport": [1280, 900], "mobileViewport": [390, 844],
           "checks": checks, "media": media, "pageErrors": errors}
    (root / "evidence/browser-qa.json").write_text(json.dumps(out, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(json.dumps(out, ensure_ascii=True, indent=2))


if __name__ == "__main__":
    asyncio.run(run())
