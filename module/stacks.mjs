/**
 * Stacks: equipment that is carried by the handful (power packs, medpacs, ration packs) is one line in the
 * gear with a count, not a line for each. Whether a thing stacks is a tick on the item.
 *
 * Adding one more of something already carried raises the count of the line that is there.
 */

import { sameLicence, takenData, withParts, divide, joins, countOf, licenceTaken } from "./loot-rules.mjs";
import { registerLicences } from "./licence.mjs";
import { today } from "./history.mjs";
import { headClash } from "./carry.mjs";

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

/** Whether a container is a thing itself or lies, at whatever depth, in it: the thing cannot go in there. */
export function liesIn(id, box, items) {
  const seen = new Set();
  for ( let at = box; at && !seen.has(at); ) {
    if ( at === id ) return true;
    seen.add(at);
    const s = [...items].find(i => i.id === at)?.system;
    at = (s?.carry === "stowed") ? s.container : "";
  }
  return false;
}

/* -------------------------------------------- */
/*  Sold with things in it                      */
/* -------------------------------------------- */

/**
 * What a container sold filled is once it is somebody's: the things in it, each for itself, and the container's own weight and price,
 * which are what is left of the whole's.
 * @param {object} system    The container's fields: comesWith, weight, cost, quantity
 * @param {object[]} found   The entries it comes with, as plain data
 * @returns {{goods: object[], weight: number, cost: number}|null}  null: nothing of it was found
 */
export function unpacked(system, found) {
  const goods = [], named = x => String(x ?? "").trim().toLowerCase(), many = Math.max(1, system.quantity ?? 1);
  let weight = 0, cost = 0;
  for ( const c of system.comesWith ?? [] ) {
    const entry = named(c.name) ? found.find(d => named(d.name) === named(c.name)) : null;
    if ( !entry ) continue;
    weight += (entry.system.weight ?? 0) * c.count; cost += (Number(entry.system.cost) || 0) * c.count;
    const one = n => { const d = structuredClone(entry); delete d._id; d.system = { ...d.system, quantity: n, carry: "stowed" }; return d; };
    if ( entry.system.stackable ) goods.push(one(c.count * many)); else for ( let i = 0; i < c.count * many; i++ ) goods.push(one(1));
  }
  return goods.length ? { goods, weight: Math.max(0, Math.round(((system.weight ?? 0) - weight) * 100) / 100), cost: Math.max(0, (Number(system.cost) || 0) - cost) } : null;
}

/** A container that comes with things in it reaches a character for the first time: they are put in it, and it is marked as unpacked (what is taken out later stays out). */
async function unpack(item) {
  const actor = item.parent;
  if ( !["character", "npc"].includes(actor?.type) || (item.type !== "equipment") || !item.system.isContainer || !item.system.comesWith?.length || item.getFlag("saga-edition", "unpacked") ) return;
  const names = item.system.comesWith.map(c => c.name.trim().toLowerCase()), found = [];
  for ( const key of ["equipment", "weapons"] ) {
    const pack = game.packs.get(`saga-edition.${key}`);
    for ( const e of pack ? await pack.getIndex() : [] ) if ( names.includes(e.name.trim().toLowerCase()) ) { const doc = await pack.getDocument(e._id); found.push({ ...doc.toObject(), _stats: { compendiumSource: doc.uuid } }); }
  }
  const made = unpacked(item.system.toObject(), found);
  if ( !made || !actor.items.has(item.id) ) return;
  await item.update({ "system.weight": made.weight, "system.cost": made.cost, "flags.saga-edition.unpacked": true });
  await actor.createEmbeddedDocuments("Item", made.goods.map(d => ({ ...d, system: { ...d.system, container: item.id } })), { sagaNoStack: true });
}

/* -------------------------------------------- */
/*  From hand to hand                           */
/* -------------------------------------------- */

/** What a thing is a part of and does not come away from by being handed over: a body, or what it is fitted to. Null: it is a thing by itself. */
export function partOf(item) {
  const s = item.system, f = item.flags?.["saga-edition"] ?? {}, on = id => id ? (item.parent?.items.get(id) ?? null) : null;
  if ( s.implant || s.natural || s.mounted || f.builtIn ) return item.parent;
  return on(s.fittedTo) ?? on(f.givenBy);
}

