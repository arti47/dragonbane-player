/* Dragonbane rules checks (npx play-bots rules) and the rules table (adapter.rules).
   Written from the core rulebook — the tables in CLAUDE.md §3 and the rules the 2026 audits
   checked against the books — never from the app's code. Sources are cited by chapter; page
   numbers are added when the rulebook can be checked again (the report lists rules without one).
   Everything goes through the screen; the one hook is setDice, which sets the next dice the way
   the solo walkthrough does. */

// ---- The rules table: every rule the bots know of, and how it is checked ----
const RB = "Rulebook";
const rules = [
  // Dice
  { id: "roll-under", rule: "A skill or attribute roll succeeds on a d20 equal to or under the level", cite: `${RB} — Rolling dice`, status: "checked" },
  { id: "dragon", rule: "A natural 1 (Dragon) always succeeds", cite: `${RB} — Rolling dice`, status: "checked" },
  { id: "demon", rule: "A natural 20 (Demon) always fails", cite: `${RB} — Rolling dice`, status: "checked" },
  { id: "boon-bane", rule: "A boon rolls an extra d20 and keeps the lowest; a bane keeps the highest; they cancel one for one", cite: `${RB} — Boons and banes`, status: "checked" },
  { id: "d20-fair", rule: "A d20 shows 1–20, each equally likely", cite: `${RB} — Rolling dice`, status: "checked" },
  { id: "push", rule: "A failed roll can be pushed once: roll again and take a condition you don't already have", cite: `${RB} — Pushing your roll`, status: "gap", why: "The bots push and check a second roll appears, but not yet which condition is taken" },
  // Creating a character
  { id: "attr-range", rule: "Attributes are 3–18 (4D6 drop the lowest, age modifiers, never above 18)", cite: `${RB} — Creating your player character`, status: "checked" },
  { id: "hp-max", rule: "Max HP = CON (+2 for each Robust)", cite: `${RB} — Hit points`, status: "checked" },
  { id: "wp-max", rule: "Max WP = WIL (+2 for each Focused)", cite: `${RB} — Willpower points`, status: "checked" },
  { id: "movement", rule: "Movement = kin base (Human 10, Halfling 8, Dwarf 8, Elf 10, Mallard 8, Wolfkin 12) + AGL modifier (1–6 −4, 7–9 −2, 10–12 0, 13–15 +2, 16–18 +4)", cite: `${RB} — Movement`, status: "checked" },
  { id: "damage-bonus", rule: "Damage bonus from STR and from AGL: up to 12 none, 13–16 +D4, 17–18 +D6", cite: `${RB} — Damage bonus`, status: "checked" },
  { id: "base-chance", rule: "A skill's base chance from its attribute: 1–5 → 3, 6–8 → 4, 9–12 → 5, 13–15 → 6, 16–18 → 7; a trained skill starts at twice that", cite: `${RB} — Skills`, status: "checked" },
  { id: "trained-count", rule: "Trained skills at creation: Young 8, Adult 10, Old 12 (6 of them from the profession)", cite: `${RB} — Age`, status: "checked" },
  // Play
  { id: "armor-damage", rule: "Armor is subtracted from damage (unless the attack ignores it); HP never drops below 0", cite: `${RB} — Damage`, status: "checked" },
  { id: "zero-hp-damage", rule: "Damage taken at 0 HP is a failed death roll, not lost HP", cite: `${RB} — Death and dying`, status: "checked" },
  { id: "death-rolls", rule: "Death rolls: d20 ≤ CON succeeds; Dragon = 2 successes, Demon = 2 failures; 3 successes stabilise with D6 HP, 3 failures kill", cite: `${RB} — Death and dying`, status: "checked" },
  { id: "advancement", rule: "Advancement: a d20 per marked skill; above the level raises it by 1 (max 18)", cite: `${RB} — Improving skills`, status: "checked" },
  { id: "shift-clock", rule: "A day has four shifts: Morning, Day, Evening, Night", cite: `${RB} — Time`, status: "checked" },
  { id: "rest-once-per-shift", rule: "A round rest and a stretch rest can each be taken once per shift", cite: `${RB} — Rest`, status: "checked" },
  { id: "shift-rest-full", rule: "A shift rest restores all HP and WP and heals every condition", cite: `${RB} — Rest`, status: "checked" },
  { id: "opposed", rule: "Opposed rolls: a success beats a failure; both succeed → the lower roll wins; both fail or tie → roll again", cite: `${RB} p. 33`, status: "gap", why: "Spell resistance and disease use it; no screen check yet" },
  { id: "conditions-bane", rule: "Each condition gives a bane on rolls for its attribute (Exhausted STR, Sickly CON, Dazed AGL, Angry INT, Scared WIL, Disheartened CHA)", cite: `${RB} — Conditions`, status: "gap", why: "Needs a condition set before a roll — next to add" },
  { id: "spell-wp", rule: "A spell costs 2 WP per power level; a magic trick 1 WP; WP is spent even when the spell fails", cite: `${RB} — Magic`, status: "gap", why: "The bots cast, but don't yet compare WP before and after" },
  { id: "metal-no-magic", rule: "No casting in metal armor or with a metal weapon at hand", cite: `${RB} — Magic`, status: "gap", why: "No screen check yet" },
  { id: "carry-limit", rule: "Carrying capacity = STR ÷ 2 rounded up (+2 with a backpack)", cite: `${RB} — Encumbrance`, status: "gap", why: "No screen check yet" },
  { id: "ferocity", rule: "A monster makes as many attacks per turn as its Ferocity", cite: "Bestiary — Monsters", status: "gap", why: "No screen check yet" },
  { id: "fear-d8", rule: "A failed fear roll rolls on the D8 fear table", cite: `${RB} — Fear`, status: "gap", why: "No screen check yet" },
  { id: "flavour", rule: "Appearance, weakness and memento are the player's own words", cite: `${RB} — Creating your player character`, status: "manual", why: "Narration — no number to check" },
];

