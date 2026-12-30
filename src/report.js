/* report.js — "Make a problem report" (Settings) and the opt-in tap recorder.
   Nothing is ever sent anywhere: the player saves the report as a file or copies it.
   The tap record is stored apart from the game save and only while "Record my taps" is on.
   Account details are left out; other players appear as "Player 2", "Player 3"… (owner's choice). */
import { Store } from './store.js';
import { Combat } from './combat.js';
import { Adventure } from './adventure.js';
import { Table } from './table.js';
import { Sync } from './sync.js';
import { Settings } from './settings.js';
import { DB, el, esc, leadWhy } from './core.js';
import { modal, showToast } from './ui.js';
import { effHpMax, effWpMax } from './derived.js';

const REC_KEY = "dragonbane.recordTaps";   // "1" while recording
const LOG_KEY = "dragonbane.tapLog";       // the record itself (never part of a game save)
const MAX = 300;
const SAVE_FORMAT = "dragonbane-game-save";

const lsGet = (k) => { try { return localStorage.getItem(k); } catch (_) { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (_) {} };

export const Report = {
  // ---- The tap recorder ----------------------------------------------------
  recording() { return lsGet(REC_KEY) === "1"; },
  setRecording(on) { lsSet(REC_KEY, on ? "1" : "0"); if (on) this.add("note", "Recording switched on"); else this.add("note", "Recording switched off", true); this.sign(); },
  items() { try { return JSON.parse(lsGet(LOG_KEY)) || []; } catch (_) { return []; } },
  add(kind, text, force) {
    if (!force && !this.recording()) return;   // off: record nothing at all
    const list = this.items(); list.push({ t: Date.now(), kind, text: String(text || "").slice(0, 160) });
    lsSet(LOG_KEY, JSON.stringify(list.slice(-MAX)));
  },
  clearRecord() { try { localStorage.removeItem(LOG_KEY); localStorage.removeItem(REC_KEY); } catch (_) {} this.sign(); },
  // A small red dot on the Book tab (where Settings lives) while recording.
  sign() { document.body.classList.toggle("is-recording", this.recording()); },
  screenName() {
    const s = document.getElementById("screen"); if (!s) return "";
    const h = s.querySelector("h2, .section-title, h1"); const r = s.dataset.route || "";
    return (h && h.textContent.trim() ? h.textContent.trim().slice(0, 50) + " · " : "") + r;
  },
  label(node) {
    const t = node.closest("button, a, [role=button], summary, label, select, .pick-row, .sk-tile, .hero-card, .ab-chip");
    if (!t) return null;
    const txt = (t.getAttribute("aria-label") || t.innerText || t.textContent || "").replace(/\s+/g, " ").trim();
    return (txt || t.dataset.bot || t.tagName.toLowerCase()).slice(0, 70);
  },
  init() {
    this.sign();
    document.addEventListener("click", (e) => { if (!this.recording()) return; const l = this.label(e.target); if (l) this.add("tap", l); }, true);
    // A box was opened — never what was typed in it.
    document.addEventListener("focusin", (e) => {
      if (!this.recording()) return; const f = e.target; if (!f || !/^(INPUT|TEXTAREA|SELECT)$/.test(f.tagName) || f.type === "checkbox") return;
      const lab = f.getAttribute("aria-label") || f.placeholder || (f.id && document.querySelector(`label[for="${f.id}"]`)?.textContent) || f.dataset.bot || f.tagName.toLowerCase();
      this.add("box", "opened the box: " + String(lab).trim().slice(0, 60));
    }, true);
    window.addEventListener("screen:mounted", () => { const n = this.screenName(); if (n && n !== this._last) { this._prev = this._last; this._last = n; this.add("screen", n); } });
    window.addEventListener("ui:toast", (e) => this.add("message", (e.detail && e.detail.msg) || ""));
    window.addEventListener("ui:dialog", (e) => this.add("dialog", (e.detail && e.detail.title) || ""));
    window.addEventListener("error", (e) => this.add("error", `${e.message || "error"}${e.filename ? ` (${String(e.filename).split("/").pop()}:${e.lineno})` : ""}`));
    window.addEventListener("unhandledrejection", (e) => this.add("error", "unhandled: " + ((e.reason && (e.reason.message || e.reason)) || "promise")));
  },

  // ---- Who is who (no account details) ---------------------------------
  _players: null,
  player(uid) {
    if (!uid) return null;
    if (!this._players) { this._players = new Map(); if (Sync && Sync.uid) this._players.set(Sync.uid, "Player 1 (this device)"); }
    if (!this._players.has(uid)) this._players.set(uid, `Player ${this._players.size + 1}`);
    return this._players.get(uid);
  },
  // Deep copy with account-like fields removed or replaced.
  clean(o) {
    const DROP = /^(uid|email|token|accessToken|refreshToken|apiKey|password|joinCode|photoURL|providerData|displayName)$/i;
    const walk = (v) => {
      if (Array.isArray(v)) return v.map(walk);
      if (v && typeof v === "object") {
        const r = {};
        Object.keys(v).forEach((k) => {
          if (DROP.test(k)) return;
          if (k === "owner" || k === "by" || k === "assignedBy") { r[k] = this.player(v[k]); return; }
          if (k === "portraitUrl") { if (v[k]) r[k] = "(portrait set — picture left out)"; return; }
          r[k] = walk(v[k]);
        });
        return r;
      }
      if (typeof v === "string" && /token=|key=|AIza[0-9A-Za-z_-]{20,}/.test(v)) return "(left out)";
      return v;
    };
    return walk(JSON.parse(JSON.stringify(o == null ? null : o)));
  },

  // ---- What belongs to this game ----------------------------------------
  game() {
    const st = Adventure.load();
    const all = Store.list();
    const cs = Combat.load() || { combatants: [] };
    let heroes;
    if (Table.synced()) heroes = all.filter((c) => c.campaignId === Sync.campaign.id);
    else {
      const ids = new Set();
      const h = Adventure.hero(); if (h) ids.add(h.id);
      (st.party || []).forEach((id) => ids.add(id));
      try { Adventure.cast(st).forEach((c) => ids.add(c.id)); } catch (_) {}
      (cs.combatants || []).forEach((c) => { if (c.charId) ids.add(c.charId); });
      const named = new Set(st.entries.map((e) => e.hero).filter(Boolean));
      all.forEach((c) => { if (named.has(c.identity && c.identity.name)) ids.add(c.id); });
      heroes = all.filter((c) => ids.has(c.id));
    }
    const others = all.filter((c) => !heroes.includes(c)).map((c) => (c.identity && c.identity.name) || "Unnamed hero");
    // Other stories on this device, by name only.
    const stories = [];
    try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith("dragonbane.adventure:") && k !== Adventure.key()) { const s = k.slice(21); const hid = s.startsWith("hero:") ? s.slice(5) : null; const hn = hid && (all.find((c) => c.id === hid) || {}).identity; stories.push(hn ? `${hn.name}'s story` : s === "local" ? "The shared story on this device" : s === "table" ? "The group's story on this device" : "Another story"); } } } catch (_) {}
    return { st, heroes, others, stories, cs };
  },
  // The play screen as it stands: the Story feed's prompt bar (or fight card), drawn off-screen.
  playScreen() {
    try {
      const box = document.createElement("div");
      Adventure.renderBar(box);
      const q = box.querySelector(".ab-q, .af-who"); const lines = [];
      if (q) lines.push("Asks: " + q.textContent.trim());
      box.querySelectorAll(".ab-alert, .ab-hint").forEach((n) => lines.push("Says: " + n.textContent.trim()));
      const btns = [...box.querySelectorAll("button")].map((b) => (b.classList.contains("primary") || b.classList.contains("btn") && !b.classList.contains("secondary") && !b.classList.contains("ghost") && !b.classList.contains("link-btn") ? "[main] " : "") + (b.getAttribute("aria-label") || b.textContent).replace(/\s+/g, " ").trim() + (b.disabled ? " (greyed out)" : "") + (b.closest(".ab-more") ? " (behind More)" : ""));
      lines.push("Buttons: " + (btns.join(" · ") || "none"));
      return lines;
    } catch (err) { return ["(could not draw the play screen: " + (err.message || err) + ")"]; }
  },
  async version() {
    try { const r = await fetch("service-worker.js", { cache: "no-cache" }); const t = await r.text(); const m = /CACHE_VERSION\s*=\s*"([^"]+)"/.exec(t); return m ? m[1] : "unknown"; } catch (_) { return "unknown"; }
  },

  // ---- The raw save of this one game --------------------------------------
  save(g) {
    const keys = ["dragonbane.settings", "dragonbane.advScope", "dragonbane.soloHeroId", "dragonbane.lastHero", "dragonbane.editMode"];
    const device = {}; keys.forEach((k) => { const v = lsGet(k); if (v != null) device[k] = v; });
    let home = {}; try { home = JSON.parse(lsGet("dragonbane.advHome")) || {}; } catch (_) {}
    const ids = new Set(g.heroes.map((c) => c.id));
    device["dragonbane.advHome"] = JSON.stringify(Object.fromEntries(Object.entries(home).filter(([id]) => ids.has(id))));
    return this.clean({ format: SAVE_FORMAT, savedAt: new Date().toISOString(), scope: Adventure.scope(), synced: Table.synced(), story: g.st, heroes: g.heroes, combat: g.cs, device, rollLog: Table.log || [] });
  },

  // ---- The report ----------------------------------------------------------
  async build(problem) {
    this._players = null;
    const g = this.game();
    const L = [];
    const sec = (n, t) => { L.push("", `== ${n}. ${t} ==`); };
    const when = (ts) => { try { return new Date(ts).toLocaleString(); } catch (_) { return String(ts); } };
    const rec = this.recording(), log = this.items();
    L.push("DRAGONBANE PLAYER — PROBLEM REPORT", "Made on this device and never sent anywhere. You choose where it goes.");
    sec(1, "What the player wrote"); L.push((problem || "").trim() || "(nothing written)");
    sec(2, "App and device");
    let settings = {}; try { settings = JSON.parse(lsGet("dragonbane.settings")) || {}; } catch (_) {}
    L.push(`App version: ${await this.version()}`, `Made: ${new Date().toString()}`, `Device / browser: ${navigator.userAgent}`, `Screen: ${window.innerWidth}×${window.innerHeight} at ${window.devicePixelRatio || 1}×, ${matchMedia("(display-mode: standalone)").matches ? "installed app" : "in the browser"}`,
      `Theme: ${document.documentElement.dataset.theme || "system"} · Experience: ${Settings.level()} · Solo mode: ${Settings.soloMode() ? "on" : "off"} · Shared campaign: ${Table.synced() ? (Table.isGm() ? "yes, as the GM" : "yes, as a player") : "no"}`,
      `Settings: ${JSON.stringify(this.clean(settings))}`, `Recording taps: ${rec ? "on" : "off"}`);
    sec(3, "The play screen now (the Story tab)"); this.playScreen().forEach((x) => L.push(x));
    sec(4, "The screen before Settings");
    const screens = log.filter((x) => x.kind === "screen").map((x) => x.text);
    const before = screens.filter((s) => !/about|settings/i.test(s)).pop();
    L.push(before || (rec || log.length ? "(none recorded)" : "(recording was off, so not known)"));
    sec(5, "Errors");
    const errs = log.filter((x) => x.kind === "error");
    if (!rec && !log.length) L.push("(recording was off, so errors were not kept)"); else L.push(...(errs.length ? errs.map((x) => `${when(x.t)} — ${x.text}`) : ["none recorded"]));
    sec(6, "The heroes in this game");
    if (!g.heroes.length) L.push("(no hero in this game yet)");
    g.heroes.forEach((c0) => {
      const c = this.clean(c0); const s = c.state || {}; const a = c.attributes || {};
      let hpM = "?", wpM = "?"; try { hpM = effHpMax(c0); wpM = effWpMax(c0); } catch (_) {}
      L.push("", `-- ${c.identity.name} — ${c.identity.kin} ${c.identity.profession}, ${c.identity.age || ""}${c.owner ? " · played by " + c.owner : ""}`,
        `HP ${s.hp}/${hpM} · WP ${s.wp}/${wpM} · Movement ${c.derived && c.derived.movement} · Damage bonus STR ${(c.derived && c.derived.dmgBonusSTR) || "—"} / AGL ${(c.derived && c.derived.dmgBonusAGL) || "—"}`,
        `Attributes: ${Object.entries(a).map(([k, v]) => `${k} ${v}`).join(" · ")}`,
        `Conditions: ${(DB.conditions || []).filter((x) => s.conditions && s.conditions[x.key]).map((x) => x.name).join(", ") || "none"} · Death rolls: ${(s.deathRolls || {}).successes || 0} ✓ ${(s.deathRolls || {}).failures || 0} ✗ · Round rest used: ${s.roundRestUsed ? "yes" : "no"} · Stretch rest used: ${s.stretchRestUsed ? "yes" : "no"}`,
        `Skills: ${Object.entries(c.skills || {}).map(([n, v]) => `${n} ${v.level}${v.trained ? "*" : ""}${v.mark ? "◆" : ""}`).join(", ")}  (* trained, ◆ advancement mark)`,
        `Abilities: ${(c.abilities || []).map((x) => x.name).join(", ") || "none"}`,
        `Spells: ${[...((c.spells && c.spells.tricks) || []), ...((c.spells && c.spells.known) || [])].map((x) => x.name).join(", ") || "none"}`,
        `Gear: ${((c.inventory && c.inventory.items) || []).map((x) => x.name + (x.equipped ? " (worn/held)" : "") + (x.damaged ? " (damaged)" : "")).join(", ") || "none"} · Money: ${JSON.stringify((c.inventory && c.inventory.money) || {})}`,
        `Full state: ${JSON.stringify(s)}`);
    });
    if (g.others.length) L.push("", "Other heroes on this device (names only): " + g.others.join(", "));
    if (g.stories.length) L.push("Other stories on this device (names only): " + g.stories.join(", "));
    sec(7, "The game now");
    const st = g.st, sc = Adventure.scene(st);
    L.push(`Clock: ${Adventure.clockText(st.clock)}`, `Session: ${st.sessions.length ? st.sessions[st.sessions.length - 1].n + (st.sessions[st.sessions.length - 1].endedAt ? " (ended)" : " (open)") : "none yet"}`,
      `Scene: ${sc ? `${sc.place}${sc.hook ? " — " + sc.hook : ""}` : "none open"}`,
      `Quests open: ${st.threads.filter((t) => !t.done).map((t) => t.text).join("; ") || "none"} · resolved: ${st.threads.filter((t) => t.done).map((t) => t.text).join("; ") || "none"}`,
      `People: ${st.npcs.map((n) => n.name).join(", ") || "none"} · Places: ${st.places.map((p) => p.name).join(", ") || "none"}`);
    const cs = g.cs;
    if (cs && cs.round && (cs.combatants || []).length) L.push(`Fight: round ${cs.round} — ${Combat.ordered(cs).map((c) => `${c.name} [card ${c.init ?? "–"}${c.done ? ", acted" : ""}] HP ${c.hp ?? "?"}${c.maxHp ? "/" + c.maxHp : ""}`).join(" · ")}`); else L.push("Fight: none");
    sec(8, "The story from the start (oldest first)");
    if (!st.entries.length) L.push("(the story is empty)");
    st.entries.forEach((e) => L.push(`${when(e.at || e.ts)} [${e.kind}] ${e.text}${e.mech ? "  — " + e.mech : ""}`));
    sec(9, "Dice rolls the app kept (oldest first)");
    const rolls = Table.log || [];
    if (!rolls.length) L.push("(none in the roll log — rolls also appear in the story above)");
    rolls.forEach((r) => L.push(`${when(r.ts)} ${r.hero || ""} — ${r.label || r.kind}: ${r.roll ?? "?"}${r.target != null ? " vs " + r.target : ""} ${r.dragon ? "Dragon" : r.demon ? "Demon" : r.success ? "success" : "failure"}${r.pushed ? " (pushed)" : ""}`));
    sec(10, "Screens and taps");
    if (!rec && !log.length) L.push("(recording was off, so taps were not kept — switch on Record my taps next time)");
    else L.push(...log.map((x) => `${when(x.t)} ${x.kind}: ${x.text}`));
    sec(11, "Raw save of this game");
    L.push("To stand where the player is: open the app in a spare copy (a private window), open the browser console and run __loadGameSave(<the JSON below>). Never load it over a real game.");
    L.push("----- RAW SAVE BEGIN -----", JSON.stringify(this.save(g)), "----- RAW SAVE END -----");
    L.push("", "Not recoverable: story lines older than the last 2000 and rolls older than the last 400 were thrown away by older versions of the app (before v111 the limits were 400 lines and 40 rolls).");
    return L.join("\n");
  },

  // ---- Settings: the dialog ------------------------------------------------
  open() {
    const m = modal("Make a problem report");
    m.body.appendChild(el(leadWhy("<b>Nothing is sent anywhere</b> — you save or copy it.", `The report holds this game: your words, the heroes, the story and rolls${this.recording() ? ", and your recorded taps" : ""}. You choose where it goes.`)));
    m.body.appendChild(el(`<label class="stat-line u-mt2" for="rep-what">What is the problem? <small>(optional)</small></label>`));
    const box = el(`<textarea id="rep-what" rows="3" class="u-w100-mt1" data-bot="report-what" placeholder="e.g. I pressed Rest and nothing happened"></textarea>`);
    const row = el(`<div class="rest-row u-mt2"></div>`);
    const save = el(`<button class="btn" data-bot="report-save">Save as a file</button>`);
    const copy = el(`<button class="btn secondary" data-bot="report-copy">Copy it all</button>`);
    const out = el(`<p class="stat-line" role="status" aria-live="polite"></p>`);
    save.onclick = async () => { const txt = await this.build(box.value); this.download(txt); out.textContent = "Saved as a file (look in your downloads)."; };
    copy.onclick = async () => {
      const txt = await this.build(box.value);
      try { if (!navigator.clipboard || !navigator.clipboard.writeText) throw new Error("no clipboard"); await navigator.clipboard.writeText(txt); out.textContent = "Copied. Paste it where you want to send it."; showToast("Report copied.", "success"); }
      catch (_) { out.innerHTML = "Copying didn't work on this device. Your words are kept — press <b>Save as a file</b> instead."; showToast("Couldn't copy — save it as a file instead.", "warn"); save.focus(); }
    };
    row.append(save, copy);
    m.body.append(box, row, out);
  },
  download(txt) {
    const d = new Date(); const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}-${String(d.getHours()).padStart(2, "0")}${String(d.getMinutes()).padStart(2, "0")}`;
    const url = URL.createObjectURL(new Blob([txt], { type: "text/plain" }));
    const a = document.createElement("a"); a.href = url; a.download = `dragonbane-problem-report-${stamp}.txt`;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1500);
  },

  // ---- Load a raw save into a spare copy (developer use) -------------------
  load(save) {
    const s = typeof save === "string" ? JSON.parse(save) : save;
    if (!s || s.format !== SAVE_FORMAT) throw new Error("Not a Dragonbane game save.");
    const heroes = (s.heroes || []).map((c) => { const x = { ...c }; delete x.owner; delete x.campaignId; return x; });
    const scope = String(s.scope || "local").startsWith("camp:") ? "local" : s.scope || "local";
    Object.keys(localStorage).filter((k) => k.startsWith("dragonbane.")).forEach((k) => localStorage.removeItem(k));
    Object.entries(s.device || {}).forEach(([k, v]) => { if (v != null) localStorage.setItem(k, v); });
    if (scope !== "local" || String(s.scope).startsWith("camp:")) localStorage.setItem("dragonbane.advScope", scope);
    localStorage.setItem("dragonbane.characters", JSON.stringify(heroes));
    localStorage.setItem("dragonbane.combat", JSON.stringify(s.combat || { combatants: [] }));
    localStorage.setItem("dragonbane.adventure:" + scope, JSON.stringify(s.story || {}));
    localStorage.setItem("dragonbane.rollLog", JSON.stringify(s.rollLog || []));
    localStorage.setItem("dragonbane.welcomed", "1");
    localStorage.setItem("dragonbane.coach", "done");
    return { heroes: heroes.length, entries: ((s.story || {}).entries || []).length, scope };
  },
};

window.__loadGameSave = (s) => { const r = Report.load(s); setTimeout(() => location.reload(), 50); return r; };
