#!/usr/bin/env node
/* bots/drive.js — the AI player's driver: one beat per call, state on disk between calls.
   A person (or the solo-rpg-playtester agent) presses controls by their VISIBLE LABEL; the
   game state is printed the way a player sees it. Built on the bot core, so it works for any
   mode the adapter offers — solo, or a seated table on one device (pass-and-play).

     node bots/drive.js new <mode> [seed]     fresh table: heroes made (wizard / pre-made / quick by seat), land on the story
     node bots/drive.js state                 what a player can see now
     node bots/drive.js screen <hero|fight|story|gm|book|adventure>
     node bots/drive.js as "<hero name>"      switch who is playing (pass-and-play seat change)
     node bots/drive.js do "<label>" …         press the visible control with this label (dialogs first)
     node bots/drive.js choose "<option>"      pick an option in the open dialog's (or screen's) picker
     node bots/drive.js type "<text>"          fill the first empty text field (dialog first)
     node bots/drive.js write "<prose>"        add a line to the story (Note)
     node bots/drive.js journal                the whole story, oldest first
   Steps chain in one call: do "Fight" choose "Fox (HP 6)" do "Start the fight".
   State: bots/.drive/state.json (device storage + mode + seed). */
const fs = require("fs");
const path = require("path");
const { serve, launch } = require("./core/env");
const { preparePage, makeContext } = require("./core/runner");

const DIR = path.join(__dirname, ".drive");
const FILE = path.join(DIR, "state.json");
const load = () => { try { return JSON.parse(fs.readFileSync(FILE, "utf8")); } catch (_) { return null; } };
const save = (s) => { fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(FILE, JSON.stringify(s)); };

