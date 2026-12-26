import { overloadOf } from "../overload.mjs";
import { fromLoad, live } from "../loads-rules.mjs";
import { strippedWeapon, strippedArmor, alteredHost, alteredItem, formsWith, fittedAlters, stockRange, mountedForms, settingsOf } from "../upgrades.mjs";
import { SAGA } from "../config.mjs";

const f = foundry.data.fields;
const int = (label, initial = 0, options = {}) =>
  new f.NumberField({ required: true, nullable: false, integer: true, initial, label, ...options });
const text = label => new f.StringField({ required: true, blank: true, label });

/** Every item has a description. Type-specific fields are added by the subclasses below. */
/** Old data: a modifier's "when" was one word, or empty. It is now a list. */
function migrateModifiers(source) {
  const fix = list => {
    for ( const m of (Array.isArray(list) ? list : []) ) if ( typeof m?.when === "string" ) m.when = m.when ? [m.when] : [];
  };
  fix(source.modifiers);
  for ( const effect of (Array.isArray(source.effects) ? source.effects : []) ) fix(effect?.modifiers);
  return source;
}

export class BaseItemData extends foundry.abstract.TypeDataModel {
  /** @override */
  static migrateData(source) {
    return super.migrateData(migrateModifiers(source));
  }

  static defineSchema() {
    return {
      // The kind of action using this takes, shown as an icon wherever the item appears.
      action: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Item.Action",
        choices: Object.fromEntries(SAGA.actions.map(key => [key, `SAGA.Action.${key || "none"}`])) }),
      actionTimes: new f.NumberField({ required: true, nullable: false, integer: true, initial: 1, min: 1, label: "SAGA.Item.ActionTimes" }),
      description: new f.HTMLField({ label: "SAGA.Item.Description" })
    };
  }
}

/** Rule flags this item switches on: see SAGA.rules. */
const rules = () => new f.SetField(
  new f.StringField({ choices: Object.fromEntries(SAGA.rules.map(key => [key, `SAGA.Rule.${key}`])) }),
  { label: "SAGA.Item.Rules" });

/** Immunities whoever has this item has: see SAGA.immunities. */
/** Whether the attack dialog offers this item's Use, for what is switched on as part of making an attack. */
const offer = () => new f.BooleanField({ label: "SAGA.Item.OfferOnAttack" });
const immune = () => new f.SetField(
  new f.StringField({ choices: Object.fromEntries(Object.keys(SAGA.immunities).map(key => [key, `SAGA.Immune.name.${key}`])) }),
  { label: "SAGA.Item.Immune" });

/** The words gear was described with before these were fields, read once when old data is loaded. */
const typeKey = text => {
  const t = String(text ?? "").toLowerCase().replace(/\(.*?\)/g, "").trim();
  if ( t === "bludgeon" ) return "bludgeoning";
  return SAGA.damageTypes.includes(t) ? t : "";
};

/**
 * What every physical thing has: where it is, how many hands hold it, what it is stowed in, and how freely
 * it can be owned.
 */
const physical = (carry = "carried") => ({
  carry: new f.StringField({ required: true, initial: carry, label: "SAGA.Item.Carry",
    choices: Object.fromEntries(SAGA.carryModes.map(key => [key, `SAGA.Carry.${key}`])) }),
  // Hidden on the body (a successful Stealth check to conceal it): carried or worn so, it is a concealed weapon.
  concealed: new f.BooleanField({ label: "SAGA.Item.Concealed" }),
  // While held: in one hand or two.
  hands: new f.NumberField({ required: true, nullable: false, integer: true, initial: 1, min: 0, max: 2, label: "SAGA.Item.Hands" }),
  // While stowed: the container it is in, by that item's id.
  container: new f.StringField({ required: true, blank: true, initial: "" }),
  // Who made it: the character who built it at the workstation (by actor uuid, so a new name follows), with the name they had
  // then, for when they are gone. Empty: made by nobody known (bought, found, or made by the GM).
  madeBy: new f.StringField({ required: true, blank: true, initial: "" }),
  madeByName: new f.StringField({ required: true, blank: true, initial: "" }),
  // Kept from a destiny (heirloom.mjs): what it gives, and whose it was.
  heirloom: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Heirloom.field",
    choices: { "": "SAGA.Heirloom.kind.none", ...Object.fromEntries(Object.keys(SAGA.heirlooms).map(key => [key, `SAGA.Heirloom.kind.${key}`])) } }),
  heirloomOf: text("SAGA.Heirloom.of"),
  // Its owner's one signature device (techtraits.mjs): it may hold a second trait, one of them working at a time.
  signature: new f.BooleanField({ label: "SAGA.Item.Signature" }),
  availability: new f.SetField(new f.StringField({ choices: Object.fromEntries(SAGA.availabilities.map(key => [key, `SAGA.Availability.${key}`])) }),
    { label: "SAGA.Item.Availability" }),
  // Whether its carrier has a licence for it, where its availability asks for one (loot-rules.mjs). Empty: nobody said.
  licence: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Loot.licence",
    choices: { "": "SAGA.Loot.licences.unknown", held: "SAGA.Loot.licences.held", none: "SAGA.Loot.licences.none" } })
});

/** Old data: availability was one line of text, worn armor a tick box, a two-handed grip a tick box. */
function migratePhysical(source) {
  if ( typeof source.availability === "string" ) {
    source.availability = SAGA.availabilities.filter(key => new RegExp(`\\b${key}\\b`, "i").test(source.availability));
  }
  if ( (source.equipped === true) && !source.carry ) source.carry = "worn";
  if ( (source.twoHanded === true) && (source.hands === undefined) ) source.hands = 2;
  return source;
}

/** Names of talents, feats or Force powers that must be owned first ("A | B": either; "Weapon Focus (Lightsabers)": for that choice). */
const prerequisites = () => new f.SetField(new f.StringField(), { label: "SAGA.Item.Prerequisites" });

/** What else a feat or talent asks for, besides those named (0 or empty: nothing). A player without it is refused, the GM told: see needs.mjs. */
const needFields = () => ({
  minLevel: int("SAGA.Class.minLevel", 0, { min: 0 }),
  minBab: int("SAGA.Class.minBab", 0, { min: 0 }),
  // Whoever falls under a score loses the feat where a rule says so (a droid's corrupted memory: droid.mjs).
  needScores: new f.SchemaField(Object.fromEntries(["str", "dex", "con", "int", "wis", "cha"].map(key => [key, int(`SAGA.Item.NeedScore.${key}`, 0, { min: 0 })]))),
  needSkills: new f.SetField(new f.StringField({ choices: Object.fromEntries(Object.keys(SAGA.skills).map(key => [key, `SAGA.Skill.${key}`])) }), { label: "SAGA.Class.needSkills" }),
  anySkill: new f.BooleanField({ label: "SAGA.Needs.field.anySkill" }),
  needSpecies: new f.SetField(new f.StringField(), { label: "SAGA.Needs.field.species" }),
  needBody: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Needs.field.body", choices: { "": "SAGA.Needs.body.any", droid: "SAGA.Needs.body.droid", living: "SAGA.Needs.body.living", cyborg: "SAGA.Needs.body.cyborg", droidOrCyborg: "SAGA.Needs.body.droidOrCyborg" } }),
  needDarkSide: int("SAGA.Needs.field.darkSide", 0, { min: 0 }),
  needDarkSideWis: new f.BooleanField({ label: "SAGA.Class.needDarkSideWis" }),
  needTalents: int("SAGA.Class.needTalents", 0, { min: 0 }),
  needTalentTrees: new f.SetField(new f.StringField(), { label: "SAGA.Class.needTalentTrees" }),
  needTalentsAlso: new f.SetField(new f.StringField(), { label: "SAGA.Needs.field.talentsAlso" }),
  needTechniques: int("SAGA.Class.needTechniques", 0, { min: 0 }),
  needSecrets: int("SAGA.Needs.field.secrets", 0, { min: 0 }),
  // Droid systems: "Claw | Hand" (either), "Tool x2" (so many together), "@appendage" (any of that category).
  needSystems: new f.SetField(new f.StringField(), { label: "SAGA.Needs.field.systems" }),
  needLanguages: new f.SetField(new f.StringField(), { label: "SAGA.Needs.field.languages" }),
  needFeatures: new f.SetField(new f.StringField(), { label: "SAGA.Needs.field.features" }),
  needTradition: text("SAGA.Class.needTradition"),
  needSize: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Needs.field.size", choices: { "": "SAGA.Needs.sizeAny", ...Object.fromEntries(Object.entries(SAGA.sizes).map(([key, size]) => [key, size.label])) } }),
  needArmor: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Needs.field.armor", choices: { "": "SAGA.Needs.armorHow.none", proficient: "SAGA.Needs.armorHow.proficient", worn: "SAGA.Needs.armorHow.worn" } }),
  needArmorTypes: new f.SetField(new f.StringField({ choices: Object.fromEntries(["light", "medium", "heavy"].map(key => [key, `SAGA.ArmorType.${key}`])) }), { label: "SAGA.Needs.field.armorTypes" }),
  needMounted: new f.BooleanField({ label: "SAGA.Needs.field.mounted" }),
  needImplant: new f.BooleanField({ label: "SAGA.Needs.field.implant" }),
  needDestiny: new f.BooleanField({ label: "SAGA.Needs.field.destiny" }),
  needApproval: new f.BooleanField({ label: "SAGA.Needs.field.approval" }),
  // Feats that must be held for the very weapon group this one is taken for.
  needSameChoice: new f.SetField(new f.StringField(), { label: "SAGA.Needs.field.sameChoice" }),
  // The other way in: met, nothing else above is asked for.
  needInstead: new f.SchemaField({
    names: new f.SetField(new f.StringField(), { label: "SAGA.Needs.other.names" }),
    skills: new f.SetField(new f.StringField({ choices: Object.fromEntries(Object.keys(SAGA.skills).map(key => [key, `SAGA.Skill.${key}`])) }), { label: "SAGA.Needs.other.skills" }),
    species: new f.SetField(new f.StringField(), { label: "SAGA.Needs.other.species" }),
    body: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Needs.other.body", choices: { "": "SAGA.Needs.body.any", droid: "SAGA.Needs.body.droid", living: "SAGA.Needs.body.living", cyborg: "SAGA.Needs.body.cyborg" } }),
    talents: int("SAGA.Needs.other.talents", 0, { min: 0 }), trees: new f.SetField(new f.StringField(), { label: "SAGA.Needs.other.trees" }),
    ...Object.fromEntries(["str", "dex", "con", "int", "wis", "cha"].map(key => [key, int(`SAGA.Needs.other.${key}`, 0, { min: 0 })]))
  })
});

/** A list of modifiers: see module/modifiers.mjs for what each part means. */
const modifierList = () => new f.ArrayField(new f.SchemaField({
  target: new f.StringField({ required: true, blank: true }),
  value: new f.NumberField({ required: true, nullable: false, initial: 0 }),
  formula: new f.StringField({ required: true, blank: true }),
  // "@amount" in the formula is the number chosen for this other item's effect, while that effect is on the character.
  amountOf: new f.StringField({ required: true, blank: true }),
  marked: new f.BooleanField(),
  markedBy: new f.StringField({ required: true, blank: true }),
  // Whose mark it must be, when not the character's own: in an effect's definition "source", which becomes whoever gives the effect.
  markOf: new f.StringField({ required: true, blank: true }),
  type: new f.StringField({ required: true, blank: true }),
  condition: new f.StringField({ required: true, blank: true }),
  group: new f.StringField({ required: true, blank: true }),
  useSkill: new f.StringField({ required: true, blank: true }),
  // With useSkill: only the modifier is the other skill's, the check stays one of this skill ("use your X modifier instead of your Y
  // modifier when making Y checks"), so what lets this skill be taken as 10 or 20, or rolled twice, still does.
  keepsSkill: new f.BooleanField(),
  // (Standing in, it counts as trained; and only where one's own training is lacking, when it says so.)
  onlyUntrained: new f.BooleanField(),
  // Only for one use of the skill, by that use's key ("persuasion-haggle").
  skillUse: new f.StringField({ required: true, blank: true }),
  versus: new f.StringField({ required: true, blank: true }),
  special: new f.StringField({ required: true, blank: true }),
  on: new f.StringField({ required: true, blank: true }),
  // For damage reduction: the damage types that get past it ("DR 5/energy" is bypassed by energy).
  bypass: new f.SetField(new f.StringField({ choices: SAGA.damageTypes })),
  // For damage reduction: the only damage types it works against. None ticked: against all.
  against: new f.SetField(new f.StringField({ choices: SAGA.damageTypes })),
  // For damage reduction: also against weapons carrying one of these tags ("blaster"), whatever their damage type.
  againstTags: new f.SetField(new f.StringField()),
  // For damage reduction: it holds even against an attack that ignores damage reduction (a lightsaber).
  firm: new f.BooleanField(),
  // Bought with a Force Point: every copy of its item is added for that one point.
  onePoint: new f.BooleanField(),
  // On a class: the class level it is gained at (0: from the first).
  fromLevel: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
  // On a starship maneuver: the result it is given from (0: whatever the result). Of those reached, the highest stand.
  atResult: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
  // The kind of action using this option takes, if any, and how many of them. On an attack, a standard or full-round action
  // is what the attack itself then costs ("a full attack as a standard action"); so is any other, when it says it replaces it.
  action: new f.StringField({ required: true, blank: true, initial: "", choices: SAGA.actions }),
  actionTimes: new f.NumberField({ required: true, nullable: false, integer: true, initial: 1, min: 1 }),
  replaces: new f.BooleanField(),
  // On an attack: the area it is made over when this option is taken. "reach": everyone in reach; "targets": up to
  // "value" creatures targeted, one roll for all; "line" and "cone": "value" squares long; "single": one square.
  // "coneAway": a cone from any square in sight within point-blank range. "each": up to "value" creatures targeted, one roll and one damage roll, each hit or missed as by any attack.
  shape: new f.StringField({ required: true, blank: true, initial: "", choices: ["", "reach", "targets", "each", "line", "cone", "coneAway", "single"] }),
  // Chosen, it takes the place of what these other items add to the damage; chosen on damage, it switches its own item off.
  insteadOf: new f.SetField(new f.StringField()),
  switchesOff: new f.BooleanField(),
  // For kind forceInstead: so much more for each size the Force Point's dice are made larger.
  perStep: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0 }),
  // Decided by who stands near (see near.mjs): allies or enemies within so many squares, once or for each of them, up to a
  // limit (a number or a formula), counting only those who have this same item.
  nearWho: new f.StringField({ required: true, initial: "ally", choices: ["ally", "enemy", "any"] }),
  nearSquares: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
  nearEach: new f.BooleanField(),
  nearMax: new f.StringField({ required: true, blank: true }),
  // What it gives with nobody near; the rest is added to it.
  nearBase: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0 }),
  nearSame: new f.BooleanField(),
  // ... only those with a lightsaber in hand, or with a Dark Side Score at least one's own.
  nearOnly: new f.StringField({ required: true, blank: true, initial: "", choices: ["", "lightsaber", "darker", "giver", "squad", "minion"] }),
  // Circumstances of the attack it is tied to: all must hold. See SAGA.modifierWhen.
  when: new f.SetField(new f.StringField({ choices: SAGA.modifierWhen })),
  // Counted once for each ally next to the target ("allyNearTarget") or next to the attacker ("allyAdjacent").
  perAlly: new f.StringField({ required: true, blank: true, initial: "", choices: ["", "allyNearTarget", "allyAdjacent", "allyBoth", "followerArmed", "followerAutofire", "targetDamagedByAlly"] }),
  // ... and for no more than so many of them. 0: for all.
  perAllyMost: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
  // Only allies whose name begins so ("Womp Rat"): its own kind, for what counts allies or needs some near.
  allyNamed: new f.StringField({ required: true, blank: true, initial: "" }),
  // Either/or: at least one of these circumstances must hold ("flanked or flat-footed"), and at least
  // one of these states ("a lightsaber or a melee weapon in hand").
  whenAny: new f.SetField(new f.StringField({ choices: SAGA.modifierWhen })),
  stateAny: new f.SetField(new f.StringField({ choices: SAGA.wielderStates })),
  // Only while one of these weapons is in hand, or one of these suits worn, by name.
  holding: new f.SetField(new f.StringField()),
  wearing: new f.SetField(new f.StringField()),
  // Only while an effect of one of these items is on the character (Lightsaber Defense switched on).
  under: new f.SetField(new f.StringField()),
  // Only with these weapons, by name or by weapon group ("sporting blaster rifle", "atlatl", "cesta").
  weaponNames: new f.SetField(new f.StringField()),
  // Never with a weapon of these groups ("heavy weapons"): a group that takes in another rules that one out too.
  notGroups: new f.SetField(new f.StringField()),
  // Only on rolls that carry one of these tags: the name of a Force power or of a skill use, or a tag either has.
  onlyFor: new f.SetField(new f.StringField()),
  // Never on rolls that carry one of these tags (what another line of the same item says of that use stands in its place).
  notFor: new f.SetField(new f.StringField()),
  // One of the things its item is a choice between ("Speed"): it counts only while that one is picked (droidSystem `pickedChoice`).
  ofChoice: new f.StringField({ required: true, blank: true, initial: "" }),
  // Not against creatures of these species, by name (a Zeltron's charm on another Zeltron). Only while its owner is trained in this skill.
  notSpecies: new f.SetField(new f.StringField()),
  needsTrained: new f.StringField({ required: true, blank: true, initial: "", choices: ["", ...Object.keys(SAGA.skills)] }),
  // Only while a weapon of this group is in hand besides the one attacked with ("Pistols").
  holdingGroup: new f.StringField({ required: true, blank: true, initial: "" }),
  // On a reroll that takes a Force Point: the point comes back at once when the new die shows a natural 20.
  forceBack: new f.BooleanField(),
  // A reroll made with this skill in place of the one rolled. Another action for a check: once on each creature a day.
  rerollSkill: new f.StringField({ required: true, blank: true, initial: "", choices: ["", ...Object.keys(SAGA.skills)] }),
  perTarget: new f.BooleanField(),
  // Only against a creature with levels in one of these classes, by name.
  targetClasses: new f.SetField(new f.StringField()),
  // Only against a creature that is one of these: "species:<name>", "org:<kind of organization it belongs to>", "degree:<n>" (see classKeys in modifiers.mjs).
  targetIs: new f.SetField(new f.StringField()),
  // Only against a droid of the degree chosen on the item.
  targetDegree: new f.BooleanField(),
  // Circumstances that must NOT hold: "not with a light weapon", "the target has no cover".
  unless: new f.SetField(new f.StringField({ choices: SAGA.modifierWhen })),
  // On a ranged attack: only against a target within this many squares (0: any distance).
  within: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
  // For a defense: only against checks and attacks of these kinds ("against Use the Force", "against poison").
  versusKinds: new f.SetField(new f.StringField({ choices: SAGA.effectKinds })),
  // Aboard a vehicle: only of these kinds ("@chosen": the kind chosen on the item).
  vehicleKinds: new f.SetField(new f.StringField({ choices: ["@chosen", ...Object.keys(SAGA.vehicleKinds)] })),
  // Only with at least this many allies next to the target. 0: no such limit.
  allyMin: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
  // Not for its owner: for each ally within this many squares of them, and in their sight, at the moment it matters (0: its owner's own).
  lentWithin: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
  // ... and only on attacks against a creature next to its owner (Pack Tactics); being in sight is then not asked.
  lentBeside: new f.BooleanField(),
  // For concealment: only from a creature more than so many squares away; only in ordinary light, or only in poor light.
  beyond: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
  inLight: new f.StringField({ required: true, blank: true, initial: "", choices: ["", "bright", "dim"] }),
  // Only while an ally is within this many squares of the attacker. 0: no such limit.
  allyWithin: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
  // Only for a character whose ability score is below, or at least, a number (0: no such limit).
  ability: new f.StringField({ required: true, blank: true, initial: "", choices: ["", ...Object.keys(SAGA.abilities)] }),
  abilityBelow: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
  abilityAtLeast: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
  // It goes with another line of the same item: it counts whenever that item's option was ticked on the
  // attack, and is never asked about by itself (the worse penalty a weak character takes with Rapid Shot).
  rider: new f.BooleanField(),
  // ... or with an option of another item, by name.
  goesWith: new f.StringField({ required: true, blank: true }),
  // For damage: extra dice of a fixed kind added to the roll ("1d6" for Sneak Attack).
  extraDamage: new f.StringField({ required: true, blank: true }),
  // ... and the damage type that comes with it ("fire"), which the hit then has as well.
  extraType: new f.StringField({ required: true, blank: true }),
  // ... or so many of the weapon's own dice, where what something else added is what becomes that type.
  extraTypeDice: int("", 0, { min: 0 }),
  // Only for one who also has the feat or talent of this name.
  needsOwned: new f.StringField({ required: true, blank: true }),
  // For the kind "widen": the item whose distance limit this raises to "value" squares.
  forItem: new f.StringField({ required: true, blank: true }),
  // Extra dice of damage added once a critical hit has been doubled, not before.
  afterCrit: new f.BooleanField(),
  // On a part or template: the line exists only on an item of one of these sizes (empty: any).
  hostSizes: new f.SetField(new f.StringField()),
  // "worked.halfTime" (work on its owner takes half the time): only for one with Skill Focus in this skill, and not for one of this kind (droid).
  makerFocus: new f.StringField({ required: true, blank: true }),
  makerNot: new f.StringField({ required: true, blank: true }),
  // "foe.attack" counts only for an attacker of no higher level than its owner's heroic level.
  foeLower: new f.BooleanField(),
  // States of the character it needs: the armor worn, what is in hand. See SAGA.wielderStates.
  state: new f.SetField(new f.StringField({ choices: SAGA.wielderStates })),
  // It depends on something the system cannot tell, so even when its circumstances hold the player is
  // asked: it shows as a tick box on the attack, and only there.
  confirm: new f.BooleanField(),
  // An option of a full attack that adds this many attacks with the weapon (Double Attack: 1).
  attacks: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
  // Its attacks are each made on a different creature: with fewer creatures targeted than attacks a player is refused, the GM told.
  differentTargets: new f.BooleanField(),
  // It holds only if the roll it is on comes to at least this much (an attack that must reach a set Reflex Defense to ignore cover). 0: always.
  minTotal: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
  // For "aid.hinder" (a heavier penalty on an enemy suppressed with Aid Another): how long it lasts, counted on the helper's turns. Empty: to the end of the next.
  until: new f.StringField({ required: true, blank: true, initial: "", choices: ["", "turnStart", "turnEnd"] }),
  // An option of an attack: taken, a hit with that attack deals no damage (its card offers none).
  noDamage: new f.BooleanField(),
  // Here because its item is an heirloom (heirloom.mjs): said of every roll, not only those with this weapon, and all such lines of an item share their uses.
  heirloom: new f.BooleanField(),
  // Using it raises the Dark Side Score by this much.
  darkSide: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
  // For damage: extra dice of the weapon's own kind ("+1 die of damage").
  dice: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0 }),
  // An option that sets how many shots the attack uses (Burst Fire: 5). 0: it sets nothing.
  shots: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
  // What it is, when it is more than a bonus or a note: an option offered when the check is rolled.
  //   reroll     a reroll after seeing the result (a button on the chat card); "keep" says which result stands
  //   rollTwice  two dice rolled together (chosen in the roll dialog); "keep" says which is kept
  //   take10 / take20  may take 10 or 20 where the rules would not normally allow it
  //   minDie     die results from dieFrom to dieTo count as dieAs
  kind: new f.StringField({ required: true, blank: true, initial: "", choices: SAGA.modifierKinds }),
  keep: new f.StringField({ required: true, initial: "second", choices: SAGA.keepChoices }),
  rerollBonus: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0 }),
  dropCompetence: new f.BooleanField(),
  // A reroll that takes a Force Point.
  costsForce: new f.BooleanField(),
  dieFrom: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0 }),
  dieTo: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0 }),
  dieAs: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0 }),
  // How often it may be used: "max" times per "per". "item" shares the item's own uses (its Ready/Used
  // button). "used" counts the uses spent, and is cleared when that period is over.
  per: new f.StringField({ required: true, blank: true, initial: "", choices: SAGA.usePeriods }),
  max: new f.NumberField({ required: true, nullable: false, integer: true, initial: 1, min: 1 }),
  used: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 })
}));

/**
 * Automation shared by talents and feats: see module/modifiers.mjs for what a modifier is.
 * "used" and "active" are play state, flipped from the character sheet.
 */
