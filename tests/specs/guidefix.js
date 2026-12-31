/* guidefix.js — fixes from the testing-guide checklist run (docs/TEST-REPORT-2026-12-29.md),
   each checked the way a player meets it: through the screen, with a reload where it matters. */
const path = require("path");
const ff = require("play-bots/core/fakefire");
const T = require("play-bots/core/fakefire/tree");

module.exports = {
  name: "guidefix",
  async run({ baseURL, newPage, t }) {
    const page = await newPage({ soloMode: true, level: "beginner" }, { width: 390, height: 844 });
    await page.addInitScript(() => { if (!localStorage.getItem("__gf")) { localStorage.setItem("__gf", "1"); localStorage.setItem("dragonbane.editMode", "0"); localStorage.setItem("dragonbane.coach", "done"); localStorage.setItem("dragonbane.onboardStep", "done"); } });
    await page.goto(baseURL + "/index.html", { waitUntil: "networkidle" });
    await page.waitForTimeout(300);
    const ev = (f, a) => page.evaluate(f, a);
    const wait = (ms) => page.waitForTimeout(ms);
    const closeAll = async () => { await ev(() => document.querySelectorAll(".modal-x").forEach((x) => x.click())); await wait(200); };
    const go = async (r) => { await closeAll(); await ev((x) => window.__go(x), r); await wait(350); };
    const pregen = async (name) => { await go("home"); await ev(() => document.querySelector("[data-bot=use-pregen]").click()); await wait(250); await ev((n) => [...document.querySelectorAll("[data-bot=pregen-card]")].find((c) => (c.dataset.botName || c.textContent).includes(n)).click(), name); await wait(500); };
    const place = () => ev(() => document.querySelector(".adv-scene .as-place")?.textContent || "");
    const continueCard = () => ev(() => document.querySelector("#screen .adv-continue")?.textContent.replace(/\s+/g, " ") || "");

    // 1 · A new hero starts with their own empty story (Solo, no hero picked yet).
    await pregen("Aodhan");
    await go("adventure");
    await ev(() => document.querySelector(".ab-chip[data-act='scene']").click()); await wait(300);
    await ev(() => { const x = document.querySelector("#adv-place"); x.value = "The Old Mill"; x.dispatchEvent(new Event("input", { bubbles: true })); const c = document.querySelector("[data-bot=scene-check]"); if (c && c.checked) c.click(); document.querySelector("#adv-scene-go").click(); });
    await wait(500); await closeAll();
    t.ok("first hero's scene is on Story", /The Old Mill/.test(await place()));
    await pregen("Orla");
    await go("home");
    t.ok("Heroes doesn't offer the new hero someone else's adventure", !/The Old Mill/.test(await continueCard()));
    await go("adventure");
    t.ok("the new hero's Story is empty (no other hero's scene)", !(await place()) && !!(await ev(() => document.querySelector(".adv-scene.empty, .ab-chip[data-act='scene']"))));
    t.ok("no line of the first hero's story shows", !(await ev(() => [...document.querySelectorAll(".adv-feed .ae")].some((e) => /Old Mill/.test(e.textContent)))));
    // The first hero's story is kept and comes back with them.
    await go("home"); await ev(() => [...document.querySelectorAll("[data-bot=hero-card]")].find((c) => /Aodhan/.test(c.textContent)).click()); await wait(400);
    await go("adventure");
    t.ok("the first hero's story is still theirs", /The Old Mill/.test(await place()));
    await page.reload({ waitUntil: "networkidle" }); await wait(400); await go("adventure");
    t.ok("…and after a reload", /The Old Mill/.test(await place()));
    // 6 · A heroic ability with a WP cost has a Use button: it spends the WP and the story says so.
    await pregen("Makander");
    const mk = await ev(async () => { const { Store } = await import("/src/store.js"); const h = Store.list().find((x) => /Makander/.test(x.identity.name)); Store.update(h.id, (c) => { c.abilities.push({ name: "Berserker", wp: 3, source: "heroic", text: "Go berserk." }); c.state.wp = Math.min(c.state.wp, 10); }); return { id: h.id, wp: Store.get(h.id).state.wp }; });
    await ev(async (id) => { const { Sheet } = await import("/src/sheet.js"); Sheet.open(id); }, mk.id); await wait(400);
    const useBtn = () => ev(() => { const b = [...document.querySelectorAll("[data-bot=use-ability]")].find((x) => x.dataset.ab === "Berserker"); return b ? { text: b.textContent.trim(), dis: b.disabled } : null; });
    t.eq("the sheet's Berserker row has a Use · 3 WP button", (await useBtn()) && (await useBtn()).text, "Use · 3 WP");
    await ev(() => { const b = [...document.querySelectorAll("[data-bot=use-ability]")].find((x) => x.dataset.ab === "Berserker"); b.closest("details").open = true; b.click(); }); await wait(500);
    t.eq("using it spends 3 WP", await ev(async (id) => { const { Store } = await import("/src/store.js"); return Store.get(id).state.wp; }, mk.id), mk.wp - 3);
    t.ok("…and the story says so", await ev(async () => { const { Adventure } = await import("/src/adventure.js"); return Adventure.load().entries.some((e) => /uses Berserker/.test(e.text) && /−3 WP/.test(e.mech || "")); }));
    await ev(async (id) => { const { Store } = await import("/src/store.js"); const { Sheet } = await import("/src/sheet.js"); Store.update(id, (c) => { c.state.wp = 2; }); Sheet.open(id); }, mk.id); await wait(400);
    t.ok("with too little WP the button is greyed out", (await useBtn()).dis === true);
    t.ok("Veteran / Lightning Fast keep their own fight buttons (no second Use)", await ev(async () => { const { Sheet } = await import("/src/sheet.js"); return !Sheet.usable({ name: "Veteran", wp: 1 }) && !Sheet.usable({ name: "Lightning Fast", wp: 2 }) && Sheet.usable({ name: "Massive Blow", wp: 3 }); }));
    // In a fight, the hero's Other menu offers it too.
    await ev(async (id) => { const { Store } = await import("/src/store.js"); const { Combat } = await import("/src/combat.js"); Store.update(id, (c) => { c.state.wp = 8; }); const h = Store.get(id); Combat.save({ round: 1, combatants: [{ id: "hm", name: h.identity.name, kind: "hero", charId: id, init: 1, done: false, hp: h.state.hp, maxHp: h.state.hp, armor: 0 }, { id: "fg", name: "Goblin", kind: "npc", init: 2, done: false, hp: 5, maxHp: 5, armor: 0 }] }); }, mk.id);
    await go("party"); await wait(300);
    await ev(() => document.querySelector("[data-bot=turn-other]").click()); await wait(300);
    t.ok("the fight's Other menu offers Berserker · 3 WP", await ev(() => [...document.querySelectorAll("[data-bot=pick-row]")].some((r) => /Berserker · 3 WP/.test(r.textContent))));
    await ev(() => [...document.querySelectorAll("[data-bot=pick-row]")].find((r) => /Berserker/.test(r.textContent)).click()); await wait(400);
    t.eq("…and using it there spends the WP", await ev(async (id) => { const { Store } = await import("/src/store.js"); return Store.get(id).state.wp; }, mk.id), 5);
    await closeAll();

    // 7 · A rest that would heal nothing says so and asks before it is spent (round / stretch are once per shift).
    await ev(async (id) => { const { Store } = await import("/src/store.js"); const { Combat } = await import("/src/combat.js"); const { effHpMax, effWpMax } = await import("/src/derived.js"); Combat.save({ round: 1, combatants: [] }); Store.update(id, (c) => { c.state.wp = effWpMax(c); c.state.hp = effHpMax(c) - 2; c.state.conditions = {}; c.state.roundRestUsed = false; c.state.stretchRestUsed = false; }); const { Sheet } = await import("/src/sheet.js"); Sheet.open(id); }, mk.id); await wait(400);
    const restBtn = (k) => ev((k) => { const b = document.querySelector(`[data-bot=rest-${k}]`); return b ? b.textContent.replace(/\s+/g, " ") : ""; }, k);
    const openRest = async () => { await ev(() => document.querySelector("[data-bot=act-rest], #sheet-rest, .rest-btn")?.click()); await wait(300); };
    const usedNow = (k) => ev(async ([id, k]) => { const { Store } = await import("/src/store.js"); return !!Store.get(id).state[k + "RestUsed"]; }, [mk.id, k]);
    await openRest();
    t.ok("the rest picker says WP is already full under Round", /WP already full/.test(await restBtn("round")));
    t.ok("…but not under Stretch (HP can still heal)", !/nothing to heal|already full/.test(await restBtn("stretch")));
    await ev(() => document.querySelector("[data-bot=rest-round]").click()); await wait(300);
    t.ok("tapping it asks first", /for nothing\. Rest anyway\?/.test(await ev(() => document.querySelector(".modal-msg")?.textContent || "")));
    await ev(() => document.querySelector("[data-bot=confirm-cancel]").click()); await wait(300);
    t.ok("Don't rest keeps the round rest for later", !(await usedNow("round")));
    await openRest();
    await ev(() => document.querySelector("[data-bot=rest-round]").click()); await wait(300);
    await ev(() => document.querySelector("[data-bot=confirm-ok]").click()); await wait(400);
    t.ok("Rest anyway takes it (used this shift)", await usedNow("round"));
    await closeAll();

    // 8 · A skill reaching 18 owes a free heroic ability: the sheet keeps saying so until it is chosen.
    await ev(async (id) => { const { Store } = await import("/src/store.js"); const { Sheet } = await import("/src/sheet.js"); Store.update(id, (c) => { c.skills.Swords = c.skills.Swords || { level: 17, trained: true }; c.skills.Swords.level = 17; c.skills.Swords.mark = true; Object.keys(c.skills).forEach((k) => { if (k !== "Swords") c.skills[k].mark = false; }); }); Sheet.open(id); }, mk.id); await wait(400);
    await ev(async (id) => { const { Dice } = await import("/src/core.js"); const d = Dice.d; Dice.d = function (n) { if (n === 20) { Dice.d = d; return 20; } return d.call(Dice, n); }; const { Sheet } = await import("/src/sheet.js"); Sheet.use(id); Sheet.rollAdvancement(); }, mk.id); await wait(400);
    t.ok("advancement offers the free ability", !!(await ev(() => document.querySelector("[data-bot=free-ability]"))));
    await closeAll();
    const owed = () => ev(() => document.querySelector("[data-bot=owed-ability]")?.textContent.replace(/\s+/g, " ") || "");
    await ev(async (id) => { const { Sheet } = await import("/src/sheet.js"); Sheet.open(id); }, mk.id); await wait(400);
    t.ok("closing it leaves an 'owed' note on the sheet", /Owed: 1 free heroic ability \(Swords reached 18\)/.test(await owed()));
    await page.reload({ waitUntil: "networkidle" }); await wait(400);
    await ev(async (id) => { const { Sheet } = await import("/src/sheet.js"); Sheet.open(id); }, mk.id); await wait(400);
    t.ok("…still there after a reload", /Owed: 1/.test(await owed()));
    await ev(() => document.querySelector("[data-bot=owed-choose]").click()); await wait(300);
    await ev(() => [...document.querySelectorAll("[data-bot=heroic-card]")].find((c) => !c.dataset.botLocked).click()); await wait(400);
    t.ok("choosing one clears the note", !(await owed()));
    await closeAll();

    // 9 · Closing "Who is in this story?" changes nothing (it used to open the other hero's own story).
    const ids9 = await ev(async () => {
      const { Store } = await import("/src/store.js"); const { Wizard } = await import("/src/wizard.js");
      const a = Store.list().find((c) => /Aodhan/.test(c.identity.name)); Wizard.quick();
      const b = Store.list().find((c) => c.id !== a.id && !JSON.parse(localStorage.getItem("dragonbane.advHome") || "{}")[c.id] && !/Aodhan|Orla|Makander/.test(c.identity.name));
      localStorage.setItem("dragonbane.soloHeroId", a.id); localStorage.setItem("dragonbane.advScope", "hero:" + a.id);
      return { a: a.id, b: b.id };
    });
    await go("adventure");
    t.ok("Aodhan's story is on screen", /The Old Mill/.test(await place()));
    await ev((b) => { const s = document.querySelector("[data-bot=hero-select]"); s.value = b; s.dispatchEvent(new Event("change")); }, ids9.b); await wait(300);
    t.ok("switching hero asks who is in this story", await ev(() => /Who is in this story/.test(document.querySelector(".modal-card")?.textContent || "")));
    await page.keyboard.press("Escape"); await wait(500);
    const st9 = await ev(() => ({ hero: localStorage.getItem("dragonbane.soloHeroId"), scope: localStorage.getItem("dragonbane.advScope"), home: JSON.parse(localStorage.getItem("dragonbane.advHome") || "{}") }));
    t.ok("closing it keeps the hero you had", st9.hero === ids9.a);
    t.ok("…and the story you were in", st9.scope === "hero:" + ids9.a && /The Old Mill/.test(await place()));
    t.ok("…and gives the other hero no story", !st9.home[ids9.b]);
    await closeAll();

    // 10 · New scene: the quest / oracle boxes show only once their text box has text.
    await go("adventure");
    await ev(async () => { const { Adventure } = await import("/src/adventure.js"); Adventure.sceneDialog(); }); await wait(300);
    const shown10 = (b) => ev((x) => { const i = document.querySelector(`[data-bot=${x}]`); return !!i && i.closest("label").getClientRects().length > 0; }, b);
    t.ok("empty boxes: no 'Also make it a quest' showing", !(await shown10("scene-quest")));
    t.ok("empty boxes: no 'Ask the oracle' showing", !(await shown10("scene-check")));
    await page.fill("#adv-hook", "Find the lost bell"); await page.fill("#adv-expect", "Walking in openly"); await wait(200);
    t.ok("after typing, both show", (await shown10("scene-quest")) && (await shown10("scene-check")));
    await closeAll();

    // 11 · Book search hides glossary words that don't match.
    await go("rules"); await wait(300);
    await page.fill("#rules-search", "boon"); await wait(500);
    const gl = await ev(() => [...document.querySelectorAll(".rl-gloss > .rl-row")].filter((r) => r.getClientRects().length > 0).map((r) => r.querySelector("dt").textContent));
    t.ok(`search 'boon': only matching glossary words show (${gl.join(", ")})`, gl.length > 0 && gl.length < 16 && gl.includes("Boon") && !gl.some((w) => /^HP$|^WP$/.test(w.trim())));
    // …and D6 table rows too (the twin: Journey mishaps, GM tables).
    await page.fill("#rules-search", "quicksand"); await wait(500);
    const d6 = await ev(() => [...document.querySelectorAll(".d6-row.rl-row")].filter((r) => r.getClientRects().length > 0).map((r) => r.textContent.replace(/\s+/g, " ").trim()));
    t.ok(`search 'quicksand': only matching D6 rows show (${d6.length})`, d6.length > 0 && d6.every((x) => /quicksand/i.test(x)));
    await page.fill("#rules-search", ""); await wait(300);

    // 12 · One bright button per moment.
    const bright12 = () => ev(() => { const sc = [...document.querySelectorAll(".modal-card")].pop() || document.querySelector("#screen");
      return [...sc.querySelectorAll("button")].filter((b) => b.getClientRects().length && getComputedStyle(b).visibility !== "hidden" && !b.closest("details:not([open]) > :not(summary)") && (b.matches(".btn:not(.secondary):not(.ghost):not(.danger):not(.danger-ghost):not(.modal-x)") || b.matches(".ta-btn:first-child"))).map((b) => b.textContent.replace(/\s+/g, " ").trim()); });
    await go("adventure");
    await ev(async () => { const { Adventure } = await import("/src/adventure.js"); Adventure.openTool("travel"); }); await wait(300);
    const j12 = await bright12(); t.ok(`Journey: one bright button (${j12.join(" | ")})`, j12.length === 1 && /Travel one shift/.test(j12[0]));
    await closeAll();
    await ev(async () => { const { Adventure } = await import("/src/adventure.js"); Adventure.openTool("ask"); }); await wait(300);
    await ev(() => { document.querySelector("#solo-f-q").value = "Is anyone here?"; document.querySelector("#solo-f-roll").click(); }); await wait(300);
    const o12 = await bright12(); t.ok(`oracle answer: Continue is the one bright button (${o12.join(" | ")})`, o12.length === 1 && o12[0] === "Continue");
    await closeAll();
    await ev(async () => { const { Adventure } = await import("/src/adventure.js"); Adventure.openTool("inspire"); }); await wait(300);
    await ev(() => document.querySelector(".modal-card [data-bot=inspire-roll]").click()); await wait(300);
    const i12 = await bright12(); t.ok(`Surprise me answer: Continue is the one bright button (${i12.join(" | ")})`, i12.length === 1 && i12[0] === "Continue");
    await closeAll();
    await ev(async () => { const { Adventure } = await import("/src/adventure.js"); Adventure.fightPicker(); }); await wait(300);
    const f12 = await bright12(); t.ok(`fight picker: one bright button (${f12.join(" | ")})`, f12.length === 1 && /Start the fight/.test(f12[0]));
    await ev(() => { const d = document.querySelector("[data-bot=foe-make]"); d.open = true; }); await wait(300);
    const f12b = await bright12(); t.ok(`fight picker, foe maker open: its Fight it is the bright one (${f12b.join(" | ")})`, f12b.length === 1 && /Fight it/.test(f12b[0]));
    await closeAll();
    await go("home"); await ev(() => document.querySelector("[data-bot=build-hero]").click()); await wait(400);
    await ev(() => document.querySelector("[data-bot=confirm-cancel]")?.click()); await wait(300);
    const w12 = await bright12(); t.ok(`wizard before rolling: Roll attributes is the bright one (${w12.join(" | ")})`, w12.length === 1 && /Roll attributes/.test(w12[0]));
    await ev(() => document.querySelector("[data-bot=wiz-roll]").click()); await wait(300);
    const w12b = await bright12(); t.ok(`wizard after rolling: Next is the bright one (${w12b.join(" | ")})`, w12b.length === 1 && w12b[0] === "Next");
    await ev(async () => { const { Wizard } = await import("/src/wizard.js"); Wizard.clearDraft && Wizard.clearDraft(); localStorage.removeItem("dragonbane.wizardDraft"); });

    // 13 · One name per thing: screen titles match their tab, Surprise me is called that.
    const title13 = () => ev(() => (document.querySelector("#screen h2")?.textContent || "").replace(/\s+/g, " ").trim());
    await go("adventure"); const st13 = await title13(); const sw13 = await ev(() => document.querySelector("[data-bot=mode-adventure]")?.textContent.trim());
    t.ok(`Story tab: title and switch say Story (${st13} · ${sw13})`, /^Story\b/.test(st13) && sw13 === "Story");
    await go("party"); const ft13 = await title13(); t.ok(`Fight tab: title says Fight (${ft13})`, /^Fight\b/.test(ft13));
    await go("rules"); const bk13 = await ev(() => document.querySelector("[data-bot=mode-rules]")?.textContent.trim()); t.ok(`Book tab: switch says Book (${bk13})`, bk13 === "Book");
    await go("adventure"); await ev(async () => { const { Adventure } = await import("/src/adventure.js"); Adventure.openTool("inspire"); }); await wait(300);
    const sm13 = await ev(() => document.querySelector(".modal-card [data-bot=inspire-roll]")?.textContent.replace(/\s+/g, " ").trim());
    t.ok(`Surprise me's button says Surprise me (${sm13})`, /Surprise me/.test(sm13) && !/Phrase/.test(sm13));
    await closeAll();

    // 14 · No twin buttons: the 💡 buttons say Idea; one End scene; one Next turn on the Fight tab.
    await go("adventure"); await ev(async () => { const { Adventure } = await import("/src/adventure.js"); Adventure.sceneDialog(); }); await wait(300);
    const sp14 = await ev(() => [...document.querySelectorAll(".modal-card .adv-spark")].map((b) => b.textContent.replace(/\s+/g, " ").trim()));
    t.ok(`New scene: both 💡 buttons have a word (${sp14.join(" | ")})`, sp14.length === 2 && sp14.every((x) => /Idea/.test(x)));
    await closeAll();
    await ev(async () => { const { Adventure } = await import("/src/adventure.js"); Adventure.startScene({ place: "Twin Test Mill" }); }); await wait(300);
    await ev(() => document.querySelector("[data-bot=act-more]")?.click()); await wait(150);
    const es14 = await ev(() => [...document.querySelectorAll("#screen button, #screen [role=button]")].filter((b) => b.offsetParent && /^\W*End scene$/.test(b.textContent.replace(/\s+/g, " ").trim())).length);
    t.ok(`Story with More open: one End scene button (${es14})`, es14 === 1);
    await ev(() => document.querySelector("[data-bot=act-more]")?.click()); await wait(100);
    await ev(async () => { const { Adventure } = await import("/src/adventure.js"); Adventure.startFight(Adventure.foeFromData("npc", DRAGONBANE_NPCS[0].id)); }); await wait(700);
    await ev(async () => { const { Combat } = await import("/src/combat.js"); const st = Combat.load(); st.combatants.forEach((c) => { c.init = c.kind === "hero" ? 9 : 1; c.done = false; }); Combat.save(st); });
    await go("party"); await wait(400);
    await ev(() => window.dispatchEvent(new CustomEvent("db:changed"))); await wait(900);
    const nt14 = await ev(() => [...document.querySelectorAll("button, [role=button], #ctx-action")].filter((b) => b.offsetParent && /^\W*Next turn$/.test(b.textContent.replace(/\s+/g, " ").trim())).length);
    const seal14 = await ev(() => document.querySelector("#ctx-action")?.textContent.trim());
    t.ok(`Fight tab: one Next turn on screen (${nt14}; seal says ${seal14})`, nt14 === 1);
    await ev(async () => { const { Combat } = await import("/src/combat.js"); Combat.save({ active: false, round: 0, combatants: [] }); }); await go("adventure");

    // 15 · At most 25 words above a dialog's first button; the rest folds under a closed "Why?".
    const above15 = () => ev(() => {
      const card = [...document.querySelectorAll(".modal-card")].pop(); if (!card) return -1;
      const shown = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden"; };
      const first = [...card.querySelectorAll("button, a.btn, [role=button]")].find((b) => shown(b) && !b.classList.contains("modal-x"));
      if (!first) return -1; let n = 0; const w = document.createTreeWalker(card, NodeFilter.SHOW_TEXT); let x;
      while ((x = w.nextNode())) { if (first.compareDocumentPosition(x) & Node.DOCUMENT_POSITION_FOLLOWING) break; const pe = x.parentElement;
        if (!pe || !shown(pe) || pe.closest(".modal-head") || (pe.closest("details:not([open])") && !pe.closest("summary"))) continue; n += (x.data.match(/\S+/g) || []).length; }
      return n; });
    const why15 = () => ev(() => ([...document.querySelectorAll(".modal-card")].pop()?.querySelector(".lead-why details")?.textContent || "").length);
    await go("adventure"); await ev(async () => { const { Adventure } = await import("/src/adventure.js"); Adventure.startScene({ place: "Wordy Test Mill" }); Adventure.addThread("Find the scout"); Adventure.addThread("Pay the miller"); }); await wait(300);
    const open15 = { Quests: "Adventure.questsDialog()", "Surprise me": "Adventure.openTool('inspire')", "End scene": "Adventure.endSceneDialog()", "Scene check": "{ const d0 = Dice.d; let f = true; Dice.d = (k) => { if (f && k === 6) { f = false; return 1; } return d0.call(Dice, k); }; Adventure.sceneCheck(); Dice.d = d0; }", "Problem report": "Report.open()" };
    for (const [name, call] of Object.entries(open15)) {
      await ev(async (c) => { const { Adventure } = await import("/src/adventure.js"); const { Report } = await import("/src/report.js"); const { Dice } = await import("/src/core.js"); eval(c); }, call); await wait(350);
      const n = await above15(); const wy = await why15();
      t.ok(`${name}: ${n} words above the first button (≤ 25)${["End scene"].includes(name) ? "" : `, the rest under Why? (${wy} letters)`}`, n >= 0 && n <= 25 && (name === "End scene" || wy > 20));
      await closeAll();
    }


    // Start a new story: reachable mid-fight (Story ⓘ) and from Settings, not only from More.
    const lines16 = () => ev(() => document.querySelectorAll(".adv-feed .ae").length);
    const okDel = async () => { await ev(() => document.querySelector("[data-bot=confirm-ok]")?.click()); await wait(500); };
    await go("adventure"); await ev(async () => { const { Adventure } = await import("/src/adventure.js"); Adventure.startScene({ place: "Doomed Hall" }); }); await wait(300);
    await ev(async () => { const { Combat } = await import("/src/combat.js"); Combat.save({ round: 1, combatants: [{ id: "g1", name: "Goblin", kind: "npc", init: 2, done: false, hp: 5, maxHp: 5, armor: 0 }] }); window.dispatchEvent(new Event("db:changed")); }); await go("adventure");
    t.ok("in a fight the More row (with Start a new story) is gone", !!(await ev(() => document.querySelector("[data-bot=fight-card]"))) && !(await ev(() => document.querySelector("[data-bot=act-newstory]"))));
    await ev(() => document.querySelector("#screen .help-btn").click()); await wait(300);
    t.ok("…but the Story ⓘ offers Start a new story", !!(await ev(() => document.querySelector(".modal-card [data-bot=help-newstory]"))));
    await ev(() => document.querySelector(".modal-card [data-bot=help-newstory]").click()); await wait(300);
    t.ok("…which asks before deleting, naming whose story", /story and start a new one/.test(await ev(() => document.querySelector(".modal-card .modal-msg")?.textContent || "")));
    await okDel();
    await ev(async () => { const { Combat } = await import("/src/combat.js"); Combat.save({ active: false, round: 0, combatants: [] }); window.dispatchEvent(new Event("db:changed")); }); await go("adventure");
    t.ok("the story is empty after deleting mid-fight", !(await place()) && (await lines16()) === 0);
    await page.reload({ waitUntil: "networkidle" }); await wait(400); await go("adventure");
    t.ok("…and stays empty after a reload", !(await place()) && (await lines16()) === 0);
    await ev(async () => { const { Adventure } = await import("/src/adventure.js"); Adventure.startScene({ place: "Settings Hall" }); }); await wait(300);
    await go("about");
    t.ok("Settings has Start a new story", !!(await ev(() => document.querySelector("[data-bot=settings-newstory]"))));
    await ev(() => document.querySelector("[data-bot=settings-newstory]").click()); await wait(300); await okDel();
    await go("adventure");
    t.ok("Settings' button deletes the story", !(await place()) && (await lines16()) === 0);

    await page.close();

    // 2 · A hero being built survives a reload: same step, same rolls (they can't be re-rolled).
    const p2 = await newPage({ soloMode: true, level: "beginner" }, { width: 390, height: 844 });
    await p2.addInitScript(() => { if (!localStorage.getItem("__gf")) { localStorage.setItem("__gf", "1"); localStorage.setItem("dragonbane.coach", "done"); localStorage.setItem("dragonbane.onboardStep", "done"); } });
    await p2.goto(baseURL + "/index.html", { waitUntil: "networkidle" }); await p2.waitForTimeout(300);
    const e2 = (f, a) => p2.evaluate(f, a), w2 = (ms) => p2.waitForTimeout(ms);
    const step = () => e2(() => document.querySelector("[data-bot=wizard]")?.dataset.botStep || null);
    const rolls = () => e2(() => JSON.parse(localStorage.getItem("dragonbane.wizardDraft") || "null")?.rolled?.join(",") || "");
    const shown = () => e2(() => document.querySelector("#wiz-body")?.innerText.replace(/\s+/g, " ") || "");
    await e2(() => document.querySelector("[data-bot=build-hero]").click()); await w2(300);
    await e2(() => [...document.querySelectorAll("#wiz-body button")].find((b) => /Roll/.test(b.textContent)).click()); await w2(1200);
    const r1 = await rolls(); const vals = r1.split(",");
    // assign as rolled (dropdown fallback), then Next to the kin step
    await e2(() => { const sels = [...document.querySelectorAll("#wiz-body select")]; sels.forEach((s, i) => { s.value = s.options[i + 1] ? s.options[i + 1].value : s.value; s.dispatchEvent(new Event("change", { bubbles: true })); }); });
    await w2(200); await e2(() => document.querySelector("[data-bot=wiz-next]").click()); await w2(300);
    const st1 = await step();
    t.ok("the wizard moved on with six rolled scores", vals.length === 6 && st1 && st1 !== "attributes");
    await p2.reload({ waitUntil: "networkidle" }); await w2(500);
    t.eq("after a reload the wizard is back at the same step", await step(), st1);
    t.eq("…with the same rolls", await rolls(), r1);
    // Leaving and pressing Build again asks; closing that question changes nothing.
    await e2(() => window.__go("rules")); await w2(300);
    await e2(() => window.__go("home")); await w2(300);
    await e2(() => document.querySelector("[data-bot=build-hero]").click()); await w2(300);
    t.ok("Build again asks whether to carry on", /Hero in progress/.test(await e2(() => document.querySelector(".modal-back")?.textContent || "")));
    await p2.keyboard.press("Escape"); await w2(300);
    t.ok("closing the question keeps the hero in progress", (await rolls()) === r1 && !(await step()));
    await e2(() => document.querySelector("[data-bot=build-hero]").click()); await w2(300);
    await e2(() => document.querySelector("[data-bot=confirm-ok]").click()); await w2(300);
    t.ok("Carry on returns to the same step and rolls", (await step()) === st1 && (await rolls()) === r1);
    // Discard clears it; a fresh Build starts at step 1 with no rolls.
    await e2(() => document.querySelector("#wiz-cancel").click()); await w2(250);
    await e2(() => document.querySelector("[data-bot=confirm-ok]").click()); await w2(300);
    t.ok("Discard clears the hero in progress", !(await e2(() => localStorage.getItem("dragonbane.wizardDraft"))));
    // Quick hero never asks and leaves no draft behind.
    await e2(() => document.querySelector("[data-bot=quick-hero]").click()); await w2(600);
    t.ok("Quick hero makes a hero and leaves no draft", !(await e2(() => localStorage.getItem("dragonbane.wizardDraft"))) && !!(await e2(() => document.querySelector("[data-bot=hero-stats]"))));
    await p2.close();

    // 3 · The scene check's answer is written at once: a reload before Keep going keeps it.
    const p3 = await newPage({ soloMode: true, level: "beginner" }, { width: 390, height: 844 });
    await p3.addInitScript(() => { if (!localStorage.getItem("__gf")) { localStorage.setItem("__gf", "1"); localStorage.setItem("dragonbane.editMode", "0"); localStorage.setItem("dragonbane.coach", "done"); localStorage.setItem("dragonbane.onboardStep", "done"); } });
    await p3.goto(baseURL + "/index.html", { waitUntil: "networkidle" }); await p3.waitForTimeout(300);
    const e3 = (f, a) => p3.evaluate(f, a), w3 = (ms) => p3.waitForTimeout(ms);
    await e3(() => window.__go("home")); await w3(300);
    await e3(() => document.querySelector("[data-bot=use-pregen]").click()); await w3(250);
    await e3(() => [...document.querySelectorAll("[data-bot=pregen-card]")].find((c) => /Aodhan/.test(c.dataset.botName || c.textContent)).click()); await w3(500);
    await e3(() => window.__go("adventure")); await w3(350);
    await e3(() => document.querySelector(".ab-chip[data-act='scene']").click()); await w3(300);
    await e3(async () => {
      const { Dice } = await import("/src/core.js"); const d = Dice.d; Dice.d = (n) => (n === 6 ? 2 : d.call(Dice, n));
      const set = (sel, v) => { const x = document.querySelector(sel); x.value = v; x.dispatchEvent(new Event("input", { bubbles: true })); };
      set("#adv-place", "The Ruined Tower"); set("#adv-expect", "Sneaking up the stairs unseen");
      document.querySelector("#adv-scene-go").click(); Dice.d = d;
    });
    await w3(500);
    t.ok("the oracle answers No (rolled 2)", (await e3(() => document.querySelector("[data-bot=scene-check-result]")?.dataset.botRoll)) === "2");
    await p3.reload({ waitUntil: "networkidle" }); await w3(500);
    await e3(() => window.__go("adventure")); await w3(400);
    const feed3 = await e3(() => document.querySelector(".adv-feed")?.textContent.replace(/\s+/g, " ") || "");
    t.ok("after a reload the oracle's No is in the story", /Does it go as expected\? → No/.test(feed3));
    t.ok("…with the words to change the scene", /Oracle · 1D6 2 · \S/.test(feed3));
    t.ok("the expectation is no longer shown as Now:", !(await e3(() => /Now:/.test(document.querySelector("[data-bot=scene-now]")?.textContent || ""))));
    t.ok("the scene card asks where the hero is now", /So where is [^?]*Aodhan[^?]* now\?/.test(await e3(() => document.querySelector("[data-bot=scene-now-edit]")?.textContent || "")));
    await p3.close();

    // 4 · Two phones change the shared story at the same moment: neither change is lost.
    const hub = ff.createHub({ rulesFile: path.resolve(__dirname, "../../database.rules.json"), latency: [10, 30] });
    const phone = async () => { const p = await newPage({}, { width: 390, height: 844 }); await ff.install(p, hub); await p.goto(baseURL + "/index.html", { waitUntil: "load" }); await p.waitForFunction(() => window.__fakefire && window.__fakefire.ready, null, { timeout: 5000 }); return p; };
    const gm = await phone(), pl = await phone();
    const code = await gm.evaluate(async () => { const { Sync } = await import("/src/sync.js"); await Sync.createCampaign("Test"); return Sync.campaign.joinCode; });
    pl.evaluate(async (c) => { const { Sync } = await import("/src/sync.js"); Sync.joinCampaign(c); }, code);
    await pl.waitForSelector("[data-bot=prompt-ok]"); await pl.fill("[data-bot=prompt-input]", "Sam"); await pl.click("[data-bot=prompt-ok]");
    await pl.waitForFunction(async () => { const { Sync } = await import("/src/sync.js"); return !!Sync.campaign; });
    await gm.evaluate(async () => { const { Adventure } = await import("/src/adventure.js"); Adventure.startScene({ place: "The Ford" }); Adventure.addThread("Find the lost lamb"); });
    await ff.settle(hub, [gm, pl], { quietMs: 300 });
    const story = (p) => p.evaluate(async () => { const { Adventure } = await import("/src/adventure.js"); const st = Adventure.load(); return { quests: st.threads.map((x) => x.text).sort(), people: st.npcs.map((x) => x.name), scene: (Adventure.scene(st) || {}).place || null, places: st.places.map((x) => x.name) }; });
    // Both phones offline, each changes something, then both come back.
    await ff.setOnline(gm, false); await ff.setOnline(pl, false);
    await gm.evaluate(async () => { const { Adventure } = await import("/src/adventure.js"); Adventure.addNpc("Old Bera", "the ferry keeper"); });
    await pl.evaluate(async () => { const { Adventure } = await import("/src/adventure.js"); Adventure.addThread("Cross before dark"); });
    await ff.setOnline(pl, true); await ff.settle(hub, [gm, pl], { quietMs: 200 }); await ff.setOnline(gm, true);
    await ff.settle(hub, [gm, pl], { quietMs: 400 });
    const sg = await story(gm), sp = await story(pl);
    t.eq("two phones' changes at once: the GM's phone has both", [sg.quests, sg.people], [["Cross before dark", "Find the lost lamb"], ["Old Bera"]]);
    t.eq("…and so has the player's phone", [sp.quests, sp.people], [["Cross before dark", "Find the lost lamb"], ["Old Bera"]]);
    t.ok("…the scene is still open on both", sg.scene === "The Ford" && sp.scene === "The Ford");
    // An older campaign that stored plain lists keeps its items when a phone changes one of them.
    await gm.evaluate(async () => { const { Sync } = await import("/src/sync.js"); await firebase.database().ref(`campaigns/${Sync.campaign.id}/adventure/meta`).set({ v: 1, clock: { day: 2, shift: 1 }, threads: [{ id: "c0old1", text: "Old quest A", done: false }, { id: "c0old2", text: "Old quest B", done: false }], places: [{ name: "Old Mill", first: 1, count: 1 }], party: ["h1"] }); });
    await ff.settle(hub, [gm, pl], { quietMs: 300 });
    await pl.evaluate(async () => { const { Adventure } = await import("/src/adventure.js"); const st = Adventure.load(); Adventure.toggleThread(st.threads[0].id); Adventure.addThread("New quest C"); });
    await ff.settle(hub, [gm, pl], { quietMs: 400 });
    const old = await gm.evaluate(async () => { const { Adventure } = await import("/src/adventure.js"); const st = Adventure.load(); return { q: st.threads.map((x) => x.text + (x.done ? " ✓" : "")), places: st.places.map((x) => x.name), party: st.party, day: st.clock.day }; });
    t.eq("an older campaign's quests stay, once each, with the change", old.q, ["Old quest A ✓", "Old quest B", "New quest C"]);
    t.ok("…its places, party and clock too", old.places.join() === "Old Mill" && old.party.join() === "h1" && old.day === 2);
    t.eq("no write refused by the app's own rules", hub.denials.map((d) => d.path), []);
    await gm.close(); await pl.close(); hub.close();

    // 16 · Newcomer guidance: level question, chip hints, the tour's practice roll, the group's own story.
    {
      const q = await newPage({ soloMode: false, level: "beginner" }, { width: 390, height: 844 });
      await q.addInitScript(() => { if (!localStorage.getItem("__g16")) { localStorage.setItem("__g16", "1"); localStorage.setItem("dragonbane.coach", "done"); localStorage.setItem("dragonbane.onboardStep", "done"); localStorage.setItem("dragonbane.editMode", "0");
        // An older solo story (oracle lines) kept in the shared slot.
        localStorage.setItem("dragonbane.adventure:local", JSON.stringify({ sessions: [{ id: "s", n: 1, startedAt: 1 }], scenes: [{ id: "x", sessionId: "s", place: "Lonely Tower", startedAt: 1, day: 1, shift: 0 }], entries: [{ ts: 1, kind: "oracle", text: "Is anyone here? → No" }], clock: { day: 1, shift: 0 }, party: [], threads: [], npcs: [], places: [] })); } });
      await q.goto(baseURL + "/index.html", { waitUntil: "networkidle" }); await q.waitForTimeout(300);
      const e = (f, a) => q.evaluate(f, a), w = (ms) => q.waitForTimeout(ms);
      const cl = async () => { await e(() => document.querySelectorAll(".modal-x").forEach((x) => x.click())); await w(200); };
      const g = async (r) => { await cl(); await e((x) => window.__go(x), r); await w(400); };
      const plc = () => e(() => document.querySelector(".adv-scene .as-place")?.textContent || "");
      await g("home"); await e(() => document.querySelector("[data-bot=use-pregen]").click()); await w(250); await e(() => document.querySelector("[data-bot=pregen-card]").click()); await w(500);
      // d · Solo off: the group's story, not the old solo one (which is kept).
      await g("adventure");
      t.ok("16d: Solo off doesn't show the old solo story", !/Lonely Tower/.test(await plc()) && !(await e(() => [...document.querySelectorAll(".adv-feed .ae")].some((x) => /anyone here/.test(x.textContent)))));
      t.ok("16d: …the old solo story is kept", /Lonely Tower/.test(await e(() => localStorage.getItem("dragonbane.adventure:local") || "")));
      await e(async () => { const { Adventure } = await import("/src/adventure.js"); Adventure.startScene({ place: "Group Hall" }); }); await w(300);
      await q.reload({ waitUntil: "networkidle" }); await w(400); await g("adventure");
      t.ok("16d: the group's own story stays the group's after a reload", /Group Hall/.test(await plc()));
      const setS = (k, v) => e(async ([k, v]) => { const { Settings } = await import("/src/settings.js"); if (k === "level") Settings.setLevel(v); else Settings.set(k, v); }, [k, v]);
      await setS("soloMode", true); await e(() => localStorage.setItem("dragonbane.advScope", "local")); await g("home"); await g("adventure");
      t.ok("16d: back in Solo, the old solo story is still there", /Lonely Tower/.test(await plc()));
      await setS("soloMode", false); await e(() => localStorage.removeItem("dragonbane.advScope")); await g("home"); await g("adventure");
      // b · Chip hints at the New level only.
      const subs = () => e(() => [...document.querySelectorAll(".adv-bar .ab-chip")].filter((b) => b.getClientRects().length && b.dataset.act).map((b) => [b.dataset.act, b.querySelector(".ab-sub")?.textContent || ""]));
      const s1 = await subs();
      t.ok(`16b: at New each chip says what it does (${s1.map((x) => x.join(": ")).join(" | ")})`, s1.filter((x) => x[0] !== "more").length >= 3 && s1.filter((x) => x[0] !== "more").every((x) => x[1]) && s1.some((x) => x[0] === "try" && /skill/.test(x[1])));
      await setS("level", "expert"); await g("home"); await g("adventure");
      t.ok("16b: Veteran sees no hints", (await subs()).every((x) => !x[1]));
      await setS("level", "beginner");
      // c · The tour's practice roll stays out of the story.
      const rolls = () => e(async () => { const { Adventure } = await import("/src/adventure.js"); return Adventure.load().entries.filter((x) => x.kind === "roll").length; });
      const r0 = await rolls();
      await g("home"); await e(() => document.querySelector("[data-bot=hero-card]").click()); await w(500);
      await e(async () => { localStorage.setItem("dragonbane.coach", "2"); const { Coach } = await import("/src/onboard.js"); Coach.show(2); }); await w(400);
      await e(() => document.querySelector("#ctx-action").click()); await w(400);
      await e(() => document.querySelector("[data-bot=skill-tile]").click()); await w(400);
      await e(() => document.querySelector(".modal-card [data-bot=roll-go]").click()); await w(1800);
      t.ok("16c: the practice roll's result says it isn't written into the story", /Practice roll/.test(await e(() => document.querySelector(".modal-card .rn-saved")?.textContent || "")));
      await e(() => document.querySelector(".modal-card [data-bot=roll-continue]")?.click()); await w(900);
      t.ok("16c: …and the story has no practice roll", (await rolls()) === r0);
      await e(async () => { const { Coach } = await import("/src/onboard.js"); Coach.end(); }); await cl();
      await e(() => document.querySelector("#ctx-action").click()); await w(400);
      await e(() => document.querySelector("[data-bot=skill-tile]").click()); await w(400);
      await e(() => document.querySelector(".modal-card [data-bot=roll-go]").click()); await w(1800); await cl();
      t.ok("16c: after the tour, rolls are written as before", (await rolls()) === r0 + 1);
      // a · After two sessions, the level question comes once.
      await e(() => { localStorage.removeItem("dragonbane.levelAsked"); localStorage.setItem("dragonbane.sessionsEnded", "1"); });
      await g("home"); await g("adventure"); await w(900);
      t.ok("16a: no level question after one session", !(await e(() => document.querySelector("[data-bot=level-ask]"))));
      await e(async () => { const { Adventure } = await import("/src/adventure.js"); Adventure.endSession(); }); await w(300);
      await e(() => document.querySelector("[data-bot=confirm-ok]")?.click()); await w(800); await cl(); await cl();
      await g("home"); await g("adventure"); await w(1200);
      t.ok("16a: after the second session the level question comes", !!(await e(() => document.querySelector("[data-bot=level-ask]"))));
      t.ok("16a: …it marks the level now and says what each shows", /your level now/.test(await e(() => document.querySelector("[data-bot=level-beginner]")?.textContent || "")) && /Every option/.test(await e(() => document.querySelector("[data-bot=level-expert]")?.textContent || "")));
      await e(() => document.querySelector("[data-bot=level-standard]").click()); await w(300);
      t.ok("16a: choosing changes the level", await e(async () => { const { Settings } = await import("/src/settings.js"); return Settings.level() === "standard"; }));
      await g("home"); await g("adventure"); await w(1200);
      t.ok("16a: asked only once", !(await e(() => document.querySelector("[data-bot=level-ask]"))));
      await q.close();
    }

    // 17 · On a 320 px phone, skill names fit as whole words (skill picker, Skills tab, Mission +5).
    {
      const q = await newPage({ soloMode: true, level: "expert" }, { width: 320, height: 568 });
      await q.addInitScript(() => { if (!localStorage.getItem("__g17")) { localStorage.setItem("__g17", "1"); localStorage.setItem("dragonbane.coach", "done"); localStorage.setItem("dragonbane.onboardStep", "done"); localStorage.setItem("dragonbane.editMode", "0"); } });
      await q.goto(baseURL + "/index.html", { waitUntil: "networkidle" }); await q.waitForTimeout(300);
      const e = (f, a) => q.evaluate(f, a), w = (ms) => q.waitForTimeout(ms);
      const cl = async () => { await e(() => document.querySelectorAll(".modal-x").forEach((x) => x.click())); await w(200); };
      await e(() => window.__go("home")); await w(300); await e(() => document.querySelector("[data-bot=use-pregen]").click()); await w(250);
      await e(() => [...document.querySelectorAll("[data-bot=pregen-card]")].find((c) => /Aodhan/.test(c.textContent)).click()); await w(500);
      // A word is broken when its first and last letters sit on different lines.
      const broken = (sel) => e((sel) => { const out = []; document.querySelectorAll(sel).forEach((n) => { if (!n.getClientRects().length) return; const tw = document.createTreeWalker(n, NodeFilter.SHOW_TEXT); let x; while ((x = tw.nextNode())) { const re = /\S{4,}/g; let m; while ((m = re.exec(x.data))) { const r = document.createRange(); r.setStart(x, m.index); r.setEnd(x, m.index + 1); const a = r.getBoundingClientRect(); r.setStart(x, m.index + m[0].length - 1); r.setEnd(x, m.index + m[0].length); const b = r.getBoundingClientRect(); if (Math.abs(a.top - b.top) > 4) out.push(m[0]); } } }); return [...new Set(out)]; }, sel);
      await e(() => document.querySelector("#sheet-tab-skills")?.click()); await w(400);
      const b1 = await broken(".sk-label"); t.ok(`320 px Skills tab: no skill name broken mid-word (${b1.join(", ")})`, b1.length === 0 && (await e(() => document.querySelectorAll(".sk-label").length)) > 10);
      await e(async () => { const { Action } = await import("/src/action.js"); const { Store } = await import("/src/store.js"); Action.rollPicker(Store.list()[0]); }); await w(400);
      const b2 = await broken(".modal-card .db-name"); t.ok(`320 px skill picker: no name broken mid-word (${b2.join(", ")})`, b2.length === 0 && (await e(() => document.querySelectorAll(".modal-card .db-name").length)) > 5);
      await cl();
      await e(async () => { const { Sheet } = await import("/src/sheet.js"); const { Store } = await import("/src/store.js"); Sheet.use(Store.list()[0].id); Sheet.soloMissionMarks(); }); await w(400);
      const b3 = await broken(".modal-card .pick-name"); t.ok(`320 px Mission +5: no name broken mid-word (${b3.join(", ")})`, b3.length === 0 && (await e(() => document.querySelectorAll(".modal-card .pick-name").length)) > 10);
      const tiny = await e(() => [...document.querySelectorAll(".modal-card .pick-name")].map((n) => parseFloat(getComputedStyle(n).fontSize)).filter((f) => f < 13)); t.ok("…and the text stays at least 13 px", tiny.length === 0);
      await q.close();
    }

    // 20 · When every hero in a fight is dead the fight ends; a new fight needs a living hero.
    {
      const q = await newPage({ soloMode: true, level: "expert" }, { width: 390, height: 844 });
      await q.addInitScript(() => { if (!localStorage.getItem("__g20")) { localStorage.setItem("__g20", "1"); localStorage.setItem("dragonbane.coach", "done"); localStorage.setItem("dragonbane.onboardStep", "done"); localStorage.setItem("dragonbane.editMode", "0"); } });
      await q.goto(baseURL + "/index.html", { waitUntil: "networkidle" }); await q.waitForTimeout(300);
      const e = (f, a) => q.evaluate(f, a), w = (ms) => q.waitForTimeout(ms);
      await e(() => window.__go("home")); await w(300); await e(() => document.querySelector("[data-bot=use-pregen]").click()); await w(250);
      await e(() => document.querySelector("[data-bot=pregen-card]").click()); await w(500);
      await e(() => window.__go("adventure")); await w(400);
      await e(async () => { const { Adventure } = await import("/src/adventure.js"); Adventure.startScene({ place: "Last Stand" }); }); await w(300);
      // Start a real fight from the story, the foe acts first.
      await e(() => document.querySelector("[data-bot=act-fight]").click()); await w(300);
      await e(() => { const s = document.querySelector("[data-bot=foe-select]"); s.value = [...s.options].find((o) => o.value).value; s.dispatchEvent(new Event("change", { bubbles: true })); document.querySelector("[data-bot=fight-go]").click(); }); await w(600);
      await e(async () => { const { Combat } = await import("/src/combat.js"); const st = Combat.load(); st.combatants.forEach((c) => { c.init = c.kind === "hero" ? 9 : 1; c.done = false; }); Combat.save(st); window.dispatchEvent(new Event("db:changed")); }); await w(700);
      t.ok("20: a fight is on the story", !!(await e(() => document.querySelector("[data-bot=fight-card]"))));
      // The hero is dying with two failures; the foe's blow is the third (a blow while dying counts).
      await e(async () => { const { Store } = await import("/src/store.js"); const { damageHero } = await import("/src/derived.js"); const h = Store.list()[0]; Store.update(h.id, (c) => { c.state.hp = 0; c.state.deathRolls = { successes: 0, failures: 2 }; }); Store.update(h.id, (c) => damageHero(c, 3)); window.dispatchEvent(new Event("db:changed")); }); await w(700);
      t.ok("20: the hero is dead (three failures)", await e(async () => { const { Store } = await import("/src/store.js"); return Store.list()[0].state.deathRolls.failures >= 3; }));
      await e(() => document.querySelector("[data-bot=fight-card] [data-bot=next-turn]")?.click()); await w(1500);
      t.ok("20: the fight ends — no fight card, no foe left taking turns", !(await e(() => document.querySelector("[data-bot=fight-card]"))) && (await e(async () => { const { Combat } = await import("/src/combat.js"); const s = Combat.load(); return !s.round && !s.combatants.length; })));
      t.ok("20: the story says the heroes have fallen", await e(() => [...document.querySelectorAll("[data-bot=feed-entry][data-bot-kind=fightEnd]")].some((x) => /heroes have fallen/.test(x.textContent))));
      // A new fight with only the dead hero is refused.
      await e(() => document.querySelector("[data-bot=act-fight]")?.click()); await w(300);
      await e(() => { const s = document.querySelector("[data-bot=foe-select]"); if (!s) return; s.value = [...s.options].find((o) => o.value).value; s.dispatchEvent(new Event("change", { bubbles: true })); document.querySelector("[data-bot=fight-go]").click(); }); await w(600);
      t.ok("20: no fight starts with only a dead hero", !(await e(() => document.querySelector("[data-bot=fight-card]"))) && (await e(async () => { const { Combat } = await import("/src/combat.js"); return !Combat.load().combatants.length; })));
      t.ok("20: …and it says why", /has died/.test(await e(() => [...document.querySelectorAll(".toast")].map((x) => x.textContent).join(" "))));
      await q.close();
    }

    // 21 · The mission comes first: an empty story asks for it before the first scene.
    {
      const q = await newPage({ soloMode: true, level: "expert" }, { width: 390, height: 844 });
      await q.addInitScript(() => { if (!localStorage.getItem("__g21")) { localStorage.setItem("__g21", "1"); localStorage.setItem("dragonbane.coach", "done"); localStorage.setItem("dragonbane.onboardStep", "done"); } });
      await q.goto(baseURL + "/index.html", { waitUntil: "networkidle" }); await q.waitForTimeout(300);
      const e = (f, a) => q.evaluate(f, a), w = (ms) => q.waitForTimeout(ms);
      await e(() => window.__go("home")); await w(300);
      await e(() => [...document.querySelectorAll("#screen button")].find((b) => /Quick hero/.test(b.textContent)).click()); await w(800);
      await e(() => window.__go("adventure")); await w(500);
      t.ok("21: an empty story asks for the hero's mission", await e(() => /mission\?/.test(document.querySelector("[data-bot=mission-ask]")?.textContent || "")));
      t.ok("21: …and Start scene isn't the bright button yet", await e(() => !document.querySelector("[data-bot=act-scene]").classList.contains("primary")));
      await e(() => document.querySelector("[data-bot=mission-spark]").click()); await w(100);
      t.ok("21: 💡 Idea fills the box with Inspiration words", await e(() => / · /.test(document.querySelector("[data-bot=mission-text]").value)));
      await e(() => { const i = document.querySelector("[data-bot=mission-text]"); i.value = "Recover the stolen cargo"; document.querySelector("[data-bot=mission-go]").click(); }); await w(500);
      t.ok("21: Set the mission adds it as a quest and writes it in the story", await e(async () => { const { Adventure } = await import("/src/adventure.js"); const st = Adventure.load(); return st.threads.some((x) => x.text === "Recover the stolen cargo" && !x.done) && st.entries.some((x) => /New quest: Recover the stolen cargo/.test(x.text)); }));
      t.ok("21: then the box goes and Start scene leads", await e(() => !document.querySelector("[data-bot=mission-ask]") && document.querySelector("[data-bot=act-scene]").classList.contains("primary")));
      // A second hero: skip it, and it stays skipped after a reload.
      await e(() => window.__go("home")); await w(300);
      await e(() => [...document.querySelectorAll("#screen button, #screen summary")].find((b) => /Make another hero/.test(b.textContent))?.click()); await w(200);
      await e(() => [...document.querySelectorAll("#screen button")].find((b) => /Quick hero/.test(b.textContent)).click()); await w(800);
      await e(() => window.__go("adventure")); await w(500);
      t.ok("21: a new hero's own story asks again", !!(await e(() => document.querySelector("[data-bot=mission-ask]"))));
      await e(() => document.querySelector("[data-bot=mission-skip]").click()); await w(400);
      await q.reload({ waitUntil: "networkidle" }); await w(400); await e(() => window.__go("adventure")); await w(500);
      t.ok("21: Skip for now keeps it out of the way, after a reload too", !(await e(() => document.querySelector("[data-bot=mission-ask]"))) && (await e(() => document.querySelector("[data-bot=act-scene]").classList.contains("primary"))));
      await q.close();
    }

    // 22 · Coached-game wording: possessive without the nickname, first scene, quest tick, the expect box.
    {
      const q = await newPage({ soloMode: true, level: "expert" }, { width: 390, height: 844 });
      await q.addInitScript(() => { if (!localStorage.getItem("__g22")) { localStorage.setItem("__g22", "1"); localStorage.setItem("dragonbane.coach", "done"); localStorage.setItem("dragonbane.onboardStep", "done"); } });
      await q.goto(baseURL + "/index.html", { waitUntil: "networkidle" }); await q.waitForTimeout(300);
      const e = (f, a) => q.evaluate(f, a), w = (ms) => q.waitForTimeout(ms);
      await e(() => window.__go("home")); await w(300);
      await e(() => [...document.querySelectorAll("#screen button")].find((b) => /Quick hero/.test(b.textContent)).click()); await w(800);
      await e(async () => { const { Store } = await import("/src/store.js"); const h = Store.list()[0]; Store.update(h.id, (c) => { c.identity.name = 'Joruna "Skinflint"'; }); });
      await e(() => window.__go("adventure")); await w(500);
      t.ok("22: the mission question reads Joruna's (no nickname)", /What is Joruna's mission\?/.test(await e(() => document.querySelector("[data-bot=mission-ask]").textContent)));
      await e(() => { document.querySelector("[data-bot=mission-text]").value = "Flee the city"; document.querySelector("[data-bot=mission-go]").click(); }); await w(400);
      t.ok("22: before the first scene the card still says the adventure starts here", /Your adventure starts here/.test(await e(() => document.querySelector("[data-bot=scene]").textContent)));
      await e(() => document.querySelector("[data-bot=act-scene]").click()); await w(300);
      t.ok("22: with a mission open, Also make it a quest starts unticked", await e(() => !document.querySelector("[data-bot=scene-quest]").checked));
      t.ok("22: the expect box asks what happens next, with a pattern", await e(() => /What happens next\?/.test(document.querySelector("label[for=adv-expect]").textContent) && /I expect/.test(document.querySelector("[data-bot=scene-expect-how]").textContent)));
      await q.close();
    }

    // 23 · 💡 Idea on every "what happens" box (owner, in the coached game): Inspiration words into the box.
    {
      const q = await newPage({ soloMode: true, level: "expert" }, { width: 390, height: 844 });
      await q.addInitScript(() => { if (!localStorage.getItem("__g23")) { localStorage.setItem("__g23", "1"); localStorage.setItem("dragonbane.coach", "done"); localStorage.setItem("dragonbane.onboardStep", "done"); } });
      await q.goto(baseURL + "/index.html", { waitUntil: "networkidle" }); await q.waitForTimeout(300);
      const e = (f, a) => q.evaluate(f, a), w = (ms) => q.waitForTimeout(ms);
      const words = () => e(() => { const v = (document.activeElement && document.activeElement.value) || ""; return /\S+ · \S+ · \S+/.test(v); });
      await e(() => window.__go("home")); await w(300);
      await e(() => [...document.querySelectorAll("#screen button")].find((b) => /Quick hero/.test(b.textContent)).click()); await w(800);
      await e(async () => { const { Adventure } = await import("/src/adventure.js"); Adventure.addThread("Flee"); Adventure.startScene({ place: "A library" }); });
      await e(() => window.__go("adventure")); await w(500);
      // after a roll
      await e(async () => { const { Store } = await import("/src/store.js"); const { Roller } = await import("/src/roller.js"); const h = Store.list()[0]; Roller.skill(h.id, Object.keys(h.skills)[0]); }); await w(400);
      await e(() => document.querySelector(".modal-card [data-bot=roll-go], .modal-card .roll-go").click()); await w(1500);
      const rs = await e(() => !!document.querySelector("[data-bot=roll-what-spark]"));
      t.ok("23: the roll's So what happens? has 💡 Idea", rs);
      if (rs) { await e(() => document.querySelector("[data-bot=roll-what-spark]").click()); t.ok("23: 💡 after a roll puts three Inspiration words in the box", await e(() => /\S+ · \S+ · \S+/.test(document.querySelector("[data-bot=roll-what]").value))); }
      await e(async () => { const { closeAllModals } = await import("/src/ui.js"); closeAllModals(); }); await w(300);
      // note
      await e(async () => { const { Adventure } = await import("/src/adventure.js"); Adventure.noteDialog(); }); await w(300);
      t.ok("23: Note has 💡 Idea", await e(() => !!document.querySelector("[data-bot=note-spark]")));
      await e(async () => { const { closeAllModals } = await import("/src/ui.js"); closeAllModals(); }); await w(300);
      // where are you now
      await e(async () => { const { Adventure } = await import("/src/adventure.js"); Adventure.momentDialog(); }); await w(300);
      t.ok("23: Where are you now? has 💡 Idea", await e(() => !!document.querySelector("[data-bot=now-spark]")));
      await e(() => document.querySelector("[data-bot=now-spark]").click()); t.ok("23: 💡 fills Where are you now?", await words());
      await e(async () => { const { closeAllModals } = await import("/src/ui.js"); closeAllModals(); }); await w(300);
      // end scene + oracle answer
      await e(async () => { const { Adventure } = await import("/src/adventure.js"); Adventure.endSceneDialog(); }); await w(300);
      t.ok("23: End scene has 💡 Idea", await e(() => !!document.querySelector("[data-bot=end-line-spark]")));
      await e(async () => { const { closeAllModals } = await import("/src/ui.js"); closeAllModals(); }); await w(300);
      t.ok("23: an oracle answer's box has 💡 Idea", await e(async () => { const { Adventure } = await import("/src/adventure.js"); return !!Adventure.afterAnswer(false, false).querySelector("[data-bot=oracle-what-spark]"); }));
      await q.close();
    }

    // 24 · A Now chip in the prompt bar (owner: "Very strange to have to click up there"): Where are you now? from the bar.
    {
      const q = await newPage({ soloMode: true, level: "standard" }, { width: 390, height: 844 });
      await q.addInitScript(() => { if (!localStorage.getItem("__g24")) { localStorage.setItem("__g24", "1"); localStorage.setItem("dragonbane.coach", "done"); localStorage.setItem("dragonbane.onboardStep", "done"); } });
      await q.goto(baseURL + "/index.html", { waitUntil: "networkidle" }); await q.waitForTimeout(300);
      const e = (f, a) => q.evaluate(f, a), w = (ms) => q.waitForTimeout(ms);
      await e(() => window.__go("home")); await w(300);
      await e(() => [...document.querySelectorAll("#screen button")].find((b) => /Quick hero/.test(b.textContent)).click()); await w(800);
      await e(() => window.__go("adventure")); await w(500);
      t.ok("24: no Now chip before a scene", await e(() => !document.querySelector("[data-bot=act-now]")));
      await e(async () => { const { Adventure } = await import("/src/adventure.js"); Adventure.addThread("Flee"); Adventure.startScene({ place: "A library" }); }); await w(500);
      t.ok("24: in a scene the bar shows Now (not behind More)", await e(() => { const b = document.querySelector("[data-bot=act-now]"); return !!b && !b.closest(".ab-more, [hidden]") && b.offsetParent !== null; }));
      await e(() => document.querySelector("[data-bot=act-now]").click()); await w(300);
      t.ok("24: Now opens Where are you now?", await e(() => /Where are you now/.test((document.querySelector(".modal-head h3") || {}).textContent || "")));
      await e(() => { document.querySelector("[data-bot=prompt-input]").value = "At the barrier"; document.querySelector("[data-bot=prompt-ok]").click(); }); await w(400);
      t.ok("24: it becomes the Now: line", await e(async () => { const { Adventure } = await import("/src/adventure.js"); return Adventure.scene(Adventure.load()).moment === "At the barrier"; }));
      await q.close();
    }
    // 25 · TEST-REPORT-2026-12-30 F1/F2: a hero at 0 HP can't rest (dying: death rolls first; dead: out of play),
    //      and a dead hero's next step is New hero (no Try / Rest / skill rolls).
    {
      const q = await newPage({ soloMode: true, level: "standard" }, { width: 390, height: 844 });
      await q.addInitScript(() => { if (!localStorage.getItem("__g25")) { localStorage.setItem("__g25", "1"); localStorage.setItem("dragonbane.coach", "done"); localStorage.setItem("dragonbane.onboardStep", "done"); } });
      await q.goto(baseURL + "/index.html", { waitUntil: "networkidle" }); await q.waitForTimeout(300);
      const e = (f, a) => q.evaluate(f, a), w = (ms) => q.waitForTimeout(ms);
      await e(() => window.__go("home")); await w(300);
      await e(() => [...document.querySelectorAll("#screen button")].find((b) => /Quick hero/.test(b.textContent)).click()); await w(800);
      const setHp = (hp, fails) => e(async ([hp, fails]) => { const { Store } = await import("/src/store.js"); const id = Store.list()[0].id; Store.update(id, (c) => { c.state.hp = hp; c.state.deathRolls = { successes: 0, failures: fails }; }); return id; }, [hp, fails]);
      const tryShift = () => e(async () => { const { Store } = await import("/src/store.js"); const { Sheet } = await import("/src/sheet.js"); const id = Store.list()[0].id; Sheet.use(id); Sheet.rest("shift"); return Store.get(id).state.hp; });
      await setHp(0, 1);
      t.eq("25: a dying hero's shift rest heals nothing", await tryShift(), 0);
      await e(async () => { const { Store } = await import("/src/store.js"); const { Action } = await import("/src/action.js"); Action.restPicker(Store.list()[0]); }); await w(300);
      t.ok("25: the rest picker says why instead of opening", await e(() => !document.querySelector("[data-bot=rest-shift]") && /dying/.test(document.body.textContent)));
      await setHp(0, 3);
      t.eq("25: a dead hero's shift rest heals nothing", await tryShift(), 0);
      await e(() => window.__go("adventure")); await w(500);
      t.ok("25: dead → New hero is the main chip", await e(() => { const b = document.querySelector("[data-bot=act-newhero]"); return !!b && b.classList.contains("primary"); }));
      t.ok("25: dead → no Try something / Rest chip", await e(() => !document.querySelector("[data-bot=act-try]") && !document.querySelector("[data-bot=act-rest]")));
      t.ok("25: dead → the seal reads New hero", await e(() => /New hero/.test((document.querySelector("#ctx-action") || {}).textContent || "")));
      t.ok("25: dead → a skill roll is refused", await e(async () => { const { Store } = await import("/src/store.js"); const { Roller } = await import("/src/roller.js"); const c = Store.list()[0]; Roller.skill(c.id, Object.keys(c.skills)[0]); return !document.querySelector("[data-bot=roll-go]"); }));
      await q.close();
    }
    // 26 · TEST-REPORT-2026-12-30 F3/F5/F7/F9/F10/F12/F13/F6/F8 + the coached game's open items.
    {
      const q = await newPage({ soloMode: true, level: "standard" }, { width: 390, height: 844 });
      await q.addInitScript(() => { if (!localStorage.getItem("__g26")) { localStorage.setItem("__g26", "1"); localStorage.setItem("dragonbane.coach", "done"); localStorage.setItem("dragonbane.onboardStep", "done"); } });
      await q.goto(baseURL + "/index.html", { waitUntil: "networkidle" }); await q.waitForTimeout(300);
      const e = (f, a) => q.evaluate(f, a), w = (ms) => q.waitForTimeout(ms);
      const close = async () => { await e(async () => { const { closeAllModals } = await import("/src/ui.js"); closeAllModals(); }); await w(200); };
      await e(() => window.__go("home")); await w(300);
      await e(() => [...document.querySelectorAll("#screen button")].find((b) => /Quick hero/.test(b.textContent)).click()); await w(800);
      await e(() => window.__go("adventure")); await w(500);
      // 45: with the mission box waiting, the round button points to it (not Scene)
      t.ok("26: the seal reads Mission while the mission box waits", await e(() => /Mission/.test((document.querySelector("#ctx-action") || {}).textContent || "")));
      await e(async () => { const { Adventure } = await import("/src/adventure.js"); Adventure.addThread("Find the crown"); }); await w(300);
      // 38 + 40: New scene keeps typed words through a reload; the how-to line sits inside the label
      await e(async () => { const { Adventure } = await import("/src/adventure.js"); Adventure.sceneDialog(); }); await w(300);
      t.ok("26: the expect how-to is part of its label", await e(() => !!document.querySelector("label[for=adv-expect] [data-bot=scene-expect-how]")));
      await e(() => { const p = document.querySelector("[data-bot=scene-place]"); p.value = "The old mill"; p.dispatchEvent(new Event("input")); const h = document.querySelector("[data-bot=scene-hook]"); h.value = "A light upstairs"; h.dispatchEvent(new Event("input")); });
      await q.reload({ waitUntil: "networkidle" }); await w(900);
      t.eq("26: the app reopens on the story", await e(() => document.querySelector("#screen").dataset.route), "adventure");
      t.ok("26: after a reload New scene is open again with its words", await e(() => (document.querySelector("[data-bot=scene-place]") || {}).value === "The old mill" && (document.querySelector("[data-bot=scene-hook]") || {}).value === "A light upstairs"));
      await e(async () => { if (!document.querySelector("[data-bot=scene-go]")) { const { Adventure } = await import("/src/adventure.js"); Adventure.sceneDialog(); const p = document.querySelector("[data-bot=scene-place]"); p.value = "The old mill"; const h = document.querySelector("[data-bot=scene-hook]"); h.value = "A light upstairs"; h.dispatchEvent(new Event("input")); } document.querySelector("[data-bot=scene-go]").click(); }); await w(500);
      t.ok("26: Begin clears the kept words", await e(() => !Object.keys(localStorage).some((k) => k.startsWith("dragonbane.sceneDraft:"))));
      // 44: a mission is open → no Make this a quest on the scene card
      t.ok("26: no Make this a quest while a quest is open", await e(() => !document.querySelector("[data-bot=scene-make-quest]")));
      // F9 + 42: numbers say what they are
      t.ok("26: the 1–20 strip says Roll N or less", await e(async () => { const { Roller } = await import("/src/roller.js"); return /Roll 7 or less/.test(Roller.targetBar(7, "INT")); }));
      // F7: possessive without the nickname; a push line keeps the name's capital
      const lines = await e(async () => { const { Adventure } = await import("/src/adventure.js"); window.dispatchEvent(new CustomEvent("adv:roll", { detail: { hero: 'Orla "Quickhand"', kind: "skill", label: "Acrobatics", roll: 3, target: 10, success: true, pushed: "gained Exhausted" } })); await new Promise((r) => setTimeout(r, 300)); return Adventure.load().entries.slice(-1).map((x) => x.text + " | " + x.mech)[0]; });
      t.ok("26: no \"Nickname\"'s and no lowercase name after a push", !/"'s/.test(lines) && !/— orla/.test(lines) && /Exhausted/.test(lines), lines);
      t.ok("26: the roll line says rolled / needed", /rolled 3, needed 10 or less/.test(lines), lines);
      // F12: the tour's practice roll leaves no advancement mark
      t.ok("26: a practice Dragon adds no mark", await e(async () => { const { Store } = await import("/src/store.js"); const { Roller } = await import("/src/roller.js"); const { Dice } = await import("/src/core.js"); const c = Store.list()[0]; const sk = Object.keys(c.skills)[0]; Store.update(c.id, (x) => { x.skills[sk].mark = false; }); window.__practiceRoll = true; const d = Dice.d; Dice.d = () => 1; Roller.skill(c.id, sk); document.querySelector("[data-bot=roll-go]").click(); Dice.d = d; window.__practiceRoll = false; return !Store.get(c.id).skills[sk].mark; }));
      await close();
      // F10: a failed pushable roll — push first, then Continue without pushing
      const order = await e(async () => { const { Store } = await import("/src/store.js"); const { Roller } = await import("/src/roller.js"); const { Dice } = await import("/src/core.js"); const c = Store.list()[0]; const sk = Object.keys(c.skills)[0]; const d = Dice.d; Dice.d = () => 19; Roller.skill(c.id, sk); document.querySelector("[data-bot=roll-go]").click(); Dice.d = d; await new Promise((r) => setTimeout(r, 200)); const card = document.querySelector(".modal-card"); const push = card.querySelector("[data-bot=push]"), cont = card.querySelector("[data-bot=roll-continue]"); return { before: !!(push && cont && (push.compareDocumentPosition(cont) & Node.DOCUMENT_POSITION_FOLLOWING)), label: cont ? cont.textContent : "" }; });
      t.ok("26: push choices come before Continue " + JSON.stringify(order), order.before);
      t.ok("26: Continue says without pushing", /without pushing/.test(order.label), order.label);
      await close();
      // F13: the foe picker hints at danger
      await e(async () => { const { Adventure } = await import("/src/adventure.js"); Adventure.fightPicker(); }); await w(300);
      t.ok("26: picking a foe shows a danger hint", await e(() => { const s = document.querySelector("[data-bot=foe-select]"); const o = [...s.options].find((x) => /monster:/.test(x.value) && /Dragon/.test(x.textContent)); s.value = o.value; s.dispatchEvent(new Event("change")); const d = document.querySelector("[data-bot=foe-danger]"); return !!d && !d.hidden && d.dataset.botLevel === "deadly"; }));
      await close();
      // F6: a foe attack that names a condition offers it
      await e(async () => { const { Adventure } = await import("/src/adventure.js"); Adventure.startFight(Adventure.foeFromData("monster", "living_dead")); }); await w(800);
      t.ok("26: Diseased Bite offers Scared to give", await e(async () => { const { Roller } = await import("/src/roller.js"); if (!Roller.attackEffects) return false; const fx = Roller.attackEffects("Piercing bite + Scared + undead disease"); return !!fx && !!fx.querySelector("[data-bot=give-cond][data-bot-cond=scared]") && /undead disease/.test(fx.textContent); }));
      // F8: a missed attack with a push on offer keeps the turn until the choice (or closing the dialog)
      const f8 = await e(async () => { const { Roller } = await import("/src/roller.js"); const { Combat } = await import("/src/combat.js"); const { Dice } = await import("/src/core.js"); const st = Combat.load(); const cb = st.combatants.find((x) => x.kind === "hero"); const d = Dice.d; Dice.d = () => 19; Roller.heroWeaponAttack(cb.charId, { name: "Dagger", skill: "Knives", damage: "D8", str: 0 }, cb.id); const go = [...document.querySelectorAll(".modal-card button")].find((b) => /Roll Attack|Attack/i.test(b.textContent) && !b.disabled); go && go.click(); Dice.d = d; await new Promise((r) => setTimeout(r, 200)); const pushOpen = !!document.querySelector(".modal-card [data-bot=push]"); const mid = (Combat.load().combatants.find((x) => x.id === cb.id) || {}).done; document.querySelectorAll(".modal-back").forEach((b) => b._close && b._close()); await new Promise((r) => setTimeout(r, 200)); const st2 = Combat.load(); const after = (st2.combatants.find((x) => x.id === cb.id) || {}).done || st2.round > st.round; return { pushOpen, mid: !!mid, after: !!after }; });
      t.ok("26: a missed attack waits for the push choice, then passes the turn " + JSON.stringify(f8), f8.pushOpen && !f8.mid && f8.after);
      // F3: a blow taken while dying is written
      await e(async () => { const { Store } = await import("/src/store.js"); Store.update(Store.list()[0].id, (c) => { c.state.hp = 0; c.state.deathRolls = { successes: 0, failures: 0 }; }); }); await w(1200);
      await e(async () => { const { Store } = await import("/src/store.js"); const { damageHero } = await import("/src/derived.js"); Store.update(Store.list()[0].id, (c) => { damageHero(c, 4); }); }); await w(1500);
      t.ok("26: a blow while dying writes a failed death roll", await e(async () => { const { Adventure } = await import("/src/adventure.js"); return Adventure.load().entries.some((x) => /struck while down/.test(x.text)); }));
      // F5: one death roll per turn in a fight
      const dr = await e(async () => { const { Store } = await import("/src/store.js"); const { Sheet } = await import("/src/sheet.js"); const { Combat } = await import("/src/combat.js"); const { Dice } = await import("/src/core.js"); const id = Store.list()[0].id; Combat.mutate((st) => st.combatants.forEach((x) => { if (x.charId === id) { x.done = false; x.acted = false; x.deathRolled = false; } })); const d = Dice.d; Dice.d = () => 2; document.querySelectorAll(".modal-back").forEach((b) => b._close && b._close()); Sheet.deathRollModal(id); const cards0 = [...document.querySelectorAll(".modal-card")]; cards0[cards0.length - 1].querySelector(".roll-go").click(); Dice.d = d; await new Promise((r) => setTimeout(r, 300)); document.querySelectorAll(".modal-back").forEach((b) => b._close && b._close()); await new Promise((r) => setTimeout(r, 200)); const n0 = document.querySelectorAll(".modal-back").length; const st = Combat.load(); const cards = st.combatants.filter((x) => x.charId === id); const allUsed = cards.every((x) => x.deathRolled || x.done); Sheet.deathRollModal(id); const second = document.querySelectorAll(".modal-back").length > n0; return { allUsed, second, round: st.round }; });
      t.ok("26: after a death roll in a fight, a second one waits for the next round " + JSON.stringify(dr), dr.round > 1 || (dr.allUsed && !dr.second));
      await q.close();
    }
  },
};
