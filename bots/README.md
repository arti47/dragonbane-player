# Play bots — Dragonbane

The bots come from the **play-bots** package (`github:arti47/play-bots`, following its `main` branch in `package.json`).
This folder holds only the Dragonbane adapter: `adapters/dragonbane/`. The engine, the stand-in
Firebase, the CLI, the porting guide and the AI player's driver all live in the package; see its
README (`node_modules/play-bots/README.md`).

```
npm run bots                          full campaigns (3 sessions), every mode, fresh seeds
npm run bots:quick                    one short session per quick mode, fixed seeds (part of npm test)
npx play-bots run --modes solo,p3-gm  only these modes
npx play-bots run --seed 1234         replay one mode exactly
npx play-bots run --tabs              only the phone-each modes
npx play-bots run --help              every option
npx play-bots doctor                  check the browser, the adapter and the app
```

Report: `bots/reports/latest/index.html`.

**Modes:**
- `solo`
- `p2-gm` `p3-gm` `p4-gm`: players + a GM bot
- `p2-co` `p3-co` `p4-co`: players only, with the oracle as GM
- the same six with `-tabs` (`p3-gm-tabs` …): a phone each, synced through the stand-in Firebase
  with `database.rules.json` enforced

The quick set (`npm test`) plays the seven one-device modes and `p3-gm-tabs`.

**The adapter:**

| File | What it holds |
|---|---|
| `index.js` | modes, seats, device setup, screen map, style hints, the one-device session script, invariants |
| `flows.js` | how to do each thing in this app (make a hero, roll, rest, fight, advance…) |
| `referee.js` | the rules, re-worked from what is on screen (d20, damage − armor, death rolls, advancement, clock) |
| `tabs.js` | the phone-each session: campaign create/join, simultaneous beats, fights across phones, cross-phone checks |
| `drive.js` | hooks for the AI player's driver (`npx play-bots drive …`: `as`, `screen`, `write`, `journal`) |

**The AI player:** ask Claude Code to "playtest a 3-player GM game". The `solo-rpg-playtester`
agent plays through the driver:

```
npx play-bots drive new p3-gm 7
npx play-bots drive screen story
npx play-bots drive do "Start scene" type "The Old Mill" do "Begin the scene"
npx play-bots drive as "Orla Moonsilver"
npx play-bots drive journal
```

**Updating play-bots: automatic.** This project follows play-bots' `main`. Before `npm test`,
`npm run bots` and `npm run bots:quick`, `play-bots latest` (the `pretest` / `prebots` / `prebots:quick` scripts) takes the newest main into `node_modules`
(package.json and the lock file are not touched). No network → it keeps the installed copy.
`PLAY_BOTS_LATEST=0` skips it. `npm run bots:update` also moves the lock file's commit (the
fallback for `npm ci`); commit `package-lock.json` after it.

**UX bots (is the app easy to use?).** `adapters/dragonbane/ux.js` lists six things a newcomer does
from a first launch: the first roll with the tour, starting a scene and trying something, a roll
from the sheet, writing a note, one fight turn, and a rest. Each has a budget. It also lists the
game words a newcomer won't know. Personas from play-bots play them by visible label:

```
npm run bots:ux          # quick: newbie, impatient, rules veteran, large text
npm run bots:ux:all      # all 21 personas
npx play-bots ux --tasks first-roll --personas child
```

Report: `bots/reports/ux/index.html` (stuck points ranked, with pictures; ease score and its
trend). For a newcomer playing from the screen only, ask Claude Code: *"use the ux-stranger agent
as a total newbie: make a hero and play one scene"*. When you add a screen or change a label a task
taps, update `ux.js`.
