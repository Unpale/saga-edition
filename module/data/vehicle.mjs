import { SAGA } from "../config.mjs";
import { BaseItemData, automation } from "./item.mjs";
import { vehicleView, occupantOf, crewNumbers, bestPercent, withPercent } from "../vehicle.mjs";
import { immunitiesOf } from "../immunity.mjs";
import { craftModifiers } from "../fleet.mjs";

const f = foundry.data.fields;
const int = (label, initial = 0, options = {}) => new f.NumberField({ required: true, nullable: false, integer: true, initial, label, ...options });
const text = label => new f.StringField({ required: true, blank: true, initial: "", label });
const choice = (label, keys, prefix, initial = "") => new f.StringField({ required: true, blank: true, initial, label,
  choices: Object.fromEntries(keys.map(key => [key, `${prefix}.${key || "none"}`])) });

/**
 * A vehicle: a planetary vehicle or a starship. It stores only what is the vehicle's own. Everything a crew
 * member changes (Reflex Defense with the pilot's level, attacks with the gunner's base attack bonus ...) is
 * worked out when it is asked for, from whoever sits in each station at that moment. See module/vehicle.mjs.
 */
export class VehicleData extends foundry.abstract.TypeDataModel {
  /** The starship fighting space was once kept in words ("1 square", "2x2 squares"): read once, as squares along a side. */
  static migrateData(source) {
    if ( typeof source?.space?.starship === "string" ) source.space.starship = parseInt(source.space.starship, 10) || 0;
    return super.migrateData(source);
  }

