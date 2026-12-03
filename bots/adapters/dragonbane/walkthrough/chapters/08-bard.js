/* Chapter 8 — the Bard (Halfling, Young): a bard who studies Harmonism and casts through
   Performance; then every Harmonism trick and spell. */
const { loadData, buildHero, sheet, upd, learnSchool, castSpell } = require("../lib");

module.exports = async (rec, sh) => {
  const data = sh.data || (sh.data = loadData(sh.root));
  rec.chapter("bard", "8. Pip the Bard: Harmonism, magic through music",
    "With the Book of Magic on, a **Bard** may study **Harmonism**. Bards cast with their **Performance** skill (CHA) instead of a magic skill, and only bards can learn this school. Pip is a young Halfling.");

  const id = await buildHero(rec, data, { kin: "halfling", profession: "bard", age: "young", harmonism: true, name: "Pip Bramblefoot",
    gear: 0, appearance: "Curly hair, a lute bigger than he is", weakness: "Never refuses an audience", memento: "A silver whistle from his mother" });
  sh.mem.bard = id;

  await sheet(rec, id, "magic");
  await rec.step("A bard's magic", "Pip's Magic tab lists his Harmonism tricks and spells. When he casts, the dice table rolls **Performance**, not a magic skill.", { cover: ["rule:bard-harmonism", "rule:cast-performance"] });
  const pool = await learnSchool(rec, id, "harmonism");
  await upd(rec, id, `c.skills.Performance = { ...(c.skills.Performance || {}), level: 15, trained: true };`);
  await sheet(rec, id, "magic");
  await rec.step(`Harmonism: ${pool.tricks.length} tricks, ${pool.spells.length} spells`, "Pip learns the whole school. Each is cast below with Performance.", { cover: ["school:harmonism"] });
  for (const t of pool.tricks) await castSpell(rec, id, t, { trick: true, school: "harmonism" });
  for (const s of pool.spells) await castSpell(rec, id, s, { school: "harmonism" });
  await rec.closeDialogs();
};
