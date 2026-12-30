/* spillage.js — no horizontal text/layout overflow on any screen.
   At 360px, 390px and 430px, walks every screen (sheet, home, combat with monsters +
   cards expanded, rules with accordions open, solo, about, cast modal) and
   asserts the page never overflows and no leaf element spills its box. Guards the
   mobile-overflow regressions fixed in the v40–v51 changelog. */

// Runs in the browser: returns page overflow + count of spilling elements.
const DETECTOR = () => {
  const vw = document.documentElement.clientWidth;
  let count = 0;
  const seen = new Set();
  document.querySelectorAll("#screen *, .modal-card *, .app-header *, .app-nav button").forEach((el) => {
    if (!el.getClientRects().length) return;
    const cs = getComputedStyle(el);
    const ovx = cs.overflowX;
    if ((ovx === "visible" || ovx === "clip") && el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 2) {
      if (el.children.length === 0 || el.tagName === "BUTTON" || /move-val|cb-name|vital-val|tag|status-pill/.test(el.className || "")) {
        const key = (el.className || "") + "|" + (el.textContent || "").slice(0, 20);
        if (!seen.has(key)) { seen.add(key); count++; }
      }
    }
  });
  // Controls/children poking out past their panel, card or dialog (e.g. the Solo
  // foe generator's 🎲 button when the name input refused to shrink).
  let escapes = 0;
  document.querySelectorAll("#screen .panel *, .modal-card *").forEach((el) => {
    if (!el.getClientRects().length || el.closest(".emo") || getComputedStyle(el).position === "fixed") return;
    const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return;
    for (let p = el.parentElement; p && !p.matches(".panel, .modal-card"); p = p.parentElement) { const o = getComputedStyle(p).overflowX; if (o !== "visible") return; }
    const box = el.closest(".panel, .modal-card").getBoundingClientRect();
    if (r.right > box.right + 1.5 || r.right > vw + 0.5) escapes++;
  });
  return { pageOverflow: document.documentElement.scrollWidth - vw, count, escapes };
};

