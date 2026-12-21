// Route simulation: computer players play alone, using the game's own choices, and the results are tallied by route and lawyer.
// Use it to see how a rule change moves the odds. Run from the repository folder:
//   node tests/simulate.js [games per cell] [household]     e.g. node tests/simulate.js 3000 1
// household: 1 = alone (default), 4 = with family. Same seeds every run, so before/after comparisons are like for like.
"use strict";
const path = require("path");
const LTR = require(process.env.ENGINE ? path.resolve(process.env.ENGINE) : path.join(__dirname, "..", "src", "engine.js"));

const N = parseInt(process.argv[2] || "3000", 10);
const HH = parseInt(process.argv[3] || "1", 10);
const piles = ["Cheap", "Expensive", "AI"];
const pct = (a, b) => (b ? (100 * a / b).toFixed(1) : "-").padStart(6) + "%";

console.log(`Simulation: ${N} single-player games per route and lawyer, household ${HH}. British / gave up or left / removed / still waiting; median paid to lawyers.`);
for (const rk of Object.keys(LTR.ROUTES)) {
  const R = LTR.ROUTES[rk];
  for (const pile of piles) {
    if (R.legalAid && pile !== "Cheap") continue; // asylum always has a legal aid lawyer
    let won = 0, out = 0, removed = 0, waiting = 0; const law = [];
    for (let s = 1; s <= N; s++) {
      const g = new LTR.Game({ seed: s, players: [{ name: "x", ai: true, route: rk, household: HH, policy: { pile } }] });
      g.headless = true;
      while (g.advance() !== null) {}
      const p = g.players[0];
      if (p.won) won++; else if (p.removed) removed++; else if (p.out) out++; else waiting++;
      law.push(p.stats.paidLaw);
    }
    law.sort((a, b) => a - b);
    const med = "£" + Math.round(law[Math.floor(law.length / 2)] * 1000).toLocaleString("en-GB");
    console.log(`${(R.name + " · " + (R.legalAid ? "Legal aid" : pile)).padEnd(42)} ${pct(won, N)} ${pct(out, N)} ${pct(removed, N)} ${pct(waiting, N)}   ${med}`);
  }
}
