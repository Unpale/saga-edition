/**
 * Static rules tables for Saga Edition.
 * Everything here is game-mechanical structure (names of abilities, skills, steps), not book text.
 */
export const SAGA = {};

SAGA.abilities = {
  str: "SAGA.Ability.str",
  dex: "SAGA.Ability.dex",
  con: "SAGA.Ability.con",
  int: "SAGA.Ability.int",
  wis: "SAGA.Ability.wis",
  cha: "SAGA.Ability.cha"
};

/** Skill key -> governing ability. Labels live in lang/en.json under SAGA.Skill.<key>. */
SAGA.skills = {
  acrobatics: "dex",
  climb: "str",
  deception: "cha",
  endurance: "con",
  gatherInformation: "cha",
  initiative: "dex",
  jump: "str",
  knowledgeBureaucracy: "int",
  knowledgeGalacticLore: "int",
  knowledgeLifeSciences: "int",
  knowledgePhysicalSciences: "int",
  knowledgeSocialSciences: "int",
  knowledgeTactics: "int",
  knowledgeTechnology: "int",
  mechanics: "int",
  perception: "wis",
  persuasion: "cha",
  pilot: "dex",
  ride: "dex",
  stealth: "dex",
  survival: "wis",
  swim: "str",
  treatInjury: "wis",
  useComputer: "int",
  useTheForce: "cha"
};

SAGA.trainedBonus = 5;
SAGA.skillFocusBonus = 5;
/** Skills no 20 is taken on, unless something of the character's own says so of that skill. */
SAGA.noTake20 = ["acrobatics", "climb", "deception", "gatherInformation", "initiative", "knowledgeBureaucracy", "knowledgeGalacticLore", "knowledgeLifeSciences", "knowledgePhysicalSciences", "knowledgeSocialSciences",
  "knowledgeTactics", "knowledgeTechnology", "persuasion", "pilot", "ride", "stealth", "swim", "treatInjury", "useTheForce"];

/**
 * The condition track, from normal (step 0) to helpless (step 5).
 * The penalty applies to attack rolls, defences, ability checks and skill checks.
 */
SAGA.conditionTrack = [
  { penalty: 0, label: "SAGA.Condition.0" },
  { penalty: -1, label: "SAGA.Condition.1" },
  { penalty: -2, label: "SAGA.Condition.2" },
  { penalty: -5, label: "SAGA.Condition.3" },
  { penalty: -10, label: "SAGA.Condition.4", halfSpeed: true },
  { penalty: -10, label: "SAGA.Condition.5", helpless: true }
];

/** Size -> modifier to Reflex Defence, and bonus to damage threshold. */
SAGA.sizes = {
  fine: { label: "SAGA.Size.fine", reflex: 10, threshold: 0, stealth: 20 },
  diminutive: { label: "SAGA.Size.diminutive", reflex: 5, threshold: 0, stealth: 15 },
  tiny: { label: "SAGA.Size.tiny", reflex: 2, threshold: 0, stealth: 10 },
  small: { label: "SAGA.Size.small", reflex: 1, threshold: 0, stealth: 5 },
  medium: { label: "SAGA.Size.medium", reflex: 0, threshold: 0, stealth: 0 },
  large: { label: "SAGA.Size.large", reflex: -1, threshold: 5, stealth: -5 },
  huge: { label: "SAGA.Size.huge", reflex: -2, threshold: 10, stealth: -10 },
  gargantuan: { label: "SAGA.Size.gargantuan", reflex: -5, threshold: 20, stealth: -15 },
  colossal: { label: "SAGA.Size.colossal", reflex: -10, threshold: 50, stealth: -20 }
};

/** How hit points for levels after the first are decided: the GM's choice in the game settings. */
SAGA.hpModes = ["rolled", "average", "maximum"];

/** The current world's choice. Falls back to rolling if settings are not ready yet. */
export function hpMode() {
  try { return game.settings.get("saga-edition", "hpMode"); }
  catch { return "rolled"; }
}

SAGA.armorTypes = ["light", "medium", "heavy"];

/**
 * Rule flags. A talent or feat that carries one switches on a piece of automation in the system.
 * The flag is the hook; what it does lives in the code that checks for it.
 */
SAGA.rules = ["roughDoubled", "onlyProficient", "ionShielded", "cannotBeAided", "arctic", "iceGrip", "trackDoublesWill", "natural1AtAlly", "severed", "poorProcessors", "detectorMasked", "unreliable", "halvesTemperature", "comlink", "commsJammed", "oneMove", "reductionLikeArmor", "leadsByExample", "squadronTactics", "disablingFire", "coveringFire", "clearsPath", "evenDiagonals", "droidsShareSight", "noOpportunities", "noConcealment", "watchesBacks", "betterSoftCover", "cannotRecover", "onlySelfPowers", "threatensNothing", "ignoresConcealment", "hidesInPoorLight", "firstRoundSurprise", "secondWindUnconscious", "foundsOrganization", "makesHolocrons", "hologram", "officerTraining", "cyborgHybrid", "gravityAdapted", "steadyInGravity", "steadyInZeroGravity", "lowGravityNative", "highGravityNative", "zeroGravityNative", "concealedThreatens", "noOpportunity", "tumbling", "repairedOnly", "ionAsCybernetic", "forceRepair", "weaponSpecialization", "regrowsLimbs", "secondReaction", "unitMelee", "unitMeleeChooses", "unitSplash", "areaHurtsMore", "noGrapple", "incorporeal", "livingShield", "livingCraft", "archaic", "antiquated", "junker", "holdOnWithForce", "unleashed", "techSpecialist", "superiorTech", "starshipDesigner", "scavenger", "armoredDefense", "improvedArmoredDefense", "armorMastery", "juggernaut", "secondSkin", "longStride",
  "ataru", "gunClub", "skillFocus", "weaponProficiency", "weaponFinesse", "exoticMastery",
  "armorProficiency", "forceSensitivity", "evasion",
  // Senses, and having one's concealment count as total.
  "lowLightVision", "darkvision", "thermalVision", "sonar", "totalConcealment",
  // More senses (see senses.mjs), and being invisible to the Force, which hides a creature from Force Sight.
  "sightless", "forceSight", "limitedVision", "scent", "heatSense", "tremorsense", "motionVision", "forceInvisible",
  // Sensed through the Force, it seems to have a Dark Side Score equal to its Wisdom: said to the GM with what such a check tells (learns.mjs).
  "appearsDark",
  // Concealment costs its Perception checks nothing (Sense Surroundings, while it lasts).
  "perceiveConcealed",
  // On the map, while it lasts: creatures behind walls are perceived; so are those invisible to the Force.
  "perceiveThrough", "perceiveForceInvisible", "perceiveForceInvisibleThrough",
  // Combat: drawing and holstering as a swift action; threatening and attacking unarmed; more attacks of opportunity.
  "quickDraw", "martialArts", "combatReflexes", "sprint",
  // Keeping the Dexterity bonus when flat-footed or struck by the unseen; not flanked by anyone; whoever one flanks, or stands by with two
  // allies, is flat-footed to one; cover that keeps all of an area's damage off; a second wind at any hit points, or more than one in a fight;
  // the damage threshold from Will Defense when that is the better; difficult ground at no cost; a swift action more in a surprise round.
  "uncannyDodge", "noFlank", "flankersFlat", "crowdFlat", "chargeGoesOn", "areaCover", "secondWindAnytime", "secondWindRepeat", "willThreshold", "surefooted", "phasing", "phaseStopsInside", "surprisingQuick", "rangedDisarm",
  // Grappling feats: what a grapple won may be turned into.
  "pin", "crush", "trip", "throw",
  // Starship Tactics: each time it is taken, 1 + Wisdom modifier starship maneuvers.
  "starshipTactics",
  // Implants and surgery: no drawbacks from a brain implant; able to install cybernetics or bio-implants; twice the natural healing.
  "implantTraining", "cyberneticSurgery", "biotechSurgery", "doubleNaturalHealing",
  // At home with biotech: none of the -5 for a device that takes training (the tag "biotech training").
  "biotechAdept",
  // (Round 9, U) Mind-affecting Force powers reach droids; every target has total concealment from it; rides a beast it has charmed; a bonded mount
  // shares its senses with its rider (on the mount, from an effect); climbing (no Dexterity bonus to Reflex Defense), and keeping it all the same.
  "droidMinds", "allConcealedTotal", "ridesCharmed", "attackRunAnyLine", "fliesThroughLarge", "sharesSenses", "climbing", "keepsDexClimbing",
  // A droid's processor that lets it use skills untrained.
  "heuristicProcessor", "restrainingBolt",
  // Vehicular Combat: proficient with the weapons a pilot fires, and able to dodge a hit with a Pilot check.
  "vehicularCombat",
  // Aboard a vehicle. Firing: at one range category closer; with no penalty from a dogfight; proficient as a gunner, or with every
  // starship weapon; +1 aboard a starship; overcharged shots; a full attack as a standard action; what a hit does beyond its damage.
  "greatShot", "dogfightGunner", "gunneryTraining", "starshipWeapons", "starshipRaider", "overcharge", "fastAttack", "systemHit", "cripplingHit", "preservingShot", "heavyHitter", "tripleCrit", "tacticalGenius",
  // Flying: see the talents and feats of these names.
  "fullThrottle", "juke", "runInterference", "vehicularEvasion", "elusiveDogfighter", "keepItTogether", "masterDefender", "rollOut", "shuntDamage", "closeScrape", "clip", "intentionalCrash", "punchThrough", "smallTarget",
  "escortPilot", "concentrateFire", "flawlessPilot", "unifiedSquadron", "missilesMiss", "vehicularSurge", "hyperspacePilot", "hyperspaceForce", "vehicleSneak",
  // The rest of the crew: a better aid, quicker and surer work on power and shields, damage traded for shields, a commander's hand on a capital ship.
  "adeptAssistant", "quickSystems", "surePower", "shieldSurge", "legendaryCommander", "combinedFire",
  // Force Point Recovery: at the end of an encounter, one Force Point spent during it comes back.
  "forcePointRecovery",
  // A readied action leaves the initiative count alone; a whole side first in the order has a surprise round; the bonus of one's species to one
  // defense given up for another's; a trained skill given up for another while it is on; the chosen power is neither dark nor light.
  "keepsCount", "quickModification", "masterworkSaber", "springsTrap", "inbornResilience", "skillSwap", "dropsDescriptor",
  // Movement before and after an attack is one move; an attacker's cover from a creature is one's own as well; Block and Deflect for an ally
  // beside one, at no Force Point; two creatures grabbed at once; talents for one exotic weapon count for all.
  "splitMove", "sharesCover", "shieldsAllies", "multiGrab", "wanShenGrapple", "lightSusceptible", "regenerates", "nullifiesForce", "exoticAlike",
  // A weapon for two hands held in one; those next to it cannot withdraw.
  "oneHandGrip", "stopsWithdrawal",
  // Skill challenges: see challenge.mjs.
  "challengeLead", "challengeLearn", "challengeLuck", "challengeBoon", "challengeSafe", "challengeRecover", "challengeRetry",
  // Implants put in with half the risk; improvised things thrown with
  // proficiency; withdrawing at full speed from one it dodges.
  "gentleImplants", "improvisedProficient", "slipsAway",
  // Aboard a craft: its damage put off to the end of the round; an answer to a wingman being hit, and to a craft that leaves its side.
  "openMind", "noBolt", "untrainedKnowledge", "noForcePoints", "noLightSide", "modifiesBuilt", "hazeStays", "holdTogether", "wingmanRetribution", "noDexterity", "poisonDeniesDex", "persistentOverThreshold", "lockedAccess", "quickTrigger"];

/** Skill challenges: successes for each complexity, the failures that end one, and the DCs by challenge level. */
SAGA.challenge = { successes: [5, 8, 11], failures: 3, aidDc: 10, aid: 2, aidMost: 10, costs: ["none", "wind", "force", "condition", "damage"],
  // The effects a challenge may have, and what each is set to when it is put in.
  fx: { antagonist: { foe: null, skill: "", bonus: 0, how: "medium" }, opposed: { foe: null }, closeCall: {}, catastrophe: {}, extreme: {}, recovery: {}, second: { cost: "condition", dice: "2d6" }, degenerating: { until: "hard" },
    degreesFail: { line: "", cost: "none", dice: "2d6", whom: "actor" }, degreesWin: { every: 1, line: "" }, restricted: { barred: [], hero: 0, party: 0, closes: false }, individual: {}, initiative: {}, containment: { every: "" }, timed: { rounds: 4, line: "" } }, difficulties: ["easy", "medium", "moderate", "hard", "heroic"],
  dcs: [[1, 13, 18, 23, 26, 31], [2, 14, 19, 24, 27, 32], [4, 16, 21, 26, 29, 34], [6, 17, 22, 27, 30, 35], [8, 18, 23, 28, 32, 37], [10, 19, 24, 29, 33, 38], [12, 21, 26, 31, 35, 40], [14, 22, 27, 32, 36, 41],
    [15, 22, 27, 32, 37, 42], [16, 23, 28, 33, 38, 43], [18, 24, 29, 34, 39, 44], [20, 26, 31, 36, 41, 46]].map(([from, ...dc]) => ({ from, dc })) };

/**
 * Consoles (module/consoles.mjs). start: its attitude to begin with, by number. how: what its Will Defense is, by difficulty of the station. way: how a
 * try at access goes (module/slicing.mjs). doors: which it controls when the GM has not said. able: the commands it knows. jams: shot, its doors stay as they are.
 */
const CONSOLE_ALL = ["help", "access", "watch", "find", "download", "activate", "open", "close", "lock", "cameras", "lights", "alarm", "message", "who", "cover", "bye"];
/** A station's sensors are worked from its security control rooms, and from the main computer over them. */
const CONSOLE_SENSORS = CONSOLE_ALL.flatMap(c => (c === "activate") ? ["sensors", c] : [c]);
SAGA.consoles = {
  panel: { start: 1, how: "medium", way: "single", doors: "nearest", jams: true, able: ["help", "access", "activate", "open", "close", "lock", "bye"] },
  terminal: { start: 2, how: "medium", way: "steps", doors: "none", able: ["help", "access", "find", "download", "activate", "message", "who", "cover", "bye"] },
  security: { start: 1, how: "moderate", way: "once", doors: "all", able: CONSOLE_SENSORS },
  detention: { start: 1, how: "medium", way: "once", doors: "near", able: CONSOLE_ALL },
  hangar: { start: 1, how: "medium", way: "once", doors: "near", able: CONSOLE_ALL.filter(c => !["cameras", "watch"].includes(c)) },
  main: { start: 0, how: "hard", way: "steps", doors: "all", able: CONSOLE_SENSORS },
  // Not talked to, but looked through from the others.
  camera: { start: 1, how: "medium", doors: "none", device: true, able: [] },
  // Nor these: a beam across a passage, and what the power comes from.
  wire: { start: 1, how: "medium", doors: "none", device: true, able: [] },
  power: { start: 1, how: "medium", doors: "none", device: true, able: [] },
  // The sensor nodes of a room: hidden in its walls until somebody finds them (find), and shut down by cutting their power (cut); tampering that fails is an alarm.
  node: { start: 1, how: "hard", doors: "none", device: true, able: [], find: "heroic", cut: "hard" },
  // Sensors of one kind each (module/dangers.mjs): a room's warmth, its noise, and a field across a doorway that knows a droid.
  heat: { start: 1, how: "hard", doors: "none", device: true, able: [] },
  sonic: { start: 1, how: "moderate", doors: "none", device: true, able: [] },
  droid: { start: 1, how: "moderate", doors: "none", device: true, able: [] }
};
/**
 * The sensors of a station.
 *   heat   reads a room of no more than `far` squares each way from it; so many living beings are too few for it (free); for each one more
 *          that comes in, one chance in `die` more that it goes off; its power is cut as a sensor node's is (cut), and a slip is an alarm
 *   sonic  slipping past it is a Stealth check (avoid); it is hidden until found (find) and its power is cut with a Mechanics check (cut);
 *          the rules give it no range: `far` is only what a new one starts with, and the GM sets each one's own
 *   droid  a panel of it is disconnected with a Mechanics check (cut)
 * A surge sent through a power box is a Use Computer check (surge) and deals `base` + half the station's challenge level to what the box feeds.
 */
