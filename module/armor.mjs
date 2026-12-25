/**
 * What worn armour does to a character, including the Armor Specialist talents.
 * Nothing here touches Foundry, so it can be tested on its own.
 */

/** Penalty on attacks and physical skills for wearing armour without the proficiency. */
export const ARMOR_CHECK_PENALTY = { light: -2, medium: -5, heavy: -10 };

/** Skills the armour check penalty applies to. */
export const ARMOR_CHECK_SKILLS = ["acrobatics", "climb", "endurance", "initiative", "jump", "stealth", "swim"];

/** Armour types that slow the wearer to three-quarters speed (6 squares to 4, 4 squares to 3). */
export const SLOWING_ARMOR = ["medium", "heavy"];

/**
 * @param {object} options
 * @param {object|null} options.armor         The worn armour's data: { type, reflex, fortitude, maxDex, noSpeedPenalty }, or null
 * @param {Set<string>} options.proficiencies Armour types the character is proficient with
 * @param {Set<string>} options.rules         Rule flags from talents and feats
 * @param {number} options.level              Heroic level
 * @param {number} options.dexMod             Dexterity modifier
 * @param {number} options.speed              Base speed in squares
 * @param {object|null} [options.shield]      An energy shield that is switched on: { type, maxDex, proficient, unskilled }
 */
export function armorEffects(options) {
  return withShield(suitEffects(options), options.shield ?? null, options.dexMod);
}

/**
 * What an energy shield that is switched on adds to the armor worn (or to none).
 *   - Its maximum Dexterity bonus applies, if lower than the suit's.
 *   - Its armor check penalty applies whether or not the wearer is proficient with it.
 *   - Without proficiency in its type, the wearer also loses the Dexterity bonus to Reflex Defense and
 *     takes a penalty to it. The shield still protects.
 * @param {object} result   From suitEffects
 * @param {{type: string, maxDex: number|null, proficient: boolean, unskilled: number}|null} shield
 */
function withShield(result, shield, dexMod) {
  if ( !shield ) return { ...result, shieldReflex: 0, shielded: false };
  const maxDex = shield.maxDex === null ? result.maxDex : (result.maxDex === null ? shield.maxDex : Math.min(result.maxDex, shield.maxDex));
  let dexToReflex = maxDex === null ? dexMod : Math.min(dexMod, maxDex);
  if ( !shield.proficient ) dexToReflex = Math.min(dexToReflex, 0);
  return {
    ...result, maxDex, dexToReflex, dexCapped: dexToReflex < dexMod,
    checkPenalty: Math.min(result.checkPenalty, ARMOR_CHECK_PENALTY[shield.type] ?? 0),
    shieldReflex: shield.proficient ? 0 : (shield.unskilled ?? 0),
    shielded: true
  };
}

/** The armor worn, by itself: see armorEffects for the options. */
function suitEffects({ armor, proficiencies, rules, level, dexMod, speed, lighter = 0, halved = false }) {
  const none = {
    worn: false, proficient: true, type: null, armorBonus: 0, reflexBase: level, reflexUses: "level",
    dexToReflex: dexMod, dexCapped: false, maxDex: null, fortEquipment: 0, checkPenalty: 0, speed, slowed: false
  };
  if ( !armor ) return none;

  const proficient = proficiencies.has(armor.type);
  const has = rule => proficient && rules.has(rule); // every Armor Specialist talent needs proficiency

  const armorBonus = armor.reflex + ((armor.reflex > 0) && has("secondSkin") ? 1 : 0);
  const fortEquipment = proficient ? armor.fortitude + (has("secondSkin") ? 1 : 0) : 0;
  const maxDex = armor.maxDex === null ? null : armor.maxDex + (has("armorMastery") ? 1 : 0);
  const dexToReflex = maxDex === null ? dexMod : Math.min(dexMod, maxDex);

  // Armour replaces heroic level in Reflex Defence unless a talent says otherwise.
  // Armour with no armour bonus at all leaves heroic level in place.
  let reflexBase = armorBonus;
  let reflexUses = "armor";
  if ( armor.reflex <= 0 ) {
    reflexBase = level;
    reflexUses = "level";
  }
  else if ( has("improvedArmoredDefense") ) {
    const blended = level + Math.floor(armorBonus / 2);
    if ( blended >= armorBonus ) { reflexBase = blended; reflexUses = "levelPlusHalfArmor"; }
  }
  else if ( has("armoredDefense") && (level > armorBonus) ) {
    reflexBase = level;
    reflexUses = "level";
  }

  const slowed = SLOWING_ARMOR.includes(armor.type) && !armor.noSpeedPenalty && !has("juggernaut");
  return {
    worn: true,
    proficient,
    type: armor.type,
    armorBonus,
    reflexBase,
    reflexUses,
    dexToReflex,
    dexCapped: dexToReflex < dexMod,
    maxDex,
    fortEquipment,
    // (Taken as that of armor so many steps lighter: heavy as medium, light as none.)
    checkPenalty: proficient ? 0 : (ARMOR_CHECK_PENALTY[["none", "light", "medium", "heavy"][Math.max(0, ["none", "light", "medium", "heavy"].indexOf(armor.type) - Math.max(0, lighter))]] ?? 0) / (halved ? 2 : 1) | 0,
    speed: slowed ? Math.floor(speed * 0.75) : speed,
    slowed
  };
}

