/* Chapter 11 — the Merchant (Elf, Young): money, carrying capacity, what takes a slot and what
   doesn't, over-encumbrance, the three-weapons limit, adding and removing items (with Undo). */
const { loadData, buildHero, sheet, refill, upd } = require("../lib");

module.exports = async (rec, sh) => {
  const data = sh.data || (sh.data = loadData(sh.root));
  const { D } = data;
  rec.chapter("merchant", "11. Tamsin the Merchant: money and what you can carry",
    "Tamsin, a young Elf merchant, counts coin and packs a cart's worth of goods into one backpack. The app counts slots the way the rules do.");

  const id = await buildHero(rec, data, { kin: "elf", profession: "merchant", age: "young", name: "Tamsin Vael", gear: 0,
    appearance: "Embroidered coat, a ledger always under one arm", weakness: "Can't pass up a bargain", memento: "The first coin she ever earned" });
  sh.mem.merchant = id;
  const reset = (extra = "") => upd(rec, id, `c.attributes.STR = 10; c.inventory.items = []; c.inventory.money = { gold: 0, silver: 0, copper: 0 }; ${extra}`);
  const gear = async () => { await sheet(rec, id, "gear"); await rec.ev(() => { const h = [...document.querySelectorAll("#screen h3")].find((x) => /Inventory/i.test(x.textContent)); if (h) h.scrollIntoView({ block: "start" }); }); };

  await reset("c.inventory.money = { gold: 3, silver: 12, copper: 40 };");
  await gear();
  await rec.step("Money", `Gold, silver and copper with − / + (hold to repeat). 1 gold = ${D.currency.goldToSilver} silver, 1 silver = ${D.currency.silverToCopper} copper.`, {
    do: async () => { await rec.ev(() => { const m = document.querySelector(".money"); if (m) m.scrollIntoView({ block: "center" }); }); await rec.click(".money .coin .step:last-child"); }, focus: ".money", cover: ["rule:money", "rule:currency"] });
  await reset();
  await gear();
  await rec.step("Carrying capacity", "Tamsin has STR 10: she can carry **STR ÷ 2 = 5** normal items (rounded up). Each item with weight 1 takes a slot; heavier items take more.", {
    cover: ["rule:encumbrance-limit"] });
  await reset(`c.inventory.items.push({ name: "Backpack", weight: 0 });`);
  await gear();
  await rec.step("A backpack", "A **backpack** raises the limit by 2 (only one counts): 7 slots.", { cover: ["rule:backpack"] });
  await reset(`c.inventory.money = { gold: 60, silver: 80, copper: 10 };`);
  await gear();
  await rec.step("Coins weigh", "Fewer than 100 coins are tiny. **150 coins take 1 slot**, 200 take 2, and so on — the slot line says so.", { cover: ["rule:coin-weight"] });
  await reset(`c.inventory.items.push({ name: "Food ration (×7)", weight: 1 }, { name: "Quiver (arrows ×14)", weight: 1 }, { name: "Slingstones", weight: 1 });`);
  await gear();
  await rec.step("Rations, quivers, slingstones", "**4 food rations share one slot** (7 rations = 2 slots), a **quiver** is 1 slot however many arrows, and slingstones take none.", { cover: ["rule:rations-group", "rule:quiver", "rule:slingstones"] });
  await reset(`c.inventory.tiny = [{ name: "Ring" }, { name: "Chalk" }]; c.inventory.mementos = ["The first coin she ever earned"];`);
  await gear();
  await rec.step("Tiny items and mementos", "**Tiny items** (a ring, chalk) and your **memento** never take a slot. They're listed under the backpack.", { cover: ["rule:tiny-items", "rule:memento-weightless"] });

  // Add, edit, remove (Edit layer)
  await reset();
  await gear();
  await rec.click("#sheet-edit", { soft: true });
  await rec.step("Add an item", "In **✎ Edit**, type a name and a weight under the backpack and tap **Add**.", {
    do: async () => { await rec.fill(".inv-add input[type=text]", "Bolt of silk"); await rec.tap("Add", { exact: true, sel: ".inv-add button" }); }, cover: ["ui:add-item"] });
  await rec.step("Change a weight", "Tap an item's weight chip to change it.", { do: () => rec.click(".wt-chip", { soft: true }), cover: ["ui:item-weight"] });
  await rec.step("Remove an item — and Undo", "Tap ✕ to remove an item. A toast offers **Undo** for a few seconds.", {
    do: () => rec.click(".inv-row [aria-label^=Remove], .inv-row button[title*=emove]", { soft: true }), settle: 300, focus: ".toast", cover: ["ui:undo-toast"] });
  await rec.tap("Undo", { soft: true });
  await rec.click("#sheet-edit", { soft: true });

  // Over-encumbered
  await reset(`for (let i = 0; i < 7; i++) c.inventory.items.push({ name: "Bale of wool " + (i + 1), weight: 1 });`);
  await refill(rec, id);
  await gear();
  await rec.step("Over-encumbered", "Seven items, five slots: Tamsin is **over-encumbered**. The slot squares turn red, and to move in a fight or travel a shift she must first succeed at a **STR roll**.", {
    cover: ["rule:over-encumbered"] });
  await rec.step("Roll STR to move", "Tap **⚖ Roll STR to move**.", { dice: [[20, 7]], do: async () => { await rec.tap("Roll STR to move"); await rec.bot("roll-go", {}, { soft: true }); }, settle: 600, cover: ["rule:str-roll-to-move"] });
  await rec.closeDialogs();

  // Wearing and holding
  await reset(`for (const n of ["Dagger", "Short sword", "Handaxe", "Small shield", "Leather", "Open Helmet"]) c.inventory.items.push({ name: n, weight: 1 });`);
  await gear();
  await rec.step("Wear and hold", "Tap an empty doll slot (Head, Body, Hand) to wear or hold something from the pack. Worn armor, a helmet and **up to three** weapons or shields at hand take no slots.", {
    do: async () => { await rec.ev(() => { const s = [...document.querySelectorAll(".doll-slot:not(.filled)")].find((x) => /Hand/.test(x.textContent)); if (s) s.click(); }); }, cover: ["ui:paper-doll-equip"] });
  await rec.closeDialogs();
  await upd(rec, id, `c.inventory.items.forEach(i => { if (["Dagger", "Short sword", "Handaxe"].includes(i.name)) i.equipped = true; });`);
  await gear();
  await rec.step("Only three at hand", "With three weapons already at hand, try to hold the shield as a fourth: the app refuses — **three** weapons or shields at hand, one armor and one helmet.", {
    do: async () => { await rec.ev(() => { const t = [...document.querySelectorAll(".bp-tile")].find((x) => /Small shield/.test(x.textContent)); if (t) t.click(); }); await rec.page.waitForTimeout(250); await rec.tap("Hold", { sel: ".modal-back button", soft: true }); }, settle: 300, cover: ["rule:three-weapons-cap"] });
  await rec.closeDialogs();
};