// ---- Tables from the rulebook (independent of the app's data.js) ----
const KIN_MOVE = { Human: 10, Halfling: 8, Dwarf: 8, Elf: 10, Mallard: 8, Wolfkin: 12 };
const band = (v, rows) => rows.find(([lo, hi]) => v >= lo && v <= hi)[2];
const AGL_MOVE = [[1, 6, -4], [7, 9, -2], [10, 12, 0], [13, 15, 2], [16, 18, 4]];
const BASE = [[1, 5, 3], [6, 8, 4], [9, 12, 5], [13, 15, 6], [16, 18, 7]];
const DMG = [[1, 12, "—"], [13, 16, "+D4"], [17, 18, "+D6"]];
const TRAINED = { Young: 8, Adult: 10, Old: 12 };
const SKILL_ATTR = {
  Acrobatics: "AGL", Awareness: "INT", Bartering: "CHA", "Beast Lore": "INT", Bluffing: "CHA", Bushcraft: "INT", Crafting: "STR", Evade: "AGL", Healing: "INT", "Hunting & Fishing": "AGL",
  Languages: "INT", "Myths & Legends": "INT", Performance: "CHA", Persuasion: "CHA", Riding: "AGL", Seamanship: "INT", "Sleight of Hand": "AGL", Sneaking: "AGL", "Spot Hidden": "INT", Swimming: "AGL",
  Axes: "STR", Bows: "AGL", Brawling: "STR", Crossbows: "AGL", Hammers: "STR", Knives: "AGL", Slings: "AGL", Spears: "STR", Staves: "AGL", Swords: "STR",
};
const MAGIC = /^(Animism|Elementalism|Mentalism|Demonology|Harmonism|Illusionism|Necromancy|Symbolism|Witchcraft|Alchemy|Enchanting|Dracomancy|Chronomancy)$/;

