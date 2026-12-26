/**
 * What a weapon is in its wielder's hands: a rifle that is accurate for a Rifle Master, dice one size larger, an autofire
 * penalty of 2, ranges that reach further. A modifier aimed at "weapon.…" changes it, with the same conditions any modifier
 * has (a weapon group, certain weapons, a state of the wielder).
 *
 * It is worked out on the prepared weapon whenever its wielder's numbers are, so the sheet, the attack window and the roll
 * all read the same. What is stored on the weapon is never touched.
 */
import { SAGA } from "./config.mjs";
import { rollModifiers } from "./modifiers.mjs";

/** The weapon.… modifiers there are. */
export const TRAITS = ["accurate", "steady", "closer", "pointBlank", "bands", "asPistol", "autofire", "brace", "opportunity", "dieStep", "light", "canAutofire", "double", "clubEnd", "throwRange", "smaller", "aimCloser"];

/** Dice of a formula so many sizes larger: d4, d6, d8, d10, d12 and no further. */
export function largerDice(formula, steps) {
  const sizes = [2, 3, 4, 6, 8, 10, 12];
  return !steps ? formula : String(formula ?? "").replace(/d(\d+)/g, (all, n) => { const at = sizes.indexOf(Number(n)); return (at < 0) ? all : `d${sizes[Math.min(sizes.length - 1, Math.max(0, at + steps))]}`; });
}

/** What a weapon's fields become. @param {object} s its fields  @param {(trait: string) => number} of */
export function traitsOn(s, of) {
  const out = {};
  if ( of("accurate") ) out.accuracy = "accurate";
  else if ( of("steady") && (s.accuracy === "inaccurate") ) out.accuracy = "";
  if ( of("closer") ) out.bandsCloser = of("closer");
  if ( of("aimCloser") ) out.aimCloser = of("aimCloser");
  if ( of("pointBlank") ) out.pointBlankMore = of("pointBlank");
  if ( of("bands") ) out.bandsMore = of("bands");
  if ( of("asPistol") ) out.range = "pistol";
  if ( of("autofire") ) out.autofireEased = of("autofire");
  if ( of("brace") ) out.canBrace = true;
  if ( of("opportunity") ) out.opportunity = true;
  if ( of("light") ) out.light = true;
  if ( of("canAutofire") && s.ranged && !s.autofire ) out.autofire = true;
  if ( of("clubEnd") && !s.damage2 ) { out.damage2 = SAGA.club.damage; out.damage2Type = "bludgeoning"; }
  if ( of("throwRange") ) { const n = Math.max(1, of("throwRange")); out.ranges = `${n}/${n}/${n}/${n}`; }
  // (So many sizes smaller in these hands.)
  if ( of("smaller") && s.size ) { const order = Object.keys(SAGA.sizes); out.size = order[Math.max(0, order.indexOf(s.size) - of("smaller"))] ?? s.size; }
  if ( of("double") && !s.damage2 ) out.damage2 = largerDice(s.damage, of("dieStep"));
  if ( of("dieStep") ) { out.damage = largerDice(s.damage, of("dieStep")); if ( s.damage2 ) out.damage2 = largerDice(s.damage2, of("dieStep")); }
  return out;
}

/** What each weapon was before, for the prepared data it was read from. */
const plain = new WeakMap();

/** Called at the end of a creature's preparation. */
export function applyTraits(actor, modifiers) {
  const any = modifiers.reminders.some(r => r.target?.startsWith("weapon.")) || Object.keys(modifiers.totals).some(k => k.startsWith("weapon."));
  for ( const item of actor.itemTypes?.weapon ?? [] ) {
    const s = item.system, had = plain.get(s);
    if ( had ) for ( const [key, value] of Object.entries(had) ) s[key] = value;
    if ( !any ) { if ( had ) plain.delete(s); continue; }
    const names = [item.name, s.activeForm?.label ?? "", s.group ?? "", `id:${item.id}`, ...(s.tags ?? [])].map(t => String(t).trim().toLowerCase()).filter(Boolean);
    const when = [s.ranged ? "ranged" : "melee", ...(s.lightsaber ? ["lightsaber"] : []), ...(s.natural ? ["unarmed", "natural"] : []), ...(((s.range === "thrown") || (s.ranged && s.thrown)) ? ["thrownWeapon"] : []), ...(s.exotic ? ["exotic"] : []), ...(s.area ? ["area"] : []), ...(s.improvised ? ["improvised"] : []),
      (s.hands === 2) ? "twoHanded" : "oneHanded", ...[s.damageType, (s.damageTypeMode === "and") ? s.damageTypeAlt : ""].filter(t => ["energy", "bludgeoning", "piercing", "slashing"].includes(t))];
    const of = trait => (modifiers.totals[`weapon.${trait}`] ?? 0) + rollModifiers(modifiers.reminders, [`weapon.${trait}`], s.group ?? "", { when, weaponNames: names }).bonus;
    const now = traitsOn(s, of);
    if ( !Object.keys(now).length ) { if ( had ) plain.delete(s); continue; }
    plain.set(s, Object.fromEntries(Object.keys(now).map(key => [key, s[key]])));
    for ( const [key, value] of Object.entries(now) ) s[key] = value;
  }
}

/** The penalties of each range band for a weapon, one that counts them as closer included (`aimed`: a scope counts them so after aiming). */
export function penaltiesFor(s, aimed = false) {
  const p = SAGA.rangePenalties, order = ["pointBlank", "short", "medium", "long"];
  const closer = (s?.bandsCloser ?? 0) + (aimed ? (s?.aimCloser ?? 0) : 0);
  return !closer ? p : Object.fromEntries(order.map((band, i) => [band, p[order[Math.max(0, i - closer)]]]));
}

/** The far end of each band, in squares, for a weapon whose bands are longer in these hands. */
export function bandsOf(s, limits) {
  if ( !limits || (!s?.pointBlankMore && !s?.bandsMore) ) return limits;
  return limits.map((far, i) => i ? Math.max(far + ((s.bandsMore ?? 0) * (i + 1)), limits[0] + (s.pointBlankMore ?? 0)) : far + (s.pointBlankMore ?? 0) + (s.bandsMore ?? 0));
}

/** The penalty for autofire with a weapon, braced or not. */
export const autofireOf = (s, braced) => Math.min(0, (braced ? SAGA.bracedPenalty : SAGA.autofirePenalty) + (s?.autofireEased ?? 0));