  static defineSchema() {
    return {
      kind: choice("SAGA.Vehicle.kind", Object.keys(SAGA.vehicleKinds), "SAGA.Vehicle.kinds", "speeder"),
      // Kinds it counts as besides its main one: everything asked of a kind accepts these too.
      kinds: new f.SetField(new f.StringField({ choices: Object.fromEntries(Object.keys(SAGA.vehicleKinds).map(k => [k, `SAGA.Vehicle.kinds.${k}`])) }), { label: "SAGA.Vehicle.alsoKinds" }),
      // Other ways of moving, at character scale: walking legs on a wheel bike, a walker that climbs.
      speeds: new f.ArrayField(new f.SchemaField({ mode: new f.StringField({ required: true, initial: "walk", choices: SAGA.vehicleSpeedModes }), squares: int("", 0, { min: 0 }) }), { label: "SAGA.Vehicle.otherSpeeds" }),
      size: choice("SAGA.Size.label", Object.keys(SAGA.vehicleSizes), "SAGA.Vehicle.sizes", "large"),
      // The map the fight is on: character scale or starship scale. It picks the speed and the weapon ranges used.
      scale: choice("SAGA.Vehicle.scale", ["character", "starship"], "SAGA.Vehicle.scales", "character"),
      cl: int("SAGA.Vehicle.cl", 0, { min: 0 }),
      abilities: new f.SchemaField(Object.fromEntries(["str", "dex", "int"].map(key => [key, new f.SchemaField({ value: int(`SAGA.Ability.${key}`, 10, { min: 0 }) })]))),
      hp: new f.SchemaField({ value: int("SAGA.HPCurrent", 1), max: int("SAGA.HPMax", 1, { min: 0 }), temp: int("SAGA.TempHP.label", 0, { min: 0 }) }),
      damageReduction: int("SAGA.DR", 0, { min: 0 }),
      armor: int("SAGA.Vehicle.armor", 0, { min: 0 }),
      condition: int("SAGA.Condition.label", 0, { min: 0, max: SAGA.conditionTrack.length - 1 }),
      speed: new f.SchemaField({ character: int("SAGA.Vehicle.speedCharacter", 0, { min: 0 }), starship: int("SAGA.Vehicle.speedStarship", 0, { min: 0 }) }),
      maxVelocity: text("SAGA.Vehicle.maxVelocity"),
      // Fighting space: squares along a side at character scale and at starship scale (0: it has none there, and keeps the other).
      space: new f.SchemaField({ character: int("SAGA.Vehicle.spaceCharacter", 2, { min: 1 }), starship: int("SAGA.Vehicle.spaceStarship", 0, { min: 0 }) }),
      cover: choice("SAGA.Vehicle.cover", Object.keys(SAGA.crewCover), "SAGA.Vehicle.covers", "total"),
      // The crew it is listed with. Their quality stands in for any station nobody sits in.
      crew: int("SAGA.Vehicle.crew", 1, { min: 0 }),
      quality: choice("SAGA.Vehicle.quality", Object.keys(SAGA.crewQuality), "SAGA.Vehicle.qualities", "normal"),
      passengers: int("SAGA.Vehicle.passengers", 0, { min: 0 }),
      // Escape pods aboard. A space transport or a capital ship comes with enough for everyone it carries.
      escapePods: int("SAGA.Vehicle.escapePods", 0, { min: 0 }),
      cargo: text("SAGA.Vehicle.cargo"),
      // The party may move its cargo; the containers put aboard (their capacity in kilograms). See cargo.mjs.
      cargoOpen: new f.BooleanField({ label: "SAGA.Cargo.open" }),
      containers: new f.ArrayField(new f.SchemaField({
        id: new f.StringField({ required: true, blank: false }), name: new f.StringField({ required: true, blank: true, initial: "" }),
        capacity: new f.NumberField({ required: true, nullable: false, initial: 0, min: 0 }), hidden: new f.BooleanField()
      })),
      consumables: text("SAGA.Vehicle.consumables"),
      carriedCraft: text("SAGA.Vehicle.carriedCraft"),
      // Who makes it: a company's name. (One maker's stock starships leave more emplacement points unused: SAGA.yard.makerSpare.)
      maker: text("SAGA.Vehicle.maker"),
      // Who built this one craft (not the company that designed it): the builder's uuid, and their name as it was.
      builtBy: new f.StringField({ required: true, blank: true, initial: "" }), builtByName: new f.StringField({ required: true, blank: true, initial: "" }),
      hyperdrive: text("SAGA.Vehicle.hyperdrive"),
      availability: text("SAGA.Item.Availability"),
      cost: text("SAGA.Item.Cost"),
      // Places aboard. Each has a role, a name of its own ("Dorsal turret"), whoever sits there, and the cover
      // it gives when that differs from the rest of the vehicle.
      stations: new f.ArrayField(new f.SchemaField({
        id: new f.StringField({ required: true, blank: false }),
        role: choice("SAGA.Vehicle.role", [...new Set([...SAGA.crewRoles, ...SAGA.unitRoles])], "SAGA.Vehicle.roles", "pilot"),
        label: text("SAGA.Vehicle.stationName"),
        actor: new f.StringField({ required: true, blank: true, initial: "" }),
        // A droid's socket: the droid seated there works the craft by the pilot's leave (craftrules.mjs).
        socket: new f.BooleanField({ label: "SAGA.Vehicle.socket" }),
        cover: choice("SAGA.Vehicle.cover", ["", ...Object.keys(SAGA.crewCover)], "SAGA.Vehicle.covers")
      })),
      // How it is being flown right now. The pilot sets these; those marked "turn" end when the pilot's next turn starts.
      state: new f.SchemaField({
        powered: new f.BooleanField({ initial: true }),
        fullStop: new f.BooleanField(),
        moved: new f.BooleanField(), movedLast: new f.BooleanField(),
        allOut: new f.BooleanField(), allOutLast: new f.BooleanField(),
        attackRun: new f.BooleanField(),
        defensive: new f.StringField({ required: true, blank: true, initial: "", choices: ["", "attacks", "noAttacks"] }),
        dogfight: new f.BooleanField(),
        // Whom the dogfight is with, and a shot the pilot has coming: "free" after an attack run's approach, "swift" after winning an exchange.
        dogfightWith: new f.StringField({ required: true, blank: true, initial: "" }),
        shotDue: new f.StringField({ required: true, blank: true, initial: "", choices: ["", "free", "swift"] }),
        gunnersHindered: new f.BooleanField(),
        speedBoost: int("", 0, { min: 0 }), firing: new f.BooleanField(),
        // Which of its pilot's swift choices it has now (boostSpeed, boostShield, boostDice below).
        boost: new f.StringField({ required: true, blank: true, initial: "", choices: ["", "speed", "shield", "dice"] }),
        // The vehicle whose tractor beam holds this one.
        heldBy: new f.StringField({ required: true, blank: true, initial: "" })
      }),
      // What its statistics name beyond its numbers. It may have a Battlefield Effect (one, chosen before the fight from the compendium's).
      battlefield: new f.BooleanField({ label: "SAGA.Vehicle.battlefield" }),
      // A weapon platform with a firing mode: set up to fire it cannot move, and under way its weapons cannot fire (state.firing).
      firingMode: new f.BooleanField({ label: "SAGA.Vehicle.firingMode" }),
      // What changing between the two costs: so many of an action (none: its statistics give no action, and the key costs nothing). Those that do not
      // fit in one turn are paid a turn at a time; until the last is paid the craft is in neither mode (the flag `modeWork`).
      firingAction: choice("SAGA.Vehicle.firingAction", ["", "swift", "move", "standard", "fullRound"], "SAGA.Action"),
      firingTimes: int("SAGA.Vehicle.firingTimes", 1, { min: 1 }),
      // Damage of these kinds is doubled against it (ion vulnerability). What it is immune to; flown by a droid brain, it is immune as a droid is.
      weakTo: new f.SetField(new f.StringField({ choices: Object.fromEntries(SAGA.damageTypes.map(key => [key, `SAGA.DamageType.${key}`])) }), { label: "SAGA.Vehicle.weakTo" }),
      immunities: new f.SetField(new f.StringField({ choices: Object.fromEntries(Object.keys(SAGA.immunities).map(key => [key, `SAGA.Immune.name.${key}`])) }), { label: "SAGA.Vehicle.immunities" }),
      droidBrain: new f.BooleanField({ label: "SAGA.Vehicle.droidBrain" }),
      // What the crew its statistics give it knows: feats and talents (uuids), each with the weapon group or kind of craft chosen for it. They count at a seat nobody sits in.
      crewFeats: new f.ArrayField(new f.SchemaField({ uuid: new f.StringField({ required: true, blank: true, initial: "" }), name: new f.StringField({ required: true, blank: true, initial: "" }), chosen: new f.StringField({ required: true, blank: true, initial: "" }) })),
      // Ramming, it deals this in place of the collision damage of its size (blank: by size), and so many dice more when another craft with such a figure has rammed the same target this round.
      ramDamage: text("SAGA.Vehicle.ramDamage"), ramTogether: int("SAGA.Vehicle.ramTogether", 0, { min: 0 }),
      // A zone its commander sets as a standard action: one square within so many squares (0: it has none). A shot at a single target there has this on the attack and so many dice more.
      zoneReach: int("SAGA.Vehicle.zoneReach", 0, { min: 0 }), zoneAttack: int("SAGA.Vehicle.zoneAttack"), zoneDice: int("SAGA.Vehicle.zoneDice", 0, { min: 0 }),
      // What its pilot gives it as a swift action, one at a time (state.boost): squares of speed at starship scale, Shield Rating, dice with its weapon that only wears shields.
      boostSpeed: int("SAGA.Vehicle.boostSpeed", 0, { min: 0 }), boostShield: int("SAGA.Vehicle.boostShield", 0, { min: 0 }), boostDice: int("SAGA.Vehicle.boostDice", 0, { min: 0 }),
      // Emplacement points the stock design leaves unused, for what is added to it.
      emplacement: int("SAGA.Vehicle.emplacement", 1, { min: 0 }),
      // A persistent condition: regulating power does not shift it. It lasts until the vehicle is repaired.
      conditionPersistent: new f.BooleanField({ label: "SAGA.Vehicle.persistent" }),
      // A used ship: three steps down the condition track, it stays down until it is repaired.
      used: new f.BooleanField({ label: "SAGA.Upkeep.used" }),
      // What a ship has run up since it was last in port, and the loan it was bought on (upkeep.mjs). due: when the next payment falls due, in world time.
      upkeep: new f.SchemaField({ jumps: int("SAGA.Upkeep.jumps", 0, { min: 0 }), fuel: int("SAGA.Upkeep.fuel", 0, { min: 0 }), days: int("SAGA.Upkeep.days", 0, { min: 0 }),
        loan: new f.SchemaField({ kind: new f.StringField({ required: true, blank: true, initial: "", choices: ["", ...Object.keys(SAGA.upkeep.loans)] }), lender: new f.StringField({ required: true, blank: true, initial: "" }),
          monthly: int("", 0, { min: 0 }), left: int("", 0, { min: 0 }), due: int("", 0) }) }),
      // The ship's computer is friendly to its crew: its Intelligence is an equipment bonus to their Use Computer checks.
      computerFriendly: new f.BooleanField({ initial: true, label: "SAGA.Vehicle.computerFriendly" }),
      // A fighter group: the other craft this one leads, what the group does together, and the leader of the group it is in.
      group: new f.SchemaField({
        members: new f.ArrayField(new f.StringField({ required: true, blank: false })),
        benefit: choice("SAGA.Vehicle.group.benefit", ["battery", "checks"], "SAGA.Vehicle.group.benefits", "battery"),
        leader: new f.StringField({ required: true, blank: true, initial: "" })
      }),
      // A battalion: many of one creature ("troops") or four of one vehicle ("vehicles"). Troops keep the numbers of the creature here;
      // a vehicle unit's are the vehicle's. See module/battalion.mjs.
      unit: new f.SchemaField({
        kind: choice("SAGA.Unit.kind", ["", "troops", "vehicles"], "SAGA.Unit.kinds"),
        base: text("SAGA.Unit.base"),
        strength: choice("SAGA.Unit.strength", Object.keys(SAGA.unit.hpTimes), "SAGA.Unit.strengths", "standard"),
        qualities: new f.SetField(new f.StringField({ choices: Object.fromEntries(SAGA.unitQualities.map(k => [k, `SAGA.Unit.quality.${k}`])) }), { label: "SAGA.Unit.qualities" }),
        officer: choice("SAGA.Unit.officer", SAGA.unitRoles, "SAGA.Vehicle.roles", "firstOfficer"),
        flies: new f.BooleanField({ label: "SAGA.Unit.flies" }), droid: new f.BooleanField({ label: "SAGA.Unit.droid" }),
        ...Object.fromEntries(["reflex", "flatFooted", "fortitude", "will"].map(k => [k, int(`SAGA.Unit.${k}`, 10)])),
        ...Object.fromEntries(["initiative", "perception", "knowledgeTactics", "treatInjury", "ride", "bab", "grapple"].map(k => [k, int(`SAGA.Unit.${k}`)])),
        tacticsTrained: new f.BooleanField({ label: "SAGA.Unit.tacticsTrained" }),
        // Riding beasts never trained for war: the Ride check their riders make each turn (0: none).
        mountDc: int("SAGA.Unit.mountDc", 0, { min: 0 }),
        // How many of its attrition numbers it has already fallen below, and whether it has broken up.
        lost: int("SAGA.Unit.lost", 0, { min: 0, max: 3 }), disbanded: new f.BooleanField()
      }),
      notes: new f.HTMLField()
    };
  }