// Every rule a new hero must meet. `h` is the sheet's hero-stats reading.
function checkHero(h) {
  const out = [], A = {}, who = `${h.name} (${h.kin}, ${h.profession}, ${h.age})`;
  for (const k of ["STR", "CON", "AGL", "INT", "WIL", "CHA"]) { A[k] = +h[k.toLowerCase()]; if (!(A[k] >= 3 && A[k] <= 18)) out.push(`${who}: ${k} ${A[k]} is outside 3–18`); }
  const abil = String(h.abilities || "").split("|");
  const robust = abil.filter((x) => x === "Robust").length, focused = abil.filter((x) => x === "Focused").length;
  if (+h.hpmax !== A.CON + 2 * robust) out.push(`${who}: max HP ${h.hpmax}, the rules say CON ${A.CON}${robust ? ` + ${2 * robust} (Robust)` : ""}`);
  if (+h.wpmax !== A.WIL + 2 * focused) out.push(`${who}: max WP ${h.wpmax}, the rules say WIL ${A.WIL}${focused ? ` + ${2 * focused} (Focused)` : ""}`);
  if (KIN_MOVE[h.kin] != null) { const m = KIN_MOVE[h.kin] + band(A.AGL, AGL_MOVE); if (+h.move !== m) out.push(`${who}: movement ${h.move}, the rules say ${KIN_MOVE[h.kin]} (${h.kin}) ${band(A.AGL, AGL_MOVE) >= 0 ? "+" : ""}${band(A.AGL, AGL_MOVE)} (AGL ${A.AGL}) = ${m}`); }
  if (h.dbstr !== band(A.STR, DMG)) out.push(`${who}: STR damage bonus ${h.dbstr}, the rules say ${band(A.STR, DMG)} (STR ${A.STR})`);
  if (h.dbagl !== band(A.AGL, DMG)) out.push(`${who}: AGL damage bonus ${h.dbagl}, the rules say ${band(A.AGL, DMG)} (AGL ${A.AGL})`);
  let skills = {}; try { skills = JSON.parse(h.skills || "{}"); } catch (_) {}
  let trained = 0;
  for (const [name, [level, tr]] of Object.entries(skills)) {
    const attr = SKILL_ATTR[name] || (MAGIC.test(name) ? "INT" : null);
    if (!attr) continue;
    if (tr) trained++;   // (a mage's school is one of the trained skills: it is on the profession list)
    const base = band(A[attr], BASE), want = tr ? base * 2 : base;
    if (+level !== want) out.push(`${who}: ${name} ${level}, the rules say ${tr ? "trained: 2 × " : ""}base ${base} (${attr} ${A[attr]}) = ${want}`);
  }
  if (TRAINED[h.age] != null && trained !== TRAINED[h.age]) out.push(`${who}: ${trained} trained skills, the rules say ${TRAINED[h.age]} for ${h.age}`);
  return out;
}

// ---- Through the screen ----
async function quickHero(u) {
  await u.closeDialogs();
  await u.page.evaluate(() => document.dispatchEvent(new CustomEvent("db:go", { detail: "home" })));
  await u.wait(150);
  await u.tap("quick-hero");
  if (!(await u.waitFor("hero-stats", null, 4000))) throw new Error("Quick hero opened no hero sheet");
  await u.wait(200);
  return u.read("hero-stats");
}

// Open the skill picker from the hero sheet's docked Roll button and roll one skill (net boons/banes).
async function skillRoll(u, skill = "Awareness", net = 0) {
  await u.closeDialogs();
  await u.page.click("#ctx-action");
  if (!(await u.waitFor("skill-tile", { name: skill }, 2000))) throw new Error(`No ${skill} tile in the roll picker`);
  const tile = await u.read("skill-tile", { name: skill });
  await u.tap("skill-tile", { where: { name: skill } });
  for (let i = 0; i < Math.abs(net); i++) await u.tap(net > 0 ? "boon" : "bane");
  await u.tap("roll-go");
  if (!(await u.waitFor("roll-result", null, 2000))) throw new Error("No roll result appeared");
  const r = await u.read("roll-result");
  return { ...r, level: +tile.level, skill };
}

const isHit = (r) => r.outcome === "ok" || r.outcome === "dragon";
const keptLow = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [String(i + 1), (41 - 2 * (i + 1)) / 400]));
const keptHigh = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [String(i + 1), (2 * (i + 1) - 1) / 400]));

// A roll with set dice: check the app's verdict against the rules.
const verdict = (r, kept) => {
  const n = +kept, t = +r.target;
  const want = n === 1 ? "dragon" : n === 20 ? "demon" : n <= t ? "ok" : "bad";
  const out = [];
  if (+r.roll !== n) out.push(`kept ${r.roll}, the rules keep ${n} (dice ${r.dice})`);
  if (r.outcome !== want) out.push(`${r.skill} ${t}: a ${n} should be ${want}, the app says ${r.outcome}`);
  return out;
};

