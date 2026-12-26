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
  if ( plain ) return { rules: plain, choice };
  // A family that has no bare feat of its name (Armor Proficiency comes as Light, Medium and Heavy only), held for something else
  // in brackets (one suit by name): the family's rules, with that as its choice. Only where all of the family have the same rules.
  if ( !choice ) return null;
  const stem = `${base.toLowerCase()} (`, kin = [...registry].filter(([key]) => key.startsWith(stem)).map(([, rules]) => rules);
  const same = kin.length && kin.every(rules => (rules.size === kin[0].size) && [...rules].every(rule => kin[0].has(rule)));
  return same ? { rules: kin[0], choice } : null;
}

/** The skill a choice in brackets names: "Knowledge (Technology)" is knowledgeTechnology. Empty: it names none. */
export function skillNamed(choice) {
  const bare = String(choice ?? "").toLowerCase().replace(/[^a-z]/g, "");
  return bare ? (Object.keys(SAGA.skills ?? {}).find(key => key.toLowerCase() === bare) ?? "") : "";
}

/**
 * The feats held only by name that bring more than rules (Toughness from a species, Point-Blank Shot from a class): each
 * as something modifiers can be collected from, like an item. One that is there as an item too counts once, unless it may be taken again.
 * @param {string[]} names      Names of feats held without an item
 * @param {string[]} owned      Names of the feat items held
 * @param {Map<string, object>} brings
 */
export function namedFeatSources(names, owned, brings) {
  const had = new Set(owned.map(n => n.trim().toLowerCase())), out = [];
  for ( const name of names ) {
    const { base, choice } = splitChoice(name), key = String(name ?? "").trim().toLowerCase();
    const found = brings?.get(key) ?? brings?.get(base.toLowerCase());
    if ( !found || (!found.repeatable && had.has(key)) ) continue;
    had.add(key);
    // (One that trains a skill, with that skill named: it trains that one, and leaves nothing to pick.)
    const skill = skillNamed(choice), trains = !!skill && (found.bonusTrainedSkills > 0);
    out.push({ name, type: "feat", system: { ...found, weaponGroup: choice, chosenSkill: skill, grantedSkills: [...(found.grantedSkills ?? []), ...(trains ? [skill] : [])], ...(trains ? { bonusTrainedSkills: 0 } : {}) } });
  }
  return out;
}

/**
 * Which weapon groups are one exotic weapon's own, and which are of lightsabers: read from the weapons in the
 * compendiums, the world and on its characters.
 */
export async function readWeaponGroups() {
  const all = [];
  for ( const pack of game.packs ) {
    if ( pack.documentName !== "Item" ) continue;
    const index = await pack.getIndex({ fields: ["system.group", "system.exotic", "system.lightsaber", "system.ranged"] });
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
  return { exotic: new Set(named.filter(w => w.exotic && !common.has(key(w))).map(key)), exoticMelee: new Set(named.filter(w => w.exotic && !w.ranged && !common.has(key(w))).map(key)), lightsaber: new Set(named.filter(w => w.lightsaber && !w.exotic).map(key)) };
}

/** Read every feat's built-in rules, then work every character out again now that they are known. */
export async function loadFeatRegistry() {
  const registry = new Map(), brings = new Map();
  const add = (name, system) => {
    if ( !name ) return;
    const key = name.trim().toLowerCase();
    if ( [...(system?.rules ?? [])].length ) registry.set(key, new Set(system.rules));
    if ( system?.modifiers?.length || [...(system?.grantsUses ?? [])].length || system?.bonusTrainedSkills || [...(system?.grantedSkills ?? [])].length )
      brings.set(key, { modifiers: system.modifiers ?? [], grantsUses: [...(system.grantsUses ?? [])], grantedSkills: [...(system.grantedSkills ?? [])], bonusTrainedSkills: system.bonusTrainedSkills ?? 0, repeatable: !!system.repeatable });
    else brings.delete(key);
  };
  for ( const pack of game.packs ) {
    if ( pack.documentName !== "Item" ) continue;
    const index = await pack.getIndex({ fields: ["system.rules", "system.modifiers", "system.grantsUses", "system.bonusTrainedSkills", "system.grantedSkills", "system.repeatable"] });
    for ( const entry of index ) if ( entry.type === "feat" ) add(entry.name, entry.system);
  }
  // A feat in the world wins over a compendium feat of the same name.
  for ( const item of game.items ) if ( item.type === "feat" ) add(item.name, item.system.toObject());
  SAGA.featRules = registry;
  SAGA.featBrings = brings;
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
