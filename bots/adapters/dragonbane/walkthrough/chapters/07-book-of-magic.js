/* Chapter 7 — the Book of Magic: Ilsa learns the eight new schools open to a mage
   (Harmonism belongs to bards — chapter 8), casts every trick and spell, and uses the
   schools' extras: summons, crafting, brewing and drinking, tracking, corruption, familiar. */
const { sheet, refill, upd, learnSchool, castSpell } = require("../lib");

const NAMES = { demonology: "Demonology", illusionism: "Illusionism", necromancy: "Necromancy", symbolism: "Symbolism", witchcraft: "Witchcraft", alchemy: "Alchemy", enchanting: "Enchanting", dracomancy: "Dracomancy" };

module.exports = async (rec, sh) => {
  const id = sh.mem.mage;
  rec.chapter("book-of-magic", "7. The Book of Magic: nine more schools",
    "With the Book of Magic switched on (Settings → Full rules), Ilsa studies the new schools. Each has its own magic skill (INT). Some schools have extras in the app: summons join a roster, enchantments become items, brews become doses you can drink, lasting spells can be tracked.");

  // Open a spell's sheet (tap the card) and tap one of its extra buttons.
  const extra = async (name, label, title, text, cover) => {
    await sheet(rec, id, "magic");
    await rec.step(title, text, {
      do: async () => {
        await rec.ev((n) => { const c = [...document.querySelectorAll(".spell-card")].find((x) => x.dataset.rule === "spell:" + n); c.scrollIntoView({ block: "center" }); c.querySelector(".sc-open").click(); }, name);
        await rec.page.waitForTimeout(250);
        await rec.tap(label, { sel: ".modal-back button" });
      }, settle: 500, cover });
    await rec.closeDialogs();
  };

  const firsts = {};
  for (const school of Object.keys(NAMES)) {
    const pool = await learnSchool(rec, id, school);
    firsts[school] = pool;
    await sheet(rec, id, "magic");
    await rec.step(`${NAMES[school]}: ${pool.tricks.length} tricks, ${pool.spells.length} spells`,
      school === "dracomancy"
        ? "**Dracomancy**, the magic of dragons, can't be chosen when a hero is made — it is only learned in play (from a dragon, or a rare book). It costs **6 WP per power level**, not 2."
        : `Ilsa learns all of **${NAMES[school]}**. Its spells are rolled with the ${NAMES[school]} skill (INT).`,
      { cover: [`school:${school}`] });
    for (const t of pool.tricks) await castSpell(rec, id, t, { trick: true, school });
    for (const s of pool.spells) await castSpell(rec, id, s, { school });
    await rec.closeDialogs();
  }

  // ---- the schools' extras ----
  const summon = (await rec.ev(() => [...document.querySelectorAll(".spell-card")].map((c) => c.dataset.rule.slice(6))))
    .find(Boolean);
  const findWith = async (label) => rec.ev(async ({ id, label }) => {
    const { Store } = await import("/src/store.js"); const { isSummonSpell, isTrackableSpell } = await import("/src/derived.js");
    const c = Store.get(id); const all = [...c.spells.known];
    const f = label === "summon" ? all.find((x) => isSummonSpell(x))
      : label === "track" ? all.find((x) => isTrackableSpell(x) && !isSummonSpell(x) && !["enchanting", "alchemy"].includes(x.school))
      : all.find((x) => x.school === label);
    return f ? f.name : null;
  }, { id, label });
  void summon;

  const sName = await findWith("summon");
  if (sName) await extra(sName, "+ Summon", `Summon: ${sName}`, `A spell that calls up a creature has **+ Summon** in its sheet. Tap it: the creature joins Ilsa's **Summons & Companions** roster, where its HP is tracked.`, ["ui:summon", "rule:summons"]);
  await sheet(rec, id, "gear");
  await rec.step("Summons & Companions", "The roster lists each summon or companion with its own HP − / +. A summon in a fight can be added to the Fight tab too.", { focus: ".panel h3", cover: ["ui:companions"] });

  const eName = await findWith("enchanting");
  if (eName) await extra(eName, "+ Craft", `Enchanting: craft ${eName}`, "Enchanting binds magic into an object. **+ Craft** adds the enchanted item to Ilsa's inventory.", ["ui:craft", "rule:enchanting"]);
  const aName = await findWith("alchemy");
  if (aName) {
    await extra(aName, "+ Brew", `Alchemy: brew ${aName}`, "Alchemy makes potions. **+ Brew** puts one dose in the inventory.", ["ui:brew", "rule:alchemy"]);
    await rec.step("Drink a dose", "Open the dose in **Gear** and tap **🧪 Use**: the app reads what the potion does, asks who drinks it, applies it and uses up the dose.", {
      do: async () => { await rec.ev(async ({ id, n }) => { const { Store } = await import("/src/store.js"); const { SpellAutomation } = await import("/src/spell-automation.js"); const c = Store.get(id); const i = c.inventory.items.findIndex((x) => x.name === n + " (dose)"); SpellAutomation.usePotion(id, c.inventory.items[i], i); }, { id, n: aName }); await rec.page.waitForTimeout(250); await rec.tap("Use (consume dose)", { sel: ".modal-back button", soft: true }); },
      settle: 500, cover: ["ui:potion-use"] });
    await rec.closeDialogs();
  }
  const tName = await findWith("track");
  if (tName) await extra(tName, "+ Track", `Track a lasting spell: ${tName}`, "Spells that last (or need **concentration**) have **+ Track**. Tracked effects sit in the *Active Spells & Effects* panel; a concentration spell ends the moment Ilsa takes damage.", ["ui:track-effect", "rule:concentration"]);
  await sheet(rec, id, "magic");
  await rec.step("Active spells & effects", "The panel lists what is running. Tap ✕ when a spell ends (Undo brings it back).", { focus: ".panel", cover: ["ui:effects-panel"] });

  // Corruption — permanent WP loss.
  await upd(rec, id, "c.state.wpPenalty = 2;");
  await sheet(rec, id, "magic");
  await rec.click("#sheet-edit", { soft: true });
  await rec.step("Corruption: permanent WP loss", "Some rituals and dark schools (Demonology, Necromancy) cost WP **for good**. In ✎ Edit the Magic tab has a **Permanent WP loss** control: Ilsa has lost 2, so her max WP drops by 2.", {
    focus: ".wp-pen", cover: ["rule:corruption", "ui:wp-penalty"] });
  await upd(rec, id, "c.state.wpPenalty = 0;");

  // Familiar.
  await sheet(rec, id, "magic");
  await rec.step("Bind a familiar", "In ✎ Edit, the **Familiar** panel binds a familiar. A mage may give it up to **half their max WP**; the two pools are kept apart.", {
    do: async () => { await rec.ev(() => { const p = [...document.querySelectorAll(".panel")].find((x) => /Familiar/.test(x.querySelector("h3")?.textContent || "")); p.scrollIntoView({ block: "center" }); p.querySelector("input").value = "Ash the raven"; }); await rec.tap("Bind familiar"); },
    settle: 500, cover: ["rule:familiar", "ui:familiar-bind"] });
  await rec.step("Move WP to the familiar", "The arrows move WP from Ilsa to Ash (never above the cap) and back. Releasing the familiar returns its WP.", {
    do: async () => { await rec.ev(() => { const p = [...document.querySelectorAll(".panel")].find((x) => /Familiar/.test(x.querySelector("h3")?.textContent || "")); p.scrollIntoView({ block: "center" }); const b = p.querySelector('button[title="move 1 WP to familiar"]'); if (b) b.click(); }); await rec.page.waitForTimeout(250); for (let i = 0; i < 2; i++) await rec.ev(() => { const b = document.querySelector('button[title="move 1 WP to familiar"]'); if (b) b.click(); }); },
    settle: 400, focus: ".panel", cover: ["ui:familiar-transfer"] });
  await rec.click("#sheet-edit", { soft: true });
  await refill(rec, id);
};
