/* Dragonbane referee — re-works results the app shows and reports a mismatch.
   Written from the core rules (§3 of CLAUDE.md / the rulebook), independently of the
   app's code: it only sees what is on screen. Every check returns a list of findings. */

const num = (v) => (v === "" || v == null ? null : Number(v));

// d20 roll-under: 1 = Dragon (success), 20 = Demon (failure), else roll ≤ target succeeds.
// With boons/banes the kept die is the lowest/highest of the dice thrown.
function roll(r) {
  const out = [];
  if (!r) return out;
  const n = num(r.roll), t = num(String(r.target || "").replace(/[^0-9]/g, ""));
  if (!(n >= 1 && n <= 20)) out.push({ type: "rules", message: `A d20 showed ${r.roll}` });
  const expect = n === 1 ? "dragon" : n === 20 ? "demon" : t != null ? (n <= t ? "ok" : "bad") : null;
  if (expect && r.outcome !== expect) out.push({ type: "rules", message: `d20 ${n} vs ${t} should be ${expect}, the app said ${r.outcome}` });
  const dice = String(r.dice || "").split(",").filter(Boolean).map(Number);
  if (dice.length > 1 && n !== Math.min(...dice) && n !== Math.max(...dice)) out.push({ type: "rules", message: `Kept die ${n} is neither the lowest nor the highest of ${dice.join(", ")} (boon/bane)` });
  if (dice.length && !dice.includes(n)) out.push({ type: "rules", message: `Kept die ${n} is not among the dice thrown (${dice.join(", ")})` });
  return out;
}

// Damage: armor is subtracted (unless the attack ignores it), HP never below 0;
// a hero already at 0 HP takes no HP loss (it is a failed death roll instead).
function damage({ raw, armor, ignore, kind, before, after, appliedNet }) {
  const out = [];
  const net = Math.max(0, raw - (ignore ? 0 : armor));
  if (appliedNet != null && appliedNet !== net) out.push({ type: "rules", message: `${raw} damage vs armor ${ignore ? "0 (ignored)" : armor} should deal ${net}, the app dealt ${appliedNet}` });
  if (before == null || after == null) return out;
  const expect = kind === "hero" && before <= 0 ? 0 : Math.max(0, before - net);
  if (after !== expect) out.push({ type: "rules", message: `HP ${before} − ${net} should leave ${expect}, the fight card shows ${after}` });
  return out;
}

// Death rolls: d20 ≤ CON succeeds; Dragon = 2 successes, Demon = 2 failures;
// 3 successes → stabilise with D6 HP; 3 failures → dead.
function death(before, res) {
  const out = [];
  if (!res) return out;
  const n = num(res.roll), con = num(res.con);
  let s = num(before && before.successes) || 0, f = num(before && before.failures) || 0;
  if (n === 1) s += 2; else if (n === 20) f += 2; else if (n <= con) s += 1; else f += 1;
  s = Math.min(3, s); f = Math.min(3, f);
  const dead = f >= 3, stab = !dead && s >= 3;
  if (!!res.dead !== dead) out.push({ type: "rules", message: `Death roll ${n} vs CON ${con} (${before ? before.successes : 0}✓/${before ? before.failures : 0}✗ before): dead should be ${dead}` });
  if (!!res.stabilized !== stab) out.push({ type: "rules", message: `Death roll ${n} vs CON ${con}: stabilised should be ${stab}` });
  if (!dead && !stab && (num(res.successes) !== s || num(res.failures) !== f)) out.push({ type: "rules", message: `Death tally should be ${s}✓/${f}✗, the app shows ${res.successes}✓/${res.failures}✗` });
  if (stab) { const h = num(res.recovered); if (!(h >= 1 && h <= 6)) out.push({ type: "rules", message: `Stabilising should recover D6 HP, got ${res.recovered}` }); }
  return out;
}

// Advancement: roll a d20 per marked skill; above the level → +1 (max 18).
function advancement(rows) {
  const out = [];
  for (const r of rows || []) {
    const n = num(r.roll), b = num(r.before), a = num(r.after);
    const expect = n > b && b < 18 ? Math.min(18, b + 1) : b;
    if (a !== expect) out.push({ type: "rules", message: `${r.skill}: rolled ${n} at level ${b} → should be ${expect}, the app shows ${a}` });
  }
  return out;
}

// The shift clock: Morning → Day → Evening → Night → next day's Morning.
function clock(before, after) {
  const b = { day: num(before.day), shift: num(before.shift) }, a = { day: num(after.day), shift: num(after.shift) };
  const ex = b.shift >= 3 ? { day: b.day + 1, shift: 0 } : { day: b.day, shift: b.shift + 1 };
  return a.day === ex.day && a.shift === ex.shift ? [] : [{ type: "rules", message: `Passing a shift from day ${b.day}/${b.shift} should give ${ex.day}/${ex.shift}, the clock shows ${a.day}/${a.shift}` }];
}

module.exports = { roll, damage, death, advancement, clock, num };
