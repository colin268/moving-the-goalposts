"""Browser play-through: plays whole games of index.html in a real (headless) browser by tapping whatever the game asks for.

Checks: no JavaScript errors, never stuck, no "undefined" / "NaN" / "[object Object]" on screen,
a reload mid-game resumes the game, and every game reaches the end screen.

Run from the repository folder (build first, so index.html is current):
    python3 build.py
    python3 tests/browser_play.py [games] [first seed]        default 12 games from seed 1
Half the games run at phone size, half at desktop size. Screenshots of each end screen go to tests/out/.
Exits with code 1 if any check fails. Needs the Python playwright package and its Chromium.
"""
import os
import random
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
PAGE = Path(os.environ.get("PAGE", HERE.parent / "index.html")).resolve().as_uri()  # PAGE=other.html to test another copy
OUT = HERE / "out"
GAMES = int(sys.argv[1]) if len(sys.argv) > 1 else 12
SEED0 = int(sys.argv[2]) if len(sys.argv) > 2 else 1
MAX_CLICKS = 1500       # a long 15-year game with friends is a few hundred taps
STUCK_SECONDS = 20      # nothing to tap for this long = stuck
BAD_TEXT = r"/\bundefined\b|\bNaN\b|\[object Object\]|£-\d/"

ROUTES = ["sw", "spouse", "student", "gt", "asylum", "private"]

# Make the page's own Math.random repeatable, so a failing game can be replayed from its seed.
SEED_SCRIPT = """
(() => { let a = %d >>> 0; Math.random = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; })();
"""

# What can be tapped now, in order of preference. Returns a description, or null if nothing (still animating).
FIND_TAP = """
(pick) => {
  const vis = el => el && el.isConnected && !el.hidden && el.offsetParent !== null && getComputedStyle(el).visibility !== 'hidden';
  const dlg = document.getElementById('breakDlg');
  if (dlg && dlg.open) { document.getElementById('breakBtn').click(); return 'break dialog'; }
  const again = document.getElementById('again');
  if (again && vis(document.getElementById('game'))) return 'END';
  const hand = document.getElementById('stHand');
  if (hand && !hand.hidden && !hand.dataset.busy) {
    const cards = [...hand.querySelectorAll('.hcard')].filter(c => !c.classList.contains('gone') && !c.classList.contains('played') && !c.disabled);
    if (cards.length) { const c = cards[Math.floor(pick * cards.length)]; c.click(); return 'choice ' + (c.dataset.pick || '?'); }
  }
  const act = document.querySelector('#stSlot.act, #stg .st-pile.act, #stDie.act');
  if (act && vis(act)) { act.click(); return 'tap ' + (act.id || act.dataset.d || act.className); }
  return null;
}
"""


def bad_text(page):
    return page.evaluate(
        "(re) => { const m = document.body.innerText.match(new RegExp(re.slice(1, re.lastIndexOf('/')))); return m ? document.body.innerText.slice(Math.max(0, m.index - 80), m.index + 80) : null; }",
        BAD_TEXT,
    )


def play(browser, seed, phone):
    r = random.Random(seed)
    problems = []
    size = {"width": 390, "height": 844} if phone else {"width": 1280, "height": 860}
    ctx = browser.new_context(viewport=size, reduced_motion="reduce", is_mobile=phone, has_touch=phone)
    ctx.add_init_script(SEED_SCRIPT % seed)
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(f"page error: {e}"))
    page.on("console", lambda m: errors.append(f"console error: {m.text}") if m.type == "error" else None)
    page.goto(PAGE)
    page.wait_for_selector("#submitApp")

    # Start form: a route, alone or with family, and sometimes others in the queue.
    route = r.choice(ROUTES)
    family = r.random() < 0.3
    others = r.choice([0, 0, 0, 1, 2])
    kind = r.choice(["computer", "table"])
    page.evaluate("(v) => { const s = document.getElementById('route'); if (![...s.options].some(o => o.value === v)) { const o = document.createElement('option'); o.value = v; s.appendChild(o); } s.value = v; s.dispatchEvent(new Event('change')); }", route)
    if family:
        page.evaluate("() => { document.getElementById('hh').value = '4'; document.getElementById('hh').dispatchEvent(new Event('change')); }")
    for _ in range(others):
        page.click("#qPlus")
    if others:
        page.evaluate("(k) => { const b = document.querySelector('#qKind button[data-k=\"' + k + '\"]'); if (b) b.click(); }", kind)
    page.evaluate("() => { const r = document.getElementById('route'); r.value = r.value; }")
    page.click("#submitApp")
    label = f"seed {seed} {'phone' if phone else 'desktop'} {route}{' family' if family else ''}{f' +{others} {kind}' if others else ''}"

    clicks, last_tap, reloaded, ended = 0, time.time(), False, False
    reload_at = r.randint(15, 60)
    while clicks < MAX_CLICKS:
        what = page.evaluate(FIND_TAP, r.random())
        if what == "END":
            ended = True
            break
        if what is None:
            if time.time() - last_tap > STUCK_SECONDS:
                problems.append(f"stuck after {clicks} taps (nothing to tap for {STUCK_SECONDS}s)")
                break
            page.wait_for_timeout(60)
            continue
        clicks += 1
        last_tap = time.time()
        page.wait_for_timeout(40)
        if clicks % 10 == 0:
            t = bad_text(page)
            if t:
                problems.append(f"bad text on screen: …{t}…")
                break
        if not reloaded and clicks == reload_at:
            reloaded = True
            page.reload()
            page.wait_for_timeout(500)
            if page.evaluate("() => getComputedStyle(document.getElementById('setup')).display !== 'none'"):
                problems.append(f"reload at tap {clicks} went back to the start screen instead of resuming")
                break
    else:
        problems.append(f"no end screen after {MAX_CLICKS} taps")

    if ended:
        t = bad_text(page)
        if t:
            problems.append(f"bad text on end screen: …{t}…")
        OUT.mkdir(exist_ok=True)
        page.screenshot(path=str(OUT / f"end-seed{seed}-{'phone' if phone else 'desktop'}.png"), full_page=True)
    problems = errors + problems
    ctx.close()
    return label, clicks, problems


def main():
    failed = 0
    total = 0
    t0 = time.time()
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        for seed in range(SEED0, SEED0 + GAMES):
            label, clicks, problems = play(browser, seed, phone=(seed % 2 == 1))
            total += clicks
            print(f"{'FAIL' if problems else 'ok  '}  {label}: {clicks} taps")
            for p in problems[:5]:
                print("        " + p)
            failed += bool(problems)
        browser.close()
    print(f"\nBrowser play-through: {GAMES} games, {total} taps, {time.time() - t0:.0f}s. End screens in tests/out/.")
    if failed:
        print(f"FAILED: {failed} game(s) had problems.")
        sys.exit(1)
    print("PASSED: no page errors, nothing stuck, every game reached the end screen.")


if __name__ == "__main__":
    main()
