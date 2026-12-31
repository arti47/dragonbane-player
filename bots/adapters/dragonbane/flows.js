/* Dragonbane flows — how a bot does each thing in this app, step by step through the
   screen map (taps and reads only). The session script in index.js strings these together. */
const ref = require("./referee");

const wait = (ctx, ms = 120) => ctx.page.waitForTimeout(ms);
const route = async (ctx) => ((await ctx.screen.read("screen")) || {}).route || "";
// A referee check for one rule of the rules table (counts toward rules coverage).
const report = async (ctx, bot, list, rule) => (rule ? ctx.verify(bot, rule, list) : Promise.all(list.map((f) => ctx.find(f.type, f.message, f.detail, bot))));
const stat = (ctx, k, n = 1) => { ctx.mem.stats = ctx.mem.stats || {}; ctx.mem.stats[k] = (ctx.mem.stats[k] || 0) + n; };

// ---- Getting around -----------------------------------------------------------
async function go(ctx, where) {
  const S = ctx.screen;
  await S.closeDialogs();
  if (where === "home") { await S.tap("nav-home"); await wait(ctx, 150); return; }
  if (where === "fight") { await S.tap("nav-party"); await wait(ctx, 150); return; }
  if (where === "about" || where === "rules") {
    if ((await route(ctx)) !== where) { await S.tap("nav-book"); await wait(ctx, 150); }
    if ((await route(ctx)) !== where && (await S.has(`mode-${where}`))) { await S.tap(`mode-${where}`); await wait(ctx, 150); }
    if ((await route(ctx)) !== where) await ctx.find("stall", `Could not reach the ${where} screen from the Book tab`);
    return;
  }
  if (where === "adventure" || where === "gm") {
    if ((await route(ctx)) !== where) { await S.tap("nav-story"); await wait(ctx, 150); }
    if ((await route(ctx)) !== where && (await S.has(`mode-${where}`))) { await S.tap(`mode-${where}`); await wait(ctx, 150); }
    if ((await route(ctx)) !== where) await ctx.find("stall", `Could not reach the ${where} screen from the Story tab`);
  }
}

// The story as it stands (newest last).
const feed = (ctx) => ctx.screen.all("feed-entry");
const lastEntry = async (ctx) => { const f = await feed(ctx); return f.length ? f[f.length - 1] : null; };

// Play as this bot's hero on the Adventure screen (pass-and-play: one device, many heroes).
async function asHero(ctx, bot) {
  const S = ctx.screen;
  if (!bot.mem.heroName) return false;
  await go(ctx, "adventure");
  const sel = await S.read("hero-select");
  if (!sel) { await ctx.find("stall", "No 'Playing as' picker on the Adventure screen", "", bot); return false; }
  const opt = (sel.options || []).find((o) => o.text === bot.mem.heroName);
  if (!opt) { await ctx.find("stall", `${bot.mem.heroName} is not in the 'Playing as' list`, (sel.options || []).map((o) => o.text).join(", "), bot); return false; }
  const changed = sel.value !== opt.value;
  if (changed) { await S.choose("hero-select", opt.value); await wait(ctx, 200); }
  // Solo mode, a story under way: "Play together or own story?" — a co-op table plays together
  // (Chaos sometimes opens its own story, which must not lose the party's).
  if (changed && (await S.waitFor("confirm-ok", null, 400))) {
    const own = (ctx.style(bot) || {}).chaos && ctx.rng.chance(0.15);
    await S.tap(own ? "confirm-cancel" : "confirm-ok"); await wait(ctx, 250);
    ctx.log(bot, own ? "opens their own story" : "joins the party's story");
    if (own) { bot.mem.ownStory = true; ctx.mem.feedSeen = 0; }
  }
  // Solo mode, a party hero: "Play the party hero or make a solo copy?" — play the party hero.
  if (changed && (await S.waitFor("party-hero-shared", null, 300))) { await S.tap("party-hero-shared"); await wait(ctx, 300); ctx.log(bot, "plays the party hero (synced)"); }
  if (await S.has("dialog")) await S.closeDialogs();
  const v = await S.read("hero-vitals");
  if (!v || v.name !== bot.mem.heroName) await ctx.find("stall", `Chose ${bot.mem.heroName} but the feed shows ${v ? v.name : "no hero"}`, "", bot);
  bot.mem.heroId = opt.value;
  return true;
}

// ---- Heroes -----------------------------------------------------------------
async function heroNames(ctx) { await go(ctx, "home"); return (await ctx.screen.all("hero-card")).map((h) => h.name); }

