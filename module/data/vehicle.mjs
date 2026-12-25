import { SAGA } from "../config.mjs";
import { BaseItemData, automation } from "./item.mjs";
import { vehicleView, occupantOf, crewNumbers } from "../vehicle.mjs";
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
      // Fighting space: squares along a side at character scale, and words for starship scale.
      space: new f.SchemaField({ character: int("SAGA.Vehicle.spaceCharacter", 2, { min: 1 }), starship: text("SAGA.Vehicle.spaceStarship") }),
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
        speedBoost: int("", 0, { min: 0 }),
        // The vehicle whose tractor beam holds this one.
        heldBy: new f.StringField({ required: true, blank: true, initial: "" })
      }),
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

  /** @override */
  prepareDerivedData() {
    const view = () => vehicleView(this.parent);
    // What a token on the map moves by: its speed at the scale in use, and its other ways of moving (character scale).
    const main = (this.scale === "starship") ? (this.speed?.starship ?? 0) : (this.speed?.character ?? 0);
    this.movement = { total: main, modes: (this.scale === "starship") ? {} : Object.fromEntries((this.speeds ?? []).filter(s => (s.squares > 0) && (s.mode !== "walk")).map(s => [s.mode, s.squares])) };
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
      // A drive that sets how fast the vehicle is at starship scale (0: it does not). The best of the vehicle's own speed and its drives' counts.
      driveSpeed: int("SAGA.VehicleSystem.driveSpeed", 0, { min: 0 }),
      // A hyperdrive: its class, the multiplier of travel time (0: not a hyperdrive).
      hyperdriveClass: new f.NumberField({ required: true, nullable: false, initial: 0, min: 0, label: "SAGA.VehicleSystem.hyperdriveClass" }),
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
