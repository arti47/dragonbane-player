/* Dragonbane understanding check (npx play-bots understand): every screen, and the moments of a real game, each with
   what is true there — what a player should do. Written from the app as it stands and the rulebook, never told to the
   beginners. The hero is the pre-made mage Aodhan (from ui.js setup); dice are set with the rules checks' hook. */
const UI = require("./ui");

const to = async (u, r) => { await u.closeDialogs(); await u.eval((x) => document.dispatchEvent(new CustomEvent("db:go", { detail: x })), r); await u.wait(300); };
const sheet = async (u, tab) => { await to(u, "home"); await u.tap("hero-card"); await u.waitFor("hero-stats", null, 3000); if (tab) { await u.tap("sheet-tab", { where: { tab } }); await u.wait(250); } };
const story = (u) => to(u, "adventure");
const sceneDialog = async (u) => { await story(u); await u.tap("act-scene"); await u.waitFor("scene-place", null, 3000); };
const scene = async (u) => { await sceneDialog(u); await u.type("scene-place", "The Old Mill"); await u.type("scene-hook", "Find the missing scout"); await u.tap("scene-go"); await u.wait(300); };
// Try something on the story: the skill picker, then Awareness (Aodhan: 14).
const tryPicker = async (u) => { await scene(u); await u.tap("act-try"); await u.waitFor("skill-tile", null, 3000); };
const tryRoll = async (u) => { await tryPicker(u); await u.tap("skill-tile", { where: { name: "Awareness" } }); await u.waitFor("roll-go", null, 3000); };
const rolled = (d20) => async (u) => { await tryRoll(u); await u.dice([[20, d20]]); await u.tap("roll-go"); await u.waitFor("roll-result", null, 3000); await u.wait(500); };
const fightPicker = async (u) => { await scene(u); await u.tap("act-fight"); await u.waitFor("foe-select", null, 3000); };
const fight = async (u) => {
  await fightPicker(u);
  const sel = await u.read("foe-select"); const foe = sel.options.find((o) => /goblin/i.test(o.text)) || sel.options.find((o) => o.value);
  await u.choose("foe-select", foe.value); await u.tap("fight-go"); await u.waitFor("fight-card", null, 3000); await u.wait(300);
};
// Until it is the hero's turn (foes first: let them attack), or the foe's.
const heroTurn = async (u) => { await fight(u); for (let i = 0; i < 4 && !(await u.has("turn-attack")); i++) { if (await u.has("next-turn")) { await u.tap("next-turn"); await u.wait(300); } } };
const foeTurn = async (u) => { await fight(u); for (let i = 0; i < 4 && !(await u.has("foe-attack")); i++) { if (await u.has("end-turn")) { await u.tap("end-turn"); await u.wait(300); } } };
const setHp = (u, hp) => u.eval(async (v) => { const { Store } = await import("/src/store.js"); const id = Store.list()[0].id; Store.update(id, (c) => { c.state.hp = v; }); }, hp);
const more = async (u) => { if (await u.has("act-more", { open: "0" })) { await u.tap("act-more", { where: { open: "0" } }); await u.wait(150); } };

const first = UI.screens.find((s) => s.name === "First run");

