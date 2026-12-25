/**
 * A weapon set to explode (an overload switch).
 *
 *     As a swift action the weapon is set to overload. It is then an improvised thrown weapon (-5 on the ranged attack) that bursts
 *     over 2 squares for double its normal damage dice, as energy damage, and is destroyed.
 *
 * The upgrade gives its weapon a form (a line of its `alters` with a `form`: the doubled dice) and says with `overloadRadius` that in
 * that form the weapon is thrown and bursts, with `overloadAttack` on the throw. Switched to on the weapon's row for the upgrade's
 * `formAction`; the throw is the system's own area attack; when it has been thrown the weapon is destroyed (itemtargets.mjs keeps that).
 */

const ID = "saga-edition";

/**
 * What a weapon is in a form that overloads it. upgrades: the fields of those fitted to it and switched on.
 * @returns {{weapon: object, attack: number}|null}
 */
export function overloadIn(upgrades, label) {
  const u = label ? [...(upgrades ?? [])].find(s => ((s.overloadRadius ?? 0) > 0) && !s.off && [...(s.alters ?? [])].some(a => a.form === label)) : null;
  if ( !u ) return null;
  return { attack: u.overloadAttack ?? 0, weapon: { ranged: true, thrown: true, range: "thrown", ranges: "", accuracy: "", area: "burst", areaRadius: u.overloadRadius, autofire: false, single: true, stun: "", ion: false,
    ammoCapacity: 0, damageType: "energy", damageTypeAlt: "", damageTypeMode: "", improvised: true } };
}

/** The same for a weapon of a creature's. */
export function overloadOf(item, label) {
  const actor = item?.parent;
  if ( !actor?.items || !item.id || !label ) return null;
  return overloadIn(actor.items.filter(u => (u.type === "upgrade") && (u._source?.system?.fittedTo === item.id)).map(u => u._source.system), label);
}

/** Thrown, it is gone: destroyed, and on the ground where it burst. */
export async function spendOverloaded(item) {
  if ( !item?.isOwner || !item.parent ) return;
  await item.update({ "system.broken": true, "system.carry": "dropped", [`flags.${ID}.object`]: { taken: item.system.objectHp ?? 0, steps: 0, destroyed: true } });
}
