import { slotsOf } from "../sounds.mjs";
import { rowsText, parseRows, useChoices } from "../skilluse.mjs";
import { creditText } from "../config.mjs";
import { addFinders, pickGroup } from "../picker.mjs";
import { thingName, tiedWords } from "../usedwith.mjs";
import { openWorkshop, namesOf } from "../workshop.mjs";
import { ammoView, reload } from "../ammo.mjs";
import { modeView, switchMode } from "../firemode.mjs";
import { historyView, logHistory } from "../history.mjs";
import { featuresText, goodsText, parseFeatures, parseGoods } from "../prestige.mjs";
import { describeModifier, modifierTags } from "../modifiers.mjs";
import { capital, namedValue, sourceWords } from "../itemwords.mjs";
import { SAGA } from "../config.mjs";
import { weaponDR } from "../powerfields.mjs";
import { ratingOf, RATINGS } from "../loot-rules.mjs";
import { figuresOf, setTrack, trackOf } from "../itemtargets.mjs";

const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ItemSheetV2 } = foundry.applications.sheets;

/**
 * One sheet for every item type: it lists whatever fields the item's data model defines,
 * so adding a field to a model in data/item.mjs makes it appear here with no template change.
 */
/**
 * Which card of the sheet a field belongs on, by the field's name. One not named here goes on "Details".
 * Only where a field is shown: nothing reads this to decide what an item does.
 */
const SECTIONS = {
  basics: ["group", "category", "kind", "armorType", "size", "clearance", "quantity", "plural", "stackable", "useOnly", "cost", "isScrap", "scrap", "costText", "costShare", "costMin", "weight", "availability", "licence", "fit", "slots", "only", "scratchBuilt", "prefix", "weaponKind", "builtIn", "refit", "fits", "costTimes"],
  damage: ["damage", "damage2", "damageType", "damageTypeMode", "damageTypeAlt", "ignoresDR", "asLightsaber", "blockOnly", "noDeflect", "oneShot", "critRange", "ion", "plainDamage", "stun", "stunDamage", "stunRange", "area", "areaRadius", "leavesCloud", "leavesRounds", "leavesTurn", "leavesHazard", "loads", "loadsNot", "loadsDice", "stunOverwhelms", "addsDice", "autofireFor", "linkAdds", "linkCounted"],
  range: ["ranged", "range", "ranges", "rangeBandsLost", "accuracy", "shortNoPenalty", "arc", "single", "autofire", "thrown", "reach"],
  ammo: ["ammoType", "ammoCapacity", "ammoLeft", "shotsEach", "reloadAction", "generator", "onGenerator"],
  protection: ["helmet", "reflex", "fortitude", "maxDex", "powered", "noSpeedPenalty", "layered", "attuned", "shieldRating", "shieldCurrent", "shieldAgainst", "firmsReduction", "charges", "chargesLeft"],
  handling: ["heirloom", "heirloomOf", "wear", "carry", "concealed", "hands", "light", "oneHandPenalty", "earlierAge", "intelligence", "lightsaber", "bladeColor", "selfBuilt", "secondSetting", "exotic", "natural", "improvised", "stock", "opportunity", "mounted", "madeFor", "attackFixed", "attackDefense", "onlyHeld", "hostProficiency", "tags"],
  holds: ["holdsCredits", "credits", "creditsMost", "creditsLocked", "creditsWill", "cargoAdds", "hidesShare", "hidesKg", "jettison", "isContainer", "capacity", "slots", "slotWeight", "slotTiny", "holdsDoses", "dose", "implant", "bodyPart", "bodySide", "rejection", "surgeryCost", "rejected"],
  slots: ["upgradeSlots", "stripped", "enlarged"],
  near: ["aura"],
  making: ["needsRule", "fitDc", "fitDaysPer", "fitTime", "failLoses", "worthTimes", "alone", "once", "buildDc", "buildCost", "buildDcAdd", "growDc", "growsCrystals"],
  changes: ["holdsReduction", "addMaxDex", "addReflex", "addFortitude", "addSlots", "ammoTimes", "selectiveFire", "bladeColor", "bladeGlow", "runs", "runUnit", "runLeft", "runOn", "runPerUse", "stores", "storesLeft", "formAction", "overloadRadius", "overloadAttack", "mounts", "inForm", "setsHazard", "nativeTo", "fumble", "fumbleUpTo", "overheats", "poisonAttack", "asLightsaber", "bladeLock", "lightDc", "trapDamage", "trapType", "trapDc", "tethered", "takesHitsAs", "firmsReduction"],
  attacks: ["cl", "keywords", "kinds", "grade", "environment", "trigger", "attack", "defense", "damage", "halfOnMiss", "gravityDice", "area", "areaRadius", "areaLength", "explosive", "senses", "reactsTo", "sparesSetter", "commandAction", "beam", "programDc", "fuse", "placeBonus", "fixesTo", "fixesFrom", "hitsFixed", "drOnlyFixed", "linkDc", "ownDc", "areaAttack", "sizeBonus", "versusBonus", "disarms", "keepNeedsHit", "keepNeedsStill", "wields", "attacksMissHalf", "rebukes", "hurls", "grappleAnswers", "notDarkWith", "steps", "persistent", "prone", "effect", "missEffect"],
  owned: ["limit", "reach", "aura", "who", "onDamage", "sizeUpTo", "grabs", "statuses", "blocksActions", "lasts", "fastHealing", "crushDamage", "answers", "answersWithin", "answersOnly"],
  comesBack: ["recurs", "recurrence", "initiative", "againSure", "againAttack", "againDefense", "againDamage", "againSteps", "againHarmless", "againDarkSide", "endsRepaired", "endsOnMiss", "endsOnMissBy", "endsAfterMisses", "endsAtBottom", "staysOnMiss", "setsHazard", "killsAtZero", "livingOnly", "ignoresEquipment", "ignoresDR", "ignoresSR", "curedForGood", "endAction", "initiativeFixed", "evasion", "againAttackPer", "then", "thenAfter", "persistentNote", "carries", "rough", "flowWith", "flowAgainst", "givesCover", "pilotDcBeside", "crashBy", "weaponsOut", "weaponsWorse", "weaponsWorseBy", "aboard", "aboardType", "aboardLess", "sealedCounts", "plus", "object", "special"],
  fitsOnly: ["onlyTypes", "onlyWay", "onlyGroups", "onlyExotic", "onlyNotGroups", "onlyDamage", "onlySizeMin", "onlySizeMax", "onlyArmor", "onlyLoaded", "onlyHas", "onlyAutofireOnly", "onlySingleShot", "onlyNotLightsaber", "onlyNotDouble", "onlyNames", "onlyCategories"],
  leads: ["follower", "followersOnly", "followerTrade", "setScores", "abilityChoices", "abilityBonus", "ability", "baseAttack", "feats", "skillPicks", "only"],
  use: ["action", "actionTimes", "answers", "answersWithin", "answersOnly", "answersPowers", "charges", "chargesLeft", "refillWith", "limit", "maxUses", "activatable", "repeatable", "requirements", "grantsFeats", "weaponGroup", "chosenSkill", "givesUpSkill", "chosenDefense", "givesUpDefense", "chosenDegree", "chosenPower", "chosenItem", "leaning", "addsClassSkills", "givesWeapons", "givesGear", "rules", "immune", "offerOnAttack", "tags"]
};

