/* Chapter 6 — the Mage (Elf, Old): magic rules, then every core-school trick and spell
   (General, Animism, Elementalism, Mentalism, with the Book of Magic additions). */
const { loadData, buildHero, sheet, refill, upd, learnSchool, castSpell } = require("../lib");

module.exports = async (rec, sh) => {
  const data = sh.data || (sh.data = loadData(sh.root));
  rec.chapter("mage", "6. Ilsa the Mage: how magic works, and every core spell",
    "Ilsa is an old Elf mage of Elementalism. First the magic rules (power levels, WP, Dragons and Demons, the magical mishap table, metal, the grimoire, Power from the Body); then she learns and casts every trick and spell of the four core schools — including the extra spells the Book of Magic adds to them. Between spells we top her WP back up so the walkthrough can keep going; in play you'd rest.");

  const id = await buildHero(rec, data, { kin: "elf", profession: "mage", age: "old", school: "elementalism", name: "Ilsa Moonwhisper",
    spells: { tricks: ["Ignite", "Puff of Smoke", "Sense Magic"], known: ["Fireball", "Gust of Wind", "Dispel"] }, gear: 0,
    appearance: "Silver braids, ink-stained fingers", weakness: "Hoards forbidden books", memento: "A cracked hourglass" });
  sh.mem.mage = id;

  await sheet(rec, id, "magic");
  await rec.step("The Magic tab", "Ilsa's spells are **cards**: school sigil, rank stars, and the WP cost (a trick 1 WP; a spell 2 WP per power level). Tap a card to read it; **Cast** casts it.", { cover: ["screen:magic-tab"] });
  await rec.step("Read a spell", "Tap the card itself to read the full text.", { do: () => rec.click(".spell-card .sc-open"), cover: ["ui:spell-sheet"] });
  await rec.closeDialogs();

  // ---- the casting rules, shown once each ----
  const fb = { name: "Fireball", rank: 1, text: "" };
  await refill(rec, id);
  await rec.step("Casting: the dialog", "Tap **Cast** on Fireball. Choose the **power level** (1–3) with − / +; each level costs 2 WP. The strip shows your Elementalism skill: roll that or lower.", {
    do: async () => { await rec.ev(() => { const c = [...document.querySelectorAll(".spell-card")].find((x) => x.dataset.rule === "spell:Fireball"); c.querySelector(".cast-btn").click(); }); }, cover: ["rule:power-level", "ui:cast-dialog"] });
  await rec.step("Power level 3", "Tap **+** twice: power level 3 costs 6 WP and makes the spell stronger (Fireball: more dice of damage).", {
    do: async () => { for (let i = 0; i < 2; i++) await rec.tap("+", { exact: true, sel: ".modal-back .roll-ctl button" }); }, cover: ["rule:power-level-3"] });
  await rec.step("Cast — a success", "Tap **Cast**. The roll succeeds, WP is spent, and a **spell resolution** card works out the effect: pick the target, roll the damage, apply it (armor counts).", {
    dice: [[20, 4]], do: () => rec.click(".modal-back .roll-go"), settle: 800, cover: ["rule:cast-success", "ui:spell-resolution"] });
  await rec.closeDialogs();
  await refill(rec, id);
  await rec.step("A Dragon when casting", "Roll a **1** (a Dragon): the spell works and you choose a bonus — double damage or range, no WP cost, or cast another spell at once (with a bane). It also marks the skill for advancement.", {
    dice: [[20, 1]], do: async () => { await rec.ev(() => [...document.querySelectorAll(".spell-card")].find((x) => x.dataset.rule === "spell:Fireball").querySelector(".cast-btn").click()); await rec.click(".modal-back .roll-go"); }, settle: 800, cover: ["rule:cast-dragon", "rule:advancement-mark-dragon"] });
  await rec.closeDialogs();
  await refill(rec, id);
  await rec.step("A failed cast", "Roll above the skill: the spell fails but **the WP is still spent**. You may **push** the roll: take a condition of your choice and roll again.", {
    dice: [[20, 17]], do: async () => { await rec.ev(() => [...document.querySelectorAll(".spell-card")].find((x) => x.dataset.rule === "spell:Fireball").querySelector(".cast-btn").click()); await rec.click(".modal-back .roll-go"); }, settle: 800, cover: ["rule:cast-fail-wp-spent", "rule:push"] });
  await rec.step("Push the cast", "Tap a condition (here **Angry**, which banes INT rolls) and the spell is rolled again.", {
    dice: [[20, 5]], do: () => rec.bot("push", { cond: "angry" }), settle: 800, cover: ["rule:push-condition"] });
  await rec.closeDialogs();
  // The magical mishap table: a Demon on a cast, every result.
  const MISHAP = await rec.ev(async () => (await import("/src/core.js")).MISHAPS);
  for (let k = 1; k <= 20; k++) {
    await refill(rec, id);
    await rec.step(`Magical mishap ${k}`, `A **Demon** (20) when casting: the spell fails, WP is spent, and you roll D20 on the **magical mishap** table. Result ${k}: ${MISHAP[k - 1]}`, {
      rule: "Demon on a spell: roll D20 on the magical mishap table; results 1–6 give a condition, 7 damage, 8 lost WP…",
      dice: [[20, 20], [20, k]], do: async () => { await rec.ev(() => [...document.querySelectorAll(".spell-card")].find((x) => x.dataset.rule === "spell:Fireball").querySelector(".cast-btn").click()); await rec.click(".modal-back .roll-go"); }, settle: 800, focus: ".modal-back .roll-result", cover: [`mishap:${k}`, "rule:cast-demon"] });
    await rec.closeDialogs();
  }
  await refill(rec, id);
  await upd(rec, id, `c.state.wp = 1;`);
  await rec.step("Not enough WP — Power from the Body", "With 1 WP left, a power-level-1 spell (2 WP) is refused. **Power from the Body** lets a desperate mage turn HP into WP: pick a die (D4…D20), take that much damage and gain that much WP — any excess is lost after the cast.", {
    do: async () => { await rec.ev(() => [...document.querySelectorAll(".spell-card")].find((x) => x.dataset.rule === "spell:Fireball").querySelector(".cast-btn").click()); await rec.click(".modal-back .roll-go"); }, settle: 600, cover: ["rule:not-enough-wp", "rule:power-from-the-body"], focus: ".modal-back .pfb-die" });
  await rec.step("Use Power from the Body (D6)", "Tap **D6**: Ilsa takes the rolled damage and gains as much WP.", { dice: [[6, 4]], do: () => rec.tap("D6", { sel: ".modal-back button" }), cover: ["rule:power-from-the-body-used"] });
  await rec.closeDialogs();
  // Metal blocks magic.
  await upd(rec, id, `c.inventory.items.push({ name: "Chainmail", weight: 2, equipped: true });`);
  await refill(rec, id); await sheet(rec, id, "magic");
  await rec.step("Metal stops magic", "Wearing **chainmail** (metal), Ilsa can't cast at all: the Cast button is disabled and says why. Inventory metal doesn't matter — only worn armor and weapons at hand.", {
    do: async () => { await rec.ev(() => [...document.querySelectorAll(".spell-card")].find((x) => x.dataset.rule === "spell:Fireball").querySelector(".cast-btn").click()); }, cover: ["rule:metal-blocks-magic"] });
  await rec.closeDialogs();
  await upd(rec, id, `c.inventory.items = c.inventory.items.filter(i => i.name !== "Chainmail");`);
  // Grimoire: prepared vs unprepared.
  await upd(rec, id, `const s = c.spells.known.find(x => x.name === "Gust of Wind"); if (s) s.prepared = false;`);
  await sheet(rec, id, "magic");
  await rec.step("The grimoire", "A spell that isn't **prepared** sits in the grimoire (marked *Grimoire*). It can still be cast, but from the book it takes twice as long — tick *Cast Unprepared*. After a shift rest the app asks which spells to prepare.", {
    focus: ".spell-card.grimoire", cover: ["rule:grimoire"] });
  await rec.step("Prepare spells after a shift rest", "Take a **shift rest** (Rest → Shift): HP, WP and conditions are restored, then the **Prepare Grimoire Spells** list opens — tick the spells to keep ready.", {
    do: async () => { await rec.ev(async (id) => { const { Sheet } = await import("/src/sheet.js"); Sheet.use(id); Sheet.rest("shift"); }, id); }, settle: 600, cover: ["rule:shift-rest", "rule:prepare-spells"] });
  await rec.closeDialogs();
  // Learn a spell (the dialog), then every school.
  await sheet(rec, id, "magic");
  await rec.step("Learn a spell or school", "In **✎ Edit**, **＋ Learn a spell or school** adds spells as Ilsa finds them (Dracomancy can only be learned this way, in play).", {
    do: async () => { await rec.click("#sheet-edit", { soft: true }); await rec.tap("Learn a spell or school"); }, cover: ["ui:learn-magic"] });
  await rec.closeDialogs();
  await rec.click("#sheet-edit", { soft: true });

  for (const school of ["general", "animism", "elementalism", "mentalism"]) {
    const pool = await learnSchool(rec, id, school);
    await sheet(rec, id, "magic");
    await rec.step(`${school[0].toUpperCase() + school.slice(1)}: ${pool.tricks.length} tricks, ${pool.spells.length} spells`,
      `Ilsa learns all of ${school === "general" ? "General Magic" : school[0].toUpperCase() + school.slice(1)} (core spells plus the Book of Magic's additions). Each one is cast below.`, { cover: [`school:${school}`] });
    for (const t of pool.tricks) await castSpell(rec, id, t, { trick: true, school });
    for (const s of pool.spells) await castSpell(rec, id, s, { school });
    await rec.closeDialogs();
  }
};
