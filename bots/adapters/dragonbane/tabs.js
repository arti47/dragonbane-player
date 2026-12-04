/* Dragonbane — the networked table: every seat on its own device (browser tab), synced through
   a campaign on the stand-in Firebase. The GM (or, GM-less, player 1 as host) creates the
   campaign; the others join with its code. Players act at the same time on their own phones;
   fights go turn by turn, each hero played from its owner's phone. After every scene the
   devices are compared (story, clock, scene, fight, party HP) — any difference is a finding. */
const F = require("./flows");

const host = (ctx) => ctx.bots.find((b) => b.role === "gm") || ctx.bots.find((b) => b.role === "player");
const playersOf = (ctx) => ctx.bots.filter((b) => b.role === "player");
const all = (list, fn) => Promise.all(list.map(fn));

// ---- Campaign: create, join, heroes into the party ----------------------------------------
async function createCampaign(ctx, bot) {
  return ctx.act(bot, "creates the party campaign", async (c) => {
    const S = c.screen;
    await F.go(c, "about");
    if (!(await c.need(bot, "create-campaign", null, "Multiplayer:"))) return false;
    if (!(await S.waitFor("prompt-ok", null, 1500))) { await c.find("stall", "Create campaign asked no name", "", bot); return false; }
    await S.type("prompt-input", "The Bots' Company"); await S.tap("prompt-ok");
    if (!(await S.waitFor("campaign-code", null, 4000))) { await c.find("stall", "Created a campaign but no join code appeared", ((await S.toasts()).pop() || {}).text || "", bot); return false; }
    const code = await S.read("campaign-code");
    ctx.mem.joinCode = code.code;
    c.log(bot, `campaign code ${code.code} (${code.role})`);
    return true;
  });
}

async function joinCampaign(ctx, bot) {
  return ctx.act(bot, "joins with the code", async (c) => {
    const S = c.screen;
    await F.go(c, "about");
    await S.type("join-code", ctx.mem.joinCode);
    if (!(await c.need(bot, "join-campaign", null, "Join:"))) return false;
    if (!(await S.waitFor("prompt-ok", null, 3000))) { await c.find("stall", "Join campaign never asked for a name", ((await S.toasts()).pop() || {}).text || "", bot); return false; }
    await S.type("prompt-input", bot.name === "P1" ? "Sam" : bot.name === "P2" ? "Alex" : bot.name === "P3" ? "Robin" : "Kim"); await S.tap("prompt-ok");
    await F.wait(c, 400);
    await F.go(c, "about");
    const code = await S.read("campaign-code");
    if (!code || code.code !== ctx.mem.joinCode) { await c.find("stall", "Joined the campaign but Settings shows no party", ((await S.toasts()).pop() || {}).text || "", bot); return false; }
    return true;
  });
}

// A new hero is Private in a campaign: the player shares it with the party from the Heroes screen.
async function shareHero(c, bot) {
  const S = c.screen;
  await F.go(c, "home");
  const t = await S.read("party-toggle", { name: bot.mem.heroName });
  if (!t) { await c.find("stall", `No In Party / Private chip on ${bot.mem.heroName}'s card`, process.env.BOTS_DEBUG ? JSON.stringify(await c.page.evaluate(async (n) => { const { Sync } = await import("/src/sync.js"); const { Store } = await import("/src/store.js"); const h = Store.list().find((x) => x.identity.name === n); return { camp: Sync.campaign, uid: Sync.uid, hero: h && { cid: h.campaignId, owner: h.owner }, route: document.querySelector("#screen").dataset.route, cards: [...document.querySelectorAll("[data-bot=hero-card]")].map((e) => e.dataset.botName) }; }, bot.mem.heroName)) : "", bot); return; }
  if (!t.on) {
    c.log(bot, `${bot.mem.heroName} starts Private — shares it with the party`);
    ctx_note(c, bot);
    await S.tap("party-toggle", { where: { name: bot.mem.heroName } }); await F.wait(c, 250);
  }
  const t2 = await S.read("party-toggle", { name: bot.mem.heroName });
  if (!t2 || !t2.on) await c.find("stall", `Tapped the party chip but ${bot.mem.heroName} is still Private`, "", bot);
}
const ctx_note = (c, bot) => { c.mem.privateHeroes = (c.mem.privateHeroes || 0) + 1; };

