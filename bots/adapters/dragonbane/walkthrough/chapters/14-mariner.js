/* Chapter 14 — the Mariner (Dwarf, Young): every solo tool (all oracle answers, inspiration,
   twists, the NPC templates and attack table, the quick foe), a whole fight inside the story,
   two heroes playing together, the end of a session, and the sheet's Story tab. */
const { loadData, buildHero, sheet, refill, upd, playAs, clearFight } = require("../lib");

module.exports = async (rec, sh) => {
  const data = sh.data || (sh.data = loadData(sh.root));
  const { S } = data;
  rec.chapter("mariner", "14. Hild the Mariner: the solo tools, a fight in the story, and playing together",
    "Hild, a young Dwarf mariner, sails into a solo story that uses every tool the solo rules give you, fights inside the story feed, and is joined by Aldric for a shared story.");

  const id = await buildHero(rec, data, { kin: "dwarf", profession: "mariner", age: "young", name: "Hild Saltbeard", gear: 0,
    appearance: "Tarred braids, a spyglass on her belt", weakness: "Gambles away every wage", memento: "A compass that points home" });
  sh.mem.mariner = id;
  await upd(rec, id, `for (const k of Object.keys(c.skills)) if (/Axes|Swords|Knives|Brawling|Evade/.test(k)) c.skills[k].level = Math.max(c.skills[k].level, 12); if (!c.inventory.items.some(i => /axe|sword|knife|dagger/i.test(i.name))) c.inventory.items.push({ name: "Handaxe", weight: 1, equipped: true }); else c.inventory.items.forEach(i => { if (/axe|sword|knife|dagger/i.test(i.name)) i.equipped = true; });`);
  await playAs(rec, id);
  await rec.bot("act-scene", {}, { soft: true }); await rec.fill("[data-bot=scene-place]", "The Toll Bridge"); await rec.bot("scene-go");

  // ---- the oracle: every answer on the Fortune Chart ----
  const ask = async (q, like, col, dice, title, text, cover) => {
    await rec.step(title, text, {
      dice, do: async () => {
        await rec.bot("act-ask"); await rec.fill("[data-bot=oracle-q]", q); await rec.bot("oracle-like", { like }, { soft: true });
        await rec.ev((col) => { const d = document.querySelector(".modal-back details.o-more"); if (d) d.open = true; const s = document.querySelector(".modal-back #solo-f-col"); if (s) s.value = col; }, col);
        await rec.bot("oracle-ask");
      }, settle: 400, focus: "[data-bot=oracle-answer]", cover });
    await rec.closeDialogs();
  };
  const chart = S.fortune.chart;
  for (const col of S.fortune.columns) {
    const key = col.toLowerCase();
    const prop = { "yes/no": "yesNo", number: "number", scale: "scale", power: "power", quality: "quality", reaction: "reaction" }[key];
    for (const row of chart) {
      const d = row.d6 === "1" ? 1 : row.d6 === "6" ? 6 : +row.d6[0];
      await ask(key === "yes/no" ? "Is the toll-keeper honest?" : key === "number" ? "How many guards?" : key === "scale" ? "How big is the ship?" : key === "power" ? "How strong is the current?" : key === "quality" ? "How good is the rope?" : "How does the captain react?",
        "even", key, [[6, d], [6, d]], `Oracle — ${col}: ${row.d6}`, `**Kind of answer: ${col}.** A D6 of ${row.d6} gives **${row[prop]}**.${row.d6 === "1" || row.d6 === "6" ? " An extreme result — a twist on the answer." : ""}`, [`oracle:${key}:${row.d6}`]);
    }
  }

  // ---- inspiration ----
  await rec.step("Look for trouble: Inspiration", "Tap **Look for trouble** → **Roll Phrase (3D20)**: an **action**, an **attribute** and a **thing** from the solo rules' Inspiration table — read them together as a prompt.", {
    dice: [[20, 7], [20, 12], [20, 3]], do: async () => { await rec.bot("act-inspire"); await rec.bot("inspire-roll"); }, settle: 400, cover: ["solo:inspiration"] });
  for (const [b, n] of [["#solo-i-act", "an action"], ["#solo-i-att", "an attribute"], ["#solo-i-thg", "a thing"]]) {
    await rec.step(`Inspiration: just ${n}`, `Or roll only ${n}.`, { dice: [[20, 15]], do: () => rec.click(`.modal-back ${b}`), settle: 300, cover: [`solo:inspiration-${b.slice(-3)}`] });
  }
  await rec.closeDialogs();

  // ---- twists ----
  for (const row of S.dragonDemonEffects) {
    for (const k of ["dragon", "demon"]) {
      await rec.step(`${k === "dragon" ? "Dragon" : "Demon"} twist ${row.d6}`, `After a Dragon or Demon outside combat, tap **Twist** → **${k === "dragon" ? "🐉 Dragon" : "👹 Demon"} Twist** (D6): ${row.d6} — ${row[k]}`, {
        dice: [[6, row.d6]], do: async () => { await rec.bot("act-twist"); await rec.click(k === "dragon" ? ".modal-back #solo-t-drag" : ".modal-back #solo-t-dem"); }, settle: 300, cover: [`twist:${k}:${row.d6}`] });
      await rec.closeDialogs();
    }
  }

  // ---- NPC templates, the quick foe, the NPC attack table ----
  for (const t of S.npcTemplates) {
    await rec.step(`Quick foe: ${t.name}`, `**Fight** → *…or make a quick foe*: the solo rules' **${t.name}** template — attributes ${t.attributes}, movement ${t.movement}, HP ${t.hp}, armor ${t.armor ?? "none"}, damage ${t.damage}, skills: ${t.skills}. Name it (🎲 for a random name).`, {
      do: async () => { await rec.bot("act-fight"); await rec.ev((n) => { const s = document.querySelector(".modal-back #solo-n-tmpl"); if (s) { const o = [...s.options].find((x) => x.text.includes(n)); if (o) { s.value = o.value; s.dispatchEvent(new Event("change")); } } }, t.name); await rec.click(".modal-back #solo-n-gen"); }, settle: 300, cover: [`npc-template:${t.name}`, "solo:npc-name"] });
    await rec.closeDialogs();
  }
  await rec.step("Remember an NPC", "**👥 Remember NPC** saves the foe to the story's People.", {
    do: async () => { await rec.bot("act-fight"); await rec.fill(".modal-back #solo-n-name", "Brine the toll-keeper"); await rec.click(".modal-back #solo-n-remember"); }, cover: ["solo:remember-npc"] });
  await rec.closeDialogs();
  const roles = S.npcAttackTable.roles;
  const keys = ["melee", "ranged", "sneaky", "magic"];
  for (let r = 0; r < roles.length; r++) {
    for (const row of S.npcAttackTable.rows) {
      const d = +String(row.d6).split("-")[0];
      await rec.step(`NPC attack table: ${roles[r]}, ${row.d6}`, `The solo **NPC Attack Table** decides what a foe does on its turn. Role **${roles[r]}**, D6 ${row.d6}: ${row[keys[r]] || Object.values(row)[r + 1]}`, {
        dice: [[6, d]], do: async () => { await rec.bot("act-fight"); await rec.ev((i) => { const s = document.querySelector(".modal-back #solo-n-role"); if (s) s.selectedIndex = i; }, r); await rec.click(".modal-back #solo-n-atk"); }, settle: 300, focus: ".modal-back #solo-n-out", cover: [`npc-attack:${keys[r]}:${row.d6}`] });
      await rec.closeDialogs();
    }
  }

  // ---- a fight inside the story ----
  await clearFight(rec); await refill(rec, id);
  await rec.step("Fight: choose a foe", "Tap **Fight** and choose a foe from the rulebook (or make a quick foe). Here: a **Bandit**.", {
    do: async () => { await rec.bot("act-fight"); await rec.ev(() => { const s = document.querySelector("[data-bot=foe-select]"); const o = [...s.options].find((x) => /Bandit/.test(x.text)) || s.options[1]; s.value = o.value; }); }, cover: ["story:fight-picker"] });
  await rec.step("The fight card", "Tap **Start the fight**. A **fight card** replaces the prompt bar: the initiative strip, whose turn it is, and the hero's **Attack · Cast · Move · Other**. The story records *the battle starts*.", {
    dice: [[10, 2], [10, 7]], do: () => rec.bot("fight-go"), settle: 700, cover: ["story:fight-card", "story:fight-start"] });
  for (let turn = 0; turn < 8; turn++) {
    const st = await rec.ev(() => { const fc = document.querySelector("[data-bot=fight-card]"); if (!fc) return { over: true }; return { hero: !!fc.querySelector("[data-bot=end-turn]"), foe: !!fc.querySelector("[data-bot=foe-attack]"), nextRound: !!fc.querySelector("[data-bot=next-round]") }; });
    if (st.over) break;
    if (st.nextRound) { await rec.step("Next round", "Everyone has acted: **Next round** deals new initiative cards.", { dice: [[10, 3], [10, 8]], do: () => rec.bot("next-round"), settle: 500, cover: ["story:next-round"] }); continue; }
    if (st.hero) {
      await rec.step("Hild attacks", "Tap **Attack**: the dice table for her weapon, then **Roll damage** and apply it to the foe (its armor counts).", {
        dice: [[20, 3]], do: async () => { await rec.tap("Attack", { sel: "[data-bot=fight-card] button" }); await rec.page.waitForTimeout(200); await rec.tap("Handaxe", { sel: ".modal-back button", soft: true }); await rec.bot("roll-go"); await rec.page.waitForTimeout(300); await rec.bot("roll-damage", {}, { soft: true }); await rec.page.waitForTimeout(300); await rec.bot("apply-damage", {}, { soft: true }); }, settle: 600, cover: ["story:hero-attack", "rule:damage-applier"] });
      await rec.closeDialogs();
      if (turn === 0) {
        await rec.step("Move and Other", "**Move** spends the movement pool (dash, doors, leaps); **Other** has Dash, Parry, Dodge, Help, Wait and the abilities Hild owns.", { do: () => rec.tap("Other", { sel: "[data-bot=fight-card] button", soft: true }), cover: ["story:other-actions"] });
        await rec.closeDialogs();
      }
      await rec.step("End the turn", "Tap **✓ End turn**.", { do: () => rec.bot("end-turn", {}, { soft: true }), settle: 400, cover: ["story:end-turn"] });
    } else if (st.foe) {
      await rec.step("The bandit's turn", "On a foe's turn, tap its attack button: it rolls to hit and for damage, and the damage applier hits Hild.", {
        dice: [[20, 15]], do: async () => { await rec.bot("foe-attack"); await rec.bot("roll-go", {}, { soft: true }); }, settle: 500, cover: ["story:foe-turn"] });
      await rec.closeDialogs();
      await rec.bot("next-turn", {}, { soft: true });
    } else await rec.bot("next-turn", {}, { soft: true });
  }
  await rec.step("End the fight", "**End fight** closes it; a **summary card** (rounds, damage, who fell) goes into the story.", {
    do: async () => { if (await rec.has("[data-bot=end-fight]")) { await rec.bot("end-fight"); await rec.bot("confirm-ok", {}, { soft: true }); } }, settle: 500, cover: ["story:fight-summary"] });
  await rec.step("Full tracker", "*Full tracker →* on the fight card opens the **Fight** tab with every control; the story stays on the feed.", { do: () => rec.go("party"), cover: ["screen:fight-tracker"] });
  await clearFight(rec);

  // ---- playing together ----
  await playAs(rec, id);
  await rec.step("Switch hero: play together?", "Pick **Aldric** in *Playing as*. With a story under way the app asks: **Play together** (one shared story — Aldric joins Hild's party) or **Own story**.", {
    do: async () => { const s = await rec.page.$("[data-bot=hero-select]"); if (s) await s.selectOption(sh.mem.fighter); }, settle: 400, cover: ["story:coop-ask"] });
  await rec.step("Play together", "Tap **Play together**: *Aldric joins the party* is written, and a fight now brings in both heroes.", {
    do: () => rec.bot("confirm-ok", {}, { soft: true }), settle: 400, cover: ["story:coop-join"] });
  await rec.closeDialogs();
  await rec.step("End the session together", "**End session** writes the recap, then a **Session over** list has an advancement button for each hero who played.", {
    do: async () => { await rec.bot("act-endsession"); await rec.bot("confirm-ok", {}, { soft: true }); }, settle: 600, cover: ["story:session-over-list"] });
  await rec.step("One hero's advancement", "Tap a hero: in Solo, **5 mission marks**, then the rolls.", {
    dice: [[20, 19], [20, 18], [20, 2], [20, 17], [20, 16]], do: async () => { await rec.bot("advance-hero"); await rec.page.waitForTimeout(300); for (let i = 0; i < 5; i++) await rec.bot("mark-skill", { on: "" }, { soft: true }); await rec.bot("adv-go", {}, { soft: true }); }, settle: 600, cover: ["story:advance-from-list"] });
  await rec.closeDialogs();

  // ---- Heroes screen, the sheet's Story tab ----
  await rec.go("home");
  await rec.step("Continue adventure", "The Hero tab now leads with **Continue adventure**, and the seal says **Continue**. The app opens straight on the story when one is under way.", { cover: ["ui:continue-adventure", "ui:seal-continue"] });
  await sheet(rec, id, "story");
  await rec.step("The Story tab of the sheet", "Appearance, weakness and memento, and free **notes** — ruled paper that grows as you write.", {
    do: async () => { await rec.click("#sheet-edit", { soft: true }); const t = await rec.page.$("#screen textarea:last-of-type"); if (t) { await t.fill("Owes Brine the toll-keeper 3 silver. The captain of the Grey Gull wants her back."); await t.dispatchEvent("input"); } }, cover: ["ui:notes"] });
  const png = require("path").join(require("os").tmpdir(), "portrait.png");
  require("fs").writeFileSync(png, Buffer.from("iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAKklEQVQoz2NkYPjPQAxgYmBg+M9ABGBiYGBkIA4wMTAwMhAHGBgYGRkAAPXDAyqT0gV5AAAAAElFTkSuQmCC", "base64"));
  await rec.step("A portrait", "Tap the crest (in Edit) to upload a **portrait**; it's shrunk on the phone before saving, and replaces the heraldic crest.", {
    do: async () => { const inp = await rec.page.$("#screen input[type=file]"); if (inp) await inp.setInputFiles(png); }, settle: 800, cover: ["ui:portrait"] });
  await rec.step("Print the sheet", "**🖨 Print sheet** lays every tab out on parchment, two columns, for paper play.", { do: async () => { await rec.ev(() => { window.print = () => {}; }); await rec.tap("Print", { soft: true }); }, cover: ["ui:print"] });
  await rec.click("#sheet-edit", { soft: true });
  await rec.step("Switch heroes", "The crest strip at the top of a sheet jumps to your other heroes.", { focus: ".hero-switch", cover: ["ui:hero-switch"] });
  await rec.step("The end", "That's every part of the app, played solo from first launch. Your heroes, their stories and the rules are all on this phone — and in the Book whenever you need them.", { do: () => rec.go("home"), cover: [] });
};
