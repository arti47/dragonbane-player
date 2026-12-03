/* lib.js — walkthrough flows shared by the chapters: building a hero in the wizard, opening a
   hero's sheet, switching the hero you play, reading the game data. Each flow records steps. */
const fs = require("fs");
const path = require("path");
const vm = require("vm");

// The rules data, read the same way the app reads it (for captions and loops).
function loadData(root) {
  const ctx = { window: {} }; ctx.window = ctx; vm.createContext(ctx);
  const files = ["data.js", "data-magic.js", "data-solo.js", "data-monsters.js", "data-npcs.js", "data-pregens.js"];
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(root, f), "utf8") +
    "\n;this.__M=typeof DRAGONBANE_MONSTERS!=='undefined'?DRAGONBANE_MONSTERS:this.__M;this.__N=typeof DRAGONBANE_NPCS!=='undefined'?DRAGONBANE_NPCS:this.__N;this.__P=typeof DRAGONBANE_PREGENS!=='undefined'?DRAGONBANE_PREGENS:this.__P;this.__S=typeof DRAGONBANE_SOLO!=='undefined'?DRAGONBANE_SOLO:this.__S;this.__X=typeof DRAGONBANE_MAGIC!=='undefined'?DRAGONBANE_MAGIC:this.__X;", ctx);
  return { D: ctx.DRAGONBANE || ctx.window.DRAGONBANE, M: ctx.__X, S: ctx.__S, monsters: ctx.__M, npcs: ctx.__N, pregens: ctx.__P };
}

const lower = (s) => String(s || "").toLowerCase();