/** How many of a stack are handed over. Null: called off. */
async function askHowMany(item) {
  const n = countOf(item), esc = text => foundry.utils.escapeHTML(String(text));
  if ( !(n > 1) ) return n;
  const picked = await foundry.applications.api.DialogV2.prompt({ window: { title: item.name, icon: "fa-solid fa-hand-holding" }, classes: ["saga", "saga-roll-window"], position: { width: 320 }, rejectClose: false,
    content: `<div class="saga-roll-dialog"><div class="form-group"><label>${esc(game.i18n.localize("SAGA.Cargo.howMany"))}</label><div class="form-fields"><input type="number" name="n" value="${n}" min="1" max="${n}" step="1" autofocus></div></div></div>`,
    ok: { label: "SAGA.Stack.handOver", icon: "fa-solid fa-hand-holding", callback: (event, button) => Math.clamp(Math.floor(Number(button.form.elements.n.value) || 0), 1, n) } });
  return picked || null;
}

/**
 * A thing goes from one character to another: it leaves the giver, with all that is fitted to it and lies in it, and the taker
 * carries it. Of a stack, as many as are said (or `n`, where that is known). What is part of a body or of another thing is refused to a player.
 * @returns {Promise<Item|null>}  what the taker has now
 */
export async function handOver(item, to, n = null) {
  const from = item.parent, L = (key, data) => game.i18n.format(`SAGA.Stack.${key}`, data);
  if ( !from.isOwner ) { ui.notifications.warn(game.i18n.format("SAGA.Cargo.notYours", { name: item.name })); return null; }
  const whole = partOf(item);
  if ( whole ) {
    ui.notifications.warn(L("partOf", { name: item.name, of: whole.name }));
    if ( !game.user.isGM ) return null;
    // (An implant is put in the other body, as any is; a part that only makes sense on its own body is copied.)
    if ( item.system.implant ) {
      const made = await (await import("./implants.mjs")).installPart(to, item);
      if ( made && from.items.has(item.id) ) await item.delete();
      return made;
    }
    if ( whole === from ) { const data = item.toObject(); delete data._id; return (await to.createEmbeddedDocuments("Item", [data]))[0] ?? null; }
  }
  if ( !(countOf(item) > 0) ) { ui.notifications.warn(L("noneToGive", { name: item.name })); return null; }
  const want = n ?? await askHowMany(item);
  if ( !want || !from.items.has(item.id) ) return null;
  // (Some may have been used while the question stood open.)
  const { take, left } = divide(countOf(item), want), party = left ? [item] : withParts(item, from.items), ids = new Map(party.map(i => [i.id, foundry.utils.randomID()]));
  if ( !take ) return null;
  const line = { on: today(), who: to.name, text: game.i18n.format("SAGA.History.passed", { name: to.name }) }, counted = item.system.stackable || (item.type === "equipment");
  const data = party.map(i => takenData(i.toObject(), { id: ids.get(i.id), fittedTo: (i === item) ? "" : (ids.get(i.system.fittedTo) ?? ""), container: (i === item) ? "" : (ids.get(i.system.container) ?? ""),
    n: ((i === item) && counted) ? take : null, licence: licenceTaken(i), owner: from.uuid, line }));
  const pile = (data.length === 1) ? to.items.find(i => joins(i, data[0])) : null;
  if ( pile ) await pile.update({ "system.quantity": (pile.system.quantity ?? 0) + take }, { sagaStack: true });
  else if ( (await to.createEmbeddedDocuments("Item", data, { keepId: true, sagaNoStack: true, sagaLicence: true })).length < data.length ) return null;
  if ( left ) await item.update({ "system.quantity": left });
  else await from.deleteEmbeddedDocuments("Item", party.map(i => i.id).filter(id => from.items.has(id)), { sagaUndone: true });
  return pile ?? to.items.get(data[0]._id) ?? null;
}

export function registerStacks() {
  // What becomes of a licence as a thing changes hands is settled first: it decides which line a thing joins.
  registerLicences();
  Hooks.on("preUpdateItem", (item, changes, options, userId) => {
    if ( !item.parent || !item.system?.useOnly || game.users.get(userId)?.isGM || !changesUseOnly(changes, item.system.quantity ?? 0, !!options?.sagaStack) ) return;
    ui.notifications.warn(game.i18n.format("SAGA.Item.useOnlyRefused", { name: item.name }));
    return false;
  });
  Hooks.on("createItem", (item, options, userId) => { if ( userId === game.user.id ) unpack(item); });
  // What would arrive worn on a head that is taken arrives carried.
  Hooks.on("preCreateItem", item => {
    if ( !item.parent?.items || (item.system?.carry !== "worn") ) return;
    const other = headClash(item, item.parent.items);
    if ( other ) item.updateSource({ "system.carry": "carried" });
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
