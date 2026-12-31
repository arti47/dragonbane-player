/* roller.js — Dragonbane Player (ES module split of the former app.js IIFE).
   See CLAUDE.md §5 for the module map. */
import { Table } from './table.js';
import { $, CONDITION_BY_MISHAP, DB, Dice, MISHAPS, el, esc, gloss, glossLine } from './core.js';
import { ghostTap, modal, showToast } from './ui.js';
import { d20Svg, dieFaces, emblem, momentArt } from './graphics.js';
import { icon } from './icons.js';
import { resolveCanonicalSpell, resolveEquippedWeapons } from './rules.js';
import { applyFearResult, applyInvoluntaryConditionTo, armorBanedSkills, damageHero, effWpMax, heroArmor, equippedArmor, equippedHelmet, normalizeInventory } from './derived.js';
import { Magic, Settings } from './settings.js';
import { Store } from './store.js';
import { SpellAutomation } from './spell-automation.js';
import { Sheet } from './sheet.js';
import { Combat } from './combat.js';
import { Adventure } from './adventure.js';

export const Roller = {
    // Roll a d20 honoring a net boon/bane (+ = boon → take lowest; − = bane → take
    // highest). Boons/banes stack: each net step adds a die, so |net| = 2 rolls
    // 3d20 and keeps the best/worst (boons/banes already cancel one-for-one in net).
    d20net(net) {
      const dice = Array.from({ length: 1 + Math.abs(net) }, () => Dice.d(20));
      const used = net > 0 ? Math.min(...dice) : net < 0 ? Math.max(...dice) : dice[0];
      return { dice, used };
    },
    // Dice flourish: a d20 "stage" at the top of a result — the kept die tumbles in,
    // the stage washes green/red, Dragon glows gold, Demon shakes; plus a haptic
    // buzz where supported. Purely visual: the result text below is unchanged.
    // opts.next: false when the dialog already has its own way on (a hit's Roll Damage button).
    stage(out, used, target, success, dragon, demon, opts = {}) {
      if (!out) return;
      const kind = dragon ? "dragon" : demon ? "demon" : success ? "ok" : "bad";
      const st = el(`<div class="roll-stage ${success ? "ok" : "bad"} ${kind}" aria-hidden="true" data-bot="roll-result" data-bot-roll="${used}" data-bot-target="${esc(String(target ?? ""))}" data-bot-outcome="${kind}" data-bot-dice="${[...out.querySelectorAll(".dice-faces .die")].map((d) => d.textContent.trim()).join(",")}">${momentArt(kind)}<div class="d20 tumble">${d20Svg()}<span class="d20-n">${used}</span></div>${target != null ? `<div class="roll-vs">vs ${target}</div>` : ""}</div>`);
      const faces = out.querySelector(".dice-faces");
      if (faces) { if (faces.children.length > 1) { faces.classList.add("roll-dice-row"); st.appendChild(faces); } else faces.remove(); }
      out.insertBefore(st, out.firstChild);
      const bar = (out.closest(".modal-card") || document).querySelector(".t-bar");
      if (bar) { bar.querySelectorAll(".tb-c").forEach((c) => c.classList.toggle("hit", +c.dataset.n === used)); bar.classList.add("rolled", success ? "is-ok" : "is-bad"); }
      const why = Table.explain(used, target, success, dragon, demon, opts.foe ? esc(opts.foe) : null);
      if (why) st.after(el(`<p class="roll-why">${why}</p>`));
      try { if (navigator.vibrate) navigator.vibrate(dragon ? [30, 40, 70] : demon ? [90, 50, 90] : success ? 18 : [12, 40, 12]); } catch (_) {}
      // Show the result: with large text it can sit below the fold (the way on is right under it).
      requestAnimationFrame(() => { try { st.scrollIntoView({ block: "start" }); } catch (_) {} });
      if (opts.next !== false) this.nextStep(out);
      this.plainWords(out.closest(".modal-card"));
    },
    // After a result: one clear way on. The roll is already written into the story; say so, and
    // offer Continue (closes the dialog) — from outside the story, "Continue the story →" goes there.
    // Pushing, resolving a failure or rolling damage stay as the other choices; ✕ still just closes.
    nextStep(out) {
      const card = out && out.closest(".modal-card"); if (!card) return;
      card.querySelectorAll(".roll-next, .roll-after").forEach((n) => n.remove());
      // Damage to apply first: Apply is the next step; Continue follows once it's done.
      const apply = out.querySelector("[data-bot=apply-damage]");
      if (apply && !apply.disabled) { apply.addEventListener("click", () => setTimeout(() => this.nextStep(out), 0), { once: true }); requestAnimationFrame(() => { try { apply.scrollIntoView({ block: "center" }); } catch (_) {} }); return; }
      const route = (document.getElementById("screen") || {}).dataset?.route || "";
      let touring = false; try { const c = localStorage.getItem("dragonbane.coach"); touring = c != null && c !== "done"; } catch (_) {}
      const toStory = !touring && !["adventure", "story", "party", "gm"].includes(route);
      const wrap = el(`<div class="roll-next"><p class="rn-saved">${window.__practiceRoll ? "Practice roll — not written into your story" : `${icon("check", "ic")} Written into your story`}</p><button type="button" class="btn block rn-go" data-bot="roll-continue">${toStory ? "Continue the story →" : "Continue"}</button></div>`);
      // In a scene: say what happens next (it becomes the scene's Now: line). A Dragon or Demon in
      // Solo offers the official solo twist table (D6) for the extra good or bad turn. Both optional.
      const after = this.afterBox(out);
      const shownAt = performance.now();
      wrap.querySelector(".rn-go").onclick = (e) => {
        if (ghostTap(shownAt, e)) return;   // the second half of a double tap on Roll isn't a Continue
        const what = after && after.querySelector("[data-bot=roll-what]");
        if (what && what.value.trim()) Adventure.setMoment(what.value);
        const x = card.querySelector("[data-bot=modal-close]"); if (x) x.click();
        if (toStory) document.dispatchEvent(new CustomEvent("db:go", { detail: "adventure" }));
      };
      // Right after the outcome: a screen reader hears the result, then Continue, then the other choices.
      // (Sticky: on a short screen it stays pinned to the bottom of the dialog.)
      const outs = out.querySelectorAll(".outcome");
      // A failed roll that can be pushed: the push choice comes first (order of use), then Continue.
      const pws = out.querySelectorAll(".push-wrap");
      const canPush = !!out.querySelector("[data-bot=push]");
      if (canPush) wrap.querySelector(".rn-go").textContent = toStory ? "Continue without pushing →" : "Continue without pushing";
      const anchor = (apply && apply.parentElement) || (canPush && pws.length ? pws[pws.length - 1] : null) || outs[outs.length - 1] || out.querySelector(".roll-why") || out.querySelector(".roll-stage");
      if (anchor) anchor.after(wrap); else (card.querySelector(".modal-body") || card).appendChild(wrap);
      if (after) wrap.before(after);
    },
    afterBox(out) {
      let sc = null; try { const st = Adventure.load(); sc = Adventure.scene(st); } catch (_) {}
      if (!sc || !Adventure.canRun()) return null;
      const kind = out.querySelector(".roll-stage")?.dataset.botOutcome || "";
      const box = el(`<div class="roll-after"><label class="stat-line" for="roll-what-${Date.now()}">So what happens? <small>(optional)</small></label></div>`);
      const ta = el(`<textarea data-bot="roll-what" rows="2" class="u-w100-mt1" title="It becomes the scene's Now: line" placeholder="${kind === "ok" || kind === "dragon" ? "e.g. I slip past the guards and reach the stairs" : "e.g. A guard turns — I freeze in the shadows"}"></textarea>`);
      ta.id = box.querySelector("label").htmlFor; box.appendChild(Adventure.spark(ta, "roll-what-spark"));
      const tw = typeof DRAGONBANE_SOLO !== "undefined" ? DRAGONBANE_SOLO.dragonDemonEffects : null;
      if ((kind === "dragon" || kind === "demon") && Settings.soloMode() && tw && tw.length) {
        const name = kind === "dragon" ? "Dragon" : "Demon";
        const b = el(`<button type="button" class="btn ghost u-mt1only" data-bot="roll-twist">${kind === "dragon" ? "🐉" : "😈"} Roll a ${name} twist — what extra ${kind === "dragon" ? "good" : "bad"} happens?</button>`);
        b.onclick = () => {
          const n = Dice.d(6); const row = tw.find((r) => r.d6 === n) || tw[0]; const text = row[kind];
          b.replaceWith(el(`<p class="roll-twist-out" data-bot="roll-twist-out"><b>${name} twist (D6: ${n}):</b> ${esc(text)}</p>`));
          Adventure.post({ kind: "twist", text: `${name} twist: ${text}`, mech: `Solo twist table · D6 ${n}` });
          if (!ta.value.trim()) ta.placeholder = "Say how that happens…";
        };
        box.appendChild(b);
      }
      return box;
    },
    netLabel(net) { return net > 0 ? `Boon ×${net}` : net < 0 ? `Bane ×${-net}` : "Even"; },
    // ---- Dice table (presentation only) ----
    // The dice you will throw: 1 + |net| d20s (boons keep the lowest, banes the highest).
    tray(net) {
      const n = 1 + Math.abs(net), kind = net > 0 ? "boon" : net < 0 ? "bane" : "even";
      const keep = net > 0 ? "keep lowest" : net < 0 ? "keep highest" : "one die";
      return `<span class="dt-tray ${kind}" aria-hidden="true">${Array.from({ length: Math.min(n, 5) }, () => `<span class="dt-die">${d20Svg()}</span>`).join("")}</span><span class="nl-t">${this.netLabel(net)}</span><span class="nl-k">${keep}</span>`;
    },
    setNet(lbl, net) { lbl.innerHTML = this.tray(net); lbl.className = `net-lbl dt-net ${net > 0 ? "boon" : net < 0 ? "bane" : ""}`; },
    // Bane / Boon buttons around the tray (same −/+ maths as before, clearer words).
    netButtons(minus, plus) {
      minus.classList.add("dt-bane"); plus.classList.add("dt-boon"); minus.dataset.bot = "bane"; plus.dataset.bot = "boon";
      minus.innerHTML = `<span aria-hidden="true">+</span> Bane`; plus.innerHTML = `<span aria-hidden="true">+</span> Boon`;
      minus.setAttribute("aria-label", "Add a bane (or remove a boon)"); plus.setAttribute("aria-label", "Add a boon (or remove a bane)");
    },
    // The 1–20 strip: ≤ target succeeds, 1 is a Dragon, 20 a Demon. stage() marks the roll.
    targetBar(target, label) {
      const t = Math.max(0, Math.min(20, target | 0));
      let cells = "";
      for (let i = 1; i <= 20; i++) cells += `<i class="tb-c${i <= t ? " ok" : ""}${i === 1 ? " dragon" : ""}${i === 20 ? " demon" : ""}" data-n="${i}"></i>`;
      return `<div class="t-bar" role="img" aria-label="Succeed on ${t} or lower out of 20"><div class="tb-cells" style="--t:${t}">${cells}</div><div class="tb-lbl"><span>1</span><b>Roll ${t} or less${label ? ` · ${esc(label)}` : ""}</b><span>20</span></div></div>`;
    },
    // Dress a roll dialog as the dice table: full-height on phones, a big d20 on the Roll button.
    diceTable(m, goBtn) {
      const card = m.body.parentElement; if (card) card.classList.add("dice-modal");
      if (goBtn) goBtn.dataset.bot = "roll-go";
      if (goBtn && !goBtn.querySelector(".rg-die")) goBtn.insertAdjacentHTML("afterbegin", `<span class="rg-die" aria-hidden="true">${d20Svg()}</span>`);
      // New players: the game words on this dialog in plain language (kept up to date as results appear).
      setTimeout(() => this.plainWords(card), 0);
      if (card && !card._plainObs) { let t = 0; card._plainObs = new MutationObserver((ms) => { if (ms.every((m) => [...m.addedNodes, ...m.removedNodes].every((n) => n.classList && n.classList.contains("plain-words")))) return; clearTimeout(t); t = setTimeout(() => this.plainWords(card), 60); }); card._plainObs.observe(card, { childList: true, subtree: true }); }
    },
    // One "plain words" line per roll dialog for New players, naming only the game words on it now.
    plainWords(card) {
      if (!card) return;
      const old = card.querySelector(".plain-words");
      const text = " " + (card.innerText || "").replace(old ? old.innerText : "", "") + " ";
      const keys = ["d20", "bane", "boon", "push", "wp", "hp", "d6", "pl"].filter((k) => new RegExp(`(^|[^a-z])${k}([^a-z]|$)`, "i").test(text));
      if (old && old.dataset.k === keys.join()) return;
      if (old) old.remove();
      if (!keys.length) return;
      const row = (card.querySelector(".dt-net") || {}).parentElement || card.querySelector(".roll-go") || card.querySelector(".modal-body > *");
      if (row && row.parentElement) { row.insertAdjacentHTML("afterend", glossLine(keys)); const n = card.querySelector(".plain-words"); if (n) n.dataset.k = keys.join(); }
    },
    refresh(charId) {
      // Only re-render the character sheet when it is actually the mounted
      // screen (window.activeCharacterId tracks the open sheet). Otherwise — e.g.
      // when casting from the Combat tracker — re-render combat for the vitals,
      // never replace the current screen with the sheet (that hijacked the view).
      if (Sheet.id === charId && window.activeCharacterId === charId) { Sheet.render(); return; }
      const active = document.querySelector("#app-nav button.active");
      if (active && active.dataset.route === "party" && typeof Combat !== "undefined") Combat.rerender();
    },

    // ---- Skill roll ----
    skill(charId, name, opts = {}) {
      const c = Store.get(charId); if (!c) return;
      if (((c.state.deathRolls || {}).failures || 0) >= 3) { showToast(`${c.identity.name} has died — make a new hero to carry on.`, "warn"); return; }
      const sk = c.skills[name];
      const condBane = !!(DB.conditions || []).find((cn) => cn.attribute === sk.attribute && c.state.conditions[cn.key]);
      const armorBane = armorBanedSkills(c).has(name);
      let net = (condBane ? -1 : 0) + (armorBane ? -1 : 0);
      const m = modal(`Roll: ${name}`);
      const head = el(`<div class="dt-head">${this.targetBar(sk.level, sk.attribute)}${condBane || armorBane ? `<p class="stat-line dt-why">${condBane ? `<span class="u-bad">${sk.attribute} condition → bane</span>` : ""}${condBane && armorBane ? " · " : ""}${armorBane ? `<span class="u-bad">worn armor → bane</span>` : ""}</p>` : ""}</div>`);
      const ctl = el(`<div class="roll-ctl dt-ctl"></div>`);
      const lbl = el(`<span class="net-lbl"></span>`);
      const minus = el(`<button class="step">−</button>`), plus = el(`<button class="step">+</button>`);
      this.netButtons(minus, plus); this.setNet(lbl, net);
      minus.onclick = () => { net--; this.setNet(lbl, net); };
      plus.onclick = () => { net++; this.setNet(lbl, net); };
      ctl.append(minus, lbl, plus);
      const rollBtn = el(`<button class="btn block roll-go u-mt3">Roll d20</button>`);
      this.diceTable(m, rollBtn);
      const result = el(`<div class="roll-result" role="status" aria-live="polite"></div>`);
      const doRoll = (pushedCondition) => {
        if (!pushedCondition) {
          rollBtn.disabled = true; rollBtn.style.opacity = "0.4"; rollBtn.style.cursor = "not-allowed";
          minus.disabled = true; plus.disabled = true;
        }
        const r = this.d20net(net);
        const dragon = r.used === 1, demon = r.used === 20;
        const success = r.used <= sk.level;
        const practice = !!window.__practiceRoll;   // the tour's practice roll: no advancement mark
        if ((dragon || demon) && !practice) Store.update(charId, (ch) => { ch.skills[name].mark = true; });
        let html = `<div class="dice-faces">${r.dice.map((d) => `<span class="die ${d === r.used ? "used" : ""}">${d}</span>`).join("")}</div>`;
        html += `<p class="outcome ${success ? "ok" : "bad"}">${dragon ? "🐉 DRAGON — critical success!" : demon ? "👹 DEMON — critical failure!" : success ? "Success" : "Failure"}</p>`;
        if ((dragon || demon) && !practice) html += `<p class="stat-line">Advancement mark added to ${esc(name)}.</p>`;
        if (pushedCondition) html += `<p class="stat-line">Pushed — <b>${esc(pushedCondition)}</b>.</p>`;
        result.innerHTML = html;
        this.stage(result, r.used, sk.level, success, dragon, demon);
        Table.logRoll({ charId, kind: "skill", label: name, target: sk.level, roll: r.used, success, dragon, demon, pushed: pushedCondition });
        // Offer push if failed and not a demon (pushing is always allowed; the
        // cost is a chosen condition, or the overflow penalty when all six held).
        const curChar = Store.get(charId) || c;
        const curConds = curChar?.state?.conditions || {};
        const remaining = (DB.conditions || []).filter((cn) => !curConds[cn.key]);
        const hasSS = curChar?.abilities?.some((a) => a.name === "Sole Survivor") && (curChar?.state?.wp || 0) >= 3;
        if (!success && !demon && !pushedCondition) {
          const pushWrap = el(`<div class="push-wrap"><p class="stat-line">${gloss("push", "Push")} the roll? Choose a condition to suffer, then re-roll:</p></div>`);
          const cw = el(`<div class="chip-wrap"></div>`);
          remaining.forEach((cn) => {
            const chip = el(`<button class="skill-chip push-cond" data-bot="push" data-bot-cond="${cn.key}">${emblem("cond", cn.key, "emb push-emb")}${esc(cn.name)} <span class="stat-line">${cn.attribute}</span></button>`);
            chip.onclick = () => { Store.update(charId, (ch) => { ch.state.conditions[cn.key] = true; }); this.refresh(charId); doRoll("gained " + cn.name); };
            cw.appendChild(chip);
          });
          if (hasSS) {
            const chip = el(`<button class="skill-chip u-bd-accent">💫 Sole Survivor <span class="stat-line">−3 WP</span></button>`);
            chip.onclick = () => { Store.update(charId, (ch) => { ch.state.wp -= 3; }); this.refresh(charId); doRoll("Sole Survivor (−3 WP)"); };
            cw.appendChild(chip);
          }
          if (!remaining.length) {
            pushWrap.querySelector("p").textContent = hasSS
              ? "All six conditions held — only Sole Survivor lets you push:"
              : "All six conditions held — you cannot push this roll.";
          }
          pushWrap.appendChild(cw); result.appendChild(pushWrap);
        }
        // Resolving failures (official solo procedure): two costs, a D6 picks one.
        const rf = typeof DRAGONBANE_SOLO !== "undefined" && DRAGONBANE_SOLO.resolvingFailures;
        if (!success && !pushedCondition && Settings.soloMode() && rf) {
          const ffWrap = el(`<div class="push-wrap" style="margin-top:8px;border-top:1px dashed var(--line);padding-top:8px"></div>`);
          const ffA = el(`<input class="input" placeholder="What goes wrong? (1–3) e.g. you drop your torch" aria-label="First cost (1 to 3)" data-bot="fail-cost-a">`), ffB = el(`<input class="input" placeholder="Or what? (4–6) e.g. a guard hears you" aria-label="Second cost (4 to 6)" data-bot="fail-cost-b">`);
          const ffBtn = el(`<button class="btn ghost u-bd-accent" data-bot="fail-forward" disabled>🎲 Resolve the failure (D6)</button>`);
          const ffOut = el(`<div class="u-mt15"></div>`);
          // Both costs first: the die picks one of them.
          const ready = () => { ffBtn.disabled = !(ffA.value.trim() && ffB.value.trim()); };
          ffA.oninput = ready; ffB.oninput = ready;
          ffBtn.onclick = () => {
            if (ffBtn.disabled) return;
            const r = Dice.d(rf.die); const first = r <= rf.firstUpTo; const txt = (first ? ffA : ffB).value.trim();
            ffOut.innerHTML = `<p class="outcome bad" style="border-left:3px solid var(--accent);padding-left:8px">D${rf.die} = ${r}: ${esc(txt)}</p>`;
            ffBtn.disabled = true; ffA.disabled = true; ffB.disabled = true; ffA.oninput = ffB.oninput = null;
            window.dispatchEvent(new CustomEvent("adv:line", { detail: { kind: "note", text: `The failure costs ${c.identity.name || "the hero"}: ${txt}.`, mech: `${name} failed · D${rf.die} = ${r}`, hero: c.identity.name } }));
          };
          ffWrap.append(el(`<p class="stat-line u-m0"><b>Optional, playing alone:</b> ${esc(rf.text)}</p>`), el(glossLine(["d6"])), ffA, ffB, ffBtn, ffOut); result.appendChild(ffWrap);
        }
        // Continue goes after the push choice and the solo failure costs (order of use).
        if (!success && !pushedCondition && result.querySelector(".push-wrap")) this.nextStep(result);
        if (typeof opts.onRoll === "function") opts.onRoll(success, dragon, demon);
        this.refresh(charId);
      };
      rollBtn.onclick = () => doRoll(null);
      m.body.append(head, ctl, rollBtn, result);
    },

    renderDamageApplier(attackerCombatantId, rawDamage, defaultIgnoreArmor = false, noAdvance = false, opts = {}) {
      const cst = Combat.load() || { combatants: [] };
      // Downed heroes stay targetable: a hit while at 0 HP is a failed death roll.
      const targets = (cst.combatants || []).filter(cb => cb.id !== attackerCombatantId && !cb.defeated && (cb.hp == null || cb.hp > 0 || cb.kind === "hero"));
      if (!targets.length) return el(`<p class="stat-line" style="color:var(--muted);margin-top:12px">💡 No active opponent targets in combat tracker. (Add monsters or NPCs in the <b>Combat</b> tab to apply damage directly to their HP)</p>`);

      const wrap = el(`<div data-bot="damage-applier" data-bot-raw="${rawDamage}" style="margin-top:14px;padding:12px;background:var(--bg);border:1px solid var(--ok);border-radius:var(--r-md);box-shadow:0 2px 8px var(--tint-shade)"></div>`);
      wrap.appendChild(el(`<p class="stat-line" style="margin:0 0 8px 0;color:var(--ok);font-size:var(--fs-lg)"><b>🎯 Apply Damage to Target:</b></p>`));

      const row = el(`<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:10px"></div>`);
      const sel = el(`<select class="input" data-bot="damage-target" style="flex:1;min-width:180px"></select>`);
      targets.forEach(t => {
        const arm = t.armor || 0;
        sel.appendChild(el(`<option value="${t.id}" data-bot-name="${esc(t.name)}" data-bot-kind="${t.kind}" data-bot-armor="${arm}">${esc(t.name)} (${Table.hideFoeHp(t) ? esc(Table.band(t)) : `HP: ${t.hp == null ? "?" : t.hp}`}${arm ? ` · Armor ${arm}` : ""})</option>`));
      });
      row.appendChild(sel);

      const chkLbl = el(`<label style="display:flex;align-items:center;gap:6px;font-size:var(--fs-sm);cursor:pointer"><input type="checkbox" data-bot="ignore-armor" ${defaultIgnoreArmor ? "checked" : ""}> Ignore Target Armor</label>`);
      row.appendChild(chkLbl);
      wrap.appendChild(row);

      // A hero who is attacked may parry or dodge (a reaction: it uses their turn this round),
      // as long as they haven't acted yet. An attack that was a Dragon can only be stopped by a Dragon.
      let defended = null;
      const defend = el(`<div class="defend-row" data-bot="defend"></div>`);
      const showDefend = () => {
        defend.innerHTML = "";
        const st = Combat.load() || { combatants: [] };
        const att = (st.combatants || []).find((c) => c.id === attackerCombatantId);
        const tgt = (st.combatants || []).find((c) => c.id === sel.value);
        if (!opts.foe && !(att && att.kind !== "hero")) return;
        if (!tgt || tgt.kind !== "hero" || !tgt.charId || (tgt.hp != null && tgt.hp <= 0)) return;
        const ch = Store.get(tgt.charId); if (!ch) return;
        const name = ch.identity?.name || tgt.name;
        if (tgt.done || tgt.acted) { defend.appendChild(el(`<p class="stat-line u-m0">${esc(name)} has already acted this round, so can't parry or dodge.</p>`)); return; }
        const desc = opts.desc || "";
        const items = (ch.inventory && ch.inventory.items) || [];
        const pk = [...items.keys()].filter((k) => items[k] && items[k].equipped && !items[k].damaged && resolveEquippedWeapons([items[k]]).length)
          .sort((a, b) => (/shield/i.test(items[b].name) ? 1 : 0) - (/shield/i.test(items[a].name) ? 1 : 0))[0];
        const pw = pk != null ? resolveEquippedWeapons([items[pk]])[0] : null;
        const canParry = pw && !/can(?:no|')t be parried/i.test(desc);
        const canDodge = !/can(?:no|')t be dodged/i.test(desc);
        if (!canParry && !canDodge) return;
        defend.appendChild(el(`<p class="stat-line u-m0"><b>Defend first? ${esc(name)} can try to stop this blow</b> — ${canParry && canDodge ? "parry or dodge" : canParry ? "parry it" : "dodge it"} before the damage lands. It uses ${esc(name)}'s turn this round.${opts.crit ? " This attack was a Dragon: only a Dragon (a 1) stops it." : ""}</p>`));
        const row = el(`<div class="chip-wrap u-mt1only"></div>`);
        const res = el(`<div></div>`);
        const roll = (kind) => {
          const skillName = kind === "parry" ? (pw.skill || "Evade") : "Evade";
          const lvl = (ch.skills[skillName] || { level: 5 }).level;
          const sd = (DB.skills || []).find((s) => s.name === skillName);
          let net = 0;
          if (sd && ch.state.conditions && ch.state.conditions[(DB.conditions.find((c) => c.attribute === sd.attribute) || {}).key]) net--;
          if (armorBanedSkills(ch).has(skillName)) net--;
          const r = this.d20net(net);
          const ok = opts.crit ? r.used === 1 : r.used <= lvl;
          row.querySelectorAll("button").forEach((b) => { b.disabled = true; });
          const c2 = Combat.load(); c2.combatants.filter((x) => x.charId === tgt.charId).slice(0, 1).forEach((x) => { x.acted = true; x.done = true; }); Combat.save(c2);
          let txt = `${kind === "parry" ? `Parry with ${esc(pw.name)}` : "Dodge"} — ${esc(skillName)} ${r.used} vs ${lvl}: <b>${ok ? "it works" : "it fails"}</b>.`;
          if (ok) {
            if (kind === "parry" && pw.durability != null && !opts.piercing && rawDamage > pw.durability) {
              Store.update(tgt.charId, (x) => { const it = x.inventory.items[pk]; if (it) it.damaged = true; });
              txt += ` The blow (${rawDamage}) is more than its durability (${pw.durability}): ${esc(pw.name)} is damaged until repaired.`;
            }
            if (kind === "dodge") txt += " You may also move 2 m.";
            defended = `${name} ${kind === "parry" ? "parried" : "dodged"} — no damage`;
            res.innerHTML = `<p class="outcome ok">${txt}</p>`;
            applyBtn.click();
          } else {
            res.innerHTML = `<p class="outcome bad">${txt} The damage still lands.</p>`;
            sel.disabled = true;
          }
          Table.logRoll({ charId: tgt.charId, kind: "skill", label: skillName, target: lvl, roll: r.used, success: ok, dragon: r.used === 1, demon: r.used === 20 });
        };
        if (canParry) { const b = el(`<button type="button" class="btn secondary" data-bot="defend-parry">🛡 Parry (${esc(pw.skill)} ${(ch.skills[pw.skill] || { level: 5 }).level})</button>`); b.onclick = () => roll("parry"); row.appendChild(b); }
        if (canDodge) { const b = el(`<button type="button" class="btn secondary" data-bot="defend-dodge">🤸 Dodge (Evade ${(ch.skills.Evade || { level: 5 }).level})</button>`); b.onclick = () => roll("dodge"); row.appendChild(b); }
        defend.append(row, res);
        applyBtn.textContent = `Take the hit: ${rawDamage} damage`;
      };
      sel.addEventListener("change", showDefend);
      wrap.appendChild(defend);

      const applyBtn = el(`<button class="btn block" data-bot="apply-damage" style="background:var(--ok-fill);color:var(--on-fill);font-size:var(--fs-lg);padding:10px">💥 Apply ${rawDamage} Damage Now</button>`);
      applyBtn.onclick = () => {
        const targetId = sel.value;
        const ignoreArm = chkLbl.querySelector("input").checked;
        const comb = Combat.load();
        if (!comb || !comb.combatants) return;
        const tgt = comb.combatants.find(c => c.id === targetId);
        if (!tgt) return;
        defend.querySelectorAll("button").forEach((b) => { b.disabled = true; });

        const armSub = ignoreArm ? 0 : (tgt.armor || 0);
        const netDmg = defended ? 0 : Math.max(0, rawDamage - armSub);
        
        if (tgt.hp != null) {
          if (tgt.kind === "hero" && tgt.charId && Store.get(tgt.charId)) {
            // Damage while at 0 HP = a failed death roll (rule); otherwise reduce HP.
            const ch = Store.update(tgt.charId, ch => { damageHero(ch, netDmg); });
            // One hero, one HP pool: every card they hold (Army of One) shows it.
            comb.combatants.filter((x) => x.charId === tgt.charId).forEach((x) => { x.hp = ch.state.hp; });
          } else {
            tgt.hp = Math.max(0, tgt.hp - netDmg);
            if (tgt.hp === 0 && tgt.kind !== "hero") tgt.defeated = true;
          }
        } else {
          tgt.hp = 0; tgt.defeated = true;
        }

        if (!noAdvance && attackerCombatantId) {
          const att = comb.combatants.find(c => c.id === attackerCombatantId);
          if (att) att.acted = true;
        }
        Combat.save(comb);
        if (!noAdvance && attackerCombatantId) Combat.advanceTurn(attackerCombatantId);

        applyBtn.disabled = true; applyBtn.dataset.botNet = netDmg; applyBtn.dataset.botTarget = tgt.name;
        applyBtn.textContent = defended ? `✓ ${defended}` : `✓ Applied ${netDmg} Net Damage to ${tgt.name}!`;
        applyBtn.style.background = "var(--muted)";
        
        const activeNav = document.querySelector("#app-nav button.active");
        if (activeNav && activeNav.dataset.route === "party") {
          Combat.rerender();
        }
      };
      wrap.appendChild(applyBtn);
      showDefend();
      return wrap;
    },

    // ---- Hero weapon attack & damage (all-in-one) ----
    damage(charId, weapon, combatantId) { this.heroWeaponAttack(charId, weapon, combatantId); },
    heroWeaponAttack(charId, weapon, combatantId) {
      const c = Store.get(charId); if (!c) return;
      const skillName = weapon.skill || "Swords";
      const skillObj = c.skills[skillName] || { level: 5 };
      const target = skillObj.level || 5;
      const skillDef = (DB.skills || []).find((s) => s.name === skillName);
      const attr = skillDef ? skillDef.attribute : "STR";
      const noBonus = (weapon.features || []).includes("no damage bonus");
      const bonusDie = noBonus ? null : (attr === "AGL" ? c.derived.dmgBonusAGL : c.derived.dmgBonusSTR);
      const isRanged = weapon.type === "ranged" || (weapon.features || []).some(f => /quiver|arrow|bolt|sling/i.test(f));

      const m = modal(`${c.identity.name || "Hero"}: ${weapon.name}`);
      const out = el(`<div class="roll-result" role="status" aria-live="polite"></div>`);
      
      // Top section: Attack Roll
      const atkDiv = el(`<div class="roll-setup"></div>`);
      const head = el(`<div></div>`);
      head.appendChild(el(`<div class="dt-head">${this.targetBar(target, skillName)}</div>`));
      
      const ctl = el(`<div class="roll-ctl dt-ctl"></div>`);
      let net = 0;
      const lbl = el(`<span class="net-lbl"></span>`);
      const minus = el(`<button class="step" title="bane">−</button>`);
      const plus = el(`<button class="step" title="boon">+</button>`);
      this.netButtons(minus, plus);
      const upd = () => { this.setNet(lbl, net); };
      upd();
      minus.onclick = () => { net--; upd(); }; plus.onclick = () => { net++; upd(); };
      ctl.append(minus, lbl, plus);
      head.appendChild(ctl);
      atkDiv.appendChild(head);

      const isLong = (weapon.features || []).some(f => /long/i.test(f));
      if (isLong) {
        atkDiv.appendChild(el(`<p class="stat-line" style="color:var(--accent-ink);margin:4px 0">🗡️ <b>Long Weapon (2m Reach):</b> Strike enemies 2m away without provoking close combat retaliation.</p>`));
      }

      if (c.state.conditions && c.state.conditions[attr]) {
        atkDiv.appendChild(el(`<p class="warn-bane u-my1">⚠ ${attr} condition bane applies</p>`));
      }

      // STR-requirement bane + two-handed grip (−3 STR req). Melee weapons only.
      let twoHandGrip = false;
      const heroStr = c.attributes?.STR ?? 0;
      const effStrReq = () => (weapon.str || 0) - (twoHandGrip ? 3 : 0);
      const strShortfall = () => weapon.str != null && weapon.type !== "ranged" && heroStr < effStrReq();
      if (weapon.str != null && weapon.type !== "ranged") {
        const strNote = el(`<p class="warn-bane" style="margin:4px 0;display:${strShortfall() ? "block" : "none"}">⚠ STR ${heroStr} &lt; requirement ${effStrReq()} → bane</p>`);
        const refreshStr = () => { strNote.textContent = `⚠ STR ${heroStr} < requirement ${effStrReq()} → bane`; strNote.style.display = strShortfall() ? "block" : "none"; };
        // Two-handed grip toggle only matters for a 1H weapon (a 2H weapon is already two-handed).
        if (weapon.grip === "1H") {
          const gripRow = el(`<label class="roll-opt" style="display:flex;align-items:center;gap:6px;font-size:var(--fs-sm);margin:6px 0;cursor:pointer"><input type="checkbox"> Two-handed grip (−3 STR req; no shield/off-hand)</label>`);
          gripRow.querySelector("input").onchange = (e) => { twoHandGrip = e.target.checked; refreshStr(); };
          atkDiv.appendChild(gripRow);
        }
        atkDiv.appendChild(strNote);
      }

      if (isRanged) {
        if (equippedHelmet(c) && equippedHelmet(c).rangedBane) {
          atkDiv.appendChild(el(`<p class="warn-bane u-my1">⚠ Great Helm → bane on all ranged attacks</p>`));
        }
        if (typeof c.state.combatAmmo !== "number") c.state.combatAmmo = 12;
        const pbRow = el(`<label class="roll-opt" style="display:flex;align-items:center;gap:6px;font-size:var(--fs-sm);margin:6px 0;cursor:pointer"><input type="checkbox"> Point-blank (engaged within 2m) → Bane</label>`);
        pbRow.querySelector("input").onchange = (e) => { net += e.target.checked ? -1 : 1; upd(); };
        atkDiv.appendChild(pbRow);
        const ammoRow = el(`<div style="display:flex;align-items:center;gap:8px;margin-top:8px"></div>`);
        const aMin = el(`<button class="step" aria-label="One less arrow or bolt">−</button>`);
        const aPl = el(`<button class="step" aria-label="One more arrow or bolt">+</button>`);
        const aLbl = el(`<span class="ammo-lbl" style="font-weight:bold">Arrows / Bolts: ${c.state.combatAmmo}</span>`);
        aMin.onclick = () => { c.state.combatAmmo = Math.max(0, c.state.combatAmmo - 1); Store.update(charId, ch => { ch.state.combatAmmo = c.state.combatAmmo; }); aLbl.textContent = `Arrows / Bolts: ${c.state.combatAmmo}`; };
        aPl.onclick = () => { c.state.combatAmmo++; Store.update(charId, ch => { ch.state.combatAmmo = c.state.combatAmmo; }); aLbl.textContent = `Arrows / Bolts: ${c.state.combatAmmo}`; };
        ammoRow.append(aMin, aLbl, aPl);
        atkDiv.appendChild(ammoRow);
      }

      const rollAtkBtn = el(`<button class="btn block roll-go u-mt25">Roll Attack (d20 ≤ ${target})</button>`);
      this.diceTable(m, rollAtkBtn);
      
      // Bottom section: Damage Roll
      const dmgDiv = el(`<div class="u-mt3"></div>`);
      const dmgOut = el(`<div class="dmg-result" role="status" aria-live="polite"></div>`);
      const rollDmgBtn = el(`<button class="btn secondary block" data-bot="roll-damage" disabled style="opacity:0.4;cursor:not-allowed">Roll Damage (${esc(weapon.damage)}${bonusDie ? " +" + bonusDie : ""})</button>`);
      rollDmgBtn.onclick = () => {
        rollDmgBtn.disabled = true; rollDmgBtn.style.opacity = "0.4"; rollDmgBtn.className = "btn secondary block";   // one damage roll per hit
        Dice.capture();
        const base = Dice.roll(weapon.damage);
        let tot = base; let p = `${weapon.damage} = <b>${base}</b>`;
        if (bonusDie) { const b = Dice.roll(bonusDie); tot += b; p += ` · ${attr} bonus ${bonusDie} = <b>${b}</b>`; }
        dmgOut.innerHTML += `<div style="margin-top:12px;padding-top:12px;border-top:1px solid var(--border)"><p class="outcome ok" style="font-size:var(--fs-2xl);margin:0">${tot} damage</p><p class="stat-line u-mt1only">${p}</p>${dieFaces(Dice.take())}</div>`;
        dmgOut.appendChild(Roller.renderDamageApplier(combatantId, tot, false)); Roller.nextStep(dmgOut);   // after the damage: one clear way on
      };
      dmgDiv.appendChild(rollDmgBtn);

      const doRoll = (isPush) => {
        if (isPush) out.dataset.pushed = "1";   // the pushed roll now decides the turn
        if (isRanged && !isPush && (c.state.combatAmmo || 0) <= 0) {
          showToast("🏹 Out of Ammunition: You have 0 Arrows/Bolts remaining.", "error");
          return;
        }
        if (!isPush) {
          rollAtkBtn.disabled = true; rollAtkBtn.style.opacity = "0.4"; rollAtkBtn.style.cursor = "not-allowed";
        }
        if (combatantId && !isPush) {
          const comb = Combat.load();
          if (comb && comb.combatants) {
            const att = comb.combatants.find(cb => cb.id === combatantId);
            if (att && !att.acted) {
              att.acted = true;
              Combat.save(comb);
              const activeNav = document.querySelector("#app-nav button.active");
              if (activeNav && activeNav.dataset.route === "party") Combat.rerender();
            }
          }
        }
        if (isRanged && !isPush) {
          c.state.combatAmmo--;
          const invItem = (c.inventory?.items || []).find(it => /quiver|arrow|bolt|stone|bullet/i.test(it.name));
          if (invItem) {
            invItem.name = invItem.name.replace(/\s*\(\d+\)$/, "") + ` (${c.state.combatAmmo})`;
          }
          Store.update(charId, ch => {
            ch.state.combatAmmo = c.state.combatAmmo;
            if (invItem && ch.inventory) ch.inventory.items = c.inventory.items;
          });
          const aLbl = atkDiv.querySelector(".ammo-lbl");
          if (aLbl) aLbl.textContent = `Arrows / Bolts: ${c.state.combatAmmo}`;
        }
        let effNet = net;
        if (c.state.conditions && c.state.conditions[attr]) effNet--;
        if (strShortfall()) effNet--;
        if (isRanged && equippedHelmet(c) && equippedHelmet(c).rangedBane) effNet--;
        const r = this.d20net(effNet);
        const crit = r.used === 1, fumble = r.used === 20;
        const success = r.used <= target;
        
        if ((crit || fumble) && !(c.skills?.[skillName]?.mark)) {
          Store.update(charId, (ch) => { if (ch.skills?.[skillName]) ch.skills[skillName].mark = true; });
        }

        let outcomeHtml = `<div class="u-mt25"><p class="outcome ${success ? "ok" : "bad"}" style="font-size:var(--fs-2xl);margin:0">${crit ? "🐉 Dragon Critical Hit!" : fumble ? "👿 Demon Fumble!" : success ? "Hit!" : "Miss!"} <small style="font-size:var(--fs-md);font-weight:normal">(${r.used} vs ${target})</small></p>`;
        if ((crit || fumble) && !(c.skills?.[skillName]?.mark)) outcomeHtml += `<p class="stat-line" style="color:var(--ok);margin:4px 0 0 0">★ Auto-marked ${esc(skillName)} for advancement</p>`;
        outcomeHtml += `</div>`;
        out.innerHTML = outcomeHtml;
        this.stage(out, r.used, target, success, crit, fumble, { next: !success });
        Table.logRoll({ charId, kind: "attack", label: (weapon && weapon.name ? weapon.name : "Attack"), target, roll: r.used, success, dragon: crit, demon: fumble });

        // Demon (nat 20) on a weapon attack → roll the fumble table (melee vs ranged).
        if (fumble) {
          const tbl = isRanged ? (DB.demonRanged || []) : (DB.demonMelee || []);
          if (tbl.length) {
            const fr = Dice.d(6);
            const row = tbl.find((x) => x.d6 === fr) || tbl[0];
            const fb = el(`<div style="margin-top:10px;padding:8px;background:var(--bg);border-radius:var(--r-sm);border-left:3px solid var(--bad)"><p class="stat-line u-m0"><b>👿 ${isRanged ? "Ranged" : "Melee"} fumble (D6: ${fr})</b> — ${esc(row.effect)}</p></div>`);
            out.appendChild(fb);
            const self = /hit yourself/i.test(row.effect), ally = /hit a random ally/i.test(row.effect);
            if (self || ally) {
              // The fumble's damage roll: yourself (weapon damage, no damage bonus; armor still counts) or an ally (as normal).
              const b = el(`<button class="btn block u-mt2" data-bot="fumble-damage">Roll the damage${self ? " to yourself" : ""} (${esc(weapon.damage)}${ally && bonusDie ? " +" + bonusDie : ""})</button>`);
              const res = el(`<div></div>`);
              b.onclick = () => {
                b.disabled = true; b.className = "btn secondary block u-mt2";
                Dice.capture();
                let tot = Dice.roll(weapon.damage);
                if (ally && bonusDie) tot += Dice.roll(bonusDie);
                const faces = dieFaces(Dice.take());
                if (self) {
                  const arm = heroArmor(Store.get(charId));
                  const net = Math.max(0, tot - arm);
                  const ch = Store.update(charId, (x) => { damageHero(x, net); });
                  res.innerHTML = `<p class="outcome bad">${tot} damage${arm ? ` − ${arm} armor = ${net}` : ""} to ${esc(c.identity.name || "you")} (HP ${ch.state.hp})</p>${faces}`;
                  this.refresh(charId); this.nextStep(out);
                } else {
                  res.innerHTML = `<p class="outcome bad">${tot} damage to an ally</p>${faces}`;
                  res.appendChild(this.renderDamageApplier(combatantId, tot, false, true)); this.nextStep(out);
                }
              };
              fb.append(b, res); rollDmgBtn.style.display = "none";
              const card = out.closest(".modal-card"); if (card) card.querySelectorAll(".roll-next").forEach((n) => n.remove());   // the damage first, then Continue
            }
          }
        }

        // Only a failed roll can be pushed (a hit, a Dragon or a Demon cannot).
        if (!success && !crit && !fumble && !isPush) {
          const curChar = Store.get(charId) || c;
          const curConds = curChar?.state?.conditions || {};
          const unchosen = (DB.conditions||[]).filter(cn => !curConds[cn.key]);
          const hasSS = curChar?.abilities?.some(a => a.name === "Sole Survivor") && (curChar?.state?.wp || 0) >= 3;
          // Append real DOM nodes (not outerHTML) so the push handlers survive.
          const pushWrap = el(`<div class="push-wrap" style="margin-top:10px;padding:8px;background:var(--bg);border-radius:var(--r-sm)"></div>`);
          const pushHdr = el(`<p class="stat-line u-mb15only"><b>${gloss("push", "Push")} roll</b> (mark a condition & re-roll):</p>`);
          if (!unchosen.length) pushHdr.innerHTML = hasSS ? `<b>${gloss("push", "Push")} roll</b> — all six conditions held; only Sole Survivor lets you push:` : `<b>${gloss("push", "Push")} roll</b> — all six conditions held; you cannot push.`;
          pushWrap.appendChild(pushHdr);
          const cw = el(`<div class="push-conditions" style="display:flex;flex-wrap:wrap;gap:4px"></div>`);
          unchosen.forEach(cn => {
            const chip = el(`<button class="skill-chip push-cond" data-bot="push" data-bot-cond="${cn.key}" style="font-size:var(--fs-sm);padding:4px 8px">${emblem("cond", cn.key, "emb push-emb")}${esc(cn.name)}</button>`);
            chip.onclick = () => { Store.update(charId, ch => { ch.state.conditions[cn.key] = true; }); doRoll(true); };
            cw.appendChild(chip);
          });
          if (hasSS) {
            const chip = el(`<button class="skill-chip" style="font-size:var(--fs-sm);padding:4px 8px;border-color:var(--accent)">💫 Sole Survivor (−3 WP)</button>`);
            chip.onclick = () => { Store.update(charId, ch => { ch.state.wp -= 3; }); doRoll(true); };
            cw.appendChild(chip);
          }
          pushWrap.appendChild(cw);
          out.appendChild(pushWrap);
          if (out.querySelector(".roll-next")) this.nextStep(out);   // Continue goes after the push choice
        }
        // A miss ends the turn — but while a push is on offer the turn waits: the pushed roll
        // (or closing the dialog without pushing) passes it on, so the round can't turn over under the choice.
        if (!success && combatantId) {
          const back = out.closest(".modal-back");
          const pushOpen = !isPush && !crit && !fumble && !!out.querySelector("[data-bot=push]") && back;
          if (!pushOpen) Combat.advanceTurn(combatantId);
          else {
            const prev = back._onClose;
            back._onClose = () => { if (typeof prev === "function") prev(); if (!out.dataset.pushed) Combat.advanceTurn(combatantId); };
          }
        }

        if (crit) {
          // Dragon on an attack: the attacker chooses ONE critical effect.
          // Melee: double damage / free second attack on another enemy / ignore
          // armor (piercing). Ranged: double damage / ignore armor.
          rollDmgBtn.disabled = true; rollDmgBtn.style.opacity = "0.4"; rollDmgBtn.style.cursor = "not-allowed";
          rollDmgBtn.textContent = `Choose a critical effect first…`;
          rollDmgBtn.className = "btn secondary block"; rollDmgBtn.style.background = ""; rollDmgBtn.style.color = "";
          const choiceWrap = el(`<div style="margin-top:10px;padding:8px;background:var(--tint-gold);border:1px dashed var(--gold);border-radius:var(--r-sm)"></div>`);
          choiceWrap.appendChild(el(`<h3 class="q-head">🐉 Dragon! Which critical effect do you choose?</h3>`));
          const chips = el(`<div class="chip-wrap"></div>`);
          const armChip = el(`<button class="skill-chip" data-bot="crit-choice" data-bot-mode="ignore">🗡 Ignore armor (piercing)</button>`);
          const dblChip = el(`<button class="skill-chip" data-bot="crit-choice" data-bot-mode="double">💥 Double damage</button>`);
          const setChoice = (selected, mode) => {
            requestAnimationFrame(() => { try { rollDmgBtn.scrollIntoView({ block: "center" }); } catch (_) {} });   // the way on, in view
            chips.querySelectorAll("button").forEach((b) => b.classList.remove("on"));
            selected.classList.add("on");
            rollDmgBtn.disabled = false; rollDmgBtn.style.opacity = "1"; rollDmgBtn.style.cursor = "pointer";
            rollDmgBtn.className = "btn block"; rollDmgBtn.style.background = "var(--ok-fill)"; rollDmgBtn.style.color = "var(--on-fill)";
            if (mode === "double") {
              rollDmgBtn.textContent = `Roll Damage (Double dice: ${esc(weapon.damage)}×2${bonusDie ? " +" + bonusDie : ""})`;
              rollDmgBtn.onclick = () => {
        rollDmgBtn.disabled = true; rollDmgBtn.style.opacity = "0.4"; rollDmgBtn.className = "btn secondary block";   // one damage roll per hit
                Dice.capture();
                const b1 = Dice.roll(weapon.damage), b2 = Dice.roll(weapon.damage);
                let tot = b1 + b2; let p = `${weapon.damage} crit (${b1}+${b2}) = <b>${b1 + b2}</b>`;
                if (bonusDie) { const b = Dice.roll(bonusDie); tot += b; p += ` · ${attr} bonus ${bonusDie} = <b>${b}</b>`; }
                out.innerHTML += `<div style="margin-top:12px;padding-top:12px;border-top:2px dashed var(--ok)"><p class="outcome ok" style="font-size:var(--fs-3xl);margin:0">💥 ${tot} CRITICAL DAMAGE!</p><p class="stat-line u-mt1only">${p}</p>${dieFaces(Dice.take())}</div>`;
                out.appendChild(Roller.renderDamageApplier(combatantId, tot, false)); Roller.nextStep(out);   // after the damage: one clear way on
              };
            } else {
              const ignore = mode === "ignore";
              const second = mode === "second";
              rollDmgBtn.textContent = `Roll Damage (${esc(weapon.damage)}${bonusDie ? " +" + bonusDie : ""})${ignore ? " — ignores armor" : second ? " — then attack another enemy" : ""}`;
              rollDmgBtn.onclick = () => {
        rollDmgBtn.disabled = true; rollDmgBtn.style.opacity = "0.4"; rollDmgBtn.className = "btn secondary block";   // one damage roll per hit
                Dice.capture();
                const base = Dice.roll(weapon.damage);
                let tot = base; let p = `${weapon.damage} = <b>${base}</b>`;
                if (bonusDie) { const b = Dice.roll(bonusDie); tot += b; p += ` · ${attr} bonus ${bonusDie} = <b>${b}</b>`; }
                out.innerHTML += `<div style="margin-top:12px;padding-top:12px;border-top:2px dashed var(--ok)"><p class="outcome ok" style="font-size:var(--fs-2xl);margin:0">${tot} damage${ignore ? " (ignores armor)" : ""}</p><p class="stat-line u-mt1only">${p}${second ? " · you may make a free attack against another enemy within reach" : ""}</p>${dieFaces(Dice.take())}</div>`;
                out.appendChild(Roller.renderDamageApplier(combatantId, tot, ignore)); Roller.nextStep(out);   // after the damage: one clear way on
              };
            }
          };
          dblChip.onclick = () => setChoice(dblChip, "double");
          armChip.onclick = () => setChoice(armChip, "ignore");
          chips.append(dblChip, armChip);
          if (weapon.type !== "ranged") {
            const secChip = el(`<button class="skill-chip" data-bot="crit-choice" data-bot-mode="second">⚔ Free second attack</button>`);
            secChip.onclick = () => setChoice(secChip, "second");
            chips.appendChild(secChip);
          }
          choiceWrap.appendChild(chips);
          out.appendChild(choiceWrap);
        } else if (success) {
          rollDmgBtn.disabled = false;
          rollDmgBtn.style.opacity = "1";
          rollDmgBtn.style.cursor = "pointer";
          rollDmgBtn.textContent = `Roll Damage (${esc(weapon.damage)}${bonusDie ? " +" + bonusDie : ""})`;
          rollDmgBtn.className = "btn block";   // the hit's way on: the main button, and in view on a small phone
          rollDmgBtn.style.background = "";
          rollDmgBtn.style.color = "";
          requestAnimationFrame(() => { try { rollDmgBtn.scrollIntoView({ block: "nearest", behavior: "smooth" }); } catch (_) {} });
        } else {
          rollDmgBtn.disabled = true;
          rollDmgBtn.style.opacity = "0.4";
          rollDmgBtn.style.cursor = "not-allowed";
          rollDmgBtn.textContent = `Roll Damage (${esc(weapon.damage)}${bonusDie ? " +" + bonusDie : ""})`;
          rollDmgBtn.className = "btn secondary block";
          rollDmgBtn.style.background = "";
          rollDmgBtn.style.color = "";
        }
      };

      rollAtkBtn.onclick = () => doRoll(false);
      atkDiv.appendChild(rollAtkBtn);

      m.body.append(atkDiv, out, dmgDiv, dmgOut);
    },

    // ---- Monster attack (auto-hit) ----
    monsterAttack(monsterName, atk, d6Roll, combatantId) {
      if (combatantId) {
        const comb = Combat.load();
        if (comb && comb.combatants) {
          const att = comb.combatants.find(cb => cb.id === combatantId);
          if (att && !att.acted) {
            att.acted = true;
            Combat.save(comb);
            const activeNav = document.querySelector("#app-nav button.active");
            if (activeNav && activeNav.dataset.route === "party") Combat.rerender();
          }
        }
      }
      const title = d6Roll ? `${monsterName}: 🎲 Rolled ${d6Roll} → ${atk.name}` : `${monsterName}: ${atk.name}`;
      const m = modal(title);
      const out = el(`<div class="roll-result" role="status" aria-live="polite"></div>`);
      const bodyElems = [];
      if (d6Roll) {
        bodyElems.push(el(`<p class="stat-line" style="font-size:var(--fs-lg);color:var(--ok);margin:0 0 8px 0"><b>🎲 Rolled ${d6Roll} on Monster Attack Table!</b></p>`));
      }
      bodyElems.push(el(`<p class="stat-line u-m0"><b>Automatic hit!</b> · ${esc(atk.desc || "")}</p>`));
      if (atk.damage) {
        Dice.capture();
        const base = Dice.roll(atk.damage);
        out.innerHTML = `<div style="margin-top:12px;padding:10px;background:var(--bg-raised);border-radius:var(--r-md);border:1px solid var(--line)"><p class="outcome ok" style="font-size:var(--fs-2xl);margin:0">💥 ${base} damage</p><p class="stat-line u-mt1only">${atk.damage} = <b>${base}</b></p>${dieFaces(Dice.take())}</div>`;
        const ignoreArm = /ignores armor/i.test(atk.desc || "");
        out.appendChild(Roller.renderDamageApplier(combatantId, base, ignoreArm, false, { foe: true, desc: atk.desc || "" })); Roller.nextStep(out);   // after the damage: one clear way on
      }
      bodyElems.push(out);
      const fx = this.attackEffects(atk.desc || "");
      if (fx) bodyElems.push(fx);
      m.body.append(...bodyElems);
    },
    // A foe attack whose text names a condition (e.g. "bite + Scared"): a button per hero in the
    // fight to give it (the same rule as any condition you get from outside — if held, another one).
    // Anything else in the text (disease, knockdown…) is the players' to apply.
    attackEffects(desc) {
      const conds = (DB.conditions || []).filter((cn) => new RegExp("\\b" + cn.name + "\\b", "i").test(desc));
      const left = desc.replace(/^[^+]*\+?/, "").trim();
      if (!conds.length && !/\+/.test(desc)) return null;
      const box = el(`<div class="atk-fx u-mt2" data-bot="attack-effects"><p class="stat-line u-m0"><b>The attack also:</b> ${esc(left || desc)}.${conds.length ? " Give the condition to whoever was hit:" : " Apply this yourself from the rules text."}</p></div>`);
      const heroes = (Combat.load().combatants || []).filter((x) => x.kind === "hero" && x.charId && !x.isArmyOfOneSecondary);
      const row = el(`<div class="chip-wrap u-mt1"></div>`);
      conds.forEach((cn) => heroes.forEach((x) => {
        const b = el(`<button type="button" class="skill-chip" data-bot="give-cond" data-bot-cond="${cn.key}" data-bot-char="${esc(x.charId)}">${emblem("cond", cn.key, "emb push-emb")}${esc(x.name)}: ${esc(cn.name)}</button>`);
        b.onclick = () => { let msg = ""; Store.update(x.charId, (ch) => { msg = applyInvoluntaryConditionTo(ch, cn.key); }); b.disabled = true; showToast(`${x.name}: ${msg}`); };
        row.appendChild(b);
      }));
      if (row.children.length) box.appendChild(row);
      return box;
    },

    // ---- Monster activation: roll the D6 attack table once per Ferocity ----
    // A monster makes Ferocity attacks per turn (Demon 2, Dragon 3, …). Rolls the
    // table that many times in one modal. Damage appliers don't auto-advance the
    // turn (so all attacks can be applied); the activation is marked acted once.
    monsterTableRoll(cb) {
      const all = typeof DRAGONBANE_MONSTERS !== "undefined" ? DRAGONBANE_MONSTERS : [];
      const fero = Math.max(1, cb.ferocity || (all.find((x) => x.id === cb.monId) || {}).ferocity || 1);
      if (cb.id) {
        const comb = Combat.load();
        const att = comb?.combatants?.find((x) => x.id === cb.id);
        if (att && !att.acted) { att.acted = true; Combat.save(comb); const nav = document.querySelector("#app-nav button.active"); if (nav && nav.dataset.route === "party") Combat.rerender(); }
      }
      if (fero <= 1) { const d6 = Dice.d(6); const idx = Math.min(cb.attacks.length - 1, Math.floor((d6 - 1) / (6 / cb.attacks.length))); return this.monsterAttack(cb.name, cb.attacks[idx] || cb.attacks[0], d6, cb.id); }
      const m = modal(`${cb.name}: Ferocity ${fero} — ${fero} attacks this turn`);
      for (let k = 0; k < fero; k++) {
        const d6 = Dice.d(6);
        const idx = Math.min(cb.attacks.length - 1, Math.floor((d6 - 1) / (6 / cb.attacks.length)));
        const atk = cb.attacks[idx] || cb.attacks[0];
        const block = el(`<div style="margin-bottom:14px;padding-bottom:12px;border-bottom:1px solid var(--line)"></div>`);
        block.appendChild(el(`<p class="stat-line" style="margin:0 0 4px 0;font-size:var(--fs-lg);color:var(--ok)"><b>🎲 Attack ${k + 1}/${fero} — rolled ${d6}: ${esc(atk.name)}</b></p>`));
        block.appendChild(el(`<p class="stat-line u-m0"><b>Automatic hit!</b> · ${esc(atk.desc || "")}</p>`));
        if (atk.damage) {
          Dice.capture();
          const base = Dice.roll(atk.damage);
          block.appendChild(el(`<p class="outcome ok" style="font-size:var(--fs-xl);margin:6px 0 0 0">💥 ${base} damage <small style="font-weight:normal">(${atk.damage})</small></p>`));
          { const f = dieFaces(Dice.take()); if (f) block.appendChild(el(f)); }
          block.appendChild(Roller.renderDamageApplier(cb.id, base, /ignores armor/i.test(atk.desc || ""), true, { foe: true, desc: atk.desc || "" }));
        }
        { const fx = Roller.attackEffects(atk.desc || ""); if (fx) block.appendChild(fx); }
        m.body.appendChild(block);
      }
    },

    // ---- Rulebook NPC / Animal attack (d20 vs skill) ----
    npcAttack(npcName, w, combatantId) {
      if (combatantId) {
        const comb = Combat.load();
        if (comb && comb.combatants) {
          const att = comb.combatants.find(cb => cb.id === combatantId);
          if (att && !att.acted) {
            att.acted = true;
            Combat.save(comb);
            const activeNav = document.querySelector("#app-nav button.active");
            if (activeNav && activeNav.dataset.route === "party") Combat.rerender();
          }
        }
      }
      const m = modal(`${npcName}: ${w.name}`);
      const out = el(`<div class="roll-result" role="status" aria-live="polite"></div>`);
      const rollBtn = el(`<button class="btn block" data-bot="roll-go">Roll Attack (Target ≤ ${w.skill})</button>`);
      let dmgBtn = null;
      if (w.damage) {
        dmgBtn = el(`<button class="btn secondary block" data-bot="roll-damage" disabled style="margin-top:8px;opacity:0.4;cursor:not-allowed">Roll Damage (${esc(w.damage)}${w.bonus ? " +" + esc(w.bonus) : ""})</button>`);
        dmgBtn.onclick = () => {
          dmgBtn.disabled = true; dmgBtn.style.opacity = "0.4"; dmgBtn.className = "btn secondary block";   // one damage roll per hit
          Dice.capture();
          const dbl = critMode === "double";
          const b1 = Dice.roll(w.damage), b2 = dbl ? Dice.roll(w.damage) : 0;
          let tot = b1 + b2;
          let p = dbl ? `${w.damage} ×2 (${b1}+${b2}) = <b>${b1 + b2}</b>` : `${w.damage} = <b>${b1}</b>`;
          if (w.bonus) {
            const b = Dice.roll(w.bonus); tot += b; p += ` · bonus ${w.bonus} = <b>${b}</b>`;
          }
          const ign = critMode === "ignore";
          out.insertAdjacentHTML("beforeend", `<p class="outcome ok" style="font-size:var(--fs-2xl);margin-top:12px">${tot} damage${ign ? " (ignores armor)" : ""}</p><p class="stat-line">${p}${critMode === "second" ? ` · ${esc(npcName)} may also attack another enemy in reach` : ""}</p>${dieFaces(Dice.take())}`);
          out.appendChild(Roller.renderDamageApplier(combatantId, tot, ign, false, { foe: true, crit: !!critMode, piercing: ign })); Roller.nextStep(out);   // after the damage: one clear way on
        };
      }
      let critMode = null;
      const ranged = /bow|crossbow|sling|throw|spit|ranged/i.test(w.name || "") || w.type === "ranged";
      rollBtn.onclick = () => {
        rollBtn.disabled = true; rollBtn.style.opacity = "0.4"; rollBtn.style.cursor = "not-allowed";
        const d = Dice.d(20);
        const ok = d <= w.skill;
        const crit = d === 1; const fumble = d === 20;
        out.innerHTML = `<p class="outcome ${ok ? "ok" : "bad"}" style="font-size:var(--fs-2xl);margin-top:12px">${crit ? "🐉 Dragon Critical Hit!" : fumble ? "👿 Demon Fumble!" : ok ? "Hit!" : "Miss!"} (rolled ${d} vs ${w.skill})</p>`;
        this.stage(out, d, w.skill, ok, crit, fumble, { next: !ok, foe: npcName });
        if (dmgBtn) {
          dmgBtn.disabled = !ok;
          dmgBtn.style.opacity = ok ? "1" : "0.4";
          dmgBtn.style.cursor = ok ? "pointer" : "not-allowed";
          if (ok) dmgBtn.className = "btn block";
        }
        // A Dragon on a foe's attack: the attacker chooses one critical effect, like a hero does.
        if (crit && dmgBtn) {
          dmgBtn.disabled = true; dmgBtn.style.opacity = "0.4"; dmgBtn.className = "btn secondary block";
          const cw = el(`<div style="margin-top:10px;padding:8px;background:var(--tint-gold);border:1px dashed var(--gold);border-radius:var(--r-sm)"><h3 class="q-head">🐉 Dragon! Which critical effect does ${esc(npcName)} use?</h3><p class="stat-line u-m0">A foe's Dragon gets one extra effect, like a hero's. The game master picks it — playing alone, that's you.</p></div>`);
          const chips = el(`<div class="chip-wrap"></div>`);
          const opt = (mode, label) => { const b = el(`<button class="skill-chip" data-bot="crit-choice" data-bot-mode="${mode}">${label}</button>`); b.onclick = () => { critMode = mode; chips.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b)); dmgBtn.disabled = false; dmgBtn.style.opacity = "1"; dmgBtn.className = "btn block"; }; chips.appendChild(b); };
          opt("double", "💥 Double damage"); opt("ignore", "🗡 Ignore armor (piercing)"); const heroes = ((Combat.load() || {}).combatants || []).filter((x) => x.kind === "hero" && !(x.hp != null && x.hp <= 0) && !x.isArmyOfOneSecondary).length;
          if (!ranged && heroes > 1) opt("second", "⚔ A free attack on someone else in reach");
          cw.appendChild(chips); out.appendChild(cw);
        }
        if (!ok && combatantId) Combat.advanceTurn(combatantId);
      };
      const bodyElems = [el(`<p class="stat-line">Skill level ${w.skill} · Damage ${esc(w.damage)}${w.bonus ? " +" + esc(w.bonus) : ""}</p>`), rollBtn];
      if (dmgBtn) bodyElems.push(dmgBtn);
      bodyElems.push(out);
      m.body.append(...bodyElems);
    },

    rollNpcAttackTable(npcName, combatantId) {
      if (combatantId) {
        const comb = Combat.load();
        if (comb && comb.combatants) {
          const att = comb.combatants.find(cb => cb.id === combatantId);
          if (att && !att.acted) { att.acted = true; Combat.save(comb); const activeNav = document.querySelector("#app-nav button.active"); if (activeNav && activeNav.dataset.route === "party") Combat.rerender(); }
        }
      }
      const nat = (typeof DRAGONBANE_SOLO !== "undefined" && DRAGONBANE_SOLO.npcAttackTable) || null;
      if (!nat) return;
      const roles = nat.roles || ["Melee Attacker", "Ranged Attacker", "Sneaky Attacker", "Magic Attacker"];
      const m = modal(`${npcName}: NPC Attack Table`);
      const sel = el(`<select class="input" style="width:100%;margin-bottom:10px"></select>`);
      roles.forEach(r => sel.appendChild(el(`<option value="${r}">${r}</option>`)));
      const rollBtn = el(`<button class="btn block">🎲 Roll D6 AI Action</button>`);
      const out = el(`<div class="u-mt3"></div>`);
      rollBtn.onclick = () => {
        const role = sel.value;
        const roleMap = { "Melee Attacker": "melee", "Ranged Attacker": "ranged", "Sneaky Attacker": "sneaky", "Magic Attacker": "magic" };
        const prop = roleMap[role] || "melee";
        const r = Dice.d(6);
        const row = nat.rows.find(x => (x.d6 === "4" && r === 4) || (x.d6 === "5" && r === 5) || (x.d6 === "6" && r === 6) || (x.d6 === "1-3" && r <= 3)) || nat.rows[0];
        const actionText = row[prop] || "—";
        out.innerHTML = `<div style="padding:12px;background:var(--bg);border-radius:var(--r-sm);border-left:4px solid var(--accent)">
          <p class="outcome ok" style="font-size:var(--fs-xl);margin:0">Rolled ${r}: ${role}</p>
          <p class="stat-line" style="margin-top:6px;font-size:var(--fs-lg)">${esc(actionText)}</p>
        </div>`;
        const cb = combatantId ? (Combat.load().combatants || []).find((c) => c.id === combatantId) : null;
        // The NPC makes an attack → resolve it (roll + damage applier) with its weapon.
        if (cb && cb.weapons && cb.weapons[0] && /\b(attack|blow|shot|strike)\b/i.test(actionText)) {
          const b = el(`<button class="btn secondary block u-mt2">🎲 Resolve ${esc(cb.weapons[0].name)}</button>`);
          b.onclick = () => this.npcAttack(npcName, cb.weapons[0], combatantId);
          out.appendChild(b);
        }
        // The action demands the player roll an attribute (e.g. "roll WIL to resist fear").
        const am = /\broll\s+(?:a |an )?(STR|CON|AGL|INT|WIL|CHA)\b/i.exec(actionText) || /\b(STR|CON|AGL|INT|WIL|CHA)\s+roll\b/i.exec(actionText);
        if (am) out.appendChild(this.playerAttrCheck(am[1].toUpperCase(), /fear/i.test(actionText)));
      };
      m.body.append(el(`<p class="stat-line">Select NPC role:</p>`), sel, rollBtn, out);
    },
    // An inline attribute check the app demands of the player (e.g. a fear roll
    // from the NPC AI table). Uses the hero combatant's real attribute when one
    // is in the tracker; else an editable value. On a failed fear roll, rolls the
    // D8 fear table and applies its result to the hero. Works in the default solo loop (no GM Automation needed).
    playerAttrCheck(attr, isFear) {
      const wrap = el(`<div style="margin-top:10px;padding-top:8px;border-top:1px dashed var(--line)"></div>`);
      const hero = (Combat.load().combatants || []).find((c) => c.kind === "hero" && c.charId);
      const btn = el(`<button class="btn block">🎲 Roll ${attr}${isFear ? " to resist fear" : ""}</button>`);
      const o = el(`<div class="u-mt15"></div>`);
      let getLvl, onFail;
      if (hero) {
        const ch0 = Store.get(hero.charId);
        wrap.appendChild(el(`<p class="stat-line u-mb15only">${esc(ch0.identity.name)} · ${attr} ${ch0.attributes[attr]}</p>`));
        getLvl = () => (Store.get(hero.charId) || ch0).attributes[attr];
        onFail = () => { if (!isFear) return ""; let f = null; Store.update(hero.charId, (c2) => { f = applyFearResult(c2); }); this.refresh(hero.charId); return ` — fear table (D8=${f.n}): ${f.row.effect}${f.label ? ` (${f.label})` : ""}`; };
      } else {
        const inp = el(`<input type="number" class="input" style="width:64px" value="10" min="1" max="18" title="your ${attr}">`);
        const row = el(`<div style="display:flex;gap:8px;align-items:center;margin-bottom:6px"></div>`);
        row.append(el(`<span class="stat-line">${attr} ≤</span>`), inp); wrap.appendChild(row);
        getLvl = () => Math.max(1, Math.min(20, parseInt(inp.value, 10) || 10));
        onFail = () => { if (!isFear) return ""; const t = DB.fearTable || []; const n = Dice.d(t.length || 8); const row = t.find((x) => x.roll === n) || {}; return ` — fear table (D8=${n}): ${row.effect || ""}`; };
      }
      btn.onclick = () => {
        const lvl = getLvl(), r = Dice.d(20), ok = r <= lvl;
        o.innerHTML = `<p class="outcome ${ok ? "ok" : "bad"} u-m0">${r} vs ${attr} ${lvl} — ${ok ? "resisted, no ill effect." : "failed" + onFail() + "."}</p>`;
        btn.disabled = true; btn.style.opacity = "0.5"; btn.style.cursor = "not-allowed";
      };
      wrap.append(btn, o);
      return wrap;
    },

    npcCast(npcName, spell, combatantId) {
      const comb = Combat.load();
      const cb = comb?.combatants?.find(c => c.id === combatantId) || { name: npcName, wp: 16, maxWp: 16 };
      let skillLvl = 14;
      if (npcName.toLowerCase().includes("boss") || npcName.toLowerCase().includes("archmage") || npcName.toLowerCase().includes("chieftain")) skillLvl = 15;
      
      spell = resolveCanonicalSpell(spell, "general") || { name: "Spell", rank: 1, text: "Magical spell." };
      const m = modal(`${npcName}: Cast ${spell.name}`);
      const sDetail = el(`<div class="spell-detail-card" style="margin-bottom:12px;padding:10px;background:var(--bg-raised);border-left:4px solid var(--accent)">
        <p style="margin:0;font-weight:bold">${esc(spell.name)} <span class="tag">${spell.rank ? `Rank ${spell.rank}` : "Trick"}</span></p>
        <p class="stat-line" style="margin:4px 0 0 0;font-size:var(--fs-sm)">${esc(spell.text || spell.desc || "Magical spell.")}</p>
      </div>`);

      const skillRow = el(`<div class="roll-ctl u-mb25">
        <span class="stat-line">Magic Skill</span>
        <button class="step" id="sm">−</button>
        <span class="net-lbl" id="slvl">${skillLvl}</span>
        <button class="step" id="sp">+</button>
      </div>`);
      skillRow.querySelector("#sm").onclick = () => { skillLvl = Math.max(1, skillLvl - 1); skillRow.querySelector("#slvl").textContent = skillLvl; };
      skillRow.querySelector("#sp").onclick = () => { skillLvl = Math.min(20, skillLvl + 1); skillRow.querySelector("#slvl").textContent = skillLvl; };

      const out = el(`<div class="roll-result" role="status" aria-live="polite"></div>`);
      
      const d20Btn = el(`<button class="btn secondary block u-mb2">🎲 Roll D20 Magic Check (vs PC Target)</button>`);
      d20Btn.onclick = () => {
        const r = Dice.d(20);
        const success = r <= skillLvl;
        if (cb.wp != null && cb.wp > 0) { cb.wp = Math.max(0, cb.wp - 2); Combat.save(comb); Combat.rerender(); }
        out.innerHTML = `<div style="padding:10px;background:var(--bg);border-radius:var(--r-sm);border-left:4px solid ${success ? "var(--ok)" : "var(--bad)"}">
          <p class="outcome ${success ? "ok" : "bad"}" style="margin:0;font-size:var(--fs-xl)">Rolled ${r} vs Skill ${skillLvl} — ${success ? "SUCCESS!" : "FAILED!"}</p>
          ${cb.wp != null ? `<p class="stat-line u-mt1only">WP Remaining: ${cb.wp}/${cb.maxWp||cb.wp}</p>` : ""}
        </div>`;
        this.stage(out, r, skillLvl, success, r === 1, r === 20);
        if (success) {
          const pl = spell.rank || 1;
          SpellAutomation.renderCard(combatantId, spell, pl, false, false, 2, out, r);
        }
      };

      const autoBtn = el(`<button class="btn block" style="background:var(--ok-fill);color:var(--on-fill);border:none">✓ Auto-Succeed (Self / Ally Buff)</button>`);
      autoBtn.onclick = () => {
        if (cb.wp != null && cb.wp > 0) { cb.wp = Math.max(0, cb.wp - 2); Combat.save(comb); Combat.rerender(); }
        out.innerHTML = `<div style="padding:10px;background:var(--bg);border-radius:var(--r-sm);border-left:4px solid var(--ok)">
          <p class="outcome ok" style="margin:0;font-size:var(--fs-xl)">Spell Cast Automatically!</p>
          ${cb.wp != null ? `<p class="stat-line u-mt1only">WP Remaining: ${cb.wp}/${cb.maxWp||cb.wp}</p>` : ""}
        </div>`;
        const pl = spell.rank || 1;
        SpellAutomation.renderCard(combatantId, spell, pl, false, false, 2, out);
      };

      m.body.append(sDetail, skillRow, d20Btn, autoBtn, out);
    },

    // ---- Spell / trick casting ----
    cast(charId, spell, isTrick) {
      let c = Store.get(charId); if (!c) return;
      // Synced/older characters can arrive without a normalized state (e.g. no
      // state.conditions), which would crash the ranked-spell path below and
      // leave an empty "no text" window. Normalize once (persisted) if needed.
      if (!c.state || !c.state.conditions || !c.state.deathRolls) { Store.update(charId, normalizeInventory); c = Store.get(charId) || c; }
      spell = resolveCanonicalSpell(spell, c.identity?.mageSchool);
      if (!spell) return;
      if (isTrick == null) isTrick = spell.rank === 0;
      // Each school's spells are cast with that school's skill; General Magic with any school
      // skill the caster has (the best is used); a bard's Harmonism with their cast skill (Performance).
      const sk = c.skills || {};
      const spellSchool = String(spell.school || "").toLowerCase();
      const magicSkills = Object.entries(sk).filter(([, v]) => v && v.kind === "magic");
      let schoolEntry = null;
      if (c.spells && c.spells.castSkill && sk[c.spells.castSkill] && (!spellSchool || spellSchool === "harmonism" || spellSchool === "general")) schoolEntry = [c.spells.castSkill, sk[c.spells.castSkill]];
      if (!schoolEntry && spellSchool && spellSchool !== "general" && sk[Magic.cap(spellSchool)]) schoolEntry = [Magic.cap(spellSchool), sk[Magic.cap(spellSchool)]];
      if (!schoolEntry && magicSkills.length) schoolEntry = magicSkills.slice().sort((a, b) => (b[1].level || 0) - (a[1].level || 0))[0];
      const level = schoolEntry ? schoolEntry[1].level : 0;
      const schoolName = schoolEntry ? schoolEntry[0] : "(no school)";
      const castAttr = schoolEntry ? schoolEntry[1].attribute : "INT";
      const m = modal(`Cast: ${spell.name}`);
      
      const sDetail = el(`<div class="spell-detail-card" style="margin-bottom:12px;padding:10px;background:var(--bg-raised);border-left:4px solid var(--gold)">
        <p style="margin:0;font-weight:bold">${esc(spell.name)} <span class="tag">${spell.rank ? `Rank ${spell.rank}` : "Trick"}</span></p>
        <p class="stat-line" style="margin:4px 0 0 0;font-size:var(--fs-sm)">${esc(spell.text || spell.desc || "Magical incantation.")}</p>
        ${spell.range ? `<p class="stat-line" style="margin:4px 0 0 0;font-size:var(--fs-sm)"><b>Range:</b> ${esc(spell.range)} · <b>Time:</b> ${esc(spell.time || "Action")}</p>` : ""}
      </div>`);

      const _am = equippedArmor(c), _hm = equippedHelmet(c);
      // An equipped weapon flagged metal in DB.weapons interferes with casting.
      const _metalWpn = (c.inventory?.items || []).some((x) => {
        if (!x.equipped) return false;
        const w = resolveEquippedWeapons([x.name])[0];
        return w && w.metal;
      });
      const hasMetal = (_am && _am.metal) || (_hm && _hm.metal) || _metalWpn;
      if (hasMetal) {
        sDetail.appendChild(el(`<div class="notice" style="border-color:var(--bad);background:var(--tint-bad);color:var(--bad);margin-top:8px">⛔ <b>Metal blocks magic:</b> You cannot cast while wearing metal armor/helmet or with a metal weapon at hand. Unequip it first.</div>`));
      }
      if (spell.school === "necromancy" && ((spell.name || "").match(/animate|skeleton|ghost|corpse/i) || (spell.text || "").match(/corpse|body|skeleton/i))) {
        const hasCorpse = (c.inventory?.items || []).some(x => (x.name || "").match(/corpse|body|skeleton|bone/i));
        if (!hasCorpse) {
          sDetail.appendChild(el(`<div class="notice" style="border-color:var(--bad);background:var(--tint-bad);color:var(--bad);margin-top:8px">⚠️ <b>Ingredient Warning:</b> No Corpse/Bones found in inventory. You may cast anyway assuming ambient battlefield corpses.</div>`));
        }
      }

      const isHeal = spell.name?.toLowerCase().match(/heal|cure|treat|resurrect/);
      if (c.state.wp <= 1) {
        if (isHeal) {
          sDetail.appendChild(el(`<div style="margin-top:8px;padding:6px;background:var(--tint-bad);border-radius:var(--r-sm);color:var(--bad);font-size:var(--fs-sm)">⚠️ Desperate? Power from the Body cannot be used for healing spells.</div>`));
        } else {
          const pWrap = el(`<div style="margin-top:8px;padding:8px;background:var(--bg);border:1px dashed var(--bad);border-radius:var(--r-sm)">
            <div style="color:var(--bad);font-weight:bold;font-size:var(--fs-sm);margin-bottom:6px">🩸 Power from the Body (Convert HP to WP)</div>
            <div style="display:flex;gap:4px;flex-wrap:wrap"></div>
          </div>`);
          const btnsWrap = pWrap.querySelector("div:nth-child(2)");
          [4, 6, 8, 10, 12, 20].forEach(d => {
            const db = el(`<button class="skill-chip quick-chip pfb-die" style="flex:1;border-color:var(--bad);color:var(--bad)">${emblem("dice", "d" + d, "emb die-shape")}D${d}</button>`);
            db.onclick = () => {
              const roll = Dice.d(d);
              // You gain the FULL die (even above your max WP) but must spend it on
              // this very cast — any excess is lost afterward (clamped in doCast).
              Store.update(charId, ch => {
                ch.state.hp = Math.max(0, ch.state.hp - roll);
                ch.state.wp = (ch.state.wp || 0) + roll;
              });
              showToast(`🩸 Power from the Body (Rolled D${d})!\nTook ${roll} damage, gained ${roll} WP — spend it now, any excess is lost.`, "error");
              m.close();
              Roller.cast(charId, spell, isTrick);
            };
            btnsWrap.appendChild(db);
          });
          sDetail.appendChild(pWrap);
        }
      }

      if (isTrick) {
        const out = el(`<div class="roll-result" role="status" aria-live="polite"></div>`);
        const btn = el(`<button class="btn block" data-bot="cast-trick">Cast (1 WP, auto-success)</button>`);
        if (hasMetal) { btn.disabled = true; btn.style.opacity = "0.4"; btn.style.cursor = "not-allowed"; btn.title = "Remove metal armor/weapon to cast"; }
        btn.onclick = () => {
          if (hasMetal) return;
          if (c.state.wp < 1) { out.innerHTML = `<p class="outcome bad" data-bot="roll-refused">Not enough WP.</p>`; return; }
          Store.update(charId, (ch) => { ch.state.wp = Math.max(0, ch.state.wp - 1); }); this.refresh(charId);
          out.innerHTML = `<p class="outcome ok">Cast! −1 WP.</p>`;
          SpellAutomation.renderCard(charId, spell, 1, true, false, 1, out);
        };
        m.body.append(sDetail, el(`<p class="stat-line">Magic tricks succeed automatically and cost 1 WP.</p>`), btn, out);
        return;
      }
      const isDraco = spell.school === "dracomancy";
      const perLevel = isDraco ? 6 : 2;
      let pl = 1;
      const condCn = (DB.conditions || []).find((cn) => cn.attribute === castAttr && c.state.conditions[cn.key]);
      const condBane = !!condCn;
      const head = el(`<div class="dt-head">${this.targetBar(level, schoolName)}<p class="stat-line dt-why">${perLevel} WP per power level${condBane ? ` · <span class="u-bad">${esc(condCn.name)} → bane</span>` : ""}</p></div>`);
      const plRow = el(`<div class="roll-ctl"></div>`);
      const plLbl = el(`<span class="net-lbl">Power level ${pl} · ${pl * perLevel} WP</span>`);
      const pm = el(`<button class="step">−</button>`), pp = el(`<button class="step">+</button>`);
      pm.onclick = () => { pl = Math.max(1, pl - 1); plLbl.textContent = `Power level ${pl} · ${pl * perLevel} WP`; };
      pp.onclick = () => { pl = Math.min(3, pl + 1); plLbl.textContent = `Power level ${pl} · ${pl * perLevel} WP`; };
      plRow.append(el(`<span class="stat-line">Power</span>`), pm, plLbl, pp);
      
      const isReaction = spell.time?.toLowerCase().includes("reaction") || spell.castingTime?.toLowerCase().includes("reaction");
      const grimWrap = el(`<label class="roll-opt" style="display:flex;align-items:center;gap:8px;margin-top:10px;font-size:var(--fs-sm);cursor:pointer">
        <input type="checkbox" id="cast-unprepared" ${spell.prepared === false ? "checked" : ""}>
        <span>📖 Cast Unprepared from Grimoire (Doubles time)</span>
      </label>`);

      const castBtn = el(`<button class="btn block roll-go u-mt3">Cast</button>`);
      this.diceTable(m, castBtn);
      if (hasMetal) { castBtn.disabled = true; castBtn.style.opacity = "0.4"; castBtn.style.cursor = "not-allowed"; castBtn.title = "Remove metal armor/weapon to cast"; }
      const out = el(`<div class="roll-result" role="status" aria-live="polite"></div>`);
      const doCast = (pushedCondition) => {
        if (hasMetal) return;
        if (!pushedCondition) {
          castBtn.disabled = true; castBtn.style.opacity = "0.4"; castBtn.style.cursor = "not-allowed";
          pm.disabled = true; pp.disabled = true;
        }
        const isUnprepared = grimWrap.querySelector("#cast-unprepared")?.checked;
        if (isUnprepared && isReaction) {
          out.innerHTML = `<p class="outcome bad">❌ Reaction spells cannot be cast unprepared from a grimoire.</p>`;
          return;
        }

        const cost = pl * perLevel;
        const cur = Store.get(charId);
        if (cur.state.wp < cost && !pushedCondition) { out.innerHTML = `<p class="outcome bad" data-bot="roll-refused">Not enough WP (need ${cost}, have ${cur.state.wp}).</p>`; return; }
        // Deduct the cost; clamp back to max so any temporary Power-from-the-Body
        // excess WP is lost after this cast (per the rule).
        if (!pushedCondition) Store.update(charId, (ch) => { ch.state.wp = Math.min(effWpMax(ch), Math.max(0, ch.state.wp - cost)); });
        const net = (condBane ? -1 : 0);
        const r = this.d20net(net);
        const dragon = r.used === 1, demon = r.used === 20, success = r.used <= level;
        if (dragon || demon) Store.update(charId, (ch) => { if (schoolEntry) ch.skills[schoolEntry[0]].mark = true; });
        let html = `<div class="dice-faces">${r.dice.map((d) => `<span class="die ${d === r.used ? "used" : ""}">${d}</span>`).join("")}</div>`;
        html += `<p class="outcome ${success ? "ok" : "bad"}">${dragon ? "🐉 DRAGON — cast! choose: double damage/range, no WP cost, or cast another (bane)" : demon ? "👹 DEMON — magical mishap!" : success ? `Success — power level ${pl}` : "Failed — WP still spent"}</p>`;
        if (!pushedCondition) html += `<p class="stat-line">−${cost} WP.</p>`;
        if (isUnprepared && success) html += `<p class="stat-line u-bad">⏳ Unprepared: Casting time doubled (takes 2 rounds/stretches).</p>`;
        if (demon) {
          const roll = Dice.d(20); const text = MISHAPS[roll - 1];
          html += `<p class="notice u-bd-bad"><b>Mishap (D20=${roll}):</b> ${esc(text)}</p>`;
          if (roll <= 6) { let oflabel = ""; Store.update(charId, (ch) => { oflabel = applyInvoluntaryConditionTo(ch, CONDITION_BY_MISHAP[roll - 1]); }); if (/lost \d+ (WP|HP)/.test(oflabel)) html += `<p class="stat-line">${esc(oflabel)}.</p>`; }
          else if (roll === 7) { const dmg = Dice.roll(pl + "D6"); Store.update(charId, (ch) => { ch.state.hp = Math.max(0, ch.state.hp - dmg); }); html += `<p class="stat-line">Took ${dmg} damage.</p>`; }
          else if (roll === 8) { const wl = Dice.roll(pl + "D6"); Store.update(charId, (ch) => { ch.state.wp = Math.max(0, ch.state.wp - wl); }); html += `<p class="stat-line">Lost a further ${wl} WP.</p>`; }
          if (spell.school === "demonology") {
            Store.update(charId, ch => { ch.state.corruption = (ch.state.corruption || 0) + 1; });
            showToast("🧿 Demonology Mishap! Gained 1 Corruption point. You must roll for Insanity.", "error");
          }
        }
        if (pushedCondition) html += `<p class="stat-line">Pushed — <b>${esc(pushedCondition)}</b>.</p>`;
        out.innerHTML = html;
        this.stage(out, r.used, level, success, dragon, demon);
        Table.logRoll({ charId, kind: "cast", label: "Cast " + spell.name, target: level, roll: r.used, success, dragon, demon, pushed: pushedCondition });
        if (success) {
          if (isUnprepared && document.querySelector(".combat-tracker")) {
            showToast("⏳ Unprepared spell cast in combat: Casting takes 2 rounds! Effect delayed until next turn.");
          } else {
            SpellAutomation.renderCard(charId, spell, pl, false, dragon, cost, out, r.used);
          }
        }
        const cur2 = Store.get(charId) || c;
        const curConds2 = cur2?.state?.conditions || {};
        const remaining = (DB.conditions || []).filter((cn) => !curConds2[cn.key]);
        const hasSS2 = cur2?.abilities?.some(a => a.name === "Sole Survivor") && (cur2?.state?.wp || 0) >= 3;
        if (!success && !demon && !pushedCondition) {
          const pushIntro = remaining.length
            ? `${gloss("push", "Push")}? Choose a condition, then re-roll (WP already spent):`
            : (hasSS2 ? "All six conditions held — only Sole Survivor lets you push (WP already spent):" : "All six conditions held — you cannot push this cast.");
          const pushWrap = el(`<div class="push-wrap"><p class="stat-line">${pushIntro}</p></div>`);
          const cw = el(`<div class="chip-wrap"></div>`);
          remaining.forEach((cn) => { const chip = el(`<button class="skill-chip push-cond" data-bot="push" data-bot-cond="${cn.key}">${emblem("cond", cn.key, "emb push-emb")}${esc(cn.name)}</button>`); chip.onclick = () => { Store.update(charId, (ch) => { ch.state.conditions[cn.key] = true; }); doCast("gained " + cn.name); }; cw.appendChild(chip); });
          if (hasSS2) {
            const chip = el(`<button class="skill-chip u-bd-accent">💫 Sole Survivor (−3 WP)</button>`);
            chip.onclick = () => { Store.update(charId, (ch) => { ch.state.wp -= 3; }); doCast("Sole Survivor (−3 WP)"); };
            cw.appendChild(chip);
          }
          pushWrap.appendChild(cw); out.appendChild(pushWrap);
        }
        this.refresh(charId);
      };
      castBtn.onclick = () => doCast(null);
      m.body.append(sDetail, head, plRow, grimWrap, castBtn, out);
    }
  };

  /* =================================================================
   * Character sheet — live, persistent tracker (Phase 2)
   * ================================================================= */
