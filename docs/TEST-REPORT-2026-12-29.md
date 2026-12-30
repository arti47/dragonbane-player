# Test report — the game-app testing guide, Part 3 checklist (2026-12-29)

**What was tested and how.** The app at v122, against all 84 tests in [`game-app-testing-guide.md`](game-app-testing-guide.md). Methods:
- **Screen sweep:** a browser script opened 58 screens and dialogs, at 390×844 and 320×568, in light and dark (232 views), using the New level in Solo mode with the pre-made mage Aodhan. On each view it checked:
  - `[object`, `undefined`, `NaN`, `null` and HTML entities in the text;
  - sideways spill;
  - text boxes under 16 px;
  - how many buttons are bright red;
  - duplicate button labels;
  - `hidden` items that still show;
  - words split across lines;
  - words above the first button.

  Every flag was checked by eye on a screenshot.
- **Flow scripts:**
  - switch hero by Quick hero, Pre-made, the sheet and the *Playing as* picker;
  - reload at each pending moment;
  - Escape on all 11 Story dialogs, then reopen each;
  - win a fight through the real attack → damage → apply path;
  - start a fight on the Fight tab and see it on Story;
  - odd hero and place names.
- **Code reading** for sync, listeners and the service worker.
- **The full suite:** 1,013 checks, all green; the quick bots are clean.
- **Earlier work:** results from the bots, the UX / understanding rounds and our coached game (stopped at core loop 2).

All of this ran headless in Chromium, with no real phone and no real Firebase.

**Summary:** 84 tests. **51 pass, 23 fail, 10 can't tell.** Nothing is changed yet; each fix waits for your answer.

## Translation table (Part 3, top)

| TOR2E example | Here |
|---|---|
| Hero, roster | Hero; the Heroes list, the crest strip on the sheet, *Playing as* on Story |
| Endurance, Hope, Shadow | HP, WP; conditions; death rolls |
| Attribute TN, Parry | Skill level (base chance ×2 trained), movement, damage bonus, carrying limit |
| Journey → place → Fellowship Phase | Session → scene → End scene → End session (advancement) |
| Council, Skill Endeavour, Battle | Fight (initiative cards), rests, journeys (travel a shift, camp, forage) |
| Oracle, Lore Table, foe suggester | Oracle (Fortune chart), Surprise me (Inspiration 3D20), Dragon/Demon twist, foe maker |
| Foe, Fell ability | Monsters / NPCs, Ferocity, monster attack tables |
| Rune, Eye, ✦ | Dragon (1), Demon (20) |
| Wounded, Dying, Miserable | The six conditions, 0 HP (dying), dead |
| Chronicle / journal | The Story feed (and the roll log) |
| Loremaster, table play | GM screen, synced campaign, a phone each |
| Strider / Moria Mode | Solo mode, Book of Magic, GM automation |

## What failed, ranked

Ranked as in Part 1 step 7: lost work first, then play stops, then rules, then confusing, then polish.