// Build a hero in the wizard, one screenshot per step. spec: { kin, profession, age, school,
// harmonism, order: [attr…], skills: [name…], heroic: [name…], spells: { tricks, known }, gear, name,
// appearance, weakness, memento }
async function buildHero(rec, data, spec, opts = {}) {
  const { D } = data;
  const kin = D.kin.find((k) => k.key === spec.kin), prof = D.professions.find((p) => p.key === spec.profession), age = D.ages.find((a) => a.key === spec.age);
  const tag = `${kin.name} ${prof.name}`;
  if (!opts.started) await rec.step(`Start the wizard`, `On the Hero tab, tap **Build** to make a hero step by step. Ten short questions; the app checks every rule as you go.`, {
    do: async () => { await rec.go("home"); await rec.bot("build-hero"); }, cover: ["screen:wizard"] });
  // Attributes
  await rec.step(`Roll attributes`, `Tap **Roll attributes**. The app rolls 4D6 six times and drops the lowest die of each, so every score is 3–18. The little dice show each roll with the dropped die struck out.`, {
    rule: "Attributes: roll 4D6, drop the lowest, six times (3–18).", do: () => rec.bot("wiz-roll"), cover: ["rule:attributes-4d6"] });
  const vals = await rec.ev(() => [...document.querySelectorAll("[data-bot=wiz-rolled]")].map((n) => ({ i: n.dataset.botI, v: +n.dataset.botValue })).sort((a, b) => b.v - a.v));
  const order = spec.order || [prof.keyAttribute, "CON", "AGL", "WIL", "INT", "STR", "CHA"].filter((k, i, a) => k && a.indexOf(k) === i);
  await rec.step(`Assign each score`, `Tap a rolled value, then tap the attribute it should go to. ${tag}: the best score goes to **${order[0]}** (the ${prof.name}'s key attribute), then ${order.slice(1, 3).join(", ")}.`, {
    rule: "Each rolled value is placed on one attribute.",
    do: async () => { for (let k = 0; k < 6; k++) { await rec.bot("wiz-rolled", { i: vals[k].i }, { wait: 40 }); await rec.bot("wiz-slot", { attr: order[k] }, { wait: 40 }); } } });
  await rec.step(`Attributes done`, `Tap **Next**.`, { do: () => rec.bot("wiz-next"), shot: false });
  // Kin
  await rec.step(`Choose your kin: ${kin.name}`, `Pick **${kin.name}**. Kin sets your base movement (${kin.movement} m) and gives an innate ability: ${kin.abilities.map((a) => `**${a.name}**${a.wp ? ` (${a.wp} WP)` : ""} — ${a.text}`).join(" ")}`, {
    rule: "Kin: base movement + innate ability.", do: () => rec.bot("wiz-card", { group: "kin", key: kin.key }), cover: [`kin:${kin.name}`, ...kin.abilities.map((a) => `kin-ability:${a.name}`)] });
  await rec.bot("wiz-next");
  // Profession
  await rec.step(`Choose your profession: ${prof.name}`, `Pick **${prof.name}**. Key attribute ${prof.keyAttribute}. Its eight profession skills: ${prof.skills ? prof.skills.join(", ") : "(by magic school)"}.${prof.heroicAbilities && prof.heroicAbilities.length ? ` Starting heroic ability: ${prof.heroicAbilities.join(" or ")}.` : ""}`, {
    rule: "Profession: key attribute, 8 profession skills, a starting heroic ability (mages get magic instead).",
    do: async () => { await rec.bot("wiz-card", { group: "profession", key: prof.key }); if (spec.school) await rec.bot("wiz-card", { group: "school", key: spec.school }); if (spec.harmonism) await rec.ev(() => { const t = [...document.querySelectorAll("button.toggle")].find((b) => /Harmonism/.test(b.closest(".panel")?.textContent || "")); if (t) t.click(); }); }, cover: [`profession:${prof.name}`, ...(spec.school ? [`school-start:${spec.school}`] : [])] });
  await rec.bot("wiz-next");
  // Age
  const mods = Object.entries(age.mods || {}).map(([k, v]) => `${k} ${v > 0 ? "+" : ""}${v}`).join(", ") || "no changes";
  await rec.step(`Choose your age: ${age.name}`, `Pick **${age.name}**: attributes ${mods}; you train ${age.trainedSkills} skills, at least ${age.fromProfession} from your profession.`, {
    rule: "Age: attribute modifiers and the number of trained skills (Young 8, Adult 10, Old 12).", do: () => rec.bot("wiz-card", { group: "age", key: age.key }), cover: [`age:${age.name}`] });
  await rec.bot("wiz-next");
  // Skills
  await rec.step(`Choose trained skills`, `Tap skills to train them. A trained skill starts at **twice** its base chance. The counter shows how many you have and how many come from your profession.`, {
    rule: "Trained skill = 2 × base chance; base chance comes from the governing attribute (3–7).",
    do: async () => {
      const want = spec.skills || [];
      for (const n of want) await rec.bot("wiz-skill", { name: n }, { soft: true, wait: 30 });
      for (let k = 0; k < 30; k++) {
        const c = await rec.ev(() => { const n = document.querySelector("[data-bot=wiz-skill-count]"); return n ? { t: +n.dataset.botTotal, need: +n.dataset.botNeed, prof: +n.dataset.botProf } : null; });
        if (!c || (c.t === c.need && c.prof >= 6)) break;
        const chips = await rec.ev(() => [...document.querySelectorAll("[data-bot=wiz-skill]")].map((n) => ({ name: n.dataset.botName, prof: n.dataset.botProf === "1", on: n.dataset.botOn === "1", locked: n.dataset.botLocked === "1" })));
        const pick = chips.find((x) => !x.on && !x.locked && (c.prof < 6 ? x.prof : true));
        if (!pick) break;
        await rec.bot("wiz-skill", { name: pick.name }, { wait: 30 });
      }
    }, cover: ["rule:trained-skills"] });
  await rec.bot("wiz-next");
  // Magic or heroic
  const st = () => rec.ev(() => (document.querySelector("[data-bot=wizard]") || {}).dataset?.botStep);
  const doMagic = async () => {
    await rec.step(`Choose your magic`, `A mage starts with **3 magic tricks** and **3 rank-1 spells** from their school or General Magic, written in their grimoire.`, {
      rule: "Mage start: 3 tricks + 3 rank-1 spells.", do: async () => {
        for (const b of ["tricks", "known"]) {
          const chips = await rec.ev((b) => [...document.querySelectorAll(`[data-bot=wiz-spell][data-bot-bucket=${b}]`)].map((n) => n.dataset.botName), b);
          const want = (spec.spells && spec.spells[b]) || [];
          const picks = want.filter((n) => chips.includes(n)).concat(chips.filter((n) => !want.includes(n))).slice(0, 3);
          for (const n of picks) await rec.bot("wiz-spell", { bucket: b, name: n }, { wait: 30 });
        }
      }, cover: ["rule:mage-start"] });
    await rec.bot("wiz-next");
  };
  const doHeroic = async () => {
    const solo = await rec.ev(() => JSON.parse(localStorage.getItem("dragonbane.settings") || "{}").soloMode);
    await rec.step(`Choose a heroic ability`, `Your profession gives one heroic ability.${solo ? " In **Solo** play you also get **one extra** free heroic ability (including the solo-only ones, Army of One and Sole Survivor)." : ""}`, {
      rule: solo ? "Solo: one extra heroic ability at creation." : "One starting heroic ability from the profession.",
      do: async () => {
        const cards = await rec.ev(() => [...document.querySelectorAll("[data-bot=wiz-card][data-bot-group=heroic]")].map((n) => ({ key: n.dataset.botKey, sel: n.dataset.botSel === "1" })));
        const want = (spec.heroic || []).filter((n) => cards.some((c) => c.key === n));
        for (const c of cards) if (c.sel && !want.includes(c.key) && want.length) await rec.bot("wiz-card", { group: "heroic", key: c.key }, { wait: 40 });
        for (const n of want) { const c = cards.find((x) => x.key === n); if (c && !c.sel) await rec.bot("wiz-card", { group: "heroic", key: n }, { wait: 40 }); }
        // Fill any picks still open (Solo: two) with the first unpicked abilities.
        for (let k = 0; k < 3; k++) {
          const st = await rec.ev(() => { const m = (document.querySelector("#wiz-body")?.textContent || "").match(/\((\d+)\s*\/\s*(\d+)\)/); return m ? { n: +m[1], cap: +m[2] } : null; });
          if (!st || st.n >= st.cap) break;
          const next = (await rec.ev(() => [...document.querySelectorAll("[data-bot=wiz-card][data-bot-group=heroic]")].filter((n) => n.dataset.botSel !== "1").map((n) => n.dataset.botKey)))[0];
          if (!next) break; await rec.bot("wiz-card", { group: "heroic", key: next }, { wait: 40 });
        }
      }, cover: (spec.heroic || []).map((h) => `heroic-pick:${h}`).concat(solo ? ["rule:solo-extra-heroic"] : []) });
    await rec.bot("wiz-next");
  };
  for (let k = 0; k < 3; k++) { const x = await st(); if (x === "magic") await doMagic(); else if (x === "heroic") await doHeroic(); else break; }
  // Gear
  await rec.step(`Starting gear`, `Pick one of the ${prof.name}'s gear packages, or tap **Roll a random package** (D6). Dice in the list (D8 food rations, D8 silver…) are rolled for you.`, {
    rule: "Starting gear: one D6 package from the profession table.",
    do: async () => { if (spec.gear != null) await rec.bot("wiz-card", { group: "gear", key: spec.gear }); else await rec.bot("wiz-gear-roll"); }, cover: [`gear-table:${prof.name}`] });
  await rec.bot("wiz-next");
  // Details
  await rec.step(`Who are you?`, `Give a name (or tap **Random Hero Name**), and optionally an appearance, a **weakness** (a flaw that can earn advancement) and a **memento** (a keepsake).`, {
    do: async () => {
      await rec.fill("[data-bot=wiz-name]", spec.name);
      const tas = await rec.page.$$("#wiz-body textarea");
      const vals = [spec.appearance || "", spec.weakness || "", spec.memento || ""];
      for (let i = 0; i < tas.length && i < 3; i++) { await tas[i].fill(vals[i]); await tas[i].dispatchEvent("input"); }
    }, cover: ["rule:weakness", "rule:memento"] });
  await rec.bot("wiz-next");
  await rec.step(`Review and create`, `The review shows the finished hero: HP = CON, WP = WIL, movement = kin base + the AGL modifier, damage bonuses from STR and AGL. Tap **Create hero**.`, {
    rule: "Derived stats: HP = CON, WP = WIL, movement from kin + AGL, damage bonus +D4 at 13–16, +D6 at 17+.", cover: ["rule:derived-stats"] });
  await rec.step(`${spec.name} is forged`, `The hero is saved and their sheet opens.`, { do: () => rec.bot("wiz-next"), settle: 900 });
  const id = await rec.ev((n) => (JSON.parse(localStorage.getItem("dragonbane.characters") || "[]").find((c) => c.identity.name === n) || {}).id, spec.name);
  if (!id) rec.problem(rec.ch.steps.at(-1).id, "stall", `Hero ${spec.name} was not created`);
  return id;
}

