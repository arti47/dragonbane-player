/* Dragonbane adapter — everything game-specific the bot core needs:
   modes and seats, device setup, the screen map, style hints, the session script,
   invariants and the story read-out. Porting to another game = a new folder like this one. */
const F = require("./flows");
const ref = require("./referee");
const NET = require("./tabs");
const DRIVE = require("./drive");

// One device passed round the table · or "-tabs": a phone (browser tab) per seat, synced online.
const MODES = ["solo", "p2-gm", "p2-co", "p3-gm", "p3-co", "p4-gm", "p4-co", "p2-gm-tabs", "p2-co-tabs", "p3-gm-tabs", "p3-co-tabs", "p4-gm-tabs", "p4-co-tabs"];
const parse = (m) => (m === "solo" ? { players: 1, gm: false, solo: true, tabs: false } : { players: +m[1], gm: /-gm/.test(m), solo: false, tabs: /-tabs$/.test(m) });

module.exports = {
  name: "Dragonbane Player",
  appRoot: ".",                          // relative to the project root
  entry: "/index.html",
  viewport: { width: 390, height: 844 },
  blockRoutes: ["**/firebasejs/**"],     // pass-and-play on one device: no Firebase
  modes: MODES,
  quickModes: ["solo", "p2-gm", "p2-co", "p3-gm", "p3-co", "p4-gm", "p4-co", "p3-gm-tabs"],
  quick: { sessions: 1, scenes: 2, beats: 1, fightTurns: 40 },
  full: { sessions: 3, scenes: 3, beats: 2, fightTurns: 70 },
  modeLabel: (m) => { const p = parse(m); return p.solo ? "Solo (1 player)" : `${p.players} players ${p.gm ? "+ GM" : "· no GM (oracle)"}${p.tabs ? " · a phone each (synced)" : ""}`; },
  seats: (m) => {
    const p = parse(m);
    // -tabs: the GM has device 0, player n device n (GM-less: player n device n − 1; player 1 hosts).
    const off = p.gm ? 1 : 0;
    return [...(p.gm ? [{ role: "gm", seat: 0, device: 0 }] : []), ...Array.from({ length: p.players }, (_, i) => ({ role: "player", seat: i + 1, device: p.tabs ? i + off : 0 }))];
  },
  // -tabs modes: a device per seat on the stand-in Firebase, with the app's own security rules.
  network(m) {
    const p = parse(m);
    if (!p.tabs) return null;
    return { devices: [...(p.gm ? ["GM's phone"] : []), ...Array.from({ length: p.players }, (_, i) => `P${i + 1}'s phone`)], rulesFile: "database.rules.json", sdk: "**/firebasejs/**", latency: [30, 90],
      // Looking up one join code is how a player joins (anyone signed in who has the code); the list itself is closed.
      public: ["^/joinCodes/[^/]+$"] };
  },

  // Device storage before the app boots (first load only): settings for the mode, no first-run tour.
  initScript(m) {
    const p = parse(m);
    // A synced campaign GM gets the GM screen by default; GM-less tables hide it on the host's phone too.
    const settings = p.tabs ? { soloMode: !p.gm, level: "standard", ...(p.gm ? {} : { gmScreen: false }) } : { soloMode: p.solo || !p.gm, gmScreen: p.gm, level: "standard" };
    return `(() => { try { if (localStorage.getItem("bots.init")) return; localStorage.setItem("bots.init", "1"); localStorage.setItem("dragonbane.welcomed", "1"); localStorage.setItem("dragonbane.levelAsked", "1"); localStorage.setItem("dragonbane.coach", "done"); localStorage.setItem("dragonbane.editMode", "0"); localStorage.setItem("dragonbane.settings", ${JSON.stringify(JSON.stringify(settings))}); } catch (_) {} })();`;
  },

  // Screen map: names the core uses → this app's test tags (identity unless listed).
  screenMap: { "dialog-close": "modal-close" },

  // What each style looks for in this game.
  styleHints: {
    fighter: { professions: ["fighter", "knight", "hunter"], attrOrder: ["STR", "CON", "AGL", "WIL", "INT", "CHA"] },
    caster: { professions: ["mage"], attrOrder: ["INT", "WIL", "CON", "AGL", "STR", "CHA"] },
    cautious: { professions: ["scholar", "hunter", "thief", "bard"], attrOrder: ["AGL", "CON", "WIL", "INT", "STR", "CHA"] },
    chaos: {},
  },

  async setup(ctx) {
    if (ctx.networked) return NET.setup(ctx);
    const how = ["build", "pregen", "quick", "quick"];
    for (const b of ctx.bots.filter((x) => x.role === "player")) {
      await ctx.act(b, `make a hero (${how[b.seat - 1]})`, () => F.makeHero(ctx, b, how[b.seat - 1]));
    }
    const first = ctx.bots.find((x) => x.role === "player");
    await ctx.act(first, "open the Adventure", async () => { await F.go(ctx, "adventure"); if (first.mem.heroName) await F.asHero(ctx, first); });
  },

  async playSession(ctx, si) {
    if (ctx.networked) return NET.playSession(ctx, si);
    const S = ctx.screen, r = ctx.rng, o = ctx.opts;
    const players = ctx.bots.filter((b) => b.role === "player");
    const gm = ctx.bots.find((b) => b.role === "gm");
    const leader = gm || players[0];
    const mode = parse(ctx.mode);
    // A fallen hero is replaced before the session starts (Quick hero).
    for (const b of players) if (b.mem.dead || !b.mem.heroName) { b.mem.dead = false; await ctx.act(b, "make a replacement hero", () => F.makeHero(ctx, b, "quick")); ctx.mem.feedSeen = 0; }   // a new hero in Solo starts their own story (fix 1): count its lines afresh
    const fightAt = r.int(1, o.scenes);
    const restCallAt = gm ? r.int(1, o.scenes) : 0;
    for (let sc = 1; sc <= o.scenes; sc++) {
      await ctx.act(leader, `start scene ${sc}`, async () => { await F.go(ctx, "adventure"); if (gm) await F.asHero(ctx, players[0]); await F.startScene(ctx, leader, si * o.scenes + sc); });
      for (let beat = 0; beat < o.beats; beat++) {
        for (const p of players) {
          if (p.mem.dead) continue;
          await ctx.act(p, "chooses what to do", async () => {
            if (!(await F.asHero(ctx, p))) return;
            const v = await S.read("hero-vitals");
            const low = v && (+v.hp / +v.hpmax < (ctx.style(p).restBelow || 0.3) || +v.wp / Math.max(1, +v.wpmax) < 0.3);
            await F.more(ctx);
            const avail = ["try", "note", "quest", "npc", "rest", ...(await S.has("act-ask") ? ["ask"] : []), ...(await S.has("act-inspire") ? ["inspire"] : [])];
            const intent = low && r.chance(0.7) ? "rest" : ctx.intent(p, avail);
            ctx.log(p, `→ ${intent}`);
            await ({ try: F.trySkill, note: F.note, quest: F.quest, npc: F.npc, rest: (c, b) => F.rest(c, b), ask: F.oracle, inspire: F.inspire })[intent](ctx, p);
          });
        }
      }
      if (sc === restCallAt) await this.partyRest(ctx, gm, players);
      if (sc === fightAt) {
        const on = await ctx.act(leader, "start a fight", async () => { await F.go(ctx, "adventure"); return F.startFight(ctx, leader); });
        if (on) await F.runFight(ctx, leader, o.fightTurns);
      }
      if (sc < o.scenes && r.chance(0.5)) await ctx.act(leader, "time passes", () => F.passShift(ctx, leader, r.chance(0.5) ? "travel" : "clock"));
      await ctx.act(leader, "end scene", async () => { await F.go(ctx, "adventure"); await F.endScene(ctx, leader); });
    }
    await this.endSession(ctx, leader, gm, players, mode);
  },

  // GM calls a stretch rest from the GM screen; every hero should get the prompt.
  async partyRest(ctx, gm, players) {
    const S = ctx.screen;
    await ctx.act(gm, "calls a party stretch rest", async () => {
      await F.go(ctx, "gm");
      await ctx.need(gm, "gm-tile", { where: { name: "Rests & end" } }, "GM screen:");
      await ctx.need(gm, "party-call-stretch", null, "Party actions:");
      await S.closeDialogs(); await F.go(ctx, "adventure");
    });
    const prompts = await S.all("party-action", { kind: "stretch" });
    const alive = players.filter((p) => !p.mem.dead);
    if (prompts.length < alive.length) await ctx.find("note", `GM called a stretch rest: ${prompts.length} of ${alive.length} heroes got a prompt on this device`, prompts.map((p) => p.text).join(" · "), gm);
    let answered = 0;
    for (const p of alive) {
      if (!(await S.has("party-action", { kind: "stretch", char: p.mem.heroId || "" }))) continue;
      answered++;
      await ctx.act(p, "answers the GM's rest call", async () => {
        const ck = (await S.read("clock")) || {};
        await S.tap("party-action", { where: { kind: "stretch", char: p.mem.heroId } }); await F.wait(ctx, 200);
        if (await S.waitFor("stretch-go", null, 800)) {
          await S.tap("stretch-go"); await F.wait(ctx, 100);
          (p.mem.rested || (p.mem.rested = {})).stretch = +ck.day * 4 + +ck.shift;
        }
        else { const t = (await S.toasts()).pop(); ctx.log(p, `no stretch dialog${t ? ` (${t.text})` : ""}`); }
        await S.closeDialogs(); await F.go(ctx, "adventure");
      });
    }
    if (answered < alive.length) await ctx.find("stall", `GM called a stretch rest: only ${answered} of ${alive.length} heroes could answer it on this device`, "", gm);
  },

  // End session: the leader ends it from the feed (recap + advancement for the active hero);
  // every other hero then needs its own advancement — through the GM's party call or its sheet.
  async endSession(ctx, leader, gm, players, mode) {
    const S = ctx.screen;
    const done = new Set();
    await ctx.act(leader, "end session", async () => {
      await F.go(ctx, "adventure");
      await F.more(ctx);
      if (!(await ctx.need(leader, "act-endsession", null, "End session:"))) return;
      if (await S.waitFor("confirm-ok", null, 800)) await S.tap("confirm-ok");
      await F.wait(ctx, 300);
      const f = await F.feed(ctx);
      if (!f.slice(-4).some((e) => e.kind === "sessionEnd")) await ctx.find("invariant", "End session wrote no recap card", "", leader);
      const ran = await F.advancementDialogs(ctx, leader, players);
      ran.forEach((n) => done.add(n));
    });
    const alive = players.filter((p) => !p.mem.dead && p.mem.heroName);
    const left = alive.filter((p) => !done.has(p.mem.heroName));
    if (!left.length) return;
    if (gm) await ctx.act(gm, "calls End session for the party", async () => {
      await F.go(ctx, "gm");
      await ctx.need(gm, "gm-tile", { where: { name: "Rests & end" } }, "GM screen:");
      await ctx.need(gm, "party-call-endSession", null, "Party actions:");
      await S.closeDialogs(); await F.go(ctx, "adventure");
    });
    let viaPrompt = 0, viaSheet = 0, none = 0;
    for (const p of left) {
      await ctx.act(p, "looks for their advancement", async () => {
        if (gm && (await S.has("party-action", { kind: "endSession", char: p.mem.heroId || "" }))) {
          await S.tap("party-action", { where: { kind: "endSession", char: p.mem.heroId } }); await F.wait(ctx, 250);
          if ((await F.advancementDialogs(ctx, p, players)).length) { viaPrompt++; return; }
        }
        // Fallback: the hero's own sheet → Skills → End session — advancement.
        await F.go(ctx, "home");
        await S.tap("hero-card", { where: { name: p.mem.heroName } }); await F.wait(ctx, 200);
        await S.tap("sheet-tab", { where: { tab: "skills" } }); await F.wait(ctx, 120);
        if (await S.has("sheet-advance")) { await S.tap("sheet-advance"); await F.wait(ctx, 200); if ((await F.advancementDialogs(ctx, p, players)).length) { viaSheet++; return; } }
        none++;
        await ctx.find("stall", `${p.mem.heroName} found no way to roll end-of-session advancement`, "", p);
      });
    }
    if (viaSheet) await ctx.find("note", `End session advanced ${done.size} of ${alive.length} heroes from the feed${gm ? " (GM's party call reached " + viaPrompt + ")" : ""}; ${viaSheet} had to use their own sheet`, `mode ${ctx.mode}`, leader);
    await F.go(ctx, "adventure");
  },

  async finish(ctx) { await F.go(ctx, "adventure"); },

  // The AI player's driver (npx play-bots drive …).
  drive: DRIVE,
  ux: require("./ux"),
  // The rules table (written from the rulebook) and the rules checks (npx play-bots rules).
  rules: require("./rulebook").rules,
  rulebook: require("./rulebook").rulebook,
  // UI checks (npx play-bots ui): screens to keep approved pictures of, odd screens, longer text, consistency.
  ui: require("./ui"),
  // Understanding check (npx play-bots understand): every screen and moment, with what is true there.
  understand: require("./understand"),

  async story(ctx) { await F.go(ctx, "adventure"); return (await ctx.screen.all("feed-entry")).map((e) => ({ kind: e.kind, text: e.text })); },

  // Checked after every bot action.
  async invariants(ctx) {
    const S = ctx.screen, out = [];
    const v = await S.read("hero-vitals");
    if (v && v.hp !== undefined) {
      const [hp, hpm, wp, wpm] = [v.hp, v.hpmax, v.wp, v.wpmax].map(Number);
      if (hp < 0 || hp > hpm) out.push({ message: `${v.name}: HP ${hp} outside 0–${hpm}` });
      if (wp < 0 || wp > wpm) out.push({ message: `${v.name}: WP ${wp} outside 0–${wpm}` });
      const mine = (await S.all("fighter")).find((f) => f.kind === "hero" && f.name === v.name);
      if (mine && mine.hp !== "" && +mine.hp !== hp) out.push({ type: "consistency", message: `${v.name}: the fight card shows HP ${mine.hp}, the hero chip ${hp}` });
    }
    for (const f of await S.all("fighter")) if (f.hp !== "" && f.max !== "" && (+f.hp < 0 || +f.hp > +f.max)) out.push({ message: `${f.name}: HP ${f.hp} outside 0–${f.max} on the fight card` });
    // The story never loses lines (it shows the last 80).
    const route = ((await S.read("screen")) || {}).route;
    if (route === "adventure") {
      let n = (await S.all("feed-entry")).length;
      const prev = ctx.mem.feedSeen || 0;
      // The feed is rebuilt on every change: a count read mid-redraw can be short. Look again before calling it lost.
      if (n < prev) { await ctx.page.waitForTimeout(400); n = (await S.all("feed-entry")).length; }
      if (n < prev && prev < 80) out.push({ message: `The story lost lines (${prev} → ${n})`, detail: `showing ${((await S.read("hero-vitals")) || {}).name || "no hero"}` });
      ctx.mem.feedSeen = Math.max(n, n < prev ? n : prev);
    }
    const wide = await ctx.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth).catch(() => 0);
    if (wide > 2) {
      // Name the element that sticks out furthest, so the report says what to fix.
      const who = await ctx.page.evaluate(() => { const W = document.documentElement.clientWidth; let best = null; for (const e of document.querySelectorAll("#screen *")) { const r = e.getBoundingClientRect(); if (r.width && r.right > W + 1 && (!best || r.right > best.r)) best = { r: r.right, d: e.tagName.toLowerCase() + (e.className && typeof e.className === "string" ? "." + e.className.trim().split(/\s+/).join(".") : "") }; } return best ? `${best.d} reaches ${Math.round(best.r)}px of ${W}` : ""; }).catch(() => "");
      out.push({ message: `The page scrolls sideways on ${route || "?"}`, detail: `${wide}px · ${who}` });
    }
    return out;
  },
};
