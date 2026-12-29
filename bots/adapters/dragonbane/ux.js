/* Dragonbane UX bots (npx play-bots ux): what a person does, step by step, by visible label —
   the play-bots personas play these and report where people get stuck. Every task starts on a
   fresh device (first launch). Budgets are for a newcomer; personas scale them. */

// First launch as a newcomer playing solo: the three questions, then a quick hero.
const LEVEL = { new: "New to it", some: "Played a little", veteran: "Veteran" };
const isNew = (u) => (u.persona.level || "new") === "new";
async function firstRun(u, { tour = false } = {}) {
  // Again on the same device (the learning curve), or after an interruption: the questions are done.
  if (!(await u.sees(LEVEL[u.persona.level] || "New to it"))) { if (await u.sees("Skip tour")) await u.tap("Skip tour"); return; }
  await u.tap(LEVEL[u.persona.level] || "New to it");
  if (await u.sees("Solo")) await u.tap("Solo");      // a quick double tap may already have answered it
  await u.tap("Quick hero");
  await u.wait(900);                                   // the guided tour starts on the sheet
  if (!tour && await u.sees("Skip tour")) await u.tap("Skip tour");
}

// Back on the hero sheet (a returning player: the app reopens on the story).
async function toSheet(u) {
  if (await u.sees("Skills")) return;
  await u.tap("⚔ Hero");
  if (!(await u.sees("Skills"))) await u.tap({ tag: "hero-card", label: "your hero" });
}

// After a result: carry on. The app should offer a clear next step, not only ✕.
async function carryOn(u) {
  await u.tap("Continue", { why: "After a roll, a newcomer looks for a way to carry on" });
}

