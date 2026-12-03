/* Chapter 2 — Settings (experience level, presets, every switch, hero files) and the Book
   (every chapter, search, help, rule cards). Ends with the app on Veteran + Full rules + Solo. */
const { loadData, sheet } = require("../lib");

module.exports = async (rec, sh) => {
  const data = sh.data || (sh.data = loadData(sh.root));
  rec.chapter("settings-book", "2. Settings and the Book",
    "Before the adventures start we switch the app to show everything (Veteran), turn on the optional rules, and look round the Book — the rules library built into the app.");

  await rec.step("The Book tab: Settings", "Tap **Book**, then **Settings** in the switch at the top. Book holds two things: the Rules and your Settings.", {
    do: async () => { await rec.bot("nav-book"); await rec.bot("mode-about", {}, { soft: true }); }, cover: ["screen:settings", "nav:book"] });
  await rec.step("Help on every screen", "The **ⓘ** button in a screen's title opens a short how-to for that screen.", {
    do: () => rec.click(".help-btn"), cover: ["ui:help"] });
  await rec.closeDialogs();
  await rec.step("Experience: Veteran", "Under **Experience** tap **Veteran**. Everything is shown from now on, including advanced panels (familiar, teacher training, GM automation). *New* hides those and explains every roll; *Some* sits in between.", {
    do: () => rec.click("#lvl-expert"), cover: ["level:expert", "level:standard-explained"] });
  await rec.step("Play-style presets", "Three presets set several switches at once: **Story table** (a GM tells the story), **Solo** (the app is the world) and **Full rules** (Book of Magic + GM automation).", {
    focus: ".preset-card", cover: ["ui:presets"] });
  await rec.step("Preset: Full rules", "Tap **Full rules**. The Book of Magic content and the GM automation turn on; Solo stays on from the welcome questions.", {
    do: () => rec.tap("Full rules"), cover: ["preset:full-rules"] });
  await rec.step("Advanced settings", "Open **Advanced settings** to see every switch: **Book of Magic** (9 more magic schools and extra spells), **Solo mode**, **GM Automation** (time clock, light, sleep, cold, disease, fear, concentration) and the **GM screen**.", {
    do: () => rec.click(".adv-set summary, details.adv-set > summary", { soft: true }), focus: ".adv-set", cover: ["setting:bookOfMagic", "setting:soloMode", "setting:gmAutomation", "setting:gmScreen"] });
  await rec.step("Your hero files", "**Export heroes** saves every hero to a JSON file (a backup, or to move to another device); **Import heroes** reads one back; **Clear all storage** wipes this device (it asks first).", {
    focus: "#btn-export", cover: ["data:export-explained"] });
  const dl = rec.page.waitForEvent("download", { timeout: 4000 }).catch(() => null);
  await rec.step("Export heroes", "Tap **Export heroes**: the file downloads.", { do: () => rec.click("#btn-export"), cover: ["data:export"] });
  const file = await dl;
  if (file) {
    const p = require("path").join(require("os").tmpdir(), "dragonbane-heroes.json"); await file.saveAs(p);
    await rec.step("Import heroes", "Tap **Import heroes** and choose the file. Heroes with the same id are updated, new ones added.", {
      do: async () => { await rec.page.setInputFiles("#file-import", p); }, settle: 600, cover: ["data:import"] });
  }
  await rec.go("about");
  await rec.ev(() => { const d = document.querySelector("details.adv-set"); if (d) d.open = true; });
  await rec.step("Clear all storage (cancelled)", "Tap **Clear all storage**: the app asks first. We tap **Cancel** — our heroes stay.", {
    do: async () => { await rec.click("#btn-clear"); }, cover: ["data:clear-confirm"] });
  await rec.bot("confirm-cancel", {}, { soft: true });
  await rec.step("Play with friends (not used here)", "The **Multiplayer** panel creates or joins a shared campaign by a join code like *red-dragon-sword*. This walkthrough is solo, so we leave it.", {
    focus: "#multiplayer-panel", cover: ["screen:multiplayer-panel"] });
  await rec.step("Theme", "The moon button in the header switches **Light → Dark → System**. These pictures use Dark.", {
    focus: "header", cover: ["ui:theme"] });

  // ---- the Book ----
  await rec.step("The Book: chapters", "Tap **Rules** in the switch. The Book opens on its chapter tiles: Guides (How to Play, Core Loop, Journeys) and Reference (Kin, Professions, Skills, Heroic Abilities, Spells, Weapons & Armor, Gear).", {
    do: async () => { await rec.go("rules"); }, cover: ["screen:book"] });
  const tiles = await rec.ev(() => [...document.querySelectorAll(".ch-tile")].map((b) => ({ key: b.dataset.ch, name: b.querySelector("b").textContent })));
  for (const t of tiles) {
    await rec.step(`Book: ${t.name}`, `Tap **${t.name}**. One chapter opens at a time; entries are rows you tap to expand. **← All chapters** goes back.`, {
      do: async () => { await rec.click(`.ch-tile[data-ch="${t.key}"]`); await rec.page.evaluate(() => { const d = document.querySelector("#screen .rules-lib details:not([open]) > summary, #screen .rules-lib details summary"); if (d) d.click(); }); },
      cover: [`book:${t.key}`] });
    await rec.click(".ch-back", { soft: true });
  }
  await rec.step("Search the Book", "Type in the search box — here *fireball*. Every chapter is searched; matching entries open with the word highlighted, and the count says how many matched.", {
    do: async () => { await rec.fill("#rules-search", "fireball"); }, settle: 500, cover: ["book:search"] });
  await rec.step("Clear the search", "Tap **✕** to clear; the Book goes back to its chapters.", { do: () => rec.click(".search-clear"), cover: ["book:search-clear"] });

  // ---- rule cards on the sheet ----
  await sheet(rec, sh.mem.fighter);
  const card = async (sel, what, cov) => {
    await rec.step(`Rule card: ${what}`, `Press and hold (or right-click) a ${what} for a short **rule card** built from the rules the app applies.`, {
      do: async () => { const n = await rec.page.$(sel); if (!n) throw new Error("no " + sel); await n.scrollIntoViewIfNeeded(); await n.click({ button: "right" }); }, cover: [cov] });
    await rec.closeDialogs();
  };
  await card("[data-rule^='cond:']", "condition seal", "rulecard:condition");
  await card("[data-rule^='attr:']", "attribute shield", "rulecard:attribute");
  await card("[data-rule='rest']", "Rest button", "rulecard:rest");
  await card("[data-rule^='ability:']", "heroic or kin ability", "rulecard:ability");
  await sheet(rec, sh.mem.fighter, "skills");
  await card("[data-rule^='skill:']", "skill tile", "rulecard:skill");
};
