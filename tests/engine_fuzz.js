// Engine stress test: plays thousands of random games through src/engine.js and checks that nothing breaks.
// Run from the repository folder:  node tests/engine_fuzz.js [games] [firstSeed]
// Default 20,000 games from seed 1. Exits with code 1 if any check fails.
"use strict";
const path = require("path");
const LTR = require(process.env.ENGINE ? path.resolve(process.env.ENGINE) : path.join(__dirname, "..", "src", "engine.js"));

const GAMES = parseInt(process.argv[2] || "20000", 10);
const SEED0 = parseInt(process.argv[3] || "1", 10);
const MAX_STEPS = 20000; // far above any real game; a game that needs more is stuck in a loop
const ROUTE_KEYS = Object.keys(LTR.ROUTES);
const BAD_TEXT = /\bundefined\b|\bNaN\b|\bnull\b|\[object Object\]|£-|Infinity/;

function rng(seed) { // separate from the engine's own random numbers, so test choices never shift the game's dice
  let a = seed >>> 0;
  return () => { a = (a + 0x9E3779B9) | 0; let t = a ^ (a >>> 16); t = Math.imul(t, 0x21f0aaad); t ^= t >>> 15; t = Math.imul(t, 0x735a2d97); t ^= t >>> 15; return (t >>> 0) / 4294967296; };
}
const pick = (r, a) => a[Math.floor(r() * a.length)];

const failures = [];
const seenCards = new Set(), seenAsks = new Set();
const outcomes = {}; // route -> { won, out, removed, waiting }
let steps = 0;

function fail(seed, msg, extra) {
  failures.push({ seed, msg, extra });
}

function checkText(seed, where, s) {
  if (typeof s === "string" && BAD_TEXT.test(s)) fail(seed, `bad text in ${where}`, s.slice(0, 200));
}

function checkPlayers(g, seed, when) {
  for (const p of g.players) {
    const tag = `${when}: player ${p.i} (${p.routeKey})`;
    if (!Number.isFinite(p.money)) fail(seed, `${tag} money is not a number`, p.money);
    else if (p.money < -1e-6) fail(seed, `${tag} money below zero`, p.money);
    if (!Number.isInteger(p.sanity)) fail(seed, `${tag} Sanity is not a whole number`, p.sanity);
    else if (p.sanity < 0 || p.sanity > g.v.sanity) fail(seed, `${tag} Sanity out of range`, p.sanity);
    if (!p.out && p.sanity === 0 && !p.won) fail(seed, `${tag} on 0 Sanity but still in the game`);
    if (p.won && p.out) fail(seed, `${tag} both British and out`);
    if (!p.won && (p.stage < 0 || p.stage >= p.route.stages.length)) fail(seed, `${tag} stage out of range`, p.stage);
    if (p.won && p.stage !== p.route.stages.length) fail(seed, `${tag} British without finishing the route`, p.stage);
    if (p.addWait.some(w => !Number.isFinite(w))) fail(seed, `${tag} added wait not a number`);
  }
  if (g.round > g.v.years) fail(seed, `${when}: year ${g.round} past the end (${g.v.years})`);
}