// Open a hero's sheet on a tab.
async function sheet(rec, id, tab = "overview") {
  await rec.ev(async (id) => { const { Sheet } = await import("/src/sheet.js"); await rec_noop(); Sheet.open(id); function rec_noop() {} }, id);
  await rec.page.waitForTimeout(350);
  if (tab) await rec.bot("sheet-tab", { tab }, { soft: true });
}

// Play as this hero on the Story tab (Solo: their own story).
async function playAs(rec, id) {
  await rec.go("adventure");
  const sel = await rec.page.$("[data-bot=hero-select]");
  if (sel) { await sel.selectOption(id); await rec.page.waitForTimeout(300); }
  if (await rec.has("[data-bot=confirm-cancel]")) { await rec.bot("confirm-cancel"); } // "own story" in Solo co-op prompt
  await rec.closeDialogs();
}

module.exports = { loadData, buildHero, sheet, playAs, lower };

// ---- more flows ---------------------------------------------------------------------------
// Change a hero's stored state directly (used only for walkthrough book-keeping such as topping
// up WP between demonstrations; the captions say so). body: JS using `c`.
async function upd(rec, id, body) {
  await rec.ev(async ({ id, body }) => { const { Store } = await import("/src/store.js"); const f = new Function("c", body); Store.update(id, f); }, { id, body });
}
const refill = (rec, id) => upd(rec, id, `const d=c.derived||{}; c.state.hp=Math.max(c.state.hp, (c.attributes.CON||10)+((c.abilities||[]).filter(a=>a.name==="Robust").length*2)); c.state.wp=99; c.state.conditions={}; c.state.deathRolls={successes:0,failures:0}; c.state.roundRestUsed=false; c.state.stretchRestUsed=false;`)
  .then(() => rec.ev(async (id) => { const { Store } = await import("/src/store.js"); const d = await import("/src/derived.js"); Store.update(id, (c) => { c.state.hp = d.effHpMax(c); c.state.wp = d.effWpMax(c); }); }, id));

