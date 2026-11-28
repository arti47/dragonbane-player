/* rulesbook.js — guards the rules checked against the books on 2026-11-28 (NotebookLM: Rulebook,
   Book of Magic, Solo Adventure):
     fear — D8 table; failing the WIL roll alone gives no condition (only results 2 and 4 Scare);
            Enfeebled costs 2D6 WP + Disheartened; a failed fear roll ends concentration;
     journeys — D12 mishap table with its follow-up rolls; D6 hunting table; a failed camp roll
            means no sleep (no mishap); foraging finds D3 rations;
     advancement — the five questions in the Rulebook's words; overcoming a weakness waits a full
            session before a new one;
     cold — Bushcraft, D6 HP + D6 WP, no healing until warm; disease — no healing while sick;
     concentration — damage ends it with no roll;
     durability — a fixed rating: a damaged weapon is out of use until repaired;
     solo — the official "resolving failures" procedure replaces the old house table. */
module.exports = {
  name: "rulesbook",
  async run({ baseURL, newPage, t }) {
    const page = await newPage({ gmAutomation: true, soloMode: true }, { width: 390, height: 844 });
    await page.goto(baseURL + "/index.html", { waitUntil: "networkidle" });
    await page.waitForTimeout(200);
    const ev = (f, a) => page.evaluate(f, a);

    const D = await ev(() => ({ fear: DRAGONBANE.fearTable.map((x) => x.roll + ":" + (x.cond || "")), jm: DRAGONBANE.journeyMishaps.length, jmSkills: DRAGONBANE.journeyMishaps.filter((x) => x.skill).map((x) => x.roll), hunt: DRAGONBANE.huntingTable.map((x) => x.rations).join(","), q: DRAGONBANE.advancementQuestions, rf: !!DRAGONBANE_SOLO.resolvingFailures, ff: "failForward" in DRAGONBANE_SOLO }));
    t.eq("fear table is D8; only 1 (Disheartened), 2/4 (Scared), 3 (Exhausted), 6 (Angry) give a condition", D.fear, ["1:disheartened", "2:scared", "3:exhausted", "4:scared", "5:", "6:angry", "7:", "8:"]);
    t.eq("journey mishaps are D12", D.jm, 12);
    t.eq("mishaps that call for a roll: 2 Acrobatics, 4 Bushcraft, 8 cold, 9/10 Evade, 12 Bushcraft", D.jmSkills, [2, 4, 8, 9, 10, 12]);
    t.eq("hunting table rations", D.hunt, "1,1,D3,D4,2D6,2D8");
    t.eq("advancement questions in the Rulebook's words", D.q, ["Did you participate in the game session?", "Did you explore a new location?", "Did you defeat one or more dangerous adversaries?", "Did you overcome an obstacle without using force?", "Did you give in to your weakness?"]);
    t.ok("solo: the official resolving-failures procedure replaces the house fail-forward table", D.rf && !D.ff);

    // A hero to test on.
    const id = await ev(async () => { const { Wizard } = await import("/src/wizard.js"); return Wizard.quick().id; });
    await page.waitForTimeout(200);
    const fear = await ev(async (id) => {
      const { Store } = await import("/src/store.js"); const d = await import("/src/derived.js");
      const out = {};
      for (const n of [1, 5, 7]) {
        Store.update(id, (c) => { c.state.conditions = {}; c.state.wp = 10; c.effects = [{ id: "e1", name: "Stone Skin", concentration: true }]; });
        let f; Store.update(id, (c) => { f = d.applyFearResult(c, n); });
        const c = Store.get(id); out[n] = { conds: Object.keys(c.state.conditions).filter((k) => c.state.conditions[k]), wp: c.state.wp, conc: (c.effects || []).length, label: f.label };
      }
      return out;
    }, id);
    t.ok(`fear 1 Enfeebled: −2D6 WP and Disheartened (${JSON.stringify(fear[1])})`, fear[1].conds.join() === "disheartened" && fear[1].wp <= 8 && fear[1].wp >= 0);
    t.ok("fear 5 / 7: no condition just for failing the roll", !fear[5].conds.length && !fear[7].conds.length);
    t.ok("a failed fear roll ends concentration", fear[5].conc === 0 && /concentration broken/.test(fear[5].label));

    // Damage ends concentration with no roll.
    const conc = await ev(async (id) => {
      const { Store } = await import("/src/store.js"); const { Sheet } = await import("/src/sheet.js");
      Store.update(id, (c) => { c.effects = [{ id: "e2", name: "Protector", concentration: true }]; });
      Sheet.use(id); Sheet.concentrationCheck();
      return { left: (Store.get(id).effects || []).length, dialog: !!document.querySelector(".modal-card") };
    }, id);
    t.ok("damage ends concentration automatically (no WIL-roll dialog)", conc.left === 0 && !conc.dialog);

    // Cold: a failed Bushcraft roll costs HP and WP and stops healing until warm.
    const cold = await ev(async (id) => {
      const { Store } = await import("/src/store.js"); const { Sheet } = await import("/src/sheet.js"); const { Dice } = await import("/src/core.js");
      Store.update(id, (c) => { c.state.hp = 8; c.state.wp = 8; c.state.afflictions = { cold: true, disease: null }; });
      const d0 = Dice.d; Dice.d = function (n) { return n === 20 ? 20 : d0.call(Dice, n); };
      Sheet.use(id); Sheet.afflictionRoll("cold");
      const card = [...document.querySelectorAll(".modal-card")].pop(); card.querySelector(".btn.block").click();
      Dice.d = d0;
      const c = Store.get(id); const title = card.querySelector("h3")?.textContent || card.textContent.slice(0, 40);
      document.querySelectorAll(".modal-back").forEach((m) => m.remove());
      const hp = c.state.hp; Sheet.rest("round");
      return { title, hp: c.state.hp, wp: c.state.wp, hurt: !!c.state.afflictions.coldHurt, wpAfterRest: Store.get(id).state.wp };
    }, id);
    t.ok(`cold: Bushcraft roll; a failure costs D6 HP and D6 WP (${JSON.stringify(cold)})`, /BUSHCRAFT/i.test(cold.title) && cold.hp < 8 && cold.wp < 8 && cold.hurt);
    t.eq("cold: no healing from a rest until you get warm", cold.wpAfterRest, cold.wp);

    // Disease: no healing while sick.
    const sick = await ev(async (id) => {
      const { Store } = await import("/src/store.js"); const { Sheet } = await import("/src/sheet.js");
      Store.update(id, (c) => { c.state.afflictions = { cold: false, disease: { virulence: 12 } }; c.state.hp = 2; c.state.stretchRestUsed = false; });
      Sheet.use(id); Sheet.rest("stretch");
      return { hp: Store.get(id).state.hp, dialog: !!document.querySelector(".modal-card") };
    }, id);
    t.ok("disease: a stretch rest heals nothing while sick", sick.hp === 2 && !sick.dialog);

    // Disease: an open opposed roll — one success wins; both succeed → lower wins; both fail or same number → again.
    const opp = await ev(async (id) => {
      const { Store } = await import("/src/store.js"); const { Sheet } = await import("/src/sheet.js"); const { Dice } = await import("/src/core.js");
      const run = (seq) => {
        Store.update(id, (c) => { c.attributes.CON = 12; c.state.hp = 9; c.state.afflictions = { cold: false, disease: { virulence: 12 } }; });
        document.querySelectorAll(".modal-back").forEach((m) => m.remove());
        const d0 = Dice.d, q = seq.slice(); Dice.d = function (n) { return n === 20 && q.length ? q.shift() : d0.call(Dice, n); };
        Sheet.use(id); Sheet.afflictionRoll("disease");
        [...document.querySelectorAll(".modal-card")].pop().querySelector(".btn.block").click();
        Dice.d = d0;
        const c = Store.get(id); return { cured: !c.state.afflictions.disease, hurt: c.state.hp < 9, left: q.length };
      };
      return { lower: run([3, 7]), higher: run([7, 3]), bothFail: run([15, 16, 3, 7]), same: run([5, 5, 3, 7]), oneOk: run([14, 2]) };
    }, id);
    t.ok(`disease: both succeed, your lower roll wins (${JSON.stringify(opp.lower)})`, opp.lower.cured && !opp.lower.hurt);
    t.ok("disease: both succeed, the disease's lower roll wins (D6 damage)", !opp.higher.cured && opp.higher.hurt);
    t.ok("disease: both fail, or the same number, is rolled again", opp.bothFail.cured && opp.bothFail.left === 0 && opp.same.cured && opp.same.left === 0);
    t.ok("disease: a success beats a failure", !opp.oneOk.cured && opp.oneOk.hurt);

    // Spells that say "opposed roll against WIL": the caster is the active side, so the target
    // resists only with a success lower than the caster's roll (Rulebook p.33); no invented save.
    const sp = await ev(async (id) => {
      const { Combat } = await import("/src/combat.js"); const { SpellAutomation } = await import("/src/spell-automation.js"); const { Dice } = await import("/src/core.js");
      const go = (targetRoll, castRoll, text) => {
        Combat.save({ round: 1, combatants: [{ id: "n1", name: "Bandit", kind: "npc", init: 2, hp: 8, maxHp: 8, armor: 0 }] });
        const out = document.createElement("div"); document.body.appendChild(out);
        SpellAutomation.renderCard(id, { name: "Sleep", rank: 1, text }, 1, false, false, 2, out, castRoll);
        const card = out.querySelector(".magic-auto-card");
        const sel = card.querySelector("select"); if (sel && sel.options.length > 1) { sel.selectedIndex = 1; sel.dispatchEvent(new Event("change")); }
        const wil = [...card.querySelectorAll("input[type=number]")].find((x) => x.title === "target's WIL"); if (wil) wil.value = "10";
        const d0 = Dice.d, q = [targetRoll, targetRoll]; Dice.d = function (n) { return n === 20 && q.length ? q.shift() : d0.call(Dice, n); };
        card.querySelector("[data-bot=spell-resolve]").click(); Dice.d = d0;
        const txt = card.textContent; out.remove(); return txt;
      };
      const T = "Opposed roll against the target's WIL (boon at PL1). On a win the target falls asleep.";
      return { low: go(3, 5, T), high: go(7, 5, T), fail: go(15, 5, T), plain: go(3, 5, "The target falls asleep.") };
    }, id);
    t.ok(`opposed spell: a target success lower than your roll resists (${sp.low.slice(-60)})`, /Resisted/.test(sp.low));
    t.ok("opposed spell: a target success above your roll doesn't resist; a failure doesn't either", /takes hold/.test(sp.high) && /takes hold/.test(sp.fail));
    t.ok("a spell with no resisting roll in its text simply takes hold", /takes hold/.test(sp.plain) && !/Resisted|DC/.test(sp.plain));

    // Durability: a damaged weapon is out of use; an old durability 0 means damaged.
    const dur = await ev(async () => {
      const { resolveEquippedWeapons } = await import("/src/rules.js"); const { normalizeInventory } = await import("/src/derived.js");
      const c = { identity: {}, state: {}, inventory: { items: [{ name: "Broadsword", equipped: true, durability: 0 }, { name: "Dagger", equipped: true, lit: false, qty: 2 }] } };
      normalizeInventory(c);
      return { damaged: !!c.inventory.items[0].damaged, usable: resolveEquippedWeapons(c.inventory.items).map((w) => w.name), withDamaged: resolveEquippedWeapons(c.inventory.items, true).length, qty: c.inventory.items[1].qty };
    });
    t.ok(`durability: a damaged weapon can't be used; old durability 0 = damaged (${JSON.stringify(dur)})`, dur.damaged && dur.usable.join() === "Dagger" && dur.withDamaged === 2 && dur.qty === 2);

    // Weakness: overcome → a full session without one → a new one.
    const wk = await ev(async () => {
      const { normalizeInventory } = await import("/src/derived.js");
      const c = { identity: {}, state: { weaknessCooldown: "next" }, inventory: { items: [] } }; normalizeInventory(c);
      return c.state.weaknessCooldown;
    });
    t.eq("weakness: the 'one more session' state survives a reload", wk, "next");
  },
};
