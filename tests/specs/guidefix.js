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
  },
};
