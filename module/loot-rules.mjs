/**
 * Looting, the part that touches nothing of Foundry: what of a creature's things can be carried off, what goes along with a thing,
 * how a stack is divided, whether whoever takes something has a licence for it, and what a thing is like once it has changed hands.
 *
 * A licence. An object with a rating (licensed, restricted, military, illegal) is owned legally only by one who has a licence for it.
 * A licence belongs to whoever got it: it does not come along with the object. Gear says how that stands in its field `licence`:
 *   ""      nobody said (all gear from before, and what a GM or a pack hands out)
 *   "held"  its carrier has a licence for it
 *   "none"  it is carried without one
 * Whoever has a licence for a thing of the same kind (a weapon's group, a suit's armor type, a gear's category), rated at least as
 * hard to own, has one for this too.
 */
import { withEntry } from "./history.mjs";

const ID = "saga-edition";
/** How hard a thing is to own, from the easiest up. (Rare says how hard it is to find, and needs no licence.) */
export const RATINGS = ["licensed", "restricted", "military", "illegal"];
/** The kinds of item that are objects one can pick up. */
export const OBJECTS = ["weapon", "armor", "equipment", "upgrade"];
const flagsOf = item => item?.flags?.[ID] ?? {};
const list = items => [...(items ?? [])];

/** How many there are of a thing. (A weapon is one, unless it is carried by the handful.) */
export const countOf = item => ((item.type === "equipment") || item.system.stackable) ? (item.system.quantity ?? 1) : 1;

/**
 * Whether a thing can be taken from whoever has it: an object, and none that is part of its body, built into it or into something
 * else, lent for the fight, or no object at all but a service (an artillery strike).
 */
export function lootable(item, all = []) {
  const s = item?.system, f = flagsOf(item), here = id => !!id && list(all).some(i => i.id === id);
  if ( !s || !OBJECTS.includes(item.type) || s.natural || s.mounted || s.implant || s.useOnly || f.builtIn || (f.lasts === "encounter") ) return false;
  return !here(f.givenBy) && !here(s.fittedTo) && (countOf(item) > 0);
}

/** What can be taken: each with what lies in it, where it is a container. */
export function lootOf(all) {
  const free = list(all).filter(i => lootable(i, all)), within = i => i.system.container && (i.system.container !== i.id) && free.some(c => (c.id === i.system.container) && c.system.isContainer) ? i.system.container : "";
  const row = i => ({ item: i, n: countOf(i), inside: i.system.isContainer ? free.filter(x => within(x) === i.id).map(row) : [] });
  return free.filter(i => !within(i)).map(row);
}

/** A thing and all that goes with it: what is fitted to it, and what is in it. */
export function withParts(item, all) {
  const out = [item];
  for ( let n = 0; n < out.length; n++ ) for ( const other of list(all) ) {
    if ( out.includes(other) || flagsOf(other).givenBy ) continue;
    if ( (other.system.fittedTo === out[n].id) || (out[n].system.isContainer && (other.system.container === out[n].id) && lootable(other, all)) ) out.push(other);
  }
  return out;
}

/** A stack divided: how many go and how many stay. */
export function divide(count, want) {
  const take = Math.min(Math.max(0, count), Math.max(0, Math.floor(Number(want) || 0)));
  return { take, left: count - take };
}

/* -------------------------------------------- */

/** The rating that decides what licence a thing needs: its hardest. "": none. */
export const ratingOf = item => { const own = list((typeof item?.system?.availability === "string") ? [] : item?.system?.availability); return RATINGS.findLast(r => own.includes(r)) ?? ""; };

/** What kind of thing it is, as licences go. */
export function licenceKind(item) {
  const s = item.system, what = (item.type === "weapon") ? s.group : (item.type === "armor") ? s.armorType : s.category;
  return `${item.type}:${String(what || item.name).trim().toLowerCase()}`;
}

/** How a thing stands with whoever takes it, by the licences among what they own: "", "held" or "none". */
export function licenceFor(item, owned = []) {
  const rating = RATINGS.indexOf(ratingOf(item));
  if ( (rating < 0) || !("licence" in item.system) ) return "";
  return list(owned).some(o => (o.system?.licence === "held") && (licenceKind(o) === licenceKind(item)) && (RATINGS.indexOf(ratingOf(o)) >= rating)) ? "held" : "none";
}

/** Whether a thing is carried without the licence it needs. */
export const unlicensed = item => (item?.system?.licence === "none") && !!ratingOf(item);

/* -------------------------------------------- */

/**
 * A thing's data once somebody else has it. Off, put out, no longer hidden on a body, and nobody's signature device; what it is
 * loaded with, its charges and its damage are as they were.
 * @param {object} data      The item as plain data (toObject)
 * @param {object} o
 * @param {string} o.id      The id it gets
 * @param {string} [o.fittedTo]   What it is fitted to there
 * @param {string} [o.container]  What it lies in there
 * @param {number|null} [o.n]     How many of a stack
 * @param {string} [o.licence]
 * @param {string} [o.owner]      Who had it, by uuid: a lightsaber they built stays attuned to them
 * @param {string|null} [o.hold]  Put in a vehicle's hold
 * @param {object} [o.line]       A line for its history, where it has one: { on, who, text }
 */
export function takenData(data, { id, fittedTo = "", container = "", n = null, licence = "", owner = "", hold = null, line = null } = {}) {
  const out = JSON.parse(JSON.stringify(data)), s = out.system, set = (key, value) => { if ( key in s ) s[key] = value; };
  out._id = id;
  delete out.folder; delete out.sort; delete out.ownership;
  set("carry", (container || (hold !== null)) ? "stowed" : "carried");
  set("container", container); set("fittedTo", fittedTo); set("concealed", false); set("active", false); set("lit", false); set("onGenerator", false); set("signature", false); set("licence", licence);
  if ( s.shieldRating > 0 ) set("shieldCurrent", 0);
  if ( s.selfBuilt && !s.attunedTo ) s.attunedTo = owner;
  if ( n !== null ) set("quantity", n);
  if ( line && s.history?.length ) s.history = withEntry(s.history, line);
  const own = { ...(out.flags?.[ID] ?? {}) };
  for ( const key of ["hold", "lock", "primed", "primedShot", "givenBy"] ) delete own[key];
  if ( hold !== null ) own.hold = hold;
  out.flags = { ...(out.flags ?? {}), [ID]: own };
  return out;
}

/** Whether what is taken goes onto a pile that is there: the same thing by name, lying in the same place, and no licensed one among unlicensed. */
export function joins(pile, data) {
  const s = pile.system, name = x => x.name.trim().toLowerCase();
  return !!s.stackable && !!data.system.stackable && (pile.type === data.type) && (name(pile) === name(data)) && (s.carry !== "dropped") && ((s.container ?? "") === (data.system.container ?? ""))
    && ((flagsOf(pile).hold ?? "") === (flagsOf(data).hold ?? "")) && ((s.licence === "none") === (data.system.licence === "none"));
}

/* -------------------------------------------- */

/**
 * What a fight leaves on somebody who had no place in its order: effects begun in it that last until it ends, or until a turn that no
 * longer comes. (Foundry ends such effects for those in the order only.)
 * @param {object[]} effects  { id, combat: the fight it began in, expiry, rounds }
 */
export const leftBehind = (effects, combat) => effects.filter(e => (e.combat === combat) && ((e.expiry === "combatEnd") || (["turnStart", "turnEnd"].includes(e.expiry) && ((e.rounds ?? 0) <= 1)))).map(e => e.id);
