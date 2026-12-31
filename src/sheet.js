/* sheet.js — Dragonbane Player (ES module split of the former app.js IIFE).
   See CLAUDE.md §5 for the module map. */
import { icon } from './icons.js';
import { Table } from './table.js';
import { DOLL, SHIELD_BG, abilityGlyph, coinStack, crest, emblem, footTrack, illo, itemGlyph, laurel, mantling, mottoScroll, rankStars, setRing, slotSquares, vitalRings } from './graphics.js';
import { $, CORE_SCHOOLS, DB, Dice, MAGICX, el, esc, gloss, glossHtml, helpBox, uid } from './core.js';
import { confirmModal, modal, promptModal, showToast, showUndoToast, focusScreen } from './ui.js';
import { Adventure } from './adventure.js';
import { Calc, classifyItem, heroicReqMet, normName, resolveArmorItem, resolveEquippedWeapons, resolveHelmetItem } from './rules.js';
import { applyFearResult, applyInvoluntaryConditionTo, damageHero, effHpMax, effWpMax, encLimit, encUsed, isConcentration, isSummonSpell, isTrackableSpell, lightDieFor, normalizeInventory } from './derived.js';
import { Magic, Settings } from './settings.js';
import { Store } from './store.js';
import { Sync } from './sync.js';
import { SpellAutomation } from './spell-automation.js';
import { Roller } from './roller.js';
import { Combat } from './combat.js';
import { Router } from './router.js';
import { Action } from './action.js';
import { Coach } from './onboard.js';