async function setup(ctx) {
  const h = host(ctx), players = playersOf(ctx);
  if (!(await createCampaign(ctx, h))) throw new Error("no campaign — nothing to join");
  await all(players.filter((p) => p !== h), (p) => joinCampaign(ctx, p));
  await ctx.settle();
  const how = ["build", "pregen", "quick", "quick"];
  // Everyone makes a hero at once, on their own phone, and shares it with the party.
  await all(players, (p) => ctx.act(p, `make a hero (${how[p.seat - 1]})`, async (c) => { if (await F.makeHero(c, p, how[p.seat - 1])) await shareHero(c, p); }));
  await ctx.settle();
  const priv = players.reduce((n, p) => n + (p.device.mem.privateHeroes || 0), 0);
  if (priv) await ctx.find("note", `A new hero starts Private in a campaign: ${priv} of ${players.length} players had to share theirs from the Heroes screen before the party saw it`, "", h);
  await partyCheck(ctx, "heroes made");
  await all(players, (p) => ctx.act(p, "opens the Adventure", async (c) => { await F.go(c, "adventure"); await F.asHero(c, p); }));
  if (h.role === "gm") await ctx.act(h, "opens the Adventure", async (c) => { await F.go(c, "adventure"); });
}

// ---- Cross-device checks --------------------------------------------------------------------
// Every device that can see the shared story must show the same story, clock, scene and fight.
async function crossCheck(ctx, label) {
  await ctx.settle();
  const views = ctx.devices.map((d) => ctx.on(ctx.bots.find((b) => b.device === d)));
  const seen = [];
  for (const v of views) {
    await F.go(v, "adventure");
    await F.wait(v, 150);
    // The ✕ on your own notes (and on every line for the GM) is per device, not part of the story.
    const feed = (await v.screen.all("feed-entry")).map((e) => e.text.replace(/\s*✕$/, ""));
    const clock = await v.screen.read("clock");
    const scene = await v.screen.read("scene");
    const fighters = (await v.screen.all("fighter")).map((f) => `${f.name}:${f.hp}`).sort();
    seen.push({ dev: v.device.name, feed, clock: clock ? `day ${clock.day} shift ${clock.shift}` : "none", scene: scene ? scene.place : "none", fighters });
  }
  const ref = seen[0];
  for (const s of seen.slice(1)) {
    const n = Math.min(40, ref.feed.length, s.feed.length);
    const a = ref.feed.slice(-n), b = s.feed.slice(-n);
    const i = a.findIndex((x, k) => x !== b[k]);
    if (ref.feed.length !== s.feed.length && Math.min(ref.feed.length, s.feed.length) < 80) await ctx.find("consistency", `${label}: ${ref.dev} shows ${ref.feed.length} story lines, ${s.dev} ${s.feed.length}`, `${process.env.BOTS_DEBUG ? JSON.stringify(await Promise.all(views.map((v) => v.page.evaluate(async () => { const { Adventure } = await import("/src/adventure.js"); const dom = () => document.querySelectorAll("#screen [data-bot=feed-entry]").length; const a = dom(); Adventure._refresh && Adventure._refresh(); return [Adventure.load().entries.length, a, dom(), document.querySelector("#screen").dataset.route]; })))) + " · " : ""}last on ${ref.dev}: ${(ref.feed.slice(-1)[0] || "").slice(0, 70)} · last on ${s.dev}: ${(s.feed.slice(-1)[0] || "").slice(0, 70)}`);
    else if (i >= 0) await ctx.find("consistency", `${label}: the story differs between ${ref.dev} and ${s.dev}`, `line ${i + 1} of the last ${n}: "${a[i].slice(0, 70)}" vs "${b[i].slice(0, 70)}"`);
    if (s.clock !== ref.clock) await ctx.find("consistency", `${label}: the clock differs (${ref.dev} ${ref.clock}, ${s.dev} ${s.clock})`);
    if (s.scene !== ref.scene) await ctx.find("consistency", `${label}: the scene differs (${ref.dev} "${ref.scene}", ${s.dev} "${s.scene}")`);
    if (s.fighters.join() !== ref.fighters.join()) await ctx.find("consistency", `${label}: the fight differs between ${ref.dev} and ${s.dev}`, `${ref.fighters.join(" ")} vs ${s.fighters.join(" ")}${process.env.BOTS_DEBUG ? " · server " + JSON.stringify(((ctx.hub.tree || {}).campaigns ? Object.values(ctx.hub.tree.campaigns)[0].combat : null)) + " · devices " + JSON.stringify(await Promise.all(views.map((v) => v.page.evaluate(() => localStorage.getItem("dragonbane.combat"))))) : ""}`);
  }
  ctx.log(null, `checked ${seen.length} devices: ${label}`);
}

