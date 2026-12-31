/* adventure.js — the Adventure feed: the Story tab's one screen for solo and group play.
   The whole game writes itself into it as short prose with the mechanics in small print:
   skill / attack / cast / death rolls (via Table.logRoll → "adv:roll"), rests ("adv:rest"
   from Sheet.rest), HP / WP / conditions / gear / coins / skill and ability changes on the
   heroes this device plays (a diff watcher), the fight (start, blows, foes falling, a summary
   card), GM phases and messages, and every solo-tool result. Play is organised as sessions →
   scenes (place + hook), with a shift clock (Morning · Day · Evening · Night) whose turning
   re-opens the once-per-shift round and stretch rests. Quests (open threads), NPCs and places
   visited are kept with the story. A prompt bar asks "What do you do?" with chips that fit the
   moment; during a fight a pinned fight card takes its place.
   Storage: dragonbane.adventure:<scope> — scope = camp:<id> (synced campaign, one shared party
   feed at campaigns/{id}/adventure/{meta,entries}), hero:<id> (Solo mode with a linked hero),
   or local. No rules live here: every action calls an existing rules function. */
import { $, DB, Dice, el, esc, sectionTitle, uid, helpBox, glossLine, leadWhy } from './core.js';
import { modal, showToast, showUndoToast, confirmModal, promptModal, closeAllModals } from './ui.js';
import { Wizard } from './wizard.js';
import { icon } from './icons.js';
import { crest, illo, dayDial, emblem } from './graphics.js';
import { Settings } from './settings.js';
import { Store } from './store.js';
import { Sync } from './sync.js';
import { Table } from './table.js';
import { Combat } from './combat.js';
import { Roller } from './roller.js';
import { Sheet } from './sheet.js';
import { SoloMode } from './solo.js';
import { Action } from './action.js';
import { Router } from './router.js';
import { effHpMax, effWpMax, heroArmor } from './derived.js';
import { openChapter } from './library.js';

