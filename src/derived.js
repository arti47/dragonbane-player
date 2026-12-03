/* derived.js — Dragonbane Player (ES module split of the former app.js IIFE).
   See CLAUDE.md §5 for the module map. */
import { DB, Dice } from './core.js';
import { classifyItem, normName, resolveArmorItem, resolveCanonicalSpell, resolveHelmetItem } from './rules.js';

// Apply an INVOLUNTARY condition (monster ability, failed-spell mishap, fear,
// disease) to a character object (mutates ch.state). Per the rules (CLAUDE.md
// §7C F2): if the preferred condition is free, gain it; if it's already held,
// you gain another condition instead ("choose another"); if all six are already
// held, you instead lose D6 WP (or D6 HP if WP is 0). Returns a label describing
// what happened. (Voluntary pushing uses a different rule — it is simply blocked
// once all six are held.) The caller wraps this in a Store.update.
export function applyInvoluntaryConditionTo(ch, preferredKey) {
  if (!ch.state.conditions) ch.state.conditions = {};
  const conds = ch.state.conditions;
  const all = DB.conditions || [];
  const unheld = all.filter((cn) => !conds[cn.key]);
  if (!unheld.length) {
    const d = Dice.roll("D6");
    if ((ch.state.wp || 0) > 0) { ch.state.wp = Math.max(0, ch.state.wp - d); return `all six conditions held → lost ${d} WP`; }
    ch.state.hp = Math.max(0, (ch.state.hp || 0) - d); return `all six conditions held (WP 0) → lost ${d} HP`;
  }
  const targetKey = !conds[preferredKey] ? preferredKey : unheld[0].key;
  conds[targetKey] = true;
  const name = (all.find((c) => c.key === targetKey) || {}).name || targetKey;
  return `gained ${name}`;
}

// A failed fear roll (Rulebook p.53): roll the D8 fear table and apply what the result does to
// this hero (conditions through the involuntary-condition rule, WP lost). Failing the WIL roll
// also ends any concentration spell. Returns { n, row, label } — the caller wraps it in a
// Store.update and shows row.effect (results 4 and 5 also reach other heroes: the GM / players
// apply those).
export function applyFearResult(ch, n) {
  const tbl = DB.fearTable || [];
  if (!n) n = Dice.d(tbl.length || 8);
  const row = tbl.find((x) => x.roll === n) || tbl[0] || { effect: "" };
  const bits = [];
  if (row.wpLoss) { const w = Dice.roll(row.wpLoss); ch.state.wp = Math.max(0, (ch.state.wp || 0) - w); bits.push(`−${w} WP`); }
  if (row.cond) bits.push(applyInvoluntaryConditionTo(ch, row.cond));
  const conc = (ch.effects || []).filter((fx) => fx.concentration);
  if (conc.length) { ch.effects = ch.effects.filter((fx) => !fx.concentration); bits.push(`concentration broken (${conc.map((fx) => fx.name).join(", ")})`); }
  return { n, row, label: bits.join("; ") };
}

