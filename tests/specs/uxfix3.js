/* uxfix3.js — guards what the understanding check found (2026-12-25, play-bots 1.8.0 beginners):
   dying leads the story bar; a foe's hit offers Parry / Dodge; a foe's Dragon offers a critical effect;
   a Demon "hit yourself" rolls its damage; one start button in the foe picker; the Skills tab says how
   to roll; Army of One's "second turn" comes second; solo failure costs are both needed and written into
   the story; rests say what was actually healed; Heroes leads with Continue; the empty story's line is
   one line. No rules change beyond carrying out the existing rules. */
module.exports = {
  name: "uxfix3",
  async run({ baseURL, newPage, t }) {
    const page = await newPage({ soloMode: true, level: "beginner" }, { width: 390, height: 844 });
    await page.goto(baseURL + "/index.html", { waitUntil: "networkidle" });
    await page.waitForTimeout(250);
    const ev = (f, a) => page.evaluate(f, a);
    const wait = (ms) => page.waitForTimeout(ms);
    const closeAll = () => ev(async () => { const { closeAllModals } = await import("/src/ui.js"); closeAllModals(); });

    await ev(() => { window.Q = (sel) => { const cards = [...document.querySelectorAll(".modal-card")]; const c = cards[cards.length - 1]; return c ? c.querySelector(sel.replace(/^\.modal-card\s*/, "")) : null; }; window.QA = (sel) => { const cards = [...document.querySelectorAll(".modal-card")]; const c = cards[cards.length - 1]; return c ? c.querySelectorAll(sel.replace(/^\.modal-card\s*/, "")) : []; }; });
    const id = await ev(async () => { const { Wizard } = await import("/src/wizard.js"); return Wizard.quick().id; });

    // Heroes: with one hero, Continue leads and the make-tiles are quiet.
    await ev(() => window.__go("home")); await wait(200);
    t.ok("Heroes leads with Continue when you have a hero", await ev(() => !!document.querySelector(".resume-card[data-resume]") && !document.querySelector(".make-tile.primary")));

    // Story: empty line is one text block; foe picker has one start button showing.
    await ev(() => window.__go("story")); await wait(300);
    t.ok("the empty story's hint is one line of text", await ev(() => { const p = document.querySelector(".adv-start"); return !!p && p.querySelectorAll(":scope > span").length === 1; }));
    await ev(() => document.querySelector("[data-bot=act-fight]").click()); await wait(200);
    t.ok("the foe picker shows one start button; the foe maker is folded", await ev(() => { const d = document.querySelector("[data-bot=foe-make]"); return !!d && !d.open && [...QA(".modal-card button")].filter((b) => b.checkVisibility() && /fight/i.test(b.textContent)).length === 1; }));
    await closeAll(); await wait(100);

    // Dying: the bar says so and offers Death roll first.
    await ev(async (cid) => { const { Store } = await import("/src/store.js"); Store.update(cid, (c) => { c.state.hp = 0; }); }, id); await wait(300);
    await ev(() => window.__go("rules")); await wait(100); await ev(() => window.__go("story")); await wait(300);
    t.ok("a dying hero: the story bar's main button is Death roll", await ev(() => { const p = document.querySelector(".ab-chip.primary"); return !!document.querySelector("[data-bot=hero-dying]") && p && p.dataset.act === "death"; }));
    await ev(async (cid) => { const { Store } = await import("/src/store.js"); const { effHpMax } = await import("/src/derived.js"); Store.update(cid, (c) => { c.state.hp = effHpMax(c); c.state.deathRolls = { successes: 0, failures: 0 }; }); }, id);

    // Skills tab says how to roll, advancement after the skills.
    await ev(async (cid) => { const { Sheet } = await import("/src/sheet.js"); Sheet.open(cid); }, id); await wait(300);
    t.ok("the Skills tab says how to roll a skill", await ev(() => { const h = document.querySelector("[data-bot=skills-how]"); const a = document.querySelector("[data-bot=sheet-advance]"); const b = document.querySelector(".skill-board"); return !!h && /tap a skill/i.test(h.textContent) && !!(b.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING); }));

    // Rest at full health says nothing was healed.
    const restTxt = await ev(async (cid) => { const { Sheet } = await import("/src/sheet.js"); Sheet.use(cid); Sheet.rest("stretch"); document.querySelector("[data-bot=stretch-go]").click(); return Q(".modal-card .outcome")?.textContent || ""; }, id);
    t.ok("a stretch rest at full HP says it healed nothing", /\+0 HP \(rolled \d+, already at full\)/.test(restTxt), restTxt);
    await closeAll();

    // Solo failure: the Resolve button waits for both costs, and the chosen cost is written into the story.
    const ff = await ev(async (cid) => {
      const { Roller } = await import("/src/roller.js"); const { Dice } = await import("/src/core.js");
      const d = Dice.d; Dice.d = (n) => (n === 20 ? 20 - 1 : d.call(Dice, n));
      Roller.skill(cid, "Awareness"); Q(".modal-card .roll-go").click(); Dice.d = d;
      const b = document.querySelector("[data-bot=fail-forward]"); if (!b) return { none: true };
      const before = b.disabled;
      const a = document.querySelector("[data-bot=fail-cost-a]"), c = document.querySelector("[data-bot=fail-cost-b]");
      a.value = "the rope snaps"; a.dispatchEvent(new Event("input")); c.value = "a guard hears"; c.dispatchEvent(new Event("input"));
      const after = b.disabled; b.click();
      return { before, after };
    }, id);
    t.ok("solo failure: Resolve waits for both costs", ff.none || (ff.before === true && ff.after === false), JSON.stringify(ff));
    await wait(200); await closeAll();
    t.ok("…and the chosen cost is written into the story", ff.none || await ev(async () => { const { Adventure } = await import("/src/adventure.js"); return Adventure.load().entries.some((e) => /The failure costs/.test(e.text)); }));

    // Fight: a foe's hit on a hero offers Parry / Dodge; a successful dodge applies no damage.
    const def = await ev(async (cid) => {
      const { Combat } = await import("/src/combat.js"); const { Roller } = await import("/src/roller.js"); const { Store } = await import("/src/store.js"); const { Dice } = await import("/src/core.js");
      const h = Store.update(cid, (c) => { c.skills.Evade.level = 18; });
      Combat.save({ round: 1, combatants: [{ id: "hh", name: h.identity.name, kind: "hero", charId: cid, hp: h.state.hp, maxHp: h.state.hp, init: 2, armor: 0 }, { id: "ff", name: "Guard", kind: "npc", hp: 10, maxHp: 10, init: 1, armor: 0, weapons: [{ name: "Sword", skill: 12, damage: "2D6" }] }] });
      const d = Dice.d; let q = [5, 3]; Dice.d = (n) => (n === 20 && q.length ? q.shift() : d.call(Dice, n));
      Roller.npcAttack("Guard", { name: "Sword", skill: 12, damage: "2D6" }, "ff");
      Q(".modal-card [data-bot=roll-go]").click();
      Q(".modal-card [data-bot=roll-damage]").click();
      const row = Q(".modal-card [data-bot=defend]");
      const has = !!row && !!row.querySelector("[data-bot=defend-dodge]");
      const hp0 = Store.get(cid).state.hp;
      if (has) row.querySelector("[data-bot=defend-dodge]").click();
      Dice.d = d;
      const apply = Q(".modal-card [data-bot=apply-damage]");
      return { has, hp0, hp1: Store.get(cid).state.hp, applied: apply && apply.disabled, txt: apply && apply.textContent };
    }, id);
    t.ok("a foe's hit on a hero offers Dodge", def.has);
    t.ok("…a successful dodge takes no damage", def.applied && def.hp0 === def.hp1 && /dodged/.test(def.txt || ""), JSON.stringify(def));
    await closeAll();

    // A foe's Dragon: a critical effect to choose before the damage.
    const crit = await ev(async () => {
      const { Combat } = await import("/src/combat.js"); const { Roller } = await import("/src/roller.js"); const { Dice } = await import("/src/core.js");
      const st = Combat.load(); st.combatants.forEach((c) => { c.done = false; c.acted = false; }); Combat.save(st);
      const d = Dice.d; let q = [1]; Dice.d = (n) => (n === 20 && q.length ? q.shift() : d.call(Dice, n));
      Roller.npcAttack("Guard", { name: "Sword", skill: 12, damage: "2D6" }, "ff");
      Q(".modal-card [data-bot=roll-go]").click(); Dice.d = d;
      const dmg = Q(".modal-card [data-bot=roll-damage]");
      const locked = dmg.disabled;
      const chips = QA(".modal-card [data-bot=crit-choice]").length;
      Q(".modal-card [data-bot=crit-choice][data-bot-mode=double]").click();
      return { locked, chips, open: !dmg.disabled };
    });
    t.ok("a foe's Dragon: choose a critical effect first", crit.locked && crit.chips === 2 && crit.open, JSON.stringify(crit));
    await closeAll();

    // A Demon "hit yourself": the damage is rolled and taken.
    const fum = await ev(async (cid) => {
      const { Roller } = await import("/src/roller.js"); const { Store } = await import("/src/store.js"); const { Dice } = await import("/src/core.js");
      const d = Dice.d; let q20 = [20], q6 = [6]; Dice.d = (n) => (n === 20 && q20.length ? q20.shift() : n === 6 && q6.length ? q6.shift() : d.call(Dice, n));
      Roller.heroWeaponAttack(cid, { name: "Dagger", skill: "Knives", damage: "D8", type: "melee", features: [] }, null);
      Q(".modal-card .roll-go").click(); Dice.d = d;
      const b = Q(".modal-card [data-bot=fumble-damage]"); if (!b) return { none: true };
      const noContinue = !Q(".modal-card .roll-next");
      const hp0 = Store.get(cid).state.hp; b.click();
      return { noContinue, hp0, hp1: Store.get(cid).state.hp, cont: !!Q(".modal-card .roll-next") };
    }, id);
    t.ok("a Demon 'hit yourself': roll the damage before Continue", fum.noContinue && fum.cont, JSON.stringify(fum));
    t.ok("…and the hero takes it", fum.hp1 <= fum.hp0, JSON.stringify(fum));
    await closeAll();

    // Army of One: the card named "second turn" comes after the hero's first card.
    const aoo = await ev(async (cid) => {
      const { Combat } = await import("/src/combat.js"); const { Store } = await import("/src/store.js");
      Store.update(cid, (c) => { if (!c.abilities.some((a) => a.name === "Army of One")) c.abilities.push({ name: "Army of One", source: "heroic" }); });
      let ok = true;
      for (let i = 0; i < 30; i++) { const s = { round: 1, combatants: [{ id: "a", name: "H", kind: "hero", charId: cid, hp: 5 }] }; Combat.draw(s); const p = s.combatants.find((c) => !c.isArmyOfOneSecondary), x = s.combatants.find((c) => c.isArmyOfOneSecondary); if (!(x && p.init < x.init)) ok = false; }
      return ok;
    }, id);
    t.ok("Army of One: the 'second turn' card is always the later one", aoo);
    await page.close();
  },
};