export const automation = () => ({
  // Feats the item gives, by name: "Armor Proficiency (Light)", or "Armor Proficiency (Armored Space Suit)"
  // for one suit only. They count for proficiency and wherever a feat is looked up by name.
  grantsFeats: new f.SetField(new f.StringField(), { label: "SAGA.Item.GrantsFeats" }),
  // Where the sheet keeps a shortcut to what it does, besides its own tab: "combat" for what is used in a fight.
  shortcut: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Item.Shortcut", choices: { "": "SAGA.SkillUse.shortcutKind.none", combat: "SAGA.SkillUse.shortcutKind.combat" } }),
  // Skill uses the item gives, by their key: uses only those who have such an item can make (Block, Deflect).
  grantsUses: new f.SetField(new f.StringField(), { label: "SAGA.Item.GrantsUses" }),
  // What it counts as for a use that needs a thing by name ("Medical Kit"): its holder has that thing, and so has the crew of the craft it is
  // fitted to. With a status named: only for a use made on somebody in that state. (Where the thing is used up, its payload is: ammoLeft.)
  servesAs: new f.SetField(new f.StringField(), { label: "SAGA.Fitted.field.servesAs" }),
  servesOn: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Fitted.field.servesOn" }),
  // What it can be used in answer to, and how near an ally has to be for it (0: anywhere in sight). Offered when that happens: see reactions.mjs.
  answers: new f.SetField(new f.StringField({ choices: Object.fromEntries(SAGA.answers.map(key => [key, `SAGA.Answers.${key}`])) }), { label: "SAGA.Item.Answers" }),
  answersWithin: int("SAGA.Item.AnswersWithin", 0, { min: 0 }),
  // ... and only for an attack with one of these: a weapon group, a weapon's name, a damage type (empty: any).
  answersOnly: new f.SetField(new f.StringField(), { label: "SAGA.Item.AnswersOnly" }),
  requirements: text("SAGA.Item.Requirements"),
  repeatable: new f.BooleanField({ label: "SAGA.Item.Repeatable" }),
  limit: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Item.Limit",
    choices: { encounter: "SAGA.Limit.encounter", day: "SAGA.Limit.day" } }),
  // With a limit: how many uses each encounter or day, and how many are spent. "used" means none are left.
  maxUses: new f.NumberField({ required: true, nullable: false, integer: true, initial: 1, min: 1, label: "SAGA.Item.MaxUses" }),
  usedCount: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
  used: new f.BooleanField(),
  activatable: new f.BooleanField({ label: "SAGA.Item.Activatable" }),
  active: new f.BooleanField(),
  weaponGroup: text("SAGA.Item.ChosenWeaponGroup"),
  // The skill a feat such as Skill Focus applies to.
  chosenSkill: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Item.ChosenSkill",
    choices: Object.fromEntries(Object.keys(SAGA.skills).map(key => [key, `SAGA.Skill.${key}`])) }),
  chosenDefense: new f.StringField({ required: true, initial: "reflex", label: "SAGA.Item.ChosenDefense",
    choices: { reflex: "SAGA.Defense.reflex", fortitude: "SAGA.Defense.fortitude", will: "SAGA.Defense.will" } }),
  // The kind of gear a feat such as Superior Tech was taken for: its advanced modifications are made on that kind only.
  chosenGear: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Item.ChosenGear",
    choices: { weapon: "SAGA.Item.gearKind.weapon", armor: "SAGA.Item.gearKind.armor", equipment: "SAGA.Item.gearKind.equipment", droid: "SAGA.Item.gearKind.droid", vehicle: "SAGA.Item.gearKind.vehicle" } }),
  // The kind of vehicle a talent such as Vehicle Focus is for.
  chosenVehicle: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Item.ChosenVehicle",
    choices: Object.fromEntries(["airspeeder", "capitalShip", "spaceTransport", "speeder", "starfighter", "walker"].map(key => [key, `SAGA.Vehicle.kinds.${key}`])) }),
  // More choices an item may ask for: a droid's degree, the defense that gives up its bonus, a Force power, the skill given up.
  chosenDegree: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0, max: 5, label: "SAGA.Item.ChosenDegree" }),
  givesUpDefense: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Item.GivesUpDefense",
    choices: { "": "SAGA.Edit.noOther", reflex: "SAGA.Defense.reflex", fortitude: "SAGA.Defense.fortitude", will: "SAGA.Defense.will" } }),
  chosenPower: text("SAGA.Item.ChosenPower"),
  // One of its holder's own things, by its id, or a craft by its uuid: the signature item, the possession that is faulty.
  chosenItem: text("SAGA.Item.ChosenItem"),
  // Something that helps in one situation and hinders in another (a paranoid droid's watchfulness): which way it goes just now.
  leaning: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Item.Leaning", choices: { "": "SAGA.Item.Leanings.none", well: "SAGA.Item.Leanings.well", ill: "SAGA.Item.Leanings.ill" } }),
  // Weapons that are part of the body, given with it, by name.
  givesWeapons: new f.SetField(new f.StringField(), { label: "SAGA.Item.GivesWeapons" }),
  // Gear built into it (armor's jet pack): put beside it on whoever gets it, and taken away with it.
  givesGear: new f.SetField(new f.StringField(), { label: "SAGA.Item.GivesGear" }),
  // Skills it makes class skills.
  addsClassSkills: new f.SetField(new f.StringField({ choices: Object.fromEntries(Object.keys(SAGA.skills).map(key => [key, `SAGA.Skill.${key}`])) }), { label: "SAGA.Item.AddsClassSkills" }),
  givesUpSkill: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Item.GivesUpSkill",
    choices: Object.fromEntries(Object.keys(SAGA.skills).map(key => [key, `SAGA.Skill.${key}`])) }),
  modifiers: modifierList(),
  // Buffs and debuffs this item can put on a creature: see module/effects.mjs.
  effects: new f.ArrayField(new f.SchemaField({
    label: new f.StringField({ required: true, blank: true }),
    // The kind of action pressing this button stands for. Empty: the item's own.
    action: new f.StringField({ required: true, blank: true, initial: "", choices: SAGA.actions }),
    applies: new f.StringField({ required: true, initial: "self", choices: ["self", "allies", "target", "enemies"] }),
    // The one it is given to pays for it, with a Force Point as a reaction: a button of theirs. (A bonus to the chosen defense is then to one of theirs.)
    theyPay: new f.BooleanField(),
    // Rules whoever carries the effect has while it lasts (a sense, for instance).
    rules: new f.SetField(new f.StringField({ choices: Object.fromEntries(SAGA.rules.map(key => [key, `SAGA.Rule.${key}`])) })),
    // Immunities whoever carries the effect has while it lasts.
    immune: new f.SetField(new f.StringField({ choices: Object.keys(SAGA.immunities) })),
    duration: new f.StringField({ required: true, initial: "round", choices: ["round", "thisTurn", "turnEnd", "minute", "encounter", "day", "manual"] }),
    // On a destiny: which of its two short-term sides this effect is. Empty on everything else.
    role: new f.StringField({ required: true, blank: true, initial: "", choices: ["", "destinyBonus", "destinyPenalty"] }),
    steps: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0 }),
    // Bonus hit points granted: a number or a formula such as "@level" or "5 + @abilities.cha.mod",
    // worked out from whoever uses the effect.
    tempHp: new f.StringField({ required: true, blank: true }),
    // The user picks a number when using it, from 1 up to this (a number or a formula such as "@bab").
    // The effect's modifiers read it as "@amount" in their formulas. Empty: nothing is asked.
    amountMax: new f.StringField({ required: true, blank: true }),
    // Only these amounts, of all up to the most ("2, 5"). Empty: any.
    amountSteps: new f.StringField({ required: true, blank: true }),
    // Conditions the creature has while the effect lasts (status ids: prone, flatFooted, blind, immobilized ...).
    statuses: new f.SetField(new f.StringField()),
    // Knocks the creature prone when applied. It stays prone until it stands: this does not end with the effect.
    prone: new f.BooleanField(),
    // Hit points given back when applied: a number or a formula, worked out from whoever uses it.
    heal: new f.StringField({ required: true, blank: true }),
    // On a Force power's paid option: dice added to the power's own damage roll.
    addsDamage: new f.StringField({ required: true, blank: true }),
    // As a way of using a power: it also drives its target back on a Strength check (a square more for every so many points; the damage of
    // being stopped by something larger); a bonus for size is no help against it; driven so many times as far; that damage once for each square.
    contestEvery: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    contestDamage: new f.StringField({ required: true, blank: true }),
    contestNoSize: new f.BooleanField(),
    contestTimes: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    contestPerSquare: new f.BooleanField(),
    // How many rounds it lasts, when not one (with a duration counted in rounds).
    rounds: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    // Whose turn its end is counted on: its user's, or the creature it is on.
    anchor: new f.StringField({ required: true, blank: true, initial: "", choices: ["", "recipient"] }),
    // On a Force power: the lowest check result that gives this effect. It is then applied by the roll itself,
    // the highest one reached, and has no button. 0: not tied to the result.
    atResult: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    // On a Force power set against a defense: given when the check beats that defense by at least this much
    // (0: on any success). Empty: not tied to the margin. Each creature beaten gets the highest one its margin reaches.
    // ---- As a way of using a Force power (on the power itself, on a Force technique for it, on a Force secret) ----
    // Chosen in the power's dialog though it has no price. (With a price it is always a choice.)
    optional: new f.BooleanField(),
    // The powers it fits, and what must be true of its user: damaging, area, cone, maintained, single, notLight,
    // notDark, noDarkSide, darkSideIsWisdom, standardOrMove, fromSelf (its area is measured from its user).
    needs: new f.SetField(new f.StringField()),
    // What it changes: the action the power takes, the action that keeps it going, its area.
    setAction: new f.StringField({ required: true, blank: true, initial: "", choices: SAGA.actions }),
    setMaintain: new f.StringField({ required: true, blank: true, initial: "", choices: SAGA.actions }),
    setArea: new f.StringField({ required: true, blank: true, initial: "", choices: ["", "cone", "line", "chosen", "square", "burst", "around", "adjacent"] }),
    setAreaRadius: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    setAreaWho: new f.StringField({ required: true, blank: true, initial: "", choices: ["", "enemies", "allies", "darkSide", "droids"] }),
    // The area's reach and the damage dice are multiplied by these (0: unchanged).
    areaTimes: new f.NumberField({ required: true, nullable: false, initial: 0, min: 0 }),
    damageTimes: new f.NumberField({ required: true, nullable: false, initial: 0, min: 0 }),
    // What is rolled, multiplied as a whole (0: unchanged); and damage that stands in for the power's own. Empty: its own.
    totalTimes: new f.NumberField({ required: true, nullable: false, initial: 0, min: 0 }),
    setDamage: new f.StringField({ required: true, blank: true }),
    // Added to the power's check; taken off the defense of those it is set against (all of them, those the dark
    // side has touched, or those with a lower Dark Side Score than its user); a descriptor the power gains.
    checkBonus: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0 }),
    defensePenalty: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    penaltyWho: new f.StringField({ required: true, blank: true, initial: "", choices: ["", "darkSide", "lowerDarkSide"] }),
    addsDescriptor: new f.StringField({ required: true, blank: true, initial: "", choices: ["", "darkSide", "lightSide"] }),
    // More of what a way of using a power can change: what the power gives for its user's next attack lasts for the
    // whole attack action; what it gives its user goes on the creature targeted instead; what it gives others its
    // user has too; the condition track's penalty is left out of the check; the targets the card names.
    setEndsOn: new f.StringField({ required: true, blank: true, initial: "", choices: ["", "attackAction"] }),
    onTarget: new f.BooleanField(),
    alsoSelf: new f.BooleanField(),
    ignoresCondition: new f.BooleanField(),
    saysTarget: new f.StringField({ required: true, blank: true }),
    // Given only where the check also meets this other defense of the creature.
    alsoVersus: new f.StringField({ required: true, blank: true, initial: "", choices: ["", "reflex", "fortitude", "will"] }),
    // What it gives goes only on creatures whose damage threshold the check meets; the power's damage ignores damage reduction.
    atThreshold: new f.BooleanField(),
    ignoreDR: new f.BooleanField(),
    // A Shield Rating its carrier has while it lasts. It is worn down as an energy shield is, and is not recharged.
    shieldRating: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    // The next damage its carrier takes is halved, or comes to nothing; that damage uses the effect up.
    nextDamage: new f.StringField({ required: true, blank: true, initial: "", choices: ["", "half", "none", "autofire"] }),
    // On a Force power that grants attacks: given only once every one of them has hit.
    afterHits: new f.BooleanField(),
    // Steps down the condition track it gives are persistent.
    persistent: new f.BooleanField(),
    // What it takes off whoever gets it, at once: conditions (status ids), the mark of a persistent condition, and
    // hazards the creature carries of these kinds (poison, disease, radiation).
    removes: new f.SetField(new f.StringField()),
    clearsPersistent: new f.BooleanField(),
    endsHazards: new f.SetField(new f.StringField()),
    // On a class: the class level it is gained at (0: from the first).
    fromLevel: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    // How many times it may be used in an encounter or a day: a number or a formula ("floor(@classLevel / 2)").
    // Empty: as often as wished. Effects with the same key share one count.
    uses: new f.StringField({ required: true, blank: true }),
    usesPer: new f.StringField({ required: true, initial: "encounter", choices: ["encounter", "day", "round", "turn"] }),
    // What sets it off by itself, and what the attack must have been: see triggers.mjs.
    trigger: new f.StringField({ required: true, blank: true, initial: "", choices: SAGA.effectTriggers }),
    triggerWhen: new f.SetField(new f.StringField({ choices: SAGA.modifierWhen })),
    // Only for a creature of at least the owner's level; a push of so many squares worked out from a formula.
    triggerNotLower: new f.BooleanField(),
    pushesFormula: new f.StringField({ required: true, blank: true }),
    // The attack it grants: with the benefit of aiming; against another defense, with the target's size bonus to it; bare-handed;
    // as an attack of opportunity; for damage of this amount (a formula: "floor(@damage / 2)").
    grantAimed: new f.BooleanField(),
    grantVersus: new f.StringField({ required: true, blank: true }),
    grantSizeBonus: new f.BooleanField(),
    grantUnarmed: new f.BooleanField(),
    grantAs: new f.StringField({ required: true, blank: true }),
    grantDamage: new f.StringField({ required: true, blank: true }),
    // Takes back the steps down the track that set it off; raises its user's Dark Side Score so much.
    undoesSteps: new f.BooleanField(),
    raisesDarkSide: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    // At most so many creatures carry its mark from one user (0: no limit): placed on another, the oldest goes.
    markLimit: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    // Offered to its owner's allies within so many squares, not to the owner (0: to the owner).
    forAllies: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    // Its attack (see strikes): a hit puts this effect itself on the creature; a miss leaves it immune to it for a day; the kinds of
    // effect it is; never against a creature of this attitude.
    strikeOnHit: new f.BooleanField(),
    strikeMissImmune: new f.BooleanField(),
    strikeKinds: new f.SetField(new f.StringField()),
    strikeNotAttitude: new f.StringField({ required: true, blank: true }),
    // Its user attunes a suit of armor of theirs.
    attunesArmor: new f.BooleanField(),
    // The damage it deals is measured against a damage threshold so much lower.
    thresholdLess: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    // Its Force Point is paid once for each of the amount chosen; the amount becomes its item's uses, and those left come back
    // as Force Points when the day ends.
    costEach: new f.BooleanField(),
    setsItemUses: new f.BooleanField(),
    // It ends effects of these kinds on its user (so many of them; 0: all).
    endsKinds: new f.SetField(new f.StringField()),
    endsCount: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    // Brought to the bottom of the track by it, the creature takes this attitude instead of falling unconscious.
    bottomAttitude: new f.StringField({ required: true, blank: true }),
    triggerUnless: new f.SetField(new f.StringField({ choices: SAGA.modifierWhen })),
    triggerGroup: new f.StringField({ required: true, blank: true }),
    // The other creature: at most so many sizes larger (empty: any), within so many squares (0: any); and the attack met this defense of it too.
    triggerSize: new f.NumberField({ required: true, nullable: true, integer: true, initial: null }),
    triggerNear: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    // Only within the point-blank range of the weapon in hand: a ranged weapon's first range band (a craft's weapon, for whoever
    // holds its station), a melee weapon's reach. See triggers.mjs pointBlankOf.
    triggerPointBlank: new f.BooleanField(),
    // Only for these, by name or word: a skill use, a Force power, a descriptor ("darkSide"), a kind of effect. Empty: any.
    triggerTags: new f.SetField(new f.StringField()),
    // What failed was set against this defense of its owner's.
    triggerVersus: new f.StringField({ required: true, blank: true, initial: "", choices: ["", "reflex", "fortitude", "will"] }),
    // Going on allies or enemies: all of them within so many squares of its user (0: those targeted).
    within: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    // Whom the attack, move or point it gives is for: its user, one ally pointed at, or every ally within those squares.
    grantTo: new f.StringField({ required: true, blank: true, initial: "", choices: ["", "ally", "allies", "follower", "followerToward", "other"] }),
    // Over once its owner next takes damage: what it gave counts against that damage (Crucitorn), and that damage is said to have met it.
    endsWhenHurt: new f.BooleanField(),
    // On whoever carries it, its source counts as concealed from them (Flash and Clear).
    givesConcealment: new f.BooleanField(),
    // ... or as totally concealed; and it makes no attacks of opportunity against its source.
    givesTotalConcealment: new f.BooleanField(),
    // ... and besides its source: the source's whole side, or whoever carries the source's mark of the same name.
    concealsAlso: new f.StringField({ required: true, blank: true, initial: "", choices: ["", "side", "marked"] }),
    noOpportunityOn: new f.BooleanField(),
    // ... or only against movement that ends beside its carrier.
    noOpportunityBeside: new f.BooleanField(),
    // Used only with a follower of its user's next to the creature aimed at (of the species `followerSpecies`, where one is named): that follower's Strength is its @followerStr.
    followerBeside: new f.BooleanField(),
    // Given to those near by itself: only to the ones its user has concealment from, or who have not noticed it (a hidden token nobody of theirs has found).
    onlyUnseenBy: new f.BooleanField(),
    // Whom its carrier may not attack: its source; whoever else its source marked with the same item; anyone but its source within so many
    // squares of the source; the source's whole side; the source, while a friend of the source's is that near; or nobody at all in melee, with the
    // source that near. Attacks of opportunity may be left free, and so may those the source has cover from.
    noAttackOn: new f.StringField({ required: true, blank: true, initial: "", choices: ["", "source", "marked", "others", "side", "companion", "melee", "any"] }),
    noAttackWithin: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    stillOpportunity: new f.BooleanField(),
    coverFrees: new f.BooleanField(),
    // It is over once its source attacks its carrier (or makes a check against it), or anyone of the carrier's side; once anyone of the source's
    // side attacks the carrier; or once its source attacks anyone or moves.
    endsWhenTried: new f.StringField({ required: true, blank: true, initial: "", choices: ["", "mine", "mineAll", "side", "any"] }),
    // Used in place of an attack of opportunity somebody provokes: offered then.
    sacrifices: new f.BooleanField(),
    // Its user may act in the surprise round though caught by surprise.
    actsSurprised: new f.BooleanField(),
    // ... but for these things alone, by name (a Force power): anything else in that round a player is refused (combat.mjs surprisedOnly). Empty: for anything.
    actsOnlyFor: new f.SetField(new f.StringField()),
    // An attack that missed deals half its damage all the same.
    halfOnMiss: new f.BooleanField(),
    // The thrown weapon that lies where it fell is back in its user's hand.
    recallsWeapon: new f.BooleanField(),
    // What answers damage by cutting it moves its owner so many steps down the condition track.
    cutSteps: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    // Bonuses of these types do nothing for its carrier, on any roll or number.
    losesEverywhere: new f.SetField(new f.StringField()),
    // A spent encounter use of another item of its user's, by name, comes back.
    regainsUse: new f.StringField({ required: true, blank: true }),
    // Over once its carrier is back at the top of the condition track.
    endsAtTop: new f.BooleanField(),
    // What it does at the start of a turn it does once, and is over; a condition its carrier is under while so far down the track (a step of it: 4 is the
    // -10 step); on a part of a weapon, offered when the die is one short of the critical range: the attack is a critical hit (parts.mjs).
    turnOnce: new f.BooleanField(),
    stepStatus: new f.StringField({ required: true, blank: true }),
    stepStatusAt: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    makesCrit: new f.BooleanField(),
    // ... or back at full hit points.
    endsAtFullHp: new f.BooleanField(),
    // Tied to a skill check: another skill its user may roll instead, and the defense of whoever it is for that is its DC. Failed, its use is kept.
    checkSkillAlt: new f.StringField({ required: true, blank: true }),
    checkVersus: new f.StringField({ required: true, blank: true, initial: "", choices: ["", "reflex", "fortitude", "will"] }),
    keepsUse: new f.BooleanField(),
    // Set off by one creature, it goes on another: an ally or an enemy its user points at, or the ally it was about ("about": the one attacked).
    landsOn: new f.StringField({ required: true, blank: true, initial: "", choices: ["", "ally", "enemy", "about"] }),
    // How many allies its user picks (a formula; empty: all of them). The attack it gives: with a weapon of this group or name ("@chosen": what its item was taken for).
    grantMost: new f.StringField({ required: true, blank: true }),
    grantGroup: new f.StringField({ required: true, blank: true }),
    // (On the attack roll, where what it gives is a vehicle's.)
    grantBonus: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0 }),
    // For the squad its user leads, on foot, or its squadron of craft: named once in a fight, at most so many (a formula). Those aboard a craft in its place.
    squad: new f.StringField({ required: true, blank: true, initial: "", choices: ["", "squad", "squadron"] }),
    squadMost: new f.StringField({ required: true, blank: true }),
    reachesCrew: new f.BooleanField(),
    // Only on those below half their hit points. Offered on its user's first turn of a fight alone. Used once its actions were spent on so many turns running.
    belowHalfOnly: new f.BooleanField(),
    firstTurnOnly: new f.BooleanField(),
    turnsRunning: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    // Bonus hit points at the start of each of its carrier's turns, never added up. A standard action of its carrier's, or an attack made with one, costs its swift action too.
    turnTempHp: new f.StringField({ required: true, blank: true }),
    costsSwift: new f.StringField({ required: true, blank: true, initial: "", choices: ["", "standard", "attack"] }),
    // The other creature loses a Force Point. It is put down anywhere so many squares beyond its user's reach. Enemies beside the ally its item marks move so many squares off.
    takesForce: new f.BooleanField(),
    placesBeyond: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    pushesAround: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    // (About its user in place of a marked ally, sparing whoever the attack was made on; only those whose defense of this kind the item's last check meets.)
    pushesAboutSelf: new f.BooleanField(),
    pushesBeats: new f.StringField({ required: true, blank: true }),
    // Another way of catching a second wind: half its hit points, or none. The second wind it gives somebody restores so many more (a formula of its giver's).
    windShare: new f.StringField({ required: true, blank: true, initial: "", choices: ["", "half", "none"] }),
    windMore: new f.StringField({ required: true, blank: true }),
    // Its user picks a talent of theirs of this tree: the bonuses it gives have no type from then on.
    untypes: new f.StringField({ required: true, blank: true }),
    // A poison for a blade in hand: its attack against Fortitude Defense on each of the creature's turns, its damage, the DC to cure it (formulas).
    poisonAttack: new f.StringField({ required: true, blank: true }),
    poisonDamage: new f.StringField({ required: true, blank: true }),
    poisonDc: new f.StringField({ required: true, blank: true }),
    // "Within so many squares" is measured to the friend who did it, not to the creature it was done to.
    nearDealer: new f.BooleanField(),
    // The hit points it gives back each turn stop at this number (a formula), and it is over once they reach it.
    turnHealMost: new f.StringField({ required: true, blank: true }),
    // Its carrier moves so many steps on the condition track when it next attacks, and the effect is over.
    attackSteps: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0 }),
    // Initiative rolled again: the new result stands, or the better one, or a new roll as the next round begins. Friends surprised who are not
    // after all: how many (a formula), within the effect's reach. See skilldeeds.mjs.
    rerollsInitiative: new f.StringField({ required: true, blank: true, initial: "", choices: ["","stands","better","nextRound"] }),
    wakesSurprised: new f.StringField({ required: true, blank: true, initial: "" }),
    // One use of a Force power handed to a friend, or taken from one. One of its user's own secrets or techniques lent to its target.
    givesPower: new f.StringField({ required: true, blank: true, initial: "", choices: ["","ally","from"] }),
    lendsLore: new f.StringField({ required: true, blank: true, initial: "", choices: ["","forceSecret","forceTechnique"] }),
    // One owned talent or feat of once an encounter, chosen, has one more use.
    addsUse: new f.BooleanField(),
    // A skill is chosen when it is used, for a modifier on "skill.@picked"; or one its target is trained in, which its carrier then is too.
    picksSkill: new f.BooleanField(),
    takesSkill: new f.BooleanField(),
    // Its carrier may use its user's modifier for any skill but Use the Force.
    lendsSkills: new f.BooleanField(),
    // Added to another item's effect: only for a target who has this same feat or talent.
    onlyShared: new f.BooleanField(),
    // For grants "askAid" / "askCheck": only those near who have one of these (a power, talent or feat, by name; commas between) are asked.
    asksOnly: new f.StringField({ required: true, blank: true, initial: "" }),
    // Its uses are counted for each creature by itself. Bonus hit points only for one at half its hit points or fewer.
    oncePerTarget: new f.BooleanField(),
    // Going on one creature, it must be this (all of them): flanked by its user, with a Dark Side Score of 1 or more, living, an ally, an enemy. A player is refused, the GM told.
    targetNeeds: new f.SetField(new f.StringField({ choices: ["flanked", "darkSide", "living", "ally", "enemy"] })),
    // Put on a creature, it ends what the same giver put there before by this name (an item's, or an effect's label): taken in its place.
    takesPlaceOf: new f.StringField({ required: true, blank: true, initial: "" }),
    // What it is called in force, where that is more than its label says ({n}: the amount of its first line).
    inForce: new f.StringField({ required: true, blank: true, initial: "" }),
    // It is over when its carrier moves, or stands up from prone.
    endsWhen: new f.SetField(new f.StringField({ choices: ["moves", "stands", "giverActs"] })),
    // With "near the other creature": that creature has it too, while it still stands.
    alsoTarget: new f.BooleanField(),
    // What it shows its user is the GM's to say: used, the GM is asked and the answer goes to the player.
    gmTells: new f.BooleanField(),
    // Its carrier counts as in its giver's line of sight while it lasts.
    seenByGiver: new f.BooleanField(),
    tempHalf: new f.BooleanField(),
    // It takes one of the uses of another item's effect, by name (Rage).
    spendsUse: new f.StringField({ required: true, blank: true, initial: "" }),
    // It goes on what its user rides.
    onMount: new f.BooleanField(),
    // With a Force power: using a dark one does not raise the Dark Side Score; so many squares further.
    sparesDarkSide: new f.BooleanField(),
    rangeMore: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    // A result lent to somebody (lendsResult) may only stand in for this defense.
    lendsDefense: new f.StringField({ required: true, blank: true, initial: "", choices: ["","reflex","fortitude","will","any"] }),
    // Its bonuses are for one melee weapon of its user's, chosen when it is used.
    marksWeapon: new f.BooleanField(),
    // ... of which kind: any weapon, one that runs on power, a melee weapon that does not. Empty: a melee weapon.
    marksWhich: new f.StringField({ required: true, blank: true, initial: "", choices: ["", "any", "powered", "unpowered"] }),
    // ... whose damage reduction then counts so many times, and which lightsabers do not ignore (0: neither).
    wardsWeapon: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    // Given to a follower: only one of this species (Protective Reaction: the akk dog).
    followerSpecies: new f.StringField({ required: true, blank: true }),
    // Not for these (a power with the Light Side descriptor); only when the other creature carries an effect of this name.
    triggerNotTags: new f.SetField(new f.StringField()),
    triggerOtherHas: new f.StringField({ required: true, blank: true }),
    // Only from the so-manieth attack of its kind (melee, ranged) that creature makes on its owner in one fight (0: from the first).
    triggerNth: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    // The reroll it makes stands, whatever it comes to (for a friend). A push is stopped at a square its user points at, no
    // further than it went. The damage it answers is held off until the round ends. Damage is taken off the vehicle's
    // shields, a point of Shield Rating for each point. The check result it was used with is lent to whoever gets it.
    rerollStands: new f.BooleanField(),
    stopsPush: new f.BooleanField(),
    holdsDamage: new f.BooleanField(),
    // A use of this Force power of its user's is spent to use it (Farseeing); "allies" or "enemies" within so many squares of the other creature, not of its user.
    spendsPower: new f.StringField({ required: true, blank: true }),
    // A charge of a carried thing of this name (a jet pack) is spent to use it. Only when the creature it is about (the ally hurt,
    // the ally attacked) carries an effect of this name (Harm's Way: the protected ally).
    spendsCharge: new f.StringField({ required: true, blank: true }),
    triggerAboutHas: new f.StringField({ required: true, blank: true }),
    // Set off only between two creatures one of whom carries an effect of this name from the other (Link: the linked pair, either way round).
    triggerBound: new f.StringField({ required: true, blank: true }),
    nearOther: new f.BooleanField(),
    cutFromShield: new f.BooleanField(),
    lendsResult: new f.BooleanField(),
    // Put on again it adds up, this many times at most (0: it only starts over).
    stackTo: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    // While it lasts: damage, or hit points, at the start or the end of each turn of whoever it is on.
    turnDamage: new f.StringField({ required: true, blank: true }),
    turnHeal: new f.StringField({ required: true, blank: true }),
    turnWhen: new f.StringField({ required: true, initial: "start", choices: ["start", "end"] }),
    turnDamageType: new f.StringField({ required: true, blank: true, initial: "" }),
    // An action it costs whoever it is on, on their next turn; and one it gives at once.
    losesAction: new f.StringField({ required: true, blank: true, initial: "", choices: ["", "standard", "move", "swift"] }),
    // "...Next": on the receiver's next turn rather than at once.
    givesAction: new f.StringField({ required: true, blank: true, initial: "", choices: ["", "standard", "move", "swift", "standardNext", "moveNext", "swiftNext", "standardMove", "tradeMoveNext"] }),
    // Actions whoever it is on cannot take for as long as it lasts. ("Only a swift action": standard and move.)
    blocksActions: new f.SetField(new f.StringField({ choices: ["standard", "move", "swift"] })),
    // Answering damage that was dealt (see damage.mjs): it is taken back and dealt again, less so much, times so much, with
    // no step down the track, as stun damage, against a threshold so much higher, never below so many hit points;
    // or its user takes it in the other's place: all, half, or as much as they choose.
    cutBy: new f.StringField({ required: true, blank: true }),
    cutTimes: new f.NumberField({ required: true, nullable: true, initial: null, min: 0 }),
    noSteps: new f.BooleanField(),
    asStun: new f.BooleanField(),
    raiseThreshold: new f.StringField({ required: true, blank: true }),
    addsTaken: new f.StringField({ required: true, blank: true }),
    leavesAt: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    // ("linked": not its user but the ally carrying an effect of the same item takes half.)
    takesFor: new f.StringField({ required: true, blank: true, initial: "", choices: ["", "all", "half", "some", "linked"] }),
    // On a talent or feat: a way of using these Force powers, by name or descriptor ("*": any). See powerOptions in force.mjs.
    powerFor: new f.SetField(new f.StringField()),
    // Shield Rating given back to an energy shield that is up. How many spent powers come back, where one would.
    restoresShield: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    // The ground round its user becomes difficult, so many squares across; it and the other creature change places.
    makesRough: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    swaps: new f.BooleanField(),
    // While it lasts, the next Force Point its carrier would spend is not taken.
    freePoint: new f.BooleanField(),
    // Which Force Point that is: any (""), or only one a Force talent asks for (see FREE_FOR in forcepoints.mjs).
    freePointFor: new f.StringField({ required: true, blank: true, initial: "", choices: ["", "forceTalent"] }),
    // As a way of using a power: the area starts from a square up to so many away; the power goes besides to an ally, or
    // one of an ally's comes to its user, for one use.
    areaFrom: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    lendsPower: new f.StringField({ required: true, blank: true, initial: "", choices: ["", "ally", "fromAlly"] }),
    // The use of a skill it lets its user make at once (grants: "use"), by its key; the power, by name or descriptor, is "regainsOnly".
    grantUse: new f.StringField({ required: true, blank: true }),
    // A check its user must make for it to work: the skill, and the DC (a formula; @damage, @dc).
    checkSkill: new f.StringField({ required: true, blank: true }),
    // As a way of using a power: a line on the card when it is chosen ("@level" is its user's level).
    cardNote: new f.StringField({ required: true, blank: true }),
    // A line whispered to the GM when it is used: what is theirs to settle ({name}: its user, {other}: whom it is about).
    tellsGm: new f.StringField({ required: true, blank: true }),
    // Set off by an attack: one thing the creature attacked holds or wears ends in its user's hand.
    seizes: new f.BooleanField(),
    // On the creature it goes on: whoever used it sees what that creature sees, for as long as it lasts.
    sharesSight: new f.BooleanField(),
    checkDc: new f.StringField({ required: true, blank: true }),
    // Added to the check that set it off ("1d6 + @abilities.wis.mod"), which is then judged again; or that check comes to nothing.
    addsToRoll: new f.StringField({ required: true, blank: true }),
    negates: new f.BooleanField(),
    regainsTimes: new f.NumberField({ required: true, nullable: false, integer: true, initial: 1, min: 1 }),
    triggerDefense: new f.StringField({ required: true, blank: true, initial: "", choices: ["", "fortitude", "fortitudeSize", "will", "threshold"] }),
    // Its user's place in the turn order: the count it becomes (a formula; @initiative, @first: ahead of every ally), for good or for
    // this round alone, not before the second round; or it changes counts with the creature it is for.
    setsInitiative: new f.StringField({ required: true, blank: true }),
    // The turn it brings is for one of these alone: talents, by name or by tree, with commas between (craftrules.mjs).
    turnNeeds: new f.StringField({ required: true, blank: true }),
    oneRound: new f.BooleanField(),
    notFirstRound: new f.BooleanField(),
    swapsInitiative: new f.BooleanField(),
    // The die that set it off is rolled again, and the worse of the two stands.
    makesReroll: new f.BooleanField(),
    // Steps on the condition track when it ends (a negative number: down); with "persistent", those are persistent.
    stepsAfter: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0 }),
    // An attack roll of its user's, bare-handed, must equal or beat the roll that set it off. Each made since their last turn costs the next 2.
    parries: new f.BooleanField(),
    // ... one that needs no fighting defensively and gets no harder each time; and one that takes the action its user has readied.
    parriesFreely: new f.BooleanField(),
    takesReadied: new f.BooleanField(),
    // Only while its armor is worn.
    whileWorn: new f.BooleanField(),
    // The lightsaber the other creature struck with goes out, and for so many rounds cannot be lit again (0: at any time). See module/duel.mjs.
    bladeOut: new f.BooleanField(),
    bladeOutFor: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    // Only where the attack that set it off beats a Grapple check too, rolled at once for its target. And: it ends the move its target is making,
    // on the square it was struck on, and any charge of theirs this turn.
    rollsGrapple: new f.BooleanField(),
    stopsMove: new f.BooleanField(),
    // Given by the check of its item's other effect, to each enemy within so many squares of the way to that one's target whose defense the check beats (0: not so given).
    onWay: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    // The check it hangs on counts as this use of a skill, by key: what bears on that use bears on it.
    checkUse: new f.StringField({ required: true, blank: true }),
    // Extra dice of damage from its user's feats and talents can be given up as damage is rolled; "@paid" is then how many.
    givesDice: new f.BooleanField(),
    // The feint it grants opens its target to an ally within so many squares, not to its user (0: to its user).
    feintFor: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    // It puts a pushed creature back where it stood. No more than one step of the hit it answers; the bottom of the track is not reached.
    undoesPush: new f.BooleanField(),
    oneStep: new f.BooleanField(),
    notBottom: new f.BooleanField(),
    // One use less of these, of those counted since its user's last turn ("block-deflect").
    forgetsRepeat: new f.StringField({ required: true, blank: true }),
    // Put on somebody, it grows each time a friend of its giver's damages them, up to "stackTo" times.
    growsWhenHurt: new f.BooleanField(),
    // Bonuses of these types do not count on its carrier's attack rolls.
    losesTypes: new f.SetField(new f.StringField()),
    // Condition already lost becomes persistent. Powers a natural 20 would bring back stay spent. Only hazards whose DC the check meets end.
    makesPersistent: new f.BooleanField(),
    forgoesPowers: new f.BooleanField(),
    meetsDc: new f.BooleanField(),
    // As a way of using a power: everyone within so many squares of the target too, as an area attack; the power's own gifts for allies
    // within so many squares as well; in place of what the power gives; ion damage that is not halved.
    aroundTarget: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    asAreaAttack: new f.BooleanField(),
    sharesWithin: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    insteadOf: new f.BooleanField(),
    fullDamage: new f.BooleanField(),
    // What it lets its user do waits for the start of their next turn.
    nextTurn: new f.BooleanField(),
    // The next attack is judged for cover from a square up to so many away, pointed at when it is used.
    shotFrom: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    // A blast from the body: its attack (a formula), the defense, the damage, half on a miss, its shape and size.
    blastDamage: new f.StringField({ required: true, blank: true }),
    blastAttack: new f.StringField({ required: true, blank: true }),
    blastDefense: new f.StringField({ required: true, blank: true }),
    blastHalf: new f.BooleanField(),
    blastArea: new f.StringField({ required: true, blank: true }),
    blastSize: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    // Damage to whoever stands within so many squares of the creature it is about: enemies or all, one of them or each, and only those the check beats.
    hurtsNear: new f.StringField({ required: true, blank: true }),
    hurtsWithin: new f.NumberField({ required: true, nullable: false, integer: true, initial: 1, min: 1 }),
    hurtsWho: new f.StringField({ required: true, blank: true }),
    hurtsOne: new f.BooleanField(),
    hurtsCheck: new f.BooleanField(),
    // The attack that set it off goes to an ally beside its user, an enemy beside them, or their mount; or is shared with a second target.
    redirects: new f.StringField({ required: true, blank: true, initial: "", choices: ["", "me", "ally", "enemy", "mount", "any"] }),
    // Through what its user rides: when that is a craft, only one of these kinds (empty: any).
    mountKinds: new f.SetField(new f.StringField({ choices: Object.keys(SAGA.vehicleKinds) })),
    // A power pack bomb: made from this (a pack), or armed (the bomb). See module/bombs.mjs.
    packBomb: new f.StringField({ required: true, blank: true, initial: "", choices: ["", "make", "arm"] }),
    grazes: new f.BooleanField(),
    // An ally and an enemy match Initiative for an attack; a fight begins with its user alone ready; the other's weapon is taken and used.
    duel: new f.BooleanField(),
    startsFight: new f.BooleanField(),
    takesWeapon: new f.BooleanField(),
    // A thing that runs on power becomes this weapon (by name), and back; the other creature is under this hazard (by name).
    turnsInto: new f.StringField({ required: true, blank: true }),
    // A spirit's own (spirit.mjs): it goes at once to a place of this kind ("darkSite"); it enters the body of the creature aimed at; and a rule of its user's that bars the effect.
    travelsTo: new f.StringField({ required: true, blank: true }),
    possesses: new f.BooleanField(),
    notWithRule: new f.StringField({ required: true, blank: true }),
    setsHazard: new f.StringField({ required: true, blank: true }),
    // Its user's mount attacks whoever it was ridden over; this power, kept going, lasts a round more by itself; a swift action put towards aiming.
    tramples: new f.BooleanField(),
    extendsPower: new f.StringField({ required: true, blank: true }),
    banksAim: new f.BooleanField(),
    // The power it answers does what the band below its result does.
    lowerTier: new f.BooleanField(),
    // About the one power that set it off: its modifiers count against that power alone; its carrier may not use that power on its giver.
    onePower: new f.BooleanField(),
    barsPower: new f.BooleanField(),
    // Used, a d20 is rolled and kept: once while it lasts it stands in for the d20 of somebody else in sight.
    keepsDie: new f.BooleanField(),
    // Once while it lasts, a defense of its carrier's that an attack or a check is made against is its giver's same defense.
    lendsOwnDefense: new f.BooleanField(),
    // Its rounds are counted by the turns of whoever it is on, not of its user ("until the end of its next turn").
    theirClock: new f.BooleanField(),
    // A creature with Evasion is moved one step less down the condition track.
    evasionLess: new f.BooleanField(),
    // It does nothing to a creature that does not see with eyes: one blinded, or without sight.
    onlySighted: new f.BooleanField(),
    // Its carrier may make no Perception check to notice its giver.
    cannotNotice: new f.BooleanField(),
    // Whom it goes on must be in sight, and trained in a skill; what "lendsLore" may not lend, by name.
    inSight: new f.BooleanField(),
    onlyTrained: new f.StringField({ required: true, blank: true }),
    lendsNot: new f.SetField(new f.StringField()),
    // Chosen for a power, its check may be rolled again: the second result stands, or the better.
    rerollsPower: new f.StringField({ required: true, blank: true, initial: "", choices: ["", "second", "better"] }),
    // While it lasts: so many sizes larger or smaller; its modifiers are for the first attack of each round.
    sizeStep: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0 }),
    eachRound: new f.BooleanField(),
    // Only while its user is under an effect of this item (by name). Set off only by a failure of at most so much, or by one of a lower level.
    needsEffect: new f.StringField({ required: true, blank: true }),
    // Set off by damage only when it was more than this defense of the owner's (a rage).
    triggerDamageOver: new f.StringField({ required: true, blank: true }),
    // A hold it puts on whoever it goes on ("grab" or "grapple"), by its user; a DC to slip it with Escape Bonds (a net).
    holds: new f.StringField({ required: true, blank: true }),
    holdDc: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    // Steps on the condition track at each turn of its carrier (with turnWhen), like turnDamage.
    turnSteps: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0 }),
    // Only on a creature its user holds: said when it is not.
    needsHold: new f.BooleanField(),
    // Ends when its user no longer holds the one it is on (a devouring, a garrote).
    whileHeld: new f.BooleanField(),
    // Its carrier cannot break or slip the holds on it; its user cannot attack with these weapons, by name, until its carrier is at 0 hit points.
    noEscape: new f.BooleanField(),
    // Its user has room for so many Small creatures under it at once: a Medium one counts as 2, a Large one as 4 (0: no limit).
    holdsUpTo: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    // Its carrier provokes an attack of opportunity from its giver by making an attack where that one threatens.
    attackProvokes: new f.BooleanField(),
    locksWeapons: new f.SetField(new f.StringField()),
    // Once its carrier is at 0 hit points: this damage each turn in place of turnDamage, and what kind it is.
    turnDamageDown: new f.StringField({ required: true, blank: true }),
    turnDamageDownType: new f.StringField({ required: true, blank: true }),
    // Brought to the bottom of the condition track by it: this condition (a status id), one step short of unconscious.
    bottomStatus: new f.StringField({ required: true, blank: true }),
    // A zone on the map round its user: a square so many squares a side, one for each user, until the encounter ends. Taking it away
    // again. What something does in its user's zone: to allies who start their turn in it, to those same allies once outside it, to
    // attacks against whoever is in it, to a second wind caught in it. See module/zone.mjs.
    // ("watched": no ground of its user's own, anywhere in sight until the end of their next turn; an enemy that moves into it can be
    // struck at once by one ally who sees it, as an attack of opportunity.)
    placesZone: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    endsZone: new f.BooleanField(),
    inZone: new f.StringField({ required: true, blank: true, initial: "", choices: ["", "start", "left", "shields", "secondWind", "rough", "watched"] }),
    // While it lasts, so many squares round its carrier are difficult ground for the other side (0: none).
    roughAround: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    // A small gun set up beside its user, by the damage of its shot; what it is comes from modifiers "placed.*". See module/turret.mjs.
    placesGun: new f.StringField({ required: true, blank: true }),
    // A free trip on whoever it goes on, with so much on the grapple check (0: none); a pull closer on an opposed check,
    // so many squares (99: next to its user), answered with Strength where "pullsStrength" says so.
    trips: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    pulls: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    pullsStrength: new f.BooleanField(),
    // ... into its user's own space. A free trip with nothing added to the check.
    pullsInto: new f.BooleanField(),
    freeTrip: new f.BooleanField(),
    // A shove back on an opposed grapple check, a square for every so many points it is lost by (0: none).
    shoves: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    triggerFailBy: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    triggerLower: new f.BooleanField(),
    // ... or only for a creature with a Dark Side Score of 1 or more.
    triggerOtherDark: new f.BooleanField(),
    // Here because its item is an heirloom (heirloom.mjs).
    heirloom: new f.BooleanField(),
    // What its own damage is ("stun", "ion"); its steps as a formula; on a way of keeping a power going: for how many rounds.
    damageKind: new f.StringField({ required: true, blank: true }),
    stepsFormula: new f.StringField({ required: true, blank: true }),
    maintainFor: new f.StringField({ required: true, blank: true }),
    strikeAttack: new f.StringField({ required: true, blank: true }),
    // As one who carries it attacks it ends for that one, and for everyone it was put on with them.
    endsTogether: new f.BooleanField(),
    // Its user counts as next to whoever carries it, for flanking, from as far as 6 squares.
    flanksFrom: new f.BooleanField(),
    // (Its carrier flanks with the space it stood in when it got the effect: Swift Flank.)
    flanksFromStart: new f.BooleanField(),
    // While it lasts, its carrier and the creature that carries this effect of its giving (by name) flank whatever stands next to both,
    // as long as the two stand next to each other.
    flanksWith: new f.StringField({ required: true, blank: true }),
    // One check of a skill ("stealth", or "stealth|the use's key") for so many allies: its result stands for theirs.
    leads: new f.StringField({ required: true, blank: true }),
    leadsMost: new f.StringField({ required: true, blank: true }),
    // A weapon built on the spot, worth at most so much, with a bonus on attacks; a talent of one's own for so many allies; so many squares of low cover.
    buildsWeapon: new f.StringField({ required: true, blank: true }),
    buildsBonus: new f.StringField({ required: true, blank: true }),
    sharesTalent: new f.StringField({ required: true, blank: true }),
    placesCover: new f.StringField({ required: true, blank: true }),
    // The weapon of the attack it answers fails. Whoever carries it pays in darkness or steps for each Force Point or Destiny Point spent.
    failsWeapon: new f.BooleanField(),
    tempts: new f.BooleanField(),
    // Set off only while its owner is in this state.
    needsState: new f.StringField({ required: true, blank: true }),
    // Only while its owner stands on ground that costs more to cross: difficult terrain, a low object marked as such on the map.
    onRoughGround: new f.BooleanField(),
    // What it asks of the creature it is put on: damaged or hit by its user since its turn began, in sight, beyond point-blank range, without cover (marking.mjs).
    markNeeds: new f.SetField(new f.StringField({ choices: ["damaged", "hit", "inSight", "beyondPointBlank", "noCover"] })),
    // An attack of its own (a ranged attack bonus): its damage, the defense it is set against, how far, and whether it heals its user as much.
    strikes: new f.StringField({ required: true, blank: true }),
    strikeVersus: new f.StringField({ required: true, blank: true }),
    strikeWithin: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    strikeHeals: new f.BooleanField(),
    // How many rounds it lasts, as a formula ("5 + @abilities.con.mod").
    roundsFormula: new f.StringField({ required: true, blank: true }),
    // With this other item as well, the Force Point it takes does not count as the round's one.
    uncountedWith: new f.StringField({ required: true, blank: true }),
    // Offered to its owner, though it has no price.
    asks: new f.BooleanField(),
    // Besides the effect itself: an attack or movement at no action, something spent that comes back, the other creature moved.
    grants: new f.StringField({ required: true, blank: true, initial: "", choices: SAGA.effectGrants }),
    grantSquares: new f.StringField({ required: true, blank: true }),
    grantSafe: new f.BooleanField(),
    // The move it grants must end within so many squares of whoever set it off (0: anywhere).
    grantEndsNear: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    // On the move it grants, each square an enemy threatens or stands in costs so many squares (0: as usual).
    grantCostThreatened: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    // The difficult ground it makes is plain ground to its maker.
    ownRough: new f.BooleanField(),
    regains: new f.StringField({ required: true, blank: true, initial: "", choices: SAGA.effectRegains }),
    // Only this power comes back, by name, or only those with this descriptor ("lightsaber form" is one). Empty: any.
    regainsOnly: new f.StringField({ required: true, blank: true }),
    pushes: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    usesKey: new f.StringField({ required: true, blank: true }),
    // Whoever gets it slips out of every grapple and pin on it.
    freesGrapple: new f.BooleanField(),
    // The next damage its carrier takes is put off: it lands at the end of the carrier's next turn.
    delaysDamage: new f.BooleanField(),
    // Given only to creatures of one kind.
    onlyKind: new f.StringField({ required: true, blank: true, initial: "", choices: ["", "living", "droid", "vehicle", "mechanical"] }),
    // With hit points given back: damage its user takes for it, a formula ("@healed" is what was given back).
    userDamage: new f.StringField({ required: true, blank: true }),
    // On a Force power: the price of using it, put on its user whenever the power works.
    isCost: new f.BooleanField(),
    // On a Force power's paid option: the user is spared the power's price (the damage, or the cost above).
    waivesCost: new f.BooleanField(),
    // On a power that can be kept going: given only when it is first used, or only when it is kept going.
    whenKept: new f.StringField({ required: true, blank: true, initial: "", choices: ["", "first", "kept"] }),
    atMargin: new f.NumberField({ required: true, nullable: true, integer: true, initial: null, min: 0 }),
    // Given when the check fails by at least this much (0: on any failure). Empty: not tied to failing.
    atFailBy: new f.NumberField({ required: true, nullable: true, integer: true, initial: null, min: 0 }),
    // Damage whoever it goes on takes when it is applied: a number, a formula or dice ("1d6", "@target.threshold").
    damage: new f.StringField({ required: true, blank: true }),
    // Steps its attitude moves: up is friendlier.
    attitude: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0 }),
    // While it is on a creature, the skill use that gave it cannot be made on that creature again.
    blocksUse: new f.BooleanField(),
    // While it is on a creature, that skill use (by its key) may be made on it once more than it otherwise could (a healing stimulant).
    allowsAgain: new f.StringField({ required: true, blank: true }),
    // While it lasts: the benefit of a talent or feat its carrier does not have (by name); a use of a Force power put in its
    // carrier's suite (by name; with "oneUse", gone once used); so many Force Points kept for rolls of these kinds only.
    // ("@picked1": the first of those chosen for the talent, see talentpicks.mjs.)
    lendsTalent: new f.StringField({ required: true, blank: true }),
    // Its user names one of their own things their signature device. Whoever carries it cannot breathe: they hold their breath, then slip (worngear.mjs).
    designates: new f.BooleanField(),
    suffocates: new f.BooleanField(),
    // A way of using a power: so many more targets (a formula); its range so many times longer, or as far as can be seen;
    // what its result moves, so many squares, up to a size, or anywhere in sight; a lent power kept to the end of the
    // encounter; a Destiny Point spent besides the Force Point; what it gives its user going on their vehicle instead.
    moreTargets: new f.StringField({ required: true, blank: true }),
    rangeTimes: new f.NumberField({ required: true, nullable: false, initial: 0, min: 0 }),
    rangeAny: new f.BooleanField(),
    movesTarget: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    // (Set off by something: only by, or on, a creature no larger than this.)
    sizeUpTo: new f.StringField({ required: true, blank: true }),
    moveAnywhere: new f.BooleanField(),
    moveTimes: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    sizeMore: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    lendKeeps: new f.BooleanField(),
    alsoDestiny: new f.BooleanField(),
    onVehicle: new f.BooleanField(),
    // Only for one who has this talent or feat (by name; several, any of them): the special use of a lightsaber form.
    needsItem: new f.StringField({ required: true, blank: true }),
    // A way of using a power: whoever its check fails against takes half; it is in force again, free, each time the power is kept going; the
    // weapon a disarm takes is damaged instead.
    missesHalf: new f.BooleanField(),
    staysChosen: new f.BooleanField(),
    harmsWeapon: new f.BooleanField(),
    // The power is used at the end of a charge: its action is the charge, and so is the attack it grants.
    atCharge: new f.BooleanField(),
    // Given with the damage a power holds back for later: to each creature as that damage reaches it, not when the power is used.
    onPulse: new f.BooleanField(),
    // Its change of attitude is a step more for every so many points the check beats the defense by.
    attitudePer: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    // Goes only on creatures of a lower level than its user's; not on a vehicle with anybody aboard.
    onlyLower: new f.BooleanField(),
    // On a Force power's option: on one creature the check beat, picked, not on all of them.
    onOne: new f.BooleanField(),
    notCrewed: new f.BooleanField(),
    // Its carrier falls prone when it ends, however it ends. It ends once its giver's side attacks, damages or wears down its carrier.
    proneAfter: new f.BooleanField(),
    endsWhenStruck: new f.BooleanField(),
    // On a way of using a power that wields weapons by itself: so many weapons more, and so much on their attack rolls.
    wieldsMore: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    wieldAttack: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0 }),
    // On a power's band that moves its target (`movesTarget`): it is pulled into the nearest free place beside the power's user. On a way of
    // using such a power: its user chooses which of those places.
    pullsBeside: new f.BooleanField(),
    choosesSpace: new f.BooleanField(),
    // Its user has, while it lasts, a language of the one it is used on: chosen among those that one has and its user has not.
    lendsLanguage: new f.BooleanField(),
    // What it gives holds only while its carrier and its giver each have a working comlink and neither is jammed (a network of minds).
    needsComlink: new f.BooleanField(),
    // While it is on its carrier, every comlink within so many squares of the carrier is jammed (1 km: 667).
    jamsComms: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    // Everyone else is concealed from its carrier ("concealment", "total").
    allConcealed: new f.StringField({ required: true, blank: true, initial: "", choices: ["", "concealment", "total"] }),
    // Damage to those near: the defense the check must reach (empty: Reflex), and its type.
    hurtsVersus: new f.StringField({ required: true, blank: true, initial: "", choices: ["", "reflex", "fortitude", "will"] }),
    hurtsType: new f.StringField({ required: true, blank: true }),
    // Uses of these names cannot answer the attacks its carrier suffers from its giver.
    barsAnswers: new f.SetField(new f.StringField()),
    // Lasts so many hours, worked out from its carrier ("@target.darkSide"); a paid option makes what the power gives last so many times as long.
    hoursFormula: new f.StringField({ required: true, blank: true }),
    lastsTimes: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    // Steps its carrier moves on the condition track with each Force power it uses (a negative number: down).
    powerSteps: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0 }),
    // On a Force power: empties a powered thing of its target's, up to the size named.
    drainsItem: new f.BooleanField(),
    // Used, it primes the weapon it is on: see ammo.mjs useShots.
    primesWeapon: new f.BooleanField(),
    // It ends once a roll is made with its bonus ticked.
    endsWhenChosen: new f.BooleanField(),
    // Used, it is put down on the map: a square so many squares a side. Whoever crosses its edge meets the hazard
    // named; whoever comes in is held there.
    placeSide: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    crossHazard: new f.StringField({ required: true, blank: true }),
    holdsInside: new f.BooleanField(),
    // Used, it is laid on the map as a strip so many squares wide, from one point toward another and no longer than so many
    // squares (a plasma bridge); switched off, it holds so many rounds more, and then whoever stands on it falls.
    placeWide: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    placeLong: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    lingers: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    // Used, it fires a tether at a point on the map so many squares away at most; its user then rides the line so many
    // squares at a time. Each firing uses one of the ropes left.
    tether: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    tetherSpeed: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    tetherRopes: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    // Riding down it covers this instead (0: the same). How many ropes one thing of that gear is, and what kind of rope it takes.
    tetherDown: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    tetherPer: new f.NumberField({ required: true, nullable: false, integer: true, initial: 1, min: 1 }),
    tetherTakes: new f.StringField({ required: true, blank: false, initial: "rope", choices: ["rope", "cable"] }),
    // On a weapon: only while it is in this form (by its label). By hand on somebody: only one this same thing holds for its user.
    inForm: new f.StringField({ required: true, blank: true, initial: "" }),
    heldByIt: new f.BooleanField(),
    // Set off by a hit: a second attack roll with the weapon, at its normal bonus, has to hit as well (it deals no damage).
    attackAgain: new f.BooleanField(),
    // An attack of its own has to reach this defense too, with the same roll.
    strikeAlso: new f.StringField({ required: true, blank: true, initial: "", choices: ["", "reflex", "fortitude", "will"] }),
    // Fixed to a door or a wall on its check, it deals so much to it each round; what bursts inward as that gives way, and its damage types (cutter.mjs).
    cuts: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    bursts: new f.StringField({ required: true, blank: true, initial: "" }),
    burstTypes: new f.SetField(new f.StringField()),
    // Set up on the map, it turns the shot of a blaster that hits it onto another target, at this penalty; and what the GM is told is left of it (bankshot.mjs).
    banks: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, max: 0 }),
    remains: new f.StringField({ required: true, blank: true, initial: "" }),
    // How many ropes it holds when full (0: it cannot be given new ones). New ones are gear marked as such (`rope`).
    tetherMost: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    // What the line lifts, in kilograms (0: not given).
    tetherLifts: new f.NumberField({ required: true, nullable: false, initial: 0, min: 0 }),
    // Used, it brings a minion: a nonheroic character from the compendium up to this level (a formula).
    bringsMinion: new f.StringField({ required: true, blank: true }),
    // The power it lets its user use goes off as it is: nothing chosen for it.
    plain: new f.BooleanField(),
    addsPower: new f.StringField({ required: true, blank: true }),
    oneUse: new f.BooleanField(),
    reserveForce: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    reserveFor: new f.SetField(new f.StringField()),
    // No button of its own: it goes on the user (or on the creature aimed at) whenever another effect of the same item is used, with the same amount.
    alongside: new f.BooleanField(),
    // Only with the effect of this label (blank: with any of the item's). For an item whose buttons each have a part that goes with them.
    alongsideOf: new f.StringField({ required: true, blank: true }),
    // The check it opens (grants a use) is made once: its result is kept while the effect lasts and judges whoever it is set against later.
    keepsResult: new f.BooleanField(),
    // What its user gets, each of their followers on the scene gets too.
    followersToo: new f.BooleanField(),
    // It lends one of the user's own talents of these trees: which is asked when it is used.
    lendsFrom: new f.SetField(new f.StringField()),
    // Offered on a chat card when a roll sets it off: on "crit" or "natural20", for rolls counting as
    // rollTarget ("attack.all", "skill.useTheForce" ...), optionally only with one weapon group.
    on: new f.StringField({ required: true, blank: true }),
    rollTarget: new f.StringField({ required: true, blank: true }),
    group: new f.StringField({ required: true, blank: true }),
    // The name of another talent or feat. This effect then has no button of its own: its text and
    // modifiers are added to that item's effects whenever the owner uses them.
    addTo: new f.StringField({ required: true, blank: true }),
    // The mark this effect leaves counts as another talent's (a talent that renews Ambush Specialist's Prime Target).
    marksAs: new f.StringField({ required: true, blank: true }),
    // It is used up by one roll: it ends after the next attack roll, or the next damage roll, that it counts for.
    endsOn: new f.StringField({ required: true, blank: true, initial: "", choices: ["", "attack", "attackAction", "damage", "check", "attackOrCheck"] }),
    // On a Force power: what choosing this effect costs. It is then chosen when the power is used, in place of
    // adding a Force Point to the check.
    cost: new f.StringField({ required: true, blank: true, initial: "", choices: ["", "forcePoint", "destinyPoint"] }),
    // The creature carrying it is flat-footed against whoever put it there.
    flatFooted: new f.BooleanField(),
    // Putting it on a creature takes this mark of the user's off that creature (the name of the item that marks).
    endsMark: new f.StringField({ required: true, blank: true }),
    // Its mark is not placed on another while one that carries it still stands; and the effect that lets that one go, with none marked while it lasts.
    oneAtATime: new f.BooleanField(),
    letsGo: new f.BooleanField(),
    // Its carrier is flat-footed against the creature it was used on (a Trick Step that was lost); used up by that one's next attack where endsOn says so.
    openToTarget: new f.BooleanField(),
    // Goes on the same creatures whenever its owner uses the item of this name; and a Force Point for the encounter at the end of its carrier's turn.
    withItem: new f.StringField({ required: true, blank: true }),
    turnForce: new f.BooleanField(),
    // Offered only when the item of this name moved the creature down the track by the same blow.
    followsSteps: new f.StringField({ required: true, blank: true }),
    // Another effect of the same item (its label) that is given up as this one is taken: for the attack's weapon, where that one is for one weapon.
    spendsEffect: new f.StringField({ required: true, blank: true }),
    // A thing of this name, out of the compendiums, made on the spot.
    makesItem: new f.StringField({ required: true, blank: true }),
    // Strings a wire across an opening; the kinds there are, are its item's effects marked as snares: how much harder they are to see, and what blows up.
    laysWire: new f.BooleanField(),
    snare: new f.BooleanField(),
    hideBonus: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0 }),
    blastOf: new f.StringField({ required: true, blank: true }),
    text: new f.StringField({ required: true, blank: true }),
    modifiers: modifierList()
  }))
});

