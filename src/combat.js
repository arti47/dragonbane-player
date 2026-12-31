/* combat.js — Dragonbane Player (ES module split of the former app.js IIFE).
   See CLAUDE.md §5 for the module map. */
import { Table } from './table.js';
import { cardPips, creatureType, crest, emblem, hourglass, illo } from './graphics.js';
import { $, DB, Dice, el, esc, glossFor, helpBox, sectionTitle, uid } from './core.js';
import { icon } from './icons.js';
import { confirmModal, modal, showToast, showUndoToast } from './ui.js';
import { resolveEquippedWeapons } from './rules.js';
import { damageHero, effHpMax, effWpMax, heroArmor } from './derived.js';
import { Settings } from './settings.js';
import { Store } from './store.js';
import { Sync } from './sync.js';
import { Roller } from './roller.js';
import { Sheet } from './sheet.js';
import { renderPartyBanner } from './screens.js';
import { init } from './main.js';

export const Combat = {
    KEY: "dragonbane.combat",
    isGm() {
      return typeof Sync === "undefined" || !Sync.enabled || !Sync.campaign || Sync.campaign.role === "gm";
    },
    guardGm(fn) {
      if (!this.isGm()) {
        showToast("🛡️ GM Locked: Only the Campaign Game Master can manage combat turns or advance rounds.", "error");
        return;
      }
      fn();
    },
    load() {
      try {
        const raw = JSON.parse(localStorage.getItem(this.KEY));
        return { round: raw?.round || 0, combatants: Array.isArray(raw?.combatants) ? raw.combatants : [] };
      } catch (_) {
        return { round: 0, combatants: [] };
      }
    },
    save(s, opts = {}) {
      localStorage.setItem(this.KEY, JSON.stringify(s));
      try { window.dispatchEvent(new Event("db:changed")); } catch (_) {}
      if (!opts.local && typeof Sync !== "undefined" && Sync.enabled && Sync.campaign) {
        Sync.pushCombat(s);
      }
    },
    // Re-draw the tracker only when it is the screen on show; elsewhere (the
    // Adventure feed's fight card, a sheet opened from combat) the change is
    // picked up through db:changed instead of hijacking the screen.
    rerender() { const sc = $("#screen"); if (sc.dataset.route && sc.dataset.route !== "party") return; const y = window.scrollY; sc.innerHTML = ""; sc.appendChild(this.view()); window.scrollTo(0, y); },
    mutate(fn) {
      const s = this.load();
      const was = s.round || 0;
      fn(s);
      // A fight that just ended (victory) stays ended: the heroes wait in the tracker for the next one.
      const over = s._over; delete s._over;
      if (s.combatants && s.combatants.length > 0 && !over) {
        if (!s.round || s.combatants.some(c => c.init == null)) {
          this.draw(s);
          s.round = s.round || 1;
        }
        s.combatants.sort((a, b) => (a.init == null ? 99 : a.init) - (b.init == null ? 99 : b.init));
      }
      this.save(s);
      if (!was && s.round && this.isGm() && Table.phase() && Table.phase().key !== "combat") Table.setPhase("combat");
      this.rerender();
    },
    advanceTurn(combatantId) {
      window._cbFocus = null;
      this.mutate(st => {
        if (combatantId) {
          const ref = st.combatants.find(c => c.id === combatantId);
          if (ref) { ref.done = true; ref.acted = true; }
        }
        const enemies = st.combatants.filter(c => c.kind === "monster" || (c.kind === "npc" && !c.isCompanion));
        const allEnemiesDead = enemies.length > 0 && enemies.every(c => c.hp != null && c.hp <= 0);
        if (allEnemiesDead) {
          st.round = 0; st._over = true;
          st.combatants = st.combatants.filter(c => c.kind === "hero" && !c.isArmyOfOneSecondary);
          st.combatants.forEach(c => { c.done = false; c.acted = false; });
          // On the story the summary card already says it; elsewhere a short notice.
          if ((document.getElementById("screen") || {}).dataset?.route !== "adventure") setTimeout(() => showToast("Victory! The fight is over.", "success"), 50);
          return;
        }
        // Every hero in the fight is dead (three failed death rolls — blows taken while dying count):
        // the fight is over, lost. Nobody is left to take a turn, so the foes stop too.
        const heroDead = (c) => (Store.get(c.charId)?.state?.deathRolls?.failures || 0) >= 3;
        const heroesIn = st.combatants.filter(c => c.kind === "hero" && c.charId && !c.isArmyOfOneSecondary);
        if (heroesIn.length && heroesIn.every(heroDead) && enemies.some(c => c.hp == null || c.hp > 0)) {
          st.round = 0; st._over = true; st.combatants = [];
          if ((document.getElementById("screen") || {}).dataset?.route !== "adventure") setTimeout(() => showToast("The heroes have fallen. The fight is over.", "warn"), 50);
          return;
        }
        // Still in the round: anyone standing, and heroes at 0 HP who are not dead yet
        // (a dying hero's turn is a death roll).
        const dead = (c) => c.kind === "hero" && c.charId && ((Store.get(c.charId)?.state?.deathRolls?.failures || 0) >= 3);
        const active = st.combatants.filter(c => (c.kind === "hero" && !dead(c)) || c.hp == null || c.hp > 0);
        if (active.length > 0 && active.every(c => c.done)) {
          this.draw(st);
          st.round = (st.round || 1) + 1;
          st.combatants.forEach(c => { c.done = false; c.acted = false; });
          setTimeout(() => showToast("⚔️ Round " + st.round + "! New turn order drawn."), 50);
        }
      });
    },
    draw(s) {
      s.combatants = (s.combatants || []).filter(c => !c.isArmyOfOneSecondary);
      const cards = [1,2,3,4,5,6,7,8,9,10];
      for (let i = cards.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [cards[i], cards[j]] = [cards[j], cards[i]]; }
      let idx = 0;
      const nextCard = () => idx < 10 ? cards[idx++] : Dice.d(10);
      const heroAbil = (cb) => (cb.kind === "hero" && cb.charId) ? (Store.get(cb.charId)?.abilities || []) : [];
      const has = (cb, name) => heroAbil(cb).some(a => a.name === name);
      const extras = [];
      // Everyone draws one card. Veteran (retain last card) and Lightning Fast
      // (draw two, choose one) are ACTIVATED abilities the player triggers via
      // row controls — they aren't auto-applied (CLAUDE.md §7C F7/F8/F9), so a bad
      // auto-kept card can't hurt and their WP cost is only paid when used.
      s.combatants.forEach((cb) => {
        const priorCard = cb.init; // last round's card, for an opt-in Veteran retain
        cb.init = nextCard();
        cb.prevInit = (priorCard == null ? null : priorCard);
        cb.done = false; cb.acted = false;
        cb.deathRolled = false; cb.initUsed = false; // per-round flag: a Veteran/Lightning Fast activation used this round
        if (cb.kind === "hero" && cb.charId && has(cb, "Army of One")) {
          // Both cards are the hero's; the lower one is their first turn, so the card labelled
          // "second turn" really comes second in the order.
          const second = nextCard();
          if (second < cb.init) { const t = cb.init; cb.init = second; extras.push({ ...cb, id: uid(), init: t, done: false, acted: false, prevInit: null, initUsed: false, name: `${cb.name} (Turn 2)`, isArmyOfOneSecondary: true }); }
          else extras.push({ ...cb, id: uid(), init: second, done: false, acted: false, prevInit: null, initUsed: false, name: `${cb.name} (Turn 2)`, isArmyOfOneSecondary: true });
        }
      });
      s.combatants.push(...extras);
    },
    // End one combatant's turn: a player may end their own hero's turn; anything else is the GM's call.
    endTurn(id) {
      const s0 = this.load(); const cb = s0.combatants.find((c) => c.id === id); if (!cb) return;
      const mine = cb.kind === "hero" && cb.charId && Table.myHeroes().some((h) => h.id === cb.charId);
      const run = () => { window._cbFocus = null; this.mutate((st) => { const r = st.combatants.find((c) => c.id === id); if (r) { r.done = true; r.acted = true; } }); };
      if (mine) run(); else this.guardGm(run);
    },
    // Next turn: the current fighter is done; when that was the last card, a new round starts
    // (initiative redrawn) and a fight with no foes left ends — the same path as ending a turn.
    nextTurn() { window._cbFocus = null; this.guardGm(() => { const st = this.load(); const cur = this.ordered(st).filter((c) => c.init != null).find((c) => !c.done); this.advanceTurn(cur ? cur.id : null); }); },
    // Bring a combatant's card into view, expanded (used by the "Your turn" context button).
    focusTurn(id) {
      window._cbFocus = id;
      if (document.querySelector("#screen .combat-list")) this.rerender();
      const card = document.querySelector(`#screen .cb-card[data-cb="${id}"]`); if (!card) return;
      const body = card.querySelector(".cb-body"); if (body) { body.style.display = "block"; card.classList.add("expanded"); }
      card.scrollIntoView({ behavior: "smooth", block: "start" });
    },
    // A list of big choices in a dialog: [title, subtitle, fn].
    pick(title, items) {
      if (!items.length) return;
      const m = modal(title);
      const l = el(`<div class="pick-list"></div>`);
      items.forEach(([t, sub, fn]) => { const b = el(`<button type="button" class="pick-row" data-bot="pick-row" data-bot-name="${esc(t)}"><b>${esc(t)}</b>${sub ? `<small>${esc(sub)}</small>` : ""}</button>`); b.onclick = () => { m.close(); fn(); }; l.appendChild(b); });
      m.body.appendChild(l);
      m.body.insertAdjacentHTML("beforeend", glossFor(items.map((x) => x[1] || "").join(" ")));   // New players: what D6 / WP mean
    },
    // "Other" on a hero's turn: everything that isn't attack / cast / move.
    otherMenu(cb, h) {
      const has = (n) => (h.abilities || []).some((a) => a.name === n);
      const items = [
        ["💨 Dash", "Your action: double movement this turn", () => { Store.update(h.id, (ch) => { ch.state.isDashing = true; }); this.mutate((st) => { const r = st.combatants.find((c) => c.id === cb.id); if (r) r.acted = true; }); showToast("Dash: movement doubled this turn.", "success"); }],
        ["🛡 Parry", "Reaction — uses your next action", () => this.reaction(cb.id, "parry")],
        ["🤸 Dodge", "Reaction — uses your next action", () => this.reaction(cb.id, "dodge")],
        ["🤝 Help / Rally", "PERSUASION to rally a fallen friend", () => (h.skills.Persuasion ? Roller.skill(h.id, "Persuasion") : showToast("Tell the GM how you help."))],
      ];
      if (has("Veteran") && cb.init != null) items.push(["♻ Veteran · 1 WP", "Keep last round's card", () => this.useVeteran(cb.id)]);
      if (has("Lightning Fast") && cb.init != null) items.push(["⚡ Lightning Fast · 2 WP", "Draw a second card, keep one", () => this.useLightningFast(cb.id)]);
      (h.abilities || []).filter((a) => Sheet.usable(a)).forEach((a) => items.push([`✦ ${a.name} · ${a.wp} WP`, (h.state.wp || 0) < a.wp ? `Needs ${a.wp} WP` : "Spend the WP, then apply its effect", () => Sheet.useAbility(h.id, a.name)]));
      if (cb.init != null) items.push(["⇅ Wait / swap", "Trade initiative cards", () => this.swapInit(cb.id)]);
      items.push(["↗ Open sheet", "", () => Sheet.open(h.id)]);
      this.pick(`${h.identity.name} — other actions`, items);
    },
    // A hero's four big turn actions — Attack (weapon in hand) · Cast · Move · Other.
    // Used on the hero's combat card and on the Adventure feed's fight card.
    turnActions(cb, h) {
      const hWeapons = resolveEquippedWeapons(h.inventory && h.inventory.items);
      const allSp = [...((h.spells && h.spells.tricks) || []).map((x) => [x, true]), ...((h.spells && h.spells.known) || []).map((x) => [x, false])];
      const acts = el(`<div class="turn-acts" role="group" aria-label="Turn actions"></div>`);
      const act = (ic, label, fn, dis) => { const b = el(`<button type="button" class="ta-btn" data-bot="turn-${label.toLowerCase()}"${dis ? " disabled" : ""}>${icon(ic, "ic ta-ic")}<b>${label}</b></button>`); b.onclick = fn; acts.appendChild(b); };
      // Weapons in hand first (equipped); otherwise anything in the pack.
      const held = resolveEquippedWeapons((h.inventory && h.inventory.items || []).filter((i) => i && i.equipped));
      const atkList = held.length ? held : hWeapons;
      act("swords", "Attack", () => {
        if (atkList.length === 1) Roller.heroWeaponAttack(cb.charId, atkList[0], cb.id);
        else this.pick("Attack with which weapon?", atkList.map((w) => [w.name, `${w.skill} · ${w.damage}`, () => Roller.heroWeaponAttack(cb.charId, w, cb.id)]));
      }, !atkList.length);
      if (!atkList.length) acts.lastChild.title = "No weapon — add one on the Gear tab";
      act("sparkle", "Cast", () => this.pick("Cast which spell?", allSp.map(([sp, isT]) => [sp.name, isT ? "Trick · 1 WP" : `Rank ${sp.rank || 1}`, () => Roller.cast(cb.charId, sp, isT)])), !allSp.length);
      act("run", "Move", () => Sheet.movementModal(cb.charId));
      act("hand", "Other", () => this.otherMenu(cb, h));
      return acts;
    },
    ordered(s) { return [...s.combatants].sort((a, b) => (a.init == null ? 99 : a.init) - (b.init == null ? 99 : b.init)); },
    // Voluntarily wait / swap turn order: exchange initiative cards with another
    // willing combatant. GM-guarded.
    swapInit(combatantId) {
      this.guardGm(() => {
        const s = this.load();
        const me = s.combatants.find(c => c.id === combatantId);
        if (!me) return;
        const others = s.combatants.filter(c => c.id !== combatantId);
        if (!others.length) { showToast("No other combatants to swap with.", "error"); return; }
        const m = modal(`Wait / swap — ${me.name}`);
        const sel = el(`<select class="input" style="width:100%;margin-bottom:10px"></select>`);
        others.forEach(o => sel.appendChild(el(`<option value="${esc(o.id)}">${esc(o.name)} (init ${o.init == null ? "–" : o.init})</option>`)));
        const btn = el(`<button class="btn block">Swap initiative cards</button>`);
        btn.onclick = () => {
          this.mutate(st => {
            const a = st.combatants.find(c => c.id === combatantId);
            const b = st.combatants.find(c => c.id === sel.value);
            if (a && b) { const t = a.init; a.init = b.init; b.init = t; a.done = false; b.done = false; }
          });
          m.close();
        };
        m.body.append(el(`<p class="stat-line">Exchange turn order (initiative card) with:</p>`), sel, btn);
      });
    },
    // Parry / Dodge reaction: rolls the skill, consumes the turn (flips the
    // initiative card), and on a successful dodge offers a free 2 m move.
    reaction(combatantId, kind) {
      const s = this.load();
      const cb = s.combatants.find((c) => c.id === combatantId);
      if (!cb || cb.kind !== "hero" || !cb.charId) return;
      const ch = Store.get(cb.charId); if (!ch) return;
      let skillName = "Evade";
      const items = (ch.inventory && ch.inventory.items) || [];
      const pi = kind === "parry" ? [...items.keys()].sort((a, b) => (items[b].equipped ? 1 : 0) - (items[a].equipped ? 1 : 0)).find((k) => resolveEquippedWeapons([items[k]]).length) : -1;
      const pw = pi != null && pi >= 0 ? resolveEquippedWeapons([items[pi]])[0] : null;
      if (kind === "parry") skillName = (pw && pw.skill) || "Evade";
      const sk = ch.skills[skillName] || { level: 5 };
      const m = modal(`${cb.name}: ${kind === "parry" ? "Parry" : "Dodge"} (reaction)`);
      const out = el(`<div class="roll-result" role="status" aria-live="polite"></div>`);
      const btn = el(`<button class="btn block">Roll ${esc(skillName)} ≤ ${sk.level}</button>`);
      btn.onclick = () => {
        btn.disabled = true; btn.style.opacity = "0.4";
        const r = Dice.d(20), ok = r <= sk.level;
        this.mutate((st) => { const ref = st.combatants.find((c) => c.id === combatantId); if (ref) { ref.acted = true; ref.done = true; } });
        out.innerHTML = `<p class="outcome ${ok ? "ok" : "bad"}">${r} vs ${sk.level} — ${ok ? "Success" : "Failure"}! (the reaction consumes your upcoming action)</p>`;
        if (ok && kind === "parry" && pw && pw.durability != null) {
          // Durability is a threshold (Rulebook p.46): a parried blow that deals more damage than it
          // damages the weapon/shield until a Crafting repair. Piercing attacks never do.
          const row = el(`<div class="u-row-wrap-mt"><span class="stat-line">Damage of the blow you parried:</span></div>`);
          const dmg = el(`<input type="number" class="input" style="width:64px" min="0" value="0">`), pierce = el(`<label class="stat-line"><input type="checkbox"> piercing</label>`);
          const chk = el(`<button class="btn secondary">Check ${esc(pw.name)} (durability ${pw.durability})</button>`);
          const res = el(`<p class="stat-line"></p>`);
          chk.onclick = () => {
            const n = parseInt(dmg.value, 10) || 0, piercing = pierce.querySelector("input").checked;
            if (!piercing && n > pw.durability) { Store.update(cb.charId, (c2) => { const x = c2.inventory.items[pi]; if (x) x.damaged = true; }); res.innerHTML = `<b class="u-bad">${n} > ${pw.durability}: ${esc(pw.name)} is damaged — it can't be used until repaired (Crafting).</b>`; }
            else res.textContent = `${esc(pw.name)} holds${piercing ? " (piercing attacks never damage it)" : ""}.`;
            chk.disabled = true;
          };
          row.append(dmg, pierce, chk); out.append(row, res);
        }
        if (ok && kind === "dodge") {
          const mv = el(`<button class="btn secondary block u-mt2">+2 m free move (successful dodge)</button>`);
          mv.onclick = () => { Store.update(cb.charId, (c2) => { c2.state.moveSpent = Math.max(0, (c2.state.moveSpent || 0) - 2); }); mv.disabled = true; mv.textContent = "✓ +2 m granted"; };
          out.appendChild(mv);
        }
      };
      m.body.append(el(`<p class="stat-line">A reaction (parry/dodge) consumes your upcoming action — it flips your initiative card. You can't parry and dodge the same attack.</p>`), btn, out);
    },
    // Veteran (1 WP, once/round): retain last round's initiative card instead of
    // this round's. Opt-in so a worse new card can't be forced on the player.
    useVeteran(combatantId) {
      const s = this.load();
      const cb = s.combatants.find((c) => c.id === combatantId);
      if (!cb || !cb.charId) return;
      if (cb.initUsed) { showToast("Already used an initiative ability this round.", "error"); return; }
      if (cb.prevInit == null) { showToast("No previous card to retain (Veteran works from round 2).", "error"); return; }
      const ch = Store.get(cb.charId); if (!ch) return;
      if ((ch.state.wp || 0) < 1) { showToast("Not enough WP — Veteran costs 1.", "error"); return; }
      Store.update(cb.charId, (c2) => { c2.state.wp = Math.max(0, c2.state.wp - 1); });
      const kept = cb.prevInit;
      this.mutate((st) => { const r = st.combatants.find((c) => c.id === combatantId); if (r) { r.init = kept; r.initUsed = true; r.done = false; } });
      showToast(`Veteran: kept card ${kept} (−1 WP).`);
    },
    // Lightning Fast (2 WP, once/round): draw a second card and choose which to keep.
    useLightningFast(combatantId) {
      const s = this.load();
      const cb = s.combatants.find((c) => c.id === combatantId);
      if (!cb || !cb.charId) return;
      if (cb.initUsed) { showToast("Already used an initiative ability this round.", "error"); return; }
      const ch = Store.get(cb.charId); if (!ch) return;
      if ((ch.state.wp || 0) < 2) { showToast("Not enough WP — Lightning Fast costs 2.", "error"); return; }
      const cardA = cb.init, cardB = Dice.d(10);
      const m = modal(`Lightning Fast — ${cb.name}`);
      m.body.appendChild(el(`<p class="stat-line">Draw a second card and keep the one you prefer (lower acts earlier). Costs 2 WP.</p>`));
      const row = el(`<div class="rest-row"></div>`);
      const pick = (card) => {
        Store.update(cb.charId, (c2) => { c2.state.wp = Math.max(0, c2.state.wp - 2); });
        this.mutate((st) => { const r = st.combatants.find((c) => c.id === combatantId); if (r) { r.init = card; r.initUsed = true; r.done = false; } });
        m.close(); showToast(`Lightning Fast: kept card ${card} (−2 WP).`);
      };
      const a = el(`<button class="btn">Keep ${cardA} (drawn)</button>`); a.onclick = () => pick(cardA);
      const b = el(`<button class="btn">Keep ${cardB} (new)</button>`); b.onclick = () => pick(cardB);
      row.append(a, b); m.body.appendChild(row);
    },
    view() {
      const s = this.load();
      const root = el(`<div></div>`);
      if (typeof renderPartyBanner === "function") { const pb = renderPartyBanner(); if (pb) root.appendChild(pb); }
      root.appendChild(el(sectionTitle("Fight")));
      root.appendChild(helpBox("Fight", [
        "<b>＋ Add combatants</b> (the drawer at the bottom): heroes, Bestiary monsters, rulebook NPCs or a custom foe. Adding a fighter draws initiative automatically (cards 1–10; low acts first).",
        "The <b>card strip</b> shows the turn order — tap a card to look at that fighter.",
        "On a hero's card: <b>Attack · Cast · Move · Other</b>, then <b>✓ End turn</b>. Monsters roll their D6 attack table.",
        "<b>Next turn</b> (or the seal in the nav) moves play on; ⋯ holds Re-draw, Next round, Reset, Flee and End combat (GM-locked in a synced campaign).",
        "<b>List</b> shows every fighter at once; <b>Focus</b> shows one."
      ]));

      // Add controls — a pull-up drawer at the bottom (open while the fight is empty; choice remembered).
      const addOpen = window._combatAddOpen != null ? window._combatAddOpen : s.combatants.length < 2;
      const addPanel = el(`<details class="panel add-panel gm-drawer"${addOpen ? " open" : ""}><summary>＋ Add combatants</summary></details>`);
      addPanel.addEventListener("toggle", () => { window._combatAddOpen = addPanel.open; });
      window._combatAddSelections = window._combatAddSelections || {};
      const inPartyCamp = typeof Sync !== "undefined" && Sync.enabled && Sync.campaign;
      const isGm = inPartyCamp && Sync.campaign.role === "gm";
      const heroes = inPartyCamp
        ? Store.list().filter(h => h.campaignId === Sync.campaign.id && (isGm || !h.owner || h.owner === Sync.uid))
        : Store.list();
      if (heroes.length) {
        const heroRow = el(`<div class="inv-add"></div>`);
        const sel = el(`<select aria-label="Add a hero"></select>`); sel.appendChild(el(`<option value="">Add a hero…</option>`));
        heroes.forEach((h) => sel.appendChild(el(`<option value="${esc(h.id)}">${esc(h.identity.name)}</option>`)));
        if (window._combatAddSelections.hero) sel.value = window._combatAddSelections.hero;
        sel.onchange = () => { window._combatAddSelections.hero = sel.value; };
        const add = el(`<button class="btn secondary">Add</button>`);
        add.onclick = () => {
          if (!sel.value) return; const h = Store.get(sel.value);
          window._combatAddSelections.hero = "";
          this.mutate((st) => st.combatants.push({
            id: uid(), name: h.identity.name, kind: "hero", charId: h.id, init: null, done: false,
            hp: h.state.hp, maxHp: effHpMax(h), wp: h.state.wp, maxWp: effWpMax(h),
            armor: heroArmor(h)
          }));
        };
        heroRow.append(sel, add); addPanel.appendChild(heroRow);
      }

      // Bestiary monsters
      const monsters = typeof DRAGONBANE_MONSTERS !== "undefined" ? DRAGONBANE_MONSTERS : [];
      if (monsters.length) {
        const monRow = el(`<div class="inv-add"></div>`);
        const monSel = el(`<select aria-label="Add a Bestiary monster"></select>`); monSel.appendChild(el(`<option value="">Add Bestiary monster…</option>`));
        monsters.forEach((m) => monSel.appendChild(el(`<option value="${esc(m.id)}">${esc(m.name)} (HP ${m.hp})</option>`)));
        if (window._combatAddSelections.monster) monSel.value = window._combatAddSelections.monster;
        monSel.onchange = () => { window._combatAddSelections.monster = monSel.value; };
        const monAdd = el(`<button class="btn secondary">Add</button>`);
        monAdd.onclick = () => {
          if (!monSel.value) return; const m = monsters.find(x => x.id === monSel.value);
          window._combatAddSelections.monster = "";
          this.mutate((st) => st.combatants.push({
            id: uid(), name: m.name, kind: "monster", monId: m.id, init: null, done: false,
            hp: m.hp, maxHp: m.hp, armor: m.armor, attacks: m.attacks, ferocity: m.ferocity || 1
          }));
        };
        monRow.append(monSel, monAdd); addPanel.appendChild(monRow);
      }

      // Rulebook NPCs & Animals
      const npcs = typeof DRAGONBANE_NPCS !== "undefined" ? DRAGONBANE_NPCS : [];
      if (npcs.length) {
        const rNpcRow = el(`<div class="inv-add"></div>`);
        const rNpcSel = el(`<select aria-label="Add a rulebook NPC or animal"></select>`); rNpcSel.appendChild(el(`<option value="">Add Rulebook NPC / Animal…</option>`));
        npcs.forEach((n) => rNpcSel.appendChild(el(`<option value="${esc(n.id)}">${esc(n.name)} (HP ${n.hp})</option>`)));
        if (window._combatAddSelections.npc) rNpcSel.value = window._combatAddSelections.npc;
        rNpcSel.onchange = () => { window._combatAddSelections.npc = rNpcSel.value; };
        const rNpcAdd = el(`<button class="btn secondary">Add</button>`);
        rNpcAdd.onclick = () => {
          if (!rNpcSel.value) return; const n = npcs.find(x => x.id === rNpcSel.value);
          window._combatAddSelections.npc = "";
          this.mutate((st) => st.combatants.push({
            id: uid(), name: n.name, kind: "npc", npcId: n.id, init: null, done: false,
            hp: n.hp, maxHp: n.hp, wp: n.wp || null, maxWp: n.wp || null, armor: n.armor || 0, desc: n.desc || "", weapons: n.weapons || null, spells: n.spells || null
          }));
        };
        rNpcRow.append(rNpcSel, rNpcAdd); addPanel.appendChild(rNpcRow);
      }

      // Custom NPC
      const npcRow = el(`<div class="inv-add"></div>`);
      const npcName = el(`<input type="text" placeholder="Add custom humanoid NPC…">`);
      if (window._combatAddSelections.custom) npcName.value = window._combatAddSelections.custom;
      npcName.oninput = () => { window._combatAddSelections.custom = npcName.value; };
      const npcAdd = el(`<button class="btn secondary">Add</button>`);
      const doNpc = () => {
        const n = npcName.value.trim(); if (!n) return;
        window._combatAddSelections.custom = "";
        this.mutate((st) => st.combatants.push({ id: uid(), name: n, kind: "npc", init: null, done: false, hp: 10, maxHp: 10, armor: 0 }));
      };
      npcAdd.onclick = doNpc; npcName.onkeydown = (e) => { if (e.key === "Enter") doNpc(); };
      npcRow.append(npcName, npcAdd); addPanel.appendChild(npcRow);
      const layout = el(`<div class="combat-layout"><div class="combat-side"></div><div class="combat-main"></div></div>`);
      const side = layout.querySelector(".combat-side"), main = layout.querySelector(".combat-main");
      side.appendChild(addPanel);
      root.appendChild(layout);

      if (!s.combatants.length) { main.appendChild(el(`<div class="empty">${illo("swords")}<div class="big">⚔</div><p class="stat-line">Add combatants to begin.</p></div>`)); return root; }

      // Round controls
      const ctrl = el(`<div class="panel round-bar"></div>`);
      ctrl.appendChild(el(`<div class="round-badge">${hourglass(!!s.round)}<span class="round-lbl">${s.round ? "Round" : "Not started"}</span>${s.round ? `<span class="round-num">${s.round}</span>` : ""}</div>`));
      const btns = el(`<div class="round-actions"></div>`);
      const drawBtn = el(`<button class="btn ${s.round ? "ghost" : ""}">${s.round ? "Re-draw" : "Draw initiative"}</button>`);
      drawBtn.onclick = () => this.guardGm(() => this.mutate((st) => { this.draw(st); if (!st.round) st.round = 1; }));
      const nextTurn = el(`<button class="btn ${s.round ? "secondary" : "ghost"}">Next turn</button>`);   // the card's ✓ End turn is the bright one
      nextTurn.onclick = () => this.nextTurn();
      const nextRound = el(`<button class="btn secondary">Next round</button>`);
      nextRound.onclick = () => this.guardGm(() => this.mutate((st) => { this.draw(st); st.round = (st.round || 0) + 1; st.combatants.forEach(c => { c.done = false; c.acted = false; }); }));
      const resetTurns = el(`<button class="btn ghost">Reset Turns</button>`);
      resetTurns.onclick = () => this.guardGm(() => this.mutate((st) => { st.combatants.forEach(c => { c.done = false; c.acted = false; }); }));
      const end = el(`<button class="btn danger-ghost">End combat</button>`);
      end.onclick = () => this.guardGm(async () => { if (await confirmModal("End combat and clear all combatants?", { title: "End combat", okText: "End combat", danger: true })) { this.mutate((st) => { st.round = 0; st.combatants = []; }); if (Table.phase() && Table.phase().key === "combat") Table.setPhase("explore"); } });
      const fleeBtn = el(`<button class="btn ghost">🏃 Flee Close Combat</button>`);
      fleeBtn.onclick = () => {
        const d = Dice.d(20);
        if (d <= 5) {
          showToast(`🏃 Evade Roll: ${d} ≤ 5 → Success!\nYou successfully flee close combat without provoking a Free Attack.`);
        } else {
          const fm = modal("Evade Failed! Free Attack Triggered");
          const freeBtn = el(`<button class="btn block" style="background:var(--bad-fill);color:var(--on-fill)">🎲 Roll Enemy Free Attack</button>`);
          freeBtn.onclick = () => { freeBtn.disabled = true; showToast("🎲 GM rolls Enemy Free Attack! Apply damage as usual.", "warn"); };
          fm.body.append(
            el(`<p class="outcome bad" style="font-size:var(--fs-xl)">Rolled ${d} (Failed Evade)</p>`),
            el(`<p class="stat-line">You fail to break away cleanly. The engaged enemy gets an immediate Free Attack against you!</p>`),
            freeBtn
          );
        }
      };
      // Primary actions stay visible; the rest live in a ⋯ menu.
      const more = el(`<details class="round-more"><summary class="btn ghost" aria-label="More combat actions">⋯</summary><div class="round-menu"></div></details>`);
      const menu = more.querySelector(".round-menu");
      // Focus (one fighter at a time, the default) or List (every card).
      const listView = (() => { try { return localStorage.getItem("dragonbane.combatView") === "list"; } catch (_) { return false; } })();
      const viewBtn = el(`<button type="button" class="btn ghost view-tog" aria-pressed="${listView}" title="${listView ? "Show one fighter" : "Show every fighter"}">${listView ? "Focus" : "List"}</button>`);
      viewBtn.onclick = () => { try { localStorage.setItem("dragonbane.combatView", listView ? "focus" : "list"); } catch (_) {} this.rerender(); };
      if (s.round) { btns.append(nextTurn, viewBtn); menu.append(nextRound, drawBtn, resetTurns, fleeBtn, end); }
      else { btns.append(drawBtn, viewBtn); menu.append(nextTurn, nextRound, resetTurns, fleeBtn, end); }
      menu.querySelectorAll(".btn").forEach((b) => b.addEventListener("click", () => { more.open = false; }));
      if (!Combat._menuCloser) { Combat._menuCloser = true; document.addEventListener("click", (e) => document.querySelectorAll("details.round-more[open]").forEach((d) => { if (!d.contains(e.target)) d.open = false; })); }
      btns.appendChild(more);
      ctrl.appendChild(btns);
      side.insertBefore(ctrl, addPanel);

      // Combatant list (ordered). Focus view shows one card — the fighter whose turn it is,
      // or the one tapped in the strip; List view shows them all.
      const ord = this.ordered(s);
      const currentId = (ord.find((c) => c.init != null && !c.done) || {}).id;
      const focusId = (window._cbFocus && ord.some((c) => c.id === window._cbFocus)) ? window._cbFocus : (currentId || (ord[0] || {}).id);
      const list = el(`<div class="combat-list u-col2${listView ? "" : " focus-mode"}"></div>`);
      // The initiative strip: every fighter as a little card in turn order.
      const strip = el(`<div class="init-strip" role="list" aria-label="Turn order" tabindex="0"></div>`);
      ord.forEach((cb) => {
        const dead = cb.defeated || (cb.hp != null && cb.hp <= 0 && cb.kind !== "hero");
        const pct = cb.hp != null ? Math.max(0, Math.min(100, (cb.hp / (cb.maxHp || cb.hp || 1)) * 100)) : null;
        const face = cb.kind === "hero" ? crest(cb.name, (Store.get(cb.charId) || {}).identity?.kin, "") : emblem("creature", creatureType(cb.name, cb.kind));
        const it = el(`<button type="button" role="listitem" class="is-item${cb.id === currentId ? " cur" : ""}${cb.done || cb.acted ? " done" : ""}${dead ? " slain" : ""}${cb.id === focusId && !listView ? " sel" : ""}" data-id="${esc(cb.id)}" aria-label="${esc(cb.name)}, initiative ${cb.init == null ? "none" : cb.init}${cb.id === currentId ? ", acting now" : ""}"><span class="is-card">${cb.init == null ? "–" : cb.init}</span><span class="is-face t-${cb.kind === "hero" ? "hero" : creatureType(cb.name, cb.kind)}" aria-hidden="true">${face}</span><span class="is-name">${esc(cb.name)}</span>${pct != null && !Table.hideFoeHp(cb) ? `<span class="is-hp${pct <= 25 ? " low" : ""}"><i style="width:${pct}%"></i></span>` : ""}</button>`);
        it.onclick = () => { window._cbFocus = cb.id; if (listView) { try { localStorage.setItem("dragonbane.combatView", "focus"); } catch (_) {} } this.rerender(); };
        strip.appendChild(it);
      });
      main.appendChild(strip);
      ord.forEach((cb) => {
        const isCur = cb.id === currentId;
        const isDyingHero = cb.kind === "hero" && cb.hp != null && cb.hp <= 0 && !cb.defeated;
        const isDefeated = cb.defeated || (cb.hp != null && cb.hp <= 0 && !isDyingHero);
        const heroC = cb.kind === "hero" && cb.charId ? Store.get(cb.charId) : null;
        const condChips = heroC ? (DB.conditions || []).filter((k) => heroC.state && heroC.state.conditions && heroC.state.conditions[k.key]).map((k) => `<span class="tag cb-cond" title="${esc(k.name)}: bane on ${esc(k.attribute)} rolls">${emblem("cond", k.key, "emb cb-cond-emb")}${esc(k.name)}</span>`).join("") : "";
        const isFocus = cb.id === focusId;
        const card = el(`<div data-cb="${esc(cb.id)}" class="panel cb-card ${isFocus ? "is-focus" : ""} ${isCur ? "current" : ""} ${cb.done || cb.acted ? "done" : ""} ${isDefeated ? "defeated" : ""}" style="margin:0;padding:0;overflow:hidden"></div>`);
        
        const head = el(`<div class="combat-row" style="display:flex;flex-direction:column;padding:10px 12px;cursor:pointer;gap:8px;${isDefeated ? "text-decoration:line-through;background:var(--tint-shade)" : ""}">
          <div style="display:flex;align-items:center;gap:10px;width:100%">
            <span class="init-card play-card ${cb.done || cb.acted ? "spent" : ""}" style="margin:0;flex-shrink:0" aria-label="Initiative ${cb.init == null ? "none" : cb.init}"><span class="pc-pip" aria-hidden="true" data-n="${cb.init == null ? "" : cb.init}"></span>${cb.init != null && !(cb.done || cb.acted) ? cardPips(cb.init) : ""}${cb.init == null ? "–" : cb.init}${cb.init != null ? `<span class="pc-pip pc-pip2" aria-hidden="true" data-n="${cb.init}"></span>` : ""}</span>
            <span class="cb-type t-${cb.kind === "hero" ? "hero" : creatureType(cb.name, cb.kind)}" aria-hidden="true">${cb.kind === "hero" ? crest(cb.name, (Store.get(cb.charId) || {}).identity?.kin, "") : emblem("creature", creatureType(cb.name, cb.kind))}</span>
            <span class="cb-name" style="font-weight:bold;font-size:var(--fs-xl);color:var(--ink);word-break:break-word">${esc(cb.name)}</span>
            <div class="row-top-actions" style="display:flex;align-items:center;gap:4px;margin-left:auto"></div>
          </div>
          <div class="cb-tags" style="display:flex;align-items:center;gap:6px;width:100%;flex-wrap:wrap">
            <span class="tag">${cb.kind === "hero" ? "Hero" : cb.kind === "monster" ? "Monster" : "NPC"}</span>
            ${isCur && !isDefeated ? '<span class="tag" style="background:var(--accent);color:var(--on-accent);border-color:var(--accent)">now</span>' : ""}
            ${isDefeated ? '<span class="tag" style="background:var(--bad-fill);color:var(--on-fill)">💀 DEFEATED</span>' : ""}
            ${isDyingHero ? '<span class="tag" style="background:var(--bad-fill);color:var(--on-fill)">🩸 DYING (0 HP)</span>' : ""}
            ${condChips}
            <div class="quick-attacks" style="display:flex;gap:6px;align-items:center;margin-left:auto;flex-wrap:wrap;justify-content:flex-end"></div>
            <span class="cb-hp${Table.hideFoeHp(cb) ? " cb-band" : ""}" style="font-weight:bold;font-size:var(--fs-lg);color:${isDefeated || isDyingHero ? "var(--bad)" : "inherit"};padding-left:4px">${cb.hp != null ? (Table.hideFoeHp(cb) ? esc(Table.band(cb)) : `HP ${cb.hp}/${cb.maxHp || cb.hp}`) : ""}</span>
          </div>
          ${cb.hp != null && !Table.hideFoeHp(cb) ? (() => { const pct = Math.max(0, Math.min(100, (cb.hp / (cb.maxHp || cb.hp || 1)) * 100)); return `<div class="hpbar ${pct > 50 ? "hi" : pct > 25 ? "mid" : ""}${isDyingHero ? " dying" : ""}" aria-hidden="true"><i style="--pct:${pct}%"></i></div>`; })() : ""}
        </div>`);

        const quickWrap = head.querySelector(".quick-attacks");
        if (!isDefeated) {
          if (cb.kind === "monster" && cb.attacks && cb.attacks.length) {
            const d6Quick = el(`<button class="skill-chip quick-chip atk-quick" title="Roll monster attack${(cb.ferocity || 1) > 1 ? ` (Ferocity ${cb.ferocity})` : ""}">🎲 Atk${(cb.ferocity || 1) > 1 ? ` ×${cb.ferocity}` : ""}</button>`);
            d6Quick.onclick = (e) => { e.stopPropagation(); Roller.monsterTableRoll(cb); };
            quickWrap.appendChild(d6Quick);
          } else if (isDyingHero) {
            const drBtn = el(`<button class="skill-chip quick-chip" style="border-color:var(--bad);color:var(--bad)" title="Make Death Roll">💀 Roll</button>`);
            drBtn.onclick = (e) => { e.stopPropagation(); Sheet.deathRollModal(cb.charId); };
            quickWrap.appendChild(drBtn);
          } else if (cb.kind === "hero" && cb.charId) {
            const h = Store.get(cb.charId);
            if (h) {
              const baseMv = h.derived?.movement || 10;
              const maxMv = (h.state?.isMounted ? 20 : baseMv) * (h.state?.isDashing ? 2 : 1) * (h.abilities?.some(x=>x.name==="Longstrider")?2:1);
              const remMv = Math.max(0, maxMv - (h.state?.moveSpent || 0));
              const mvBtn = el(`<button class="skill-chip quick-chip" style="border-color:var(--accent);color:var(--accent-ink)" title="Movement: ${remMv}m / ${maxMv}m (click to manage)">🏃 ${remMv}m</button>`);
              mvBtn.onclick = (e) => { e.stopPropagation(); Sheet.movementModal(cb.charId); };
              quickWrap.appendChild(mvBtn);
            }
            const hWeapons = resolveEquippedWeapons(h && h.inventory && h.inventory.items);
            if (hWeapons[0]) {
              const w0 = hWeapons[0];
              const hQuick = el(`<button class="skill-chip quick-chip" title="Attack with ${esc(w0.name)}">⚔️ ${esc(w0.name)}</button>`);
              hQuick.onclick = (e) => { e.stopPropagation(); Roller.heroWeaponAttack(cb.charId, w0, cb.id); };
              quickWrap.appendChild(hQuick);
            }
          } else if (cb.kind === "npc" && cb.weapons && cb.weapons[0]) {
            const nw0 = cb.weapons[0];
            const nQuick = el(`<button class="skill-chip quick-chip" title="Attack with ${esc(nw0.name)}">⚔️ ${esc(nw0.name)}</button>`);
            nQuick.onclick = (e) => { e.stopPropagation(); Roller.npcAttack(cb.name, nw0, cb.id); };
            quickWrap.appendChild(nQuick);
          }

          const actedBadge = el(`<button class="skill-chip quick-chip turn-chip ${cb.acted ? "picked" : ""}" role="checkbox" aria-checked="${cb.acted ? "true" : "false"}" title="Toggle whether character has acted this round"><span class="turn-box" aria-hidden="true"></span><span class="turn-txt">${cb.acted ? "Done" : "Turn"}</span></button>`);
          actedBadge.onclick = (e) => {
            e.stopPropagation();
            this.guardGm(() => this.mutate(st => {
              const ref = st.combatants.find(c => c.id === cb.id);
              if (ref) ref.acted = !ref.acted;
            }));
          };
          quickWrap.appendChild(actedBadge);
        }

        const body = el(`<div class="cb-body" style="padding:12px;border-top:1px dashed var(--border);display:${isCur || (isFocus && !listView) ? "block" : "none"};background:var(--bg)"></div>`);
        if (cb.kind !== "hero") body.appendChild(el(`<span class="cb-art" aria-hidden="true">${emblem("creature", creatureType(cb.name, cb.kind), "emb cb-art-emb")}</span>`));
        
        head.onclick = (e) => {
          if (e.target.tagName === "BUTTON") return;
          body.style.display = body.style.display === "none" ? "block" : "none";
          card.classList.toggle("expanded", body.style.display !== "none");
        };

        // Header actions live in .cb-menu: inline on wide screens, behind ⋯ on phones.
        const topActions = head.querySelector(".row-top-actions");
        const moreT = el(`<button class="step cb-more-btn" type="button" aria-label="More actions" aria-expanded="false">⋯</button>`);
        const menu = el(`<span class="cb-menu"></span>`);
        moreT.onclick = (e) => { e.stopPropagation(); const on = topActions.classList.toggle("open"); moreT.setAttribute("aria-expanded", on ? "true" : "false"); };
        topActions.append(moreT, menu);
        if (cb.init != null && !isDefeated) {
          const swap = el(`<button class="step" title="wait / swap initiative" aria-label="Wait or swap initiative">⇅</button>`);
          swap.onclick = (e) => { e.stopPropagation(); this.swapInit(cb.id); };
          menu.appendChild(swap);
        }
        if (cb.kind === "hero" && cb.charId) {
          const open = el(`<button class="step" title="open sheet" aria-label="Open character sheet">↗</button>`);
          open.onclick = (e) => { e.stopPropagation(); Sheet.open(cb.charId); };
          menu.appendChild(open);
        }
        const rm = el(`<button class="step rm" aria-label="Remove combatant">✕</button>`);
        rm.onclick = (e) => { e.stopPropagation(); let gone, at = -1; this.mutate((st) => { at = st.combatants.findIndex((c) => c.id === cb.id); if (at >= 0) gone = st.combatants.splice(at, 1)[0]; }); if (gone) showUndoToast(`Removed ${gone.name}`, () => this.mutate((st) => { st.combatants.splice(Math.min(at, st.combatants.length), 0, gone); })); };
        menu.appendChild(rm);
        if (menu.children.length < 2) topActions.classList.add("solo-act");

        // Vitals
        if (cb.hp != null && Table.hideFoeHp(cb)) {
          body.appendChild(el(`<div class="u-row u-mb2"><span class="stat-line u-m0"><b>Condition:</b></span><span class="tag cb-band">${esc(Table.band(cb))}</span>${cb.armor ? `<span class="tag">Armor ${cb.armor}</span>` : ""}</div>`));
        } else if (cb.hp != null) {
          const vitRow = el(`<div style="display:flex;align-items:center;gap:10px;margin-bottom:12px;flex-wrap:wrap"></div>`);
          const hpMin = el(`<button class="step" style="width:34px;height:34px;font-size:var(--fs-2xl)" type="button">−</button>`);
          const hpPl = el(`<button class="step" style="width:34px;height:34px;font-size:var(--fs-2xl)" type="button">+</button>`);
          const hpSpan = el(`<span style="font-size:var(--fs-xl);font-weight:bold;min-width:48px;text-align:center">${cb.hp} / ${cb.maxHp || cb.hp}</span>`);
          const doHp = (d) => {
            const st = this.load();
            const ref = st.combatants.find(c => c.id === cb.id);
            if (ref && ref.hp != null) {
              const prev = ref.hp;
              ref.hp = d < 0 ? Math.max(0, ref.hp - 1) : Math.min(ref.maxHp || 999, ref.hp + 1);
              ref.defeated = ref.hp === 0 && ref.kind !== "hero";
              cb.hp = ref.hp; cb.defeated = ref.defeated;
              this.save(st);
              // A hero already at 0 HP who takes damage fails a death roll (same as the sheet's − button).
              if (ref.kind === "hero" && ref.charId) Store.update(ref.charId, ch => { if (d < 0) { if (prev <= 0) damageHero(ch, 1); else ch.state.hp = ref.hp; } else { ch.state.hp = ref.hp; if (ref.hp > 0) { ch.state.deathRolls = { successes: 0, failures: 0 }; ch.state.rallied = false; } } });
              hpSpan.textContent = `${cb.hp} / ${cb.maxHp || cb.hp}`;
              const hs = head.querySelector(".cb-hp"); if (hs) hs.textContent = `HP ${cb.hp}/${cb.maxHp || cb.hp}`;
              const bar = head.querySelector(".hpbar"); if (bar) { const pct = Math.max(0, Math.min(100, (cb.hp / (cb.maxHp || 1)) * 100)); bar.className = `hpbar ${pct > 50 ? "hi" : pct > 25 ? "mid" : ""}`; bar.firstChild.style.setProperty("--pct", pct + "%"); }
              if ((prev === 0 && cb.hp > 0) || (prev > 0 && cb.hp === 0)) this.rerender();
            }
          };
          hpMin.onclick = (e) => { e.preventDefault(); doHp(-1); };
          hpPl.onclick = (e) => { e.preventDefault(); doHp(1); };
          vitRow.append(el(`<span class="stat-line u-m0"><b>HP:</b></span>`), hpMin, hpSpan, hpPl);
          if (cb.armor != null && cb.armor > 0) vitRow.append(el(`<span class="tag" style="margin-left:6px">Armor ${cb.armor}</span>`));
          body.appendChild(vitRow);
        }

        // Attacks
        if (cb.kind === "monster" && cb.attacks && cb.attacks.length) {
          const atkDiv = el(`<div class="u-col15"></div>`);
          atkDiv.appendChild(el(`<p class="stat-line u-mb15only"><b>Monster Attacks (Auto-hit):</b>${(cb.ferocity || 1) > 1 ? ` <span class="tag">Ferocity ${cb.ferocity} — ${cb.ferocity} attacks/turn</span>` : ""}</p>`));

          const d6BannerBtn = el(`<button class="btn block d6-roll">🎲 Roll D6 Monster Attack Table${(cb.ferocity || 1) > 1 ? ` (×${cb.ferocity})` : ""}</button>`);
          d6BannerBtn.onclick = () => Roller.monsterTableRoll(cb);
          atkDiv.appendChild(d6BannerBtn);

          const grid = el(`<div class="d6-list atk-list"></div>`);
          cb.attacks.forEach((atk, i) => {
            const rangeStr = (cb.attacks.length === 6) ? `${i+1}` : (cb.attacks.length === 3 ? `${i*2+1}-${i*2+2}` : `${i+1}`);
            const b = el(`<button type="button" class="d6-row atk-row" aria-label="Attack ${rangeStr}: ${esc(atk.name)}"><span class="d6-face">${rangeStr}</span><span class="atk-name">${esc(atk.name)}</span>${atk.damage ? `<small class="atk-dmg">(${atk.damage})</small>` : ""}</button>`);
            b.onclick = () => Roller.monsterAttack(cb.name, atk, null, cb.id);
            grid.appendChild(b);
          });
          atkDiv.appendChild(grid); body.appendChild(atkDiv);
        } else if (cb.kind === "hero" && cb.charId) {
          const h = Store.get(cb.charId);
          if (h) {
            const hDiv = el(`<div class="u-col2"></div>`);
            if (isDyingHero) {
              const drBox = el(`<div style="padding:10px;border:1px dashed var(--bad);border-radius:var(--r-sm);background:var(--tint-bad);margin-bottom:8px">
                <b class="u-bad">🩸 Unconscious & Dying</b><br>
                <span class="stat-line" style="font-size:var(--fs-sm)">Your hero is down at 0 HP. Roll a death roll each round. 3 successes = stabilize (+D6 HP); 3 failures = death.</span>
              </div>`);
              const bigRoll = el(`<button class="btn danger-ghost block u-mt15">💀 Death roll</button>`);
              bigRoll.onclick = () => Sheet.deathRollModal(cb.charId);
              drBox.appendChild(bigRoll);
              hDiv.appendChild(drBox);
            }
            // The four big turn actions; the full lists live under "More".
            const hWeapons = resolveEquippedWeapons(h.inventory && h.inventory.items);
            if (!isDyingHero) body.appendChild(this.turnActions(cb, h));
            if (hWeapons.length) {
              hDiv.appendChild(el(`<p class="stat-line u-m0"><b>Equipped Weapons:</b></p>`));
              const grid = el(`<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:6px"></div>`);
              hWeapons.forEach(w => {
                const b = el(`<button class="btn secondary block combat-action" style="font-size:var(--fs-lg)">${esc(w.name)} <br><small>${esc(w.skill)} (${w.damage})</small></button>`);
                b.onclick = () => Roller.heroWeaponAttack(cb.charId, w, cb.id);
                grid.appendChild(b);
              });
              hDiv.appendChild(grid);
            }
            const allSpells = [...((h.spells && h.spells.tricks) || []), ...((h.spells && h.spells.known) || [])];
            if (allSpells.length) {
              hDiv.appendChild(el(`<p class="stat-line u-mt1only"><b>Known Spells & Tricks:</b></p>`));
              const sGrid = el(`<div class="spell-chips"></div>`);
              allSpells.forEach(sp => {
                const isT = (h.spells.tricks || []).includes(sp);
                const b = el(`<button class="btn ghost block combat-action u-bd-accent">★ ${esc(sp.name)} <br><small class="u-muted">${isT ? "Trick (1 WP)" : `Rank ${sp.rank||1} Spell`}</small></button>`);
                b.onclick = () => Roller.cast(cb.charId, sp, isT);
                sGrid.appendChild(b);
              });
              hDiv.appendChild(sGrid);
            }
            // Initiative abilities (Phase 11 / §7C F7–F9) — activated, opt-in, WP-charged.
            const hasVet = (h.abilities || []).some((a) => a.name === "Veteran");
            const hasLF = (h.abilities || []).some((a) => a.name === "Lightning Fast");
            if ((hasVet || hasLF) && cb.init != null && !cb.isArmyOfOneSecondary) {
              const initRow = el(`<div style="display:flex;gap:6px;margin-top:6px;flex-wrap:wrap"></div>`);
              initRow.appendChild(el(`<p class="stat-line" style="margin:0;width:100%"><b>Initiative:</b>${cb.initUsed ? ' <span class="tag">used this round</span>' : ""}</p>`));
              if (hasVet) {
                const vb = el(`<button class="btn ghost u-f1">♻ Veteran${cb.prevInit != null ? ` (keep ${cb.prevInit})` : ""} · 1 WP</button>`);
                if (cb.initUsed || cb.prevInit == null) { vb.disabled = true; vb.style.opacity = "0.5"; }
                vb.onclick = () => this.useVeteran(cb.id);
                initRow.appendChild(vb);
              }
              if (hasLF) {
                const lb = el(`<button class="btn ghost u-f1">⚡ Lightning Fast · 2 WP</button>`);
                if (cb.initUsed) { lb.disabled = true; lb.style.opacity = "0.5"; }
                lb.onclick = () => this.useLightningFast(cb.id);
                initRow.appendChild(lb);
              }
              hDiv.appendChild(initRow);
            }
            // Reactions (Phase 16) — parry / dodge consume the upcoming action.
            const reactRow = el(`<div class="u-row15-mt"></div>`);
            reactRow.appendChild(el(`<p class="stat-line" style="margin:0;width:100%"><b>Reactions:</b></p>`));
            const parryB = el(`<button class="btn ghost u-f1">🛡 Parry</button>`);
            parryB.onclick = () => this.reaction(cb.id, "parry");
            const dodgeB = el(`<button class="btn ghost u-f1">🤸 Dodge</button>`);
            dodgeB.onclick = () => this.reaction(cb.id, "dodge");
            reactRow.append(parryB, dodgeB);
            hDiv.appendChild(reactRow);
            const drBox = hDiv.querySelector(":scope > div[style*='dashed var(--bad)']");
            if (drBox) body.appendChild(drBox);
            const more = el(`<details class="cb-more-acts"><summary>More — weapons, spells, reactions</summary></details>`);
            more.appendChild(hDiv); body.appendChild(more);
          }
        } else if (cb.kind === "npc") {
          const npcDiv = el(`<div class="u-col15"></div>`);
          if (cb.desc) npcDiv.appendChild(el(`<p class="stat-line" style="margin:0 0 6px 0;font-size:var(--fs-lg)">${esc(cb.desc)}</p>`));
          if (cb.weapons && cb.weapons.length) {
            const grid = el(`<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:6px"></div>`);
            cb.weapons.forEach(w => {
              const b = el(`<button class="btn secondary block combat-action" style="font-size:var(--fs-lg)">${esc(w.name)} <br><small>Skill ${w.skill}${w.damage ? ` (${w.damage}${w.bonus ? "+"+w.bonus : ""})` : ""}</small></button>`);
              b.onclick = () => Roller.npcAttack(cb.name, w, cb.id);
              grid.appendChild(b);
            });
            npcDiv.appendChild(grid);
          } else {
            npcDiv.appendChild(el(`<p class="stat-line u-m0">💡 Ordinary NPCs roll standard combat skills against PCs. True Monsters auto-hit.</p>`));
          }
          if (cb.spells && cb.spells.length) {
            npcDiv.appendChild(el(`<p class="stat-line u-mt1only"><b>Known Spells:</b></p>`));
            const sGrid = el(`<div class="spell-chips"></div>`);
            cb.spells.forEach(sp => {
              const b = el(`<button class="btn ghost block combat-action u-bd-accent">🪄 ${esc(sp.name)} <br><small class="u-muted">Rank ${sp.rank||1} Spell</small></button>`);
              b.onclick = () => Roller.npcCast(cb.name, sp, cb.id);
              sGrid.appendChild(b);
            });
            npcDiv.appendChild(sGrid);
          }
          if (Settings.soloMode() && typeof DRAGONBANE_SOLO !== "undefined" && DRAGONBANE_SOLO.npcAttackTable) {
            const natBtn = el(`<button class="btn ghost block" style="margin-top:4px;border:1px dashed var(--accent)">🎲 Roll NPC Attack Table (AI Action)</button>`);
            natBtn.onclick = () => Roller.rollNpcAttackTable(cb.name, cb.id);
            npcDiv.appendChild(natBtn);
          }
          body.appendChild(npcDiv);
        }

        if (isCur && !isDefeated) {
          const et = el(`<button type="button" class="btn secondary block end-turn">✓ End turn</button>`);
          et.onclick = () => this.endTurn(cb.id);
          body.appendChild(et);
        }
        if (body.style.display !== "none") card.classList.add("expanded");
        card.append(head, body);
        list.appendChild(card);
      });
      main.appendChild(list);
      return root;
    }
  };

  /* =================================================================
   * Solo Assistant (Phase 5B) — Oracle, Inspiration, NPCs
   * ================================================================= */
