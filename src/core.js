/* core.js — Dragonbane Player (ES module split of the former app.js IIFE).
   See CLAUDE.md §5 for the module map. */
export const DB = window.DRAGONBANE || {};

export const $ = (sel, root = document) => root.querySelector(sel);


export const FANTASY_WORDS = ["dragon","demon","sword","shield","spear","mage","knight","wolf","falcon","griffon","shadow","flame","frost","storm","thunder","crown","skull","rune","iron","gold","ruby","emerald","forest","mountain","river","cavern","tower","castle","keep","dungeon","red","blue","dark","light","wild","ancient","mighty","silent","broken","golden"];


export const el = (html) => { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstChild; };

export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

export const sectionTitle = (t) => `<div class="section-title"><h2>${esc(t)}</h2><span class="rule"></span></div>`;

export const uid = () => "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

export const mountScreen = (node) => { const s = $("#screen"); s.innerHTML = ""; s.dataset.route = "form"; s.dataset.botRoute = "form"; node.classList.add("screen-in"); s.appendChild(node); window.scrollTo(0, 0); try { window.dispatchEvent(new Event("screen:mounted")); } catch (_) {} };

// Collapsed "how to use" help accordion for a screen. steps = array of HTML
// bullet strings (already trusted markup). Returns a <details> DOM node.
// Per-screen "How to use" help: a compact ⓘ button that sits in the screen's
// section-title row (placed by placeHelp) and opens the steps in a dialog.
// The steps stay in the DOM (hidden) so text search and tests still see them.
export const helpBox = (title, steps) => {
    const w = el(`<span class="help-wrap"><button type="button" class="help-btn" aria-haspopup="dialog" title="How to use — ${esc(title)}"><span class="help-i" aria-hidden="true">i</span><span class="ic-t">How to use — ${esc(title)}</span></button><div class="help-steps" hidden></div></span>`);
    w.dataset.title = title;
    const box = w.querySelector(".help-steps");
    const ul = document.createElement("ul");
    ul.className = "stat-line help-list";
    (steps || []).forEach((s) => { const li = document.createElement("li"); li.innerHTML = s; ul.appendChild(li); });
    box.appendChild(ul);
    w.steps = box;
    return w;
  };

// Move each unplaced help button into the screen's title row (or the sheet's
// back-button row) and wire it to open its steps in a dialog.
export const placeHelp = (root, openModal) => {
    (root || document).querySelectorAll(".help-wrap:not([data-placed])").forEach((w) => {
      const scope = w.closest("#screen") || root;
      const target = scope && (scope.querySelector(".section-title") || scope.querySelector(".wiz-head"));
      if (target && !target.contains(w)) target.appendChild(w);
      w.dataset.placed = "1";
      const btn = w.querySelector(".help-btn"), box = w.querySelector(".help-steps");
      btn.onclick = () => {
        const m = openModal(`How to use — ${w.dataset.title}`);
        box.hidden = false; m.body.appendChild(box);
        const prev = m.back._onClose;
        m.back._onClose = () => { box.hidden = true; w.appendChild(box); if (typeof prev === "function") prev(); };
      };
    });
  };

  /* =================================================================
   * Dice + rules calculations (from data.js tables)
   * ================================================================= */

export const Dice = {
    _log: null,
    d(sides) { const v = Math.floor(Math.random() * sides) + 1; if (this._log) this._log.push([sides, v]); return v; },
    // Record every die rolled between capture() and take() (for dice-face visuals).
    capture() { this._log = []; },
    take() { const l = this._log || []; this._log = null; return l; },
    // Parse and roll a spec like "D6", "2D8", "4D6".
    roll(spec) {
      const str = String(spec).replace(/\s+/g, "");
      if (/^[+-]?(\d*d\d+|\d+)([+-](\d*d\d+|\d+))+$/i.test(str)) {
        return str.match(/[+-]?(\d*d\d+|\d+)/gi).reduce((t, term) => t + (term[0] === "-" ? -1 : 1) * this.roll(term.replace(/^[+-]/, "")), 0);
      }
      const m = /^(\d*)d(\d+)$/i.exec(str);
      if (!m) return parseInt(spec, 10) || 0;
      const n = parseInt(m[1] || "1", 10), sides = parseInt(m[2], 10);
      let t = 0; for (let i = 0; i < n; i++) t += this.d(sides);
      return t;
    },
    // 4D6, drop the lowest die → 3-18.
    attribute() {
      const r = [this.d(6), this.d(6), this.d(6), this.d(6)].sort((a, b) => a - b);
      this.lastAttr = r; // kept for the wizard's 4D6 face display
      return r[1] + r[2] + r[3];
    }
  };


