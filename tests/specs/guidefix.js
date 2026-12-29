/* guidefix.js — fixes from the testing-guide checklist run (docs/TEST-REPORT-2026-12-29.md),
   each checked the way a player meets it: through the screen, with a reload where it matters. */
module.exports = {
  name: "guidefix",
  async run({ baseURL, newPage, t }) {
    const page = await newPage({ soloMode: true, level: "beginner" }, { width: 390, height: 844 });
    await page.addInitScript(() => { if (!localStorage.getItem("__gf")) { localStorage.setItem("__gf", "1"); localStorage.setItem("dragonbane.editMode", "0"); localStorage.setItem("dragonbane.coach", "done"); localStorage.setItem("dragonbane.onboardStep", "done"); } });
    await page.goto(baseURL + "/index.html", { waitUntil: "networkidle" });
    await page.waitForTimeout(300);
    const ev = (f, a) => page.evaluate(f, a);
    const wait = (ms) => page.waitForTimeout(ms);
    const closeAll = async () => { await ev(() => document.querySelectorAll(".modal-x").forEach((x) => x.click())); await wait(200); };
    const go = async (r) => { await closeAll(); await ev((x) => window.__go(x), r); await wait(350); };
    const pregen = async (name) => { await go("home"); await ev(() => document.querySelector("[data-bot=use-pregen]").click()); await wait(250); await ev((n) => [...document.querySelectorAll("[data-bot=pregen-card]")].find((c) => (c.dataset.botName || c.textContent).includes(n)).click(), name); await wait(500); };
    const place = () => ev(() => document.querySelector(".adv-scene .as-place")?.textContent || "");
    const continueCard = () => ev(() => document.querySelector("#screen .adv-continue")?.textContent.replace(/\s+/g, " ") || "");

    // 1 · A new hero starts with their own empty story (Solo, no hero picked yet).
    await pregen("Aodhan");
    await go("adventure");
    await ev(() => document.querySelector(".ab-chip[data-act='scene']").click()); await wait(300);
    await ev(() => { const x = document.querySelector("#adv-place"); x.value = "The Old Mill"; x.dispatchEvent(new Event("input", { bubbles: true })); const c = document.querySelector("[data-bot=scene-check]"); if (c && c.checked) c.click(); document.querySelector("#adv-scene-go").click(); });
    await wait(500); await closeAll();
    t.ok("first hero's scene is on Story", /The Old Mill/.test(await place()));
    await pregen("Orla");
    await go("home");
    t.ok("Heroes doesn't offer the new hero someone else's adventure", !/The Old Mill/.test(await continueCard()));
    await go("adventure");
    t.ok("the new hero's Story is empty (no other hero's scene)", !(await place()) && !!(await ev(() => document.querySelector(".adv-scene.empty, .ab-chip[data-act='scene']"))));
    t.ok("no line of the first hero's story shows", !(await ev(() => [...document.querySelectorAll(".adv-feed .ae")].some((e) => /Old Mill/.test(e.textContent)))));
    // The first hero's story is kept and comes back with them.
    await go("home"); await ev(() => [...document.querySelectorAll("[data-bot=hero-card]")].find((c) => /Aodhan/.test(c.textContent)).click()); await wait(400);
    await go("adventure");
    t.ok("the first hero's story is still theirs", /The Old Mill/.test(await place()));
    await page.reload({ waitUntil: "networkidle" }); await wait(400); await go("adventure");
    t.ok("…and after a reload", /The Old Mill/.test(await place()));
    await page.close();

    // 2 · A hero being built survives a reload: same step, same rolls (they can't be re-rolled).
    const p2 = await newPage({ soloMode: true, level: "beginner" }, { width: 390, height: 844 });
    await p2.addInitScript(() => { if (!localStorage.getItem("__gf")) { localStorage.setItem("__gf", "1"); localStorage.setItem("dragonbane.coach", "done"); localStorage.setItem("dragonbane.onboardStep", "done"); } });
    await p2.goto(baseURL + "/index.html", { waitUntil: "networkidle" }); await p2.waitForTimeout(300);
    const e2 = (f, a) => p2.evaluate(f, a), w2 = (ms) => p2.waitForTimeout(ms);
    const step = () => e2(() => document.querySelector("[data-bot=wizard]")?.dataset.botStep || null);
    const rolls = () => e2(() => JSON.parse(localStorage.getItem("dragonbane.wizardDraft") || "null")?.rolled?.join(",") || "");
    const shown = () => e2(() => document.querySelector("#wiz-body")?.innerText.replace(/\s+/g, " ") || "");
    await e2(() => document.querySelector("[data-bot=build-hero]").click()); await w2(300);
    await e2(() => [...document.querySelectorAll("#wiz-body button")].find((b) => /Roll/.test(b.textContent)).click()); await w2(1200);
    const r1 = await rolls(); const vals = r1.split(",");
    // assign as rolled (dropdown fallback), then Next to the kin step
    await e2(() => { const sels = [...document.querySelectorAll("#wiz-body select")]; sels.forEach((s, i) => { s.value = s.options[i + 1] ? s.options[i + 1].value : s.value; s.dispatchEvent(new Event("change", { bubbles: true })); }); });
    await w2(200); await e2(() => document.querySelector("[data-bot=wiz-next]").click()); await w2(300);
    const st1 = await step();
    t.ok("the wizard moved on with six rolled scores", vals.length === 6 && st1 && st1 !== "attributes");
    await p2.reload({ waitUntil: "networkidle" }); await w2(500);
    t.eq("after a reload the wizard is back at the same step", await step(), st1);
    t.eq("…with the same rolls", await rolls(), r1);
    // Leaving and pressing Build again asks; closing that question changes nothing.
    await e2(() => window.__go("rules")); await w2(300);
    await e2(() => window.__go("home")); await w2(300);
    await e2(() => document.querySelector("[data-bot=build-hero]").click()); await w2(300);
    t.ok("Build again asks whether to carry on", /Hero in progress/.test(await e2(() => document.querySelector(".modal-back")?.textContent || "")));
    await p2.keyboard.press("Escape"); await w2(300);
    t.ok("closing the question keeps the hero in progress", (await rolls()) === r1 && !(await step()));
    await e2(() => document.querySelector("[data-bot=build-hero]").click()); await w2(300);
    await e2(() => document.querySelector("[data-bot=confirm-ok]").click()); await w2(300);
    t.ok("Carry on returns to the same step and rolls", (await step()) === st1 && (await rolls()) === r1);
    // Discard clears it; a fresh Build starts at step 1 with no rolls.
    await e2(() => document.querySelector("#wiz-cancel").click()); await w2(250);
    await e2(() => document.querySelector("[data-bot=confirm-ok]").click()); await w2(300);
    t.ok("Discard clears the hero in progress", !(await e2(() => localStorage.getItem("dragonbane.wizardDraft"))));
    // Quick hero never asks and leaves no draft behind.
    await e2(() => document.querySelector("[data-bot=quick-hero]").click()); await w2(600);
    t.ok("Quick hero makes a hero and leaves no draft", !(await e2(() => localStorage.getItem("dragonbane.wizardDraft"))) && !!(await e2(() => document.querySelector("[data-bot=hero-stats]"))));
    await p2.close();

    // 3 · The scene check's answer is written at once: a reload before Keep going keeps it.
    const p3 = await newPage({ soloMode: true, level: "beginner" }, { width: 390, height: 844 });
    await p3.addInitScript(() => { if (!localStorage.getItem("__gf")) { localStorage.setItem("__gf", "1"); localStorage.setItem("dragonbane.editMode", "0"); localStorage.setItem("dragonbane.coach", "done"); localStorage.setItem("dragonbane.onboardStep", "done"); } });
    await p3.goto(baseURL + "/index.html", { waitUntil: "networkidle" }); await p3.waitForTimeout(300);
    const e3 = (f, a) => p3.evaluate(f, a), w3 = (ms) => p3.waitForTimeout(ms);
    await e3(() => window.__go("home")); await w3(300);
    await e3(() => document.querySelector("[data-bot=use-pregen]").click()); await w3(250);
    await e3(() => [...document.querySelectorAll("[data-bot=pregen-card]")].find((c) => /Aodhan/.test(c.dataset.botName || c.textContent)).click()); await w3(500);
    await e3(() => window.__go("adventure")); await w3(350);
    await e3(() => document.querySelector(".ab-chip[data-act='scene']").click()); await w3(300);
    await e3(async () => {
      const { Dice } = await import("/src/core.js"); const d = Dice.d; Dice.d = (n) => (n === 6 ? 2 : d.call(Dice, n));
      const set = (sel, v) => { const x = document.querySelector(sel); x.value = v; x.dispatchEvent(new Event("input", { bubbles: true })); };
      set("#adv-place", "The Ruined Tower"); set("#adv-expect", "Sneaking up the stairs unseen");
      document.querySelector("#adv-scene-go").click(); Dice.d = d;
    });
    await w3(500);
    t.ok("the oracle answers No (rolled 2)", (await e3(() => document.querySelector("[data-bot=scene-check-result]")?.dataset.botRoll)) === "2");
    await p3.reload({ waitUntil: "networkidle" }); await w3(500);
    await e3(() => window.__go("adventure")); await w3(400);
    const feed3 = await e3(() => document.querySelector(".adv-feed")?.textContent.replace(/\s+/g, " ") || "");
    t.ok("after a reload the oracle's No is in the story", /Does it go as expected\? → No/.test(feed3));
    t.ok("…with the words to change the scene", /Oracle · 1D6 2 · \S/.test(feed3));
    t.ok("the expectation is no longer shown as Now:", !(await e3(() => /Now:/.test(document.querySelector("[data-bot=scene-now]")?.textContent || ""))));
    t.ok("the scene card asks where the hero is now", /So where is [^?]*Aodhan[^?]* now\?/.test(await e3(() => document.querySelector("[data-bot=scene-now-edit]")?.textContent || "")));
    await p3.close();
  },
};