/** The climates a Near-Human may be adapted to. */
SAGA.climates = ["freezing", "rarefied", "searing", "smoky", "tropical", "watery"];
SAGA.sensors = { heat: { far: 5, free: 5, die: 10, cut: "hard" }, sonic: { far: 6, avoid: "moderate", find: "moderate", cut: "easy" }, droid: { cut: "moderate" }, surge: { how: "hard", base: 10 } };
/** A camera: how far it sees in squares, how wide in degrees, its hit points. */
SAGA.camera = { sees: 6, angle: 90, hp: 3, alarm: 2 };
/** The use of Initiative whose result is one's place in a fight. */
SAGA.initiativeUse = "initiative-start-battle";
/** Tripwires: what each more beam beside the first adds to slipping through, and at most. Forcing a door without power (Strength). A Search: its use, how far a quick
 *  look round reaches (squares) and what it costs. The hazard a closing door is. */
SAGA.wire = { each: 5, most: 15,
  // One strung by hand: how many squares it spans, the check to step over it once seen, what having watched it set is worth, and the attack of a charge on it.
  spans: 3, avoid: 10, watched: 10, attack: 10 };
SAGA.forceUnpowered = 20;
/**
 * What can have a sound, by the groups of the Sound Effects window. gap: how long (ms) several of it are one; preset: the file it has until the GM
 * picks (Foundry's own only); gm: never for the players. The words: SAGA.Sound.moment.   module/sounds.mjs
 */
SAGA.sounds = {
  weapons: { shot: {}, stun: {}, autofire: {}, hit: { gap: 300 }, miss: { gap: 300 }, crit: {}, reload: {}, empty: {} },
  lightsabers: { ignite: { family: true }, extinguish: { family: true }, block: {}, deflect: {} },
  force: { power: {}, darkPower: {}, forcePoint: {}, destinyPoint: {} },
  harm: { hurt: { gap: 800 }, shield: { gap: 800 }, condition: { gap: 800 }, down: { gap: 800 }, killed: { gap: 800 }, healed: { gap: 800 }, secondWind: {} },
  explosives: { chargeSet: { gap: 800 }, tick: { gap: 800 }, explosion: { gap: 600 }, trap: { gap: 800 }, wallBroken: { gap: 800 } },
  ships: { shipLaser: {}, shipTurbolaser: {}, shipBlaster: {}, shipIon: {}, shipMissile: {}, missileLock: { gap: 800, preset: "systems/saga-edition/sounds/missile-lock.wav" }, shipTractor: {}, shipShields: { gap: 800 }, shipHurt: { gap: 800 }, systemOut: { gap: 800 }, shipDestroyed: { gap: 800 }, hyperspace: {}, jump: { gap: 2000 } },
  stations: { alarm: { gap: 2000 }, granted: {}, denied: {}, computer: {}, spotted: { gm: true }, lockOpened: { preset: "sounds/lock.wav" }, activated: {}, wipe: {} },
  table: { natural20: {}, natural1: {}, timeUp: { preset: "sounds/drums.wav" }, won: {}, lost: {}, levelUp: { gap: 2000 }, credits: { gap: 2000 } }
};
/** Which of a thing's own sounds goes with which moment. Moments not here have none of a thing's own. (What each thing has: slotsOf in module/sounds.mjs.) */
SAGA.soundSlots = {
  use: ["shot", "power", "darkPower", "trap", "explosion", "shipLaser", "shipTurbolaser", "shipBlaster", "shipIon", "shipMissile", "shipTractor"],
  stun: ["stun"], autofire: ["autofire"], hit: ["hit"], reload: ["reload"], empty: ["empty"], ignite: ["ignite"], extinguish: ["extinguish"],
  hurt: ["hurt", "condition", "shipHurt"], down: ["killed", "down", "shipDestroyed"]
};
/** A missile or torpedo in flight, to be shot at. */
SAGA.missile = { reflex: 30, hp: 10 };
/** The families of weapons that sound alike, and the sounds each can have: [slot, its word]. Which one a weapon is in: soundFamily() in module/sounds.mjs, or what is chosen on its sheet. */
{
  const gun = [["use", "fire"], ["stun", "stun"], ["autofire", "autofire"], ["hit", "hit"], ["reload", "reload"], ["empty", "empty"]], thrown = [["use", "thrown"], ["hit", "hit"]], swung = [["use", "swing"], ["hit", "hit"]];
  SAGA.soundFamilies = { blaster: gun, slugthrower: gun, ion: gun, sonic: gun, flame: gun, launcher: gun, bow: [["use", "fire"], ["hit", "hit"], ["reload", "reload"], ["empty", "empty"]], grenade: thrown,
    lightsaber: [["ignite", "ignite"], ["use", "swing"], ["hit", "hit"], ["extinguish", "extinguish"]], vibro: swung, shock: swung, blade: swung, blunt: swung, unarmed: swung };
}
/** What a weapon's ammunition says of its family, before its damage does. */
SAGA.soundAmmo = { Clip: "slugthrower", "Powder and Shot": "slugthrower", Shell: "slugthrower", Missile: "launcher", Torpedo: "launcher", Projectile: "launcher", Grenade: "launcher", "Micro grenade": "launcher", "Rocket arm": "launcher", "Wrist Rocket": "launcher", Tank: "flame" };
/** The skill uses that are Block and Deflect, by their keys. */
SAGA.soundUses = { block: ["use-the-force-block", "use-the-force-primitive-block"], deflect: ["use-the-force-deflect", "use-the-force-shield-gauntlet-deflect"] };
/** How many seconds before the end a countdown is heard ticking. */
SAGA.soundTicks = 10;
SAGA.searchUse = "perception-search"; SAGA.searchFar = 2; SAGA.searchQuick = 10;
SAGA.crushedBy = "Crushing Damage";
/** How far "near" is, in squares; the penalty on a try at access by the computer's attitude; what covering one's tracks adds; what finding something takes. */
SAGA.consoleNear = 10;
SAGA.consoleAttitude = [-10, -5, -2, 0, 0];
SAGA.consoleCover = 5;
SAGA.consoleBacktrail = 25;
SAGA.consoleFind = { general: { dc: 15, takes: "1", unit: "minute" }, specific: { dc: 20, takes: "10", unit: "minute" }, private: { dc: 25, takes: "1", unit: "hour" }, secret: { dc: 30, takes: "32", unit: "hour" } };
/** A system wipe: how many rounds it takes when the GM does not say. */
SAGA.consoleWipe = 10;
/** Dark side sites: what each adds to dark side powers. The talent trees whose Force Points such a place pays for the dark. */
SAGA.darkSites = { minor: 1, major: 2, extreme: 5 };
/**
 * What an heirloom item can give whoever has it (heirloom.mjs): modifiers and effects of the item, their words under SAGA.Heirloom.line, and
 * "oneMoreOf", a set of upgrades of which one more goes on it. Favourable circumstances are a +2.
 */
const symbolOf = trigger => ({ label: "light", applies: "self", duration: "manual", action: "reaction", uses: "1", usesPer: "encounter", usesKey: "heirloom", trigger, triggerOtherDark: true, addsToRoll: "-@target.darkSide" });
const steepedIn = target => ({ target, formula: "floor(@darkSide / 2)", type: "destiny", condition: "dark", confirm: true, per: "encounter", darkSide: 1 });
SAGA.heirlooms = {
  extraModification: { oneMoreOf: "modification" },
  legendaryIcon: { modifiers: ["deception", "gatherInformation", "persuasion"].map(k => ({ target: `skill.${k}`, value: 2, type: "circumstance" })) },
  darkSide: { modifiers: [steepedIn("attack.all"), steepedIn("skill.all")] },
  lightSide: { effects: ["attacked", "allyAttacked", "foeCheck"].map(symbolOf) }
};
/**
 * Ship upkeep (upkeep.mjs): the kinds of craft it is kept for, jumps between maintenance, days in a month, how much dearer each size above Colossal is,
 * what things cost in port, the usual loans (shares of the ship's price), what a d20 breaks on a disabled ship, and how long the air lasts without
 * life support. A used ship so many steps down stays there until it is repaired.
 */
SAGA.upkeep = { kinds: ["starfighter", "spaceTransport", "capitalShip"], jumps: 20, month: 35, perSize: 100, usedSteps: 3, airHours: "2d12",
  prices: { docking: 20, storage: 200, fuel: 50, supplies: 10, maintenance: 200, month: 2000, monthOwing: 5000 },
  loans: { bank: { down: 0.2, monthly: 0.02, months: 60 }, shark: { down: 0, monthly: 0.1, months: 36 } },
  damage: [{ upTo: 10, what: "" }, { upTo: 15, what: "used" }, { upTo: 16, what: "sensors" }, { upTo: 17, what: "weapons" }, { upTo: 18, what: "hyperdrive" }, { upTo: 19, what: "engines" }, { upTo: 20, what: "lifeSupport" }] };
/**
 * Simple droids (protocol.mjs): what each kind of order costs whoever gives it, in swift actions, and how often in a turn (0: as often as they like);
 * how many orders a droid that simple should have; what its help is worth; and what telling it to recover takes.
 */
SAGA.protocol = { most: 5, aid: 2, recover: { swift: 2, per: 1 },
  costs: { move: { swift: 1, per: 2 }, attack: { swift: 1, per: 1 }, full: { swift: 2, per: 1 }, aidAttack: { swift: 1, per: 1 }, check: { swift: 1, per: 1 }, aidSkill: { swift: 1, per: 1 }, other: { swift: 1, per: 1 } } };
/** The talent trees a character may borrow from for a Force Point, under the optional rule (temptation.mjs). */
SAGA.temptingTrees = ["Dark Side", "Dark Side Devotee", "Sith"];
SAGA.darkSideTrees = ["Dark Side", "Dark Side Devotee", "Sith", "Sith Alchemy", "Sith Commander", "Krath"];
/** An artillery strike called in: the check, and the points over it that are worth +1 on its attack. */
SAGA.artillery = { dc: 15, per: 2 };
/** Explosives: the check to set a detonator, and to disarm one; a harder one to disarm is set at so much less than that. Failed by so much, it goes off.
 *  What a check to place one does to the structure it lies against. The longest a timer runs (seconds), how far a trigger reaches (squares), the tools to disarm one. */
SAGA.charges = { set: 10, disarm: 15, easier: 5, setBoom: 10, disarmBoom: 5, disarmChoices: [15, 20, 25, 30], longest: 3600, reach: 30, kit: "Security Kit",
  place: [{ dc: 15, times: 1 }, { dc: 25, times: 2 }, { dc: 35, times: 3 }] };
/** Cargo: the share of a ship its compartments may take up before anyone sees it, the usual DC to find what is hidden, the disguise's bonus, what a jettison takes to notice, and the seconds a search takes for each point of the ship's cost modifier. */
SAGA.cargo = { jettisonDc: 30 };
/** The locks a door may have, and the Mechanics DC of each (0: not to be opened that way); and the one it has when nothing is said. */
SAGA.locks = { mechanical: 15, electronic: 20, complex: 25, none: 0 };
SAGA.lockUsual = "electronic";
/** What a panel or a terminal takes to mend: jury-rigged at once, or repaired. */
SAGA.consoleMend = { "mechanics-jury-rig": 25, "mechanics-repair": 20 };
/** A station on alert, and on high alert, counts as so much higher a challenge level for its difficulties. */
SAGA.consoleAlert = [0, 3, 5];
/** How long until an alarm of level 1, 2 or 3 is answered, by the station's challenge level: dice, and the seconds each counts for. */
SAGA.consoleAlarms = [[1, ["1d10", 60], ["1d6", 60], ["1d12", 6]], [5, ["2d4", 60], ["1d4", 60], ["1d10", 6]], [9, ["1d8", 60], ["4d10", 6], ["1d8", 6]], [13, ["1d6", 60], ["2d10", 6], ["1d6", 6]], [17, ["1d4", 60], ["1d10", 6], ["1d4", 6]]].map(([from, ...dice]) => ({ from, dice }));

/** Senses a creature can have. A concealing area lists the ones that see through it. */
SAGA.senses = ["lowLightVision", "darkvision", "thermalVision", "sonar"];
/** Every sense a creature can have: see senses.mjs for what each does. */
SAGA.creatureSenses = ["lowLightVision", "darkvision", "sightless", "forceSight", "limitedVision", "scent", "heatSense", "tremorsense", "motionVision", "thermalVision", "sonar"];
/** How far the senses that have a reach usually go, in squares. A creature's own entry may say otherwise. */
SAGA.senseRanges = { scent: 10, heatSense: 15, tremorsense: 100, limitedVision: 12 };
/** Motion Vision: the attack penalty against a target that has not moved in the last round. */
// The Reflex Defense an attack made only to help is set against.
SAGA.aidDefense = 10;
// What help that works gives: the bonus on the helped one's roll, and the penalty on a suppressed enemy's next attack.
SAGA.aidBonus = 2;
SAGA.motionVisionPenalty = -5;
/**
 * Kinds of concealment, and the senses that usually see through each. A region's own list replaces
 * its kind's. Darkness and poor light also come from the scene's lighting.
 */
SAGA.concealmentKinds = {
  fog: { ignoredBy: [] }, smoke: { ignoredBy: [] }, foliage: { ignoredBy: [] }, tallGrass: { ignoredBy: [] },
  poorLight: { ignoredBy: ["lowLightVision", "darkvision", "sightless", "forceSight"] }, darkness: { ignoredBy: ["darkvision", "sightless", "forceSight"] }, other: { ignoredBy: [] }
};
/** The attack penalty against a target with concealment, and with total concealment. */
SAGA.concealment = { concealment: -2, total: -5 };
/** The penalty on a Perception check to notice a target with concealment, and with total concealment. */
SAGA.concealmentNotice = { concealment: -5, total: -10 };

/** What a modifier can be, beyond a plain bonus or note: options offered when a check is rolled. */
/** What a creature larger than Medium adds to its defense against a power that says so. */
SAGA.powerSizeBonus = { large: 5, huge: 10, gargantuan: 20, colossal: 50 };
/**
 * What a craft's Tactical Fire or Battlefield Effect does to whoever it reaches, besides its modifiers:
 *   destroysAtZero   reduced to 0 hit points, it is destroyed
 *   noDogfight       nobody draws it into a dogfight as it moves by
 *   halfShield, halfReduction   its Shield Rating, its damage reduction, is halved
 *   critMore         a critical hit on it multiplies the damage once more
 *   extraStep        a hit that meets its damage threshold moves it one step more down the condition track
 *   drawsFire        attacks on it are made on the craft with the tactic instead
 *   stopsEntry       entering, its pilot beats the DC or it stops; shootsEntry: or it is hit for the damage given; halts: it simply stops
 *   bonusHpOnHit     its hits with weapon systems give it bonus hit points ("amount"), once a turn
 *   missileSteady    its missiles come round again at no penalty
 *   quickPower       regulating power takes its engineer one swift action
 *   biggerDice       its weapons' damage dice are a size larger
 *   noMorale         it has no morale or insight bonuses
 *   ignoresReduction its attacks ignore the damage reduction of vehicles
 *   shelters         it has cover from attackers outside the area
 *   breaksObjects    its attacks ignore the damage reduction of objects and buildings
 *   halfMines        mines deal it half damage
 *   churns           the ground inside the area is difficult
 *   drifts           it may move 1 square as its turn begins
 *   temptsFire       an enemy craft in sight that attacks somebody else is drawn to this one, if its pilot's Persuasion check says so
 *   whileShielded    the area works only while the ship's own shields are up
 */
SAGA.auraDoes = ["destroysAtZero", "noDogfight", "halfShield", "halfReduction", "critMore", "extraStep", "drawsFire", "stopsEntry", "shootsEntry", "halts", "bonusHpOnHit", "missileSteady", "quickPower", "biggerDice", "noMorale", "ignoresReduction",
  "shelters", "breaksObjects", "halfMines", "churns", "drifts", "temptsFire", "whileShielded", "smoke"];
