/**
 * What the fields of Force powers and of their options come to: who may have an option, whom an effect goes on, how a
 * disarm or a rebuke ends. Arithmetic and reading of fields only, testable on its own.
 */

const low = text => String(text ?? "").trim().toLowerCase();
const count = list => list?.size ?? list?.length ?? 0;

/** Whether a character has a talent, feat or other item by name. Several names, with commas: any of them. Empty: always. */
export function hasItem(items, names) {
  const wanted = String(names ?? "").split(",").map(low).filter(Boolean);
  return !wanted.length || [...(items ?? [])].some(i => (i.type !== "forcePower") && wanted.includes(low(i.name)));
}

/** Whether a creature is under every effect named: "needsEffect" may name several, joined with " & ". */
export const underAll = (names, under) => String(names ?? "").split(" & ").every(name => under(name));

/** What an option does to the way a power is used, and nothing besides. */
const SHAPES = ["setAction", "setMaintain", "setArea", "areaTimes", "onTarget", "alsoSelf", "moreTargets", "rangeTimes", "rangeAny", "aroundTarget", "defensePenalty"];
const GIVES = ["text", "steps", "stepsFormula", "damage", "heal", "tempHp", "attitude", "nextDamage", "addsDamage", "damageTimes", "setDamage", "totalTimes", "checkBonus", "trigger", "grants", "regains", "pushes", "shieldRating",
  "asAreaAttack", "sharesWithin", "fullDamage", "maintainFor", "hurtsNear", "lendsPower", "onVehicle", "insteadOf", "sizeMore", "movesTarget", "moveAnywhere", "moveTimes", "lendsResult", "atResult", "cardNote", "addsDescriptor",
  "asStun", "plain", "contestEvery", "contestNoSize", "contestTimes", "contestPerSquare", "contestDamage", "areaFrom", "setEndsOn", "ignoresCondition", "harmsWeapon", "atCharge", "missesHalf", "ignoreDR", "atThreshold", "prone", "lastsTimes", "waivesCost"];
/** Whether an option only says how a power is used: it is then chosen beside what the power gives, not in its place. */
export const isShape = def => SHAPES.some(key => !!def[key]) && !GIVES.some(key => !!def[key]) && !count(def.modifiers) && !count(def.statuses) && !count(def.rules) && !count(def.immune);

/** What a target adds to its defense against a disarm: the power's figure, less what the result reached takes off it. */
export const guardOf = (system, total) => Math.max(0, (system.versusBonus ?? 0) - Math.max(0, ...[...(system.effects ?? [])].filter(e => (e.atResult > 0) && (total >= e.atResult) && !e.cost).map(e => e.defensePenalty ?? 0)));

/** Set against the check of the power it answers: nothing, that power negated, or negated and free to be turned on its user. */
export const rebukeOf = (total, against) => (total < against) ? "" : (total >= against + 5) ? "turns" : "negates";

/** Steps an attitude moves: so many, and one more for every so many points over the defense. */
export const attitudeSteps = (def, margin = 0) => (def.attitude ?? 0) + (((def.attitudePer ?? 0) > 0) ? Math.floor(Math.max(0, margin) / def.attitudePer) : 0);

/** A weapon's damage reduction in the hands it is in: so many times as much where something of its bearer's wards it. A lightsaber ignores it otherwise. */
export function weaponDR(weapon, { lightsaber = false } = {}) {
  const ward = [...(weapon?.parent?.effects ?? [])].find(e => e.active && (e.flags?.["saga-edition"]?.wardsWeapon > 0) && (e.flags["saga-edition"].onWeapon === weapon.id))?.flags["saga-edition"].wardsWeapon ?? 0;
  // (A part of it that a lightsaber does not cut through: its damage reduction holds.)
  const holds = lightsaber && (weapon?.parent?.itemTypes?.upgrade ?? []).some(u => (u.system.fittedTo === weapon.id) && u.system.holdsReduction && !u.system.off);
  return (lightsaber && !ward && !holds) ? 0 : (weapon?.system.objectDr ?? 0) * (ward || 1);
}

/** Hit points a thing has left after damage, its damage reduction taken off: null when it has none to lose. */
export const thingLeft = ({ hp = 0, dr = 0 }, damage) => (hp > 0) ? hp - Math.max(0, damage - dr) : null;

/**
 * Whether an effect may go on a creature at all.
 * @param {object} them  { level, crewed }
 */
export const goesOn = (def, { level: mine = 1 } = {}, them = {}) => !(def.onlyLower && !((them.level ?? 0) < mine)) && !(def.notCrewed && them.crewed);

/** The powered things of a creature's that may be emptied: those with charges, shots or time left, no larger than the size named. */
export function drainable(items, upTo, order) {
  const most = upTo ? order.indexOf(upTo) : Infinity;
  return [...(items ?? [])].filter(i => ((i.system.ammoLeft > 0) || (i.system.runLeft > 0) || (i.system.chargesLeft > 0)) && !["dropped"].includes(i.system.carry) && (order.indexOf(i.system.size || "small") <= most));
}
