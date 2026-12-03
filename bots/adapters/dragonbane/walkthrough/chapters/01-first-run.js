/* Chapter 1 — first launch as a brand-new player: the welcome questions, building the first
   hero (a Human Fighter) in the wizard, and the coach tour with its practice fight. */
const { loadData, buildHero } = require("../lib");

module.exports = async (rec, sh) => {
  const data = sh.data || (sh.data = loadData(sh.root));
  rec.chapter("first-run", "1. First launch: welcome, your first hero, the guided tour",
    "Open the app for the first time on a phone. It asks three questions, helps you make a hero, then walks you round the sheet. We answer as a newcomer who wants to play solo.");

  await rec.step("The welcome screen", "The first time you open the app it asks how well you know Dragonbane. The answer sets how much the app explains: **New to it** adds plain-word hints and a guided tour; **Veteran** shows every option.", {
    cover: ["screen:onboarding", "onboard:q1"], settle: 500 });
  await rec.step("Answer: New to it", "Tap **New to it**. Next question: how will you play?", { do: () => rec.click(".ob-card[data-k=beginner]"), cover: ["level:beginner", "onboard:q2"] });
  await rec.step("Answer: Solo", "Tap **Solo** — the app is the world: it answers your questions with an oracle and runs the foes. (With a GM / I'm the GM are for group play.)", { do: () => rec.click(".ob-card[data-k=solo]"), cover: ["onboard:solo", "onboard:q3"] });
  await rec.step("Answer: Build my own", "Three ways to get a hero: **Quick hero** (one tap, random but legal), **Pre-made** (the five Core Set heroes) or **Build my own**. We build one step by step.", {
    do: () => rec.click(".ob-card[data-k=build]"), cover: ["onboard:build"] });

  const id = await buildHero(rec, data, {
    kin: "human", profession: "fighter", age: "adult", name: "Aldric Stonehand",
    heroic: ["Veteran", "Army of One"], gear: 0,
    appearance: "Broken nose, a soldier's close-cropped hair", weakness: "Can't walk away from a duel", memento: "His brother's dented helmet badge",
  }, { started: true });
  sh.mem.fighter = id;

  // The coach tour (armed by "New to it"): five bubbles on the sheet.
  await rec.step("The guided tour begins", "Because you chose **New to it**, a short tour starts on your sheet. Bubble 1: the six **attributes** — every skill grows from one of them.", {
    settle: 900, cover: ["coach:1"] });
  await rec.step("Tour: Hit Points and Willpower", "Bubble 2: **HP** (Hit Points) keep you alive; **WP** (Willpower) pays for magic and heroic abilities. The rings around the crest show them, one segment per point.", {
    do: () => rec.tap("Next"), cover: ["coach:2"] });
  await rec.step("Tour: the seal", "Bubble 3: the round **seal** at the bottom always shows your next move. The tour waits for you to tap it.", {
    do: () => rec.tap("Next"), cover: ["coach:3", "ui:context-seal"] });
  await rec.step("Tap the seal: pick a skill to roll", "The seal opens a board of your skills. Tap one to roll it.", {
    do: () => rec.click("#ctx-action"), cover: ["ui:skill-picker"] });
  await rec.step("The dice table", "Every roll opens the **dice table**: the 1–20 strip shows your success zone (roll your skill level or lower), 1 is a **Dragon**, 20 a **Demon**. Boon/Bane buttons add dice.", {
    do: () => rec.click(".modal-back [data-bot=skill-tile], .modal-back .sk-tile, .modal-back button.tile", { soft: true }), cover: ["ui:dice-table"] });
  await rec.step("Roll", "Tap the big d20. The kept die tumbles onto the strip: green means success, red failure. A plain-words line explains what happened (shown because you're new).", {
    do: () => rec.bot("roll-go"), settle: 1200, cover: ["rule:roll-under", "beginner:explain"] });
  await rec.step("Close the roll", "Close the dialog; the tour continues.", { do: () => rec.closeDialogs(), settle: 800 });
  await rec.step("Tour: practice fight?", "Bubble 4 offers a **practice fight** against a goblin scout from the rulebook — real stats, real rules.", { settle: 400, cover: ["coach:4"] });
  await rec.step("Start the practice fight", "Tap **Practice fight**. You and the goblin are added to the Fight tab and initiative cards are dealt.", {
    do: () => rec.tap("Practice fight"), settle: 700, cover: ["coach:practice-fight", "npc:Goblin Scout"] });
  await rec.step("Tour: the seal runs the fight", "Bubble 5: in a fight the seal runs the turns. That's the whole loop.", { cover: ["coach:5"] });
  await rec.step("Finish the tour", "Tap **Done**.", { do: () => rec.tap("Done"), cover: ["coach:done"] });
  await rec.step("The fight screen", "The **initiative strip** shows the turn order (lowest card acts first). The fighter whose turn it is shows big actions: **Attack · Cast · Move · Other**.", {
    cover: ["screen:fight", "ui:initiative-strip"] });
  await rec.step("End the practice fight", "We'll fight properly later. Open the round bar's **⋯** menu and choose **End combat**.", {
    do: async () => { await rec.tap("⋯", { soft: true }); await rec.tap("End combat"); }, settle: 300, cover: ["fight:end-combat"] });
  await rec.step("Confirm", "The app asks before clearing the fight. Tap **End combat**.", { do: () => rec.bot("confirm-ok"), settle: 500 });
};