/** How a creature stands toward the party, from worst to best. */
SAGA.attitudes = ["hostile", "unfriendly", "indifferent", "friendly", "helpful"];
SAGA.modifierKinds = ["", "reroll", "rollTwice", "take10", "take20", "minDie", "widen", "forceDie", "forceAdds", "forcePlus", "forceStep", "forceReroll", "forceInstead", "dieUp", "asTwenty", "asTen", "fixed", "quicker",
  // An untrained skill used as if trained (the value: what is added).
  "untrained",
  // The skill (or the uses the line is for) cannot be rolled at all by whoever has this.
  "barred",
  // ... and what lifts such a bar: one of the same bonus type (a rage's), put by an effect of one of the items its "under" names (empty: any).
  "unbarred",
  // On damage: one die of the roll rolled again (chosen, or the lowest), the new result standing.
  "rerollDie", "rerollLowest",
  // No reroll of its own: on every reroll of this the better result stands.
  "rerollKeeps"];
/** What sets an effect off by itself: see triggers.mjs. */
// (useSuccess, useFailure: a skill use. power…: a Force power of its owner's; powered: one aimed at its owner. resisted: an attack or a
// check that failed against a defense of its owner's. ally…: one on its side, near enough.)
SAGA.effectTriggers = ["", "useSuccess", "useFailure", "beaten", "powerUsed", "betweenAttacks", "powerHit", "powerDamage", "powerThreshold", "powerDrop", "powered", "resisted", "hurtDrop", "allyHurt", "allyThreshold", "allyDrop", "foeDrop", "turnStart", "turnEnd", "foeTurnStart", "foeWithdraws", "foeProvokesAlly", "pushed", "initiative", "attack", "landed", "hit", "miss", "crit", "natural20", "damage", "threshold", "drop", "destroyed", "attacked", "fumbled", "missed", "hurt", "hurtThreshold", "secondWind",
  // Near its owner: an enemy moves; an ally or an enemy makes a check (an ally fails one); an enemy's check set against the owner's fails;
  // an ally is attacked, misses, damages an enemy, is pushed. Aboard: the vehicle is attacked, critically hit, damaged. Riding: the mount is attacked.
  "foeMoves", "allyCheck", "allyFails", "foeCheck", "foiled", "allyAttacked", "allyMiss", "allyDealt", "allyPushed",
  "vehicleAttacked", "vehicleCrit", "vehicleHurt", "vehicleThreshold", "mountAttacked", "hurtCrit",
  // The owner is moved down the condition track by something other than damage; a hit of the owner's was negated.
  "conditionStep", "negated",
  // ... back up it, by any means; the encounter is over; the owner spent a Force Point; an ally in sight caught a second wind; the
  // owner took damage in an ally's place; a morale bonus was put on the owner; a fight began with the owner surprised.
  // ... knocked prone; it took the Recover action; a reroll whose second result had to stand came out lower.
  "knockedProne", "recovered", "rerolledLower",
  // ... it parried an attack; it turned an attack on it onto somebody else (told about whoever takes it).
  "parried", "redirected",
  // (answerFailed: a power of the owner's, used against one aimed at them, did not equal its check.)
  "answerFailed", "conditionUp", "encounterEnd", "forcePointSpent", "allySecondWind", "tookForAlly", "moraleGained", "surprised",
  // Holds: the owner grabs or grapples someone, pins someone, is grabbed or grappled, grabs two at once; a turn of the
  // owner's begins while it holds someone ("holdingTurnStart", told for each held) or ends while in any hold ("holdingTurnEnd").
  "holds", "pins", "heldBy", "grabsTwo", "holdingTurnStart", "holdingTurnEnd",
  // The second hit of the owner's with the same weapon on the same creature in one full attack.
  "hitAgain",
  // An area attack its owner made, once for each enemy in it, hit or not; one that missed its owner; a friend an attack missed.
  "areaEach", "areaMissed", "allyMissed",
  // The owner: fights defensively; drives someone back; throws someone; negated an attack; paid a Force Point for a technique or a secret;
  // gave an ally an action; entered a state (a rage). A foe is brought to half its hit points; an ally's attack moved a foe down the
  // track; an ally rolls a natural 1 or 20 on an attack, anyone a natural 1; an ally moves.
  "defends", "pushes", "throws", "negatesAttack", "lorePaid", "gaveAction", "stateBegins", "foeHalf", "allyMovesFoe", "allyNatural", "anyNatural1", "allyMoves"];
SAGA.effectGrants = ["", "attack", "meleeAttack", "rangedAttack", "move", "power", "use", "askAid", "groupCheck", "mountAttack", "thrownAttack", "secondWind", "theirAttack", "charge", "grab", "vehicleMove", "vehicleAttack", "gunAttack"];
SAGA.effectRegains = ["", "power", "allPowers", "forcePoint", "lastingPoint", "secondWind"];
/** How freely a piece of gear can be bought and owned. Any of these may apply together ("restricted, rare"). */
SAGA.availabilities = ["licensed", "restricted", "military", "illegal", "rare"];
/** Shops: the DC to haggle by how the vendor feels (none: they will not), what a won haggle leaves of a price, and for
 *  each licence its fee (a share of the list price), what the black market multiplies the price by, and the check and the days to get one (licence.mjs). */
SAGA.shop = {
  haggleDc: { unfriendly: 30, indifferent: 25, friendly: 20, helpful: 15 },
  haggled: 0.5,
  licences: { licensed: { fee: 0.05, black: 2, dc: 10, days: 1 }, restricted: { fee: 0.1, black: 3, dc: 15, days: 2 }, military: { fee: 0.2, black: 4, dc: 20, days: 5 }, illegal: { fee: 0.5, black: 5, dc: 25, days: 10 } }
};
/** The types of damage. Damage reduction can be bypassed by some of them. */
// ("force" is what a Force power's damage is: nothing deals it but a power.)
SAGA.damageTypes = ["energy", "bludgeoning", "piercing", "slashing", "fire", "sonic", "ion", "stun", "acid", "cold", "electricity", "force"];
/** Where a piece of gear is: in hand, worn, carried on the body, stowed in a container, or dropped. */
SAGA.carryModes = ["held", "worn", "carried", "stowed", "dragged", "dropped"];
/** What armor made for a wearer of another size costs and weighs, against the listed figures. */
SAGA.armorFit = { small: 0.5, medium: 1, large: 2 };
/** How many times its speed a creature covers when running, and in heavy armor. */
SAGA.runMultiplier = { normal: 4, heavy: 3 };

/**
 * Carrying. A heavy load starts at the square of heavyHalf x Strength; a creature lifts lift x Strength
 * squared and strains to lift strain x Strength squared, all times its size's multiplier.
 * A heavy load: skillPenalty on the skills named, speed x speed (rounded down), and running as in heavy armor.
 * Overloaded (more than it can lift): no Dexterity bonus to Reflex Defense and overloadedSpeed squares a round.
 */
SAGA.carry = {
  heavyHalf: 0.5, lift: 0.5, strain: 1,
  skills: ["acrobatics", "climb", "endurance", "initiative", "jump", "stealth", "swim"], skillPenalty: -10,
  speed: 0.75, overloadedSpeed: 1,
  // A dragged thing weighs this share of its weight, by the surface it is dragged over (the actor's flag dragOn).
  drag: { rough: 1, normal: 0.5, smooth: 0.2, frictionless: 0.1 }, dragOn: "normal",
  size: { fine: 0.01, diminutive: 0.25, tiny: 0.5, small: 0.75, medium: 1, large: 2, huge: 5, gargantuan: 10, colossal: 20 }
};
/** The Reflex Defense penalty for an energy shield switched on without proficiency in its type. */
SAGA.shieldUnskilled = -5;
/** How far a creature reaches in melee unless its species says otherwise, in squares. */
SAGA.defaultReach = 1;
/** How many hands a creature has unless its species says otherwise. */
SAGA.defaultHands = 2;
/** The attack penalty for firing in one hand a weapon made for two. */
SAGA.oneHandPenalty = -5;
/** The kinds of action something can take to use. Each has an icon in icons/actions. */
SAGA.actions = ["", "fullRound", "standard", "move", "swift", "reaction", "free"];
/**
 * Circumstances of an attack a modifier can be tied to. It then counts only when all of its
 * circumstances hold, and counts by itself, with no tick box (unless it is marked as needing the
 * player's say-so).
 *
 * How the attack is made:
 *   aim, autofire, stun, area (an area attack), thrown, twoWeapons (attacking with two weapons or with
 *   both ends of a double weapon)
 * Where the target is:
 *   pointBlank, beyondPointBlank (ranged attacks), adjacent, cover (the target has cover that counts)
 * What kind of attack it is (the player says, in the attack dialog):
 *   charge, fullAttack (one attack of a full attack), opportunity (an attack of opportunity)
 * The target:
 *   flanking (the attacker flanks it with an ally), targetFlatFooted (flat-footed or denied its Dexterity
 *   bonus), targetProne, targetHelpless, targetDroid, targetForce (it has Force Sensitivity),
 *   targetNotActed (it has not yet had a turn in this combat), targetUnaware (it does not know the
 *   attacker is there)
 * Allies (creatures on the attacker's side that can act):
 *   sameArea (an autofire attack on the very squares of the one made last turn), autofireEased (its penalty is lowered already: an autofire-only weapon braced,
 *   or by something of the attacker's)
 *   allyAdjacent (one is next to the attacker), allyNearTarget (one is next to the target)
 * Aboard a vehicle (see craftWhen in fleet.mjs):
 *   vehicleWeapon, missile (a guided one), asPilot, asGunner, inDogfight, allOut, attackRun, flyingDefensively, craftMoving,
 *   aboardStarship, capitalCraft and smallCraft (Colossal (Frigate) or larger; Colossal or smaller), targetCapital, targetSmallCraft
 *   (Gargantuan or smaller), besideFighter (a friendly starfighter or airspeeder), besideAlly (a friendly craft, capital ships
 *   aside), besideSamePattern (one flying the same attack pattern), sharingSpace (with a larger craft)
 * The weapon in use:
 *   melee, ranged, unarmed, lightsaber, exotic, light, oneHanded, twoHanded (held in two hands),
 *   doubleWeapon, ion, and the damage it deals: energy, bludgeoning, piercing, slashing
 */
SAGA.modifierWhen = ["overThreshold", "movedTwo", "awayTwo", "awayThree", "hitBefore", "hitBeforeMelee", "hitBeforeRanged", "firstHit", "beatsFortitude", "softCover", "natural1", "natural20", "damagedByMe", "dealerAlly", "notProficient", "selfBuilt", "attuned", "coupDeGrace", "aim", "autofire", "stun", "area", "thrown", "twoWeapons", "charge", "fullAttack", "opportunity", "grapple", "disarm",
  "pointBlank", "beyondPointBlank", "adjacent", "cover", "flanking", "targetFlatFooted", "targetProne", "targetHelpless", "targetDroid", "targetHasDr", "targetShielded", "noDarkSide", "hasDarkSide", "targetVehicle", "targetForce", "targetNotActed", "firstOnTarget", "targetNotAttacked", "targetUnaware", "surpriseRound", "intoMelee",
  "allyAdjacent", "allyNearTarget", "allyBoth", "followerArmed", "followerAutofire", "noAllyCloser", "shortOrCloser",
  "targetNotAttackedMe", "targetNotAttackedLately", "targetDamagedLately", "targetDamagedByAlly", "targetDamagedAlly", "missedTargetLately", "provokedByMove",
  "moved", "notMoved", "targetNotMoved", "movedOverSpeed", "movedOverDouble", "targetMoved", "mounted", "inPoorLight", "zeroGravity", "sameProcessor", "targetConcealed", "targetTotalConcealment", "concealedFromTarget", "targetGrappled", "targetConditionDown", "targetHurt", "targetHalfHp", "targetLarger", "targetSmaller", "targetHuge", "targetDarkSide",
  // The target is a thing (a door, a wall, a console); the attacker is at half its hit points or fewer, below half, flanked.
  "sameArea", "autofireEased", "braced", "darkSidePower", "targetObject", "meHalfHp", "meBelowHalf", "meFlanked", "targetFlanksMe",
  // The target holds a weapon in more than one hand.
  "targetTwoHanded",
  // The attacker stands outside every zone its own side has placed (see zone.mjs).
  "outsideZone",
  "thrownWeapon", "improvised",
  // Haggling at a vendor's, and over goods that need no more than a licence.
  "atVendor", "openGoods",
  // A Force Point was spent on the roll; the creature a check is made on: no cleverer than a beast; the skill is not trained.
  "forceSpent", "targetAnimal", "untrainedSkill", "onSelf", "unwilling", "meCovered", "asClub", "stockExtended", "aidAlly", "hinder", "beatBy5",
  "vehicleWeapon", "missile", "asPilot", "asGunner", "inDogfight", "allOut", "attackRun", "flyingDefensively", "craftMoving", "aboardStarship", "capitalCraft", "smallCraft", "targetCapital", "targetSmallCraft", "besideFighter", "besideAlly", "besideSamePattern", "sharingSpace",
  "melee", "ranged", "unarmed", "natural", "lightsaber", "exotic", "light", "oneHanded", "twoHanded", "doubleWeapon", "ion",
  "energy", "bludgeoning", "piercing", "slashing",
  // What the roll is made with, and the ground it is made on: module/usedwith.mjs.
  "withThis", "withChosen", "usingChosen", "bySight", "byHearing", "opposedCheck", "plainCheck", "inAquatic", "inArctic", "inDesert", "inSubterranean", "onHomeWorld", "targetKnowsElectrum",
  // A craft's controls made to one person's measure, and its load of arrays: module/craftload.mjs.
  "fittedHere", "strangerHere", "heavyLoad", "allianceSystem",
  // Which way the thing the line is on leans just now (its `leaning`).
  "leansWell", "leansIll"];
/** The kinds of ground a scene or a region can be said to be (the published creature types that are of a kind of ground). */
SAGA.grounds = ["aquatic", "arctic", "desert", "subterranean"];
/** Arrays a craft carries on its hardpoints: loaded, up to its cost modifier for nothing and up to `most` times it as a heavy load, which leaves it this share of
 *  its speed and this many times that at all-out speed. (The -10 on Pilot and Initiative is the system's own lines, tied to `heavyLoad`.) */
SAGA.arrayLoad = { most: 2, speed: 0.75, allOut: 3 };
/** Transponders: the DC to find a craft's code among private records; what each disguised one already fitted takes off the forging. An IFF one's
 *  queries: how much harder the encrypted signal makes them, the attitude an enemy's computer starts at, and what each attitude takes off. */
SAGA.transponder = { find: 25, each: -5, encrypted: 10, starts: 1, attitude: { 0: -10, 1: -5, 2: -2, 3: 0, 4: 0 } };
/** A checkpoint of an anti-boarding system: its door (SAGA.wallKinds) and its gun. */
SAGA.checkpoint = { door: "lightBlastDoor", gun: { reflex: 10, dr: 10, hp: 20 }, attack: 5, damage: "3d8" };
/** Those of them the player settles in the attack dialog, so they are not known when it opens. */
SAGA.whenUndecided = ["intoMelee", "aim", "autofire", "braced", "stun", "area", "twoWeapons", "charge", "fullAttack", "opportunity", "grapple", "disarm", "aidAlly", "hinder", "flanking", "targetFlatFooted", "targetProne", "targetUnaware", "noAllyCloser", "targetConcealed", "targetTotalConcealment", "targetNotMoved"];
/**
 * Circumstances that describe the attack itself. A defender's modifiers tied to these count against
 * such an attack ("+2 Reflex Defense against attacks of opportunity").
 */
