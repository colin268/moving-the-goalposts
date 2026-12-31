// Where each route's computer players are at set dates: the game figures in the "What happens on each route" section of the
// Real figures page. Run it after any rule change, and update the o_ entries in src/page.html if the figures move.
//   node tests/outcomes.js [games per cell] [route]     e.g. node tests/outcomes.js 20000 sw
// The page uses the "end of 2037" rows for its bars. OLD RULES rows switch off the policy changes (earned settlement, the English
// test, fee and surcharge rises, the income requirement, good character and safe return reviews) but keep every other mishap.
// The dates match the Home Office's Migrant journey report, which looks at people who arrived in 2020 at the end of 2025
// (arrival year + 5), and those who arrived in 2015 at the end of 2025 (+ 10). Players arrive in 2027, so: end of 2032 and end of 2037.
// The end of the game can be later than 2037, because earned settlement adds five years.
"use strict";
const path = require("path");
const LTR = require(process.env.ENGINE ? path.resolve(process.env.ENGINE) : path.join(__dirname, "..", "src", "engine.js"));
const N = parseInt(process.argv[2] || "20000", 10), only = process.argv[3], FIRST = 2027;
// Note the year of settlement as it is granted. Stage numbers cannot be looked up afterwards, because earned settlement adds
// and removes an extension; and the simulator only pauses after the year has moved on.
const past = p => !!p.won || p.stage > p.route.stages.findIndex(x => x.settle);
const grant = LTR.Game.prototype.grant;
LTR.Game.prototype.grant = function (p, ...a) {
  const r = grant.call(this, p, ...a);
  if (r && typeof r.next === "function") throw new Error("grant is now a generator: update this hook");
  if (!p.settledYear && past(p)) p.settledYear = this.year();
  return r;
};
for (const rk of Object.keys(LTR.ROUTES)) {
  if (only && rk !== only) continue;
  const R = LTR.ROUTES[rk];
  for (const hh of R.solo ? [1] : [1, 4]) for (const [pile, old] of R.legalAid ? [["Cheap", 0], ["Cheap", 1]] : hh === 1 ? [["Cheap", 0], ["Cheap", 1], ["Expensive", 0], ["AI", 0]] : [["Cheap", 0]]) {
    const games = [];
    for (let s = 1; s <= N; s++) {
      const g = new LTR.Game({ seed: s, overrides: old ? { oldRules: true, years: 15 } : {}, players: [{ name: "x", ai: true, route: rk, household: hh, policy: { pile } }] });
      g.headless = true;
      while (g.advance() !== null) {}
      const p = g.players[0], settled = p.settledYear || 0;
      if (!!settled !== past(p)) throw new Error(`seed ${s}, ${rk}: settlement year and stage disagree`);
      games.push({ settled, out: p.out ? FIRST + p.outRound - 1 : 0, removed: p.removed, chose: p.choseLeave || p.wentHome, won: p.won, refugee: p.refugeeRound ? FIRST + p.refugeeRound - 1 : 0, last: g.year() });
    }
    console.log(`\n${R.name} · ${hh > 1 ? "family" : "alone"} · ${R.legalAid ? "legal aid" : pile}${old ? " · OLD RULES" : ""}   (last year of the longest game: ${Math.max(...games.map(x => x.last))})`);
    const row = (label, set, y) => {
      const pc = f => (100 * set.filter(f).length / set.length).toFixed(1).padStart(5) + "%", gone = x => x.out && x.out <= y, done = x => !gone(x) && x.settled && x.settled <= y;
      console.log(`  ${label.padEnd(44)} settled or British ${pc(done)}  still here ${pc(x => !gone(x) && !done(x))}  gone ${pc(gone)}`);
    };
    row("end of 2032", games, 2032); row("end of 2037", games, 2037); row("end of the game", games, 9999);
    // the official asylum figures count only people granted leave, so match them
    if (R.legalAid) for (const y of [2032, 2037]) row(`end of ${y}, only those recognised by then`, games.filter(x => x.refugee && x.refugee <= y), y);
    const all = f => (100 * games.filter(f).length / N).toFixed(1) + "%";
    console.log(`  whole game: British ${all(x => x.won)}, removed ${all(x => x.removed)}, chose to leave ${all(x => x.chose)}, gave up or dropped out ${all(x => x.out && !x.removed && !x.chose)}${R.legalAid ? `, ever recognised ${all(x => x.refugee)}` : ""}`);
  }
}
