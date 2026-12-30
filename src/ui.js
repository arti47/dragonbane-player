/* ui.js — Dragonbane Player (ES module split of the former app.js IIFE).
   See CLAUDE.md §5 for the module map. */
import { $, Dice, el, esc } from './core.js';

let __modalSeq = 0;
// Ghost taps: the second half of a quick double tap lands on whatever just appeared under the
// finger (a dialog's first button, the next question, Continue). ghostTap(shownAt, ev) is true for
// a click that is the second tap of a double tap at the same spot, made right after something new
// appeared — swallow those. Programmatic clicks and ordinary taps are never affected.
const downs = [];
// Ghost taps are a touchscreen problem (a finger's double tap); mouse clicks are never held back.
window.addEventListener("pointerdown", (e) => { downs.push({ t: performance.now(), x: e.clientX, y: e.clientY, touch: e.pointerType === "touch" || e.pointerType === "pen" }); if (downs.length > 3) downs.shift(); }, true);
export function ghostTap(shownAt, e) {
  if (!e || !e.isTrusted || downs.length < 2) return false;
  const cur = downs[downs.length - 1], prev = downs[downs.length - 2], now = performance.now();
  return cur.touch && prev.touch && now - shownAt < 300 && prev.t <= shownAt && cur.t - prev.t < 250 && Math.abs(cur.x - prev.x) < 30 && Math.abs(cur.y - prev.y) < 30;
}
// …and the reverse: a dialog closed by a tap shields the page beneath for a moment, so the second
// half of a double tap on its last button doesn't land on whatever was under it.
let shield = null;
window.addEventListener("click", (e) => { if (!shield || !e.isTrusted) return; const cur = downs[downs.length - 1]; if (performance.now() < shield.until && cur && cur.touch && shield.touch && Math.abs(cur.x - shield.x) < 30 && Math.abs(cur.y - shield.y) < 30 && cur.t > shield.t) { e.stopPropagation(); e.preventDefault(); } shield = null; }, true);
export function shieldAfterClose() { const d = downs[downs.length - 1]; if (d && performance.now() - d.t < 400) shield = { until: performance.now() + 250, x: d.x, y: d.y, t: d.t, touch: d.touch }; }
export function guardGhost(node) { const shownAt = performance.now(); node.addEventListener("click", (e) => { if (ghostTap(shownAt, e)) { e.stopPropagation(); e.preventDefault(); } }, true); return node; }

// Keyboard: when what had focus goes away (a screen change, a closed tour bubble), start again at the top of the
// screen — Shift+Tab then reaches the tab bar in a few presses and Tab the screen's first control (found by play-bots ux).
export function focusScreen() {
  const s = document.getElementById("screen"); if (!s) return;
  const a = document.activeElement;
  if (a && a !== document.body && a.isConnected && s.contains(a)) return;
  if (!s.hasAttribute("tabindex")) s.setAttribute("tabindex", "-1");
  try { s.focus({ preventScroll: true }); } catch (_) {}
}

