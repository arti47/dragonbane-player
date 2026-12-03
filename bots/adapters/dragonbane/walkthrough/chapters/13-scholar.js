/* Chapter 13 — the Scholar (Halfling, Old): getting better (marks, the mission +5, a teacher,
   a library, reaching 18, overcoming a weakness), and the GM automation hazards of the mind and
   body: the eight fear results, disease, and concentration. Then the GM screen. */
const { loadData, buildHero, sheet, refill, upd } = require("../lib");

module.exports = async (rec, sh) => {
  const data = sh.data || (sh.data = loadData(sh.root));
  const { D } = data;
  rec.chapter("scholar", "13. Bertram the Scholar: getting better, fear, disease — and the GM screen",
    "Bertram, an old Halfling scholar, learns in every way the rules allow, then meets fear and fever. Last, a look at the GM screen (for group play, but it works on one device too).");

  const id = await buildHero(rec, data, { kin: "halfling", profession: "scholar", age: "old", name: "Bertram Underleaf", gear: 0,
    appearance: "Spectacles on a chain, ink on his nose", weakness: "Must correct everyone", memento: "A pressed flower in his first book" });
  sh.mem.scholar = id;
  const S = (fn) => rec.ev(({ id, fn }) => import("/src/sheet.js").then(({ Sheet }) => { Sheet.use(id); Sheet[fn](); }), { id, fn });

  // ---- advancement ----
  await sheet(rec, id, "skills");
  await rec.step("Advancement marks", "A skill gets a ◆ mark when you roll a Dragon or Demon with it (the app does this), or when you tap ◆ yourself (in Edit) for any other reason the GM allows.", {
    do: async () => { await rec.click("#sheet-edit", { soft: true }); await rec.click("[data-bot=mark-skill], .mark", { soft: true }); }, cover: ["rule:advancement-marks"] });
  await rec.click("#sheet-edit", { soft: true });
  await rec.step("Solo: Mission complete +5", "In Solo, finishing a mission gives **5 advancement marks** on skills of your choice (instead of the group's five questions). Tap **Mission +5**, mark five skills, then roll.", {
    do: () => S("soloMissionMarks"), cover: ["solo:mission-marks"] });
  await rec.step("Mark five", "Tap five skills.", { do: async () => { for (let i = 0; i < 5; i++) await rec.bot("mark-skill", { on: "" }, { soft: true }); }, cover: ["solo:mission-marks-pick"] });
  await rec.step("Roll each mark", "Each mark rolls a D20: above the skill level, the skill goes up by 1.", {
    dice: [[20, 19], [20, 2], [20, 17], [20, 20], [20, 5]], do: () => rec.bot("adv-go"), settle: 700, cover: ["rule:advancement-roll"] });
  await rec.closeDialogs();
  // Group play's end of session: the five questions (Solo off for a moment).
  await rec.ev(() => import("/src/settings.js").then(({ Settings }) => Settings.set("soloMode", false)));
  await rec.step("Group play: the five questions", "Without Solo mode, **End session** asks the rulebook's **five advancement questions**. Each *yes* lets you mark one more skill before the rolls.", {
    do: async () => { await rec.ev((id) => import("/src/sheet.js").then(({ Sheet }) => { Sheet.use(id); Sheet.endSession(); }), id); await rec.page.waitForTimeout(300); const qs = await rec.page.$$("[data-bot=adv-question]"); for (const q of qs.slice(0, 3)) await q.evaluate((x) => x.click()); }, cover: ["rule:advancement-questions"] });
  await rec.step("Mark a skill per yes", "Three *yes* answers: mark three skills, then **Roll**.", {
    dice: [[20, 19], [20, 3], [20, 18], [20, 17]], do: async () => { for (let i = 0; i < 3; i++) await rec.bot("mark-skill", { on: "" }, { soft: true }); await rec.bot("adv-go", {}, { soft: true }); }, settle: 700, cover: ["rule:advancement-marks-questions"] });
  await rec.closeDialogs();
  await rec.ev(() => import("/src/settings.js").then(({ Settings }) => Settings.set("soloMode", true)));
  await rec.step("Train with a teacher", "**Train with teacher** (Edit, Skills tab): a shift with an NPC who has the skill at 15+ gives one advancement roll. A teacher raises a skill by +1 at most, so each skill can be teacher-trained once.", {
    dice: [[20, 18]], do: async () => { await S("trainTeacher"); await rec.tap("Roll advancement (teacher)"); }, settle: 500, cover: ["rule:teacher"] });
  await rec.closeDialogs();
  await rec.step("Study in a library", "Scholars can study knowledge skills (Beast Lore, Myths & Legends, Languages) for a shift in a great library: one advancement roll.", {
    dice: [[20, 19]], do: async () => { await S("studyLibrary"); await rec.tap("Roll advancement (study)"); }, settle: 500, cover: ["rule:library-study"] });
  await rec.closeDialogs();
  await upd(rec, id, `c.skills["Myths & Legends"].level = 17; c.state.teacherTrained = {};`);
  await rec.step("Reaching 18", "A skill that reaches **18** earns a **free heroic ability**. Here Myths & Legends goes 17 → 18.", {
    dice: [[20, 19]], do: async () => { await S("trainTeacher"); await rec.ev(() => { const s = document.querySelector(".modal-back select"); s.value = "Myths & Legends"; }); await rec.tap("Roll advancement (teacher)"); }, settle: 500, cover: ["rule:skill-18"] });
  await rec.step("Choose the free ability", "Tap **Reached 18 — choose a free heroic ability** and pick one whose requirement is met.", {
    do: async () => { await rec.tap("Reached 18"); await rec.page.waitForTimeout(200); await rec.bot("heroic-card", {}, { soft: true }); }, cover: ["rule:skill-18-ability"] });
  await rec.closeDialogs();
  await sheet(rec, id, "story");
  await rec.click("#sheet-edit", { soft: true });
  await rec.step("Overcome your weakness", "Acting against his weakness lets Bertram **overcome** it (Story tab, ✎ Edit): **2 advancement marks**, the weakness is gone, and he plays a full session before choosing a new one.", {
    do: () => S("overcomeWeakness"), cover: ["rule:overcome-weakness"] });
  await rec.step("Mark two", "Pick two skills and tap **Overcome**.", { do: async () => { for (let i = 0; i < 2; i++) await rec.bot("mark-skill", { on: "" }, { soft: true }); await rec.tap("Overcome (mark 2 skills)"); }, cover: ["rule:overcome-weakness-marks"] });
  await sheet(rec, id, "story");
  await rec.step("No new weakness yet", "The weakness field now waits: *a new weakness after a full session without one*.", { cover: ["rule:weakness-cooldown"] });
  await rec.click("#sheet-edit", { soft: true });

  // ---- fear, every result ----
  for (const row of D.fearTable) {
    await refill(rec, id);
    await rec.step(`Fear ${row.roll}: ${row.name}`, `A **fear attack** (GM Automation → 😱 Fear attack, or a monster's attack) forces a **WIL roll**. Failed: roll D8 on the fear table — ${row.roll}, **${row.name}**: ${row.effect}`, {
      dice: [[20, 20], [8, row.roll], ...(row.wpLoss ? [[6, 3], [6, 3]] : [])], do: async () => { await S("fearAttack"); await rec.tap("Roll d20", { sel: ".modal-back button" }); }, settle: 500, cover: [`fear:${row.roll}`] });
    await rec.closeDialogs();
  }
  await refill(rec, id);
  await rec.step("Resisting fear", "Roll WIL or lower and the fear passes over you.", { dice: [[20, 3]], do: async () => { await S("fearAttack"); await rec.tap("Roll d20", { sel: ".modal-back button" }); }, settle: 500, cover: ["rule:fear-resist"] });
  await rec.closeDialogs();

  // ---- disease ----
  await refill(rec, id);
  await sheet(rec, id);
  const gm = () => rec.ev(() => { const d = document.querySelector("details.gm-auto"); if (d) { d.open = true; d.scrollIntoView({ block: "start" }); } });
  await gm();
  await rec.step("Catch a disease", "Tap **🦠 Disease** and enter its **virulence** (set by the source: a mild fever 10–12, a harsh plague 16; a magical mishap rolls 3D6). Bertram becomes **Sickly** and loses D6 HP.", {
    dice: [[6, 2]], do: async () => { await rec.tap("🦠 Disease"); await rec.fill("[data-bot=prompt-input]", "12"); await rec.bot("prompt-ok"); await gm(); }, settle: 400, cover: ["rule:disease-catch"] });
  for (const [title, text, dice, cov] of [
    ["Disease: the daily roll (lost)", "Each day: an **opposed roll**, Bertram's CON against the virulence. Only the disease succeeds: he loses D6 HP.", [[20, 18], [20, 5], [6, 3]], "rule:disease-lose"],
    ["Disease: both fail — roll again", "If both fail (or both roll the same) the roll is made again. Here both fail, then both succeed: the **lower** roll wins — Bertram's.", [[20, 19], [20, 17], [20, 4], [20, 9]], "rule:opposed-roll"],
  ]) {
    await refill(rec, id); await upd(rec, id, "c.state.afflictions.disease = c.state.afflictions.disease || { virulence: 12 };"); await sheet(rec, id); await gm();
    await rec.step(title, text, { dice, do: async () => { await rec.tap("Disease: daily roll"); await rec.tap("Roll the day's opposed roll", { sel: ".modal-back button" }); }, settle: 500, cover: [cov] });
    await rec.closeDialogs();
  }
  await upd(rec, id, "c.state.afflictions.disease = { virulence: 12 }; c.state.hp = 4; c.state.stretchRestUsed = false;");
  await rec.step("No healing while sick", "While sick, rests heal nothing.", { do: () => rec.ev((id) => import("/src/sheet.js").then(({ Sheet }) => { Sheet.use(id); Sheet.rest("stretch"); }), id), settle: 400, cover: ["rule:disease-no-healing"] });
  await rec.closeDialogs();
  await upd(rec, id, "c.state.afflictions.disease = null;");

  // ---- concentration ----
  await refill(rec, id);
  await upd(rec, id, `c.effects = [{ id: "fx1", name: "Hold Being", concentration: true, notes: "" }];`);
  await sheet(rec, id, "magic");
  await rec.step("Concentrating", "A tracked spell marked *Concentration* lasts while Bertram concentrates.", { focus: ".panel", cover: ["rule:concentration"] });
  await rec.step("Hit while concentrating", "Taking damage ends concentration at once — **no roll**. Tap HP − on the hero card: the effect is gone.", {
    do: async () => { await sheet(rec, id); await rec.click('.vv-minus, .vital.hp .step, button[aria-label*="HP"][aria-label*="ess"], button[aria-label^="Decrease HP"], button[aria-label*="HP −"]', { soft: true }); }, settle: 400, cover: ["rule:concentration-broken"] });
  await rec.closeDialogs();

  // ---- the GM screen ----
  await rec.ev(async () => { const { Settings } = await import("/src/settings.js"); Settings.set ? Settings.set("gmScreen", true) : localStorage.setItem("dragonbane.settings", JSON.stringify({ ...JSON.parse(localStorage.getItem("dragonbane.settings") || "{}"), gmScreen: true })); });
  await rec.go("gm");
  await rec.step("The GM screen", "Settings → Advanced → **GM screen** adds **GM** beside Adventure on the Story tab. A **phase wheel** (Exploring, Combat, Travelling, Resting, Downtime, Session end), the **party** as crests, and **tool tiles**.", { cover: ["screen:gm", "setting:gmScreen-used"] });
  await rec.step("A party member", "Tap a crest: open the sheet, deal damage, set a condition, a fear attack, or ask that hero to roll.", { do: () => rec.click(".gm-row", { soft: true }), cover: ["gm:hero-actions"] });
  await rec.closeDialogs();
  const tiles = await rec.ev(() => [...document.querySelectorAll("[data-bot=gm-tile]")].map((t) => t.dataset.botName || t.textContent.trim()));
  for (const t of tiles) {
    await rec.go("gm");
    await rec.step(`GM tool: ${t}`, "Each tile opens its tool in a dialog.", { do: () => rec.ev((t) => { const b = [...document.querySelectorAll("[data-bot=gm-tile]")].find((x) => (x.dataset.botName || x.textContent.trim()) === t); b && b.click(); }, t), settle: 300, cover: [`gm:tile:${t}`] });
    await rec.closeDialogs();
  }
  for (const row of D.leavingSite) {
    await rec.go("gm");
    await rec.step(`Leaving the site: ${row.d6}`, `GM tables → **Leaving the site** (D6, when the party leaves an adventure site half-explored): ${row.d6} — ${row.effect}`, {
      dice: [[6, row.d6]], do: async () => { await rec.ev(() => { const b = [...document.querySelectorAll("[data-bot=gm-tile]")].find((x) => /table/i.test(x.textContent)); b && b.click(); }); await rec.page.waitForTimeout(250); await rec.ev(() => { const d = [...document.querySelectorAll(".modal-back details")].find((x) => /leaving/i.test(x.textContent)); if (d) { d.open = true; const b = [...d.querySelectorAll("button")].find((x) => /Roll/.test(x.textContent)); b && b.click(); d.scrollIntoView(); } }); },
      settle: 300, cover: [`leaving-site:${row.d6}`] });
    await rec.closeDialogs();
  }
  for (const tbl of [["demonMelee", "Demon fumbles (melee)"], ["demonRanged", "Demon fumbles (ranged)"], ["fearTable", "Fear table"]]) {
    await rec.go("gm");
    await rec.step(`GM tables: ${tbl[1]}`, "The same tables the app rolls automatically, for the GM to roll by hand.", {
      do: async () => { await rec.ev(() => { const b = [...document.querySelectorAll("[data-bot=gm-tile]")].find((x) => /table/i.test(x.textContent)); b && b.click(); }); await rec.page.waitForTimeout(250); await rec.ev((n) => { const d = [...document.querySelectorAll(".modal-back details")].find((x) => x.textContent.toLowerCase().includes(n)); if (d) { d.open = true; d.scrollIntoView(); } }, tbl[1].split(" ")[0].toLowerCase()); },
      cover: [`gm-table:${tbl[0]}`] });
    await rec.closeDialogs();
  }
};