  /** Vehicles are affected by ion damage as droids are. */
  get noConstitution() { return (this.unit?.kind !== "troops") || this.unit.droid; }
  get hasDroidSystems() { return false; }
  /** Its pilot has a swift choice of what the craft does best. */
  get boosts() { return (this.boostSpeed > 0) || (this.boostShield > 0) || (this.boostDice > 0); }

  /** @override */
  prepareDerivedData() {
    const view = () => vehicleView(this.parent);
    // Bulkheads made stronger add a share of the hit points it was built with: the best of those fitted since (they do not stack).
    const systems = this.parent?.itemTypes?.vehicleSystem ?? [];
    this.hp.own = this.hp.max;
    this.hp.max = withPercent(this.hp.max, bestPercent(systems, "hpPercent"));
    // What a token on the map moves by: its speed at the scale in use, and its other ways of moving (character scale).
    const main = (this.scale === "starship") ? (this.speed?.starship ?? 0) : (this.speed?.character ?? 0);
    // (Four steps down the condition track anything moves at half speed, a craft too: never under 1 where it moves at all.)
    const slowed = !!SAGA.conditionTrack[this.condition]?.halfSpeed, pace = n => (slowed && (n > 0)) ? Math.max(1, Math.floor(n / 2)) : n;
    this.movement = { total: pace(main), halved: slowed, modes: (this.scale === "starship") ? {} : Object.fromEntries((this.speeds ?? []).filter(s => (s.squares > 0) && (s.mode !== "walk")).map(s => [s.mode, pace(s.squares)])) };
    // What the rest of the system reads from an actor. Each is worked out when read, since it depends on the
    // crew, who are other actors and may not be ready when this one is prepared.
    const lazy = (name, get) => Object.defineProperty(this, name, { get, configurable: true, enumerable: false });
    lazy("defenses", () => { const v = view(); return { reflex: { total: v.reflex, dexBonus: v.dexBonus }, fortitude: { total: v.fortitude }, will: { total: v.will ?? v.fortitude } }; });
    lazy("threshold", () => ({ total: view().threshold }));
    lazy("dr", () => view().dr);
    lazy("reductions", () => { const v = view(); return v.dr ? [{ value: v.dr, bypass: [], source: "" }] : []; });
    lazy("shield", () => view().shield);
    lazy("skills", () => { const n = crewNumbers(this.parent, occupantOf(this.parent, "pilot")); return { initiative: { total: n.initiative }, pilot: { total: n.pilot } }; });
    // What of the pilot's holds for the craft: evading an area attack.
    lazy("rules", () => { const n = crewNumbers(this.parent, occupantOf(this.parent, "pilot")); if ( this.unit.kind === "troops" ) return new Set(((this.unit.strength === "advantaged") && this.unit.qualities.has("allTerrain")) ? ["surefooted"] : []); return new Set((n.has("evasion") || (n.has("vehicularEvasion") && (this.state.moved || this.state.movedLast))) ? ["evasion"] : []); });
    lazy("craftModifiers", () => craftModifiers(this.parent));
    lazy("immune", () => immunitiesOf({ droid: !!this.droidBrain, own: [...(this.immunities ?? [])].map(kind => ({ kind })), sources: (this.parent?.itemTypes?.trait ?? []).map(i => ({ name: i.name, keys: i.system.immune ?? [] })) }));
    lazy("conditionPenalty", () => SAGA.conditionTrack[this.condition]?.penalty ?? 0);
  }
}