// The GM's party view (crests) must match each player's own hero.
async function partyCheck(ctx, label) {
  const gm = ctx.bots.find((b) => b.role === "gm");
  if (!gm) return;
  await ctx.settle();
  const g = ctx.on(gm);
  await F.go(g, "gm");
  const crests = await g.screen.all("gm-hero");
  for (const p of playersOf(ctx)) {
    if (!p.mem.heroName) continue;
    const c = ctx.on(p);
    await F.go(c, "adventure");
    const v = await c.screen.read("hero-vitals");
    const cr = crests.find((x) => x.name === p.mem.heroName);
    if (!cr) { await ctx.find("sync", `${label}: the GM's party does not show ${p.mem.heroName}`, `GM sees: ${crests.map((x) => x.name).join(", ") || "nobody"}`, gm); continue; }
    if (v && v.name === p.mem.heroName && (+cr.hp !== +v.hp || +cr.wp !== +v.wp)) await ctx.find("consistency", `${label}: ${p.mem.heroName} has HP ${v.hp} WP ${v.wp} on their phone, the GM sees HP ${cr.hp} WP ${cr.wp}`, "", gm);
  }
  await F.go(g, "adventure");
}

// ---- Play ---------------------------------------------------------------------------------
async function beat(ctx, p) {
  return ctx.act(p, "chooses what to do", async (c) => {
    const S = c.screen, r = c.rng;
    if (!(await F.asHero(c, p))) return;
    const v = await S.read("hero-vitals");
    const low = v && (+v.hp / +v.hpmax < (c.style(p).restBelow || 0.3) || +v.wp / Math.max(1, +v.wpmax) < 0.3);
    await F.more(c);
    const avail = ["try", "note", "quest", "npc", "rest", ...(await S.has("act-ask") ? ["ask"] : []), ...(await S.has("act-inspire") ? ["inspire"] : [])];
    const intent = low && r.chance(0.7) ? "rest" : c.intent(p, avail);
    c.log(p, `→ ${intent}`);
    await ({ try: F.trySkill, note: F.note, quest: F.quest, npc: F.npc, rest: (cc, b) => F.rest(cc, b), ask: F.oracle, inspire: F.inspire })[intent](c, p);
  });
}

// The GM calls a stretch rest; each player answers on their own phone.
async function partyRest(ctx, gm, players) {
  await ctx.act(gm, "calls a party stretch rest", async (c) => {
    await F.go(c, "gm");
    await c.need(gm, "gm-tile", { where: { name: "Rests & end" } }, "GM screen:");
    await c.need(gm, "party-call-stretch", null, "Party actions:");
    await c.screen.closeDialogs(); await F.go(c, "adventure");
  });
  await ctx.settle();
  await all(players.filter((p) => !p.mem.dead && p.mem.heroId), (p) => ctx.act(p, "answers the GM's rest call", async (c) => {
    const S = c.screen;
    if (!(await S.waitFor("party-action", { kind: "stretch", char: p.mem.heroId }, 2500))) { await c.find("sync", "The GM called a stretch rest but this phone never showed the prompt", p.mem.heroName, p); return; }
    const ck = (await S.read("clock")) || {};
    await S.tap("party-action", { where: { kind: "stretch", char: p.mem.heroId } }); await F.wait(c, 200);
    if (await S.waitFor("stretch-go", null, 800)) { await S.tap("stretch-go"); await F.wait(c, 100); (p.mem.rested || (p.mem.rested = {})).stretch = +ck.day * 4 + +ck.shift; }
    else c.log(p, `no stretch dialog${((await S.toasts()).pop() || {}).text ? " (" + (await S.toasts()).pop().text + ")" : ""}`);
    await S.closeDialogs(); await F.go(c, "adventure");
  }));
}

