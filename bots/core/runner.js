/* bots/core/runner.js — runs one play mode with seated bots and collects findings.
   Game-neutral: the adapter supplies the screen map, the session script, the rules
   referee and the game's invariants; the core supplies seats, styles, seeded dice,
   the act() wrapper (timing, stall detection, checks after every action) and findings.

   Finding types:
     error        — a JS error or console error on the page
     stall        — a bot could not do what the game asked for (control missing/disabled, no progress)
     rules        — the referee re-worked a result and the app disagreed
     invariant    — something that must always hold did not (HP above max, a lost entry…)
     consistency  — two views of the same thing disagree (fight card vs hero chip…)
     note         — not a failure: something worth a look (logged for the report) */
const path = require("path");
const fs = require("fs");
const { launch, seedScript } = require("./env");
const { Screen } = require("./screen");
const { rng } = require("./rng");
const { STYLES, assignStyles, chooseIntent } = require("./styles");

const FAIL_TYPES = new Set(["error", "stall", "rules", "invariant", "consistency"]);

// A page set up the way the adapter wants it: blocked routes, seeded dice, device storage,
// and page errors collected. (Also used by drive.js, the AI player's driver.)
async function preparePage(browser, adapter, mode, seed, extraInit) {
  const page = await browser.newPage({ viewport: adapter.viewport || { width: 390, height: 844 }, serviceWorkers: "block", reducedMotion: "reduce" });
  if (adapter.blockRoutes) for (const pat of adapter.blockRoutes) await page.route(pat, (rt) => rt.abort());
  await page.addInitScript(seedScript(seed));
  if (extraInit) await page.addInitScript(extraInit);
  if (adapter.initScript) await page.addInitScript(adapter.initScript(mode));
  const pageErrors = [];
  page.on("pageerror", (e) => pageErrors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) pageErrors.push("console: " + m.text()); });
  return { page, pageErrors };
}

// The context an adapter plays through: seated bots with styles, act()/need()/find()/check().
function makeContext({ page, pageErrors, adapter, mode, seed, opts, outDir }) {
  const r = rng(seed);
  const t0 = Date.now();
  const findings = [], timeline = [];
  const seen = new Map();
  let step = 0, shotN = 0;
  const shotDir = path.join(outDir, "shots"); fs.mkdirSync(shotDir, { recursive: true });
  const screen = new Screen(page, adapter.screenMap || {});
  const seats = adapter.seats(mode);                       // [{ role: "player"|"gm", seat }]
  const playerStyles = assignStyles(seats.filter((s) => s.role === "player").length, r);
  let pi = 0;
  const bots = seats.map((s, i) => ({ ...s, id: i, name: s.role === "gm" ? "GM" : `P${s.seat}`, style: s.role === "gm" ? "gm" : playerStyles[pi++], mem: {} }));

  const ctx = {
    page, screen, mode, seed, rng: r, bots, opts, mem: {}, adapter, STYLES,
    style: (bot) => STYLES[bot.style] || null,
    intent: (bot, available) => chooseIntent(bot.style, available, r),
    stepNo: () => step,
    log(bot, text, extra) { timeline.push({ t: Date.now() - t0, step, bot: bot ? bot.name : "—", text, ...(extra || {}) }); },
    async find(type, message, detail, bot) {
      const key = type + "|" + message;
      if (seen.has(key)) { seen.get(key).count++; return; }
      let shot = null;
      if (FAIL_TYPES.has(type) && shotN < 40) { shotN++; const f = path.join(shotDir, `${mode}-${shotN}.png`); shot = (await screen.shot(f)) ? path.relative(outDir, f) : null; }
      const f = { type, message, detail: detail || "", bot: bot ? `${bot.name} (${bot.style})` : "", step, count: 1, shot };
      seen.set(key, f); findings.push(f);
      timeline.push({ t: Date.now() - t0, step, bot: bot ? bot.name : "—", text: `⚑ ${type}: ${message}`, flag: type });
    },
    // One bot action: run it, catch throws, then run the after-action checks.
    async act(bot, label, fn) {
      step++;
      ctx.log(bot, label);
      let res;
      try { res = await fn(); }
      catch (e) { await ctx.find("stall", `${label}: ${e.message.split("\n")[0]}`, e.stack ? e.stack.split("\n").slice(0, 3).join(" ") : "", bot); res = false; }
      await ctx.check(bot, label);
      return res;
    },
    // Tap something the game needs; a missing/disabled control is a stall.
    async need(bot, name, opts, why) {
      const r2 = await screen.tap(name, opts);
      if (!r2.ok) await ctx.find("stall", `${why || "Needed"} "${name}"${opts && opts.where ? " " + JSON.stringify(opts.where) : ""} — ${r2.why}`, "", bot);
      return r2.ok;
    },
    async check(bot, label) {
      while (pageErrors.length) await ctx.find("error", pageErrors.shift(), `after: ${label}`, bot);
      if (adapter.invariants) {
        let out = [];
        try { out = await adapter.invariants(ctx); } catch (e) { out = [{ type: "note", message: "invariant check failed to run: " + e.message }]; }
        for (const v of out) await ctx.find(v.type || "invariant", v.message, v.detail ? `${v.detail} (after: ${label})` : `after: ${label}`, bot);
      }
    },
  };
  return { ctx, findings, timeline, t0, stepCount: () => step };
}