SAGA.attackKeys = ["melee", "ranged", "unarmed", "natural", "lightsaber", "exotic", "light", "oneHanded", "twoHanded", "doubleWeapon", "ion",
  "energy", "bludgeoning", "piercing", "slashing", "aim", "autofire", "stun", "area", "thrown", "thrownWeapon", "improvised", "twoWeapons",
  "charge", "fullAttack", "opportunity", "grapple", "disarm", "pointBlank", "beyondPointBlank", "shortOrCloser", "adjacent", "flanking", "cover", "intoMelee", "provokedByMove"];
/**
 * Kinds of effect a defense can be better or worse against. A defense modifier that lists some counts
 * only against a check or attack of one of those kinds.
 */
SAGA.effectKinds = ["useTheForce", "forcePower", "darkUser", "darkSidePower", "lightSidePower", "deception", "persuasion", "mindAffecting", "fear",
  "poison", "disease", "radiation", "cold", "heat", "hazard", "fall", "stun", "reprogram",
  "atmosphere", "inhaled", "contact", "ingested", "acid", "vacuum", "drowning", "senseForce", "senseSurroundings", "telepathy", "pheromone"];
/**
 * The immunities a creature can have, and the kinds of effect each turns away: all of "all", one of "any"
 * where that is given, none of "not". A check set against a defense is also of the kind "<defense>Defense".
 * See module/immunity.mjs.
 */
SAGA.immunities = {
  fear: { all: ["fear"] },
  telekinetic: { all: ["forcePower", "telekinetic"] },
  prone: { all: ["prone"] },
  mindAffecting: { all: ["mindAffecting"] },
  mindAffectingPower: { all: ["forcePower", "mindAffecting"] },
  // (What is left of a droid's immunity against one whose Force powers reach droids' minds: immunity.mjs immunitiesAgainst.)
  mindAffectingOther: { all: ["mindAffecting"], not: ["forcePower"] },
  forceWill: { any: ["useTheForce", "forcePower"], all: ["willDefense"] },
  senseForce: { all: ["senseForce"] },
  senseSurroundings: { all: ["senseSurroundings"] },
  telepathy: { all: ["telepathy"] },
  poison: { all: ["poison"] },
  inhaledPoison: { all: ["poison", "inhaled"] },
  disease: { all: ["disease"] },
  catchingDisease: { all: ["disease"], any: ["inhaled", "contact"] },
  radiation: { all: ["radiation"] },
  atmosphere: { all: ["atmosphere"] },
  atmosphereNoncorrosive: { all: ["atmosphere"], not: ["acid"] },
  inhaled: { all: ["inhaled"] },
  vacuum: { all: ["vacuum"] },
  drowning: { all: ["drowning"] },
  cold: { all: ["cold"] },
  heat: { all: ["heat"] },
  stun: { all: ["stun"] },
  // Whatever has to touch a body: everything set against Reflex or Fortitude Defense.
  bodiless: { any: ["reflexDefense", "fortitudeDefense"] }
};
/** What a droid, not being alive, is immune to. */
SAGA.droidImmunities = ["poison", "disease", "radiation", "atmosphereNoncorrosive", "vacuum", "mindAffecting", "fear", "stun"];
/** The defense a skill is usually set against when it is used on a creature. */
SAGA.skillVersus = { useTheForce: "will", deception: "will", persuasion: "will" };
/** Statuses the game needs that Foundry does not bring. States and circumstances look for them. */
SAGA.statuses = [
  { id: "flatFooted", img: "icons/svg/daze.svg" }, { id: "grabbed", img: "icons/svg/net.svg" }, { id: "grappled", img: "icons/svg/net.svg" },
  { id: "raging", img: "icons/svg/terror.svg" }, { id: "concealed", img: "icons/svg/mystery-man.svg" }, { id: "totalConcealment", img: "icons/svg/invisible.svg" },
  { id: "squeezing", img: "icons/svg/thrust.svg" }, { id: "immobilized", img: "icons/svg/padlock.svg" },
  // Bound, asleep, or otherwise at an attacker's mercy. A creature at the bottom of the condition track is helpless too.
  { id: "helpless", img: "icons/svg/paralysis.svg" },
  // Held fast in a grapple: it cannot move or act, and has no Dexterity bonus to Reflex Defense.
  { id: "pinned", img: "icons/svg/padlock.svg" },
  // A droid that is shut down takes no actions and is helpless.
  { id: "shutDown", img: "icons/svg/sleep.svg" }
];

/**
 * What a reaction answers, for an item whose use is itself the answer (a Force power, a skill use, a talent used by hand).
 * Done to its owner: an attack of a kind, one that hit, an area attack, a power or check against a defense of theirs,
 * damage, a hit on the vehicle they are aboard. Done near them: the same to an ally, an ally's melee hit on somebody
 * next to the owner, an enemy brought down. More: an attack on its owner that missed; its owner brought to 0 hit points; an attack on its
 * owner's mount, on its owner while riding, damage while riding, the mount brought down; aboard a vehicle: damage to it, an attack on it that
 * missed, an attack by the craft it is dogfighting, that craft failing to get a shot or breaking away, the vehicle's own hit that went past the
 * other's threshold, or destroyed it; an enemy ending its move near (within "answersWithin" squares, 1 if none); its owner's turn ending;
 * an enemy's Stealth or Deception check; a ship jumping to hyperspace nearby.
 */
SAGA.answers = ["attacked", "melee", "ranged", "area", "hit", "power", "hurt", "vehicle", "allyAttacked", "allyRanged", "allyPower", "allyHurt", "allyDrop", "allyHits", "foeDrop",
  "missed", "down", "mount", "riding", "ridingHurt", "mountDown", "vehicleHurt", "vehicleMissed", "dogfightAttacked", "dogfightFoeFailed", "dogfightFoeLeaves",
  "vehicleHit", "vehicleDestroys", "foeNear", "turnEnd", "foeStealth", "foeDeceives", "jump"];

/** Conditions under which a creature takes no actions: its actions are shown as blocked. */
SAGA.noActions = ["dead", "unconscious", "shutDown", "pinned", "helpless", "paralysis", "sleep"];

/** Ability modifiers of a droid's degree. */
SAGA.droidDegrees = {
  1: { int: 2, wis: 2, str: -2 }, 2: { int: 2, cha: -2 }, 3: { wis: 2, cha: 2, str: -2 },
  4: { dex: 2, int: -2, cha: -2 }, 5: { str: 4, int: -4, cha: -4 }
};
/**
 * What a droid's size gives it beyond what size gives any creature: ability modifiers, extra hit points,
 * its cost factor (the multiplier on the cost of its body and of many systems), and how much it carries
 * against a Medium creature.
 */
SAGA.droidSizes = {
  fine: { abilities: { str: -8, dex: 8 }, hp: 0, cost: 20, carry: 0.01 },
  diminutive: { abilities: { str: -6, dex: 6 }, hp: 0, cost: 10, carry: 0.25 },
  tiny: { abilities: { str: -4, dex: 4 }, hp: 0, cost: 5, carry: 0.5 },
  small: { abilities: { str: -2, dex: 2 }, hp: 0, cost: 2, carry: 0.75 },
  medium: { abilities: {}, hp: 0, cost: 1, carry: 1 },
  large: { abilities: { str: 8, dex: -2 }, hp: 10, cost: 2, carry: 2 },
  huge: { abilities: { str: 16, dex: -4 }, hp: 20, cost: 5, carry: 5 },
  gargantuan: { abilities: { str: 24, dex: -4 }, hp: 50, cost: 10, carry: 10 },
  colossal: { abilities: { str: 32, dex: -4 }, hp: 100, cost: 20, carry: 20 }
};
/** Skills a droid may use untrained without a heuristic processor. */
SAGA.droidUntrained = ["acrobatics", "climb", "jump", "perception"];
/** Kinds of effect a droid, not being alive, is immune to. */
SAGA.droidImmune = ["poison", "disease", "radiation", "mindAffecting", "fear", "stun"];
/** Repairing a droid: the Mechanics DC, and what a droid takes on the check when repairing itself. */
SAGA.droidRepair = { dc: 20, self: -5 };
/** Languages offered when one is typed in: the common ones. Any other may be typed. */
SAGA.commonLanguages = ["Basic", "Binary", "Bocce", "Bothese", "Cerean", "Dosh", "Durese", "Ewokese", "Gamorrean", "Gunganese", "High Galactic", "Huttese", "Ithorese", "Jawa Trade Language",
  "Kel Dor", "Mon Calamarian", "Quarrenese", "Rodese", "Ryl", "Shyriiwook", "Sullustese", "Zabrak", "Arkanian", "Snivvian", "Old Corellian", "Socorran", "Sy Bisti"];
/** Grabbing and grappling: the size modifier of a grapple check, the penalty on a grab, and an unarmed strike's damage by size. */
SAGA.grappleSize = { fine: -20, diminutive: -15, tiny: -10, small: -5, medium: 0, large: 5, huge: 10, gargantuan: 15, colossal: 20 };
SAGA.grabPenalty = -5;
SAGA.unarmedDamage = { fine: "1", diminutive: "1", tiny: "1d2", small: "1d3", medium: "1d4", large: "1d6", huge: "1d8", gargantuan: "2d6", colossal: "3d6" };
/** The same for a droid, by the appendage it strikes with. */
SAGA.droidUnarmed = {
  probe: { medium: "1", large: "1d2", huge: "1d3", gargantuan: "1d4", colossal: "1d6" },
  instrument: { small: "1", medium: "1d2", large: "1d3", huge: "1d4", gargantuan: "1d6", colossal: "1d8" },
  tool: { tiny: "1", small: "1d2", medium: "1d3", large: "1d4", huge: "1d6", gargantuan: "1d8", colossal: "2d6" },
  claw: { diminutive: "1", tiny: "1d2", small: "1d3", medium: "1d4", large: "1d6", huge: "1d8", gargantuan: "2d6", colossal: "2d8" },
  hand: { tiny: "1", small: "1d2", medium: "1d3", large: "1d4", huge: "1d6", gargantuan: "1d8", colossal: "2d6" }
};
/** The dice an unarmed strike's damage climbs, a step at a time (modifiers aimed at "unarmed.step"). */
SAGA.unarmedSteps = ["1", "1d2", "1d3", "1d4", "1d6", "1d8", "1d10", "1d12"];
/** Ways of moving besides walking. */
SAGA.speedModes = ["fly", "swim", "climb", "burrow"];
// Fitting or replacing a droid's system: the checks it takes, by the kind of system; and the uses that roll them.
SAGA.droidFit = {
  locomotion: [{ skill: "mechanics", dc: 25 }], processor: [{ skill: "useComputer", dc: 20 }, { skill: "mechanics", dc: 20 }],
  appendage: [{ skill: "mechanics", dc: 20 }], accessory: [{ skill: "mechanics", dc: 15 }],
  // (A quirk taken out by work: the faulty part's own DC for a hardware one, SAGA.droidWork.quirk for a software one. See repairQuirk in droid.mjs.)
  quirk: [{ skill: "mechanics" }, { skill: "useComputer" }]
};
/**
 * Work on a droid's programming. reprogram: what a package costs for a skill the programmer is not trained in, or a feat or talent they lack, and the
 * penalty for a feat or talent. transfer: the DC by chassis, the droid's own Intelligence check and what failing it costs. quirk: by how much a repair
 * must beat its DC for a hardware quirk to stay gone, when it comes back otherwise (days), and the DC to take a software quirk out without a wipe.
 */
SAGA.droidWork = { reprogram: { skillPackage: 100, package: 1000, featPenalty: -5, featMinutes: 30 }, transfer: { same: 20, degree: 25, other: 35, intDc: 15, intLoss: "1d6" }, quirk: { forGood: 10, backIn: "1d12", softwareDc: 30 } };
/** Systems put on and taken off by a use of their own (its key), and not by the checks of their category: a droid system's `fitBy`. */
SAGA.droidFitBy = { restrainingBolt: "mechanics-attach-or-remove-restraining-bolt" };
SAGA.droidUses = { mechanics: "mechanics-modify-droid", useComputer: "usecomputer-install-droid-processor", softQuirk: "usecomputer-remove-software-quirk", maintenance: "endurance-droid-maintenance" };
/** The kinds of appendage, and the unarmed damage of each on a droid of each size ("-": it cannot strike). */
SAGA.appendages = ["probe", "instrument", "tool", "claw", "hand"];
/** A quick-release coupling: what swapping a part of its kind takes (no check). */
SAGA.droidSwap = { tool: { action: "standard", times: 2 }, appendage: { action: "fullRound", times: 2 } };
SAGA.appendageDamage = {
  fine: { probe: "-", instrument: "-", tool: "-", claw: "-", hand: "-" },
  diminutive: { probe: "-", instrument: "-", tool: "-", claw: "1", hand: "-" },
  tiny: { probe: "-", instrument: "-", tool: "1", claw: "1d2", hand: "1" },
  small: { probe: "-", instrument: "1", tool: "1d2", claw: "1d3", hand: "1d2" },
  medium: { probe: "1", instrument: "1d2", tool: "1d3", claw: "1d4", hand: "1d3" },
  large: { probe: "1d2", instrument: "1d3", tool: "1d4", claw: "1d6", hand: "1d4" },
  huge: { probe: "1d3", instrument: "1d4", tool: "1d6", claw: "1d8", hand: "1d6" },
  gargantuan: { probe: "1d4", instrument: "1d6", tool: "1d8", claw: "2d6", hand: "1d8" },
  colossal: { probe: "1d6", instrument: "1d8", tool: "2d6", claw: "2d8", hand: "2d6" }
};

/** Shots an autofire attack uses. */
SAGA.autofireShots = 10;

/**
 * A retractable stock. Folding or extending it takes "action". Folded, the weapon counts as the first
 * group for proficiency and range, can make attacks of opportunity and cannot be braced; extended, as
 * the second, and it is clumsy in one hand.
 */
SAGA.stock = { action: "move", folded: { group: "Pistols", range: "pistol" }, extended: { group: "Rifles", range: "rifle" } };

/** Skills of movement: an immobilized creature cannot make checks with them. */
SAGA.movementSkills = ["acrobatics", "climb", "jump", "swim"];

/** The attack penalty for autofire from a braced autofire-only weapon, in place of the usual one. */
SAGA.bracedPenalty = -2;

/** Optional rule, maiming: the attack penalty for trying to cripple and not kill. The damage is halved. */
SAGA.maimPenalty = -5;

/**
 * What it takes to change where a thing is. "quickDraw" is what drawing or holstering a weapon takes
 * for a character with the quickDraw rule.
 */
/**
 * A lightsaber's blade: what lighting it takes; its glow, faint: how many squares it reaches, how strong its colour is and how
 * much it brightens what it falls on; the colours there are, and the one it has when neither it nor its crystal says; and what
 * attuning to one of one's own making takes, beside a Force Point.
 */
SAGA.blade = { lightSkill: "useTheForce", repairUse: "mechanics-repair", action: "swift", glow: 2, strength: 0.3, brightens: 0.1, usual: "blue", attune: "fullRound",
  colors: { blue: "#2f7bff", green: "#35e04a", red: "#ff2a2a", purple: "#a04bff", yellow: "#ffe23d", orange: "#ff8c1a", cyan: "#3df0ff", silver: "#dfe8f5", white: "#ffffff", magenta: "#ff4bd0" } };

/**
 * Training an apprentice: the level it takes to have one; within how many squares the master's heroic level guards it; the level at which
 * it waits for its trials; its class, the feats it starts with, the one advised as a species' bonus feat, its weapon and its scores before the GM
 * changes them; the destiny whose bonus the master has when it gains a level; and what a knight's levels become unless the GM says otherwise.
 */
SAGA.apprentice = { from: 8, within: 12, knightAt: 7, class: "Nonheroic", advised: "Force Training", weapon: "Lightsaber",
  feats: ["Force Sensitivity", "Skill Training (Use the Force)", "Weapon Proficiency (Lightsabers)", "Weapon Proficiency (Simple Weapons)"],
  scores: { str: 8, dex: 14, con: 13, int: 10, wis: 15, cha: 12 }, boon: "Compendium.saga-edition.destinies.Item.sagaDea274a046d4", knight: { heroic: "Jedi", prestige: "Jedi Knight" } };