async function makeHero(ctx, bot, how) {
  const S = ctx.screen, r = ctx.rng, hints = ctx.adapter.styleHints[bot.style] || {};
  const before = new Set(await heroNames(ctx));
  if (how === "quick") await ctx.need(bot, "quick-hero", null, "Make a hero:");
  else if (how === "pregen") {
    await ctx.need(bot, "use-pregen", null, "Make a hero:");
    const cards = await S.all("pregen-card");
    const fit = cards.filter((c) => (hints.professions || []).includes(c.profession));
    const taken = new Set(ctx.bots.map((b) => b.mem.pregen).filter(Boolean));
    const pickC = r.pick(fit.filter((c) => !taken.has(c.name))) || r.pick(cards.filter((c) => !taken.has(c.name))) || r.pick(cards);
    if (!pickC) { await ctx.find("stall", "No pre-made heroes to choose", "", bot); return false; }
    bot.mem.pregen = pickC.name;
    await S.tap("pregen-card", { where: { name: pickC.name } });
  } else {
    await ctx.need(bot, "build-hero", null, "Make a hero:");
    if (!(await wizard(ctx, bot))) return false;
  }
  await wait(ctx, 250);
  const after = await heroNames(ctx);
  const fresh = after.filter((n) => !before.has(n));
  if (!fresh.length) { await ctx.find("stall", `Making a hero (${how}) did not add one to the Heroes list`, "", bot); return false; }
  bot.mem.rested = {}; // a new hero has used no rests
  bot.mem.heroName = fresh[fresh.length - 1]; bot.mem.madeBy = { quick: "Quick hero", pregen: "Pre-made", build: "Wizard" }[how];
  ctx.log(bot, `made ${bot.mem.heroName} (${bot.mem.madeBy})`);
  stat(ctx, "heroes made");
  return true;
}

// Walk the creation wizard like a player: roll, assign by style, pick, Next — reading the
// app's own validation toasts when a step is not finished.
async function wizard(ctx, bot) {
  const S = ctx.screen, r = ctx.rng, hints = ctx.adapter.styleHints[bot.style] || {};
  let lastStep = null, same = 0;
  for (let guard = 0; guard < 40; guard++) {
    const w = await S.read("wizard");
    if (!w) return (await route(ctx)) === "sheet";
    const step = w.step;
    same = step === lastStep ? same + 1 : 0; lastStep = step;
    if (same >= 3) { await ctx.find("stall", `Wizard stuck on the "${step}" step`, ((await S.toasts()).pop() || {}).text || "", bot); return false; }
    if (step === "attributes" && same === 0) {
      await S.tap("wiz-roll"); await wait(ctx, 80);
      const vals = (await S.all("wiz-rolled")).map((x) => ({ i: x.i, v: Number(x.value) })).sort((a, b) => b.v - a.v);
      const order = hints.attrOrder || r.shuffle(["STR", "CON", "AGL", "INT", "WIL", "CHA"]);
      for (let k = 0; k < order.length && k < vals.length; k++) { await S.tap("wiz-rolled", { where: { i: vals[k].i } }); await S.tap("wiz-slot", { where: { attr: order[k] } }); }
    } else if (["kin", "profession", "age"].includes(step)) {
      const cards = await S.all("wiz-card", { group: step });
      const pref = step === "profession" ? cards.filter((c) => (hints.professions || []).includes(c.key)) : [];
      const c = r.pick(pref.length ? pref : cards);
      if (c) await S.tap("wiz-card", { where: { group: step, key: c.key } });
      if (step === "profession") { const sch = await S.all("wiz-card", { group: "school" }); if (sch.length) await S.tap("wiz-card", { where: { group: "school", key: r.pick(sch).key } }); }
    } else if (step === "skills") {
      for (let k = 0; k < 30; k++) {
        const cnt = await S.read("wiz-skill-count"); if (!cnt) break;
        const total = +cnt.total, need = +cnt.need, prof = +cnt.prof;
        if (total === need && prof >= 6) break;
        const chips = await S.all("wiz-skill");
        let c;
        if (total > need) c = r.pick(chips.filter((x) => x.on && !x.locked && (prof > 6 || !x.prof)));
        else if (prof < 6) c = r.pick(chips.filter((x) => !x.on && x.prof));
        else c = r.pick(chips.filter((x) => !x.on));
        if (!c) break;
        await S.tap("wiz-skill", { where: { name: c.name } });
      }
    } else if (step === "heroic") {
      const cards = (await S.all("wiz-card", { group: "heroic" })).filter((c) => !c.sel);
      if (cards.length && same === 0) await S.tap("wiz-card", { where: { group: "heroic", key: r.pick(cards).key } });
      else if (cards.length) await S.tap("wiz-card", { where: { group: "heroic", key: cards[0].key } }); // a second pick when the cap is 2 (Solo)
    } else if (step === "magic" && same === 0) {
      // Pick up to each bucket's cap (3 tricks, 3 spells); the app refuses an extra pick with a toast.
      for (const bucket of ["tricks", "known"]) {
        const chips = r.shuffle(await S.all("wiz-spell", { bucket }));
        const cap = chips.length ? +chips[0].max : 0;
        for (const c of chips.slice(0, cap)) await S.tap("wiz-spell", { where: { bucket, name: c.name } });
      }
    } else if (step === "gear") await S.tap("wiz-gear-roll");
    else if (step === "details") await S.tap("wiz-name-roll");
    await S.tap("wiz-next"); await wait(ctx, 120);
  }
  await ctx.find("stall", "The wizard never finished", "", bot);
  return false;
}

