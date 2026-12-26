/** The pure parts of a weapon that fires other weapons (see loads.mjs): nothing of Foundry is touched. */
const low = x => String(x ?? "").trim().toLowerCase();

/** What of the one in the chamber the weapon that fires it has. */
export const FROM_LOAD = ["damage", "damage2", "damageType", "damageTypeAlt", "damageTypeMode", "ion", "plainDamage", "ignoresDR", "stun", "stunDamage", "area", "areaRadius", "attackDefense", "leavesCloud", "leavesRounds", "leavesTurn", "leavesHazard", "effects"];

/** So many dice more or fewer on the first dice of a formula: never under one. */
export const diceMoved = (formula, by) => by ? String(formula ?? "").replace(/(\d+)(?=d\d)/, n => `${Math.max(1, Number(n) + by)}`) : String(formula ?? "");
/** The fields a weapon takes from what is in its chamber. Null: nothing is. */
export function fromLoad(load, by = 0) {
  if ( !load?.system ) return null;
  const out = Object.fromEntries(FROM_LOAD.filter(k => load.system[k] !== undefined).map(k => [k, load.system[k]]));
  for ( const k of ["damage", "damage2", "stunDamage"] ) if ( out[k] ) out[k] = diceMoved(out[k], by);
  return out;
}
/** Those still to be fired, each with its place. */
export const live = loaded => (loaded ?? []).map((l, i) => ({ ...l, i })).filter(l => !l.fired);
/** Whether a thing goes into it. */
export const takes = (s, item) => (item.type === "weapon") && !item.system.loads && (low(item.system.group) === low(s.loads)) && ((item.system.quantity ?? 1) > 0) && (item.system.carry !== "dropped") && ![...(s.loadsNot ?? [])].map(low).includes(low(item.name));

/** What it is loaded with, by kind: { name, img, n, i } (i: the first of them). */
export function kindsIn(loaded) {
  const by = new Map();
  for ( const l of live(loaded) ) { const k = by.get(low(l.name)); if ( k ) k.n++; else by.set(low(l.name), { name: l.name, img: l.img, n: 1, i: l.i }); }
  return [...by.values()];
}