/**
 * Building a lightsaber with the Force: the heroic levels it takes; the hours before the check, and again after each failure;
 * how many accessories one is built with, and how many more each of these rules allows; what a mentor with the last of them takes off the DC.
 */
SAGA.saber = { level: 7, hours: 24, accessories: 1, moreWith: ["techSpecialist", "masterworkSaber"], mentorRule: "masterworkSaber", mentor: -5 };
/**
 * Holocrons (see holocron.mjs): how far from it a gatekeeper can stand; the skills a hologram loses, and what of a talent or feat
 * makes it one of the body; what each kind counts as; the milestones of making one; and the things of the compendium it uses.
 */
SAGA.holocron = {
  reach: 6,
  loses: ["acrobatics", "climb", "endurance", "jump", "mechanics", "pilot", "ride", "stealth", "survival", "swim", "treatInjury", "useComputer"],
  bodily: ["attack", "damage", "crit", "critRange", "critMargin", "weapon", "speed", "hp", "threshold", "dr", "grapple", "secondWind", "defense.reflex", "defense.fortitude"],
  bodilyRules: ["weaponProficiency", "armorProficiency", "weaponFinesse", "weaponSpecialization", "exoticMastery", "armoredDefense", "improvedArmoredDefense", "armorMastery", "evasion"],
  keepsUses: ["use-the-force-search-your-feelings", "use-the-force-sense-force", "use-the-force-telepathy"],
  kinds: { jedi: {}, sith: { dark: true, tradition: "The Sith" } },
  steps: ["casing", "shell", "sensing", "inner", "power", "craft", "place", "secret"],
  traits: ["sagaAbHologram01", "sagaAbInstrBond1"],
  stock: { jedi: "Compendium.saga-edition.equipment.Item.sagaEholocronJed", sith: "Compendium.saga-edition.equipment.Item.sagaEholocronSit" },
  keepers: { jedi: "Compendium.saga-edition.npcs.Actor.sagaNkeeperJedi1", sith: "Compendium.saga-edition.npcs.Actor.sagaNkeeperSith1" }
};

/** A tether (module/tether.mjs): firing its dart is firing the weapon, unless its effect names another action; riding the line is movement. */
SAGA.tether = { fire: "standard", ride: "move" };
SAGA.carryActions = { draw: "move", holster: "move", stow: "move", retrieve: "move", pickUp: "move", handle: "move", drop: "swift", quickDraw: "swift" };

/**
 * Rules of combat that are bonuses and penalties like any other: they are read by the same engine as a
 * talent's modifiers, so they stack, are named on the card, and can be offset the same way.
 *   Flanking                 +2 on melee attacks.
 *   A prone target           +5 on melee attacks against it, -5 on ranged attacks.
 *   A helpless target        +5 on melee attacks, as against a prone one (the two do not add up).
 *   Prone yourself           -5 on melee attacks.
 *   Shooting into a melee    -5 on a ranged attack at a target next to an ally. What removes it
 *                            (Precise Shot) is a bonus of the "into melee" type, which only ever offsets it.
 *   Disarming                -5 when the target holds its weapon in more than one hand. What lifts it is a +5 tied to the same two circumstances.
 */
SAGA.coreRules = [
  { name: "SAGA.Core.flanking", modifiers: [{ target: "attack.melee", value: 2, type: "flanking", when: ["flanking"] }] },
  { name: "SAGA.Core.proneTarget", modifiers: [{ target: "attack.melee", value: 5, type: "position", when: ["targetProne"] }, { target: "attack.ranged", value: -5, when: ["targetProne"] }] },
  { name: "SAGA.Core.helplessTarget", modifiers: [{ target: "attack.melee", value: 5, type: "position", when: ["targetHelpless"] }] },
  { name: "SAGA.Core.prone", modifiers: [{ target: "attack.melee", value: -5, state: ["prone"] }] },
  { name: "SAGA.Core.intoMelee", modifiers: [{ target: "attack.ranged", value: -5, type: "into melee", when: ["intoMelee"] }] },
  { name: "SAGA.Core.disarmTwoHanded", modifiers: [{ target: "attack.all", value: -5, when: ["disarm", "targetTwoHanded"] }] },
  // A lightsaber its wielder built and is attuned to: +1 on its attacks, unless its crystal gives something of its own instead.
  { name: "SAGA.Core.selfBuilt", modifiers: [{ target: "attack.all", value: 1, when: ["attuned", "lightsaber"] }] },
  // A biotech device that takes training (one carrying the tag "biotech training", the GM's mark): -5 on attacks with it, for whoever is not at home with biotech.
  // (`spares`: a rule of the character's that takes the whole line away. The same -5 on a skill check made with such a device: biotech.mjs.)
  { name: "SAGA.Core.biotech", spares: "biotechAdept", modifiers: [{ target: "attack.all", value: -5, weaponNames: ["biotech training"] }] }
];
/** A charge: the bonus on the attack, and what it costs the charger's Reflex Defense until their next turn. */
SAGA.charge = { attack: 2, reflex: -2 };
// ("+2 competence bonus on your attack roll": a bonus like any other, so it does not add to another competence bonus on the same roll.)
SAGA.coreRules.push({ name: "SAGA.Core.charge", modifiers: [{ target: "attack.melee", value: SAGA.charge.attack, type: "competence", when: ["charge"] }] });
/** Fighting defensively: the dodge bonus to Reflex Defense, what it is for someone trained in Acrobatics, and the penalty on attacks; and with no attacks made at all. */
SAGA.fightDefensively = { attacks: { reflex: 2, trained: 5, attack: -5 }, noAttacks: { reflex: 5, trained: 10, attack: 0 } };

/**
 * States of the character a modifier can be tied to. While all of its states hold, the modifier is in
 * force (added to the sheet if it is a plain bonus); otherwise it is as if the character did not have it.
 *   armorNone, armorLight, armorMedium, armorHeavy   the suit worn
 *   armorAny, armorLightOrNone                        some suit; light armor or none
 *   shieldUp                                          an energy shield switched on
 *   holdingLightsaber, holdingMelee, holdingRanged    a weapon of that kind in hand
 *   holdingOnlyRanged                                 every weapon in hand is a ranged one
 *   holdingTwoWeapons                                 two weapons in hand
 *   handFree                                          at least one hand holding nothing
 */
/**
 * Gravity, set on a scene. "penalties" are waived for a creature with the rule gravityAdapted; "others" are not. Speed and carrying
 * capacity are multiplied; in zero gravity a creature flies at its speed.
 */
SAGA.gravity = {
  low: { penalties: [{ target: "attack.all", value: -2 }], others: ["climb", "jump", "swim"].map(k => ({ target: `skill.${k}`, value: 2, type: "circumstance" })), speed: 1.25, carry: 2, lift: 2, die: "d4", easedBy: "steadyInGravity", eased: [] },
  high: { penalties: [{ target: "attack.all", value: -2 }], others: ["climb", "jump", "swim"].map(k => ({ target: `skill.${k}`, value: -2 })), speed: 0.75, carry: 0.5, lift: -2, die: "d8", easedBy: "steadyInGravity", eased: [] },
  zero: { penalties: [{ target: "attack.all", value: -5 }, { target: "skill.all", value: -5 }], others: [], note: "SAGA.Gravity.exposure", speed: 1, carry: 10, lift: 10, fly: true,
    easedBy: "steadyInZeroGravity", eased: [{ target: "attack.all", value: -2 }, { target: "skill.all", value: -2 }] }
};
/** The penalties a gravity gives a creature with these rules: none to one used to it, the eased ones to one that has made its check (`easedBy`). */
/** What a check made in answer to a hazard may take away of it (see answeredBy in hazards.mjs). */
SAGA.hazardCuts = ["", "half", "all", "lesser", "collision", "fall", "fallOnce", "defense", "rest", "prone", "move"];

SAGA.gravityPenalties = (key, rules) => { const g = SAGA.gravity[key]; return (!g || rules.has("gravityAdapted") || rules.has(`${key}GravityNative`)) ? [] : rules.has(g.easedBy) ? g.eased : g.penalties; };

SAGA.wielderStates = ["fightingDefensively", "armorNone", "armorLight", "armorMedium", "armorHeavy", "armorAny", "armorLightOrNone", "shieldUp",
  "holdingLightsaber", "holdingTwoLightsabers", "holdingLightLightsaber", "holdingLongAndShort", "holdingOneSaber", "holdingBuiltLightsaber", "holdingMelee", "holdingRanged", "holdingOnlyRanged", "holdingTwoWeapons", "handFree",
  // From the character's statuses and condition: raging, grabbed or grappled, prone, has concealment, down the condition track.
  "raging", "grappling", "prone", "concealed", "conditionDown", "flatFooted", "notFlatFooted",
  // Next to a wall or a barrier on the map.
  "besideWall",
  // Carrying a heavy load (or more), or not.
  "heavyLoad", "notHeavyLoad",
  // Nothing in either hand and no shield.
  "emptyHands",
  // At half its hit points or fewer; below half: for what may only be used then.
  "halfHp", "belowHalf",
  "unconscious"];

/**
 * Two bonus types that are not bonuses at all but work against a penalty, and can never do more than cancel it:
 *   "dual weapon"   offsets the penalty for attacking with two weapons (the best one counts)
 *   "multiattack"   a penalty for making extra attacks in a full attack when negative, and what reduces
 *                   such penalties (the two-weapon one included) when positive (these add up)
 */
SAGA.offsetTypes = ["dual weapon", "multiattack", "into melee"];

/** The attack penalty for attacking with two weapons, or with both ends of a double weapon. */
SAGA.twoWeaponPenalty = -10;

/** The areas a weapon can attack, besides a single target. Autofire is a setting of its own. */
SAGA.areaKinds = ["", "burst", "splash", "cone"];

/**
 * How far each kind of ranged weapon reaches, in squares: the far end of point-blank, short, medium and
 * long range. A weapon may also carry numbers of its own.
 */
SAGA.weaponRanges = {
  pistol: [20, 40, 60, 80],
  rifle: [30, 60, 150, 300],
  heavy: [50, 100, 250, 500],
  simple: [20, 40, 60, 80],
  thrown: [6, 8, 10, 12]
};
/** The range bands, nearest first, and the attack penalty of each. */
SAGA.rangeBands = ["pointBlank", "short", "medium", "long"];
SAGA.rangePenalties = { pointBlank: 0, short: -2, medium: -5, long: -10 };
/** How a weapon's accuracy changes that: an accurate one takes no penalty at short range, an inaccurate one cannot reach long range. */
SAGA.accuracies = ["", "accurate", "inaccurate"];
/** Whether a weapon can be set to stun. */
SAGA.stunSettings = ["", "setting", "only"];
/** The furthest a stun setting reaches unless the weapon says otherwise, in squares. */
SAGA.stunRange = 6;
/** What a wall can be for cover, besides an ordinary wall. */
SAGA.wallCover = ["", "low", "improved"];
/**
 * What a breakable wall, door or window is made of, by the rules for attacking objects. A barrier has its own figures, for its usual
 * thickness; a substance has damage reduction and so many hit points for each centimetre of thickness (and no damage threshold).
 * Hit points are for each square-long stretch of a wall (a very large object has hit points for each section).
 */
SAGA.wallKinds = {
  metalBars: { dr: 10, hp: 30, threshold: 25, breakDc: 30 }, permacrete: { dr: 10, hp: 150, threshold: 30, breakDc: 35 }, hull: { dr: 10, hp: 150, threshold: 35, breakDc: 40 },
  woodenDoor: { dr: 5, hp: 25, threshold: 10, breakDc: 15 }, metalDoor: { dr: 10, hp: 50, threshold: 30, breakDc: 35 }, lightBlastDoor: { dr: 10, hp: 250, threshold: 35, breakDc: 60 }, blastDoor: { dr: 10, hp: 750, threshold: 40, breakDc: 45 }
};
SAGA.wallSubstances = {
  glass: { dr: 0, perCm: 1 }, ice: { dr: 0, perCm: 1 }, ceramic: { dr: 0, perCm: 1 }, softPlastic: { dr: 0, perCm: 1 }, hardPlastic: { dr: 2, perCm: 2 }, wood: { dr: 5, perCm: 5 },
  lightMetal: { dr: 5, perCm: 5 }, stone: { dr: 10, perCm: 5 }, metal: { dr: 10, perCm: 10 }, heavyMetal: { dr: 10, perCm: 15 }, exoticMetal: { dr: 20, perCm: 20 }
};
/** An object moved so many steps down its condition track is disabled. */
SAGA.objectDisabledSteps = 5;
/** Which result stands after a reroll or a roll of two dice. */
/** Weapon groups by what the weapons in them are, in lower case: read from the weapons there are once the world is up (module/registry.mjs). */
SAGA.groupsOf = { exotic: new Set(), exoticMelee: new Set(), lightsaber: new Set() };
SAGA.keepChoices = ["second", "better", "either", "add"];
/** How often a modifier's option may be used. "item" shares the uses counted on the item itself. */
SAGA.usePeriods = ["", "item", "encounter", "day", "round", "turn"];
/** Named bonus types. Two bonuses of the same type do not add up. */
SAGA.bonusTypes = ["competence", "insight", "morale", "force", "equipment", "deflection", "dodge", "circumstance", "rage",
  "species", "luck", "enhancement", "cover"];
/** Targets whose words go by another key: Foundry reads a dotted key as a group, and a group cannot also be words. */
SAGA.targetWords = { "speed.cap": "speedCap", grapple: "grappleAll", "dr.more": "drMore", "threshold.half": "thresholdHalf", "threshold.killTimes": "thresholdKillTimes",
  // (A label key may not begin with another label's whole key and a dot: Foundry cannot load the language file then. Round 9, T, for U's four targets.)
  "forcePowers.telekinetic": "forcePowersTelekinetic", "forcePowers.mindAffecting": "forcePowersMindAffecting", "forcePowers.darkSide": "forcePowersDarkSide", "forcePowers.lightSide": "forcePowersLightSide" };