/**
 * Something fitted to a vehicle: a weapon system, a shield generator, armor, an engine, a hyperdrive, sensors,
 * anything else. Like a character's gear it can be swapped, and what it does is in its own fields and modifiers.
 */
export class VehicleSystemData extends BaseItemData {
  static defineSchema() {
    return {
      category: choice("SAGA.VehicleSystem.category", SAGA.vehicleSystemCategories, "SAGA.VehicleSystem.categories", "other"),
      // Fitted and working, it makes the craft count as this kind as well for what a kind can do (Combat Thrusters: a starfighter's dogfights and maneuvers).
      countsAs: choice("SAGA.VehicleSystem.countsAs", ["", ...Object.keys(SAGA.vehicleKinds)], "SAGA.Vehicle.kinds"),
      quantity: int("SAGA.Item.Quantity", 1, { min: 0 }),
      cost: text("SAGA.Item.Cost"),
      emplacementPoints: int("SAGA.VehicleSystem.emplacementPoints", 0, { min: 0 }),
      // Its cost as a number, and whether that is a base cost multiplied for the size of the vehicle.
      costBase: int("SAGA.VehicleSystem.costBase", 0, { min: 0 }),
      costBySize: new f.BooleanField({ label: "SAGA.VehicleSystem.costBySize" }),
      // Part of the vehicle as it was built: it uses none of the spare emplacement points.
      stock: new f.BooleanField({ label: "SAGA.VehicleSystem.stock" }),
      availability: text("SAGA.Item.Availability"),
      // A weapon system.
      station: text("SAGA.VehicleSystem.station"),
      // Controls made to one person's measure, at the station above: whose (an actor's uuid).
      fittedFor: text("SAGA.VehicleSystem.fittedFor"),
      // An array of hardpoints: its mounts (0: none). What they carry is its ammunition.
      mounts: int("SAGA.VehicleSystem.mounts", 0, { min: 0 }),
      // A transponder of its own: one that passes for another craft's, once a code is forged for it, or one that sends friend codes. (craftrules.mjs)
      transponder: choice("SAGA.VehicleSystem.transponder", ["", "disguised", "iff"], "SAGA.VehicleSystem.transponders"),
      forgedAs: text("SAGA.VehicleSystem.forgedAs"),
      forgedTotal: int("SAGA.VehicleSystem.forgedTotal", 0, { min: 0 }),
      // It guards the decks with checkpoints, which the GM puts on the map.
      checkpoints: new f.BooleanField({ label: "SAGA.VehicleSystem.checkpoints" }),
      damage: text("SAGA.Item.Damage"),
      multiplier: int("SAGA.VehicleSystem.multiplier", 1, { min: 1 }),
      damageType: new f.StringField({ required: true, blank: true, initial: "energy", label: "SAGA.Item.DamageType",
        choices: { "": "SAGA.DamageType.none", ...Object.fromEntries(SAGA.damageTypes.map(key => [key, `SAGA.DamageType.${key}`])) } }),
      ion: new f.BooleanField({ label: "SAGA.Item.Ion" }),
      attackBonus: int("SAGA.VehicleSystem.attackBonus"),
      damageBonus: int("SAGA.VehicleSystem.damageBonus"),
      range: choice("SAGA.Item.Range", ["", ...Object.keys(SAGA.vehicleRanges)], "SAGA.VehicleSystem.ranges", "laserCannon"),
      // Four numbers of its own for each scale ("150/300/750/1500"), in place of the standard ones.
      rangesCharacter: text("SAGA.VehicleSystem.rangesCharacter"),
      rangesStarship: text("SAGA.VehicleSystem.rangesStarship"),
      autofire: new f.BooleanField({ label: "SAGA.Item.Autofire" }),
      autofireOnly: new f.BooleanField({ label: "SAGA.VehicleSystem.autofireOnly" }),
      area: choice("SAGA.Item.Area", ["", "burst", "splash", "cone"], "SAGA.VehicleSystem.areas"),
      areaRadius: int("SAGA.Item.AreaRadius", 1, { min: 1 }),
      // How many identical weapons fire together as a battery (1: a single weapon).
      battery: int("SAGA.VehicleSystem.battery", 1, { min: 1 }),
      // Made to hit small targets: a capital ship fires it at them without the usual penalty.
      pointDefense: new f.BooleanField({ label: "SAGA.VehicleSystem.pointDefense" }),
      // A missile or torpedo: aimed first, it locks on and attacks again next turn if it misses.
      guided: new f.BooleanField({ label: "SAGA.VehicleSystem.guided" }),
      // The weapon group it belongs to: proficiency, and feats tied to a group, go by it.
      group: new f.StringField({ required: true, blank: true, initial: "Heavy Weapons", label: "SAGA.Item.WeaponGroup" }),
      // A tractor beam: a hit deals no damage, and is followed by an opposed grapple check to hold the target.
      tractor: new f.BooleanField({ label: "SAGA.VehicleSystem.tractor" }),
      // A weapon that wears shields down and does nothing else: damage past the Shield Rating lowers it by this much (0: an ordinary weapon).
      wearsShield: int("SAGA.VehicleSystem.wearsShield", 0, { min: 0 }),
      // What its damage ignores of damage reduction and of a Shield Rating (0: none); a second load it may fire instead, worse aimed and
      // ignoring more (armor-piercing missiles); a shot that ignores the Shield Rating altogether; the one scale it can be fired at.
      penetration: int("SAGA.VehicleSystem.penetration", 0, { min: 0 }),
      pierce: new f.SchemaField({ attack: int("SAGA.VehicleSystem.pierceAttack"), penetration: int("SAGA.VehicleSystem.piercePenetration", 0, { min: 0 }) }),
      ignoresShield: new f.BooleanField({ label: "SAGA.VehicleSystem.ignoresShield" }),
      // So much of a Shield Rating it goes through; a hit that gets past one wears it down by this much (0: as any hit), and what gets past does half.
      shieldPierce: int("SAGA.VehicleSystem.shieldPierce", 0, { min: 0 }),
      shieldWear: int("SAGA.VehicleSystem.shieldWear", 0, { min: 0 }),
      halfPastShield: new f.BooleanField({ label: "SAGA.VehicleSystem.halfPastShield" }),
      // A tractor beam: its craft's grapple bonus halved with it; so much more to keep hold of what it has.
      grappleHalf: new f.BooleanField({ label: "SAGA.VehicleSystem.grappleHalf" }),
      grappleHold: int("SAGA.VehicleSystem.grappleHold", 0, { min: 0 }),
      // No mount gives it an autofire setting.
      neverAutofire: new f.BooleanField({ label: "SAGA.VehicleSystem.neverAutofire" }),
      // The craft counts as smaller than Colossal to a capital ship's guns; and a system lost to one hit over the damage threshold.
      slightTarget: new f.BooleanField({ label: "SAGA.VehicleSystem.slightTarget" }),
      lostOverThreshold: new f.BooleanField({ label: "SAGA.VehicleSystem.lostOverThreshold" }),
      // Recharge Shields gives back so much more.
      rechargeMore: int("SAGA.VehicleSystem.rechargeMore", 0, { min: 0 }),
      // While it is on, the craft goes no faster than this among the stars.
      speedMost: int("SAGA.VehicleSystem.speedMost", 0, { min: 0 }),
      scaleOnly: choice("SAGA.VehicleSystem.scaleOnly", ["", "character", "starship"], "SAGA.VehicleSystem.scales"),
      // A burst of its own, for whoever fires it: out to so many range bands (0: none; 2: point-blank and short), this on the attack, so many dice more;
      // and what the attack takes instead for one who has a burst of their own.
      burstOwn: new f.SchemaField({ bands: int("SAGA.VehicleSystem.burstBands", 0, { min: 0, max: 4 }), attack: int("SAGA.VehicleSystem.burstAttack"), dice: int("SAGA.VehicleSystem.burstDice", 0, { min: 0 }), trained: int("SAGA.VehicleSystem.burstTrained"),
        // Beyond that range a burst the one firing has of their own (the feat) adds no dice with this weapon.
        farPlain: new f.BooleanField({ label: "SAGA.VehicleSystem.burstFarPlain" }) }),
      // It bores into a ship: a hit on one alongside fastens the craft to it; after that it is a grapple check, dealt as damage past the shields, until the hull gives.
      bores: new f.BooleanField({ label: "SAGA.VehicleSystem.bores" }),
      // Using it takes the craft's shields and its other weapons until its pilot's next turn.
      drainsPower: new f.BooleanField({ label: "SAGA.VehicleSystem.drainsPower" }),
      // It snares what it hits: an opposed grapple check, and the one snared needs a Pilot check against it to move. The kinds of craft it can be used on (none: any).
      snares: new f.BooleanField({ label: "SAGA.VehicleSystem.snares" }),
      onlyAgainst: new f.SetField(new f.StringField({ choices: Object.fromEntries(Object.keys(SAGA.vehicleKinds).map(key => [key, `SAGA.Vehicle.kinds.${key}`])) }), { label: "SAGA.VehicleSystem.onlyAgainst" }),
      // A launcher that lays mines: the hazard a mine is (its uuid), put down on the map as it is fired; the action that takes.
      lays: new f.StringField({ required: true, blank: true, initial: "", label: "SAGA.VehicleSystem.lays" }),
      laysAction: choice("SAGA.VehicleSystem.laysAction", ["swift", "standard"], "SAGA.Action", "swift"),
      // Its mines are made to pass over ships of its own side (their IFF codes): the mine's own `sparesSetter`, for every mine it lays.
      laysSparing: new f.BooleanField({ label: "SAGA.VehicleSystem.laysSparing" }),
      // Fitted after the craft was built, it adds this share (per cent) to its hit points, or to its speed at character scale (in atmosphere).
      // Of several, the best counts.
      hpPercent: int("SAGA.VehicleSystem.hpPercent", 0, { min: 0 }),
      speedPercent: int("SAGA.VehicleSystem.speedPercent", 0, { min: 0 }),
      // A com jammer: while it works (switched on, where it can be switched), sending or receiving a message within so many squares takes a harder check, aboard it too.
      comJam: int("SAGA.VehicleSystem.comJam", 0, { min: 0 }),
      // What a fitted thing does by itself (module/fitted.mjs). A hangar bay: the action a craft enters or leaves it with, and how many of them.
      bayAction: choice("SAGA.Fitted.field.bayAction", ["", "move", "fullRound"], "SAGA.Fitted.bay"),
      bayTimes: int("SAGA.Fitted.field.bayTimes", 2, { min: 1 }),
      // Switched on, the craft flies itself with a crew of this quality and does nothing but move.
      selfFlies: choice("SAGA.Fitted.field.selfFlies", ["", ...Object.keys(SAGA.crewQuality)], "SAGA.Vehicle.qualities"),
      // A repair team that goes to work by itself as the craft moves down the condition track: its Mechanics modifier, the DC, the steps a
      // success gives back, and its chance in a hundred of being lost when damage did it (dc 0: no team).
      repairTeam: new f.SchemaField({ bonus: int("SAGA.Fitted.field.teamBonus"), dc: int("SAGA.Fitted.field.teamDc", 0, { min: 0 }), steps: int("SAGA.Fitted.field.teamSteps", 1, { min: 0 }), lost: int("SAGA.Fitted.field.teamLost", 0, { min: 0, max: 100 }) }),
      // Units of fuel an hour of gathering gives back (ship upkeep).
      gathersFuel: int("SAGA.Fitted.field.gathersFuel", 0, { min: 0 }),
      // A keel made for ramming: more damage for each die of a ram, half of what a collision deals to the craft itself, and a ram that moves
      // its target down the condition track locks the two together.
      ramPerDie: int("SAGA.Fitted.field.ramPerDie", 0, { min: 0 }),
      collisionHalf: new f.BooleanField({ label: "SAGA.Fitted.field.collisionHalf" }),
      ramLocks: new f.BooleanField({ label: "SAGA.Fitted.field.ramLocks" }),
      // Fitting it: a check failed by 10 or more wrecks this of the craft (its speed: the sublight drive).
      fitWrecks: choice("SAGA.Fitted.field.fitWrecks", ["", "shields", "hyperdrive", "speed"], "SAGA.Fitted.wrecks"),
      // A drive that sets how fast the vehicle is at starship scale (0: it does not). The best of the vehicle's own speed and its drives' counts.
      driveSpeed: int("SAGA.VehicleSystem.driveSpeed", 0, { min: 0 }),
      // A hyperdrive: its class, the multiplier of travel time (0: not a hyperdrive).
      hyperdriveClass: new f.NumberField({ required: true, nullable: false, initial: 0, min: 0, label: "SAGA.VehicleSystem.hyperdriveClass" }),
      // The sizes of craft it can be fitted to (none: any).
      smallest: choice("SAGA.VehicleSystem.smallest", ["", ...Object.keys(SAGA.vehicleSizes)], "SAGA.Vehicle.sizes"),
      largest: choice("SAGA.VehicleSystem.largest", ["", ...Object.keys(SAGA.vehicleSizes)], "SAGA.Vehicle.sizes"),
      // Cargo: tons it adds; a hidden hold, as a share of the ship's cargo (per cent) or in kilograms; these for each point of the ship's cost modifier
      // except the share. It dumps cargo.
      cargoAdds: new f.NumberField({ required: true, nullable: false, initial: 0, min: 0, label: "SAGA.Cargo.field.adds" }),
      hidesShare: int("SAGA.Cargo.field.share", 0, { min: 0, max: 100 }),
      hidesKg: int("SAGA.Cargo.field.kg", 0, { min: 0 }),
      jettison: new f.BooleanField({ label: "SAGA.Cargo.field.jettison" }),
      // Its payload: what it fires, how many it carries and how many are left. A capacity of 0: not counted.
      ammoType: text("SAGA.Item.AmmoType"),
      ammoCapacity: int("SAGA.Item.AmmoCapacity", 0, { min: 0 }),
      ammoLeft: int("SAGA.Item.AmmoLeft", 0, { min: 0 }),
      // How many of them an attack uses.
      shotsEach: int("SAGA.Refit.field.shotsEach", 1, { min: 1 }),
      // What kind of weapon it is, and which upgrades its numbers count already (module/refit.mjs).
      weaponKind: choice("SAGA.Refit.field.weaponKind", ["", ...SAGA.vehicleWeaponKinds], "SAGA.Refit.kinds"),
      builtIn: new f.SetField(new f.StringField({ choices: Object.fromEntries(SAGA.refits.map(key => [key, `SAGA.Refit.refits.${key}`])) }), { label: "SAGA.Refit.field.builtIn" }),
      // A link of its own that can be switched off: the dice it is worth (0: none), and whether the damage above counts them already.
      linkAdds: int("SAGA.Refit.field.linkAdds", 0, { min: 0 }),
      linkCounted: new f.BooleanField({ label: "SAGA.Refit.field.linkCounted" }),
      // The settings it is on: autofire, and a link that can be switched off.
      autofireOn: new f.BooleanField(), linkOff: new f.BooleanField(),
      // An upgrade of another weapon: what it is, the weapon it is on, what it may go on, what gains autofire from it, the dice it adds,
      // and what it multiplies the weapon's price by (what it adds besides is its cost).
      refit: choice("SAGA.Refit.field.refit", ["", ...SAGA.refits], "SAGA.Refit.refits"),
      fittedTo: new f.StringField({ required: true, blank: true, initial: "" }),
      fits: new f.SetField(new f.StringField({ choices: Object.fromEntries(SAGA.vehicleWeaponKinds.map(key => [key, `SAGA.Refit.kinds.${key}`])) }), { label: "SAGA.Refit.field.fits" }),
      autofireFor: new f.SetField(new f.StringField({ choices: Object.fromEntries(SAGA.vehicleWeaponKinds.map(key => [key, `SAGA.Refit.kinds.${key}`])) }), { label: "SAGA.Refit.field.autofireFor" }),
      addsDice: int("SAGA.Refit.field.addsDice", 0, { min: 0 }),
      costTimes: int("SAGA.Refit.field.costTimes", 1, { min: 1 }),
      // A shield generator: its rating, and what is left of it.
      shieldRating: int("SAGA.Item.ShieldRating", 0, { min: 0 }),
      shieldCurrent: int("SAGA.Item.ShieldCurrent", 0, { min: 0 }),
      // Armor: what it adds to the vehicle's own armor bonus. Of several fitted, the best counts.
      armorBonus: int("SAGA.VehicleSystem.armorAdds", 0, { min: 0 }),
      // A tactic (Tactical Fire, a Battlefield Effect): how far it reaches and whom, what it does to them besides its modifiers,
      // and whether one of several things is chosen (by the commander, or by each craft at the start of its turn).
      aura: new f.SchemaField({
        radius: int("SAGA.Aura.radius", 2, { min: 0 }),
        who: choice("SAGA.Aura.who", ["allies", "enemies", "all"], "SAGA.Aura.whom", "allies"),
        self: new f.BooleanField({ label: "SAGA.Aura.self" }),
        wholly: new f.BooleanField({ label: "SAGA.Aura.wholly" }),
        creatures: new f.BooleanField({ label: "SAGA.Aura.creatures" }), onlyCreatures: new f.BooleanField({ label: "SAGA.Aura.onlyCreatures" }),
        starships: new f.BooleanField({ label: "SAGA.Aura.starships" }),
        kinds: new f.SetField(new f.StringField({ choices: Object.fromEntries(Object.keys(SAGA.vehicleKinds).map(key => [key, `SAGA.Vehicle.kinds.${key}`])) }), { label: "SAGA.Aura.kinds" }),
        smallest: choice("SAGA.Aura.smallest", ["", ...Object.keys(SAGA.vehicleSizes)], "SAGA.Vehicle.sizes"),
        largest: choice("SAGA.Aura.largest", ["", ...Object.keys(SAGA.vehicleSizes)], "SAGA.Vehicle.sizes"),
        does: new f.SetField(new f.StringField({ choices: Object.fromEntries(SAGA.auraDoes.map(key => [key, `SAGA.Aura.doing.${key}`])) }), { label: "SAGA.Aura.does" }),
        // Given to a craft as its turn begins inside, and kept until its next turn begins, wherever it goes. Otherwise: while it is inside.
        atTurn: new f.BooleanField({ label: "SAGA.Aura.atTurn" }),
        choose: choice("SAGA.Aura.choose", ["", "commander", "each"], "SAGA.Aura.chooses"),
        lasts: choice("SAGA.Aura.lasts", ["turnStart", "turnEnd"], "SAGA.Aura.lasting", "turnStart"),
        steps: int("SAGA.Aura.steps"), amount: int("SAGA.Aura.amount"), dc: int("SAGA.Aura.dc", 0, { min: 0 }), damage: text("SAGA.Aura.damage"), times: int("SAGA.Aura.times", 1, { min: 1 })
      }),
      ...automation(),
      ...super.defineSchema()
    };
  }
}