/** Skills an item makes trained on its own, with no pick spent. */
const conditionalFeats = () => new f.ArrayField(new f.SchemaField({
  feat: new f.StringField({ required: true, blank: true }),
  skill: new f.StringField({ required: true, blank: true }),
  // ...or while another feat is held, or while an ability score is at least so much.
  needsFeat: new f.StringField({ required: true, blank: true }),
  ability: new f.StringField({ required: true, blank: true }),
  atLeast: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
  // ...and a base attack bonus of at least so much.
  bab: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
  // ...or, for the weapon chosen on the item (its weapon group), the same feat for that weapon in its place, while this feat is held for it ("Exotic Weapon Proficiency").
  chosenNeeds: new f.StringField({ required: true, blank: true })
}), { label: "SAGA.Species.conditionalFeats" });

const grantedSkills = () => new f.SetField(
  new f.StringField({ choices: Object.fromEntries(Object.keys(SAGA.skills).map(key => [key, `SAGA.Skill.${key}`])) }),
  { label: "SAGA.Item.GrantedSkills" });

export class SpeciesData extends BaseItemData {
  static defineSchema() {
    return {
      // Added to the character's typed ability scores.
      abilities: new f.SchemaField(Object.fromEntries(Object.keys(SAGA.abilities).map(key =>
        [key, new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, label: `SAGA.Ability.${key}` })]))),
      // It has the bonus feat or the bonus trained skill, not both: which is asked when a character takes it.
      featOrSkill: new f.BooleanField({ label: "SAGA.Species.featOrSkill" }),
      // Something else its taker chooses as the character is made: the climate it is adapted to, or the cybernetic enhancement or bio-implant
      // it begins with. What was chosen: the climate's key, or the name of what it was given.
      picks: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Species.picks", choices: { "": "SAGA.Species.picking.none", climate: "SAGA.Species.picking.climate", cybernetic: "SAGA.Species.picking.cybernetic", bioImplant: "SAGA.Species.picking.bioImplant" } }),
      chosen: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Species.chosen" }),
      // Alternative sets of ability modifiers the player chooses between (male or female, +2 to one of
      // two abilities ...). The chosen one, by label, is added to the modifiers above.
      variants: new f.ArrayField(new f.SchemaField({
        label: new f.StringField({ required: true, blank: true }),
        abilities: new f.SchemaField(Object.fromEntries(Object.keys(SAGA.abilities).map(key =>
          [key, new f.NumberField({ required: true, nullable: false, integer: true, initial: 0 })]))),
        // A choice that also sets size and base speed (empty, 0: the species' own).
        size: new f.StringField({ required: true, blank: true, initial: "" }),
        speed: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 })
      })),
      variant: new f.StringField({ required: true, blank: true, initial: "" }),
      // Only for followers: nobody else can take it (an akk dog, a droid made to the follower rules).
      followersOnly: new f.BooleanField({ label: "SAGA.Species.followersOnly" }),
      // As a follower it has one thing of another follower template, in place of the bonus feat and skill it would have.
      followerTrade: new f.BooleanField({ label: "SAGA.Species.followerTrade" }),
      // As a follower, its ability scores are set: the template's ability bonus is not added (the akk dog).
      setScores: new f.BooleanField({ label: "SAGA.Species.setScores" }),
      // The ability scores its members all have ("str 15, dex 13"): offered when a character takes it.
      startingScores: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Species.startingScores" }),
      // Skills that are class skills for this species whatever its classes.
      classSkills: new f.SetField(new f.StringField({ choices: Object.fromEntries(Object.keys(SAGA.skills).map(key => [key, `SAGA.Skill.${key}`])) }),
        { label: "SAGA.Species.classSkills" }),
      // Size and base speed are copied to the character when the species is dropped on the sheet.
      size: new f.StringField({ required: true, initial: "medium", choices: Object.fromEntries(Object.keys(SAGA.sizes).map(key => [key, SAGA.sizes[key].label])), label: "SAGA.Species.size" }),
      speed: int("SAGA.Species.speed", 6, { min: 0 }),
      // How far a member reaches in melee, in squares.
      reach: int("SAGA.Species.reach", SAGA.defaultReach, { min: 0 }),
      // How many hands a member has to hold things with.
      hands: int("SAGA.Species.hands", SAGA.defaultHands, { min: 0 }),
      // Natural weapons a member has: weapons of the weapons compendium, by name, given with the species.
      naturalWeapons: new f.SetField(new f.StringField(), { label: "SAGA.Species.naturalWeapons" }),
      // A droid chassis, taken like a species: the degree of droid it makes (0: not a chassis), and the
      // droid systems it comes with ("Tool x6" for six of one).
      droidDegree: int("SAGA.Species.droidDegree", 0, { min: 0, max: 5 }),
      droidSystems: new f.SetField(new f.StringField(), { label: "SAGA.Species.droidSystems" }),
      // Extra feats picked at 1st level (Human: 1).
      bonusFeats: int("SAGA.Species.bonusFeats", 0, { min: 0 }),
      bonusTrainedSkills: int("SAGA.Item.BonusTrainedSkills", 0, { min: 0 }),
      grantedSkills: grantedSkills(),
      // Feats gained only while trained in a skill: Skill Focus (Stealth) if trained in Stealth.
      conditionalFeats: conditionalFeats(),
      // Bonus feats chosen from a few when the species is taken: one entry per feat, its choices split by "|".
      featChoices: new f.SetField(new f.StringField(), { label: "SAGA.Species.featChoices" }),
      // Gear its members start with, by name from the armor and equipment compendiums.
      givesGear: new f.SetField(new f.StringField(), { label: "SAGA.Species.givesGear" }),
      // What it must wear among others, and what it is without: "Breath Mask: suffocating", "Goggles: blind" (worngear.mjs).
      needsWorn: new f.SetField(new f.StringField(), { label: "SAGA.Species.needsWorn" }),
      // Feats its members can never take, by name: a player is refused one, the GM is told.
      barsFeats: new f.SetField(new f.StringField(), { label: "SAGA.Fitted.field.barsFeats" }),
      // The world whose air it is made for: in a scene on it that gear is not needed. Dice it takes each turn while it cannot breathe for want of that gear (nativeair.mjs).
      nativeWorld: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Species.nativeWorld" }),
      unsuitedDamage: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Species.unsuitedDamage" }),
      // Parts of a droid its members may have though they are no droids.
      takesParts: new f.SetField(new f.StringField({ choices: Object.fromEntries(SAGA.droidParts.map(key => [key, `SAGA.Droid.part.${key}`])) }), { label: "SAGA.Species.takesParts" }),
      // Starting feats of a first class its members never get (Primitive).
      withholdsFeats: new f.SetField(new f.StringField(), { label: "SAGA.Species.withholdsFeats" }),
      // Steps down the condition track from hazards of these kinds are never persistent for its members.
      noPersistentFrom: new f.SetField(new f.StringField({ choices: Object.fromEntries(SAGA.effectKinds.map(key => [key, `SAGA.EffectKind.${key}`])) }), { label: "SAGA.Species.noPersistentFrom" }),
      // Weapons it knows as its own: a name, or the start of one ("Gand"), counted as proficient and not exotic.
      familiarWeapons: new f.SetField(new f.StringField(), { label: "SAGA.Species.familiarWeapons" }),
      languages: text("SAGA.Species.languages"),
      // The languages its members know, one to an entry: what a character's list starts from.
      knows: new f.SetField(new f.StringField(), { label: "SAGA.Species.knows" }),
      // Languages its members understand and cannot speak; and whether they can speak no language but those above.
      understands: new f.SetField(new f.StringField(), { label: "SAGA.Species.understands" }),
      speaksOnlyOwn: new f.BooleanField({ label: "SAGA.Species.speaksOnlyOwn" }),
      rules: rules(), immune: immune(),
      ...automation(),
      ...super.defineSchema()
    };
  }
}