/** Numbers and rolls a modifier can apply to, besides one per skill, defense and ability. */
SAGA.modifierTargets = ["defense.all", "defense.@chosen", "attack.all", "attack.melee", "attack.ranged", "damage.all", "damage.melee",
  "damage.ranged", "skill.all", "skill.@chosen", "skill.@picked", "speed", "reach", "armor.maxDex", "run.times",
  // What a penalty for lacking proficiency is lessened by (weapons), and how many steps lighter armor's check penalty is taken as.
  "nonProficient.less", "armorCheck.step", "armorCheck.half",
  // How many more creatures may carry a mark of the item named in onlyFor; how many rounds an effect named in onlyFor goes on once ended by hand.
  "mark.more", "effect.lingers",
  // Damage: the target's threshold counts as half; this hit may be added to an ally's earlier one on the same creature.
  "threshold.half", "damage.joins",
  // In an area: a miss deals nothing (against the damage types in against).
  "area.missNone",
  // In an area: one share less, as Evasion gives (half on a hit, nothing on a miss), under the circumstances in when.
  "area.evasion",
  // A bonus of a type ("type": morale, insight) received is so much higher; one this creature gives (its effects) is so much higher.
  "bonus.more", "bonus.gives",
  // Only whether a hit kills: the threshold counts so many times over.
  "threshold.killTimes", "threshold", "hp", "dr", "hands", "secondWind", "languages", "grapple", "forcePoints", "forcePointsDaily", "forcePowers", "forcePowers.telekinetic", "forcePowers.mindAffecting", "forcePowers.darkSide", "forcePowers.lightSide", "suite.dark", "suite.notLight", "critRange", "critMargin", "damageTaken", "concealment", "speedStarship", "shieldRating", "vehicleReflex", "fireControl",
  // On one attacked, for whoever attacks it: see fleet.mjs.
  "against.attack", "against.damage", "against.critRange",
  // The DC to haggle in a shop.
  "haggle.dc",
  // How much of a target's damage reduction and damage threshold an attack's damage ignores.
  "ignore.dr", "ignore.threshold", "ignore.shield",
  // ... all of its damage reduction, where the damage is more than that; the hit on one creature in an area, so much harder; so much more for
  // every 5 points the attack beat the defense by; dice that show a 1 rolled again (once, or 2: until they show another number).
  "ignore.drBeaten", "area.one", "damage.perFive", "damage.ones",
  // What an attack leaves out of its target's defense: steps of cover, the cover creatures give, the armor worn, dodge and
  // deflection bonuses; and what is added for one denied its Dexterity bonus.
  "ignore.cover", "ignore.softCover", "ignore.armor", "ignore.dodge", "ignore.deflection", "ignore.dex", "defense.denied",
  // On one attacked, for each attack roll made on it by an enemy near enough; the most an autofire attack's own penalty can be.
  "foe.attack", "autofire.most",
  // What a weapon is in these hands: see traits.mjs.
  "weapon.accurate", "weapon.steady", "weapon.closer", "weapon.pointBlank", "weapon.bands", "weapon.asPistol", "weapon.autofire", "weapon.brace", "weapon.opportunity", "weapon.dieStep", "weapon.light", "weapon.canAutofire", "weapon.double", "weapon.clubEnd", "weapon.throwRange", "weapon.smaller", "weapon.aimCloser",
  // A critical hit: so many more times the damage, and a wider threat range (added to whatever it is).
  "crit.times", "crit.wider", "crit.dieStep",
  // Its speed is no more than so many squares. The defense of the friend its owner sends an attack to is so much higher for that attack.
  "speed.cap", "redirect.defense",
  // The damage is stun damage; what a Force Point added to the attack goes on the damage too (so many times over).
  "damage.stun", "force.toDamage",
  // Damage taken: halved (by type or by what it is), and the threshold when it is taken in another's place.
  "taken.half", "taken.dice", "taken.perDie", "taken.critDice", "damage.dieStep", "taken.forAlly",
  // Force powers: added to their damage, to the hit points they give back; how many may be left out of their area.
  "power.damage", "power.heal", "power.spares",
  // The radius of the areas one's weapons and charges make.
  "area.radius", "area.sparesAllies",
  // Explosives and mines one sets: a wider burst, more dice of damage, and a burst turned into a line or a cone.
  // One never sets them off by mistake; walls' and doors' damage threshold does not stop them; a mine is placed as a standard action.
  "charge.radius", "charge.dice", "charge.shape", "charge.ground", "charge.safe", "charge.breach", "charge.quickMine",
  // An effect that strikes: so much further, and half on a miss. A thrown weapon back in hand on a miss. Withdrawing at full speed; recovering for less.
  "strike.further", "strike.half", "strike.dieStep", "throw.returns", "withdraw.full", "withdraw.more", "recover.less", "recover.swift", "worked.halfTime", "recover.most", "power.regain", "darkSide.counts",
  // A gun one sets up (module/turret.mjs): what it is, how far off it can be told to fire, and the ways it can.
  "placed.hp", "placed.reflex", "placed.threshold", "placed.initiative", "placed.perception", "placed.dr", "placed.reach", "placed.dieStep", "placed.twice", "placed.ion", "placed.stun", "placed.bursts",
  // Offered on an attack: the area it is made over (the modifier's own "shape").
  "attack.shape",
  // A Force Point of one's own for an ally's roll, within so many squares (the value).
  "force.lend",
  // Skill uses: hit points added, the minutes it takes; what Aid Another gives from one, and to one; and that it cannot fail.
  "use.heal", "use.healMargin", "aid.given", "aid.sure", "aid.toMe",
  // Helping this creature from beside it is a swift action. On a friend its owner looks after, help with an attack adds damage; hindering an
  // enemy's attacks is so heavy a penalty, on all of them till the end of its owner's next turn.
  "aid.swift", "aid.damage", "aid.hinder",
  // Grabbing: how much of its penalty is taken off; creatures held at once beyond the first.
  "grab.ease", "grab.more", "grab.strong", "grab.opposed", "pin.lasts", "grapple.latched", "grapple.versusTrip", "grapple.versusPull",
  // A check made on one: so much better or worse for whoever makes it, or rolled twice and the worse kept. The DC of an answer to one's attack.
  "checked", "checkedWorst", "answer.dc",
  // So many sizes larger (or smaller) when what it can carry is worked out.
  "carry.size", "carry.times",
  // Its armor adds nothing to its Fortitude Defense. Lowering the Dark Side Score costs so many more Force Points. Fitting a system to a
  // vehicle takes so many percent less time. Speeders and bikes count as mounts.
  "equipment.noFortitude", "darkSide.price", "install.time", "ride.vehicles",
  // Speeds of other kinds, and what adds to one a creature has.
  "moves.fly", "moves.swim", "moves.climb", "moves.burrow", "moves.flyMore", "moves.swimMore", "moves.climbMore", "moves.burrowMore",
  // Cover one has counts for so much more; concealment and cover cost a Perception check nothing within so many squares.
  "cover.more", "cover.max", "notice.within",
  // The reach one threatens with a ranged weapon; aiming provokes nothing; a weapon not in hand drawn as part of the attack.
  "threat.ranged", "aim.safe", "attack.draws",
  // A failed attempt to disarm gives its target no free attack.
  "disarm.safe", "disarm.keeps",
  // A damage roll at its most; a die more after stun damage is halved; bonuses of a type left out of the defense a check is set against.
  "damage.max", "damage.afterStun", "ignore.insight", "ignore.morale",
  // A grapple won: the other's Strength modifier as damage; steps for a pin that crushes.
  "grapple.theirStr", "grapple.crushSteps",
  // Bonus hit points one is given come to so much more. Being moved by the Force: only half as far.
  "temp.more", "push.half", "steady", "grab.size", "effect.within", "poison.attack", "poison.dc",
  // What the black market multiplies a price by, less so much. Force regimens one may know.
  "market.less", "shop.less", "market.feeFree", "credits.perLevel", "halfSpeed", "rough.first", "forceRegimens",
  // Dice of a blast of one's own; a hazard one sets on somebody: its attack; steps down an effect of one's own costs, fewer.
  "blast.dice", "hazard.attack", "effect.steps",
  // A skill use made on everyone in a cone of so many squares; squares added to an area; dice for each ally whose help lets them count by margin.
  "use.cone", "area.squares", "aid.barrage",
  // A Force Point of its own each day, for certain rolls alone.
  "force.reserve",
  // A Force Point spent on a roll of these kinds (onlyFor) is not counted toward the one a round.
  "force.uncounted",
  // Calling on the dark side for one more die with a Force Point (the optional rule): that Force Point's own die counts as the most it can show.
  "force.darkMost",
  // The whole of an attack's damage, so many times over (2, or 0.5).
  "damage.times",
  // Steps an unarmed strike's die is larger.
  "unarmed.step", "power.regainOn",
  // Added to damage reduction from anywhere, where the best alone would count.
  "dr.more",
  // One use of a skill: its DC; by how much more it may fail before something goes wrong; what it needs is not needed; repeating it.
  "use.dc", "use.failBy", "use.noNeeds", "use.repeat",
  // A jump counts as made with a running start (the value: up to so many squares; 1: any distance); squares added to what a jump clears.
  "use.runUp", "use.squares",
  // Squares of distance that take nothing off a use; a bonus on it for each Force Point its quarry has; the rounds a breath is held without a check, so many times more.
  "use.squaresFree", "use.perForcePoint", "breath.times",
  // A DC that something of a creature, a thing or a craft sets for a check made on it (onlyFor: the uses or the skill). What heals the living heals droids too (onlyFor: the powers).
  "checkDc", "effect.alsoDroids",
  // ... the minutes it takes, or half its time; it cannot fail; its penalties left out; more tries on one creature; steps on the track it gives,
  // and those it takes when it ends; bonus hit points of its total; rounds since the creature died.
  // ... half its DC; no taking 20; its penalties halved for a swift action; results about cover, so much easier.
  "use.dcHalf", "use.dcHalfFor", "use.several", "use.noTake20", "use.halfAdjust", "use.coverTier",
  "use.minutes", "use.halfTime", "use.halfCost", "use.sure", "use.noAdjust", "use.noSelf", "use.again", "use.steps", "use.stepsAfter", "use.stepsPersistent", "use.temp", "use.deadWithin",
  // What something costs of the turn (the modifier's action, so many times).
  "action.secondWind", "action.withdraw", "action.coupDeGrace", "action.aim", "action.brace", "action.reload", "action.effect", "action.grapple", "action.switch", "action.draw",
  // The reach of a sense, in squares: the widest counts.
  "sense.scent", "sense.heatSense", "sense.tremorsense", "sense.limitedVision"];

/** The attack penalty for firing on autofire. */
SAGA.autofirePenalty = -5;

/** The attack penalty for using a weapon without proficiency in its group. */
SAGA.nonProficientPenalty = -5;

/** The attack penalty for holding a weapon made for two hands in one, for those strong enough to. */
SAGA.looseGrip = -2;

/** What a ranged weapon is when swung with Gun Club: a club. */
SAGA.club = { damage: "1d6", group: "Simple Weapons" };
/** Weapon groups that proficiency in another includes (lowercase). */
// What a character sheet's biography asks, in order: short answers anyone looking at the character may know.
SAGA.bioDetails = ["age", "gender", "height", "weight", "eyes", "hair", "skin", "homeworld"];

SAGA.proficiencyIncludes = { "simple weapons": ["unarmed", "grenades", "simple weapons (melee)", "simple weapons (ranged)"], "heavy weapons": ["vehicle weapons"] };

/** Who a talent's tree is open to, besides the classes that list it. */
SAGA.treeAccess = ["", "forceSensitive", "droid1", "droid2", "droid3", "droid4", "droid5"];

/** Feat rules by name, for feats a character holds without an item: filled in by module/registry.mjs. */
SAGA.featRules = new Map();
/** What else they bring: modifiers, skill uses, trained skills. */
SAGA.featBrings = new Map();

/** Parts a creature that is no droid may be allowed (a species' takesParts). */
SAGA.droidParts = ["appendage", "armor", "communications", "compartment", "sensors", "translator"];
SAGA.droidSystemCategories = ["locomotion", "processor", "appendage", "accessory", "quirk"];
/** A droid runs this many hours before it must recharge. */
SAGA.droidMaintenance = { hours: 100, recharge: 1, dc: 10 };
/** The parts of a body a cybernetic part goes in, as the rules name them (prostheses for arms, hands, legs, feet and organs; the advanced ones' eye, skeleton, senses, voice and hearing). */
SAGA.bodyParts = ["brain", "eye", "senses", "voice", "arm", "hand", "leg", "foot", "skeleton", "organ"];
/** Those of them a body has two of, a left and a right: a part there is on one side. */
SAGA.bodyPairs = ["eye", "arm", "hand", "leg", "foot"];
/** The hour "the next morning" is, for the GM's time window. */
SAGA.morningHour = 6;
/** The most a character's time bank holds (seconds): a skill use that takes longer goes to the GM as a note. */
SAGA.timeBank = 600;
/** A power pack bomb: the Mechanics DC to make one (with a timing device), and its explosion's attack bonus and burst. */
SAGA.packBomb = { dc: 15, timerDc: 25, attack: 10, radius: 2 };
/** Optional rule, droid quirks: a droid brought to 0 hit points is attacked with this bonus against its Fortitude Defense. */
SAGA.droidQuirkAttack = 10;

SAGA.itemTypes = ["class", "species", "feat", "talent", "forcePower", "maneuver", "weapon", "armor", "equipment",
  "droidSystem", "forceTechnique", "forceSecret", "forceRegimen", "forceTradition", "upgrade"];

/* -------------------------------------------- */
/*  Vehicles                                    */
/* -------------------------------------------- */

/**
 * Vehicle sizes: the modifier to Reflex Defense, Initiative and Pilot checks; what is added to damage
 * threshold and to grapple; the dice of a collision; the modifier to a feint; the side of its space in squares.
 */
SAGA.vehicleSizes = {
  // (No table lists a Medium vehicle: its modifiers are a Medium creature's, and a collision deals its Strength modifier alone.)
  medium: { reflex: 0, threshold: 0, grapple: 0, collision: "0", feint: 0, hazard: 0, space: 1 },
  large: { reflex: -1, threshold: 5, grapple: 5, collision: "2d6", feint: -5, hazard: 1, space: 2 },
  huge: { reflex: -2, threshold: 10, grapple: 10, collision: "4d6", feint: -10, hazard: 2, space: 3 },
  gargantuan: { reflex: -5, threshold: 20, grapple: 15, collision: "6d6", feint: -15, hazard: 5, space: 4 },
  colossal: { reflex: -10, threshold: 50, grapple: 20, collision: "8d6", feint: -20, hazard: 10, space: 6 },
  colossalFrigate: { reflex: -10, threshold: 100, grapple: 25, collision: "10d6", feint: -20, hazard: 10, space: 6, capital: true },
  colossalCruiser: { reflex: -10, threshold: 200, grapple: 30, collision: "15d6", feint: -20, hazard: 10, space: 6, capital: true },
  colossalStation: { reflex: -10, threshold: 500, grapple: 35, collision: "20d6", feint: -20, hazard: 10, space: 6, capital: true }
};
/** Kinds of vehicle. starship: it has a starship scale. dogfight: it can dogfight and strafe. pilotless: gunners run it. */
SAGA.vehicleKinds = {
  speeder: {}, speederBike: {}, tracked: {}, walker: {}, wheeled: {}, emplacement: { pilotless: true }, airspeeder: { starship: true, dogfight: true, flies: true },
  starfighter: { starship: true, dogfight: true, flies: true }, spaceTransport: { starship: true, flies: true }, capitalShip: { starship: true }, spaceStation: { starship: true },
  // (Hundreds of one kind of creature. Made from a creature, never chosen for a craft.)
  battalion: { starship: true, pilotless: true }
};
/** Every kind a craft is: its main kind, and those it counts as besides (an airspeeder that is also a speeder). */
SAGA.craftKinds = actor => [actor?.system?.kind, ...(actor?.system?.kinds ?? [])].filter(Boolean);
/** Whether any kind the craft is has this quality (dogfight, flies, starship). */
SAGA.craftIs = (actor, quality) => SAGA.craftKinds(actor).some(k => !!SAGA.vehicleKinds[k]?.[quality])
  // (What is fitted may make it count as another kind: `countsAs` on a system that is not out of order.)
  || (actor?.itemTypes?.vehicleSystem ?? []).some(i => i.system.countsAs && !i.flags?.["saga-edition"]?.out && !!SAGA.vehicleKinds[i.system.countsAs]?.[quality]);
/** Ways a craft can move besides its main speed. */
SAGA.vehicleSpeedModes = ["walk", "fly", "swim", "climb", "burrow"];
/** Vehicle weapon ranges: the far end of point-blank, short, medium and long range, in squares at each scale. */
SAGA.vehicleRanges = {
  blasterCannon: { character: [120, 240, 600, 1200], starship: [1, 2, 4, 8] },
  ionCannon: { character: [300, 600, 1500, 3000], starship: [2, 4, 10, 20] },
  laserCannon: { character: [150, 300, 750, 1500], starship: [1, 2, 5, 10] },
  missile: { character: [450, 900, 2250, 4500], starship: [3, 6, 15, 30] },
  pointDefense: { character: [150, 300, 750, 1500], starship: [1, 2, 5, 10] },
  tractorBeam: { character: [150, 300, 750, 1500], starship: [1, 2, 5, 10] },
  turbolaser: { character: [600, 1200, 3000, 6000], starship: [4, 8, 20, 40] },
  // What the troops of a battalion carry. 0 is the square they stand in.
  troopHeavy: { character: [0, 1, 3, 4], starship: [0, 1, 3, 4] }, troopRifle: { character: [0, 1, 2, 3], starship: [0, 1, 2, 3] }, troopPistol: { character: [0, 0, 0, 1], starship: [0, 0, 0, 1] },
  troopThrown: { character: [0], starship: [0] }, troopMelee: { character: [0], starship: [0] }
};
/**
 * Battalions (module/battalion.mjs). hpTimes: hit points by strength. cl: what one adds to the challenge level of what it is made of; weakCl: a
 * disadvantaged one besides. speeds: starship-scale speed for a character-scale one. perSquare: how many share a square on the ground, and in the air.
 * range: what a weapon's range is worth to troops. muchBetter: apart by so many challenge levels, two that join may make a stronger one.
 */
