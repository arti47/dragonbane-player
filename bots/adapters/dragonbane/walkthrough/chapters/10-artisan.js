/* Chapter 10 — the Artisan (Human, Old): every piece of gear and every instrument in the
   rulebook, opened in its item sheet; a damaged weapon and its Crafting repair. */
const { loadData, buildHero, sheet, refill, upd } = require("../lib");

module.exports = async (rec, sh) => {
  const data = sh.data || (sh.data = loadData(sh.root));
  const { D } = data;
  rec.chapter("artisan", "10. Mira the Artisan: every item in the rulebook",
    "Mira, an old Human artisan, lays out her workshop: every item of gear and every musical instrument, each opened in its **item sheet** (cost, weight, what it does). Then a weapon gets damaged and she repairs it.");

  const id = await buildHero(rec, data, { kin: "human", profession: "artisan", age: "old", name: "Mira Copperhand", gear: 0,
    appearance: "Leather apron, burn-scarred hands", weakness: "Can't resist taking things apart", memento: "Her master's tiny hammer" });
  sh.mem.artisan = id;

  const SHOWN_JS = JSON.stringify([...D.gear, ...D.instruments].map((g) => g.name));
  const show = async (item, kind) => {
    await upd(rec, id, `const SHOWN = ${SHOWN_JS}; c.inventory.items = c.inventory.items.filter(i => !SHOWN.includes(i.name)); c.inventory.items.push({ name: ${JSON.stringify(item.name)}, weight: ${item.weight ?? 1} });`);
    await sheet(rec, id, "gear");
    await rec.step(`${kind}: ${item.name}`, `${item.effect || "—"} *Cost ${item.cost || "—"}, weight ${item.weight ?? 1}${item.weight === 0 ? " (tiny: doesn't take a slot)" : ""}.*`, {
      do: async () => { await rec.ev((n) => { const t = [...document.querySelectorAll(".bp-tile")].find((x) => (x.getAttribute("aria-label") || "").startsWith(n + ",") || x.querySelector(".bp-name")?.textContent === n); if (t) { t.scrollIntoView({ block: "center" }); t.click(); } }, item.name); },
      settle: 300, cover: [`gear:${item.name}`] });
    await rec.closeDialogs();
  };
  for (const g of D.gear) await show(g, g.category ? g.category[0].toUpperCase() + g.category.slice(1) : "Gear");
  for (const g of D.instruments) await show(g, "Instrument");
  await upd(rec, id, `const SHOWN = ${SHOWN_JS}; c.inventory.items = c.inventory.items.filter(i => !SHOWN.includes(i.name));`);

  // A damaged weapon and its repair.
  await upd(rec, id, `c.inventory.items.push({ name: "Hammer", weight: 1, equipped: true, damaged: true }); c.skills.Crafting = { ...(c.skills.Crafting || {}), level: Math.max(14, (c.skills.Crafting || {}).level || 0) };`);
  await refill(rec, id);
  await sheet(rec, id, "gear");
  await rec.step("A damaged weapon", "A parried blow that deals more damage than a weapon's or shield's **durability** damages it: marked 💥 *damaged*, it can't be used until it's repaired. (Durability is a fixed rating, not a counter.)", {
    do: async () => { await rec.ev(() => { const t = [...document.querySelectorAll(".doll-slot.filled, .bp-tile")].find((x) => /Hammer/.test(x.textContent)); if (t) t.click(); }); }, cover: ["rule:damaged-item"] });
  await rec.step("Repair (Crafting)", "In its item sheet tap **🔧 Repair (Crafting roll)**: on a success the damage is gone.", {
    dice: [[20, 6]], do: async () => { await rec.tap("Repair"); await rec.bot("roll-go"); }, settle: 700, focus: ".modal-back .roll-result", cover: ["rule:repair"] });
  await rec.closeDialogs();
  await rec.step("Mastercrafted", `A **mastercrafted** weapon costs ×${D.mastercrafted.costMultiplier}, needs ${-D.mastercrafted.strRequirementMod} less STR and has +${D.mastercrafted.durabilityMod} durability. The Book's Weapons chapter lists it.`, { do: () => sheet(rec, id, "gear"), cover: ["rule:mastercrafted"] });
};
