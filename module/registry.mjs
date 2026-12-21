/**
 * What a feat does when a character holds it only by name.
 *
 * A class's starting feats, and feats a species or talent grants, are names: "Weapon Proficiency (Pistols)",
 * "Skill Focus (Stealth)", "Force Sensitivity". There is no item on the character for them. So that such a
 * name does what the feat of that name does, the built-in rules of every feat in the world and in the
 * system's compendiums are listed here by name. A name with a choice in brackets is looked up without
 * it too, and the bracketed part is the choice (a weapon group, a skill, an armor type).
 *
 * Nothing here knows any feat in particular: a feat somebody makes by hand is picked up the same way.
 */

import { SAGA } from "./config.mjs";

/** Split "Weapon Proficiency (Pistols)" into its base name and its choice. */
export function splitChoice(name) {
  const match = /^(.*?)\s*\((.+)\)\s*$/.exec((name ?? "").trim());
  return match ? { base: match[1].trim(), choice: match[2].trim() } : { base: (name ?? "").trim(), choice: "" };
}

/**
 * The rules and the choice of a feat held by name.
 * @param {string} name
 * @param {Map<string, Set<string>>} registry   Feat name (lower case) to its built-in rules
 * @returns {{rules: Set<string>, choice: string}|null}
 */
export function namedFeat(name, registry) {
  const { base, choice } = splitChoice(name);
  const whole = registry.get((name ?? "").trim().toLowerCase());
  if ( whole ) return { rules: whole, choice };
  const plain = registry.get(base.toLowerCase());
  return plain ? { rules: plain, choice } : null;
}

/**
 * Which weapon groups are one exotic weapon's own, and which are of lightsabers: read from the weapons in the
 * compendiums, the world and on its characters.
 */
export async function readWeaponGroups() {
  const all = [];
  for ( const pack of game.packs ) {
    if ( pack.documentName !== "Item" ) continue;
    const index = await pack.getIndex({ fields: ["system.group", "system.exotic", "system.lightsaber"] });
    for ( const entry of index ) if ( entry.type === "weapon" ) all.push(entry.system ?? {});
  }
  for ( const item of game.items ) if ( item.type === "weapon" ) all.push(item.system);
  for ( const actor of game.actors ) for ( const item of actor.itemTypes.weapon ?? [] ) all.push(item.system);
  SAGA.groupsOf = weaponGroupsOf(all);
}

/** The groups of those weapons by what they are. A group that holds any weapon not exotic is no exotic one's. */
export function weaponGroupsOf(weapons) {
  const key = w => String(w.group ?? "").trim().toLowerCase(), named = weapons.filter(w => key(w));
  const common = new Set(named.filter(w => !w.exotic).map(key));
  return { exotic: new Set(named.filter(w => w.exotic && !common.has(key(w))).map(key)), lightsaber: new Set(named.filter(w => w.lightsaber && !w.exotic).map(key)) };
}

/** Read every feat's built-in rules, then work every character out again now that they are known. */
export async function loadFeatRegistry() {
  const registry = new Map();
  const add = (name, rules) => { if ( name && [...(rules ?? [])].length ) registry.set(name.trim().toLowerCase(), new Set(rules)); };
  for ( const pack of game.packs ) {
    if ( pack.documentName !== "Item" ) continue;
    const index = await pack.getIndex({ fields: ["system.rules"] });
    for ( const entry of index ) if ( entry.type === "feat" ) add(entry.name, entry.system?.rules);
  }
  // A feat in the world wins over a compendium feat of the same name.
  for ( const item of game.items ) if ( item.type === "feat" ) add(item.name, item.system.rules);
  SAGA.featRules = registry;
  await readWeaponGroups();
  for ( const actor of game.actors ) { actor.reset(); actor.sheet?.rendered && actor.sheet.render(); }
}

/** Keep the list current when a feat or weapon in the world is made, changed or removed. */
export function watchFeats() {
  const refresh = item => { if ( ["feat", "weapon"].includes(item.type) && !item.parent ) loadFeatRegistry(); };
  Hooks.on("createItem", refresh);
  Hooks.on("updateItem", refresh);
  Hooks.on("deleteItem", refresh);
}
