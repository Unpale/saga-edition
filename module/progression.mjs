/**
 * Level history: which class was taken at each character level, in order, and what each level grants.
 *
 * Order matters. The very first level gives triple hit points, every starting feat of its class and that
 * class's trained skills. Taking the same class later as a multiclass gives one starting feat of choice,
 * a rolled hit die and no trained skills.
 *
 * Nothing here touches Foundry as it is loaded, so it can be tested on its own.
 */

import { needsOf, needsUnmet, onFeatList } from "./needs.mjs";

/** Character levels that grant a feat, whatever the class. */
export const FEAT_LEVELS = [1, 3, 6, 9, 12, 15, 18];

/** Every this-many character levels, two different abilities go up by 1. */
export const ABILITY_INTERVAL = 4;

/** The highest character level. */
export const MAX_LEVEL = 20;

/** Experience points needed to be a given character level: 0, 1,000, 3,000, 6,000, 10,000 ... */
export function xpForLevel(level) {
  return 500 * level * (level - 1);
}

/** The choices of a level that are kept as the id of an item the character has. */
export const ITEM_CHOICES = ["talent", "classPick", "feat", "bonusFeat", "speciesFeat"];

/** The ids of the items the levels of a history have chosen. */
export const chosenIds = list => new Set((list ?? []).flatMap(entry => ITEM_CHOICES.map(key => entry.choices?.[key]).filter(Boolean)));

/** Whether a locked level rests on an item: its class, or one of its choices. */
export const heldByLock = (list, id) => (list ?? []).some(entry => entry.locked && ((entry.classId === id) || ITEM_CHOICES.some(key => entry.choices?.[key] === id)));

/**
 * What goes when a history changes: the items its levels no longer choose, where a level brought them in (picked from the
 * compendium there), and the one that has just been replaced by a new pick.
 * @param {object[]} before
 * @param {object[]} after
 * @param {(id: string) => boolean} brought   Whether a level's choice made that item
 * @param {string} [replaced]                 The item another was chosen in place of
 */
export function droppedChoices(before, after, brought, replaced = "") {
  const still = chosenIds(after);
  return [...chosenIds(before)].filter(id => !still.has(id) && ((id === replaced) || brought(id)));
}

/**
 * Current hit points once the most they can be has changed. With a change of the levels they go up and down by as much; a
 * character still being made (no level locked) who has all of theirs goes on having all of them.
 * @returns {number|null}  null: they stay
 */
export function hitPointsAfter({ value, was, max, levels = false, making = false }) {
  if ( max === was ) return null;
  const to = (making && (value >= was)) ? max : (!levels || (value <= 0)) ? value : (max > was) ? Math.min(max, value + max - was) : Math.max(Math.min(value, 1), value + max - was);
  return (to === value) ? null : to;
}

/**
 * Hit dice a player rolled for levels they have since taken off or given another class: each stands for the next level with that die,
 * so that nobody rolls until they like the number. Kept as { die, hp, of }: the die's size (0: its class is gone), what it showed, and
 * how many levels there were. Once so many levels are locked, the choice is over and it is forgotten.
 */
export const keptRoll = (kept, die) => (kept ?? []).findIndex(r => (r.die === die) || (!r.die && (r.hp <= die)));
export const rollsLeft = (kept, locked) => (kept ?? []).filter(r => r.of > locked);

/**
 * What a player may not do to a level history that has locked levels. A locked level keeps its place,
 * its class and every choice already made; a choice still empty may be filled in. Gaining a level
 * needs enough experience. Returns a short reason, or null when the change is fine.
 * @param {object[]} before   The stored history
 * @param {object[]} after    The proposed history
 * @param {number} xp         The character's experience points
 * @param {(id: string) => boolean} [owned]   Whether the character still has an item. A choice whose item is gone counts as empty.
 */