// Turn by turn: whoever is up acts on their own phone; the host runs the foes.
async function fight(ctx, leader, maxTurns) {
  const L = ctx.on(leader);
  let sig = "", still = 0;
  for (let k = 0; k < maxTurns; k++) {
    await ctx.settle();
    await F.go(L, "adventure");
    if (!(await L.screen.waitFor("fight-card", null, 700))) break;
    const card = await L.screen.read("fight-card");
    const fs = await L.screen.all("fighter");
    const cur = fs.find((f) => f.now);
    const s2 = JSON.stringify([card.round, cur && cur.id, fs.map((f) => [f.hp, f.done])]);
    still = s2 === sig ? still + 1 : 0; sig = s2;
    if (still >= 3) { await ctx.find("stall", cur ? `The fight is stuck on ${cur.name}'s turn` : `Round ${card.round}: everyone has acted and the fight card offers no way on`, fs.map((f) => `${f.name} hp ${f.hp}${f.done ? " done" : ""}`).join(" · "), leader); break; }
    if (k % 4 === 3) await crossCheck(ctx, `fight, round ${card.round}`);
    if (!cur) { await ctx.act(leader, "fight: everyone has acted", async (c) => { if (await c.screen.has("next-round")) await c.screen.tap("next-round"); else if (await c.screen.has("next-turn")) await c.screen.tap("next-turn"); await F.wait(c, 150); }); continue; }
    if (cur.kind === "hero") {
      const owner = ctx.bots.find((b) => b.mem.heroName === cur.name.replace(/ \(Turn 2\)$/, "")); // Army of One's second card
      if (!owner) { await ctx.find("stall", `Nobody at the table plays ${cur.name}`, "", leader); break; }
      const c = ctx.on(owner);
      await F.go(c, "adventure");
      // The hero's own phone must show it is their turn (re-checked against the host after the network settles).
      if (!(await c.screen.waitFor("fighter", { now: "1", name: cur.name }, 1500))) {
        await ctx.settle();
        const again = (await L.screen.all("fighter")).find((f) => f.now);
        if (!again || again.id !== cur.id) { ctx.log(owner, "the turn moved on while the phones caught up"); continue; }
        if (await c.screen.waitFor("fighter", { now: "1", name: cur.name }, 1500)) { await F.heroTurn(c, cur); continue; }
        await ctx.find("sync", `${cur.name}'s phone does not show that it is their turn`, process.env.BOTS_DEBUG ? JSON.stringify({ here: (await c.screen.all("fighter")).map((f) => [f.name, f.now, f.done, f.hp]), host: fs.map((f) => [f.name, f.now, f.done, f.hp]), card: await c.screen.read("fight-card"), ls: await c.page.evaluate(() => localStorage.getItem("dragonbane.combat")), hostLs: await L.page.evaluate(() => localStorage.getItem("dragonbane.combat")), server: ((ctx.hub.tree || {}).campaigns ? Object.values(ctx.hub.tree.campaigns)[0].combat : null), hub: ctx.hub.id, pend: await Promise.all(ctx.devices.map((d) => d.page.evaluate(() => [window.__fakefire.pending.length, window.__fakefire.unsent.length, window.__fakefire.online, window.__fakefire.ready]))), hostTrace: await L.page.evaluate(() => (window.__fakefire.trace || []).slice(-12)) }) : "", owner);
      }
      await F.heroTurn(c, cur);
    } else await F.foeTurn(L, leader, cur);
  }
  await ctx.settle();
  if (await L.screen.waitFor("fight-card", null, 500)) await ctx.act(leader, "end fight", async (c) => { await c.screen.tap("end-fight"); if (await c.screen.waitFor("confirm-ok", null, 800)) await c.screen.tap("confirm-ok"); await F.wait(c, 300); });
  await ctx.settle();
  await F.wait(L, 900);
  const f = await F.feed(L);
  if (!f.slice(-12).some((e) => e.kind === "fightEnd")) await ctx.find("invariant", "The fight ended without a summary card in the story", "", leader);
  await crossCheck(ctx, "after the fight");
  await partyCheck(ctx, "after the fight");
}

