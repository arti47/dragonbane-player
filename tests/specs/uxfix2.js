/* uxfix2.js — guards what the stage-4 UX bots found (2026-12-13, play-bots 1.7.0):
   1. A reload (or coming back days later) reopens where you were — your hero's sheet — not the Heroes list.
   2. The guided tour steps aside while a dialog is open, even when the dialog opens after the
      tour step is showing (a tour resumed after reopening the app covered the roll's Continue).
   3. Keyboard: the tab bar comes right after the header in Tab order (it still sits at the bottom).
   4. Voice control: the sync pill's and the clock's names start with the words they show.
   No rules change. */
module.exports = {
  name: "uxfix2",
  async run({ baseURL, newPage, t }) {
    const page = await newPage({ soloMode: true, level: "beginner" }, { width: 390, height: 844 });
    await page.goto(baseURL + "/index.html", { waitUntil: "networkidle" });
    await page.waitForTimeout(250);
    const ev = (f, a) => page.evaluate(f, a);
    const wait = (ms) => page.waitForTimeout(ms);

    // 3. Tab order: header, then the tab bar, then the screen.
    t.ok("the tab bar comes before the screen in the page", await ev(() => { const n = document.querySelector("#app-nav"), m = document.querySelector("#screen"); return !!(n.compareDocumentPosition(m) & Node.DOCUMENT_POSITION_FOLLOWING); }));

    // 3b. After a screen change, focus starts at the top of the screen (not lost in the middle of the page).
    await ev(() => window.__go("rules")); await wait(200);
    t.ok("after a screen change, focus is at the top of the screen", await ev(() => document.activeElement === document.querySelector("#screen")));

    // 4. Voice: the sync pill's name starts with what it shows.
    t.ok("the sync pill's name starts with what it shows", await ev(() => { const p = document.querySelector("#sync-status"); return p.getAttribute("aria-label").toLowerCase().startsWith(p.textContent.trim().toLowerCase()); }));

    // 1. Open a hero's sheet, reload: back on the same sheet.
    const id = await ev(async () => { const { Wizard } = await import("/src/wizard.js"); const c = Wizard.quick(); return c.id; });
    await ev(async (cid) => { const { Sheet } = await import("/src/sheet.js"); Sheet.open(cid); }, id); await wait(300);
    await page.reload({ waitUntil: "networkidle" }); await wait(400);
    t.ok("a reload reopens the hero's sheet", await ev((cid) => !!document.querySelector("#screen .sheet-root") && window.activeCharacterId === cid, id));
    await ev(() => window.__go("rules")); await wait(200);
    await page.reload({ waitUntil: "networkidle" }); await wait(400);
    t.eq("…and the Book when that's where you were", await ev(() => document.querySelector("#screen").dataset.route), "rules");

    // 4. The clock's name holds the words it shows (Story feed).
    await ev(() => window.__go("story")); await wait(250);
    const clock = await ev(() => { const c = document.querySelector("[data-bot=clock]"); if (!c) return null; const W = (s) => (s.toLowerCase().match(/[a-z]{2,}/g) || []); const name = W(c.getAttribute("aria-label")); return { ok: W(c.innerText).every((w) => name.includes(w)), seen: c.innerText, name: c.getAttribute("aria-label") }; });
    t.ok("the clock's name holds the words it shows", !clock || clock.ok, JSON.stringify(clock));

    // 2. The tour shows a step on the sheet; a dialog opens; the bubble steps aside, then comes back.
    await ev(async (cid) => { const { Sheet } = await import("/src/sheet.js"); const { Coach } = await import("/src/onboard.js"); Sheet.open(cid); localStorage.setItem("dragonbane.coach", "1"); Coach.show(1); }, id); await wait(300);
    const shown = await ev(() => !!document.querySelector(".coach-bubble"));
    await ev(async () => { const { modal } = await import("/src/ui.js"); modal("A roll"); }); await wait(500);
    const aside = await ev(() => !document.querySelector(".coach-bubble"));
    await ev(() => document.querySelectorAll(".modal-x").forEach((x) => x.click())); await wait(700);
    const back = await ev(() => !!document.querySelector(".coach-bubble"));
    t.ok("the tour steps aside while a dialog is open, and comes back after", shown && aside && back, JSON.stringify({ shown, aside, back }));
    await ev(async () => { const { Coach } = await import("/src/onboard.js"); Coach.end(); });
  },
};