// ---- Dice ---------------------------------------------------------------------
// Throw the dice in the open roll dialog; check the result; maybe push a failure.
async function rollDialog(ctx, bot, { pushable = true, label = "roll" } = {}) {
  const S = ctx.screen, r = ctx.rng, st = ctx.style(bot) || {};
  if (!(await S.waitFor("roll-go", null, 1500))) { await ctx.find("stall", `No roll button in the ${label} dialog`, "", bot); return null; }
  if (st.chaos && r.chance(st.chaos)) { await S.tap(r.chance(0.5) ? "boon" : "bane", { timeout: 200 }); }
  const before = await lastEntry(ctx);
  await S.tap("roll-go"); await wait(ctx, 120);
  let res = await S.read("roll-result");
  if (!res) {
    // A refusal the app explains (e.g. not enough WP to cast) is the rules, not a stall.
    const why = await S.read("roll-refused");
    if (why) { ctx.log(bot, `refused: ${why.text}`); return null; }
    await ctx.find("stall", `Pressed Roll in the ${label} dialog but no result appeared`, "", bot); return null;
  }
  await report(ctx, bot, ref.roll(res), "roll-under");
  stat(ctx, "rolls");
  if (res.outcome === "dragon") stat(ctx, "Dragons"); if (res.outcome === "demon") stat(ctx, "Demons");
  const pushes = await S.all("push");
  if (res.outcome === "bad" && pushable && pushes.length && r.chance(st.push ?? 0.3)) {
    const p = r.pick(pushes);
    await S.tap("push", { where: { cond: p.cond } }); await wait(ctx, 150);
    // The pushed roll replaces the first result; the push choices go away.
    const again = await S.read("roll-result");
    if (!again || (await S.has("push"))) await ctx.find("stall", `Pushed (${p.cond}) but no second roll appeared`, "", bot);
    else { res = again; await report(ctx, bot, ref.roll(res), "roll-under"); stat(ctx, "pushes"); }
  }
  bot.mem.lastRollBefore = before;
  return res;
}

// After a roll closes, the story must have a new line for it.
async function rollWritten(ctx, bot, kinds, what) {
  const before = bot.mem.lastRollBefore;
  const after = await lastEntry(ctx);
  const ok = after && (!before || after.text !== before.text) && (await feed(ctx)).slice(-6).some((e) => kinds.includes(e.kind));
  if (!ok) await ctx.find("invariant", `A ${what} was not written into the story`, after ? `last line: ${after.text.slice(0, 80)}` : "the feed is empty", bot);
}

// ---- Feed actions ---------------------------------------------------------------
async function trySkill(ctx, bot) {
  const S = ctx.screen, r = ctx.rng;
  if (!(await ctx.need(bot, "act-try", null, "Try something:"))) return;
  const tiles = await S.all("skill-tile");
  if (!tiles.length) { await ctx.find("stall", "Try something opened no skills", "", bot); return; }
  // Players lean on trained skills; chaos takes anything.
  const t = (ctx.style(bot) || {}).chaos ? r.pick(tiles) : r.weighted(tiles.map((x) => [x, +x.level]))[0];
  await S.tap("skill-tile", { where: { name: t.name } });
  const res = await rollDialog(ctx, bot, { label: t.name });
  if (res && +String(res.target).replace(/\D/g, "") !== +t.level && !t.baned) await ctx.find("consistency", `${t.name} tile shows ${t.level} but the roll was against ${res.target}`, "", bot);
  await S.closeDialogs(); await wait(ctx, 150);
  if (res) await rollWritten(ctx, bot, ["roll"], `${t.name} roll`);
}

// The Story prompt bar keeps a few choices up front and the rest behind More: open it when closed.
async function more(ctx) { const S = ctx.screen; if (await S.has("act-more", { open: "0" })) { await S.tap("act-more", { open: "0" }); await wait(ctx, 80); } }