async function playSession(ctx, si) {
  const o = ctx.opts, r = ctx.rng;
  const players = playersOf(ctx), gm = ctx.bots.find((b) => b.role === "gm"), leader = host(ctx);
  for (const p of players) if (p.mem.dead || !p.mem.heroName) {
    p.mem.dead = false;
    await ctx.act(p, "make a replacement hero", async (c) => { if (await F.makeHero(c, p, "quick")) await shareHero(c, p); });
    await ctx.act(p, "back to the story", async (c) => { await F.go(c, "adventure"); await F.asHero(c, p); });
  }
  const fightAt = r.int(1, o.scenes);
  const restCallAt = gm ? r.int(1, o.scenes) : 0;
  const dropAt = o.offline === false ? 0 : r.int(1, o.scenes);          // one phone loses signal for a beat
  for (let sc = 1; sc <= o.scenes; sc++) {
    await ctx.act(leader, `start scene ${sc}`, async (c) => { await F.go(c, "adventure"); await F.startScene(c, leader, si * o.scenes + sc); });
    await crossCheck(ctx, `scene ${sc} started`);
    for (let b = 0; b < o.beats; b++) {
      const drop = sc === dropAt && b === 0 && players.length > 1 ? players[1 + r.int(0, players.length - 2)] : null;
      if (drop) { await ctx.on(drop).setOnline(false); ctx.log(drop, "loses signal"); }
      await all(players.filter((p) => !p.mem.dead), (p) => beat(ctx, p));         // everyone at once
      if (drop) { await ctx.on(drop).setOnline(true); ctx.log(drop, "back online"); }
    }
    await crossCheck(ctx, `scene ${sc}, after everyone acted${sc === dropAt ? " (one phone was offline)" : ""}`);
    if (sc === restCallAt) await partyRest(ctx, gm, players);
    if (sc === fightAt) {
      const on = await ctx.act(leader, "start a fight", async (c) => { await F.go(c, "adventure"); return F.startFight(c, leader); });
      if (on) await fight(ctx, leader, o.fightTurns);
    }
    if (sc < o.scenes && r.chance(0.5)) await ctx.act(leader, "time passes", (c) => F.passShift(c, leader, r.chance(0.5) ? "travel" : "clock"));
    await ctx.act(leader, "end scene", async (c) => { await F.go(c, "adventure"); await F.endScene(c, leader); });
  }
  await endSession(ctx, leader, players);
}

// End session on the host's device; every player then advances on their own phone.
async function endSession(ctx, leader, players) {
  await ctx.act(leader, "end session", async (c) => {
    const S = c.screen;
    await F.go(c, "adventure");
    await F.more(c);
    if (!(await c.need(leader, "act-endsession", null, "End session:"))) return;
    if (await S.waitFor("confirm-ok", null, 800)) await S.tap("confirm-ok");
    await F.wait(c, 300);
    const f = await F.feed(c);
    if (!f.slice(-4).some((e) => e.kind === "sessionEnd")) await c.find("invariant", "End session wrote no recap card", "", leader);
    if (leader.role === "player") { const ran = await F.advancementDialogs(c, leader, [leader]); if (ran.length) leader.mem.advanced = ctx.mem.session; }
    await S.closeDialogs();
  });
  await ctx.settle();
  await crossCheck(ctx, "session ended");
  await all(players.filter((p) => !p.mem.dead && p.mem.heroName && p.mem.advanced !== ctx.mem.session), (p) => ctx.act(p, "advances their hero", async (c) => {
    const S = c.screen;
    await F.go(c, "adventure");
    if (await S.waitFor("party-action", { kind: "endSession", char: p.mem.heroId || "" }, 2500)) {
      await S.tap("party-action", { where: { kind: "endSession", char: p.mem.heroId } }); await F.wait(c, 250);
      if ((await F.advancementDialogs(c, p, [p])).length) { p.mem.advanced = ctx.mem.session; return; }
    }
    await c.find("sync", `The session ended but ${p.mem.heroName}'s phone offered no advancement`, "", p);
  }));
  await ctx.settle();
  await partyCheck(ctx, "after advancement");
}

module.exports = { setup, playSession, crossCheck, partyCheck };