module.exports = {
  name: "spillage",
  async run({ baseURL, newPage, t }) {
    for (const vw of [360, 390, 430]) {
      const page = await newPage({ soloMode: true, bookOfMagic: true, gmAutomation: true, gmScreen: true }, { width: vw, height: 850 });
      page.on("dialog", (d) => d.accept("3"));
      await page.goto(baseURL + "/index.html", { waitUntil: "load" });
      await page.waitForTimeout(300);

      const check = async (label) => {
        const r = await page.evaluate(DETECTOR);
        t.ok(`${vw}px ${label}: no page overflow (${r.pageOverflow}px)`, r.pageOverflow <= 2);
        t.ok(`${vw}px ${label}: no spilling elements (${r.count})`, r.count === 0);
        t.ok(`${vw}px ${label}: nothing pokes out of its panel (${r.escapes})`, r.escapes === 0);
      };

      // Two heroes (mage + knight)
      await page.click("#use-pregen"); await page.waitForTimeout(120);
      await page.evaluate(() => document.querySelectorAll(".card-grid .card")[0]?.click()); await page.waitForTimeout(200);
      // The sheet is tabbed — audit every pane, not just the visible one.
      for (const tab of ["overview", "skills", "magic", "gear", "story"]) {
        await page.evaluate((k) => document.querySelector(`.tab[data-tab='${k}']`)?.click(), tab); await page.waitForTimeout(120);
        await check(`sheet(mage:${tab})`);
      }
      // …and the Play layer (cards, tiles, paper doll) — the default for real users.
      await page.evaluate(async () => { localStorage.setItem("dragonbane.editMode", "0"); (await import("/src/sheet.js")).Sheet.render(); }); await page.waitForTimeout(150);
      for (const tab of ["overview", "skills", "magic", "gear", "story"]) {
        await page.evaluate((k) => document.querySelector(`.tab[data-tab='${k}']`)?.click(), tab); await page.waitForTimeout(120);
        await check(`sheet-play(mage:${tab})`);
      }
      await page.evaluate(() => localStorage.setItem("dragonbane.editMode", "1"));
      await page.evaluate(() => document.querySelector(".tab[data-tab='overview']")?.click());
      await page.evaluate(() => window.__go('home')); await page.waitForTimeout(100);
      await page.click("#use-pregen"); await page.waitForTimeout(100);
      await page.evaluate(() => document.querySelectorAll(".card-grid .card")[2]?.click()); await page.waitForTimeout(150);
      await page.evaluate(() => window.__go('home')); await page.waitForTimeout(100);
      await check("home");

      // Combat: add a hero, a monster, a boss NPC, then expand every card
      await page.evaluate(() => { window._combatAddOpen = true; window.__go('party'); }); await page.waitForTimeout(150);
      const sel = await page.$(".inv-add select"); if (sel) await sel.selectOption({ index: 1 });
      let sb = await page.$$(".inv-add .btn.secondary"); if (sb[0]) { await sb[0].click(); await page.waitForTimeout(120); }
      let sels = await page.$$(".inv-add select"); if (sels[1]) await sels[1].selectOption({ index: 1 });
      sb = await page.$$(".inv-add .btn.secondary"); if (sb[1]) { await sb[1].click(); await page.waitForTimeout(120); }
      sels = await page.$$(".inv-add select");
      if (sels[2]) {
        await sels[2].evaluate((s) => { const o = [...s.options].find((o) => /Boss|Chief|Archmage|Knight/.test(o.textContent)); if (o) { s.value = o.value; s.dispatchEvent(new Event("change")); } });
        sb = await page.$$(".inv-add .btn.secondary"); if (sb[2]) { await sb[2].click(); await page.waitForTimeout(120); }
      }
      await page.evaluate(() => document.querySelectorAll(".combat-row").forEach((r) => { const b = r.nextElementSibling; if (b && b.style.display === "none") r.click(); }));
      await page.waitForTimeout(200);
      await check("combat(expanded)");

      // Rules: open all accordions
      await page.evaluate(() => window.__go('rules')); await page.waitForTimeout(150);
      await check("book(front page)");
      // Every chapter, everything inside it open.
      for (const ch of ["howtoplay", "stages", "journeys", "kin", "professions", "skills", "heroicAbilities", "spells", "equipment", "gear", "gmtables"]) {
        await page.evaluate(async (k) => { (await import("/src/library.js")).openChapter(k); document.querySelectorAll(".rl-cat.is-ch details").forEach((d) => (d.open = true)); }, ch); await page.waitForTimeout(100);
        await check(`book(${ch})`);
      }

      // Story = the Adventure feed (solo tools as feed actions) + About
      await page.evaluate(async () => { const { Combat } = await import("/src/combat.js"); Combat.save({ round: 0, combatants: [] }); }); // the earlier fight would hold the bar
      await page.evaluate(() => window.__go('story')); await page.waitForTimeout(150);
      await check("adventure(empty)");
      await page.evaluate(async () => { const { Adventure } = await import("/src/adventure.js"); Adventure.startScene({ place: "The Very Long Name Of The Ruined Watchtower Above Deepfall", hook: "Search · Ancient · Key" }); Adventure.addThread("Who lit the beacon on the hill?"); Adventure.addNpc("Old Marta", "ferry-woman"); });
      await page.waitForTimeout(200);
      await check("adventure(scene)");
      // Each chip opens its dialog.
      for (const act of ["scene", "try", "ask", "inspire", "twist", "fight", "travel", "rest", "note"]) {
        const opened = await page.evaluate((k) => { const b = document.querySelector(`.ab-chip[data-act='${k}']`); if (b) b.click(); return !!b; }, act); await page.waitForTimeout(150);
        if (opened) await check(`adventure(${act})`); else if (act !== "scene") t.ok(`${vw}px adventure chip ${act} present`, false);
        await page.evaluate(() => document.querySelectorAll(".modal-x").forEach((x) => x.click())); await page.waitForTimeout(80);
      }
      await page.evaluate(() => document.querySelector("[data-bot=end-scene]")?.click()); await page.waitForTimeout(150);
      await check("adventure(endscene)");
      await page.evaluate(() => document.querySelectorAll(".modal-x").forEach((x) => x.click())); await page.waitForTimeout(80);
      for (const chip of ["quests", "npcs", "places"]) {
        await page.evaluate((k) => document.querySelector(`.adv-chips [data-chip='${k}']`)?.click(), chip); await page.waitForTimeout(120);
        await check(`adventure(${chip})`);
        await page.evaluate(() => document.querySelectorAll(".modal-x").forEach((x) => x.click())); await page.waitForTimeout(60);
      }
      await page.evaluate(async () => { const { Adventure } = await import("/src/adventure.js"); Adventure.startFight(Adventure.foeFromData("npc", DRAGONBANE_NPCS[0].id)); });
      await page.waitForTimeout(900);
      await check("adventure(fight)");
      await page.evaluate(async () => { const { Combat } = await import("/src/combat.js"); Combat.save({ round: 0, combatants: [] }); });
      await page.waitForTimeout(900);
      await page.evaluate(() => window.__go('about')); await page.waitForTimeout(150);
      await check("about");

      // GM screen (party panel + reference tables open)
      await page.evaluate(() => window.__go('gm')); await page.waitForTimeout(150);
      await page.evaluate(() => document.querySelectorAll(".screen-gm details").forEach((d) => (d.open = true))); await page.waitForTimeout(150);
      await check("gm-screen");

      // Cast modal over the mage sheet
      await page.evaluate(() => window.__go('home')); await page.waitForTimeout(100);
      await page.evaluate(() => document.querySelectorAll(".card[data-id]")[0]?.click()); await page.waitForTimeout(200);
      await page.evaluate(() => document.querySelectorAll("details").forEach((d) => { if (/Magic|Spell|Trick/i.test(d.textContent)) d.open = true; }));
      await page.evaluate(() => [...document.querySelectorAll(".cast-btn")][0]?.click());
      await page.waitForTimeout(200);
      await check("cast-modal");

      await page.close();
    }

    t.ok("spillage audit completed", true);
  },
};