async function oracle(ctx, bot) {
  const S = ctx.screen, r = ctx.rng;
  if (!(await S.has("act-ask"))) return;
  await S.tap("act-ask");
  const before = (await feed(ctx)).length;
  const q = r.pick(["Is the door locked?", "Is anyone watching?", "Does the bridge hold?", "Is the treasure here?", "Do we hear something?"]);
  await S.type("oracle-q", q);
  const likes = await S.all("oracle-like"); if (likes.length) await S.tap("oracle-like", { where: { like: r.pick(likes).like } });
  if (!(await ctx.need(bot, "oracle-ask", null, "Ask the oracle:"))) return;
  await wait(ctx, 100);
  if (!(await S.has("oracle-answer"))) await ctx.find("stall", "Asked the oracle but no answer appeared", "", bot);
  if (r.chance(0.5) && (await S.has("oracle-continue"))) {   // the way on: say what happens, Continue
    if (await S.has("oracle-what")) await S.type("oracle-what", r.pick(["We move on.", "Quiet again."]));
    await S.tap("oracle-continue");
  }
  await S.closeDialogs(); await wait(ctx, 120);
  const after = await feed(ctx);
  if (!after.slice(-3).some((e) => e.kind === "oracle" && e.text.includes(q.replace("?", "")))) await ctx.find("invariant", "The oracle's answer did not land in the story with the question", `${before} → ${after.length} lines`, bot);
  stat(ctx, "oracle questions");
}

async function inspire(ctx, bot) {
  const S = ctx.screen;
  await more(ctx);
  if (!(await S.has("act-inspire"))) return;
  await S.tap("act-inspire");
  await ctx.need(bot, "inspire-roll", null, "Surprise me:");
  if (ctx.rng.chance(0.5) && (await S.has("inspire-continue"))) {   // turn the words into what happens, Continue
    if (await S.has("inspire-what")) await S.type("inspire-what", `${bot.mem.heroName || bot.name} spots something odd.`);
    await S.tap("inspire-continue"); await wait(ctx, 100);
  }
  await S.closeDialogs(); await wait(ctx, 100);
}

async function note(ctx, bot) {
  const S = ctx.screen;
  if (!(await ctx.need(bot, "act-note", null, "Write a note:"))) return;
  const text = `${bot.mem.heroName || bot.name} ${ctx.rng.pick(["checks the map", "listens at the door", "lights a torch", "hums an old song", "counts the coins"])}.`;
  await S.type("note-text", text); await S.tap("note-go"); await wait(ctx, 120);
  // Others may write at the same moment (a phone each): the note must be among the newest lines.
  if (!(await feed(ctx)).slice(-20).some((e) => e.text.includes(text))) await ctx.find("invariant", "A written note did not appear in the story", "", bot);
}

async function quest(ctx, bot) {
  const S = ctx.screen, r = ctx.rng;
  if (!(await ctx.need(bot, "chip-quests", null, "Open quests:"))) return;
  const open = (await S.all("quest-toggle")).filter((q) => !q.done);
  if (open.length && r.chance(0.5)) { await S.tap("quest-toggle", { where: { done: "" } }); stat(ctx, "quests resolved"); }
  else { await S.type("quest-input", r.pick(["Find the lost scout", "Who lit the beacon?", "Recover the stolen relic", "Learn the troll's name"])); await S.tap("quest-add"); stat(ctx, "quests opened"); }
  await S.closeDialogs(); await wait(ctx, 100);
}

async function npc(ctx, bot) {
  const S = ctx.screen, r = ctx.rng;
  if (!(await ctx.need(bot, "chip-npcs", null, "Open people:"))) return;
  await S.type("npc-name", r.pick(["Old Marta", "Brother Ivo", "Kesk the trader", "Lady Ysolde", "Grim Tobber"]));
  await S.type("npc-note", r.pick(["ferry-woman", "knows the pass", "owes us money", ""]));
  await S.tap("npc-add"); await S.closeDialogs(); await wait(ctx, 100);
}