export const Sheet = {
    id: null,
    open(id) {
      const c = Store.get(id);
      if (!c) { Router.go("home"); return; }
      normalizeInventory(c); Store.update(id, normalizeInventory);
      this.id = id; window.activeCharacterId = id; this._fresh = true;
      try { localStorage.setItem("dragonbane.lastHero", id); localStorage.setItem("dragonbane.lastPlace", "sheet:" + id); } catch (_) {}
      document.querySelectorAll(".toast.toast-error, .toast.toast-warn").forEach((t) => t.remove());
      this._mounting = true; try { this.render(); } finally { this._mounting = false; }
      if (!document.querySelector(".modal-back")) focusScreen();
    },
    // Point the sheet's actions (rest, advancement, mission marks) at a hero
    // without showing the sheet — the Adventure feed uses this so play stays on the feed.
    use(id) { this.id = id; },
    // Abilities the app already spends WP for at the right moment (fight cards, pushing).
    AUTO_ABILITIES: ["Veteran", "Lightning Fast", "Sole Survivor"],
    usable(a) { return a && typeof a.wp === "number" && a.wp > 0 && !this.AUTO_ABILITIES.includes(a.name); },
    // Use a heroic / kin ability with a WP cost: spend the WP and write it into the story.
    // The effect itself is the player's to apply (the rules text is shown with the button).
    useAbility(id, name) {
      const c = Store.get(id); if (!c) return false;
      const a = (c.abilities || []).find((x) => x.name === name); if (!this.usable(a)) return false;
      if ((c.state.wp || 0) < a.wp) { showToast(`Not enough WP for ${a.name} (needs ${a.wp}, you have ${c.state.wp || 0}).`, "warn"); return false; }
      Store.update(id, (ch) => { ch.state.wp = Math.max(0, (ch.state.wp || 0) - a.wp); });
      Adventure._quiet[id] = Date.now() + 2500;   // the ability line says it; no separate "WP down" line
      try { window.dispatchEvent(new CustomEvent("adv:line", { detail: { kind: "adv", hero: id, text: `${c.identity.name} uses ${a.name}.`, mech: `${a.name} · −${a.wp} WP` } })); } catch (_) {}
      showToast(`${a.name}: −${a.wp} WP. Apply its effect now.`, "success");
      if (this.id === id) this.render();
      return true;
    },
    mutate(fn) {
      const c = Store.get(this.id);
      const inPartyCamp = typeof Sync !== "undefined" && Sync.enabled && Sync.campaign;
      const canEdit = !inPartyCamp || !c?.owner || c.owner === Sync.uid || Sync.campaign.role === "gm";
      if (!canEdit) return;
      Store.update(this.id, fn);
      this.render();
    },
    uploadPortrait() {
      const inp = document.createElement("input");
      inp.type = "file"; inp.accept = "image/*";
      inp.onchange = (e) => {
        const file = e.target.files?.[0]; if (!file) return;
        const reader = new FileReader();
        reader.onload = (evt) => {
          const img = new Image();
          img.onload = () => {
            const canvas = document.createElement("canvas");
            const maxDim = 400;
            let w = img.width, h = img.height;
            if (w > h) { if (w > maxDim) { h = Math.round(h * maxDim / w); w = maxDim; } }
            else { if (h > maxDim) { w = Math.round(w * maxDim / h); h = maxDim; } }
            canvas.width = w; canvas.height = h;
            const ctx = canvas.getContext("2d");
            ctx.drawImage(img, 0, 0, w, h);
            const dataUrl = canvas.toDataURL("image/webp", 0.82);
            if (typeof Sync !== "undefined" && Sync.enabled && Sync.storage && Sync.campaign) {
              canvas.toBlob((blob) => {
                const ref = Sync.storage.ref(`portraits/${Sync.campaign.id}/${this.id}.webp`);
                ref.put(blob).then(() => ref.getDownloadURL()).then((url) => {
                  this.mutate((ch) => { ch.identity.portraitUrl = url; });
                }).catch(() => {
                  this.mutate((ch) => { ch.identity.portraitUrl = dataUrl; });
                });
              }, "image/webp", 0.82);
            } else {
              this.mutate((ch) => { ch.identity.portraitUrl = dataUrl; });
            }
          };
          img.src = evt.target.result;
        };
        reader.readAsDataURL(file);
      };
      inp.click();
    },
    toast(msg, type) { return showToast(msg, type); },
    /** "" when the hero may rest; otherwise why not (dying or dead). */
    restBlocked(c) {
      if (!c || !c.state) return "";
      const name = (c.identity && c.identity.name) || "This hero";
      if (Sheet.isDead(c)) return `${name} has died — make a new hero to carry on.`;
      if (c.state.hp <= 0) return `${name} is dying at 0 HP and can't rest — make death rolls, or an ally's Healing roll can save them.`;
      return "";
    },
    isDead(c) { return !!(c && c.state && ((c.state.deathRolls || {}).failures || 0) >= 3); },
    rest(kind) {
      const gm = Settings.gmAutomation();
      const cg = Store.get(this.id);
      // At 0 HP there is no resting: a dying hero makes death rolls until three successes
      // (or an ally's Healing roll) bring them back; a dead hero is out of play.
      const blocked = Sheet.restBlocked(cg);
      if (blocked) { this.toast(blocked, "warn"); return; }
      const deprived = gm && (cg.state.awakeShifts || 0) >= 3; // sleep deprivation blocks WP/condition recovery
      // Sick, or hurt by the cold: no HP, WP or conditions heal except by magic (Rulebook p.54).
      const af = cg.state.afflictions || {};
      const ill = af.disease ? "sick" : af.coldHurt ? "suffering from the cold" : "";
      if (ill && kind !== "shift") { this.toast(`You are ${ill} — nothing heals except magic until it ends.`, "warn"); return; }
      if (ill) {
        this.mutate((ch) => { ch.state.roundRestUsed = false; ch.state.stretchRestUsed = false; if (gm) ch.state.awakeShifts = 0; });
        this.toast(`You sleep, but you are ${ill}: no HP, WP or conditions heal except by magic.`, "warn");
        this.restPosted(kind, "slept, but nothing healed");
        return;
      }
      if (kind === "round") {
        // Round rest is once per shift (core rule — not just GM automation).
        if (cg.state.roundRestUsed) { this.toast("Round rest already used this shift — take a stretch or shift rest."); return; }
        if (deprived) { this.toast("Too sleep-deprived to recover WP — sleep (shift rest)."); return; }
        const w = Dice.roll("D6");
        const w0 = cg.state.wp;
        this.mutate((ch) => { ch.state.wp = Math.min(effWpMax(ch), ch.state.wp + w); ch.state.roundRestUsed = true; });
        const gw = Store.get(this.id).state.wp - w0;   // what was actually recovered (never above max)
        const wtxt = gw < w ? `+${gw} WP (rolled ${w}${gw === 0 ? ", already at full" : ", now at full"})` : `+${w} WP`;
        this.toast(`Round rest: ${wtxt} (used this shift).`);
        this.restPosted(kind, wtxt);
      } else if (kind === "shift") {
        this.mutate((ch) => { ch.state.hp = effHpMax(ch); ch.state.wp = effWpMax(ch); ch.state.conditions = {}; ch.state.deathRolls = { successes: 0, failures: 0 }; ch.state.roundRestUsed = false; ch.state.stretchRestUsed = false; if (gm) { ch.state.awakeShifts = 0; } });
        this.toast("Shift rest: full HP & WP, all conditions cleared." + (gm ? " Sleep resets deprivation." : ""));
        this.restPosted(kind, "full HP & WP, all conditions cleared");
        const cur = Store.get(this.id);
        if ((cur?.spells?.known || []).length > 0) {
          const m = modal("🧙‍♂️ Shift Rest: Prepare Grimoire Spells");
          m.body.appendChild(el(`<p class="stat-line">You completed a full Shift Rest. Review your Grimoire and check the spells you wish to keep <b>Prepared</b> (unprepared spells take double time to cast):</p>`));
          const listDiv = el(`<div style="display:flex;flex-direction:column;gap:6px;margin-top:8px"></div>`);
          cur.spells.known.forEach((sp, i) => {
            const isPrep = sp.prepared !== false;
            const row = el(`<label style="display:flex;align-items:center;gap:8px;padding:8px;background:var(--bg-raised);border-radius:var(--r-sm);border:1px solid var(--line);cursor:pointer">
              <input type="checkbox" ${isPrep ? "checked" : ""}>
              <div><b>${esc(sp.name)}</b> <span class="tag">Rank ${sp.rank || 1}</span><br><small class="stat-line">${esc(sp.text||sp.desc||"")}</small></div>
            </label>`);
            row.querySelector("input").onchange = (e) => {
              Store.update(this.id, ch => { ch.spells.known[i].prepared = e.target.checked; });
              this.render(); // no-op when the rest was taken from the feed
            };
            listDiv.appendChild(row);
          });
          m.body.appendChild(listDiv);
        }
      } else { // stretch (once per shift; HEALING assist + Inner Peace + Fast Healer)
        if (cg.state.stretchRestUsed) { this.toast("Stretch rest already used this shift — take a shift rest."); return; }
        const hasInnerPeace = (cg.abilities || []).some((a) => a.name === "Inner Peace");
        const hasFastHealer = (cg.abilities || []).some((a) => a.name === "Fast Healer");
        const m = modal("Stretch rest");
        const info = el(`<p class="stat-line">Heals D6 HP and D6 WP, and lets you recover one condition.${hasFastHealer ? " <b>Fast Healer:</b> +D6 HP." : ""}${hasInnerPeace ? " <b>Inner Peace:</b> +D6 HP, +D6 WP, and +1 condition." : ""}${deprived ? " <b style='color:var(--bad)'>Sleep-deprived — no WP or condition recovery.</b>" : ""}</p>`);
        const assistLbl = el(`<label style="display:flex;align-items:center;gap:6px;margin:6px 0;cursor:pointer"><input type="checkbox" data-bot="stretch-assist"> Tended by an ally (successful HEALING roll) → heal 2D6 HP instead of D6</label>`);
        const restBtn = el(`<button class="btn block u-mt2" data-bot="stretch-go">Rest</button>`);
        const out = el(`<div class="roll-result u-mt25" role="status" aria-live="polite"></div>`);
        restBtn.onclick = () => {
          restBtn.disabled = true; restBtn.style.opacity = "0.4";
          const assisted = assistLbl.querySelector("input").checked;
          let hp = Dice.roll(assisted ? "2D6" : "D6");
          let wp = deprived ? 0 : Dice.roll("D6");
          let condHeals = deprived ? 0 : 1;
          const notes = [`+${hp} HP`];
          if (hasFastHealer) { const fh = Dice.roll("D6"); hp += fh; notes[0] = `+${hp} HP`; }
          if (hasInnerPeace && !deprived) { const ip = Dice.roll("D6"); hp += ip; const ipw = Dice.roll("D6"); wp += ipw; notes[0] = `+${hp} HP`; condHeals += 1; }
          const before = Store.get(this.id).state;
          const hp0 = before.hp, wp0 = before.wp;
          this.mutate((ch) => { ch.state.hp = Math.min(effHpMax(ch), ch.state.hp + hp); ch.state.wp = Math.min(effWpMax(ch), ch.state.wp + wp); ch.state.stretchRestUsed = true; });
          // Say what was actually healed: the roll can't go above max HP / WP.
          const after = Store.get(this.id).state;
          const gain = (got, rolled, what) => got < rolled ? `+${got} ${what} (rolled ${rolled}${got === 0 ? ", already at full" : ", now at full"})` : `+${got} ${what}`;
          notes[0] = gain(after.hp - hp0, hp, "HP");
          if (!deprived) notes.push(gain(after.wp - wp0, wp, "WP"));
          out.innerHTML = `<p class="outcome ok">Stretch rest: ${notes.join(", ")}.${deprived ? " Sleep-deprived → no WP/condition recovery." : ""}</p>`;
          this.restPosted(kind, notes.join(", "));
          // Condition recovery (up to condHeals) — a stable header + chip area.
          let remaining = condHeals;
          const condHdr = el(`<p class="stat-line" style="margin:6px 0 2px"></p>`);
          const cw = el(`<div class="chip-wrap"></div>`);
          out.append(condHdr, cw);
          const renderConds = () => {
            cw.innerHTML = "";
            const cur = Store.get(this.id);
            const held = (DB.conditions || []).filter((cn) => cur.state.conditions[cn.key]);
            if (!remaining || !held.length) { condHdr.style.display = "none"; return; }
            condHdr.style.display = ""; condHdr.textContent = `Recover ${remaining} condition${remaining > 1 ? "s" : ""}:`;
            held.forEach((cn) => {
              const chip = el(`<button class="skill-chip cond-on" data-bot="recover-cond" data-bot-cond="${cn.key}">${esc(cn.name)}</button>`);
              chip.onclick = () => { Store.update(this.id, (ch) => { ch.state.conditions[cn.key] = false; }); remaining--; renderConds(); };
              cw.appendChild(chip);
            });
          };
          renderConds();
        };
        m.body.append(info, assistLbl, restBtn, out);
      }
    },
    // Tell the Adventure feed a rest was taken (it writes the line and, for a
    // shift rest, moves the clock on).
    restPosted(kind, text) { try { window.dispatchEvent(new CustomEvent("adv:rest", { detail: { charId: this.id, kind, text } })); } catch (_) {} },
    // ---- Advanced / GM Automation (Phase 18; gated by Settings.gmAutomation) ----
    advanceClock(unit) {
      if (unit === "round") { this.mutate((ch) => { ch.state.time.round++; }); this.toast("Round +1."); return; }
      if (unit === "stretch") { this.mutate((ch) => { ch.state.time.stretch++; }); this.lightStretch(); return; }
      // shift
      let drained = 0, dep = false;
      this.mutate((ch) => {
        ch.state.time.shift++;
        ch.state.roundRestUsed = false;
        ch.state.stretchRestUsed = false;
        ch.state.awakeShifts = (ch.state.awakeShifts || 0) + 1;
        if (ch.state.awakeShifts >= 3) { dep = true; drained = Dice.roll("D6"); ch.state.wp = Math.max(0, ch.state.wp - drained); }
      });
      const wp0 = dep && (Store.get(this.id).state.wp || 0) <= 0;
      this.toast(wp0 ? `Shift +1 — 0 WP while sleep-deprived: you collapse and sleep at least a shift, and can't be woken.` : dep ? `Shift +1 — sleep-deprived (${Store.get(this.id).state.awakeShifts} shifts): −${drained} WP.` : "Shift +1 (stayed awake — sleep with a shift rest).");
    },
    lightStretch() {
      const c = Store.get(this.id);
      const lit = (c.inventory.items || []).map((it, i) => ({ it, i })).filter((x) => x.it.lit && lightDieFor(x.it.name));
      if (!lit.length) { this.toast("Stretch +1. No lit light sources to roll."); return; }
      const m = modal("Light burn-out — roll each lit source");
      m.body.appendChild(el(`<p class="stat-line">Each stretch, roll a lit source's die; on a <b>1</b> it goes out.</p>`));
      lit.forEach(({ it, i }) => {
        const die = lightDieFor(it.name);
        const row = el(`<div class="inv-row"><span class="inv-name">${esc(it.name)} <span class="tag">D${die}</span></span></div>`);
        const out = el(`<span class="stat-line"></span>`);
        const b = el(`<button class="step" style="width:auto;padding:0 8px">Roll D${die}</button>`);
        b.onclick = () => { const r = Dice.d(die); if (r === 1) { this.mutate((ch) => { ch.inventory.items[i].lit = false; }); out.innerHTML = `<b class="u-bad">${r} — went out!</b>`; b.disabled = true; } else { out.innerHTML = `${r} — still burning`; } };
        row.append(b, out); m.body.appendChild(row);
      });
    },
    fearAttack() {
      const c = Store.get(this.id);
      const wil = c.attributes.WIL;
      const fearless = (c.abilities || []).some((a) => a.name === "Fearless");
      const m = modal("Fear attack — WIL roll");
      const out = el(`<div class="roll-result" role="status" aria-live="polite"></div>`);
      if (fearless) { m.body.append(el(`<p class="outcome ok">Fearless — you automatically resist fear (no roll).</p>`)); return; }
      const btn = el(`<button class="btn block">Roll d20 ≤ WIL ${wil}</button>`);
      btn.onclick = () => {
        btn.disabled = true; btn.style.opacity = "0.4";
        const r = Dice.d(20), ok = r <= wil;
        if (ok) { out.innerHTML = `<p class="outcome ok">${r} vs WIL ${wil} — you resist the fear.</p>`; return; }
        let f = null;
        this.mutate((ch) => { f = applyFearResult(ch); });
        out.innerHTML = `<p class="outcome bad">${r} vs WIL ${wil} — fear takes hold!</p><p class="notice u-bd-bad">Fear table (D8=${f.n}): ${esc(f.row.effect)}${f.label ? ` <b>(${esc(f.label)})</b>` : ""}</p>`;
      };
      m.body.append(el(`<p class="stat-line">A fear attack forces a WIL roll (not an action). A failure rolls the D8 fear table; the result decides what happens.</p>`), btn, out);
    },
    // Cold (Rulebook p.54): BUSHCRAFT, usually once a shift without shelter; a failure costs D6 HP
    // and D6 WP, and no HP/WP/conditions heal except by magic until you get warm.
    // Disease (p.54): an open opposed roll (p.33), your CON against its virulence, each day. Catching it makes
    // you Sickly and costs D6 HP; each failed daily roll costs D6 more; winning cures it.
    afflictionRoll(kind) {
      const c = Store.get(this.id);
      const out = el(`<div class="roll-result" role="status" aria-live="polite"></div>`);
      if (kind === "cold") {
        const m = modal("Cold — BUSHCRAFT roll");
        const lvl = (c.skills.Bushcraft || {}).level || 0;
        const btn = el(`<button class="btn block">Roll d20 ≤ Bushcraft ${lvl}</button>`);
        btn.onclick = () => {
          btn.disabled = true; btn.style.opacity = "0.4";
          const r = Dice.d(20), ok = r <= lvl;
          if (ok) { out.innerHTML = `<p class="outcome ok">${r} vs Bushcraft ${lvl} — you keep the cold out.</p>`; return; }
          const h = Dice.roll("D6"), w = Dice.roll("D6");
          let dead = false;
          this.mutate((ch) => { dead = (ch.state.hp || 0) <= 0; if (dead) ch.state.deathRolls = { successes: 0, failures: 3 }; else damageHero(ch, h); ch.state.wp = Math.max(0, (ch.state.wp || 0) - w); ch.state.afflictions.coldHurt = true; });
          out.innerHTML = dead ? `<p class="outcome bad">${r} — the cold takes a hero already at 0 HP: they die.</p>` : `<p class="outcome bad">${r} vs Bushcraft ${lvl} — failed: −${h} HP, −${w} WP. No healing except magic until you get warm.</p>`;
        };
        m.body.append(el(`<p class="stat-line">In bitter cold without enough shelter, roll Bushcraft (usually once a shift; a blanket avoids a bane, a fur gives a boon).</p>`), btn, out);
        return;
      }
      const dis = (c.state.afflictions || {}).disease;
      const vir = (dis && dis.virulence) || 12;
      const con = c.attributes.CON;
      const m = modal(`Disease — CON ${con} against virulence ${vir}`);
      const btn = el(`<button class="btn block">Roll the day's opposed roll</button>`);
      const settle = (won) => {
        if (won) { this.mutate((ch) => { ch.state.afflictions.disease = null; }); out.appendChild(el(`<p class="outcome ok">You beat the disease — cured. You heal normally again.</p>`)); return; }
        const d = Dice.roll("D6"); let atZero = false;
        this.mutate((ch) => { atZero = (ch.state.hp || 0) <= 0; damageHero(ch, d); });
        out.appendChild(el(`<p class="outcome bad">The disease wins: −${d} HP.${atZero ? " At 0 HP while sick, you die a day later." : ""}</p>`));
      };
      // An open opposed roll (Rulebook p.33): one success beats a failure; if both succeed the lower
      // roll wins; both failing, or both succeeding with the same number, is rolled again.
      btn.onclick = () => {
        btn.disabled = true; btn.style.opacity = "0.4";
        out.innerHTML = "";
        for (let i = 0; i < 50; i++) {
          const you = Dice.d(20), it = Dice.d(20), yOk = you <= con, dOk = it <= vir;
          out.appendChild(el(`<p class="stat-line">You ${you} vs CON ${con} (${yOk ? "success" : "fail"}) · disease ${it} vs ${vir} (${dOk ? "success" : "fail"})</p>`));
          if (yOk !== dOk) return settle(yOk);
          if (yOk && you !== it) return settle(you < it);
          out.appendChild(el(`<p class="stat-line"><i>${yOk ? "Same number" : "Both failed"} — roll again.</i></p>`));
        }
      };
      m.body.append(el(`<p class="stat-line">Roll once a day: your CON against the virulence. While sick you can't heal HP, WP or conditions.</p>`), btn, out);
    },
    // Concentration (Rulebook p.61): taking damage, acting, or failing a WIL roll against fear ends a
    // concentration spell, no roll allowed. (A sudden disturbance such as a noise calls for a WIL
    // roll to keep it — the GM's call.)
    concentrationCheck() {
      const c = Store.get(this.id);
      if (!Settings.gmAutomation()) return;
      const conc = (c.effects || []).filter((fx) => fx.concentration);
      if (!conc.length) return;
      this.mutate((ch) => { ch.effects = (ch.effects || []).filter((fx) => !fx.concentration); });
      this.toast(`Damage breaks your concentration: ${conc.map((fx) => fx.name).join(", ")} ended.`, "warn");
    },
    deathRoll(targetId) { this.deathRollModal(targetId); },
    deathRollModal(targetId) {
      const cid = typeof targetId === "string" ? targetId : this.id;
      const c = Store.get(cid);
      if (!c) return;
      const inPartyCamp = typeof Sync !== "undefined" && Sync.enabled && Sync.campaign;
      const canEdit = !inPartyCamp || !c.owner || c.owner === Sync.uid || Sync.campaign.role === "gm";
      if (!canEdit) { this.toast("🔒 Read-Only: You cannot roll for another player's hero."); return; }

      // In a fight, a dying hero's turn is one death roll: once their card has rolled this round, wait for the next.
      const csNow = Combat.load();
      const myCards = csNow.round ? (csNow.combatants || []).filter((x) => x.kind === "hero" && x.charId === cid) : [];
      if (myCards.length && myCards.every((x) => x.deathRolled || x.done)) { this.toast(`${c.identity.name} has made this round's death roll — roll again next round.`, "warn"); return; }
      const con = c.attributes.CON;
      const m = modal(`💀 Death Roll — ${c.identity.name}`);
      const dr = c.state.deathRolls || { successes: 0, failures: 0 };
      const dots = (n, cls) => Array.from({length:3}, (_,i)=>`<span class="dr-dot ${cls === "ok" ? "s" : "f"} ${i<n?cls:""}"></span>`).join("");
      
      const head = el(`<div>${Roller.targetBar(con, "CON")}<p class="stat-line dt-why">3 successes → stabilize (+D6 HP) · 3 failures → death · Dragon = 2 successes · Demon = 2 failures</p>
        <p class="stat-line cur-dr" data-bot="death-tally" data-bot-successes="${dr.successes || 0}" data-bot-failures="${dr.failures || 0}" data-bot-con="${con}">Successes <span class="dr-dots">${dots(dr.successes,"ok")}</span> &nbsp; Failures <span class="dr-dots">${dots(dr.failures,"bad")}</span></p></div>`);
      const btn = el(`<button class="btn block roll-go u-mt3">Roll Death Roll</button>`);
      Roller.diceTable(m, btn);
      const out = el(`<div class="roll-result u-mt35"></div>`);

      btn.onclick = () => {
        btn.disabled = true; btn.style.opacity = "0.4";
        const roll = Dice.d(20);
        const dragon = roll === 1, demon = roll === 20;
        const success = roll <= con;
        let stabilized = false, dead = false, recovered = 0;
        let sCount = 0, fCount = 0;

        Store.update(cid, (ch) => {
          const curDr = ch.state.deathRolls || { successes: 0, failures: 0 };
          if (dragon) curDr.successes += 2; else if (demon) curDr.failures += 2; else if (success) curDr.successes += 1; else curDr.failures += 1;
          curDr.successes = Math.min(3, curDr.successes || 0);
          curDr.failures = Math.min(3, curDr.failures || 0);
          sCount = curDr.successes; fCount = curDr.failures;
          if (curDr.failures >= 3) { dead = true; ch.state.deathRolls = curDr; }
          else if (curDr.successes >= 3) { stabilized = true; recovered = Dice.roll("D6"); ch.state.hp = recovered; ch.state.rallied = false; ch.state.deathRolls = { successes: 0, failures: 0 }; }
          else ch.state.deathRolls = curDr;
        });

        if (this.id === cid) this.render();
        // The death roll was this turn: that card is done (the next fighter goes, or a new round starts).
        const cs2 = Combat.load();
        const card = cs2.round ? Combat.ordered(cs2).find((x) => x.kind === "hero" && x.charId === cid && !x.done && !x.deathRolled) : null;
        if (card) { Combat.mutate((st) => { const r = st.combatants.find((x) => x.id === card.id); if (r) r.deathRolled = true; }); Combat.advanceTurn(card.id); }
        else if (typeof Combat !== "undefined" && $("#app-nav button[data-route='party']")?.classList.contains("active")) {
          Combat.rerender();
        }

        let html = `<div class="dice-faces"><span class="die used">${roll}</span></div>`;
        html += `<p class="outcome ${success ? "ok" : "bad"}">${dragon ? "🐉 DRAGON (2 Successes!)" : demon ? "👹 DEMON (2 Failures!)" : success ? "Success" : "Failure"}</p>`;
        if (stabilized) {
          html += `<p class="stat-line" style="color:var(--ok);font-size:var(--fs-lg)"><b>✨ Stabilized! Recovered ${recovered} HP!</b></p>`;
        } else if (dead) {
          html += `<p class="stat-line" style="color:var(--bad);font-size:var(--fs-lg)"><b>💀 Your hero has succumbed to their wounds.</b></p>`;
        } else {
          html += `<p class="stat-line u-mt2">Successes <span class="dr-dots">${dots(sCount,"ok")}</span> &nbsp; Failures <span class="dr-dots">${dots(fCount,"bad")}</span></p>`;
        }
        out.innerHTML = html;
        Object.assign(out.dataset, { bot: "death-result", botRoll: roll, botCon: con, botSuccesses: sCount, botFailures: fCount, botDead: dead ? "1" : "", botStabilized: stabilized ? "1" : "", botRecovered: recovered });
        Roller.stage(out, roll, `CON ${con}`, success, dragon, demon);
        Table.logRoll({ charId: cid, kind: "death", label: "Death roll", target: con, roll, success, dragon, demon });
        if (head.querySelector(".cur-dr")) head.querySelector(".cur-dr").style.display = "none";
      };

      m.body.append(head, btn, out);
    },
    movementModal(targetId) {
      const cid = typeof targetId === "string" ? targetId : this.id;
      const c = Store.get(cid);
      if (!c) return;
      const inPartyCamp = typeof Sync !== "undefined" && Sync.enabled && Sync.campaign;
      const canEdit = !inPartyCamp || !c.owner || c.owner === Sync.uid || Sync.campaign.role === "gm";
      if (!canEdit) { this.toast("🔒 Read-Only: You cannot move another player's hero."); return; }

      const m = modal(`🏃 Movement Pool — ${c.identity.name}`);
      const refreshModal = () => {
        const cur = Store.get(cid);
        if (!cur) { m.close(); return; }
        m.body.innerHTML = "";
        m.body.appendChild(this.buildMovementDOM(cur, refreshModal));
        if (this.id === cid) this.render();
      };
      refreshModal();
    },
    buildMovementDOM(c, onChange) {
      const baseMove = c.derived?.movement || 10;
      if (typeof c.state.moveSpent !== "number") c.state.moveSpent = 0;
      if (typeof c.state.isDashing !== "boolean") c.state.isDashing = false;
      if (typeof c.state.isMounted !== "boolean") c.state.isMounted = false;

      const calcMaxMove = () => {
        let m = c.state.isMounted ? 20 : baseMove;
        if (c.abilities?.some(x => x.name === "Longstrider")) m *= 2;
        if (c.state.isDashing) m *= 2;
        return m;
      };
      const maxMove = calcMaxMove();
      const remMove = Math.max(0, maxMove - c.state.moveSpent);

      const panel = el(`<div class="move-panel" style="background:var(--card-bg);border:1px solid var(--border);border-radius:var(--r-md);padding:12px;margin:8px 0">
        <div class="move-meter" style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px dashed var(--border);padding-bottom:8px;margin-bottom:10px">
          <span class="move-title">🏃 <b>Movement Pool:</b> <small class="u-muted move-rating">(Rating ${baseMove}m)</small></span>
          <span class="move-val" style="font-size:var(--fs-xl);font-weight:bold;color:${remMove===0?"var(--bad)":"var(--accent-ink)"}">${remMove}m / ${maxMove}m</span>
        </div>${footTrack(remMove, maxMove)}

        <div class="u-col2">
          <div class="move-acts" style="display:grid;grid-template-columns:repeat(4,1fr);gap:6px">
            <button type="button" class="move-btn ${c.state.isDashing ? "active" : ""}" title="Action: Dash. Doubles pool for round & uses Action.">⚡ Dash ${c.state.isDashing ? "(2x)" : ""}</button>
            <button type="button" class="move-btn ${c.state.isMounted ? "active" : ""}" title="Mounted speed 20m">🐴 Mount</button>
            <button type="button" class="move-btn ${c.state.prone ? "active" : ""}" title="Free action on own turn">🛌 ${c.state.prone ? "Prone" : "Stand"}</button>
            <button type="button" class="move-btn move-reset" title="Reset pool for new round">↺ Reset</button>
          </div>

          <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
            <span class="move-lbl">WALK:</span>
            <button type="button" class="move-btn u-f1" title="Step 1 meter">+1m</button>
            <button type="button" class="move-btn u-f1" title="Step 2 meters (1 grid square)">+2m</button>
            <button type="button" class="move-btn u-f1" title="Step 4 meters">+4m</button>
          </div>

          <details class="move-more"${window._moveMoreOpen ? " open" : ""}><summary>More moves</summary>
          <div class="u-col2 u-mt2">
          <p class="stat-line" style="margin:0;font-size:var(--fs-sm)">
            💡 <b>Splitting:</b> Move freely before, after, or during action. Unused meters cannot be saved for later rounds.
          </p>

          <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
            <span class="move-lbl">HAZARDS:</span>
            <button type="button" class="move-btn u-f1" title="Passing closed unlocked door consumes ½ total pool">🚪 Door (−½)</button>
            <button type="button" class="move-btn u-f1" title="Water halves speed (costs 2m pool per 1m moved)">🌊 Water (+1m)</button>
            <button type="button" class="move-btn u-f1" title="Leap horizontal gap (≤¼ auto, ≤½ Acrobatics check)">🤸 Leap</button>
          </div>

          <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
            <span class="move-lbl">TACTICS:</span>
            <button type="button" class="move-btn u-f1" title="Rough terrain check (Acrobatics). Fail = Prone & lose pool">🪨 Rough check</button>
            <button type="button" class="move-btn u-f1" title="Voluntarily leaving enemy reach (within 2m) requires Evade check">⚔️ Disengage</button>
            <button type="button" class="move-btn u-f1" title="Free immediate 2m move after successful dodge/parry">🛡️ Reaction Move</button>
          </div>

          <div style="display:flex;justify-content:flex-end">
            <button type="button" class="move-btn move-minor" title="Forced reaction before turn replaces normal turn & movement">💥 Lost Turn (Reaction)</button>
          </div>
          </div>
          </details>
        </div>
      </div>`);
      const more = panel.querySelector(".move-more");
      more.addEventListener("toggle", () => { window._moveMoreOpen = more.open; });

      const doMutate = (fn) => {
        Store.update(c.id, fn);
        if (typeof onChange === "function") onChange();
        // Only re-render the combat tracker when it is actually on screen (e.g.
        // the movement modal opened over it). When the character SHEET is shown
        // — even with the nav still on "party" after opening the sheet from
        // combat — re-rendering combat would replace the sheet, making the
        // movement buttons look unresponsive.
        if (typeof Combat !== "undefined" && document.querySelector("#screen .combat-row")) {
          Combat.rerender();
        }
      };

      const btns = panel.querySelectorAll(".move-btn");
      // 0: Dash
      btns[0].onclick = () => doMutate(ch => {
        ch.state.isDashing = !ch.state.isDashing;
        if (ch.state.isDashing && typeof Combat !== "undefined") {
          const comb = Combat.load();
          const ref = comb?.combatants?.find(x => x.charId === ch.id);
          if (ref) { ref.acted = true; Combat.save(comb); }
        }
      });
      // 1: Mount
      btns[1].onclick = () => doMutate(ch => { ch.state.isMounted = !ch.state.isMounted; });
      // 2: Prone/Stand
      btns[2].onclick = () => doMutate(ch => { ch.state.prone = !ch.state.prone; });
      // 3: Reset
      btns[3].onclick = () => doMutate(ch => { ch.state.moveSpent = 0; ch.state.isDashing = false; });
      // 4: +1m
      btns[4].onclick = () => doMutate(ch => { ch.state.moveSpent = Math.min(calcMaxMove(), (ch.state.moveSpent || 0) + 1); });
      // 5: +2m
      btns[5].onclick = () => doMutate(ch => { ch.state.moveSpent = Math.min(calcMaxMove(), (ch.state.moveSpent || 0) + 2); });
      // 6: +4m
      btns[6].onclick = () => doMutate(ch => { ch.state.moveSpent = Math.min(calcMaxMove(), (ch.state.moveSpent || 0) + 4); });
      // 7: Door
      btns[7].onclick = () => doMutate(ch => {
        const half = Math.ceil(calcMaxMove() / 2);
        if (calcMaxMove() - (ch.state.moveSpent || 0) < half) {
          showToast("🚪 Not enough movement left to pass through the door! You stop directly in front of it.", "error");
        }
        ch.state.moveSpent = Math.min(calcMaxMove(), (ch.state.moveSpent || 0) + half);
      });
      // 8: Water
      btns[8].onclick = () => doMutate(ch => { ch.state.moveSpent = Math.min(calcMaxMove(), (ch.state.moveSpent || 0) + 2); });
      // 9: Leap
      btns[9].onclick = async () => {
        const raw = await promptModal(`Leap distance (m)?\n• ≤ ¼ pool (${(maxMove/4).toFixed(1)}m): Free/Auto.\n• ≤ ½ pool (${(maxMove/2).toFixed(1)}m): Requires Acrobatics check.\n• > ½ pool: Too far!`, { title: "🤸 Leap", inputType: "number", placeholder: "metres", okText: "Leap" });
        if (raw == null) return;
        const d = parseFloat(raw);
        if (isNaN(d) || d <= 0) return;
        if (d > maxMove / 2) {
          showToast(`❌ Too far! You cannot leap more than half your movement rate (${(maxMove/2).toFixed(1)}m).`, "error");
          return;
        }
        doMutate(ch => { ch.state.moveSpent = Math.min(calcMaxMove(), (ch.state.moveSpent || 0) + d); });
        if (d > maxMove / 4) {
          Roller.skill(c.id, "Acrobatics", {
            onRoll: (success) => {
              if (!success) showToast("💥 Leap failed! You fall short into the gap/hazard!", "error");
            }
          });
        } else {
          this.toast(`🤸 Leap ${d}m — automatic success!`);
        }
      };
      // 10: Rough check
      btns[10].onclick = () => {
        Roller.skill(c.id, "Acrobatics", {
          onRoll: (success) => {
            if (!success) {
              doMutate(ch => { ch.state.prone = true; ch.state.moveSpent = calcMaxMove(); });
              showToast("💥 Failed! You trip and fall prone, instantly losing all remaining movement pool this round.", "error");
            } else {
              this.toast("✅ Success! You navigate the rough terrain safely.");
            }
          }
        });
      };
      // 11: Disengage
      btns[11].onclick = () => {
        Roller.skill(c.id, "Evade", {
          onRoll: (success) => {
            if (!success) {
              showToast("🩸 Evade failed! The enemy within reach gets an immediate free attack that cannot be dodged or parried!", "error");
            } else {
              this.toast("✨ Success! You voluntarily walk away from enemy reach without triggering free attacks.");
            }
          }
        });
      };
      // 12: Reaction Move (+2m free)
      btns[12].onclick = () => {
        this.toast("🛡️ Special 2m Reaction Move (successful Dodge/Parry): Free! Does not cost pool or trigger free attacks.");
      };
      // 13: Lost Turn (Reaction)
      btns[13].onclick = () => {
        doMutate(ch => { ch.state.moveSpent = calcMaxMove(); });
        this.toast("💥 Forced reaction before turn: normal turn replaced & regular movement pool lost.");
      };

      return panel;
    },
    addCompanion(name, hpMax, notes) {
      this.mutate((ch) => ch.companions.push({ id: uid(), name, hp: hpMax || 0, hpMax: hpMax || 0, notes: notes || "" }));
      this.toast(`Added ${name} to your companions.`);
    },
    addEffect(name, concentration, notes) {
      this.mutate((ch) => ch.effects.push({ id: uid(), name, concentration: !!concentration, notes: notes || "" }));
      this.toast(`Tracking: ${name}.`);
    },
    // Learn a new spell or school during play (Phase 4B; Dracomancy is gated).
    learnMagic() {
      const c = Store.get(this.id);
      const m = modal("Learn magic");
      const knownSchools = new Set();
      Object.entries(c.skills).forEach(([n, v]) => { if (v.kind === "magic") knownSchools.add(n.toLowerCase()); });
      if (c.spells.castSkill === "Performance") knownSchools.add("harmonism");
      const hasIntSchool = Object.values(c.skills).some((v) => v.kind === "magic" && v.attribute === "INT");
      const hasRank5 = (c.spells.known || []).some((s) => s.rank >= 5);

      // ---- Learn a new school ----
      m.body.appendChild(el(`<p class="section-title"><b>Learn a new school</b></p>`));
      const allSchools = [["animism", "Animism"], ["elementalism", "Elementalism"], ["mentalism", "Mentalism"]]
        .concat(Magic.enabled() ? Object.keys(MAGICX.schools || {}).map((k) => [k, Magic.cap(k)]) : []);
      const schoolWrap = el(`<div class="chip-wrap"></div>`);
      allSchools.forEach(([key, label]) => {
        if (knownSchools.has(key) || key === "harmonism") return;
        if (key === "dracomancy" && !hasRank5) { schoolWrap.appendChild(el(`<span class="skill-chip locked" title="Learn-in-play only: requires mastering another school (a rank-5 spell)">${esc(label)} 🔒</span>`)); return; }
        const chip = el(`<button class="skill-chip">${esc(label)}${CORE_SCHOOLS.includes(key) ? "" : ' <span class="stat-line">BoM</span>'}</button>`);
        chip.onclick = () => { this.mutate((ch) => { const base = Calc.baseChance(ch.attributes.INT); ch.skills[Magic.cap(key)] = { attribute: "INT", kind: "magic", base, level: base * 2, trained: true, mark: false }; }); m.close(); this.toast(`Learned ${label} (trained at ${Calc.baseChance(c.attributes.INT) * 2}).`); };
        schoolWrap.appendChild(chip);
      });
      if (!schoolWrap.children.length) schoolWrap.appendChild(el(`<span class="stat-line">No new schools available${Magic.enabled() ? "" : " — enable Book of Magic in Settings for more"}.</span>`));
      m.body.appendChild(schoolWrap);
      m.body.appendChild(el(`<p class="stat-line">Learning a school normally needs the Magic Talent heroic ability and a teacher. Dracomancy is learn-in-play only and requires mastering another school (a rank-5 spell).</p>`));

      // ---- Learn a spell ----
      m.body.appendChild(el(`<p class="section-title u-mt35"><b>Learn a spell</b></p>`));
      const spellSchools = [...knownSchools]; if (hasIntSchool && !spellSchools.includes("general")) spellSchools.push("general");
      if (!spellSchools.length) { m.body.appendChild(el(`<p class="stat-line">Learn a school first.</p>`)); return; }
      const sel = el(`<select></select>`);
      spellSchools.forEach((k) => sel.appendChild(el(`<option value="${k}">${esc(k === "harmonism" ? "Harmonism" : Magic.cap(k))}</option>`)));
      const listWrap = el(`<div class="u-mt2"></div>`);
      const renderList = () => {
        listWrap.innerHTML = "";
        const cur = Store.get(this.id);
        const known = new Set([...(cur.spells.tricks || []).map((s) => s.name), ...(cur.spells.known || []).map((s) => s.name)]);
        const pool = Magic.poolFor(sel.value);
        const cw = el(`<div class="chip-wrap"></div>`);
        (pool.tricks || []).filter((t) => !known.has(t.name)).forEach((t) => { const chip = el(`<button class="skill-chip">${esc(t.name)} <span class="stat-line">trick</span></button>`); chip.onclick = () => { this.mutate((ch) => ch.spells.tricks.push({ name: t.name, rank: 0, school: sel.value, text: t.text })); renderList(); this.toast(`Learned trick: ${t.name}.`); }; cw.appendChild(chip); });
        (pool.spells || []).filter((s) => !known.has(s.name)).forEach((s) => { const chip = el(`<button class="skill-chip">${esc(s.name)} <span class="stat-line">R${s.rank}</span></button>`); chip.onclick = async () => { if (sel.value.toLowerCase() === "dracomancy" && !(await confirmModal("🐉 Dracomancy Spell Learning: Has the GM awarded you the required ancient Draconic Relic or Lore study to learn this spell?", { title: "Learn Dracomancy spell", okText: "Yes, learn it" }))) return; this.mutate((ch) => ch.spells.known.push({ name: s.name, rank: s.rank, school: sel.value, text: s.text })); renderList(); this.toast(`Learned: ${s.name}.`, "success"); }; cw.appendChild(chip); });
        if (!cw.children.length) cw.appendChild(el(`<span class="stat-line">All spells in this school are known.</span>`));
        listWrap.appendChild(cw);
      };
      sel.onchange = renderList; m.body.append(sel, listWrap); renderList();
    },
    // Marked-skill chooser shared by the questionnaire / overcome-weakness flows.
    // `cap` = how many unmarked skills may be picked; `picked` mutated in place.
    markSkillPicker(picked, capFn, onChange) {
      const box = el(`<div class="pick-box-wrap"><div class="pick-count" aria-live="polite"></div><div class="pick-grid"></div></div>`);
      const wrap = box.querySelector(".pick-grid"), count = box.querySelector(".pick-count");
      const refresh = () => {
        while (picked.length > capFn()) picked.pop();
        count.textContent = `${picked.length} / ${capFn()}`;
        count.classList.toggle("full", picked.length >= capFn() && capFn() > 0);
        wrap.innerHTML = "";
        const cur = Store.get(this.id);
        Object.keys(cur.skills).sort().forEach((n) => {
          if (cur.skills[n].mark && !picked.includes(n)) return; // already marked elsewhere
          const on = picked.includes(n);
          const chip = el(`<button type="button" class="pick-item ${on ? "on" : ""}" data-bot="mark-skill" data-bot-name="${esc(n)}" data-bot-on="${on ? "1" : ""}" aria-pressed="${on ? "true" : "false"}"><span class="pick-check" aria-hidden="true"></span><span class="pick-name">${esc(n)}</span> <span class="stat-line">${cur.skills[n].level}</span></button>`);
          chip.onclick = () => {
            const i = picked.indexOf(n);
            if (i >= 0) picked.splice(i, 1);
            else { if (picked.length >= capFn()) { showToast(`You can mark at most ${capFn()} skill(s) here.`, "error"); return; } picked.push(n); }
            refresh(); if (onChange) onChange();
          };
          wrap.appendChild(chip);
        });
      };
      refresh();
      return { wrap: box, refresh };
    },
    endSession() {
      if (Settings.soloMode()) { this.soloMissionMarks(); return; }
      const qs = DB.advancementQuestions || [];
      const m = modal("Session end — advancement");
      m.body.appendChild(el(`<p class="stat-line">Answer the advancement questions. Each <b>Yes</b> lets you mark one unmarked skill (in addition to Dragon/Demon marks). Then roll advancement.</p>`));
      const yesState = qs.map(() => false);
      const yesCount = () => yesState.filter(Boolean).length;
      const picked = [];
      const counter = el(`<p class="stat-line"></p>`);
      const updCounter = () => { counter.innerHTML = `<b>Yes: ${yesCount()}</b> — mark up to ${yesCount()} skill(s); chosen ${picked.length}.`; };
      const { wrap, refresh } = this.markSkillPicker(picked, yesCount, updCounter);
      const qWrap = el(`<div style="margin:6px 0"></div>`);
      qs.forEach((q, i) => {
        const row = el(`<label style="display:flex;gap:8px;margin:4px 0;cursor:pointer"><input type="checkbox" data-bot="adv-question"><span>${esc(q)}</span></label>`);
        row.querySelector("input").onchange = (e) => { yesState[i] = e.target.checked; refresh(); updCounter(); };
        qWrap.appendChild(row);
      });
      updCounter();
      const rollBtn = el(`<button class="btn block pick-go u-mt25" data-bot="adv-go">Mark skills &amp; roll advancement</button>`);
      rollBtn.onclick = () => {
        Store.update(this.id, (ch) => { picked.forEach((n) => { if (ch.skills[n]) ch.skills[n].mark = true; }); });
        m.close(); this.rollAdvancement();
      };
      m.body.append(qWrap, counter, el(`<p class="section-title u-mt2"><b>Mark skills (your choice)</b></p>`), wrap, rollBtn);
    },
    rollAdvancement() {
      const c = Store.get(this.id);
      const marked = Object.keys(c.skills).filter((n) => c.skills[n].mark);
      if (!marked.length) { this.toast("No advancement marks to roll."); this.mutate((ch) => { ch.state.weaknessCooldown = ch.state.weaknessCooldown === true ? "next" : false; }); return; }
      const results = [], reached18 = [];
      this.mutate((ch) => {
        marked.forEach((n) => {
          const sk = ch.skills[n]; const before = sk.level; const roll = Dice.d(20);
          const improved = roll > sk.level && sk.level < 18;
          if (improved) sk.level = Math.min(18, sk.level + 1);
          sk.mark = false;
          if (before < 18 && sk.level === 18) reached18.push(n);
          results.push({ name: n, roll, before, level: sk.level, improved });
        });
        // A skill reaching 18 owes a free heroic ability until it is chosen (kept on the sheet, not only in this dialog).
        if (reached18.length) ch.state.owedAbilities = [...(ch.state.owedAbilities || []), ...reached18];
        // Overcoming a weakness: play one full session without one, then choose a new one (Rulebook p.29).
        ch.state.weaknessCooldown = ch.state.weaknessCooldown === true ? "next" : false;
      });
      if (this._soloMission && c.campaignId) {
        const ups = results.filter((r) => r.improved).map((r) => `${r.name} → ${r.level}`);
        Table.logRoll({ kind: "solo", charId: c.id, hero: c.identity.name, text: `solo mission — ${ups.length ? ups.join(", ") : "no skills improved"}` });
      }
      const m = modal("Advancement");
      m.body.appendChild(el(`<p class="stat-line">For each marked skill, roll D20; if it exceeds the skill's level, it improves by 1 (max 18).</p>`));
      results.forEach((r) => m.body.appendChild(el(`<p data-bot="adv-result" data-bot-skill="${esc(r.name)}" data-bot-roll="${r.roll}" data-bot-before="${r.before}" data-bot-after="${r.level}"${r.improved ? ` class="adv-win${r.level === 18 ? " max" : ""}"` : ""}>${r.improved ? laurel() : ""}<span>${esc(r.name)}: rolled <b>${r.roll}</b> → ${r.improved ? `<span style="color:var(--ok)">improved to ${r.level}</span>` : `no change (${r.level})`}</span></p>`)));
      if (reached18.length) {
        m.body.appendChild(el(`<p class="notice adv-win max" style="border-color:var(--ok)">${laurel()}<span>★ ${reached18.map(esc).join(", ")} reached 18 — choose a free heroic ability.</span></p>`));
        const cont = el(`<button class="btn block" data-bot="free-ability">Choose free heroic ability${reached18.length > 1 ? ` (×${reached18.length})` : ""}</button>`);
        cont.onclick = () => { m.close(); this.gainHeroicAbility(reached18.length); };
        m.body.appendChild(cont);
      }
    },
    // Heroic-ability picker with requirement locking. `times` = how many to pick.
    gainHeroicAbility(times = 1) {
      const c = Store.get(this.id);
      const owned = new Set((c.abilities || []).map((a) => a.name));
      const m = modal("Choose a heroic ability" + (times > 1 ? ` (${times} left)` : ""));
      m.body.appendChild(el(`<p class="stat-line">Abilities whose skill requirement you don't meet are locked.</p>`));
      const grid = el(`<div class="card-grid"></div>`);
      // Available abilities first; locked ones fold into a closed "Locked (n)" section.
      const lockedWrap = el(`<details class="heroic-locked"><summary>Locked <span class="rl-count"></span></summary></details>`);
      const lockedGrid = el(`<div class="card-grid"></div>`);
      (DB.heroicAbilities || []).forEach((ab) => {
        if (owned.has(ab.name)) return;
        const met = heroicReqMet(c, ab.req);
        const card = el(`<button class="card ${met ? "" : "locked"}" data-bot="heroic-card" data-bot-name="${esc(ab.name)}" data-bot-locked="${met ? "" : "1"}" style="${met ? "" : "opacity:0.5;cursor:not-allowed"}"><h3>${esc(ab.name)} ${met ? "" : "🔒"}<span class="tag">${esc(ab.req || "No req")}</span> <span class="tag">${ab.wp == null ? "No WP" : "WP " + ab.wp}</span></h3><div class="meta">${esc(ab.text)}</div></button>`);
        if (met) card.onclick = () => { this.mutate((ch) => { ch.abilities.push({ name: ab.name, source: "heroic", wp: ab.wp, text: ab.text }); if ((ch.state.owedAbilities || []).length) ch.state.owedAbilities = ch.state.owedAbilities.slice(1); }); m.close(); this.toast("Gained " + ab.name + "."); if (times > 1) this.gainHeroicAbility(times - 1); };
        (met ? grid : lockedGrid).appendChild(card);
      });
      m.body.appendChild(grid);
      if (lockedGrid.children.length) { lockedWrap.querySelector(".rl-count").textContent = lockedGrid.children.length; lockedWrap.appendChild(lockedGrid); m.body.appendChild(lockedWrap); }
    },
    overcomeWeakness() {
      const c = Store.get(this.id);
      if (!c.identity.weakness) { this.toast("No weakness to overcome."); return; }
      const m = modal("Overcome your weakness");
      m.body.appendChild(el(`<p class="stat-line">Acting against your weakness: gain <b>2 advancement marks</b> (mark two unmarked skills), delete the weakness, and you can't take a new one until next session.</p>`));
      m.body.appendChild(el(`<p class="stat-line"><i>${esc(c.identity.weakness)}</i></p>`));
      const picked = [];
      const { wrap } = this.markSkillPicker(picked, () => 2);
      const btn = el(`<button class="btn block pick-go u-mt2">Overcome (mark 2 skills)</button>`);
      btn.onclick = () => {
        if (picked.length !== 2) { showToast("Pick exactly two skills to mark.", "error"); return; }
        this.mutate((ch) => { picked.forEach((n) => { if (ch.skills[n]) ch.skills[n].mark = true; }); ch.identity.weakness = ""; ch.state.weaknessCooldown = true; });
        m.close(); this.toast("Weakness overcome — 2 marks gained.");
      };
      m.body.append(el(`<p class="section-title"><b>Mark two skills</b></p>`), wrap, btn);
    },
    trainTeacher() {
      const c = Store.get(this.id);
      const m = modal("Train with a teacher");
      m.body.appendChild(el(`<p class="stat-line">Spend a shift training a skill with an NPC teacher (skill 15+). You get one advancement roll now; a teacher raises you by at most +1, so each skill can be teacher-trained once.</p>`));
      const sel = el(`<select class="input" style="width:100%;margin-bottom:8px"></select>`);
      Object.keys(c.skills).sort().forEach((n) => { const done = c.state.teacherTrained && c.state.teacherTrained[n]; sel.appendChild(el(`<option value="${esc(n)}" ${done ? "disabled" : ""}>${esc(n)} (${c.skills[n].level})${done ? " — already trained" : ""}</option>`)); });
      const out = el(`<div class="roll-result" role="status" aria-live="polite"></div>`);
      const btn = el(`<button class="btn block">Roll advancement (teacher)</button>`);
      btn.onclick = () => {
        const n = sel.value; if (!n) return;
        if (c.state.teacherTrained && c.state.teacherTrained[n]) { showToast("This teacher has already raised that skill.", "error"); return; }
        btn.disabled = true; btn.style.opacity = "0.4";
        let roll, improved, reached18 = false, newLvl;
        this.mutate((ch) => { const sk = ch.skills[n]; const before = sk.level; roll = Dice.d(20); improved = roll > sk.level && sk.level < 18; if (improved) sk.level = Math.min(18, sk.level + 1); newLvl = sk.level; ch.state.teacherTrained[n] = true; if (before < 18 && sk.level === 18) { reached18 = true; ch.state.owedAbilities = [...(ch.state.owedAbilities || []), n]; } });
        out.innerHTML = `<p class="outcome ${improved ? "ok" : "bad"}">Rolled ${roll} → ${improved ? `improved to ${newLvl}` : `no change (${newLvl})`}</p>`;
        if (reached18) { const cont = el(`<button class="btn block u-mt2">★ Reached 18 — choose a free heroic ability</button>`); cont.onclick = () => { m.close(); this.gainHeroicAbility(1); }; out.appendChild(cont); }
      };
      m.body.append(sel, btn, out);
    },
    studyLibrary() {
      const c = Store.get(this.id);
      const knowSkills = ["Beast Lore", "Myths & Legends", "Languages"];
      const sel = el(`<select class="input" style="width:100%;margin-bottom:8px"></select>`);
      knowSkills.forEach((n) => { if (c.skills[n]) sel.appendChild(el(`<option value="${esc(n)}">${esc(n)} (${c.skills[n].level})</option>`)); });
      const m = modal("Study in prestigious library");
      m.body.appendChild(el(`<p class="stat-line">Spend a shift studying in a prestigious library (like the Guild of Tomes in Arkand) to get an immediate advancement roll in specific knowledge skills.</p>`));
      const out = el(`<div class="roll-result" role="status" aria-live="polite"></div>`);
      const btn = el(`<button class="btn block">Roll advancement (study)</button>`);
      btn.onclick = () => {
        const n = sel.value; if (!n) return;
        btn.disabled = true; btn.style.opacity = "0.4";
        let roll, improved, reached18 = false, newLvl;
        this.mutate((ch) => { const sk = ch.skills[n]; const before = sk.level; roll = Dice.d(20); improved = roll > sk.level && sk.level < 18; if (improved) sk.level = Math.min(18, sk.level + 1); newLvl = sk.level; if (before < 18 && sk.level === 18) { reached18 = true; ch.state.owedAbilities = [...(ch.state.owedAbilities || []), n]; } });
        out.innerHTML = `<p class="outcome ${improved ? "ok" : "bad"}">Rolled ${roll} → ${improved ? `improved to ${newLvl}` : `no change (${newLvl})`}</p>`;
        if (reached18) { const cont = el(`<button class="btn block u-mt2">★ Reached 18 — choose a free heroic ability</button>`); cont.onclick = () => { m.close(); this.gainHeroicAbility(1); }; out.appendChild(cont); }
      };
      m.body.append(sel, btn, out);
    },
    replacementCatchup() {
      const picked = [];
      const m = modal("Catch up after death — Replacement PC");
      m.body.appendChild(el(`<p class="stat-line">In Dragonbane, replacement characters catch up by getting <b>one extra advancement roll per session played</b> by the group so far, plus starting with the same number of Heroic Abilities.</p>`));
      const countInput = el(`<input type="number" min="1" max="100" value="1" style="width:80px;padding:6px;font-size:var(--fs-md);margin-left:8px;border-radius:var(--r-sm);border:1px solid var(--line);background:var(--bg);color:var(--ink)">`);
      const countRow = el(`<div style="margin:10px 0;display:flex;align-items:center"><label style="font-weight:600">Sessions played so far:</label></div>`);
      countRow.appendChild(countInput);
      const capFn = () => Math.max(1, parseInt(countInput.value || "1", 10));
      const { wrap, refresh } = this.markSkillPicker(picked, capFn);
      countInput.oninput = () => refresh();
      const rollBtn = el(`<button class="btn block pick-go u-mt25">Mark skills &amp; roll catch-up advancement</button>`);
      rollBtn.onclick = () => {
        const n = capFn();
        if (picked.length !== n) { showToast(`Please pick exactly ${n} skill(s) to mark.`, "error"); return; }
        Store.update(this.id, (ch) => { picked.forEach((s) => { if (ch.skills[s]) ch.skills[s].mark = true; }); });
        m.close(); this.rollAdvancement();
      };
      const abBtn = el(`<button class="btn ghost block" style="margin-top:10px;border-color:var(--gold)">Catch up Heroic Abilities</button>`);
      abBtn.onclick = () => { m.close(); this.gainHeroicAbility(capFn()); };
      m.body.append(countRow, el(`<p class="section-title"><b>Choose skills for catch-up advancement</b></p>`), wrap, rollBtn, abBtn);
    },
    // Solo (Phase 17): completing a mission grants 5 advancement marks.
    soloMissionMarks() {
      const picked = [];
      const m = modal("Mission complete — +5 advancement marks");
      m.body.appendChild(el(`<p class="stat-line">Solo play: on returning from a successful mission, mark 5 skills of your choice, then roll advancement.</p>`));
      const { wrap } = this.markSkillPicker(picked, () => 5);
      const btn = el(`<button class="btn block pick-go u-mt2" data-bot="adv-go">Mark 5 &amp; roll advancement</button>`);
      btn.onclick = () => { if (picked.length !== 5) { showToast("Pick exactly 5 skills to mark.", "error"); return; } Store.update(this.id, (ch) => { picked.forEach((n) => { if (ch.skills[n]) ch.skills[n].mark = true; }); }); m.close(); this._soloMission = true; this.rollAdvancement(); this._soloMission = false; };
      m.body.append(el(`<p class="section-title"><b>Mark five skills</b></p>`), wrap, btn);
    },
    render() {
      // Off-screen (the sheet's actions run from the Adventure feed): don't mount.
      if (!this._mounting && window.activeCharacterId !== this.id && ($("#screen").dataset.route || "") !== "sheet") return;
      const c = Store.get(this.id);
      if (!c) { Router.go("home"); return; }
      const inPartyCamp = typeof Sync !== "undefined" && Sync.enabled && Sync.campaign;
      const canEdit = !inPartyCamp || !c.owner || c.owner === Sync.uid || Sync.campaign.role === "gm";
      const a = c.attributes;
      const condByAttr = {}; (DB.conditions || []).forEach((cn) => { if (c.state.conditions[cn.key]) condByAttr[cn.attribute] = true; });
      const root = el(`<div></div>`);

      // Header: back, a strip of your other heroes, and the Play / Edit switch.
      let edit = false; try { edit = canEdit && localStorage.getItem("dragonbane.editMode") === "1"; } catch (_) {}
      root.classList.add("sheet-root"); root.classList.toggle("is-edit", edit);
      const others = Store.list().filter((h) => h.id !== c.id && (!inPartyCamp || !h.owner || h.owner === Sync.uid)).slice(0, 4);
      const ini = (n) => { const w = (n || "?").trim().split(/\s+/); return (w.length > 1 ? w[0][0] + w[w.length - 1][0] : w[0].slice(0, 2)).toUpperCase(); };
      const head = el(`<div class="wiz-head sheet-head"><button class="btn ghost" id="sheet-back" aria-label="All heroes">← Heroes</button><div class="hero-switch">${others.map((h) => `<button type="button" class="hs-chip" data-id="${esc(h.id)}" aria-label="Open ${esc(h.identity.name)}" title="${esc(h.identity.name)}">${crest(h.identity.name, h.identity.kin, ini(h.identity.name), "crest hs-crest")}</button>`).join("")}</div>${canEdit ? `<button type="button" class="btn ghost edit-tog" id="sheet-edit" aria-pressed="${edit}">${edit ? "✓ Done" : "✎ Edit"}</button>` : ""}</div>`);
      head.querySelectorAll(".hs-chip").forEach((b) => { b.onclick = () => this.open(b.dataset.id); });
      const editBtn = head.querySelector("#sheet-edit");
      if (editBtn) editBtn.onclick = () => { try { localStorage.setItem("dragonbane.editMode", edit ? "0" : "1"); } catch (_) {} this.render(); };
      root.appendChild(head);
      // Tabs: Overview · Skills · Magic · Gear · Story (last tab remembered).
      const TABS = [["overview", "Overview"], ["skills", "Skills"], ["magic", "Magic"], ["gear", "Gear"], ["story", "Story"]];
      if (!this.tab) { try { this.tab = localStorage.getItem("dragonbane.sheetTab") || "overview"; } catch (_) { this.tab = "overview"; } }
      if (!TABS.some(([k]) => k === this.tab)) this.tab = "overview";
      const panes = {};
      TABS.forEach(([k]) => { panes[k] = el(`<div class="tab-panel" role="tabpanel" id="sheet-pane-${k}" aria-labelledby="sheet-tab-${k}" data-tab="${k}"></div>`); });
      root.appendChild(helpBox("Character sheet", [
        "<b>−/+</b> beside the crest change HP (left, hearts) and WP (right, flames). At 0 HP a death-roll panel appears.",
        "Tap a <b>condition seal</b> to set it — it puts a bane on rolls with its attribute.",
        "Tap a <b>skill tile</b> to roll it (D20 ≤ level); the ◆ on a tile is its advancement mark.",
        "Tap a <b>spell card</b> to read it, then <b>Cast</b>. Tap gear in the backpack for its actions.",
        "<b>✎ Edit</b> shows the setup controls (add/remove items, rename, learn magic, delete)."
      ]));
      if (!canEdit) {
        root.appendChild(el(`<div class="panel ro-note"><b class="u-bad">🔒 Read-only</b> <span class="stat-line">Another player's hero.</span></div>`));
      }

      // GM messages feed (only in a synced campaign) — pushed by the GM.
      if (Sync && Sync.campaign && (Sync.broadcast || []).length) {
        const feed = el(`<details class="panel" open><summary style="cursor:pointer;font-weight:600">📢 GM messages <span class="stat-line">(${Sync.broadcast.length})</span></summary></details>`);
        const list = el(`<div style="margin-top:8px;display:flex;flex-direction:column;gap:6px"></div>`);
        Sync.broadcast.slice().reverse().forEach((m) => {
          const when = m.ts ? new Date(m.ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
          list.appendChild(el(`<div style="padding:6px 8px;background:var(--bg);border-left:3px solid var(--accent);border-radius:var(--r-sm)"><span class="stat-line" style="float:right">${esc(when)}</span>${esc(m.text)}</div>`));
        });
        feed.appendChild(list);
        root.appendChild(feed);
        Router.markMessagesRead();
      }

      // ---- Hero card: name · [HP | crest in its rings | WP] · condition seals · shields · derived · Rest ----
      const top = el(`<div class="panel hero-top${c.state.hp <= 0 ? " is-dying" : ""}"></div>`);
      const portUrl = c.identity.portraitUrl;
      const initials = ini(c.identity.name);
      const portImg = portUrl
        ? `<img src="${portUrl}" alt="Portrait" class="portrait" title="Tap to change portrait">`
        : `<div class="monogram has-crest" role="img" aria-label="Portrait placeholder" title="Tap to upload portrait">${crest(c.identity.name, c.identity.kin, initials)}</div>`;
      const idWrap = el(`<div class="hero-id">
        <div class="hero-id-txt">
          <h2 class="sheet-name" title="${esc(c.identity.name)}">${esc(c.identity.name)}</h2>
          <p class="meta">${emblem("kin", c.identity.kin, "emb meta-emb")}${esc(c.identity.kin)} · ${esc(c.identity.profession)}${c.identity.mageSchool ? " (" + esc(c.identity.mageSchool) + ")" : ""} · ${esc(c.identity.age)}</p>
        </div>
      </div>`);
      top.appendChild(idWrap);
      // HP / WP steppers — now flanking the crest; the rings mirror them.
      const hpMax0 = effHpMax(c), wpMax0 = effWpMax(c);
      const core = el(`<div class="hc-core"><div class="hc-arms">${vitalRings(c.state.hp, hpMax0, c.state.wp, wpMax0)}<div id="portrait-wrap" class="arms">${mantling()}${portImg}${mottoScroll()}</div></div></div>`);
      core.querySelector("#portrait-wrap").onclick = () => { if (canEdit && edit) this.uploadPortrait(); else if (canEdit) this.toast("Tap ✎ Edit to change the portrait."); };
      const rings = core.querySelector(".vital-rings");
      const stepper = (label, cur, max, key, cls) => {
        const plainLabel = String(label).replace(/<[^>]+>/g, ""); // aria text without gloss markup
        const pct = (v) => (max > 0 ? Math.max(0, Math.min(100, (v / max) * 100)) : 0);
        const w = el(`<div class="vital ${cls}${max > 0 && cur / max <= 0.25 ? " low" : ""}"><span class="vital-emb" aria-hidden="true">${emblem("glyph", cls === "hp" ? "heart" : "flame")}</span><div class="vital-label">${label}</div><div class="vbar" aria-hidden="true"><i style="--pct:${pct(cur)}%"></i></div></div>`);
        const ctrl = el(`<div class="stepper"></div>`);
        const minus = el(`<button class="step" type="button" aria-label="Decrease ${plainLabel}">−</button>`);
        const vv = (v) => `<b class="vv-cur">${v}</b><span class="vv-max"> / ${max}</span>`;
        const val = el(`<span class="vital-val" role="status" aria-live="polite">${vv(cur)}</span>`);
        const plus = el(`<button class="step" type="button" aria-label="Increase ${plainLabel}">+</button>`);
        const doStep = (d) => {
          const prevHp = c.state.hp;
          Store.update(this.id, ch => {
            if (d < 0) {
              if (key === "hp" && ch.state.hp <= 0) ch.state.deathRolls.failures = Math.min(3, (ch.state.deathRolls.failures || 0) + 1);
              else ch.state[key] = Math.max(0, ch.state[key] - 1);
            } else {
              ch.state[key] = Math.min(max, ch.state[key] + 1);
              if (key === "hp" && ch.state.hp > 0) { ch.state.deathRolls = { successes: 0, failures: 0 }; ch.state.rallied = false; }
            }
            c.state[key] = ch.state[key];
            if (ch.state.deathRolls) c.state.deathRolls = ch.state.deathRolls;
          });
          val.innerHTML = vv(c.state[key]);
          w.querySelector(".vbar > i").style.setProperty("--pct", pct(c.state[key]) + "%");
          setRing(rings, key, c.state[key], max);
          w.classList.toggle("low", max > 0 && c.state[key] / max <= 0.25);
          val.classList.remove("pulse"); void val.offsetWidth; val.classList.add("pulse");
          w.classList.remove("hit", "heal"); void w.offsetWidth; w.classList.add(d < 0 ? "hit" : "heal");
          core.classList.remove("hit", "heal"); void core.offsetWidth; core.classList.add(d < 0 ? "hit" : "heal");
          if (this._miniSync) this._miniSync();
          // Concentration interruption: taking HP damage prompts a WIL roll.
          if (key === "hp" && d < 0 && c.state.hp < prevHp) this.concentrationCheck();
          if (key === "hp" && ((prevHp <= 0 && c.state.hp > 0) || (prevHp > 0 && c.state.hp <= 0))) {
            this.render();
          }
        };
        w._step = doStep;
        minus.onclick = (e) => { e.preventDefault(); doStep(-1); };
        plus.onclick = (e) => { e.preventDefault(); doStep(1); };
        ctrl.append(minus, val, plus); w.appendChild(ctrl);
        return w;
      };
      const hpV = stepper(gloss("hp", "HP"), c.state.hp, hpMax0, "hp", "hp");
      const wpV = stepper(gloss("wp", "WP"), c.state.wp, wpMax0, "wp", "wp");
      core.insertBefore(hpV, core.firstChild); core.appendChild(wpV);
      core.classList.add("vitals");
      top.appendChild(core);
      // Condition seals: the six conditions as wax seals — tap to set or clear.
      const seals = el(`<div class="cond-seals" role="group" aria-label="Conditions"></div>`);
      (DB.conditions || []).forEach((cn) => {
        const on = !!c.state.conditions[cn.key];
        const b = el(`<button type="button" class="cond-seal${on ? " on" : ""}" aria-pressed="${on}" title="${esc(cn.name)}: bane on ${cn.attribute} rolls" data-rule="cond:${cn.key}"><span class="cs-wax">${emblem("cond", cn.key)}</span><span class="cs-name">${esc(cn.name)}</span></button>`);
        b.onclick = () => this.mutate((ch) => { ch.state.conditions[cn.key] = !ch.state.conditions[cn.key]; });
        seals.appendChild(b);
      });
      top.appendChild(seals);
      const attrRow = el(`<div class="stat-block">${(DB.attributes||[]).map((at)=>`<div class="stat-cell ${condByAttr[at.key]?"baned":""}" data-rule="attr:${at.key}" title="${condByAttr[at.key]?"A condition imposes a bane on "+at.key+" rolls":at.name}">${SHIELD_BG}${emblem("attr", at.key)}<span class="stat-num">${a[at.key]}</span><span class="stat-key">${at.key}${condByAttr[at.key]?" ⚠":""}</span></div>`).join("")}</div>`);
      top.appendChild(attrRow);
      const dmgB = (v) => v ? "+" + v : "—";
      // The hero's numbers as shown, for the rules bots (data-bot readings; nothing visible).
      const statsTag = ` data-bot="hero-stats" data-bot-name="${esc(c.identity.name)}" data-bot-kin="${esc(c.identity.kin || "")}" data-bot-profession="${esc(c.identity.profession || "")}" data-bot-age="${esc(c.identity.age || "")}" ${(DB.attributes || []).map((at) => `data-bot-${at.key.toLowerCase()}="${a[at.key]}"`).join(" ")} data-bot-hpmax="${effHpMax(c)}" data-bot-wpmax="${effWpMax(c)}" data-bot-move="${c.derived.movement}" data-bot-dbstr="${dmgB(c.derived.dmgBonusSTR)}" data-bot-dbagl="${dmgB(c.derived.dmgBonusAGL)}" data-bot-abilities="${esc((c.abilities || []).map((x) => (typeof x === "string" ? x : x.name)).join("|"))}" data-bot-skills="${esc(JSON.stringify(Object.fromEntries(Object.entries(c.skills || {}).map(([k, v]) => [k, [v.level, v.trained ? 1 : 0]]))))}"`;
      top.appendChild(el(`<div class="derived-row stat-line"${statsTag}><span class="tag dv" aria-label="Movement ${c.derived.movement}">${glossHtml("movement", icon("run", "ic dv-ic") + c.derived.movement)}</span><span class="tag dv" aria-label="STR damage bonus ${dmgB(c.derived.dmgBonusSTR)}">${glossHtml("damage bonus", icon("swords", "ic dv-ic") + dmgB(c.derived.dmgBonusSTR))}</span><span class="tag dv" aria-label="AGL damage bonus ${dmgB(c.derived.dmgBonusAGL)}">${glossHtml("damage bonus", icon("bow", "ic dv-ic") + dmgB(c.derived.dmgBonusAGL))}</span><span class="tag dv" aria-label="Carrying limit ${encLimit(c)}">${glossHtml("encumbrance", icon("pack", "ic dv-ic") + encLimit(c))}</span></div>`));

      // Permanent WP loss (rituals / corruption) — setup control, Magic tab, Edit only.
      if (c.state.wpPenalty || (c.spells.tricks || []).length || (c.spells.known || []).length) {
        const pen = el(`<div class="wp-pen adv-only edit-only"><span class="stat-line">Permanent WP loss (rituals/corruption): <b>${c.state.wpPenalty || 0}</b> · max WP ${effWpMax(c)}/${c.derived.wpMax}</span></div>`);
        const minus = el(`<button class="step" title="restore (e.g. Focused)">−</button>`);
        const plus = el(`<button class="step" title="lose 1 permanent max WP">+</button>`);
        minus.onclick = () => this.mutate((ch) => { ch.state.wpPenalty = Math.max(0, (ch.state.wpPenalty || 0) - 1); ch.state.wp = Math.min(ch.state.wp, effWpMax(ch)); });
        plus.onclick = () => this.mutate((ch) => { ch.state.wpPenalty = (ch.state.wpPenalty || 0) + 1; ch.state.wp = Math.min(ch.state.wp, effWpMax(ch)); });
        pen.append(minus, plus); this._penEl = pen;
      }
      // One Rest button → Round / Stretch / Shift.
      const restRow = el(`<div class="rest-row u-mt25" data-rule="rest"></div>`);
      const restBtn = el(`<button class="btn ghost rest-btn rest-one" type="button">${icon("tent", "ic")} Rest${c.state.roundRestUsed || c.state.stretchRestUsed ? ` <span class="rest-used">${[c.state.roundRestUsed ? "round" : "", c.state.stretchRestUsed ? "stretch" : ""].filter(Boolean).join(" · ")} used</span>` : ""}</button>`);
      restBtn.onclick = () => Action.restPicker(c);
      restRow.appendChild(restBtn);
      // The sheet's way back into play: one clear main button (the story is where the game happens).
      const playBtn = el(`<button class="btn play-btn" type="button" data-bot="sheet-play">${icon("scroll", "ic")} Play — go to the story</button>`);
      playBtn.onclick = () => Router.go("adventure");
      restRow.appendChild(playBtn);
      const vit = top.querySelector(":scope > .hc-core");   // right under HP · crest · WP
      if (vit && vit.parentElement === top) vit.after(restRow); else top.appendChild(restRow);
      // A free heroic ability still owed (a skill reached 18): stays here until it is chosen.
      const owed = c.state.owedAbilities || [];
      if (owed.length) {
        const ow = el(`<div class="notice owed-ab u-mt2" data-bot="owed-ability" data-bot-n="${owed.length}"><span>★ Owed: ${owed.length > 1 ? owed.length + " free heroic abilities" : "1 free heroic ability"} (${esc([...new Set(owed)].join(", "))} reached 18)</span></div>`);
        const go = el(`<button class="btn" type="button" data-bot="owed-choose">Choose now</button>`);
        go.onclick = () => this.gainHeroicAbility(owed.length);
        ow.appendChild(go); restRow.after(ow);
      }
      root.appendChild(top);

      // Movement — folded away out of combat; opens by itself while a fight is running.
      {
        const cs = Combat.load(); const inFight = !!(cs.round && cs.combatants.some((x) => x.charId === c.id));
        const mv = el(`<details class="panel move-wrap"${inFight || this._moveOpen ? " open" : ""}><summary><h3>${icon("run", "ic h3-ic")}Movement <span class="tag">${c.derived.movement} m</span></h3></summary></details>`);
        mv.addEventListener("toggle", () => { this._moveOpen = mv.open; });
        mv.appendChild(this.buildMovementDOM(c, () => this.render()));
        panes.overview.appendChild(mv);
      }

      // Sticky mini-bar: once the hero header scrolls away, a slim bar pins under
      // the app header with the monogram, name and HP/WP (−/+ still work).
      const mini = el(`<div class="mini-bar" aria-hidden="true">
        <span class="mini-mono${portUrl ? "" : " has-crest"}">${portUrl ? `<img src="${portUrl}" alt="">` : crest(c.identity.name, c.identity.kin, initials)}</span>
        <span class="mini-name">${esc(c.identity.name)}</span>
        <span class="mini-v hp"><button type="button" class="mini-step" tabindex="-1">−</button><span class="mini-bar-track"><i></i><b></b></span><button type="button" class="mini-step" tabindex="-1">+</button></span>
        <span class="mini-v wp"><button type="button" class="mini-step" tabindex="-1">−</button><span class="mini-bar-track"><i></i><b></b></span><button type="button" class="mini-step" tabindex="-1">+</button></span>
      </div>`);
      const miniSet = (sel, cur, max) => { const v = mini.querySelector(sel); v.querySelector("i").style.width = (max > 0 ? Math.max(0, Math.min(100, cur / max * 100)) : 0) + "%"; v.querySelector("b").textContent = `${cur}/${max}`; };
      this._miniSync = () => { const cc = Store.get(this.id); if (!cc) return; miniSet(".mini-v.hp", cc.state.hp, effHpMax(cc)); miniSet(".mini-v.wp", cc.state.wp, effWpMax(cc)); };
      this._miniSync();
      const [hm, hp] = mini.querySelectorAll(".mini-v.hp .mini-step"), [wm, wpp] = mini.querySelectorAll(".mini-v.wp .mini-step");
      hm.onclick = () => hpV._step(-1); hp.onclick = () => hpV._step(1); wm.onclick = () => wpV._step(-1); wpp.onclick = () => wpV._step(1);
      mini.querySelector(".mini-name").onclick = () => window.scrollTo({ top: 0, behavior: "smooth" });
      root.appendChild(mini);
      if (this._io) this._io.disconnect();
      const setMini = (on) => { mini.classList.toggle("show", on); document.documentElement.style.setProperty("--mini-h", on ? mini.offsetHeight + "px" : "0px"); };
      setMini(false);
      if (window.IntersectionObserver) {
        const hh = parseInt(getComputedStyle(document.documentElement).getPropertyValue("--header-h")) || 60;
        this._io = new IntersectionObserver(([en]) => setMini(!en.isIntersecting && en.boundingClientRect.top < hh), { rootMargin: `-${hh}px 0px 0px 0px`, threshold: 0 });
        requestAnimationFrame(() => { if (top.isConnected) this._io.observe(top); });
      }
      const dyingSlot = el(`<div></div>`); root.appendChild(dyingSlot);
      // Tab bar
      const condCount = Object.values(c.state.conditions || {}).filter(Boolean).length;
      const markCount = Object.values(c.skills).filter((v) => v.mark).length;
      const badges = { overview: condCount, skills: markCount };
      const tabBar = el(`<div class="tabs" role="tablist" aria-label="Character sheet sections"></div>`);
      const selectTab = (k, focus) => {
        this.tab = k; try { localStorage.setItem("dragonbane.sheetTab", k); } catch (_) {}
        tabBar.querySelectorAll(".tab").forEach((b) => { const on = b.dataset.tab === k; b.setAttribute("aria-selected", on ? "true" : "false"); b.tabIndex = on ? 0 : -1; if (on && focus) b.focus(); });
        Object.entries(panes).forEach(([pk, pn]) => { pn.hidden = pk !== k; });
        top.classList.toggle("compact", k !== "overview" && !matchMedia("(min-width: 1024px)").matches); // desktop keeps the full header pinned beside the tabs
        if (focus !== undefined || selectTab._ready) { panes[k].classList.remove("pane-in"); void panes[k].offsetWidth; panes[k].classList.add("pane-in"); }
        selectTab._ready = true;
      };
      TABS.forEach(([k, label]) => {
        const b = el(`<button type="button" class="tab" data-bot="sheet-tab" data-bot-tab="${k}" role="tab" id="sheet-tab-${k}" data-tab="${k}" aria-controls="sheet-pane-${k}">${icon({ overview: "shield", skills: "target", magic: "sparkle", gear: "pack", story: "scroll" }[k], "ic tab-ic")}${label}${badges[k] ? ` <span class="tab-badge">${badges[k]}</span>` : ""}</button>`);
        b.onclick = () => {
          selectTab(k);
          // If the bar is stuck under the header, jump to the top of the new pane.
          const hh = parseInt(getComputedStyle(document.documentElement).getPropertyValue("--header-h")) || 60;
          const anchor = tabBar.previousElementSibling || tabBar;
          const y = anchor.getBoundingClientRect().bottom + window.scrollY - hh;
          if (window.scrollY > y) window.scrollTo(0, y);
        };
        tabBar.appendChild(b);
      });
      tabBar.onkeydown = (e) => {
        const i = TABS.findIndex(([k]) => k === this.tab);
        if (e.key === "ArrowRight") { e.preventDefault(); selectTab(TABS[(i + 1) % TABS.length][0], true); }
        else if (e.key === "ArrowLeft") { e.preventDefault(); selectTab(TABS[(i + TABS.length - 1) % TABS.length][0], true); }
      };
      root.appendChild(tabBar);
      TABS.forEach(([k]) => root.appendChild(panes[k]));
      // Desktop: the hero header pins in a left column beside the tabs (CSS decides; mobile stays stacked).
      const layout = el(`<div class="sheet-layout"><aside class="sheet-aside" aria-label="Hero summary"></aside><div class="sheet-main"></div></div>`);
      top.before(layout);
      layout.firstChild.appendChild(top);
      layout.lastChild.append(dyingSlot, tabBar, ...TABS.map(([k]) => panes[k]));
      panes.overview.classList.add("two-col");
      selectTab(this.tab);

      // Advanced / GM Automation panel (Phase 18) — gated behind one toggle.
      if (Settings.gmAutomation()) {
        const t = c.state.time || { round: 0, stretch: 0, shift: 0 };
        const gmPanel = el(`<details class="panel gm-auto adv-only"${this._gmOpen ? " open" : ""}><summary><h3>⏱️ GM Automation</h3></summary></details>`);
        gmPanel.addEventListener("toggle", () => { this._gmOpen = gmPanel.open; });
        gmPanel.appendChild(el(`<p class="stat-line">Time — Round <b>${t.round}</b> · Stretch <b>${t.stretch}</b> · Shift <b>${t.shift}</b>${c.state.awakeShifts >= 3 ? ` · <b class="u-bad">sleep-deprived (${c.state.awakeShifts} shifts)</b>` : c.state.awakeShifts ? ` · awake ${c.state.awakeShifts} shift(s)` : ""}${c.state.roundRestUsed ? " · round rest used" : ""}</p>`));
        const clockRow = el(`<div class="rest-row"></div>`);
        [["+ Round", "round"], ["+ Stretch", "stretch"], ["+ Shift", "shift"]].forEach(([label, unit]) => { const b = el(`<button class="btn ghost">${label}</button>`); b.onclick = () => this.advanceClock(unit); clockRow.appendChild(b); });
        gmPanel.appendChild(clockRow);

        // Light sources (toggle lit; burn-out rolls on +Stretch)
        const lights = (c.inventory.items || []).map((it, i) => ({ it, i })).filter((x) => lightDieFor(x.it.name));
        if (lights.length) {
          gmPanel.appendChild(el(`<p class="stat-line u-mt15"><b>Light sources</b> (toggle lit; burn-out rolls on “+ Stretch”)</p>`));
          const lw = el(`<div class="chip-wrap"></div>`);
          lights.forEach(({ it, i }) => { const chip = el(`<button class="skill-chip ${it.lit ? "on" : ""}">${it.lit ? "🔥" : "🕯️"} ${esc(it.name)} <span class="stat-line">D${lightDieFor(it.name)}</span></button>`); chip.onclick = () => this.mutate((ch) => { ch.inventory.items[i].lit = !ch.inventory.items[i].lit; }); lw.appendChild(chip); });
          gmPanel.appendChild(lw);
        }

        // Cold & disease + fear
        const statusRow = el(`<div class="rest-row u-mt15"></div>`);
        const af = c.state.afflictions || { cold: false, disease: null };
        const coldBtn = el(`<button class="btn ghost ${af.cold ? "" : ""}" title="toggle cold; roll Bushcraft when active">${af.cold ? "❄️ Cold ON" : "❄️ Cold"}</button>`);
        coldBtn.onclick = () => this.mutate((ch) => { ch.state.afflictions.cold = !ch.state.afflictions.cold; if (!ch.state.afflictions.cold) ch.state.afflictions.coldHurt = false; }); // off = you got warm
        const coldRoll = el(`<button class="btn ghost" title="Bushcraft roll vs cold">Cold: roll Bushcraft</button>`);
        coldRoll.onclick = () => this.afflictionRoll("cold");
        const disBtn = el(`<button class="btn ghost">${af.disease ? "🦠 Disease ON" : "🦠 Disease"}</button>`);
        disBtn.onclick = async () => {
          if (Store.get(this.id).state.afflictions.disease) { this.mutate((ch) => { ch.state.afflictions.disease = null; }); return; }
          const v = await promptModal("Disease virulence (set by its source; mild 10–12, harsh 16, a magical mishap 3D6):", { type: "number", value: "12" });
          if (v === null) return;
          const vir = Math.max(1, Math.min(20, parseInt(v, 10) || 12)), d = Dice.roll("D6");
          let label = "";
          this.mutate((ch) => { ch.state.afflictions.disease = { virulence: vir }; damageHero(ch, d); label = applyInvoluntaryConditionTo(ch, "sickly"); });
          this.toast(`Sick (virulence ${vir}): −${d} HP, ${label}. Roll each day to shake it off.`, "warn");
        };
        const disRoll = el(`<button class="btn ghost" title="opposed CON roll vs virulence">Disease: daily roll</button>`);
        disRoll.onclick = () => this.afflictionRoll("disease");
        const fearBtn = el(`<button class="btn ghost u-bd-bad">😱 Fear attack</button>`);
        fearBtn.onclick = () => this.fearAttack();
        statusRow.append(coldBtn, coldRoll, disBtn, disRoll, fearBtn);
        gmPanel.appendChild(statusRow);
        if (af.disease) gmPanel.appendChild(el(`<p class="stat-line">Disease virulence: <b>${af.disease.virulence}</b></p>`));
        panes.overview.appendChild(gmPanel);
      }

      // Death & dying
      if (c.state.hp <= 0) {
        const dr = c.state.deathRolls || { successes: 0, failures: 0 };
        const dead = dr.failures >= 3;
        const dyingPanel = el(`<div class="panel dying"><h3>${dead ? "💀 Dead" : c.state.rallied ? "Dying — rallied (acting, still rolling)" : "Dying — at 0 HP"}</h3></div>`);
        const dots = (n, cls) => Array.from({length:3}, (_,i)=>`<span class="dr-dot ${cls === "ok" ? "s" : "f"} ${i<n?cls:""}"></span>`).join("");
        dyingPanel.appendChild(el(`<div><p class="stat-line">Each round, roll a death roll: <b>D20 vs CON ${c.attributes.CON}</b> (roll ≤ CON = success). <b>3 successes</b> → stabilize &amp; recover D6 HP. <b>3 failures</b> → death. Dragon (1) = two successes; Demon (20) = two failures. Taking damage while down counts as a failed death roll (the HP − button adds one at 0 HP).</p>
          <p>Successes <span class="dr-dots">${dots(dr.successes,"ok")}</span> &nbsp; Failures <span class="dr-dots">${dots(dr.failures,"bad")}</span></p></div>`));
        if (!dead) {
          const btns = el(`<div class="rest-row"></div>`);
          const roll = el(`<button class="btn">Death roll</button>`); roll.onclick = () => this.deathRoll(); btns.appendChild(roll);
          const rallyTitle = Settings.soloMode()
            ? "Solo: rally yourself with a PERSUASION roll (no bane) — you act, but keep rolling"
            : "ally PERSUASION (within 10m), or self WIL with a bane — you act, but keep rolling";
          const rally = el(`<button class="btn ghost" title="${rallyTitle}">${c.state.rallied ? "Rallied ✓" : "Rally"}</button>`);
          rally.onclick = () => this.mutate((ch) => { ch.state.rallied = true; });
          const saved = el(`<button class="btn ghost" title="an adjacent ally's successful HEALING roll (bane without bandages)">Saved (Healing) +D6 HP</button>`);
          saved.onclick = () => this.mutate((ch) => { ch.state.hp = Dice.roll("D6"); ch.state.rallied = false; ch.state.deathRolls = { successes: 0, failures: 0 }; });
          btns.append(rally, saved); dyingPanel.appendChild(btns);
        } else {
          dyingPanel.appendChild(el(`<p class="notice u-bd-bad">Your hero has fallen. Heal them above 0 HP to revive (or delete below).</p>`));
        }
        dyingSlot.appendChild(dyingPanel);
      }


      // Skills
      const skPanel = el(`<div class="panel"><h3>Skills</h3></div>`);
      const markedCount = Object.values(c.skills).filter((v) => v.mark).length;
      const advRow = el(`<div class="rest-row adv-row" style="margin:4px 0 10px"></div>`);
      const advBtn = el(`<button class="btn ghost" data-bot="sheet-advance">End session — advancement${markedCount?` (${markedCount} marked)`:""}</button>`);
      advBtn.onclick = () => this.endSession();
      const teachBtn = el(`<button class="btn ghost" title="train a skill with an NPC teacher (skill 15+); +1 cap per teacher">Train teacher</button>`);
      teachBtn.onclick = () => this.trainTeacher();
      const studyBtn = el(`<button class="btn ghost" title="study in a prestigious library: advancement roll in Beast Lore, Myths & Legends, or Languages">📖 Study library</button>`);
      studyBtn.onclick = () => this.studyLibrary();
      const gainBtn = el(`<button class="btn ghost" title="gain a heroic ability (requirement-locked)">Gain ability</button>`);
      gainBtn.onclick = () => this.gainHeroicAbility(1);
      const catchupBtn = el(`<button class="btn ghost" title="replacement PC catch-up: extra advancement roll per session played">💀 Catch up (Death)</button>`);
      catchupBtn.onclick = () => this.replacementCatchup();
      advRow.append(advBtn);
      if (Settings.soloMode()) {
        const missionBtn = el(`<button class="btn ghost u-bd-accent" title="solo: gain 5 advancement marks for a completed mission">🏅 Mission (+5 marks)</button>`);
        missionBtn.onclick = () => this.soloMissionMarks();
        advRow.appendChild(missionBtn);
      }
      const advMore = el(`<details class="adv-menu adv-only edit-only"><summary>Train teacher · Study library · Gain ability · Catch up</summary></details>`);
      const advMoreRow = el(`<div class="rest-row" style="margin:6px 0 4px"></div>`);
      advMoreRow.append(teachBtn, studyBtn, gainBtn, catchupBtn); advMore.appendChild(advMoreRow);
      skPanel.appendChild(el(`<p class="sk-how" data-bot="skills-how">Tap a skill to roll it: you succeed if the d20 shows its number or lower. Press and hold a skill to read what it does. The small diamond beside it is an advancement mark (it fills in when the skill may improve).</p>`));
      // Filter: all skills / trained only (remembered).
      let trainedOnly = Settings.level() === "beginner"; try { const f = localStorage.getItem("dragonbane.skillFilter"); if (f) trainedOnly = f === "trained"; } catch (_) {}
      const seg = el(`<div class="seg" role="group" aria-label="Skill filter"><button type="button" data-f="all">All</button><button type="button" data-f="trained">Trained</button></div>`);
      skPanel.appendChild(seg);
      // The dice board: a tile per skill, grouped under the attribute it grows from.
      const skList = el(`<div class="skill-list skill-board"></div>`);
      const groups = {}; Object.entries(c.skills).forEach(([n, v]) => { (groups[v.attribute] = groups[v.attribute] || []).push([n, v]); });
      (DB.attributes || []).forEach((at) => {
        const g = groups[at.key]; if (!g) return;
        const sec = el(`<div class="sk-group${condByAttr[at.key] ? " baned" : ""}" data-attr="${at.key}"><div class="sk-ghead">${emblem("attr", at.key)}<b>${at.key}</b><span class="sk-gval">${a[at.key]}</span>${condByAttr[at.key] ? `<span class="sk-gbane">${icon("warn", "ic")} bane</span>` : ""}</div><div class="sk-tiles"></div></div>`);
        const tiles = sec.querySelector(".sk-tiles");
        g.sort((x, y) => x[0].localeCompare(y[0])).forEach(([n, v]) => {
          const baned = condByAttr[v.attribute];
          const row = el(`<div class="skill-row sk-tile ${v.trained ? "trained" : ""}${baned ? " baned" : ""}" data-rule="skill:${esc(n)}">
            <button class="sk-name rollable" aria-label="Roll ${esc(n)} (${v.attribute}), skill ${v.level}"><b class="sk-lvl">${v.level}</b><span class="sk-label">${esc(n)}</span><span class="sk-bar" aria-hidden="true" style="--pct:${Math.min(100, v.level * 5)}%"></span></button>
            <button class="mark ${v.mark ? "marked" : ""}" title="advancement mark" aria-label="${v.mark ? "Remove" : "Add"} advancement mark for ${esc(n)}" aria-pressed="${v.mark ? "true" : "false"}">${v.mark ? "●" : "◦"}</button></div>`);
          row.querySelector(".mark").onclick = () => this.mutate((ch) => { ch.skills[n].mark = !ch.skills[n].mark; });
          row.querySelector(".sk-name").onclick = () => Roller.skill(this.id, n);
          tiles.appendChild(row);
        });
        skList.appendChild(sec);
      });
      const applyFilter = () => { skList.classList.toggle("trained-only", trainedOnly); seg.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", (b.dataset.f === "trained") === trainedOnly ? "true" : "false")); };
      seg.querySelectorAll("button").forEach((b) => { b.onclick = () => { trainedOnly = b.dataset.f === "trained"; try { localStorage.setItem("dragonbane.skillFilter", trainedOnly ? "trained" : "all"); } catch (_) {} applyFilter(); }; });
      applyFilter();
      skPanel.appendChild(skList);
      // End-of-session advancement sits after the skills: it isn't what you do during play.
      skPanel.appendChild(el(`<p class="stat-line adv-head u-mt3">When the session ends:</p>`));
      skPanel.appendChild(advRow); skPanel.appendChild(advMore); panes.skills.appendChild(skPanel);

      // Abilities
      const abPanel = el(`<div class="panel"><h3>Abilities</h3>${c.abilities.map((x) => `<details class="ab-row" data-rule="ability:${esc(x.name)}"><summary>${x.source === "kin" ? emblem("kin", c.identity.kin, "emb ab-glyph") : abilityGlyph(x)}<b>${esc(x.name)}</b><span class="tag">${x.source === "kin" ? "Kin" : "Heroic"}</span>${x.wp == null ? "" : `<span class="wp-gem" title="Costs ${x.wp} WP">${x.wp}</span>`}</summary><p class="stat-line">${esc(x.text || "")}</p>${this.usable(x) ? `<button type="button" class="btn secondary ab-use" data-bot="use-ability" data-ab="${esc(x.name)}"${(c.state.wp || 0) < x.wp ? ` disabled title="Needs ${x.wp} WP"` : ""}>Use · ${x.wp} WP</button>` : ""}</details>`).join("") || '<p class="stat-line">—</p>'}</div>`);
      abPanel.querySelectorAll(".ab-use").forEach((b) => { b.onclick = () => this.useAbility(c.id, b.dataset.ab); });
      panes.overview.appendChild(abPanel);
      { const gmp = panes.overview.querySelector(":scope > .gm-auto"); if (gmp) panes.overview.appendChild(gmp); } // closed GM disclosure goes last

      // Magic — always shown so a non-caster can still Learn magic (Magic Talent, Dracomancy, …).
      {
        const hasMagic = (c.spells.tricks||[]).length || (c.spells.known||[]).length;
        const magicPanel = el(`<div class="panel"><h3 style="display:flex;justify-content:space-between;align-items:center"><span>✨ Magic & Tricks</span><span class="tag">${(c.spells.tricks||[]).length + (c.spells.known||[]).length}</span></h3><div></div></div>`);
        const inner = magicPanel.querySelector("div");
        if (this._penEl) { magicPanel.appendChild(this._penEl); this._penEl = null; }
        const learnBtn = el(`<button class="btn ghost u-mb2 edit-only">＋ Learn a spell or school</button>`);
        learnBtn.onclick = () => this.learnMagic();
        inner.appendChild(learnBtn);
        if (!hasMagic) inner.appendChild(el(`<div class="empty-illo">${illo("book")}</div>`));
        if (!hasMagic) inner.appendChild(el(`<p class="stat-line empty-note">No magic yet.<span class="edit-only"> If your hero can learn it (e.g. Magic Talent), tap ＋ above.</span></p>`));
        const perLevel = (x) => (String(x.school || "").toLowerCase() === "dracomancy" ? 6 : 2);
        // A spell is a card: sigil, name, rank stars, WP cost, Cast. Tap the card for its full text and extras.
        const spellCard = (x, isTrick) => {
          const isPrep = isTrick || x.prepared !== false;
          const sch = String(x.school || c.spells.castSchool || c.identity.mageSchool || "general").toLowerCase();
          const card = el(`<div class="cast-row spell-card${isTrick ? " is-trick" : ""}${isPrep ? "" : " grimoire"}" data-rule="spell:${esc(x.name)}">
            <button type="button" class="sc-open" aria-label="Read ${esc(x.name)}"><span class="cast-sigil" aria-hidden="true">${emblem("school", sch) || emblem("school", "general")}</span>${isTrick ? emblem("glyph", "candle", "emb trick-glyph") : rankStars(x.rank)}<b class="sc-name">${esc(x.name)}</b><span class="sc-cost" title="${isTrick ? "1 WP" : perLevel(x) + " WP per power level"}"><i class="wp-gem">${isTrick ? 1 : perLevel(x)}</i>${isTrick ? "" : "<small>/PL</small>"}</span>${isPrep ? "" : '<span class="sc-grim">Grimoire</span>'}</button>
            <div class="cast-actions"></div></div>`);
          const cast = el(`<button class="btn secondary cast-btn">Cast</button>`);
          cast.onclick = () => Roller.cast(this.id, x, isTrick);
          card.querySelector(".cast-actions").appendChild(cast);
          const extras = [];
          if (isSummonSpell(x)) { const b = el(`<button class="btn ghost cast-btn" title="add to your summons/companions">+ Summon</button>`); b.onclick = () => this.addCompanion(x.name, 0, x.text); extras.push(b); }
          if (x.school === "enchanting") { const b = el(`<button class="btn ghost cast-btn" title="bind to a new item in your inventory">+ Craft</button>`); b.onclick = () => { this.mutate((ch) => ch.inventory.items.push({ name: "Enchanted item — " + x.name, weight: 1 })); this.toast(`Crafted: ${x.name}.`); }; extras.push(b); }
          else if (x.school === "alchemy") { const b = el(`<button class="btn ghost cast-btn" title="add a brewed dose to your inventory">+ Brew</button>`); b.onclick = () => { this.mutate((ch) => ch.inventory.items.push({ name: x.name + " (dose)", weight: 1 })); this.toast(`Brewed: ${x.name}.`); }; extras.push(b); }
          else if (!isTrick && isTrackableSpell(x) && !isSummonSpell(x)) { const b = el(`<button class="btn ghost cast-btn" title="track as an ongoing effect">+ Track</button>`); b.onclick = () => this.addEffect(x.name, isConcentration(x), x.duration); extras.push(b); }
          card.querySelector(".sc-open").onclick = () => {
            const m = modal(x.name);
            m.body.appendChild(el(`<div class="spell-sheet"><span class="ss-sigil" aria-hidden="true">${emblem("school", sch) || emblem("school", "general")}</span><p class="ss-tags"><span class="tag">${isTrick ? "Trick · 1 WP" : `Rank ${x.rank} · ${perLevel(x)} WP per power level`}</span>${isPrep ? "" : ' <span class="tag">Grimoire (unprepared)</span>'}</p><p class="ss-text">${esc(x.text || "")}</p></div>`));
            const row = el(`<div class="modal-actions"></div>`);
            const go = el(`<button class="btn block">Cast</button>`); go.onclick = () => { m.close(); Roller.cast(this.id, x, isTrick); };
            extras.forEach((b) => { const f = b.onclick; b.onclick = () => { m.close(); f(); }; row.appendChild(b); });
            row.appendChild(go); m.body.appendChild(row);
          };
          return card;
        };
        if ((c.spells.tricks||[]).length) {
          const tDet = el(`<div><h4 class="magic-sub">🎩 Magic Tricks (${c.spells.tricks.length})</h4><div class="spell-deck"></div></div>`);
          const tDiv = tDet.querySelector(".spell-deck");
          c.spells.tricks.forEach((x) => tDiv.appendChild(spellCard(x, true)));
          inner.appendChild(tDet);
        }
        if ((c.spells.known||[]).length) {
          const sDet = el(`<div><h4 class="magic-sub">📜 Known Spells (${c.spells.known.length})</h4><div class="spell-deck"></div></div>`);
          const sDiv = sDet.querySelector(".spell-deck");
          c.spells.known.forEach((x) => sDiv.appendChild(spellCard(x, false)));
          inner.appendChild(sDet);
        }
        panes.magic.insertBefore(magicPanel, panes.magic.firstChild);
      }

      // Active spells & effects (Phase 4B) — always shown so any hero can track a
      // buff/effect (e.g. an ally-cast spell), not just casters.
      {
        const fxPanel = el(`<div class="panel${(c.effects || []).length ? "" : " edit-only"}"><h3>Active Spells &amp; Effects</h3></div>`);
        if (!(c.effects || []).length) fxPanel.appendChild(el(`<p class="stat-line empty-note">Nothing active. Use “+ Track” on a lasting spell, or add one below.</p>`));
        (c.effects || []).forEach((fx, i) => {
          const row = el(`<div class="comp-row"><div class="comp-info"><b>${esc(fx.name)}</b> ${fx.concentration ? '<span class="tag">Concentration</span>' : fx.notes ? `<span class="tag">${esc(fx.notes)}</span>` : ""}</div></div>`);
          const rm = el(`<button class="step rm" title="end effect" aria-label="End effect">✕</button>`); rm.onclick = () => { let gone; this.mutate((ch) => { gone = ch.effects.splice(i, 1)[0]; }); if (gone) showUndoToast(`Removed ${gone.name}`, () => this.mutate((ch) => { ch.effects.splice(i, 0, gone); })); };
          row.appendChild(rm); fxPanel.appendChild(row);
        });
        const addFx = el(`<div class="inv-add edit-only"></div>`);
        const fxName = el(`<input type="text" placeholder="Track an effect / rune / illusion…">`);
        const fxBtn = el(`<button class="btn secondary">Add</button>`);
        const doAddFx = () => { const n = fxName.value.trim(); if (!n) return; this.addEffect(n, false, ""); };
        fxBtn.onclick = doAddFx; fxName.onkeydown = (e) => { if (e.key === "Enter") doAddFx(); };
        addFx.append(fxName, fxBtn); fxPanel.appendChild(addFx);
        panes.magic.appendChild(fxPanel);
      }

      // Familiar WP splitting (Phase 15) — a mage may assign up to half their
      // max WP to a familiar; the two pools are tracked separately.
      const isCaster = Object.values(c.skills).some((v) => v.kind === "magic") || (c.spells && c.spells.castSkill);
      if (isCaster) {
        const cap = Math.floor(effWpMax(c) / 2);
        const famPanel = el(`<div class="panel adv-only${c.state.familiar ? "" : " edit-only"}"><h3>Familiar</h3><p class="stat-line">Up to half your max WP (${cap}) can go to a familiar.</p></div>`);
        if (!c.state.familiar) {
          const addRow = el(`<div class="inv-add"></div>`);
          const fIn = el(`<input type="text" placeholder="Name your familiar…">`);
          const fBtn = el(`<button class="btn secondary">Bind familiar</button>`);
          const doFam = () => { const n = fIn.value.trim() || "Familiar"; this.mutate((ch) => { ch.state.familiar = { name: n, wp: 0, wpMax: Math.floor(effWpMax(ch) / 2) }; }); };
          fBtn.onclick = doFam; fIn.onkeydown = (e) => { if (e.key === "Enter") doFam(); };
          addRow.append(fIn, fBtn); famPanel.appendChild(addRow);
        } else {
          const fam = c.state.familiar;
          const pools = el(`<div class="vitals"></div>`);
          // Mage WP
          const mw = el(`<div class="vital wp"><div class="vital-label">Mage WP</div></div>`);
          mw.appendChild(el(`<div class="stepper"><span class="vital-val">${c.state.wp} / ${effWpMax(c)}</span></div>`));
          // Familiar WP with transfer controls
          const fw = el(`<div class="vital"><div class="vital-label">${esc(fam.name)} WP</div></div>`);
          const fctrl = el(`<div class="stepper"></div>`);
          const toMage = el(`<button class="step" title="return 1 WP to mage">−</button>`);
          const fval = el(`<span class="vital-val">${fam.wp} / ${cap}</span>`);
          const toFam = el(`<button class="step" title="move 1 WP to familiar">+</button>`);
          toFam.onclick = () => this.mutate((ch) => { const f = ch.state.familiar; const cp = Math.floor(effWpMax(ch) / 2); if (ch.state.wp > 0 && f.wp < cp) { ch.state.wp--; f.wp++; f.wpMax = cp; } });
          toMage.onclick = () => this.mutate((ch) => { const f = ch.state.familiar; if (f.wp > 0 && ch.state.wp < effWpMax(ch)) { f.wp--; ch.state.wp++; } });
          fctrl.append(toMage, fval, toFam); fw.appendChild(fctrl);
          pools.append(mw, fw); famPanel.appendChild(pools);
          const rm = el(`<button class="btn ghost block u-mt2">Release familiar (return its WP)</button>`);
          rm.onclick = () => this.mutate((ch) => { const f = ch.state.familiar; ch.state.wp = Math.min(effWpMax(ch), ch.state.wp + (f.wp || 0)); ch.state.familiar = null; });
          famPanel.appendChild(rm);
        }
        panes.magic.appendChild(famPanel);
      }

      // Summons & Companions (Phase 4B)
      const compPanel = el(`<div class="panel${(c.companions || []).length ? "" : " edit-only"}"><h3>Summons &amp; Companions</h3></div>`);
      (c.companions || []).forEach((cp, i) => {
        const row = el(`<div class="comp-row"><div class="comp-info"><b>${esc(cp.name)}</b>${cp.notes ? `<br><span class="stat-line">${esc(cp.notes.length > 90 ? cp.notes.slice(0, 90) + "…" : cp.notes)}</span>` : ""}</div></div>`);
        if (cp.hpMax > 0) {
          const ctrl = el(`<div class="stepper"></div>`);
          const m = el(`<button class="step">−</button>`), v = el(`<span class="vital-val" style="min-width:54px">${cp.hp}/${cp.hpMax}</span>`), p = el(`<button class="step">+</button>`);
          m.onclick = () => this.mutate((ch) => { ch.companions[i].hp = Math.max(0, ch.companions[i].hp - 1); });
          p.onclick = () => this.mutate((ch) => { ch.companions[i].hp = Math.min(ch.companions[i].hpMax, ch.companions[i].hp + 1); });
          ctrl.append(m, v, p); row.appendChild(ctrl);
        }
        const sethp = el(`<button class="step edit-only" title="set max HP">HP</button>`);
        sethp.onclick = async () => { const raw = await promptModal(`Max HP for ${cp.name}?`, { title: "Set max HP", inputType: "number", defaultValue: cp.hpMax || "", okText: "Set" }); if (raw == null) return; const n = parseInt(raw, 10); if (!isNaN(n)) this.mutate((ch) => { ch.companions[i].hpMax = Math.max(0, n); ch.companions[i].hp = Math.max(0, n); }); };
        const rm = el(`<button class="step rm" aria-label="Remove companion">✕</button>`); rm.onclick = () => { let gone; this.mutate((ch) => { gone = ch.companions.splice(i, 1)[0]; }); if (gone) showUndoToast(`Removed ${gone.name}`, () => this.mutate((ch) => { ch.companions.splice(i, 0, gone); })); };
        row.append(sethp, rm);
        compPanel.appendChild(row);
      });
      const addComp = el(`<div class="inv-add edit-only"></div>`);
      const compName = el(`<input type="text" placeholder="Add a summon / companion…">`);
      const compHp = el(`<input type="number" class="wt" min="0" step="1" value="0" title="max HP">`);
      const compBtn = el(`<button class="btn secondary">Add</button>`);
      const doAddComp = () => { const n = compName.value.trim(); if (!n) return; this.addCompanion(n, Math.max(0, Number(compHp.value) || 0), ""); };
      compBtn.onclick = doAddComp; compName.onkeydown = (e) => { if (e.key === "Enter") doAddComp(); };
      addComp.append(compName, compHp, compBtn); compPanel.appendChild(addComp);
      panes.magic.appendChild(compPanel);

      // Inventory + encumbrance (slot-based, rules-accurate)
      const used = encUsed(c), limit = encLimit(c), over = used > limit;
      const invPanel = el(`<div class="panel"><h3>Inventory</h3></div>`);
      const coinTot = (c.inventory.money.gold||0)+(c.inventory.money.silver||0)+(c.inventory.money.copper||0);
      const coinSlots = Math.floor(coinTot / ((DB.currency && DB.currency.coinsPerItem) || 100));
      invPanel.appendChild(el(`<div class="enc-bar"><div class="enc-fill ${over?"over":(limit && used/limit>=0.75?"warn":"")}" style="width:${Math.min(100, limit?used/limit*100:0)}%"></div></div>`));
      const slotsHtml = slotSquares(used, limit); if (slotsHtml) invPanel.appendChild(el(slotsHtml));
      invPanel.appendChild(el(`<p class="stat-line">${used} / ${limit} item slots used${coinSlots?` · ${coinTot} coins → ${coinSlots} slot${coinSlots>1?"s":""}`:""}${over?` · <b class="u-bad">Over-encumbered! Make a STR roll to move.</b>`:""}</p>`));
      if (over) {
        const strBtn = el(`<button class="btn ghost block" style="border-color:var(--bad);color:var(--bad);margin-bottom:10px">⚖ Roll STR to move (over-encumbered)</button>`);
        strBtn.onclick = () => {
          const m = modal("Over-encumbered — STR roll to move");
          const out = el(`<div class="roll-result" role="status" aria-live="polite"></div>`);
          const b = el(`<button class="btn block">Roll d20 ≤ STR ${c.attributes.STR}</button>`);
          b.onclick = () => { b.disabled = true; b.style.opacity = "0.4"; const r = Dice.d(20); const ok = r <= c.attributes.STR; out.innerHTML = `<p class="outcome ${ok?"ok":"bad"}">${r} vs STR ${c.attributes.STR} — ${ok?"You can move this turn / travel the shift.":"You fail to move (no movement this turn / no progress this shift)."}</p>`; };
          m.body.append(el(`<p class="stat-line">While over the encumbrance limit you must succeed a STR roll to move in combat or travel a shift.</p>`), b, out);
        };
        invPanel.appendChild(strBtn);
      }

      const items = c.inventory.items || [];
      // Equip caps: 1 armor + 1 helmet + up to 3 weapons-at-hand (shields count).
      const counts = { armor: 0, helmet: 0, weapon: 0 };
      items.forEach((x) => { if (x.equipped) { const k = classifyItem(x.name); if (counts[k] != null) counts[k]++; } });
      // Equip caps (rules): 1 armor, 1 helmet, up to 3 weapons/shields at hand — all slot-exempt.
      const equipItem = (i, slot) => {
        if (slot === "armor" && counts.armor >= 1) { showToast("You're already wearing armor. Unequip it first.", "error"); return false; }
        if (slot === "helmet" && counts.helmet >= 1) { showToast("You're already wearing a helmet.", "error"); return false; }
        if (slot === "weapon" && counts.weapon >= 3) { showToast("You can keep at most 3 weapons at hand.", "error"); return false; }
        this.mutate((ch) => { const x = ch.inventory.items[i]; x.equipped = true; if (slot === "weapon") { const w = resolveEquippedWeapons([x.name])[0]; if (w && w.durability != null && x.durability == null) x.durability = w.durability; } });
        return true;
      };
      const isPotion = (n) => /\(dose\)|elixir|oil|draught|potion|poison|acid|brew/i.test(n);
      // Item sheet (play layer): everything you can do with one item, in one place.
      const openItem = (i) => {
        const cur = Store.get(this.id); const it = cur && cur.inventory.items[i]; if (!it) return;
        const slot = classifyItem(it.name), wpns = resolveEquippedWeapons([it], true);
        const g = (DB.gear || []).find((x) => normName(x.name) === normName(it.name));
        const arm = slot === "armor" ? resolveArmorItem(it.name) : slot === "helmet" ? resolveHelmetItem(it.name) : null;
        const facts = [];
        wpns.forEach((w) => facts.push(`${esc(w.name)}: ${esc(w.skill || "")} · ${esc(w.damage || "")}${w.str ? ` · STR ${w.str}` : ""}${w.durability != null ? ` · durability ${w.durability}` : ""}`));
        if (arm) facts.push(`Rating ${arm.rating}${arm.effect ? " · " + esc(arm.effect) : ""}`);
        if (g && g.effect) facts.push(esc(g.effect));
        const m = modal(it.name);
        m.body.appendChild(el(`<div class="item-sheet"><span class="is-glyph" aria-hidden="true">${itemGlyph(it.name, "emb is-emb")}</span><p class="ss-tags">${slot ? `<span class="tag">${slot}</span>` : ""}<span class="tag">${it.equipped ? "worn / at hand" : `weight ${it.weight}`}</span></p>${facts.map((f) => `<p class="stat-line is-fact">${f}</p>`).join("")}</div>`));
        const acts = el(`<div class="is-acts"></div>`);
        const act = (label, fn, cls = "btn") => { const b = el(`<button type="button" class="${cls}">${label}</button>`); b.onclick = () => { if (fn() !== false) m.close(); }; acts.appendChild(b); };
        if (!it.damaged) wpns.forEach((w) => act(`⚔ Attack — ${esc(w.name)}`, () => { m.close(); Roller.damage(this.id, w); }));
        if (isPotion(it.name)) act("🧪 Use", () => { m.close(); SpellAutomation.usePotion(this.id, it, i); });
        if (slot) it.equipped ? act("Unequip", () => this.mutate((ch) => { ch.inventory.items[i].equipped = false; }), "btn ghost") : act(slot === "weapon" ? "Take in hand" : "Wear", () => equipItem(i, slot), "btn secondary");
        if (slot === "weapon" && wpns[0] && wpns[0].durability != null) {
          // Durability is a fixed rating (Rulebook p.46): a parried blow that deals more damage
          // damages it, and it can't be used until a Crafting repair.
          if (it.damaged) {
            m.body.appendChild(el(`<p class="notice u-bd-bad">💥 Damaged — can't be used until repaired.</p>`));
            act("🔧 Repair (Crafting roll)", () => { m.close(); Roller.skill(this.id, "Crafting", { onRoll: (ok) => { if (ok) this.mutate((ch) => { const x = ch.inventory.items[i]; if (x) delete x.damaged; }); } }); }, "btn secondary");
          } else act("Mark damaged", () => this.mutate((ch) => { ch.inventory.items[i].damaged = true; }), "btn ghost");
        }
        act("Remove", () => { let gone; this.mutate((ch) => { gone = ch.inventory.items.splice(i, 1)[0]; }); if (gone) showUndoToast(`Removed ${gone.name}`, () => this.mutate((ch) => { ch.inventory.items.splice(i, 0, gone); })); }, "btn danger-ghost");
        m.body.appendChild(acts);
      };
      const itemRow = (it, i, isEquipped) => {
        const line = el(`<div class="inv-row${(classifyItem(it.name) || resolveEquippedWeapons([it]).length || /\(dose\)|elixir|oil|draught|potion|poison|acid|brew/i.test(it.name)) ? " multi" : ""}"><span class="inv-name">${itemGlyph(it.name, "emb inv-glyph")}${esc(it.name)}</span><span class="inv-ctrl"></span></div>`);
        const row = line.querySelector(".inv-ctrl"); // controls cluster (wraps as one unit)
        const slot = classifyItem(it.name);
        const wpns = resolveEquippedWeapons([it], true);
        if (!it.damaged) wpns.forEach((wpn) => {
          const dmg = el(`<button class="step dmg" title="roll attack / damage (${esc(wpn.name)})" aria-label="Roll attack or damage with ${esc(wpn.name)}">⚔ ${wpns.length > 1 ? esc(wpn.name) : ""}</button>`);
          dmg.onclick = () => Roller.damage(this.id, wpn);
          row.appendChild(dmg);
        });
        if (it.damaged) row.appendChild(el(`<span class="tag u-bad" title="can't be used until repaired (Crafting)">💥 damaged</span>`));
        // Equip / unequip control (only for equippable items).
        if (slot) {
          if (isEquipped) {
            const un = el(`<button class="step" style="width:auto;padding:0 8px" title="unequip">Unequip</button>`);
            un.onclick = () => this.mutate((ch) => { ch.inventory.items[i].equipped = false; });
            row.append(el(`<span class="tag">${slot}</span>`), un);
          } else {
            const eq = el(`<button class="step" style="width:auto;padding:0 8px" title="equip (exempt from encumbrance)">Equip</button>`);
            eq.onclick = () => equipItem(i, slot);
            row.append(el(`<span class="tag" style="opacity:0.55">${slot}</span>`), eq);
          }
        }
        if (!isEquipped) {
          const wt = el(`<input type="number" class="wt" min="0" step="1" value="${it.weight}" aria-label="Weight of ${esc(it.name)}">`);
          wt.onchange = () => this.mutate((ch) => { ch.inventory.items[i].weight = Math.max(0, Number(wt.value)||0); });
          const chip = el(`<button type="button" class="wt-chip" title="Tap to edit weight" aria-label="Weight ${it.weight} — tap to edit"><span class="stat-line">wt</span> ${it.weight}</button>`);
          chip.onclick = () => { chip.replaceWith(wt); wt.focus(); wt.select(); };
          wt.onblur = () => { if (wt.isConnected && String(it.weight) === wt.value) wt.replaceWith(chip); };
          row.append(chip);
        }
        if (it.name.match(/\(dose\)|elixir|oil|draught|potion|poison|acid|brew/i)) {
          const useBtn = el(`<button class="step" style="width:auto;padding:0 6px;border-color:var(--ok);color:var(--ok)" title="consume potion/brew">🧪 Use</button>`);
          useBtn.onclick = () => SpellAutomation.usePotion(this.id, it, i);
          row.append(useBtn);
        }
        const rm = el(`<button class="step rm" aria-label="Remove ${esc(it.name)}">✕</button>`);
        rm.onclick = () => { let gone; this.mutate((ch) => { gone = ch.inventory.items.splice(i, 1)[0]; }); if (gone) showUndoToast(`Removed ${gone.name}`, () => this.mutate((ch) => { ch.inventory.items.splice(i, 0, gone); })); };
        row.append(rm);
        return line;
      };

      const equippedIdx = items.map((it, i) => ({ it, i })).filter((x) => x.it.equipped);
      const carriedIdx = items.map((it, i) => ({ it, i })).filter((x) => !x.it.equipped);
      if (edit) {
        if (equippedIdx.length) {
          invPanel.appendChild(el(`<p class="stat-line inv-sub" style="margin:6px 0 2px"><b>Equipped</b> <span class="rl-count">${equippedIdx.length}</span> <span class="stat-line">(armor · helmet · up to 3 weapons-at-hand — no encumbrance)</span></p>`));
          equippedIdx.forEach(({ it, i }) => invPanel.appendChild(itemRow(it, i, true)));
        }
        invPanel.appendChild(el(`<p class="stat-line inv-sub" style="margin:8px 0 2px"><b>Carried</b> <span class="rl-count">${carriedIdx.length}</span></p>`));
        const itemList = el(`<div></div>`);
        carriedIdx.forEach(({ it, i }) => itemList.appendChild(itemRow(it, i, false)));
        if (!carriedIdx.length) { itemList.appendChild(el(`<div class="empty-illo">${illo("sack")}</div>`)); itemList.appendChild(el(`<p class="stat-line empty-note">No carried items.</p>`)); }
        invPanel.appendChild(itemList);
        const addRow = el(`<div class="inv-add"></div>`);
        const addName = el(`<input type="text" placeholder="Add an item…">`);
        const addWt = el(`<input type="number" class="wt" min="0" step="1" value="1" title="weight">`);
        const addBtn = el(`<button class="btn secondary">Add</button>`);
        const doAdd = () => { const name = addName.value.trim(); if (!name) return; this.mutate((ch) => ch.inventory.items.push({ name, weight: Math.max(0, Number(addWt.value)||0), equipped: false })); };
        addBtn.onclick = doAdd; addName.onkeydown = (e) => { if (e.key === "Enter") doAdd(); };
        addRow.append(addName, addWt, addBtn); invPanel.appendChild(addRow);
      } else {
        // Paper doll: what you wear and hold (slot-exempt), then the backpack.
        const of = (k) => equippedIdx.filter((x) => classifyItem(x.it.name) === k);
        const slotBtn = (x, label, kind) => x
          ? `<button type="button" class="doll-slot filled" data-i="${x.i}">${itemGlyph(x.it.name, "emb ds-emb")}<b>${esc(x.it.name)}</b><small>${label}</small></button>`
          : `<button type="button" class="doll-slot empty" data-kind="${kind}"><span class="ds-plus" aria-hidden="true">+</span><small>${label}</small></button>`;
        const hands = of("weapon");
        const doll = el(`<div class="doll"><div class="doll-col">${slotBtn(of("helmet")[0], "Head", "helmet")}${slotBtn(of("armor")[0], "Body", "armor")}</div><div class="doll-mid">${DOLL}</div><div class="doll-col">${[0, 1, 2].map((k) => slotBtn(hands[k], "Hand", "weapon")).join("")}</div></div>`);
        doll.querySelectorAll(".doll-slot.filled").forEach((b) => { b.onclick = () => openItem(+b.dataset.i); });
        doll.querySelectorAll(".doll-slot.empty").forEach((b) => { b.onclick = () => {
          const kind = b.dataset.kind; const opts = carriedIdx.filter((x) => classifyItem(x.it.name) === kind);
          if (!opts.length) { showToast(kind === "weapon" ? "No weapon or shield in your pack." : `No ${kind} in your pack.`); return; }
          if (opts.length === 1) { equipItem(opts[0].i, kind); return; }
          const m = modal(kind === "weapon" ? "Take in hand" : "Wear"); const l = el(`<div class="bp-grid"></div>`);
          opts.forEach((x) => { const t = el(`<button type="button" class="bp-tile">${itemGlyph(x.it.name, "emb bp-emb")}<span class="bp-name">${esc(x.it.name)}</span></button>`); t.onclick = () => { if (equipItem(x.i, kind)) m.close(); }; l.appendChild(t); });
          m.body.appendChild(l);
        }; });
        invPanel.appendChild(doll);
        invPanel.appendChild(el(`<p class="inv-sub bp-head"><b>Backpack</b> <span class="rl-count">${carriedIdx.length}</span></p>`));
        const grid = el(`<div class="bp-grid"></div>`);
        carriedIdx.forEach(({ it, i }) => {
          const w = Math.ceil(Number(it.weight) || 0);
          const t = el(`<button type="button" class="bp-tile inv-name${w === 0 ? " tiny" : ""}" aria-label="${esc(it.name)}, weight ${it.weight}">${itemGlyph(it.name, "emb inv-glyph bp-emb")}<span class="bp-name">${esc(it.name)}</span><span class="bp-wt" aria-hidden="true">${w > 4 ? `<i></i>×${w}` : "<i></i>".repeat(w)}</span></button>`);
          t.onclick = () => openItem(i);
          grid.appendChild(t);
        });
        if (!carriedIdx.length) grid.appendChild(el(`<div class="empty-illo">${illo("sack")}</div>`));
        invPanel.appendChild(grid);
      }

      // Tiny items + mementos
      if ((c.inventory.tiny||[]).length) invPanel.appendChild(el(`<p class="stat-line"><b>Tiny items:</b> ${c.inventory.tiny.map((t)=>esc(t.name)).join(", ")}</p>`));
      if ((c.inventory.mementos||[]).length) invPanel.appendChild(el(`<p class="stat-line mark-line">${emblem("glyph", "locket", "emb mark-glyph")}<span><b>Memento:</b> ${c.inventory.mementos.map(esc).join("; ")}</span></p>`));

      // Money
      const money = el(`<div class="money"></div>`);
      ["gold","silver","copper"].forEach((coin) => {
        const box = el(`<div class="coin">${coinStack(c.inventory.money[coin], coin)}<div class="coin-label"><i class="coin-disc ${coin}" aria-hidden="true"></i>${coin}</div></div>`);
        const ctrl = el(`<div class="stepper"></div>`);
        const m = el(`<button class="step" type="button" aria-label="Remove a ${coin} coin">−</button>`), v = el(`<span class="vital-val">${c.inventory.money[coin]}</span>`), p = el(`<button class="step" type="button" aria-label="Add a ${coin} coin">+</button>`);
        m.onclick = () => this.mutate((ch) => { ch.inventory.money[coin] = Math.max(0, ch.inventory.money[coin] - 1); });
        p.onclick = () => this.mutate((ch) => { ch.inventory.money[coin] = ch.inventory.money[coin] + 1; });
        ctrl.append(m, v, p); box.appendChild(ctrl); money.appendChild(box);
      });
      invPanel.appendChild(el(`<h3 class="u-mt35">Money</h3>`)); invPanel.appendChild(money);
      panes.gear.appendChild(invPanel);

      // Flavor + notes
      const flav = el(`<div class="panel"><h3>Character</h3>
        ${(!edit && c.identity.appearance)?`<p class="stat-line mark-line">${emblem("glyph", "frame", "emb mark-glyph")}<span><b>Appearance:</b> ${esc(c.identity.appearance)}</span></p>`:""}
        ${c.identity.weakness?`<p class="stat-line mark-line">${emblem("glyph", "chain", "emb mark-glyph")}<span><b>Weakness:</b> ${esc(c.identity.weakness)}</span></p>`:""}</div>`);
      // Editable identity (name / appearance / memento) — the promised "rename & adjust".
      if (edit) {
        const idField = (label, key, ph, rows) => {
          // Textareas (even single-row) respect their CSS width; <input> reports an
          // unshrinkable scrollWidth on narrow screens, so use textarea throughout.
          const f = el(`<div class="form-field"><label>${label}</label></div>`);
          const inp = el(`<textarea rows="${rows}" placeholder="${esc(ph)}" style="resize:vertical"></textarea>`);
          inp.value = c.identity[key] || "";
          if (key === "name") inp.onchange = () => { const v = inp.value.replace(/\s+/g, " ").trim(); if (v) this.mutate((ch) => { ch.identity.name = v; }); }; // re-render updates the header
          else inp.oninput = () => Store.update(this.id, (ch) => { ch.identity[key] = inp.value; }); // save without re-render
          f.appendChild(inp); return f;
        };
        flav.appendChild(idField("Name", "name", "Hero name", 1));
        flav.appendChild(idField("Appearance", "appearance", "A few distinctive details", 2));
        flav.appendChild(idField("Memento", "memento", "A meaningful keepsake", 1));
      }
      // Overcome Weakness / re-choose after cooldown.
      if (c.identity.weakness) {
        const owBtn = el(`<button class="btn ghost u-bd-accent ow-btn">⚡ Overcome Weakness (+2 marks)</button>`);
        owBtn.onclick = () => this.overcomeWeakness();
        flav.appendChild(owBtn);
      } else if (c.state.weaknessCooldown) {
        flav.appendChild(el(`<p class="stat-line"><i>Weakness overcome — play ${c.state.weaknessCooldown === "next" ? "this" : "the next"} full session without one, then choose a new one.</i></p>`));
      } else if (edit) {
        const wkRow = el(`<div class="inv-add"></div>`);
        const wkIn = el(`<input type="text" placeholder="Choose a new weakness…">`);
        const wkBtn = el(`<button class="btn secondary">Set</button>`);
        const doWk = () => { const v = wkIn.value.trim(); if (!v) return; this.mutate((ch) => { ch.identity.weakness = v; }); };
        wkBtn.onclick = doWk; wkIn.onkeydown = (e) => { if (e.key === "Enter") doWk(); };
        wkRow.append(wkIn, wkBtn); flav.appendChild(wkRow);
      }
      const notesField = el(`<div class="form-field"><label>Notes / Journal</label></div>`);
      const notes = el(`<textarea rows="4" class="ruled" placeholder="Session notes, threads, loot…"></textarea>`);
      notes.value = c.notes || "";
      notes.oninput = () => { if (canEdit) Store.update(this.id, (ch) => { ch.notes = notes.value; }); }; // save without re-render
      notesField.appendChild(notes); flav.appendChild(notesField); panes.story.appendChild(flav);

      if (canEdit && edit) {
        if (inPartyCamp) {
          const inParty = c.campaignId === Sync.campaign.id;
          const partyBtn = el(`<button class="btn secondary block u-mt35">${inParty ? "🛡️ Remove from Party Campaign" : "⚡ Add to Party Campaign"}</button>`);
          partyBtn.onclick = () => { Store.toggleParty(this.id); this.render(); };
          panes.story.appendChild(partyBtn);
        }
        // Delete
        const printBtn = el(`<button class="btn ghost block no-print u-mt35">🖨 Print sheet</button>`);
        printBtn.onclick = () => window.print();
        panes.story.appendChild(printBtn);
        const del = el(`<button class="btn danger-ghost block u-mt15">Delete hero</button>`);
        del.onclick = async () => { if (await confirmModal("Delete " + c.identity.name + "? This cannot be undone.", { title: "Delete hero", okText: "Delete", danger: true })) { window.activeCharacterId = null; Store.remove(this.id); Router.go("home"); } };
        panes.story.appendChild(del);
      } else if (!canEdit) {
        notes.readOnly = true;
        root.querySelectorAll("input").forEach(inp => inp.disabled = true);
        root.addEventListener("click", (e) => {
          if (e.target.id === "sheet-back" || e.target.closest("#sheet-back, .tabs, .seg, .more-btn, summary")) return;
          e.stopPropagation();
          e.preventDefault();
          this.toast("🔒 Read-Only: You cannot roll or edit another player's hero.");
        }, true);
      }

      // Mount, preserving scroll across re-renders
      const y = window.scrollY;
      const s = $("#screen"); s.innerHTML = ""; s.dataset.route = "sheet"; s.dataset.botRoute = "sheet";
      if (this._fresh) { root.classList.add("screen-in"); this._fresh = false; }
      s.appendChild(root); window.scrollTo(0, y);
      root.querySelector("#sheet-back").onclick = () => { window.activeCharacterId = null; Router.go("home"); };
      this.applyClamps(root);
      Action.update();
      Coach.maybe();
    },

    // Long ability/spell texts collapse to two lines with a "More" toggle
    // (measured after mount, per visible pane, so only real overflow gets one).
    applyClamps(root) {
      const run = () => root.querySelectorAll(".tab-panel:not([hidden]) .clampable:not([data-clamped])").forEach((t) => {
        if (!t.textContent || t.textContent.length < 120) { t.dataset.clamped = "0"; return; }
        t.classList.add("clamp");
        if (t.scrollHeight <= t.clientHeight + 2) { t.classList.remove("clamp"); t.dataset.clamped = "0"; return; }
        t.dataset.clamped = "1";
        const more = el(`<button type="button" class="more-btn" aria-expanded="false">More</button>`);
        more.onclick = (e) => { e.stopPropagation(); const open = t.classList.toggle("clamp"); more.textContent = open ? "More" : "Less"; more.setAttribute("aria-expanded", open ? "false" : "true"); };
        t.after(more);
      });
      run();
      root.querySelectorAll(".tabs .tab").forEach((b) => b.addEventListener("click", () => requestAnimationFrame(run)));
    }
  };

  /* =================================================================
   * Combat-round helper (Phase 4) — local initiative tracker
   * ================================================================= */
