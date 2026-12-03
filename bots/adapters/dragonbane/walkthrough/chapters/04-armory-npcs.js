/* Chapter 4 — Aldric at the armory and in the arena: every weapon (attack + damage), STR
   requirements and two-handed grip, Dragon choices on an attack, both Demon fumble tables,
   every armor and helmet with their banes, parry and dodge, and every rulebook NPC / animal. */
const { loadData, sheet, refill, upd, fightScreen, clearFight, addViaSelect, short } = require("../lib");

module.exports = async (rec, sh) => {
  const data = sh.data || (sh.data = loadData(sh.root));
  const { D, npcs } = data;
  const id = sh.mem.fighter;
  rec.chapter("armory", "4. Aldric at the armory: every weapon, armor and NPC",
    "Aldric tries every weapon in the rulebook, every armor and helmet, and then fights a sparring round against every humanoid, boss, undead and animal in the rulebook's NPC lists. Between tries we put his HP back.");

  // ---- gear tab ----
  await sheet(rec, id, "gear");
  await rec.step("The Gear tab", "A **paper doll** with Head, Body and three Hands slots, and the **backpack** below. Worn armor, a helmet and up to **three weapons at hand** don't count against what you can carry. Tap an item for its **item sheet**.", { cover: ["screen:gear", "rule:weapons-at-hand"] });
  await rec.step("An item sheet", "Tap any item: its rules facts (damage, STR, durability, features) and actions — attack, wear / hold, unequip, remove.", {
    do: () => rec.click(".gear-tile, .bp-tile, .inv-tile, [data-item]", { soft: true }), cover: ["ui:item-sheet"] });
  await rec.closeDialogs();

  // ---- every weapon ----
  await upd(rec, id, "for (const k of Object.keys(c.skills)) if (/Axes|Bows|Brawling|Crossbows|Hammers|Knives|Slings|Spears|Staves|Swords/.test(k)) c.skills[k].level = Math.max(c.skills[k].level, 12); c.attributes.STR = Math.max(c.attributes.STR, 13);");
  const attack = (w, dice, extra) => rec.ev(({ id, w }) => import("/src/roller.js").then(({ Roller }) => Roller.heroWeaponAttack(id, w, null)), { id, w }).then(async () => { await rec.page.waitForTimeout(150); if (extra) await extra(); });
  for (const w of D.weapons) {
    await refill(rec, id);
    const facts = [`${w.grip || ""} ${w.type}`.trim(), w.damage ? `damage ${w.damage}` : null, w.str ? `STR ${w.str}` : null, w.range ? `range ${w.range}` : null, w.durability ? `durability ${w.durability}` : null, (w.features || []).length ? w.features.join(", ") : null, w.cost].filter(Boolean).join(" · ");
    await rec.step(`Weapon: ${w.name}`, `${facts}. Roll **${w.skill}**; on a hit, tap **Roll damage** — the STR or AGL **damage bonus** is added unless the weapon says otherwise. The damage applier subtracts the target's armor.`, {
      dice: [[20, 4]], do: async () => { await attack(w); await rec.bot("roll-go"); await rec.page.waitForTimeout(300); await rec.bot("roll-damage", {}, { soft: true }); },
      settle: 700, focus: ".modal-back .roll-result", cover: [`weapon:${w.name}`] });
    await rec.closeDialogs();
  }

  // ---- STR requirement + two-handed grip ----
  await upd(rec, id, "c.attributes.STR = 9;");
  const broad = D.weapons.find((w) => w.grip === "1H" && w.str >= 10 && w.str <= 12 && w.type === "melee");
  await rec.step(`STR too low: ${broad.name}`, `With STR 9, Aldric is below the ${broad.name}'s STR ${broad.str}: the attack opens with a **bane**, and a warning says why.`, {
    do: () => attack(broad), cover: ["rule:str-requirement"] });
  await rec.step("Two-handed grip", `Tick **Two-handed grip**: holding a one-handed weapon in both hands lowers its STR requirement by 3 (${broad.str} → ${broad.str - 3}), so the bane goes — but no shield.`, {
    do: () => rec.click(".modal-back .roll-opt input"), cover: ["rule:two-handed-grip"] });
  await rec.closeDialogs();
  await upd(rec, id, "c.attributes.STR = 14;");

  // ---- Dragon on an attack ----
  const sword = D.weapons.find((w) => w.name === "Broadsword") || D.weapons.find((w) => w.skill === "Swords");
  for (const [mode, text] of [["double", "**Double damage**: the damage dice are rolled twice."], ["ignore", "**Ignore armor**: a piercing blow; the target's armor doesn't count."], ["second", "**Free second attack** (melee only) on another enemy in reach."]]) {
    await refill(rec, id);
    await rec.step(`A Dragon on an attack: ${mode}`, `A **1** on an attack lets you pick one bonus. ${text} (A Dragon attack can only be parried or dodged with a Dragon.)`, {
      dice: [[20, 1]], do: async () => { await attack(sword); await rec.bot("roll-go"); await rec.page.waitForTimeout(300); await rec.bot("crit-choice", { mode }, { soft: true }); },
      settle: 700, focus: ".modal-back .roll-result", cover: [`rule:attack-dragon-${mode}`] });
    await rec.closeDialogs();
  }

  // ---- Demon fumble tables ----
  const bow = D.weapons.find((w) => w.type === "ranged" && /bow/i.test(w.name));
  for (const [tbl, w, kind] of [[D.demonMelee, sword, "melee"], [D.demonRanged, bow, "ranged"]]) {
    for (const row of tbl) {
      await refill(rec, id);
      await rec.step(`Demon, ${kind} ${row.d6}`, `A **20** on a ${kind} attack: a fumble. The app rolls D6 on the ${kind} fumble table — ${row.d6}: ${row.effect}`, {
        dice: [[20, 20], [6, row.d6]], do: async () => { await attack(w); await rec.bot("roll-go"); }, settle: 700, focus: ".modal-back .roll-result", cover: [`demon-${kind}:${row.d6}`] });
      await rec.closeDialogs();
    }
  }
  // Point-blank and ammunition (bows).
  await rec.step("Ranged: ammunition and point-blank", `A ranged weapon shows the **arrows / bolts** left (one is used per shot; at 0 you can't shoot) and a **Point-blank** box: shooting at someone within 2 m gives a bane.`, {
    do: () => attack(bow), cover: ["rule:ammo", "rule:point-blank"] });
  await rec.closeDialogs();

  // ---- armor and helmets ----
  for (const a of [...D.armor.map((x) => ["armor", x]), ...D.helmets.map((x) => ["helmet", x])]) {
    const [kind, x] = a;
    await upd(rec, id, `const AH = ${JSON.stringify([...D.armor, ...D.helmets].map((x) => x.name))}; c.inventory.items = c.inventory.items.filter(i => !AH.includes(i.name)); c.inventory.items.forEach(i => { if (i.equipped && /armor|leather|mail|plate|helm/i.test(i.name)) i.equipped = false; }); c.inventory.items.push({ name: ${JSON.stringify(x.name)}, weight: ${kind === "armor" ? 1 : 1}, equipped: true });`);
    await sheet(rec, id, "gear");
    await rec.step(`${kind === "armor" ? "Armor" : "Helmet"}: ${x.name}`, `Armor rating **${x.rating}**${kind === "helmet" ? " (adds to body armor)" : ""} — subtracted from every hit. ${x.banes && x.banes.length ? `Bane on **${x.banes.join(", ")}**.` : "No banes."}${x.rangedBane ? " Also a bane on **all ranged attacks**." : ""} ${x.metal ? "Metal: a mage can't cast in it." : ""} Cost ${x.cost}.`, {
      cover: [`${kind}:${x.name}`] });
    if (x.banes && x.banes.length) {
      await refill(rec, id);
      await rec.step(`${x.name}: the bane in a roll`, `Rolling **${x.banes[0]}** in ${x.name}: the dice table starts at one bane and says why.`, {
        do: async () => { await rec.ev(({ id, s }) => import("/src/roller.js").then(({ Roller }) => Roller.skill(id, s)), { id, s: x.banes[0] }); }, cover: [`rule:armor-bane:${x.name}`] });
      await rec.closeDialogs();
    }
  }
  await upd(rec, id, `const AH = ${JSON.stringify([...D.armor, ...D.helmets].map((x) => x.name))}; c.inventory.items = c.inventory.items.filter(i => !AH.includes(i.name));`);

  // ---- every NPC ----
  await clearFight(rec);
  await fightScreen(rec);
  let n = 0;
  for (const npc of npcs) {
    await clearFight(rec);
    await fightScreen(rec);
    const w = (npc.weapons || [])[0];
    const caption = `${short(npc.desc, 160)} **HP ${npc.hp}**, armor ${npc.armor || 0}${npc.mov ? `, movement ${npc.mov}` : ""}.${w ? ` Attacks with ${(npc.weapons || []).map((x) => `${x.name} (skill ${x.skill}, ${x.damage}${x.bonus ? "+" + x.bonus : ""})`).join(", ")}.` : ""}`;
    await rec.step(`NPC: ${npc.name}`, `Fight tab → **Add Rulebook NPC / Animal…** → ${npc.name} → **Add**. ${caption}${w ? " Its attack is rolled below: skill or lower hits." : ""}`, {
      dice: w ? [[20, (n++ % 3) ? 5 : 17]] : null,
      do: async () => {
        await addViaSelect(rec, "Add Rulebook NPC", npc.id);
        if (w) { const cbid = await rec.ev(() => import("/src/combat.js").then(({ Combat }) => (Combat.load().combatants.find((c) => c.kind === "npc") || {}).id)); await rec.ev(({ name, w, cbid }) => import("/src/roller.js").then(({ Roller }) => Roller.npcAttack(name, w, cbid)), { name: npc.name, w, cbid }); await rec.bot("roll-go"); await rec.page.waitForTimeout(300); await rec.bot("roll-damage", {}, { soft: true }); }
      }, settle: 600, focus: w ? ".modal-back .roll-result" : null, cover: [`npc:${npc.name}`] });
    await rec.closeDialogs();
    for (const sp of npc.spells || []) {
      await rec.step(`${npc.name} casts ${sp.name || sp}`, `NPC casters have their spells on the combat card. Tap one: the NPC rolls its magic skill and the spell is resolved like a hero's.`, {
        dice: [[20, 3]], do: async () => { const cbid = await rec.ev(() => import("/src/combat.js").then(({ Combat }) => (Combat.load().combatants.find((c) => c.kind === "npc") || {}).id)); await rec.ev(({ name, sp, cbid }) => import("/src/roller.js").then(({ Roller }) => Roller.npcCast(name, sp, cbid)), { name: npc.name, sp, cbid }); await rec.tap("Magic Check", { sel: ".modal-back button", soft: true }); },
        settle: 700, focus: ".modal-back .roll-result", cover: [`npc-spell:${npc.name}:${sp.name || sp}`] });
      await rec.closeDialogs();
    }
  }

  // ---- a sparring fight: parry and dodge ----
  await clearFight(rec);
  await refill(rec, id);
  await upd(rec, id, `c.inventory.items.forEach(i => { if (/shield/i.test(i.name)) i.equipped = true; }); if (!c.inventory.items.some(i => /shield/i.test(i.name))) c.inventory.items.push({ name: "Small shield", weight: 1, equipped: true });`);
  await fightScreen(rec);
  await rec.step("A sparring fight", "Add Aldric (**Add a hero…**) and a Bandit. Initiative cards are dealt: the lowest card acts first.", {
    do: async () => { await addViaSelect(rec, "Add a hero", id); await addViaSelect(rec, "Add Rulebook NPC", (npcs.find((x) => /bandit/i.test(x.name)) || npcs[0]).id); }, settle: 500, cover: ["fight:add-hero", "rule:initiative"] });
  const heroCb = () => rec.ev(() => import("/src/combat.js").then(({ Combat }) => (Combat.load().combatants.find((c) => c.kind === "hero") || {}).id));
  await rec.step("Parry", "When attacked, Aldric may **parry** with his weapon or shield: a reaction that uses up his next action (his initiative card turns over). If the parry succeeds the blow is stopped; if the blow's damage beats the shield's **durability**, the shield is damaged until repaired.", {
    dice: [[20, 4]], do: async () => { const c = await heroCb(); await rec.ev((c) => import("/src/combat.js").then(({ Combat }) => Combat.reaction(c, "parry")), c); await rec.click(".modal-back .roll-go", { soft: true }); }, settle: 700, focus: ".modal-back .roll-result", cover: ["rule:parry", "rule:reaction-uses-turn", "rule:durability"] });
  await rec.closeDialogs();
  await rec.ev(() => import("/src/combat.js").then(({ Combat }) => { const s = Combat.load(); s.combatants.forEach((c) => { c.acted = false; c.done = false; }); Combat.save(s); }));
  await rec.step("Dodge", "Or **dodge** with Evade: on a success Aldric also gets a free **2 m** move.", {
    dice: [[20, 3]], do: async () => { const c = await heroCb(); await rec.ev((c) => import("/src/combat.js").then(({ Combat }) => Combat.reaction(c, "dodge")), c); await rec.click(".modal-back .roll-go", { soft: true }); }, settle: 700, focus: ".modal-back .roll-result", cover: ["rule:dodge"] });
  await rec.closeDialogs();
  await clearFight(rec);
};