// Rest: the picker must grey out a round / stretch rest already used this shift.
async function rest(ctx, bot, kind) {
  const S = ctx.screen, r = ctx.rng;
  await more(ctx);
  if (!(await ctx.need(bot, "act-rest", null, "Rest:"))) return;
  const clock = await S.read("clock"); const idx = +clock.day * 4 + +clock.shift;
  const who = ((await S.read("hero-vitals")) || {}).name || "?";
  const used = bot.mem.rested || (bot.mem.rested = {});
  for (const k of ["round", "stretch"]) {
    const b = await S.read(`rest-${k}`);
    if (!b) { await ctx.find("stall", `No ${k} rest in the rest picker`, "", bot); continue; }
    const shouldBeUsed = used[k] === idx;
    await ctx.verify(bot, "rest-once-per-shift", [
      ...(shouldBeUsed && !b.disabled ? [{ message: `${k} rest offered twice in the same shift`, detail: `${who} · day ${clock.day} shift ${clock.shift}` }] : []),
      ...(!shouldBeUsed && b.disabled ? [{ message: `${k} rest greyed out though not used this shift`, detail: `${who} · day ${clock.day} shift ${clock.shift}` }] : []),
    ]);
  }
  let pickK = kind;
  if (!pickK) { const free = []; for (const k of ["round", "stretch"]) { const b = await S.read(`rest-${k}`); if (b && !b.disabled) free.push(k); } pickK = r.pick(free) || "shift"; }
  const vBefore = await S.read("hero-vitals");
  await S.tap(`rest-${pickK}`); await wait(ctx, 150);
  // A rest that would heal nothing asks first: the bot rests anyway.
  if (await S.waitFor("confirm-ok", null, 300)) { await S.tap("confirm-ok"); await wait(ctx, 150); }
  if (pickK === "stretch") {
    if (await S.waitFor("stretch-go", null, 800)) {
      if (r.chance(0.3)) await S.check("stretch-assist", true);
      await S.tap("stretch-go"); await wait(ctx, 100);
      const conds = await S.all("recover-cond"); if (conds.length) await S.tap("recover-cond", { where: { cond: conds[0].cond } });
    } else await ctx.find("stall", "Stretch rest picked but its dialog did not open", "", bot);
  }
  await S.closeDialogs(); await wait(ctx, 150);
  const vAfter = await S.read("hero-vitals");
  if (vBefore && vAfter && pickK === "shift") await ctx.verify(bot, "shift-rest-full", +vAfter.hp !== +vAfter.hpmax || +vAfter.wp !== +vAfter.wpmax ? [{ message: "A shift rest should restore full HP and WP", detail: `HP ${vAfter.hp}/${vAfter.hpmax} WP ${vAfter.wp}/${vAfter.wpmax}` }] : []);
  // A shift rest is a whole shift: this hero's round and stretch rests come back.
  if (pickK === "shift") bot.mem.rested = {}; else used[pickK] = idx;
  const c2 = await S.read("clock"); bot.mem.clockSeen = c2;
  stat(ctx, "rests");
  ctx.log(bot, `${pickK} rest`);
}

// Pass a shift on the clock (leader). Every bot's once-per-shift memory resets.
async function passShift(ctx, bot, via = "clock") {
  const S = ctx.screen;
  const before = await S.read("clock");
  if (via === "travel") { await more(ctx); if (!(await ctx.need(bot, "act-travel", null, "Travel:"))) return; await ctx.need(bot, "travel-shift", null, "Travel one shift:"); }
  else { await S.tap("clock"); await ctx.need(bot, "pass-shift", null, "Pass a shift:"); }
  await S.closeDialogs(); await wait(ctx, 150);
  const after = await S.read("clock");
  await report(ctx, bot, ref.clock(before, after), "shift-clock");
  stat(ctx, "shifts passed");
}

async function startScene(ctx, bot, n) {
  const S = ctx.screen, r = ctx.rng;
  // A dying hero between scenes: the story bar leads with Death roll and no Start scene (Rulebook: roll each turn until saved or dead).
  for (let k = 0; k < 8 && (await S.has("act-death")); k++) {
    await S.tap("act-death"); await wait(ctx, 150);
    await rollDialog(ctx, bot, { pushable: false, label: "death roll" });
    const res = await S.read("death-result");
    if (res && res.dead) { bot.mem.dead = true; stat(ctx, "heroes died"); }
    stat(ctx, "death rolls"); await S.closeDialogs(); await wait(ctx, 150);
  }
  const name = (await S.has("act-scene")) ? "act-scene" : "start-scene";
  if (!(await ctx.need(bot, name, null, "Start a scene:"))) return;
  const place = r.pick(["The Ruined Watchtower", "Deepfall Mine", "The Misted Ford", "Old Mill Road", "The Sunken Chapel", "Ravens' Hollow", "The Toll Bridge"]) + (n > 6 ? ` ${n}` : "");
  await S.type("scene-place", place);
  if (await S.has("scene-spark")) { if (r.chance(0.6)) await S.tap("scene-spark"); }
  else await S.type("scene-hook", r.pick(["Find the missing scout", "Bandits on the road", "A strange light at night"]));
  if (r.chance(0.3)) await S.check("scene-pass", true);
  if (r.chance(0.4) && (await S.has("scene-expect"))) await S.type("scene-expect", r.pick(["Watching from the treeline", "At the door, listening", "Walking in openly"]));
  await S.tap("scene-go"); await wait(ctx, 150);
  // The guided scene check (oracle: does it go as expected?) — keep the moment and go on.
  if (await S.waitFor("scene-moment-go", null, 600)) { await S.tap("scene-moment-go"); await wait(ctx, 150); }
  const sc = await S.read("scene");
  if (!sc || sc.place !== place) await ctx.find("stall", `Started a scene at ${place} but the banner shows ${sc ? sc.place : "nothing"}`, "", bot);
  stat(ctx, "scenes");
}