export function normalizeInventory(c) {
    if (!c) return;
    if (!c.identity) c.identity = { name: "Unnamed Hero", kin: "Human", profession: "Fighter" };
    if (!c.state) c.state = {};
    if (!c.derived) c.derived = { hpMax: 10, wpMax: 10 };
    if (!c.attributes) c.attributes = {};
    if (!c.skills) c.skills = {};
    if (!Array.isArray(c.abilities)) c.abilities = c.abilities && typeof c.abilities === "object" ? Object.values(c.abilities) : [];
    if (!c.spells) c.spells = { tricks: [], known: [] };
    c.spells.tricks = (c.spells.tricks || []).map(x => resolveCanonicalSpell(x, c.identity?.mageSchool)).filter(Boolean);
    c.spells.known = (c.spells.known || []).map(x => resolveCanonicalSpell(x, c.identity?.mageSchool)).filter(Boolean);
    const inv = c.inventory || (c.inventory = {});
    inv.items = (inv.items || []).map((it) => typeof it === "string"
      ? { name: it, weight: 1, equipped: false }
      : { name: it?.name || "Item", weight: it?.weight == null ? 1 : it.weight, equipped: !!it?.equipped, ...(it?.lit ? { lit: true } : {}), ...(it?.qty != null ? { qty: it.qty } : {}), ...(it?.damaged || it?.durability === 0 ? { damaged: true } : {}) }); // durability is a fixed rating (Rulebook p.46); an old 0 = damaged
    inv.tiny = (inv.tiny || []).map((it) => typeof it === "string" ? { name: it } : it || { name: "Tiny" });
    inv.mementos = (inv.mementos || []).map((m) => typeof m === "string" ? m : m?.name || "");
    inv.money = Object.assign({ gold: 0, silver: 0, copper: 0 }, inv.money || {});
    if (!c.state.conditions) c.state.conditions = {};
    if (!c.state.deathRolls) c.state.deathRolls = { successes: 0, failures: 0 };
    if (!Array.isArray(c.companions)) c.companions = [];
    if (!Array.isArray(c.effects)) c.effects = [];
    if (typeof c.state.wpPenalty !== "number") c.state.wpPenalty = 0;
    if (typeof c.state.weaknessCooldown !== "boolean" && c.state.weaknessCooldown !== "next") c.state.weaknessCooldown = false;
    if (!c.state.teacherTrained || typeof c.state.teacherTrained !== "object") c.state.teacherTrained = {};
    if (c.state.familiar === undefined) c.state.familiar = null;
    if (typeof c.state.prone !== "boolean") c.state.prone = false;
    if (!c.state.time || typeof c.state.time !== "object") c.state.time = { round: 0, stretch: 0, shift: 0 };
    if (typeof c.state.roundRestUsed !== "boolean") c.state.roundRestUsed = false;
    if (typeof c.state.stretchRestUsed !== "boolean") c.state.stretchRestUsed = false;
    if (typeof c.state.awakeShifts !== "number") c.state.awakeShifts = 0;
    if (!c.state.afflictions || typeof c.state.afflictions !== "object") c.state.afflictions = { cold: false, disease: null };
  }
  // Effective max WP after permanent reductions (rituals, corruption); restorable via Focused.

export const abilityCount = (c, name) => (c.abilities || []).filter((a) => a.name === name).length;
  // Effective max HP/WP: Robust adds +2 HP per pick, Focused +2 WP per pick;
  // WP is further reduced by permanent loss (rituals/corruption).

export const eqEnchantBonus = (c, stat) => (c.inventory?.items || []).filter(x => x && x.equipped && x.name.match(new RegExp(stat,"i"))).length * 2;

export const effHpMax = (c) => (c.derived.hpMax || 0) + 2 * abilityCount(c, "Robust") + eqEnchantBonus(c, "Health|Vitality");

export const effWpMax = (c) => Math.max(0, (c.derived.wpMax || 0) + 2 * abilityCount(c, "Focused") + eqEnchantBonus(c, "Willpower|Focus|Mind") - (c.state.wpPenalty || 0));
  // Does a spell summon/raise a creature (gets its own roster entry)?

export function isSummonSpell(sp) {
    // Spells that call up a creature (it gets its own HP on the roster) — judged by the spell's
    // name, since many other spells mention summoning, raising or companions in their text.
    const n = String(sp.name || "").toLowerCase().trim();
    return /^(summon |raise (skeleton|wight|mummy|skeletal horde)|animate (carcass|object)|bestial helper$|golem$|homunculus$|(greater )?familiar$|gnome$|salamander$|sylph$|undine$|beetle swarm$)/.test(n);
  }
  // A spell worth tracking as an ongoing effect (lasting, non-instant duration).

export function isTrackableSpell(sp) { return sp.duration && !/instant/i.test(sp.duration); }

