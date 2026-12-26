/* main.js — Dragonbane Player (ES module split of the former app.js IIFE).
   See CLAUDE.md §5 for the module map. */
import { Table } from './table.js';
import { Adventure } from './adventure.js';
import { $, el, GLOSSARY, placeHelp } from './core.js';
import { modal, showToast } from './ui.js';
import { Sync, Theme } from './sync.js';
import { Router } from './router.js';
import { startIcons, icon } from './icons.js';
import { Onboard } from './onboard.js';
import { ruleCard } from './library.js';
import { Report } from './report.js';

export function init() {
    if (typeof Sync !== "undefined") Sync.init();

    const pill = $("#sync-status");
    if (pill) {
      pill.style.cursor = "pointer";
      // Make the clickable status pill operable by keyboard (it's a <span>).
      pill.setAttribute("role", "button");
      pill.setAttribute("tabindex", "0");
      // Its name starts with what it shows ("Local" / "Synced"), so voice control finds it by saying that.
      const nameIt = () => pill.setAttribute("aria-label", `${pill.textContent.trim()} — data storage mode, open multiplayer settings`);
      nameIt(); new MutationObserver(nameIt).observe(pill, { childList: true, characterData: true, subtree: true });
      const activate = () => {
        Router.go("about");
        setTimeout(() => {
          const mp = document.querySelector("#btn-create-camp")?.closest(".panel") || document.querySelector("#rules-search")?.closest(".panel");
          if (mp) mp.scrollIntoView({ behavior: "smooth" });
        }, 100);
      };
      pill.onclick = activate;
      pill.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); activate(); } };
    }

    Theme.init();
    startIcons();
    Report.init();   // the opt-in tap recorder (off until the player switches it on)
    // No zooming (owner's choice): iPhone ignores user-scalable=no for pinches, so stop its pinch gesture
    // and a two-finger touch move. Text size still follows the phone's own text-size setting.
    ["gesturestart", "gesturechange"].forEach((t) => document.addEventListener(t, (e) => e.preventDefault(), { passive: false }));
    document.addEventListener("touchmove", (e) => { if (e.touches && e.touches.length > 1) e.preventDefault(); }, { passive: false });
    // Sticky tab bars sit just under the header; expose its live height.
    const hdr = document.querySelector(".app-header");
    const setHdr = () => { if (hdr) document.documentElement.style.setProperty("--header-h", hdr.offsetHeight + "px"); };
    setHdr();
    if (hdr && window.ResizeObserver) new ResizeObserver(setHdr).observe(hdr);
    window.addEventListener("resize", setHdr);
    // Help ⓘ buttons: whenever a screen mounts, slot its help into the title row.
    const screenEl = $("#screen");
    new MutationObserver(() => placeHelp(screenEl, modal)).observe(screenEl, { childList: true });
    Adventure.init(); // start watching for things to write into the story
    Router.init();
    // Header shrinks to a slim bar once you scroll (hysteresis avoids flicker).
    { let slim = false, raf = 0;
      window.addEventListener("scroll", () => { if (raf) return; raf = requestAnimationFrame(() => { raf = 0; const y = window.scrollY; const next = slim ? y > 16 : y > 64; if (next !== slim) { slim = next; document.documentElement.classList.toggle("hdr-slim", slim); } }); }, { passive: true }); }
    Table.init();
    placeHelp(screenEl, modal);

    // Steppers: hold −/+ to repeat (after 400ms, ~11/s) with a light haptic tick.
    {
      let hold = null, rep = null;
      const stop = () => { clearTimeout(hold); clearInterval(rep); hold = rep = null; };
      document.addEventListener("pointerdown", (e) => {
        const b = e.target.closest && e.target.closest("button.step, button.mini-step");
        if (!b || b.disabled || !/^[−+-]$/.test(b.textContent.trim())) return;
        try { navigator.vibrate && navigator.vibrate(4); } catch (_) {}
        stop(); b.addEventListener("pointerleave", stop, { once: true });
        hold = setTimeout(() => { rep = setInterval(() => { if (!b.isConnected || b.disabled) { stop(); return; } b.click(); try { navigator.vibrate && navigator.vibrate(3); } catch (_) {} }, 90); }, 400);
      });
      ["pointerup", "pointercancel"].forEach((ev) => document.addEventListener(ev, stop, true));
      window.addEventListener("blur", stop);
      window.addEventListener("scroll", stop, { passive: true });
    }

    // Swipe left/right on a tab pane (sheet, solo) to move between tabs.
    {
      let sx = 0, sy = 0, pane = null;
      document.addEventListener("touchstart", (e) => {
        const t = e.touches[0]; pane = null;
        if (e.touches.length !== 1 || !e.target.closest) return;
        if (e.target.closest("input, textarea, select, .stepper, .roll-ctl, .modal-card, .tabs, [data-noswipe]")) return;
        pane = e.target.closest(".tab-panel"); sx = t.clientX; sy = t.clientY;
      }, { passive: true });
      document.addEventListener("touchend", (e) => {
        if (!pane) return; const t = e.changedTouches[0]; const dx = t.clientX - sx, dy = t.clientY - sy; const p = pane; pane = null;
        if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
        const bar = p.parentElement && p.parentElement.querySelector(":scope > .tabs[role='tablist']"); if (!bar) return;
        const tabs = [...bar.querySelectorAll(".tab")]; const i = tabs.findIndex((b) => b.getAttribute("aria-selected") === "true");
        const next = tabs[i + (dx < 0 ? 1 : -1)]; if (next) next.click();
      }, { passive: true });
    }

    // Layout polish on every render: textareas fit their text, titles that wrap
    // move their ornament under the text, and plain panel titles get an icon.
    {
      const sized = CSS.supports && CSS.supports("field-sizing", "content");
      const fit = (t) => { if (sized || !t || t.tagName !== "TEXTAREA" || !t.offsetParent) return; t.style.height = "auto"; t.style.height = t.scrollHeight + 2 + "px"; };
      document.addEventListener("input", (e) => fit(e.target));
      const H3_ICON = [[/^conditions/i, "swirl"], [/^skills/i, "target"], [/^abilities/i, "bolt"], [/^inventory/i, "pack"], [/^money/i, "scales"], [/^character/i, "person"],
        [/^party\b/i, "people"], [/^drop into combat/i, "swords"], [/^gm reference/i, "book"], [/^content/i, "book"], [/^play style/i, "dice"], [/^dragonbane player/i, "dragon"],
        [/^data management/i, "gear"], [/^multiplayer/i, "link"], [/^dying/i, "skull"], [/^familiar/i, "eye"], [/^summons/i, "people"], [/^active spells/i, "timer"], [/^equipped/i, "shield"], [/^gm messages/i, "horn"]];
      const polish = () => {
        const root = $("#screen"); if (!root) return;
        root.querySelectorAll(".panel > h3").forEach((h) => {
          if (h.dataset.ico || h.querySelector("svg, img")) return;
          h.dataset.ico = "1";
          const hit = H3_ICON.find(([re]) => re.test(h.textContent.trim()));
          if (hit) h.insertAdjacentHTML("afterbegin", icon(hit[1], "ic h3-ic"));
        });
        root.querySelectorAll(".section-title, .panel > h3").forEach((t) => {
          if (!t.offsetParent) return;
          const h = t.matches("h3") ? t : t.querySelector("h2"); if (!h) return;
          t.classList.remove("t-wrap");
          const lh = parseFloat(getComputedStyle(h).lineHeight) || parseFloat(getComputedStyle(h).fontSize) * 1.25;
          const textH = h.matches("h3") ? [...h.childNodes].reduce((m, n) => { const r = document.createRange(); r.selectNodeContents(n); return Math.max(m, r.getBoundingClientRect().height); }, 0) : h.offsetHeight;
          if (textH > lh * 1.5) t.classList.add("t-wrap");
        });
        root.querySelectorAll("textarea").forEach(fit);
      };
      let raf = 0; const soon = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; polish(); }); };
      new MutationObserver(soon).observe(screenEl, { childList: true, subtree: true });
      window.addEventListener("resize", soon);
      document.addEventListener("click", (e) => {
        if (e.target.closest && e.target.closest(".tab, details > summary")) soon();
        document.querySelectorAll(".row-top-actions.open").forEach((x) => { if (!x.contains(e.target)) { x.classList.remove("open"); const b = x.querySelector(".cb-more-btn"); if (b) b.setAttribute("aria-expanded", "false"); } });
      });
      soon();
    }

    // Rule cards: press and hold (or right-click) anything tagged data-rule to read its rule.
    {
      let timer = 0, fired = false, sx = 0, sy = 0;
      const show = (node) => { const card = ruleCard(node.dataset.rule); if (!card) return false; const m = modal(card.title); m.body.appendChild(el(`<div class="rule-card">${card.html}</div>`)); try { navigator.vibrate && navigator.vibrate(12); } catch (_) {} return true; };
      document.addEventListener("pointerdown", (e) => {
        const n = e.target.closest && e.target.closest("[data-rule]"); fired = false; clearTimeout(timer);
        if (!n || e.button > 0) return; sx = e.clientX; sy = e.clientY;
        timer = setTimeout(() => { fired = show(n); }, 520);
      });
      document.addEventListener("pointermove", (e) => { if (timer && (Math.abs(e.clientX - sx) > 10 || Math.abs(e.clientY - sy) > 10)) clearTimeout(timer); }, { passive: true });
      ["pointerup", "pointercancel"].forEach((ev) => document.addEventListener(ev, () => clearTimeout(timer)));
      // A long press must not also toggle/roll the thing underneath.
      document.addEventListener("click", (e) => { if (fired && e.target.closest && e.target.closest("[data-rule]")) { e.stopPropagation(); e.preventDefault(); fired = false; } }, true);
      document.addEventListener("contextmenu", (e) => { const n = e.target.closest && e.target.closest("[data-rule]"); if (!n) return; e.preventDefault(); clearTimeout(timer); if (!fired) fired = show(n); });
    }

    // Inline glossary: tap (or Enter/Space on) any .gloss token to show its definition.
    const showGloss = (node) => { const d = GLOSSARY[node.dataset.gloss]; if (d) showToast(d); };
    document.addEventListener("click", (e) => { const g = e.target.closest && e.target.closest("[data-gloss]"); if (g) { e.preventDefault(); showGloss(g); } });
    document.addEventListener("keydown", (e) => { if (e.key !== "Enter" && e.key !== " ") return; const g = e.target.closest && e.target.closest("[data-gloss]"); if (g) { e.preventDefault(); showGloss(g); } });

    // ---- PWA update detection ----
    // Show a persistent "reload to update" toast whenever a new deploy is
    // available — for browser tabs AND installed (home-screen) PWAs. An
    // installed app can stay resident for a long time, so we don't rely on the
    // browser's own periodic service-worker check: we actively poll for a new
    // worker on load, whenever the app regains focus (reopening it), and hourly.
    // (A new worker is only detected when service-worker.js changes — i.e. when
    // CACHE_VERSION is bumped, which every code push does per §7B/§9.)
    if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
      let updateToastShown = false;
      const showUpdateToast = () => {
        if (updateToastShown) return;
        updateToastShown = true;
        const toast = el(`<div class="update-toast" role="alert" title="Reload to load the latest version">🔄 Update available — tap to reload</div>`);
        const dismiss = el(`<button class="update-toast-x" aria-label="Dismiss update notice">✕</button>`);
        dismiss.onclick = (e) => { e.stopPropagation(); toast.remove(); };
        toast.onclick = () => window.location.reload();
        toast.appendChild(dismiss);
        document.body.appendChild(toast);
      };
      navigator.serviceWorker.register("service-worker.js", { updateViaCache: "none" }).then((reg) => {
        // A newer worker may already be waiting (updated while the app was closed).
        if (reg.waiting && navigator.serviceWorker.controller) showUpdateToast();
        // A new worker started installing — prompt once it's ready, but only if a
        // controller already exists (so the very first install stays silent).
        reg.addEventListener("updatefound", () => {
          const newWorker = reg.installing;
          if (!newWorker) return;
          newWorker.addEventListener("statechange", () => {
            if (newWorker.state === "installed" && navigator.serviceWorker.controller) showUpdateToast();
          });
        });
        // Actively check for a new deploy (a resident installed PWA may not
        // trigger the browser's own update check for a long time).
        const checkForUpdate = () => { reg.update().catch(() => {}); };
        document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") checkForUpdate(); });
        window.addEventListener("focus", checkForUpdate);
        setInterval(checkForUpdate, 60 * 60 * 1000); // hourly while open
      }).catch(() => {});
    }

    if (!window.DRAGONBANE) {
      $("#screen").innerHTML = `<div class="panel notice">Could not load the rules library (data.js). Check that all files are served together.</div>`;
    }

    // First run: the three-question welcome (level → how you play → get a hero).
    try { if (window.DRAGONBANE && !localStorage.getItem(Onboard.KEY)) Onboard.start(); } catch (_) {}
  }

  document.addEventListener("DOMContentLoaded", init);

