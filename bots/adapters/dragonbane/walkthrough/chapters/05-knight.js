/* Chapter 5 — other ways to get a hero (Quick hero, the five pre-mades, deleting a hero), the
   Knight (Dwarf) against every Bestiary monster, and death & dying on a quick hero. */
const { loadData, buildHero, sheet, refill, upd, fightScreen, clearFight, addViaSelect, short } = require("../lib");

module.exports = async (rec, sh) => {
  const data = sh.data || (sh.data = loadData(sh.root));
  const { monsters, pregens } = data;
  rec.chapter("knight", "5. Brann the Knight: other heroes, every monster, death and dying",
    "First the two quick ways to get a hero. Then Brann, a Dwarf knight, faces every monster in the Bestiary one by one — each attacks with its own D6 table, as many times a turn as its **Ferocity**. Last, a throwaway quick hero shows how dying works.");

  // ---- Quick hero and the pre-mades ----
  await rec.step("Quick hero", "On the Hero tab tap **Quick hero**: the app picks kin, profession, age, skills and gear at random, checking every step with the wizard's own rules, so it's always a legal hero.", {
    do: async () => { await rec.go("home"); await rec.bot("quick-hero"); }, settle: 900, cover: ["hero:quick"] });
  const quickId = await rec.ev(() => localStorage.getItem("dragonbane.lastHero") || (JSON.parse(localStorage.getItem("dragonbane.characters") || "[]").slice(-1)[0] || {}).id);
  sh.mem.quick = quickId;
  for (const p of pregens) {
    await rec.step(`Pre-made: ${p.name}`, `Hero tab → **Pre-made** → **${p.name}**, ${p.kin ? p.kin + " " : ""}${p.profession}. One of the five Core Set heroes, ready to play: attributes, skills, gear and abilities as printed.`, {
      do: async () => { await rec.go("home"); await rec.bot("use-pregen"); await rec.page.waitForTimeout(250); await rec.bot("pregen-card", { name: p.name }); await rec.bot("confirm-ok", {}, { soft: true }); }, settle: 700, cover: [`pregen:${p.name}`] });
  }
  await rec.go("home");
  await rec.step("The Heroes screen", "Every hero on this device, as cards: crest, HP / WP, conditions. Tap one to open it.", { cover: ["screen:heroes"] });
  const pgIds = await rec.ev((names) => JSON.parse(localStorage.getItem("dragonbane.characters") || "[]").filter((c) => names.includes(c.identity.name)).map((c) => c.id), pregens.map((p) => p.name));
  await rec.step("Delete a hero", "Open a hero, tap **✎ Edit**, scroll to the bottom and tap **Delete hero**. The app asks first. We remove the pre-mades again (Undo would bring one back).", {
    do: async () => { await sheet(rec, pgIds[0], "story"); await rec.click("#sheet-edit", { soft: true }); await rec.tap("Delete", { sel: "button" }); }, cover: ["hero:delete"] });
  await rec.bot("confirm-ok", {}, { soft: true });
  await rec.ev(async (ids) => { const { Store } = await import("/src/store.js"); ids.forEach((i) => Store.get(i) && Store.remove(i)); }, pgIds);
  await rec.ev(() => { if (localStorage.getItem("dragonbane.editMode") === "1") localStorage.setItem("dragonbane.editMode", "0"); });

  // ---- Brann ----
  const id = await buildHero(rec, data, { kin: "dwarf", profession: "knight", age: "adult", name: "Brann Ironvow", gear: 0,
    appearance: "Braided red beard, a dented breastplate", weakness: "Never retreats", memento: "His order's iron ring" });
  sh.mem.knight = id;

  for (const m of monsters) {
    await clearFight(rec); await refill(rec, id);
    await upd(rec, id, "c.state.hp = 99;");
    await fightScreen(rec);
    const atk = (m.attacks || []).map((a, i) => `${i + 1}. ${a.name}${a.damage ? ` (${a.damage})` : ""}`).join(" · ");
    await rec.step(`Monster: ${m.name}`, `Fight tab → **Add Bestiary monster…** → ${m.name}. **HP ${m.hp}**, armor ${m.armor}, movement ${m.mov}, **Ferocity ${m.ferocity || 1}**. A monster never rolls to hit: it rolls D6 on its own attack table — ${atk || "see its card"}. Tap **🎲 Roll D6 attack table**.`, {
      dice: Array.from({ length: m.ferocity || 1 }, (_, k) => [6, ((k * 2) % 6) + 1]),
      do: async () => {
        await addViaSelect(rec, "Add a hero", id).catch(() => {});
        await addViaSelect(rec, "Add Bestiary monster", m.id);
        await rec.ev(() => import("/src/combat.js").then(({ Combat }) => import("/src/roller.js").then(({ Roller }) => Roller.monsterTableRoll(Combat.load().combatants.find((c) => c.kind === "monster")))));
      }, settle: 700, focus: ".modal-back .roll-result", cover: [`monster:${m.name}`, ...((m.ferocity || 1) > 1 ? ["rule:ferocity"] : [])] });
    await rec.closeDialogs();
  }
  await clearFight(rec); await refill(rec, id);

  // ---- death and dying, on the quick hero ----
  const q = quickId;
  const qname = await rec.ev((q) => (JSON.parse(localStorage.getItem("dragonbane.characters") || "[]").find((c) => c.id === q) || {}).identity?.name, q);
  await upd(rec, q, "c.state.hp = 0; c.state.deathRolls = { successes: 0, failures: 0 };");
  await sheet(rec, q);
  await rec.step(`${qname} falls to 0 HP`, "At **0 HP** a hero is **dying**: the sheet turns red and a dying panel appears with **Death roll**, **Rally** and **Saved (Healing)**. On their turn a dying hero makes a death roll — D20 against **CON**.", {
    cover: ["rule:dying"] });
  const dr = async (title, text, die, cover) => { await rec.step(title, text, { dice: [[20, die]], do: async () => { await rec.ev((q) => import("/src/sheet.js").then(({ Sheet }) => Sheet.deathRollModal(q)), q); await rec.click(".modal-back .roll-go"); }, settle: 700, focus: ".modal-back .roll-result", cover }); await rec.closeDialogs(); };
  await dr("Death roll: success", "Roll CON or lower: one **success**. Three successes and the hero **stabilizes** and gets back D6 HP.", 3, ["rule:death-roll-success"]);
  await dr("Death roll: failure", "Above CON: one **failure**. Three failures and the hero **dies**.", 19, ["rule:death-roll-failure"]);
  await dr("Death roll: a Dragon", "A **1** counts as **two successes** — three in all: stabilized, back on D6 HP.", 1, ["rule:death-roll-dragon", "rule:stabilize"]);
  await upd(rec, q, "c.state.hp = 0; c.state.deathRolls = { successes: 0, failures: 0 };");
  await sheet(rec, q);
  await rec.step("Rally", "A dying hero can be **rallied** — by an ally's Persuasion roll, or (in Solo) by your own Persuasion roll without a bane. Rallied, you can act on your turn but you still make death rolls.", {
    do: () => rec.tap("Rally"), cover: ["rule:rally", "solo:self-rally"] });
  await rec.step("Damage while dying", "Every hit taken at 0 HP counts as a **failed death roll** — from any source.", {
    do: async () => { await rec.ev((q) => import("/src/store.js").then(({ Store }) => import("/src/derived.js").then((d) => Store.update(q, (c) => d.damageHero(c, 3)))), q); await sheet(rec, q); }, cover: ["rule:damage-while-dying"] });
  await rec.step("Saved by Healing", "An ally beside you who succeeds at **Healing** stops the death rolls; you get back D6 HP. Tap **Saved (Healing)**.", {
    dice: [[6, 4]], do: () => rec.tap("Saved (Healing)"), cover: ["rule:healing-save"] });
  await upd(rec, q, "c.state.hp = 0; c.state.deathRolls = { successes: 0, failures: 1 };");
  await sheet(rec, q);
  await dr("Death roll: a Demon", "A **20** is **two failures** — with the one already taken, that's three: the hero is **dead**.", 20, ["rule:death-roll-demon", "rule:death"]);
  await sheet(rec, q);
  await rec.step("Dead", "A dead hero's sheet says so; in a fight their turns are skipped. Make a new hero to carry on.", { cover: ["rule:dead"] });
};
