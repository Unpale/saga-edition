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
 * @param {object} rules      SAGA.carry: heavyHalf, lift, strain
 * @returns {{weight: number, heavyAt: number, lift: number, strain: number, state: string, heavy: boolean, overloaded: boolean}}
 *   state: "light", "heavy", "overloaded" (more than it can lift) or "tooMuch" (more than it can even strain to lift)
 */
export function carryLoad({ str = 10, weight = 0, size = 1 }, rules) {
  const s = Math.max(0, str);
  const round = n => Math.round(n * 10) / 10;
  const heavyAt = round(((s * rules.heavyHalf) ** 2) * size);
  const lift = round((s ** 2) * rules.lift * size);
  const strain = round((s ** 2) * rules.strain * size);
  const w = round(weight);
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
