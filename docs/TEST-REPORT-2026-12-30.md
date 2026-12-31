# Test report — pilot quick test (2026-12-30)

**Run by** the `dragonbane-tester` agent (`.claude/agent-dragonbane-tester/AGENT.md`), level **quick**.
**Build:** `dragonbane-v144`, base commit `5ab041a` (branch `claude/code-study-c922a7`). Headless Chromium, no real phone, no real Firebase.
**Rules source:** the NotebookLM notebook was **not reachable** in this session (no notebook tool). Rules findings cite `data*.js` or the app's own spec (`CLAUDE.md`), which rank below the rulebook.

**Summary:** 14 findings — **1 Critical, 4 Major, 6 Minor, 3 Ideas.** The biggest problem: **a hero at 0 HP — dying (seen in play) or dead (simulated) — is healed to full by a shift rest**, and after death *Try something* stays the main button. Nothing was changed; each fix waits for your choice.

## What ran (Verified)
| Pass | Command / method | Result |
|---|---|---|
| 1 Bugs | `npm test` (all specs + quick bots) | **1136 passed, 1 failed** — bots `p3-gm-tabs` (seed 72271) |
| 1 Bugs | replay `npx play-bots run --modes p3-gm-tabs --seed 72271` | **failed again**, different symptom (see F4) |
| 2 Rules | `npm run bots:rules` | **0 fail, 1 warn**; 12 of 28 rules checked, 7 "not exercised" (incl. death rolls), 8 gaps |
| 3 Balance | — | **not run** (quick level) |
| 4 Solo | `solo-rpg-playtester`, one full session | session completed; its findings checked against its transcript (F1a, F3, F5, F9, F13 supported; F6, F8, F12 not found by me) |
| 4 Solo | my own scripts (probe 1–3, logs `p-probe1/2/3.log`) | F1b, F2, F7, F10 seen |
| 5 Ease of use | `npm run bots:ux` (4 personas × 7 tasks) | ease 99/100, **2 fail**, 91 warn; replays in `p-ux-replay.log` |
| 5 Ease of use | `npm run bots:ui` (72 pictures) | **72/72 as approved**, 0 fail, 1 warn (15 text sizes) |
| 5 Ease of use | lessons check (`docs/LESSONS-FOR-OTHER-APPS.md` Part 1, 33 patterns) | 20 passed · 8 failed · 5 not checked (table below) |

## Not verified
- Balance (pass 3), `bots:explore`, `bots:health`, chaos / two-phone runs other than the quick set, `bots:understand`, `ux-stranger` personas — **full test only**.
- The rulebook itself (notebook unreachable).
- The root cause of F4 (seen twice; not traced).
- F3, F5, F6, F8, F9, F12 come from the AI player only (its transcript `.playtest/transcript.log` and screenshots `.playtest/shots/`, gitignored); I did not reproduce them; F6, F8 and F12 I could not find in its transcript.
- Logs cited as `p-*.log` are in the session scratchpad (not committed).

## Findings (most severe first)

**[F1] [Critical] A hero at 0 HP — dying or dead — is healed to full by a shift rest**
Pass: 2 Rules / 4 Solo | Build: v144
- (a) **observed** (AI player): Obdurian at **HP 0/13** (line 4760), death rolls still running, pressed Shift rest (line 4784) → story line *"sleeps through a shift. full HP & WP, all conditions cleared"* and **HP 13/13** (line 4818). Odd too: line 4891 shows **HP 0/13** again after the full heal — not explained.
- (b) **simulated** (probe 3, `p-probe3.log`): a hero set to 0 HP and three failed death rolls *in code* ("has died" is written), then Rest → Shift → `hp: 15`, death rolls reset to 0/0.
Steps (b): pre-made Orla → Story → skip the mission → start a scene → HP 0 → death rolls 0/3 → Sheet rest Shift.
Expected: a dead hero stays dead; whether a *dying* hero may rest needs the rulebook (**rules question — not checked**; source used: `CLAUDE.md` Phase 4, "3 failures → death", app spec only).
Actual: both healed. `src/sheet.js` `rest(kind)` (line 98) has no 0-HP or dead check.
Suggested fix: rests refuse a dead hero; check the rulebook on resting while dying.