// Press / pick / fill by visible text — in the top dialog first, then the screen.
const PAGE_HELPERS = `
window.__drv = {
  vis: (e) => e && e.getClientRects().length && !e.closest("[hidden]"),
  scope() { const ms = [...document.querySelectorAll(".modal-card")].filter(this.vis); return ms.length ? ms[ms.length - 1] : document; },
  label: (e) => (e.getAttribute("aria-label") || e.textContent || e.value || "").replace(/\\s+/g, " ").trim(),
  controls(root) { return [...root.querySelectorAll("button, a[href], [role=button], summary, input[type=checkbox], [role=tab]")].filter((e) => this.vis(e)); },
  press(text) {
    const want = text.toLowerCase();
    for (const root of [this.scope(), document]) {
      const cs = this.controls(root).filter((e) => !e.disabled);
      const hit = cs.find((e) => this.label(e).toLowerCase() === want) || cs.find((e) => this.label(e).toLowerCase().startsWith(want)) || cs.find((e) => this.label(e).toLowerCase().includes(want));
      if (hit) { hit.scrollIntoView({ block: "center" }); hit.click(); return "pressed: " + this.label(hit).slice(0, 60); }
    }
    const off = [...document.querySelectorAll("button")].filter((e) => this.vis(e) && e.disabled && this.label(e).toLowerCase().includes(want));
    return off.length ? "DISABLED: " + this.label(off[0]).slice(0, 60) : "NOT FOUND: " + text;
  },
  choose(text) {
    const want = text.toLowerCase();
    for (const root of [this.scope(), document]) for (const s of [...root.querySelectorAll("select")].filter((e) => this.vis(e))) {
      const o = [...s.options].find((x) => x.textContent.trim().toLowerCase() === want) || [...s.options].find((x) => x.textContent.toLowerCase().includes(want));
      if (o) { s.value = o.value; s.dispatchEvent(new Event("change", { bubbles: true })); return "chose: " + o.textContent.trim(); }
    }
    return this.press(text);
  },
  type(text) {
    for (const root of [this.scope(), document]) {
      const f = [...root.querySelectorAll("input[type=text], input:not([type]), input[type=number], textarea")].filter((e) => this.vis(e));
      const t = f.find((e) => !e.value) || f[0];
      if (t) { t.value = text; t.dispatchEvent(new Event("input", { bubbles: true })); t.dispatchEvent(new Event("change", { bubbles: true })); return "typed into: " + (t.placeholder || t.id || "field"); }
    }
    return "NO TEXT FIELD";
  },
  state() {
    const q = (s) => document.querySelector(s), d = (e, k) => e && e.dataset[k];
    const out = [];
    out.push("SCREEN: " + (d(q("#screen"), "route") || "?"));
    const v = q("[data-bot=hero-vitals]"); if (v && v.dataset.botName) out.push(\`PLAYING AS: \${v.dataset.botName} — HP \${v.dataset.botHp}/\${v.dataset.botHpmax} · WP \${v.dataset.botWp}/\${v.dataset.botWpmax}\`);
    const c = q("[data-bot=clock]"); if (c) out.push("CLOCK: " + c.textContent.replace(/\\s+/g, " ").trim());
    const sc = q("[data-bot=scene]"); if (sc) out.push("SCENE: " + (sc.dataset.botPlace || "(none)"));
    const heroes = [...document.querySelectorAll("[data-bot=hero-card]")].map((h) => \`\${h.dataset.botName} HP \${h.dataset.botHp}\`); if (heroes.length) out.push("HEROES: " + heroes.join(" · "));
    const f = q("[data-bot=fight-card]");
    if (f) out.push("FIGHT round " + f.dataset.botRound + ": " + [...f.querySelectorAll("[data-bot=fighter]")].map((x) => \`\${x.dataset.botNow ? "▶ " : ""}\${x.dataset.botName} \${x.dataset.botHp}/\${x.dataset.botMax}\${x.dataset.botDone ? " (done)" : ""}\`).join(" · "));
    const feed = [...document.querySelectorAll("[data-bot=feed-entry]")].slice(-6).map((e) => "  · " + e.textContent.replace(/\\s+/g, " ").trim().slice(0, 140));
    if (feed.length) out.push("STORY (latest, oldest first):", ...feed);
    const toasts = [...document.querySelectorAll(".toast")].map((t) => t.textContent.trim()); if (toasts.length) out.push("NOTICE: " + toasts.join(" | "));
    const ms = [...document.querySelectorAll(".modal-card")].filter((e) => this.vis(e));
    if (ms.length) {
      const m = ms[ms.length - 1];
      out.push("DIALOG: " + (m.querySelector("h3") || {}).textContent);
      const txt = (m.querySelector(".modal-body") || m).innerText.replace(/\\n{2,}/g, "\\n").trim().split("\\n").slice(0, 14).map((l) => "  " + l.slice(0, 140));
      out.push(...txt);
      for (const s of [...m.querySelectorAll("select")].filter((e) => this.vis(e))) out.push("  PICKER: " + [...s.options].map((o) => o.textContent.trim()).slice(0, 30).join(" | "));
      out.push("  CONTROLS: " + this.controls(m).map((e) => (e.disabled ? "(" : "[") + this.label(e).slice(0, 40) + (e.disabled ? ")" : "]")).join(" "));
    } else {
      out.push("CONTROLS: " + this.controls(q("#screen")).filter((e) => !e.closest(".modal-card")).map((e) => (e.disabled ? "(" : "[") + this.label(e).slice(0, 40) + (e.disabled ? ")" : "]")).slice(0, 60).join(" "));
      for (const s of [...q("#screen").querySelectorAll("select")].filter((e) => this.vis(e))) out.push("PICKER: " + [...s.options].map((o) => o.textContent.trim()).slice(0, 20).join(" | "));
      const nav = [...document.querySelectorAll("#app-nav button")].map((b) => b.textContent.trim()).join(" · "); out.push("TABS: " + nav);
    }
    return out.join("\\n");
  },
};`;