export function historyViolation(before, after, xp, owned = () => true) {
  for ( let i = 0; i < before.length; i++ ) {
    const old = before[i];
    if ( !old.locked ) continue;
    const now = after[i];
    if ( !now ) return "removed";
    if ( !now.locked ) return "unlocked";
    if ( now.classId !== old.classId ) return "class";
    if ( old.hp && (now.hp !== old.hp) ) return "hp";
    for ( const [key, value] of Object.entries(old.choices ?? {}) ) {
      const next = now.choices?.[key];
      if ( Array.isArray(value) ) {
        if ( value.some((v, n) => v && (next?.[n] !== v)) ) return "choice";
      }
      else if ( value && (next !== value) && (!ITEM_CHOICES.includes(key) || owned(value)) ) return "choice";
    }
  }
  if ( (after.length > before.length) && (xp < xpForLevel(after.length)) ) return "xp";
  return null;
}

/**
 * Walk the level history and work out, for each level, its class level and what it grants.
 * @param {object[]} entries               Stored entries: { classId, hp, choices }
 * @param {(id: string) => object} getClass  Returns the class item with that id, or undefined
 * @param {object} [options]
 * @param {string} [options.hpMode]        "rolled", "average" or "maximum" for levels after the first
 */
export function buildProgression(entries, getClass, { hpMode = "rolled", speciesFeats = 0 } = {}) {
  const counts = {};
  const order = [];
  const rows = entries.map((entry, index) => {
    const cls = getClass(entry.classId);
    const characterLevel = index + 1;
    const row = {
      index, characterLevel, entry, cls,
      missing: !cls,
      first: index === 0,
      classLevel: null,
      newClass: false,
      hitDie: null,
      hpFixed: false,
      hpRule: "rolled",
      hp: entry.hp ?? 0,
      slots: {
        startingFeat: false,
        speciesFeat: (index === 0) && (speciesFeats > 0),
        talent: false,
        bonusFeat: false,
        feat: FEAT_LEVELS.includes(characterLevel),
        abilities: (characterLevel % ABILITY_INTERVAL) === 0
      }
    };
    if ( !cls ) return row;

    // A nonheroic level raises one ability score at every fourth level, not two.
    row.slots.abilityPicks = cls.system.nonheroic ? 1 : 2;
    // A class whose starting feats are chosen, so many from its list, in place of having them all.
    row.slots.startingFeatPicks = row.first ? (cls.system.startingFeatPicks ?? 0) : 0;
    if ( !(cls.id in counts) ) order.push(cls.id);
    const classLevel = counts[cls.id] = (counts[cls.id] ?? 0) + 1;
    const s = cls.system;
    row.classLevel = classLevel;
    row.newClass = classLevel === 1;
    row.hitDie = s.hitDie;
    if ( row.first && !s.nonheroic ) {
      row.hpFixed = true;
      row.hpRule = "first";
      row.hp = s.hitDie * 3;
    }
    else if ( hpMode === "average" ) {
      // Half the die, rounded up: 4 on a d6, 5 on a d8, 6 on a d10, 7 on a d12.
      row.hpFixed = true;
      row.hpRule = "average";
      row.hp = (s.hitDie / 2) + 1;
    }
    else if ( hpMode === "maximum" ) {
      row.hpFixed = true;
      row.hpRule = "maximum";
      row.hp = s.hitDie;
    }
    row.slots.startingFeat = row.newClass && !row.first && (((s.startingFeats?.size ?? s.startingFeats?.length ?? 0) > 0) || (s.conditionalFeats?.length > 0));
    row.slots.talent = (s.talents !== false) && (!!s.talentEvery || ((classLevel % 2) === 1));
    row.slots.classPick = [...(s.pickLevels ?? [])].map(Number).includes(classLevel);
    row.slots.bonusFeat = (s.bonusFeats !== false) && ((classLevel % 2) === 0);
    return row;
  });
  return {
    rows,
    counts,
    order,
    level: rows.length,
    hp: rows.reduce((sum, row) => sum + (row.missing ? 0 : row.hp), 0),
    /** Maximum hit points with a per-level Constitution modifier. Every level taken gives at least 1. */
    hpWith(conMod) {
      return rows.reduce((sum, row) => sum + ((row.missing || !row.hp) ? 0 : Math.max(1, row.hp + conMod)), 0);
    },
    lastClass: rows.findLast(row => row.cls)?.cls ?? null
  };
}

