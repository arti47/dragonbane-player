/* uxfix.js — guards the stuck points the UX bots found (2026-12-04, play-bots ux):
   1. After a roll, the dialog offers one clear way on: "Continue" (and "Written into your story"),
      not only ✕. From outside the story it reads "Continue the story →" and goes there.
   2. A hit leaves Roll Damage as the way on (no Continue competing with it), and can't be pushed
      (rules: only a failed roll can be pushed — the attack dialog used to offer it after a hit).
   3. The guided tour never covers an open dialog: it waits until the dialog closes.
   4. The Story prompt bar: a few choices up front, the rest behind More (Veteran sees all);
      New players get one plain hint line.
   5. The docked "Your turn" card hides on the Story feed (its fight card already shows the turn).
   6. A double tap's second half doesn't press what just appeared under the finger (ghostTap).
   8. Start a new story deletes the current story (confirm + Undo), heroes untouched.
   7. The UX-bot warnings: one main button on the sheet, finger-sized controls, trained skills first,
      plain words for game words at New level.
   Rules are unchanged: the same roll, push and damage code runs underneath. */
module.exports = {
  name: "uxfix",
  async run({ baseURL, newPage, t }) {
    const page = await newPage({ soloMode: true, level: "beginner" }, { width: 390, height: 844 }, { hasTouch: true });   // a phone: touch taps
    await page.goto(baseURL + "/index.html", { waitUntil: "networkidle" });
    await page.waitForTimeout(250);
    const ev = (f, a) => page.evaluate(f, a);
    const wait = (ms) => page.waitForTimeout(ms);
    const go = async (r) => { await ev((x) => window.__go(x), r); await wait(200); };

    const id = await ev(async () => { const { Wizard } = await import("/src/wizard.js"); const c = Wizard.quick(); window.activeCharacterId = c.id; return c.id; });
    await ev(async (cid) => { const { Sheet } = await import("/src/sheet.js"); Sheet.open(cid); }, id); await wait(300);

    // 7. Warning fixes (2026-12-04): one main button on the sheet, finger-sized steppers and marks,
    //    trained skills first in the picker, plain words for the dice words (New level only).
    const sh = await ev(() => { const p = document.querySelector("#screen [data-bot=sheet-play]"); const st = document.querySelector("#screen .hero-top .step"); const r = st && st.getBoundingClientRect(); return { play: !!p && p.classList.contains("btn") && !p.classList.contains("ghost"), step: r ? Math.round(Math.min(r.width, r.height)) : 0 }; });
    t.ok("sheet: a main 'Play — go to the story' button", sh.play, JSON.stringify(sh));
    t.ok("sheet: HP/WP −/+ are at least 40 px", sh.step >= 40, JSON.stringify(sh));
    await ev(async (cid) => { const { Action } = await import("/src/action.js"); const { Store } = await import("/src/store.js"); Action.rollPicker(Store.get(cid)); }, id); await wait(150);
    const pk = await ev(() => { const c = [...document.querySelectorAll(".modal-card")].pop(); return { q: /\?$/.test(c.querySelector("h3").textContent.trim()), firstAllTrained: [...c.querySelectorAll(":scope .modal-body > .dice-board > .db-tile")].every((b) => b.classList.contains("trained")), more: !!c.querySelector(".db-more") }; });
    t.ok("roll picker asks a question, trained skills up front, the rest folded (New)", pk.q && pk.firstAllTrained && pk.more, JSON.stringify(pk));
    await ev(() => [...document.querySelectorAll(".modal-card")].pop().querySelector(".db-tile").click()); await wait(150);
    const pw = await ev(() => { const l = document.querySelector(".modal-card .plain-words"); return l ? [...l.querySelectorAll(".gloss")].map((g) => g.textContent) : []; });
    t.ok("roll dialog: plain words for d20 / Bane / Boon (New)", ["d20", "Bane", "Boon"].every((w) => pw.includes(w)), JSON.stringify(pw));
    await ev(() => document.querySelectorAll(".modal-x").forEach((x) => x.click())); await wait(120);

    // 1. A skill roll from the sheet.
    await ev(async (cid) => { const { Roller } = await import("/src/roller.js"); const { Store } = await import("/src/store.js"); const c = Store.get(cid); const sk = Object.keys(c.skills).find((k) => c.skills[k].kind !== "magic") || Object.keys(c.skills)[0]; Roller.skill(cid, sk); }, id);
    await wait(150);
    t.ok("before the roll there is no Continue", await ev(() => !document.querySelector(".modal-card [data-bot=roll-continue]")));
    await ev(() => document.querySelector(".modal-card [data-bot=roll-go]").click()); await wait(200);
    const nx = await ev(() => { const b = document.querySelector(".modal-card [data-bot=roll-continue]"); const r = b && b.getBoundingClientRect(); return b ? { text: b.textContent.trim(), saved: /Written into your story/.test(document.querySelector(".modal-card .roll-next").textContent), onScreen: r.bottom <= innerHeight && r.top >= 0 } : null; });
    t.ok("after the roll: a Continue button", !!nx, JSON.stringify(nx));
    t.ok("…that says the roll is in the story", nx && nx.saved);
    t.ok("…visible without scrolling", nx && nx.onScreen, JSON.stringify(nx));
    t.ok(`from the sheet it leads back to the story (${nx && nx.text})`, !!nx && /^Continue (the story|without pushing) →$/.test(nx.text));   // a failed roll: "without pushing" (push comes first)
    await ev(() => document.querySelector(".modal-card [data-bot=roll-continue]").click()); await wait(300);
    t.ok("Continue closes the dialog and opens the Story feed", await ev(() => !document.querySelector(".modal-back") && document.querySelector("#screen").dataset.route === "adventure"));
    t.ok("…where the roll is written", await ev(() => /tries|holds true|pulls it off|falls short|fails|doesn't work|Dragon|Demon|legend|disaster/.test(document.querySelector(".adv-feed").textContent)));

    // On the story itself, it just says Continue.
    await ev(async (cid) => { const { Roller } = await import("/src/roller.js"); const { Store } = await import("/src/store.js"); const c = Store.get(cid); Roller.skill(cid, Object.keys(c.skills)[0]); }, id);
    await wait(120); await ev(() => document.querySelector(".modal-card [data-bot=roll-go]").click()); await wait(200);
    { const lb = await ev(() => document.querySelector(".modal-card [data-bot=roll-continue]").textContent.trim()); t.ok(`on the Story feed the button is plain Continue (${lb})`, /^Continue( without pushing)?$/.test(lb)); }
    // A push re-rolls: still exactly one Continue.
    const pushed = await ev(() => { const p = document.querySelector(".modal-card [data-bot=push]"); if (!p) return null; p.click(); return document.querySelectorAll(".modal-card [data-bot=roll-continue]").length; });
    if (pushed != null) t.eq("after a push there is still exactly one Continue", pushed, 1);
    await ev(() => document.querySelectorAll(".modal-x").forEach((x) => x.click())); await wait(150);

    // 2. A hit: Roll Damage is the way on.
    const hit = await ev(async (cid) => {
      const { Roller } = await import("/src/roller.js"); const { Store } = await import("/src/store.js"); const { DB } = await import("/src/core.js");
      const w = DB.weapons.find((x) => /broadsword/i.test(x.name)) || DB.weapons[0];
      Store.update(cid, (ch) => { ch.inventory.items.push({ name: w.name, weight: 1, equipped: true }); ch.skills[w.skill] = Object.assign(ch.skills[w.skill] || {}, { level: 18 }); });
      const orig = Math.random; Math.random = () => 0.05;      // roll a 2: a hit, not a Dragon
      try { Roller.heroWeaponAttack(cid, w.name); await new Promise((r) => setTimeout(r, 80)); document.querySelector(".modal-card .roll-go").click(); } finally { Math.random = orig; }
      await new Promise((r) => setTimeout(r, 120));
      const card = [...document.querySelectorAll(".modal-card")].pop();
      const dmgB = [...card.querySelectorAll("button")].find((b) => /Roll Damage/.test(b.textContent)); const enabled = !!dmgB && !dmgB.disabled; const cont0 = !!card.querySelector("[data-bot=roll-continue]"); if (dmgB) dmgB.click();
      const once = dmgB ? dmgB.disabled : null;
      await new Promise((r) => setTimeout(r, 60));
      const ap = card.querySelector("[data-bot=apply-damage]:not([disabled])");
      const after = ap ? !card.querySelector("[data-bot=roll-continue]") : !!card.querySelector("[data-bot=roll-continue]");
      return { once, after, push: !!card.querySelector("[data-bot=push]"), cont: cont0, dmg: enabled };
    }, id);
    t.ok("a hit: Roll Damage is offered, no Continue competing with it", hit.dmg && !hit.cont, JSON.stringify(hit));
    t.ok("a hit can't be pushed (only a failed roll can — rules)", !hit.push, JSON.stringify(hit));
    t.ok("…and its damage is rolled once (Roll Damage locks after rolling)", hit.once === true, JSON.stringify(hit));
    t.ok("…then the way on: Apply damage first, or Continue when there is no one to apply it to", hit.after === true, JSON.stringify(hit));
    await ev(() => document.querySelectorAll(".modal-x").forEach((x) => x.click())); await wait(150);

    // 3. The tour waits for an open dialog.
    await ev(async (cid) => { const { Sheet } = await import("/src/sheet.js"); Sheet.open(cid); }, id); await wait(250);
    await ev(async (cid) => { const { Roller } = await import("/src/roller.js"); const { Store } = await import("/src/store.js"); Roller.skill(cid, Object.keys(Store.get(cid).skills)[0]); }, id);
    await wait(100);
    await ev(async () => { const { Coach } = await import("/src/onboard.js"); Coach.show(0); });
    await wait(150);
    t.ok("tour: no bubble on top of an open dialog", await ev(() => !document.querySelector(".coach-bubble")));
    await ev(() => document.querySelectorAll(".modal-x").forEach((x) => x.click())); await wait(700);
    t.ok("tour: the bubble appears once the dialog closes", await ev(() => !!document.querySelector(".coach-bubble[aria-label]")));
    await ev(async () => { const { Coach } = await import("/src/onboard.js"); Coach.end(); });

    // 4. The prompt bar.
    await go("story");
    const bar = await ev(() => { const vis = [...document.querySelectorAll(".adv-bar .ab-chip")].filter((b) => b.getClientRects().length); return { n: vis.length, more: !!document.querySelector(".adv-bar [data-bot=act-more]"), hint: !!document.querySelector(".adv-bar .ab-hint"), labels: vis.map((b) => b.textContent.trim()) }; });
    t.ok("prompt bar: at most 6 choices up front, incl. More", bar.n <= 6 && bar.more, JSON.stringify(bar.labels));
    t.ok("prompt bar: a plain hint line for New players", bar.hint);
    await ev(() => document.querySelector(".adv-bar [data-bot=act-more]").click()); await wait(80);
    t.ok("More shows the rest (Travel, Rest…)", await ev(() => [...document.querySelectorAll(".adv-bar .ab-more .ab-chip")].filter((b) => b.getClientRects().length).some((b) => /Travel/.test(b.textContent))));
    await ev(async () => { const { Settings } = await import("/src/settings.js"); Settings.setLevel("expert"); window.__go("home"); }); await wait(100); await go("story");
    t.ok("Veteran: every choice up front, no More", await ev(() => !document.querySelector(".adv-bar [data-bot=act-more]") && !!document.querySelector(".adv-bar [data-act=travel]")));
    await ev(async () => { const { Settings } = await import("/src/settings.js"); Settings.setLevel("beginner"); });

    // 6. Ghost taps: the second half of a double tap doesn't press what just appeared under the finger.
    await ev(async () => {
      const { modal } = await import("/src/ui.js");
      const opener = document.createElement("button"); opener.id = "gt-open"; opener.textContent = "Open"; opener.style.cssText = "position:fixed;left:40px;top:300px;width:200px;height:60px;z-index:5";
      opener.onclick = () => { const m = modal("Ghost"); const b = document.createElement("button"); b.id = "gt-in"; b.textContent = "Inside"; b.style.cssText = "position:fixed;left:40px;top:300px;width:200px;height:60px;z-index:99999"; b.onclick = () => { window.__gt = (window.__gt || 0) + 1; }; m.body.appendChild(b); };
      document.body.appendChild(opener); window.__gt = 0;
    });
    // A finger's double tap (touch); a mouse is never held back.
    // (A mouse is never held back: the play bots' fast clicks, in npm test, depend on it.)
    await page.touchscreen.tap(140, 330); await wait(90); await page.touchscreen.tap(140, 330); await wait(150);
    t.eq("a finger's double tap: the second half is swallowed by the dialog it opened", await ev(() => window.__gt), 0);
    await wait(500); await page.touchscreen.tap(140, 330); await wait(100);
    t.eq("…a real tap a moment later works", await ev(() => window.__gt), 1);
    await ev(() => { document.querySelectorAll(".modal-x").forEach((x) => x.click()); document.getElementById("gt-open").remove(); }); await wait(120);

    // 8. Start a new story: deletes this story (after a confirm), keeps the heroes, offers Undo.
    await go("story");
    const before = await ev(async () => { const { Adventure } = await import("/src/adventure.js"); return Adventure.load().entries.length; });
    t.ok("a story exists before clearing", before > 0, String(before));
    t.ok("More holds 'Start a new story'", await ev(() => !!document.querySelector(".adv-bar [data-bot=act-newstory]")));
    await ev(() => document.querySelector(".adv-bar [data-bot=act-newstory]").click()); await wait(150);
    await ev(() => document.querySelector(".modal-card [data-bot=confirm-ok]").click()); await wait(250);
    const after = await ev(async (cid) => { const { Adventure } = await import("/src/adventure.js"); const { Store } = await import("/src/store.js"); const st = Adventure.load(); return { n: st.entries.length + st.scenes.length + st.sessions.length, hero: !!Store.get(cid), undo: !!document.querySelector(".undo-btn") }; }, id);
    t.ok("…the story is empty, the hero kept, Undo offered", after.n === 0 && after.hero && after.undo, JSON.stringify(after));
    await ev(() => document.querySelector(".undo-btn").click()); await wait(200);
    t.eq("Undo brings the story back", await ev(async () => { const { Adventure } = await import("/src/adventure.js"); return Adventure.load().entries.length; }), before);

    // 5. The turn dock hides on the Story feed.
    await ev(async (cid) => { const { Combat } = await import("/src/combat.js"); const { Store } = await import("/src/store.js"); const h = Store.get(cid);
      Combat.save({ round: 1, combatants: [{ id: "h1", name: h.identity.name, kind: "hero", charId: cid, init: 1, done: false, hp: h.state.hp, maxHp: h.state.hp, armor: 0 }, { id: "f1", name: "Goblin", kind: "npc", init: 2, done: false, hp: 5, maxHp: 5, armor: 0 }] });
      window.dispatchEvent(new Event("db:changed")); }, id);
    await go("home"); await wait(150);
    const off = await ev(() => { const d = document.querySelector("#turn-dock"); return d && !d.hidden; });
    await go("story"); await wait(150);
    t.ok("turn dock shows off the Story (beginner, my turn)", off);
    t.ok("…and hides on the Story feed, where the fight card shows the turn", await ev(() => { const d = document.querySelector("#turn-dock"); return !d || d.hidden; }));
  },
};
