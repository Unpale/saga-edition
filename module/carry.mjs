/**
 * Carrying: how much weight a creature bears and what that costs it.
 *
 * Three weights are worked out from Strength and size. From the first up it carries a heavy load; up to the
 * second it can lift; up to the third it can only stagger about, overloaded. All of it is numbers in
 * SAGA.carry: nothing here knows any item.
 *
 * Pure: touches nothing of Foundry.
 */

/**
 * @param {object} o
 * @param {number} o.str      Strength score
 * @param {number} o.weight   Kilograms borne
 * @param {number} [o.size]   The size's multiplier on what it can carry (1 for Medium)
 * @param {number} [o.own]    Kilograms that do not weigh on it: the gear a printed statistics block has its figures with
 * @param {object} rules      SAGA.carry: heavyHalf, lift, strain
 * @returns {{weight: number, heavyAt: number, lift: number, strain: number, state: string, heavy: boolean, overloaded: boolean}}
 *   state: "light", "heavy", "overloaded" (more than it can lift) or "tooMuch" (more than it can even strain to lift)
 */
export function carryLoad({ str = 10, weight = 0, size = 1, own = 0 }, rules) {
  const s = Math.max(0, str);
  const round = n => Math.round(n * 10) / 10;
  const heavyAt = round(((s * rules.heavyHalf) ** 2) * size);
  const lift = round((s ** 2) * rules.lift * size);
  const strain = round((s ** 2) * rules.strain * size);
  const w = round(Math.max(0, weight - Math.max(0, own || 0)));
  // A heavy load is a weight equal to the mark or over it; the other two are what can still be managed.
  const state = (w > strain) ? "tooMuch" : (w > lift) ? "overloaded" : ((w >= heavyAt) && (w > 0)) ? "heavy" : "light";
  return { weight: w, heavyAt, lift, strain, state, heavy: state !== "light", overloaded: ["overloaded", "tooMuch"].includes(state) };
}

/** The size a creature counts as when what it can carry is worked out: its own, moved by so many steps ("carry.size"). */
export function carrySize(size, items, sizes) {
  const order = Object.keys(sizes), at = order.indexOf(size), steps = [...items].filter(i => !(i.system.activatable && !i.system.active)).flatMap(i => [...(i.system.modifiers ?? [])]).filter(m => m.target === "carry.size").reduce((n, m) => n + (m.value ?? 0), 0);
  return (at < 0) ? size : order[Math.max(0, Math.min(order.length - 1, at + steps))];
}

/**
 * What a set of things weighs: each one's weight times how many there are. Dropped things are not borne; a dragged
 * thing weighs its weight times what the surface leaves of it (drag: 1 on rough ground, less on better).
 */
export function weightOf(items, drag = 1) {
  return items.reduce((sum, item) => sum + ((item.carry === "dropped") ? 0 : (item.weight ?? 0) * (item.quantity ?? 1) * ((item.carry === "dragged") ? drag : 1)), 0);
}

/**
 * Whether one more thing fits in a container.
 * @param {number} capacity   What the container holds, in kilograms (0: not limited)
 * @param {number} inside     What is in it already
 * @param {number} more       What is being put in
 */
export function fitsIn(capacity, inside, more) {
  return !(capacity > 0) || ((inside + more) <= capacity + 1e-9);
}

/**
 * What is worn on the head already and leaves no room for this: armor with a helmet (its own, or one fitted to it) and anything made for the head do
 * not go together. Null: there is room.
 */
export function headClash(item, items) {
  const all = [...items].filter(i => i.id !== item.id), worn = i => i.system.carry === "worn";
  const helmeted = i => (i.type === "armor") && (!!i.system.helmet || all.some(u => (u.type === "upgrade") && u.system.helmet && (u.system.fittedTo === i.id))), onHead = i => (i.type === "equipment") && (i.system.wear === "head");
  return onHead(item) ? all.find(i => worn(i) && (helmeted(i) || onHead(i))) ?? null : helmeted(item) ? all.find(i => worn(i) && onHead(i)) ?? null : null;
}

/** What lies in a container itself, not in another one inside it. items: { id, name, type, system } */
export const lyingIn = (id, items) => [...items].filter(i => (i.id !== id) && (i.system.carry === "stowed") && (i.system.container === id));

/** What a thing weighs with all that lies in it, at whatever depth. n: so many of it (all there are). */
export function fullWeight(item, items, n = item.system.quantity ?? 1, seen = new Set()) {
  if ( seen.has(item.id) ) return 0;
  seen.add(item.id);
  return ((item.system.weight ?? 0) * n) + (item.system.isContainer ? lyingIn(item.id, items).reduce((sum, i) => sum + fullWeight(i, items, undefined, seen), 0) : 0);
}

/** Whether a thing goes in one slot of a container (`slotWeight`, `slotTiny`): light enough, a weapon small enough whatever it weighs, or one of the things the container comes with. */
export function fitsSlot(box, item, weight, sizes) {
  const s = box.system, order = Object.keys(sizes), at = order.indexOf(item.system.size ?? ""), named = x => String(x ?? "").trim().toLowerCase();
  if ( [...(s.comesWith ?? [])].some(c => named(c.name) && (named(c.name) === named(item.name))) ) return true;
  if ( s.slotTiny && (item.type === "weapon") && (at >= 0) ) return at <= order.indexOf("tiny");
  return !(s.slotWeight > 0) || (weight <= s.slotWeight + 1e-9);
}

/**
 * Why a thing does not go in a container, or in what that container lies in. Null: it goes.
 * @param {object} box      Where it is put
 * @param {object} item     What is put there; it may lie somewhere among the items already
 * @param {object[]} items  Everything there is in the same hands
 * @param {object} sizes    SAGA.sizes
 * @param {number} [n]      How many of it
 * @param {number} [weight] What that weighs, where it does not lie among the items
 * @returns {{key: "slot"|"slots"|"full", box: object, inside: number, more: number, free: number, need: number}|null}
 */
export function noRoomIn(box, item, items, sizes, { n = item.system.quantity ?? 1, weight = fullWeight(item, items, n) } = {}) {
  const others = [...items].filter(i => i.id !== item.id), seen = new Set();
  const why = (key, at, more = {}) => ({ key, box: at, inside: 0, more: weight, free: 0, need: n, ...more });
  if ( box.system.slots > 0 ) {
    if ( !fitsSlot(box, item, (n > 0) ? weight / n : weight, sizes) ) return why("slot", box);
    const free = Math.max(0, box.system.slots - lyingIn(box.id, others).reduce((sum, i) => sum + (i.system.quantity ?? 1), 0));
    if ( n > free ) return why("slots", box, { free });
  }
  for ( let at = box; at && !seen.has(at.id); ) {
    seen.add(at.id);
    const inside = lyingIn(at.id, others).reduce((sum, i) => sum + fullWeight(i, others), 0);
    if ( !fitsIn(at.system.capacity, inside, weight) ) return why("full", at, { inside });
    // (What it lies in has to bear the more as well, and so does the slot it is in.)
    const outer = (at.system.carry === "stowed") ? others.find(i => (i.id === at.system.container) && i.system.isContainer) : null;
    if ( outer && (outer.system.slots > 0) && !fitsSlot(outer, at, fullWeight(at, others) + weight, sizes) ) return why("slot", outer);
    at = outer;
  }
  return null;
}
