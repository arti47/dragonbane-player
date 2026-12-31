/* action.js — the docked context button (centre of the nav). It always shows the
   one next thing to do, worked out from where you are and the state of play:
   dying hero → Death roll · your initiative turn → Your turn · a fight running →
   Fight (elsewhere) · GM calls a rest or session end → Rest / Advance · otherwise
   the screen's main action (New hero, Play, Roll, Ask, Add …). Every action calls
   an existing function — this module adds no rules of its own. */
import { $, el, esc, glossLine } from './core.js';
import { modal, confirmModal, showToast } from './ui.js';
import { effHpMax, effWpMax } from './derived.js';
import { Settings } from './settings.js';
import { icon } from './icons.js';
import { emblem } from './graphics.js';
import { Store } from './store.js';
import { Combat } from './combat.js';
import { Table } from './table.js';
import { Sheet } from './sheet.js';
import { Roller } from './roller.js';
import { Wizard } from './wizard.js';
import { Router } from './router.js';
import { Adventure } from './adventure.js';

const goto = (r) => Router.go(r);

export const Action = {
  btn() { return document.getElementById("ctx-action"); },
  // The hero the context refers to: the open sheet, else the last one played, else the first of mine.
  hero() {
    let last = null; try { last = localStorage.getItem("dragonbane.lastHero"); } catch (_) {}
    return Store.get(window.activeCharacterId) || Store.get(last) || Table.myHeroes()[0] || null;
  },
  compute() {
    const route = ($("#screen") && $("#screen").dataset.route) || "home";
    if (route === "form") return null; // wizard / pre-gen picker: their own Next buttons lead
    const h = this.hero();
    const cs = Combat.load();
    const fight = !!(cs.round && cs.combatants.length);
    // The Adventure feed: the fight card is on screen; otherwise the next story beat.
    if (route === "adventure") {
      if (fight) return { key: "fightcard", ic: "swords", label: "Fight", hot: true, run: () => { const f = $("#screen .adv-fight"); if (f) f.scrollIntoView({ behavior: "smooth", block: "center" }); } };
      if (h && h.state.hp <= 0 && !((h.state.deathRolls || {}).failures >= 3)) return { key: "death", ic: "skull", label: "Death roll", run: () => Sheet.deathRollModal(h.id) };
      const dh = Adventure.hero();
      if (dh && Sheet.isDead(dh)) return { key: "new", ic: "sparkle", label: "New hero", run: () => Wizard.start() };
      const st = Adventure.load();
      if (!Adventure.scene(st) && Adventure.askMission(st)) return { key: "mission", ic: "medal", label: "Mission", run: () => { const box = $("#screen [data-bot=mission-ask]"); if (box) { box.scrollIntoView({ behavior: "smooth", block: "center" }); const i = box.querySelector("input, textarea"); if (i) i.focus(); } } };
      if (!Adventure.scene(st) && Adventure.canRun()) return { key: "scene", ic: "compass", label: "Scene", run: () => Adventure.sceneDialog() };
      const ah = Adventure.hero();
      if (ah) return { key: "try", ic: "dice", label: "Try", run: () => this.rollPicker(ah) };
      return null;
    }
    if (route === "sheet" && h && h.state.hp <= 0 && !((h.state.deathRolls || {}).failures >= 3))
      return { key: "death", ic: "skull", label: "Death roll", run: () => Sheet.deathRollModal(h.id) };
    if (fight) {
      const cur = Combat.ordered(cs).filter((c) => c.init != null).find((c) => !c.done);
      const mine = new Set(Table.myHeroes().map((c) => c.id));
      if (cur && cur.kind === "hero" && mine.has(cur.charId) && !(Table.synced() && Table.isGm()))
        return { key: "turn", ic: "swords", label: "Your turn", hot: true, run: () => { goto("party"); setTimeout(() => Combat.focusTurn && Combat.focusTurn(cur.id), 30); } };
      // On the Fight tab the round bar already has Next turn, so the seal falls through to Add.
      if (route !== "party") return { key: "fight", ic: "swords", label: "Fight", hot: true, run: () => goto("party") };
    }
    const ph = Table.phase();
    if (h && ph && ph.key === "rest") return { key: "rest", ic: "tent", label: "Rest", run: () => this.restPicker(h) };
    if (h && ph && ph.key === "end") return { key: "adv", ic: "medal", label: "Advance", run: () => { Sheet.open(h.id); Sheet.endSession(); } };
    if (route === "sheet" && h && Sheet.isDead(h)) return { key: "new", ic: "sparkle", label: "New hero", run: () => Wizard.start() };
    if (route === "sheet" && h) return { key: "roll", ic: "dice", label: "Roll", run: () => this.rollPicker(h) };
    if (route === "gm") return { key: "askroll", ic: "dice", label: "Ask roll", run: () => { const b = $("#screen .gm-tile"); if (b) b.click(); } };
    if (route === "party") return { key: "add", ic: "people", label: "Add", run: () => { const d = $("#screen .add-panel"); if (d) { d.open = true; window._combatAddOpen = true; d.scrollIntoView({ behavior: "smooth", block: "start" }); } } };
    if (!h) return { key: "new", ic: "sparkle", label: "New hero", run: () => Wizard.start() };
    if (route === "home" && Adventure.hasStory()) return { key: "continue", ic: "scroll", label: "Continue", hot: true, run: () => goto("story") };
    return { key: "play", ic: "person", label: "Play", run: () => Sheet.open(h.id) };
  },
  update() {
    const b = this.btn(); if (!b) return;
    let a; try { a = this.compute(); } catch (_) { a = null; }
    this.cur = a;
    b.hidden = !a;
    if (!a) return;
    if (b.dataset.key !== a.key) {
      b.dataset.key = a.key;
      b.innerHTML = `<span class="ca-seal" aria-hidden="true">${icon(a.ic, "ic ca-ic")}</span><span class="ca-lbl">${esc(a.label)}</span>`;
      b.classList.remove("ca-pop"); void b.offsetWidth; b.classList.add("ca-pop");
    }
    b.classList.toggle("hot", !!a.hot);
    b.setAttribute("aria-label", a.label);
  },
  // "Roll": every skill as a tile, trained first; tap one to roll it.
  rollPicker(h) {
    if (Sheet.isDead(Store.get(h.id) || h)) { showToast(Sheet.restBlocked(Store.get(h.id) || h), "warn"); return; }
    const m = modal(`Which skill does ${h.identity.name} try?`);
    const conds = h.state.conditions || {};
    const baned = new Set((window.DRAGONBANE.conditions || []).filter((cn) => conds[cn.key]).map((cn) => cn.attribute));
    const grid = el(`<div class="dice-board"></div>`), rest = el(`<div class="dice-board"></div>`);
    const fold = Settings.level() === "beginner" && Object.values(h.skills).some((v) => v.trained);   // New players: their trained skills first
    Object.entries(h.skills).sort((a, b) => (b[1].trained - a[1].trained) || a[0].localeCompare(b[0])).forEach(([n, v]) => {
      const t = el(`<button type="button" class="db-tile${v.trained ? " trained" : ""}${baned.has(v.attribute) ? " baned" : ""}" data-bot="skill-tile" data-bot-name="${esc(n)}" data-bot-level="${v.level}" data-bot-attr="${v.attribute}" data-bot-baned="${baned.has(v.attribute) ? "1" : ""}" aria-label="Roll ${esc(n)}, ${v.level}">${emblem("attr", v.attribute, "emb db-emb")}<b class="db-lvl">${v.level}</b><span class="db-name">${esc(n)}</span></button>`);
      t.onclick = () => { m.close(); Roller.skill(h.id, n); };
      (v.trained || !fold ? grid : rest).appendChild(t);
    });
    m.body.appendChild(grid);
    if (rest.children.length) { const d = el(`<details class="db-more"><summary>Other skills (${rest.children.length}) — harder, not trained</summary></details>`); d.appendChild(rest); m.body.appendChild(d); }
  },
  // A rest that would heal nothing: say so, so it isn't spent for nothing (round / stretch are once per shift).
  restIdle(h, k) {
    const st = h.state || {}, wpFull = st.wp >= effWpMax(h), hpFull = st.hp >= effHpMax(h);
    const conds = Object.values(st.conditions || {}).some(Boolean);
    if (k === "round" && wpFull) return "WP already full";
    if (k === "stretch" && wpFull && hpFull && !conds) return "nothing to heal";
    return "";
  },
  restPicker(h) {
    const why = Sheet.restBlocked(Store.get(h.id) || h);
    if (why) { showToast(why, "warn"); return; }
    const m = modal(`How long does ${h.identity.name} rest?`);
    const row = el(`<div class="rest-pick"></div>`);
    [["round", "Round", "a moment · +D6 WP", h.state.roundRestUsed], ["stretch", "Stretch", "15 minutes · HP · WP · 1 condition", h.state.stretchRestUsed], ["shift", "Shift", "6 hours · heals everything", false]].forEach(([k, l, s, used]) => {
      const idle = used ? "" : this.restIdle(h, k);
      const b = el(`<button type="button" class="rp-btn" data-bot="rest-${k}" data-bot-used="${used ? "1" : ""}" data-bot-idle="${idle ? "1" : ""}"${used ? " disabled" : ""}>${icon(k === "shift" ? "bed" : "tent", "ic rp-ic")}<b>${l}</b><small>${used ? "used this shift" : s}</small>${idle ? `<small class="rp-idle">${esc(idle)}</small>` : ""}</button>`);
      b.onclick = async () => {
        m.close();
        if (idle && !(await confirmModal(`${h.identity.name}: ${idle}. This uses your ${l.toLowerCase()} rest for this shift for nothing. Rest anyway?`, { okText: "Rest anyway", cancelText: "Don't rest" }))) return;
        if ($("#screen").dataset.route === "sheet") Sheet.open(h.id); else Sheet.use(h.id);
        Sheet.rest(k);
      };
      row.appendChild(b);
    });
    m.body.appendChild(row);
    m.body.insertAdjacentHTML("beforeend", glossLine(["wp", "hp", "d6", "stretch", "shift"]));
  },
  init() {
    const b = this.btn(); if (!b) return;
    b.addEventListener("click", () => { if (this.cur) this.cur.run(); });
    window.addEventListener("screen:mounted", () => this.update());
  },
};
