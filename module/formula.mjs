/**
 * Small arithmetic formulas for amounts that scale with the character, such as "@classLevel",
 * "10 + @classLevel", "floor(@classLevel / 2)" or "max(1, @abilities.cha.mod)".
 *
 * Variables (all of the one whose talent it is):
 *   @level, @halfLevel       character level and half of it, rounded down
 *   @levels.eliteTrooper     levels in that class
 *   @active.lightsaberDefense  how many of that talent or feat are switched on
 *   @heroicLevel             levels in heroic and prestige classes
 *   @classLevel              for a talent: combined levels of their classes that grant its tree
 *   @abilities.str.mod       ability modifier (str, dex, con, int, wis, cha); .value is the score
 *   @forceTalents            how many talents they have from Force talent trees
 *   @darkSide                Dark Side Score
 *   @bab                     base attack bonus
 *   @speed, @threshold       speed in squares, damage threshold
 *   @defenses.reflex         a defense (reflex, fortitude, will)
 *   @armor.reflex            what the armor worn gives to Reflex Defense (.fortitude: to Fortitude Defense)
 *   @skills.useTheForce      a skill's total; @attack.ranged, @attack.melee: an attack bonus
 *   @powers.moveObject       how many of that Force power are in their suite
 *   @naturalArmor            natural armor
 *   @forcePoints             Force Points left
 *   @owned.forceTraining     how many feats or talents of that name they have, written as one word with capitals
 *   @force                   in an effect paid for with a Force Point: what its dice came to
 *   @damage                  in what answers damage: how much was dealt
 *   @target.darkSide         in an effect: the Dark Side Score of the creature it goes on (also .level, .threshold, .reflex ...)
 *   @amount                  in an effect's modifiers only: the number chosen when the effect was used
 *   @followersArmed          in an effect's modifiers only: the user's followers with a ranged weapon in hand who can see the creature aimed at
 *   @followerStr             in an effect's modifiers only: the best Strength modifier among the user's followers
 *   @recipient.level         in an effect's modifiers: the level of the one it goes on (also .halfLevel)
 *   @target.level            for bonus hit points only: the level of the one receiving them
 * Functions: min, max, floor, ceil.
 *
 * Nothing here touches Foundry, and nothing but numbers and those names is ever evaluated.
 */

const NAMES = /\b(min|max|floor|ceil)\b/g;

/** A formula with dice in it, made ready to roll: its variables filled in, and a number of dice that is worked out ("(min(10, @classLevel))d6") put as a number. */
export function readyDice(formula, data = {}) {
  const filled = String(formula ?? "").replace(/@([a-zA-Z][\w.]*)/g, (match, path) => { const v = path.split(".").reduce((o, k) => o?.[k], data); return Number.isFinite(v) ? String(v) : match; });
  const dice = filled.replace(/((?:\b(?:min|max|floor|ceil))?\((?:[^()]|\([^()]*\))*\))\s*d(\d+)/g, (match, count, faces) => /@|\dd\d/.test(count) ? match : `${Math.max(0, evalFormula(count))}d${faces}`);
  // (A sum of plain numbers besides, worked out: 1d6 + 3, not 1d6 + floor(7 / 2).)
  return dice.replace(/\b(?:min|max|floor|ceil)\(((?:[^()]|\([^()]*\))*)\)(?!\s*d\d)/g, (match, inside) => /@|\dd\d|\d d\d/.test(inside) ? match : String(evalFormula(match)));
}

/**
 * @param {string} formula
 * @param {object} data   Values for the variables
 * @returns {number}      The result rounded down, or 0 if the formula is empty or not understood
 */
export function evalFormula(formula, data = {}) {
  if ( formula === null || formula === undefined || formula === "" ) return 0;
  const filled = String(formula).replace(/@([a-zA-Z][\w.]*)/g, (match, path) => {
    const value = path.split(".").reduce((object, key) => object?.[key], data);
    return Number.isFinite(value) ? `(${value})` : "(0)";
  });
  // Only digits, arithmetic, brackets, commas and the four function names may remain.
  if ( !/^[0-9+\-*/ ().,a-z]*$/.test(filled) ) return 0;
  if ( /[a-z]/.test(filled.replace(NAMES, "")) ) return 0;
  try {
    const run = new Function("min", "max", "floor", "ceil", `"use strict"; return (${filled});`);
    const result = run(Math.min, Math.max, Math.floor, Math.ceil);
    return Number.isFinite(result) ? Math.floor(result) : 0;
  }
  catch {
    return 0;
  }
}

