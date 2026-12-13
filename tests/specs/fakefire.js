/* fakefire.js — the bots' stand-in Firebase (the play-bots package, core/fakefire) behaves like the real one where
   apps trip up, and the app's sync fixes it found stay fixed:
   - empty objects / lists are not stored; dense arrays come back as arrays;
   - the app's own database.rules.json: a player cannot write the GM's table, a GM can;
   - two devices: a write on one reaches the other; a refused write rolls back and rejects;
   - bad values throw like the SDK; an offline device queues writes and sends them on reconnect;
   - app: a synced hero without conditions does not crash; a fight on another phone updates the feed. */
const path = require("path");
const T = require("play-bots/core/fakefire/tree");
const { makeRules } = require("play-bots/core/fakefire/rules");
const ff = require("play-bots/core/fakefire");

module.exports = {
  name: "fakefire",
  async run({ baseURL, newPage, t }) {
    // ---- data model ----
    let tree = T.apply(null, { op: "set", path: "c/k1", value: { state: { conditions: {}, hp: 5 }, list: [], arr: ["a", "b"] } });
    t.eq("empty object and list are not stored", T.toVal(T.get(tree, ["c", "k1"])), { arr: ["a", "b"], state: { hp: 5 } });
    tree = T.apply(tree, { op: "update", path: "c/k1", value: { "state/hp": null } });
    t.eq("an update to null prunes empty parents", T.toVal(tree), { c: { k1: { arr: ["a", "b"] } } });
    t.eq("dense integer keys come back as an array, like the SDK", T.toVal(T.store({ 0: "a", 1: "b" })), ["a", "b"]);
    let threw = ""; try { T.validate("Reference.set", { a: undefined }); } catch (e) { threw = e.message; }
    t.ok("undefined throws like the SDK", /contains undefined in property 'a'/.test(threw));
    threw = ""; try { T.validate("Reference.set", { "a.b": 1 }); } catch (e) { threw = e.message; }
    t.ok("a key with a dot throws like the SDK", /invalid key \(a\.b\)/.test(threw));

    // ---- the app's own rules ----
    const R = makeRules(require(path.resolve(__dirname, "../../database.rules.json")));
    const camp = T.store({ campaigns: { x: { members: { gm1: { role: "gm" }, p1: { role: "player" } } } } });
    const after = (w) => T.apply(T.clone(camp), w);
    const w1 = { op: "set", path: "campaigns/x/table/phase", value: { key: "combat" } };
    t.ok("rules: a player cannot write the GM's table", !R.canWrite(camp, after(w1), w1.path, { uid: "p1" }));
    t.ok("rules: the GM can", R.canWrite(camp, after(w1), w1.path, { uid: "gm1" }));
    t.ok("rules: a stranger cannot read the party's story", !R.canRead(camp, "campaigns/x/adventure/meta", { uid: "zz" }));
    t.ok("rules: a member can", R.canRead(camp, "campaigns/x/adventure/meta", { uid: "p1" }));
    t.ok("rules: nobody can list every join code; a signed-in player can look up one", !R.canRead(camp, "joinCodes", { uid: "zz" }) && !R.canRead(camp, "joinCodes", null) && R.canRead(camp, "joinCodes/red-dragon-sword", { uid: "zz" }) && !R.canRead(camp, "joinCodes/red-dragon-sword", null));
    t.ok("rules: a campaign's details are for its members", !R.canRead(camp, "campaigns/x/meta", { uid: "zz" }) && R.canRead(camp, "campaigns/x/meta", { uid: "p1" }));
    // Locked down (2026-11-28): heroes, fights and the campaign itself belong to its members.
    const party = T.store({ campaigns: { x: { meta: { ownerUid: "gm1" }, members: { gm1: { role: "gm" }, p1: { role: "player" }, p2: { role: "player" } } } }, characters: { h1: { owner: "p1", campaignId: "x", state: { hp: 9 } } } });
    const can = (uid, path, value) => { const x = { op: "set", path, value }; return R.canWrite(party, T.apply(T.clone(party), x), path, { uid }); };
    const hero = (o) => ({ owner: "p1", campaignId: "x", state: { hp: 4 }, ...o });
    t.ok("rules: a hero's owner, an ally and the GM can change it", can("p1", "characters/h1", hero()) && can("p2", "characters/h1", hero()) && can("gm1", "characters/h1", hero()));
    t.ok("rules: a stranger cannot change or delete a hero", !can("zz", "characters/h1", hero()) && !can("zz", "characters/h1", null));
    t.ok("rules: an ally cannot take a hero over (owner), the GM can (pre-gen hand-out)", !can("p2", "characters/h1", hero({ owner: "p2" })) && can("gm1", "characters/h2", hero({ owner: "p2" })));
    t.ok("rules: heroes are read by campaign query, members only", R.canRead(party, "characters", { uid: "p2" }, { orderBy: "child", child: "campaignId", equalTo: "x" }) && !R.canRead(party, "characters", { uid: "zz" }, { orderBy: "child", child: "campaignId", equalTo: "x" }) && !R.canRead(party, "characters", { uid: "p2" }));
    t.ok("rules: a stranger cannot read or write the fight", !R.canRead(party, "campaigns/x/combat", { uid: "zz" }) && !can("zz", "campaigns/x/combat", { round: 1 }) && can("p1", "campaigns/x/combat", { round: 1 }));
    t.ok("rules: a player cannot make themselves GM; the owner's GM entry is allowed", !can("p1", "campaigns/x/members/p1", { role: "gm" }) && !can("zz", "campaigns/x/members/zz", { role: "gm" }) && can("zz", "campaigns/x/members/zz", { role: "player" }) && can("gm1", "campaigns/x/members/gm1", { role: "gm" }));
    t.ok("rules: a stranger cannot overwrite the campaign or steal its join code", !can("zz", "campaigns/x/meta", { ownerUid: "zz" }) && !can("zz", "joinCodes/red-dragon-sword", "x"));

    // ---- two devices on one hub ----
    const hub = ff.createHub({ rules: { rules: { ".read": true, open: { ".write": true }, locked: { ".write": false } } }, latency: [10, 30] });
    const dev = async () => {
      const p = await newPage({}, { width: 390, height: 844 });
      await ff.install(p, hub);
      await p.goto(baseURL + "/index.html", { waitUntil: "load" });
      await p.waitForFunction(() => window.__fakefire && window.__fakefire.ready, null, { timeout: 5000 });
      return p;
    };
    const a = await dev(), b = await dev();
    await b.evaluate(() => { window.__seen = []; firebase.database().ref("open/x").on("value", (s) => window.__seen.push(s.val())); });
    await a.evaluate(() => firebase.database().ref("open/x").set({ n: 1 }));
    await ff.settle(hub, [a, b], { quietMs: 100 });
    t.eq("a write on one device reaches the other", await b.evaluate(() => window.__seen.slice(-1)[0]), { n: 1 });
    await b.evaluate(() => { window.__seq = []; firebase.database().ref("open/n").on("value", (s) => window.__seq.push(s.val())); });
    await a.evaluate(() => { for (let i = 1; i <= 40; i++) firebase.database().ref("open/n").set(i); });
    await ff.settle(hub, [a, b], { quietMs: 150 });
    const seq = await b.evaluate(() => window.__seq.filter((x) => x != null));
    t.ok(`40 quick writes arrive on the other device in order, ending at 40 (${seq.length} events)`, seq[seq.length - 1] === 40 && seq.every((x, i) => i === 0 || x > seq[i - 1]));
    const denied = await a.evaluate(async () => { const seen = []; firebase.database().ref("locked/y").on("value", (s) => seen.push(s.val())); let err = ""; await firebase.database().ref("locked/y").set(1).catch((e) => { err = e.code; }); await new Promise((r) => setTimeout(r, 50)); return { err, seen }; });
    t.ok("a refused write rejects and rolls back (local value shown, then removed)", denied.err === "PERMISSION_DENIED" && denied.seen.includes(1) && denied.seen[denied.seen.length - 1] === null);
    t.ok("the hub records the refusal", hub.denials.some((d) => d.path === "/locked/y"));
    t.ok("set() with undefined throws synchronously", await a.evaluate(() => { try { firebase.database().ref("open/z").set({ q: undefined }); return false; } catch (e) { return /undefined/.test(e.message); } }));
    await ff.setOnline(b, false);
    await b.evaluate(() => { firebase.database().ref("open/off").set("queued"); }); // resolves only once sent
    t.ok("offline: the write applies locally at once", await b.evaluate(() => new Promise((r) => firebase.database().ref("open/off").once("value", (s) => r(s.val() === "queued")))));
    await ff.setOnline(b, true);
    await ff.settle(hub, [a, b], { quietMs: 100 });
    t.eq("offline: on reconnect the queued write reaches the server", T.toVal(T.get(hub.tree, ["open", "off"])), "queued");
    await a.close(); await b.close(); hub.close();

    // ---- the app on two phones, with its own rules ----
    const hub2 = ff.createHub({ rulesFile: path.resolve(__dirname, "../../database.rules.json"), latency: [10, 30] });
    const phone = async () => { const p = await newPage({}, { width: 390, height: 844 }); await ff.install(p, hub2); await p.goto(baseURL + "/index.html", { waitUntil: "load" }); await p.waitForFunction(() => window.__fakefire && window.__fakefire.ready, null, { timeout: 5000 }); await p.waitForTimeout(300); return p; };
    const gm = await phone(), pl = await phone();
    const code = await gm.evaluate(async () => { const { Sync } = await import("/src/sync.js"); await Sync.createCampaign("Test"); return Sync.campaign.joinCode; });
    pl.evaluate(async (c) => { const { Sync } = await import("/src/sync.js"); Sync.joinCampaign(c); }, code);
    await pl.waitForSelector("[data-bot=prompt-ok]"); await pl.fill("[data-bot=prompt-input]", "Sam"); await pl.click("[data-bot=prompt-ok]");
    await pl.waitForFunction(async () => { const { Sync } = await import("/src/sync.js"); return !!Sync.campaign; });
    const heroId = await pl.evaluate(async () => { const { Wizard } = await import("/src/wizard.js"); const { Store } = await import("/src/store.js"); const c = Wizard.quick(); await new Promise((r) => setTimeout(r, 300)); Store.toggleParty(c.id); return c.id; });
    await ff.settle(hub2, [gm, pl], { quietMs: 300 });
    t.ok("app: a synced hero arrives with its empty condition list restored (Firebase drops it)", await gm.evaluate(async (id) => { const { Store } = await import("/src/store.js"); const h = Store.get(id); return !!(h && h.state.conditions && typeof h.state.conditions === "object"); }, heroId));
    // A fight on the GM's phone, then damage on the player's phone: no echo storm, both agree.
    await gm.evaluate(async (id) => { const { Combat } = await import("/src/combat.js"); const { Store } = await import("/src/store.js"); const h = Store.get(id); Combat.save({ round: 1, combatants: [{ id: "f1", name: "Wolf", kind: "npc", init: 1, done: false, hp: 6, maxHp: 6, armor: 0 }, { id: "h1", name: h.identity.name, kind: "hero", charId: id, init: 2, done: false, hp: h.state.hp, maxHp: h.state.hp, armor: 0 }] }); }, heroId);
    await ff.settle(hub2, [gm, pl], { quietMs: 300 });
    const w0 = hub2.stats.writes;
    await pl.evaluate(async (id) => { const { Store } = await import("/src/store.js"); Store.update(id, (c) => { c.state.hp -= 2; }); }, heroId);
    await ff.settle(hub2, [gm, pl], { quietMs: 400 });
    t.ok(`app: one HP change makes a handful of writes, not an echo storm (${hub2.stats.writes - w0})`, hub2.stats.writes - w0 <= 4);
    const hp = async (p) => p.evaluate(async (id) => { const { Store } = await import("/src/store.js"); const { Combat } = await import("/src/combat.js"); return [Store.get(id).state.hp, Combat.load().combatants.find((x) => x.charId === id).hp]; }, heroId);
    const [g, q] = [await hp(gm), await hp(pl)];
    t.ok(`app: sheet and fight card agree on both phones (GM ${g}, player ${q})`, g[0] === g[1] && q[0] === q[1] && g[0] === q[0]);
    t.eq("app: no write refused by the app's own rules", hub2.denials.map((d) => d.path), []);
    await gm.close(); await pl.close(); hub2.close();
  },
};