SAGA.unit = {
  hpTimes: { standard: 4, advantaged: 5, disadvantaged: 3 }, cl: 6, weakCl: -2, dr: 15, threshold: 50, grapple: 20, times: 2, speeds: [{ upTo: 11, speed: 1 }, { upTo: 15, speed: 2 }, { upTo: Infinity, speed: 3 }],
  march: 4, mobile: 5, charge: 2, chargeReflex: -2, defend: 5, aid: 2, heals: 5, formation: 2, trained: 5, suited: 2, perSquare: 2, muchBetter: 4, contingentCl: 2, mount: { dc: 20, twoHanded: 25 },
  range: { heavy: "troopHeavy", rifle: "troopRifle", pistol: "troopPistol", simple: "troopPistol", thrown: "troopThrown" }
};
/** The sizes of vehicle that fight four to a unit. A Colossal one fights by itself; anything bigger is part of the battlefield. */
SAGA.massedSizes = ["large", "huge", "gargantuan"];
SAGA.unitQualities = ["allTerrain", "antiairUnit", "antiarmorUnit", "dedicatedOfficer", "mobileUnit", "reinforcements", "superiorFormation", "superiorTraining", "superiorWeapons", "vehicleContingent"];
SAGA.unitRoles = ["commander", "firstOfficer", "attackLeader", "commsOfficer", "medic"];
/** What each of them can order, in the shape of SAGA.crewActions. */
SAGA.unitActions = (() => {
  const orders = [
    { id: "move", kind: "move", icon: "fa-arrows-up-down-left-right" }, { id: "hardMarch", kind: "fullRound", icon: "fa-forward-fast" }, { id: "charge", kind: "standard", icon: "fa-person-running" },
    { id: "aidTactics", kind: "standard", icon: "fa-handshake-angle" }, { id: "tactics", kind: "swift", times: 3, icon: "fa-chess-knight" }, { id: "reform", kind: "reaction", icon: "fa-people-group" }, { id: "disband", kind: "swift", icon: "fa-people-arrows" }
  ];
  return {
    commander: [{ id: "initiative", kind: "free", icon: "fa-dice-d20" }, ...orders], firstOfficer: orders,
    attackLeader: [{ id: "defend", kind: "standard", icon: "fa-shield-halved" }, { id: "aidFire", kind: "standard", icon: "fa-handshake-angle" }, { id: "suppress", kind: "standard", icon: "fa-burst" }],
    commsOfficer: [], medic: [{ id: "medical", kind: "swift", times: 3, icon: "fa-kit-medical" }]
  };
})();
SAGA.vehicleRangePenalties = [0, -2, -5, -10];
/** A generic crew: what it attacks with in place of a base attack bonus, and what it adds to checks made to run the vehicle. */
SAGA.crewQuality = {
  untrained: { attack: -5, check: 0 }, normal: { attack: 0, check: 5 }, skilled: { attack: 2, check: 6, vehicularCombat: true }, expert: { attack: 5, check: 8, vehicularCombat: true }, ace: { attack: 10, check: 12, vehicularCombat: true }
};
/** Optional rule: the starship maneuvers a generic crew has, by its quality (as many again for its gunners). The owner's own rule: the feat every hero has for nothing. */
SAGA.crewManeuvers = { skilled: 1, expert: 2, ace: 4 };
SAGA.freeTacticsFeat = "Starship Tactics";
SAGA.crewRoles = ["pilot", "copilot", "gunner", "commander", "systemOperator", "engineer", "passenger"];
/** The encounter builder: what each reach of a hazard takes off its challenge level and how often it strikes; what cover adds; fights fought over. */
SAGA.encounter = { heroes: 4, runs: 1000, cover: { cl: 1, reflex: 5 }, reach: { all: { cl: 0, acts: 1 }, part: { cl: -1, acts: 0.35 }, trigger: { cl: -2, acts: 0.15 } } };
/** Roles a vehicle has one of. */
SAGA.crewSingleRoles = ["pilot", "copilot", "commander", "systemOperator", "engineer"];
/** The cover a vehicle gives those aboard: the bonus to Reflex Defense. Null: they cannot be attacked. */
SAGA.crewCover = { none: 0, cover: 5, improved: 10, total: null };
// (A "tactic" is nothing fitted: it is what the craft can do to everyone near it. See fleet.mjs.)
/** What kind of vehicle weapon one is, for the upgrades that go on some kinds only; and what such an upgrade is (one of each to a weapon). */
SAGA.vehicleWeaponKinds = ["blasterCannon", "laserCannon", "lightIonCannon", "ionCannon", "lightTurbolaser", "turbolaser", "missile"];
SAGA.refits = ["barrels", "link", "linkSwitch", "boost", "rapid", "pointDefense"];
SAGA.vehicleSystemCategories = ["weapon", "shield", "armor", "engine", "hyperdrive", "sensor", "other", "tactic"];
/** What a system's base cost is multiplied by on a vehicle of each size. Sizes not listed: 1. */
SAGA.vehicleCostModifier = { gargantuan: 2, colossal: 5, colossalFrigate: 50, colossalCruiser: 500, colossalStation: 5000 };
/** Hangar space: the units a craft of each size takes (anything smaller: one), and a bay's room, the carrier's cost modifier over this. */
SAGA.hangar = { units: { huge: 1, gargantuan: 5, colossal: 20 }, per: 50 };
/** Fitting a system without the emplacement points for it: for each point short, more days, a harder Mechanics check, and a dearer system. */
SAGA.emplacementShort = { days: 2, dc: 5, cost: 20 };
/**
 * Equipment upgrades. diceSteps: the sizes of die a weapon stripped of damage steps down through.
 * rangeSteps: what each kind of range becomes when a step is stripped (none: it becomes a melee weapon).
 * install: the Mechanics DC and time to fit an upgrade, by the slots it takes (2: two or more), bought or
 * scratch-built. removeDc: what removing one adds to that DC. strip: what stripping an item takes.
 */
SAGA.upgrades = {
  diceSteps: [12, 10, 8, 6, 4, 3, 2],
  rangeSteps: { heavy: "rifle", rifle: "pistol", pistol: "thrown", simple: "thrown" },
  install: [
    { bought: { dc: 10, time: "10 minutes" }, scratch: { dc: 15, time: "1 hour" } },
    { bought: { dc: 20, time: "1 hour" }, scratch: { dc: 25, time: "1 day (8 hours)" } },
    { bought: { dc: 30, time: "1 day (8 hours)" }, scratch: { dc: 35, time: "1 week (5 days)" } }
  ],
  removeDc: -5, scratchCost: 2,
  // Stripping costs this many per cent of the item's cost; made a size larger, the item costs this many times as much.
  strip: { dc: 20, hours: 8, cost: 50 }, enlargeCost: 2,
  kinds: ["universal", "weapon", "armor"],
  weaponStrips: ["damage", "range", "design", "stun", "autofire"], armorStrips: ["material", "joints"],
  /**
   * What a fitted upgrade can change on its item: a list of lines on the upgrade, each naming a field of the item,
   * how it is changed and by what. The item as stored is never touched: the change is worked out while the upgrade
   * is fitted and switched on, and is gone when it comes off.
   *   fields   the fields of each kind of item that can be changed
   *   hows     add: a number more (dice: that many more dice); times: multiplied; percent: so many per cent of the
   *            item's own figure more; set: becomes this (yes / no for a tick box); stepUp, stepDown: a step along
   *            the field's own ladder (dice sizes, weapon sizes, range kinds, accuracy, armor weight);
   *            perDie: so much damage for each die; diceTimes: the number of dice multiplied
   *   resets   settings of the item put back when an upgrade that gave them comes off
   */
  alter: {
    fields: {
      weapon: ["damage", "damage2", "damageType", "damageTypeAlt", "damageTypeMode", "stunDamage", "ammoCapacity", "ranges", "range", "accuracy", "stun", "autofire", "single", "ion", "stock", "critRange", "exotic", "rangeBandsLost", "shortNoPenalty", "reach", "areaRadius", "size", "weight", "upgradeSlots", "objectDr", "objectHp", "objectThreshold", "objectStrength", "objectBreak", "skillBonus", "availability"],
      armor: ["reflex", "fortitude", "maxDex", "armorType", "weight", "upgradeSlots", "objectDr", "objectHp", "objectThreshold", "objectStrength", "objectBreak", "skillBonus", "availability"],
      equipment: ["weight", "upgradeSlots", "objectDr", "objectHp", "objectThreshold", "objectStrength", "objectBreak", "skillBonus", "intelligence", "availability"]
    },
    // The words on the bonus a "skillBonus" line gives an item that had none: when it counts.
    withIt: "Checks made with this device",
    hows: ["add", "times", "percent", "set", "stepUp", "stepDown", "perDie", "diceTimes"],
    dice: ["damage", "damage2", "stunDamage"], yesNo: ["autofire", "single", "ion", "shortNoPenalty", "exotic"], whenEmpty: ["stun", "stock"],
    ladders: { range: ["thrown", "pistol", "rifle", "heavy"], accuracy: ["inaccurate", "", "accurate"] },
    resets: { stock: { stock: "" }, autofire: { autofireOn: false }, stun: { stunOn: false } },
    // A line may belong to a form the upgrade gives the weapon ("Mounted"): the weapon can then be switched
    // between that form and this one, and the line counts only in its form.
    plainForm: "Normal"
  }
};
/**
 * Downtime: the working hours of a day, what aiding another's check takes and gives, and the days a hyperspace
 * jump lasts (times the ship's hyperdrive multiplier).
 */
SAGA.downtime = { hours: 8, aid: { dc: 10, bonus: 2 }, jump: "1d6", regimenHours: { "1 hour": 1, "2 hours": 2, "3 hours": 3 } };
/** The times the rules give for work, as working hours. */
/** Bringing a character's copies up to date (module/copies.mjs): the fields that are a copy's own state and are never taken from its entry. */
SAGA.copies = { keep: ["quantity", "carry", "container", "hands", "equipped", "active", "chargesLeft", "ammoLeft", "runLeft", "storesLeft", "shieldCurrent", "fittedTo", "off", "used", "usedCount", "lit", "form",
  "broken", "stripped", "enlarged", "pendingStrip", "nickname", "description", "levels", "chosenSkill", "chosenDefense", "weaponGroup", "madeBy", "madeByName", "mountOn", "autofireOn", "stunOn", "stock", "credits", "history"] };
/** What an upgrade may ask an item to have about it (its onlyHas; upgrades.mjs hostHas). */
/** Doses and what holds them (doses.mjs): what putting one in takes in a fight. */
SAGA.doses = { loadAction: "standard" };
SAGA.upgrades.has = ["fortitude", "stun", "stunOrIon", "power", "oneHand", "intelligence", "strength", "earlierAge", "solidMeleeOrStun"];
SAGA.upgrades.timeHours = { "1 minute": 1 / 60, "10 minutes": 0.25, "1 hour": 1, "1 day (8 hours)": 8, "1 week (5 days)": 40 };
/**
 * What a thing is as an object, to be attacked or broken: damage reduction, hit points, damage threshold,
 * Strength and the DC to break it. Manufactured objects go by size; weapons have figures of their own.
 */
SAGA.objects = {
  // An item attacked (itemtargets.mjs): the Reflex Defense of one nobody has, and what one held, carried or worn has before its size and its
  // holder's Reflex Defense; and its repair: the skill use, its DC where the use has none, and the hit points a success gives back.
  reflex: { unattended: 5, held: 10 }, repair: { use: "mechanics-repair", dc: 20, heals: "1d8" },
  manufactured: {
    fine: { dr: 0, hp: 1, threshold: 5, strength: 1, breakDc: 10 }, diminutive: { dr: 0, hp: 1, threshold: 5, strength: 1, breakDc: 10 },
    tiny: { dr: 0, hp: 2, threshold: 5, strength: 1, breakDc: 10 }, small: { dr: 2, hp: 3, threshold: 6, strength: 4, breakDc: 12 },
    medium: { dr: 5, hp: 5, threshold: 10, strength: 10, breakDc: 15 }, large: { dr: 5, hp: 10, threshold: 20, strength: 10, breakDc: 15 },
    huge: { dr: 10, hp: 10, threshold: 35, strength: 20, breakDc: 20 }, gargantuan: { dr: 10, hp: 20, threshold: 55, strength: 40, breakDc: 30 },
    colossal: { dr: 10, hp: 20, threshold: 85, strength: 80, breakDc: 50 }
  },
  weapon: {
    tiny: { dr: 5, hp: 2, threshold: 10, strength: 10, breakDc: 15 }, small: { dr: 5, hp: 5, threshold: 12, strength: 15, breakDc: 17 },
    medium: { dr: 5, hp: 10, threshold: 15, strength: 20, breakDc: 20 }, large: { dr: 10, hp: 10, threshold: 17, strength: 25, breakDc: 25 },
    huge: { dr: 10, hp: 20, threshold: 30, strength: 30, breakDc: 30 }
  }
};
/**
 * Free-standing objects on the map (module/freeobjects.mjs): a crate, a boulder, a machine, a statue, a barricade. Their figures are those of
 * SAGA.objects.manufactured for their size, or the damage reduction and hit points of a substance (SAGA.wallSubstances) of so many centimetres.
 *   kinds     what the GM starts from: the picture, and the size, substance, cover and so on a new one of that kind has (all of it can be changed)
 *   cover     what one may be for cover: nothing, a low object, or a barrier
 *   devices   a machine as a device to disable: the Mechanics DC by how hard it is (an object's `device`; empty: it is no machine)
 *   uses      the skill uses that work on one: to disable it, to repair it (so many hit points back), to jury-rig it (steps and hit points for the fight)
 *   small     how much of its square one smaller than Medium fills, for its picture
 */
SAGA.freeObjects = {
  kinds: {
    crate: { size: "medium", material: "", cm: 0, cover: "low", device: "" },
    barricade: { size: "medium", material: "", cm: 0, cover: "low", device: "" },
    machine: { size: "medium", material: "", cm: 0, cover: "low", device: "tricky" },
    boulder: { size: "large", material: "stone", cm: 100, cover: "wall", device: "" },
    statue: { size: "large", material: "stone", cm: 50, cover: "wall", device: "" }
  },
  cover: ["", "low", "wall"],
  after: ["gone", "wreck"],
  devices: { simple: 15, tricky: 20, complex: 25 },
  uses: { disable: "mechanics-disable-device", repair: "mechanics-repair", juryRig: "mechanics-jury-rig", search: "perception-search" },
  repair: { dc: 20, heals: "1d8" }, juryRig: { dc: 25, heals: "1d8", steps: 2 },
  small: { fine: 0.25, diminutive: 0.35, tiny: 0.5, small: 0.7 }
};
/**
 * Building an object from scratch. An hour's work is a Mechanics check against the object's complexity, less or
 * more for the circumstances; a success builds a die of the hit points it needs, which are an object's own for
 * its size, times a number for sizes that take longer. Scavenged materials are worth so many credits for each
 * point of the Perception check.
 */
SAGA.build = {
  dc: { simple: 10, moderate: 25, complex: 40 },
  mods: { wellKnown: -5, detailed: -10, schematics: -10, poor: 10 },
  hp: { fine: 1, diminutive: 1, tiny: 2, small: 3, medium: 5, large: 10, huge: 10, gargantuan: 20, colossal: 20 },
  times: { medium: 2, large: 5, huge: 10, gargantuan: 20, colossal: 50 },
  die: "1d8", scavenge: 30
};
/** The shared workstation: the kinds of work that cannot be done there without a tool kit. */
SAGA.station = { kit: ["build"], perDay: 8, buildAverage: 4.5, take20Times: 20, salvageHours: 1 };
/**
 * Droids and vehicles at the workstation.
 * install: a vehicle system is DC 20 and one more for each emplacement point; a miss by less than `total` is tried
 *   again for `retry` of the time and money with `bonus` on the check; taking one off takes `remove` of the time.
 * nonstandard: what a system the design has nothing like takes, in points and in cost.
 * custom: a Starship Designer customization. `retry` is what a second try costs of the first: the rule says "half
 *   again as much", read here as one and a half times.
 * frames: the stock ships a new design starts from.
 */