export class FeatData extends BaseItemData {
  static defineSchema() {
    return {
      prerequisites: prerequisites(),
      ...needFields(),
      ...automation(),
      bonusTrainedSkills: int("SAGA.Item.BonusTrainedSkills", 0, { min: 0 }),
      grantedSkills: grantedSkills(),
      rules: rules(), immune: immune(), offerOnAttack: offer(),
      ...super.defineSchema()
    };
  }
}

/**
 * A class the character has levels in. Its numbers feed the character directly:
 * base attack adds up across classes, and the best class bonus to each defence applies.
 */
export class ClassData extends BaseItemData {
  static defineSchema() {
    const skills = Object.fromEntries(Object.keys(SAGA.skills).map(key => [key, `SAGA.Skill.${key}`]));
    return {
      levels: int("SAGA.Item.Levels", 1, { min: 0 }),
      // Levels in a nonheroic or beast class are not heroic levels: they add nothing to defenses or damage.
      nonheroic: new f.BooleanField({ label: "SAGA.Class.nonheroic" }),
      // The class of beasts: its levels give a Challenge Level of one less than their number.
      beast: new f.BooleanField({ label: "SAGA.Class.beast" }),
      // A class a droid cannot take, having no connection to the Force.
      noDroids: new f.BooleanField({ label: "SAGA.Class.noDroids" }),
      immune: immune(),
      hitDie: new f.NumberField({ required: true, nullable: false, integer: true, initial: 6,
        choices: { 4: "d4", 6: "d6", 8: "d8", 10: "d10", 12: "d12" }, label: "SAGA.Class.hitDie" }),
      bab: new f.StringField({ required: true, initial: "threeQuarters", label: "SAGA.Class.bab",
        choices: { full: "SAGA.Class.babFull", threeQuarters: "SAGA.Class.babThreeQuarters" } }),
      reflex: int("SAGA.Class.reflex"),
      fortitude: int("SAGA.Class.fortitude"),
      will: int("SAGA.Class.will"),
      forcePoints: int("SAGA.Class.forcePoints", 5, { min: 0 }),
      talents: new f.BooleanField({ initial: true, label: "SAGA.Class.grantsTalents" }),
      // A talent at every class level, not only the odd ones.
      talentEvery: new f.BooleanField({ label: "SAGA.Class.talentEvery" }),
      bonusFeats: new f.BooleanField({ initial: true, label: "SAGA.Class.grantsBonusFeats" }),
      trainedSkills: int("SAGA.Class.trainedSkills", 0, { min: 0 }),
      classSkills: new f.SetField(new f.StringField({ choices: skills }), { label: "SAGA.Class.classSkills" }),
      startingFeats: new f.SetField(new f.StringField(), { label: "SAGA.Class.startingFeats" }),
      // Starting feats only for those fit for them (an ability score, a trained skill).
      conditionalFeats: conditionalFeats(),
      // How many of the starting feats a character of this class chooses at 1st level (0: all of them).
      startingFeatPicks: int("SAGA.Class.startingFeatPicks", 0, { min: 0 }),
      talentTrees: new f.SetField(new f.StringField(), { label: "SAGA.Class.talentTrees" }),
      bonusFeatList: new f.SetField(new f.StringField(), { label: "SAGA.Class.bonusFeatList" }),
      startingCredits: text("SAGA.Class.startingCredits"),
      // A prestige class: what a character needs before taking its first level.
      prestige: new f.BooleanField({ label: "SAGA.Class.prestige" }),
      minLevel: int("SAGA.Class.minLevel", 0, { min: 0 }),
      minBab: int("SAGA.Class.minBab", 0, { min: 0 }),
      needSkills: new f.SetField(new f.StringField({ choices: skills }), { label: "SAGA.Class.needSkills" }),
      // Feats needed, by name. "A | B": either will do.
      needFeats: new f.SetField(new f.StringField(), { label: "SAGA.Class.needFeats" }),
      // So many talents, from any of the trees named; or so many Force talents.
      needTalents: int("SAGA.Class.needTalents", 0, { min: 0 }),
      needTalentTrees: new f.SetField(new f.StringField(), { label: "SAGA.Class.needTalentTrees" }),
      needForceTalents: new f.BooleanField({ label: "SAGA.Class.needForceTalents" }),
      // Talents, droid systems and a Force tradition needed by name.
      needTalentNames: new f.SetField(new f.StringField(), { label: "SAGA.Class.needTalentNames" }),
      needSystems: new f.SetField(new f.StringField(), { label: "SAGA.Class.needSystems" }),
      needTradition: text("SAGA.Class.needTradition"),
      needTechniques: int("SAGA.Class.needTechniques", 0, { min: 0 }),
      needPowers: new f.SetField(new f.StringField(), { label: "SAGA.Class.needPowers" }),
      needDarkSideWis: new f.BooleanField({ label: "SAGA.Class.needDarkSideWis" }),
      needDroid: new f.BooleanField({ label: "SAGA.Class.needDroid" }),
      needSpecies: text("SAGA.Class.needSpecies"),
      needSpecial: text("SAGA.Class.needSpecial"),
      // Membership of an organization of one of these kinds (business, enforcement, military ...); a lightsaber of the character's own making.
      needOrgTypes: new f.SetField(new f.StringField(), { label: "SAGA.Class.needOrgTypes" }),
      needBuiltLightsaber: new f.BooleanField({ label: "SAGA.Class.needBuiltLightsaber" }),
      // Class features: the class level each is first gained at, its name and its rule.
      features: new f.ArrayField(new f.SchemaField({ level: int("", 1, { min: 1 }), name: new f.StringField({ required: true, blank: true }), text: new f.StringField({ required: true, blank: true }) }), { label: "SAGA.Class.features" }),
      // The class levels at which a Force technique, and a Force secret, is gained.
      techniqueLevels: new f.SetField(new f.StringField(), { label: "SAGA.Class.techniqueLevels" }),
      secretLevels: new f.SetField(new f.StringField(), { label: "SAGA.Class.secretLevels" }),
      // What its features add as plain numbers. A formula may use @classLevel: the levels in this class.
      modifiers: modifierList(),
      // What a feature lets the character put on a creature (an assassin's mark): a button for each on the Core tab.
      effects: automation().effects,
      rules: rules(),
      // At these class levels one more thing is chosen: a talent from a tree kept for it (a medic's secrets), or one of one's own from these trees.
      pickLevels: new f.SetField(new f.StringField(), { label: "SAGA.Class.pickLevels" }),
      pickTree: text("SAGA.Class.pickTree"),
      pickOwn: new f.SetField(new f.StringField(), { label: "SAGA.Class.pickOwn" }),
      // Its talents may come from any Force talent tree. More Destiny Points with each of its levels.
      anyForceTree: new f.BooleanField({ label: "SAGA.Class.anyForceTree" }),
      moreDestiny: int("SAGA.Class.moreDestiny", 0, { min: 0 }),
      // What it gives counts only while the Dark Side Score is at least Wisdom; no more levels of it once that is so.
      keepDarkness: new f.BooleanField({ label: "SAGA.Class.keepDarkness" }),
      refusesDark: new f.BooleanField({ label: "SAGA.Class.refusesDark" }),
      // Goods one may have by it: worth so much (a formula), of these kinds; paid for or not; every level's share adding up or not; craft too.
      goods: new f.ArrayField(new f.SchemaField({ name: new f.StringField({ required: true, blank: true }), each: new f.StringField({ required: true, blank: true }),
        availability: new f.SetField(new f.StringField({ choices: SAGA.availabilities })), fromLevel: int("", 1, { min: 1 }), pays: new f.BooleanField(), adds: new f.BooleanField(), craft: new f.BooleanField() }), { label: "SAGA.Class.goods" }),
      // Skill uses a feature gives, by their key.
      grantsUses: new f.SetField(new f.StringField(), { label: "SAGA.Item.GrantsUses" }),
      ...super.defineSchema()
    };
  }

  /** Two starting feats used to carry their terms in their names. */
  static migrateData(source) {
    const terms = { "Linguist (requires Intelligence 13)": { feat: "Linguist", ability: "int", atLeast: 13 },
      "Shake It Off (requires Constitution 13 and trained in Endurance)": { feat: "Shake It Off", skill: "endurance", ability: "con", atLeast: 13 } };
    if ( Array.isArray(source?.startingFeats) && source.startingFeats.some(n => n in terms) ) {
      const old = source.startingFeats.filter(n => n in terms);
      source.startingFeats = source.startingFeats.filter(n => !(n in terms));
      source.conditionalFeats = [...(source.conditionalFeats ?? []), ...old.map(n => terms[n]).filter(t => !(source.conditionalFeats ?? []).some(c => c.feat === t.feat))];
    }
    return super.migrateData(source);
  }

  /** Base attack bonus these class levels contribute. */
  get baseAttack() {
    return this.bab === "full" ? this.levels : Math.floor(this.levels * 0.75);
  }

  /** Hit points granted when this is the character's very first level: three times the hit die. */
  get firstLevelHp() {
    return this.nonheroic ? this.hitDie : this.hitDie * 3;
  }
}

export class TalentData extends BaseItemData {
  static defineSchema() {
    return {
      tree: text("SAGA.Item.TalentTree"),
      // A Force talent counts for anything that scales with the number of Force talents.
      forceTalent: new f.BooleanField({ label: "SAGA.Item.ForceTalent" }),
      // Slow work with the Force (making a talisman): shown under Force Practice as well.
      practice: new f.BooleanField({ label: "SAGA.Item.Practice" }),
      // Weapons its owner uses as ones of another group ("Siang Lance|Rifles").
      familiarWeapons: new f.SetField(new f.StringField(), { label: "SAGA.Species.familiarWeapons" }),
      // Who may take it besides the classes that list its tree.
      openTo: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Item.OpenTo",
        choices: Object.fromEntries(SAGA.treeAccess.map(key => [key, `SAGA.OpenTo.${key || "classes"}`])) }),
      prerequisites: prerequisites(),
      ...needFields(),
      ...automation(),
      grantedSkills: grantedSkills(),
      // Talents chosen for it, so many: from this tree ("@open": any tree but a prestige class's). They come with it, or are only
      // lent by its own effects ("@picked1" as the talent lent). Those chosen, by name: see talentpicks.mjs.
      picksFrom: text("SAGA.Talent.picksFrom"),
      picksCount: int("SAGA.Talent.picksCount", 0, { min: 0 }),
      picksLend: new f.BooleanField({ label: "SAGA.Talent.picksLend" }),
      picked: new f.SetField(new f.StringField(), { label: "SAGA.Talent.picked" }),
      rules: rules(), immune: immune(), offerOnAttack: offer(),
      // The followers it brings, what it gives them, and what it lets their leader have them do: see followers.mjs.
      follower: new f.SchemaField({
        gives: int("SAGA.Follower.field.gives", 0, { min: 0 }),
        most: int("SAGA.Follower.field.most", 0, { min: 0 }),
        species: text("SAGA.Follower.field.species"),
        armorFeat: new f.BooleanField({ label: "SAGA.Follower.field.armorFeat" }),
        feats: new f.SetField(new f.StringField(), { label: "SAGA.Follower.field.feats" }),
        skills: new f.SetField(new f.StringField({ choices: Object.fromEntries(Object.keys(SAGA.skills).map(key => [key, `SAGA.Skill.${key}`])) }), { label: "SAGA.Follower.field.skills" }),
        allFeats: new f.SetField(new f.StringField(), { label: "SAGA.Follower.field.allFeats" }),
        allBab: int("SAGA.Follower.field.allBab", 0, { min: 0 }),
        allSpecies: text("SAGA.Follower.field.allSpecies")
      }),
      orders: new f.ArrayField(new f.SchemaField({
        label: new f.StringField({ required: true, blank: true }),
        // What it takes of the leader's turn, what the follower then does, and whether one of them does it or all.
        action: new f.StringField({ required: true, blank: true, initial: "standard", choices: SAGA.actions }),
        does: new f.StringField({ required: true, initial: "attack", choices: ["attack", "move", "check"] }),
        who: new f.StringField({ required: true, initial: "one", choices: ["one", "all"] }),
        // A move: squares beyond the follower's speed. An attack: what is added to its roll, only with a ranged weapon, and whether it may move its speed first.
        squares: int("", 0), attack: int("", 0), ranged: new f.BooleanField(), moves: new f.BooleanField(),
        // The leader attacks as well, with the same bonus or penalty.
        leaderToo: new f.BooleanField(),
        skill: new f.StringField({ required: true, blank: true, initial: "" }),
        // Once it has been given, it can be given again to another follower until the leader's next turn, at no cost.
        chain: new f.BooleanField()
      }), { label: "SAGA.Follower.orders" }),
      ...super.defineSchema()
    };
  }
}

/**
 * What a follower is made from: one of the templates its leader chooses between. The ability is picked when the
 * follower is made, and so are a feat ("A | B": one of the two) and a skill where the template leaves them open.
 * A follower may have one thing of another template besides (a human has): a second copy that says which ("only").
 */
export class FollowerTemplateData extends BaseItemData {
  static defineSchema() {
    const abilities = Object.fromEntries(Object.entries(SAGA.abilities).map(([key, label]) => [key, label]));
    return {
      abilityChoices: new f.SetField(new f.StringField({ choices: abilities }), { label: "SAGA.Follower.field.abilityChoices" }),
      abilityBonus: int("SAGA.Follower.field.abilityBonus", 2),
      ability: new f.StringField({ required: true, blank: true, initial: "", choices: abilities, label: "SAGA.Follower.field.ability" }),
      baseAttack: new f.StringField({ required: true, initial: "threeQuarters", label: "SAGA.Class.bab",
        choices: { full: "SAGA.Class.babFull", threeQuarters: "SAGA.Class.babThreeQuarters" } }),
      feats: new f.SetField(new f.StringField(), { label: "SAGA.Follower.field.templateFeats" }),
      grantedSkills: grantedSkills(),
      skillPicks: int("SAGA.Follower.field.skillPicks", 0, { min: 0 }),
      only: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Follower.field.only",
        choices: Object.fromEntries(["", "ability", "defense", "feat", "skill", "attack"].map(key => [key, `SAGA.Follower.only.${key || "all"}`])) }),
      modifiers: modifierList(),
      ...super.defineSchema()
    };
  }
}

/**
 * A destiny a character pursues. Its modifiers are its permanent benefits: they count once it is
 * fulfilled. Two of its effects are its Destiny Bonus and Destiny Penalty (their "role").
 */
export class DestinyData extends BaseItemData {
  static defineSchema() {
    return {
      status: new f.StringField({ required: true, initial: "active", label: "SAGA.Destiny.status",
        choices: { active: "SAGA.Destiny.statusActive", fulfilled: "SAGA.Destiny.statusFulfilled" } }),
      // Chosen by the GM and not yet known to the player: the card shows them only that it exists.
      secret: new f.BooleanField({ label: "SAGA.Destiny.secret" }),
      // Bound to a ship: aboard it, a Destiny Point can be spent on the ship (see destiny.mjs). The ship, once known.
      shipUses: new f.BooleanField({ label: "SAGA.Destiny.shipUses" }),
      linkedShip: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Item.linkedShip" }),
      // What this character's destiny is in particular: whom to redeem, what to destroy.
      goal: text("SAGA.Destiny.goal"),
      // Force Points the Destiny Bonus gives, and the Destiny Penalty takes. A character with none to
      // lose takes the destiny's penalty effect instead.
      bonusForcePoints: int("SAGA.Destiny.bonusForcePoints", 0, { min: 0 }),
      penaltyForcePoints: int("SAGA.Destiny.penaltyForcePoints", 0, { min: 0 }),
      // On fulfilment: Force Points gained, the Dark Side Score rising to the Wisdom score, and anything
      // else in words.
      fulfilledForcePoints: int("SAGA.Destiny.fulfilledForcePoints", 0, { min: 0 }),
      fulfilledDarkSide: new f.BooleanField({ label: "SAGA.Destiny.fulfilledDarkSide" }),
      fulfilledText: text("SAGA.Destiny.fulfilledText"),
      // The item made an heirloom in place of all that (heirloom.mjs), by the name it had.
      heirloom: new f.StringField({ required: true, blank: true, initial: "" }),
      ...automation(),
      ...super.defineSchema()
    };
  }
}

export class ForcePowerData extends BaseItemData {
  static defineSchema() {
    return {
      spent: new f.BooleanField({ label: "SAGA.Item.Spent" }),
      // What its result shows its user is the GM's to say: the GM is asked and the answer goes to the player (learns.mjs).
      learns: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.SkillUse.learns", choices: { "": "SAGA.SkillUse.learnsKind.none", gm: "SAGA.SkillUse.learnsKind.gm" } }),
      // Words modifiers can ask for, besides the power's name and its descriptors.
      tags: new f.SetField(new f.StringField(), { label: "SAGA.Item.RollTags" }),
      descriptors: new f.SetField(new f.StringField({ choices: Object.fromEntries(SAGA.forceDescriptors.map(key => [key, `SAGA.ForcePower.descriptor.${key}`])) }), { label: "SAGA.ForcePower.descriptors" }),
      // The lightsaber form it belongs to, if it is a form power.
      form: text("SAGA.ForcePower.form"),
      target: text("SAGA.ForcePower.target"),
      // How far away, in squares, its target may be (1: next to its user; 0: not measured). Only said on the card.
      range: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0, label: "SAGA.ForcePower.range" }),
      // It works only on whom its user sees, or on whom can hear its user.
      needsSight: new f.BooleanField({ label: "SAGA.ForcePower.needsSight" }),
      needsHearing: new f.BooleanField({ label: "SAGA.ForcePower.needsHearing" }),
      // The defense of the target that the Use the Force check is set against.
      versus: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.ForcePower.versus",
        choices: { "": "SAGA.ForcePower.versusNone", reflex: "SAGA.Defense.reflex", fortitude: "SAGA.Defense.fortitude", will: "SAGA.Defense.will" } }),
      // What it does by check result: each band from its DC up to the next band's, with the damage it deals if any.
      tiers: new f.ArrayField(new f.SchemaField({ dc: int("SAGA.Item.RegimenDC", 15, { min: 0 }), text: new f.StringField({ required: true, blank: true }),
        damage: new f.StringField({ required: true, blank: true }),
        // So many rounds it lasts by itself; the side of the square it fills.
        rounds: int("", 0, { min: 0 }), size: int("", 0, { min: 0 }) }), { label: "SAGA.ForcePower.tiers" }),
      // What its damage is. Empty: of the Force, and of no other kind.
      damageType: new f.StringField({ required: true, blank: true, initial: "", choices: { "": "SAGA.DamageType.force", ...Object.fromEntries(SAGA.damageTypes.filter(key => !["force", "ion", "stun"].includes(key)).map(key => [key, `SAGA.DamageType.${key}`])) }, label: "SAGA.Item.DamageType" }),
      // The square it fills stays there while it lasts: it deals its damage to whoever comes in or starts a turn inside. And it conceals.
      stays: new f.BooleanField({ label: "SAGA.ForcePower.stays" }),
      conceals: new f.BooleanField({ label: "SAGA.ForcePower.conceals" }),
      // Damage it deals whatever the result, for a power with no bands; and whether a target it fails against takes half.
      damage: text("SAGA.Item.Damage"),
      halfOnMiss: new f.BooleanField({ label: "SAGA.ForcePower.halfOnMiss" }),
      // Its check is set against an attack roll made on its user: asked for when it is used.
      versusAttack: new f.BooleanField({ label: "SAGA.ForcePower.versusAttack" }),
      // It takes hold only of these: a creature with a Dark Side Score.
      onlyOn: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.ForcePower.onlyOn", choices: { "": "SAGA.ForcePower.onlyOnKind.any", darkSide: "SAGA.ForcePower.onlyOnKind.darkSide" } }),
      // What its plain use is called in the list of the ways it may be used, where it is one of them (Resist Force: Reflex Defense).
      usualLabel: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.ForcePower.usualLabel" }),
      // Lightsaber attacks it lets its user make, once its check reaches a result: made from its card, at no action
      // of their own, and tagged with the power's name so that what it gives can be for those attacks alone.
      attacks: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0, label: "SAGA.ForcePower.attacks" }),
      // Its damage is ion damage; a natural 20 doubles it.
      ion: new f.BooleanField({ label: "SAGA.ForcePower.ion" }),
      critDoubles: new f.BooleanField({ label: "SAGA.ForcePower.critDoubles" }),
      // An area attack: a creature with cover takes nothing when the check fails against it, and Evasion counts.
      areaAttack: new f.BooleanField({ label: "SAGA.ForcePower.areaAttack" }),
      // It works on its user alone (what is only for such powers looks here).
      selfOnly: new f.BooleanField({ label: "SAGA.ForcePower.selfOnly" }),
      // The area it fills, placed on the map when it is used: whoever is inside is whom it is set against.
      area: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.ForcePower.area",
        choices: { "": "SAGA.Area.kind.none", cone: "SAGA.Area.kind.cone", square: "SAGA.Area.kind.square", burst: "SAGA.Area.kind.burst",
          around: "SAGA.Area.kind.around", adjacent: "SAGA.Area.kind.adjacent" } }),
      areaRadius: int("SAGA.Item.AreaRadius", 1, { min: 1 }),
      // Whom an area round its user takes in.
      areaWho: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.ForcePower.areaWho",
        choices: { "": "SAGA.ForcePower.who.all", enemies: "SAGA.ForcePower.who.enemies", allies: "SAGA.ForcePower.who.allies", darkSide: "SAGA.ForcePower.who.darkSide", droids: "SAGA.ForcePower.who.droids" } }),
      // Kept going from round to round with this action and a new check. Empty: it cannot be.
      maintain: new f.StringField({ required: true, blank: true, initial: "", choices: Object.fromEntries(SAGA.actions.filter(Boolean).map(key => [key, `SAGA.Action.${key}`])), label: "SAGA.ForcePower.maintain" }),
      // Damage taken while keeping it going calls for a Use the Force check (DC 15 + the damage) or it ends.
      // When its damage falls, in a fight: at once, on each creature that starts its turn in its area, or on its
      // targets at the end of its user's turn.
      damageWhen: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.ForcePower.damageWhen",
        choices: { "": "SAGA.ForcePower.when.now", turnStart: "SAGA.ForcePower.when.turnStart", userTurnEnd: "SAGA.ForcePower.when.userTurnEnd" } }),
      maintainHurt: new f.BooleanField({ label: "SAGA.ForcePower.maintainHurt" }),
      // Creatures larger than Medium add to the defense it is set against (Large +5, Huge +10, Gargantuan +20, Colossal +50).
      sizeBonus: new f.BooleanField({ label: "SAGA.ForcePower.sizeBonus" }),
      // What every target adds to that defense (a disarm: 10); an effect tied to a result may take some of it off ("defensePenalty").
      versusBonus: int("SAGA.ForcePower.versusBonus", 0, { min: 0 }),
      // Its check stands for a disarm: at once where it is set against a defense, else once an attack it grants has done damage.
      disarms: new f.BooleanField({ label: "SAGA.ForcePower.disarms" }),
      // Cannot be kept going after a check that failed against the target.
      keepNeedsHit: new f.BooleanField({ label: "SAGA.ForcePower.keepNeedsHit" }),
      // Kept going only by one who has not moved since it was used.
      keepNeedsStill: new f.BooleanField({ label: "SAGA.ForcePower.keepNeedsStill" }),
      // Used only by one in this state (two lightsabers in hand): a player is refused, the GM warned.
      needsState: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.ForcePower.needsState", choices: { "": "SAGA.ForcePower.needsStateNone", ...Object.fromEntries(SAGA.wielderStates.map(k => [k, `SAGA.State.${k}`])) } }),
      // It wields a one-handed melee weapon of its user's by itself: that weapon attacks with base attack bonus + this ability, and deals its
      // own damage + half the heroic level + this ability, for as long as the power is kept going. Empty: it wields nothing.
      wields: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.ForcePower.wields", choices: { "": "SAGA.ForcePower.wieldsNone", str: "SAGA.Ability.str", dex: "SAGA.Ability.dex", con: "SAGA.Ability.con", int: "SAGA.Ability.int", wis: "SAGA.Ability.wis", cha: "SAGA.Ability.cha" } }),
      // Each of the attacks it grants is made at a different creature.
      attacksApart: new f.BooleanField({ label: "SAGA.ForcePower.attacksApart" }),
      // The attacks it grants do half damage when they miss.
      attacksMissHalf: new f.BooleanField({ label: "SAGA.ForcePower.attacksMissHalf" }),
      // Set against the check of the Force power it answers: equalled, that power does nothing; beaten by 5, it may be turned on its user.
      rebukes: new f.BooleanField({ label: "SAGA.ForcePower.rebukes" }),
      // Its damage is done by hurling what it moved at a second creature, whose Reflex Defense the check must reach. That ends the power.
      hurls: new f.BooleanField({ label: "SAGA.ForcePower.hurls" }),
      // A flying or hovering target may answer it with a grapple check: equal to the power's or better, it is not moved.
      grappleAnswers: new f.BooleanField({ label: "SAGA.ForcePower.grappleAnswers" }),
      // Not of the dark side for one with this talent (by name).
      notDarkWith: text("SAGA.ForcePower.notDarkWith"),
      // Set against the target's Strength check instead of a defense: beaten, it is driven back a square and one more for every so many points
      // (0: its check is not set against Strength), and takes this damage if something larger stops it.
      pushEvery: int("SAGA.ForcePower.pushEvery", 0, { min: 0 }),
      pushDamage: text("SAGA.ForcePower.pushDamage"),
      // The rest of its rule: what a Force Point or Destiny Point adds, how it is maintained.
      special: text("SAGA.ForcePower.special"),
      // Its Use is offered in the attack dialog (a power used as part of making an attack).
      offerOnAttack: offer(),
      ...automation(),
      ...super.defineSchema()
    };
  }
}

/** A Force technique: a lasting improvement to a Force power or to a use of the Use the Force skill. */
export class ForceTechniqueData extends BaseItemData {
  static defineSchema() {
    return { power: text("SAGA.Item.ForcePowerImproved"), ...automation(), rules: rules(), immune: immune(), ...super.defineSchema() };
  }
}

/** An Unleashed Ability: for a Destiny Point, whoever has the feat for it and what it builds on may use it. See unleashed.mjs. */
export class UnleashedData extends BaseItemData {
  static defineSchema() {
    return {
      // The talents, feats, powers and species abilities it asks for, by name; and whether it asks for Force Sensitivity.
      needs: new f.SetField(new f.StringField(), { label: "SAGA.Unleashed.needs" }),
      sensitive: new f.BooleanField({ label: "SAGA.Unleashed.sensitive" }),
      // The Force power it is a way of using: it is then offered when that power is used. Empty: used by itself.
      power: text("SAGA.Item.ForcePowerImproved"), ...automation(), rules: rules(), immune: immune(), ...super.defineSchema()
    };
  }
}

/** A Force secret: activated by spending a Force Point or a Destiny Point when a Force power is used. */
export class ForceSecretData extends BaseItemData {
  static defineSchema() {
    return {
      cost: new f.StringField({ required: true, blank: true, initial: "force", label: "SAGA.Item.SecretCost",
        choices: { "": "SAGA.ForceLore.cost.none", force: "SAGA.ForceLore.cost.force", destiny: "SAGA.ForceLore.cost.destiny", either: "SAGA.ForceLore.cost.either" } }),
      power: text("SAGA.Item.ForcePowerImproved"), ...automation(), rules: rules(), immune: immune(), ...super.defineSchema()
    };
  }
}