/** Fields of an effect and of a modifier that are a box to fill in or to tick, and nothing more: their words are SAGA.Edit.<name>. */
const EFFECT_FIELDS = { turnNeeds: "text", theyPay: "check", triggerDamageOver: "text", cardNote: "text", alongsideOf: "text", keepsResult: "check", triggerPointBlank: "check", tellsGm: "text", seizes: "check", sharesSight: "check", holds: "text", holdDc: "number", turnSteps: "number", needsHold: "check", whileHeld: "check", noEscape: "check", holdsUpTo: "number", attackProvokes: "check", wardsWeapon: "number", atCharge: "check", locksWeapons: "list", turnDamageDown: "text", turnDamageDownType: "text", bottomStatus: "text", placesZone: "number", endsZone: "check", inZone: ["", "start", "left", "shields", "secondWind", "rough", "watched"], roughAround: "number", placesGun: "text", grantEndsNear: "number", pullsInto: "check", freeTrip: "check", trips: "number", pulls: "number", shoves: "number", pullsStrength: "check", setsInitiative: "text", oneRound: "check", notFirstRound: "check", swapsInitiative: "check", makesReroll: "check", parries: "check", parriesFreely: "check", takesReadied: "check", whileWorn: "check", bladeOut: "check", bladeOutFor: "number", rollsGrapple: "check", stopsMove: "check", onWay: "number", checkUse: "text", givesDice: "check", feintFor: "number", amountSteps: "text", undoesPush: "check", oneStep: "check", notBottom: "check",
  stepsAfter: "number", roundsFormula: "text", growsWhenHurt: "check", losesTypes: "list", makesPersistent: "check", meetsDc: "check", forgoesPowers: "check", forgetsRepeat: "text", shotFrom: "number",
  aroundTarget: "number", asAreaAttack: "check", sharesWithin: "number", insteadOf: "check", fullDamage: "check", nextTurn: "check", strikes: "text", strikeAttack: "text", strikeVersus: "text", strikeWithin: "number", strikeHeals: "check", uncountedWith: "text",
  leads: "text", leadsMost: "text", buildsWeapon: "text", buildsBonus: "text", sharesTalent: "text", placesCover: "text", failsWeapon: "check", tempts: "check", needsState: "text", onRoughGround: "check", markNeeds: "list",
  blastDamage: "text", blastAttack: "text", blastDefense: "text", blastHalf: "check", blastArea: "text", blastSize: "number", hurtsNear: "text", hurtsWithin: "number", hurtsWho: "text", hurtsOne: "check", hurtsCheck: "check",
  redirects: "text", endsWhenHurt: "check", givesConcealment: "check", givesTotalConcealment: "check", concealsAlso: ["", "side", "marked"], noOpportunityOn: "check", noOpportunityBeside: "check", onlyUnseenBy: "check", followerBeside: "check", noAttackOn: ["", "source", "marked", "others", "side", "companion", "melee", "any"], noAttackWithin: "number", stillOpportunity: "check", coverFrees: "check", endsWhenTried: ["", "mine", "mineAll", "side", "any"], losesEverywhere: "list", sacrifices: "check", actsSurprised: "check", actsOnlyFor: "list", halfOnMiss: "check", recallsWeapon: "check", cutSteps: "number", regainsUse: "text", endsAtTop: "check", travelsTo: ["", "darkSite"], possesses: "check", notWithRule: "text", turnOnce: "check", stepStatus: "text", stepStatusAt: "number", makesCrit: "check", nearDealer: "check", turnHealMost: "text", attackSteps: "number", marksWeapon: "check", marksWhich: ["", "any", "powered", "unpowered"], endsAtFullHp: "check", checkSkillAlt: "text", checkVersus: ["", "reflex", "fortitude", "will"], keepsUse: "check", landsOn: ["", "ally", "enemy", "about"], grantMost: "text", grantGroup: "text", grantBonus: "number", squad: ["", "squad", "squadron"], squadMost: "text", reachesCrew: "check", belowHalfOnly: "check", firstTurnOnly: "check", turnsRunning: "number", turnTempHp: "text", costsSwift: ["", "standard", "attack"], takesForce: "check", placesBeyond: "number", pushesAround: "number", pushesAboutSelf: "check", pushesBeats: "text", windShare: ["", "half", "none"], windMore: "text", untypes: "text", poisonAttack: "text", poisonDamage: "text", poisonDc: "text", rerollsInitiative: ["", "stands", "better", "nextRound"], wakesSurprised: "text", givesPower: ["", "ally", "from"], lendsLore: ["", "forceSecret", "forceTechnique"], addsUse: "check", picksSkill: "check", takesSkill: "check", lendsSkills: "check", onlyShared: "check", oncePerTarget: "check", tempHalf: "check", spendsUse: "text", onMount: "check", sparesDarkSide: "check", rangeMore: "number", lendsDefense: ["", "reflex", "fortitude", "will", "any"], mountKinds: "list", followerSpecies: "text", packBomb: ["", "make", "arm"], grazes: "check", duel: "check", startsFight: "check", takesWeapon: "check", turnsInto: "text", setsHazard: "text", tramples: "check", extendsPower: "text", banksAim: "check", lowerTier: "check", onePower: "check", barsPower: "check", keepsDie: "check", lendsOwnDefense: "check", cannotNotice: "check", inSight: "check", onlyTrained: "text", lendsNot: "list", rerollsPower: ["", "second", "better"],
  triggerNotTags: "list", triggerOtherHas: "text", triggerNth: "number", oneAtATime: "check", letsGo: "check", openToTarget: "check", withItem: "text", turnForce: "check", followsSteps: "text", spendsEffect: "text", makesItem: "text", laysWire: "check", snare: "check", hideBonus: "number", blastOf: "text", rerollStands: "check", stopsPush: "check", holdsDamage: "check", spendsPower: "text", spendsCharge: "text", allowsAgain: "text", turnDamageType: "text", lendsTalent: "text", designates: "check", suffocates: "check", moreTargets: "text", rangeTimes: "number", rangeAny: "check", movesTarget: "number", sizeUpTo: "text", moveAnywhere: "check", moveTimes: "number", sizeMore: "number", lendKeeps: "check", alsoDestiny: "check", onVehicle: "check", triggerNotLower: "check", pushesFormula: "text", undoesSteps: "check", grantCostThreatened: "number", ownRough: "check", grantAimed: "check", grantVersus: "text", grantSizeBonus: "check", grantUnarmed: "check", grantAs: "text", grantDamage: "text", raisesDarkSide: "number", markLimit: "number", forAllies: "number", strikeOnHit: "check", strikeMissImmune: "check", strikeKinds: "list", strikeNotAttitude: "text", attunesArmor: "check", thresholdLess: "number", costEach: "check", setsItemUses: "check", endsKinds: "list", endsCount: "number", bottomAttitude: "text", primesWeapon: "check", endsWhenChosen: "check", placeSide: "number", crossHazard: "text", holdsInside: "check", placeWide: "number", placeLong: "number", lingers: "number", tether: "number", tetherSpeed: "number", tetherRopes: "number", tetherMost: "number", tetherDown: "number", tetherPer: "number", tetherTakes: ["rope", "cable"], inForm: "text", heldByIt: "check", attackAgain: "check", strikeAlso: ["", "reflex", "fortitude", "will"], cuts: "number", bursts: "text", burstTypes: "list", banks: "number", remains: "text", theirClock: "check", evasionLess: "check", onlySighted: "check", tetherLifts: "number", bringsMinion: "text", plain: "check", addsPower: "text", oneUse: "check", reserveForce: "number", reserveFor: "list", triggerAboutHas: "text", triggerBound: "text", nearOther: "check", cutFromShield: "check", lendsResult: "check",
  sizeStep: "number", eachRound: "check", flanksFrom: "check", flanksFromStart: "check", flanksWith: "text", endsTogether: "check", needsEffect: "text", triggerFailBy: "number", triggerLower: "check", triggerOtherDark: "check", damageKind: "text", stepsFormula: "text", maintainFor: "text",
  needsItem: "text", missesHalf: "check", staysChosen: "check", harmsWeapon: "check", wieldsMore: "number", wieldAttack: "number", pullsBeside: "check", choosesSpace: "check", lendsLanguage: "check", needsComlink: "check", jamsComms: "number", onPulse: "check", attitudePer: "number", onlyLower: "check", onOne: "check", notCrewed: "check", proneAfter: "check", endsWhenStruck: "check", allConcealed: "text", hurtsVersus: "text", hurtsType: "text", barsAnswers: "list", hoursFormula: "text", lastsTimes: "number", powerSteps: "number", drainsItem: "check",
  contestEvery: "number", contestDamage: "text", contestNoSize: "check", contestTimes: "number", contestPerSquare: "check",
  asksOnly: "text", targetNeeds: "list", takesPlaceOf: "text", inForce: "text", endsWhen: "list", alsoTarget: "check", gmTells: "check", seenByGiver: "check" };
const MODIFIER_FIELDS = { notFor: "list", ofChoice: "text", onePoint: "check", afterCrit: "check", foeLower: "check", needsOwned: "text", extraType: "text", perAllyMost: "number", notSpecies: "list", needsTrained: "text", holdingGroup: "text", forceBack: "check", rerollSkill: "text", perTarget: "check", lentWithin: "number", lentBeside: "check", beyond: "number", inLight: ["", "bright", "dim"], allyNamed: "text", targetDegree: "check", goesWith: "text", holding: "list", wearing: "list", under: "list", insteadOf: "list", switchesOff: "check", perStep: "number", hostSizes: "list", makerFocus: "text", makerNot: "text", until: ["", "turnStart", "turnEnd"] };
const PLACES = { pushesBeats: "fortitude", onlyTrained: "useTheForce", lendsNot: "Force Point Recovery", amountSteps: "2, 5", checkUse: "persuasion-intimidate", placesGun: "3d6", needsOwned: "Crush", extraType: "fire", losesEverywhere: "morale, insight", checkSkillAlt: "useComputer", grantMost: "max(1, @abilities.cha.mod)", grantGroup: "@chosen", squadMost: "4", turnTempHp: "10", windMore: "@classLevel", untypes: "Leadership", poisonAttack: "@level", poisonDamage: "1d6 + @halfLevel", poisonDc: "10 + @level", wakesSurprised: "max(1, @abilities.wis.mod)", spendsUse: "Rage", rerollSkill: "deception", needsItem: "Vaapad", allConcealed: "concealment, total", hurtsVersus: "fortitude", hurtsType: "slashing", barsAnswers: "Block, Primitive Block", hoursFormula: "@target.darkSide", locksWeapons: "Bite", turnDamageDown: "1d6", turnDamageDownType: "acid", bottomStatus: "immobilized", setsInitiative: "@initiative + 5, @first", strikes: "(@classLevel)d6", strikeVersus: "fortitude", roundsFormula: "5 + @abilities.con.mod", losesTypes: "morale, insight", forgetsRepeat: "block-deflect", leads: "stealth", leadsMost: "@abilities.cha.mod", buildsWeapon: "600 * @classLevel", sharesTalent: "floor(@classLevel / 2)", placesCover: "floor(@classLevel / 2)", needsState: "armorLightOrNone", blastDamage: "3d6", blastAttack: "@level", blastDefense: "fortitude", blastArea: "cone, burst", hurtsNear: "1d6", hurtsWho: "enemies", redirects: "ally, enemy, mount, any", strikeAttack: "@attack.ranged", damageKind: "stun", stepsFormula: "0 - @amount", maintainFor: "@abilities.cha.mod", goesWith: "Rapid Shot", holding: "atlatl, cesta", insteadOf: "Sneak Attack, Rapid Shot", grantVersus: "fortitude", grantAs: "opportunity", grantDamage: "floor(@damage / 2)", strikeKinds: "mindAffecting", endsKinds: "fear", strikeNotAttitude: "hostile", bottomAttitude: "friendly", wearing: "Ubese Environmental Suit" };
const fieldRows = (fields, of, path) => Object.entries(fields).map(([key, kind]) => ({ path: `${path}.${key}`, label: game.i18n.localize(`SAGA.Edit.${key}`), check: kind === "check", number: kind === "number", list: kind === "list", choices: Array.isArray(kind) ? Object.fromEntries(kind.map(k => [k, game.i18n.localize(`SAGA.Edit.pick.${key}.${k || (kind.includes("none") ? "unset" : "none")}`)])) : null, place: PLACES[key] ?? "",
  value: (kind === "list") ? [...(of[key] ?? [])].join(", ") : of[key] }));

/** A field's label without its asides in brackets, and without the dots of one that goes on from the field before it. */
const plainLabel = field => capital(game.i18n.localize(field.label ?? "").replace(/\s*\([^)]*\)/g, "").replace(/^\.\.\.\s*/, "").trim());

/** A field's value in words, or null when there is nothing to say (empty, zero, no). true: a yes-or-no field that is on. */
function inWords(field, value) {
  const F = foundry.data.fields;
  if ( (value === null) || (value === undefined) || (value === "") || (value === false) ) return null;
  const named = v => {
    let map = field.choices ?? field.element?.choices;
    if ( typeof map === "function" ) map = map();
    // (Somebody kept by their uuid, a droid of a pool or the carrier of a processor: said by name.)
    if ( (!map || Array.isArray(map)) && /^(Actor|Scene)\./.test(String(v)) ) { try { return fromUuidSync(String(v))?.name ?? String(v); } catch { return String(v); } }
    if ( !map || Array.isArray(map) ) return String(v);
    const label = map[v];
    return label ? game.i18n.localize((typeof label === "string") ? label : (label.label ?? String(v))) : String(v);
  };
  if ( field instanceof F.BooleanField ) return true;
  if ( field instanceof F.HTMLField ) return null;
  if ( (field instanceof F.SetField) || (field instanceof F.ArrayField) ) {
    const list = [...value];
    return (list.length && (typeof list[0] !== "object")) ? list.map(named).join(", ") : null;
  }
  if ( field instanceof F.NumberField ) return value ? Number(value).toLocaleString("en-US") : null;
  return named(value);
}

/** Who made a thing, by their name now: "" when nobody known did. */
export function madeByName(s) {
  if ( !s?.madeBy ) return "";
  let who = null;
  try { who = fromUuidSync(s.madeBy); } catch { who = null; }
  return who?.name || s.madeByName || "";
}

/**
 * What the sheet's first page shows of an item: its few key numbers as tiles, what is true of it as short
 * labels, and whatever else has a value as a list. All of it is read from the item's own fields; which
 * fields make the tiles is by the kind of item.
 * @param {Item} item
 * @param {object[]} fields   The fields the sheet shows: { field, name, value }
 * @param {object|null} gear  Its names, for gear
 */
