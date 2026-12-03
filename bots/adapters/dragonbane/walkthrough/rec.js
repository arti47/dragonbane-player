/* rec.js — the walkthrough recorder. Drives the app in a phone-sized browser, takes a
   screenshot after each step, and writes the step (chapter, title, plain-words text, the rule
   behind it, what it covers) to the walkthrough. Dice are real unless a step sets them
   (`dice`), and then the step says so. Page errors are caught per step and reported. */
const fs = require("fs");
const path = require("path");

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

class Recorder {
  constructor(page, outDir) {
    this.page = page; this.out = outDir;
    this.chapters = []; this.ch = null; this.n = 0;
    this.covered = new Map(); // item -> [step ids]
    this.problems = []; // { step, kind, text }
    this._errs = [];
    page.on("pageerror", (e) => this._errs.push(e.message));
    page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|firebase/i.test(m.text())) this._errs.push("console: " + m.text()); });
    fs.mkdirSync(path.join(outDir, "shots"), { recursive: true });
  }

  chapter(id, title, intro) {
    this.ch = { id, title, intro, file: this.prefix, steps: [] };
    this.chapters.push(this.ch);
    console.log(`\n== ${title}`);
  }

  // One walkthrough step: `do` performs the action(s), then a screenshot is taken.
  async step(title, text, opts = {}) {
    const { rule, cover, dice, do: act, focus, settle = 260, shot = true } = opts;
    await this.clearDice().catch(() => {});
    if (dice) await this.dice(dice);
    this._errs = [];
    let failed = null;
    if (act) { try { await act(); } catch (e) { failed = e.message.split("\n")[0]; } }
    await this.page.waitForTimeout(settle);
    if (focus) { try { await this.page.evaluate((s) => { const n = typeof s === "string" ? document.querySelector(s) : null; if (n) n.scrollIntoView({ block: "center" }); }, focus); await this.page.waitForTimeout(120); } catch (_) {} }
    const id = `${this.prefix || "x"}-${String(++this.n).padStart(3, "0")}`;
    let img = null;
    if (shot) {
      const png = path.join(this.out, "shots", id + ".png");
      await this.page.screenshot({ path: png });
      img = id;
    }
    const st = { id, title, text, rule: rule || "", dice: dice ? describeDice(dice) : "", img, cover: [].concat(cover || []) };
    this.ch.steps.push(st);
    for (const c of st.cover) { if (!this.covered.has(c)) this.covered.set(c, []); this.covered.get(c).push(id); }
    if (failed) this.problem(id, "stall", `${title}: ${failed}`);
    for (const e of this._errs) this.problem(id, "error", e);
    process.stdout.write(failed || this._errs.length ? "!" : ".");
    return st;
  }

  problem(step, kind, text) { this.problems.push({ step, kind, text }); console.log(`\n  ! [${step}] ${kind}: ${text}`); }

  // Mark items covered by the last step without a new screenshot.
  cover(...items) { const st = this.ch.steps[this.ch.steps.length - 1]; for (const c of items.flat()) { st.cover.push(c); if (!this.covered.has(c)) this.covered.set(c, []); this.covered.get(c).push(st.id); } }

  // Set the next dice: [[sides, value], …] in the order the app will roll them. Any other die
  // stays random. The step text says the dice were set.
  async dice(list) {
    await this.page.evaluate(async (q) => {
      const { Dice } = await import("/src/core.js");
      if (!Dice.__orig) Dice.__orig = Dice.d;
      Dice.__q = q.slice();
      Dice.d = function (n) { const i = (Dice.__q || []).findIndex((x) => x[0] === n); if (i >= 0) { const v = Dice.__q.splice(i, 1)[0][1]; if (this._log) this._log.push([n, v]); return v; } return Dice.__orig.call(Dice, n); };
    }, list);
  }
  async clearDice() { await this.page.evaluate(async () => { const { Dice } = await import("/src/core.js"); Dice.__q = []; }); }

  // ---- page helpers ----
  ev(fn, arg) { return this.page.evaluate(fn, arg); }
  async go(route) { await this.page.evaluate((r) => window.__go(r), route); await this.page.waitForTimeout(250); }
  async closeDialogs() { for (let i = 0; i < 6; i++) { const b = await this.page.$(".modal-back .modal-close, .modal-back [data-bot=modal-close]"); if (!b) break; await b.click().catch(() => {}); await this.page.waitForTimeout(120); } }
  // Tap a control by data-bot name (+ optional data-bot-* filters), in the top dialog if one is open.
  async bot(name, where = {}, opts = {}) {
    const ok = await this.page.evaluate(({ name, where, nth }) => {
      const scope = [...document.querySelectorAll(".modal-back")].pop() || document;
      const pool = [...scope.querySelectorAll(`[data-bot="${name}"]`)].concat(scope === document ? [] : [...document.querySelectorAll(`[data-bot="${name}"]`)]);
      const hit = pool.filter((n) => Object.entries(where).every(([k, v]) => (n.dataset["bot" + k[0].toUpperCase() + k.slice(1)] || "") === String(v)) && !n.disabled && n.offsetParent !== null);
      const n = hit[nth || 0]; if (!n) return false; n.scrollIntoView({ block: "center" }); n.click(); return true;
    }, { name, where, nth: opts.nth || 0 });
    if (!ok && !opts.soft) throw new Error(`no control [data-bot=${name}] ${JSON.stringify(where)}`);
    await this.page.waitForTimeout(opts.wait ?? 150);
    return ok;
  }
  // Tap a visible button/link whose text contains `text` (top dialog first).
  async tap(text, opts = {}) {
    const ok = await this.page.evaluate(({ text, sel, exact }) => {
      const scope = [...document.querySelectorAll(".modal-back, .onboard, .coach-bubble")].pop() || document;
      const norm = (s) => s.replace(/\s+/g, " ").trim();
      const find = (root) => [...root.querySelectorAll(sel || "button, a, summary, [role=button], .chip, .tag[data-k]")].filter((n) => n.offsetParent !== null && !n.disabled && (exact ? norm(n.textContent) === text : norm(n.textContent).includes(text)));
      const n = find(scope)[0] || (scope !== document ? find(document)[0] : null);
      if (!n) return false; n.scrollIntoView({ block: "center" }); n.click(); return true;
    }, { text, sel: opts.sel, exact: opts.exact });
    if (!ok && !opts.soft) throw new Error(`no visible control "${text}"`);
    await this.page.waitForTimeout(opts.wait ?? 150);
    return ok;
  }
  async click(sel, opts = {}) { const n = await this.page.$(sel); if (!n) { if (opts.soft) return false; throw new Error(`no element ${sel}`); } await n.scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => {}); await n.click({ timeout: 4000 }).catch(async () => { await n.evaluate((x) => x.click()); }); await this.page.waitForTimeout(opts.wait ?? 150); return true; }
  // Fill the first visible match (top dialog first), quickly; fall back to setting the value.
  async fill(sel, value) {
    const ok = await this.page.evaluate(({ sel, value }) => {
      const scope = [...document.querySelectorAll(".modal-back")].pop();
      const vis = (root) => [...root.querySelectorAll(sel)].filter((n) => n.offsetParent !== null);
      const n = (scope && vis(scope)[0]) || vis(document)[0];
      if (!n) return false;
      n.scrollIntoView({ block: "center" }); n.focus();
      const proto = n.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, "value").set.call(n, String(value));
      n.dispatchEvent(new Event("input", { bubbles: true })); n.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    }, { sel, value });
    if (!ok) throw new Error(`no field ${sel}`);
  }
  has(sel) { return this.page.$(sel).then(Boolean); }
  text(sel) { return this.page.evaluate((s) => { const n = [...document.querySelectorAll(s)].pop(); return n ? n.textContent.replace(/\s+/g, " ").trim() : ""; }, sel); }

  save() {
    const data = { chapters: this.chapters, covered: Object.fromEntries(this.covered), problems: this.problems };
    fs.writeFileSync(path.join(this.out, "walkthrough.json"), JSON.stringify(data, null, 1));
    return data;
  }
}

function describeDice(list) { return list.map(([s, v]) => `D${s} = ${v}`).join(", "); }

module.exports = { Recorder, wait };