/** A Force regimen: an exercise whose benefit, set by a Use the Force check, lasts 24 hours. */
export class ForceRegimenData extends BaseItemData {
  static defineSchema() {
    return {
      time: text("SAGA.Item.RegimenTime"),
      needs: text("SAGA.Item.RegimenNeeds"),
      // The benefit by check result: each band from its DC up to the next band's. What a band gives is the modifiers and
      // effects whose "from result" (atResult) is that band's DC (0: whatever the band).
      tiers: new f.ArrayField(new f.SchemaField({ dc: int("SAGA.Item.RegimenDC", 15, { min: 0 }), text: new f.StringField({ required: true, blank: true }) }), { label: "SAGA.Item.RegimenTiers" }),
      // The check takes a penalty equal to the Dark Side Score (Vo'ren's cadences).
      darkSidePenalty: new f.BooleanField({ label: "SAGA.Item.DarkSidePenalty" }),
      ...automation(), ...super.defineSchema()
    };
  }
}

/** A Force tradition: it opens its talent tree to a Force-sensitive member. */
export class ForceTraditionData extends BaseItemData {
  static defineSchema() {
    return {
      tree: text("SAGA.Item.TraditionTree"),
      // Who may join: a species (or several, separated by commas), a least Dark Side Score, and anything else in words.
      species: text("SAGA.Item.TraditionSpecies"),
      darkSide: int("SAGA.Item.TraditionDarkSide", 0, { min: 0 }),
      requirements: text("SAGA.Item.Requirements"),
      // Besides: membership of an organization of one of these kinds; one of these powers or talents, by name; and a condition only the GM can judge (the words above).
      needOrgTypes: new f.SetField(new f.StringField(), { label: "SAGA.Class.needOrgTypes" }),
      needItems: new f.SetField(new f.StringField(), { label: "SAGA.Item.TraditionItems" }),
      gmJudges: new f.BooleanField({ label: "SAGA.Item.TraditionGm" }),
      ...automation(), ...super.defineSchema()
    };
  }
}

/** An equipment upgrade: fitted to one weapon, suit of armor or piece of equipment, using that item's upgrade slots. */
export class UpgradeData extends BaseItemData {
  static defineSchema() {
    return {
      kind: new f.StringField({ required: true, initial: "universal", label: "SAGA.Upgrade.kindField", choices: Object.fromEntries(SAGA.upgrades.kinds.map(key => [key, `SAGA.Upgrade.kind.${key}`])) }),
      slots: int("SAGA.Upgrade.slots", 1, { min: 0 }),
      // It goes in a helmet: the armor it is fitted to has one.
      helmet: new f.BooleanField({ label: "SAGA.Item.Helmet" }),
      cost: int("SAGA.Item.Cost", 0, { min: 0 }),
      costText: text("SAGA.Item.CostText"),
      // A price that depends on the item it goes on: this many per cent of that item's cost, on top of the cost above.
      costShare: int("SAGA.Upgrade.costShare", 0, { min: 0 }),
      // The least it costs, whatever the share comes to.
      costMin: int("SAGA.Upgrade.costMin", 0, { min: 0 }),
      // A modification made by someone with the skill for it, not a part bought and fitted: what the one doing
      // the work needs, the check and the time it takes, and what becomes of the credits when the check fails.
      needsRule: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Upgrade.needsRule", choices: { "": "SAGA.Upgrade.needsNothing", ...Object.fromEntries(SAGA.rules.map(key => [key, `SAGA.Rule.${key}`])) } }),
      fitDc: int("SAGA.Upgrade.fitDc", 0, { min: 0 }),
      fitDaysPer: int("SAGA.Upgrade.fitDaysPer", 0, { min: 0 }),
      // A bought one with a check of its own: how long fitting it takes. Empty: as long as its slots say.
      fitTime: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Upgrade.fitTime", choices: { "": "SAGA.Upgrade.fitTimeSlots", ...Object.fromEntries(Object.keys(SAGA.upgrades.timeHours).map(key => [key, key])) } }),
      failLoses: new f.BooleanField({ label: "SAGA.Upgrade.failLoses" }),
      // How many times its cost it adds to what the item is worth.
      worthTimes: int("SAGA.Upgrade.worthTimes", 1, { min: 0 }),
      // A crystal: the colour it gives a lightsaber's blade, and how many squares the blade then lights (0: as any blade).
      bladeColor: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Item.BladeColor", choices: { "": "SAGA.Blade.noColor", ...Object.fromEntries(Object.keys(SAGA.blade.colors).map(key => [key, `SAGA.Blade.color.${key}`])) } }),
      bladeGlow: int("SAGA.Upgrade.bladeGlow", 0, { min: 0 }),
      // What it changes the DC of building a lightsaber by; and, for a crystal that can be grown, the DC of the Use the Force check (0: it is found).
      buildDcAdd: int("SAGA.Upgrade.buildDcAdd", 0),
      growDc: int("SAGA.Upgrade.growDc", 0, { min: 0 }),
      // Only one upgrade of the same set on an item; and only one of this very upgrade.
      alone: text("SAGA.Upgrade.alone"),
      // Fitted, it lets its item have one more upgrade of this set.
      oneMoreOf: text("SAGA.Upgrade.oneMoreOf"),
      // On a weapon with a second setting (a dual-phase lightsaber with two crystals): the form of the weapon it works in. Empty: in every form.
      inForm: text("SAGA.Upgrade.inForm"),
      // It makes its weapon exotic (see its changes): those of these species wield the weapon as it was, with no feat for it.
      nativeTo: new f.SetField(new f.StringField(), { label: "SAGA.Upgrade.nativeTo" }),
      // Whoever its weapon damages comes under this hazard (by name): a blade that sets what it cuts on fire.
      setsHazard: text("SAGA.Upgrade.setsHazard"),
      // What a natural 1 on an attack with its weapon does to the weapon (parts.mjs): the blade goes out and stays out until its wielder's next turn
      // is over, or the weapon is disabled until repaired. And the highest natural roll that counts as a natural 1 with it (0: only a 1).
      fumble: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Upgrade.fumble", choices: { "": "SAGA.Upgrade.fumbles.none", out: "SAGA.Upgrade.fumbles.out", disabled: "SAGA.Upgrade.fumbles.disabled" } }),
      fumbleUpTo: int("SAGA.Upgrade.fumbleUpTo", 0, { min: 0 }),
      // Rounds its weapon cannot be fired for once more than one shot has left it in a round (0: it does not overheat).
      overheats: int("SAGA.Upgrade.overheats", 0, { min: 0 }),
      // A lightsaber's hilt: its blade can be locked on (it then stays lit out of the hand); lighting it takes a Use the Force check of this DC;
      // it is trapped (the damage to whoever lights it without disarming the trap, its type, and the Perception DC that finds the trap);
      // it hangs by a cord (whoever disarms its wielder cannot take it).
      bladeLock: new f.BooleanField({ label: "SAGA.Upgrade.bladeLock" }),
      lightDc: int("SAGA.Upgrade.lightDc", 0, { min: 0 }),
      trapDamage: text("SAGA.Upgrade.trapDamage"),
      trapType: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Upgrade.trapType", choices: { "": "SAGA.Upgrade.anyType", ...Object.fromEntries(SAGA.damageTypes.map(key => [key, `SAGA.DamageType.${key}`])) } }),
      trapDc: int("SAGA.Upgrade.trapDc", 0, { min: 0 }),
      tethered: new f.BooleanField({ label: "SAGA.Upgrade.tethered" }),
      // What it adds to the attack roll of a poison put on its weapon, a melee one.
      poisonAttack: int("SAGA.Upgrade.poisonAttack", 0),
      // Its armor can take a hit in its wearer's place (an effect of its own that turns the next damage away sends it to the armor): with the
      // figures of a weapon of the wearer's size, or its own as an object. At no hit points left the armor is not working.
      takesHitsAs: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Upgrade.takesHitsAs", choices: { "": "SAGA.Upgrade.takesHits.none", weapon: "SAGA.Upgrade.takesHits.weapon", own: "SAGA.Upgrade.takesHits.own" } }),
      // On armor: whatever damage reduction its wearer has holds against a lightsaber. On a weapon: it counts as a lightsaber for
      // Block and Deflect in the hands of one proficient with it.
      firmsReduction: new f.BooleanField({ label: "SAGA.Upgrade.firmsReduction" }),
      asLightsaber: new f.BooleanField({ label: "SAGA.Upgrade.asLightsaber" }),
      // Which part of the shop it is found in. Empty: among the upgrades.
      shelf: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Upgrade.shelf", choices: { "": "SAGA.Workshop.all", lightsaber: "SAGA.Workshop.shelf.lightsaber", template: "SAGA.Workshop.shelf.template" } }),
      once: new f.BooleanField({ label: "SAGA.Upgrade.once" }),
      // What it changes on the item itself while fitted.
      addMaxDex: int("SAGA.Upgrade.addMaxDex", 0),
      addReflex: int("SAGA.Upgrade.addReflex", 0),
      addFortitude: int("SAGA.Upgrade.addFortitude", 0),
      addSlots: int("SAGA.Upgrade.addSlots", 0),
      ammoTimes: int("SAGA.Upgrade.ammoTimes", 0, { min: 0 }),
      selectiveFire: new f.BooleanField({ label: "SAGA.Upgrade.selectiveFire" }),
      // Anything else it changes on its item: a line for each change. See SAGA.upgrades.alter and alteredHost().
      alters: new f.ArrayField(new f.SchemaField({
        field: new f.StringField({ required: true, blank: false, initial: "weight", choices: [...new Set(Object.values(SAGA.upgrades.alter.fields).flat())] }),
        how: new f.StringField({ required: true, blank: false, initial: "add", choices: SAGA.upgrades.alter.hows }),
        value: new f.StringField({ required: true, blank: true, initial: "" }),
        // Only on a weapon used this way. Empty: either.
        on: new f.StringField({ required: true, blank: true, initial: "", choices: ["", "melee", "ranged", ...SAGA.damageTypes] }),
        // No more than this, for a number added to (0: no limit).
        cap: new f.NumberField({ required: true, nullable: false, initial: 0, min: 0 }),
        // A form this gives the weapon, by name: the line counts only while the weapon is in it. Empty: always.
        form: new f.StringField({ required: true, blank: true, initial: "" })
      })),
      availability: text("SAGA.Item.Availability"),
      // What it can be fitted to, when not every item of its kind takes it.
      only: text("SAGA.Upgrade.only"),
      // Built by hand, not bought: twice the cost, and harder and longer to fit.
      scratchBuilt: new f.BooleanField({ label: "SAGA.Upgrade.scratchBuilt" }),
      // The word it adds to the name of the item it is fitted to: "Scoped", "Hair-Triggered". Empty: none.
      prefix: text("SAGA.Upgrade.prefix"),
      // What it may be fitted to, as things that can be checked. Each one left empty asks nothing. What cannot
      // be checked stays in the words of "only" above.
      onlyTypes: new f.SetField(new f.StringField({ choices: { weapon: "TYPES.Item.weapon", armor: "TYPES.Item.armor", equipment: "TYPES.Item.equipment" } }), { label: "SAGA.Upgrade.onlyTypes" }),
      onlyWay: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Upgrade.onlyWay", choices: { "": "SAGA.Upgrade.way.any", ranged: "SAGA.Upgrade.way.ranged", melee: "SAGA.Upgrade.way.melee" } }),
      onlyGroups: new f.SetField(new f.StringField(), { label: "SAGA.Upgrade.onlyGroups" }),
      onlyExotic: new f.BooleanField({ label: "SAGA.Upgrade.onlyExotic" }),
      onlyNotGroups: new f.SetField(new f.StringField(), { label: "SAGA.Upgrade.onlyNotGroups" }),
      onlyDamage: new f.SetField(new f.StringField({ choices: Object.fromEntries(SAGA.damageTypes.map(key => [key, `SAGA.DamageType.${key}`])) }), { label: "SAGA.Upgrade.onlyDamage" }),
      onlySizeMin: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Upgrade.onlySizeMin", choices: { "": "SAGA.Upgrade.anySize", ...Object.fromEntries(Object.entries(SAGA.sizes).map(([key, v]) => [key, v.label])) } }),
      onlySizeMax: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Upgrade.onlySizeMax", choices: { "": "SAGA.Upgrade.anySize", ...Object.fromEntries(Object.entries(SAGA.sizes).map(([key, v]) => [key, v.label])) } }),
      onlyArmor: new f.SetField(new f.StringField({ choices: Object.fromEntries(SAGA.armorTypes.map(key => [key, `SAGA.Upgrade.armor.${key}`])) }), { label: "SAGA.Upgrade.onlyArmor" }),
      onlyLoaded: new f.BooleanField({ label: "SAGA.Upgrade.onlyLoaded" }),
      // On armor: a lightsaber does not cut through its damage reduction.
      holdsReduction: new f.BooleanField({ label: "SAGA.Upgrade.holdsReduction" }),
      onlyAutofireOnly: new f.BooleanField({ label: "SAGA.Upgrade.onlyAutofireOnly" }),
      onlySingleShot: new f.BooleanField({ label: "SAGA.Upgrade.onlySingleShot" }),
      onlyNotLightsaber: new f.BooleanField({ label: "SAGA.Upgrade.onlyNotLightsaber" }),
      onlyNotDouble: new f.BooleanField({ label: "SAGA.Upgrade.onlyNotDouble" }),
      onlyNames: new f.SetField(new f.StringField(), { label: "SAGA.Upgrade.onlyNames" }),
      onlyCategories: new f.SetField(new f.StringField(), { label: "SAGA.Upgrade.onlyCategories" }),
      // Only on an item that has these about it (upgrades.mjs hostHas): a Fortitude bonus, a stun or ion setting, a cell or pack it runs on.
      onlyHas: new f.SetField(new f.StringField({ choices: Object.fromEntries(SAGA.upgrades.has.map(k => [k, `SAGA.Upgrade.has.${k}`])) }), { label: "SAGA.Upgrade.onlyHas" }),
      // In the form it gives (a line of its changes with a form), the weapon is set to explode (overload.mjs): thrown, a burst of so many
      // squares, so much on the throw, and destroyed.
      overloadRadius: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0, label: "SAGA.Upgrade.overloadRadius" }),
      overloadAttack: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, label: "SAGA.Upgrade.overloadAttack" }),
      // What of an item it makes better. It does not go on an item that was stripped of that.
      improves: new f.SetField(new f.StringField({ choices: Object.fromEntries([...SAGA.upgrades.weaponStrips, ...SAGA.upgrades.armorStrips].map(key => [key, `SAGA.Upgrade.area.${key}`])) }), { label: "SAGA.Upgrade.improves" }),
      // One that runs on an energy cell while switched on: how long a cell lasts, in rounds or minutes, and how
      // many rounds are left in this one. Counted down in combat at the start of its owner's turn.
      runs: int("SAGA.Upgrade.runs", 0, { min: 0 }),
      runUnit: new f.StringField({ required: true, initial: "round", label: "SAGA.Upgrade.runUnit", choices: { round: "SAGA.Run.unit.round", minute: "SAGA.Run.unit.minute" } }),
      runLeft: int("SAGA.Upgrade.runLeft", 0, { min: 0 }),
      // What it runs on, by the name of the thing carried: a new cell uses one up. Empty: nothing is used up.
      runOn: new f.StringField({ required: true, blank: true, initial: "Energy Cell", label: "SAGA.Upgrade.runOn" }),
      // Rounds of its cell that one use of it takes, beyond what the time does (a discharge). 0: none.
      runPerUse: int("SAGA.Upgrade.runPerUse", 0, { min: 0 }),
      // Its form is its item mounted on a ranged weapon of the character's, which then has the item as a second way
      // to be used; and the weapon it is mounted on, by that item's id.
      mounts: new f.BooleanField({ label: "SAGA.Upgrade.mounts" }),
      mountOn: new f.StringField({ required: true, blank: true, initial: "" }),
      // An energy store of its own (an internal generator): units, each as good as an energy cell, and how many are left.
      stores: int("SAGA.Upgrade.stores", 0, { min: 0 }),
      storesLeft: int("SAGA.Upgrade.storesLeft", 0, { min: 0 }),
      // The action switching to or from a form it gives takes (mounting a bayonet). Empty: none.
      formAction: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Upgrade.formAction", choices: Object.fromEntries(SAGA.actions.map(key => [key, `SAGA.Action.${key || "none"}`])) }),
      // The item it is fitted to, by that item's id. Empty: not fitted.
      fittedTo: new f.StringField({ required: true, blank: true, initial: "" }),
      // Switched off by a removal that failed: still in its slot, doing nothing, until it is taken out.
      off: new f.BooleanField({ label: "SAGA.Upgrade.off" }),
      // One of the traits a Biotech Specialist can give a thing as well (traitwork.mjs).
      biotech: new f.BooleanField({ label: "SAGA.Upgrade.biotech" }),
      // A shield generator: the Shield Rating it gives the armor it is fitted to.
      shieldRating: int("SAGA.Item.ShieldRating", 0, { min: 0 }),
      ...automation(), rules: rules(), immune: immune(), ...super.defineSchema()
    };
  }
}

/**
 * A hazard: a danger with no statistics of a creature. It attacks a defense, deals its damage and does what else
 * its fields say; some come back each round. See module/hazards.mjs.
 */
/**
 * A background (an optional rule, in place of or beside a destiny): an event, an occupation or a planet of origin.
 * It makes some of its relevant skills class skills (the character picks which), may give a language, and for an
 * occupation a bonus to untrained checks with its skills. Anything more is its modifiers and effects.
 */
export class BackgroundData extends BaseItemData {
  static defineSchema() {
    const skills = Object.fromEntries(Object.keys(SAGA.skills).map(key => [key, `SAGA.Skill.${key}`]));
    return {
      category: new f.StringField({ required: true, initial: "event", label: "SAGA.Background.category",
        choices: { event: "SAGA.Background.categories.event", occupation: "SAGA.Background.categories.occupation", planet: "SAGA.Background.categories.planet" } }),
      // The relevant skills; with "any Knowledge", every Knowledge skill is one of them.
      skills: new f.SetField(new f.StringField({ choices: skills }), { label: "SAGA.Background.skills" }),
      anyKnowledge: new f.BooleanField({ label: "SAGA.Background.anyKnowledge" }),
      // How many of them become class skills, and which the character took.
      picks: int("SAGA.Background.picks", 1, { min: 0 }),
      chosen: new f.SetField(new f.StringField({ choices: skills }), { label: "SAGA.Background.chosen" }),
      // A bonus on untrained checks with its relevant skills (an occupation's).
      untrainedBonus: int("SAGA.Background.untrainedBonus", 0, { min: 0 }),
      language: text("SAGA.Background.language"),
      // A planet of origin: the species whose own home world it is, who cannot take it.
      homeOf: new f.SetField(new f.StringField(), { label: "SAGA.Background.homeOf" }),
      // Languages of the character's choice it adds (a planet whose language is one of two).
      extraLanguages: int("SAGA.Background.extraLanguages", 0, { min: 0 }),
      // Feats held only while their condition is met (trained in a skill, say).
      conditionalFeats: conditionalFeats(),
      ...automation(),
      rules: rules(), immune: immune(),
      ...super.defineSchema()
    };
  }

  /** Its relevant skills, with every Knowledge skill where it says any. */
  get relevant() {
    return [...new Set([...this.skills, ...(this.anyKnowledge ? Object.keys(SAGA.skills).filter(key => key.startsWith("knowledge")) : [])])];
  }
}

/**
 * A special ability of a creature: what its kind can do that is no feat or talent. It changes numbers through its
 * modifiers, is used through its effects, and gives senses, immunities and skill uses as a feat does. One that
 * makes an attack of its own (a poison, a roar) is a hazard the creature owns instead.
 */
export class TraitData extends BaseItemData {
  static defineSchema() {
    const n = (initial = 0) => new f.NumberField({ required: true, nullable: false, integer: true, initial });
    const named = fields => { for ( const [key, field] of Object.entries(fields) ) field.label = `SAGA.Template.field.${key}`; return fields; };
    const words = (of, keys) => Object.fromEntries(keys.map(k => [k, `SAGA.Template.${of}.${k || "none"}`]));
    return {
      // A template (see module/templates.mjs): what it changes once, as it is applied, and to what it fits.
      template: new f.SchemaField(named({
        kind: new f.StringField({ required: true, blank: true, initial: "", choices: words("kindOf", ["", "unit", "creature", "spirit", "vehicle", "droid", "maim"]) }),
        // Only the GM runs it afterwards; so many steps down the condition track, persistent.
        gmOnly: new f.BooleanField(), persistentSteps: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
        unit: new f.StringField({ required: true, blank: true, initial: "" }),
        fits: new f.SetField(new f.StringField({ choices: words("fitsOn", ["beast", "character", "droid", "vehicle"]) })),
        newActor: new f.BooleanField(), rename: new f.StringField({ required: true, blank: true }), summary: new f.StringField({ required: true, blank: true }),
        sizeStep: n(), topStr: n(), topCon: n(), topThreshold: n(),
        hpTimes: n(), hpPercent: n(), hpPerLevel: n(), hpRoundUp: new f.BooleanField(),
        clPlus: n(), clPercent: n(), clRoundUp: new f.BooleanField(),
        abilities: new f.SchemaField(Object.fromEntries(["str", "dex", "con", "int", "wis", "cha"].map(k => [k, n()]))), abilityFloor: n(), choosesAbility: n(),
        bySize: new f.ArrayField(new f.SchemaField({ size: new f.StringField({ required: true, blank: true }), str: n(), dex: n(), sr: n(), threshold: n(),
          // (An item it brings at that size, as "pack:Name": a living craft's dovin basal.)
          brings: new f.StringField({ required: true, blank: true }) })),
        // What it makes of a craft's sale: a word added to its availability ("Rare"); sold only used; its used price changed by so many per cent;
        // with no used price listed, so many per cent of its price new.
        availability: new f.StringField({ required: true, blank: true }), usedOnly: new f.BooleanField(), usedPercent: n(), noUsedPercent: n(),
        noConstitution: new f.BooleanField(), darkSideIsWisdom: new f.BooleanField(),
        speedPlus: n(), drPlus: n(), drAtLeast: n(), thresholdPercent: n(),
        naturalDice: n(), weaponDice: n(), energyToFire: new f.BooleanField(), rollsPrototype: new f.BooleanField(),
        // Items it brings, as "pack:Name" (abilities:Terrifying Presence, feats:Force Sensitivity).
        brings: new f.ArrayField(new f.StringField())
      })),
      ...automation(),
      grantedSkills: grantedSkills(),
      rules: rules(), immune: immune(), offerOnAttack: offer(),
      // Hit points regained at the end of each of its turns in a fight, while it lives.
      fastHealing: int("SAGA.Trait.fastHealing", 0, { min: 0 }),
      // What it deals when it crushes a creature it has pinned, in place of its unarmed damage (a formula).
      crushDamage: text("SAGA.Trait.crushDamage"),
      ...super.defineSchema()
    };
  }
}