async function endScene(ctx, bot) {
  const S = ctx.screen;
  if (!(await S.has("end-scene"))) return;
  await S.tap("end-scene");
  if (await S.waitFor("prompt-ok", null, 800)) { await S.type("prompt-input", "We move on."); await S.tap("prompt-ok"); }
  await wait(ctx, 150);
  const f = await feed(ctx);
  if (!f.slice(-3).some((e) => e.kind === "sceneEnd")) await ctx.find("invariant", "Ending a scene wrote no scene-end card", "", bot);
}

// ---- The fight --------------------------------------------------------------------
async function startFight(ctx, bot) {
  const S = ctx.screen, r = ctx.rng;
  if (!(await ctx.need(bot, "act-fight", null, "Fight:"))) return false;
  const sel = await S.read("foe-select");
  if (!sel) { await ctx.find("stall", "Fight opened no foe picker", "", bot); return false; }
  // Foes a starting party can face: NPCs/animals with modest HP (more players → tougher).
  const players = ctx.bots.filter((b) => b.role === "player").length;
  const opts = sel.options.filter((o) => o.value && /^npc:/.test(o.value)).map((o) => ({ ...o, hp: +((o.text.match(/HP (\d+)/) || [])[1] || 99) })).filter((o) => o.hp <= 6 + players * 4);
  const foe = r.pick(opts) || sel.options.find((o) => o.value);
  await S.choose("foe-select", foe.value); await S.tap("fight-go"); await wait(ctx, 300);
  if (!(await S.has("fight-card"))) { await ctx.find("stall", `Started a fight with ${foe.text} but no fight card appeared`, "", bot); return false; }
  ctx.log(bot, `fight: ${foe.text}`); stat(ctx, "fights");
  return true;
}

const fighters = (ctx) => ctx.screen.all("fighter");

// Apply damage in an open damage box: choose a target on the other side, check armor + HP.
async function applyDamage(ctx, bot, wantKind) {
  const S = ctx.screen, r = ctx.rng;
  const box = await S.read("damage-applier"); if (!box) return;
  const sel = await S.read("damage-target"); if (!sel || !sel.options.length) return;
  const side = sel.options.filter((o) => (wantKind === "hero" ? o.kind === "hero" : o.kind !== "hero"));
  const o = r.pick(side) || sel.options[0];
  await S.choose("damage-target", o.value);
  const ign = await S.read("ignore-armor");
  const fBefore = (await fighters(ctx)).find((f) => f.id === o.value);
  await S.tap("apply-damage"); await wait(ctx, 200);
  const btn = (await S.all("apply-damage", null)).pop() || (await S.read("apply-damage"));
  const fAfter = (await fighters(ctx)).find((f) => f.id === o.value);
  await report(ctx, bot, ref.damage({ raw: +box.raw, armor: +o.armor, ignore: !!(ign && ign.checked), kind: o.kind, before: fBefore ? ref.num(fBefore.hp) : null, after: fAfter ? ref.num(fAfter.hp) : null, appliedNet: btn && btn.net != null ? +btn.net : null }), "armor-damage");
  if (o.kind === "hero" && fBefore && ref.num(fBefore.hp) <= 0) await ctx.verify(bot, "zero-hp-damage", []);   // (its findings are reported with the damage check above)
  stat(ctx, "blows landed");
  if (fAfter && +fAfter.hp <= 0 && o.kind !== "hero") stat(ctx, "foes down");
}

async function heroTurn(ctx, cur) {
  const S = ctx.screen, r = ctx.rng;
  const bot = ctx.bots.find((b) => b.mem.heroName === cur.name.replace(/ \(Turn 2\)$/, "")) || ctx.bots.find((b) => b.role === "player");
  if (+cur.hp <= 0) return deathRoll(ctx, bot);
  const avail = [];
  for (const [k, tag] of [["attack", "turn-attack"], ["cast", "turn-cast"], ["move", "turn-move"], ["other", "turn-other"]]) { const b = await S.read(tag); if (b && !b.disabled) avail.push(k); }
  if (!avail.length) { await ctx.find("stall", `${cur.name}'s turn shows no Attack/Cast/Move/Other`, "", bot); return; }
  const intent = ctx.intent(bot, avail);
  await ctx.act(bot, `turn: ${intent}`, async () => {
    await S.tap(`turn-${intent}`); await wait(ctx, 150);
    if (await S.has("pick-row")) { const rows = await S.all("pick-row"); const row = intent === "other" ? (rows.find((x) => /Dodge|Parry/.test(x.name)) || r.pick(rows)) : r.pick(rows); await S.tap("pick-row", { where: { name: row.name } }); await wait(ctx, 150); }
    if (intent === "cast" && (await S.has("cast-trick"))) {
      // A magic trick: 1 WP, no roll (rules) — unless metal or empty WP greys it out.
      const t = await S.read("cast-trick");
      if (t.disabled) ctx.log(bot, "trick greyed out (metal or no WP)"); else { await S.tap("cast-trick"); stat(ctx, "tricks cast"); }
    } else if (intent === "cast" && (await S.has("roll-go")) && (await S.read("roll-go")).disabled) {
      ctx.log(bot, "cast greyed out (metal or not enough WP)");
    } else if (intent === "attack" || intent === "cast" || (intent === "other" && (await S.has("roll-go")))) {
      const res = await rollDialog(ctx, bot, { label: intent });
      if (res && intent === "attack" && (await S.has("roll-damage"))) {
        const crit = await S.all("crit-choice"); if (crit.length) await S.tap("crit-choice", { where: { mode: r.pick(crit).mode } });
        const d = await S.read("roll-damage");
        if (d && !d.disabled) { await S.tap("roll-damage"); await wait(ctx, 120); await applyDamage(ctx, bot, "foe"); }
      }
    }
    await S.closeDialogs(); await wait(ctx, 150);
    const still = (await fighters(ctx)).find((f) => f.now && f.id === cur.id);
    if (still && (await S.has("end-turn"))) await S.tap("end-turn");
    await wait(ctx, 120);
  });
}