/**
 * The values a character's formulas read.
 * @param {object} o
 * @param {object} o.system        The character's prepared data (level, halfLevel, abilities, darkSide)
 * @param {object[]} o.classes     Their class items
 * @param {object[]} o.talents     Their talent items
 * @param {string[]} [o.forceTrees]  Extra tree names to count as Force trees, besides talents marked as Force talents
 * @param {string} [o.tree]        The tree of the talent the formula belongs to
 */
/** A name as one word with capitals: "Force Training" is forceTraining. */
export const oneWord = name => String(name).toLowerCase().replace(/[^a-z0-9]+(.)?/g, (all, c) => (c ?? "").toUpperCase());

export function formulaData({ system, classes = [], talents = [], feats = [], forceTrees = [], tree = "", ownLevel = null }) {
  const wanted = (tree ?? "").trim().toLowerCase();
  const granting = classes.filter(c => [...(c.system.talentTrees ?? [])].some(t => t.trim().toLowerCase() === wanted));
  // A tree none of their classes lists (a Force tree, say) counts their whole level.
  // A class's own formulas count that class's levels.
  const classLevel = (ownLevel !== null) ? ownLevel : (granting.reduce((sum, c) => sum + (c.system.levels ?? 0), 0) || system.level);
  const force = new Set(forceTrees.map(t => t.toLowerCase()));
  return {
    level: system.level,
    halfLevel: system.halfLevel ?? Math.floor(system.level / 2),
    hpMax: system.hp?.max ?? 0,
    heroicLevel: system.heroicLevel ?? system.level,
    // Levels in each class; talents and feats that are switched on now.
    levels: classes.reduce((all, c) => { const key = oneWord(c.name); all[key] = (all[key] ?? 0) + (c.system.levels ?? 0); return all; }, {}),
    active: [...talents, ...feats].filter(i => i.system.activatable && i.system.active).reduce((all, i) => { const key = oneWord(i.name); all[key] = (all[key] ?? 0) + 1; return all; }, {}),
    classLevel,
    abilities: Object.fromEntries(Object.entries(system.abilities).map(([key, a]) => [key, { mod: a.mod, value: a.value }])),
    forceTalents: talents.filter(t => t.system.forceTalent || force.has((t.system.tree ?? "").trim().toLowerCase())).length,
    darkSide: system.darkSide ?? 0,
    // What the condition track takes off (0 or a negative number).
    conditionPenalty: system.conditionPenalty ?? 0,
    bab: system.bab ?? 0,
    speed: system.movement?.total ?? system.speed ?? 0, threshold: system.threshold?.total ?? 0, forcePoints: system.forcePoints?.value ?? 0,
    defenses: Object.fromEntries(Object.entries(system.defenses ?? {}).map(([key, d]) => [key, d?.total ?? 0])),
    armor: system.wornArmor ?? { reflex: 0, fortitude: 0 }, naturalArmor: system.defenses?.reflex?.naturalArmor ?? 0,
    // Skill and attack totals, as they stand on the sheet; how many of a Force power are in the suite.
    skills: Object.fromEntries(Object.entries(system.skills ?? {}).map(([key, s]) => [key, s?.total ?? 0])), attack: system.attack ?? { melee: 0, ranged: 0 },
    powers: [...(system.parent?.itemTypes?.forcePower ?? [])].reduce((all, i) => { const key = oneWord(i.name); all[key] = (all[key] ?? 0) + 1; return all; }, {}),
    owned: [...talents, ...feats].reduce((all, i) => { const key = oneWord(i.name); all[key] = (all[key] ?? 0) + 1; return all; }, {})
  };
}