const rulebook = {
  setDice: `async (list) => { const { Dice } = await import("/src/core.js"); if (!Dice.__orig) Dice.__orig = Dice.d; Dice.__q = list.slice(); Dice.d = function (n) { const i = (Dice.__q || []).findIndex((x) => x[0] === n); if (i >= 0) return Dice.__q.splice(i, 1)[0][1]; return Dice.__orig.call(Dice, n); }; }`,
  async setup(u) { await quickHero(u); },
  dice: [
    { id: "d20-fair", rule: "d20-fair", roll: (u) => skillRoll(u), value: (r) => +r.roll, expect: { faces: 20 } },
    { id: "success-rate", rule: "roll-under", from: "d20-fair", expect: { p: (r) => Math.min(+r.target, 19) / 20, hit: isHit } },
    { id: "boon-keeps-lowest", rule: "boon-bane", rolls: 400, roll: (u) => skillRoll(u, "Awareness", 1), value: (r) => +r.roll, expect: { dist: keptLow } },
    { id: "bane-keeps-highest", rule: "boon-bane", rolls: 400, roll: (u) => skillRoll(u, "Awareness", -1), value: (r) => +r.roll, expect: { dist: keptHigh } },
  ],
  cases: [
    { id: "roll-equals-level", kind: "edge", rule: "roll-under", cite: `${RB} — Rolling dice`, async run(u) { const t = await skillLevel(u); await u.dice([[20, Math.min(t, 19)]]); return { r: await skillRoll(u), kept: Math.min(t, 19) }; }, expect: ({ r, kept }) => verdict(r, kept) },
    { id: "one-over-level", kind: "edge", rule: "roll-under", cite: `${RB} — Rolling dice`, async run(u) { const t = await skillLevel(u); await u.dice([[20, Math.min(t + 1, 19)]]); return { r: await skillRoll(u), kept: Math.min(t + 1, 19) }; }, expect: ({ r, kept }) => verdict(r, kept) },
    { id: "dragon-on-1", kind: "edge", rule: "dragon", cite: `${RB} — Rolling dice`, async run(u) { await u.dice([[20, 1]]); return { r: await skillRoll(u), kept: 1 }; }, expect: ({ r, kept }) => verdict(r, kept) },
    { id: "demon-on-20", kind: "edge", rule: "demon", cite: `${RB} — Rolling dice`, async run(u) { await u.dice([[20, 20]]); return { r: await skillRoll(u), kept: 20 }; }, expect: ({ r, kept }) => verdict(r, kept) },
    { id: "boon-example", kind: "example", rule: "boon-bane", cite: `${RB} — Boons and banes (two dice, keep the lower)`, async run(u) { await u.dice([[20, 15], [20, 4]]); return { r: await skillRoll(u, "Awareness", 1), kept: 4 }; }, expect: ({ r, kept }) => verdict(r, kept) },
    { id: "bane-example", kind: "example", rule: "boon-bane", cite: `${RB} — Boons and banes (two dice, keep the higher)`, async run(u) { await u.dice([[20, 3], [20, 17]]); return { r: await skillRoll(u, "Awareness", -1), kept: 17 }; }, expect: ({ r, kept }) => verdict(r, kept) },
    { id: "two-boons-three-dice", kind: "edge", rule: "boon-bane", cite: `${RB} — Boons and banes (each boon adds a die)`, async run(u) { await u.dice([[20, 18], [20, 9], [20, 2]]); return { r: await skillRoll(u, "Awareness", 2), kept: 2 }; }, expect: ({ r, kept }) => [...verdict(r, kept), ...(String(r.dice).split(",").filter(Boolean).length === 3 ? [] : [`two boons should roll 3 dice, the app rolled ${r.dice}`])] },
    { id: "boon-bane-cancel", kind: "edge", rule: "boon-bane", cite: `${RB} — Boons and banes cancel`, async run(u) { await u.closeDialogs(); await u.page.click("#ctx-action"); await u.tap("skill-tile", { where: { name: "Awareness" } }); await u.tap("boon"); await u.tap("bane"); await u.dice([[20, 7]]); await u.tap("roll-go"); await u.waitFor("roll-result", null, 2000); return u.read("roll-result"); }, expect: (r) => (String(r.dice).split(",").filter(Boolean).length === 1 ? [] : [`a boon and a bane should cancel to one die, the app rolled ${r.dice}`]) },
  ],
  random: [{ id: "quick-heroes", rule: "attr-range", count: 60, make: (u) => quickHero(u), check: checkHero }],
  data: [
    { file: "data.js", pattern: "name: \"(?:Human|Halfling|Dwarf|Elf|Mallard|Wolfkin)\", movement: (\\d+),", count: 3 },
    { file: "data.js", pattern: "\\{ min: \\d+,\\s+max: \\d+,\\s+value: (\\d+) \\}", count: 4 },
    { file: "data.js", pattern: "trainedSkills: (\\d+),", count: 2 },
  ],
};

// The level of Awareness on the hero just made (from the sheet's reading).
async function skillLevel(u) { const h = await u.read("hero-stats"); return JSON.parse(h.skills).Awareness[0]; }

// Each random hero counts for every creation rule it is checked against.
rulebook.random[0].rules = ["attr-range", "hp-max", "wp-max", "movement", "damage-bonus", "base-chance", "trained-count"];

module.exports = { rules, rulebook, checkHero };