SAGA.yard = {
  install: { dc: 20, retry: 0.5, total: 10, bonus: 5, remove: 0.5 },
  nonstandard: { points: 2, cost: 5, kinds: ["weapon", "engine", "hyperdrive", "shield", "armor", "sensor"] },
  resale: 0.25,
  // Escape pods taken out of a Colossal or larger craft: a point for each such share of them, up to all of them.
  // A craft of these kinds comes with pods enough for its crew and passengers, so many to a pod.
  pods: { share: 10, max: 10, holds: 8, kinds: ["spaceTransport", "capitalShip", "spaceStation"] },
  // The emplacement points a stock starship leaves unused: one, or what its maker's ships are known for, unless the craft says its own number.
  // A Biotech Specialist's hand on a living craft: the use that says they are one, the rule that says the craft is, and the traits of theirs the yard gives.
  biotech: { use: "mechanics-biotech-specialist", rule: "livingCraft", traits: ["dex", "speed", "dovinSpeed", "dovinShields", "dovinDamage"], dovin: { speed: 1, shields: 2, dice: 1 } },
  spare: 1, makerSpare: { "Corellian Engineering Corporation": 5 }, spareKinds: ["starfighter", "spaceTransport", "capitalShip", "spaceStation"],
  // A stock frame made worse in one way by so much gives so much of its emplacement points again.
  worsen: { 25: 0.1, 50: 0.2 },
  workForce: { colossal: 5, colossalFrigate: 10, colossalCruiser: 20, colossalStation: 50 }, workForceMax: 10,
  droid: { locomotion: { dc: 25, hours: 8 }, processor: { dc: 20, hours: 8, skills: ["useComputer", "mechanics"] }, appendage: { dc: 20, hours: 1 }, accessory: { dc: 15, hours: 1 },
    tool: { dc: 15, hours: 0.25 }, weapon: 5, weaponDegrees: [1, 2, 3, 5], self: 5 },
  trait: { dc: 20, min: 1000, share: 10, per: 1000, ability: 2, shields: 5, speed: 0.25 },
  // The advanced traits of Superior Tech taken for droids or for vehicles: a fifth of the cost and no less than 2,000, DC 30; only those
  // with `helperRule` may assist. What each gives: an ability 4 more (a vehicle's Strength 2), shields 10, a third of the speed, Perception 2,
  // damage reduction 5 against ion damage.
  superior: { rule: "superiorTech", helperRule: "techSpecialist", dc: 30, min: 2000, share: 5, per: 1000, ability: 4, vehicleStr: 2, shields: 10, speed: 1 / 3, perception: 2, ionDr: 5,
    droid: ["strS", "dexS", "intS", "ionCoat"], vehicle: ["dexS", "strS", "sensorsS", "shieldsS", "speedS"] },
  custom: { cost: 5000, costEach: 10000, dc: 25, dcEach: 5, per: 5000, max: 3, retry: 0.5, bonus: 2, shields: 5, attack: 1 },
  design: { days: 30, dc: 25, first: 100000, each: 100000 },
  hyperdrives: [15, 10, 8, 6, 5, 4, 3, 2, 1.5, 1, 0.75],
  frames: {
    battlecruiser: { size: "colossalCruiser", kind: "capitalShip", str: 100, dex: 12, int: 18, speed: [0, 2], hp: 2000, dr: 20, armor: 16, cost: 20000000, crew: 20000, passengers: 5000, cargo: "20,000 tons", consumables: "2 years", points: 200 },
    cruiser: { size: "colossalCruiser", kind: "capitalShip", str: 94, dex: 14, int: 16, speed: [0, 2], hp: 1500, dr: 20, armor: 14, cost: 10000000, crew: 5000, passengers: 1000, cargo: "10,000 tons", consumables: "2 years", points: 100 },
    frigate: { size: "colossalFrigate", kind: "capitalShip", str: 60, dex: 16, int: 16, speed: [0, 2], hp: 800, dr: 15, armor: 12, cost: 2000000, crew: 1000, passengers: 200, cargo: "5,000 tons", consumables: "1 year", points: 50 },
    corvette: { size: "colossalFrigate", kind: "capitalShip", str: 58, dex: 18, int: 16, speed: [0, 3], hp: 600, dr: 15, armor: 12, cost: 1000000, crew: 50, passengers: 200, cargo: "2,000 tons", consumables: "1 year", points: 20 },
    heavyFreighter: { size: "colossalFrigate", kind: "capitalShip", str: 56, dex: 10, int: 12, speed: [0, 1], hp: 400, dr: 15, armor: 12, cost: 500000, crew: 10, passengers: 10, cargo: "100,000 tons", consumables: "6 months", points: 5 },
    gunship: { size: "colossal", kind: "spaceTransport", str: 50, dex: 14, int: 16, speed: [12, 3], hp: 150, dr: 15, armor: 12, cost: 200000, crew: 4, passengers: 4, cargo: "5 tons", consumables: "1 month", points: 20 },
    shuttle: { size: "colossal", kind: "spaceTransport", str: 46, dex: 14, int: 14, speed: [12, 3], hp: 120, dr: 15, armor: 12, cost: 50000, crew: 4, passengers: 8, cargo: "20 tons", consumables: "1 month", points: 5 },
    lightFreighter: { size: "colossal", kind: "spaceTransport", str: 42, dex: 10, int: 12, speed: [12, 2], hp: 120, dr: 15, armor: 12, cost: 20000, crew: 2, passengers: 6, cargo: "100 tons", consumables: "2 months", points: 5 },
    bomber: { size: "gargantuan", kind: "starfighter", str: 46, dex: 18, int: 14, speed: [16, 3], hp: 150, dr: 10, armor: 8, cost: 50000, crew: 2, passengers: 0, cargo: "50 kg", consumables: "2 days", points: 10 },
    superiorityFighter: { size: "gargantuan", kind: "starfighter", str: 42, dex: 22, int: 14, speed: [16, 4], hp: 120, dr: 10, armor: 7, cost: 50000, crew: 1, passengers: 0, cargo: "50 kg", consumables: "2 days", points: 5 },
    interceptor: { size: "huge", kind: "starfighter", str: 38, dex: 24, int: 14, speed: [16, 6], hp: 90, dr: 10, armor: 3, cost: 100000, crew: 1, passengers: 0, cargo: "50 kg", consumables: "2 days", points: 5 },
    lightFighter: { size: "huge", kind: "starfighter", str: 34, dex: 20, int: 14, speed: [16, 5], hp: 60, dr: 10, armor: 3, cost: 30000, crew: 1, passengers: 0, cargo: "50 kg", consumables: "2 days", points: 2 }
  }
};
/** What a Force power may be marked as: each has rules of its own when the power is used. */
SAGA.forceDescriptors = ["darkSide", "lightSide", "mindAffecting", "telekinetic"];
/** Using a power of the dark side raises the user's Dark Side Score by this much. */
SAGA.darkSidePowerCost = 1;
/** Numbers of the vehicle rules that are not tied to a size. */
/** A jump into or out of hyperspace, read by sensors in the same system: the DC, what each hour since adds to reading where it went, and the uses these are. */
SAGA.jumpTrace = { dc: 25, perHour: 5, detect: "use-computer-detecting-hyperspace-travel", track: "use-computer-detecting-hyperspace-travel-track-destination" };
/**
 * An unreliable craft: each step down its condition track a d% on this table (1d20+80 from the third step down), until someone repairs it
 * (a glitch: a full-round action; a failure: a minute; disabled: an hour). does: "system" one the ship can do without, "weapon" one weapon
 * system at random, "weapons" all of them. flags: what the effect carries beside its modifiers.
 */
SAGA.unreliable = {
  severe: "1d20 + 80", severeFrom: 3, grades: { glitch: { dc: 15 }, failure: { dc: 20 }, disabled: { dc: 25 } },
  table: [[5, "stabilizer", "glitch", -1], [15, "sensor", "glitch", -2], [25, "computer", "glitch", -1], [30, "engine", "glitch", -1], [40, "hyperdrive", "glitch", 2], [50, "shield", "glitch", 0],
    [53, "stabilizer", "failure", -2], [57, "sensor", "failure", -5], [61, "computer", "failure", -2], [64, "engine", "failure", -2], [68, "system", "failure", 0], [72, "weapon", "failure", 0], [76, "hyperdrive", "failure", 3], [80, "shield", "failure", 0],
    [83, "stabilizer", "disabled", -5], [86, "sensor", "disabled", -10], [89, "computer", "disabled", -5], [91, "engine", "disabled", -2], [94, "system", "disabled", 0], [96, "weapons", "disabled", 0], [98, "hyperdrive", "disabled", 0], [100, "shield", "disabled", 0]]
    .map(([to, kind, grade, value]) => ({ to, kind, grade, value, text: kind, ...({
      stabilizer: { modifiers: [{ target: "skill.pilot", value }, { target: "attack.all", value }] },
      sensor: { modifiers: [{ target: "skill.useComputer", value, skillUse: "use-computer-use-sensors" }] },
      computer: { modifiers: [{ target: "skill.useComputer", value }, { target: "attack.all", value }] },
      engine: { modifiers: [{ target: "speedStarship", value }], ...(grade === "disabled" ? { flags: { noSprint: true }, text: "engineOff" } : {}) },
      hyperdrive: (grade === "disabled") ? { flags: { disables: { kind: "hyperdrive", item: "" } }, text: "hyperdriveOff" } : { flags: { hyperTimes: value } },
      shield: (grade === "disabled") ? { flags: { disables: { kind: "shields", item: "" } }, text: "shieldOff" } : { flags: { noRestore: true, ...(grade === "failure" ? { halfShieldMax: true } : {}) }, ...(grade === "failure" ? { text: "shieldHalf" } : {}) },
      system: { does: "system" }, weapon: { does: "weapon" }, weapons: { does: "weapons" } })[kind] }))
};

SAGA.vehicleRules = {
  pilotWeaponBonus: 2, attackRun: { attack: 2, reflex: -2 }, capitalPenalty: -20, autofire: -5, battery: { perGun: 2, hitEvery: 3 },
  defensive: { attacks: { reflex: 2, trained: 5, gunners: -5 }, noAttacks: { reflex: 5, trained: 10, gunners: -10 } },
  gunnersHindered: -5, dogfight: -5, ram: -10, allOutSpeed: 4, stoppedDex: -5, lockedAgain: -5, temptDc: 10,
  increaseSpeed: { dc: 20, every: 5 }, avoidCollision: 15, recharge: { dc: 20, amount: 5 }, regulate: { dc: 20 }, aid: { dc: 10, bonus: 2 },
  feintUntrained: -5, feintDull: { below: 3, penalty: -5 }, sensors: { perSquares: 10, penalty: -5 }, comms: { dc: 5, jammedDc: 30, use: "use-computer-use-communications" },
  notProficient: -5, strafe: { min: 5, max: 10 }, tractor: { pull: 10, pullStarship: 1 }, snare: { collision: 2 }, group: { bonus: 2, max: 6 },

  // Aboard: what talents change of the numbers above.
  masterDefensive: { attacks: { reflex: 5, gunners: -2 }, noAttacks: { reflex: 10, gunners: -5 } }, aidAdept: 5, fullThrottle: 5, punchThrough: -10, elusive: -10, evades: 1, escort: 10,
  quickRecharge: 30, unified: { within: 12, max: 4 }, heavyHitter: 5, missileMiss: 5, surge: 4, combinedFire: 2, spread: -5, focus: { defense: 10, colossalFrigate: 1, colossalCruiser: 2, colossalStation: 3 },
  // A fall: the attack against Fortitude Defense, the most a fall can deal, and how far a disabled flyer drops at once and then each round (squares).
  falling: { attack: 20, dice: "20d6", first: 100, then: 200 },
  astrogation: { current: 10, none: 30, navicomputer: 5, noNavicomputer: -10, noHolonet: -5, rushed: -10, days: "1d6", damagePerPoint: 0.05 }
};
/**
 * What each station can do. kind: the action it takes ("reaction" and "free" take none). times: how many of them.
 * How each works is in module/vehicle.mjs, by its id.
 */
SAGA.crewActions = {
  pilot: [
    { id: "initiative", kind: "free", icon: "fa-dice-d20" }, { id: "pilotCheck", kind: "free", icon: "fa-dice-d20" },
    { id: "move", kind: "move", icon: "fa-arrows-up-down-left-right" }, { id: "allOut", kind: "fullRound", icon: "fa-forward-fast" },
    { id: "fullStop", kind: "swift", icon: "fa-hand" }, { id: "increaseSpeed", kind: "swift", icon: "fa-gauge-high" },
    { id: "attackRun", kind: "standard", icon: "fa-plane-up" }, { id: "flyDefensively", kind: "standard", icon: "fa-shield-halved" },
    { id: "dogfight", kind: "standard", icon: "fa-jet-fighter", only: "dogfight" }, { id: "disengage", kind: "move", icon: "fa-right-from-bracket", only: "dogfight" },
    { id: "feint", kind: "standard", icon: "fa-masks-theater" }, { id: "ram", kind: "fullRound", icon: "fa-car-burst" }, { id: "bay", kind: "move", icon: "fa-warehouse", when: "bay" },
    { id: "avoidCollision", kind: "reaction", icon: "fa-triangle-exclamation" }, { id: "evade", kind: "reaction", icon: "fa-person-running", needs: "vehicularCombat" }, { id: "closeScrape", kind: "reaction", icon: "fa-wind", needs: "closeScrape" }, { id: "surge", kind: "swift", icon: "fa-heart-pulse", needs: "vehicularSurge" }, { id: "power", kind: "move", icon: "fa-power-off" }, { id: "firingMode", kind: "free", icon: "fa-anchor", has: "firingMode" }, { id: "boost", kind: "swift", icon: "fa-atom", has: "boosts" }
  ],
  copilot: [{ id: "aidPilot", kind: "standard", icon: "fa-handshake-angle" }],
  gunner: [{ id: "aidGunner", kind: "standard", icon: "fa-handshake-angle" }, { id: "firingMode", kind: "free", icon: "fa-anchor", has: "firingMode" }],
  commander: [{ id: "aidAttack", kind: "standard", icon: "fa-chess-knight" }, { id: "aidComputer", kind: "standard", icon: "fa-handshake-angle" }],
  systemOperator: [
    { id: "shields", kind: "swift", icon: "fa-shield" }, { id: "rechargeShields", kind: "swift", times: 3, icon: "fa-battery-half" },
    { id: "useSensors", kind: "standard", icon: "fa-satellite-dish" }, { id: "searchShip", kind: "move", icon: "fa-magnifying-glass" },
    { id: "communications", kind: "swift", icon: "fa-tower-broadcast" }, { id: "intercept", kind: "standard", icon: "fa-ear-listen" },
    { id: "detectJump", kind: "reaction", icon: "fa-star-of-life", only: "starship" }, { id: "trackJump", kind: "fullRound", icon: "fa-location-crosshairs", only: "starship" },
    { id: "aidAttackSensors", kind: "standard", icon: "fa-handshake-angle" }, { id: "astrogate", kind: "free", icon: "fa-route", only: "starship" }
  ],
  engineer: [{ id: "regulatePower", kind: "swift", times: 3, icon: "fa-bolt" }, { id: "repairHit", kind: "fullRound", icon: "fa-screwdriver-wrench", when: "hurtSystems" }],
  passenger: []
};

/** The credit sign, a character of the system's own font (fonts/saga-credit.ttf, shown by every font the game uses). */
export const CREDIT = "\uE1C0";
/** An amount of credits as written: the sign before the number, after any + or − in front of it. */
export const creditText = value => { const s = String(value ?? ""); return /^[+\u2212-]/.test(s) ? `${s[0]}${CREDIT}${s.slice(1)}` : `${CREDIT}${s}`; };