**[F2] [Major] After death, the main button is still *Try something***
Pass: 5 | Confidence: **simulated** (probe 3, `p-probe3.log`)
Steps: as F1 (b), open Story. Expected: the one filled button points to a new hero. Actual: the bar says "has died. Make a new hero on the Hero tab…" but the filled chip is *Try something*.
Suggested fix: when the active hero is dead, *New hero* is the filled button; Try / Rest greyed.

**[F3] [Major] In a fight, falling to 0 HP and most death rolls are not written into the story**
Pass: 4 | Confidence: **observed** (AI player, transcript)
Steps: fight Living Dead; take 8 then 7 damage; at 0 HP press *Death roll*.
Expected: a line for falling to 0 HP and one per death roll (the direct-HP route writes "falls — dying!", probe 3).
Actual: the story has "wounded — 8 damage · HP 5/13" (line 1905) then nothing for the 7-damage blow; *Death roll* was pressed 6 times (lines 3522–3775) but only 3 different death-roll lines appear (12 success, 4 success, 17 failure); the 4-success line shows once (line 3644) and then drops out of later story lists.
Evidence: `.playtest/transcript.log` as cited. Not reproduced by me.

**[F4] [Major] Three-phone game: a player's hero doesn't reach the GM's party**
Pass: 1 | Confidence: **observed** (2 runs, seed 72271)
Steps: `npx play-bots run --modes p3-gm-tabs --seed 72271`.
Expected: each player's hero appears in the GM's party and their *Playing as*. Actual — run 1: "the GM's party does not show Archmaster Aodhan · not in the 'Playing as' list" (`p-test.log` line 39). Replay: "Chose Erwilnor but the feed shows no hero", then the bot crashed reading the clock (`p-replay.log`). Cause not found; the AI player was running at the same time (timing?).
Suggested fix: replay alone; if it repeats, trace hero sharing (`Store.toggleParty` → party listener).

**[F5] [Major] A dying hero can make several death rolls in one turn**
Pass: 2 | Confidence: **observed** (AI player, transcript)
Steps: at 0 HP on your turn, press *Death roll*, then again. Expected: one death roll per turn (`CLAUDE.md` §2.4 "their turn is a death roll" — app spec only, rulebook not checked). Actual: two death-roll lines in a row, one success one failure, same turn (lines 4823–4825); the round-3 fight card still shows the hero acting.