async function foeTurn(ctx, leader, cur) {
  const S = ctx.screen;
  await ctx.act(leader, `${cur.name} acts`, async () => {
    if (+cur.hp > 0 && (await S.has("foe-attack"))) {
      await S.tap("foe-attack"); await wait(ctx, 150);
      if (await S.has("roll-go")) {
        const res = await rollDialog(ctx, leader, { pushable: false, label: `${cur.name}'s attack` });
        const d = await S.read("roll-damage");
        if (res && d && !d.disabled) { await S.tap("roll-damage"); await wait(ctx, 120); }
      }
      for (let k = 0; k < 4 && (await S.has("apply-damage")); k++) {
        const boxes = await S.all("apply-damage"); const open = boxes.filter((b) => !b.disabled);
        if (!open.length) break;
        await applyDamage(ctx, leader, "hero");
      }
    }
    await S.closeDialogs(); await wait(ctx, 150);
    const still = (await fighters(ctx)).find((f) => f.now && f.id === cur.id);
    if (still && (await S.has("next-turn"))) await S.tap("next-turn");
    await wait(ctx, 120);
  });
}

async function deathRoll(ctx, bot) {
  const S = ctx.screen;
  await ctx.act(bot, "death roll", async () => {
    if (!(await S.waitFor("death-roll", null, 1000))) { await ctx.find("stall", "A dying hero's turn offers no death roll", "", bot); return; }
    const before = (await fighters(ctx)).find((f) => f.now);
    await S.tap("death-roll"); await wait(ctx, 150);
    const tally = await S.read("death-tally");
    await rollDialog(ctx, bot, { pushable: false, label: "death roll" });
    const res = await S.read("death-result");
    await report(ctx, bot, ref.death(tally, res), "death-rolls");
    if (res && res.dead) { bot.mem.dead = true; stat(ctx, "heroes died"); ctx.log(bot, `${bot.mem.heroName} died`); }
    stat(ctx, "death rolls");
    await S.closeDialogs(); await wait(ctx, 150);
    const cur = (await fighters(ctx)).find((f) => f.now);
    if (cur && before && cur.id === before.id && cur.name.replace(/ \(Turn 2\)$/, "") === bot.mem.heroName && (await S.has("end-turn"))) await S.tap("end-turn");   // the death roll ends the turn itself; only an older card still waits   // (Army of One: the second card reads "X (Turn 2)")
  });
}

