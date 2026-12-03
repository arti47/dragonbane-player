/* build.js — turns the recorded walkthrough (bots/walkthrough-out/chapters/*.json + shots/*.png)
   into the published page: site/index.html, site/data/index.json (every step's text, for search
   and the coverage list) and one site/data/chNN.json per chapter (its pictures as webp, loaded
   when the chapter is opened). Needs ImageMagick (`convert`) for the webp files.
     node bots/adapters/dragonbane/walkthrough/build.js */
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const root = path.resolve(__dirname, "../../../..");
const OUT = path.join(root, "bots/walkthrough-out");
const SITE = path.join(OUT, "site");
const { loadData } = require("./lib");

// App fixes the walkthrough found (kept here so the page lists them).
const FIXES = require("./fixes.json");

function expected(data) {
  const { D, M, S, monsters, npcs, pregens } = data;
  const names = (a) => (a || []).map((x) => x.name);
  const spellNames = (k) => {
    const core = D.spells[k];
    if (core) return [...new Set([...names(core.tricks), ...names(core.spells), ...names((M.newSpells[k] || {}).tricks), ...names((M.newSpells[k] || {}).spells), ...M.revisedSpells.filter((s) => s.school.toLowerCase() === k).map((s) => s.name)])];
    const s = M.schools[k]; return [...new Set([...names(s.tricks), ...names(s.spells)])];
  };
  const groups = [
    ["Kin", D.kin.map((k) => `kin:${k.name}`)],
    ["Professions", D.professions.map((p) => `profession:${p.name}`)],
    ["Ages", D.ages.map((a) => `age:${a.name}`)],
    ["Pre-made heroes", pregens.map((p) => `pregen:${p.name}`)],
    ["Conditions", D.conditions.map((c) => `cond:${c.key}`)],
    ["Skills", D.skills.filter((s) => s.kind !== "magic").map((s) => `skill:${s.name}`)],
    ["Heroic abilities", [...D.heroicAbilities, ...S.heroicAbilities].map((a) => `heroic:${a.name}`)],
    ...Object.keys(D.spells).concat(Object.keys(M.schools)).map((k) => [`Spells: ${k[0].toUpperCase() + k.slice(1)}`, spellNames(k).map((n) => `spell:${k}:${n}`)]),
    ["Magical mishaps (D20)", Array.from({ length: 20 }, (_, i) => `mishap:${i + 1}`)],
    ["Weapons", D.weapons.map((w) => `weapon:${w.name}`)],
    ["Armor", D.armor.map((a) => `armor:${a.name}`)],
    ["Helmets", D.helmets.map((a) => `helmet:${a.name}`)],
    ["Demon fumbles, melee (D6)", D.demonMelee.map((r) => `demon-melee:${r.d6}`)],
    ["Demon fumbles, ranged (D6)", D.demonRanged.map((r) => `demon-ranged:${r.d6}`)],
    ["Gear and instruments", [...D.gear, ...D.instruments].map((g) => `gear:${g.name}`)],
    ["Monsters (Bestiary)", monsters.map((m) => `monster:${m.name}`)],
    ["NPCs and animals", npcs.map((n) => `npc:${n.name}`)],
    ["Fear table (D8)", D.fearTable.map((r) => `fear:${r.roll}`)],
    ["Journey mishaps (D12)", D.journeyMishaps.map((r) => `mishap-journey:${r.roll}`)],
    ["Hunting table (D6)", D.huntingTable.map((r) => `hunt:${r.animal}`)],
    ["Leaving the site (D6)", D.leavingSite.map((r) => `leaving-site:${r.d6}`)],
    ["Oracle (Fortune Chart)", S.fortune.columns.flatMap((c) => S.fortune.chart.map((r) => `oracle:${c.toLowerCase()}:${r.d6}`))],
    ["Twists (D6)", S.dragonDemonEffects.flatMap((r) => [`twist:dragon:${r.d6}`, `twist:demon:${r.d6}`])],
    ["Solo NPC templates", S.npcTemplates.map((t) => `npc-template:${t.name}`)],
    ["NPC attack table", ["melee", "ranged", "sneaky", "magic"].flatMap((k) => S.npcAttackTable.rows.map((r) => `npc-attack:${k}:${r.d6}`))],
  ];
  return groups;
}

(function main() {
  const data = loadData(root);
  fs.rmSync(SITE, { recursive: true, force: true });
  fs.mkdirSync(path.join(SITE, "data"), { recursive: true });
  const files = fs.readdirSync(path.join(OUT, "chapters")).filter((f) => f.endsWith(".json")).sort();
  const index = { chapters: [], covered: {}, problems: [], fixes: FIXES, built: new Date().toISOString().slice(0, 10) };
  let total = 0;
  for (const f of files) {
    const j = JSON.parse(fs.readFileSync(path.join(OUT, "chapters", f), "utf8"));
    for (const ch of j.chapters) {
      const key = f.slice(0, 2);
      const imgs = {};
      const steps = ch.steps.map((s) => {
        const o = { id: s.id, title: s.title, text: s.text, rule: s.rule || null, dice: s.dice || null, cover: s.cover || [] };
        if (s.img) {
          const src = path.join(OUT, "shots", path.basename(s.img).replace(/\.png$/, "") + ".png");
          if (fs.existsSync(src)) {
            const tmp = path.join(require("os").tmpdir(), "wt-" + s.id + ".webp");
            execFileSync("convert", [src, "-resize", "390x", "-quality", "62", tmp]);
            imgs[s.id] = fs.readFileSync(tmp).toString("base64"); fs.unlinkSync(tmp);
            o.img = 1;
          }
        }
        return o;
      });
      fs.writeFileSync(path.join(SITE, "data", `ch${key}.json`), JSON.stringify(imgs));
      index.chapters.push({ key, id: ch.id, title: ch.title, intro: ch.intro, steps });
      total += steps.length;
      process.stdout.write(`${key} ${steps.length} steps\n`);
    }
    for (const [k, v] of Object.entries(j.covered || {})) (index.covered[k] = index.covered[k] || []).push(...v);
    index.problems.push(...(j.problems || []));
  }
  index.expected = expected(data).map(([name, keys]) => ({ name, keys }));
  fs.writeFileSync(path.join(SITE, "data", "index.json"), JSON.stringify(index));
  fs.copyFileSync(path.join(__dirname, "page.html"), path.join(SITE, "index.html"));
  const miss = index.expected.flatMap((g) => g.keys.filter((k) => !index.covered[k]));
  console.log(`${total} steps · ${miss.length} expected items not shown${miss.length ? ": " + miss.slice(0, 40).join(", ") : ""}`);
})();