export function modal(title) {
    const titleId = "modal-title-" + (++__modalSeq);
    const back = el(`<div class="modal-back"></div>`);
    const card = el(`<div class="modal-card" data-bot="dialog" role="dialog" aria-modal="true" aria-labelledby="${titleId}" tabindex="-1"></div>`);
    card.appendChild(el(`<div class="modal-head"><h3 id="${titleId}">${esc(title)}</h3></div>`));
    try { window.dispatchEvent(new CustomEvent("ui:dialog", { detail: { title } })); } catch (_) {}   // the tap recorder (only when switched on)
    const x = el(`<button class="icon-btn modal-x" aria-label="Close dialog" data-bot="modal-close">✕</button>`);
    card.querySelector(".modal-head").appendChild(x);
    const body = el(`<div class="modal-body"></div>`);
    card.appendChild(body);
    back.appendChild(card);
    // Remember what had focus so it can be restored when the dialog closes.
    const prevFocus = document.activeElement;
    document.body.appendChild(back);
    guardGhost(back);
    // Size the overlay to the *visible* viewport (excludes the mobile browser
    // toolbar), so the bottom-anchored sheet never slips off-screen. Falls back
    // to the CSS dvh/vh rules when visualViewport is unavailable.
    const vv = window.visualViewport;
    const fit = () => {
      const h = (vv && vv.height) || window.innerHeight;
      back.style.height = h + "px";
      back.style.top = (vv ? vv.offsetTop : 0) + "px";
      card.style.maxHeight = Math.round(h * 0.92) + "px";
    };
    fit();
    if (vv) { vv.addEventListener("resize", fit); vv.addEventListener("scroll", fit); }
    const focusables = () => [...card.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter((n) => !n.disabled && n.offsetParent !== null);
    const close = () => {
      if (vv) { vv.removeEventListener("resize", fit); vv.removeEventListener("scroll", fit); }
      document.removeEventListener("keydown", onKey, true);
      back.remove();
      shieldAfterClose();
      // Restore focus to the control that opened the dialog (a11y).
      if (prevFocus && typeof prevFocus.focus === "function" && document.contains(prevFocus)) prevFocus.focus();
      if (typeof back._onClose === "function") back._onClose();
    };
    // Escape closes; Tab is trapped within the dialog (a11y).
    const onKey = (e) => {
      if (e.key === "Escape") { e.preventDefault(); close(); return; }
      if (e.key !== "Tab") return;
      const f = focusables();
      if (!f.length) { e.preventDefault(); card.focus(); return; }
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey, true);
    back._close = close;
    back.onclick = (e) => { if (e.target === back) close(); };
    x.onclick = close;
    // Move focus into the dialog (first focusable, else the card itself).
    requestAnimationFrame(() => { const f = focusables(); (f[0] || card).focus(); });
    return { body, close, back };
  }

  // Close every open dialog (used on navigation so a stale roll window never
  // lingers over a new screen). Each close resolves its confirm/prompt promise.
  export function closeAllModals() {
    document.querySelectorAll(".modal-back").forEach((b) => { if (typeof b._close === "function") b._close(); else b.remove(); });
  }

  /* =================================================================
   * UX helpers — non-blocking toasts + themed confirm/prompt modals
   * (replace native alert/confirm/prompt so the app stays on-brand and
   *  never freezes the page with a system dialog, esp. on mobile).
   * ================================================================= */

export function showToast(msg, type) {
    try { window.dispatchEvent(new CustomEvent("ui:toast", { detail: { msg, type } })); } catch (_) {}   // the tap recorder (only when switched on)
    const isErr = type === "error" || type === "warn";
    const t = el(`<div class="toast ${type ? "toast-" + type : ""}" data-bot="toast" data-bot-type="${esc(type || "")}" role="${isErr ? "alert" : "status"}">${esc(msg)}</div>`);
    // Stack multiple toasts so they don't overlap; tap an error toast to dismiss.
    const existing = document.querySelectorAll(".toast").length;
    // With a dialog open, notices go to the top so they never cover its buttons (Continue sits at the bottom).
    if (document.querySelector(".modal-back")) { t.style.top = (64 + existing * 46) + "px"; t.style.bottom = "auto"; }
    else t.style.bottom = (84 + existing * 46) + "px";
    t.style.pointerEvents = "auto"; t.style.cursor = "pointer";
    const dur = isErr || type === "undo" ? 5200 : 2600;
    t.style.setProperty("--dur", dur + "ms");
    document.body.appendChild(t);
    requestAnimationFrame(() => t.classList.add("show"));
    const kill = () => { t.classList.remove("show"); setTimeout(() => t.remove(), 300); };
    let timer = setTimeout(kill, dur);
    t.onclick = () => { clearTimeout(timer); kill(); };
    // Swipe sideways to dismiss.
    let x0 = null;
    t.addEventListener("pointerdown", (e) => { x0 = e.clientX; t.style.transition = "none"; });
    t.addEventListener("pointermove", (e) => { if (x0 == null) return; const dx = e.clientX - x0; t.style.transform = `translate(calc(-50% + ${dx}px), 0)`; t.style.opacity = String(Math.max(0.2, 1 - Math.abs(dx) / 160)); });
    const end = (e) => { if (x0 == null) return; const dx = e.clientX - x0; x0 = null; t.style.transition = ""; if (Math.abs(dx) > 60) { clearTimeout(timer); t.onclick = null; t.remove(); } else { t.style.transform = ""; t.style.opacity = ""; } };
    t.addEventListener("pointerup", end); t.addEventListener("pointercancel", end);
    return t;
  }
  // "Removed X · Undo" — a toast with an Undo action (~5s). onUndo restores.
export function showUndoToast(msg, onUndo) {
    const t = showToast(msg, "undo");
    const b = el(`<button type="button" class="undo-btn">Undo</button>`);
    b.onclick = (e) => { e.stopPropagation(); try { onUndo(); } finally { t.remove(); } };
    t.appendChild(b);
    return t;
  }
  // Promise<boolean | dismissValue>. opts: { title, okText, cancelText, danger, dismissValue }

export function confirmModal(message, opts) {
    opts = opts || {};
    return new Promise((resolve) => {
      const m = modal(opts.title || "Confirm");
      m.body.appendChild(el(`<p class="modal-msg">${esc(message)}</p>`));
      const row = el(`<div class="modal-actions"></div>`);
      const cancel = el(`<button class="btn ghost" data-bot="confirm-cancel">${esc(opts.cancelText || "Cancel")}</button>`);
      const ok = el(`<button class="btn ${opts.danger ? "danger" : "block"}" data-bot="confirm-ok">${esc(opts.okText || "OK")}</button>`);
      let done = false;
      const finish = (v) => { if (done) return; done = true; m.close(); resolve(v); };
      // ✕ / Escape / the backdrop answer opts.dismissValue (default false = Cancel). A question whose
      // cancel button does something (e.g. "Start again") passes null, so closing it changes nothing.
      m.back._onClose = () => finish(opts.dismissValue !== undefined ? opts.dismissValue : false);
      cancel.onclick = () => finish(false);
      ok.onclick = () => finish(true);
      row.append(cancel, ok);
      m.body.appendChild(row);
      ok.focus();
    });
  }
  // Promise<string|null> (null = cancelled). opts: { title, defaultValue, inputType, placeholder, okText }

export function promptModal(message, opts) {
    opts = opts || {};
    return new Promise((resolve) => {
      const m = modal(opts.title || "Enter a value");
      if (message) m.body.appendChild(el(`<p class="modal-msg">${esc(message)}</p>`));
      const input = el(`<input class="modal-input" data-bot="prompt-input" type="${opts.inputType || "text"}" placeholder="${esc(opts.placeholder || "")}" value="${esc(opts.defaultValue != null ? opts.defaultValue : "")}">`);
      m.body.appendChild(opts.wrap ? opts.wrap(input) : input);
      const row = el(`<div class="modal-actions"></div>`);
      const cancel = el(`<button class="btn ghost" data-bot="prompt-cancel">Cancel</button>`);
      const ok = el(`<button class="btn block" data-bot="prompt-ok">${esc(opts.okText || "OK")}</button>`);
      let done = false;
      const finish = (v) => { if (done) return; done = true; m.close(); resolve(v); };
      m.back._onClose = () => finish(null);
      cancel.onclick = () => finish(null);
      ok.onclick = () => finish(input.value);
      input.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); finish(input.value); } };
      row.append(cancel, ok);
      m.body.appendChild(row);
      setTimeout(() => { input.focus(); input.select(); }, 30);
    });
  }
  // Expose for any inline handlers / debugging.
  window.showToast = showToast;
  window.confirmModal = confirmModal;
  window.promptModal = promptModal;

  /* =================================================================
   * Dice engine (Phase 3) — skill rolls, damage, spell casting
   * ================================================================= */