module.exports = {
  firstLaunch: true,                 // every task starts as a person's first launch
  tasks: [
    { id: "first-roll", goal: "Open the app for the first time, follow the tour, make your first roll and carry on", budget: { taps: 12, seconds: 40 },
      async run(u) {
        await firstRun(u, { tour: true });
        if (u.attempt > 1) await toSheet(u);
        while (await u.sees("Next")) await u.tap("Next");   // tour: attributes, HP/WP
        await u.tap({ css: "#ctx-action", label: "the seal (your next move)" });
        await u.tap({ tag: "skill-tile", label: "a skill" });
        await u.tap("Roll d20", { result: true });
        await carryOn(u);
        if (isNew(u) && u.attempt === 1) await u.expect("Practice fight", "The tour carries on after the roll");
      } },
    { id: "story-try", goal: "Start a scene in the story and try something", budget: { taps: 12, seconds: 40 },
      async run(u) {
        await firstRun(u);
        await u.tap("📜 Story");
        if (await u.sees("Start scene")) {              // the second time round, the scene may still be open
          await u.tap("Start scene");
          await u.type("Where are you", "The old mill");
          await u.tap("Begin the scene");
        }
        await u.tap("Try something");
        await u.tap({ tag: "skill-tile", label: "a skill" });
        await u.tap("Roll d20", { result: true });
        await carryOn(u);
        await u.expect(".adv-scene .as-place", "The story shows the scene");   // (the chaos persona types its own place name)
      } },
    { id: "sheet-roll", goal: "Roll a skill from your hero sheet and get back to the story", budget: { taps: 10, seconds: 35 },
      async run(u) {
        await firstRun(u);
        await toSheet(u);
        await u.tap("Skills");
        await u.tap({ css: "#screen [aria-label^='Roll ']", label: "a skill" });
        await u.tap("Roll d20", { result: true });
        await carryOn(u);
        await u.expect("[data-route=adventure], .adv-feed, .feed", "Carrying on leads to the story");
      } },
    { id: "note", goal: "Write a line in your story", budget: { taps: 8, seconds: 30 },
      async run(u) {
        await firstRun(u);
        await u.tap("📜 Story");
        await u.tap("Note");
        await u.type(".modal-card textarea", "I hide the map in my boot.");
        await u.tap("Add to the story");
        await u.expect("[data-bot=feed-entry][data-bot-kind=note]", "The note shows in the story");   // (the chaos persona writes its own odd text)
      } },
    { id: "fight", goal: "Pick a foe, attack it once and end your turn", budget: { taps: 14, seconds: 50 },
      async run(u) {
        await firstRun(u);
        await u.tap("📜 Story");
        if (!(await u.sees("End fight"))) {               // the second time round, the fight may still be on
          await u.tap("Fight");
          await u.choose(".modal-back select", "Goblin Scout");
          await u.tap("Start the fight");
        }
        // Foes may act first: let them, until it's your hero's turn.
        for (let i = 0; i < 6 && !(await u.sees("Attack")); i++) {
          if (await u.sees("Roll D6")) await u.tap("Roll D6", { result: true });
          if (await u.sees("Continue")) await u.tap("Continue");
          if (await u.sees("Next turn")) await u.tap("Next turn"); else break;
        }
        if (await u.sees("Attack")) {                     // a hero without a weapon can't (Attack is greyed out)
          await u.tap("Attack");
          if (!(await u.sees("Roll Attack"))) await u.tap({ css: ".modal-card .btn, .modal-card button:not([data-bot=modal-close])", label: "the first weapon" });   // several weapons: pick one
          await u.tap("Roll Attack", { result: true });
          if (await u.sees("Double damage")) await u.tap("Double damage");   // a Dragon: pick a critical effect first
          if (await u.sees("Roll Damage")) await u.tap("Roll Damage", { result: true }); else await carryOn(u);
          if (await u.sees("Close dialog")) await u.tap("Close dialog");
        }
        if (await u.sees("End turn")) await u.tap("End turn");   // a quick double tap on Continue may already have ended it
        await u.expect("End fight", "The fight carries on");
      } },
    { id: "look-up", goal: "Look up what a bane is in the Book", budget: { taps: 6, seconds: 25 },
      async run(u) {
        await firstRun(u);
        await u.tap("📖 Book");
        await u.type("#rules-search", "bane", { odd: false });
        await u.expect("results in", "The Book says what it found");
      } },
    { id: "rest", goal: "Take a rest", budget: { taps: 7, seconds: 25 },
      async run(u) {
        await firstRun(u);
        await toSheet(u);
        await u.tap("Rest");
        // Each rest can be taken once per shift (the rules): the second time, take the next one along.
        const kind = (await u.sees("Round")) ? "Round" : (await u.sees("Stretch")) ? "Stretch" : "Shift";
        await u.tap(kind, { result: true });
        // A rest that would heal nothing asks first.
        if (await u.sees("Rest anyway")) await u.tap("Rest anyway", { result: true });
        await u.expect("WP", "The rest says what it gave back");
      } },
  ],
  // Game words a newcomer won't know, and what to say instead.
  jargon: [
    { word: "WP", plain: "willpower (energy for magic)" }, { word: "HP", plain: "health" },
    { word: "bane", plain: "a harder roll" }, { word: "boon", plain: "an easier roll" },
    { word: "push", plain: "try again at a cost" }, { word: "PL", plain: "power level" },
    { word: "shift", plain: "a quarter of a day" }, { word: "stretch", plain: "about fifteen minutes" },
    { word: "d20", plain: "a twenty-sided die" }, { word: "1d20", plain: "one twenty-sided die" },
    { word: "D6", plain: "a six-sided die" }, { word: "Ferocity", plain: "attacks per turn" },
    { word: "initiative", plain: "turn order" }, { word: "Inspiration 3D20", plain: "a random idea" },
  ],
  // The rulebook's own words (Dragonbane core rules): words other games use that this one doesn't.
  terms: [
    { use: "kin", not: ["race", "species"] }, { use: "profession", not: ["class"] },
    { use: "boon", not: ["advantage"] }, { use: "bane", not: ["disadvantage"] },
    { use: "willpower points (WP)", not: ["mana", "magic points", "spell points"] },
    { use: "heroic ability", not: ["feat", "perk"] }, { use: "game master (GM)", not: ["dungeon master", "DM"] },
  ],
  explained: ".gloss, [data-rule], .help-steps",
  result: ".roll-result",
  nav: "#app-nav",
  help: ".help-btn",
  dialog: ".modal-card, .onboard, .coach-bubble",
  screen: "#screen",
  // Screen name: the nav tab, plus the sheet tab on the hero sheet (Overview / Skills / …).
  route: "() => { const n = (document.querySelector('#app-nav .active, #app-nav [aria-current=page]') || {}).textContent?.trim() || 'start'; const t = document.querySelector('#screen .sheet-tabs [aria-selected=true], #screen [role=tab][aria-selected=true]'); return t ? (document.querySelector('#screen .sheet-root') ? 'Hero sheet' : n) + ' · ' + t.textContent.trim() : n; }",   // (a sheet opened from another tab is still the hero sheet)
  // Accepted with the owner's reasons (kept short; each is a deliberate design choice):
  accept: [
    // Choosing a skill is the game: the board / picker lists your skills. New players see trained skills first, the rest folded.
    { kind: "choice-overload", screen: "Skills|Which skill" },
    { kind: "no-primary", screen: "Skills" },
    // The hero card sits at the top of the sheet; the sheet's thumb action is the docked seal (bottom centre).
    { kind: "out-of-thumb", screen: "Hero" },
    // The Magic tab lists your spells: reading one of several equal cards is the point.
    { kind: "choice-overload", screen: "Magic" }, { kind: "no-primary", screen: "Magic" },
    // A reload closes an open dialog (the roll is already written into the story); the persona's own reload is noted, not a fault.
    { kind: "lost-place" },
    // A reload, or coming back after days, reopens the same screen (hero sheet, story, fight) but closes a half-done dialog:
    // one tap opens it again. (Restoring dialogs across a reload isn't worth the risk of a stale one.)
    { kind: "not-recovered" },
    // The Story feed reads top to bottom; its fight card sits pinned at the end, after the story so far.
    { kind: "late-in-reading-order", screen: "^📜Story$" },
    // The Book's front page is its table of contents: equal chapter tiles under a search box.
    { kind: "choice-overload", screen: "Book" }, { kind: "no-primary", screen: "Book" },
    // Weapon and spell dialogs quote the rulebook's own wording (kept as written); the plain-words line explains the game words.
    { kind: "reading-level", screen: "› [^›]+: " },
  ],
  // The persona's level → the app's own experience level (New / Some / Veteran).
  level: (lvl) => `(() => { try { localStorage.setItem("dragonbane.settings", JSON.stringify(Object.assign(JSON.parse(localStorage.getItem("dragonbane.settings") || "{}"), { level: ${JSON.stringify({ new: "beginner", some: "standard", veteran: "expert" }[lvl] || "beginner")} }))); } catch (_) {} })();`,
  undo: [{ id: "remove-item", what: "Remove an item from the backpack by mistake",
    async mistake(u) {
      for (const t of ["New to it", "Solo", "Quick hero"]) await u.tap(t);
      await u.wait(900); await u.tap("Skip tour"); await u.tap("Gear");
      await u.eval(() => { const b = document.querySelector("#screen .bp-tile.inv-name"); if (b) b.click(); });
      await u.wait(300); await u.tap("Remove"); await u.wait(300);
    }, undo: ["Undo"] }],
  update: { sw: "service-worker.js", prompt: ".update-toast" },
  screens: ["Hero", "Fight", "Story", "Book"],
  ends: [],
  quiz: [
    { q: "How many Hit Points does your hero have right now?", answer: "() => (document.querySelector('.vv-cur') || {}).textContent || ''" },
    { q: "What do you need to roll on the d20 to succeed at a skill?", answer: "() => 'your skill level or lower'" },
  ],
  strangerGoals: [
    "Get a hero and make your first roll, then carry on with the story",
    "Start a scene, try something, and keep the story going",
    "Get into a fight and finish it",
    "Rest, then end the session",
  ],
};