export class HazardData extends BaseItemData {
  static defineSchema() {
    const skills = Object.fromEntries(Object.keys(SAGA.skills).map(key => [key, `SAGA.Skill.${key}`]));
    return {
      cl: int("SAGA.Hazard.field.cl", 1, { min: 0 }),
      keywords: new f.SetField(new f.StringField(), { label: "SAGA.Hazard.field.keywords" }),
      // The kinds of effect it is: a creature immune to something of these kinds is untouched by it.
      kinds: new f.SetField(new f.StringField({ choices: Object.fromEntries(SAGA.effectKinds.map(key => [key, `SAGA.EffectKind.${key}`])) }), { label: "SAGA.Hazard.field.kinds" }),
      // How strong it is, for an immunity that stops at a strength (radiation: 1 mild to 4 extreme).
      grade: new f.NumberField({ required: true, nullable: true, integer: true, initial: null, min: 0, label: "SAGA.Hazard.field.grade" }),
      environment: text("SAGA.Hazard.field.environment"),
      trigger: text("SAGA.Hazard.field.trigger"),
      // Its attack bonus, and the defense it is set against. No bonus: it makes no attack, and simply happens.
      attack: new f.NumberField({ required: true, nullable: true, integer: true, initial: null, label: "SAGA.Hazard.field.attack" }),
      defense: new f.StringField({ required: true, blank: true, initial: "fortitude", label: "SAGA.Hazard.field.defense",
        choices: { "": "SAGA.Hazard.noDefense", reflex: "SAGA.Defense.reflex", fortitude: "SAGA.Defense.fortitude", will: "SAGA.Defense.will" } }),
      damage: text("SAGA.Hazard.field.damage"),
      // What kind of damage it is (empty: none in particular). Ion damage does what ion damage does.
      damageType: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Hazard.field.damageType",
        choices: { "": "SAGA.Hazard.noType", ...Object.fromEntries(SAGA.damageTypes.map(key => [key, `SAGA.DamageType.${key}`])) } }),
      // The damage is for each of something ("3 metres fallen"): how many is asked when it is used, and the most that count (0: no limit).
      each: text("SAGA.Hazard.field.each"),
      eachMax: int("SAGA.Hazard.field.eachMax", 0, { min: 0 }),
      // Its dice are of the size the gravity where it happens gives (a fall's: d4 in low gravity, d8 in high).
      gravityDice: new f.BooleanField({ label: "SAGA.Hazard.field.gravityDice" }),
      halfOnMiss: new f.BooleanField({ label: "SAGA.Hazard.field.halfOnMiss" }),
      // Its area, placed on the map when it goes off (empty: whoever is targeted), and its size in squares: a burst's
      // radius, a cone's length, a square's side. A cord is a straight line, so long, with a burst from each of its squares.
      area: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Hazard.field.area",
        choices: Object.fromEntries(["", "burst", "cone", "square", "cord"].map(key => [key, `SAGA.Hazard.areaKind.${key || "none"}`])) }),
      areaRadius: int("SAGA.Hazard.field.areaRadius", 1, { min: 1 }),
      areaLength: int("SAGA.Hazard.field.areaLength", 6, { min: 1 }),
      // A mine's own trigger: so many squares from it (0: onto it; none: the GM says), or so many rounds after it is set. What it adds to the check to place it.
      senses: new f.NumberField({ required: true, nullable: true, integer: true, initial: null, min: 0, label: "SAGA.Hazard.field.senses" }),
      // What sets a mine off (none named: anything that comes), and whether it tells friend from foe: not for the side of whoever set it.
      reactsTo: new f.SetField(new f.StringField({ choices: { creature: "SAGA.Hazard.reacts.creature", droid: "SAGA.Hazard.reacts.droid", vehicle: "SAGA.Hazard.reacts.vehicle" } }), { label: "SAGA.Hazard.field.reactsTo" }),
      sparesSetter: new f.BooleanField({ label: "SAGA.Hazard.field.sparesSetter" }),
      // A mine whoever laid it sets off by command: the action that takes (none: it cannot be).
      commandAction: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Hazard.field.commandAction", choices: Object.fromEntries(["", "swift", "move", "standard", "fullRound"].map(key => [key, `SAGA.Action.${key || "none"}`])) }),
      // A mine set off by a line of light: how many squares away that line may end (0: it has none). One that is programmed when it is set: the Use Computer check for it (0: it is not).
      beam: int("SAGA.Hazard.field.beam", 0, { min: 0 }),
      programDc: int("SAGA.Hazard.field.programDc", 0, { min: 0 }),
      fuse: int("SAGA.Hazard.field.fuse", 0, { min: 0 }),
      placeBonus: int("SAGA.Hazard.field.placeBonus"),
      // What it can be fixed to (nothing named: it only lies there), of what size at least (a thing of any), and what it does to that: hit without a roll; it alone
      // loses its damage reduction. linkDc: the Mechanics check that links it with another of its kind, so that they go off together (0: it cannot be).
      fixesTo: new f.SetField(new f.StringField({ choices: { creature: "SAGA.Hazard.reacts.creature", droid: "SAGA.Hazard.reacts.droid", vehicle: "SAGA.Hazard.reacts.vehicle", object: "SAGA.Hazard.reacts.object" } }), { label: "SAGA.Hazard.field.fixesTo" }),
      fixesFrom: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Hazard.field.fixesFrom", choices: { "": "SAGA.Hazard.anySize", ...Object.fromEntries(Object.entries(SAGA.sizes).map(([key, size]) => [key, size.label])) } }),
      hitsFixed: new f.BooleanField({ label: "SAGA.Hazard.field.hitsFixed" }),
      drOnlyFixed: new f.BooleanField({ label: "SAGA.Hazard.field.drOnlyFixed" }),
      linkDc: int("SAGA.Hazard.field.linkDc", 0, { min: 0 }),
      // The Mechanics check that sets its own trigger (a tripwire). 0: none, it is armed once it is put down.
      ownDc: int("SAGA.Hazard.field.ownDc", 0, { min: 0 }),
      // In a trap room: when it strikes, and what else comes with it. scales: written for a station of its challenge level, and goes up and down with it.
      inZone: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Hazard.field.inZone", choices: { "": "SAGA.Hazard.zone.both", enter: "SAGA.Hazard.zone.enter", start: "SAGA.Hazard.zone.start" } }),
      alongside: text("SAGA.Hazard.field.alongside"),
      // In a trap room: it strikes everyone inside only as every so-manieth round of the fight begins (an incinerator's flare). 0: by inZone.
      everyRounds: int("SAGA.Hazard.field.everyRounds"),
      scales: new f.BooleanField({ label: "SAGA.Hazard.field.scales" }),
      // Set by somebody: what they have for explosives or mines then counts (the charge.* modifiers).
      explosive: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Hazard.field.explosive",
        choices: { "": "SAGA.Hazard.explosiveKind.none", charge: "SAGA.Hazard.explosiveKind.charge", mine: "SAGA.Hazard.explosiveKind.mine", strike: "SAGA.Hazard.explosiveKind.strike" } }),
      // Steps down the condition track on a hit (a negative number), and whether they are persistent.
      steps: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, max: 0, label: "SAGA.Hazard.field.steps" }),
      persistent: new f.BooleanField({ label: "SAGA.Hazard.field.persistent" }),
      prone: new f.BooleanField({ label: "SAGA.Hazard.field.prone" }),
      effect: text("SAGA.Hazard.field.effect"),
      missEffect: text("SAGA.Hazard.field.missEffect"),
      // When it comes back. "turnStart" attacks a creature it has hit again at the start of each of its turns;
      // "initiative" acts on a count of its own, with this bonus. The rest are said, not counted.
      recurs: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Hazard.field.recurs",
        choices: Object.fromEntries(["", "turnStart", "ownerTurn", "initiative", "forcePoint", "minute", "hour", "day", "once", "other"].map(key => [key, `SAGA.Hazard.recursKind.${key || "none"}`])) }),
      recurrence: text("SAGA.Hazard.field.recurrence"),
      initiative: new f.NumberField({ required: true, nullable: true, integer: true, initial: null, label: "SAGA.Hazard.field.initiative" }),
      // One miss is the end of it for that creature (a poison).
      endsOnMiss: new f.BooleanField({ label: "SAGA.Hazard.field.endsOnMiss" }),
      // Only a miss by at least so much is the end of it, and any lesser miss, the first too, leaves it to come back (0: not so). So many
      // misses in a row are the end of it (0: not so).
      endsOnMissBy: int("SAGA.Hazard.field.endsOnMissBy", 0, { min: 0 }),
      // It is over for a creature it finds at, or brings to, the bottom of the condition track (a toxin that spends itself).
      endsAtBottom: new f.BooleanField({ label: "SAGA.Hazard.field.endsAtBottom" }),
      endsAfterMisses: int("SAGA.Hazard.field.endsAfterMisses", 0, { min: 0 }),
      // A miss, the first too, leaves it to come back all the same: what surrounds a creature, or clings to it, until it is out of it or rid of it.
      staysOnMiss: new f.BooleanField({ label: "SAGA.Hazard.field.staysOnMiss" }),
      // When it comes back, where that differs from the first time: with no attack roll; with this attack bonus, against this defense;
      // with neither damage nor steps; raising the Dark Side Score by so much on a hit.
      againSure: new f.BooleanField({ label: "SAGA.Hazard.field.againSure" }),
      againAttack: new f.NumberField({ required: true, nullable: true, integer: true, initial: null, label: "SAGA.Hazard.field.againAttack" }),
      againDefense: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Hazard.field.againDefense",
        choices: { "": "SAGA.Hazard.sameDefense", reflex: "SAGA.Defense.reflex", fortitude: "SAGA.Defense.fortitude", will: "SAGA.Defense.will" } }),
      againHarmless: new f.BooleanField({ label: "SAGA.Hazard.field.againHarmless" }),
      // (Damage it deals only once it is back: a spirit that is inside hurts from its next turn on.)
      againDamage: text("SAGA.Hazard.field.againDamage"),
      againSteps: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, max: 0, label: "SAGA.Hazard.field.againSteps" }),
      againDarkSide: int("SAGA.Hazard.field.againDarkSide", 0, { min: 0 }),
      // A hit puts another hazard on the creature too, by name, as if that one had hit.
      setsHazard: text("SAGA.Hazard.field.setsHazard"),
      // A living creature at 0 hit points once it has struck dies, whatever its threshold (a Force Point still saves it).
      killsAtZero: new f.BooleanField({ label: "SAGA.Hazard.field.killsAtZero" }),
      // Only the living are harmed: droids and vehicles are immune.
      livingOnly: new f.BooleanField({ label: "SAGA.Hazard.field.livingOnly" }),
      // It works through bare skin (a contact poison that says so): whoever wears armor sealed against the air is spared.
      bareSkinOnly: new f.BooleanField({ label: "SAGA.Hazard.field.bareSkinOnly" }),
      ignoresEquipment: new f.BooleanField({ label: "SAGA.Hazard.field.ignoresEquipment" }),
      ignoresDR: new f.BooleanField({ label: "SAGA.Hazard.field.ignoresDR" }),
      ignoresSR: new f.BooleanField({ label: "SAGA.Hazard.field.ignoresSR" }),
      // Set off by damage, it attacks at the start of the creature's next turn, not at once.
      waits: new f.BooleanField({ label: "SAGA.Hazard.field.waits" }),
      // How far from the creature its area may be placed (0: anywhere).
      areaWithin: int("SAGA.Hazard.field.areaWithin", 0, { min: 0 }),
      // Energy or fire damage to whoever it holds takes it away, and does this much more to them (a web).
      burnsAway: new f.StringField({ required: true, blank: true, label: "SAGA.Hazard.field.burnsAway" }),
      // Brought to the bottom of the condition track by it: this condition, one step short of unconscious.
      bottomStatus: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Hazard.field.bottomStatus" }),
      // ... and it takes no actions either, until it moves up the track again.
      bottomBlocks: new f.BooleanField({ label: "SAGA.Hazard.field.bottomBlocks" }),
      // The skills suggested against it: the check, what it needs, what success does, and whether success ends it.
      // ("strength" is a plain Strength check. An action is charged as the check is made.)
      skills: new f.ArrayField(new f.SchemaField({
        skill: new f.StringField({ required: true, blank: false, initial: "treatInjury", choices: { ...skills, strength: "SAGA.Skill.strength" } }),
        action: new f.StringField({ required: true, blank: true, initial: "", choices: SAGA.actions }),
        dc: int("", 15, { min: 0 }),
        requires: new f.StringField({ required: true, blank: true, initial: "" }),
        text: new f.StringField({ required: true, blank: true, initial: "" }),
        ends: new f.BooleanField(),
        // Made as it strikes, it keeps it from happening at all (a trap room asks for it first).
        avoids: new f.BooleanField(),
        // Made in answer to it, it cuts its damage: to half ("half"); or as the reaction to a collision, to half, to none at starship scale, and not in all-out movement ("collision").
        // A fall counts as 3 meters shorter, one die less, and one more for every 10 points over the DC ("fall"), or just the one ("fallOnce"). "defense": so much
        // more on the defense it was set against ("more"), and what no longer hits is judged a miss. "all": none of it, and it did not hit; "lesser": half of a hit,
        // nothing of a miss (for one that deals half on a miss).
        // "rest": the damage stands and nothing besides (it slips the grab); "prone": it keeps its feet; "move": it is not moved.
        cuts: new f.StringField({ required: true, blank: true, initial: "", choices: Object.fromEntries(SAGA.hazardCuts.map(key => [key, `SAGA.Hazard.skillCuts.${key || "none"}`])) }),
        more: int("", 0, { min: 0 }),
        // Nor does it take the attack's steps down the condition track.
        noSteps: new f.BooleanField(),
        // Whom it counts for besides its maker: their side ("allies"), everyone the attack was on ("all"), or in their place the one targeted ("one").
        who: new f.StringField({ required: true, blank: true, initial: "", choices: Object.fromEntries(["", "allies", "all", "one"].map(key => [key, `SAGA.Hazard.skillWho.${key || "self"}`])) }),
        // It holds for more than the attack answered: until the start of its maker's next turn ("round"), for an hour ("hour"), or for the hazard's next attack in place of this one ("next").
        stays: new f.StringField({ required: true, blank: true, initial: "", choices: Object.fromEntries(["", "round", "next", "hour"].map(key => [key, `SAGA.Hazard.skillStays.${key || "this"}`])) }),
        // So much on later checks with these skills against the same hazard (or, for an hour, on any that fit the note).
        helps: int("", 0, { min: 0 }),
        helpsWith: new f.SetField(new f.StringField()),
        helpsNote: new f.StringField({ required: true, blank: true, initial: "" }),
        // The DC is so much higher for each time it was made before; or, with words for it, for each of what is asked.
        dcMore: int("", 0, { min: 0 }),
        dcMoreFor: new f.StringField({ required: true, blank: true, initial: "" }),
        // The DC is a check of the hazard's own: 1d20 and this. (Empty: the DC above.)
        opposed: new f.NumberField({ required: true, nullable: true, integer: true, initial: null }),
        // Whoever makes it moves at half speed for the rest of the turn, made or not (picking a way over rubble, ice, thorns).
        slows: new f.BooleanField(),
        // Only one trained in the skill can make it.
        trained: new f.BooleanField(),
        // Aboard a craft that comes to it, the check is whoever has this station's (none named: its pilot's); a craft without that station has no such check.
        station: new f.StringField({ required: true, blank: true, initial: "", choices: Object.fromEntries(SAGA.crewRoles.map(key => [key, `SAGA.Vehicle.roles.${key}`])) }),
        // The key of a skill use this is (holding one's breath): the button opens that use, with its own DC and results.
        use: new f.StringField({ required: true, blank: true, initial: "" })
      })),
      // What else it does, a line for each thing, and when: on a hit, on a miss, on a hit that beats the defense by so much ("margin"), to
      // everyone it is set against ("always"), to whoever it damages, brings to the bottom of the condition track or to no hit points, or
      // on its so-manieth hit of one creature ("hits": the number is in margin). See ridersFor and ride in module/hazards.mjs.
      riders: new f.ArrayField(new f.SchemaField({
        on: new f.StringField({ required: true, blank: false, initial: "hit", choices: Object.fromEntries(["hit", "miss", "margin", "always", "damaged", "bottom", "zero", "hits", "said"].map(key => [key, `SAGA.Hazard.riderOn.${key}`])) }),
        margin: int("", 0, { min: 0 }),
        label: new f.StringField({ required: true, blank: true, initial: "" }),
        // What it leaves on the creature: conditions, actions it cannot take, rules it is under, one number changed; for so many rounds
        // (or so many as these dice give; neither: for as long as the hazard is on it, or until taken off).
        statuses: new f.SetField(new f.StringField()),
        blocksActions: new f.SetField(new f.StringField({ choices: { standard: "SAGA.Action.standard", move: "SAGA.Action.move", swift: "SAGA.Action.swift" } })),
        rules: new f.SetField(new f.StringField()),
        immune: new f.SetField(new f.StringField()),
        // Only a creature smaller than this size.
        sizeUnder: new f.StringField({ required: true, blank: true, initial: "" }),
        target: new f.StringField({ required: true, blank: true, initial: "" }),
        value: new f.NumberField({ required: true, nullable: false, initial: 0 }),
        lasts: int("", 0, { min: 0 }),
        lastsDice: new f.StringField({ required: true, blank: true, initial: "" }),
        // What it does at once: more steps down the track (persistent, or making the hazard's own so), more damage, prone, death.
        steps: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, max: 0 }),
        persistent: new f.BooleanField(),
        damage: new f.StringField({ required: true, blank: true, initial: "" }),
        prone: new f.BooleanField(),
        kills: new f.BooleanField(),
        // (A death no Force Point turns away.)
        final: new f.BooleanField(),
        // It is moved so many squares: to a square pointed at on the map, a random way, or the way the trap room it is in flows.
        move: int("", 0, { min: 0 }),
        moveWay: new f.StringField({ required: true, blank: true, initial: "", choices: { "": "SAGA.Hazard.moveWay.point", random: "SAGA.Hazard.moveWay.random", flow: "SAGA.Hazard.moveWay.flow" } }),
        // Another hazard is on it at once, by name; and the hazard's later attacks on it are this much better while this holds.
        setsHazard: new f.StringField({ required: true, blank: true, initial: "" }),
        attackMore: int("", 0),
        // (Each time it comes about, that adds to what it was.)
        addsUp: new f.BooleanField()
      })),
      // Ways it can come, chosen as it is used: each changes the attack bonus, replaces the damage or adds to it, multiplies it.
      variants: new f.ArrayField(new f.SchemaField({
        label: new f.StringField({ required: true, blank: true, initial: "" }),
        attack: int("", 0),
        damage: new f.StringField({ required: true, blank: true, initial: "" }),
        more: new f.StringField({ required: true, blank: true, initial: "" }),
        times: int("", 1, { min: 1 }),
        damageType: new f.StringField({ required: true, blank: true, initial: "" }),
        ignoresSR: new f.BooleanField(),
        // This way it needs no attack roll.
        sure: new f.BooleanField(),
        // Put down this way a mine arms itself only once nothing it reacts to is within its reach; and the Perception DC that finds it (0: as hard as anything well hidden).
        armsClear: new f.BooleanField(),
        // Put down this way its own trigger takes no check (`ownDc`): it was not set in place.
        noCheck: new f.BooleanField(),
        noticeDc: int("", 0, { min: 0 }),
        // What it takes to put a mine down this way ("": as the mine says).
        action: new f.StringField({ required: true, blank: true, initial: "", choices: { "": "SAGA.Hazard.variantActionPlain", swift: "SAGA.Action.swift", move: "SAGA.Action.move", standard: "SAGA.Action.standard", fullRound: "SAGA.Action.fullRound" } }),
        // This way its damage goes by the squares its target moved this turn: nothing to one that stayed, so many dice more for each square.
        perMoved: int("", 0, { min: 0 })
      })),
      // A number asked as it is used and added to its damage (what it is: "the object's Strength modifier").
      plus: text("SAGA.Hazard.field.plus"),
      // What it is to a creature of a kind: of a species, smaller than a size, with a sense or a rule, under a condition. Its attack is
      // so much better or worse against it; it leaves it alone; or it hits it without a roll.
      versus: new f.ArrayField(new f.SchemaField({
        species: new f.StringField({ required: true, blank: true, initial: "" }),
        sizeUnder: new f.StringField({ required: true, blank: true, initial: "" }),
        sense: new f.StringField({ required: true, blank: true, initial: "" }),
        rule: new f.StringField({ required: true, blank: true, initial: "" }),
        status: new f.StringField({ required: true, blank: true, initial: "" }),
        // In armor.
        armored: new f.BooleanField(),
        attack: int("", 0),
        immune: new f.BooleanField(),
        sure: new f.BooleanField(),
        // Coming back for such a creature its dice are so many more each time (the first time its own), in place of what it does to others;
        // and damage as high as the creature's damage threshold kills it.
        growDice: int("", 0, { min: 0 }),
        killsAtThreshold: new f.BooleanField()
      })),
      // Ended by a suggested skill, it never takes hold of that creature again (a disease once cured).
      curedForGood: new f.BooleanField({ label: "SAGA.Hazard.field.curedForGood" }),
      // The creature that carries it can end it with an action and no check (flames put out).
      endAction: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Hazard.field.endAction", choices: Object.fromEntries(SAGA.actions.map(k => [k, `SAGA.Action.${k || "none"}`])) }),
      // In the turn order it acts on this count, not on a roll.
      initiativeFixed: new f.NumberField({ required: true, nullable: true, integer: true, initial: null, label: "SAGA.Hazard.field.initiativeFixed" }),
      // What it leaves on what it struck lasts until that is repaired: gone with its persistent conditions (a ship strained by gravity).
      endsRepaired: new f.BooleanField({ label: "SAGA.Hazard.field.endsRepaired" }),
      // Not an area, yet Evasion counts: half its damage on a hit, none on a miss.
      evasion: new f.BooleanField({ label: "SAGA.Hazard.field.evasion" }),
      // Coming back: its attack bonus is this much higher each time.
      againAttackPer: int("SAGA.Hazard.field.againAttackPer", 0),
      // The hazard that follows it, by name, and after how many rounds (dice): a press on its card.
      then: text("SAGA.Hazard.field.then"),
      thenAfter: text("SAGA.Hazard.field.thenAfter"),
      // What takes its persistent condition away: said on the condition itself, where the GM ends it.
      persistentNote: text("SAGA.Hazard.field.persistentNote"),
      // Rules whoever carries it is under while it stays (it cannot better its own condition).
      carries: rules(),
      // Its area is difficult ground once it has struck.
      rough: new f.BooleanField({ label: "SAGA.Hazard.field.rough" }),
      // In a trap room that flows one way (a belt, a wind): what a square costs to enter going with it and against it, in squares (0: as any other).
      flowWith: new f.NumberField({ required: true, nullable: false, initial: 0, min: 0, label: "SAGA.Hazard.field.flowWith" }),
      flowAgainst: new f.NumberField({ required: true, nullable: false, initial: 0, min: 0, label: "SAGA.Hazard.field.flowAgainst" }),
      // In a trap room: its squares give cover against attacks into or through them; so much more on the DC of a Pilot check made next to a square with a protrusion.
      givesCover: new f.BooleanField({ label: "SAGA.Hazard.field.givesCover" }),
      pilotDcBeside: int("SAGA.Hazard.field.pilotDcBeside", 0, { min: 0 }),
      // In a trap room: a craft beside it whose Pilot check fails by this much or more flies into it, and the hazard strikes it (0: no wall to hit).
      crashBy: int("SAGA.Hazard.field.crashBy", 0, { min: 0 }),
      // In a trap room: the weapons of a craft that do nothing there (what homes in counts as a missile), and those that take a penalty on their attacks.
      weaponsOut: new f.SetField(new f.StringField({ choices: Object.fromEntries(SAGA.vehicleWeaponKinds.map(key => [key, `SAGA.Refit.kinds.${key}`])) }), { label: "SAGA.Hazard.field.weaponsOut" }),
      weaponsWorse: new f.SetField(new f.StringField({ choices: Object.fromEntries(SAGA.vehicleWeaponKinds.map(key => [key, `SAGA.Refit.kinds.${key}`])) }), { label: "SAGA.Hazard.field.weaponsWorse" }),
      weaponsWorseBy: int("SAGA.Hazard.field.weaponsWorseBy", 0, { max: 0 }),
      // What those aboard a craft it is set against take: all it deals to the craft, or half of it on a hit and nothing on a miss; of what type;
      // and less by the craft's damage threshold where the craft gives them cover.
      aboard: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Hazard.field.aboard", choices: { "": "SAGA.Hazard.aboard.none", full: "SAGA.Hazard.aboard.full", half: "SAGA.Hazard.aboard.half" } }),
      aboardType: text("SAGA.Hazard.field.aboardType"),
      aboardLess: new f.BooleanField({ label: "SAGA.Hazard.field.aboardLess" }),
      // Ignoring what is worn, it is still kept off by armor that is sealed against the air.
      sealedCounts: new f.BooleanField({ label: "SAGA.Hazard.field.sealedCounts" }),
      // Owned by a creature: only those it can see; a single target no farther than so many squares (0: any).
      needsSight: new f.BooleanField({ label: "SAGA.Hazard.field.needsSight" }),
      range: int("SAGA.Hazard.field.range", 0, { min: 0 }),
      // The thing itself, where it can be attacked or broken: its numbers.
      object: new f.SchemaField(Object.fromEntries(["reflex", "fortitude", "hp", "dr", "threshold", "breakDc"].map(key => [key, new f.NumberField({ required: true, nullable: true, integer: true, initial: null, min: 0, label: `SAGA.Hazard.field.object.${key}` })]))),
      special: text("SAGA.Hazard.field.special"),
      // Owned by a creature: what it deals when it crushes a creature it has pinned, in place of its unarmed damage.
      crushDamage: text("SAGA.Trait.crushDamage"),
      // ---- Owned by a creature, it is something that creature does ----
      // How often it may be used, and whether it has been.
      limit: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Item.Limit", choices: { round: "SAGA.Limit.round", encounter: "SAGA.Limit.encounter", day: "SAGA.Limit.day" } }),
      used: new f.BooleanField(),
      // Used, it is set against everyone within this many squares of its owner (0: whoever is targeted); and by
      // itself against whoever begins a turn within this many squares. "enemies" leaves the owner's own side out.
      reach: int("SAGA.Hazard.field.reach", 0, { min: 0 }),
      aura: int("SAGA.Hazard.field.aura", 0, { min: 0 }),
      who: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Hazard.field.who", choices: { "": "SAGA.Hazard.whoKind.all", enemies: "SAGA.Hazard.whoKind.enemies", unlike: "SAGA.Hazard.whoKind.unlike" } }),
      // What else it does to whoever it holds, or because of what happens to its owner: effects, as an ability's (see effects.mjs).
      effects: automation().effects,
      // Following damage, and taking hold: only of a creature no larger than this.
      sizeUpTo: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Hazard.field.sizeUpTo", choices: { "": "SAGA.Hazard.anySize", ...Object.fromEntries(Object.keys(SAGA.sizes).map(key => [key, SAGA.sizes[key].label])) } }),
      // It follows damage dealt with these weapons of its owner, by name ("*": any of them).
      onDamage: new f.SetField(new f.StringField(), { label: "SAGA.Hazard.field.onDamage" }),
      // Following damage: only when the attack roll also reaches this defense; its damage so many dice of the weapon's.
      versusAttackRoll: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Hazard.field.versusAttackRoll", choices: { "": "SAGA.Hazard.field.versusAny", reflex: "SAGA.Defense.reflex", fortitude: "SAGA.Defense.fortitude", will: "SAGA.Defense.will" } }),
      weaponDice: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0, label: "SAGA.Hazard.field.weaponDice" }),
      // A hit takes hold of the creature: its owner grabs it, or makes a grapple check against it at once.
      grabs: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Hazard.field.grabs", choices: { "": "SAGA.Hazard.grabsKind.none", grab: "SAGA.Hazard.grabsKind.grab", grapple: "SAGA.Hazard.grabsKind.grapple" } }),
      // What a hit leaves on the creature: conditions and modifiers, for this many rounds (0: until taken off).
      statuses: new f.SetField(new f.StringField(), { label: "SAGA.Hazard.field.statuses" }),
      // Actions the creature cannot take while it holds. ("Only one move action": standard and swift.)
      blocksActions: new f.SetField(new f.StringField({ choices: { standard: "SAGA.Action.standard", move: "SAGA.Action.move", swift: "SAGA.Action.swift" } }), { label: "SAGA.Hazard.field.blocksActions" }),
      lasts: int("SAGA.Hazard.field.lasts", 0, { min: 0 }),
      // What it can be made in answer to, as a creature's own attack: see reactions.mjs.
      answers: new f.SetField(new f.StringField({ choices: Object.fromEntries(SAGA.answers.map(key => [key, `SAGA.Answers.${key}`])) }), { label: "SAGA.Item.Answers" }),
      answersWithin: int("SAGA.Item.AnswersWithin", 0, { min: 0 }),
      answersOnly: new f.SetField(new f.StringField(), { label: "SAGA.Item.AnswersOnly" }),
      modifiers: modifierList(),
      ...super.defineSchema()
    };
  }
}

/**
 * One use of a skill: what it is rolled against, the action it takes, and what comes of it. The world has
 * one list of them (see module/skilluse.mjs); "action" is the action it takes of a turn.
 */
