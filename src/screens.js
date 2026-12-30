/* screens.js — Dragonbane Player (ES module split of the former app.js IIFE).
   See CLAUDE.md §5 for the module map. */
import { Report } from './report.js';
import { Table } from './table.js';
import { $, CORE_SCHOOLS, DB, MAGICX, el, esc, glossLine, helpBox, sectionTitle } from './core.js';
import { confirmModal, promptModal, showToast } from './ui.js';
import { Magic, Settings } from './settings.js';
import { Store } from './store.js';
import { effHpMax, effWpMax } from './derived.js';
import { Sync } from './sync.js';
import { Pregens, Wizard } from './wizard.js';
import { Sheet } from './sheet.js';
import { Combat } from './combat.js';
import { SoloMode } from './solo.js';
import { Adventure } from './adventure.js';
import { GM } from './gm.js';
import { icon } from './icons.js';
import { crest, emblem, illo } from './graphics.js';
import { openChapter, renderRuleDetail, rulesScreen } from './library.js';
import { Coach } from './onboard.js';
export { renderRuleDetail };
import { Router } from './router.js';

export function renderPartyBanner() {
    if (typeof Sync === "undefined" || !Sync.enabled) return null;
    if (!Sync.campaign) {
      const banner = el(`<button type="button" class="party-cta">${icon("people", "ic")}<span><b>Play with friends</b><small>Join or start a party</small></span><span class="pc-go" aria-hidden="true">→</span></button>`);
      banner.onclick = () => {
        Router.go("about");
        setTimeout(() => {
          const mp = document.querySelector("#multiplayer-panel") || document.querySelector("#btn-create-camp")?.closest(".panel");
          if (mp) mp.scrollIntoView({ behavior: "smooth" });
        }, 100);
      };
      return banner;
    }
    const chars = Store.list().filter(c => c.campaignId === Sync.campaign.id);
    if (!chars.length) return null;
    const items = chars.map(c => {
      const isMe = c.owner === Sync.uid;
      const conds = Object.entries(c.state?.conditions || {}).filter(([_, v]) => v).map(([k]) => k).join(", ");
      return `<div class="roster-row" data-id="${esc(c.id)}" style="display:flex;justify-content:space-between;align-items:center;padding:8px 6px;border-bottom:1px solid var(--line);cursor:pointer;border-radius:var(--r-sm);transition:background 0.15s">
        <div><b>${esc(c.identity?.name || "Hero")}</b> ${isMe ? '<span class="tag" style="background:var(--accent);color:var(--on-accent)">YOU</span>' : ''}<br>
        <span class="stat-line" style="font-size:var(--fs-xs)">${esc(c.identity?.kin||"")} ${esc(c.identity?.profession||"")}</span></div>
        <div style="text-align:right"><b>❤️ ${c.state?.hp}/${c.derived?.hpMax} · ⚡ ${c.state?.wp}/${c.derived?.wpMax}</b>
        ${conds ? `<br><span style="color:var(--bad);font-size:var(--fs-xs)">⚠ ${esc(conds)}</span>` : ''}</div>
      </div>`;
    }).join("");
    const bannerEl = el(`<div class="panel" style="border-color:var(--accent);background:var(--tint-accent);margin-bottom:12px">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
        <h3 class="u-m0">🛡️ Party Roster (${esc(Sync.campaign.name)})</h3>
        <span class="tag code">${esc(Sync.campaign.joinCode)}</span>
      </div>
      <div class="u-mt2">${items}</div>
    </div>`);
    bannerEl.querySelectorAll(".roster-row[data-id]").forEach(row => {
      row.onclick = () => Sheet.open(row.dataset.id);
    });
    return bannerEl;
  }

  /* =================================================================
   * Screens
   * ================================================================= */

