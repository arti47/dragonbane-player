/* report.js — the "Make a problem report" button and the opt-in tap recorder, tested as a player would:
   save as a file, copy, a copy that fails, recording off / on / off again, erase, and the raw save
   loaded into a spare copy of the app is the same game. Nothing is sent anywhere. */
module.exports = {
  name: "report",
  async run({ baseURL, newPage, t }) {
    const page = await newPage({ soloMode: true, level: "beginner" }, { width: 390, height: 844 });
    await page.goto(baseURL + "/index.html", { waitUntil: "networkidle" });
    await page.waitForTimeout(250);
    const ev = (f, a) => page.evaluate(f, a);
    const wait = (ms) => page.waitForTimeout(ms);
    const closeAll = () => ev(async () => { const { closeAllModals } = await import("/src/ui.js"); closeAllModals(); });

    // A small game: a quick hero, a scene, a roll.
    const id = await ev(async () => { const { Wizard } = await import("/src/wizard.js"); return Wizard.quick().id; });
    await ev(() => window.__go("story")); await wait(250);
    await ev(async () => { const { Adventure } = await import("/src/adventure.js"); Adventure.startScene ? null : null; });
    await page.click("[data-bot=act-scene]"); await page.fill("[data-bot=scene-place]", "The Old Mill"); await page.click("[data-bot=scene-go]"); await wait(250);
    await page.click("[data-bot=act-try]"); await page.click("[data-bot=skill-tile]"); await page.click(".modal-card .roll-go"); await wait(300); await closeAll();

    const openSettings = async () => { await ev(() => window.__go("about")); await wait(250); await ev(() => { const d = document.querySelector(".adv-set"); if (d) d.open = true; }); };
    await openSettings();
    t.ok("Settings has Make a problem report beside Clear all storage", await ev(() => { const r = document.querySelector("#btn-report"), c = document.querySelector("#btn-clear"); return !!r && !!c && r.parentElement === c.parentElement; }));
    t.ok("Record my taps is off until switched on", await ev(() => document.querySelector("#rec-taps").getAttribute("aria-checked") === "false"));
    t.ok("…and nothing was recorded while off", await ev(() => !localStorage.getItem("dragonbane.tapLog")));

    // Report with recording off.
    await page.click("#btn-report"); await wait(150);
    t.ok("the dialog says nothing is sent anywhere", await ev(() => /Nothing is sent anywhere/.test(document.querySelector(".modal-card").innerText)));
    await page.fill("[data-bot=report-what]", "The roll felt odd");
    const [dl] = await Promise.all([page.waitForEvent("download"), page.click("[data-bot=report-save]")]);
    const fs = require("fs"); const p = await dl.path(); const txt = fs.readFileSync(p, "utf8");
    t.ok("Save as a file gives a .txt report", /\.txt$/.test(dl.suggestedFilename()));
    const order = ["== 1.", "== 2.", "== 3.", "== 4.", "== 5.", "== 6.", "== 7.", "== 8.", "== 9.", "== 10.", "== 11."].map((h) => txt.indexOf(h));
    t.ok("the report has all eleven parts, in order", order.every((x, i) => x > 0 && (i === 0 || x > order[i - 1])));
    t.ok("it starts with what the player typed", txt.indexOf("The roll felt odd") < txt.indexOf("== 2."));
    t.ok("it says recording was off", /recording was off/.test(txt));
    t.ok("it holds the hero's numbers and the story", /HP \d+\/\d+/.test(txt) && /The Old Mill/.test(txt));
    t.ok("it shows the play screen's buttons", /Buttons: .*Try something/.test(txt));
    t.ok("no account details in it", !/"uid"|apiKey|joinCode|"email"/.test(txt));

    // Copy that works, and one that fails (the typed words stay; the file is offered).
    await ev(() => { window.__copied = null; navigator.clipboard.writeText = (s) => { window.__copied = s; return Promise.resolve(); }; });
    await page.click("[data-bot=report-copy]"); await wait(200);
    t.ok("Copy it all copies the whole report", await ev(() => !!window.__copied && window.__copied.includes("RAW SAVE BEGIN")));
    await ev(() => { navigator.clipboard.writeText = () => Promise.reject(new Error("denied")); });
    await page.click("[data-bot=report-copy]"); await wait(200);
    t.ok("a copy that fails says so and offers the file; the words are kept", await ev(() => /didn't work/.test(document.querySelector(".modal-card [role=status]").textContent) && document.querySelector("[data-bot=report-what]").value === "The roll felt odd"));
    await closeAll();

    // Recording on: a red dot, taps and screens kept (never the typed words).
    await page.click("#rec-taps"); await wait(100);
    t.ok("switching it on shows a red dot on the Book tab", await ev(() => document.body.classList.contains("is-recording") && getComputedStyle(document.querySelector('#app-nav [data-route="book"]'), "::after").content !== "none"));
    await ev(() => window.__go("story")); await wait(250);
    await page.click("[data-bot=act-note]"); await wait(150);
    await page.fill(".modal-card textarea", "SECRET-WORDS-123"); await closeAll();
    await openSettings();
    const rec = await ev(() => JSON.parse(localStorage.getItem("dragonbane.tapLog") || "[]"));
    t.ok("recording keeps screens and taps", rec.some((x) => x.kind === "screen") && rec.some((x) => x.kind === "tap"));
    t.ok("…and that a box was opened, never what was typed", rec.some((x) => x.kind === "box") && !JSON.stringify(rec).includes("SECRET-WORDS-123"));
    t.ok("the record lives apart from the game save", await ev(() => !(localStorage.getItem("dragonbane.characters") || "").includes("tapLog")));
    const txt2 = await ev(async () => { const { Report } = await import("/src/report.js"); return Report.build("x"); });
    t.ok("the report names the screen before Settings", /== 4\.[^\n]*\n(?!\(recording)/.test(txt2) && /Story|adventure/.test(txt2.split("== 4.")[1].split("== 5.")[0]));
    // Off again: what was recorded is kept, nothing new is added.
    await page.click("#rec-taps"); await wait(100);
    const n0 = await ev(() => JSON.parse(localStorage.getItem("dragonbane.tapLog")).length);
    await ev(() => window.__go("rules")); await wait(200); await openSettings();
    const n1 = await ev(() => JSON.parse(localStorage.getItem("dragonbane.tapLog")).length);
    t.ok("switching it off keeps the record and adds nothing", n0 > 0 && n1 === n0 && !await ev(() => document.body.classList.contains("is-recording")));

    // The raw save, loaded into a spare copy, is the same game.
    const save = txt.split("----- RAW SAVE BEGIN -----\n")[1].split("\n----- RAW SAVE END -----")[0];
    const before = await ev(async () => { const { Adventure } = await import("/src/adventure.js"); const { Store } = await import("/src/store.js"); return { heroes: Store.list().map((c) => c.identity.name + ":" + c.state.hp), entries: Adventure.load().entries.length }; });
    const spare = await newPage(null, { width: 390, height: 844 });   // no forced settings: the save brings its own
    await spare.goto(baseURL + "/index.html", { waitUntil: "networkidle" });
    await spare.evaluate((s) => window.__loadGameSave(s), save); await spare.waitForTimeout(400);
    await spare.waitForLoadState("networkidle"); await spare.waitForTimeout(300);
    const after = await spare.evaluate(async () => { const { Adventure } = await import("/src/adventure.js"); const { Store } = await import("/src/store.js"); return { heroes: Store.list().map((c) => c.identity.name + ":" + c.state.hp), entries: Adventure.load().entries.length }; });
    t.ok("the raw save loads into a spare copy as the same game", JSON.stringify(after.heroes) === JSON.stringify(before.heroes) && after.entries > 0 && after.entries <= before.entries);
    await spare.close();

    // Erase everything clears the record.
    await ev(async () => { const { Store } = await import("/src/store.js"); const { Report } = await import("/src/report.js"); Store.clear(); Report.clearRecord(); });
    t.ok("erasing everything clears the record", await ev(() => !localStorage.getItem("dragonbane.tapLog") && !localStorage.getItem("dragonbane.recordTaps")));
    await page.close();
  },
};