export class SkillUseData extends BaseItemData {
  static defineSchema() {
    const skills = Object.fromEntries(Object.keys(SAGA.skills).map(key => [key, `SAGA.Skill.${key}`]));
    return {
      // Words modifiers can ask for, besides the use's name.
      tags: new f.SetField(new f.StringField(), { label: "SAGA.Item.RollTags" }),
      // In a fight: a penalty for every time it was used since the start of the character's last turn, and the
      // name under which uses are counted together (Block and Deflect count as one). Empty: counted by itself.
      repeatPenalty: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, max: 0, label: "SAGA.SkillUse.repeatPenalty" }),
      repeatGroup: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.SkillUse.repeatGroup" }),
      // Only those something gives it to can make it (a talent or feat that lists its key).
      granted: new f.BooleanField({ label: "SAGA.SkillUse.granted" }),
      // What it can be used in answer to, and how near an ally has to be for it (0: anywhere in sight). Offered when that happens: see reactions.mjs.
      answers: new f.SetField(new f.StringField({ choices: Object.fromEntries(SAGA.answers.map(key => [key, `SAGA.Answers.${key}`])) }), { label: "SAGA.Item.Answers" }),
      answersWithin: int("SAGA.Item.AnswersWithin", 0, { min: 0 }),
      // Force powers it answers as it does an attack, by name (Deflect: Force Lightning). Turned aside, one that hit does half its damage and one that missed does none.
      answersPowers: new f.SetField(new f.StringField(), { label: "SAGA.Item.AnswersPowers" }),
      // Where the sheet keeps a shortcut to it, besides the skill's own panel.
      shortcut: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.SkillUse.shortcut",
        choices: { "": "SAGA.SkillUse.shortcutKind.none", combat: "SAGA.SkillUse.shortcutKind.combat", force: "SAGA.SkillUse.shortcutKind.force", practice: "SAGA.SkillUse.shortcutKind.practice" } }),
      // A DC that comes from elsewhere: the latest attack roll made against the user, or a formula
      // ("10 + @target.level", "@target.threshold").
      dcFrom: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.SkillUse.dcFrom",
        choices: { "": "SAGA.SkillUse.dcFromKind.none", attack: "SAGA.SkillUse.dcFromKind.attack", formula: "SAGA.SkillUse.dcFromKind.formula", hazard: "SAGA.SkillUse.dcFromKind.hazard", grapple: "SAGA.SkillUse.dcFromKind.grapple", damage: "SAGA.SkillUse.dcFromKind.damage" } }),
      dcFormula: text("SAGA.SkillUse.dcFormula"),
      // A DC that rises with a number its user gives as it is rolled (20, and 1 for each day back): by how much for each, and what is counted.
      dcPer: int("SAGA.Fitted.field.dcPer", 0, { min: 0 }),
      dcPerLabel: text("SAGA.Fitted.field.dcPerLabel"),
      // A DC that is rolled as the check is made (a device's own check: "1d20 + 10").
      dcRoll: text("SAGA.Fitted.field.dcRoll"),
      // Set against another's check: the skill they roll, the use of it (a key), and a bonus they have on it.
      opposedSkill: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.SkillUse.opposedSkill", choices: { "": "SAGA.Versus.none", ...skills } }),
      // Another skill the other side may answer with instead.
      opposedAlt: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.SkillUse.opposedAlt", choices: { "": "SAGA.Versus.none", ...skills } }),
      opposedUse: text("SAGA.SkillUse.opposedUse"),
      opposedBonus: int("SAGA.SkillUse.opposedBonus", 0),
      // Their check counts as at least this.
      opposedLeast: int("SAGA.SkillUse.opposedLeast", 0, { min: 0 }),
      // Made on every enemy within its reach at once.
      everyEnemy: new f.BooleanField({ label: "SAGA.SkillUse.everyEnemy" }),
      // ... of those who can see or hear its user.
      perceivesUser: new f.BooleanField({ label: "SAGA.SkillUse.perceivesUser" }),
      // Only once the first round of a fight is over.
      notFirstRound: new f.BooleanField({ label: "SAGA.SkillUse.notFirstRound" }),
      // What a success tells of those in sight: how badly hurt each living creature is, or who is at half its hit points or fewer.
      scan: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.SkillUse.scan", choices: { "": "SAGA.SkillUse.scanKind.none", triage: "SAGA.SkillUse.scanKind.triage", wounds: "SAGA.SkillUse.scanKind.wounds", profile: "SAGA.SkillUse.scanKind.profile" } }),
      // With a vehicle in sight, a second check of this skill tells the same of vehicles.
      scanVehiclesSkill: new f.StringField({ required: true, blank: true, initial: "", choices: { "": "SAGA.Edit.noSkill", ...skills }, label: "SAGA.SkillUse.scanVehiclesSkill" }),
      scanVehiclesDc: new f.NumberField({ required: true, nullable: false, integer: true, initial: 15, min: 0, label: "SAGA.SkillUse.scanVehiclesDc" }),
      scanWithin: int("SAGA.SkillUse.scanWithin", 0, { min: 0 }),
      // After a failure: when it may be tried again, and whether that is counted for each target or for the use.
      retryWait: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.SkillUse.retryWait",
        choices: Object.fromEntries(["", "round", "encounter", "day", "never"].map(key => [key, `SAGA.SkillUse.retryKind.${key || "free"}`])) }),
      retryPer: new f.StringField({ required: true, initial: "target", label: "SAGA.SkillUse.retryPer", choices: { target: "SAGA.SkillUse.retryPerKind.target", use: "SAGA.SkillUse.retryPerKind.use" } }),
      // Spent by a success as much as by a failure: once an encounter, or once a round, whatever came of it.
      retryCounts: new f.BooleanField({ label: "SAGA.SkillUse.retryCounts" }),
      // Items one of which is used up each time (by name).
      consumes: new f.SetField(new f.StringField(), { label: "SAGA.SkillUse.consumes" }),
      // Made only while this optional rule is on (its setting's key). Credits paid for it when it is made (a formula: @cost is
      // the cost of the droid it is made on). A check that exactly equals the attack it answers locks blades (saber lock).
      // A quirk waiting on the droid comes with it (a repair); the droid's software quirks go with it (a memory wipe).
      onlyWithRule: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.SkillUse.onlyWithRule" }),
      price: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.SkillUse.price" }),
      // The work is done on something of one's own, of these types: picked before the roll (@cost is then its cost).
      worksOn: new f.SetField(new f.StringField({ choices: Object.fromEntries(["weapon", "armor", "equipment"].map(t => [t, `TYPES.Item.${t}`])) }), { label: "SAGA.SkillUse.worksOn" }),
      // What it does with a Tech Specialist trait (techtraits.mjs): puts another in its place for the encounter, or fits one to a signature device.
      traitWork: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.SkillUse.traitWork", choices: { "": "SAGA.SkillUse.traitKind.none", swap: "SAGA.SkillUse.traitKind.swap", fit: "SAGA.SkillUse.traitKind.fit", nameMachine: "SAGA.SkillUse.traitKind.nameMachine", switchMachine: "SAGA.SkillUse.traitKind.switchMachine", biotech: "SAGA.SkillUse.traitKind.biotech" } }),
      // What it comes to is knowledge: "gm", the GM is asked what its maker learns and the answer goes to their player (learns.mjs).
      learns: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.SkillUse.learns", choices: { "": "SAGA.SkillUse.learnsKind.none", gm: "SAGA.SkillUse.learnsKind.gm" } }),
      // A jump (skilluse.mjs leapSquares): so many points of the result clear one square; without a running start of so many squares the DC
      // is doubled; a pole may halve it; its landing is pointed at on the map and moved to, as part of the jumper's own movement.
      leapPer: new f.NumberField({ required: true, nullable: false, initial: 0, min: 0, label: "SAGA.SkillUse.leapPer" }),
      leapRunUp: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0, label: "SAGA.SkillUse.leapRunUp" }),
      leapPole: new f.BooleanField({ label: "SAGA.SkillUse.leapPole" }),
      leapOnMap: new f.BooleanField({ label: "SAGA.SkillUse.leapOnMap" }),
      // Climbing: low gravity halves its DC and doubles the squares it gives, high gravity doubles the DC and halves them (the scene's gravity).
      gravityClimb: new f.BooleanField({ label: "SAGA.SkillUse.gravityClimb" }),
      // The check itself takes a Force Point, whatever it comes to.
      costsForce: new f.BooleanField({ label: "SAGA.SkillUse.costsForce" }),
      // It takes a use of this Force power, too. Its user regains this share of all the damage it deals (0.5: half).
      spendsPower: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.SkillUse.spendsPower" }),
      drains: new f.NumberField({ required: true, nullable: false, initial: 0, min: 0, label: "SAGA.SkillUse.drains" }),
      lockOnTie: new f.BooleanField({ label: "SAGA.SkillUse.lockOnTie" }),
      bringsQuirk: new f.BooleanField({ label: "SAGA.SkillUse.bringsQuirk" }),
      wipesQuirks: new f.BooleanField({ label: "SAGA.SkillUse.wipesQuirks" }),
      // Work on a droid's programming (droid.mjs): what is to change is chosen before the check, and comes of it when it is made.
      droidWork: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.SkillUse.droidWork", choices: { "": "SAGA.SkillUse.droidWorkKind.none", reprogram: "SAGA.SkillUse.droidWorkKind.reprogram", wipe: "SAGA.SkillUse.droidWorkKind.wipe", transfer: "SAGA.SkillUse.droidWorkKind.transfer" } }),
      // A success lowers the Dark Side Score of whoever it is made on by so much. Made on somebody once at each of their levels.
      lowersDarkSide: int("SAGA.SkillUse.lowersDarkSide", 0, { min: 0 }),
      oncePerLevel: new f.BooleanField({ label: "SAGA.SkillUse.oncePerLevel" }),
      // What its result does: see module/effects.mjs. Tied to the result by atResult, atMargin, atFailBy.
      effects: automation().effects,
      // The skills it may be rolled with.
      skills: new f.SetField(new f.StringField({ choices: skills }), { label: "SAGA.SkillUse.skills" }),
      // What modifiers name it by. Empty: made from its first skill and its name.
      key: text("SAGA.SkillUse.key"),
      trained: new f.BooleanField({ label: "SAGA.SkillUse.trained" }),
      // How long it takes when that is not an action of a turn.
      time: text("SAGA.SkillUse.time"),
      // The same as numbers the clock goes by: so many (dice allowed) of a unit. Empty: an action, or the GM's to say.
      takes: text("SAGA.SkillUse.takes"),
      takesUnit: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.SkillUse.takesUnit",
        choices: { "": "SAGA.SkillUse.takesNone", minute: "SAGA.Clock.unit.minute", hour: "SAGA.Clock.unit.hour", day: "SAGA.Clock.unit.day" } }),
      // Items it requires, by name, and who may use it.
      needs: new f.SetField(new f.StringField(), { label: "SAGA.SkillUse.needs" }),
      only: text("SAGA.SkillUse.only"),
      against: new f.StringField({ required: true, initial: "gm", label: "SAGA.SkillUse.against",
        choices: Object.fromEntries(["dc", "defense", "opposed", "result", "gm"].map(key => [key, `SAGA.SkillUse.againstKind.${key}`])) }),
      dc: int("SAGA.SkillUse.dcField", 0, { min: 0 }),
      defense: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.SkillUse.defense",
        choices: { "": "SAGA.Versus.none", reflex: "SAGA.Defense.reflex", fortitude: "SAGA.Defense.fortitude", will: "SAGA.Defense.will" } }),
      opposed: text("SAGA.SkillUse.opposedField"),
      // DCs by circumstance, and modifiers by circumstance (to the check, or to the DC).
      // "auto" says when a row holds without asking: self, notSelf, hasItem:Name, noItem:Name, attitude:hostile,
      // targetDroid, targetLiving. Empty: the player says.
      dcs: new f.ArrayField(new f.SchemaField({ label: new f.StringField({ required: true, blank: true }), dc: int("", 0), auto: new f.StringField({ required: true, blank: true }),
        // (What that line of the table does to damage just taken, in place of what the use itself does: see cuts below.)
        cuts: new f.StringField({ required: true, blank: true, initial: "", choices: ["", "fall", "half"] }),
        // What success at this line of the table comes to, where it is another job than what the higher results are about; and its own failures.
        says: new f.StringField({ required: true, blank: true, initial: "" }),
        fails: new f.ArrayField(new f.SchemaField({ by: int("", 1, { min: 1 }), text: new f.StringField({ required: true, blank: true }) })) })),
      // What a failure by so much or more means: the card says the one that happened. (None: the words of "failure" as they stand.)
      fails: new f.ArrayField(new f.SchemaField({ by: int("", 1, { min: 1 }), text: new f.StringField({ required: true, blank: true }) })),
      // The concealment and the cover of the creature targeted count against it.
      seesTarget: new f.BooleanField({ label: "SAGA.SkillUse.seesTarget" }),
      // Opposed by a check in one case and set against a defense in another: which is for its maker to say.
      versusToo: new f.BooleanField({ label: "SAGA.SkillUse.versusToo" }),
      // Rounds it goes on without a check at all (a formula: holding one's breath).
      roundsFree: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.SkillUse.roundsFree" }),
      // counted: its value is for each of something, and how many is asked with a number (or read off the map: see countNow in skilluse.mjs).
      adjust: new f.ArrayField(new f.SchemaField({ label: new f.StringField({ required: true, blank: true }), value: int("", 0),
        to: new f.StringField({ required: true, initial: "check", choices: ["check", "dc"] }), auto: new f.StringField({ required: true, blank: true }), counted: new f.BooleanField() })),
      // What a success does to the damage its user has just taken: a fall counts as shorter ("fall", module/hazards.mjs cutByUse), or half of it.
      cuts: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.SkillUse.cuts", choices: { "": "SAGA.Hazard.skillCuts.none", fall: "SAGA.Hazard.skillCuts.fall", half: "SAGA.Hazard.skillCuts.half" } }),
      // Who can make it at all (a droid's own trick); and whether it can be made on oneself.
      userKind: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.SkillUse.userKind", choices: { "": "SAGA.SkillUse.userKinds.any", droid: "SAGA.SkillUse.userKinds.droid", living: "SAGA.SkillUse.userKinds.living" } }),
      notSelf: new f.BooleanField({ label: "SAGA.SkillUse.notSelf" }),
      take10: new f.BooleanField({ initial: true, label: "SAGA.SkillUse.take10" }),
      take20: new f.BooleanField({ initial: true, label: "SAGA.SkillUse.take20" }),
      retry: text("SAGA.SkillUse.retryField"),
      success: text("SAGA.SkillUse.success"),
      failure: text("SAGA.SkillUse.failure"),
      // Rules switched on for whoever succeeds at it, until the start of their next turn.
      // The kinds of effect it is, for the immunities of whoever it is used on.
      effectKinds: new f.SetField(new f.StringField({ choices: Object.fromEntries(SAGA.effectKinds.map(key => [key, `SAGA.EffectKind.${key}`])) }), { label: "SAGA.SkillUse.effectKinds" }),
      // Whom it is made on, said in the dialog when they do not fit: so many squares away at most (0: not measured), a kind of
      // creature, an attitude at least that good. Once a turn. A check the creature it is made on is asked for once it is made.
      reach: int("SAGA.SkillUse.reach", 0, { min: 0 }),
      targetKind: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.SkillUse.targetKind",
        choices: { "": "SAGA.SkillUse.targetKinds.any", beast: "SAGA.SkillUse.targetKinds.beast", droid: "SAGA.SkillUse.targetKinds.droid", living: "SAGA.SkillUse.targetKinds.living" } }),
      // Made on a creature that has this rule (a droid whose make leaves it open to it). Empty: on any.
      targetRule: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.SkillUse.targetRule", choices: { "": "SAGA.SkillUse.targetKinds.any", ...Object.fromEntries(SAGA.rules.map(key => [key, `SAGA.Rule.${key}`])) } }),
      // Not on a creature that has this rule (a droid with its switch secured), unless it is helpless. Empty: nothing stands against it.
      barredByRule: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.SkillUse.barredByRule", choices: { "": "SAGA.SkillUse.barredByNone", ...Object.fromEntries(SAGA.rules.map(key => [key, `SAGA.Rule.${key}`])) } }),
      attitudeAtLeast: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.SkillUse.attitudeAtLeast",
        choices: { "": "SAGA.Versus.none", ...Object.fromEntries(SAGA.attitudes.map(a => [a, `SAGA.Attitude.${a}`])) } }),
      oncePerTurn: new f.BooleanField({ label: "SAGA.SkillUse.oncePerTurn" }),
      inSight: new f.BooleanField({ label: "SAGA.SkillUse.inSight" }),
      needsHold: new f.BooleanField({ label: "SAGA.SkillUse.needsHold" }),
      // Help with a friend's attack on the creature targeted (Long-Range Spotter): the friend is picked on the map, what the result gives goes on
      // that friend, and its lines with versus "madeOn" count against that creature alone. How far that creature must be from both (0: any distance).
      aidsAttackOn: new f.BooleanField({ label: "SAGA.SkillUse.aidsAttackOn" }),
      // What its result gives goes on every droid in the pool of its user's command station (a droid system with `runsPool`).
      onPool: new f.BooleanField({ label: "SAGA.SkillUse.onPool" }),
      apartAtLeast: int("SAGA.SkillUse.apartAtLeast", 0, { min: 0 }),
      // The friend helped must hear its user and understand a language they speak.
      mustHear: new f.BooleanField({ label: "SAGA.SkillUse.mustHear" }),
      asksTarget: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.SkillUse.asksTarget", choices: { "": "SAGA.Versus.none", ...skills } }),
      // For one that brings back the dead: rounds since it died (0: it does not ask).
      deadWithin: int("SAGA.SkillUse.deadWithin", 0, { min: 0 }),
      // Set against an attack, it may be for a friend beside its maker as well, at a Force Point.
      guards: new f.BooleanField({ label: "SAGA.SkillUse.guards" }),
      successRules: new f.SetField(new f.StringField({ choices: Object.fromEntries(SAGA.rules.map(key => [key, `SAGA.Rule.${key}`])) }), { label: "SAGA.SkillUse.successRules" }),
      // What a higher result gives: each from that result up.
      // rules: switched on for whoever reaches that result, until the start of their next turn. trained: only for the trained.
      tiers: new f.ArrayField(new f.SchemaField({ dc: int("", 0), text: new f.StringField({ required: true, blank: true }),
        rules: new f.SetField(new f.StringField({ choices: SAGA.rules })), trained: new f.BooleanField(),
        // One that comes easier to those with "use.coverTier" (a result about cover).
        covered: new f.BooleanField() })),
      // A common use: listed before the others until a character's own rolls say otherwise.
      common: new f.BooleanField({ label: "SAGA.SkillUse.common" }),
      // On the sheet's combat block only while these hold: the character's states (prone, grappling, holdingLightsaber,
      // handFree, holds:<weapon>...), "mounted" (riding) or "aboard" (in a vehicle); "!" before one: while it does not.
      shownWhen: new f.SetField(new f.StringField(), { label: "SAGA.SkillUse.shownWhen" }),
      ...super.defineSchema()
    };
  }
}

/** A starship maneuver works like a Force power: used once, then regained. */
export class ManeuverData extends BaseItemData {
  static defineSchema() {
    return {
      spent: new f.BooleanField({ label: "SAGA.Item.Spent" }),
      // Whose it is aboard a vehicle: a pilot's (of a craft that can dogfight), or a gunner's.
      crew: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Item.ManeuverCrew", choices: { "": "SAGA.Maneuver.crew.pilot", gunner: "SAGA.Maneuver.crew.gunner" } }),
      // What it is: an attack pattern lasts the encounter and only one is flown at a time; a dogfight maneuver needs
      // the craft in a dogfight; a Force one needs training in Use the Force.
      descriptors: new f.SetField(new f.StringField({ choices: Object.fromEntries(["attackPattern", "dogfight", "force", "gunner"].map(key => [key, `SAGA.Maneuver.descriptor.${key}`])) }), { label: "SAGA.Maneuver.descriptors" }),
      targets: text("SAGA.Maneuver.targets"),
      // What decides how well it works: a Pilot check against its DCs, the attack roll just made (by how far it beat
      // the target's Reflex Defense), or nothing.
      check: new f.StringField({ required: true, initial: "pilot", label: "SAGA.Maneuver.check", choices: { pilot: "SAGA.Maneuver.checks.pilot", useTheForce: "SAGA.Maneuver.checks.useTheForce", attack: "SAGA.Maneuver.checks.attack", none: "SAGA.Maneuver.checks.none" } }),
      // What each result gives: its words, and what the craft has while the maneuver is in play.
      // What each result gives, in words. What the craft has while the maneuver is in play is the maneuver's own
      // modifiers, each from the result it is first reached at ("atResult"): of several, the highest reached counts.
      // The numbers of a result are for what the maneuver does: on the attack it makes, dice of damage more, on the opposed
      // check, squares of speed, points of shield, on handling (Reflex Defense, Initiative and Pilot checks), damage of its own.
      // A result may also give the pilot an action, taken there and then ("gives").
      tiers: new f.ArrayField(new f.SchemaField({ dc: int("", 15, { min: 0 }), text: new f.StringField({ required: true, blank: true }),
        gives: new f.StringField({ required: true, blank: true, initial: "", choices: ["", "swift", "move", "standard"] }), attack: int("", 0), dice: int("", 0), check: int("", 0), speed: int("", 0), shield: int("", 0), handling: int("", 0), damage: new f.StringField({ required: true, blank: true }) }), { label: "SAGA.Maneuver.tiers" }),
      // What using it does, besides its modifiers: see useManeuver in vehicle.mjs.
      does: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Maneuver.does", choices: Object.fromEntries(["", "attack", "strike", "next", "allOut", "attackRun", "dogfight", "disengage", "hinder",
        "redirect", "explode", "cripple", "angle", "focus", "reflex", "weave", "charisma", "lock"].map(key => [key, `SAGA.Maneuver.doing.${key || "none"}`])) }),
      ignoresShield: new f.BooleanField({ label: "SAGA.Maneuver.ignoresShield" }),
      spreads: new f.BooleanField({ label: "SAGA.Maneuver.spreads" }),
      // It flies at its target: they collide when its check fails, or then and whenever its attack does not destroy the target.
      collides: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Maneuver.collides", choices: { "": "SAGA.Maneuver.colliding.none", failed: "SAGA.Maneuver.colliding.failed", undestroyed: "SAGA.Maneuver.colliding.undestroyed" } }),
      // Gunners aboard who readied an attack fire with the pilot: at its attack's penalty, past the shields as it is.
      gunnersToo: new f.BooleanField({ label: "SAGA.Maneuver.gunnersToo" }),
      // Squares it moves toward the target once the dogfight it starts is won.
      closesIn: int("SAGA.Maneuver.closesIn", 0, { min: 0 }),
      // Where it takes the craft: the pilot picks the spot on the map, among those the move allows, and the craft is put there.
      // "through": in a straight line through its target's space; "past": through that space to any clear spot; "toward": straight at
      // its target, as far as alongside; "free": anywhere. As many times the craft's speed as movesTimes (0: its all-out speed).
      moves: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Maneuver.moves", choices: { "": "SAGA.Maneuver.moving.none", through: "SAGA.Maneuver.moving.through", past: "SAGA.Maneuver.moving.past", toward: "SAGA.Maneuver.moving.toward", free: "SAGA.Maneuver.moving.free" } }),
      movesTimes: new f.NumberField({ required: true, nullable: false, initial: 0, min: 0, label: "SAGA.Maneuver.movesTimes" }),
      // As an answer to the end of its turn: only for a target it is farther from than when the turn began.
      answersFarther: new f.BooleanField({ label: "SAGA.Maneuver.answersFarther" }),
      special: text("SAGA.Maneuver.special"),
      // Used from a station, its modifiers apply to the vehicle until the pilot's next turn.
      ...automation(),
      ...super.defineSchema()
    };
  }
}

export class DroidSystemData extends BaseItemData {
  static defineSchema() {
    return {
      // A droid in this works a craft from its socket: at the controls, and firing or jumping, by the pilot's leave (craftrules.mjs).
      socket: new f.BooleanField({ label: "SAGA.Item.Socket" }),
      category: new f.StringField({ required: true, initial: "accessory", label: "SAGA.Item.DroidCategory",
        choices: Object.fromEntries(SAGA.droidSystemCategories.map(c => [c, `SAGA.DroidSystem.${c}`])) }),
      // Which part of a droid it is, for those who may have only some (an appendage is told by its category).
      part: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Item.DroidPart", choices: { "": "SAGA.Droid.part.none", ...Object.fromEntries(SAGA.droidParts.map(key => [key, `SAGA.Droid.part.${key}`])) } }),
      quantity: int("SAGA.Item.Quantity", 1, { min: 0 }),
      // It lets the droid speak languages other than Binary (a vocabulator). And a translator unit: the DC of the Intelligence check the
      // droid makes to understand a language it meets for the first time (0: it is none).
      speech: new f.BooleanField({ label: "SAGA.Droid.speech" }),
      // A Remote Processor, or the receiver of a droid run by one; and for a receiver, the creature or craft whose processor it is linked
      // to (a uuid, picked by search among those that have one: droid.mjs). Help between droids of one processor asks "sameProcessor".
      link: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Droid.link", choices: { "": "SAGA.Droid.linking.none", processor: "SAGA.Droid.linking.processor", receiver: "SAGA.Droid.linking.receiver" } }),
      linkedTo: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Droid.linkedTo" }),
      // A command station: it runs a pool of droids (their uuids, picked by search from the station's sheet: droid.mjs `choosePool`). A skill
      // use with `onPool` gives what its result brings to every droid of its user's pool (Droid Command Station: coordinating the pool).
      runsPool: new f.BooleanField({ label: "SAGA.Droid.runsPool" }),
      pool: new f.SetField(new f.StringField(), { label: "SAGA.Droid.pool" }),
      translatorDc: int("SAGA.Droid.translatorDc", 0, { min: 0 }),
      // Cost and weight. Many are a base number times the droid's cost factor; the odd ones are words.
      cost: int("SAGA.Item.Cost", 0, { min: 0 }),
      costFactor: new f.BooleanField({ label: "SAGA.Item.CostFactor" }),
      costText: text("SAGA.Item.CostText"),
      weight: new f.NumberField({ required: true, nullable: false, initial: 0, min: 0, label: "SAGA.Item.Weight" }),
      weightFactor: new f.BooleanField({ label: "SAGA.Item.WeightFactor" }),
      weightText: text("SAGA.Item.WeightText"),
      availability: new f.SetField(new f.StringField({ choices: Object.fromEntries(SAGA.availabilities.map(key => [key, `SAGA.Availability.${key}`])) }),
        { label: "SAGA.Item.Availability" }),
      // A coupling: parts of that kind are swapped on this droid with no check, in two standard actions (a tool) or two full-round actions (an appendage).
      swapsFree: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Fitted.field.swapsFree", choices: { "": "SAGA.Fitted.swaps.none", tool: "SAGA.Fitted.swaps.tool", appendage: "SAGA.Fitted.swaps.appendage" } }),
      // Put on and taken off by a use of its own in place of the checks of its category (SAGA.droidFitBy).
      fitBy: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Fitted.field.fitBy", choices: { "": "SAGA.Fitted.fitBy.none", ...Object.fromEntries(Object.keys(SAGA.droidFitBy).map(key => [key, `SAGA.Fitted.fitBy.${key}`])) } }),
      // One swift action more each turn, for a check of its chosen skill alone.
      extraSwift: new f.BooleanField({ label: "SAGA.Fitted.field.extraSwift" }),
      // Locomotion: the speed it gives a droid up to Small, a Medium one, and a Large or bigger one.
      speeds: new f.SchemaField({ small: int("SAGA.Item.SpeedSmall", 0, { min: 0 }), medium: int("SAGA.Item.SpeedMedium", 0, { min: 0 }), large: int("SAGA.Item.SpeedLarge", 0, { min: 0 }) }),
      // A quirk's origin: hardware (it goes when the faulty part is replaced or repaired), software (it goes with a memory wipe), or either.
      // Where its lines are a choice between several things (their `ofChoice`): the one it is.
      pickedChoice: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Droid.pickedChoice" }),
      origin: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Droid.origin", choices: { "": "SAGA.Droid.originNone", hardware: "SAGA.Droid.originHardware", software: "SAGA.Droid.originSoftware", either: "SAGA.Droid.originEither" } }),      // An appendage: which kind. It sets the droid's unarmed damage.
      appendage: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Item.Appendage",
        choices: { "": "SAGA.Item.AppendageNone", ...Object.fromEntries(SAGA.appendages.map(key => [key, `SAGA.Droid.appendage.${key}`])) } }),
      // Built-in armor: its type, armor bonus to Reflex Defense and maximum Dexterity bonus.
      armorType: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Item.BuiltInArmor",
        choices: { "": "SAGA.Item.BuiltInArmorNone", light: "SAGA.ArmorType.light", medium: "SAGA.ArmorType.medium", heavy: "SAGA.ArmorType.heavy" } }),
      armorBonus: int("SAGA.Item.ArmorBonus", 0, { min: 0 }),
      maxDex: new f.NumberField({ required: true, nullable: true, integer: true, initial: null, label: "SAGA.Item.MaxDex" }),
      // A shield generator: its rating, and what is left of it while it is on.
      shieldRating: int("SAGA.Item.ShieldRating", 0, { min: 0 }),
      shieldCurrent: int("SAGA.Item.ShieldCurrent", 0, { min: 0 }),
      // Hardened systems: what the droid's size gives to hit points and damage threshold is multiplied by this (0: not hardened).
      hardened: int("SAGA.Item.Hardened", 0, { min: 0 }),
      // Weapons the system is or carries: each is copied from the weapons compendium by name while the system is fitted.
      builtInWeapons: new f.SetField(new f.StringField(), { label: "SAGA.Item.BuiltInWeapons" }),
      // What the cost is multiplied by, besides the cost factor: the square of the speed this locomotion gives,
      // or the cost of the droid's locomotion.
      costBasis: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Item.CostBasis",
        choices: { "": "SAGA.Item.CostBasisNone", speed: "SAGA.Item.CostBasisSpeed", locomotion: "SAGA.Item.CostBasisLocomotion" } }),
      ...automation(),
      rules: rules(), immune: immune(),
      ...super.defineSchema()
    };
  }
}

export class WeaponData extends BaseItemData {
  /** @override */
  static migrateData(source) {
    migratePhysical(source);
    // Damage types were words: "Energy", "Bludgeon", "Energy (Ion)".
    for ( const key of ["damageType", "damageTypeAlt"] ) {
      if ( source[key] && !SAGA.damageTypes.includes(source[key]) ) source[key] = typeKey(source[key]);
    }
    return super.migrateData(source);
  }

  /** The form the weapon is being used in, if it has forms. */
  get activeForm() {
    return this.forms?.length ? (this.forms.find(form => form.label === this.form) ?? this.forms[0]) : null;
  }

  /**
   * The form in use replaces the weapon's own values with whatever it sets. Only the prepared data
   * changes: what is stored stays the weapon as written, so switching form back loses nothing.
   * @override
   */
  prepareBaseData() {
    super.prepareBaseData?.();
    // One that fires other weapons is, as far as harm goes, the one in its chamber (loads.mjs).
    if ( this.loads ) {
      const { effects, leavesHazard, ...load } = fromLoad(this.loaded?.[this.chamber], this.loadsDice) ?? {}, field = this.schema.fields.effects;
      Object.assign(this, load, (leavesHazard === undefined) ? {} : { leavesHazard });
      if ( effects?.length ) this.effects = field.initialize(field.clean(foundry.utils.deepClone(effects)), this);
      this.loadedName = this.loaded?.[this.chamber]?.name ?? "";
      this.ammoLeft = live(this.loaded).length;
    }
    // What the weapon was stripped of for upgrade slots changes what it is, before anything else is worked out.
    Object.assign(this, strippedWeapon(this, [...(this.stripped ?? [])], { enlarged: this.enlarged }));
    // Then what its upgrades change, and the forms they give it.
    const alters = fittedAlters(this.parent);
    this.forms = formsWith(this.forms ?? [], alters);
    // (A form that holds a part of its own is that part's setting and nothing more: it does not lengthen the blade.)
    const own = settingsOf(this.parent);
    if ( own.size ) this.forms = this.forms.map((form, i) => (i && own.has(form.label)) ? { ...form, reach: null, note: "", thrown: "" } : form);
    // And what is mounted on it: another way to use it, and the size the two are together.
    const mounted = mountedForms(this.parent);
    if ( mounted.forms.length ) this.forms = [...(this.forms.length ? this.forms : [{ label: SAGA.upgrades.alter.plainForm, note: "", attack: 0, reach: null, areaRadius: null }]), ...mounted.forms];
    if ( mounted.size ) this.size = mounted.size;
    Object.assign(this, alteredItem("weapon", this, this._source, alters));
    this.formAttack = 0;
    this.formNote = "";
    this.formShots = 1;
    // A retractable stock decides what the weapon counts as, whatever it was built as.
    const stock = SAGA.stock[this.stock];
    if ( stock ) {
      this.group = stock.group;
      // Stripped of range, it has a step less than what the stock gives it, folded or extended.
      this.range = stockRange(stock.range, [...(this.stripped ?? [])]);
      if ( this.stock === "folded" ) this.opportunity = true;
      else this.oneHandPenalty = true;
    }
    const form = this.activeForm;
    if ( !form ) return;
    for ( const key of ["damage", "damage2", "damageType", "damageTypeAlt", "damageTypeMode", "range", "ranges", "accuracy", "stunDamage", "group"] ) {
      if ( form[key] ) this[key] = form[key];
    }
    for ( const key of ["ranged", "thrown", "autofire", "single", "ion"] ) if ( form[key] ) this[key] = form[key] === "yes";
    for ( const key of ["reach", "areaRadius"] ) if ( form[key] !== null ) this[key] = form[key];
    if ( form.area ) this.area = form.area === "none" ? "" : form.area;
    if ( form.shots ) this.formShots = form.shots;
    // (Loaded apart: darts beside a blaster's pack.)
    if ( Number.isInteger(form.ammo) ) { this.ammoCapacity = form.ammo; this.ammoLeft = form.ammoLeft ?? form.ammo; this.formAmmo = true; }
    if ( form.proficientAs ) this.proficientAs = form.proficientAs;
    if ( form.stun ) this.stun = form.stun === "none" ? "" : form.stun;
    // Used as the weapon mounted on it, it fires nothing.
    if ( form.noAmmo ) this.ammoCapacity = 0;
    this.formAttack = form.attack ?? 0;
    this.formNote = form.note ?? "";
    // Set to explode by an upgrade (an overload switch): thrown, a burst, and gone when thrown.
    const over = overloadOf(this.parent, form.label);
    if ( over ) { Object.assign(this, over.weapon); this.formAttack += over.attack; this.formDestroys = true; }
  }