function playOne(seed) {
  const r = rng(seed * 7919 + 13);
  const n = 1 + Math.floor(r() * 4); // 1 to 4 players
  const players = [];
  for (let i = 0; i < n; i++) {
    const human = i === 0 || r() < 0.3; // humans get random answers; computer players use the game's own choices
    players.push({
      name: human ? (i === 0 ? "You" : "Player " + (i + 1)) : "Computer " + (i + 1),
      ai: !human,
      route: pick(r, ROUTE_KEYS),
      household: r() < 0.35 ? 4 : 1,
      policy: { pile: pick(r, ["Cheap", "Expensive", "AI"]), priority: r() < 0.5, switchBad: r() < 0.5, trustAI: r() < 0.3, stayCore: r() < 0.3 },
    });
  }
  let g;
  try { g = new LTR.Game({ seed, players }); } catch (e) { fail(seed, "game would not start", e.stack); return; }

  let req, answer, n2 = 0;
  try {
    req = g.advance();
    while (req !== null) {
      if (++n2 > MAX_STEPS) { fail(seed, `still running after ${MAX_STEPS} steps (stuck)`, { round: g.round }); return; }
      answer = undefined;
      if (req.type === "ask") {
        seenAsks.add(String(req.key).split(":")[0] === "life" ? req.key : req.key);
        const opts = req.options || [];
        const en = opts.filter(o => !o.disabled);
        if (!en.length) { fail(seed, `a question with no option available: ${req.key}`, req.prompt); return; }
        checkText(seed, `question ${req.key}`, req.prompt);
        for (const o of opts) { checkText(seed, `option ${req.key}/${o.v}`, o.label); checkText(seed, `option detail ${req.key}/${o.v}`, o.detail); checkText(seed, `option reason ${req.key}/${o.v}`, o.why); }
        answer = pick(r, en).v;
      } else if (req.type === "show" && req.card) {
        const c = req.card;
        if (c.id) seenCards.add(c.id);
        for (const k of ["title", "text", "line", "eff", "sub"]) checkText(seed, `card ${c.id || c.title} (${k})`, c[k]);
      }
      checkPlayers(g, seed, `year ${g.round}`);
      req = g.advance(answer);
    }
  } catch (e) {
    fail(seed, "error during play", (e && e.stack || String(e)).split("\n").slice(0, 4).join(" | "));
    return;
  }
  steps += n2;
  if (!g.over) fail(seed, "play stopped but the game is not over");
  if (g.suspendLeak) fail(seed, `suspend leaked ${g.suspendLeak} time(s)`);
  checkPlayers(g, seed, "end");
  for (const p of g.players) {
    const o = outcomes[p.routeKey] || (outcomes[p.routeKey] = { players: 0, won: 0, out: 0, removed: 0, waiting: 0 });
    o.players++;
    if (p.won) o.won++; else if (p.removed) o.removed++; else if (p.out) o.out++; else o.waiting++;
  }
}

const t0 = Date.now();
for (let s = SEED0; s < SEED0 + GAMES; s++) {
  playOne(s);
  if (failures.length >= 50) { console.log("Stopping early: 50 failures."); break; }
}
const secs = ((Date.now() - t0) / 1000).toFixed(1);

// Every card in the decks should turn up somewhere in a large run.
const allIds = [...LTR.HOME_OFFICE, ...LTR.LIFE, ...LTR.RULES].map(c => c.id).filter(Boolean);
const neverSeen = allIds.filter(id => !seenCards.has(id));

console.log(`Engine stress test: ${GAMES} games from seed ${SEED0}, ${steps} steps, ${secs}s.`);
console.log("Outcomes by route (players): British / left or gave up / removed / still waiting");
for (const k of ROUTE_KEYS) {
  const o = outcomes[k]; if (!o) continue;
  const pc = x => (100 * x / o.players).toFixed(1) + "%";
  console.log(`  ${LTR.ROUTES[k].name.padEnd(30)} ${String(o.players).padStart(6)}  ${pc(o.won)} / ${pc(o.out)} / ${pc(o.removed)} / ${pc(o.waiting)}`);
}
console.log(`Cards seen: ${allIds.length - neverSeen.length} of ${allIds.length}.` + (neverSeen.length ? " Never seen: " + neverSeen.join(", ") : ""));
console.log(`Question types seen: ${seenAsks.size}.`);

if (GAMES >= 5000 && neverSeen.length) fail(null, "cards never dealt in a large run", neverSeen.join(", "));
if (failures.length) {
  const groups = {};
  for (const f of failures) (groups[f.msg] || (groups[f.msg] = [])).push(f);
  console.log(`\nFAILED: ${failures.length} problem(s).`);
  for (const [msg, fs] of Object.entries(groups)) {
    console.log(`- ${msg} (${fs.length}x), e.g. seed ${fs[0].seed}` + (fs[0].extra !== undefined ? `: ${typeof fs[0].extra === "string" ? fs[0].extra : JSON.stringify(fs[0].extra)}` : ""));
  }
  process.exit(1);
}
console.log("\nPASSED: no errors or impossible states.");
