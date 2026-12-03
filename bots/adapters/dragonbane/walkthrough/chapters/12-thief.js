/* Chapter 12 — the Thief (Mallard, Adult): the heroic-ability picker and its requirement locks,
   every heroic ability (core + solo), and the ones the app plays for you: Robust, Focused,
   Fast Healer, Fearless, Sole Survivor, Veteran, Lightning Fast, Army of One. */
const { loadData, buildHero, sheet, refill, upd, fightScreen, clearFight, addViaSelect } = require("../lib");

module.exports = async (rec, sh) => {
  const data = sh.data || (sh.data = loadData(sh.root));
  const { D, S } = data;
  rec.chapter("thief", "12. Quill the Thief: every heroic ability",
    "Quill, a Mallard thief, collects heroic abilities. Each has a skill requirement (or none) and most cost WP to use. Some the app applies by itself; for the rest the sheet holds the text so you can use them at the table.");

  const id = await buildHero(rec, data, { kin: "mallard", profession: "thief", age: "adult", name: "Quill Featherfoot", gear: 0,
    appearance: "Ruffled green feathers, a too-big hat", weakness: "Pockets anything shiny", memento: "A lockpick bent into a ring" });
  sh.mem.thief = id;

  await sheet(rec, id, "skills");
  await rec.step("Gain a heroic ability: the picker", "In ✎ Edit, **Gain heroic ability** opens the list. Abilities whose **requirement** isn't met are locked (in a closed *Locked* section) — a heroic ability needs its skill at the listed level.", {
    do: async () => { await rec.ev((id) => import("/src/sheet.js").then(({ Sheet }) => { Sheet.use(id); Sheet.gainHeroicAbility(1); }), id); }, cover: ["ui:heroic-picker", "rule:heroic-requirement"] });
  await rec.ev(() => { const d = document.querySelector(".modal-back details.heroic-locked, .modal-back details"); if (d) d.open = true; });
  await rec.step("Locked abilities", "Open **Locked** to see what each still needs.", { focus: ".modal-back .heroic-locked", cover: ["ui:heroic-locked"] });
  await rec.closeDialogs();

  // Every ability: raise its requirement skill, then take it from the picker.
  const all = [...D.heroicAbilities, ...S.heroicAbilities];
  for (const ab of all) {
    const m = String(ab.req || "").match(/^([A-Za-z &]+?)\s+(\d+)/);
    if (m) await upd(rec, id, `const n = ${JSON.stringify(m[1].trim())}; if (c.skills[n]) c.skills[n].level = Math.max(c.skills[n].level, ${+m[2]});`);
    if (/any weapon/i.test(ab.req || "")) await upd(rec, id, `c.skills.Knives.level = Math.max(c.skills.Knives.level, 12);`);
    await rec.step(`Heroic ability: ${ab.name}`, `**Requirement:** ${ab.req || "none"}. **WP:** ${ab.wp ?? "—"}. ${ab.text}`, {
      do: async () => {
        const have = await rec.ev(({ id, n }) => import("/src/store.js").then(({ Store }) => (Store.get(id).abilities || []).some((a) => a.name === n)), { id, n: ab.name });
        if (!have) {
          await rec.ev((id) => import("/src/sheet.js").then(({ Sheet }) => { Sheet.use(id); Sheet.gainHeroicAbility(1); }), id);
          await rec.page.waitForTimeout(200);
          const ok = await rec.bot("heroic-card", { name: ab.name }, { soft: true });
          if (!ok) await upd(rec, id, `c.abilities.push({ name: ${JSON.stringify(ab.name)}, source: "heroic", wp: ${JSON.stringify(ab.wp ?? null)}, text: ${JSON.stringify(ab.text)} });`);
        }
        await rec.closeDialogs();
        await sheet(rec, id);
        await rec.ev((n) => { const d = document.querySelector(`details.ab-row[data-rule="ability:${n}"]`); if (d) { d.open = true; d.scrollIntoView({ block: "center" }); } }, ab.name);
      }, settle: 300, cover: [`heroic:${ab.name}`] });
  }

  // ---- the ones the app applies ----
  await refill(rec, id);
  await sheet(rec, id);
  await rec.step("Robust and Focused", "**Robust** adds 2 to max HP and **Focused** 2 to max WP, each time it's taken — the rings around the crest grew.", { cover: ["rule:robust", "rule:focused"] });
  await upd(rec, id, "c.state.hp = 2; c.state.stretchRestUsed = false;");
  await rec.step("Fast Healer", "A stretch rest heals an extra **D6 HP** with Fast Healer (the rest dialog says so).", {
    dice: [[6, 3], [6, 4], [6, 5]], do: async () => { await rec.ev((id) => import("/src/sheet.js").then(({ Sheet }) => { Sheet.use(id); Sheet.rest("stretch"); }), id); await rec.bot("stretch-go", {}, { soft: true }); }, settle: 500, cover: ["rule:fast-healer"] });
  await rec.closeDialogs();
  await rec.step("Fearless", "A fear attack on a Fearless hero is resisted automatically — no roll.", {
    do: () => rec.ev((id) => import("/src/sheet.js").then(({ Sheet }) => { Sheet.use(id); Sheet.fearAttack(); }), id), cover: ["rule:fearless"] });
  await rec.closeDialogs();
  await refill(rec, id);
  await rec.step("Sole Survivor", "In Solo, a failed roll can be pushed **without a condition** for 3 WP: the push row shows **💫 Sole Survivor −3 WP**.", {
    dice: [[20, 19]], do: async () => { await rec.ev(({ id }) => import("/src/roller.js").then(({ Roller }) => Roller.skill(id, "Sneaking")), { id }); await rec.bot("roll-go"); }, settle: 700, focus: ".modal-back .roll-result", cover: ["rule:sole-survivor"] });
  await rec.step("Push with Sole Survivor", "Tap it: 3 WP are spent and the roll is made again — no condition.", { dice: [[20, 4]], do: () => rec.tap("Sole Survivor"), settle: 700, focus: ".modal-back .roll-result", cover: ["rule:sole-survivor-used"] });
  await rec.closeDialogs();

  // Fight abilities
  await clearFight(rec); await refill(rec, id);
  await fightScreen(rec);
  await rec.step("Army of One", "Fighting alone, **Army of One** deals Quill **two** initiative cards — two turns each round.", {
    do: async () => { await addViaSelect(rec, "Add a hero", id); await addViaSelect(rec, "Add Rulebook NPC", "goblin_scout"); }, settle: 500, cover: ["rule:army-of-one"] }).catch(() => {});
  await rec.step("Veteran and Lightning Fast", "In **Other**: **♻ Veteran** (1 WP) keeps last round's card instead of drawing; **⚡ Lightning Fast** (2 WP) draws a second card and you keep the one you like. Both once a round.", {
    do: async () => { await rec.tap("Other", { soft: true }); }, cover: ["rule:veteran", "rule:lightning-fast"] });
  await rec.step("Lightning Fast: pick a card", "Tap **Lightning Fast**: two cards, keep one.", { dice: [[10, 2]], do: () => rec.tap("Lightning Fast", { soft: true }), settle: 400, cover: ["rule:lightning-fast-used"] });
  await rec.closeDialogs();
  await clearFight(rec);
};
