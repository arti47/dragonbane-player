# Play bots

Bots that play the app through its real screens and report where play breaks, where a rule was
applied wrong, and where two views of the same thing disagree. They cover solo play and a table
of 2–4 players, with a GM bot or without one (the oracle takes the GM's place). The table either
shares one device and passes it round, or each seat has its own phone (a browser tab) and the
phones sync through a stand-in Firebase (the `-tabs` modes).

```
npm run bots                          full campaigns (3 sessions), every mode, fresh seeds
npm run bots -- --quick               one short session per mode, fixed seeds (part of npm test)
npm run bots -- --modes solo,p3-gm    only these modes
npm run bots -- --seed 1234           replay one mode exactly (the report prints each mode's seed)
npm run bots -- --base 757277571      replay a whole run (the terminal prints the base)
npm run bots -- --sessions 5          a longer campaign
npm run bots -- --parallel 2          modes played at once
npm run bots -- --tabs                only the phone-each modes
npm run bots -- --latency 200,600     slower network for the phone-each modes (ms, min,max)
npm run bots -- --no-offline          don't drop a phone off the network mid-scene
```

The report is written to `bots/reports/latest/index.html`. For each mode it lists the seats and
their play styles, any findings with a screenshot, the story the bots wrote, and every action they
took. The same data is in `results.json`. The command exits with code 1 if any mode fails.

**Modes (Dragonbane):** `solo` · `p2-gm` `p3-gm` `p4-gm` (players + a GM bot) · `p2-co` `p3-co`
`p4-co` (players only, oracle as GM) · the same six with `-tabs` (`p3-gm-tabs` …): a phone each.
The quick set (`npm test`) plays the seven one-device modes and `p3-gm-tabs`.

**What fails a run:**

| Type | Meaning |
|---|---|
| `error` | a JS error on the page |
| `stall` | the game needed something and the screen didn't offer it (missing or greyed-out control, a fight or wizard that stopped moving) |
| `rules` | the referee worked a result out from the rules and the app showed something else |
| `invariant` | something that must always hold didn't (HP above max, a roll that never reached the story, the page scrolling sideways) |
| `consistency` | two screens disagree about the same thing (on one phone, or between phones) |
| `sync` | the shared database refused a read or write under the app's own security rules, a phone never got something sent to it, or one action set off a storm of writes |

A `note` is worth a look but doesn't fail the run.

## A phone each (`-tabs` modes)

Each seat gets its own browser tab with its own storage, like separate phones. The GM (or, GM-less,
player 1 as host) creates a party campaign; the others join with its code, make their heroes on
their own phones and share them with the party. Players act **at the same time** in the
exploration beats; fights go turn by turn, each hero played from its owner's phone, foes from the
host's. Once per session one phone loses signal for a beat and comes back.

The phones sync through **fakefire** (`core/fakefire/`), a stand-in for the Firebase Realtime
Database that the bot runner serves in place of the Firebase SDK. Nothing goes to Google, nothing
needs setting up. It behaves like the real thing where apps trip up:

- a local write shows on this phone at once, then goes out; every phone gets changes in server order, after a network delay;
- the app's own `database.rules.json` is enforced: a refused write rolls back and is reported;
- empty objects and lists are not stored (a hero's empty condition list reads back missing), dense arrays come back as arrays;
- bad values throw like the SDK (undefined, NaN, keys with `. # $ / [ ]`);
- offline: writes queue and apply locally, and go out in order on reconnect.

After every scene (and during fights) the runner waits for the network to go quiet, then compares
the phones: the story line by line, the clock, the scene, the fight, and the GM's party crests
against each player's own hero. It does not test Google's servers, the real network, or Google
sign-in: play a session on real phones before relying on it at the table.

Debugging a phone-each run: `BOTS_DEBUG=1` adds device state to sync findings,
`FAKEFIRE_LOG=file` writes every database write as a JSON line, and `FAKEFIRE_TRACE=1` records
what each phone received.

## How it is built

```
bots/
  run.js                 CLI: modes, seeds, report
  drive.js               the AI player's driver: one beat per call, controls pressed by visible label
  core/                  game-neutral: never names a button, a stat or a rule
    env.js               static server, Chromium, seeded Math.random for the page
    rng.js               the bots' own seeded randomness (kept apart from the app's dice)
    screen.js            tap / type / choose / read anything named in a screen map
    styles.js            play styles: Fighter · Caster · Cautious · Chaos (weights over generic intents)
    runner.js            seats, act() (checks after every action), findings, one page per mode
    report.js            HTML report + terminal summary
    fakefire/            stand-in Firebase for the phone-each modes: tree.js (data model), rules.js
                         (security rules), hub.js (the server: SSE + POST), client.js (the SDK stand-in)
  adapters/dragonbane/   everything about this game and this app
    index.js             modes, seats, device setup, screen map, style hints, session script, invariants
    flows.js             how to do each thing in this app (make a hero, roll, rest, fight, advance…)
    tabs.js              the phone-each session: campaign, join, simultaneous beats, fights across phones, cross-phone checks
    referee.js           the rules re-worked from what is on screen (d20, damage − armor, death rolls, advancement, clock)
```

The bots only tap, type and read: they never call app code. In the app, the things bots use carry
invisible `data-bot="…"` tags. Readings sit on the same element as `data-bot-*` attributes, e.g.
`data-bot="hero-vitals" data-bot-hp="8" data-bot-hpmax="11"`. Players never see them, and a
redesign doesn't break the bots as long as the tags stay.

## Porting to another game

1. **Make the app playable on one device.** Several heroes, a way to switch who is playing, and no
   login wall. If it syncs online, keep a local mode (the bots block network sync).
2. **Tag the app.** Put `data-bot` on every control a player uses and every number a referee needs.
   The adapter's `flows.js` is effectively the list. Name things by what they mean in the game
   (`roll-go`, `hero-vitals`), not by how they look.
3. **Write `bots/adapters/<game>/index.js`.** It exports:
   - `name`, `appRoot` (relative to `bots/`), `entry`, `viewport`, `blockRoutes`
   - `modes`, `modeLabel(mode)`, `seats(mode)` → `[{ role: "player" | "gm", seat }]`
   - `quick` / `full` → `{ sessions, scenes, beats, fightTurns, … }` (your session script reads these)
   - `initScript(mode)` → a script string that sets device storage before the app boots (settings, no tutorial)
   - `screenMap` → maps the core's names to your tags: `{ "dialog-close": "modal-close" }`
   - `styleHints` → per style, your game's leanings (preferred classes or professions, stat order)
   - `setup(ctx)`, `playSession(ctx, sessionIndex)`, `finish(ctx)`, `story(ctx)`
   - `invariants(ctx)` → `[{ type?, message, detail? }]`, checked after every action
4. **Write the referee from the rulebook, not from the app's code.** For a d20 roll-under game,
   copy `referee.roll`. For dice pools (Year Zero), count successes. For 2d6 bands (PbtA), check
   which band the total falls in. For D&D 5e, compare d20 + modifier against AC or a DC. Damage,
   resources and clocks follow the same pattern: work the expected value out from the inputs shown
   on screen, then compare it with what the app shows afterwards.
5. **Run `npm run bots -- --game <game> --modes solo`** until it's clean, then the group modes.
6. **A phone each (optional).** Export `network(mode)` → `{ devices: ["GM's phone", …], rulesFile, sdk }`
   and give each seat a `device` index in `seats(mode)`. Apps on the Firebase v8 / compat Realtime
   Database SDK work with fakefire as they are; other backends need their own stand-in in the same
   shape (a hub the static server routes to + a client script served in place of the SDK). In the
   session script, act through `ctx.on(bot)` (that bot's phone) and call `ctx.settle()` before
   comparing phones.

What the core gives you for free: seats and turn order, the four play styles, seeded dice and
replays, stall detection for any control the game needs, page-error capture, the sideways-scroll
check, screenshots on failures, the report, running modes in parallel, and (for Firebase apps) a
phone per seat with the stand-in database, rules enforcement, refused-write and write-storm findings.

Phone-each runs replay each bot's choices from the seed, but timing between phones (and so the
exact story) can differ from run to run.

## The AI player

The scripted bots catch breakage. Confusion needs a reader, and that's the
`solo-rpg-playtester` subagent (`.claude/agents/`). Ask Claude Code to "playtest a 3-player GM
game" and it plays through `bots/drive.js`. It presses controls by their visible label, makes
decisions from what the screen says, writes the story, and reports anything a person would trip
over.

```
node bots/drive.js new p3-gm 7      seat a table (heroes made the way each seat would)
node bots/drive.js screen story
node bots/drive.js do "Start scene" type "The Old Mill" do "Begin the scene"
node bots/drive.js as "Orla Moonsilver"
node bots/drive.js do "Try something" do "Awareness" do "Roll"
node bots/drive.js journal
```