export const Screens = {
    adventure() { return Adventure.view(); },
    solo() { return Adventure.view(); },
    gm() { return GM.view(); },
    // Deep-link to the "How to Play" tutorial: open the Rules tab, expand and
    // scroll to that accordion. Used by the "New here?" buttons.
    openTutorial() {
      Router.go("rules");
      openChapter("howtoplay");
    },
    home() {
      const chars = Store.list();
      let body;
      const makeRow = `
          <div class="make-row">
            <button type="button" class="make-tile primary" id="quick-hero" data-bot="quick-hero">${icon("dice", "ic mk-ic")}<b>Quick hero</b><small>One tap</small></button>
            <button type="button" class="make-tile" id="use-pregen" data-bot="use-pregen">${icon("person", "ic mk-ic")}<b>Pre-made</b><small>Core Set</small></button>
            <button type="button" class="make-tile" id="new-hero" data-bot="build-hero">${icon("wand", "ic mk-ic")}<b>Build</b><small>Step by step</small></button>
          </div>
          <button type="button" class="link-btn" id="open-tutorial">${icon("book", "ic")} How to Play</button>`;
      if (!chars.length) {
        body = `
          ${sectionTitle("Your heroes")}
          <div class="home-empty">
            ${illo("campfire")}
            <p class="he-line">Make a hero to begin.</p>
          </div>
          ${makeRow}`;
      } else {
        const inPartyCamp = typeof Sync !== "undefined" && Sync.enabled && Sync.campaign;
        const myChars = inPartyCamp
          ? chars.filter(c => !c.owner || c.owner === Sync.uid || c.campaignId !== Sync.campaign.id)
          : chars;

        const renderCard = (c) => {
          const inParty = inPartyCamp && c.campaignId === Sync.campaign.id;
          const iconBtn = inPartyCamp
            ? `<button class="btn secondary step btn-toggle-party" data-bot="party-toggle" data-bot-name="${esc(c.identity?.name || "")}" data-bot-on="${inParty ? "1" : ""}" data-id="${esc(c.id)}" style="font-size:var(--fs-xs);padding:3px 10px;border-radius:var(--r-sm);flex-shrink:0" type="button" title="${inParty ? "In Party (Click to make private)" : "Private (Click to share with party)"}">${inParty ? "🛡️ In Party" : "⚡ Private"}</button>`
            : "";
          const words = String(c.identity?.name || "?").trim().split(/\s+/);
          const ini = (words.length > 1 ? words[0][0] + words[words.length - 1][0] : words[0].slice(0, 2)).toUpperCase();
          const hp = c.state?.hp ?? 0, wp = c.state?.wp ?? 0;
          let hpM = 0, wpM = 0; try { hpM = effHpMax(c); wpM = effWpMax(c); } catch (_) {}
          const pct = (v, m) => (m > 0 ? Math.max(0, Math.min(100, (v / m) * 100)) : 0);
          const conds = (DB.conditions || []).filter((cn) => c.state?.conditions?.[cn.key]);
          const portrait = `<span class="hc-side">${c.identity?.portraitUrl ? `<img class="hc-mono" src="${esc(c.identity.portraitUrl)}" alt="">` : `<span class="hc-mono has-crest" aria-hidden="true">${crest(c.identity?.name, c.identity?.kin, ini)}</span>`}<svg class="hc-ribbon" viewBox="0 0 58 14" aria-hidden="true"><path class="rb" d="M0 3h8l-3 4 3 4H0zM58 3h-8l3 4-3 4h8z" opacity=".7"/><path class="rb" d="M6 1h46v10H6z"/><path class="rb-edge" d="M6 2.5h46M6 9.5h46"/></svg></span>`;
          return `
            <div class="card hero-card${hp <= 0 ? " is-dying" : ""}" data-bot="hero-card" data-bot-name="${esc(c.identity?.name || "")}" data-bot-hp="${hp}" data-bot-wp="${wp}" data-id="${esc(c.id)}" tabindex="0" role="button" aria-label="Open ${esc(c.identity?.name || "hero")}">
              ${portrait}
              <div class="hc-body">
                <div class="hc-top">
                  <h3>${esc(c.identity?.name || "Unnamed")}</h3>
                  ${iconBtn}
                </div>
                ${c.soloCopy ? '<span class="tag hc-solo">Solo copy</span>' : ""}<div class="meta">${emblem("prof", c.identity?.profession, "emb card-emb")}${esc(c.identity?.kin || "—")} · ${esc(c.identity?.profession || "—")}${c.identity?.age ? " · " + esc(c.identity.age) : ""}</div>
                <div class="hc-vitals" aria-hidden="true">
                  <span class="hc-bar hp${hp <= 0 ? " down" : ""}"><i style="width:${pct(hp, hpM)}%"></i><b>HP ${hp}/${hpM}</b></span>
                  <span class="hc-bar wp"><i style="width:${pct(wp, wpM)}%"></i><b>WP ${wp}/${wpM}</b></span>
                </div>
                ${conds.length ? `<div class="hc-conds" title="${esc(conds.map((x) => x.name).join(", "))}">${conds.map((x) => `<span class="hc-dot">${esc(x.name)}</span>`).join("")}</div>` : ""}
              </div>
            </div>`;
        };

        const myCards = myChars.map(renderCard).join("");

        let lastId = null; try { lastId = localStorage.getItem("dragonbane.lastHero"); } catch (_) {}
        // The main way on when you already have a hero: continue with them (the make-tiles become quiet).
        const last = myChars.length ? (myChars.find((x) => x.id === lastId) || myChars[0]) : null;
        let lastHpM = 0; try { if (last) lastHpM = effHpMax(last); } catch (_) {}
        const resume = last ? `<button type="button" class="resume-card" data-resume="${esc(last.id)}"><span class="rc-play" aria-hidden="true">▶</span><span class="rc-txt"><span class="rc-k">Continue</span><b>${esc(last.identity?.name || "Hero")}</b></span><span class="rc-hp">HP ${last.state?.hp ?? 0}/${lastHpM}</span></button>` : "";
        // A story in progress leads: "Continue: <place>" opens the Adventure feed.
        let advCard = "";
        try {
          if (Adventure.hasStory()) {
            const st = Adventure.load(); const sc = Adventure.scene(st); const lastSc = st.scenes[st.scenes.length - 1];
            advCard = `<button type="button" class="resume-card adv-continue"><span class="rc-play" aria-hidden="true">▶</span><span class="rc-txt"><span class="rc-k">Continue adventure</span><b>${esc((sc || lastSc || {}).place || "Your story")}</b></span><span class="rc-hp">${esc(Adventure.clockText(st.clock))}</span></button>`;
          }
        } catch (_) {}
        body = `
          ${sectionTitle("Your heroes")}
          ${advCard}
          ${advCard ? resume.replace('class="resume-card"', 'class="resume-card quiet"') : resume}
          <div class="card-grid">${myCards || '<p class="stat-line" style="padding:8px">No heroes created by you yet.</p>'}</div>
          ${myCards ? glossLine(["hp", "wp"]) : ""}
          <div class="fleuron-div" aria-hidden="true"></div>
          <p class="stat-line make-head">Make another hero:</p>
          ${makeRow.replace('class="make-tile primary"', 'class="make-tile"')}`;
      }
      const root = el(`<div>${body}</div>`);
      root.insertBefore(helpBox("Heroes", [
        "<b>Quick hero</b> rolls a random, rules-legal hero in one tap.",
        "<b>Pre-made</b> gives you a Core Set hero; <b>Build</b> walks you through every choice.",
        "Tap any hero card to open its full sheet.",
        "In a party campaign, toggle a card's <b>In Party / Private</b> chip to share or hide that hero."
      ]), root.firstChild);
      const pb = renderPartyBanner(); if (pb) root.insertBefore(pb, root.firstChild);
      root.querySelector("#new-hero").addEventListener("click", () => Wizard.start());
      root.querySelector("#quick-hero").addEventListener("click", () => Wizard.quick());
      root.querySelector("#use-pregen").addEventListener("click", () => Pregens.open());
      root.querySelector("#open-tutorial")?.addEventListener("click", () => Screens.openTutorial());
      root.querySelector(".resume-card[data-resume]")?.addEventListener("click", (e) => Sheet.open(e.currentTarget.dataset.resume));
      root.querySelector(".adv-continue")?.addEventListener("click", () => Router.go("story"));
      root.querySelectorAll(".card[data-id]").forEach((card) => {
        card.addEventListener("click", (e) => {
          if (e.target.closest(".btn-toggle-party")) return;
          Sheet.open(card.dataset.id);
        });
        card.addEventListener("keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && e.target === card) { e.preventDefault(); Sheet.open(card.dataset.id); } });
      });
      root.querySelectorAll(".btn-toggle-party").forEach(btn => {
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          Store.toggleParty(btn.dataset.id);
          Router.go("home");
        });
      });
      return root;
    },

    party() { return Combat.view(); },

    rules() { return rulesScreen(); },

    about() {
      const installed = window.matchMedia("(display-mode: standalone)").matches;
      const root = el(`
        <div>
          ${sectionTitle("Settings")}
          <div class="panel preset-panel"><h3>How do you play?</h3><div class="preset-grid"></div></div>
          <details class="panel adv-set"><summary>Advanced settings</summary>
          <div class="panel" id="settings-panel"><h3>Content</h3></div>
          <div class="panel">
            <h3>Dragonbane Player</h3>
            <p class="meta">Locally persistent character sheet, wizard, and initiative tracker for the <b>Dragonbane RPG</b> (Fria Ligan).</p>
            <p class="stat-line">Zero telemetry, full offline support, PWA installable. Works entirely out of your browser's local storage.</p>
          </div>
          <div class="panel">
            <h3>Data management</h3>
            <div class="rest-row">
              <button class="btn secondary data-btn" id="btn-export">⬇ Export heroes (JSON)</button>
              <button class="btn secondary data-btn" id="btn-import">⬆ Import heroes (JSON)</button>
              <button class="btn secondary data-btn" id="btn-report" data-bot="report-open">Make a problem report</button>
              <button class="btn danger-ghost data-btn" id="btn-newstory" data-bot="settings-newstory">Start a new story</button>
              <button class="btn danger-ghost data-btn" id="btn-clear">Clear all storage</button>
            </div>
            <div class="toggle-row rec-row">
              <div class="tr-text"><b>Record my taps</b><span class="tr-desc">Keeps the screens you open, buttons you tap, messages and errors for a problem report — never what you type. Stays on this device. A red dot shows on the Book tab while it's on.</span></div>
              <button type="button" class="toggle" role="switch" id="rec-taps" data-bot="record-taps" aria-checked="false" aria-label="Record my taps"><span class="knob"></span></button>
            </div>
            <input type="file" id="file-import" accept=".json" style="display:none">
          </div>
          </details>
        </div>`);

      root.insertBefore(helpBox("Settings", [
        "Pick how you play: <b>Story table</b>, <b>Solo</b> or <b>Full rules</b> — each sets the switches for you.",
        "<b>Experience</b> sets how much the app shows and explains on this device.",
        "<b>Advanced settings</b> hold every switch (Book of Magic, Solo Mode, GM Screen, GM Automation) and export / import / clear.",
        "<b>Multiplayer</b>: <b>Create</b> a campaign (get a join code) or <b>Join</b> one to sync your party.",
        "Optionally <b>Link Google</b> to back up characters across devices.",
        "<b>Export / Import / Clear</b> manage your locally-stored heroes."
      ]), root.firstChild);
      const sp = root.querySelector("#settings-panel");
      const lvl = Settings.level();
      const row0 = el(`<div class="toggle-row lvl-row"><div><b>Experience</b><br><span class="stat-line">How much the app shows and explains on this device.</span></div></div>`);
      const seg = el(`<div class="seg lvl-seg" role="group" aria-label="Experience level"></div>`);
      [["beginner", "New"], ["standard", "Some"], ["expert", "Veteran"]].forEach(([k, l]) => {
        const b = el(`<button type="button" id="lvl-${k}" aria-pressed="${lvl === k}">${l}</button>`);
        b.onclick = () => { Settings.setLevel(k); Table.applyBeginner(); Table.render(); Router.go("about"); };
        seg.appendChild(b);
      });
      row0.appendChild(seg); sp.appendChild(row0);
      const tour = el(`<button type="button" class="btn ghost block u-mt2" id="btn-tour">${icon("compass", "ic")} Show me around</button>`);
      tour.onclick = () => { const h = Store.list()[0]; if (!h) { showToast("Make a hero first — the tour runs on the hero sheet."); return; } Coach.start(); Sheet.open(localStorage.getItem("dragonbane.lastHero") && Store.get(localStorage.getItem("dragonbane.lastHero")) ? localStorage.getItem("dragonbane.lastHero") : h.id); };
      sp.appendChild(el(`<div style="margin-top:10px;border-top:1px solid var(--border)"></div>`));
      const bom = Settings.bookOfMagic();
      const row = el(`<div class="toggle-row"><div><b>Book of Magic content</b><br><span class="stat-line">Adds the 9 new schools &amp; extra spells to the Rules browser and character creation. Revised core spells apply either way.</span></div></div>`);
      const tog = el(`<button class="toggle ${bom ? "on" : ""}" role="switch" aria-checked="${bom}"><span class="knob"></span></button>`);
      tog.onclick = () => { Settings.set("bookOfMagic", !Settings.bookOfMagic()); Router.go("about"); };
      row.appendChild(tog); sp.appendChild(row);

      const sm = Settings.soloMode();
      const row2 = el(`<div class="toggle-row" style="margin-top:10px;border-top:1px solid var(--border);padding-top:10px"><div><b>Solo Mode Campaign</b><br><span class="stat-line">Unlocks solo heroic abilities (Army of One, Sole Survivor) during character creation.</span></div></div>`);
      const tog2 = el(`<button class="toggle ${sm ? "on" : ""}" role="switch" aria-checked="${sm}"><span class="knob"></span></button>`);
      tog2.onclick = () => { Settings.set("soloMode", !Settings.soloMode()); Router.go("about"); };
      row2.appendChild(tog2); sp.appendChild(row2);

      const gm = Settings.gmAutomation();
      const row3 = el(`<div class="toggle-row" style="margin-top:10px;border-top:1px solid var(--border);padding-top:10px"><div><b>Advanced / GM Automation</b><br><span class="stat-line">Reveals an optional GM panel on the sheet: time clock (rounds/stretches/shifts), round-rest once-per-shift, light burn-out, sleep deprivation, cold &amp; disease, fear attacks, and concentration interruption.</span></div></div>`);
      const tog3 = el(`<button class="toggle ${gm ? "on" : ""}" role="switch" aria-checked="${gm}"><span class="knob"></span></button>`);
      tog3.onclick = () => { Settings.set("gmAutomation", !Settings.gmAutomation()); Router.go("about"); };
      row3.appendChild(tog3); sp.appendChild(row3);

      const gs = GM.enabled();
      const row4 = el(`<div class="toggle-row" style="margin-top:10px;border-top:1px solid var(--border);padding-top:10px"><div><b>GM Screen</b><br><span class="stat-line">Adds a 🎲 GM tab: a live party panel (HP/WP/conditions), peek any sheet, drop monsters/NPCs into combat, hand out damage/conditions/fear, plus glanceable GM reference tables. Defaults on for a campaign GM; this toggle overrides.</span></div></div>`);
      const tog4 = el(`<button class="toggle ${gs ? "on" : ""}" role="switch" aria-checked="${gs}"><span class="knob"></span></button>`);
      tog4.onclick = () => { Settings.set("gmScreen", !GM.enabled()); Router.go("about"); };
      row4.appendChild(tog4); sp.appendChild(row4);
      if (!(Sync.enabled && Sync.campaign)) row4.appendChild(el(`<p class="tr-need">🔗 Party features — live party panel, messages, roll requests, party actions and handing out pre-gens — need a synced campaign (<b>Multiplayer</b> below). Without one, the GM tab runs on this device only.</p>`));
      // Group the toggles: Content (what's in the rules) vs Play style (how this device plays).
      {
        const rows = [...sp.querySelectorAll(":scope > .toggle-row")]; // beginner, book of magic, solo, gm automation, gm screen
        sp.querySelectorAll(":scope > div:not(.toggle-row)").forEach((d) => d.remove());
        const [rBeg, rBom, rSolo, rAuto, rGm] = rows;
        sp.append(rBom, el(`<h3 class="set-h">Play style</h3>`), rSolo, rGm, rAuto);
        // Presets: one tap sets the switches for a style of play.
        const PRESETS = [
          ["people", "Story table", "A GM tells the story", { soloMode: false, gmAutomation: false, bookOfMagic: false }],
          ["compass", "Solo", "The app is the world", { soloMode: true, gmAutomation: false }],
          ["book", "Full rules", "Book of Magic + GM automation", { bookOfMagic: true, gmAutomation: true }],
        ];
        const pg = root.querySelector(".preset-grid");
        PRESETS.forEach(([ic, title, line, set]) => {
          const on = Object.entries(set).every(([k, v]) => !!Settings.get(k) === v);
          const b = el(`<button type="button" class="preset-card" aria-pressed="${on}">${icon(ic, "ic pc-ic")}<b>${title}</b><small>${line}</small></button>`);
          b.onclick = () => { Object.entries(set).forEach(([k, v]) => Settings.set(k, v)); showToast(`${title}: set.`, "success"); Router.go("about"); };
          pg.appendChild(b);
        });
        const pp = root.querySelector(".preset-panel");
        pp.append(rBeg, tour);
        rows.forEach((r) => { r.style.marginTop = ""; r.style.borderTop = ""; r.style.paddingTop = ""; const d = r.querySelector(".stat-line"); if (d) { d.classList.add("tr-desc"); d.onclick = () => d.classList.toggle("open"); } });
      }

      const syncPanel = el(`<div class="panel" id="multiplayer-panel"><h3>Multiplayer &amp; Cloud Sync</h3></div>`);
      if (!Sync.enabled) {
        syncPanel.appendChild(el(`<p class="stat-line">Cloud sync is currently disabled. To enable party sharing across devices, configure your Firebase keys in <code>firebase-config.js</code>.</p>`));
      } else {
        const authName = Sync.user?.isAnonymous ? `Anonymous Player (${Sync.uid.slice(0,6)})` : (Sync.user?.displayName || Sync.user?.email || "Connected Player");
        const authLine = `<p class="stat-line"><b>Identity:</b> ${esc(authName)} ${Sync.user?.isAnonymous ? `<button class="btn ghost small" id="link-google" style="margin-left:8px;padding:2px 8px;font-size:var(--fs-xs)">🔗 Link Google</button>` : '✓ Google Linked'}</p>`;
        syncPanel.appendChild(el(authLine));
        if (Sync.user?.isAnonymous) {
          syncPanel.querySelector("#link-google").onclick = () => Sync.linkGoogle();
        }

        if (!Sync.campaign) {
          const createRow = el(`<div class="u-mt2"><button class="btn secondary block" id="btn-create-camp" data-bot="create-campaign">⚡ Create New Party Campaign</button></div>`);
          createRow.querySelector("#btn-create-camp").onclick = async () => {
            const n = await promptModal("Enter a Campaign / Party Name:", { title: "Create campaign", defaultValue: "Dragonbane Party", okText: "Create" });
            if (n !== null) Sync.createCampaign(n.trim() || "Dragonbane Campaign");
          };
          const joinRow = el(`<div style="display:flex;gap:8px;margin-top:8px">
            <input type="text" id="join-code" class="input" data-bot="join-code" placeholder="Join code (e.g. red-dragon-sword)" style="flex:1;text-transform:uppercase">
            <button class="btn" id="btn-join-camp" data-bot="join-campaign">Join</button>
          </div>`);
          joinRow.querySelector("#btn-join-camp").onclick = () => {
            const code = joinRow.querySelector("#join-code").value.trim();
            if (code) Sync.joinCampaign(code);
          };
          syncPanel.append(createRow, joinRow);
        } else {
          const campInfo = el(`<div style="margin-top:8px;padding:8px;background:var(--bg);border-radius:var(--r-sm);border-left:4px solid var(--accent)">
            <b>Active Campaign:</b> ${esc(Sync.campaign.name)}<br>
            <b>Join Code:</b> <code data-bot="campaign-code" data-bot-code="${esc(Sync.campaign.joinCode)}" data-bot-role="${esc(Sync.campaign.role || "")}" style="font-size:var(--fs-lg);color:var(--accent-ink)">${esc(Sync.campaign.joinCode)}</code><br>
            <span class="stat-line" style="font-size:var(--fs-sm)">Share this code with players so they can join your party.</span>
          </div>`);
          const leaveBtn = el(`<button class="btn ghost block" style="margin-top:8px;color:var(--bad)">Disconnect from Campaign</button>`);
          leaveBtn.onclick = () => Sync.leaveCampaign();
          syncPanel.append(campInfo, leaveBtn);
        }
      }
      root.insertBefore(syncPanel, root.querySelector(".adv-set"));

      root.querySelector("#btn-export").addEventListener("click", () => Screens.export());
      root.querySelector("#btn-import").addEventListener("click", () => root.querySelector("#file-import").click());
      root.querySelector("#file-import").addEventListener("change", (e) => Screens.importFile(e));
      root.querySelector("#btn-report").addEventListener("click", () => Report.open());
      root.querySelector("#btn-newstory").addEventListener("click", () => Adventure.clearStory());
      { const sw = root.querySelector("#rec-taps"); const show = () => { const on = Report.recording(); sw.setAttribute("aria-checked", String(on)); sw.classList.toggle("on", on); }; show(); sw.onclick = () => { Report.setRecording(!Report.recording()); show(); }; }
      root.querySelector("#btn-clear").addEventListener("click", async () => {
        if (await confirmModal("Clear all locally saved heroes and reset the app? This cannot be undone.", { title: "Clear all storage", okText: "Clear everything", danger: true })) {
          Store.clear(); Report.clearRecord(); Router.go("home");
        }
      });
      return root;
    },
    // Download all locally-stored heroes as a JSON file.
    export() {
      const data = JSON.stringify(Store.list(), null, 2);
      const blob = new Blob([data], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = "dragonbane-heroes.json";
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
    // Import heroes from a JSON file (merge by id; imported overrides on conflict).
    importFile(e) {
      const file = e.target.files && e.target.files[0]; if (!file) return;
      const reader = new FileReader();
      reader.onload = (evt) => {
        try {
          const imported = JSON.parse(evt.target.result);
          if (!Array.isArray(imported)) throw new Error("Expected a JSON array of heroes.");
          const byId = {}; Store.list().forEach((c) => { if (c && c.id) byId[c.id] = c; });
          let added = 0, updated = 0;
          imported.forEach((c) => { if (!c || !c.id) return; if (byId[c.id]) updated++; else added++; byId[c.id] = c; });
          Store.save(Object.values(byId));
          showToast(`Imported ${imported.length} hero(es): ${added} added, ${updated} updated.`, "success");
          Router.go("home");
        } catch (err) {
          showToast("Import failed: " + (err.message || err), "error");
        }
      };
      reader.readAsText(file);
    }
  };

  /* =================================================================
   * Router
   * ================================================================= */
