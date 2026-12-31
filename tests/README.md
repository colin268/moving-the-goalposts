# Tests

Run these before every push. A push to `main` publishes the game straight away (GitHub Pages serves goalposts.freemovement.org.uk from this branch).

All in one go, from the repository folder:

    bash tests/run_all.sh

That rebuilds `index.html`, then runs the three checks below. It stops at the first failure.

| Check | Command | What it does | Time |
|---|---|---|---|
| Engine stress test | `node tests/engine_fuzz.js` | 20,000 random games (1 to 4 players, every route, alone or with family, every kind of lawyer, random answers to every question). Fails on any error, a stuck game, money below zero, Sanity out of range or not a whole number, an impossible stage, a question with no option available, "undefined"/"NaN" in any card or option text, or a card never dealt. | about 15s |
| Route simulation | `node tests/simulate.js` | Computer players alone, 3,000 games per route and lawyer: British / gave up or left / removed / still waiting, and median paid to lawyers. Not pass or fail: compare before and after a rule change (same seeds each run). Add `4` as a second argument for families. | about 10s |
| Route outcomes | `node tests/outcomes.js` | Where each route’s computer players end up. Not part of `run_all.sh`. Run it after a rule change and update the `o_` entries in `src/page.html`, which show these figures on the Real figures page. Add a route key (`sw`, `spouse`, `student`, `gt`, `asylum`, `private`) after the count to run one route; several can run at once. | about 5 min for all, or about 1 min with the routes run at once |
| Browser play-through | `python3 tests/browser_play.py` | 12 whole games in a headless Chrome, half at phone size and half at desktop, tapping whatever the game asks for. Fails on a JavaScript error, nothing to tap for 20 seconds, bad text on screen, a mid-game reload that does not resume, or no end screen. End-screen screenshots go to `tests/out/` (not committed). | about 6 min |

Each takes an optional count and first seed, for example `node tests/engine_fuzz.js 2000 500` or `python3 tests/browser_play.py 4 20`. A failure prints its seed; rerun with that seed to reproduce it (exactly for the engine; for the browser, the same game set-up and dice, though tap timing can vary slightly).

To test a changed copy without touching the real files: `ENGINE=path/to/engine.js node tests/engine_fuzz.js` or `PAGE=path/to/page.html python3 tests/browser_play.py`.

Rebuilt 21 December 2026. The original checks from 15 to 20 December lived in a temporary workspace that no longer exists. These replace them. Results on the live version, 21 December 2026: aba5f4b and ab60117 both clean (engine 20,000 games, all 88 cards dealt; browser 12 games).

Needs Node (any recent version) and the Python `playwright` package with its Chromium (`pip3 install playwright` then `python3 -m playwright install chromium`).