  static defineSchema() {
    return {
      group: text("SAGA.Item.WeaponGroup"),
      damage: text("SAGA.Item.Damage"),
      // A double weapon's other end.
      damage2: text("SAGA.Item.Damage2"),
      damageType: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Item.DamageType",
        choices: { "": "SAGA.DamageType.none", ...Object.fromEntries(SAGA.damageTypes.map(key => [key, `SAGA.DamageType.${key}`])) } }),
      // A second damage type: dealt together with the first ("and"), or chosen instead of it before each attack ("or").
      damageTypeAlt: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Item.DamageTypeAlt",
        choices: { "": "SAGA.DamageType.none", ...Object.fromEntries(SAGA.damageTypes.map(key => [key, `SAGA.DamageType.${key}`])) } }),
      damageTypeMode: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Item.DamageTypeMode",
        choices: { "": "SAGA.DamageTypes.none", and: "SAGA.DamageTypes.and", or: "SAGA.DamageTypes.or" } }),
      ranged: new f.BooleanField({ label: "SAGA.Item.Ranged" }),
      // A lightsaber: it counts for whatever is about lightsabers (Ataru, Weapon Finesse), whatever its group is called.
      lightsaber: new f.BooleanField({ label: "SAGA.Item.Lightsaber" }),
      // Its blade: whether it is lit, and its colour. Empty: its crystal's.
      lit: new f.BooleanField({ label: "SAGA.Item.Lit" }),
      bladeColor: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Item.BladeColor", choices: { "": "SAGA.Blade.fromCrystal", ...Object.fromEntries(Object.keys(SAGA.blade.colors).map(key => [key, `SAGA.Blade.color.${key}`])) } }),
      // Building one with the Force: the DC of the check, before its crystal, and what the parts cost. A DC of 0: not built this way.
      buildDc: int("SAGA.Item.BuildDc", 0, { min: 0 }),
      buildCost: int("SAGA.Item.BuildCost", 0, { min: 0 }),
      // Built by the one who wields it, who is attuned to it (a lightsaber they made).
      selfBuilt: new f.BooleanField({ label: "SAGA.Item.SelfBuilt" }),
      // Its second form may hold a part of its own in place of what that form does (a dual-phase lightsaber's second crystal).
      secondSetting: new f.BooleanField({ label: "SAGA.Item.SecondSetting" }),
      // Who is attuned to it, by uuid. Empty, on one its wielder built: whoever that is.
      attunedTo: new f.StringField({ required: true, blank: true, initial: "" }),
      // A weapon a grab or grapple is begun with, in place of bare hands (a net, a snare, a whip); "always": every attack with it is a grab (a garrote).
      grabsWith: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Item.grabsWith",
        choices: { "": "SAGA.Item.grabsWithKind.none", grab: "SAGA.Item.grabsWithKind.grab", grapple: "SAGA.Item.grabsWithKind.grapple", either: "SAGA.Item.grabsWithKind.either", always: "SAGA.Item.grabsWithKind.always" } }),
      // An exotic weapon: proficiency is with this one weapon by name, not with a group.
      exotic: new f.BooleanField({ label: "SAGA.Item.Exotic" }),
      // Part of the body (claws, a bite): always ready, takes no hand, and attacks with it are unarmed attacks.
      natural: new f.BooleanField({ label: "SAGA.Item.Natural" }),
      // Ammunition: what the weapon is loaded with, how many shots a load holds and how many are left,
      // and what reloading takes. A capacity of 0: shots are not counted.
      ammoType: text("SAGA.Item.AmmoType"),
      ammoCapacity: int("SAGA.Item.AmmoCapacity", 0, { min: 0 }),
      ammoLeft: int("SAGA.Item.AmmoLeft", 0, { min: 0 }),
      reloadAction: new f.StringField({ required: true, blank: true, initial: "move", label: "SAGA.Item.ReloadAction",
        choices: Object.fromEntries(SAGA.actions.map(key => [key, `SAGA.Action.${key || "none"}`])) }),
      // Whether it can run from a power generator (then no shots are counted), or must; and whether it is hooked to one now.
      generator: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Item.Generator",
        choices: { "": "SAGA.Item.GeneratorNone", optional: "SAGA.Item.GeneratorOptional", required: "SAGA.Item.GeneratorRequired" } }),
      onGenerator: new f.BooleanField({ label: "SAGA.Item.OnGenerator" }),
      // A retractable stock, and which way it is now.
      stock: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Item.Stock",
        choices: { "": "SAGA.Item.StockNone", folded: "SAGA.Item.StockFolded", extended: "SAGA.Item.StockExtended" } }),
      // A ranged weapon that can still make attacks of opportunity and threaten: a pistol, a carbine with its stock folded.
      opportunity: new f.BooleanField({ label: "SAGA.Item.Opportunity" }),
      // The settings the weapon was left on. Changing one is a swift action.
      stunOn: new f.BooleanField(),
      autofireOn: new f.BooleanField(),
      // Upgrade slots as it comes; what it has been stripped of, each for one slot more; and whether it was made a size larger for another.
      // What its owner calls it. Shown in place of its name, which may also be built from what is fitted to it.
      nickname: text("SAGA.Item.Nickname"),
      // A stripping that went badly: it does not work until fixed, and this is what was being stripped.
      broken: new f.BooleanField({ label: "SAGA.Item.Broken" }),
      pendingStrip: new f.StringField({ required: true, blank: true, initial: "" }),
      // What has happened to it: a line for each thing, with the day and who had it.
      history: new f.ArrayField(new f.SchemaField({ on: new f.StringField({ required: true, blank: true, initial: "" }), who: new f.StringField({ required: true, blank: true, initial: "" }), text: new f.StringField({ required: true, blank: true, initial: "" }) })),
      upgradeSlots: int("SAGA.Item.UpgradeSlots", 1, { min: 0 }),
      stripped: new f.SetField(new f.StringField({ choices: Object.fromEntries(SAGA.upgrades.weaponStrips.map(key => [key, `SAGA.Upgrade.strip.${key}`])) }), { label: "SAGA.Upgrade.strippedOf" }),
      enlarged: new f.BooleanField({ label: "SAGA.Upgrade.enlargedField" }),
      // Built in or mounted: always ready, and it takes no hand.
      mounted: new f.BooleanField({ label: "SAGA.Item.Mounted" }),
      // It attacks by itself with this bonus: nothing of its wielder's is added to the attack roll.
      attackFixed: new f.NumberField({ required: true, nullable: true, integer: true, initial: null, label: "SAGA.Item.AttackFixed" }),
      // Added to its attack bonus: what a statistics block prints beyond (or short of) the rule. Set on a ready-made NPC's weapon.
      attackMisc: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, label: "SAGA.Item.AttackMisc" }),
      // Of an earlier age (the GM's call): what an upgrade or template for such weapons asks for.
      earlierAge: new f.BooleanField({ label: "SAGA.Item.EarlierAge" }),
      damageMisc: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, label: "SAGA.Item.DamageMisc" }),
      // The defense its attacks are set against, when not Reflex Defense.
      attackDefense: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Item.AttackDefense",
        choices: { "": "SAGA.Defense.reflex", fortitude: "SAGA.Defense.fortitude", will: "SAGA.Defense.will" } }),
      // The kinds of effect its attacks are: a creature immune to one of them is untouched.
      effectKinds: new f.SetField(new f.StringField({ choices: Object.fromEntries(SAGA.effectKinds.map(key => [key, `SAGA.EffectKind.${key}`])) }), { label: "SAGA.SkillUse.effectKinds" }),
      // Its wielder adds nothing to its damage.
      plainDamage: new f.BooleanField({ label: "SAGA.Item.PlainDamage" }),
      // Not made as a weapon: a chair, a bottle, a rock.
      improvised: new f.BooleanField({ label: "SAGA.Item.Improvised" }),
      // Words of the table's own that modifiers can ask for by name, as they can a weapon's name or group:
      // "attuned", "personalized", "vehicle weapon".
      tags: new f.SetField(new f.StringField(), { label: "SAGA.Item.WeaponTags" }),
      // Other ways the weapon can be used: a staff that is also a whip, a second firing mode. The form in
      // use replaces the weapon's own values with those it sets. See WeaponData#prepareBaseData.
      forms: new f.ArrayField(new f.SchemaField({
        label: new f.StringField({ required: true, blank: true }),
        note: new f.StringField({ required: true, blank: true }),
        attack: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0 }),
        damage: new f.StringField({ required: true, blank: true }),
        damage2: new f.StringField({ required: true, blank: true }),
        damageType: new f.StringField({ required: true, blank: true, choices: ["", ...SAGA.damageTypes] }),
        damageTypeAlt: new f.StringField({ required: true, blank: true, choices: ["", ...SAGA.damageTypes] }),
        damageTypeMode: new f.StringField({ required: true, blank: true, choices: ["", "and", "or"] }),
        ranged: new f.StringField({ required: true, blank: true, choices: ["", "yes", "no"] }),
        thrown: new f.StringField({ required: true, blank: true, choices: ["", "yes", "no"] }),
        autofire: new f.StringField({ required: true, blank: true, choices: ["", "yes", "no"] }),
        single: new f.StringField({ required: true, blank: true, choices: ["", "yes", "no"] }),
        ion: new f.StringField({ required: true, blank: true, choices: ["", "yes", "no"] }),
        reach: new f.NumberField({ required: true, nullable: true, integer: true, initial: null, min: 0 }),
        range: new f.StringField({ required: true, blank: true, choices: ["", ...Object.keys(SAGA.weaponRanges)] }),
        ranges: new f.StringField({ required: true, blank: true }),
        accuracy: new f.StringField({ required: true, blank: true, choices: SAGA.accuracies }),
        area: new f.StringField({ required: true, blank: true, choices: ["", "none", "burst", "splash", "cone", "square"] }),
        areaRadius: new f.NumberField({ required: true, nullable: true, integer: true, initial: null, min: 1 }),
        // Going into it takes this action (empty: the weapon's own, formAction). It lasts to the end of its user's next turn and passes into another
        // (none named: the first); it cannot be left before that; it only comes by itself. See weaponforms.mjs.
        action: new f.StringField({ required: true, blank: true, initial: "", choices: SAGA.actions }),
        lastsTurn: new f.BooleanField(),
        next: new f.StringField({ required: true, blank: true, initial: "" }),
        locked: new f.BooleanField(),
        comesAlone: new f.BooleanField(),
        // Shots of its own, apart from the weapon's load: how many it holds, and how many are left (none: it fires the weapon's).
        ammo: new f.NumberField({ required: true, nullable: true, integer: true, initial: null, min: 0 }),
        ammoLeft: new f.NumberField({ required: true, nullable: true, integer: true, initial: null, min: 0 }),
        // Each attack in this form uses so many times the shots.
        shots: new f.NumberField({ required: true, nullable: true, integer: true, initial: null, min: 1 }),
        stun: new f.StringField({ required: true, blank: true, choices: ["", "none", "setting", "only"] }),
        stunDamage: new f.StringField({ required: true, blank: true }),
        group: new f.StringField({ required: true, blank: true })
      })),
      // It fires other weapons: the group of those it takes, those of the group it does not (by name), so many dice more (fewer) than they deal by hand;
      // what is in it, and which of that is fired (loads.mjs).
      loads: text("SAGA.Item.Loads"),
      loadsNot: new f.SetField(new f.StringField(), { label: "SAGA.Item.LoadsNot" }),
      loadsDice: int("SAGA.Item.LoadsDice", 0),
      loaded: new f.ArrayField(new f.ObjectField()),
      chamber: int("", 0, { min: 0 }),
      // While it holds somebody, it strikes nobody else. Stun damage of it that comes to its target's hit points before it is halved knocks them out.
      // Mounted on another weapon, it is used with the proficiency of that one.
      onlyHeld: new f.BooleanField({ label: "SAGA.Item.OnlyHeld" }),
      stunOverwhelms: new f.BooleanField({ label: "SAGA.Item.StunOverwhelms" }),
      hostProficiency: new f.BooleanField({ label: "SAGA.Item.HostProficiency" }),
      // The form in use, by its label. Empty: the first.
      form: new f.StringField({ required: true, blank: true, initial: "" }),
      // The action it takes to change its form; shots more for an attack on stun; a primed shot's extra dice and shots.
      formAction: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Upgrade.formAction", choices: Object.fromEntries(SAGA.actions.map(key => [key, `SAGA.Action.${key || "none"}`])) }),
      stunShots: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0, label: "SAGA.Item.StunShots" }),
      primeDice: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0, label: "SAGA.Item.PrimeDice" }),
      primeShots: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0, label: "SAGA.Item.PrimeShots" }),
      // Made for two hands whatever its size (a rifle): fired in one, its attacks take a penalty.
      oneHandPenalty: new f.BooleanField({ label: "SAGA.Item.OneHandPenalty" }),
      // A melee weapon that can also be thrown, and how far a weapon reaches in melee beyond the square next to its wielder.
      thrown: new f.BooleanField({ label: "SAGA.Item.Thrown" }),
      // Carried by the handful (grenades, throwing knives): a count, and one is used up each time it is thrown.
      quantity: int("SAGA.Item.Quantity", 1, { min: 0 }),
      stackable: new f.BooleanField({ label: "SAGA.Item.StackableWeapon" }),
      // What several are called ("Knives"): empty, the name is used with a count.
      plural: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Item.Plural" }),
      reach: int("SAGA.Item.Reach", 0, { min: 0 }),
      ...physical(),
      ignoresDR: new f.BooleanField({ label: "SAGA.Item.IgnoresDR" }),
      ignoresShield: new f.BooleanField({ label: "SAGA.Item.IgnoresShield" }),
      // How many of its furthest range bands it cannot reach: 1 stops at medium range, 2 at short.
      rangeBandsLost: int("SAGA.Item.RangeBandsLost", 0, { min: 0, max: 3 }),
      // The lowest natural roll with it that threatens a critical hit. 0: a 20, as any weapon.
      critRange: int("SAGA.Item.CritRange", 0, { min: 0, max: 20 }),
      light: new f.BooleanField({ label: "SAGA.Item.LightWeapon" }),
      size: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Item.WeaponSize",
        choices: Object.fromEntries(Object.keys(SAGA.sizes).map(key => [key, SAGA.sizes[key].label])) }),
      cost: int("SAGA.Item.Cost", 0, { min: 0 }),
      weight: new f.NumberField({ required: true, nullable: false, initial: 0, min: 0, label: "SAGA.Item.Weight" }),
      // How far it reaches: one of the standard kinds, or four numbers of its own ("6/8/10/12").
      range: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Item.Range",
        choices: { "": "SAGA.Range.kind.none", ...Object.fromEntries(Object.keys(SAGA.weaponRanges).map(key => [key, `SAGA.Range.kind.${key}`])) } }),
      ranges: text("SAGA.Item.RangesOwn"),
      accuracy: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Item.Accuracy",
        choices: Object.fromEntries(SAGA.accuracies.map(key => [key, `SAGA.Range.accuracy.${key || "normal"}`])) }),
      // No range penalty at short range, whatever its accuracy (a rangefinder).
      shortNoPenalty: new f.BooleanField({ label: "SAGA.Item.ShortNoPenalty" }),
      // An arc weapon lobs its shots: it cannot fire at point-blank range.
      arc: new f.BooleanField({ label: "SAGA.Item.Arc" }),
      // How it can be fired. Single shots, autofire, or both.
      single: new f.BooleanField({ initial: true, label: "SAGA.Item.SingleShot" }),
      // A stun setting: none, one it can be switched to, or the only way it fires.
      stun: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Item.Stun",
        choices: Object.fromEntries(SAGA.stunSettings.map(key => [key, `SAGA.Stun.setting.${key || "none"}`])) }),
      stunDamage: text("SAGA.Item.StunDamage"),
      stunRange: int("SAGA.Item.StunRange", SAGA.stunRange, { min: 0 }),
      // For Block, Deflect and what asks for them, in the hands of one proficient with it.
      asLightsaber: new f.BooleanField({ label: "SAGA.Item.AsLightsaber" }),
      blockOnly: new f.BooleanField({ label: "SAGA.Item.BlockOnly" }),
      // Its shots cannot be turned aside with Deflect; and no more than one of them a round, whatever its user can do.
      noDeflect: new f.BooleanField({ label: "SAGA.Item.NoDeflect" }),
      oneShot: new f.BooleanField({ label: "SAGA.Item.OneShot" }),
      // Ion damage: half comes off hit points, with further effects on droids, vehicles and electronics.
      ion: new f.BooleanField({ label: "SAGA.Item.Ion" }),
      // An area weapon attacks everyone in its area with one roll. A burst is centred on the corner of a
      // square, with a radius in squares; a splash hits a target and those around it; a cone starts at a
      // corner of the attacker's space.
      area: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Item.Area",
        choices: Object.fromEntries(SAGA.areaKinds.map(key => [key, `SAGA.Area.kind.${key || "none"}`])) }),
      areaRadius: int("SAGA.Item.AreaRadius", 1, { min: 1 }),
      // What it leaves hanging over its area (clouds.mjs): a concealing area of a kind, for so many rounds (0: until it is cleared), and the
      // hazard that attacks whoever begins a turn in it.
      leavesCloud: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Item.LeavesCloud",
        choices: { "": "SAGA.Item.LeavesNothing", ...Object.fromEntries(Object.keys(SAGA.concealmentKinds).map(key => [key, `SAGA.Concealment.kind.${key}`])) } }),
      leavesRounds: int("SAGA.Item.LeavesRounds", 0, { min: 0 }),
      // ... or until the end of the next turn of whoever made the attack.
      leavesTurn: new f.BooleanField({ label: "SAGA.Item.LeavesTurn" }),
      leavesHazard: text("SAGA.Item.LeavesHazard"),
      // Can be set on autofire: a 2x2-square area at -5.
      autofire: new f.BooleanField({ label: "SAGA.Item.Autofire" }),
      ...automation(),
      rules: rules(), immune: immune(),
      ...super.defineSchema()
    };
  }
}

export class ArmorData extends BaseItemData {
  /** @override */
  static migrateData(source) {
    return super.migrateData(migratePhysical(source));
  }

  /** Armor counts while it is worn. */
  get equipped() {
    return this.carry === "worn";
  }

  /**
   * Cost and weight are listed for a Medium wearer. The prepared figures are those of the size the armor
   * is made for; what is stored stays the listed figures.
   * @override
   */
  prepareBaseData() {
    super.prepareBaseData?.();
    const factor = SAGA.armorFit[this.fit] ?? 1;
    // What the armor was stripped of for upgrade slots, and a size larger: a step heavier.
    Object.assign(this, strippedArmor(this, [...(this.stripped ?? [])], { enlarged: this.enlarged }));
    this.weight = Math.round(this.weight * factor * 100) / 100;
    this.cost = Math.round(this.cost * factor);
    Object.assign(this, alteredItem("armor", this, this._source, fittedAlters(this.parent)));
  }

  /** What it is as an object with other figures than its own to begin with (a weapon's, for a suit that can take a hit for its wearer): what its upgrades change of an object counts on top of those. */
  asObject(row) {
    const o = { objectDr: row.dr, objectHp: row.hp, objectThreshold: row.threshold, objectStrength: row.strength, objectBreak: row.breakDc };
    return { ...o, ...alteredHost("armor", o, o, fittedAlters(this.parent).filter(a => String(a.field ?? "").startsWith("object"))) };
  }

  static defineSchema() {
    return {
      // Whatever damage reduction its wearer has holds against lightsabers.
      firmsReduction: new f.BooleanField({ label: "SAGA.Item.FirmsReduction" }),
      armorType: new f.StringField({ required: true, initial: "light", label: "SAGA.Item.ArmorType",
        choices: Object.fromEntries(SAGA.armorTypes.map(key => [key, `SAGA.ArmorType.${key}`])) }),
      ...physical(),
      // Words of the table's own, as on a weapon: "biotech". The species it is made for: another wearing it is warned (nativeair.mjs).
      tags: new f.SetField(new f.StringField(), { label: "SAGA.Item.WeaponTags" }),
      madeFor: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Item.MadeFor" }),
      // It has a helmet: nothing else is worn on the head with it.
      helmet: new f.BooleanField({ label: "SAGA.Item.Helmet" }),
      reflex: int("SAGA.Item.ArmorReflex"),
      fortitude: int("SAGA.Item.ArmorFortitude"),
      maxDex: new f.NumberField({ required: true, nullable: true, integer: true, initial: null,
        label: "SAGA.Item.MaxDex" }),
      attuned: new f.BooleanField({ label: "SAGA.Item.Attuned" }),
      // Powered armor: it comes with two upgrade slots.
      powered: new f.BooleanField({ label: "SAGA.Item.Powered" }),
      // Upgrade slots as it comes; what it has been stripped of, each for one slot more; and whether it was made a size larger for another.
      // What its owner calls it. Shown in place of its name, which may also be built from what is fitted to it.
      nickname: text("SAGA.Item.Nickname"),
      // A stripping that went badly: it does not work until fixed, and this is what was being stripped.
      broken: new f.BooleanField({ label: "SAGA.Item.Broken" }),
      pendingStrip: new f.StringField({ required: true, blank: true, initial: "" }),
      // What has happened to it: a line for each thing, with the day and who had it.
      history: new f.ArrayField(new f.SchemaField({ on: new f.StringField({ required: true, blank: true, initial: "" }), who: new f.StringField({ required: true, blank: true, initial: "" }), text: new f.StringField({ required: true, blank: true, initial: "" }) })),
      upgradeSlots: int("SAGA.Item.UpgradeSlots", 1, { min: 0 }),
      stripped: new f.SetField(new f.StringField({ choices: Object.fromEntries(SAGA.upgrades.armorStrips.map(key => [key, `SAGA.Upgrade.strip.${key}`])) }), { label: "SAGA.Upgrade.strippedOf" }),
      enlarged: new f.BooleanField({ label: "SAGA.Upgrade.enlargedField" }),

      // Medium or heavy armor that does not slow its wearer.
      noSpeedPenalty: new f.BooleanField({ label: "SAGA.Item.NoSpeedPenalty" }),
      // A piece worn together with other armor or over clothing: it does not take the place of a suit.
      layered: new f.BooleanField({ label: "SAGA.Item.Layered" }),
      // An energy shield: its Shield Rating when switched on, and what is left of it now.
      shieldRating: int("SAGA.Item.ShieldRating", 0, { min: 0 }),
      shieldCurrent: int("SAGA.Item.ShieldCurrent", 0, { min: 0 }),
      // The damage types the shield stops. None ticked: all damage.
      shieldAgainst: new f.SetField(new f.StringField({ choices: Object.fromEntries(SAGA.damageTypes.map(key => [key, `SAGA.DamageType.${key}`])) }), { label: "SAGA.Item.ShieldAgainst" }),
      // Each time the shield is switched on uses one charge.
      charges: int("SAGA.Item.Charges", 0, { min: 0 }),
      chargesLeft: int("SAGA.Item.ChargesLeft", 0, { min: 0 }),
      // Who the armor is made for: armor for a Small wearer costs and weighs half, for a Large one double.
      fit: new f.StringField({ required: true, initial: "medium", label: "SAGA.Item.Fit",
        choices: Object.fromEntries(Object.keys(SAGA.armorFit).map(key => [key, SAGA.sizes[key].label])) }),
      weight: new f.NumberField({ required: true, nullable: false, initial: 0, min: 0, label: "SAGA.Item.Weight" }),
      cost: int("SAGA.Item.Cost", 0, { min: 0 }),
      ...automation(),
      rules: rules(), immune: immune(),
      ...super.defineSchema()
    };
  }
}

export class EquipmentData extends BaseItemData {
  /** @override */
  static migrateData(source) {
    // Old data: scrap was a number alone, and 0 meant it was not scrap.
    if ( ("scrap" in source) && !("isScrap" in source) ) { source.isScrap = source.scrap > 0; if ( !(source.scrap > 0) ) source.scrap = SAGA.build.scavenge; }
    return super.migrateData(migratePhysical(source));
  }

  /** Something for the head comes along carried where the head has something on already. */
  async _preCreate(data, options, user) {
    if ( (await super._preCreate(data, options, user)) === false ) return false;
    const taken = (this.wear === "head") && (this.carry === "worn") && (this.parent?.actor?.itemTypes?.equipment ?? []).some(i => (i.system.wear === "head") && (i.system.carry === "worn"));
    if ( taken ) this.parent.updateSource({ "system.carry": "carried" });
  }

  /** What its upgrades change. */
  prepareBaseData() {
    super.prepareBaseData?.();
    Object.assign(this, alteredItem("equipment", this, this._source, fittedAlters(this.parent)));
  }

  /** Made a size larger for an upgrade slot, a piece of equipment costs what its size now makes it cost. */
  prepareDerivedData() {
    super.prepareDerivedData?.();
    if ( this.enlarged ) this.cost = (this.cost ?? 0) * SAGA.upgrades.enlargeCost;
  }

  static defineSchema() {
    return {
      // A part installed in the body: a cybernetic, a brain implant (which counts as one), or a bio-implant.
      // The hazard this is when it is used (a dose of poison): by that hazard's name.
      hazard: text("SAGA.Item.HazardName"),
      // Whose computers cannot trace or cut off whoever slices them with it at hand (SAGA.Console.owner).
      hidesFrom: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Item.HidesFrom", choices: { "": "SAGA.Item.HidesFroms.none", alliance: "SAGA.Item.HidesFroms.alliance" } }),
      // What it sets a placed explosive off with.
      detonator: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Item.Detonator", choices: { "": "SAGA.Explosive.detonators.none", timer: "SAGA.Explosive.detonators.timer", trigger: "SAGA.Explosive.detonators.trigger" } }),
      // One of it is a new rope for what fires a tether.
      rope: new f.BooleanField({ label: "SAGA.Item.Rope" }),
      cable: new f.BooleanField({ label: "SAGA.Item.Cable" }),
      // Made to be worn, and where: it does nothing merely carried. One thing at a time is worn on the head.
      wear: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Item.Wear", choices: { "": "SAGA.Item.Wears.none", body: "SAGA.Item.Wears.body", head: "SAGA.Item.Wears.head" } }),
      implant: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Item.Implant",
        choices: { "": "SAGA.Implant.kind.none", cybernetic: "SAGA.Implant.kind.cybernetic", implant: "SAGA.Implant.kind.implant", bioImplant: "SAGA.Implant.kind.bioImplant" } }),
      // The attack bonus of its rejection when installed (0: no risk), what the surgery costs, and whether the body rejected it.
      rejection: int("SAGA.Item.Rejection", 0, { min: 0 }),
      surgeryCost: int("SAGA.Item.SurgeryCost", 0, { min: 0 }),
      // A bio-implant that grows a natural weapon: its damage (the weapon is added with it, and goes with it).
      naturalWeapon: text("SAGA.Item.NaturalWeapon"),
      rejected: new f.BooleanField({ label: "SAGA.Item.Rejected" }),
      // The body part a cybernetic part goes in (SAGA.bodyParts). Blank: chosen when it is installed.
      // (And, for a part the body has two of, which side it is on.)
      bodySide: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Item.BodySide", choices: { "": "SAGA.Implant.side.none", left: "SAGA.Implant.side.left", right: "SAGA.Implant.side.right" } }),
      bodyPart: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Item.BodyPart", choices: Object.fromEntries([["", "SAGA.Implant.part.none"], ...SAGA.bodyParts.map(part => [part, `SAGA.Implant.part.${part}`])]) }),
      // A machine that grows synthetic lightsaber crystals.
      growsCrystals: new f.BooleanField({ label: "SAGA.Item.GrowsCrystals" }),
      // A dose of medication (doses.mjs): something that holds doses takes it. And how many doses a thing holds (0: it is no injector).
      dose: new f.BooleanField({ label: "SAGA.Item.Dose" }),
      holdsDoses: int("SAGA.Item.HoldsDoses", 0, { min: 0 }),
      // A device's Intelligence score (a computer, a storage device). 0: it has none.
      intelligence: int("SAGA.Item.DeviceIntelligence", 0, { min: 0 }),
      // A holocron (holocron.mjs): whose lore it holds (blank: it is none), its Use the Force bonus, the powers it teaches and those it
      // keeps to itself for now, the days a study under it takes, whether its gatekeeper answers, and its gatekeepers (actors).
      holocron: new f.SchemaField({ kind: new f.StringField({ required: true, blank: true, initial: "", choices: ["", ...Object.keys(SAGA.holocron.kinds)] }), bonus: new f.NumberField({ required: true, nullable: false, integer: true, initial: 0 }),
        open: new f.SetField(new f.StringField()), sealed: new f.SetField(new f.StringField()), days: new f.NumberField({ required: true, nullable: false, integer: true, initial: 7, min: 1 }),
        willing: new f.BooleanField({ initial: true }), keepers: new f.ArrayField(new f.StringField()) }),
      // A credit chip (chips.mjs): what is on it, the most it holds (blank: no limit), whether only one person cashes it and who (an
      // actor's uuid, and the name, which is all there is for somebody without a sheet), and its security's Will Defense.
      holdsCredits: new f.BooleanField({ label: "SAGA.Chip.field.holds" }),
      credits: int("SAGA.Chip.field.credits", 0, { min: 0 }),
      creditsMost: new f.NumberField({ required: true, nullable: true, integer: true, min: 1, initial: null, label: "SAGA.Chip.field.most" }),
      creditsLocked: new f.BooleanField({ label: "SAGA.Chip.field.locked" }),
      creditsFor: new f.StringField({ required: true, blank: true, initial: "" }),
      creditsForName: text("SAGA.Chip.field.forName"),
      creditsWill: int("SAGA.Chip.field.will", 15, { min: 1 }),
      // What kind of gear it is: communications, tools, medical and so on. Shown when browsing.
      category: text("SAGA.Item.Category"),
      // How big it is, which is what it is as an object: its hit points, how hard it is to break.
      size: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Item.ObjectSize", choices: Object.fromEntries(Object.keys(SAGA.sizes).map(key => [key, SAGA.sizes[key].label])) }),
      // How far the consoles of a station trust whoever carries it (a code cylinder, a key card): 0 not at all, 5 everywhere.
      clearance: int("SAGA.Item.Clearance", 0, { min: 0, max: 5 }),
      quantity: int("SAGA.Item.Quantity", 1, { min: 0 }),
      // Charges it holds when full, and those left (a jet pack's): spent by what uses them, filled again by hand.
      charges: int("SAGA.Item.Charges", 0, { min: 0 }),
      chargesLeft: int("SAGA.Item.ChargesLeft", 0, { min: 0 }),
      // What fills it again when it is empty, carried by the handful ("Power Pack"): one is used up for a full load.
      refillWith: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Item.RefillWith" }),
      weight: new f.NumberField({ required: true, nullable: false, initial: 0, min: 0, label: "SAGA.Item.Weight" }),
      cost: int("SAGA.Item.Cost", 0, { min: 0 }),
      // Scrap: the credits of salvage each point of the salvager's Perception check gets out of it (0: it is not scrap).
      isScrap: new f.BooleanField({ label: "SAGA.Item.IsScrap" }),
      scrap: int("SAGA.Item.Scrap", SAGA.build.scavenge, { min: 0 }),
      ...physical(),
      // Words of the table's own, as on a weapon: "biotech". The species it is made for: another wearing it is warned (nativeair.mjs).
      tags: new f.SetField(new f.StringField(), { label: "SAGA.Item.WeaponTags" }),
      madeFor: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Item.MadeFor" }),
      // Upgrade slots as it comes, and whether it was made a size larger for another.
      // What its owner calls it. Shown in place of its name, which may also be built from what is fitted to it.
      nickname: text("SAGA.Item.Nickname"),
      // A stripping that went badly: it does not work until fixed, and this is what was being stripped.
      broken: new f.BooleanField({ label: "SAGA.Item.Broken" }),
      pendingStrip: new f.StringField({ required: true, blank: true, initial: "" }),
      // What has happened to it: a line for each thing, with the day and who had it.
      history: new f.ArrayField(new f.SchemaField({ on: new f.StringField({ required: true, blank: true, initial: "" }), who: new f.StringField({ required: true, blank: true, initial: "" }), text: new f.StringField({ required: true, blank: true, initial: "" }) })),
      upgradeSlots: int("SAGA.Item.UpgradeSlots", 1, { min: 0 }),
      enlarged: new f.BooleanField({ label: "SAGA.Upgrade.enlargedField" }),
      // A container holds other gear: a backpack, a utility belt, a crate.
      // Carried by the handful: one line in the gear with a count, and one more of it adds to that line.
      stackable: new f.BooleanField({ label: "SAGA.Item.Stackable" }),
      // Something to be used and nothing else (an artillery strike): once somebody has it, only the GM changes it, and it is neither modified nor sold.
      useOnly: new f.BooleanField({ label: "SAGA.Item.UseOnly" }),
      // What several are called ("Medpacs", "Doses of Sith Poison"): empty, the name is used with a count.
      plural: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.Item.Plural" }),
      isContainer: new f.BooleanField({ label: "SAGA.Item.IsContainer" }),
      capacity: new f.NumberField({ required: true, nullable: false, initial: 0, min: 0, label: "SAGA.Item.Capacity" }),
      // One of slots or pouches: how many there are, one thing to each (0: it has none); the most a thing in one may weigh (0: anything);
      // and whether a weapon goes in one by its size, Tiny or smaller, whatever it weighs (carry.mjs).
      slots: int("SAGA.Item.PocketCount", 0, { min: 0 }),
      slotWeight: new f.NumberField({ required: true, nullable: false, initial: 0, min: 0, label: "SAGA.Item.PocketWeight" }),
      slotTiny: new f.BooleanField({ label: "SAGA.Item.PocketTiny" }),
      // What it is sold with, by name: put in it as somebody gets it, its weight and price then its own alone (stacks.mjs). These always fit its slots.
      comesWith: new f.ArrayField(new f.SchemaField({ name: new f.StringField({ required: true, blank: true, initial: "" }), count: new f.NumberField({ required: true, nullable: false, integer: true, initial: 1, min: 1 }) }), { label: "SAGA.Item.ComesWith" }),
      ...automation(),
      rules: rules(), immune: immune(),
      ...super.defineSchema()
    };
  }
}
