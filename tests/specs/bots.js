/* bots.js — the quick bot set: every play mode (solo; 2–4 players with a GM bot and
   GM-less with the oracle) plays one short session with fixed seeds through the real UI.
   Any JS error, stall, rules mismatch, broken invariant or disagreeing view fails here.
   Full campaigns + fresh seeds: npm run bots (the play-bots package). Report: bots/reports/latest/index.html. */
const { main } = require("play-bots/lib/run");
module.exports = {
  name: "bots",
  async run({ t }) {
    const { results } = await main(["--quick", "--quiet"]);
    for (const r of results) {
      t.ok(`${r.mode}: ${r.steps} bot actions played`, r.steps > 10);
      t.ok(`${r.mode}: clean${r.pass ? "" : " — " + r.findings.filter((f) => f.type !== "note").map((f) => `${f.type}: ${f.message}`).slice(0, 3).join(" · ")} (seed ${r.seed})`, r.pass);
    }
  },
};