**[F6] [Minor] Foe effects in an attack's text aren't applied**
Confidence: **predicted** (the AI player's claim; no transcript line found; not reproduced). Steps: Living Dead bites. Expected: Scared + disease, or a line saying the player applies them. Actual (as reported): neither set. Source: the attack text the screen shows; `data-npcs.js` / `data-monsters.js` line not looked up.

**[F7] [Minor] Generated story lines: lowercase name after a dash, `"Nickname"'s`, "gained exhausted"**
Confidence: **observed** (probe 2, `p-probe2.log`; AI player too)
`Orla "Quickhand" pushes on, gained exhausted — orla "Quickhand"'s Acrobatics holds true.`
Expected: capital after the dash, `Orla's`, "gained Exhausted" in a sentence. Lesson "Capitals in generated sentences" — still open; "Names with nicknames" was fixed for the mission only.

**[F8] [Minor] The round turns over while a push choice is still open**
Confidence: **predicted** (the AI player's claim; no transcript line found). Steps: miss an attack on the last turn of a round. Expected: the round waits for the push choice. Actual (as reported): after a missed attack, "Round 2! New turn order drawn" appeared with the push chips still on screen.

**[F9] [Minor] Dodge result "Evade 12 vs 5: it fails" reads as if 12 were the skill**
Confidence: **observed** (AI player transcript line 2799: "Evade · 12 vs 5 · failure"; 12 is the roll, 5 the skill). Expected: "rolled 12, needed 5 or lower". Lesson "Say what a number is" — still open (same as *INT · ≤ 5*).

**[F10] [Minor] A failed roll: Continue sits above the push choices; 52 words above the first button**
Confidence: **observed** (probe 2, `p-probe2.log` `wordsAboveFirstButton: 52`, `probe/fail.png`). Lessons "Order of buttons = order of use" and "One line above the first button" (≤ 25) — both fail here.

**[F11] [Minor] At 200% text the compact hero strip cuts HP/WP ("13/1") and a tap low on the Skills tab lands on the Fight tab**
Confidence: **observed** (ux bot; replayed 2×, `p-ux-replay.log`; picture `bots/reports/ux/shots/large-text-sheet-roll-06.png`). Steps: 200% text → Quick hero → Skills → tap Axes. A person would probably scroll first; the cut-off numbers are real.

**[F12] [Idea] The tour's practice roll still adds an advancement mark**
Confidence: **predicted** (the AI player's claim; no transcript line found). It says "Practice roll — not written into your story" but its mark was rolled later. Lesson "Practice mustn't count".

**[F13] [Idea] The foe picker gives no hint of danger** — 100+ foes incl. the Ancient Dragon; a 13-HP hero chose Living Dead and fell to 0 HP in two rounds. Confidence: observed (AI player transcript: the foe list).

**[F14] [Idea] After death, no hook to go on** — the screen says "Between scenes. Tap Start scene" (ties into F2).

Not app findings: the ux bot's `rest` fail (it tried the greyed-out Round — the app was right); the AI player's driver trouble on the first-run screen.

Still open from the last coached game (re-seen today, probe 1): typed words in New scene lost on reload; *Make this a quest* offered while a mission is set; the round button says **Scene** while the mission box waits.

## Top 5 fixes (player impact against effort)
1. **F1 + F2 + F14** — a dead hero can't rest, roll or advance; *New hero* is the next step. High impact, small effort.
2. **F3 + F5** — death in a fight reaches the story; one death roll per turn. High impact, medium.
3. **F4** — replay alone; fix hero sharing if it repeats. High (group play), unknown effort.
4. **F7** — generated sentences (capitals, nicknames, condition names). Medium, small.
5. **F10 + F9** — failed-roll order and wording; say what each number is. Medium, small.

Also worth a rules check: the bots' rules run lists death rolls, rests once per shift and shift rests as **not exercised** — add cases (this is where F1 hid).

## Lessons check (Part 1 of the lessons file)
| Lesson | Result | Evidence |
|---|---|---|
| Ask for the goal first | passed | mission box before Start scene (probe 1) |
| Say what a word means | passed | glossary lines at New (ux bots: explained-words checks) |
| Empty screen says how to begin | passed | *Your adventure starts here* (guidefix 23) |
| Help with a blank box | passed | 💡 Idea on every box (guidefix 22) |
| One bright button per moment | passed | probe 1: one filled button on mission and scene screens |
| Every result ends with a way on | **failed** | dead hero: no way on (F2) |
| Keep the action where the hand is | passed | Now chip (guidefix 24) |
| One line above the first button | **failed** | failed roll: 52 words (F10) |
| Order of buttons = order of use | **failed** (still open) | F10 |
| Save half-done work | passed | wizard draft (guidefix) |
| Write a result the moment it happens | **failed** | fight death not written (F3) |
| Closing a question changes nothing | passed | Escape on Note writes nothing (probe 1) |
| Don't spend a limited resource for nothing | passed | *Rest anyway?* (ux rest screenshot: "nothing to heal") |
| Owed things stay visible | passed | guidefix 8 |
| Two devices at once | not checked | quick level |
| Typed words in an open dialog | **failed** (still open) | probe 1: place box empty after reload |
| One name per thing | passed | guidefix 13 |
| No twin buttons | passed | guidefix 14 |
| Deleting must be findable | passed | guidefix (Start a new story) |
| A docked card mustn't cover its screen | passed | guidefix 5 |
| Every input gets the theme | passed | probe 1: 0 inputs under 16 px in Note |
| Zoom | passed | viewport + test (v115) |
| Whole words at 320 px | passed | ui bots 320 px screens, 0 fail |
| Hidden must mean hidden | passed | guidefix 10–11 |
| Decorations over text | not checked | needs the keyboard open (real phone) |
| Real phone before release | not checked | no phone |
| Names with nicknames | **failed** | story lines `"Quickhand"'s` (F7) |
| Capitals in generated sentences | **failed** (still open) | F7 |
| Say what a number is | **failed** (still open) | F9 |
| Ask the level, check it later | passed | guidefix 16 |
| Random help automatic where rules say | passed | oracle extreme answers roll words (adventure spec) |
| Practice mustn't count | not checked | F12 (AI player only, not reproduced) |
| Stay true to the source rules | not checked | notebook unreachable |

## Start / sustain / end (from the AI solo session)
Playable within 5 minutes — yes (~3 min). Clear first goal — yes (the mission). Each scene leads on — yes. A prompt when stuck — yes (Idea, Surprise me). Clear end with wrap-up and hook — wrap-up and recap yes, **no hook**; after death it doesn't point to a new hero.

## Script for real playtesters (10 minutes)
1. Open the app fresh; make a Quick hero; set a mission. *Where did you hesitate?*
2. Start a scene, try a skill, fail it, push it. *Which button did you think came next?*
3. Pick a fight you think you can win. *How did you choose?*
4. Lose on purpose (let the hero die). *What did the app tell you to do next?*
5. Reload in the middle of writing a scene. *What was lost?*
Questions after: what was the hardest moment? what word didn't you know? would you play again tomorrow?

Verified: the commands and probes in the first table, with their quoted results.
Not verified: listed above.

## Fixes made (v145, 2026-12-31 — owner: "Go with your recommendation. Fix everything.")

Each fix has a check in `tests/specs/guidefix.js` (blocks 25–26) that fails on the v144 code and passes on v145. Full suite 1162 passed / 0 failed.

| Finding | Fix | Check |
|---|---|---|
| F1 | A hero at 0 HP can't rest: dying → "make death rolls, or an ally's Healing roll can save them"; dead → "make a new hero". Every rest path (sheet, Story bar, GM phase) goes through `Sheet.rest` / the shared picker. Basis: the app's own death sequence; rulebook page not re-checked (notebook unreachable). | 25: dying / dead shift rest heals nothing; picker says why |
| F2 + F14 | Dead hero: *New hero* is the filled chip and the round button; Try something / Rest / Start scene / Now / Mission +5 gone; skill rolls refused. | 25: chip, seal, roll refused |
| F3 | A blow taken while dying writes "X is struck while down — a failed death roll". The fall to 0 HP through the damage applier was already written (probe `probe/f3.js`); the missing 7-damage line in the AI transcript was not reproduced. | 26 |
| F5 | In a fight a death roll uses the hero's card (`deathRolled`) and passes the turn; a second waits for the next round. | 26 |
| F6 | A foe attack naming a condition offers a button per hero to give it; the rest of its text is said to be the players' to apply. Disease is not applied automatically. | 26 |
| F7 | Possessive without the nickname (`Orla's`); push line "X pushes the roll (gained Exhausted). …" keeps the capital. | 26 |
| F8 | A missed attack with a push on offer keeps the turn until the push or the dialog closing. | 26 |
| F9 | Story roll lines: "rolled 12, needed 5 or less". | 26 |
| F10 | Push choices (and the solo failure costs) before *Continue without pushing*. Words above the first button not re-measured. | 26 |
| F11 | HP/WP "13/1" not reproduced at 200% (390 and 360 px, two heroes); at 360 px the sheet header pushed ⓘ off screen — it now wraps. A low tap landing on the tab bar is not changed (a person scrolls first). | screenshot `probe/f11b.png` |
| F12 | The tour's practice roll adds no advancement mark. | 26 |
| F13 | Foe picker: a danger hint after choosing (a rough guide, not a rule). | 26 |
| F4 | **Not fixed.** The seed fails on the v144 code too, with a different symptom each run (stall: no *Playing as*; "roll not written", the feed read while redrawing). Cause not found. | replays `f4-replay.log`, `f4-base.log` |

Also fixed from the coached game: New scene keeps typed words through a reload; *What happens next?* how-to is a quiet line in its label; *INT · ≤ 5* → *Roll 5 or less · INT*; no *Make this a quest* while a quest is open; the round button says *Mission* while the mission box waits; dialog corner swirls behind the content.