const SHIFTS = ["Morning", "Day", "Evening", "Night"];
const SHIFT_LINE = ["Morning comes.", "The day wears on.", "Evening falls.", "Night closes in."];
const blank = () => ({ v: 1, sessions: [], scenes: [], entries: [], clock: { day: 1, shift: 0 }, threads: [], npcs: [], places: [], party: [], fight: null });
const memo2 = (raw, names, party) => ({ raw, names, party });
// ---- Synced meta: one key per item ----
const BY_ID = ["sessions", "scenes", "threads", "npcs"];
const fbKey = (s) => encodeURIComponent(String(s)).replace(/\./g, "%2E").replace(/[#$\[\]]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
const itemKey = (k, x) => (k === "places" ? fbKey(String(x.name || "").toLowerCase()) : k === "party" ? fbKey(x) : fbKey(x.id));
const numericKeys = (o) => Object.keys(o).every((x) => /^\d+$/.test(x));
function listOf(k, o) {
  const ents = Object.entries(o).filter(([, v]) => v != null);
  if (numericKeys(o)) return ents.sort((a, b) => a[0] - b[0]).map(([, v]) => v);   // older plain list
  if (k === "party") return ents.map(([key, v]) => (v === true ? decodeURIComponent(key) : v));
  const vals = ents.map(([, v]) => v);
  if (k === "places") return vals.sort((a, b) => (a.first || 0) - (b.first || 0));
  return vals.sort((a, b) => String(a.id).localeCompare(String(b.id)));   // ids start with their creation time
}
// What changed between two metas, as an update of separate paths (null = removed).
function metaChanges(prev, next, legacy) {
  const ups = {}, J = (v) => JSON.stringify(v ?? null), clean = (v) => (v == null ? null : JSON.parse(JSON.stringify(v)));
  Object.keys({ ...prev, ...next }).forEach((k) => {
    if (k === "entries") return;
    const isList = BY_ID.includes(k) || k === "places" || k === "party";
    if (!isList) { if (J(prev[k]) !== J(next[k])) ups[k] = clean(next[k]); return; }
    const toMap = (arr) => { const m = {}; (arr || []).forEach((x) => { if (x != null && (k === "party" || k === "places" || x.id)) m[itemKey(k, x)] = k === "party" ? true : x; }); return m; };
    const b = toMap(next[k]);
    if (legacy && legacy[k]) { ups[k] = Object.keys(b).length ? clean(b) : null; return; }   // rewrite an older plain list once
    const a = toMap(prev[k]);
    Object.keys(b).forEach((x) => { if (J(a[x]) !== J(b[x])) ups[k + "/" + x] = clean(b[x]); });
    Object.keys(a).forEach((x) => { if (!(x in b)) ups[k + "/" + x] = null; });
  });
  return ups;
}
const LISTS = ["sessions", "scenes", "entries", "threads", "npcs", "places", "party"];
const pick = (arr, seed) => arr[Math.abs(seed | 0) % arr.length];
// Possessive of a hero's name without a quoted nickname: Orla "Quickhand" → Orla's.
const poss = (n) => (String(n).split(/\s*["“”„«]/)[0].trim() || String(n)) + "'s";
const ini = (n) => { const w = String(n || "?").trim().split(/\s+/); return (w.length > 1 ? w[0][0] + w[w.length - 1][0] : w[0].slice(0, 2)).toUpperCase(); };
const ENTRY_IC = { roll: "dice", attack: "swords", cast: "sparkle", death: "skull", rest: "tent", time: "hourglass", hurt: "drop", heal: "heart", cond: "warn", loot: "pack", coin: "scales", adv: "medal", fight: "swords", foe: "swords", round: "hourglass", oracle: "orb", inspire: "bulb", twist: "dragon", travel: "tree", camp: "tent", mishap: "storm", note: "journal", gm: "horn", phase: "compass", quest: "thread", npc: "people", solo: "medal" };

export const Adventure = {
  remote: null,     // synced campaign: { ...meta, entries }
  refs: [],
  _snaps: {},       // heroId → last seen snapshot (diff watcher)
  _deathLogged: {}, // heroId → death-roll failures already written by the death roll's own line
  _quiet: {},       // heroId → ts: skip HP/WP lines right after a rest (the rest line says it)
  _cb: null,        // last seen combat snapshot

  // ---- Where the story lives --------------------------------------------
  synced() { return Table.synced(); },
  scope() {
    if (this.synced()) return "camp:" + Sync.campaign.id;
    // Solo mode: the story you are in (a hero's own, or one a co-op party shares) — see setHero().
    if (Settings.soloMode()) {
      let s = null; try { s = localStorage.getItem(this.SCOPE_KEY); } catch (_) {} if (s) return s;
      if (SoloMode.heroId()) return "hero:" + SoloMode.heroId();
      // No hero picked yet: the hero you play has their own story. A hero already named in the
      // older shared ("local") story keeps it, so no game is lost; a new hero starts empty.
      const h = this.hero();
      if (h && !this.inLocal(h)) return "hero:" + h.id;
      return "local";
    }
    // Solo off: the group's own table story. An older solo story kept in "local" stays there for
    // its hero (nothing deleted); the group gets its own ("table").
    return this.localSolo() ? "table" : "local";
  },
  // Was the shared "local" story played solo? Its mode says so; an older one without a mode is solo
  // if it holds solo-only lines (oracle answers, Surprise me, twists, mission marks).
  localSolo() {
    let raw = null; try { raw = localStorage.getItem("dragonbane.adventure:local"); } catch (_) {}
    if (!raw) return false;
    if (this._soloMemo && this._soloMemo.raw === raw) return this._soloMemo.v;
    let st = null; try { st = JSON.parse(raw); } catch (_) { st = null; }
    const v = !!st && (st.mode ? st.mode === "solo" : (st.entries || []).some((e) => e && ["oracle", "inspire", "twist", "solo"].includes(e.kind)));
    this._soloMemo = { raw, v }; return v;
  },
  // Does the shared "local" story already belong to this hero (they play in it)?
  inLocal(h) {
    let raw = null; try { raw = localStorage.getItem("dragonbane.adventure:local"); } catch (_) {}
    if (!raw) return false;
    const memo = this._localMemo;
    if (!memo || memo.raw !== raw) {
      let st = null; try { st = JSON.parse(raw); } catch (_) { st = null; }
      const ents = (st && Array.isArray(st.entries)) ? st.entries : [];
      this._localMemo = memo2(raw, new Set(ents.map((e) => e && e.hero).filter(Boolean)), new Set((st && Array.isArray(st.party)) ? st.party : []));
    }
    const m = this._localMemo;
    // A story that names no hero yet (only a scene so far) belongs to whoever plays it now.
    return m.names.has(h.identity && h.identity.name) || m.party.has(h.id) || (!m.names.size && !m.party.size);
  },
  key() { return "dragonbane.adventure:" + this.scope(); },
  // Who runs scenes, the clock and sessions: the GM in a synced campaign, anyone otherwise.
  canRun() { return !this.synced() || Table.isGm(); },
  norm(st) {
    const b = blank();
    Object.keys(b).forEach((k) => { if (st[k] == null) st[k] = b[k]; });
    // A synced story keeps each list item under its own key (scenes, quests, people… by id, places by
    // name, the party as {heroId: true}) so two phones' changes never overwrite each other. Older
    // campaigns stored plain lists (index keys); both read the same.
    LISTS.forEach((k) => { if (!Array.isArray(st[k])) st[k] = st[k] && typeof st[k] === "object" ? listOf(k, st[k]) : []; });
    st.clock = { day: +st.clock.day || 1, shift: +st.clock.shift || 0, restIdx: st.clock.restIdx ?? null };
    // A synced story comes back from Firebase without its empty lists (a fight with nobody down yet).
    if (st.fight) ["heroes", "foes", "downed"].forEach((k) => { if (!Array.isArray(st.fight[k])) st.fight[k] = st.fight[k] && typeof st.fight[k] === "object" ? Object.values(st.fight[k]) : []; });
    return st;
  },
  load() {
    let st = null;
    if (this.synced()) st = this.remote ? JSON.parse(JSON.stringify(this.remote)) : null;
    else { try { st = JSON.parse(localStorage.getItem(this.key())); } catch (_) { st = null; } }
    return this.norm(st || this.migrate());
  },
  // The old solo journal (scene note, log, threads, NPCs) becomes the start of this story.
  migrate() {
    const st = blank(); const s = this.scope();
    const jk = s.startsWith("hero:") ? "dragonbane.soloJournal:" + s.slice(5) : s === "local" ? "dragonbane.soloJournal:global" : null;
    let j = null; try { j = jk && JSON.parse(localStorage.getItem(jk)); } catch (_) { j = null; }
    if (!j) return st;
    st.entries = (j.entries || []).filter((e) => e && e.text).map((e) => ({ id: uid(), ts: e.ts || Date.now(), kind: e.kind || "note", text: e.text }));
    st.threads = (j.threads || []).map((t) => ({ id: t.id || uid(), text: t.text, done: !!t.done }));
    st.npcs = (j.npcs || []).map((n) => ({ id: n.id || uid(), name: n.name, note: n.note || "" }));
    if (j.scene) {
      const ses = { id: uid(), n: 1, startedAt: Date.now() }; st.sessions.push(ses);
      st.scenes.push({ id: uid(), sessionId: ses.id, place: "Where we left off", hook: j.scene, startedAt: Date.now(), day: 1, shift: 0 });
    }
    return st;
  },
  // Write the state (meta) and append new entries.
  write(st, adds = [], meta = true) {
    const sc = this.scene(st);
    adds.forEach((e) => { e.id = e.id || uid(); e.ts = e.ts || Date.now(); if (!e.sceneId && sc) e.sceneId = sc.id; if (Sync && Sync.uid) e.by = Sync.uid; Object.keys(e).forEach((k) => e[k] == null && delete e[k]); });
    if (this.synced()) {
      const base = `campaigns/${Sync.campaign.id}/adventure`;
      if (meta) {
        const m = { ...st }; delete m.entries;
        const ups = metaChanges(this._metaSeen || {}, m, this._legacy);
        this._legacy = null; this._metaSeen = JSON.parse(JSON.stringify(m));
        this.remote = { ...st, entries: (this.remote && this.remote.entries) || [] };
        if (Object.keys(ups).length) Sync.db.ref(base + "/meta").update(ups).catch(() => {});
      }
      // Shared story lines carry the server's time (at), so a phone whose clock is off can't put its lines out of order.
      const AT = window.firebase && firebase.database && firebase.database.ServerValue ? firebase.database.ServerValue.TIMESTAMP : null;
      adds.forEach((e) => { const { id, ...rest } = e; if (AT) rest.at = AT; Sync.db.ref(base + "/entries").push(rest).catch(() => {}); });
    } else {
      st.entries.push(...adds);
      st.entries = st.entries.slice(-2000);   // kept for the story and problem reports
      if (!st.mode) st.mode = Settings.soloMode() ? "solo" : "group";   // set once: which way this story is played
      try { localStorage.setItem(this.key(), JSON.stringify(st)); } catch (_) {}
    }
    this.changed();
  },
  attach() {
    this.detach();
    if (!this.synced()) return;
    const base = `campaigns/${Sync.campaign.id}/adventure`;
    this.remote = blank();
    const me = Sync.db.ref(base + "/meta");
    me.on("value", (s) => { const ents = (this.remote && this.remote.entries) || []; const raw = s.val() || {};
      this._legacy = {}; [...BY_ID, "places", "party"].forEach((k) => { if (raw[k] && typeof raw[k] === "object" && numericKeys(raw[k])) this._legacy[k] = true; });
      const nm = this.norm(JSON.parse(JSON.stringify(raw))); delete nm.entries; this._metaSeen = JSON.parse(JSON.stringify(nm));
      this.remote = { ...this.norm(raw), entries: ents }; this.clockSeen(this.remote.clock); this.changed(); });
    const en = Sync.db.ref(base + "/entries").limitToLast(300);
    en.on("value", (s) => { const l = []; s.forEach((x) => { const v = x.val() || {}; l.push({ id: x.key, ...v, ts: typeof v.at === "number" ? v.at : v.ts }); }); l.sort((a, b) => a.ts - b.ts); this.remote = { ...(this.remote || blank()), entries: l }; this.changed(); });
    this.refs = [me, en];
  },
  detach() { this.refs.forEach((r) => r.off()); this.refs = []; this.remote = null; this._clockIdx = null; this._metaSeen = null; this._legacy = null; },
  changed() {
    try { window.dispatchEvent(new Event("adventure:changed")); } catch (_) {}
    if (this._refresh && $("#screen").dataset.route === "adventure") this._refresh();
  },
  // Start a new story: delete this one (feed, sessions, scenes, quests, people, places, clock).
  // Heroes, their sheets and the fight tracker are untouched. Synced: the GM only (rules allow the
  // GM to delete entries); one device: Undo for a few seconds.
  async clearStory() {
    if (!this.canRun()) { showToast("Only the GM can start a new story for the party.", "warn"); return; }
    if (!this.hasStory()) { showToast("This story is already empty.", "info"); return; }
    const who = this.synced() ? "the party's story" : (() => { const s = this.scope(); const h = s.startsWith("hero:") && Store.get(s.slice(5)); return h ? `${h.identity.name}'s story` : "this story"; })();
    const ok = await confirmModal(`Delete ${who} and start a new one? The story so far, its scenes, quests, people, places and the clock are wiped. Your heroes are not touched.`, { title: "Start a new story", okText: "Delete and start over", danger: true });
    if (!ok) return;
    if (this.synced()) {
      const base = `campaigns/${Sync.campaign.id}/adventure`;
      const s = await Sync.db.ref(base + "/entries").once("value").catch(() => null);
      const del = {}; if (s) s.forEach((x) => { del[x.key] = null; });
      if (Object.keys(del).length) await Sync.db.ref(base + "/entries").update(del).catch(() => {});
      this.remote = { ...blank() };
      await Sync.db.ref(base + "/meta").set(JSON.parse(JSON.stringify((({ entries, ...m }) => m)(blank())))).catch(() => {});
      this._clockIdx = null; this.changed();
      showToast("A new story begins.", "success");
      return;
    }
    const key = this.key(), s = this.scope();
    const jk = s.startsWith("hero:") ? "dragonbane.soloJournal:" + s.slice(5) : s === "local" ? "dragonbane.soloJournal:global" : null;
    let prev = null, prevJ = null; try { prev = localStorage.getItem(key); prevJ = jk && localStorage.getItem(jk); } catch (_) {}
    // Save an empty story (and drop the old solo journal, or it would be migrated straight back in).
    try { localStorage.setItem(key, JSON.stringify(blank())); if (jk) localStorage.removeItem(jk); localStorage.removeItem("dragonbane.missionSkip:" + this.scope()); } catch (_) {}
    this._clockIdx = null; this.changed();
    showUndoToast("Story deleted — a new one begins.", () => { try { if (prev != null) localStorage.setItem(key, prev); if (jk && prevJ != null) localStorage.setItem(jk, prevJ); } catch (_) {} this.changed(); });
  },
  hasStory() { try { const st = this.load(); return st.entries.length > 0 || st.scenes.length > 0; } catch (_) { return false; } },

  // ---- Sessions, scenes, clock -------------------------------------------
  session(st) { return [...st.sessions].reverse().find((s) => !s.endedAt) || null; },
  scene(st) { return [...st.scenes].reverse().find((s) => !s.endedAt) || null; },
  clockText(c) { return `Day ${c.day} · ${SHIFTS[c.shift] || SHIFTS[0]}`; },
  openSession(st, adds) {
    let s = this.session(st);
    if (!s) { s = { id: uid(), n: st.sessions.length + 1, startedAt: Date.now() }; st.sessions.push(s); adds.push({ kind: "session", text: `Session ${s.n} begins`, mech: this.clockText(st.clock) }); }
    return s;
  },
  post(e) {
    const st = this.load(); const adds = [];
    const had = !!this.session(st);
    this.openSession(st, adds);
    adds.push({ kind: e.kind || "note", text: e.text || "", mech: e.mech || null, tone: e.tone || null, hero: e.hero || null });
    this.write(st, adds, !had);
  },
  startScene({ place, hook, passShift, quest, expect }) {
    const st = this.load(); const adds = [];
    const ses = this.openSession(st, adds);
    const old = this.scene(st);
    if (old) { old.endedAt = Date.now(); old.summary = old.summary || this.sceneStats(st, old); adds.push({ kind: "sceneEnd", sceneId: old.id, text: old.place, mech: old.summary }); }
    if (passShift) adds.push(this.advance(st));
    place = String(place || "").trim() || "Somewhere new";
    const sc = { id: uid(), sessionId: ses.id, place, hook: String(hook || "").trim(), moment: String(expect || "").trim(), startedAt: Date.now(), day: st.clock.day, shift: st.clock.shift };
    st.scenes.push(sc);
    const p = st.places.find((x) => x.name.toLowerCase() === place.toLowerCase());
    if (p) p.count = (p.count || 1) + 1; else st.places.push({ name: place, first: Date.now(), count: 1 });
    adds.push({ kind: "scene", sceneId: sc.id, text: place, mech: sc.hook || null });
    // The scene's goal can become a quest in the same step (asked in New scene).
    if (quest && sc.hook && !st.threads.some((t) => t.text.toLowerCase() === sc.hook.toLowerCase())) {
      st.threads.push({ id: uid(), text: sc.hook, done: false, ts: Date.now() });
      adds.push({ kind: "quest", sceneId: sc.id, text: `New quest: ${sc.hook}` });
    }
    if (sc.moment) adds.push({ kind: "note", sceneId: sc.id, text: sc.moment, mech: "Where you are · what you expect" });
    this.write(st, adds);
    return sc;
  },
  // "4 rolls · 1 Dragon · 7 damage taken · 2 foes down" for a scene.
  sceneStats(st, sc) {
    const es = st.entries.filter((e) => e.sceneId === sc.id);
    const rolls = es.filter((e) => ["roll", "attack", "cast", "death"].includes(e.kind)).length;
    const dragons = es.filter((e) => e.tone === "dragon").length, demons = es.filter((e) => e.tone === "demon").length;
    const dmg = es.filter((e) => e.kind === "hurt").reduce((a, e) => a + (+e.n || 0), 0);
    const down = es.filter((e) => e.kind === "foe" && e.tone === "down").length;
    const bits = [];
    if (rolls) bits.push(`${rolls} roll${rolls > 1 ? "s" : ""}`);
    if (dragons) bits.push(`${dragons} Dragon${dragons > 1 ? "s" : ""}`);
    if (demons) bits.push(`${demons} Demon${demons > 1 ? "s" : ""}`);
    if (dmg) bits.push(`${dmg} damage taken`);
    if (down) bits.push(`${down} foe${down > 1 ? "s" : ""} down`);
    return bits.join(" · ") || "a quiet scene";
  },
  // "Where is the hero now?" — the line the scene card shows; changing it writes a line.
  setMoment(text) {
    text = String(text || "").trim(); if (!text) return;
    const st = this.load(); const sc = this.scene(st); if (!sc) return;
    sc.moment = text;
    this.write(st, [{ kind: "note", sceneId: sc.id, text, mech: "Where you are now" }]);
  },
  // After an oracle answer in a dialog: "So what happens?" (becomes the Now: line) and Continue (closes).
  afterAnswer(no, extreme, kind = "oracle") {
    const insp = kind === "inspire";
    const wrap = el(`<div class="roll-after ${insp ? "inspire-after" : "oracle-after"}"></div>`);
    const sc = this.scene(this.load());
    let ta = null;
    if (sc && this.canRun()) {
      const q = insp ? "What happens? Turn the words into it." : extreme ? "What extra happens?" : "So what happens?";
      const ph = insp ? "e.g. A cloaked thief slips through the door ahead of me" : no ? "e.g. He shrugs and turns away" : "e.g. He shouts for the others";
      wrap.appendChild(el(`<p class="stat-line">${q} <small>(optional — it becomes where you are now)</small></p>`));
      ta = el(`<textarea data-bot="${kind}-what" rows="2" class="u-w100-mt1" aria-label="${q}" placeholder="${ph}"></textarea>`);
      wrap.appendChild(this.spark(ta, `${kind}-what-spark`));
    }
    const go = el(`<button type="button" class="btn block u-mt2" data-bot="${kind}-continue">Continue</button>`);
    go.onclick = () => {
      if (ta && ta.value.trim()) this.setMoment(ta.value);
      const x = go.closest(".modal-card")?.querySelector("[data-bot=modal-close]"); if (x) x.click();
    };
    wrap.appendChild(go);
    // One bright button: once answered, Continue is the next step (Ask / Roll stay, quiet), and it comes into view.
    setTimeout(() => {
      const card = go.closest(".modal-card"); if (!card) return;
      card.querySelectorAll("[data-bot=oracle-ask], [data-bot=inspire-roll]").forEach((b) => b.classList.add("secondary"));
      try { go.scrollIntoView({ block: "nearest" }); } catch (_) {}
    }, 0);
    return wrap;
  },
  heroName() { const h = this.hero(); return h ? h.identity.name : "your hero"; },
  async momentDialog() {
    const st = this.load(); const sc = this.scene(st); if (!sc) return;
    const v = await promptModal(`Where is ${this.heroName()} now, and what is happening?`, { title: "Where are you now?", wrap: (inp) => this.spark(inp, "now-spark"), defaultValue: sc.moment || sc.expect || "", placeholder: "e.g. Crouched by the tower gate, watching two guards", okText: "Save" });
    if (v !== null) this.setMoment(v);
  },
  // The guided scene check: the official oracle (Even odds, 1D6) answers "does it go as you expect?".
  // A no (or an extreme answer) brings Inspiration words to change the scene with. No new rules.
  sceneCheck() {
    const st = this.load(); const sc = this.scene(st); if (!sc) return;
    const solo = typeof DRAGONBANE_SOLO !== "undefined" ? DRAGONBANE_SOLO : null;
    if (!solo || !solo.fortune) return;
    const n = Dice.d(6);
    const row = solo.fortune.chart.find((r) => (r.d6 === "1" && n === 1) || (r.d6 === "6" && n === 6) || (r.d6 === "2-3" && (n === 2 || n === 3)) || (r.d6 === "4-5" && (n === 4 || n === 5))) || solo.fortune.chart[0];
    const insp = solo.inspiration || [];
    const pick = () => insp.find((x) => x.d20 === Dice.d(20)) || insp[0];
    const words = n <= 3 || n === 6 ? `${pick().action} · ${pick().attribute} · ${pick().thing}` : "";
    const say = { 1: "No — and worse: something works against you.", 2: "No — something is different.", 3: "No — something is different.", 4: "Yes — as you expect.", 5: "Yes — as you expect.", 6: "Yes — and better: something helps you." }[n];
    // The answer is written into the story at once (a reload before Keep going must not lose it).
    // When it doesn't go as expected, the expectation stops being the Now: line until you say what you see.
    const asExpected = n === 4 || n === 5;
    sc.expect = sc.expect || sc.moment || "";
    if (!asExpected) sc.moment = "";
    this.write(st, [{ kind: "oracle", sceneId: sc.id, text: `Does it go as expected? → ${row.yesNo}`, mech: `Oracle · 1D6 ${n}${words ? " · " + words : ""}` }]);
    const m = modal("Does it go as you expect?");
    m.body.appendChild(el(`<div class="scene-check" data-bot="scene-check-result" data-bot-roll="${n}" data-bot-answer="${esc(row.yesNo)}"><span class="sc-die">${n}</span><div><b>${esc(row.yesNo)}</b><p>${esc(say)}</p>${words ? `<p class="sc-words">Say how, with: <b>${esc(words)}</b></p>` : ""}</div></div>`));
    m.body.appendChild(el(leadWhy("", `The oracle at even odds: 1D6 → ${n}. 4–5 is yes, 2–3 is no, a 6 is yes and better, a 1 is no and worse (the solo rules' Fortune Chart). A 1 or 6 is an extreme answer.`)));
    m.body.appendChild(el(`<label class="stat-line u-mt2" for="adv-moment">Where is ${esc(this.heroName())} now?</label>`));
    const box = el(`<textarea id="adv-moment" data-bot="scene-moment" rows="2" class="u-w100-mt1" placeholder="Say what you see — change it if the answer was no"></textarea>`);
    box.value = sc.moment || sc.expect || ""; m.body.appendChild(box);
    const go = el(`<button class="btn block u-mt3" data-bot="scene-moment-go">Keep going</button>`);
    go.onclick = () => {
      const st2 = this.load(); const sc2 = this.scene(st2); if (!sc2) { m.close(); return; }
      const v = box.value.trim();
      if (v && v !== sc2.moment) { sc2.moment = v; this.write(st2, [{ kind: "note", sceneId: sc2.id, text: v, mech: "Where you are now" }]); }
      m.close();
    };
    m.body.appendChild(go);
  },
  endScene(summary) {
    const st = this.load(); const sc = this.scene(st); if (!sc) return;
    sc.endedAt = Date.now(); sc.summary = String(summary || "").trim() || this.sceneStats(st, sc);
    this.write(st, [{ kind: "sceneEnd", sceneId: sc.id, text: sc.place, mech: sc.summary }]);
  },
  // One shift passes: the clock turns and once-per-shift rests come back (core rule).
  advance(st) {
    st.clock.shift += 1;
    if (st.clock.shift > 3) { st.clock.shift = 0; st.clock.day += 1; }
    this._clockIdx = st.clock.day * 4 + st.clock.shift;
    this.resetRests();
    return { kind: "time", text: SHIFT_LINE[st.clock.shift], mech: this.clockText(st.clock) };
  },
  passShift(why) {
    const st = this.load(); const adds = [];
    this.openSession(st, adds);
    const t = this.advance(st);
    if (why) t.text = why + " " + t.text;
    adds.push(t);
    this.write(st, adds);
  },
  resetRests() {
    Table.myHeroes().forEach((h) => { if (h.state && (h.state.roundRestUsed || h.state.stretchRestUsed)) Store.update(h.id, (ch) => { ch.state.roundRestUsed = false; ch.state.stretchRestUsed = false; }); });
  },
  // A synced player sees the GM turn the clock: their own heroes' once-per-shift rests come back.
  clockSeen(c) {
    const idx = (c.day || 1) * 4 + (c.shift || 0);
    if (this._clockIdx != null && idx > this._clockIdx) this.resetRests();
    this._clockIdx = idx;
  },
  sessionRecap(st, ses) {
    const scenes = st.scenes.filter((s) => s.sessionId === ses.id);
    const ids = new Set(scenes.map((s) => s.id));
    // A line in one of this session's scenes belongs to it whatever its clock says (phones' clocks differ).
    const es = st.entries.filter((e) => (e.sceneId ? ids.has(e.sceneId) : e.ts >= ses.startedAt));
    const places = [...new Set(scenes.map((s) => s.place))];
    const rolls = es.filter((e) => ["roll", "attack", "cast", "death"].includes(e.kind)).length;
    const dragons = es.filter((e) => e.tone === "dragon").length, demons = es.filter((e) => e.tone === "demon").length;
    const down = es.filter((e) => e.kind === "foe" && e.tone === "down").length;
    const ups = es.filter((e) => e.kind === "adv").map((e) => e.text);
    const quests = st.threads.filter((t) => t.done && t.doneAt >= ses.startedAt).map((t) => t.text);
    const lines = [];
    lines.push(places.length ? `Visited ${places.join(", ")}.` : "No scenes this session.");
    const b = [];
    if (rolls) b.push(`${rolls} rolls`); if (dragons) b.push(`${dragons} Dragon${dragons > 1 ? "s" : ""}`); if (demons) b.push(`${demons} Demon${demons > 1 ? "s" : ""}`); if (down) b.push(`${down} foe${down > 1 ? "s" : ""} defeated`);
    if (b.length) lines.push(b.join(" · ") + ".");
    if (quests.length) lines.push(`Quests resolved: ${quests.join("; ")}.`);
    if (ups.length) lines.push(ups.join(" "));
    // What the oracle answered and what you noted (the last few of each).
    const asks = es.filter((e) => e.kind === "oracle").map((e) => e.text).slice(-3);
    if (asks.length) lines.push(`The oracle: ${asks.join("; ")}.`);
    const notes = es.filter((e) => e.kind === "note").map((e) => e.text).slice(-3);
    if (notes.length) lines.push(`Notes: ${notes.join("; ")}.`);
    return lines.join(" ").replace(/\.\./g, ".");
  },
  // End the session: close the scene, write the recap, then advancement through the
  // rules' own flows (group: the five questions + rolls; solo: Mission +5 when earned).
  async endSession() {
    if (!(await confirmModal("End the session? The scene closes, a recap is written, then advancement.", { title: "End session", okText: "End session" }))) return;
    const st = this.load(); const ses = this.session(st); const adds = [];
    const sc = this.scene(st);
    if (sc) { sc.endedAt = Date.now(); sc.summary = sc.summary || this.sceneStats(st, sc); adds.push({ kind: "sceneEnd", sceneId: sc.id, text: sc.place, mech: sc.summary }); }
    let recap = "A short session.";
    if (ses) { recap = this.sessionRecap(st, ses); ses.endedAt = Date.now(); ses.recap = recap; adds.push({ kind: "sessionEnd", text: `Session ${ses.n} ends`, mech: recap }); }
    this.write(st, adds);
    try { localStorage.setItem("dragonbane.sessionsEnded", String((+localStorage.getItem("dragonbane.sessionsEnded") || 0) + 1)); } catch (_) {}
    const h = this.hero();
    // A synced GM calls it for every phone; each player advances their own hero there.
    if (this.synced() && Table.isGm()) Table.partyAction("endSession");
    if (this.synced() && !Table.myHeroes().some((c) => c.owner === Sync.uid)) return;
    // Everyone at this device who played this session: the active hero, the co-op party,
    // and any hero the story mentions — each gets their own advancement (one device, many players).
    const cast = this.cast(st);
    const solo = Settings.soloMode();
    const advance = (c) => { Sheet.use(c.id); if (solo) Sheet.soloMissionMarks(); else Sheet.endSession(); };
    if (!solo && cast.length <= 1) { const c = cast[0] || h; if (c) advance(c); return; }
    const m = modal("Session over");
    m.body.appendChild(el(`<p class="modal-msg">${esc(recap)}</p>`));
    if (cast.length) m.body.appendChild(el(`<p class="stat-line">${solo ? "Did you finish your mission (the goal your hero set out to do)? If yes, each hero picks 5 skills to mark, then rolls to see which improve. If not, the mission goes on next session." : "Each hero answers the advancement questions and rolls for their marked skills."}</p>`));
    cast.forEach((c) => {
      const b = el(`<button class="btn block u-mt2" data-bot="advance-hero" data-bot-name="${esc(c.identity.name)}">${solo ? "🏅" : "🎲"} ${esc(c.identity.name)} — ${solo ? "yes, mission done: mark 5 skills" : "advancement"}</button>`);
      b.onclick = () => { b.disabled = true; b.textContent = `✓ ${c.identity.name}`; b.dataset.botDone = "1"; advance(c); };
      m.body.appendChild(b);
    });
    const ok = el(`<button class="btn ghost block u-mt2" data-bot="session-close">${solo && cast.length ? "No, the mission isn't finished — close" : "Done"}</button>`); ok.onclick = () => m.close(); m.body.appendChild(ok);
  },

  // ---- The hero this device plays in the feed ----------------------------
  hero() {
    if (Settings.soloMode()) { const l = SoloMode.linkedHero(); if (l) return l; }
    let last = null; try { last = localStorage.getItem("dragonbane.lastHero"); } catch (_) {}
    const mine = Table.myHeroes();
    return mine.find((c) => c.id === last) || mine[0] || null;
  },
  // Playing as another hero. Solo mode: if a story is under way and this hero is not in it,
  // ask whether they join it (GM-less co-op: one shared story) or open their own story.
  SCOPE_KEY: "dragonbane.advScope",
  async setHero(id) {
    try { if (id) localStorage.setItem("dragonbane.lastHero", id); } catch (_) {}
    if (!Settings.soloMode()) return;
    const HOME = "dragonbane.advHome";
    const homes = () => { try { return JSON.parse(localStorage.getItem(HOME)) || {}; } catch (_) { return {}; } };
    const setScope = (v) => { try { if (v) localStorage.setItem(this.SCOPE_KEY, v); else localStorage.removeItem(this.SCOPE_KEY); if (v && id) { const h = homes(); h[id] = v; localStorage.setItem(HOME, JSON.stringify(h)); } } catch (_) {} };
    const st = this.load(), cur = this.scope();
    const prevHero = SoloMode.heroId();
    if (!id) { SoloMode.setHero(null); setScope(null); return; }
    // A hero who already has a story (their own, or a party's they joined) goes back to it.
    const home = homes()[id];
    if (home && home !== cur) { SoloMode.setHero(id); setScope(home); return; }
    if (!st.party.length && prevHero) st.party.push(prevHero);
    const inStory = st.party.includes(id) || cur === "hero:" + id;
    const busy = st.entries.length > 0 && cur.startsWith("hero:") && cur !== "hero:" + id;
    if (inStory || !busy) { SoloMode.setHero(id); setScope(inStory ? cur : "hero:" + id); return; }
    const c = Store.get(id), name = c ? c.identity.name : "This hero";
    const join = await confirmModal(`${name} is not in this story yet. Play together (one shared story), or open ${name}'s own story?`, { title: "Who is in this story?", okText: "Play together", cancelText: "Own story", dismissValue: null });
    if (join === null) return;   // closed (✕, Escape, outside): nothing changes
    SoloMode.setHero(id);
    if (join) { st.party.push(id); setScope(cur); this.write(st, [{ kind: "note", text: `${name} joins the party.` }]); }
    else setScope("hero:" + id);
  },

  // ---- Prose ---------------------------------------------------------------
  // A roll from Table.logRoll → one line of story + the numbers in small print.
  fromRoll(e) {
    if (window.__practiceRoll) return;   // the tour's practice roll stays out of the story
    const h = e.hero || "Someone", seed = (e.roll || 0) + String(e.label || "").length + (e.ts || 0);
    const res = e.dragon ? "Dragon" : e.demon ? "Demon" : e.success ? "success" : "failure";
    const tone = e.dragon ? "dragon" : e.demon ? "demon" : e.success ? "ok" : "bad";
    const mech = `${e.label || ""}${e.roll != null ? ` · rolled ${e.roll}${e.target != null ? `, needed ${e.target} or less` : ""}` : ""} · ${res}${e.pushed ? ` · pushed (${e.pushed})` : ""}`;
    let text;
    if (e.kind === "solo") { this.post({ kind: "solo", text: `${h} returns from the mission — ${String(e.text || "").replace(/^solo mission — /, "")}.`, tone: "adv", hero: h }); return; }
    const sk = e.label || "it";
    if (e.kind === "attack") {
      const w = String(e.label || "weapon").toLowerCase();
      text = e.dragon ? pick([`${h} lands a perfect blow with the ${w}!`, `A Dragon — ${poss(h)} ${w} strikes true and deep.`], seed)
        : e.demon ? pick([`${h} fumbles the ${w}!`, `A Demon — ${poss(h)} ${w} goes horribly wrong.`], seed)
        : e.success ? pick([`${h} strikes with the ${w}.`, `${poss(h)} ${w} finds its mark.`, `${h} lands a blow with the ${w}.`], seed)
        : pick([`${h} swings the ${w} and misses.`, `${poss(h)} ${w} cuts only air.`, `${poss(h)} attack is turned aside.`], seed);
    } else if (e.kind === "cast") {
      const sp = String(e.label || "").replace(/^Cast /, "");
      text = e.dragon ? `${h} casts ${sp} — the magic surges with dragon-fire!` : e.demon ? `${poss(h)} ${sp} backfires — magic runs wild!`
        : e.success ? pick([`${h} casts ${sp}.`, `${h} speaks the words: ${sp} takes hold.`], seed) : pick([`${poss(h)} ${sp} fizzles.`, `${h} reaches for ${sp}, but the power slips away.`], seed);
    } else if (e.kind === "death") {
      if (e.charId) { const dc = Store.get(e.charId); if (dc) this._deathLogged[e.charId] = ((dc.state.deathRolls || {}).failures || 0); }
      text = e.dragon ? `${h} fights back from the brink!` : e.demon ? `${h} slips much closer to death.` : e.success ? `${h} clings to life.` : `${h} slips closer to death.`;
    } else {
      text = e.dragon ? pick([`A Dragon! ${poss(h)} ${sk} succeeds brilliantly.`, `${h} pulls off ${sk} like a legend.`], seed)
        : e.demon ? pick([`A Demon! ${poss(h)} ${sk} goes badly wrong.`, `${poss(h)} ${sk} turns to disaster.`], seed)
        : e.success ? pick([`${h} tries ${sk} — and it works.`, `${poss(h)} ${sk} holds true.`, `${h} pulls it off with ${sk}.`], seed)
        : pick([`${h} tries ${sk}, but it doesn't work out.`, `${poss(h)} ${sk} falls short.`, `${h} attempts ${sk} and fails.`], seed);
    }
    if (e.pushed) text = `${h} pushes the roll (${String(e.pushed)}). ` + text;
    this.post({ kind: e.kind === "skill" ? "roll" : e.kind, text, mech, tone, hero: h });
  },
  fromRest(d) {
    const c = Store.get(d.charId); if (!c) return;
    const h = c.identity.name;
    this._quiet[c.id] = Date.now() + 2500;
    this.snapAll(); // the rest line covers the numbers
    if (d.kind === "shift") {
      const st = this.load(); const adds = [];
      this.openSession(st, adds);
      adds.push({ kind: "rest", text: `${h} sleeps through a shift.`, mech: d.text, tone: "ok", hero: h });
      // A party sleeping together is one shift: the first shift rest turns the clock; more rests
      // before anything else moves it are the same night.
      const idx = st.clock.day * 4 + st.clock.shift;
      if (this.canRun() && st.clock.restIdx !== idx) { adds.push(this.advance(st)); st.clock.restIdx = st.clock.day * 4 + st.clock.shift; }
      this.write(st, adds);
      return;
    }
    this.post({ kind: "rest", text: d.kind === "round" ? `${h} catches their breath.` : `${h} takes a stretch to tend wounds.`, mech: `${d.kind === "round" ? "Round" : "Stretch"} rest · ${d.text}`, tone: "ok", hero: h });
  },
  fromPhase(key) {
    if (!key || key === "combat" || !this.canRun()) return;
    const p = { explore: "The party explores.", travel: "The party sets off on the road.", rest: "The party makes camp to rest.", downtime: "Time to rest, shop and train.", end: "The session draws to a close." }[key];
    if (p) this.post({ kind: "phase", text: p, tone: "gm" });
  },

  // ---- Change watcher: heroes this device plays --------------------------
  snap(c) {
    const items = {};
    ((c.inventory && c.inventory.items) || []).forEach((i) => { const n = i && i.name; if (n) items[n] = (items[n] || 0) + 1; });
    const m = (c.inventory && c.inventory.money) || {};
    return {
      name: c.identity.name, hp: c.state.hp, wp: c.state.wp, hpMax: effHpMax(c), wpMax: effWpMax(c),
      cond: (DB.conditions || []).filter((cn) => c.state.conditions && c.state.conditions[cn.key]).map((cn) => cn.name),
      items, money: { gold: +m.gold || 0, silver: +m.silver || 0, copper: +m.copper || 0 },
      skills: Object.fromEntries(Object.entries(c.skills || {}).map(([n, v]) => [n, v.level])),
      abil: (c.abilities || []).map((a) => a.name),
      dead: ((c.state.deathRolls || {}).failures || 0) >= 3,
      fails: (c.state.deathRolls || {}).failures || 0,
    };
  },
  snapAll() { Table.myHeroes().forEach((c) => { try { this._snaps[c.id] = this.snap(c); } catch (_) {} }); },
  diffHeroes() {
    const out = [];
    Table.myHeroes().forEach((c) => {
      let cur; try { cur = this.snap(c); } catch (_) { return; }
      const prev = this._snaps[c.id]; this._snaps[c.id] = cur;
      if (!prev) return;
      const h = cur.name, quiet = (this._quiet[c.id] || 0) > Date.now();
      if (!quiet) {
        const dh = cur.hp - prev.hp, dw = cur.wp - prev.wp;
        if (dh < 0) out.push(cur.hp <= 0 && prev.hp > 0
          ? { kind: "hurt", n: -dh, text: `${h} takes ${-dh} damage and falls — dying!`, mech: `HP 0/${cur.hpMax} · death rolls begin`, tone: "demon", hero: h }
          : { kind: "hurt", n: -dh, text: pick([`${h} takes ${-dh} damage.`, `${h} is wounded — ${-dh} damage.`], cur.hp + dh), mech: `HP ${cur.hp}/${cur.hpMax}`, tone: "bad", hero: h });
        if (dh > 0) out.push({ kind: "heal", text: prev.hp <= 0 ? `${h} is back on their feet.` : `${h} recovers ${dh} HP.`, mech: `HP ${cur.hp}/${cur.hpMax}`, tone: "ok", hero: h });
        if (dw < 0) out.push({ kind: "heal", text: `${h} spends ${-dw} WP.`, mech: `WP ${cur.wp}/${cur.wpMax}`, tone: "wp", hero: h });
        if (dw > 0) out.push({ kind: "heal", text: `${h} regains ${dw} WP.`, mech: `WP ${cur.wp}/${cur.wpMax}`, tone: "ok", hero: h });
      }
      cur.cond.filter((x) => !prev.cond.includes(x)).forEach((x) => out.push({ kind: "cond", text: `${h} is now ${x.toLowerCase()}.`, mech: `Condition: ${x}`, tone: "bad", hero: h }));
      prev.cond.filter((x) => !cur.cond.includes(x)).forEach((x) => out.push({ kind: "cond", text: `${h} is no longer ${x.toLowerCase()}.`, mech: `Condition cleared: ${x}`, tone: "ok", hero: h }));
      const gained = [], lost = [];
      new Set([...Object.keys(prev.items), ...Object.keys(cur.items)]).forEach((n) => { const d = (cur.items[n] || 0) - (prev.items[n] || 0); if (d > 0) gained.push(n); if (d < 0) lost.push(n); });
      if (gained.length) out.push({ kind: "loot", text: `${h} takes ${gained.join(", ")}.`, mech: "Gear", tone: "ok", hero: h });
      if (lost.length) out.push({ kind: "loot", text: `${h} no longer has ${lost.join(", ")}.`, mech: "Gear", tone: "bad", hero: h });
      const coin = ["gold", "silver", "copper"].map((k) => [k, cur.money[k] - prev.money[k]]).filter(([, d]) => d);
      if (coin.length) out.push({ kind: "coin", text: coin.every(([, d]) => d > 0) ? `${h} pockets some coin.` : coin.every(([, d]) => d < 0) ? `${h} pays out some coin.` : `${poss(h)} purse changes.`, mech: coin.map(([k, d]) => `${d > 0 ? "+" : "−"}${Math.abs(d)} ${k}`).join(" · "), tone: "coin", hero: h });
      Object.entries(cur.skills).forEach(([n, v]) => { if (prev.skills[n] != null && v > prev.skills[n]) out.push({ kind: "adv", text: `${poss(h)} ${n} improves to ${v}.`, mech: `Advancement · ${prev.skills[n]} → ${v}`, tone: "adv", hero: h }); });
      cur.abil.filter((x) => !prev.abil.includes(x)).forEach((x) => out.push({ kind: "adv", text: `${h} gains the heroic ability ${x}.`, mech: "Heroic ability", tone: "adv", hero: h }));
      if (cur.hp > 0) this._deathLogged[c.id] = 0;
      // A blow taken while dying counts as a failed death roll (no HP change, so say it here; a rolled one writes its own line).
      if (cur.hp <= 0 && prev.hp <= 0 && cur.fails > prev.fails && !((this._deathLogged[c.id] || 0) >= cur.fails))
        out.push({ kind: "hurt", text: `${h} is struck while down — a failed death roll.`, mech: `Death rolls ${cur.fails} ✗ of 3`, tone: "demon", hero: h });
      if (cur.dead && !prev.dead) out.push({ kind: "death", text: `${h} has died.`, mech: "Three failed death rolls", tone: "demon", hero: h });
    });
    return out;
  },
  // ---- Change watcher: the fight (written by the GM's device, or the only device) ----
  cbSnap() {
    const s = Combat.load();
    return { round: s.round || 0, list: Object.fromEntries((s.combatants || []).filter((c) => !c.isArmyOfOneSecondary).map((c) => [c.id, { name: c.name, kind: c.kind, charId: c.charId || null, hp: c.hp, maxHp: c.maxHp, companion: !!c.isCompanion }])) };
  },
  diffCombat() {
    const cur = this.cbSnap(), prev = this._cb; this._cb = cur;
    if (!prev || (this.synced() && !Table.isGm())) return [];
    const out = []; const foe = (c) => c && c.kind !== "hero" && !c.companion;
    const curL = Object.values(cur.list), prevL = Object.values(prev.list);
    const started = cur.round > 0 && curL.length && !(prev.round > 0 && prevL.length);
    if (started) {
      const heroes = curL.filter((c) => c.kind === "hero").map((c) => c.name), foes = curL.filter(foe).map((c) => c.name);
      out.push({ kind: "fight", text: foes.length ? `Battle! ${heroes.length ? heroes.join(" and ") + (heroes.length > 1 ? " face" : " faces") : "Facing"} ${foes.join(", ")}.` : "A fight breaks out.", mech: "Round 1 · turn order drawn", tone: "bad", start: { heroes, foes } });
      return out;
    }
    if (!(prev.round > 0 && prevL.length)) return out;
    Object.entries(cur.list).forEach(([id, c]) => {
      const p = prev.list[id];
      if (!p) { if (foe(c)) out.push({ kind: "foe", text: `${c.name} joins the fight.`, mech: c.maxHp ? `HP ${c.hp}/${c.maxHp}` : null, tone: "bad" }); return; }
      if (!foe(c) || c.hp == null || p.hp == null) return;
      if (c.hp < p.hp) out.push(c.hp <= 0 && p.hp > 0 ? { kind: "foe", text: pick([`${c.name} falls!`, `${c.name} goes down.`, `${c.name} is defeated.`], p.hp), mech: `${p.hp - c.hp} damage · HP 0/${c.maxHp}`, tone: "down" } : { kind: "foe", text: `${c.name} takes ${p.hp - c.hp} damage.`, mech: `HP ${c.hp}/${c.maxHp}`, tone: "ok" });
    });
    const ended = !(cur.round > 0 && curL.length);
    const victory = ended && prevL.some(foe) && !curL.some(foe) && curL.length > 0;
    if (victory) Object.entries(prev.list).forEach(([id, p]) => { if (foe(p) && !cur.list[id] && p.hp > 0) out.push({ kind: "foe", text: `${p.name} falls!`, mech: "Defeated", tone: "down" }); });
    if (!ended && cur.round > prev.round) out.push({ kind: "round", text: `Round ${cur.round}.`, mech: "New turn order drawn" });
    // Every hero who was in it is dead: the heroes have fallen.
    const ph = prevL.filter((c) => c.kind === "hero" && c.charId);
    const fallen = ended && !victory && ph.length > 0 && ph.every((c) => ((((Store.get(c.charId) || {}).state || {}).deathRolls || {}).failures || 0) >= 3);
    if (ended) out.push({ kind: "fightEnd", end: { victory, fallen, rounds: prev.round, prev } });
    return out;
  },
  scan() {
    let lines = [];
    try { lines = this.diffCombat().concat(this.diffHeroes()); } catch (_) { lines = []; }
    if (!lines.length) return;
    const st = this.load(); const adds = [];
    const had = !!this.session(st);
    this.openSession(st, adds);
    let meta = !had;
    lines.forEach((l) => {
      if (l.start) { st.fight = { id: uid(), startedAt: Date.now(), heroes: l.start.heroes, foes: l.start.foes, downed: [] }; meta = true; delete l.start; }
      if (l.kind === "foe" && l.tone === "down" && st.fight) { st.fight.downed.push(String(l.text).replace(/ (falls!|goes down\.|is defeated\.)$/, "")); meta = true; }
      if (l.kind === "fightEnd") {
        const f = st.fight || { downed: [] };
        const heroes = Table.myHeroes().filter((c) => Object.values(l.end.prev.list).some((p) => p.kind === "hero" && p.name === c.identity.name)).map((c) => `${c.identity.name} ${c.state.hp}/${effHpMax(c)} HP`);
        adds.push({ kind: "fightEnd", text: l.end.victory ? "Victory! The fight is over." : l.end.fallen ? "The heroes have fallen. The fight is over." : "The fight is over.", mech: [`${l.end.rounds || 1} round${(l.end.rounds || 1) > 1 ? "s" : ""}`, f.downed.length ? `Defeated: ${f.downed.join(", ")}` : "", heroes.join(" · ")].filter(Boolean).join(" · "), tone: l.end.victory ? "ok" : l.end.fallen ? "bad" : null });
        st.fight = null; meta = true; return;
      }
      adds.push(l);
    });
    this.write(st, adds, meta);
  },
  watch() {
    this.snapAll(); this._cb = this.cbSnap();
    let t = null;
    const later = () => { clearTimeout(t); t = setTimeout(() => this.scan(), 700); };
    window.addEventListener("db:changed", later);
    // The feed (vitals, fight card) follows every change at once, not only when a line is written.
    let raf = 0;
    window.addEventListener("db:changed", () => { if (raf) return; raf = requestAnimationFrame(() => { raf = 0; if (this._refresh && $("#screen").dataset.route === "adventure") this._refresh(); }); });
    setInterval(() => this.scan(), 4000); // changes that arrive from sync without a db:changed
    window.addEventListener("adv:roll", (e) => { try { this.fromRoll(e.detail || {}); } catch (_) {} });
    window.addEventListener("adv:rest", (e) => { try { this.fromRest(e.detail || {}); } catch (_) {} });
    window.addEventListener("adv:phase", (e) => { try { this.fromPhase(e.detail); } catch (_) {} });
    // Any other line a tool wants written into the story (e.g. the cost of a solo failure).
    window.addEventListener("adv:line", (e) => { try { const d = e.detail || {}; if (d.text) this.post({ kind: d.kind || "note", text: d.text, mech: d.mech, hero: d.hero || null }); } catch (_) {} });
  },
  init() { this.watch(); },

  // ---- Quests, NPCs, places ------------------------------------------------
  // The mission comes first (Solo rules: play is built around a mission; the solo booklet's own
  // adventure gives one, which this app leaves out — so the player names it). Asked while no
  // quest is open and no scene is running; Skip for now keeps it out of the way for this story.
  askMission(st) {
    if (!this.canRun() || this.scene(st) || st.threads.some((t) => !t.done)) return false;
    try { return localStorage.getItem("dragonbane.missionSkip:" + this.scope()) !== "1"; } catch (_) { return true; }
  },
  missionBox() {
    const h = this.hero(); const first = h ? (String(h.identity.name).split(/\s*["“”„«]/)[0].trim() || h.identity.name) : ""; const who = Settings.soloMode() && h ? `${first}'s` : "the party's";
    const st = this.load(); const again = st.threads.length > 0;
    const box = el(`<div class="adv-mission" data-bot="mission-ask"></div>`);
    box.appendChild(el(`<p class="as-line">${again ? "What's the next mission?" : `What is ${esc(who)} mission?`}</p>`));
    box.appendChild(el(`<p class="stat-line adv-explain">A <b>mission</b> is what your hero sets out to do. It stays open as a quest until you tick it done.</p>`));
    const inp = el(`<input type="text" class="input" data-bot="mission-text" aria-label="The mission" placeholder="e.g. Find out who robbed the caravan" autocomplete="off">`);
    const insp = typeof DRAGONBANE_SOLO !== "undefined" ? DRAGONBANE_SOLO.inspiration || [] : [];
    const wrap = el(`<div class="adv-field-spark"></div>`); wrap.appendChild(inp);
    if (insp.length && !(this.synced() && Table.isGm())) {
      const row = () => insp.find((x) => x.d20 === Dice.d(20)) || insp[0];
      const b = el(`<button type="button" class="btn ghost adv-spark" data-bot="mission-spark" aria-label="Idea words for the mission (Inspiration table)" title="Idea words for the mission (Inspiration table)">💡 Idea</button>`);
      b.onclick = () => { inp.value = `${row().action} · ${row().attribute} · ${row().thing}`; inp.focus(); };
      wrap.appendChild(b);
    }
    box.appendChild(wrap);
    const acts = el(`<div class="adv-mission-acts"></div>`);
    const go = el(`<button type="button" class="btn" data-bot="mission-go">Set the mission</button>`);
    go.onclick = () => { if (!inp.value.trim()) { showToast("Write the mission first, or tap 💡 Idea.", "warn"); inp.focus(); return; } this.addThread(inp.value); };
    inp.addEventListener("keydown", (e) => { if (e.key === "Enter") go.onclick(); });
    const skip = el(`<button type="button" class="btn ghost" data-bot="mission-skip">Skip for now</button>`);
    skip.onclick = () => { try { localStorage.setItem("dragonbane.missionSkip:" + this.scope(), "1"); } catch (_) {} this.changed(); };
    acts.append(go, skip); box.appendChild(acts);
    box.appendChild(el(`<p class="adv-start">${icon("compass", "ic")}<span>Then tap <b>Start scene</b> below to say where your hero is.</span></p>`));
    return box;
  },
  addThread(text) {
    text = String(text || "").trim(); if (!text) return;
    const st = this.load(); st.threads.push({ id: uid(), text, done: false, ts: Date.now() });
    this.write(st, [{ kind: "quest", text: `New quest: ${text}` }]);
    showToast("Quest added.", "success");
  },
  toggleThread(id) {
    const st = this.load(); const t = st.threads.find((x) => x.id === id); if (!t) return;
    t.done = !t.done; t.doneAt = t.done ? Date.now() : null;
    this.write(st, t.done ? [{ kind: "quest", text: `Quest resolved: ${t.text}`, tone: "ok" }] : []);
  },
  removeThread(id) { const st = this.load(); st.threads = st.threads.filter((x) => x.id !== id); this.write(st); },
  addNpc(name, note) {
    name = String(name || "").trim(); if (!name) return;
    const st = this.load(); st.npcs.push({ id: uid(), name, note: String(note || "").trim(), ts: Date.now() });
    this.write(st, [{ kind: "npc", text: `Met ${name}${note ? ` — ${String(note).trim()}` : ""}.` }]);
    showToast("NPC recorded.", "success");
  },
  removeNpc(id) { const st = this.load(); st.npcs = st.npcs.filter((x) => x.id !== id); this.write(st); },
  removeEntry(id) {
    if (this.synced()) { Sync.db.ref(`campaigns/${Sync.campaign.id}/adventure/entries/${id}`).remove().catch(() => {}); return; }
    const st = this.load(); st.entries = st.entries.filter((e) => e.id !== id); this.write(st, [], true);
  },

  // Heroes on this device taking part in the story: the active hero, the co-op party,
  // and anyone this session's story names (a pass-and-play table).
  cast(st) {
    const ses = this.session(st), h = this.hero();
    const names = new Set(st.entries.filter((e) => ses && e.ts >= ses.startedAt && e.hero).map((e) => e.hero));
    return Table.myHeroes().filter((c) => (h && c.id === h.id) || st.party.includes(c.id) || names.has(c.identity.name));
  },
  // ---- Fights from the feed ----------------------------------------------
  // Drop a foe (and this device's hero, or the GM's party) into the shared tracker;
  // the fight then runs on the feed's fight card. The Fight tab stays the full tracker.
  startFight(foe) {
    const h = this.hero();
    // Synced GM: the campaign party. One device: everyone in the story (a dead hero sits out).
    const alive = (c) => ((c.state.deathRolls || {}).failures || 0) < 3;
    const heroes = (this.synced() && Table.isGm() ? Store.list().filter((c) => c.campaignId === Sync.campaign.id) : [...new Set([...(h ? [h] : []), ...this.cast(this.load())])]).filter(alive);
    // No living hero to fight it (one device): a foe alone would take turns forever.
    if (!this.synced() && !heroes.length && !Combat.load().combatants.some((c) => c.kind === "hero" && c.charId && alive(Store.get(c.charId) || { state: {} }))) {
      showToast(h ? `${h.identity.name} has died — make a new hero on the Hero tab, or switch who you play.` : "Choose who you play first (top of the screen).", "warn");
      return false;
    }
    Combat.mutate((st) => {
      st.combatants.push(foe);
      heroes.forEach((c) => {
        if (st.combatants.some((x) => x.charId === c.id)) return;
        st.combatants.push({ id: uid(), name: c.identity.name, kind: "hero", charId: c.id, init: null, done: false, hp: c.state.hp, maxHp: effHpMax(c), wp: c.state.wp, maxWp: effWpMax(c), armor: heroArmor(c) });
      });
    });
    this.changed();
    return true;
  },
  foeFromData(kind, id) {
    if (kind === "monster") {
      const m = (typeof DRAGONBANE_MONSTERS !== "undefined" ? DRAGONBANE_MONSTERS : []).find((x) => x.id === id); if (!m) return null;
      return { id: uid(), name: m.name, kind: "monster", monId: m.id, init: null, done: false, hp: m.hp, maxHp: m.hp, armor: m.armor, attacks: m.attacks, ferocity: m.ferocity || 1 };
    }
    const n = (typeof DRAGONBANE_NPCS !== "undefined" ? DRAGONBANE_NPCS : []).find((x) => x.id === id); if (!n) return null;
    return { id: uid(), name: n.name, kind: "npc", npcId: n.id, init: null, done: false, hp: n.hp, maxHp: n.hp, wp: n.wp || null, maxWp: n.wp || null, armor: n.armor || 0, desc: n.desc || "", weapons: n.weapons || null, spells: n.spells || null };
  },
  fightPicker() {
    const m = modal("Who do you fight?");
    m.body.appendChild(el(`<p class="stat-line u-m0">Open the list and pick a foe (the rulebook's creatures are all in it), then Start the fight.${Settings.soloMode() && this._tools && this._tools.foe ? " Or make your own foe below." : ""}</p>`));
    const solo = Settings.soloMode() && this._tools && this._tools.foe;
    const mons = typeof DRAGONBANE_MONSTERS !== "undefined" ? DRAGONBANE_MONSTERS : [];
    const npcs = typeof DRAGONBANE_NPCS !== "undefined" ? DRAGONBANE_NPCS : [];
    const sel = el(`<select class="input u-w100-mt1" data-bot="foe-select" aria-label="Foe"><option value="">Choose a foe from the rulebook…</option><optgroup label="NPCs &amp; animals">${npcs.map((n) => `<option value="npc:${esc(n.id)}">${esc(n.name)} (HP ${n.hp})</option>`).join("")}</optgroup><optgroup label="Monsters">${mons.map((x) => `<option value="monster:${esc(x.id)}">${esc(x.name)} (HP ${x.hp})</option>`).join("")}</optgroup></select>`);
    const go = el(`<button class="btn block u-mt2" data-bot="fight-go">⚔ Start the fight</button>`);
    go.onclick = () => { if (!sel.value) { showToast("Open the list above and pick a foe first.", "warn"); try { sel.focus(); } catch (_) {} return; } const [k, id] = sel.value.split(":"); const f = this.foeFromData(k, id); if (!f) return; m.close(); this.startFight(f); };
    // A rough guide, not a rule: the foe's HP (× attacks a turn) next to the heroes' HP.
    const danger = el(`<p class="stat-line u-m0 foe-danger" data-bot="foe-danger" hidden></p>`);
    sel.addEventListener("change", () => {
      if (!sel.value) { danger.hidden = true; return; }
      const [k, id] = sel.value.split(":"); const f = this.foeFromData(k, id); if (!f) { danger.hidden = true; return; }
      let side = []; try { const h0 = this.hero(); side = [...new Set([...(h0 ? [h0] : []), ...this.cast(this.load())])]; } catch (_) {}
      const party = side.reduce((a, c) => a + Math.max(0, (c.state || {}).hp || 0), 0);
      const threat = (f.maxHp || 0) * (f.ferocity || 1), r = party ? threat / party : 9;
      const word = r <= 0.75 ? "An easier fight" : r <= 1.5 ? "An even fight" : r <= 3 ? "A hard fight" : "Very dangerous — this foe could well kill you";
      danger.textContent = `${word}: ${f.name} has ${f.maxHp} HP${(f.ferocity || 1) > 1 ? ` and attacks ${f.ferocity} times a turn` : ""}; your side has ${party} HP. (A rough guide.)`;
      danger.dataset.botLevel = r <= 0.75 ? "easy" : r <= 1.5 ? "even" : r <= 3 ? "hard" : "deadly";
      danger.hidden = false;
    });
    m.body.append(sel, danger, go);
    m.body.insertAdjacentHTML("beforeend", glossLine(["hp", "d6"]));
    if (solo) {
      // The foe maker is a second, folded way in — one Start button is shown at a time.
      const d = el(`<details class="foe-make u-mt3" data-bot="foe-make"><summary>Or make your own foe</summary></details>`);
      m.body.appendChild(d);
      const node = this._tools.foe; d.appendChild(node);
      // One bright button: the open way in (Start the fight, or the foe maker's Fight it once it is opened).
      const mk = node.querySelector("#solo-n-fight");
      const sync = () => { go.classList.toggle("secondary", d.open); if (mk) mk.classList.toggle("secondary", !d.open); };
      sync(); d.addEventListener("toggle", sync);
      const prev = m.back._onClose; m.back._onClose = () => { if (this._shelf) this._shelf.appendChild(node); if (prev) prev(); };
    }
  },
  // Lend a tool panel to a dialog; it returns to the hidden shelf when the dialog closes.
  lend(m, node) {
    m.body.appendChild(node);
    const prev = m.back._onClose; m.back._onClose = () => { if (this._shelf) this._shelf.appendChild(node); if (prev) prev(); };
    return m;
  },
  openTool(k) {
    const t = this._tools && this._tools[k]; if (!t) return;
    const title = { ask: "Ask the oracle", inspire: "Surprise me", twist: "Dragon / Demon twist", foe: "Foes", travel: "Journey" }[k] || k;
    const m = modal(title);
    if (k === "travel" && this.canRun()) {
      const tb = el(`<button class="btn block u-mb2" data-bot="travel-shift">🥾 Travel one shift</button>`);
      tb.onclick = () => { this.passShift("The party travels on."); tb.disabled = true; };
      m.body.appendChild(tb);
    }
    this.lend(m, t);
    const f = t.querySelector(".oracle-q"); if (f) setTimeout(() => f.focus(), 60);
  },

  // ---- Dialogs --------------------------------------------------------------
  // 💡 Idea beside a free-text box: three words from the official Inspiration table (action · description · thing) to rewrite.
  spark(box, bot = "idea-spark") {
    const insp = typeof DRAGONBANE_SOLO !== "undefined" ? DRAGONBANE_SOLO.inspiration || [] : [];
    if (!insp.length || (this.synced() && Table.isGm())) return box;
    const row = () => insp.find((x) => x.d20 === Dice.d(20)) || insp[0];
    const wrap = el(`<div class="adv-field-spark u-mt1only"></div>`);
    const b = el(`<button type="button" class="btn ghost adv-spark" data-bot="${bot}" aria-label="Idea words (Inspiration table)" title="Idea words (Inspiration table) — rewrite them into your own idea">💡 Idea</button>`);
    b.onclick = () => { box.value = `${row().action} · ${row().attribute} · ${row().thing}`; box.dispatchEvent(new Event("input", { bubbles: true })); box.focus(); };
    box.classList.remove("u-w100-mt1"); wrap.append(box, b); return wrap;
  },
  // The words typed into New scene are kept as you type (a reload or a closed dialog loses nothing).
  sceneDraftKey() { return "dragonbane.sceneDraft:" + this.scope(); },
  sceneDraft() { try { return JSON.parse(localStorage.getItem(this.sceneDraftKey())) || null; } catch (_) { return null; } },
  sceneDialog() {
    const st = this.load();
    const m = modal("New scene");
    const draft = this.sceneDraft() || {};
    const dl = `adv-places-${Date.now()}`;
    const insp = typeof DRAGONBANE_SOLO !== "undefined" ? DRAGONBANE_SOLO.inspiration || [] : [];
    const sparks = insp.length && !(this.synced() && Table.isGm());
    const row = (n) => insp.find((x) => x.d20 === n) || insp[0];
    // A 💡 beside each box rolls the official Inspiration table into that box, as words to rewrite.
    const withSpark = (box, bot, label, roll) => {
      if (!sparks) return box;
      const wrap = el(`<div class="adv-field-spark u-mt1only"></div>`);
      const b = el(`<button type="button" class="btn ghost adv-spark" data-bot="${bot}" aria-label="${esc(label)}" title="${esc(label)}">💡 Idea</button>`);
      b.onclick = () => { box.value = roll(); box.focus(); };
      box.classList.remove("u-w100-mt1"); wrap.append(box, b); return wrap;
    };
    m.body.appendChild(el(`<p class="stat-line adv-explain" data-bot="scene-explain">A <b>scene</b> is one place and moment. End it when you move on.</p>`));
    m.body.appendChild(el(`<label class="stat-line" for="adv-place">Where are you?</label>`));
    const place = el(`<input type="text" id="adv-place" data-bot="scene-place" class="input u-w100-mt1" list="${dl}" placeholder="e.g. The ruined watchtower" autocomplete="off">`);
    const list = el(`<datalist id="${dl}">${st.places.map((p) => `<option value="${esc(p.name)}">`).join("")}</datalist>`);
    m.body.append(withSpark(place, "scene-spark-place", "Idea words for the place (Inspiration table)", () => `${row(Dice.d(20)).attribute} · ${row(Dice.d(20)).thing}`), list);
    m.body.appendChild(el(`<label class="stat-line u-mt2" for="adv-hook">What's going on? <small>(optional)</small></label>`));
    const hook = el(`<textarea id="adv-hook" data-bot="scene-hook" rows="2" class="u-w100-mt1" placeholder="The hook — what you want, or what waits here"></textarea>`);
    m.body.appendChild(withSpark(hook, "scene-spark", "Idea words for what's going on (Inspiration table)", () => `${row(Dice.d(20)).action} · ${row(Dice.d(20)).attribute} · ${row(Dice.d(20)).thing}`));
    if (sparks) m.body.appendChild(el(`<p class="stat-line u-mt1only adv-spark-how">Stuck? <b>💡 Idea</b> puts a few words from the Inspiration table into that box — e.g. <i>Dangerous · Weapon</i> could become “an armoury”. Rewrite them into your own idea, or tap 💡 again.</p>`));
    // A goal typed here can go straight into Quests (shown once there is text; ticked by default).
    const questL = el(`<label class="adv-check u-mt1only" hidden><input type="checkbox" id="adv-quest" data-bot="scene-quest"${st.threads.some((t) => !t.done) ? "" : " checked"}> Also make it a quest — a goal that stays open after this scene</label>`);
    m.body.appendChild(questL);
    const showQuest = () => { questL.hidden = !hook.value.trim(); };
    hook.addEventListener("input", showQuest);
    m.body.querySelectorAll(".adv-spark").forEach((b) => b.addEventListener("click", showQuest));
    // One label, with its how-to as a quiet line under it (two lines of the same size read as two headings).
    m.body.appendChild(el(`<label class="stat-line u-mt2" for="adv-expect">What happens next? <small>(optional)</small><span class="lbl-how" data-bot="scene-expect-how">What ${esc(this.heroName())} does now, and what you expect: “Doing ___, and I expect ___.”</span></label>`));
    const expect = el(`<textarea id="adv-expect" data-bot="scene-expect" rows="2" class="u-w100-mt1" placeholder="e.g. Picking the lock, and I expect the room to be empty"></textarea>`);
    m.body.appendChild(expect);
    const canCheck = sparks && DRAGONBANE_SOLO.fortune;
    const checkL = el(`<label class="adv-check u-mt1only" hidden><input type="checkbox" id="adv-check" data-bot="scene-check" checked> Ask the oracle: does it go as I expect?</label>`);
    if (canCheck) { m.body.appendChild(checkL); expect.addEventListener("input", () => { checkL.hidden = !expect.value.trim(); }); }
    const passL = el(`<label class="adv-check u-mt2"><input type="checkbox" id="adv-pass" data-bot="scene-pass"> A shift has passed (${esc(SHIFTS[(st.clock.shift + 1) % 4])})</label>`);
    m.body.appendChild(passL);
    m.body.insertAdjacentHTML("beforeend", glossLine(["shift"]));
    // Keep what's typed (and say the dialog is open, so a reload brings it back).
    if (draft.place) place.value = draft.place;
    if (draft.hook) { hook.value = draft.hook; showQuest(); }
    if (draft.expect) { expect.value = draft.expect; checkL.hidden = !canCheck; }
    const keep = (open) => { try { const d = { open, place: place.value, hook: hook.value, expect: expect.value }; if (open || d.place || d.hook || d.expect) localStorage.setItem(this.sceneDraftKey(), JSON.stringify(d)); else localStorage.removeItem(this.sceneDraftKey()); } catch (_) {} };
    [place, hook, expect].forEach((b) => b.addEventListener("input", () => keep(true)));
    m.body.querySelectorAll(".adv-spark").forEach((b) => b.addEventListener("click", () => keep(true)));
    keep(true);
    let begun = false;
    { const prev = m.back._onClose; m.back._onClose = () => { if (typeof prev === "function") prev(); if (!begun) keep(false); }; }
    const go = el(`<button class="btn block u-mt3" id="adv-scene-go" data-bot="scene-go">Begin the scene</button>`);
    go.onclick = () => { begun = true; try { localStorage.removeItem(this.sceneDraftKey()); } catch (_) {} m.close(); this.startScene({ place: place.value, hook: hook.value, passShift: passL.querySelector("input").checked, quest: !questL.hidden && questL.querySelector("input").checked, expect: expect.value });
      if (canCheck && !checkL.hidden && checkL.querySelector("input").checked) this.sceneCheck(); };
    place.onkeydown = (e) => { if (e.key === "Enter") go.click(); };
    m.body.appendChild(go);
    setTimeout(() => place.focus(), 60);
  },
  // End of a scene: one line on how it ended, then a short wrap-up — quests done, people to remember.
  endSceneDialog() {
    const st = this.load(); const sc = this.scene(st); if (!sc) return;
    const m = modal("End scene");
    m.body.appendChild(el(`<label class="stat-line" for="adv-end-line">How did it end at ${esc(sc.place)}?</label>`));
    const line = el(`<input type="text" id="adv-end-line" class="modal-input" data-bot="prompt-input">`); line.value = this.sceneStats(st, sc); m.body.appendChild(this.spark(line, "end-line-spark"));
    const open = st.threads.filter((t) => !t.done);
    const ticks = [];
    if (open.length) {
      m.body.appendChild(el(`<p class="stat-line u-mt2"><b>Quests</b> finished here:</p>`));
      open.forEach((t) => { const l = el(`<label class="adv-check"><input type="checkbox" data-bot="wrap-quest"> ${esc(t.text)}</label>`); ticks.push([t.id, l.querySelector("input")]); m.body.appendChild(l); });
    }
    m.body.appendChild(el(`<label class="stat-line u-mt2" for="adv-end-npc">Anyone new to remember? <small>(optional)</small></label>`));
    const who = el(`<input type="text" id="adv-end-npc" data-bot="wrap-npc" placeholder="A name — they go into People">`); m.body.appendChild(who);
    const ok = el(`<button class="btn block u-mt3" data-bot="prompt-ok">End scene</button>`);
    ok.onclick = () => {
      ticks.forEach(([id, c]) => { if (c.checked) this.toggleThread(id); });
      if (who.value.trim()) this.addNpc(who.value.trim(), `Met at ${sc.place}`);
      this.endScene(line.value); m.close();
    };
    line.onkeydown = (e) => { if (e.key === "Enter") ok.click(); };
    m.body.appendChild(ok);
    m.body.appendChild(el(`<p class="stat-line u-mt1only">Next you start a new scene: where does ${esc(this.heroName())} go?</p>`));
  },
  questsDialog() {
    const m = modal("Quests");
    m.body.appendChild(el(leadWhy("A <b>quest</b> stays open until you tick it ✓.", "A quest is a goal you keep until you tick it done (○ → ✓). It can take several scenes — a <b>scene</b> is just one place and moment.", "quests-explain")));
    const box = el(`<div class="j-box"></div>`);
    const render = () => {
      const st = this.load(); box.innerHTML = "";
      if (!st.threads.length) box.append(el(`<div class="empty-illo">${illo("spool")}</div>`), el(`<p class="stat-line empty-note">No quests yet.</p>`));
      [...st.threads.filter((t) => !t.done), ...st.threads.filter((t) => t.done)].forEach((th) => {
        const row = el(`<div class="j-item"></div>`);
        const tog = el(`<button class="skill-chip ${th.done ? "picked" : ""}" data-bot="quest-toggle" data-bot-done="${th.done ? "1" : ""}" aria-pressed="${!!th.done}" title="Resolved">${th.done ? "✓" : "○"}</button>`);
        tog.onclick = () => { this.toggleThread(th.id); render(); };
        const rm = el(`<button class="step rm" aria-label="Delete quest">✕</button>`); rm.onclick = () => { this.removeThread(th.id); render(); };
        row.append(tog, el(`<span class="u-f1${th.done ? " j-done" : ""}">${esc(th.text)}</span>`), rm); box.appendChild(row);
      });
      const add = el(`<div class="inv-add"><input type="text" data-bot="quest-input" placeholder="A new quest or open question…"><button class="btn secondary" data-bot="quest-add">Add</button></div>`);
      const inp = add.querySelector("input"); const go = () => { if (!inp.value.trim()) return; this.addThread(inp.value); render(); };
      add.querySelector("button").onclick = go; inp.onkeydown = (e) => { if (e.key === "Enter") go(); };
      box.appendChild(add);
    };
    render(); m.body.appendChild(box);
  },
  npcsDialog() {
    const m = modal("People met");
    const box = el(`<div class="j-box"></div>`);
    const render = () => {
      const st = this.load(); box.innerHTML = "";
      if (!st.npcs.length) box.append(el(`<div class="empty-illo">${illo("frame")}</div>`), el(`<p class="stat-line empty-note">Nobody yet.</p>`));
      st.npcs.forEach((n) => {
        const row = el(`<div class="j-item npc-card"><span class="npc-face" aria-hidden="true">${crest(n.name, "Human", ini(n.name))}</span><span class="u-f1"><b>${esc(n.name)}</b>${n.note ? `<br><small>${esc(n.note)}</small>` : ""}</span></div>`);
        const rm = el(`<button class="step rm" aria-label="Delete NPC">✕</button>`); rm.onclick = () => { this.removeNpc(n.id); render(); };
        row.appendChild(rm); box.appendChild(row);
      });
      const add = el(`<div class="inv-add"><input type="text" data-bot="npc-name" placeholder="Name…"><input type="text" data-bot="npc-note" placeholder="note (optional)…"><button class="btn secondary" data-bot="npc-add">Add</button></div>`);
      const [a, b] = add.querySelectorAll("input"); const go = () => { if (!a.value.trim()) return; this.addNpc(a.value, b.value); render(); };
      add.querySelector("button").onclick = go; a.onkeydown = (e) => { if (e.key === "Enter") go(); };
      box.appendChild(add);
    };
    render(); m.body.appendChild(box);
  },
  placesDialog() {
    const st = this.load(); const m = modal("Places visited");
    if (!st.places.length) { m.body.append(el(`<div class="empty-illo">${illo("dragon")}</div>`), el(`<p class="stat-line empty-note">Start a scene to name your first place.</p>`)); return; }
    const ul = el(`<ul class="adv-places"></ul>`);
    st.places.forEach((p) => ul.appendChild(el(`<li>${icon("compass", "ic")}<b>${esc(p.name)}</b>${p.count > 1 ? `<small>× ${p.count}</small>` : ""}</li>`)));
    m.body.appendChild(ul);
  },
  clockDialog() {
    const st = this.load(); const m = modal(this.clockText(st.clock));
    m.body.appendChild(el(`<div class="adv-dial">${dayDial(st.clock.shift)}</div>`));
    m.body.appendChild(el(`<p class="stat-line">A shift is about six hours. Round and stretch rests can each be taken once per shift — they come back when the clock turns. A shift rest takes a whole shift.</p>`));
    if (this.canRun()) {
      const b = el(`<button class="btn block u-mt2" data-bot="pass-shift">⏳ Pass a shift → ${esc(SHIFTS[(st.clock.shift + 1) % 4])}</button>`);
      b.onclick = () => { m.close(); this.passShift(); };
      m.body.appendChild(b);
    } else m.body.appendChild(el(`<p class="stat-line">The GM turns the clock.</p>`));
  },
  noteDialog() {
    const m = modal("Write what happens");
    const t = el(`<textarea rows="3" class="u-w100-mt1" data-bot="note-text" placeholder="What does your hero do, say or find?"></textarea>`);
    const go = el(`<button class="btn block u-mt2" data-bot="note-go">Add to the story</button>`);
    go.onclick = () => { const v = t.value.trim(); if (!v) return; m.close(); const h = this.hero(); this.post({ kind: "note", text: v, hero: h ? h.identity.name : null }); };
    m.body.append(this.spark(t, "note-spark"), go); setTimeout(() => t.focus(), 60);
  },

  // After two sessions on this device, ask once whether the experience level still fits (a newcomer
  // could have picked Veteran on the first screen without knowing what it hides). Waits for open dialogs.
  maybeAskLevel() {
    let n = 0, asked = null; try { n = +localStorage.getItem("dragonbane.sessionsEnded") || 0; asked = localStorage.getItem("dragonbane.levelAsked"); } catch (_) {}
    if (n < 2 || asked || $("#screen").dataset.route !== "adventure") return;
    if (document.querySelector(".modal-back, .coach-bubble")) { clearTimeout(this._lvlT); this._lvlT = setTimeout(() => this.maybeAskLevel(), 1500); return; }
    try { localStorage.setItem("dragonbane.levelAsked", "1"); } catch (_) {}
    const cur = Settings.level();
    const m = modal("Is this level right for you?");
    m.back.querySelector(".modal-card").dataset.bot = "level-ask";
    m.body.appendChild(el(`<p class="stat-line">You've played two sessions. Keep your level, or change it (Settings can change it later too).</p>`));
    [["beginner", "New", "Plain words for game terms, hints, the guided tour."], ["standard", "Some", "No extra hints; a few advanced panels hidden."], ["expert", "Veteran", "Every option on screen, no extra help."]].forEach(([k, name, what]) => {
      const b = el(`<button type="button" class="btn ${k === cur ? "" : "secondary "}block u-mb25" data-bot="level-${k}"><b>${name}${k === cur ? " — your level now" : ""}</b><br><small>${what}</small></button>`);
      b.onclick = () => { if (k !== cur) { Settings.setLevel(k); Table.applyBeginner(); Table.render(); } m.close(); if (k !== cur) { showToast(`Level: ${name}.`, "success"); this._refresh && this._refresh(); } };
      m.body.appendChild(b);
    });
  },

  // ---- The screen -------------------------------------------------------------
  view() {
    // New scene was open when the page went away (a reload, the phone closing the tab): open it again with its words.
    { const d = this.sceneDraft(); if (d && d.open && !this.scene(this.load()) && this.canRun() && !this._draftReopened) { this._draftReopened = true; setTimeout(() => { if (!document.querySelector(".modal-back")) this.sceneDialog(); }, 120); } }
    const root = el(`<div class="adv"></div>`);
    root.appendChild(el(sectionTitle("Story")));
    const help = root.appendChild(helpBox("Story", [
      "Everything you do lands here as a story: rolls, damage, conditions, loot, rests and fights write themselves in.",
      "<b>Start a scene</b>: name the place (and roll a spark if you like). <b>End scene</b> writes a one-line summary.",
      "The bar at the bottom asks <b>What do you do?</b> — try a skill, ask the oracle, fight, travel, rest or write a note.",
      "In a fight, the fight card shows whose turn it is with <b>Attack · Cast · Move · Other</b>. The Fight tab is the full tracker.",
      "The clock chip shows the day and shift; round and stretch rests come back each shift. <b>End session</b> writes a recap, then advancement.",
    ]));
    const tut = el(`<button class="btn ghost block u-mb25">📘 How to Play</button>`); tut.onclick = () => { Router.go("rules"); openChapter("howtoplay"); };
    help.steps.appendChild(tut);
    // Start a new story from here too: the More row is hidden in a fight and folded away otherwise.
    const fresh = el(`<button class="btn danger-ghost block u-mb25" data-bot="help-newstory">Start a new story</button>`);
    fresh.onclick = () => { closeAllModals(); this.clearStory(); };
    help.steps.appendChild(fresh);
    const head = el(`<div class="adv-head"></div>`);
    const scene = el(`<div class="adv-scene"></div>`);
    const chips = el(`<div class="adv-chips"></div>`);
    const feed = el(`<div class="adv-feed" role="log" aria-label="The story so far" aria-live="polite"></div>`);
    const bar = el(`<div class="adv-bar"></div>`);
    const shelf = el(`<div class="solo-shelf" hidden></div>`);
    root.append(head, scene, chips, feed, bar, shelf);
    this._shelf = shelf;
    // The solo tools (Solo mode) and the journey tools (everyone) — results go into the story.
    const hero0 = this.hero();
    const all = SoloMode.buildTools({ hero: Settings.soloMode() ? hero0 : null, log: (text, kind) => this.post({ kind, text }), thread: (t) => this.addThread(t), npc: (n, note) => this.addNpc(n, note), after: (no, extreme, kind) => this.afterAnswer(no, extreme, kind), fight: (f) => { if (Settings.soloMode() && !this.hero()) showToast("Pick who you play first."); this.startFight(f); closeAllModals(); } });
    this._tools = Settings.soloMode() ? all : { travel: all.travel };
    Object.values(this._tools).forEach((n) => n && shelf.appendChild(n));
    let shown = 80;
    this._refresh = () => {
      const atEnd = window.innerHeight + window.scrollY >= document.body.scrollHeight - 80;
      this.renderHead(head); this.renderScene(scene); this.renderChips(chips); this.renderFeed(feed, shown, () => { shown += 80; this._refresh(); }); this.renderBar(bar);
      if (atEnd) requestAnimationFrame(() => window.scrollTo(0, document.body.scrollHeight));
    };
    this._refresh();
    setTimeout(() => window.scrollTo(0, document.body.scrollHeight), 40);
    setTimeout(() => this.maybeAskLevel(), 700);
    return root;
  },
  renderHead(head) {
    const st = this.load(); const ses = this.session(st); const h = this.hero();
    head.innerHTML = "";
    const clock = el(`<button type="button" class="adv-clock" data-bot="clock" data-bot-day="${st.clock.day}" data-bot-shift="${st.clock.shift}" data-bot-session="${ses ? ses.n : ""}" aria-label="${esc(this.clockText(st.clock))}${ses ? " · Session " + ses.n : ""} — the clock">${dayDial(st.clock.shift)}<span><b>${esc(SHIFTS[st.clock.shift])}</b><small>Day ${st.clock.day}${ses ? ` · Session ${ses.n}` : ""}</small></span></button>`);
    clock.onclick = () => this.clockDialog();
    const who = el(`<div class="adv-who"><span class="aw-face" aria-hidden="true">${h ? crest(h.identity.name, h.identity.kin, ini(h.identity.name)) : icon("person", "ic")}</span><span class="aw-main"><b>${h ? esc(h.identity.name) : "Who do you play?"}</b><small class="aw-vit" data-bot="hero-vitals"${h ? ` data-bot-name="${esc(h.identity.name)}" data-bot-hp="${h.state.hp}" data-bot-hpmax="${effHpMax(h)}" data-bot-wp="${h.state.wp}" data-bot-wpmax="${effWpMax(h)}"` : ""}>${h ? `${icon("heart", "ic")} ${h.state.hp}/${effHpMax(h)} ${icon("bolt", "ic")} ${h.state.wp}/${effWpMax(h)}` : ""}</small></span></div>`);
    const heroes = Settings.soloMode() ? Store.list() : Table.myHeroes();
    const sel = el(`<select class="input solo-ctx-sel adv-hero-sel" data-bot="hero-select" aria-label="Playing as"><option value="">${Settings.soloMode() ? "— No hero —" : "— Choose —"}</option>${heroes.map((c) => `<option value="${esc(c.id)}"${h && c.id === h.id ? " selected" : ""}>${esc(c.identity.name)}</option>`).join("")}</select>`);
    sel.onchange = () => {
      const c = sel.value ? Store.get(sel.value) : null;
      if (Settings.soloMode() && c && c.campaignId && !c.soloCopy) { SoloMode.askPartyHero(c, () => { sel.value = h ? h.id : ""; }); return; }
      this.setHero(sel.value || null).then(() => Router.go("adventure"));
    };
    who.appendChild(sel);
    if (h) { const open = el(`<button type="button" class="aw-sheet" aria-label="Open ${esc(h.identity.name)}'s sheet">${icon("scroll", "ic")}</button>`); open.onclick = () => Sheet.open(h.id); who.appendChild(open); }
    head.append(clock, who);
  },
  renderScene(box) {
    const st = this.load(); const sc = this.scene(st);
    box.innerHTML = "";
    if (!sc) {
      box.className = "adv-scene empty"; box.dataset.bot = "scene"; box.dataset.botPlace = "";
      box.appendChild(el(`<div class="as-art" aria-hidden="true">${illo(st.entries.length ? "quill" : "dragon")}</div>`));
      box.appendChild(el(`<p class="as-line">${st.scenes.length ? "Between scenes." : "Your adventure starts here."}</p>`));
      if (this.askMission(st)) { box.appendChild(this.missionBox()); return; }
      if (this.canRun()) box.appendChild(el(`<p class="adv-start">${icon("compass", "ic")}<span>Tap <b>Start scene</b> below to say where your hero is.</span></p>`));   // one Start button: the prompt bar's (thumb reach)
      else box.appendChild(el(`<p class="stat-line">The GM sets the scene.</p>`));
      return;
    }
    box.className = "adv-scene"; box.dataset.bot = "scene"; box.dataset.botPlace = sc.place;
    box.innerHTML = `<span class="as-kicker">${icon("compass", "ic")} Scene · Day ${sc.day} · ${esc(SHIFTS[sc.shift] || "")}</span><h3 class="as-place">${esc(sc.place)}</h3>${sc.hook ? `<p class="as-hook">${esc(sc.hook)}</p>` : ""}`;
    if (this.canRun()) { const b = el(`<button type="button" class="btn ghost as-end" data-bot="end-scene">End scene</button>`); b.onclick = () => this.endSceneDialog(); box.appendChild(b); }
    // A scene goal that isn't a quest yet gets a one-tap way into Quests.
    const isQuest = sc.hook && st.threads.some((t) => t.text.toLowerCase() === sc.hook.toLowerCase());
    if (isQuest) box.appendChild(el(`<p class="as-quest-note" data-bot="scene-quest-note">${icon("thread", "ic")} Also your quest — it stays open when this scene ends.</p>`));
    if (this.canRun() || sc.moment) {
      const now = el(`<div class="as-now" data-bot="scene-now" data-bot-moment="${esc(sc.moment || "")}">${sc.moment ? `<p><b>Now:</b> ${esc(sc.moment)}</p>` : ""}</div>`);
      if (this.canRun()) { const b = el(`<button type="button" class="btn ghost as-now-btn" data-bot="scene-now-edit">${icon("compass", "ic")} ${sc.moment ? "Where are you now?" : sc.expect ? `So where is ${esc(this.heroName())} now? Say it` : `Where is ${esc(this.heroName())}? Say it`}</button>`); b.onclick = () => this.momentDialog(); now.appendChild(b); }
      box.appendChild(now);
    }
    if (sc.hook && !isQuest && !st.threads.some((t) => !t.done)) {   // a quest (the mission) is already open: the scene's goal is part of it
      const q = el(`<button type="button" class="btn ghost as-quest" data-bot="scene-make-quest">${icon("thread", "ic")} Make this a quest</button>`);
      q.onclick = () => this.addThread(sc.hook); box.appendChild(q);
    }
  },
  renderChips(box) {
    const st = this.load(); box.innerHTML = "";
    const open = st.threads.filter((t) => !t.done).length;
    [["quests", "thread", "Quests", open, () => this.questsDialog()], ["npcs", "people", "People", st.npcs.length, () => this.npcsDialog()], ["places", "compass", "Places", st.places.length, () => this.placesDialog()]].forEach(([k, ic, label, n, fn]) => {
      const b = el(`<button type="button" class="solo-chip adv-chip" data-chip="${k}" data-bot="chip-${k}" data-bot-count="${n}">${icon(ic, "ic")} ${k === "quests" && !n ? "Add a quest" : `${label} <b>${n}</b>`}</button>`); b.onclick = fn; box.appendChild(b);
    });
  },
  entryNode(e) {
    const when = e.ts ? new Date(e.ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
    if (e.kind === "session" || e.kind === "time" || e.kind === "round") return el(`<div class="ae-div k-${esc(e.kind)}" data-bot="feed-entry" data-bot-kind="${esc(e.kind)}"><span>${esc(e.text)}</span>${e.mech ? `<small>${esc(e.mech)}</small>` : ""}</div>`);
    if (e.kind === "scene") return el(`<div class="ae-scene" data-bot="feed-entry" data-bot-kind="scene"><span class="aes-k">${icon("compass", "ic")} New scene</span><b class="aes-place">${esc(e.text)}</b>${e.mech ? `<p class="aes-hook">${esc(e.mech)}</p>` : ""}</div>`);
    if (e.kind === "sceneEnd" || e.kind === "sessionEnd" || e.kind === "fightEnd") return el(`<div class="ae-card k-${esc(e.kind)}${e.tone ? " tone-" + esc(e.tone) : ""}" data-bot="feed-entry" data-bot-kind="${esc(e.kind)}"><span class="aec-k">${icon(e.kind === "fightEnd" ? "swords" : e.kind === "sessionEnd" ? "medal" : "check", "ic")} ${e.kind === "sceneEnd" ? "Scene ends" : e.kind === "sessionEnd" ? "Recap" : "After the fight"}</span><b>${esc(e.text)}</b>${e.mech ? `<p>${esc(e.mech)}</p>` : ""}</div>`);
    const row = el(`<div data-bot="feed-entry" data-bot-kind="${esc(e.kind)}" class="ae k-${esc(e.kind)}${e.tone ? " tone-" + esc(e.tone) : ""}"><span class="ae-ic" aria-hidden="true">${icon(ENTRY_IC[e.kind] || "journal", "ic")}</span><span class="ae-body"><span class="ae-txt">${esc(e.text)}</span>${e.mech ? `<small class="ae-mech">${esc(e.mech)}</small>` : ""}</span><span class="ae-time">${esc(when)}</span></div>`);
    if (e.kind === "note" && (!this.synced() || e.by === Sync.uid || Table.isGm())) {
      const x = el(`<button class="step rm ae-rm" aria-label="Delete note">✕</button>`); x.onclick = () => this.removeEntry(e.id); row.appendChild(x);
    }
    return row;
  },
  renderFeed(feed, shown, more) {
    const st = this.load(); feed.innerHTML = "";
    const list = st.entries.slice(-shown);
    if (st.entries.length > list.length) { const b = el(`<button class="btn ghost block adv-more">Show earlier</button>`); b.onclick = more; feed.appendChild(b); }
    if (!list.length) { feed.appendChild(el(`<p class="stat-line empty-note">Rolls, wounds, loot and fights will write themselves here.</p>`)); return; }
    list.forEach((e) => feed.appendChild(this.entryNode(e)));
  },
  // The prompt bar: "What do you do?" with chips that fit the moment; a pinned fight card in a fight.
  renderBar(bar) {
    bar.innerHTML = "";
    const cs = Combat.load();
    if (cs.round && cs.combatants.length) { bar.className = "adv-bar fighting"; bar.appendChild(this.fightCard(cs)); return; }
    bar.className = "adv-bar";
    const st = this.load(); const sc = this.scene(st); const h = this.hero(); const solo = Settings.soloMode();
    bar.appendChild(el(`<p class="ab-q">${sc ? "What do you do?" : "Where does the story go?"}</p>`));
    // New players get one plain line saying what the main button does.
    if (Settings.level() === "beginner") bar.appendChild(el(`<p class="ab-hint">Every roll writes itself into the story above.</p>`));
    // A few choices up front; the rest behind More (Veteran sees everything).
    const all = Settings.level() === "expert";
    const row = el(`<div class="ab-chips" role="toolbar" aria-label="What do you do?"></div>`);
    const extra = el(`<div class="ab-chips ab-more" role="toolbar" aria-label="More things to do" hidden></div>`);
    // New players see a few plain words under each choice saying what it does.
    const SUB = { now: "where you are now", scene: "say where you are", death: "roll vs CON", newhero: "start again", try: "roll one of your skills", ask: "a yes / no answer", inspire: "three random words", twist: "a turn of luck", fight: "pick a foe", travel: "go on a journey", rest: "get HP / WP back", note: "write a line", mission: "mark 5 skills", endsession: "recap, then improve", newstory: "wipe this story" };
    const sub = (k) => (Settings.level() === "beginner" && SUB[k] ? `<small class="ab-sub">${SUB[k]}</small>` : "");
    const chip = (k, ic, label, fn, primary, more) => { const sb = sub(k); const b = el(`<button type="button" class="ab-chip${primary ? " primary" : ""}${sb ? " has-sub" : ""}" data-bot="act-${k}" data-act="${k}">${icon(ic, "ic")}<span class="ab-l">${label}${sb}</span></button>`); b.onclick = fn; (more && !all ? extra : row).appendChild(b); };
    const needHero = (fn) => () => { const x = this.hero(); if (!x) { showToast("Choose who you play first (top of the screen).", "warn"); return; } fn(x); };
    // A dying hero comes first: their death roll is the next thing to do (Rulebook: dying at 0 HP).
    const dr = h && h.state.deathRolls || {};
    const dying = h && h.state.hp <= 0 && (dr.failures || 0) < 3;
    const deadH = !!(h && (dr.failures || 0) >= 3);
    if (deadH) {
      const hint = bar.querySelector(".ab-hint"); if (hint) hint.remove();
      bar.insertBefore(el(`<p class="ab-alert" data-bot="hero-dead">${esc(h.identity.name)} has died. Make a new hero, or switch who you play at the top.</p>`), bar.children[1]);
      chip("newhero", "sparkle", "New hero", () => Wizard.start(), true);
    }
    else if (dying) {
      const hint = bar.querySelector(".ab-hint"); if (hint) hint.remove();   // the dying line says what to do
      bar.insertBefore(el(`<p class="ab-alert" data-bot="hero-dying">${esc(h.identity.name)} is dying (0 HP). Make a death roll now: roll at or under CON (${h.attributes.CON}). Three successes and they get back up; three failures and they die. So far: ${dr.successes || 0} ✓ · ${dr.failures || 0} ✗.</p>`), bar.children[1]);
      chip("death", "skull", "Death roll", () => Sheet.deathRollModal(h.id), true);
    }
    if (!sc && this.canRun() && !dying && !deadH) chip("scene", "compass", "Start scene", () => this.sceneDialog(), !this.askMission(st));   // the mission box leads until it's set
    if (!deadH) chip("try", "dice", "Try something", needHero((x) => Action.rollPicker(x)), !!sc && !dying);
    if (solo && this._tools.ask) chip("ask", "orb", "Ask", () => this.openTool("ask"));
    if (sc && this.canRun() && !dying && !deadH) chip("now", "compass", "Now", () => this.momentDialog());   // say where the hero is now, without scrolling up to the scene card
    if (solo && this._tools.inspire) chip("inspire", "bulb", "Surprise me", () => this.openTool("inspire"), false, true);
    if (solo && this._tools.twist) chip("twist", "dragon", "Twist", () => this.openTool("twist"), false, true);
    if (this.canRun()) chip("fight", "swords", "Fight", () => this.fightPicker());
    chip("travel", "tree", "Travel", () => this.openTool("travel"), false, true);
    if (!deadH) chip("rest", "tent", "Rest", needHero((x) => this.restPicker(x)), false, true);
    chip("note", "journal", "Note", () => this.noteDialog());
    if (solo && h && !deadH) chip("mission", "medal", "Mission +5", () => { Sheet.use(h.id); Sheet.soloMissionMarks(); }, false, true);
    if (this.canRun() && st.sessions.length) chip("endsession", "medal", "End session", () => this.endSession(), false, true);
    if (this.canRun() && this.hasStory()) chip("newstory", "refresh", "Start a new story", () => this.clearStory(), false, true);
    if (extra.children.length) {
      const open = !!this._moreOpen;
      const mb = el(`<button type="button" class="ab-chip ab-more-btn" data-bot="act-more" data-bot-open="${open ? 1 : 0}" aria-expanded="${open}">${icon("dots", "ic")}<span>More</span></button>`);
      extra.hidden = !open;
      mb.onclick = () => { this._moreOpen = extra.hidden; extra.hidden = !extra.hidden; mb.setAttribute("aria-expanded", String(!extra.hidden)); mb.dataset.botOpen = extra.hidden ? "0" : "1"; };
      row.appendChild(mb);
    }
    bar.appendChild(row);
    if (extra.children.length) bar.appendChild(extra);
  },
  restPicker(h) { Action.restPicker(h); },
  fightCard(cs) {
    const card = el(`<div class="adv-fight" data-bot="fight-card" data-bot-round="${cs.round}" role="region" aria-label="The fight"></div>`);
    const ord = Combat.ordered(cs).filter((c) => c.init != null);
    // A dead hero (three failed death rolls) takes no more turns.
    const dead = (c) => c.kind === "hero" && c.charId && (((Store.get(c.charId) || {}).state || {}).deathRolls || {}).failures >= 3;
    const cur = ord.find((c) => !c.done && !dead(c));
    const top = el(`<div class="af-top"><b>${icon("swords", "ic")} Round ${cs.round}</b></div>`);
    const full = el(`<button type="button" class="link-btn af-full">Full tracker →</button>`); full.onclick = () => Router.go("party");
    top.appendChild(full); card.appendChild(top);
    const strip = el(`<div class="af-strip" role="list" aria-label="Turn order" tabindex="0"></div>`);   // scrolls sideways: reachable by keyboard
    ord.forEach((c) => {
      const pct = c.maxHp ? Math.max(0, Math.min(100, (c.hp / c.maxHp) * 100)) : 100;
      strip.appendChild(el(`<span role="listitem" data-bot="fighter" data-bot-id="${esc(c.id)}" data-bot-name="${esc(c.name)}" data-bot-kind="${esc(c.kind)}" data-bot-char="${esc(c.charId || "")}" data-bot-hp="${c.hp ?? ""}" data-bot-max="${c.maxHp ?? ""}" data-bot-armor="${c.armor || 0}" data-bot-now="${c === cur ? "1" : ""}" data-bot-done="${c.done ? "1" : ""}" class="af-f${c === cur ? " now" : ""}${c.done ? " done" : ""}${c.hp != null && c.hp <= 0 ? " down" : ""} k-${esc(c.kind)}"><i class="af-card">${c.init}</i><span class="af-n">${esc(c.name)}</span><i class="af-hp" style="width:${pct}%"></i></span>`));
    });
    card.appendChild(strip);
    const mine = new Set(Table.myHeroes().map((x) => x.id));
    const body = el(`<div class="af-body"></div>`);
    const gm = !this.synced() || Table.isGm();
    if (!cur) {
      body.appendChild(el(`<p class="af-who">Everyone has acted.</p>`));
      if (gm) { const nr = el(`<button type="button" class="btn block af-next" data-bot="next-round">Next round</button>`); nr.onclick = () => Combat.nextTurn(); body.appendChild(nr); }
    }
    else if (cur.kind === "hero" && cur.charId && (mine.has(cur.charId) || gm)) {
      const h = Store.get(cur.charId);
      if (h) {
        body.appendChild(el(`<p class="af-who"><b>${esc(h.identity.name)}'s ${cur.isArmyOfOneSecondary ? "second turn" : "turn"}</b>${cur.isArmyOfOneSecondary ? " (Army of One)" : ""} — a move and one action.</p>`));
        if (h.state.hp <= 0) { const d = el(`<button class="btn block danger-ghost" data-bot="death-roll">${icon("skull", "ic")} Death roll</button>`); d.onclick = () => Sheet.deathRollModal(h.id); body.appendChild(d); }
        else body.appendChild(Combat.turnActions(cur, h));
        const end = el(`<button type="button" class="btn secondary block af-end" data-bot="end-turn">✓ End turn</button>`); end.onclick = () => Combat.endTurn(cur.id); body.appendChild(end);
      }
    } else if (cur.kind !== "hero" && gm) {
      // Two weapons = the GM's choice: ask it as a question; otherwise just say who acts.
      const two = cur.kind !== "monster" && (cur.weapons || []).length > 1 && !(cur.hp != null && cur.hp <= 0);
      body.appendChild(el(two ? `<h3 class="af-who af-q">Which weapon does ${esc(cur.name)} use?</h3>` : `<p class="af-who"><b>${esc(cur.name)}</b> acts.</p>`));
      const acts = el(`<div class="af-acts"></div>`);
      if (cur.hp != null && cur.hp <= 0) acts.appendChild(el(`<span class="stat-line">Down.</span>`));
      else if (cur.kind === "monster" && (cur.attacks || []).length) { const b = el(`<button class="btn" data-bot="foe-attack">🎲 ${esc(cur.name)} attacks${(cur.ferocity || 1) > 1 ? ` ×${cur.ferocity}` : ""}</button>`); b.onclick = () => Roller.monsterTableRoll(cur); acts.appendChild(b); }
      else (cur.weapons || []).slice(0, 2).forEach((w) => { const b = el(`<button class="btn${two ? " secondary" : ""}" data-bot="foe-attack">⚔ ${esc(w.name)}</button>`); b.onclick = () => Roller.npcAttack(cur.name, w, cur.id); acts.appendChild(b); });
      const nx = el(`<button class="btn secondary af-next" data-bot="next-turn">Next turn</button>`); nx.onclick = () => Combat.nextTurn(); acts.appendChild(nx);
      body.appendChild(acts);
    } else body.appendChild(el(`<p class="af-who">Waiting for <b>${esc(cur.name)}</b>.</p>`));
    card.appendChild(body);
    if (gm) {
      const endF = el(`<button type="button" class="btn danger-ghost af-stop" data-bot="end-fight">End fight</button>`);
      endF.onclick = async () => { if (await confirmModal("End the fight and clear the tracker?", { title: "End fight", okText: "End fight", danger: true })) { Combat.mutate((st) => { st.round = 0; st.combatants = []; }); if (Table.phase() && Table.phase().key === "combat") Table.setPhase("explore"); } };
      card.appendChild(endF);
    }
    return card;
  },
};
