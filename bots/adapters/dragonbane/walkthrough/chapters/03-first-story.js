/* Chapter 3 — Aldric's first solo story: the Story tab, scenes, the oracle, every skill,
   every way a roll can go, the six conditions, rests, quests / people / notes, the shift clock,
   ending a scene and a session with the advancement questions. */
const { loadData, sheet, playAs, refill } = require("../lib");

module.exports = async (rec, sh) => {
  const data = sh.data || (sh.data = loadData(sh.root));
  const id = sh.mem.fighter;
  rec.chapter("first-story", "3. Aldric's first story: how solo play works",
    "The **Story** tab is where you play. Everything you do is written into a story feed as plain prose, with the dice in small print. We start a scene, ask the oracle, roll every skill, and end the session.");

  await playAs(rec, id);
  await rec.step("The Story tab", "Tap **Story**. The header shows the **clock** (day and shift) and who you're **playing as**. The prompt bar at the bottom asks *What do you do?* with chips that fit the moment.", { cover: ["screen:adventure", "ui:clock", "ui:playing-as"] });
  await rec.step("Start a scene", "Tap **Start scene**. Name the place, add an optional hook, and tap **Spark** for an Inspiration roll (3D20: an action, an attribute, a thing) to suggest what's here.", {
    do: async () => { await rec.bot("act-scene", {}, { soft: true }); await rec.fill("[data-bot=scene-place]", "The Ruined Watchtower"); await rec.bot("scene-spark", {}, { soft: true }); }, cover: ["ui:scene-dialog", "solo:spark"] });
  await rec.step("Into the scene", "Tap **Start**. A scene card opens the feed.", { do: () => rec.bot("scene-go"), settle: 500, cover: ["story:scene-start"] });

  // ---- the oracle ----
  for (const [like, word] of [["even", "Even (1D6)"], ["unlikely", "Unlikely (2D6, keep lowest)"], ["likely", "Likely (2D6, keep highest)"]]) {
    await rec.step(`Ask the oracle: ${word}`, `Tap **Ask**, type a yes/no question, pick how likely it is — **${word}** — and tap **Ask**. The answer comes from the solo rules' **Fortune Chart**: yes / no, sometimes *and…* or *but…*. It is written into the story with the question.`, {
      do: async () => { await rec.bot("act-ask"); await rec.fill("[data-bot=oracle-q]", like === "even" ? "Is the door locked?" : like === "unlikely" ? "Is anyone still here?" : "Is there a way up the tower?"); await rec.bot("oracle-like", { like }, { soft: true }); await rec.bot("oracle-ask"); },
      settle: 500, focus: "[data-bot=oracle-answer]", cover: [`oracle:${like}`, "solo:oracle"] });
    await rec.closeDialogs();
  }
  await rec.step("The story so far", "Each answer became a line in the feed: question → answer.", { cover: ["story:oracle-lines"] });

  // ---- every skill ----
  await refill(rec, id);
  const skills = await rec.ev(async (id) => { const { Store } = await import("/src/store.js"); return Object.entries(Store.get(id).skills).map(([n, s]) => ({ n, l: s.level, t: !!s.trained })); }, id);
  await rec.step("Try something", "Tap **Try something**: a board of skill tiles grouped by attribute. The big number is the skill level — roll that or lower on a D20. A gilt star marks a trained skill.", {
    do: () => rec.bot("act-try"), cover: ["ui:skill-board"] });
  await rec.closeDialogs();
  let k = 0;
  for (const s of skills) {
    const roll = [2, 7, 12, 15, 9, 4][k++ % 6];
    await rec.step(`Skill: ${s.n} (${s.l})`, `${s.n} is rolled against ${(data.D.skills.find((x) => x.name === s.n) || {}).attribute ? "a skill that grows from " + data.D.skills.find((x) => x.name === s.n).attribute : "its level"}${s.t ? " (trained)" : ""}. Aldric rolls ${roll} against ${s.l}: ${roll <= s.l ? "**success**" : "**failure**"}.`, {
      dice: [[20, roll]], do: async () => { await rec.bot("act-try"); await rec.bot("skill-tile", { name: s.n }); await rec.bot("roll-go"); }, settle: 700, focus: ".modal-back .roll-result", cover: [`skill:${s.n}`] });
    await rec.closeDialogs();
  }

  // ---- every way a roll can go ----
  const roll = async (title, text, dice, extra, cover) => {
    await refill(rec, id);
    await rec.step(title, text, { dice, do: async () => { await rec.bot("act-try"); await rec.bot("skill-tile", { name: "Awareness" }); if (extra) await extra(); await rec.bot("roll-go"); }, settle: 800, focus: ".modal-back .roll-result", cover });
  };
  await roll("A Dragon (natural 1)", "A **1** is a **Dragon**: always a success, an extra-good one — and the skill gets an **advancement mark** (◆) for the end of the session.", [[20, 1]], null, ["rule:dragon", "rule:advancement-mark"]);
  await rec.closeDialogs();
  await roll("A Demon (natural 20)", "A **20** is a **Demon**: always a failure, something goes badly wrong, and it **can't be pushed**. It also marks the skill for advancement.", [[20, 20]], null, ["rule:demon", "rule:demon-no-push"]);
  await rec.closeDialogs();
  await roll("A boon", "Tap **+ Boon** before rolling (help, a good position, the right tool): roll **two** D20 and keep the **lowest**. Each extra boon adds a die.", [[20, 16], [20, 5]], () => rec.tap("+ Boon"), ["rule:boon"]);
  await rec.closeDialogs();
  await roll("A bane", "Tap **+ Bane** (darkness, a wound, bad footing): roll two D20 and keep the **highest**. Boons and banes cancel one for one.", [[20, 4], [20, 14]], () => rec.tap("+ Bane"), ["rule:bane"]);
  await rec.closeDialogs();
  await roll("Two banes", "Banes stack: two banes = three D20, keep the highest.", [[20, 3], [20, 6], [20, 18]], async () => { await rec.tap("+ Bane"); await rec.tap("+ Bane"); }, ["rule:bane-stack"]);
  await rec.closeDialogs();
  await roll("A failure", "A failed roll can be **pushed**: roll again, but take a **condition** you don't already have.", [[20, 17]], null, ["rule:fail"]);
  await rec.step("Push the roll", "Tap a condition — **Exhausted** (STR) here. Aldric re-rolls.", { dice: [[20, 6]], do: () => rec.bot("push", { cond: "exhausted" }), settle: 800, focus: ".modal-back .roll-result", cover: ["rule:push"] });
  await rec.closeDialogs();
  await roll("Solo: resolving a failure", "In **Solo**, a failure doesn't have to be a dead end. **Resolve the failure** offers two costs (one from the rules' list, picked with a D6: 1–3 the first, 4–6 the second): you get what you wanted, but pay.", [[20, 19]], null, ["solo:resolving-failures"]);
  await rec.bot("fail-forward", {}, { soft: true });
  await rec.step("Pick a cost", "The two costs are shown; tap the one the D6 chose (or the one that fits the story).", { dice: [[6, 2]], do: () => rec.bot("fail-cost-a", {}, { soft: true }), focus: ".modal-back .roll-result", cover: ["solo:resolving-failures-cost"] });
  await rec.closeDialogs();

  // ---- conditions ----
  await refill(rec, id);
  await sheet(rec, id, "overview");
  for (const c of data.D.conditions) {
    await rec.step(`Condition: ${c.name}`, `Tap the **${c.name}** seal. ${c.name} gives a **bane** on every ${c.attribute} roll and on the skills that use ${c.attribute}. `, {
      do: () => rec.click(`[data-rule="cond:${c.key}"]`), cover: [`cond:${c.key}`] });
  }
  await sheet(rec, id, "skills");
  await rec.step("Conditions on the skill board", "Every skill now has a red edge: each is baned by a condition on its attribute.", { cover: ["rule:condition-bane"] });
  await rec.step("All six held: no pushing", "With all six conditions, a failed roll **can't be pushed** any more.", {
    dice: [[20, 19]], do: async () => { await rec.ev((id) => import("/src/roller.js").then(({ Roller }) => Roller.skill(id, "Awareness")), id); await rec.bot("roll-go"); }, settle: 800, focus: ".modal-back .roll-result", cover: ["rule:no-push-all-six"] });
  await rec.closeDialogs();

  // ---- rests ----
  await playAs(rec, id);
  await rec.step("Rest: the picker", "Tap **Rest**. **Round** rest (+D6 WP) and **stretch** rest (D6 HP + D6 WP, and heal one condition) can each be taken **once per shift**; a **shift** rest (sleep) restores everything.", {
    do: () => rec.bot("act-rest"), cover: ["rule:rests"] });
  await rec.step("Round rest", "Tap **Round rest**: +D6 WP.", { dice: [[6, 4]], do: () => rec.bot("rest-round"), settle: 500, cover: ["rule:round-rest"] });
  await rec.closeDialogs();
  await rec.step("Stretch rest", "Tap **Rest → Stretch rest**. Tick **An ally tends you** if someone makes a Healing roll (2D6 HP instead of D6). Then tap **Rest**.", {
    do: async () => { await rec.bot("act-rest"); await rec.bot("rest-stretch"); }, cover: ["rule:stretch-rest", "rule:stretch-assist"] });
  await rec.step("Heal a condition", "Pick one condition to recover.", { dice: [[6, 3], [6, 5]], do: async () => { await rec.bot("stretch-go"); await rec.page.waitForTimeout(300); await rec.bot("recover-cond", {}, { soft: true }); }, settle: 500, cover: ["rule:stretch-condition"] });
  await rec.closeDialogs();
  await rec.step("Once per shift", "Open **Rest** again: round and stretch are greyed out until a shift passes.", { do: () => rec.bot("act-rest"), cover: ["rule:rest-once-per-shift"] });
  await rec.step("Shift rest", "Tap **Shift rest** (a night's sleep): HP, WP and all conditions are restored, and a shift passes on the clock.", { do: () => rec.bot("rest-shift"), settle: 600, cover: ["rule:shift-rest", "rule:clock-shift-rest"] });
  await rec.closeDialogs();

  // ---- quests, people, notes, clock ----
  await rec.step("Quests", "Tap the **Quests** chip under the scene, type an open thread and tap **Add**. Ticking it later writes *resolved* into the story.", {
    do: async () => { await rec.bot("chip-quests"); await rec.fill("[data-bot=quest-input]", "Who lit the beacon?"); await rec.bot("quest-add"); }, cover: ["story:quest-add"] });
  await rec.step("Resolve a quest", "Tap ○ beside it: ✓ resolved.", { do: () => rec.bot("quest-toggle"), cover: ["story:quest-resolve"] });
  await rec.closeDialogs();
  await rec.step("People", "Tap **People**: add someone you met, with a note. Each gets a crest.", {
    do: async () => { await rec.bot("chip-npcs"); await rec.fill("[data-bot=npc-name]", "Old Marta"); await rec.fill("[data-bot=npc-note]", "ferry-woman, knows the pass"); await rec.bot("npc-add"); }, cover: ["story:npc"] });
  await rec.closeDialogs();
  await rec.step("Places", "The **Places** chip lists every place a scene has been set, with a count.", { do: () => rec.bot("chip-places", {}, { soft: true }), cover: ["story:places"] });
  await rec.closeDialogs();
  await rec.step("A note", "Tap **Note** to write anything into the story yourself.", {
    do: async () => { await rec.bot("act-note"); await rec.fill("[data-bot=note-text]", "Aldric climbs the broken stair and looks east."); await rec.bot("note-go"); }, cover: ["story:note"] });
  await rec.step("Pass a shift", "Tap the **clock**, then **Pass a shift** (Morning → Day → Evening → Night). Round and stretch rests come back.", {
    do: async () => { await rec.bot("clock"); await rec.bot("pass-shift"); }, settle: 400, cover: ["rule:clock", "story:time"] });
  await rec.closeDialogs();
  await rec.step("End the scene", "Tap **End scene**, write a one-line summary; a summary card closes the scene.", {
    do: async () => { await rec.bot("act-endscene"); await rec.fill("[data-bot=prompt-input]", "The tower was empty — but someone lit the beacon."); await rec.bot("prompt-ok"); }, settle: 400, cover: ["story:scene-end"] });

  // ---- end the session ----
  await rec.step("End the session", "Tap **End session**. A **recap** card is written (places, rolls, Dragons and Demons, foes, quests), then advancement opens.", {
    do: async () => { await rec.bot("act-endsession"); await rec.bot("confirm-ok", {}, { soft: true }); }, settle: 700, cover: ["story:session-end", "story:recap"] });
  await rec.step("Session over", "In **Solo**, the session's end is a finished mission: the **Session over** card offers each hero who played **5 advancement marks** on skills of your choice. (In group play the five advancement questions come here instead — chapter 13 shows them.)", {
    cover: ["solo:session-over"] });
  await rec.step("Mark five skills", "Tap **Aldric — mark 5 skills**, then tap five skills.", {
    do: async () => { await rec.bot("advance-hero", {}, { soft: true }); await rec.page.waitForTimeout(300); for (let i = 0; i < 5; i++) await rec.bot("mark-skill", { on: "" }, { soft: true }); }, cover: ["solo:mission-marks"] });
  await rec.step("Roll advancement", "Tap **Roll**. Each marked skill (these five, plus the Dragon and Demon marks from earlier) rolls a D20: **above** the skill level, the skill improves by 1 (max 18).", {
    dice: [[20, 18], [20, 3], [20, 19], [20, 17], [20, 2], [20, 16], [20, 15]], do: () => rec.bot("adv-go"), settle: 800, cover: ["rule:advancement-roll"] });
  await rec.closeDialogs();
  await rec.step("The feed after a session", "The story now holds the whole session.", { do: () => rec.go("adventure"), cover: ["story:feed"] });
};