export function isConcentration(sp) { return sp.duration && /concentration/i.test(sp.duration); }

// Carrying capacity: STR ÷ 2 rounded up; a backpack adds 2 (only one counts) — DB.gear "Backpack".
export const encLimit = (c) => Math.ceil((c.attributes.STR || 0) / 2) + ((((c.inventory || {}).items) || []).some((i) => /^backpack\b/i.test(String(i.name || "").trim())) ? 2 : 0);
  // Read a quantity from an item ("Field Ration (×6)" → 6, or it.qty, else 1).

export const itemQty = (it) => { const m = /\(×?\s*(\d+)\)/.exec(it.name || ""); return m ? parseInt(m[1], 10) : (Number(it.qty) || 1); };
  // Slot-based encumbrance (rules-accurate): equipped items are exempt; rations
  // group 4-per-slot; a quiver = 1 slot regardless of arrows; slingstones = 0;
  // coins add 1 slot per 100 total. Heavier items consume ceil(weight) slots.

export const encUsed = (c) => {
    let slots = 0, rations = 0;
    (c.inventory.items || []).forEach((it) => {
      if (it.equipped) return; // worn armor/helmet + weapons-at-hand are exempt
      const n = (it.name || "").toLowerCase();
      if (/ration/.test(n)) { rations += itemQty(it); return; }
      if (/sling.?stone|slingstone/.test(n)) return; // 0 slots
      if (/quiver|arrows|bolts/.test(n)) { slots += 1; return; } // a quiver = 1 slot
      slots += Math.max(0, Math.ceil(Number(it.weight) || 0));
    });
    slots += Math.ceil(rations / 4);
    const money = c.inventory.money || {};
    const coins = (money.gold || 0) + (money.silver || 0) + (money.copper || 0);
    slots += Math.floor(coins / ((DB.currency && DB.currency.coinsPerItem) || 100));
    return slots;
  };
  // The character's currently-equipped armor / helmet DB entries (for banes,
  // metal-magic restriction, and combat armor), derived from equipped items.

export function equippedArmor(c) { const it = (c.inventory.items || []).find((x) => x.equipped && classifyItem(x.name) === "armor"); return it ? resolveArmorItem(it.name) : null; }

export function equippedHelmet(c) { const it = (c.inventory.items || []).find((x) => x.equipped && classifyItem(x.name) === "helmet"); return it ? resolveHelmetItem(it.name) : null; }

/** Total armor rating a hero wears: body armor + helmet (the helmet's rating adds to the armor's). */
export function heroArmor(c) { if (!c || !c.inventory) return 0; const a = equippedArmor(c), h = equippedHelmet(c); return (a ? a.rating || 0 : 0) + (h ? h.rating || 0 : 0); }

/** Apply `net` damage to a character in place. At 0 HP, taking damage counts as one failed death roll (HP stays 0). */
export function damageHero(ch, net) {
  if (!ch || !ch.state || !(net > 0)) return;
  if ((ch.state.hp || 0) <= 0) {
    const dr = ch.state.deathRolls || (ch.state.deathRolls = { successes: 0, failures: 0 });
    dr.failures = Math.min(3, (dr.failures || 0) + 1);
  } else ch.state.hp = Math.max(0, ch.state.hp - net);
}
  // Skills currently baned by worn armor + helmet (e.g. Plate → Acrobatics/Evade/Sneaking).

export function armorBanedSkills(c) {
    const set = new Set();
    const a = equippedArmor(c); if (a) (a.banes || []).forEach((s) => set.add(s));
    const h = equippedHelmet(c); if (h) (h.banes || []).forEach((s) => set.add(s));
    return set;
  }
  // Burn-out die (4/6/8) for a light-source item, from DB.gear (null if not a light).

export function lightDieFor(name) { const g = (DB.gear || []).find((x) => x.lightDie && normName(x.name) === normName(name)); return g ? g.lightDie : null; }