// Pick an option in one of the app's "Add …" select rows and press its Add button.
async function addViaSelect(rec, placeholder, value) {
  const ok = await rec.ev(({ placeholder, value }) => {
    const sel = [...document.querySelectorAll(".inv-add select")].find((s) => s.options[0] && s.options[0].text.startsWith(placeholder));
    if (!sel) return "no select";
    const opt = [...sel.options].find((o) => o.value === value || o.text.startsWith(value));
    if (!opt) return "no option " + value;
    sel.value = opt.value; sel.dispatchEvent(new Event("change", { bubbles: true }));
    const b = sel.closest(".inv-add").querySelector("button"); b.click(); return "ok";
  }, { placeholder, value });
  if (ok !== "ok") throw new Error(`${placeholder}: ${ok}`);
  await rec.page.waitForTimeout(250);
}

// Learn every spell and trick of a school onto a hero (and the school's magic skill).
async function learnSchool(rec, id, key, level = 15) {
  return rec.ev(async ({ id, key, level }) => {
    const { Magic } = await import("/src/settings.js"); const { Store } = await import("/src/store.js");
    const pool = Magic.poolFor(key); const cap = key === "general" ? null : Magic.cap(key);
    Store.update(id, (c) => {
      c.spells = c.spells || { tricks: [], known: [] };
      const have = new Set([...(c.spells.tricks || []), ...(c.spells.known || [])].map((s) => s.name));
      (pool.tricks || []).forEach((s) => { if (!have.has(s.name)) c.spells.tricks.push({ ...s, school: key }); });
      (pool.spells || []).forEach((s) => { if (!have.has(s.name)) c.spells.known.push({ ...s, school: key, prepared: true }); });
      if (cap) c.skills[cap] = { ...(c.skills[cap] || {}), level: Math.max(level, (c.skills[cap] || {}).level || 0), trained: true, attribute: "INT", kind: "magic" };
    });
    return { tricks: (pool.tricks || []).map((s) => ({ name: s.name, text: s.text || "" })), spells: (pool.spells || []).map((s) => ({ name: s.name, rank: s.rank, text: s.text || "" })) };
  }, { id, key, level });
}