async function main(argv) {
  const adapter = require("./adapters/" + (process.env.BOTS_GAME || "dragonbane"));
  const cmd = argv[0];
  if (!cmd || cmd === "help") { console.log(fs.readFileSync(__filename, "utf8").split("*/")[0]); return 0; }
  let st = load();
  if (cmd === "new") {
    const mode = argv[1] || "solo", seed = parseInt(argv[2] || "1", 10);
    if (!adapter.modes.includes(mode)) { console.error("Modes: " + adapter.modes.join(", ")); return 2; }
    st = { mode, seed, n: 0, storage: null };
  }
  if (!st) { console.error("No table yet: node bots/drive.js new <mode> [seed]"); return 2; }
  const { server, url } = await serve(path.resolve(__dirname, adapter.appRoot));
  const browser = await launch();
  let code = 0;
  try {
    st.n++;
    const restore = st.storage ? `(() => { if (sessionStorage.getItem("drv.restored")) return; sessionStorage.setItem("drv.restored", "1"); const s = ${JSON.stringify(st.storage)}; localStorage.clear(); for (const k in s) localStorage.setItem(k, s[k]); })();` : null;
    // Each call gets its own dice stream (seed + call number) so a replayed beat rolls the same.
    const { page, pageErrors } = await preparePage(browser, adapter, st.mode, st.seed * 1000 + st.n, restore);
    await page.addInitScript(PAGE_HELPERS);
    await page.goto(url + (adapter.entry || "/index.html"), { waitUntil: "networkidle" });
    await page.waitForTimeout(300);
    const say = (s) => console.log(s);
    // Pick up where the last call left off (the app itself reopens on Heroes or the story).
    if (cmd !== "new" && st.route && ["adventure", "gm", "party", "rules", "about"].includes(st.route)) {
      await page.evaluate((r) => document.dispatchEvent(new CustomEvent("db:go", { detail: r })), st.route); await page.waitForTimeout(250);
    }
    if (cmd === "new") {
      const { ctx, findings } = makeContext({ devices: [{ name: "device", page, pageErrors }], adapter, mode: st.mode, seed: st.seed, opts: adapter.quick, outDir: DIR });
      await adapter.setup(ctx);
      say(`New ${adapter.modeLabel(st.mode)} table (seed ${st.seed}). Seats: ` + ctx.bots.map((b) => `${b.name}${b.mem.heroName ? " = " + b.mem.heroName : ""}`).join(", "));
      findings.filter((f) => f.type !== "note").forEach((f) => say(`⚑ ${f.type}: ${f.message}`));
    } else {
      const steps = argv;
      for (let i = 0; i < steps.length; i++) {
        const verb = steps[i], arg = steps[i + 1];
        if (["do", "choose", "type", "write", "as", "screen"].includes(verb)) i++;
        if (verb === "do") say(await page.evaluate((t) => window.__drv.press(t), arg));
        else if (verb === "choose") say(await page.evaluate((t) => window.__drv.choose(t), arg));
        else if (verb === "type") say(await page.evaluate((t) => window.__drv.type(t), arg));
        else if (verb === "write") { say(await page.evaluate(() => window.__drv.press("Note"))); await page.waitForTimeout(150); say(await page.evaluate((t) => window.__drv.type(t), arg)); say(await page.evaluate(() => window.__drv.press("Add to the story"))); }
        else if (verb === "as") { say(await page.evaluate((t) => { const s = document.querySelector("[data-bot=hero-select]"); if (!s) return "no 'Playing as' picker here (go to the story)"; const o = [...s.options].find((x) => x.textContent.trim() === t); if (!o) return "NOT FOUND: " + t; s.value = o.value; s.dispatchEvent(new Event("change", { bubbles: true })); return "playing as " + t; }, arg)); }
        else if (verb === "screen") { const map = { hero: "Hero", fight: "Fight", story: "Story", book: "Book", adventure: "Story", gm: "Story" }; say(await page.evaluate((t) => window.__drv.press(t), map[arg] || arg)); if (arg === "gm" || arg === "adventure") { await page.waitForTimeout(200); say(await page.evaluate((t) => window.__drv.press(t), arg === "gm" ? "GM" : "Adventure")); } }
        else if (verb === "journal") { say((await page.evaluate(() => [...document.querySelectorAll("[data-bot=feed-entry]")].map((e) => "· " + e.textContent.replace(/\s+/g, " ").trim()).join("\n"))) || "(go to the story first: screen story)"); }
        else if (verb !== "state") { say("Unknown step: " + verb); code = 2; }
        await page.waitForTimeout(250);
      }
    }
    await page.waitForTimeout(200);
    say("\n" + (await page.evaluate(() => window.__drv.state())));
    if (pageErrors.length) { say("\n⚑ JS ERRORS: " + pageErrors.join(" | ")); code = 1; }
    st.route = await page.evaluate(() => document.querySelector("#screen").dataset.route);
    st.storage = await page.evaluate(() => { const o = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); o[k] = localStorage.getItem(k); } return o; });
    save(st);
  } finally { await browser.close(); server.close(); }
  return code;
}

main(process.argv.slice(2)).then((c) => process.exit(c)).catch((e) => { console.error("FATAL", e.stack || e.message); process.exit(2); });