function displayOf(item, fields, gear) {
  const s = item.system, F = s.schema.fields;
  const T = key => game.i18n.localize(`SAGA.Sheet.tile.${key}`);
  const word = name => F[name] ? inWords(F[name], s[name]) : null;
  const tiles = [], used = new Set(["nickname", "history", "ammoLeft", "carry", "hands", "upgradeSlots", "stripped", "enlarged", "madeBy", "madeByName", "rules", "immune"]);
  // (The key of a skill's use is for whoever edits it; one of an action is what an action is.)
  if ( item.type === "skillUse" ) used.add("key");
  if ( s.actionTimes === 1 ) used.add("actionTimes");
  const tile = (label, value, sub = "", ...names) => { for ( const n of names ) used.add(n); if ( (value !== null) && (value !== undefined) && (value !== "") ) tiles.push({ label, value, sub: sub || "" }); };
  const money = n => !n ? null : Number.isFinite(Number(n)) ? creditText(Number(n).toLocaleString("en-US")) : (F.cost?.choices ? word("cost") : String(n));
  const signed = n => `${n >= 0 ? "+" : "\u2212"}${Math.abs(n)}`;
  if ( item.type === "weapon" ) {
    tile(T("damage"), [s.damage, s.damage2].filter(Boolean).join(" / ") || null, word("damageType") ?? "", "damage", "damage2", "damageType");
    tile(T("range"), s.ranged ? (s.ranges || word("range") || T("ranged")) : T("melee"), (!s.ranged && s.reach > 1) ? `${T("reach")} ${s.reach}` : "", "ranged", "range", "ranges", "reach");
    if ( s.stun ) tile(T("stun"), s.stunDamage || s.damage, s.stunRange ? `${s.stunRange} ${T("squares")}` : "", "stun", "stunDamage", "stunRange");
    // Its shots have their own gauge under the tiles.
    used.add("ammoCapacity").add("ammoType");
  }
  if ( item.type === "armor" ) {
    tile(T("reflex"), signed(s.reflex ?? 0), "", "reflex");
    tile(T("fortitude"), signed(s.fortitude ?? 0), "", "fortitude");
    tile(T("maxDex"), (s.maxDex === null || s.maxDex === undefined) ? "\u2014" : signed(s.maxDex), "", "maxDex");
    if ( s.shieldRating > 0 ) tile(T("shield"), `${s.shieldCurrent ?? s.shieldRating} / ${s.shieldRating}`, "", "shieldRating", "shieldCurrent");
  }
  if ( item.type === "upgrade" ) tile(T("slots"), String(s.slots ?? 0), "", "slots");
  if ( "quantity" in F && (s.quantity > 1) ) tile(T("quantity"), String(s.quantity), "", "quantity"); else used.add("quantity");
  if ( "cost" in F ) tile(T("cost"), money(s.cost) ?? (s.costShare ? `${s.costShare}%` : null), s.costShare ? T("ofItem") : "", "cost", "costShare");
  if ( "weight" in F ) tile(T("weight"), s.weight ? `${s.weight} kg` : null, "", "weight");
  // What it is as an object, to be attacked or broken.
  // (A suit that can take a hit for its wearer: the figures it does so with.)
  const body = (item.type === "armor") ? figuresOf(item) : null;
  if ( s.objectHp || body ) tile(T("object"), game.i18n.format("SAGA.Sheet.objectLine", { dr: body?.dr ?? weaponDR(item), hp: body?.hp ?? s.objectHp }), game.i18n.format("SAGA.Sheet.objectSub", { threshold: body?.threshold ?? s.objectThreshold ?? 0, strength: body?.strength ?? s.objectStrength ?? 0, dc: body?.breakDc ?? s.objectBreak ?? 0 }));
  const chips = [], facts = [];
  for ( const { field, name, value } of fields ) {
    const key = name.split(".")[1];
    if ( used.has(key) || name.split(".").length > 2 ) continue;
    const plain = inWords(field, value), said = (plain && (plain !== true)) ? (namedValue(key, value) ?? plain) : plain;
    if ( said === null ) continue;
    if ( said === true ) chips.push(plainLabel(field)); else facts.push({ label: plainLabel(field), value: capital(said) });
  }
  const fitted = (gear && item.parent) ? (item.parent.itemTypes.upgrade ?? []).filter(u => u.system.fittedTo === item.id).map(u => u.name) : [];
  // Who made it, by their name now; gone, by the name they had.
  const maker = ("madeBy" in F) ? madeByName(s) : "";
  if ( maker ) facts.unshift({ label: game.i18n.localize("SAGA.Item.madeBy"), value: maker });
  return { tiles, chips, facts, fitted };
}

export class SagaItemSheet extends HandlebarsApplicationMixin(ItemSheetV2) {
  static DEFAULT_OPTIONS = {
    classes: ["saga", "sheet", "item", "themed", "theme-dark"],
    position: { width: 720, height: 860 },
    window: { resizable: true },
    form: { submitOnChange: true },
    actions: { setSuitCondition: SagaItemSheet.#setSuitCondition, addRow: SagaItemSheet.#addRow, deleteRow: SagaItemSheet.#deleteRow, openWorkshop: SagaItemSheet.#openWorkshop, useHazard: SagaItemSheet.#useHazard, showPane: SagaItemSheet.#showPane, toggleEdit: SagaItemSheet.#toggleEdit, reloadWeapon: SagaItemSheet.#reloadWeapon, setMode: SagaItemSheet.#setMode, addHistory: SagaItemSheet.#addHistory, deleteHistory: SagaItemSheet.#deleteHistory }
  };

  /* -------------------------------------------- */
  /** What is only to be used is the GM's to change, once somebody has it. */
  get isEditable() { return super.isEditable && (game.user.isGM || !this.item.parent || !this.item.system.useOnly); }

  /* -------------------------------------------- */
  /*  The modifier and effect editor              */
  /* -------------------------------------------- */

  /**
   * The sheet opens on a plain display of the thing. Its fields, its text and its automation are behind the
   * cog: #editing says whether they are out, #pane which of them is shown.
   */
  #editing = false;
  #pane = "fields";

  static #showPane(event, target) {
    this.#pane = target.dataset.pane;
    this.#applyPane();
  }

  /** Open with the fields out, for a thing that has just been made. */
  startEditing() { this.#editing = true; if ( this.rendered ) this.#applyPane(); }

  static #toggleEdit() {
    this.#editing = !this.#editing;
    this.#applyPane();
  }

  /** The GM puts an armor on a step of its own condition track. */
  static #setSuitCondition(event, target) { return setTrack(this.item, Number(target.dataset.step)); }

  #applyPane() {
    const shown = this.#editing ? this.#pane : "view";
    this.element.querySelector(".saga-item")?.classList.toggle("editing", this.#editing);
    for ( const el of this.element.querySelectorAll("[data-pane-body]") ) el.hidden = el.dataset.paneBody !== shown;
    for ( const el of this.element.querySelectorAll(".saga-panes [data-pane]") ) el.classList.toggle("on", el.dataset.pane === shown);
    const nav = this.element.querySelector(".saga-panes"); if ( nav ) nav.hidden = !this.#editing;
    this.element.querySelector("[data-action=toggleEdit]")?.classList.toggle("on", this.#editing);
  }

  /** A line written into the item's history by hand, and one struck from it. */
  static async #addHistory() {
    const input = this.element.querySelector("input[data-history-note]"), text = input?.value.trim();
    if ( text ) await logHistory(this.item, text);
  }