async function runFight(ctx, leader, maxTurns) {
  const r = await runFight0(ctx, leader, maxTurns);
  await noticeDeaths(ctx);
  return r;
}
async function runFight0(ctx, leader, maxTurns) {
  const S = ctx.screen;
  let sig = "", still = 0;
  for (let k = 0; k < maxTurns; k++) {
    await wait(ctx, 60); // let the card settle after the last change
    let card = await S.read("fight-card");
    if (!card) {
      // Not on screen right now: make sure we are on the feed before calling the fight over.
      const where = await route(ctx);
      if (where !== "adventure") { ctx.log(leader, `fight card not visible (on ${where}) — back to the story`); await go(ctx, "adventure"); }
      if (await S.waitFor("fight-card", null, 700)) card = await S.read("fight-card"); else return true;
    }
    const fs = await fighters(ctx);
    const cur = fs.find((f) => f.now);
    const s2 = JSON.stringify([card.round, cur && cur.id, fs.map((f) => [f.hp, f.done])]);
    still = s2 === sig ? still + 1 : 0; sig = s2;
    if (still >= 3) { await ctx.find("stall", cur ? `The fight is stuck on ${cur.name}'s turn` : `Round ${card.round}: everyone has acted and the fight card offers no way on`, fs.map((f) => `${f.name} hp ${f.hp}${f.done ? " done" : ""}`).join(" · "), leader); break; }
    if (!cur) { await ctx.act(leader, "fight: everyone has acted", async () => { if (await S.has("next-round")) await S.tap("next-round"); else if (await S.has("next-turn")) await S.tap("next-turn"); await wait(ctx, 150); }); continue; }
    if (cur.kind === "hero") await heroTurn(ctx, cur); else await foeTurn(ctx, leader, cur);
  }
  if (await S.waitFor("fight-card", null, 500)) {
    await ctx.act(leader, "end fight", async () => { await S.tap("end-fight"); if (await S.waitFor("confirm-ok", null, 800)) await S.tap("confirm-ok"); await wait(ctx, 300); });
  }
  await wait(ctx, 900);
  const f = await feed(ctx);
  if (!f.slice(-12).some((e) => e.kind === "fightEnd")) await ctx.find("invariant", "The fight ended without a summary card in the story", "", leader);
  return true;
}
// A hero can die without a death roll of their own (blows taken while dying count as failures):
// the story bar says so — a dead hero gets a replacement at the next session.
async function noticeDeaths(ctx) {
  const S = ctx.screen;
  for (const p of ctx.bots.filter((b) => b.role === "player" && !b.mem.dead && b.mem.heroName)) {
    if ((await asHero(ctx, p)) && (await S.has("hero-dead"))) { p.mem.dead = true; stat(ctx, "heroes died"); ctx.log(p, `${p.mem.heroName} died`); }
  }
}

// ---- Advancement --------------------------------------------------------------------
// One hero's advancement dialogs: questions + marks (or 5 mission marks), the results, a free ability.
async function advanceOne(ctx, bot) {
  const S = ctx.screen, r = ctx.rng;
  let ran = false;
  for (let k = 0; k < 8; k++) {
    if (await S.has("adv-go")) {
      if (await S.has("adv-question")) { const qs = await S.all("adv-question"); for (let i = 0; i < qs.length; i++) if (r.chance(0.5)) await S.check("adv-question", true, { index: i }); }
      const want = (await S.has("adv-question")) ? (await S.all("adv-question")).filter((q) => q.checked).length : 5;
      for (let i = 0; i < 12; i++) { const ms = await S.all("mark-skill"); if (ms.filter((m) => m.on).length >= want) break; const off = ms.filter((m) => !m.on); if (!off.length) break; await S.tap("mark-skill", { where: { name: r.pick(off).name } }); }
      await S.tap("adv-go"); await wait(ctx, 150); ran = true; continue;
    }
    const rows = await S.all("adv-result");
    if (rows.length) { await report(ctx, bot, ref.advancement(rows), "advancement"); stat(ctx, "advancement rolls", rows.length); stat(ctx, "skills improved", rows.filter((x) => +x.after > +x.before).length); ran = true; }
    if (await S.has("free-ability")) { await S.tap("free-ability"); await wait(ctx, 120); const cards = (await S.all("heroic-card")).filter((c) => !c.locked); if (cards.length) await S.tap("heroic-card", { where: { name: r.pick(cards).name } }); await wait(ctx, 120); continue; }
    // Close the top dialog only (the Session-over list may sit underneath).
    if (rows.length && !(await S.has("advance-hero"))) await S.tap("dialog-close");
    else if (rows.length) { await S.tap("dialog-close"); }
    break;
  }
  return ran;
}

// Whatever advancement opens after End session: the per-hero list, or one hero's dialogs.
// Returns the names of heroes whose advancement ran.
async function advancementDialogs(ctx, bot, players) {
  const S = ctx.screen;
  const done = [];
  if (await S.has("advance-hero")) {
    for (let k = 0; k < 8; k++) {
      const next = (await S.all("advance-hero")).find((b) => !b.done && !b.disabled);
      if (!next) break;
      const who = (players || []).find((p) => p.mem.heroName === next.name) || bot;
      await S.tap("advance-hero", { where: { name: next.name } }); await wait(ctx, 150);
      if (await advanceOne(ctx, who)) done.push(next.name);
      else await ctx.find("stall", `${next.name}'s advancement did not open from the Session-over list`, "", who);
    }
    await S.closeDialogs();
    return done;
  }
  if (await advanceOne(ctx, bot)) done.push(bot.mem.heroName || "");
  await S.closeDialogs();
  return done;
}

module.exports = { wait, more, go, route, feed, lastEntry, asHero, makeHero, wizard, rollDialog, trySkill, oracle, inspire, note, quest, npc, rest, passShift, startScene, endScene, startFight, runFight, heroTurn, foeTurn, deathRoll, advancementDialogs, advanceOne, stat, report };
