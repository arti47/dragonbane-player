/* Chapter 9 — the Hunter (Wolfkin, Young): a wilderness journey. Shifts, travel, making camp,
   foraging, the hunting table, all twelve journey mishaps with their rolls, then the GM
   automation hazards of the road: light burning out, sleep deprivation and cold. */
const { loadData, buildHero, sheet, refill, upd, playAs } = require("../lib");

module.exports = async (rec, sh) => {
  const data = sh.data || (sh.data = loadData(sh.root));
  const { D } = data;
  rec.chapter("hunter", "9. Ulfa the Hunter: journeys through the wild",
    "Ulfa, a young Wolfkin hunter, travels. The **Travel** chip on the Story tab opens the journey tools; every result can go into the story. Ulfa's real skills are rolled.");

  const id = await buildHero(rec, data, { kin: "wolfkin", profession: "hunter", age: "young", name: "Ulfa Greymane", gear: 0,
    appearance: "Grey fur, a notched ear", weakness: "Trusts no one who lives in a town", memento: "A wolf-tooth necklace" });
  sh.mem.hunter = id;
  await upd(rec, id, `for (const k of ["Bushcraft", "Hunting & Fishing", "Acrobatics", "Evade"]) c.skills[k] = { ...(c.skills[k] || {}), level: Math.max(12, (c.skills[k] || {}).level || 0) };`);

  await playAs(rec, id);
  await rec.step("A new story for Ulfa", "Each hero plays their own story in Solo. Ulfa's is empty — start a scene on the trail.", {
    do: async () => { await rec.bot("act-scene", {}, { soft: true }); await rec.fill("[data-bot=scene-place]", "The Old Mill Road"); await rec.fill("[data-bot=scene-hook]", "Reach the hill fort before the snow", { soft: true }).catch(() => {}); await rec.bot("scene-go"); }, settle: 500, cover: ["story:own-story"] });

  const travel = async () => { await rec.closeDialogs(); await rec.bot("act-travel"); await rec.page.waitForTimeout(250); };
  const closeTop = () => rec.ev(() => { const m = [...document.querySelectorAll(".modal-back")].pop(); if (m) (m.querySelector("[data-bot=modal-close]") || m.querySelector(".modal-close") || m).click(); });

  await rec.step("The journey tools", "Tap **Travel**. Shifts, making camp, foraging and hunting, and the journey mishap table — all in one place.", { do: travel, cover: ["solo:journey-tools"] });
  await rec.step("Random shift", "**🎲 Random shift** rolls D4 for the time of day (Morning, Day, Evening, Night — about six hours each).", {
    dice: [[4, 3]], do: () => rec.tap("Random shift"), cover: ["journey:random-shift"] });
  await rec.step("Travel one shift", "Tap **Travel one shift**: a shift passes on the clock, and the story records the journey.", {
    do: () => rec.bot("travel-shift"), settle: 400, cover: ["journey:travel-shift", "rule:clock"] });

  // Camp
  for (const [ok, die] of [[true, 4], [false, 18]]) {
    await travel();
    await rec.step(`Make camp: ${ok ? "success" : "failure"}`, ok ? "**Roll Bushcraft** to make camp (a bane without a sleeping fur, a boon with a tent). Success: the shift counts as **sleep** and can be a shift rest." : "Failed: a poor camp — the shift is **not** sleep and can't be a shift rest.", {
      dice: [[20, die]], do: async () => { await rec.tap("Roll Bushcraft"); await rec.bot("roll-go"); await rec.page.waitForTimeout(500); await closeTop(); }, settle: 400, cover: [`journey:camp-${ok ? "ok" : "fail"}`] });
  }
  // Forage
  await travel();
  await rec.step("Forage", "**🍄 Forage** rolls Bushcraft (a bane in winter, a boon in autumn). Success finds **D3** food rations.", {
    dice: [[20, 5], [3, 2]], do: async () => { await rec.tap("Forage"); await rec.bot("roll-go"); await rec.page.waitForTimeout(500); await closeTop(); }, settle: 400, cover: ["journey:forage"] });
  await travel();
  await rec.step("Forage: nothing", "A failed Bushcraft roll finds nothing edible.", {
    dice: [[20, 17]], do: async () => { await rec.tap("Forage"); await rec.bot("roll-go"); await rec.page.waitForTimeout(500); await closeTop(); }, settle: 400, cover: ["journey:forage-fail"] });
  // Hunting table
  for (const a of D.huntingTable) {
    await travel();
    await rec.step(`Hunt: ${a.animal} (D6 ${a.roll})`, `**🏹 Hunt** rolls Hunting & Fishing to find a trail, then D6 on the hunting table: **${a.roll} — ${a.animal}** (${a.how}${a.note ? "; " + a.note : ""}). A second roll — a weapon skill, or Hunting & Fishing for a trap — kills it: **${a.rations}** rations.`, {
      dice: [[20, 4], [6, a.roll]], do: async () => { await rec.tap("Hunt"); await rec.bot("roll-go"); await rec.page.waitForTimeout(500); await closeTop(); await rec.page.waitForTimeout(200); await rec.tap("Killed it", { soft: true }); }, settle: 400, cover: [`hunt:${a.animal}`] });
  }
  // Mishaps
  for (const row of D.journeyMishaps) {
    await travel();
    await refill(rec, id);
    await rec.step(`Journey mishap ${row.roll}: ${row.name}`, `**🎲 Roll Journey Mishap (D12)**. ${row.effect}${row.skill ? ` The app offers the **${row.skill}** roll with Ulfa's real skill.` : row.damage ? " The app applies the damage to Ulfa." : row.cond ? " The app applies the condition." : ""}`, {
      dice: [[12, row.roll], ...(row.skill ? [[20, 15]] : []), ...(row.damage ? [[+String(row.damage).replace(/\D/g, "") || 6, 3]] : [])],
      do: async () => {
        await rec.tap("Roll Journey Mishap");
        await rec.page.waitForTimeout(250);
        if (row.skill) { await rec.bot("mishap-roll"); await rec.bot("roll-go"); await rec.page.waitForTimeout(500); await closeTop(); }
        else if (row.damage) await rec.tap("take " + row.damage, { soft: true });
        else if (row.cond) await rec.tap("has no cloak", { soft: true });
      }, settle: 400, cover: [`mishap-journey:${row.roll}`] });
  }
  await rec.closeDialogs();
  await rec.step("The journey in the story", "Every result written with **＋ Log** (or automatically) is in Ulfa's story.", { do: () => rec.go("adventure"), cover: ["story:journey-lines"] });

  // ---- GM automation on the road ----
  await upd(rec, id, `c.inventory.items.push({ name: "Torch", weight: 1 }, { name: "Lantern", weight: 1 }, { name: "Oil Lamp", weight: 1 }, { name: "Tallow Candle", weight: 0 });`);
  await refill(rec, id);
  await sheet(rec, id);
  await rec.ev(() => { const d = document.querySelector("details.gm-auto"); if (d) { d.open = true; d.scrollIntoView({ block: "start" }); } });
  await rec.step("GM Automation panel", "With **GM Automation** on, the Overview tab has a closed **⏱️ GM Automation** panel: a clock (+ Round, + Stretch, + Shift), light sources, cold, disease and fear.", {
    focus: "details.gm-auto", cover: ["screen:gm-automation", "setting:gmAutomation-used"] });
  for (const n of ["Torch", "Lantern", "Oil Lamp", "Tallow Candle"]) {
    await rec.step(`Light ${n}`, `Tap **${n}** to light it. Each light has a die: ${n} D${{ Torch: 6, Lantern: 8, "Oil Lamp": 6, "Tallow Candle": 4 }[n] || "?"}.`, {
      do: async () => { await rec.ev(() => { const d = document.querySelector("details.gm-auto"); if (d) d.open = true; }); await rec.tap(n, { sel: "details.gm-auto .skill-chip" }); await rec.ev(() => { const d = document.querySelector("details.gm-auto"); if (d) { d.open = true; d.scrollIntoView({ block: "start" }); } }); },
      focus: "details.gm-auto", cover: [`light:${n}`] });
  }
  await rec.step("+ Stretch: light burns down", "Tap **+ Stretch**: each lit source rolls its die; on a **1** it goes out.", {
    dice: [[6, 1], [8, 5], [6, 3], [4, 2]], do: async () => { await rec.tap("+ Stretch"); await rec.page.waitForTimeout(200); for (let i = 0; i < 4; i++) await rec.ev((i) => { const b = [...document.querySelectorAll(".modal-back .step")][i]; if (b) b.click(); }, i); }, settle: 400, cover: ["rule:light-burnout"] });
  await rec.closeDialogs();
  await rec.step("+ Round", "**+ Round** counts combat rounds (10 seconds each).", { do: async () => { await rec.ev(() => { const d = document.querySelector("details.gm-auto"); if (d) d.open = true; }); await rec.tap("+ Round"); }, cover: ["rule:time-round"] });
  for (let s = 1; s <= 3; s++) {
    await rec.step(`+ Shift without sleep (${s})`, s < 3 ? "Each **+ Shift** without a shift rest counts as a shift awake." : "Three shifts awake: Ulfa is **sleep-deprived** — she loses D6 WP each shift and can't recover WP or conditions until she sleeps. At 0 WP she collapses.", {
      dice: s === 3 ? [[6, 4]] : null, do: async () => { await rec.ev(() => { const d = document.querySelector("details.gm-auto"); if (d) d.open = true; }); await rec.tap("+ Shift"); }, cover: s === 3 ? ["rule:sleep-deprivation"] : ["rule:time-shift"] });
  }
  await rec.step("Cold", "Tap **❄️ Cold**, then **Cold: roll Bushcraft**. Out in bitter cold without shelter: a failure costs **D6 HP and D6 WP**, and nothing heals except magic until Ulfa is warm again.", {
    dice: [[20, 19], [6, 2], [6, 3]], do: async () => { await rec.ev(() => { const d = document.querySelector("details.gm-auto"); if (d) d.open = true; }); await rec.tap("❄️ Cold"); await rec.ev(() => { const d = document.querySelector("details.gm-auto"); if (d) d.open = true; }); await rec.tap("Cold: roll Bushcraft"); await rec.tap("Roll d20", { sel: ".modal-back button" }); }, settle: 400, cover: ["rule:cold"] });
  await rec.closeDialogs();
  await rec.step("Cold: no healing", "Try a stretch rest now: the app refuses — Ulfa must get warm first. A **shift rest** in shelter ends it.", {
    do: async () => { await rec.ev((id) => import("/src/sheet.js").then(({ Sheet }) => { Sheet.use(id); Sheet.rest("stretch"); }), id); }, settle: 400, cover: ["rule:cold-no-healing"] });
  await rec.closeDialogs();
  await rec.ev((id) => import("/src/sheet.js").then(({ Sheet }) => { Sheet.use(id); Sheet.rest("shift"); }), id);
  await rec.closeDialogs();
  await upd(rec, id, "c.state.afflictions = { cold: false, disease: null }; c.state.awakeShifts = 0;");
};