/** What a character brings to the needs of a feat or talent at one of its levels: its base attack and level as they were then. */
export function whoAtLevel(who, prog, index) {
  if ( index >= (prog.rows.length - 1) ) return who;
  const counts = {}, classes = {};
  for ( const row of prog.rows.slice(0, index + 1) ) if ( row.cls ) { counts[row.cls.id] = row.classLevel; classes[row.cls.id] = row.cls; }
  const bab = Object.entries(counts).reduce((sum, [id, n]) => sum + ((classes[id].system.bab === "full") ? n : Math.floor(n * 0.75)), 0);
  return { ...who, level: index + 1, bab: Math.min(who.bab ?? bab, bab) };
}

/** The places of a history still open for a feat, or for a talent: for each, whether an item may go there. */
export function openPlaces(prog, type, { owned, extraTrees = [], forceTrees = [] }) {
  const out = [], low = t => String(t ?? "").trim().toLowerCase();
  for ( const row of prog.rows ) {
    const c = row.entry.choices ?? {}, s = row.cls?.system, empty = key => row.slots[key] && !(c[key] && owned(c[key]));
    if ( !s ) continue;
    if ( type === "talent" ) {
      const trees = new Set([...(s.talentTrees ?? []), ...extraTrees, ...(s.anyForceTree ? forceTrees : [])].map(low));
      if ( empty("talent") ) out.push(item => trees.has(low(item.tree)));
      if ( empty("classPick") && s.pickTree ) out.push(item => low(item.tree) === low(s.pickTree));
      continue;
    }
    for ( const key of ["speciesFeat", "feat"] ) if ( empty(key) ) out.push(() => true);
    const names = [...(s.bonusFeatList ?? [])];
    if ( empty("bonusFeat") ) out.push(item => !names.length || onFeatList(names, item.name, item.choice));
  }
  return out;
}

/** How many +1s each ability has received from level-ups. Only levels that grant increases count. */
export function abilityIncreases(entries, nonheroic = () => false) {
  const totals = {};
  entries.forEach((entry, index) => {
    if ( ((index + 1) % ABILITY_INTERVAL) !== 0 ) return;
    // A nonheroic level raises one score only: the first picked.
    const chosen = (entry.choices?.abilities ?? []).filter(Boolean);
    const picks = new Set(nonheroic(entry.classId) ? chosen.slice(0, 1) : chosen);
    for ( const key of picks ) totals[key] = (totals[key] ?? 0) + 1;
  });
  return totals;
}

/** Entries for a character that has class levels but no history yet: each class's levels, class by class. */
export function seedProgression(classes) {
  return classes.flatMap(cls => Array.from({ length: cls.system.levels ?? 0 }, () => ({
    classId: cls.id, hp: 0, choices: {}
  })));
}

/**
 * Turn the walked history into what the sheet shows: one row per level, with its notes and choices.
 * @param {object} prog       Result of buildProgression
 * @param {object} options
 * @param {object[]} options.classes    Class items
 * @param {object[]} options.talents    Talent items the character owns
 * @param {object[]} options.feats      Feat items the character owns
 * @param {object} options.abilities    Ability key -> label
 * @param {(key: string, data?: object) => string} options.loc  Localise a key, with optional data
 * @param {boolean} [options.isGM]      The GM may edit locked levels and unlock them
 */
