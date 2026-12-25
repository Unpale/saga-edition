/**
 * Stacks: equipment that is carried by the handful (power packs, medpacs, ration packs) is one line in the
 * gear with a count, not a line for each. Whether a thing stacks is a tick on the item.
 *
 * Adding one more of something already carried raises the count of the line that is there.
 */

import { sameLicence } from "./loot-rules.mjs";
import { registerLicences } from "./licence.mjs";

/** What can be a stack: equipment, and weapons that are thrown. */
export const STACKING = ["equipment", "weapon"];

/**
 * Whether an attack uses one of a stack up: a weapon carried by the handful that is thrown, whether it is
 * made to be thrown (a grenade) or a hand weapon being hurled.
 * @param {object} weapon   The weapon's fields: stackable, ranged, range
 * @param {boolean} hurled  A melee weapon being thrown
 */
export function usesOneUp(weapon, hurled = false) {
  return !!weapon?.stackable && (hurled || thrownByHand(weapon));
}

/** A ranged weapon that is thrown by hand: by the range it has, or ticked as thrown while it keeps another weapon's range bands. */
export const thrownByHand = weapon => !!weapon?.ranged && ((weapon.range === "thrown") || !!weapon.thrown);

/**
 * One of a stack is thrown.
 * @returns {Promise<boolean>} false: none left, and the attack is off
 */
export async function throwOne(item) {
  const left = item?.system?.quantity ?? 0;
  if ( left <= 0 ) { ui.notifications.warn(game.i18n.format("SAGA.Stack.noneLeft", { name: item.name })); return false; }
  if ( item.isOwner && item.parent ) {
    await item.update({ "system.quantity": left - 1 });
    // What explodes is gone; a knife lies where it fell, to be picked up again.
    if ( !item.system.area ) await dropOne(item);
  }
  return true;
}

/** One that was thrown comes back to hand: on its line again, and off the floor where throwing it put it. */
export async function returnOne(item) {
  const actor = item?.parent;
  if ( !actor || !item.isOwner ) return;
  await item.update({ "system.quantity": (item.system.quantity ?? 0) + 1 }, { sagaStack: true });
  const there = actor.items.find(i => (i !== item) && (i.type === item.type) && (i.system.carry === "dropped") && (i.name.trim().toLowerCase() === item.name.trim().toLowerCase()));
  if ( !there ) return;
  if ( (there.system.quantity ?? 0) > 1 ) await there.update({ "system.quantity": there.system.quantity - 1 }); else await there.delete();
}

/** One of a stack is on the floor: a line of its own on the sheet, marked dropped, with any others already there. */
export async function dropOne(item, n = 1) {
  const actor = item.parent;
  const there = actor.items.find(i => (i !== item) && (i.type === item.type) && (i.system.carry === "dropped") && (i.name.trim().toLowerCase() === item.name.trim().toLowerCase()) && sameLicence(i, item));
  if ( there ) return there.update({ "system.quantity": (there.system.quantity ?? 0) + n });
  const data = item.toObject(); delete data._id; data.system.quantity = n; data.system.carry = "dropped";
  return actor.createEmbeddedDocuments("Item", [data]);
}

/** Whether a new thing goes onto an existing line: both stack, and they are the same thing by name. */
export function stacksWith(existing, incoming) {
  return STACKING.includes(existing.type) && (existing.type === incoming.type) && !!existing.system?.stackable && !!incoming.system?.stackable
    && (existing.name.trim().toLowerCase() === incoming.name.trim().toLowerCase())
    // (What lies on the floor is a line of its own.)
    && ((existing.system?.carry === "dropped") === (incoming.system?.carry === "dropped"))
    // (A licence is for one object: only what stands alike lies together.)
    && sameLicence(existing, incoming);
}

/** A count changed by a step, never under nothing. */
export function stepCount(count, by) {
  return Math.max(0, (Number(count) || 0) + by);
}

/**
 * What a player may not change on something that is only to be used: all of it but where it is, and a count going down.
 * @param {object} changes   The update, nested
 * @param {number} count     How many there are
 * @param {boolean} joined   More of the same joins the line (options.sagaStack)
 */
export function changesUseOnly(changes, count, joined = false) {
  if ( ("name" in changes) || ("img" in changes) || ("type" in changes) ) return true;
  return Object.entries(changes.system ?? {}).some(([key, value]) => (key === "quantity") ? (!joined && (value > count)) : !["carry", "container"].includes(key));
}

export function registerStacks() {
  // What becomes of a licence as a thing changes hands is settled first: it decides which line a thing joins.
  registerLicences();
  Hooks.on("preUpdateItem", (item, changes, options, userId) => {
    if ( !item.parent || !item.system?.useOnly || game.users.get(userId)?.isGM || !changesUseOnly(changes, item.system.quantity ?? 0, !!options?.sagaStack) ) return;
    ui.notifications.warn(game.i18n.format("SAGA.Item.useOnlyRefused", { name: item.name }));
    return false;
  });
  // Before a piece of equipment is added to a character: if a stack of it is there already, the stack grows
  // and no new line is made.
  Hooks.on("preCreateItem", (item, data, options) => {
    const actor = item.parent;
    if ( !actor || !STACKING.includes(item.type) || !item.system.stackable || options?.sagaNoStack ) return;
    const stack = actor.items.find(other => (other.id !== item.id) && stacksWith(other, item));
    if ( !stack ) return;
    stack.update({ "system.quantity": (stack.system.quantity ?? 0) + Math.max(1, item.system.quantity ?? 1) }, { sagaStack: true });
    ui.notifications.info(game.i18n.format("SAGA.Stack.added", { name: stack.name, count: (stack.system.quantity ?? 0) + Math.max(1, item.system.quantity ?? 1) }));
    return false;
  });
}

/** Picked up again, what lay on the floor rejoins the stack it came from. */
globalThis.Hooks?.on("updateItem", async (item, changed, options, userId) => {
  if ( (userId !== game.user.id) || !item.parent?.items || !item.system?.stackable || (changed.system?.carry === undefined) || (item.system.carry === "dropped") ) return;
  const home = item.parent.items.find(i => (i !== item) && stacksWith(i, item));
  if ( !home ) return;
  await home.update({ "system.quantity": (home.system.quantity ?? 0) + (item.system.quantity ?? 0) }, { sagaStack: true });
  await item.delete();
});