// Inline glossary — term key → plain definition. `gloss(term,label)` wraps text
// in a tap/hover-to-define token; a delegated handler in main.js shows the def.
export const GLOSSARY = {
    hp: "Hit Points — the damage you can take before dropping (0 = dying).",
    wp: "Willpower Points — the fuel for spells and heroic abilities.",
    boon: "An easier roll: roll one extra D20 and keep the lowest.",
    bane: "A harder roll: roll one extra D20 and keep the highest.",
    push: "Re-roll a failed check by taking a Condition.",
    dragon: "A natural 1 on the D20 — a critical success.",
    demon: "A natural 20 on the D20 — a fumble.",
    condition: "One of six states (Exhausted/Sickly/Dazed/Angry/Scared/Disheartened); each banes rolls using its attribute.",
    "damage bonus": "Extra damage die from a high STR/AGL: +D4 at 13–16, +D6 at 17+.",
    encumbrance: "Carry limit = STR ÷ 2 (rounded up). Over it, you must roll STR to move.",
    movement: "How many metres you can move on your turn.",
    round: "About 10 seconds — one combat turn each.",
    stretch: "A short rest of a few minutes.",
    shift: "About 6 hours (Morning, Day, Evening, or Night).",
    d20: "A twenty-sided die. Roll your skill level or lower to succeed.",
    d6: "A six-sided die.",
    initiative: "Turn order — the lowest card acts first.",
    pl: "Power level — how strong you cast a spell (2 WP per level).",
    ferocity: "How many attacks a monster makes each turn."
  };
// Plain words for New players: one line naming each game word on screen, each tappable for more.
// Hidden unless the device's level is New (body.lvl-beginner). Shown once per dialog.
const PLAIN = { hp: ["HP", "health"], wp: ["WP", "willpower, spent on magic and abilities"], d20: ["d20", "a twenty-sided die"], d6: ["D6", "a six-sided die"],
  bane: ["Bane", "a harder roll"], boon: ["Boon", "an easier roll"], push: ["Push", "try again at a cost"], shift: ["shift", "a quarter of a day"],
  stretch: ["stretch", "about fifteen minutes"], initiative: ["initiative", "turn order"], pl: ["PL", "power level"], ferocity: ["Ferocity", "attacks each turn"] };
export const glossFor = (text, keys = Object.keys(PLAIN)) => { const t = " " + String(text || "") + " "; const k = keys.filter((x) => new RegExp(`(^|[^a-z])${PLAIN[x][0]}([^a-z]|$)`, "i").test(t)); return k.length ? glossLine(k) : ""; };
// A short lead line, with the longer explanation folded under a closed "Why?" (one line above the controls).
export const leadWhy = (lead, more, bot = "") => `<div class="lead-why"${bot ? ` data-bot="${bot}"` : ""}>${lead ? `<p class="stat-line u-m0">${lead}</p>` : ""}<details class="why"><summary>Why?</summary><p class="stat-line">${more}</p></details></div>`;
export const glossLine = (keys) => `<p class="plain-words">${keys.filter((k) => PLAIN[k]).map((k) => `${gloss(k, PLAIN[k][0])} = ${PLAIN[k][1]}`).join(" · ")}</p>`;

export const gloss = (term, label) => `<span class="gloss" data-gloss="${esc(term)}" title="${esc(GLOSSARY[term] || "")}" role="button" tabindex="0">${esc(label != null ? label : term)}</span>`;
// Same, with trusted markup inside (e.g. an icon + a number).
export const glossHtml = (term, html) => `<span class="gloss" data-gloss="${esc(term)}" title="${esc(GLOSSARY[term] || "")}" role="button" tabindex="0">${html}</span>`;

export const MAGICX = window.DRAGONBANE_MAGIC || {};

export const CORE_SCHOOLS = ["general", "animism", "elementalism", "mentalism"];

export const MISHAPS = [
    "The magical powers leave you Dazed.",
    "The spellcasting suddenly makes you Exhausted.",
    "The energies take a toll on your body and make you Sickly.",
    "You lose control of the spell, which makes you very Angry.",
    "The spell subjects you to demonic visions that leave you Scared.",
    "You see the world beyond the veil and feel Disheartened.",
    "The magic ravages your body, inflicting D6 damage per power level.",
    "The spell drains your willpower; you lose D6 WP per power level.",
    "The spell gives rise to a magical disease (virulence 3D6); you and everyone you contact this shift are exposed.",
    "Another random spell of yours activates instead, same target and power level.",
    "You vomit a frog the moment you tell a lie. Roll D4 each morning; on a 1 it ends (or DISPEL).",
    "Any gold or silver you touch withers to dust. Roll D4 each morning; on a 1 it ends (or DISPEL).",
    "The spell blinds you (act as in total darkness). Roll D4 each morning; on a 1 you recover (or DISPEL).",
    "Amnesia — you forget who you and the other PCs are. Roll D4 each morning; on a 1 it returns.",
    "The spell also affects a friend/unintended victim (a healing spell affects an enemy).",
    "The spell backfires — an offensive spell hits you; a protecting/healing spell inflicts damage.",
    "You turn into an animal (D6: cat/fox/goat/wolf/deer/bear). Roll D4 each morning; on a 1 you revert.",
    "You become one age category younger (attributes change, skills don't). Permanent.",
    "You become one age category older (attributes change, skills don't). Permanent.",
    "Your magic attracts a demon, which shows up within the shift to cause trouble (GM's call)."
  ];

export const CONDITION_BY_MISHAP = ["dazed","exhausted","sickly","angry","scared","disheartened"];

