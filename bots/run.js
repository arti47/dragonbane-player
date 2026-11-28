#!/usr/bin/env node
/* bots/run.js — play the app with bots and write a report.
     npm run bots                         full campaigns, every mode, fresh seeds
     npm run bots -- --quick              one short session per mode, fixed seeds (what npm test runs)
     npm run bots -- --modes solo,p3-gm   only these modes
     npm run bots -- --seed 1234          replay: the same seed gives the same game
     npm run bots -- --base 757277571     replay a whole run (every mode's seed derives from the base the report prints)
     npm run bots -- --sessions 5         campaign length (sessions in a row, heroes carried over)
     npm run bots -- --game dragonbane    which adapter (bots/adapters/<game>)
     npm run bots -- --parallel 4         modes played at once (default 4 quick, 2 full)
     npm run bots -- --modes p3-gm-tabs   a phone each: one browser tab per seat, synced through a stand-in Firebase
     npm run bots -- --tabs               only the phone-each modes
     npm run bots -- --latency 200,600    network delay for the synced modes, in ms (min,max)
     npm run bots -- --no-offline         don't drop a phone off the network mid-scene
   Report: bots/reports/latest/index.html (+ results.json). Exit code 1 if any mode fails. */
const path = require("path");
const fs = require("fs");
const { serve } = require("./core/env");
const { runAll } = require("./core/runner");
const report = require("./core/report");

function args(argv) {
  const a = { quick: false, modes: null, seed: null, sessions: null, game: "dragonbane", out: null, quiet: false, parallel: null, base: null, tabs: false, latency: null, offline: true };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i], v = argv[i + 1];
    if (k === "--quick") a.quick = true;
    else if (k === "--quiet") a.quiet = true;
    else if (k === "--modes") { a.modes = v.split(","); i++; }
    else if (k === "--seed") { a.seed = parseInt(v, 10); i++; }
    else if (k === "--sessions") { a.sessions = parseInt(v, 10); i++; }
    else if (k === "--game") { a.game = v; i++; }
    else if (k === "--out") { a.out = v; i++; }
    else if (k === "--parallel") { a.parallel = parseInt(v, 10); i++; }
    else if (k === "--base") { a.base = parseInt(v, 10); i++; }
    else if (k === "--tabs") a.tabs = true;
    else if (k === "--no-offline") a.offline = false;
    else if (k === "--latency") { a.latency = v.split(",").map(Number); if (a.latency.length === 1) a.latency.push(a.latency[0]); i++; }
  }
  return a;
}

async function main(argv = process.argv.slice(2)) {
  const a = args(argv);
  const adapter = require(`./adapters/${a.game}`);
  const modes = a.modes || (a.tabs ? adapter.modes.filter((m) => adapter.network && adapter.network(m)) : a.quick && adapter.quickModes ? adapter.quickModes : adapter.modes);
  const bad = modes.filter((m) => !adapter.modes.includes(m));
  if (bad.length) { console.error(`Unknown mode(s): ${bad.join(", ")}. Modes: ${adapter.modes.join(", ")}`); process.exit(2); }
  // Fixed seeds in quick runs (stable gate); fresh seeds otherwise. --seed pins every mode.
  const base = a.seed ?? a.base ?? (a.quick ? 1000 : Math.floor(Math.random() * 1e9));
  const seedFor = (m) => (a.seed != null ? a.seed : base + adapter.modes.indexOf(m) * 7919);
  const opts = { quick: a.quick, ...(a.quick ? adapter.quick : adapter.full) };
  if (a.sessions) opts.sessions = a.sessions;
  if (a.latency) opts.latency = a.latency;
  if (!a.offline) opts.offline = false;
  const outDir = path.resolve(a.out || path.join(__dirname, "reports", "latest"));
  fs.rmSync(outDir, { recursive: true, force: true });
  const { server, url } = await serve(path.resolve(__dirname, adapter.appRoot));
  let results;
  try {
    results = await runAll({ adapter, modes, seedFor, opts, baseUrl: url, outDir, parallel: a.parallel || (a.quick ? 4 : 2), onMode: (r) => { if (!a.quiet) console.log(`  … ${r.mode}: ${r.pass ? "pass" : "FAIL"} (${(r.ms / 1000).toFixed(1)}s)`); } });
  } finally { server.close(); }
  const file = report.write(results, outDir, { game: adapter.name, title: `${adapter.name} bot run`, cmd: "npm run bots --" });
  if (!a.quiet) {
    console.log(report.terminal(results, { game: adapter.name, seedNote: a.seed != null ? `seed ${a.seed}` : a.quick ? "fixed seeds" : `seeds from base ${base} (replay: --base ${base})` }));
    console.log(`Report: ${path.relative(process.cwd(), file)}`);
  }
  return { results, file };
}

module.exports = { main };
if (require.main === module) main().then(({ results }) => process.exit(results.every((r) => r.pass) ? 0 : 1)).catch((e) => { console.error("FATAL", e.stack || e.message); process.exit(2); });
