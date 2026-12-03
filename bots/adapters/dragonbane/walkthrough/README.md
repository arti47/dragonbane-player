# Solo walkthrough

A scripted bot plays the whole app solo, from first launch, on a phone-sized screen in the
dark theme. It builds one hero per profession, uses every feature, and shows every rulebook
item the app carries (kin, ages, skills, heroic abilities, spells, mishaps, weapons, armor,
gear, monsters, NPCs, the solo tables) at least once. It records a screenshot and a
plain-words caption at each step, then builds a web page from them.

```
npm run walkthrough              # play every chapter, then build the page
node bots/adapters/dragonbane/walkthrough/run.js 06 07   # replay chapters 6 and 7 only
npm run walkthrough:build        # rebuild the page from the last recording
npm run walkthrough:pdf          # the built page as one A4 PDF (bots/walkthrough-out/Dragonbane-Solo-Walkthrough.pdf)
```

- Output goes to `bots/walkthrough-out/` (gitignored): `chapters/*.json` (steps), `shots/*.png`,
  `state/*.json` (the device after each chapter, so one chapter can be replayed alone), and
  `site/` (the page: `index.html` + `data/index.json` + one `data/chNN.json` of webp pictures
  per chapter). The build needs ImageMagick (`convert`).
- Publish `site/` as an Artifact. The chapter data files are large, so publish them over a few
  calls to the same URL.
- Dice are real unless a step sets them (`dice: [[sides, value], …]`). The page marks those
  steps **set**.
- A step that throws, or a page error during a step, is recorded as a problem. The run lists
  the problems at the end.

Files: `run.js` (the runner), `rec.js` (the recorder: steps, screenshots, set dice, taps),
`lib.js` (shared flows: build a hero in the wizard, open a sheet, cast a spell, add a foe),
`chapters/NN-*.js` (one per chapter), `build.js` + `page.html` (the page), `fixes.json` (the
app fixes the walkthrough found, listed on the page).