export function progressionView(prog, { classes, talents, feats, abilities, loc, isGM = false, catalog = [], known = [],
  extraTrees = [], featCatalog = [], who = null, words = null, purseRolled = false }) {
  // featCatalog: compendium feats as { id, name, prerequisites, requirements, repeatable ... } (see needsOf in needs.mjs)
  // who: what the character brings to their needs; words: an unmet need in words
  const ownedFeats = new Set(feats.map(item => item.name.toLowerCase()));
  const say = words ?? (unmet => unmet.map(u => u.data.name ?? u.key)), brings = { names: known, ...(who ?? {}) };
  // One offered from the compendium: with what is lacking for it. A player cannot choose it then; the GM is asked.
  const offer = (entry, label, value, at) => {
    const dash = "\u2013", unmet = say(needsUnmet(needsOf(entry), who ? whoAtLevel(brings, prog, at) : brings));
    const needs = unmet.length ? ` ${dash} ${loc("SAGA.Progress.needs", { names: unmet.join(", ") })}` : "";
    const also = entry.requirements ? ` ${dash} ${loc("SAGA.Progress.alsoRequires", { text: entry.requirements })}` : "";
    return { value, label: `${label}${needs}${also}`, selected: false, disabled: (unmet.length > 0) && !isGM };
  };
  // Feats from the compendium not yet owned. `only`, when given, limits them to a class's bonus feat list: there a feat may be listed for one
  // choice ("Weapon Proficiency (Pistols)"), and is taken with it.
  const offerFeats = (only, at) => featCatalog
    .flatMap(feat => {
      const name = feat.name.toLowerCase(), whole = { feat, label: feat.name, value: `pack:${feat.id}` };
      if ( !only || only.has(name) ) return (feat.repeatable || !ownedFeats.has(name)) ? [whole] : [];
      return [...only.values()].filter(n => n.toLowerCase().startsWith(`${name} (`) && n.endsWith(")") && !knownNames.has(n.toLowerCase()))
        .map(n => ({ feat, label: n, value: `pack:${feat.id}|${n.slice(feat.name.length + 2, -1)}` }));
    })
    .sort((a, b) => a.label.localeCompare(b.label))
    .map(o => offer(o.feat, o.label, o.value, at));
  // extraTrees: trees open to every class, such as the Force trees for a Force-sensitive character
  // catalog: compendium talents as { id, name, tree, prerequisites }; known: names of every talent and feat owned
  const knownNames = new Set(known.map(name => name.toLowerCase()));
  const ownedTalents = new Set(talents.map(item => item.name.toLowerCase()));
  const list = set => [...(set ?? [])];

  // Trees kept for what a class has chosen at its own levels: no ordinary talent comes from them.
  const kept = new Set(classes.map(c => (c.system?.pickTree ?? "").trim().toLowerCase()).filter(Boolean)), isKept = t => kept.has(String(t.system?.tree ?? t.tree ?? "").trim().toLowerCase());
  // An owned talent or feat can fill only one slot, so each list leaves out what other levels took.
  const taken = { talent: new Map(), feat: new Map() }, picked = new Map();
  for ( const row of prog.rows ) {
    const c = row.entry.choices ?? {};
    if ( c.talent ) taken.talent.set(c.talent, row.index);
    if ( c.classPick ) picked.set(c.classPick, row.index);
    if ( c.bonusFeat ) taken.feat.set(c.bonusFeat, `${row.index}.bonusFeat`);
    if ( c.feat ) taken.feat.set(c.feat, `${row.index}.feat`);
    if ( c.speciesFeat ) taken.feat.set(c.speciesFeat, `${row.index}.speciesFeat`);
  }
  const pick = (items, takenMap, me, value, label) => items
    .filter(item => !takenMap.has(item.id) || (takenMap.get(item.id) === me))
    .map(item => ({ value: item.id, label: label ? label(item) : item.name, selected: item.id === value }));

  return prog.rows.map(row => {
    const { cls, entry } = row;
    const choices = entry.choices ?? {};
    const s = cls?.system;
    const notes = [];
    const slots = [];

    let purse = "";
    if ( cls && row.first ) {
      const startingFeats = [...list(s.startingFeats), ...(s.conditionalFeats ?? []).map(c => c.feat)];
      if ( startingFeats.length && !row.slots.startingFeatPicks ) notes.push(loc("SAGA.Progress.allStartingFeats", { feats: startingFeats.join(", ") }));
      if ( s.startingCredits ) purse = loc("SAGA.Progress.credits", { credits: s.startingCredits.replace("*", "×") });
    }
    for ( let i = 0; i < (row.slots.startingFeatPicks ?? 0); i++ ) {
      const mine = (choices.startingFeats ?? [])[i] ?? "";
      slots.push({ key: `startingFeats.${i}`, label: loc("SAGA.Progress.slot.startingFeat"), value: mine,
        options: list(s.startingFeats).map(name => ({ value: name, label: name, selected: name === mine })) });
    }
    // What the class gives at this class level besides talents and feats.
    if ( cls ) {
      for ( const feature of (s.features ?? []) ) if ( feature.level === row.classLevel ) notes.push(`${feature.name}: ${feature.text}`);
      if ( [...(s.techniqueLevels ?? [])].map(Number).includes(row.classLevel) ) notes.push(loc("SAGA.Progress.gainTechnique"));
      if ( [...(s.secretLevels ?? [])].map(Number).includes(row.classLevel) ) notes.push(loc("SAGA.Progress.gainSecret"));
    }
    if ( row.slots.startingFeat ) slots.push({
      key: "startingFeat", label: loc("SAGA.Progress.slot.startingFeat"), value: choices.startingFeat,
      options: [...list(s.startingFeats), ...(s.conditionalFeats ?? []).map(c => c.feat)].map(name => ({ value: name, label: name, selected: name === choices.startingFeat }))
    });
    if ( row.slots.talent ) {
      const trees = new Set([...list(s.talentTrees), ...extraTrees, ...(s.anyForceTree ? catalog.filter(t => t.force).map(t => t.tree) : [])].map(t => t.toLowerCase()));
      const dash = "\u2013";
      // One of a tree this class does not have: named as such to the GM, not a player's to put here.
      const isOutside = item => { const tree = item.system.tree?.trim(); return !!tree && (trees.size > 0) && !trees.has(tree.toLowerCase()); };
      const owned = pick(talents.filter(t => !isKept(t) && !t.flags?.["saga-edition"]?.givenBy && (isGM || (t.id === choices.talent) || !isOutside(t))), taken.talent, row.index, choices.talent, item => {
        const tree = item.system.tree?.trim();
        const outside = isOutside(item);
        return `${item.name}${tree ? ` (${tree})` : ""}${outside ? ` ${dash} ${loc("SAGA.Progress.otherTree")}` : ""}`;
      });
      // Talents from the compendium that belong to one of this class's trees and are not owned yet.
      // Choosing one adds it to the character.
      const offered = catalog
        .filter(t => trees.has(t.tree.toLowerCase()) && (t.repeatable || !ownedTalents.has(t.name.toLowerCase())))
        .sort((a, b) => a.tree.localeCompare(b.tree) || a.name.localeCompare(b.name))
        .map(t => offer(t, `${t.name} (${t.tree})`, `pack:${t.id}`, row.index));
      slots.push({
        key: "talent", label: loc("SAGA.Progress.slot.talent"), value: choices.talent,
        options: [...owned, ...offered]
      });
    }
    if ( row.slots.classPick ) {
      const own = new Set(list(s.pickOwn).map(t => t.trim().toLowerCase())), tree = (s.pickTree ?? "").trim().toLowerCase(), from = t => String(t.system?.tree ?? t.tree ?? "").trim().toLowerCase();
      slots.push({ key: "classPick", label: s.pickTree || (s.effects ?? []).find(x => x.sharesTalent)?.label || cls.name, value: choices.classPick, options: [
        ...pick(talents.filter(t => tree ? (from(t) === tree) : own.has(from(t))), picked, row.index, choices.classPick),
        ...(tree ? catalog.filter(t => (from(t) === tree) && !ownedTalents.has(t.name.toLowerCase())).sort((a, b) => a.name.localeCompare(b.name)).map(t => ({ value: `pack:${t.id}`, label: t.name, selected: false })) : [])] });
    }
    if ( row.slots.bonusFeat ) {
      // A class with a bonus feat list offers only those; one without a list offers every feat.
      const names = list(s.bonusFeatList), allowed = names.length ? new Map(names.map(name => [name.toLowerCase(), name])) : null;
      const listed = item => !allowed || onFeatList(names, item.name, item.system?.weaponGroup);
      slots.push({
        key: "bonusFeat", label: loc("SAGA.Progress.slot.bonusFeat", { class: cls.name }), value: choices.bonusFeat,
        options: [...pick(feats.filter(item => isGM || (item.id === choices.bonusFeat) || listed(item)), taken.feat, `${row.index}.bonusFeat`, choices.bonusFeat,
          item => listed(item) ? item.name : `${item.name} \u2013 ${loc("SAGA.Progress.notListed")}`), ...offerFeats(allowed, row.index)]
      });
    }
    if ( row.slots.speciesFeat ) slots.push({
      key: "speciesFeat", label: loc("SAGA.Progress.slot.speciesFeat"), value: choices.speciesFeat,
      options: [...pick(feats, taken.feat, `${row.index}.speciesFeat`, choices.speciesFeat), ...offerFeats(null, row.index)]
    });
    if ( row.slots.feat ) slots.push({
      key: "feat", label: loc("SAGA.Progress.slot.feat"), value: choices.feat,
      options: [...pick(feats, taken.feat, `${row.index}.feat`, choices.feat), ...offerFeats(null, row.index)]
    });
    if ( row.slots.abilities ) {
      const picks = choices.abilities ?? [];
      for ( const i of ((row.slots.abilityPicks === 1) ? [0] : [0, 1]) ) slots.push({
        key: `abilities.${i}`, label: loc("SAGA.Progress.slot.ability"), value: picks[i],
        options: Object.entries(abilities).filter(([key]) => key !== picks[1 - i])
          .map(([key, label]) => ({ value: key, label: `${label} +1`, selected: key === picks[i] }))
      });
    }
    // A locked level is frozen for players: what is filled in stays, what is empty can still be filled.
    const frozen = !!entry.locked && !isGM;
    for ( const slot of slots ) {
      slot.empty = !slot.options.some(o => o.selected);
      slot.disabled = frozen && !slot.empty;
    }
    const above = prog.rows[row.index - 1]?.entry;
    const below = prog.rows[row.index + 1]?.entry;

    return {
      index: row.index,
      characterLevel: row.characterLevel,
      first: row.first,
      missing: row.missing,
      newClass: row.newClass,
      classOptions: classes.map(c => ({ value: c.id, label: c.name, selected: c.id === entry.classId })),
      classLevel: row.classLevel,
      hitDie: row.hitDie,
      hpFixed: row.hpFixed,
      hpLabel: row.hpFixed ? loc(`SAGA.Progress.hpRule.${row.hpRule}`, { die: row.hitDie }) : "",
      hp: row.hp,
      // The money of the first level, and whether it may still be rolled.
      purse, mayRollPurse: !!purse && !purseRolled && (isGM || !entry.locked),
      notes,
      slots,
      locked: !!entry.locked,
      classDisabled: frozen,
      // A player's hit die is rolled, once; a number is typed by the GM alone.
      hpDisabled: !isGM,
      rollDisabled: !isGM && !!entry.hp,
      canUp: !frozen && (row.index > 0) && (isGM || !above?.locked),
      canDown: !frozen && (row.index < (prog.rows.length - 1)) && (isGM || !below?.locked),
      canRemove: !frozen,
      canLock: !entry.locked && !row.missing,
      canUnlock: !!entry.locked && isGM
    };
  });
}
