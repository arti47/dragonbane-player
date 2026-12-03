/* run.js — plays the full solo walkthrough and writes it out.
     npm run walkthrough                    every chapter, then the page
     npm run walkthrough -- 03 05           only these chapters (by number prefix)
   Out: bots/walkthrough-out/ (gitignored): walkthrough.json, shots/*.png, then build.js
   turns them into the published page (site/). Phone viewport, dark theme, a fresh device. */
const fs = require("fs");
const path = require("path");
const root = path.resolve(__dirname, "../../../..");
const serve = require(path.join(root, "tests/serve"));
const { launch } = require(path.join(root, "tests/browser"));
const { Recorder } = require("./rec");

const OUT = path.join(root, "bots/walkthrough-out");

(async () => {
  const only = process.argv.slice(2);
  const files = fs.readdirSync(path.join(__dirname, "chapters")).filter((f) => /^\d\d-.*\.js$/.test(f)).sort();
  const pick = only.length ? files.filter((f) => only.some((o) => f.startsWith(o))) : files;
  if (!only.length) fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });

  const { server, url } = await serve.start(root);
  const browser = await launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1.5, serviceWorkers: "block", colorScheme: "dark", reducedMotion: "reduce" });
  const page = await ctx.newPage();
  await page.route("**/firebasejs/**", (r) => r.abort());
  await page.addInitScript(() => { window.__go = (r) => document.dispatchEvent(new CustomEvent("db:go", { detail: r })); });
  await page.addInitScript(() => { try { if (!localStorage.getItem("dragonbane.theme")) localStorage.setItem("dragonbane.theme", "dark"); } catch (_) {} });
  const rec = new Recorder(page, OUT);
  const shared = { url, root, mem: {} };
  // Chapters after the first keep the device (heroes, settings) the earlier ones built up.
  // A partial run starts from the device as the chapter before it left it.
  const prev = files.filter((f) => f < pick[0]).pop();
  const statePath = prev ? path.join(OUT, "state", prev.slice(0, 2) + ".json") : null;
  if (only.length && statePath && fs.existsSync(statePath)) {
    const st = JSON.parse(fs.readFileSync(statePath, "utf8"));
    shared.mem = st.mem || {};
    await page.addInitScript((ls) => { if (!sessionStorage.getItem("__restored")) { for (const [k, v] of Object.entries(ls)) localStorage.setItem(k, v); sessionStorage.setItem("__restored", "1"); } }, st.ls || {});
  }
  await page.goto(url + "/index.html", { waitUntil: "load" });
  await page.waitForTimeout(600);

  const t0 = Date.now();
  for (const f of pick) {
    const ch = require(path.join(__dirname, "chapters", f));
    rec.prefix = f.slice(0, 2); rec.n = 0;
    const from = rec.chapters.length, p0 = rec.problems.length;
    fs.readdirSync(path.join(OUT, "shots")).filter((x) => x.startsWith(rec.prefix + "-")).forEach((x) => fs.unlinkSync(path.join(OUT, "shots", x)));
    try { await ch(rec, shared); }
    catch (e) { rec.problem("chapter " + f, "crash", e.stack.split("\n").slice(0, 4).join(" | ")); }
    await rec.closeDialogs().catch(() => {});
    const ls = await page.evaluate(() => Object.fromEntries(Object.keys(localStorage).map((k) => [k, localStorage.getItem(k)])));
    fs.mkdirSync(path.join(OUT, "state"), { recursive: true });
    fs.writeFileSync(path.join(OUT, "state", rec.prefix + ".json"), JSON.stringify({ ls, mem: shared.mem }));
    // One file per chapter, so a partial run replaces only its own chapters.
    const mine = rec.chapters.slice(from);
    const cov = {}; for (const c of mine) for (const st of c.steps) for (const k of st.cover) (cov[k] = cov[k] || []).push(st.id);
    fs.mkdirSync(path.join(OUT, "chapters"), { recursive: true });
    fs.writeFileSync(path.join(OUT, "chapters", f.replace(/\.js$/, ".json")), JSON.stringify({ file: f, chapters: mine, covered: cov, problems: rec.problems.slice(p0) }, null, 1));
  }
  console.log(`\n\n${rec.chapters.reduce((n, c) => n + c.steps.length, 0)} steps in ${Math.round((Date.now() - t0) / 1000)}s · ${rec.problems.length} problems`);
  for (const p of rec.problems) console.log(`  [${p.step}] ${p.kind}: ${p.text}`);
  await browser.close(); server.close();
})();