| # | Test | Screen | What a player sees | Severity | Where | Smallest fix |
|---|---|---|---|---|---|---|
| 1 | B1 | Heroes → Quick hero / Pre-made, then Story (Solo, no hero picked yet) | The new hero lands **inside the last hero's story** with no question: Heroes offers *Continue adventure — The Old Mill* to a hero who was never there, and their rolls are written into it. | Lost / mixed progress | `adventure.js` `scope()` falls back to one shared story when no hero is linked | A new hero starts with no story (or gets the *Who is in this story?* question) |
| 2 | B2 | New hero wizard | Reloading mid-way loses the hero being built, and the attributes can be rolled again. | Lost work | `wizard.js` keeps state in memory only | Keep the wizard's state until the hero is saved |
| 3 | B2 · B4 | New scene → oracle check result | Reload before **Keep going**: the oracle's *No* and its Inspiration words are never written; the scene carries on with the expectation as its **Now:** line, as if the answer were yes. | Lost result | `adventure.js` `sceneCheck` writes only after Keep going | Write the check line when it is rolled |
| 4 | H3 | Synced campaign, two phones | Quests, people, places, clock and scenes are saved as one whole object, so two phones changing them at once keep only the last change. | Lost work (can't be seen in one-device tests) | `adventure.js` `write`: `meta.set(...)` | Write only the changed part, or use a transaction |
| 5 | G1 · D5 · A3 | Fight tab, Solo on one device, New level | The docked **Your turn** card covers the tracker (at 320×568 the whole screen, at 390 the turn order and focus card). It is a third copy of the turn actions (Attack · Cast · Move · Dash · Help/Rally · Something else) beside the fight card's Attack · Cast · Move · Other, so the Fight tab shows **Next turn** twice. | Play hard to follow | `table.js` `renderTurn` (hidden on Story, not on Fight) | Hide the dock on the Fight tab too; one set of turn actions (`Combat.turnActions`) |
| 6 | D7 · E4 | Hero sheet → Abilities | Heroic abilities with a WP cost (e.g. Berserker, Massive Blow, Defensive) have no **Use** button: nothing spends the WP or reminds you at the moment. Only Veteran and Lightning Fast are wired into the fight. | Rule not applied | `sheet.js` ability rows are text only | A **Use (n WP)** button that spends the WP and writes a story line |
| 7 | E6 | Rest picker | **Round rest** is offered at full WP (and stretch at full HP/WP). Taking it writes *+0 WP (rolled 1, already at full)* and uses up that shift's round rest. | Wasted allowance | `action.js` / `adventure.js` rest pickers | Say *"WP already full — this would use your round rest for nothing"* before it is spent |
| 8 | B6 | End-of-session advancement | A skill reaching 18 owes a free heroic ability, but this is shown only in that dialog. Close it and nothing reminds you; the way back is the Edit layer's **Gain ability**. | Owed thing lost | `sheet.js` `rollAdvancement` | Keep an *"owed: 1 heroic ability"* note on the sheet until it is taken |
| 9 | G7 | Story → *Playing as* another hero → *Who is in this story?* | ✕, Escape or tapping outside counts as **Own story** and opens a new empty story for that hero. It should cancel. | Confusing | `adventure.js` `setHero` (`confirmModal` resolves false on close) | Dismiss = stay as you were |
| 10 | G5 | New scene | *Also make it a quest* and *Ask the oracle: does it go as I expect?* show (ticked) while their boxes are empty: `.adv-check { display: flex }` beats `hidden`. | Confusing | `styles.css` `.adv-check`; `adventure.js` | `.adv-check[hidden] { display: none }` |
| 11 | G5 | Book → search | Glossary rows that don't match the search still show: `.rl-gloss > .rl-row { display: grid }` beats `hidden`. | Confusing | `styles.css` | `[hidden]` rule for `.rl-row` |
| 12 | G3 · C2 | Several dialogs | More than one bright button: **Journey** (Travel one shift, Roll Bushcraft, Forage, Hunt); the **oracle answer** (Ask stays bright and Continue is below the screen edge); **Surprise me** (Roll Phrase + Continue); the **wizard** (Roll attributes + Next); the **fight card** (Attack + End turn). | Confusing | various | One bright button per moment; after an answer, Continue becomes the bright one and scrolls into view |
| 13 | F1 | Tabs and titles | One thing has two names: *Story* tab / *Adventure* title and switch; *Fight* tab / *Combat tracker*; *Book* tab / *Rules*; *Surprise me* / *Inspiration* / *Roll Phrase (3D20)*. | Confusing | `router.js`, titles | One name each (your choice) |
| 14 | F2 | New scene; Fight tab; Story with a scene | Two 💡 buttons with no words (which box does each fill?); **Next turn** ×2 on the Fight tab; **End scene** ×2 (scene card and prompt bar). | Confusing | `adventure.js`, `table.js` | Name the 💡 buttons (*Idea for the place* / *Idea for what's going on*); remove the duplicates |
| 15 | F8 | Dialogs | More than 25 words before the first button: scene check 43, roll result 36, Surprise me 38, End scene 37, problem report 34, Quests 29. | Confusing | various | Shorter lead lines; fold the rest under *Why?* |
| 16 | B5 · G9 · D4 | From our coached game (still open) | (a) The level question let a newcomer end up on Veteran. (b) The prompt bar's chips (Try something · Ask · Surprise me · Twist…) don't say what each is for. (c) The tour's practice roll starts a session and story before any scene. (d) An old shared story showed when Solo mode was off. | Confusing | `onboard.js`, `adventure.js` | Recommend New for newcomers; a second line on chips at New level; the tour's roll outside the story |
| 17 | G4 | 320 px phone | Skill names break mid-word in the roll picker, Skills tab and Mission +5: *Elementalis / m*, *Awarenes / s*. | Polish | `styles.css` tiles | Smaller text or hyphenation in narrow tiles |
| 18 | K8 | Docs | No list of things to try on a real phone before a release (status bar, autofill, copy / save a file, keyboard timing). | Process | — | Add the list to `docs/` |
| 19 | K3 | Tests | Fixes have not routinely been proved by undoing them and watching the test fail. | Process | — | Do it for each new fix from now on |
| 20 | G12 | Long play (found by the old-saves check after the run) | Sessions slow down the longer you play: 17 s → 34 s per bot session in one run, not repeated on the next run (it also climbed on 2026-12-13: 16.6 s → 45.7 s over 20 sessions). | Polish → play stops later | not yet found | Profile a long story (2000 lines): what is redrawn per line |

**Spot problems not given their own row** (each counts under a test above):
- C2: on the oracle answer, Continue is below the screen edge (row 12).
- D5: End scene appears twice (row 14).
- A3: the turn actions exist in a third copy (row 5).

## Can't tell from here

| Test | What would settle it |
|---|---|
| H1 every write allowed by the real server rules | The stand-in Firebase enforces `database.rules.json` as written; whether the latest rules are **deployed** can only be seen on the real server (redeploy after pulling). |
| H2 a GM hand-out applies exactly once | Two real phones: hand out damage, reload and reconnect the player's phone. |
| B7 deleting really deletes everywhere | A synced campaign on two real devices: delete a hero, sign in on the other. |
| G2 / G10 status bar, autofill, pinch, swipe, hold-to-repeat | A real phone (no zoom is turned off on purpose; the 16 px rule keeps iPhone from zooming). |
| E8 tables against the printed page | The fear D8, journey mishaps D12, hunting D6, Inspiration D20, oracle chart and Demon tables came through NotebookLM, not from page images. See Rules questions. |
| G6 / G8 a dialog over a dialog; core actions keep their place | Not exercised beyond the bots; one pass opening every dialog from inside each other dialog. |
| E9 a rules source asked one question at a time | Past NotebookLM audits are not on record per question. |
| J2 a first fight every starting hero survives | A simulation of each pre-made / Quick hero against the practice goblin scout. |
| F10 newcomers reading the new screens | The scene routine, *So what happens?* after a roll, the oracle and Surprise me follow-ups came after the last readers (v110). Two fresh readers on those screens would settle it. |

## What passed

- **A · A session can be played**
  - A1: bots play whole campaigns, and so did our game.
  - A2: a fight started on Story shows on the Fight tab, and the other way round.
  - A5: ways out exist (dying → Death roll, dead → make a new hero, no WP → Power from the Body, over-encumbered → Roll STR).
  - A6: scenes and fights start again cleanly.
  - A7: killing the last foe ends the fight with a summary card.
  - A4: a process point, not checkable afterwards.
- **B · What the app remembers**
  - B3: no state is written back after a reset; the bots run many sessions in a row.
  - B8: a fresh install makes no blank heroes.
- **C · Order and timing**
  - C1: the roll dialog, the story line and the log agree.
  - C2: the newest story line is in view above the prompt bar after six rolls.
  - C3: the last result of a fight or session is still shown.
  - C4: whose turn it is is always named.
  - C5 / C6: once-per-shift and once-per-round flags reset (rules bots).
  - C7: no delayed prompt fires for another hero.
  - C8: Escape closes all 11 Story dialogs without writing anything, and each opens again.
  - C9: the ghost-tap guard.
- **D · Guiding a newcomer**
  - D1 / D2: the Story feed does the steps, and the levels change what is shown.
  - D3: *So what happens?* follows the newest roll.
  - D6: the app never marks a quest done for you.
  - D8: sparks beside each box.
  - D9: warnings carry their way out.
- **E · Rules**
  - E2: conditions and armor banes are applied, not only shown.
  - E3: every roll goes through one `Roller`.
  - E5: spot checks.
  - E7: the §7C audits against the notebook.
  - E10: the rules referee caught 8 of 9 planted bugs (the miss was an untried AGL 10–12 band).
  - E1: not checked exhaustively; spot checks only.
- **F · Words**
  - F3: results say what they mean.
  - F4: names with quotes, apostrophes and `<b>` come out right.
  - F5: no flavour lines invent scenery.
  - F6: no `[object` / `undefined` / `NaN` / `null` / entities on 232 views.
  - F7: the walkthrough reached every item.
  - F9: no dialog repeats its screen.
- **G · Layout and the device**
  - G2: every text box is ≥ 16 px.
  - G11: the service worker is network-first for every file.
  - G12: a 3.5 s first load with compression.
  - (G1 fails on the turn card, row 5, though no view scrolls sideways; the spell deck's swipe is by design.)
- **H · Several players**
  - H4: dice choices and views stay on each phone.
  - H5: no two modules listen on the same path, so `off()` removes only their own.
  - H6: each fight has an id.
- **J · Content**
  - J1: the generators are the official random tables by design.
  - J3: every kin, profession, spell, monster and NPC is reachable.
  - J4: the rules table lists its 8 unchecked rules with reasons.
  - J5: rests say what was actually healed.
- **K · How to test**
  - K1: a person has played.
  - K2: the specs press controls.
  - K4: no test waits on a dialog.
  - K5: measurements settle first.
  - K6 / K7: process points.

## Rules questions for the owner

> **Q1.** *What the app does:* uses tables read through NotebookLM: fear (D8), journey mishaps (D12), hunting (D6), the Inspiration table (D20 × 3), the Fortune chart, Demon fumbles (D6), leaving the site (D6).
> *What the guide warns:* AI readings of tables can come back "too neat".
> *Question:* can you send a photo of each printed table (or the page numbers), so I can check every row against the page?

## Fixes made

| Finding | Fix | Test (fails with the fix undone?) |
|---|---|---|
| 1 · B1 | A new hero starts with their own empty story (Solo); a hero already in the older shared story keeps it; a story that names no hero yet stays with whoever plays it. v123. | `guidefix` 6 checks — 2 failed with the fix undone ✓ |
| 2 · B2 | A hero being built is kept: same step and rolls after a reload; Build asks *Carry on / Start again*; closing that question changes nothing. The attribute step's own *Re-roll all* button is unchanged (it was there before). v124. | `guidefix` +8 — 5 failed with the fix undone ✓ |
| 3 · B2/B4 | The scene check's answer and words are written into the story the moment they are rolled; when it doesn't go as expected, the scene card asks where the hero is now instead of showing the expectation. v125. | `guidefix` +5 — 4 failed with the fix undone ✓ |
| 4 · H3 | The shared story's details (scenes, quests, people, places, party, clock, fight) are saved part by part; a phone sends only what it changed, so two phones changing the story at once both keep their change. Older campaigns are read the same. v126. | `guidefix` 6 checks (two phones offline at once, an older campaign) — 2 failed with the fix undone |
| 5 · G1 | The docked *Your turn* card hides on the Fight tab too (it covered the tracker; the hero's card there has the same actions and End turn). It still shows on other tabs. v127. | `table` spec: no dock on Fight, dock on Heroes — 1 failed with the fix undone |
| 6 · D7 | Abilities with a WP cost get *Use · n WP* on the sheet and in the fight's Other menu: spends the WP (greyed when short) and writes it into the story; the effect stays the player's. Veteran / Lightning Fast / Sole Survivor keep their own buttons. v127. | `guidefix` 8 checks — 2 failed with the fix undone (no button) |
| 7 · E6 | The rest picker says *WP already full* under Round (or *nothing to heal* under Stretch at full HP and WP with no condition), and tapping it asks *This uses your … rest for this shift for nothing. Rest anyway?* — *Don't rest* keeps it. One picker for the sheet, the Story bar and the GM's Rest phase (`Action.restPicker`). v128. | `guidefix` 6 checks — 2 failed with the fix undone |
| 8 · B6 | A skill reaching 18 (end of session, teacher or library) keeps *★ Owed: 1 free heroic ability (Swords reached 18) — Choose now* on the hero card until an ability is chosen; it survives a reload. v129. | `guidefix` 4 checks — 2 failed with the fix undone |
| 9 · G7 | Closing *Who is in this story?* (✕, Escape, outside) changes nothing: same hero, same story, no new story for the other hero. v130. | `guidefix` 5 checks — 3 failed with the fix undone |
| 10 · G5 | New scene's *Also make it a quest* and *Ask the oracle* boxes show only once their text box has text (`.adv-check[hidden]`). v131. | `guidefix` 3 checks — 2 failed with the fix undone |
| 11 · G5 | Book search hides glossary words that don't match (`.rl-gloss > .rl-row[hidden]`). v132. | `guidefix` 1 check — failed with the fix undone |
| 12 · G3 | One bright button per moment: Journey (Travel one shift), the oracle and Surprise me answers (Continue, scrolled into view), the fight picker (the open way in), the wizard (Roll, then Next), the fight (the hero's action; End turn / Next turn quiet). v133. | `guidefix` 7 checks — 6 failed with the fix undone |
| 13 · F1 | One name per thing: the Story, Fight and Book screens and switches use their tab's name; Surprise me's button says *Surprise me* (the rulebook's *Inspiration table* stays in the small print). v134. | `guidefix` 4 checks — all failed with the fix undone |
| 14 · F2 | No twin buttons: New scene's two 💡 buttons read *💡 Idea*; End scene is only on the scene card (its copy behind More is gone); on the Fight tab the seal offers *Add* while the round bar has Next turn. v135. | `guidefix` 3 checks — all failed with the fix undone |
| 15 · F8 | One lead line, the rest under a closed *Why?* (`leadWhy`): Quests, Surprise me, the scene check's oracle detail and the problem report; End scene's closing line moved below its button; the roll's *So what happens?* note shortened to *(optional)*. Words above the first button: Quests 32 → 13, Surprise me 38 → 15, scene check 47 → 18, problem report 34 → 17, End scene 39 → 22. The roll result stays at 29, mostly numbers (the 1–20 strip, the roll, the target). v136. | `guidefix` 5 checks — all failed with the fix undone |
| Owner report · A5 / B7 | *The story can't even be deleted* (owner, 2026-12-30). Deleting worked, but its only button sat under Story → More, which is folded away and gone during a fight (the fight card replaces the bar). Now also in the Story ⓘ dialog (works mid-fight) and in Settings → Data management; the question names whose story it deletes; an empty story says so. v137. | `guidefix` 7 checks — failed with the fix undone ✓ |
| 16 · B5 · G9 · D4 | Owner chose all four recommendations. (a) After two ended sessions on a device, Story asks once whether the level fits (New / Some / Veteran, one line each, the current one marked). (b) At the New level each Story chip has a few plain words under it (*Try something — roll one of your skills*); the bar's hint line shortened so nothing is said twice. (c) The tour's practice roll isn't written into the story; its result says *Practice roll — not written into your story*. (d) With Solo off, an older solo story in the shared slot (it has oracle / Surprise me / twist lines, or is marked solo) stays for its hero, and the group gets its own story; every new story records how it is played. v138. | `guidefix` 13 checks — 9 failed with the fix undone (the rest pass either way by design: no question after one session, Veteran sees no hints, asked once) |
| 17 · G4 | On phones ≤ 380 px wide, skill names in the skill picker, the Skills tab and Mission +5 (and fight action labels) are a step smaller with tighter padding, so whole words fit (never below 13 px). **Twin of 11** found by the 320 px sweep: Book search also showed D6 table rows that didn't match (Journey mishaps) — any `.rl-row[hidden]` is now hidden. v139. | `guidefix` 5 checks — 4 failed with the fix undone (the 13 px floor passes either way) |
| 18 · K8 | `docs/REAL-PHONE-CHECKLIST.md`: 15 things to try on an iPhone and an Android phone before a release (status bar, zoom, autofill, keyboard taps, big text, save / copy a file, export, offline, update prompt, rotate, coming back, portrait). | Docs only |
| 20 · G12 → A7 | Not a slowdown. Timing every bot step over 20 sessions: from session 3 each fight ran to the bots' 40-turn limit with only the foe acting — the hero had died from blows taken while dying (each counts as a failed death roll), the fight never ended with every hero dead, later fights started with only the dead hero, and the bots (who only noticed a death from their own death roll) never made a replacement. A 2000-line story costs ~10 ms more per line; nothing builds up (listeners, timers, memory). Fix (owner chose *End the fight, block empty fights*): when every hero in a fight is dead the fight ends and the story writes *The heroes have fallen*; Fight on one device won't start with no living hero and says why; bots read the story bar's *has died* after a fight. v140. | `guidefix` 6 checks — 4 failed with the fix undone |
| 21 · coached game | Owner: *I don't understand why I don't have a quest* / *why isn't the quest given before I start the scene* / *what's the official rules*. The solo rules build play around a mission (the booklet's own adventure supplies one, which the app leaves out), so the goal comes before play; the app asked for a place first. Fix (owner chose *Story asks first*): with no open quest and no scene, the Story screen asks *What is X's mission?* (💡 Idea from the Inspiration table, **Set the mission** → a quest, **Skip for now** per story); Start scene is quiet until then. v141. | `guidefix` 7 checks — fail with the fix undone |
| 22 · coached game | Owner: *How to know what to type? Repetition of the info above?* (the expect box asked *Where is X…* again) and *Can you fix everything*. Fixed: the box reads **What happens next?** with a pattern line (*Doing ___, and I expect ___.*); **Also make it a quest** starts unticked when a quest is already open (it would add a second quest); the empty card says *Your adventure starts here* until the first scene (it said *Between scenes* after the mission line); the mission question uses the name before a nickname in quotes (*Joruna's*, not *Joruna "Skinflint"'s*). v142. | `guidefix` 4 checks — all fail with the fix undone |
| 23 · coached game | Owner: *For all of such text boxes… can add the hint feature* (chose *Now, then carry on*). **💡 Idea** beside every free-text box in play — after a roll (*So what happens?*), after an oracle or Surprise me answer, *Where are you now?*, End scene's line and Note — puts three words from the official Inspiration table (action · description · thing) in the box to rewrite; not for a synced GM. `Adventure.spark`, `promptModal({ wrap })`. v143. | `guidefix` 7 checks — fail with the fix undone |
| 24 · coached game | Owner: *Very strange to have to click up there* (saying where the hero is now meant scrolling up to the scene card) — *Fix it now*. A **Now** chip in the prompt bar, during a scene, opens *Where are you now?* (`act-now`). v144. | `guidefix` 4 checks — 2 fail with the fix undone |