async function runMode({ adapter, mode, seed, opts, baseUrl, browser, outDir }) {
  const { page, pageErrors } = await preparePage(browser, adapter, mode, seed);
  const { ctx, findings, timeline, t0, stepCount } = makeContext({ page, pageErrors, adapter, mode, seed, opts, outDir });
  const { bots } = ctx;

  let crashed = null;
  try {
    await page.goto(baseUrl + (adapter.entry || "/index.html"), { waitUntil: "networkidle" });
    await page.waitForTimeout(300);
    await adapter.setup(ctx);
    for (let s = 0; s < opts.sessions; s++) {
      ctx.mem.session = s + 1;
      await adapter.playSession(ctx, s);
    }
    if (adapter.finish) await adapter.finish(ctx);
  } catch (e) {
    crashed = e;
    await ctx.find("stall", "Run stopped: " + e.message.split("\n")[0], (e.stack || "").split("\n").slice(0, 4).join(" "));
  }
  await ctx.check(null, "end of run");
  const story = adapter.story ? await adapter.story(ctx).catch(() => []) : [];
  await page.close();
  const fails = findings.filter((f) => FAIL_TYPES.has(f.type));
  return { mode, seed, label: adapter.modeLabel ? adapter.modeLabel(mode) : mode, bots: bots.map((b) => ({ name: b.name, role: b.role, style: b.style, hero: b.mem.heroName || "", made: b.mem.madeBy || "" })), findings, fails: fails.length, pass: !fails.length && !crashed, ms: Date.now() - t0, steps: stepCount(), timeline, story, stats: ctx.mem.stats || {} };
}

// Run several modes (one fresh page each, up to `parallel` at once) and return results in mode order.
async function runAll({ adapter, modes, seedFor, opts, baseUrl, outDir, onMode, parallel = 1 }) {
  const browser = await launch();
  const results = new Array(modes.length);
  let next = 0;
  const worker = async () => {
    while (next < modes.length) {
      const i = next++;
      const res = await runMode({ adapter, mode: modes[i], seed: seedFor(modes[i]), opts, baseUrl, browser, outDir });
      results[i] = res;
      if (onMode) onMode(res);
    }
  };
  try { await Promise.all(Array.from({ length: Math.max(1, Math.min(parallel, modes.length)) }, worker)); }
  finally { await browser.close(); }
  return results;
}

module.exports = { runMode, runAll, preparePage, makeContext, FAIL_TYPES };
