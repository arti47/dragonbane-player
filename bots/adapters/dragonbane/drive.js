/* Dragonbane hooks for the AI player's driver (npx play-bots drive …): what this app's screens
   are called, the game lines `state` prints, and the extra steps (as, screen, write, journal). */
module.exports = {
  selectors: { dialog: ".modal-card", dialogBody: ".modal-body", dialogTitle: "h3", screen: "#screen", toast: ".toast" },
  route: "() => (document.querySelector('#screen') || {}).dataset?.route || ''",
  // After a reload, go back to where the last call ended (the app itself reopens on Heroes or the story).
  goRoute: "(r) => { if (['adventure', 'gm', 'party', 'rules', 'about'].includes(r)) document.dispatchEvent(new CustomEvent('db:go', { detail: r })); }",
  stateLines: `() => {
    const q = (s) => document.querySelector(s), out = [];
    const v = q("[data-bot=hero-vitals]"); if (v && v.dataset.botName) out.push("PLAYING AS: " + v.dataset.botName + " — HP " + v.dataset.botHp + "/" + v.dataset.botHpmax + " · WP " + v.dataset.botWp + "/" + v.dataset.botWpmax);
    const c = q("[data-bot=clock]"); if (c) out.push("CLOCK: " + c.textContent.replace(/\\s+/g, " ").trim());
    const sc = q("[data-bot=scene]"); if (sc) out.push("SCENE: " + (sc.dataset.botPlace || "(none)"));
    const heroes = [...document.querySelectorAll("[data-bot=hero-card]")].map((h) => h.dataset.botName + " HP " + h.dataset.botHp); if (heroes.length) out.push("HEROES: " + heroes.join(" · "));
    const f = q("[data-bot=fight-card]");
    if (f) out.push("FIGHT round " + f.dataset.botRound + ": " + [...f.querySelectorAll("[data-bot=fighter]")].map((x) => (x.dataset.botNow ? "▶ " : "") + x.dataset.botName + " " + x.dataset.botHp + "/" + x.dataset.botMax + (x.dataset.botDone ? " (done)" : "")).join(" · "));
    const feed = [...document.querySelectorAll("[data-bot=feed-entry]")].slice(-6).map((e) => "  · " + e.textContent.replace(/\\s+/g, " ").trim().slice(0, 140));
    if (feed.length) out.push("STORY (latest, oldest first):", ...feed);
    const nav = [...document.querySelectorAll("#app-nav button")].map((b) => b.textContent.trim()).join(" · "); if (nav) out.push("TABS: " + nav);
    return out;
  }`,
  verbs: {
    as: {
      arg: true, help: "switch who is playing (pass-and-play seat change)",
      run: ({ page, arg }) => page.evaluate((t) => { const s = document.querySelector("[data-bot=hero-select]"); if (!s) return "no 'Playing as' picker here (go to the story)"; const o = [...s.options].find((x) => x.textContent.trim() === t); if (!o) return "NOT FOUND: " + t; s.value = o.value; s.dispatchEvent(new Event("change", { bubbles: true })); return "playing as " + t; }, arg),
    },
    screen: {
      arg: true, help: "<hero|fight|story|gm|book|adventure>",
      async run({ page, arg, press }) {
        const map = { hero: "Hero", fight: "Fight", story: "Story", book: "Book", adventure: "Story", gm: "Story" };
        let out = await press(map[arg] || arg);
        if (arg === "gm" || arg === "adventure") { await page.waitForTimeout(200); out += "\n" + (arg === "gm" ? await press("GM") : await page.evaluate(() => { const b = document.querySelector("[data-bot=mode-adventure]"); if (b) b.click(); return "Story"; })); }
        return out;
      },
    },
    write: {
      arg: true, help: "add a line to the story (Note)",
      async run({ page, arg, press }) { const a = await press("Note"); await page.waitForTimeout(150); const b = await page.evaluate((t) => window.__drv.type(t), arg); const c = await press("Add to the story"); return [a, b, c].join("\n"); },
    },
    journal: {
      help: "the whole story, oldest first",
      run: ({ page }) => page.evaluate(() => [...document.querySelectorAll("[data-bot=feed-entry]")].map((e) => "· " + e.textContent.replace(/\s+/g, " ").trim()).join("\n")).then((s) => s || "(go to the story first: screen story)"),
    },
  },
};