const short = (t, n = 220) => { t = String(t || "").replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1).replace(/\s+\S*$/, "") + "…" : t; };

// Cast one spell from the hero's Magic tab and screenshot the result.
async function castSpell(rec, id, sp, { trick, school, dice = [[20, 3]], pl = 1, note = "", cover = [] } = {}) {
  await refill(rec, id);
  return rec.step(`${trick ? "Trick" : "Spell"}: ${sp.name}${trick ? "" : ` (rank ${sp.rank})`}`,
    `${short(sp.text, 260)}${note ? " " + note : ""}`, {
      rule: trick ? "A magic trick costs 1 WP and works automatically." : `Cast: roll your ${school} skill; ${school === "dracomancy" ? "6" : "2"} WP per power level (1–3), spent even if the roll fails.`,
      dice: trick ? null : dice,
      do: async () => {
        await rec.closeDialogs();
        const okc = await rec.ev((n) => { const c = [...document.querySelectorAll(".spell-card")].find((x) => x.dataset.rule === "spell:" + n); if (!c) return false; c.scrollIntoView({ block: "center" }); c.querySelector(".cast-btn").click(); return true; }, sp.name);
        if (!okc) throw new Error("no spell card " + sp.name);
        await rec.page.waitForTimeout(200);
        if (trick) { await rec.bot("cast-trick"); return; }
        for (let i = 1; i < pl; i++) await rec.tap("+", { exact: true, sel: ".modal-back .roll-ctl button" });
        await rec.click(".modal-back .roll-go");
      }, settle: 700, focus: ".modal-back .roll-result", cover: [`spell:${school}:${sp.name}`, ...cover] });
}

// The Fight tab with its add drawer open.
async function fightScreen(rec) { await rec.ev(() => { window._combatAddOpen = true; }); await rec.go("party"); }
async function clearFight(rec) { await rec.ev(async () => { const { Combat } = await import("/src/combat.js"); Combat.save({ round: 0, combatants: [] }); }); }

module.exports.upd = upd; module.exports.refill = refill; module.exports.addViaSelect = addViaSelect; module.exports.learnSchool = learnSchool;
module.exports.short = short; module.exports.castSpell = castSpell; module.exports.fightScreen = fightScreen; module.exports.clearFight = clearFight;
