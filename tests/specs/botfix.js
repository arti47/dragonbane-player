/* botfix.js — guards the app bugs the play bots found (2026-11-28):
   1. Army of One: the hero's second initiative card mirrors their one HP pool.
   2. A victory ends the fight (no new round with only heroes left).
   3. Dying heroes keep the round going (a dying hero's turn is a death roll).
   4. Next turn on the last card starts the next round; the fight card offers Next round.
   5. GM-less co-op on one device: switching hero asks to join the story; joining keeps it.
   6. End session on a shared device lists every hero for advancement.
   7. A GM party call reaches every hero on the device, not just the first three or the first to answer.
   8. A shift rest passes a shift unless the clock already turned for this sleep. */
module.exports = {
  name: "botfix",
  async run({ baseURL, newPage, t }) {
    const page = await newPage({ soloMode: true, gmScreen: true }, { width: 390, height: 844 });
    await page.goto(baseURL + "/index.html", { waitUntil: "networkidle" });
    await page.waitForTimeout(250);
    const ev = (f, a) => page.evaluate(f, a);
    const wait = (ms) => page.waitForTimeout(ms);

    // 1–4: combat bookkeeping.
    const r = await ev(async () => {
      const { Wizard } = await import("/src/wizard.js"); const { Combat } = await import("/src/combat.js");
      const { Roller } = await import("/src/roller.js"); const { Store } = await import("/src/store.js");
      const c = Wizard.quick();
      Store.update(c.id, (ch) => { if (!ch.abilities.some((a) => a.name === "Army of One")) ch.abilities.push({ name: "Army of One", source: "heroic" }); });
      Combat.save({ round: 0, combatants: [] });
      Combat.mutate((st) => { st.combatants.push({ id: "foe1", name: "Goblin", kind: "npc", init: null, done: false, hp: 5, maxHp: 5, armor: 0 }); st.combatants.push({ id: "h1", name: c.identity.name, kind: "hero", charId: c.id, init: null, done: false, hp: c.state.hp, maxHp: c.state.hp, armor: 0 }); });
      const out = {};
      const st = Combat.load();
      out.cards = st.combatants.filter((x) => x.charId === c.id).length;
      const second = st.combatants.find((x) => x.isArmyOfOneSecondary);
      const box = Roller.renderDamageApplier("foe1", 3, true, true); document.body.appendChild(box);
      box.querySelector("select").value = second.id; box.querySelector("[data-bot=apply-damage]").click();
      const st2 = Combat.load(); const hp = Store.get(c.id).state.hp;
      out.mirror = st2.combatants.filter((x) => x.charId === c.id).every((x) => x.hp === hp);
      box.remove();
      // 4: Next turn on every card → the round rolls over.
      const r0 = Combat.load().round;
      for (let i = 0; i < 4; i++) Combat.nextTurn();
      out.nextRound = Combat.load().round > r0;
      // 3: everyone standing is done, the hero is dying → the round still turns over.
      Store.update(c.id, (ch) => { ch.state.hp = 0; ch.state.deathRolls = { successes: 0, failures: 0 }; });
      Combat.mutate((s) => { s.combatants.forEach((x) => { x.done = x.kind !== "hero"; }); });
      const r1 = Combat.load().round;
      Combat.mutate((s) => { s.combatants.forEach((x) => { x.done = true; }); });
      Combat.advanceTurn(null);
      out.dyingRound = Combat.load().round > r1;
      // 2: victory ends the fight and does not restart it.
      Combat.mutate((s) => { const f = s.combatants.find((x) => x.id === "foe1"); f.hp = 0; });
      Combat.advanceTurn(null);
      const end = Combat.load();
      out.victory = { round: end.round, left: end.combatants.map((x) => x.kind).join(",") };
      return out;
    });
    t.eq("Army of One: two cards for the hero", r.cards, 2);
    t.ok("Army of One: damage on one card shows on both (one HP pool)", r.mirror);
    t.ok("Next turn on the last card starts the next round", r.nextRound);
    t.ok("a dying hero does not freeze the round", r.dyingRound);
    t.eq("victory ends the fight: round 0, one hero card left", r.victory, { round: 0, left: "hero" });

    // 4b: the fight card offers Next round when everyone has acted.
    await ev(async () => {
      const { Combat } = await import("/src/combat.js"); const { Store } = await import("/src/store.js");
      const h = Store.list()[0]; Store.update(h.id, (ch) => { ch.state.hp = 10; });
      Combat.save({ round: 1, combatants: [{ id: "f2", name: "Wolf", kind: "npc", init: 2, done: true, hp: 6, maxHp: 6, armor: 0 }, { id: "h2", name: h.identity.name, kind: "hero", charId: h.id, init: 5, done: true, hp: 10, maxHp: 10, armor: 0 }] });
      localStorage.setItem("dragonbane.soloHeroId", h.id);
      window.__go("story");
    });
    await wait(300);
    t.ok("fight card: Next round when everyone has acted", await ev(() => !!document.querySelector("[data-bot=next-round]")));
    await ev(() => document.querySelector("[data-bot=next-round]").click()); await wait(300);
    t.ok("…and it starts round 2", await ev(() => document.querySelector("[data-bot=fight-card]")?.dataset.botRound === "2"));
    await ev(async () => { const { Combat } = await import("/src/combat.js"); Combat.save({ round: 0, combatants: [] }); }); await wait(200);

    // 5: co-op on one device — a second hero joins the same story.
    await ev(async () => { const { Adventure } = await import("/src/adventure.js"); Adventure.startScene({ place: "Deepfall Mine" }); const { Wizard } = await import("/src/wizard.js"); Wizard.quick(); window.__go("story"); });
    await wait(300);
    const before = await ev(() => document.querySelectorAll("[data-bot=feed-entry]").length);
    await ev(() => { const s = document.querySelector("[data-bot=hero-select]"); s.value = [...s.options].filter((o) => o.value).pop().value; s.dispatchEvent(new Event("change")); });
    await wait(200);
    t.ok("co-op: switching hero mid-story asks to play together", await ev(() => /Play together/.test(document.querySelector(".modal-card")?.textContent || "")));
    await ev(() => document.querySelector("[data-bot=confirm-ok]").click()); await wait(400);
    const after = await ev(() => ({ n: document.querySelectorAll("[data-bot=feed-entry]").length, place: document.querySelector("[data-bot=scene]")?.dataset.botPlace, joined: /joins the party/.test(document.querySelector(".adv-feed").textContent) }));
    t.ok(`co-op: the story is kept and says who joined (${before} → ${after.n})`, after.n > before && after.place === "Deepfall Mine" && after.joined);

    // 6: End session lists both heroes for advancement.
    await ev(() => document.querySelector("[data-bot=act-endsession]").click()); await wait(150);
    await ev(() => document.querySelector("[data-bot=confirm-ok]").click()); await wait(300);
    t.eq("End session lists every hero in the story for advancement", await ev(() => document.querySelectorAll("[data-bot=advance-hero]").length), 2);
    await ev(() => document.querySelectorAll(".modal-x").forEach((x) => x.click())); await wait(150);

    // 7: a GM party call reaches all four heroes on this device, one after another.
    const calls = await ev(async () => {
      const { Wizard } = await import("/src/wizard.js"); Wizard.quick(); Wizard.quick();
      const { Table } = await import("/src/table.js");
      Table.partyAction("round"); Table.render && Table.render();
      await new Promise((r) => setTimeout(r, 150));
      const first = document.querySelectorAll("[data-bot=party-action]").length;
      const a = Table.state.action; const c = (await import("/src/store.js")).Store.list()[0];
      Table.runAction(a, c);
      await new Promise((r) => setTimeout(r, 150));
      return { first, after: document.querySelectorAll("[data-bot=party-action]").length };
    });
    t.eq("GM party call: a prompt for each of 4 heroes, then 3 after one answers", calls, { first: 4, after: 3 });
    await ev(() => document.querySelectorAll(".modal-x").forEach((x) => x.click()));

    // 8: shift rests and the clock.
    const clock = await ev(async () => {
      const { Adventure } = await import("/src/adventure.js");
      const idx = () => { const c = Adventure.load().clock; return c.day * 4 + c.shift; };
      const [a, b] = (await import("/src/store.js")).Store.list();
      const i0 = idx();
      Adventure.fromRest({ charId: a.id, kind: "shift", text: "full" }); const i1 = idx();
      Adventure.fromRest({ charId: b.id, kind: "shift", text: "full" }); const i2 = idx();
      Adventure.passShift(); const i3 = idx();
      Adventure.fromRest({ charId: a.id, kind: "shift", text: "full" }); const i4 = idx();
      return [i1 - i0, i2 - i1, i4 - i3];
    });
    t.eq("shift rest passes a shift; a second sleeper the same night does not; a later sleep does", clock, [1, 0, 1]);

    page._errors.slice(0, 5).forEach((e) => t.ok("  error: " + e, false));
    t.eq("no JS errors", page._errors.length, 0);
    await page.close();

    // 9–11 (full campaign run): story homes, the whole table fights, dead heroes sit out.
    const p2 = await newPage({ soloMode: true }, { width: 390, height: 844 });
    await p2.goto(baseURL + "/index.html", { waitUntil: "networkidle" }); await p2.waitForTimeout(250);
    const r2 = await p2.evaluate(async () => {
      const { Wizard } = await import("/src/wizard.js"); const { Adventure } = await import("/src/adventure.js");
      const { Combat } = await import("/src/combat.js"); const { Store } = await import("/src/store.js"); const { SoloMode } = await import("/src/solo.js");
      const ui = await import("/src/ui.js");
      const a = Wizard.quick(), b = Wizard.quick(), c = Wizard.quick();
      const answer = async (yes) => { await new Promise((r) => setTimeout(r, 60)); const btn = document.querySelector(yes ? "[data-bot=confirm-ok]" : "[data-bot=confirm-cancel]"); if (btn) btn.click(); };
      await Adventure.setHero(a.id); Adventure.startScene({ place: "Party camp" });
      let pr = Adventure.setHero(b.id); await answer(true); await pr;            // B joins A's story
      pr = Adventure.setHero(c.id); await answer(false); await pr;               // C opens their own story
      Adventure.post({ kind: "note", text: "C alone" });
      const cScope = Adventure.scope();
      await Adventure.setHero(a.id);                                             // A goes home, no question asked
      const asked = !!document.querySelector("[data-bot=confirm-ok]");
      const out = { home: Adventure.scope() !== cScope && Adventure.load().scenes.some((x) => x.place === "Party camp"), asked };
      // The fight brings in the story's party (A and B), not C; a dead hero sits out.
      Store.update(b.id, (ch) => { ch.state.deathRolls = { successes: 0, failures: 0 }; });
      Combat.save({ round: 0, combatants: [] });
      Adventure.startFight(Adventure.foeFromData("npc", DRAGONBANE_NPCS[0].id));
      const st = Combat.load();
      out.fighters = st.combatants.filter((x) => x.kind === "hero" && !x.isArmyOfOneSecondary).map((x) => x.charId).sort().join() === [a.id, b.id].sort().join();
      Store.update(b.id, (ch) => { ch.state.hp = 0; ch.state.deathRolls = { successes: 0, failures: 3 }; });
      Combat.mutate((s) => { const bc = s.combatants.find((x) => x.charId === b.id); s.combatants.forEach((x) => { x.done = x.charId === b.id ? false : true; }); bc.init = 1; });
      window.__go("story"); await new Promise((r) => setTimeout(r, 300));
      const nowName = document.querySelector("[data-bot=fighter][data-bot-now='1']")?.dataset.botName || "";
      out.deadSkipped = nowName !== b.identity.name && !!document.querySelector("[data-bot=next-round]");
      return out;
    });
    t.ok("co-op: a hero goes back to their own story without being asked to join another", r2.home && !r2.asked);
    t.ok("one device: a fight brings in the story's party, not heroes from other stories", r2.fighters);
    t.ok("a dead hero takes no more turns (the card offers Next round instead)", r2.deadSkipped);
    p2._errors.slice(0, 5).forEach((e) => t.ok("  error (2): " + e, false));
    await p2.close();
  },
};