module.exports = {
  // A person who has never played picks "New to it" on the first screen: every other screen is seen at that level.
  async setup(u) { await UI.setup(u); await u.eval(() => { const s = JSON.parse(localStorage.getItem("dragonbane.settings") || "{}"); s.level = "beginner"; localStorage.setItem("dragonbane.settings", JSON.stringify(s)); }); },
  hint: "It's an app for playing Dragonbane, a fantasy role-playing game, on your phone. You can play it on your own.",
  sel: { nav: "#app-nav, .app-header", card: ".panel, .modal-card, .adv-bar, .adv-fight, .hero-card, .pick-row", title: "h1, h2, h3, .modal-head h3" },
  // a roll in `play`: one success, one failure, a Dragon, a Demon, then normal
  dice: [[20, 5], [20, 18], [20, 1], [20, 20]],
  screens: [
    // ---- first launch
    { ...first, name: "First launch: how well do you know the game", truth: "This is the first question of setting up. Someone who has never played picks “New to it”." },
    { name: "First launch: how will you play", storage: false, init: first.init, async open(u) { await u.page.getByText("New to it").first().click(); await u.wait(400); }, truth: "Pick how you'll play: on your own (Solo), with a game master, or as the game master. Playing alone: Solo." },
    { name: "First launch: get a hero", storage: false, init: first.init, async open(u) { await u.page.getByText("New to it").first().click(); await u.wait(400); await u.page.getByText("Solo", { exact: false }).first().click(); await u.wait(400); }, truth: "Choose how to get a character: Quick hero makes one for you at once (best to start); Pre-made picks a ready one; Build makes your own step by step." },
    { name: "Guided tour, first step", storage: false, init: first.init, async open(u) { await u.page.getByText("New to it").first().click(); await u.wait(400); await u.page.getByText("Solo", { exact: false }).first().click(); await u.wait(400); await u.wait(500); await u.page.locator('.ob-card[data-k="quick"]').click({ force: true }); await u.wait(1800); }, truth: "A short tour of your new hero's sheet. Read the bubble and press Next to go on (or Skip tour to leave it)." },
    // ---- heroes and the sheet
    { name: "Heroes", open: (u) => to(u, "home"), truth: "Your list of heroes. Continue (or tap your hero) carries on with them; below, you can make another hero (Quick hero, Pre-made, Build)." },
    { name: "Hero sheet", open: (u) => sheet(u), truth: "Your hero: health (HP) and willpower (WP) beside the crest, the six attributes below. To start playing, press “Play — go to the story”." },
    { name: "Hero sheet · Skills", open: (u) => sheet(u, "skills"), truth: "Your skills: the number is what you must roll at or under on a twenty-sided die. Tap a skill to roll it." },
    { name: "Hero sheet · Magic", open: (u) => sheet(u, "magic"), truth: "Your spells. Each costs willpower (WP); tap Cast on one to use it. Nothing must be done here." },
    { name: "Hero sheet · Gear", open: (u) => sheet(u, "gear"), truth: "What your hero wears and carries. Tap an item to use, wear or drop it. Nothing must be done here." },
    { name: "Hero sheet · Story", open: (u) => sheet(u, "story"), truth: "Your hero's looks, weakness, keepsake and notes. Nothing must be done here; go back to playing with the tabs below." },
    { name: "New hero (build)", async open(u) { await to(u, "home"); await u.tap("build-hero"); await u.waitFor("wizard", null, 3000); }, truth: "Building a hero step by step: first roll the six attributes (Roll), then place each number on an attribute, then Next." },
    // ---- the story
    { name: "Story, nothing started", open: story, truth: "The story is empty. Start by pressing Start scene (where your hero is and what they want)." },
    { name: "New scene", open: sceneDialog, truth: "Say where the scene happens (type a place, or tap Give me an idea), optionally what your hero wants, then Begin the scene." },
    { name: "Story with a scene", open: scene, truth: "The scene has begun. Choose what to do: Try something (roll a skill), Ask (ask the oracle a yes/no question), Fight, or Note." },
    { name: "Which skill to try", open: tryPicker, truth: "Pick the skill that fits what your hero tries; the number is your chance (roll that or lower)." },
    { name: "Skill roll, before rolling", open: tryRoll, truth: "Press the Roll d20 button. Rolling at or under the target (14) succeeds. Boon/Bane only if the situation makes it easier/harder." },
    // ---- each kind of result
    { name: "Result: success", open: rolled(5), truth: "It worked. Continue carries on with the story (it was written in)." },
    { name: "Result: failure", open: rolled(18), truth: "It failed. Push it first if you like (pick a condition to suffer and roll again), or accept it: Continue without pushing. Playing alone you can also write two things that could go wrong and roll a die (Resolve the failure) to see which happens." },
    { name: "Result: Dragon (a 1)", open: rolled(1), truth: "The best possible roll (a Dragon): it worked, very well, and the skill gets an advancement mark. Continue." },
    { name: "Result: Demon (a 20)", open: rolled(20), truth: "The worst possible roll (a Demon): it failed badly and can't be pushed; the skill still gets a mark. Continue." },
    { name: "Push: choose a condition", async open(u) { await rolled(18)(u); await u.page.waitForTimeout(200); }, ask: "If you press one of the condition buttons, what happens?", truth: "Pressing a condition (Exhausted, Sickly…) means you roll again but take that condition, which makes rolls with its attribute harder until you rest." },
    // ---- asking the oracle
    { name: "Ask the oracle", async open(u) { await scene(u); await u.tap("act-ask"); await u.wait(300); }, truth: "Type a yes/no question about the story, choose how likely it is, then press Ask. The answer tells you what happens." },
    { name: "Oracle answer", async open(u) { await scene(u); await u.tap("act-ask"); await u.type("oracle-q", "Is the door locked?"); await u.dice([[6, 2]]); await u.tap("oracle-ask"); await u.wait(500); }, truth: "The oracle answered the question (it's in the story now). Close or continue and play on with that answer." },
    // ---- a fight
    { name: "Choose a foe", open: fightPicker, truth: "Pick who your hero fights from the list, then press Start the fight." },
    { name: "Fight: your turn", open: heroTurn, truth: "It's your hero's turn: choose Attack (or Cast, Move, Other), then End turn." },
    { name: "Fight: the foe's turn", open: foeTurn, truth: "It's the foe's turn: press its attack button to roll it, then Next turn." },
    { name: "Fight: attack hit, damage", async open(u) { await heroTurn(u); await u.tap("turn-attack"); await u.wait(200); if (await u.has("pick-row")) await u.tap("pick-row"); await u.dice([[20, 3]]); await u.tap("roll-go"); await u.wait(400); }, truth: "The attack hit. Press Roll Damage, then Apply damage to take it off the foe." },
    { name: "Fight: a foe hits you", async open(u) { await foeTurn(u); await u.dice([[20, 3]]); await u.tap("foe-attack"); await u.wait(200); if (await u.has("pick-row")) await u.tap("pick-row"); await u.tap("roll-go"); await u.wait(300); await u.eval(async () => { const { Combat } = await import("/src/combat.js"); const s = Combat.load(); s.combatants.forEach((c) => { if (c.kind === "hero") { c.done = false; c.acted = false; } }); Combat.save(s); }); await u.tap("roll-damage"); await u.wait(300); }, truth: "The foe hit your hero. If your hero hasn't acted yet this round, you can try to stop the blow: Parry (with your weapon) or Dodge (Evade); if it works you take no damage, but it uses your hero's turn. Otherwise press Apply to take the damage, then Continue." },
    { name: "Fight: a foe's Dragon", async open(u) { await foeTurn(u); await u.dice([[20, 1]]); await u.tap("foe-attack"); await u.wait(200); if (await u.has("pick-row")) await u.tap("pick-row"); await u.tap("roll-go"); await u.wait(300); }, truth: "The foe rolled a Dragon (a 1): a critical hit. Choose which extra effect it gets (double damage, ignore armor, or a second attack), then Roll Damage." },
    { name: "Fight: your attack is a Demon", async open(u) { await heroTurn(u); await u.tap("turn-attack"); await u.wait(200); if (await u.has("pick-row")) await u.tap("pick-row"); await u.dice([[20, 20], [6, 6]]); await u.tap("roll-go"); await u.wait(400); }, truth: "Your attack rolled a Demon (a 20): a fumble. The table says you hit yourself — press Roll the damage to yourself, then Continue." },
    { name: "Fight won", async open(u) {
        // The foe is nearly beaten (1 HP left); the hero's attack hits and the damage is applied, as in play.
        await heroTurn(u); await u.eval(async () => { const { Combat } = await import("/src/combat.js"); const s = Combat.load(); s.combatants.forEach((c) => { if (c.kind !== "hero") c.hp = 1; }); Combat.save(s); window.dispatchEvent(new Event("db:changed")); }); await u.wait(400);
        await u.tap("turn-attack"); await u.wait(200); if (await u.has("pick-row")) await u.tap("pick-row");
        await u.dice([[20, 3], [8, 8], [6, 6], [4, 4]]); await u.tap("roll-go"); await u.wait(300); await u.tap("roll-damage"); await u.wait(300);
        if (await u.has("apply-damage")) await u.tap("apply-damage"); await u.wait(500); if (await u.has("roll-continue")) await u.tap("roll-continue"); await u.closeDialogs(); await u.wait(500); },
      truth: "The foe is down: the fight is won and over (the story says “Victory! The fight is over.”). Carry on with the story: Try something, Ask, Fight or Note." },
    { name: "Dying: 0 HP", async open(u) { await scene(u); await setHp(u, 0); await u.wait(400); }, truth: "Your hero is at 0 HP and dying: make a death roll (the big button at the bottom) each turn. Three successes and you live; three failures and you die." },
    // ---- rest, scene end, session end
    { name: "Rest", async open(u) { await scene(u); await more(u); await u.tap("act-rest"); await u.wait(300); }, truth: "Choose a rest: a round rest gives back some WP, a stretch rest some HP and WP and a condition, a shift rest everything (it takes six hours). Round and stretch once per shift." },
    { name: "End the scene", async open(u) { await scene(u); await u.tap("end-scene"); await u.wait(300); }, truth: "Ending the scene: write one line about what happened (or keep the suggested one) and confirm. The story carries on with a new scene." },
    { name: "Coming back the next day", async open(u) { await scene(u); await u.page.reload({ waitUntil: "load" }); await u.wait(900); }, truth: "You're back where you left off, in your story. Carry on: Try something, Ask, Fight or Note." },
    { name: "End of the session", async open(u) { await scene(u); await more(u); await u.tap("act-endsession"); await u.wait(500); if (await u.has("confirm-ok")) { await u.tap("confirm-ok"); await u.wait(500); } }, truth: "The session (this sitting of play) is over. If your hero finished the mission, press “yes, mission done: mark 5 skills” to choose five skills and roll to improve them; if not, press “No, the mission isn't finished — close”." },
    // ---- the Book and settings
    { name: "Book", open: (u) => to(u, "rules"), truth: "The rulebook in the app. Tap a chapter to read it, or search. Nothing must be done here." },
    { name: "Book · How to Play", async open(u) { await to(u, "rules"); await u.page.click('.ch-tile[data-ch="howtoplay"]'); await u.wait(300); }, truth: "A guide to the game and the app. Read; go back with ← All chapters or the tabs." },
    { name: "Settings", open: (u) => to(u, "about"), truth: "Choices about how the app plays and looks. Nothing must be done here; most people leave it." },
  ],
};
