/**
 * Unleashed Abilities: what a Destiny Point buys someone with the Unleashed feat.
 *
 * Nobody picks them ahead of time: a character has every one whose needs they meet. So they are not dragged onto a
 * sheet. They are items of their own type in a compendium (or the world), read once, and the Destiny tab lists
 * those the character qualifies for. One put on a character by hand is theirs whatever its needs say.
 *
 * One that names a Force power is a way of using that power: its effects are offered in the power's own dialog,
 * at the price of a Destiny Point (see powerOptions in force.mjs). Any other is used from the Destiny tab.
 */
import { SAGA } from "./config.mjs";
import { useEffect, pickTarget } from "./effects.mjs";
import { takeAction } from "./turn.mjs";

const ID = "saga-edition";
const escape = text => foundry.utils.escapeHTML(String(text ?? ""));
const low = text => String(text ?? "").trim().toLowerCase();

/** Every one there is, by uuid: kept here because a compendium lets go of what it has loaded after a while. */
const known = new Map();

/** Whether someone with these things (names in lower case) and these rules may use it. */
export function qualifies({ needs = [], sensitive = false }, { names, rules }) {
  if ( !rules.has("unleashed") ) return false;
  if ( sensitive && !rules.has("forceSensitivity") ) return false;
  return [...needs].every(name => names.has(low(name)));
}

/** What a character has, by name: talents, feats and powers, and what their species lets them do (a rage). */
function namesOf(actor) {
  const names = new Set();
  for ( const item of actor.items ) {
    if ( ["talent", "feat", "forcePower"].includes(item.type) ) names.add(low(item.name));
    if ( ["species", "trait"].includes(item.type) ) { names.add(low(item.name)); for ( const e of item.system.effects ?? [] ) names.add(low(e.label)); }
  }
  return names;
}

/** The Unleashed Abilities a character can use. */
export function unleashedOf(actor) {
  const own = actor.itemTypes?.unleashed ?? [], rules = new Set(actor.system?.rules ?? []);
  const names = rules.has("unleashed") ? namesOf(actor) : new Set();
  const others = [...known.values()].filter(item => !own.some(o => low(o.name) === low(item.name)) && qualifies(item.system, { names, rules }));
  return [...own, ...others].sort((a, b) => a.name.localeCompare(b.name));
}

/** One by its uuid, whether it is on a character, in the world or in a compendium. */
export const unleashedAt = uuid => known.get(uuid) ?? null;

/** Those named among the words of a roll (what counted on it, what it used up): what they do as the roll comes off is heard then. */
export function unleashedNamed(tags) {
  const words = new Set((tags ?? []).map(low));
  return words.size ? [...known.values()].filter(item => words.has(low(item.name)) && (item.system.effects ?? []).some(e => e.trigger)) : [];
}

/** Use one: its action, a Destiny Point, what it does said to the table and put in place. */
export async function useUnleashed(actor, uuid) {
  const item = unleashedOf(actor).find(i => i.uuid === uuid);
  if ( !actor?.isOwner || !item ) return;
  const have = actor.system.destinyPoints?.value ?? 0;
  if ( !(actor.itemTypes.destiny ?? []).some(d => d.system.status !== "fulfilled") ) return ui.notifications.warn("SAGA.Destiny.needDestiny", { localize: true });
  if ( have < 1 ) return ui.notifications.warn("SAGA.Destiny.none", { localize: true });
  if ( item.system.action && !(await takeAction(actor, item.system.action, { what: item.name })) ) return;
  await actor.update({ "system.destinyPoints.value": have - 1 });
  const ChatMessage = foundry.documents.ChatMessage.implementation;
  await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor }),
    content: `<div class="saga-destiny-card"><p><strong>${escape(item.name)}</strong> <small>(${escape(game.i18n.localize("SAGA.ForceLore.spentDestiny"))})</small></p>${item.system.description ?? ""}</div>` });
  // (What waits for something to set it off is left for then.)
  const { giveBesides } = await import("./triggers.mjs"), now = [...(item.system.effects ?? []).entries()].filter(([, def]) => !def.trigger);
  if ( now.some(([, def]) => def.applies === "target") && !game.user.targets.size ) await pickTarget(actor, item.name);
  for ( const [index, def] of now ) {
    await useEffect(actor, item, index, { free: true });
    await giveBesides(actor, item, def, { other: [...game.user.targets][0]?.actor ?? null });
  }
}

/** The lines of the Destiny tab. */
export function unleashedContext(actor) {
  const can = ((actor.system.destinyPoints?.value ?? 0) > 0) && (actor.itemTypes.destiny ?? []).some(d => d.system.status !== "fulfilled");
  return unleashedOf(actor).map(item => ({ uuid: item.uuid, id: item.parent === actor ? item.id : "", name: item.name, action: item.system.action,
    text: item.system.description, power: item.system.power, withPower: item.system.power ? game.i18n.format("SAGA.Unleashed.withPower", { power: item.system.power }) : "", can }));
}

async function load() {
  known.clear();
  for ( const pack of game.packs ) {
    if ( pack.documentName !== "Item" ) continue;
    if ( !pack.index.some(e => e.type === "unleashed") ) continue;
    for ( const item of await pack.getDocuments({ type: "unleashed" }) ) known.set(item.uuid, item);
  }
  for ( const item of game.items ) if ( item.type === "unleashed" ) known.set(item.uuid, item);
  for ( const actor of game.actors ) if ( actor.sheet?.rendered && actor.system?.rules?.has?.("unleashed") ) actor.sheet.render();
}

export function registerUnleashed() {
  Hooks.once("ready", load);
  for ( const hook of ["createItem", "updateItem", "deleteItem"] ) Hooks.on(hook, item => { if ( (item.type === "unleashed") && !item.parent ) load(); });
}