  static async #deleteHistory(event, target) {
    const list = (this.item.system.history ?? []).map(e => ({ on: e.on, who: e.who, text: e.text }));
    list.splice(Number(target.dataset.index), 1);
    return this.item.update({ "system.history": list }, { sagaHistory: true });
  }

  static #setMode(event, target) { return switchMode(this.item.parent ?? null, this.item, target.dataset.mode); }

  /** Reload this weapon from its owner's spares. */
  static async #reloadWeapon() {
    if ( !this.item.parent ) return ui.notifications.warn("SAGA.Workshop.needsOwner", { localize: true });
    await reload(this.item.parent, this.item);
    return this.render();
  }

  /** The workshop, for gear a character owns. */
  /** A hazard attacks whoever is targeted, or else selected. */
  static async #useHazard() {
    const { hazardAttack } = await import("../hazards.mjs");
    return hazardAttack(this.item);
  }

  static #openWorkshop() {
    if ( !this.item.parent ) return ui.notifications.warn("SAGA.Workshop.needsOwner", { localize: true });
    return openWorkshop(this.item.parent, this.item);
  }

  /** A new line in one of the lists: "modifiers", "effects", or "effects.2.modifiers". */
  static async #addRow(event, target) {
    const data = this.item.system.toObject();
    const path = target.dataset.list;
    const list = foundry.utils.getProperty(data, path);
    if ( !Array.isArray(list) ) return;
    // What a new line starts as, by the list it joins. The data model fills in the rest.
    const blank = { effects: { label: "", applies: "self", duration: "round" }, conditionalFeats: { feat: "", skill: "" },
      variants: { label: "" }, forms: { label: "" }, alters: { field: "weight", how: "add", value: "" }, comesWith: { name: "", count: 1 }, skills: { skill: "treatInjury", dc: 15, requires: "", text: "", ends: false }, riders: { on: "hit" }, versus: { species: "" }, orders: { label: "", action: "standard", does: "attack" } }[path] ?? { target: "skill.all" };
    list.push(blank);
    return this.#saveList(data, path);
  }

  static async #deleteRow(event, target) {
    const data = this.item.system.toObject();
    const list = foundry.utils.getProperty(data, target.dataset.list);
    if ( !Array.isArray(list) ) return;
    list.splice(Number(target.dataset.index), 1);
    return this.#saveList(data, target.dataset.list);
  }

  /** Write back the whole top-level list a path belongs to ("effects.2.modifiers" is part of "effects"). */
  #saveList(data, path) {
    const root = path.split(".")[0];
    return this.item.update({ [`system.${root}`]: data[root] });
  }

  /**
   * The editor's inputs have a data-path ("modifiers.0.value") and no name, so the form leaves them
   * alone. A change is written here, into the whole list, so no other field of the line is lost.
   * @override
   */
  async _onRender(context, options) {
    await super._onRender(context, options);
    this.#applyPane();
    // A field that holds the name of something else has a search beside it: names are found, not typed from memory.
    addFinders(this.element);
    // The weapon group (or armor) a feat or talent is taken for is picked: one mistyped would do nothing.
    const group = this.element.querySelector("input[name='system.weaponGroup']");
    if ( group && this.isEditable && !group.disabled ) {
      const button = document.createElement("a"), open = async event => {
        event.preventDefault(); event.stopPropagation();
        const got = await pickGroup({ armor: !!this.item.system.rules?.has("armorProficiency"), title: this.item.name, current: group.value });
        if ( (got !== null) && (got !== this.item.system.weaponGroup) ) await this.item.update({ "system.weaponGroup": got });
      };
      group.readOnly = true;
      Object.assign(button, { className: "find-name", tabIndex: 0, innerHTML: '<i class="fa-solid fa-magnifying-glass" inert></i>' });
      button.dataset.find = ""; button.setAttribute("role", "button");
      button.dataset.tooltip = game.i18n.localize("SAGA.Picker.button"); button.setAttribute("aria-label", button.dataset.tooltip);
      for ( const el of [group, button] ) { el.addEventListener("click", open); el.addEventListener("keydown", event => { if ( event.key === "Enter" ) open(event); }); }
      group.after(button);
    }
    for ( const input of this.element.querySelectorAll("[data-path]") ) {
      input.addEventListener("change", event => {
        event.stopPropagation();
        const dtype = input.dataset.dtype;
        let value = input.type === "checkbox" ? input.checked : input.value;
        if ( dtype === "Number" ) value = (("nullable" in input.dataset) && (value === "")) ? null : (Number(value) || 0);
        // A list typed with commas between its entries.
        // A regimen's benefits, one to a line: the DC, a colon, and the benefit from that result up.
        else if ( dtype === "Tiers" ) value = input.value.split("\n").map(line => /^\s*(\d+)\s*[:\u2013-]\s*(.+)$/.exec(line)).filter(Boolean).map(m => {
          // A band may end with the damage it deals, after a bar: "20: Moves a Large object | 4d6".
          // A skill use's band may also name the rules it switches on, and that it is for the trained only:
          // "20: Also those behind walls | rules: perceiveThrough | trained".
          const [words, ...more] = m[2].split("|").map(part => part.trim());
          const ruled = more.find(part => /^rules?\s*[:=]/i.test(part)) ?? "";
          const rules = ruled.replace(/^rules?\s*[:=]/i, "").split(",").map(key => key.trim()).filter(key => SAGA.rules.includes(key));
          const dice = more.find(part => !/^rules?\s*[:=]/i.test(part) && !/^(trained|covered)$/i.test(part) && !/^(rounds|size)\s+\d+$/i.test(part)) ?? "", given = key => Number(more.map(part => new RegExp(`^${key}\\s+(\\d+)$`, "i").exec(part)).find(Boolean)?.[1] ?? 0);
          // A maneuver's result may end with its numbers: "20: Attack at once | attack 1 | dice 2 | damage 3d10x2".
          if ( this.item.type === "maneuver" ) return { dc: Number(m[1]), text: words, ...Object.fromEntries(more.map(part => /^(attack|dice|check|speed|shield|handling|damage|gives)\s+(\S+)$/i.exec(part)).filter(x => x && ((x[1].toLowerCase() !== "gives") || ["swift", "move", "standard"].includes(x[2].toLowerCase()))).map(x => [x[1].toLowerCase(), (x[1].toLowerCase() === "gives") ? x[2].toLowerCase() : (x[1].toLowerCase() === "damage") ? x[2] : (Number(x[2]) || 0)])) };
          return { dc: Number(m[1]), text: words, damage: dice, rules, rounds: given("rounds"), size: given("size"), trained: more.some(part => /^trained$/i.test(part)), ...((this.item.type === "skillUse") ? { covered: more.some(part => /^covered$/i.test(part)) } : {}) };
        }).sort((a, b) => a.dc - b.dc);
        // A class's features, one to a line: the class level, a colon, the name, a dash, the rule.
        else if ( dtype === "Features" ) value = parseFeatures(input.value);
        else if ( dtype === "Goods" ) value = parseGoods(input.value, SAGA.availabilities);
        // A skill use's tables, one row to a line: "Unfriendly: 30", "Target is hostile: -10", "Bribe doubled: -10 dc".
        else if ( dtype === "Rows" ) value = parseRows(input.value, input.dataset.rows);
        else if ( dtype === "List" ) value = input.value.split(",").map(text => text.trim()).filter(Boolean);
        // A number that may be left empty, meaning "not set".
        else if ( dtype === "NumberOrNone" ) value = input.value === "" ? null : Number(input.value);
        // One member of a list kept as a set: ticked adds it, unticked takes it out.
        if ( dtype === "Member" ) {
          const data = this.item.system.toObject();
          const list = new Set(foundry.utils.getProperty(data, input.dataset.path) ?? []);
          if ( input.checked ) list.add(input.dataset.member); else list.delete(input.dataset.member);
          foundry.utils.setProperty(data, input.dataset.path, [...list]);
          return this.#saveList(data, input.dataset.path);
        }
        // "Only against whoever applied this" is stored as the word the effect engine looks for.
        else if ( dtype === "Versus" ) value = value ? "source" : "";
        else if ( dtype === "VersusNot" ) value = value ? "notSource" : "";
        // A tick box that stands for one fixed word in the data.
        else if ( dtype === "Word" ) value = value ? input.dataset.word : "";
        const data = this.item.system.toObject();
        foundry.utils.setProperty(data, input.dataset.path, value);
        this.#saveList(data, input.dataset.path);
      });
    }
  }

  /** One line of the modifier editor. */
  #modifierRow(m, index, list, labelFor, inEffect = false) {
    const E = (key, data) => data ? game.i18n.format(`SAGA.Edit.${key}`, data) : game.i18n.localize(`SAGA.Edit.${key}`);
    const kind = inEffect ? "" : (m.kind ?? "");
    return {
      m: { ...m, versus: !!m.versus && (m.versus !== "notSource"), versusNot: m.versus === "notSource", noStrength: m.special === "noStrength" }, index, list, path: `${list}.${index}`, inEffect,
      onSkill: (m.target ?? "").startsWith("skill.") && !kind,
      // Any line on a skill may be for one use of it: a bonus, a reroll, taking 10.
      skillTarget: (m.target ?? "").startsWith("skill.") && !inEffect,
      // What it is tied to: circumstances of the attack, and states of the character.
      whenList: inEffect ? null : SAGA.modifierWhen.map(key => ({ key, label: game.i18n.localize(`SAGA.When.${key}`), on: [...(m.when ?? [])].includes(key) })),
      stateList: inEffect ? null : SAGA.wielderStates.map(key => ({ key, label: game.i18n.localize(`SAGA.State.${key}`), on: [...(m.state ?? [])].includes(key) })),
      unlessList: inEffect ? null : SAGA.modifierWhen.map(key => ({ key, label: game.i18n.localize(`SAGA.When.${key}`), on: [...(m.unless ?? [])].includes(key) })),
      anyList: inEffect ? null : SAGA.modifierWhen.map(key => ({ key, label: game.i18n.localize(`SAGA.When.${key}`), on: [...(m.whenAny ?? [])].includes(key) })),
      stateAnyList: inEffect ? null : SAGA.wielderStates.map(key => ({ key, label: game.i18n.localize(`SAGA.State.${key}`), on: [...(m.stateAny ?? [])].includes(key) })),
      craftList: inEffect ? null : ["@chosen", ...Object.keys(SAGA.vehicleKinds)].map(key => ({ key, label: game.i18n.localize((key === "@chosen") ? "SAGA.Edit.chosenKind" : `SAGA.Vehicle.kinds.${key}`), on: [...(m.vehicleKinds ?? [])].includes(key) })),
      weaponNamesText: [...(m.weaponNames ?? [])].join(", "),
      notGroupsText: [...(m.notGroups ?? [])].join(", "),
      onlyForText: [...(m.onlyFor ?? [])].join(", "),
      extraFields: inEffect ? null : fieldRows(MODIFIER_FIELDS, m, `${list}.${index}`),
      targetClassesText: [...(m.targetClasses ?? [])].join(", "),
      targetIsText: [...(m.targetIs ?? [])].join(", "),
      kindList: (inEffect || !(m.target ?? "").startsWith("defense.")) ? null : SAGA.effectKinds.map(key => ({ key, label: game.i18n.localize(`SAGA.EffectKind.${key}`), on: [...(m.versusKinds ?? [])].includes(key) })),
      isWiden: ["widen", "dieUp"].includes(kind), isNumbered: ["asTwenty", "fixed", "quicker"].includes(kind),
      tied: [...(m.when ?? []), ...(m.state ?? []), ...(m.unless ?? []), ...(m.whenAny ?? []), ...(m.stateAny ?? []), ...(m.weaponNames ?? []), ...(m.notGroups ?? []), ...(m.targetClasses ?? []), ...(m.targetIs ?? [])].length + (m.targetDegree ? 1 : 0) + (m.within ? 1 : 0) + (m.ability ? 1 : 0) + (m.rider ? 1 : 0),
      onDamage: (m.target ?? "").startsWith("damage."),
      // Damage reduction: which damage types get past it.
      againstTagsText: [...(m.againstTags ?? [])].join(", "),
      bypassTypes: (m.target === "dr") ? SAGA.damageTypes.map(type => ({ type, label: game.i18n.localize(`SAGA.DamageType.${type}`), on: [...(m.bypass ?? [])].includes(type) })) : null,
      againstTypes: (m.target === "dr") ? SAGA.damageTypes.map(type => ({ type, label: game.i18n.localize(`SAGA.DamageType.${type}`), on: [...(m.against ?? [])].includes(type) })) : null,
      isPlain: !kind, isReroll: kind === "reroll", hasKeep: ["reroll", "rollTwice"].includes(kind), isMinDie: kind === "minDie",
      counted: !!m.per && (m.per !== "item"),
      // In plain words, what this line does.
      says: [describeModifier(m, labelFor), ...(inEffect ? [] : modifierTags(m.condition ? m : { ...m, kind: "", per: "" }, E))].filter(Boolean).join(" \u00b7 ")
        + ((m.condition && [...(m.when ?? [])].length) ? ` \u00b7 ${E("saysWhen")} ${[...m.when].map(key => game.i18n.localize(`SAGA.When.${key}`)).join(", ")}` : "")
        + ((m.condition && [...(m.state ?? [])].length) ? ` \u00b7 ${E("saysState")} ${[...m.state].map(key => game.i18n.localize(`SAGA.State.${key}`)).join(", ")}` : "")
        + (m.confirm ? ` \u00b7 ${E("saysConfirm")}` : "")
        + ((!kind && !inEffect && !m.condition && !m.group && !m.on && ![...(m.when ?? [])].length && !m.confirm) ? ` \u00b7 ${E("saysAlways")}` : "")
        + ((!kind && !inEffect && m.condition && !m.on && ![...(m.when ?? [])].length && !m.confirm) ? ` \u00b7 ${E(m.value || m.formula ? "saysTick" : "saysNote")}` : "")
        + ((!kind && !inEffect && [...(m.when ?? [])].length && !m.confirm) ? ` \u00b7 ${E("saysAuto")}` : "")
    };
  }

  static PARTS = {
    sheet: { template: "systems/saga-edition/templates/item-sheet.hbs", scrollable: [""] }
  };

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const item = this.item;
    const system = item.system;

    context.item = item;
    context.suitTrack = trackOf(item);
    context.typeLabel = `TYPES.Item.${item.type}`;
    // Play state is flipped on the character sheet. A choice field shows only on items that use it.
    const modifiers = system.modifiers ?? [];
    const hidden = new Set(["description", "modifiers", "effects", "used", "usedCount", "active", "equipped", "spent", "loaded"]);
    if ( !system.limit ) hidden.add("maxUses");
    // A destiny is not used like a talent: its play state is on the character's destiny card.
    if ( item.type === "destiny" ) for ( const name of ["grantsFeats", "requirements", "repeatable", "limit", "maxUses", "activatable", "action", "actionTimes", "weaponGroup", "chosenDefense"] ) hidden.add(name);
    context.isDestiny = item.type === "destiny";
    context.featuresText = (item.type === "class") ? featuresText(system.features) : null;
    hidden.add("features");
    context.goodsText = (item.type === "class") ? goodsText(system.goods) : null;
    hidden.add("goods");
    // A class that is not a prestige class has none of a prestige class's conditions.
    if ( (item.type === "class") && !system.prestige ) for ( const name of ["minLevel", "minBab", "needSkills", "needFeats", "needTalents", "needTalentTrees", "needForceTalents", "needTalentNames", "needSystems", "needTradition", "needTechniques", "needPowers", "needDarkSideWis", "needDroid", "needSpecies", "needSpecial", "needOrgTypes", "needBuiltLightsaber"] ) hidden.add(name);
    context.useRows = (item.type === "skillUse") ? { dcs: rowsText(system.dcs, "dcs"), adjust: rowsText(system.adjust, "adjust"), fails: rowsText(system.fails, "fails") } : null;
    for ( const name of ["dcs", "adjust", "tiers", "fails"] ) hidden.add(name);
    if ( item.type === "skillUse" ) hidden.add("actionTimes");
    context.isManeuver = item.type === "maneuver";
    context.tiersText = ["forceRegimen", "forcePower", "skillUse", "maneuver"].includes(item.type) ? (system.tiers ?? []).map(tier => `${tier.dc}: ${tier.text}${(item.type === "maneuver") ? ["attack", "dice", "check", "speed", "shield", "handling", "damage", "gives"].filter(key => tier[key]).map(key => ` | ${key} ${tier[key]}`).join("") : `${tier.damage ? ` | ${tier.damage}` : ""}${tier.rounds ? ` | rounds ${tier.rounds}` : ""}${tier.size ? ` | size ${tier.size}` : ""}`}${[...(tier.rules ?? [])].length ? ` | rules: ${[...tier.rules].join(", ")}` : ""}${tier.trained ? " | trained" : ""}${tier.covered ? " | covered" : ""}`).join("\n") : null;
    context.tiersHint = (item.type === "maneuver") ? "SAGA.Maneuver.tiersHint" : (item.type === "forcePower") ? "SAGA.ForcePower.tiersHint" : (item.type === "skillUse") ? "SAGA.SkillUse.tiersHint" : "SAGA.ForceLore.tiersHint";
    context.tiersLabel = (item.type === "maneuver") ? "SAGA.Maneuver.tiers" : (item.type === "forcePower") ? "SAGA.ForcePower.tiers" : (item.type === "skillUse") ? "SAGA.SkillUse.tiers" : "SAGA.Item.RegimenTiers";
    if ( item.type === "forcePower" ) for ( const name of ["grantsFeats", "repeatable", "maxUses", "weaponGroup", "chosenDefense", "chosenSkill", "requirements", "limit", "activatable"] ) hidden.add(name);
    if ( !system.action ) hidden.add("actionTimes");
    // Where a thing is and what it is stowed in are set from the character sheet.
    hidden.add("container").add("forms").add("form").add("madeBy").add("madeByName");
    // Play state set from the character sheet, and what the sheet's header and the workshop show.
    // A hazard takes an action, and has what a creature's own use of it needs, only when a creature owns it.
    if ( (item.type === "hazard") && !item.parent ) for ( const name of ["action", "actionTimes", "limit", "reach", "aura", "who", "onDamage", "sizeUpTo", "needsSight", "range"] ) hidden.add(name);
    if ( (item.type === "hazard") && !system.explosive ) for ( const name of ["senses", "reactsTo", "sparesSetter", "commandAction", "beam", "programDc", "fuse", "placeBonus", "fixesTo", "fixesFrom", "hitsFixed", "drOnlyFixed", "linkDc", "ownDc"] ) hidden.add(name);
    // (Only a mine has a trigger of its own.)
    if ( (item.type === "hazard") && (system.explosive !== "mine") ) hidden.add("ownDc");
    // (Only among the explosives is there a timer or a trigger.)
    if ( !system.detonator && (system.category !== "Explosives") ) hidden.add("detonator");
    hidden.add("used");
    if ( item.type === "hazard" ) hidden.add("riders").add("variants").add("versus");
    hidden.add("skills").add("mountOn").add("stunOn").add("autofireOn").add("nickname").add("history").add("pendingStrip").add("alters");
    if ( system.carry !== "held" ) hidden.add("hands");
    if ( !system.isContainer ) hidden.add("capacity");
    if ( item.type === "equipment" ) {
      if ( !system.isContainer ) hidden.add("slots");
      if ( !system.isContainer || !(system.slots > 0) ) hidden.add("slotWeight").add("slotTiny");
      hidden.add("comesWith");
      if ( system.isContainer && this.isEditable ) context.comesWithRows = (system.comesWith ?? []).map((c, i) => ({ c, index: i, path: `comesWith.${i}` }));
    }
    if ( (item.type === "weapon") && !system.lightsaber ) for ( const key of ["buildDc", "buildCost"] ) hidden.add(key);
    if ( (item.type === "upgrade") && (system.shelf !== "lightsaber") ) for ( const key of ["buildDcAdd", "growDc"] ) hidden.add(key);
    // (Only what holds data can hold a clearance.)
    if ( !system.clearance && (system.category !== "Computers and Storage") ) hidden.add("clearance");
    // A weapon's count shows only on one carried by the handful.
    if ( (item.type === "weapon") && !system.stackable ) hidden.add("quantity");
    if ( !system.shieldRating ) hidden.add("shieldCurrent").add("charges").add("chargesLeft");
    if ( !system.area ) hidden.add("areaRadius");
    if ( item.type === "weapon" ) { if ( !system.area ) hidden.add("leavesCloud"); if ( !system.area || !system.leavesCloud ) hidden.add("leavesRounds").add("leavesTurn").add("leavesHazard"); }
    if ( system.area !== "cord" ) hidden.add("areaLength");
    if ( item.type === "weapon" ) {
      if ( !system.ranged ) for ( const name of ["range", "ranges", "accuracy", "arc", "single", "autofire"] ) hidden.add(name);
      if ( !system.damageTypeMode ) hidden.add("damageTypeAlt");
      if ( system.ranged ) for ( const name of ["damage2", "thrown", "reach"] ) hidden.add(name);
      if ( !system.stun ) hidden.add("stunDamage").add("stunRange");
      if ( !system.asLightsaber ) hidden.add("blockOnly");
      for ( const name of system.ranged ? ["asLightsaber"] : ["noDeflect", "oneShot"] ) hidden.add(name);
    }
    // A class is not something you use.
    if ( item.type === "class" ) hidden.add("action").add("actionTimes");
    if ( !modifiers.some(m => m.group === "@chosen") && !(system.effects ?? []).some(e => e.triggerGroup === "@chosen") && !(system.conditionalFeats ?? []).some(c => c.chosenNeeds) ) hidden.add("weaponGroup");
    if ( !modifiers.some(m => m.target === "defense.@chosen") ) hidden.add("chosenDefense");
    if ( !modifiers.some(m => m.target === "skill.@chosen") && !system.rules?.has("skillFocus") && !(system.effects ?? []).some(e => [...(e.triggerTags ?? [])].includes("@chosen")) ) hidden.add("chosenSkill");
    if ( !modifiers.some(m => [...(m.vehicleKinds ?? [])].includes("@chosen")) ) hidden.add("chosenVehicle");
    if ( !system.rules?.has("superiorTech") ) hidden.add("chosenGear");
    const says = JSON.stringify([...modifiers, ...(system.effects ?? [])], (key, v) => (v instanceof Set) ? [...v] : v);
    if ( !modifiers.some(m => m.targetDegree) ) hidden.add("chosenDegree");
    if ( !modifiers.some(m => [...(m.when ?? []), ...(m.whenAny ?? [])].some(k => ["withChosen", "usingChosen"].includes(k))) ) hidden.add("chosenItem");
    if ( !modifiers.some(m => [...(m.when ?? [])].some(k => ["leansWell", "leansIll"].includes(k))) || !game.user.isGM ) hidden.add("leaning");
    if ( item.type === "vehicleSystem" ) {
      const measured = modifiers.some(m => [...(m.when ?? [])].some(k => ["fittedHere", "strangerHere"].includes(k)));
      if ( !measured ) hidden.add("fittedFor");
      if ( system.category !== "weapon" ) hidden.add("mounts");
      if ( system.category === "weapon" ) hidden.add("checkpoints").add("transponder");
      if ( system.transponder !== "disguised" ) hidden.add("forgedAs").add("forgedTotal");
    }
    if ( system.rules?.has("inbornResilience") ) hidden.delete("chosenDefense"); else hidden.add("givesUpDefense");
    if ( !system.rules?.has("dropsDescriptor") && !says.includes("@chosenPower") ) hidden.add("chosenPower");
    if ( system.rules?.has("skillSwap") ) hidden.delete("chosenSkill"); else hidden.add("givesUpSkill");
    if ( !["talent", "feat"].includes(item.type) ) hidden.add("addsClassSkills").add("givesWeapons");
    if ( !["armor", "equipment", "weapon"].includes(item.type) ) hidden.add("givesGear");
    if ( system.rules?.has("weaponProficiency") || system.rules?.has("stopsWithdrawal") || system.rules?.has("tripleCrit") ) hidden.delete("weaponGroup");
    hidden.add("holocron");
    if ( item.type === "destiny" ) hidden.add("heirloom");
    // What makes a thing an heirloom is the GM's to say, and whose it was is asked of one that is.
    if ( !system.heirloom ) hidden.add("heirloomOf");
    if ( !system.heirloom && (!game.user.isGM || !SAGA.options?.heirloomItems) ) hidden.add("heirloom");
    hidden.add("orders").add("lit").add("attunedTo");
    if ( !item.parent || !ratingOf(item) ) hidden.add("licence");
    // A credit chip's own fields (whose it is, is chosen in its window).
    hidden.add("creditsFor").add("creditsForName");
    if ( !system.holdsCredits ) hidden.add("credits").add("creditsMost").add("creditsLocked").add("creditsWill");
    if ( !system.holdsCredits && !game.user.isGM ) hidden.add("holdsCredits");
    // A blade's colour, for lightsabers and what goes into them.
    if ( (item.type === "weapon") ? !system.lightsaber : (system.shelf !== "lightsaber") ) hidden.add("bladeColor").add("bladeGlow");
    if ( this.isEditable && (item.type === "talent") ) {
      const L = key => game.i18n.localize(key);
      context.orderLists = true;
      context.orderRows = (system.orders ?? []).map((o, i) => ({ o, index: i, path: `orders.${i}` }));
      context.orderChoices = { does: Object.fromEntries(["attack", "move", "check"].map(k => [k, L(`SAGA.Follower.does.${k}`)])), who: Object.fromEntries(["one", "all"].map(k => [k, L(`SAGA.Follower.who.${k}`)])),
        actions: Object.fromEntries(SAGA.actions.map(k => [k, L(`SAGA.Action.${k || "none"}`)])), skills: { "": L("SAGA.Edit.noSkill"), ...Object.fromEntries(Object.keys(SAGA.skills).map(k => [k, L(`SAGA.Skill.${k}`)])) } };
    }
    hidden.add("conditionalFeats").add("variants").add("variant");
    // A vehicle system shows the fields of what it is: a weapon's, a shield's, armor's.
    if ( ["unleashed", "forceTechnique", "forceSecret", "forceRegimen", "forceTradition"].includes(item.type) ) for ( const name of ["grantsFeats", "repeatable", "maxUses", "weaponGroup", "chosenDefense", "chosenSkill", ...(item.type === "forceTradition" ? [] : ["requirements"])] ) hidden.add(name);
    hidden.add("tiers");
    if ( (item.type === "upgrade") && (system.kind !== "armor") ) hidden.add("helmet");
    if ( item.type === "upgrade" ) for ( const name of ["grantsFeats", "repeatable", "maxUses", "weaponGroup", "chosenDefense", "chosenSkill", "requirements", "fittedTo", ...(system.kind === "armor" ? [] : ["shieldRating"])] ) hidden.add(name);
    if ( item.type === "maneuver" ) for ( const name of ["grantsFeats", "requirements", "repeatable", "limit", "maxUses", "weaponGroup", "chosenDefense", "chosenSkill", "activatable"] ) hidden.add(name);
    if ( item.type === "vehicleSystem" ) {
      for ( const name of ["grantsFeats", "requirements", "repeatable", "limit", "maxUses", "action", "actionTimes", "weaponGroup", "chosenDefense", "chosenSkill", "activatable"] ) hidden.add(name);
      hidden.add("fittedTo").add("autofireOn").add("linkOff");
      // An upgrade of a weapon shows what it does to one; a weapon, what it is.
      const REFIT = ["fits", "autofireFor", "addsDice", "costTimes"];
      if ( system.category !== "weapon" ) for ( const name of ["refit", "weaponKind", "builtIn", "shotsEach", "linkAdds", "linkCounted", ...REFIT] ) hidden.add(name);
      else if ( system.refit ) for ( const name of ["station", "damage", "multiplier", "damageType", "ion", "attackBonus", "damageBonus", "range", "rangesCharacter", "rangesStarship", "autofire", "autofireOnly", "area", "areaRadius", "battery", "pointDefense", "guided", "group", "tractor", "wearsShield", "ammoType", "ammoCapacity", "ammoLeft", "weaponKind", "builtIn", "linkAdds", "linkCounted", "quantity"] ) hidden.add(name);
      if ( !system.linkAdds ) hidden.add("linkCounted");
      else { for ( const name of REFIT ) hidden.add(name); if ( system.damage ) hidden.add("refit"); if ( !(system.ammoCapacity > 0) ) hidden.add("shotsEach"); }
      if ( system.category !== "weapon" ) for ( const name of ["station", "damage", "multiplier", "damageType", "ion", "attackBonus", "damageBonus", "range", "rangesCharacter", "rangesStarship", "autofire", "autofireOnly", "area", "areaRadius", "battery", "pointDefense", "guided", "group", "tractor", "wearsShield", "ammoType", "ammoCapacity", "ammoLeft"] ) hidden.add(name);
      // What only some systems do shows where it could be so: on a weapon, a tractor beam, a shield generator, a drive.
      if ( system.category !== "weapon" ) for ( const name of ["shieldPierce", "shieldWear", "halfPastShield", "neverAutofire"] ) hidden.add(name);
      if ( !system.tractor ) for ( const name of ["grappleHalf", "grappleHold"] ) hidden.add(name);
      if ( system.category !== "shield" ) hidden.add("rechargeMore");
      if ( ["weapon", "shield", "tactic"].includes(system.category) ) for ( const name of ["slightTarget", "speedMost"] ) hidden.add(name);
      if ( system.category !== "tactic" ) hidden.add("aura");
      else for ( const name of ["quantity", "cost", "costBase", "costBySize", "emplacementPoints", "stock", "availability"] ) hidden.add(name);
      if ( system.category !== "hyperdrive" ) hidden.add("hyperdriveClass");
      if ( system.category !== "engine" ) hidden.add("driveSpeed");
      if ( system.category !== "other" ) for ( const name of ["cargoAdds", "hidesShare", "hidesKg", "jettison"] ) hidden.add(name);
      if ( system.category !== "shield" ) hidden.add("shieldRating");
      if ( system.category !== "armor" ) hidden.add("armorBonus");
      if ( (system.category === "weapon") && !system.autofire ) hidden.add("autofireOnly");
      if ( (system.category === "weapon") && !(system.ammoCapacity > 0) ) hidden.add("ammoLeft");
    }
    // A feat whose rule needs a choice typed on it.
    if ( ["weaponProficiency", "armorProficiency"].some(rule => system.rules?.has(rule)) ) hidden.delete("weaponGroup");
    // A species with alternative ability modifiers: one select to choose between them.
    const signed = n => `${n > 0 ? "+" : "\u2212"}${Math.abs(n)}`;
    context.variants = ((item.type === "species") ? system.variants ?? [] : []).map(v => ({
      label: v.label, selected: v.label === system.variant,
      text: `${v.label} (${Object.entries(v.abilities).filter(([, n]) => n).map(([key, n]) => `${signed(n)} ${game.i18n.localize(`SAGA.AbilityAbbr.${key}`)}`).join(", ")})`
    }));
    if ( item.type === "species" ) for ( const name of ["repeatable", "requirements"] ) hidden.add(name);
    if ( (item.type === "trait") && !system.template?.kind ) hidden.add("template");
    const labelFor = target => {
      const [kind, key] = target.split(".");
      if ( key === "@chosen" ) return game.i18n.localize(kind === "skill" ? "SAGA.Item.ChosenSkill" : "SAGA.Item.ChosenDefense");
      if ( ["@skill", "@picked"].includes(key) ) return game.i18n.localize(`SAGA.Words.skillOf.${key.slice(1)}`);
      if ( kind === "score" ) return game.i18n.format("SAGA.Edit.score", { ability: game.i18n.localize(SAGA.abilities[key]) });
      const map = { skill: "SAGA.Skill", defense: "SAGA.Defense", ability: "SAGA.Ability" };
      if ( map[kind] && (key !== "all") ) return game.i18n.localize(`${map[kind]}.${key}`);
      return game.i18n.localize(`SAGA.Target.${SAGA.targetWords[target] ?? target}`);
    };
    const alterWords = a => game.i18n.format(`SAGA.Upgrade.alter.says.${a.how}`, { field: game.i18n.localize(`SAGA.Upgrade.alter.field.${a.field}`), value: ((a.field === "availability") && RATINGS.includes(a.value)) ? game.i18n.localize(`SAGA.Availability.${a.value}`) : a.value }) + (a.on ? ` (${game.i18n.localize(["melee", "ranged"].includes(a.on) ? `SAGA.Upgrade.way.${a.on}` : `SAGA.DamageType.${a.on}`)})` : "");
    if ( item.type === "upgrade" ) {
      const A = SAGA.upgrades.alter, kinds = (system.kind === "universal") ? ["weapon", "armor", "equipment"] : [system.kind];
      const fields = [...new Set(kinds.flatMap(k => A.fields[k] ?? []))];
      context.alterRows = (system.alters ?? []).map((a, i) => ({ a, index: i, path: `alters.${i}`, ratings: (a.field === "availability") ? { ...(RATINGS.includes(a.value) ? {} : { [a.value]: a.value }), ...Object.fromEntries(RATINGS.map(key => [key, game.i18n.localize(`SAGA.Availability.${key}`)])) } : null }));
      context.alterFields = Object.fromEntries([...new Set([...fields, ...(system.alters ?? []).map(a => a.field)])].map(key => [key, game.i18n.localize(`SAGA.Upgrade.alter.field.${key}`)]));
      context.alterHows = Object.fromEntries(A.hows.map(key => [key, game.i18n.localize(`SAGA.Upgrade.alter.how.${key}`)]));
      context.alterOns = { "": game.i18n.localize("SAGA.Upgrade.way.any"), melee: game.i18n.localize("SAGA.Upgrade.way.melee"), ranged: game.i18n.localize("SAGA.Upgrade.way.ranged"), ...Object.fromEntries(SAGA.damageTypes.map(key => [key, game.i18n.localize(`SAGA.DamageType.${key}`)])) };
      context.canAlter = this.isEditable;
    }
    if ( item.type === "hazard" ) {
      context.isHazard = true;
      context.hazardRows = (system.skills ?? []).map((s, i) => ({ s, index: i, path: `skills.${i}`, helpsWith: [...(s.helpsWith ?? [])].join(", ") }));
      context.hazardActions = Object.fromEntries(SAGA.actions.map(key => [key, key ? game.i18n.localize(`SAGA.Action.${key}`) : game.i18n.localize("SAGA.Hazard.skillNoAction")]));
      context.hazardWho = Object.fromEntries(["", "allies", "all", "one"].map(key => [key, game.i18n.localize(`SAGA.Hazard.skillWho.${key || "self"}`)]));
      context.hazardStays = Object.fromEntries(["", "round", "next", "hour"].map(key => [key, game.i18n.localize(`SAGA.Hazard.skillStays.${key || "this"}`)]));
      context.hazardCuts = Object.fromEntries(SAGA.hazardCuts.map(key => [key, game.i18n.localize(`SAGA.Hazard.skillCuts.${key || "none"}`)]));
      context.hazardStations = { "": game.i18n.localize("SAGA.Hazard.skillStationNone"), ...Object.fromEntries(SAGA.crewRoles.map(key => [key, game.i18n.localize(`SAGA.Vehicle.roles.${key}`)])) };
      context.hazardSkills = Object.fromEntries([...Object.keys(SAGA.skills), "strength"].map(key => [key, game.i18n.localize(`SAGA.Skill.${key}`)]));
      context.canHazard = this.isEditable;
      // What else it does, the ways it can come, and what it is to creatures of a kind: a line each.
      const words = list => [...(list ?? [])].join(", ");
      context.hazardRiders = (system.riders ?? []).map((r, i) => ({ r, index: i, path: `riders.${i}`, statuses: words(r.statuses), blocks: words(r.blocksActions), rules: words(r.rules) }));
      context.variantActions = { "": "SAGA.Hazard.variantActionPlain", swift: "SAGA.Action.swift", move: "SAGA.Action.move", standard: "SAGA.Action.standard", fullRound: "SAGA.Action.fullRound" };
      context.hazardVariants = (system.variants ?? []).map((v, i) => ({ v, index: i, path: `variants.${i}` }));
      context.hazardVersus = (system.versus ?? []).map((v, i) => ({ v, index: i, path: `versus.${i}` }));
      context.riderOn = Object.fromEntries(["hit", "miss", "margin", "always", "damaged", "bottom", "zero", "hits", "said"].map(key => [key, game.i18n.localize(`SAGA.Hazard.riderOn.${key}`)]));
      context.moveWays = { "": game.i18n.localize("SAGA.Hazard.moveWay.point"), random: game.i18n.localize("SAGA.Hazard.moveWay.random"), flow: game.i18n.localize("SAGA.Hazard.moveWay.flow") };
    }
    context.automation = [
      ...((item.type === "hazard") ? (system.skills ?? []).map(s => game.i18n.format("SAGA.Hazard.skillLine", { skill: game.i18n.localize(`SAGA.Skill.${s.skill}`), dc: s.dc, text: s.text, requires: s.requires ? ` (${s.requires})` : "" })) : []),
      ...((item.type === "upgrade") ? (system.alters ?? []).map(alterWords) : []),
      ...((item.type === "talent") ? (system.orders ?? []).map(o => game.i18n.format("SAGA.Follower.orderLine", { name: o.label || item.name, action: game.i18n.localize(`SAGA.Action.${o.action || "none"}`), does: game.i18n.localize(`SAGA.Follower.does.${o.does}`) })) : []),
      // A feat held under conditions: each of them in words.
      ...(system.conditionalFeats ?? []).filter(c => c.feat).map(c => game.i18n.format("SAGA.Species.conditionalFeat", { feat: c.feat, terms: [
        c.skill ? game.i18n.format("SAGA.Species.whenTrained", { skill: game.i18n.localize(`SAGA.Skill.${c.skill}`) }) : "",
        c.needsFeat ? game.i18n.format("SAGA.Species.whenFeat", { feat: c.needsFeat }) : "",
        c.ability ? game.i18n.format("SAGA.Species.whenAbility", { ability: game.i18n.localize(`SAGA.AbilityAbbr.${c.ability}`), score: c.atLeast }) : "",
        c.bab ? game.i18n.format("SAGA.Species.whenBab", { bab: c.bab }) : ""].filter(Boolean).join(", ") || game.i18n.localize("SAGA.Species.always") })),
      ...[...(system.featChoices ?? [])].map(text => game.i18n.format("SAGA.Species.featChoiceLine", { feats: text.split("|").map(t => t.trim()).filter(Boolean).join(" / ") })),
      ...[...(system.rules ?? [])].map(rule => game.i18n.localize(`SAGA.Rule.${rule}`)),
      ...[...(system.immune ?? [])].map(key => game.i18n.format("SAGA.Immune.gives", { what: game.i18n.localize(`SAGA.Immune.name.${key}`) })),
      ...modifiers.map(m => { const said = describeModifier(m, labelFor), tied = tiedWords(item, m); return said ? said + tied : tied ? labelFor(m.target) + tied : ""; }),
      ...(system.effects ?? []).map(effect => {
        if ( effect.addTo ) {
          const parts = [...effect.modifiers.map(m => describeModifier(m, labelFor)), sourceWords(effect.text, item)].filter(Boolean);
          return `${game.i18n.format("SAGA.Effect.addsTo", { name: effect.addTo })}: ${parts.join("; ")}`;
        }
        const parts = [
          effect.steps ? game.i18n.format(`SAGA.Words.steps${effect.steps > 0 ? "Up" : "Down"}${Math.abs(effect.steps) === 1 ? "One" : ""}`, { n: Math.abs(effect.steps) }) : "",
          ...effect.modifiers.map(m => describeModifier(m, labelFor)),
          sourceWords(effect.text, item)
        ].filter(Boolean);
        // One that comes with a result of the check is said by its DC, not as a button; and what only marks which result it was lasts for nothing.
        const label = effect.label || game.i18n.localize("SAGA.Effect.use"), moment = (item.type === "forcePower") && !parts.length && (effect.duration === "manual");
        const named = (effect.atResult > 1) ? (/^DC\s*\d/.test(label) ? label : game.i18n.format("SAGA.Words.fromDc", { dc: effect.atResult, line: label })) : `${game.i18n.localize("SAGA.Effect.button")} "${label}"`;
        const head = moment ? named : `${named} \u2013 ${game.i18n.localize(`SAGA.Effect.applies.${effect.applies}`)}, ${game.i18n.localize(`SAGA.Effect.duration.${effect.duration}`)}`;
        // What something sets off says what that is, and has no button on the sheet.
        if ( effect.trigger ) return [`${game.i18n.localize(`SAGA.Trigger.on.${effect.trigger}`)}: ${effect.label || item.name}`, ...parts].join("; ");
        return parts.length ? `${head}: ${parts.join("; ")}` : head;
      })
    ].filter(Boolean);
    // The editor for modifiers and effects, on every item that can have them.
    context.editable = this.isEditable && ("modifiers" in system.schema.fields);
    context.hasEffects = "effects" in system.schema.fields;
    context.isClass = item.type === "class";
    if ( context.editable ) {
      const L = key => game.i18n.localize(key);
      const E = key => L(`SAGA.Edit.${key}`);
      const targets = {};
      for ( const t of SAGA.modifierTargets ) targets[t] = labelFor(t);
      for ( const key of ["reflex", "fortitude", "will"] ) targets[`defense.${key}`] = labelFor(`defense.${key}`);
      for ( const key of Object.keys(SAGA.skills) ) targets[`skill.${key}`] = labelFor(`skill.${key}`);
      for ( const key of Object.keys(SAGA.abilities) ) targets[`ability.${key}`] = `${labelFor(`ability.${key}`)} ${E("check")}`;
      for ( const key of Object.keys(SAGA.abilities) ) targets[`score.${key}`] = labelFor(`score.${key}`);
      context.choices = {
        skills: { "": E("noSkill"), ...Object.fromEntries(Object.keys(SAGA.skills).map(key => [key, L(`SAGA.Skill.${key}`)])) },
        skillUses: { "": E("anyUse"), ...useChoices(), ...Object.fromEntries(Object.keys(SAGA.shop.licences).map(k => [`licence-${k}`, L(`SAGA.Licence.use.${k}`)])) },
        targets,
        kinds: Object.fromEntries(SAGA.modifierKinds.map(k => [k, E(`kinds.${k || "plain"}`)])),
        keeps: Object.fromEntries(SAGA.keepChoices.map(k => [k, E(`keeps.${k}`)])),
        periods: Object.fromEntries(SAGA.usePeriods.map(k => [k, E(`periods.${k || "none"}`)])),
        types: { "": E("untyped"), ...Object.fromEntries(SAGA.bonusTypes.map(t => [t, t])) },
        perAlly: { "": E("perAllyNone"), allyNearTarget: L("SAGA.When.allyNearTarget"), allyAdjacent: L("SAGA.When.allyAdjacent"), followerArmed: L("SAGA.When.followerArmed"), targetDamagedByAlly: L("SAGA.When.targetDamagedByAlly") },
        abilities: { "": L("SAGA.Edit.anyScore"), ...Object.fromEntries(Object.entries(SAGA.abilities).map(([key, label]) => [key, L(label)])) },
        actions: Object.fromEntries(SAGA.actions.map(k => [k, L(`SAGA.Action.${k || "none"}`)])),
        triggers: { "": E("triggers.none"), crit: E("triggers.crit"), natural20: E("triggers.natural20"), natural19: E("triggers.natural19"), natural1: E("triggers.natural1") },
        applies: Object.fromEntries(["self", "allies", "target", "enemies"].map(k => [k, L(`SAGA.Effect.applies.${k}`)])),
        endsOn: { "": L("SAGA.Edit.endsOnNever"), attack: L("SAGA.Edit.endsOnAttack"), attackAction: L("SAGA.Edit.endsOnAttackAction"), damage: L("SAGA.Edit.endsOnDamage"), check: L("SAGA.Edit.endsOnCheck"), attackOrCheck: L("SAGA.Edit.endsOnEither") },
        usesPer: { encounter: L("SAGA.Limit.encounter"), day: L("SAGA.Limit.day"), round: E("periods.round"), turn: E("periods.turn") },
        effectTriggers: Object.fromEntries(SAGA.effectTriggers.map(k => [k, L(`SAGA.Trigger.on.${k || "none"}`)])),
        grants: Object.fromEntries(SAGA.effectGrants.map(k => [k, L(`SAGA.Trigger.to.${k || "none"}`)])),
        regains: Object.fromEntries(SAGA.effectRegains.map(k => [k, L(`SAGA.Trigger.back.${k || "none"}`)])),
        grantTo: { "": E("grantSelf"), ally: E("grantAlly"), allies: E("grantAllies"), follower: E("grantFollower"), followerToward: E("grantFollowerToward"), other: E("grantOther") }, turnWhen: { start: E("turnBegins"), end: E("turnEnds") },
        someAction: { "": "\u2014", standard: L("SAGA.Action.standard"), move: L("SAGA.Action.move"), swift: L("SAGA.Action.swift") },
        givenAction: { "": "\u2014", ...Object.fromEntries(["standard", "move", "swift"].flatMap(k => [[k, L(`SAGA.Action.${k}`)], [`${k}Next`, game.i18n.format("SAGA.Edit.onTheirTurn", { action: L(`SAGA.Action.${k}`) })]])), standardMove: E("givesBoth"), tradeMoveNext: E("givesTrade") },
        lendsPower: { "": E("lendsNo"), ally: E("lendsAlly"), fromAlly: E("lendsFrom") },
        shapes: Object.fromEntries(["", "reach", "targets", "line", "cone", "coneAway", "single"].map(k => [k, E(`shapes.${k || "none"}`)])),
        takesFor: { "": E("takesNone"), all: E("takesAll"), half: E("takesHalf"), some: E("takesSome"), linked: E("takesLinked") },
        versusDefense: { "": "\u2014", reflex: L("SAGA.Defense.reflex"), fortitude: L("SAGA.Defense.fortitude"), will: L("SAGA.Defense.will") },
        triggerDefense: { "": "\u2014", fortitude: L("SAGA.Defense.fortitude"), will: L("SAGA.Defense.will"), fortitudeSize: L("SAGA.Edit.fortitudeSize"), threshold: L("SAGA.Target.threshold") },
        nearWho: { ally: E("nearAlly"), enemy: E("nearEnemy"), any: E("nearAny") }, nearOnly: { "": E("nearOnlyAll"), lightsaber: E("nearOnlySaber"), darker: E("nearOnlyDarker"), giver: E("nearOnlyGiver"), squad: E("nearOnlySquad"), minion: E("nearOnlyMinion") },
        freePointFor: { "": E("freePointAny"), forceTalent: E("freePointTalent") },
        onlyKind: { "": L("SAGA.Edit.kindAny"), living: L("SAGA.Edit.kindLiving"), droid: L("SAGA.Edit.kindDroid"), vehicle: L("SAGA.Edit.kindVehicle") },
        setEndsOn: { "": L("SAGA.Edit.unchanged"), attackAction: L("SAGA.Edit.endsOnAttackAction") },
        defensesOrNone: { "": L("SAGA.Edit.noOther"), reflex: L("SAGA.Defense.reflex"), fortitude: L("SAGA.Defense.fortitude"), will: L("SAGA.Defense.will") },
        anchors: { "": L("SAGA.Edit.anchorUser"), recipient: L("SAGA.Edit.anchorRecipient") },
        actionsOrNone: Object.fromEntries(SAGA.actions.map(key => [key, key ? L(`SAGA.Action.${key}`) : L("SAGA.Edit.unchanged")])),
        setAreas: { "": L("SAGA.Edit.unchanged"), cone: L("SAGA.Area.kind.cone"), square: L("SAGA.Area.kind.square"), burst: L("SAGA.Area.kind.burst"), around: L("SAGA.Area.kind.around"), adjacent: L("SAGA.Area.kind.adjacent") },
        areaWhos: { "": L("SAGA.ForcePower.who.all"), enemies: L("SAGA.ForcePower.who.enemies"), allies: L("SAGA.ForcePower.who.allies"), darkSide: L("SAGA.ForcePower.who.darkSide") },
        penaltyWhos: { "": L("SAGA.ForcePower.who.all"), darkSide: L("SAGA.ForcePower.who.darkSide"), lowerDarkSide: L("SAGA.Edit.lowerDarkSide") },
        descriptors: { "": L("SAGA.Edit.unchanged"), darkSide: L("SAGA.ForcePower.descriptor.darkSide"), lightSide: L("SAGA.ForcePower.descriptor.lightSide") },
        nextDamage: { "": L("SAGA.Edit.nextNo"), half: L("SAGA.Edit.nextHalf"), none: L("SAGA.Edit.nextNone"), autofire: L("SAGA.Edit.nextAutofire") },
        whenKept: { "": L("SAGA.Edit.keptAlways"), first: L("SAGA.Edit.keptFirst"), kept: L("SAGA.Edit.keptKept") },
        costs: { "": L("SAGA.Edit.costNone"), forcePoint: L("SAGA.Edit.costForce"), destinyPoint: L("SAGA.Edit.costDestiny") },
        durations: Object.fromEntries(["round", "thisTurn", "turnEnd", "minute", "encounter", "day", "manual"].map(k => [k, L(`SAGA.Effect.duration.${k}`)])),
        roles: { "": L("SAGA.Destiny.roleNone"), destinyBonus: L("SAGA.Destiny.destinyBonus"), destinyPenalty: L("SAGA.Destiny.destinyPenalty") }
      };
      // A type or target typed by hand elsewhere still shows.
      for ( const m of modifiers ) { if ( m.type && !(m.type in context.choices.types) ) context.choices.types[m.type] = m.type; if ( !(m.target in targets) ) targets[m.target] = m.target; }
      context.modifierRows = modifiers.map((m, i) => this.#modifierRow(m, i, "modifiers", labelFor));
      context.effectRows = (system.effects ?? []).map((effect, i) => ({
        e: effect, index: i, lendsText: [...(effect.lendsFrom ?? [])].join(", "), path: `effects.${i}`, list: `effects.${i}.modifiers`,
        statusesText: [...(effect.statuses ?? [])].join(", "),
        needsText: [...(effect.needs ?? [])].join(", "),
        triggerTagsText: [...(effect.triggerTags ?? [])].join(", "), powerForText: [...(effect.powerFor ?? [])].join(", "),
        moreSet: !!(effect.grantUse || effect.checkSkill || effect.addsToRoll || effect.negates || effect.makesRough || effect.swaps || effect.freePoint || effect.areaFrom || effect.lendsPower || effect.within || effect.stackTo || effect.turnDamage || effect.turnHeal || effect.losesAction || [...(effect.blocksActions ?? [])].length || effect.givesAction || effect.restoresShield || effect.powerFor?.size || effect.powerFor?.length || effect.cutBy || (effect.cutTimes !== null && effect.cutTimes !== undefined) || effect.addsTaken || effect.raiseThreshold || effect.leavesAt || effect.takesFor || effect.noSteps || effect.asStun),
        extraFields: fieldRows(EFFECT_FIELDS, effect, `effects.${i}`), extraSet: Object.keys(EFFECT_FIELDS).filter(k => k !== "hurtsWithin").some(k => Array.isArray(effect[k]) || (effect[k] instanceof Set) ? [...effect[k]].length : effect[k]),
        blockable: ["standard", "move", "swift"].map(key => ({ key, label: game.i18n.localize(`SAGA.Turn.cell.${key}`), on: [...(effect.blocksActions ?? [])].includes(key) })),
        whenList: effect.trigger ? SAGA.modifierWhen.map(key => ({ key, label: game.i18n.localize(`SAGA.When.${key}`), on: [...(effect.triggerWhen ?? [])].includes(key) })) : [],
        unlessList: effect.trigger ? SAGA.modifierWhen.map(key => ({ key, label: game.i18n.localize(`SAGA.When.${key}`), on: [...(effect.triggerUnless ?? [])].includes(key) })) : [],
        removesText: [...(effect.removes ?? [])].join(", "), endsHazardsText: [...(effect.endsHazards ?? [])].join(", "),
        ruleList: SAGA.rules.map(key => ({ key, label: game.i18n.localize(`SAGA.Rule.${key}`), on: [...(effect.rules ?? [])].includes(key) })),
        immuneList: Object.keys(SAGA.immunities).map(key => ({ key, label: game.i18n.localize(`SAGA.Immune.name.${key}`), on: [...(effect.immune ?? [])].includes(key) })),
        rows: (effect.modifiers ?? []).map((m, j) => this.#modifierRow(m, j, `effects.${i}.modifiers`, labelFor, true))
      }));
    }
    // A species' own lists.
    if ( this.isEditable && ["species", "class", "background"].includes(item.type) ) {
      context.speciesLists = (item.type === "species");
      context.skillChoices = { "": game.i18n.localize("SAGA.Edit.always"), ...Object.fromEntries(Object.keys(SAGA.skills).map(key => [key, game.i18n.localize(`SAGA.Skill.${key}`)])) };
      context.conditionalRows = (system.conditionalFeats ?? []).map((c, i) => ({ c, index: i, path: `conditionalFeats.${i}` }));
      context.abilityChoices = { "": game.i18n.localize("SAGA.Edit.noAbility"), ...Object.fromEntries(Object.keys(SAGA.abilities).map(key => [key, game.i18n.localize(`SAGA.AbilityAbbr.${key}`)])) };
      context.variantSizes = { "": game.i18n.localize("SAGA.Edit.speciesOwn"), ...Object.fromEntries(Object.keys(SAGA.sizes).map(key => [key, game.i18n.localize(SAGA.sizes[key].label)])) };
      context.variantRows = (system.variants ?? []).map((v, i) => ({ v, index: i, path: `variants.${i}`,
        abilities: Object.keys(SAGA.abilities).map(key => ({ key, abbr: `SAGA.AbilityAbbr.${key}`, value: v.abilities?.[key] ?? 0 })) }));
    }
    // The sheet edits the item as it is stored. A weapon's form in use changes only the prepared values.
    const stored = system.toObject();
    if ( this.isEditable && (item.type === "weapon") ) {
      const L = key => game.i18n.localize(key);
      const typeChoices = { "": L("SAGA.Edit.unchanged"), ...Object.fromEntries(SAGA.damageTypes.map(t => [t, L(`SAGA.DamageType.${t}`)])) };
      const yesNo = { "": L("SAGA.Edit.unchanged"), yes: L("SAGA.Edit.yes"), no: L("SAGA.Edit.no") };
      context.formChoices = {
        actions: Object.fromEntries(SAGA.actions.map(key => [key, key ? L(`SAGA.Action.${key}`) : L("SAGA.Edit.unchanged")])),
        types: typeChoices, yesNo,
        modes: { "": L("SAGA.Edit.unchanged"), and: L("SAGA.DamageTypes.and"), or: L("SAGA.DamageTypes.or") },
        ranges: { "": L("SAGA.Edit.unchanged"), ...Object.fromEntries(Object.keys(SAGA.weaponRanges).map(k => [k, L(`SAGA.Range.kind.${k}`)])) },
        areas: { "": L("SAGA.Edit.unchanged"), none: L("SAGA.Area.kind.none"), burst: L("SAGA.Area.kind.burst"), splash: L("SAGA.Area.kind.splash"), cone: L("SAGA.Area.kind.cone") },
        stuns: { "": L("SAGA.Edit.unchanged"), none: L("SAGA.Stun.setting.none"), setting: L("SAGA.Stun.setting.setting"), only: L("SAGA.Stun.setting.only") }
      };
      context.formRows = (stored.forms ?? []).map((form, i) => ({ form, index: i, path: `forms.${i}` }));
      context.weaponForms = true;
    }
    context.fields = Object.entries(system.schema.fields)
      .filter(([name]) => !hidden.has(name))
      .flatMap(([name, field]) => {
        // A group of fields (a species' ability modifiers) shows as one input per member.
        if ( field instanceof foundry.data.fields.SchemaField ) {
          // (Lists and groups inside it have an editor of their own.)
          const { SchemaField, ArrayField, ObjectField } = foundry.data.fields;
          return Object.entries(field.fields).filter(([, sub]) => ![SchemaField, ArrayField, ObjectField].some(k => (sub instanceof k) && !(sub instanceof foundry.data.fields.SetField))).map(([key, sub]) => ({ field: sub, name: `system.${name}.${key}`, value: stored[name]?.[key] }));
        }
        return [{ field, name: `system.${name}`, value: stored[name] }];
      });
    // (One in a locked compendium has no fields to open: the GM finds its sounds on its plain side.)
    const sounds = slotsOf(item).length > 0;
    context.hasSound = sounds && this.isEditable;
    context.soundInView = sounds && !this.isEditable && game.user.isGM;
    // The fields in groups, so the sheet reads as a few cards and not one long column.
    // A hazard's fields go in its own two cards, whatever other card has a field of the same name.
    const own = (item.type === "hazard") ? ["attacks", "comesBack"] : [];
    const sectionOf = name => { const key = name.split(".")[1]; if ( (item.type === "maneuver") && (key === "special") ) return "details"; return own.find(s => SECTIONS[s].includes(key)) ?? Object.entries(SECTIONS).find(([, names]) => names.includes(key))?.[0] ?? "details"; };
    const grouped = new Map();
    for ( const entry of context.fields ) { const key = sectionOf(entry.name); if ( !grouped.has(key) ) grouped.set(key, []); grouped.get(key).push(entry); }
    context.sections = [...Object.keys(SECTIONS), "details"].filter(key => grouped.has(key)).map(key => ({ key, label: `SAGA.Sheet.section.${key}`, fields: grouped.get(key) }));
    // Gear: its nickname, the name its upgrades give it, and the way into the workshop.
    context.gear = ["weapon", "armor", "equipment"].includes(item.type) ? { ...namesOf(item), owned: !!item.parent, fixed: !!item.system.useOnly } : null;
    context.display = displayOf(item, context.fields.map(e => /\.(chosenItem|fittedFor)$/.test(e.name) ? { ...e, value: thingName(item, e.value) } : e), context.gear);
    context.canEdit = this.isEditable;
    context.ammo = (item.type === "weapon") ? ammoView(item.parent ?? null, item) : null;
    context.modes = (item.type === "weapon") ? modeView(item) : null;
    context.history = historyView(item);
    context.owned = !!item.parent;
    context.isGM = game.user.isGM;
    context.description = {
      field: system.schema.fields.description,
      value: system.description,
      enriched: await foundry.applications.ux.TextEditor.implementation.enrichHTML(system.description, {
        relativeTo: item, rollData: item.getRollData(), secrets: item.isOwner
      })
    };
    return context;
  }
}
