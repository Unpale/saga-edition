import { thingFigures } from "./things.mjs";
import { hasItem } from "../powerfields.mjs";
import { siteOf, siteBonus } from "../darksite.mjs";
import { applyTraits } from "../traits.mjs";
import { sensesOf } from "../senses.mjs";
import { nearOf, besideWall, wallWatched, guardOf } from "../near.mjs";
import { immunitiesOf } from "../immunity.mjs";
import { gainedBy } from "../prestige.mjs";
import { carryLoad, carrySize, weightOf } from "../carry.mjs";
import { upgradeSources } from "../upgrades.mjs";
import { bladeForBlock } from "../parts.mjs";
import { suitPenalty } from "../itemtargets.mjs";
import { occupantPenalty } from "../vehicle.mjs";
import { SAGA, hpMode } from "../config.mjs";

/** A character's backgrounds, where the world uses that rule. */
const backgroundsOf = itemTypes => (SAGA.options?.backgrounds ? (itemTypes.background ?? []) : []);
import { armorEffects, SLOWING_ARMOR, ARMOR_CHECK_SKILLS } from "../armor.mjs";
import { namedFeat, namedFeatSources, splitChoice } from "../registry.mjs";
import { weaponHandling } from "../range.mjs";
import { collectModifiers } from "../modifiers.mjs";
import { evalFormula, formulaData } from "../formula.mjs";
import { effectSources, effectRules, effectImmunities, amountOf } from "../effects.mjs";
import { dailyForcePoints } from "../forcepoints.mjs";
import { wakeOnHealing } from "../recovery.mjs";
import { countParts, forcePenalty } from "../implants.mjs";
import { droidAbilities, droidSpeed, partsOf } from "../droid.mjs";
import { leaderOf, levelsOf, followerBab, masterOf } from "../leading.mjs";
import { buildProgression, abilityIncreases, historyViolation, xpForLevel, MAX_LEVEL } from "../progression.mjs";
import { tonguesOf, languagesAllowed } from "../languages.mjs";

const f = foundry.data.fields;
const int = (initial = 0, options = {}) =>
  new f.NumberField({ required: true, nullable: false, integer: true, initial, ...options });

/**
 * Data shared by every creature: heroes and NPCs use the same rules in Saga Edition.
 * Stored values are what a player types in; everything else is worked out in prepareDerivedData.
 */
/** Whether a suit of armor is attuned to this wearer: attuned, and to nobody else (the one who had it as it was attuned is noted on it). */
const attunedFor = (armor, actor) => !!armor?.system?.attuned && [undefined, null, "", actor?.uuid].includes(armor.flags?.["saga-edition"]?.attunedTo);

/** A species' bonus to one defense given up for +2 to another. */
function movedBonuses(itemTypes) {
  const of = key => (itemTypes.species ?? []).flatMap(i => i.system.modifiers ?? []).filter(m => [`defense.${key}`, "defense.all"].includes(m.target) && !m.condition && !m.kind && ![...(m.when ?? [])].length).reduce((sum, m) => sum + (m.value ?? 0), 0);
  return (itemTypes.feat ?? []).filter(i => i.system.rules?.has("inbornResilience") && i.system.givesUpDefense && (i.system.givesUpDefense !== i.system.chosenDefense)).map(i => ({ name: i.name, system: { modifiers: [
    { target: `defense.${i.system.givesUpDefense}`, value: -of(i.system.givesUpDefense) }, { target: `defense.${i.system.chosenDefense}`, value: Math.max(0, 2 - of(i.system.chosenDefense)) }].filter(m => m.value) } }));
}

/** Powers that are neither dark nor light for this character: the descriptor is left out of the prepared power, never of the stored one. */
const wasDark = new WeakMap();
function plainPowers(actor) {
  const named = new Set([...(actor.itemTypes?.talent ?? []), ...(actor.itemTypes?.feat ?? [])].filter(i => i.system.rules?.has("dropsDescriptor") && i.system.chosenPower).map(i => i.system.chosenPower.trim().toLowerCase()));
  for ( const p of actor.itemTypes?.forcePower ?? [] ) {
    const had = wasDark.get(p.system);
    if ( had ) { p.system.descriptors = had; wasDark.delete(p.system); }
    if ( !named.has(p.name.trim().toLowerCase()) && !(p.system.notDarkWith && hasItem(actor.items, p.system.notDarkWith)) ) continue;
    wasDark.set(p.system, p.system.descriptors);
    p.system.descriptors = new Set([...p.system.descriptors].filter(d => !["darkSide", "lightSide"].includes(d)));
  }
}

/** The gravity of the scene a creature stands in: normal, low, high or zero. */
function gravityOf(actor) {
  const scene = actor?.token?.parent ?? actor?.getActiveTokens?.(false, true)?.find(t => t.parent === globalThis.canvas?.scene)?.parent ?? null;
  return scene?.flags?.["saga-edition"]?.gravity || "normal";
}

export class CreatureData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    const defense = (extra = {}) => new f.SchemaField({ classBonus: int(), misc: int(), ...extra });
    return {
      level: int(1, { min: 0 }),
      xp: int(0, { min: 0 }),
      noConstitution: new f.BooleanField(),
      hasDroidSystems: new f.BooleanField(),
      // Cybernetic prostheses: ion damage affects such a creature as it does a droid.
      cybernetic: new f.BooleanField(),
      // It knows what electrum on a lightsaber's hilt stands for.
      knowsElectrum: new f.BooleanField(),
      // What knocked the creature out: "stun" means the check to wake cannot kill it.
      downBy: new f.StringField({ required: true, blank: true, initial: "" }),
      // A Force tradition the character belongs to: its talent tree is then offered at level-up.
      forceTradition: new f.StringField({ required: true, blank: true }),
      // runSince: when the droid last recharged (world time). Null: its running hours are not being counted.
      droid: new f.SchemaField({ degree: int(1, { min: 1, max: 5 }), maker: new f.StringField({ required: true, blank: true, initial: "" }), builtBy: new f.StringField({ required: true, blank: true, initial: "" }), builtByName: new f.StringField({ required: true, blank: true, initial: "" }), runSince: new f.NumberField({ required: true, nullable: true, initial: null }) }),
      // A follower: whom it follows, and the talent of theirs that brought it. Released: it follows nobody any more.
      follower: new f.SchemaField({ leader: new f.StringField({ required: true, blank: true, initial: "" }), talent: new f.StringField({ required: true, blank: true, initial: "" }), released: new f.BooleanField() }),
      // A simple droid, run as a piece of equipment (protocol.mjs): whose it is, who else may order it about, and its orders.
      protocol: new f.SchemaField({ on: new f.BooleanField(), master: new f.StringField({ required: true, blank: true, initial: "" }), also: new f.ArrayField(new f.StringField()),
        damage: new f.StringField({ required: true, initial: "hp", choices: ["hp", "track"] }),
        orders: new f.ArrayField(new f.SchemaField({ id: new f.StringField({ required: true, blank: true }), does: new f.StringField({ required: true, initial: "check", choices: Object.keys(SAGA.protocol.costs) }),
          what: new f.StringField({ required: true, blank: true, initial: "" }), label: new f.StringField({ required: true, blank: true, initial: "" }), text: new f.StringField({ required: true, blank: true, initial: "" }), swift: int(1, { min: 0 }), per: int(1, { min: 0 }) })) }),
      // An apprentice: whom it is trained by, and what it is called. Knighted: its training is over (its master is still on record).
      apprentice: new f.SchemaField({ master: new f.StringField({ required: true, blank: true, initial: "" }), title: new f.StringField({ required: true, initial: "padawan", choices: ["padawan", "apprentice"] }), knighted: new f.BooleanField() }),
      credits: int(0, { min: 0 }),
      size: new f.StringField({ required: true, initial: "medium", choices: Object.keys(SAGA.sizes) }),
      // What its body weighs, in kilograms, without what it carries. Null: not known.
      bodyWeight: new f.NumberField({ required: true, nullable: true, initial: null, min: 0 }),
      abilities: new f.SchemaField(Object.fromEntries(
        Object.keys(SAGA.abilities).map(key => [key, new f.SchemaField({ value: int(10, { min: 0 }) })])
      )),
      hp: new f.SchemaField({ value: int(1), max: int(1, { min: 0 }), bonus: int(), temp: int(0, { min: 0 }) }),
      damageReduction: int(0, { min: 0 }),
      // used: how many today; spent: one was caught in the current encounter
      secondWind: new f.SchemaField({ used: int(0, { min: 0 }), spent: new f.BooleanField() }),
      // One entry per character level, in the order the levels were taken.
      progression: new f.ArrayField(new f.SchemaField({
        classId: new f.StringField({ required: true, blank: true }),
        hp: int(0, { min: 0 }),
        hpRolled: new f.BooleanField(),
        locked: new f.BooleanField(),
        choices: new f.ObjectField()
      })),
      condition: int(0, { min: 0, max: SAGA.conditionTrack.length - 1 }),
      // A persistent condition: no Recover action and no natural healing until its cause is dealt with.
      conditionPersistent: new f.BooleanField(),
      // What keeps it persistent, by name (a poison, a disease, a rejected implant): each ends with its cause.
      persistentFrom: new f.ArrayField(new f.StringField()),
      // How it stands toward the party: what Persuasion goes by, and moves.
      attitude: new f.StringField({ required: true, initial: "indifferent", choices: ["hostile", "unfriendly", "indifferent", "friendly", "helpful"] }),
      // Skills whose stand-in (another skill rolled in their place, by a talent) is switched off.
      plainSkills: new f.SetField(new f.StringField()),
      // A Challenge Level set by hand, for an NPC or creature: it stands in place of the one its classes give.
      clManual: new f.NumberField({ required: true, nullable: true, integer: true, initial: null, min: 0 }),
      // When the creature fell unconscious (world time), how many checks to wake have failed, and when it last healed by resting.
      downAt: new f.NumberField({ required: true, nullable: true, initial: null }),
      wakeTries: int(0, { min: 0 }),
      lastRest: new f.NumberField({ required: true, nullable: true, initial: null }),
      bab: int(),
      // Added to the base attack bonus its classes give: what a statistics block prints beyond (or short of) the rule.
      babMisc: int(),
      speed: int(6, { min: 0 }),
      // Kilograms of its own gear that do not weigh on it: what a statistics block prints was worked out with that gear on.
      loadOwn: new f.NumberField({ required: true, nullable: false, initial: 0, min: 0 }),
      // Other ways it moves, each with its own speed in squares.
      speeds: new f.ArrayField(new f.SchemaField({
        mode: new f.StringField({ required: true, initial: "fly", choices: Object.fromEntries(SAGA.speedModes.map(key => [key, `SAGA.SpeedMode.${key}`])) }),
        squares: int(6, { min: 0 }) })),
      // Senses of its own, beyond what its species and gear give. range: blank for the usual reach of that sense.
      // Languages chosen for it, beyond what its species and background give.
      languages: new f.ArrayField(new f.StringField({ required: true, blank: true })),
      // Of those, the ones it understands and cannot speak.
      languagesHeard: new f.ArrayField(new f.StringField({ required: true, blank: true })),
      senses: new f.ArrayField(new f.SchemaField({
        kind: new f.StringField({ required: true, initial: "lowLightVision", choices: SAGA.creatureSenses }),
        range: new f.NumberField({ required: true, nullable: true, integer: true, initial: null, min: 0 })
      })),
      // Immunities of its own, beyond what its species, classes and gear give. upTo: blank, or the strength it stops at.
      immunities: new f.ArrayField(new f.SchemaField({
        kind: new f.StringField({ required: true, initial: "poison", choices: Object.keys(SAGA.immunities) }),
        upTo: new f.NumberField({ required: true, nullable: true, integer: true, initial: null, min: 0 }),
        note: new f.StringField({ required: true, blank: true, initial: "" })
      })),
      defenses: new f.SchemaField({
        reflex: defense({ naturalArmor: int() }),
        fortitude: defense(),
        will: defense()
      }),
      threshold: new f.SchemaField({ misc: int() }),
      // grantedLevel: the highest level whose completion has already given its Force Points and Destiny Point.
      forcePoints: new f.SchemaField({ value: int(0, { min: 0 }), grantedLevel: int(0, { min: 0 }) }),
      destinyPoints: new f.SchemaField({ value: int(0, { min: 0 }) }),
      darkSide: int(0, { min: 0 }),
      skills: new f.SchemaField(Object.fromEntries(
        Object.keys(SAGA.skills).map(key => [key, new f.SchemaField({
          trained: new f.BooleanField(),
          focus: new f.BooleanField(),
          misc: int()
        })])
      )),
      biography: new f.HTMLField(),
      // What anyone can see of the character: shown with the picture to those allowed only that much.
      details: new f.SchemaField(Object.fromEntries(SAGA.bioDetails.map(key => [key, new f.StringField({ required: true, blank: true, initial: "" })]))),
      notes: new f.HTMLField()
    };
  }

  /** Characters saved before the single droid switch was split in two keep both behaviours. */
  static migrateData(source) {
    if ( "isDroid" in source ) {
      source.noConstitution ??= source.isDroid;
      source.hasDroidSystems ??= source.isDroid;
      delete source.isDroid;
    }
    // A weight written among the details as a plain figure, before it had a field of its own. (Anything else written there stays as it is.)
    const written = /^\s*(\d+(?:\.\d+)?)\s*(?:kg)?\s*$/i.exec((typeof source.details?.weight === "string") ? source.details.weight : "");
    if ( written && (source.bodyWeight === undefined) ) source.bodyWeight = Number(written[1]);
    return super.migrateData(source);
  }

  /**
   * Players cannot award themselves experience, and cannot rework levels they have locked.
   * The GM can do both.
   * @override
   */
  async _preUpdate(changes, options, user) {
    if ( (await super._preUpdate(changes, options, user)) === false ) return false;
    // Healing an unconscious creature brings it round.
    if ( changes.system ) wakeOnHealing(this, changes);
    const system = changes.system;
    if ( !system || game.user.isGM ) return;
    if ( ("xp" in system) && (system.xp !== this._source.xp) ) {
      ui.notifications.warn("SAGA.Progress.denied.xpEdit", { localize: true });
      return false;
    }
    if ( Array.isArray(system.progression) ) {
      const reason = historyViolation(this._source.progression, system.progression, this._source.xp, id => this.parent.items.has(id));
      if ( reason ) {
        ui.notifications.warn(`SAGA.Progress.denied.${reason}`, { localize: true });
        return false;
      }
    }
  }

  /** @override */
  prepareDerivedData() {
    const step = SAGA.conditionTrack[this.condition] ?? SAGA.conditionTrack[0];
    // Larger or smaller, while something makes it so.
    const grown = this.parent?.effects?.filter(e => e.active).reduce((n, e) => n + (e.flags?.["saga-edition"]?.sizeStep ?? 0), 0) ?? 0;
    if ( grown ) { const order = Object.keys(SAGA.sizes); this.size = order[Math.clamp(order.indexOf(this.size) + grown, 0, order.length - 1)] ?? this.size; }
    const size = SAGA.sizes[this.size] ?? SAGA.sizes.medium;
    // The level history, once it has entries, decides everything about classes: how many levels of each,
    // in what order, and the hit points each one gave. Without one, the levels typed on each class stand.
    const items = this.parent?.items;
    const allClasses = this.parent?.itemTypes?.class ?? [];
    const prog = buildProgression(this.progression, id => items?.get(id), { hpMode: hpMode(), speciesFeats: this.parent?.itemTypes?.species?.[0]?.system.bonusFeats ?? 0 });
    this.hasProgression = this.progression.length > 0;
    if ( this.hasProgression ) {
      for ( const c of allClasses ) c.system.levels = prog.counts[c.id] ?? 0;
    }
    const classes = this.hasProgression
      ? prog.order.map(id => items.get(id))
      : allClasses.filter(c => c.system.levels > 0);
    this.hasClasses = classes.length > 0;
    if ( this.hasClasses ) this.level = classes.reduce((sum, c) => sum + c.system.levels, 0);
    this.classSummary = classes.map(c => `${c.name} ${c.system.levels}`).join(" / ");
    this.speciesName = this.parent?.itemTypes?.species?.[0]?.name ?? "";
    const classSkills = new Set([...classes, ...(this.parent?.itemTypes?.species ?? [])].flatMap(c => [...(c.system.classSkills ?? [])]));
    for ( const i of [...(this.parent?.itemTypes?.talent ?? []), ...(this.parent?.itemTypes?.feat ?? [])] ) for ( const key of (i.system.addsClassSkills ?? []) ) classSkills.add(key);
    // A background (where the rule is in use) adds the skills picked from its own.
    const backgrounds = backgroundsOf(this.parent?.itemTypes ?? {});
    for ( const b of backgrounds ) for ( const key of [...b.system.chosen].filter(k => b.system.relevant.includes(k)).slice(0, b.system.picks) ) classSkills.add(key);
    const untrainedBonus = new Map();
    for ( const b of backgrounds ) if ( b.system.untrainedBonus ) for ( const key of b.system.relevant ) untrainedBonus.set(key, Math.max(untrainedBonus.get(key) ?? 0, b.system.untrainedBonus));
    if ( this.hasClasses ) {
      // Base attack adds up across classes. Class bonuses to a defence do not stack: the best one applies.
      this.bab = classes.reduce((sum, c) => sum + c.system.baseAttack, 0) + (this.babMisc ?? 0);
      for ( const key of ["reflex", "fortitude", "will"] ) {
        this.defenses[key].classBonus = Math.max(0, ...classes.map(c => c.system[key] ?? 0));
      }
    }

    // A follower has its leader's levels, and its template says how well it fights. It has no class.
    const leader = leaderOf(this.parent);
    const molds = this.parent?.itemTypes?.followerTemplate ?? [], moldFor = kind => molds.filter(t => ["", kind].includes(t.system.only));
    const led = leader ? levelsOf(leader) : null;
    this.isFollower = !!this.follower?.leader;
    if ( led ) this.level = led.level;
    if ( this.isFollower && molds.length ) this.bab = Math.max(...moldFor("attack").map(t => followerBab(t.system.baseAttack, led?.heroic ?? this.level)), 0);

    // Aboard a vehicle, its condition weighs on everyone in it, on top of their own.
    let riding = null;
    try { const uuid = this.parent?.flags?.["saga-edition"]?.vehicle; riding = uuid ? fromUuidSync(uuid) : null; } catch { riding = null; }
    this.vehiclePenalty = (riding?.type === "vehicle") ? occupantPenalty(riding._source.system.condition ?? 0) : 0;
    this.conditionPenalty = step.penalty + this.vehiclePenalty;
    // Helpless: at the bottom of the condition track, or with the status (bound, asleep, at an attacker's mercy).
    this.helpless = !!step.helpless || !!this.parent?.statuses?.has("helpless") || !!this.parent?.statuses?.has("shutDown");
    this.halfLevel = Math.floor(this.level / 2);
    // Heroic level: levels in heroic and prestige classes. Nonheroic and beast levels are left out of it.
    this.heroicLevel = this.hasClasses ? classes.filter(c => !c.system.nonheroic).reduce((sum, c) => sum + c.system.levels, 0) : (led?.heroic ?? this.level);
    // Half of it goes on damage, except for a follower: that is a nonheroic character.
    this.damageLevel = this.isFollower ? 0 : this.heroicLevel;
    // Force Points gained on levelling up: the base of the class just advanced (5 for heroic classes)
    // plus half level.
    const fpClass = prog.lastClass ?? classes.at(-1);
    // Under the optional daily rule they come each day instead, by character level.
    const dailyFP = !!SAGA.options?.dailyForcePoints;
    // Nonheroic characters have no Force Points.
    this.forcePoints.max = this.isFollower ? 0 : (fpClass && !classes.some(c => !c.system.nonheroic)) ? 0 : fpClass ? (dailyFP ? dailyForcePoints(this.level) : (fpClass.system.forcePoints ?? 0) + this.halfLevel) : null;

    // Feats known by name: feat items, every starting feat of the first class, and the one starting
    // feat picked for each class added later.
    let itemTypes = this.parent?.itemTypes ?? {};
    const featNames = (itemTypes.feat ?? []).map(item => item.name);
    // Feats a talent or feat gives by name.
    // (A follower has none of the feats of its species.)
    for ( const item of [...(this.isFollower ? [] : (itemTypes.species ?? [])), ...(itemTypes.trait ?? []), ...backgroundsOf(itemTypes), ...(itemTypes.talent ?? []), ...(itemTypes.feat ?? [])] ) featNames.push(...(item.system.grantsFeats ?? []));
    const kinds = this.isFollower ? [] : (itemTypes.species ?? []);
    // Starting feats the species never gets; weapons it knows.
    const withheld = new Set(kinds.flatMap(sp => [...(sp.system.withholdsFeats ?? [])]).map(n => String(n).trim().toLowerCase()));
    const kept = names => names.filter(n => !withheld.has(String(n).trim().toLowerCase()));
    this.familiarWeapons = new Set([...kinds, ...(itemTypes.talent ?? [])].flatMap(sp => [...(sp.system.familiarWeapons ?? [])].map(n => !String(n).startsWith("@chosen") ? n : sp.system.weaponGroup ? String(n).replace("@chosen", sp.system.weaponGroup) : "")).map(n => String(n).trim().toLowerCase()).filter(Boolean));
    // What an ability score will come to, near enough to weigh a feat by: typed, raised by level and by species.
    const raised = abilityIncreases(this.progression, id => !!items?.get(id)?.system.nonheroic), form = kinds[0]?.system.variants?.find(v => v.label === kinds[0].system.variant);
    const scoreOf = key => (this.abilities?.[key]?.value ?? 0) + (raised[key] ?? 0) + (kinds[0]?.system.abilities?.[key] ?? 0) + (form?.abilities?.[key] ?? 0);
    // How many times over it can carry what its size and Strength allow.
    const carryTimes = [...(this.parent?.items ?? []), ...effectSources(this.parent)].filter(i => !(i.system.activatable && !i.system.active)).flatMap(i => [...(i.system.modifiers ?? [])]).filter(m => (m.target === "carry.times") && (m.value > 0)).reduce((n, m) => n * m.value, 1);
    // Trained in a skill, whatever makes it so: ticked, given by an item or an effect, or by a feat held by name for that skill.
    const givenSkills = new Set([...(itemTypes.species ?? []), ...(itemTypes.feat ?? []), ...(itemTypes.talent ?? []), ...moldFor("skill")].flatMap(item => [...(item.system.grantedSkills ?? [])]));
    const lentSkills = (this.parent?.effects ?? []).filter(e => e.active).map(e => e.flags?.["saga-edition"]?.trainsSkill).filter(Boolean);
    const trainedIn = key => !!this.skills[key]?.trained || givenSkills.has(key) || lentSkills.includes(key)
      || namedFeatSources(featNames.slice((itemTypes.feat ?? []).length), [], SAGA.featBrings).some(n => n.system.grantedSkills.includes(key));
    const earned = c => !!c.feat && (!c.skill || trainedIn(c.skill)) && (!c.needsFeat || featNames.some(n => n.trim().toLowerCase() === c.needsFeat.trim().toLowerCase()))
      && (!c.ability || (scoreOf(c.ability) >= (c.atLeast ?? 0))) && (!c.bab || ((this.bab ?? 0) >= c.bab));
    for ( const row of prog.rows ) {
      // Starting feats a class gives only to those fit for them (Linguist, with Intelligence 13).
      const terms = row.cls?.system.conditionalFeats ?? [], picked = row.entry.choices?.startingFeat;
      if ( row.first ) { featNames.push(...kept(terms.filter(earned).map(c => c.feat))); }
      else if ( picked && terms.some(c => c.feat === picked) ) { if ( terms.some(c => (c.feat === picked) && earned(c)) ) featNames.push(picked); continue; }
      // The first class gives all its starting feats, or those chosen from its list where it gives only so many.
      if ( row.first && row.cls && row.cls.system.startingFeatPicks ) featNames.push(...kept((row.entry.choices?.startingFeats ?? []).filter(Boolean)));
      else if ( row.first && row.cls ) featNames.push(...kept([...(row.cls.system.startingFeats ?? [])]));
      else if ( row.entry.choices?.startingFeat ) featNames.push(row.entry.choices.startingFeat);
    }
    // A species feat held while a skill is trained, another feat is held, or an ability score is high enough.
    // (A background's too.)
    for ( const item of [...kinds, ...backgrounds] ) {
      for ( const c of (item.system.conditionalFeats ?? []) ) {
        // (For the weapon chosen on the item, while its holder has the feat that row names for it: the feat for that weapon, in place of the row's own.)
        const pick = c.chosenNeeds ? (item.system.weaponGroup ?? "").trim() : "", own = pick ? { ...c, feat: `${c.feat.replace(/\s*\(.*\)\s*$/, "")} (${pick})`, needsFeat: `${c.chosenNeeds} (${pick})` } : null;
        if ( own && earned(own) ) featNames.push(own.feat);
        else if ( earned(c) ) featNames.push(c.feat);
      }
    }
    // The table's own optional rule: every hero has the feat that gives starship maneuvers, once, for nothing (not while the maneuvers are switched off).
    if ( SAGA.options?.freeStarshipTactics && (SAGA.options?.starshipManeuvers !== false) && (this.parent?.type === "character") && !this.isFollower && (this.heroicLevel > 0) ) featNames.push(SAGA.freeTacticsFeat);
    this.featNames = featNames;

    // What each feat brings: its built-in rules and its choice (a weapon group, a skill, an armor type).
    // A feat item says so itself. One held only by name is looked up among the feats that exist.
    const featItems = itemTypes.feat ?? [];
    const held = featItems.map(item => ({
      rules: item.system.rules ?? new Set(),
      choice: (item.system.weaponGroup ?? "").trim() || item.system.chosenSkill || splitChoice(item.name).choice
    }));
    for ( const name of featNames.slice(featItems.length) ) {
      const found = namedFeat(name, SAGA.featRules);
      if ( found ) held.push(found);
    }
    // The modifiers, skill uses and trained skills of those held by name.
    this.namedFeats = namedFeatSources(featNames.slice(featItems.length), featItems.map(item => item.name), SAGA.featBrings);
    const choicesOf = rule => held.filter(h => h.rules.has(rule) && h.choice).map(h => h.choice.trim().toLowerCase());
    // Gear in use: armor while worn, anything else while carried.
    // Gear in use: armor while worn, anything else while it is on the body (held, worn or carried, not stowed or dropped).
    // (What is made to be worn counts only while it is.)
    const onBody = item => item.system.implant ? true : item.system.wear ? (item.system.carry === "worn") : !["stowed", "dropped"].includes(item.system.carry);
    // The states of the character that modifiers can be tied to: the suit worn, and what is in hand.
    const states = new Set();
    const wornNow = (itemTypes.armor ?? []).filter(item => item.system.equipped);
    const suit = wornNow.find(item => !item.system.layered && !item.system.shieldRating) ?? null;
    states.add(suit ? `armor${suit.system.armorType.charAt(0).toUpperCase()}${suit.system.armorType.slice(1)}` : "armorNone");
    if ( suit ) states.add("armorAny");
    if ( !suit || (suit.system.armorType === "light") ) states.add("armorLightOrNone");
    if ( wornNow.some(item => (item.system.shieldRating > 0) && item.system.active) ) states.add("shieldUp");
    if ( this.parent?.effects?.some(e => e.active && e.flags?.["saga-edition"]?.defending) ) states.add("fightingDefensively");
    const inHands = [...(itemTypes.weapon ?? []), ...(itemTypes.equipment ?? [])].filter(item => (item.system.carry === "held") && !item.system.implant);
    const weaponsInHand = inHands.filter(item => item.type === "weapon");
    // (Or a weapon a part of it makes count as one for Block and Deflect, in the hands of one proficient with it: parts.mjs.)
    const asSabers = weaponsInHand.filter(item => item.system.lightsaber || bladeForBlock(item, itemTypes.upgrade ?? [], new Set(choicesOf("weaponProficiency").flatMap(g => [g, ...(SAGA.proficiencyIncludes?.[g] ?? [])]))));
    if ( asSabers.length ) states.add("holdingLightsaber");
    // (Some count as one for Block alone.)
    if ( asSabers.length && asSabers.every(item => item.system.blockOnly) ) states.add("blockOnly");
    const sabers = weaponsInHand.filter(item => item.system.lightsaber);
    if ( sabers.length >= 2 ) states.add("holdingTwoLightsabers");
    // One of them is a light weapon for this wielder: by its size against theirs, or its own Light box.
    const isLight = item => { const how = weaponHandling(item.system.size, this.size, Object.keys(SAGA.sizes)); return how ? (how === "light") : !!item.system.light; };
    if ( sabers.some(isLight) ) states.add("holdingLightLightsaber");
    // A short one beside one of the usual length; one alone, held in one hand; one its wielder built.
    if ( sabers.some(isLight) && sabers.some(item => !isLight(item)) ) states.add("holdingLongAndShort");
    if ( (sabers.length === 1) && ((sabers[0].system.hands ?? 1) === 1) ) states.add("holdingOneSaber");
    if ( sabers.some(item => item.system.selfBuilt) ) states.add("holdingBuiltLightsaber");
    if ( weaponsInHand.some(item => !item.system.ranged) ) states.add("holdingMelee");
    if ( weaponsInHand.some(item => item.system.ranged) ) states.add("holdingRanged");
    if ( weaponsInHand.length && weaponsInHand.every(item => item.system.ranged) ) states.add("holdingOnlyRanged");
    if ( weaponsInHand.length >= 2 ) states.add("holdingTwoWeapons");
    // Two weapons can be fought with when two are in hand, or one that has two ends: the attack dialog then offers it.
    this.canTwoWeapons = (weaponsInHand.length >= 2) || weaponsInHand.some(item => !!item.system.damage2);
    const handsOwned = (itemTypes.species?.[0]?.system.hands ?? SAGA.defaultHands);
    if ( inHands.reduce((sum, item) => sum + (item.system.hands ?? 1), 0) < handsOwned ) states.add("handFree");
    const has = id => !!this.parent.statuses?.has(id);
    if ( !inHands.length && !wornNow.some(item => item.system.armorType === "shield") ) states.add("emptyHands");
    if ( has("raging") ) states.add("raging");
    if ( has("grabbed") || has("grappled") ) states.add("grappling");
    if ( has("prone") ) states.add("prone");
    if ( has("unconscious") ) states.add("unconscious");
    if ( has("concealed") ) states.add("concealed");
    states.add(has("flatFooted") ? "flatFooted" : "notFlatFooted");
    if ( this.condition > 0 ) states.add("conditionDown");
    if ( wallWatched(this.parent) && besideWall(this.parent) ) states.add("besideWall");
    // Each weapon in hand and each suit worn by its name, for a line tied to one of them ("holding", "wearing").
    for ( const item of weaponsInHand ) states.add(`holds:${item.name.trim().toLowerCase()}`);
    for ( const item of wornNow ) states.add(`wears:${item.name.trim().toLowerCase()}`);
    // Each thing whose effect is on the character now, by its name ("under:lightsaber defense"), for a line that holds only while that is in force.
    for ( const e of this.parent?.effects ?? [] ) if ( e.active && e.flags?.["saga-edition"]?.of ) states.add(`under:${String(e.flags["saga-edition"].of).trim().toLowerCase()}`);
    // Each weapon in hand that something of theirs has marked, by the name of that ("holdsMarked:empower weapon").
    for ( const e of this.parent?.effects ?? [] ) { const f = e.active ? e.flags?.["saga-edition"] : null; if ( f?.of && f.onWeapon && weaponsInHand.some(item => item.id === f.onWeapon) ) states.add(`holdsMarked:${String(f.of).trim().toLowerCase()}`); }
    this.states = states;

    // Worn without proficiency in its type (or in that one suit by name), armor gives none of its equipment bonuses.
    const armorKnown = new Set(choicesOf("armorProficiency"));
    const proficientIn = item => armorKnown.has(item.system.armorType) || armorKnown.has(item.name.trim().toLowerCase());
    // (Armor that is not working gives none of its bonuses, nor do its parts.)
    const wornPieces = (itemTypes.armor ?? []).filter(item => item.system.equipped && !item.system.broken).map(item => proficientIn(item) ? item : {
      id: item.id, name: item.name, type: item.type,
      system: Object.create(item.system, { modifiers: { value: (item.system.modifiers ?? []).filter(m => (m.type ?? "").toLowerCase() !== "equipment") } })
    });
    // What a character has learned of the Force is theirs like a talent: techniques, secrets, and the traditions they belong to.
    const lore = [...(itemTypes.forceTechnique ?? []), ...(itemTypes.forceSecret ?? []), ...(itemTypes.forceTradition ?? []),
      // An upgrade counts while the item it is fitted to is in use: armor worn, anything else on the body.
      ...upgradeSources(this.parent, host => (host.type === "armor") ? (!!host.system.equipped && !host.system.broken) : onBody(host))];
    // What a weapon says of attacks and damage is said of attacks with that weapon, not of every weapon carried.
    const ownLines = item => !(item.system.modifiers ?? []).length ? item : {
      id: item.id, name: item.name, type: item.type,
      system: Object.create(item.system, { modifiers: { value: item.system.modifiers.map(m =>
        (/^(attack|damage|ignore|weapon)\.|^critRange$|^disarm\.keeps$/.test(m.target ?? "") && ![...(m.weaponNames ?? [])].length && !m.group && !m.heirloom) ? { ...m, weaponNames: new Set([`id:${item.id}`.toLowerCase()]) } : m) } })
    };
    // What the armor worn gives, for formulas that read it.
    const suitNow = (itemTypes.armor ?? []).find(item => item.system.equipped && !item.system.broken && proficientIn(item) && (item.system.armorType !== "shield"));
    this.wornArmor = { reflex: suitNow?.system.reflex ?? 0, fortitude: suitNow?.system.fortitude ?? 0 };
    const gear = [...moldFor("defense"), ...lore, ...((SAGA.options?.destinies === false) ? [] : (itemTypes.destiny ?? [])).filter(item => item.system.status === "fulfilled"), ...wornPieces, ...(itemTypes.weapon ?? []).filter(onBody).map(ownLines),
      ...(itemTypes.equipment ?? []).filter(item => onBody(item) && !item.system.rejected),
      ...(this.hasDroidSystems ? (itemTypes.droidSystem ?? [])
        // A total-replacement cyborg: any droid system but a processor.
        : (itemTypes.trait ?? []).some(t => t.system.rules?.has?.("cyborgHybrid")) ? (itemTypes.droidSystem ?? []).filter(i => i.system.category !== "processor")
        // A species with parts built in (what it may have is asked when it is put in).
        : partsOf(this.parent).size ? (itemTypes.droidSystem ?? []) : [])].filter(item => item.system.modifiers).map(item =>
      // (An heirloom known on sight does nothing hidden.)
      ((item.system.heirloom === "legendaryIcon") && item.system.concealed) ? { id: item.id, name: item.name, type: item.type, system: Object.create(item.system, { modifiers: { value: [...item.system.modifiers].filter(m => !m.heirloom) } }) } : item);
    // Bonuses to an ability score itself (a powered suit's Strength), from anything owned. They are worked
    // out ahead of everything else, since every other number rests on the scores. A formula cannot be
    // used for one: formulas read the scores.
    const scoreBonus = collectModifiers([...(itemTypes.species ?? []), ...(itemTypes.trait ?? []), ...backgroundsOf(itemTypes), ...(itemTypes.talent ?? []), ...(itemTypes.feat ?? []), ...this.namedFeats, ...gear, ...effectSources(this.parent)], () => 0, { states }).totals;

    // Ability increases chosen at every fourth level are added to the typed scores.
    const increases = abilityIncreases(this.progression, id => !!items?.get(id)?.system.nonheroic);
    const species = this.parent?.itemTypes?.species?.[0] ?? null;
    const speciesVariant = species?.system.variants?.find(v => v.label === species.system.variant) ?? null;
    // A droid built to order has the ability modifiers of its degree and its size. One built from a chassis
    // has the chassis's instead, which is taken like a species.
    this.droidChassis = (species?.system.droidDegree ?? 0) > 0;
    this.droidAbilities = (this.hasDroidSystems && !this.droidChassis) ? droidAbilities(this.droid.degree, this.size) : {};
    for ( const [key, ability] of Object.entries(this.abilities) ) {
      ability.base = ability.value;
      ability.increase = increases[key] ?? 0;
      ability.species = (species?.system.abilities?.[key] ?? 0) + (speciesVariant?.abilities?.[key] ?? 0)
        + moldFor("ability").filter(t => t.system.ability === key).reduce((sum, t) => sum + t.system.abilityBonus, 0);
      ability.gear = scoreBonus[`score.${key}`] ?? 0;
      ability.droid = this.droidAbilities[key] ?? 0;
      ability.value += ability.increase + ability.species + ability.gear + ability.droid;
      // A droid's ability score is never below 1.
      if ( this.hasDroidSystems ) ability.value = Math.max(1, ability.value);
      ability.mod = Math.floor((ability.value - 10) / 2);
    }
    const mod = key => this.abilities[key].mod;
    // Without a Constitution score (droids), Strength stands in for Fortitude Defence.
    const fortAbility = this.noConstitution ? "str" : "con";

    // Defences: 10 + level (or armour, for Reflex) + ability + class bonus + other modifiers.
    const d = this.defenses;

    // What a class gives only to those deep enough in the dark side is lost while they are not: its features, and the talents taken at its levels.
    this.suspended = new Set();
    for ( const c of classes ) if ( c.system.keepDarkness && ((this.darkSide ?? 0) < this.abilities.wis.value) ) {
      this.suspended.add(c.id);
      for ( const row of prog.rows ) if ( (row.entry.classId === c.id) && row.entry.choices?.talent ) this.suspended.add(row.entry.choices.talent);
    }
    const standing = classes.filter(c => !this.suspended.has(c.id));
    if ( this.suspended.size ) itemTypes = { ...itemTypes, talent: (itemTypes.talent ?? []).filter(t => !this.suspended.has(t.id)), class: (itemTypes.class ?? []).filter(c => !this.suspended.has(c.id)) };

    // Rule flags switched on by owned talents and feats.
    this.rules = new Set([...[...(itemTypes.species ?? []), ...(itemTypes.trait ?? []), ...backgroundsOf(itemTypes), ...(itemTypes.talent ?? []), ...standing, ...gear]
      // (A part that is switched on and off gives its rules only while it is on.)
      .filter(item => !((item.type === "upgrade") && item.system.activatable && !item.system.active)).flatMap(item => [...(item.system.rules ?? [])]), ...held.flatMap(h => [...h.rules]), ...effectRules(this.parent), ...(this.senses ?? []).map(sense => sense.kind)]);
    // (Round 9, U) A mount that carries its rider's bond (an effect with the rule "sharesSenses", given by this creature): its special senses are the rider's while ridden.
    try { const m = this.parent?.flags?.["saga-edition"]?.mount, mount = m ? fromUuidSync(m) : null;
      if ( mount?.effects?.some(e => e.active && (e.flags?.["saga-edition"]?.rules ?? []).includes("sharesSenses") && (e.flags["saga-edition"].from === this.parent.name)) )
        for ( const kind of [...(mount.system.senses ?? []).map(s => s.kind), ...mount.items.filter(i => ["species", "trait"].includes(i.type)).flatMap(i => [...(i.system.rules ?? [])])] ) if ( SAGA.creatureSenses.includes(kind) ) this.rules.add(kind);
    } catch { /* (the mount is not there yet) */ }

    // Cybernetics, implants and bio-implants in the body: what they take off Use the Force checks, whether ion
    // damage affects the creature as it does a droid, and what a brain implant costs someone untrained in it.
    const parts = countParts((itemTypes.equipment ?? []).filter(item => item.system.carry !== "dropped").map(item => item.system));
    this.implants = { ...parts, forcePenalty: forcePenalty(parts), untrained: (parts.brain > 0) && !this.rules.has("implantTraining") };
    // (Shielded against it, where every one of its parts is: the rule "ionShielded" of a part's own upgrade.)
    const shielded = this.rules.has("ionShielded") && (itemTypes.equipment ?? []).filter(i => (i.system.carry !== "dropped") && ["cybernetic", "implant"].includes(i.system.implant)).every(i => (itemTypes.upgrade ?? []).some(u => (u.system.fittedTo === i.id) && !u.system.off && u.system.rules?.has?.("ionShielded")));
    this.ionVulnerable = !!this.cybernetic || ((parts.cybernetic > 0) && !shielded) || this.rules.has("ionAsCybernetic");
    // Whatever moves this creature down the condition track moves it one step more.
    this.implantStep = this.implants.untrained;

    // The pull of the place it stands in (set on the scene).
    const gravity = SAGA.gravity[gravityOf(this.parent)] ?? null;
    this.gravity = gravityOf(this.parent);
    this.darkSite = siteOf(this.parent);
    const dark = siteBonus(this.darkSite, this.darkSide ?? 0, this.abilities.wis.value);
    // Under a heavy load or not (worked out the same way below, with the speeds): flying, for one, cannot be done under one.
    {
      const early = carryLoad({ str: this.abilities.str.value, weight: weightOf([...(itemTypes.weapon ?? []), ...(itemTypes.armor ?? []), ...(itemTypes.equipment ?? [])].map(item => item.system), SAGA.carry.drag[this.parent?.flags?.["saga-edition"]?.dragOn] ?? SAGA.carry.drag[SAGA.carry.dragOn]), size: (SAGA.carry.size[carrySize(this.size, this.parent?.items ?? [], SAGA.carry.size)] ?? 1) * (gravity?.carry ?? 1) * carryTimes, own: this.loadOwn }, SAGA.carry);
      states.add((early.heavy || early.overloaded) ? "heavyLoad" : "notHeavyLoad");
    }
    // Bonuses from talents and feats. Those with a condition or a weapon group are kept as reminders.
    // Amounts that scale are worked out per talent, since class level depends on the talent's tree.
    // (The speed a formula reads is worked out below, from what the first gathering adds to it.)
    let pace = null;
    const resolve = (item, formula, modifier = null) => evalFormula(formula, { amount: modifier?.amountOf ? amountOf(this.parent, modifier.amountOf) : 0, ...formulaData({
      system: this, classes: allClasses, talents: itemTypes.talent ?? [], feats: itemTypes.feat ?? [],
      tree: item.system?.tree, ownLevel: (item.type === "class") ? (item.system.levels ?? 0) : null
    }), ...((pace === null) ? {} : { speed: pace }) });
    // How many Force techniques and Force secrets the character's classes have given by now.
    this.forceTechniquesAllowed = classes.reduce((sum, c) => sum + gainedBy(c.system.techniqueLevels, c.system.levels), 0);
    this.forceSecretsAllowed = classes.reduce((sum, c) => sum + gainedBy(c.system.secretLevels, c.system.levels), 0);
    // An apprentice close to its master is guarded by them.
    const guard = guardOf(this.parent);
    const adding = [...(guard ? [{ name: guard.name, system: { modifiers: [{ target: "defense.all", value: guard.bonus }] } }] : []), ...(itemTypes.species ?? []), ...(itemTypes.trait ?? []), ...backgroundsOf(itemTypes), ...(itemTypes.talent ?? []), ...(itemTypes.feat ?? []), ...this.namedFeats, ...gear,
      // What a class's features add as plain numbers.
      ...standing.filter(c => c.system.modifiers?.length),
      ...effectSources(this.parent), ...movedBonuses(itemTypes),
      // What the gravity here does to attacks and checks; its penalties spare one used to it.
      ...(gravity ? [{ name: globalThis.game?.i18n?.localize(`SAGA.Gravity.${this.gravity}`) ?? this.gravity, system: { modifiers: [...SAGA.gravityPenalties(this.gravity, this.rules), ...gravity.others,
        ...(gravity.note ? [{ target: "skill.endurance", value: 0, condition: globalThis.game?.i18n?.localize(gravity.note) ?? "" }] : []),
        ...(gravity.lift ? [{ target: "ability.str", value: gravity.lift, ...((gravity.lift > 0) ? { type: "circumstance" } : {}), condition: globalThis.game?.i18n?.localize("SAGA.Gravity.lift") ?? "" }] : [])] } }] : []),
      // Where the dark side is strong, its powers come easier to the dark.
      ...(dark ? [{ name: globalThis.game?.i18n?.localize(`SAGA.DarkSite.${this.darkSite}`) ?? this.darkSite, system: { modifiers: [{ target: "skill.useTheForce", value: dark, onlyFor: ["darkSide"] }] } }] : []),
      // The rules of combat that are plain bonuses and penalties: see SAGA.coreRules.
      ...SAGA.coreRules.filter(rule => !(rule.spares && this.rules.has(rule.spares))).map(rule => ({ name: globalThis.game?.i18n?.localize(rule.name) ?? rule.name, system: { modifiers: rule.modifiers } }))];
    const gather = () => collectModifiers(adding, resolve, { states, trained: trainedIn, scores: Object.fromEntries(Object.entries(this.abilities).map(([key, ability]) => [key, ability.value])),
      // An enemy craft's effect that robs those near it of their morale and insight bonuses.
      near: nearOf(this.parent),
      without: this.parent.effects.some(e => e.active && e.flags?.["saga-edition"]?.fleet?.includes("noMorale")) ? ["morale", "insight"] : [],
      // Denied its Dexterity bonus, a creature has no dodge bonuses either.
      ...((this.parent.statuses?.has("flatFooted") && !this.rules.has("uncannyDodge")) || this.helpless ? { without: ["dodge", ...(this.parent.effects.some(e => e.active && e.flags?.["saga-edition"]?.fleet?.includes("noMorale")) ? ["morale", "insight"] : [])] } : {}),
      robbed: this.parent.effects.filter(e => e.active).flatMap(e => e.flags?.["saga-edition"]?.losesTypes ?? []),
      // (And those lost on everything.)
      lost: this.parent.effects.filter(e => e.active).flatMap(e => e.flags?.["saga-edition"]?.losesEverywhere ?? []) });
    let mods = gather();
    // A speed of another kind that is a share of its speed (claws, a drive): of the speed it has with its locomotion system, its bonuses and its armor.
    if ( adding.some(s => [...(s.system?.modifiers ?? [])].some(m => String(m.formula ?? "").includes("@speed"))) ) {
      const parts = (this.hasDroidSystems || partsOf(this.parent).size) ? (itemTypes.droidSystem ?? []) : [], builtIn = parts.some(i => i.system.armorType);
      const suits = (itemTypes.armor ?? []).filter(i => i.system.equipped && !i.system.broken && (i.system.armorType !== "shield")), slowing = !builtIn && !this.rules.has("juggernaut") && suits.some(i => SLOWING_ARMOR.includes(i.system.armorType) && !i.system.noSpeedPenalty);
      const own = (droidSpeed(parts.filter(i => i.system.category === "locomotion").map(i => ({ speeds: i.system.speeds, active: i.system.active })), this.size) ?? this.speed) + (mods.totals.speed ?? 0);
      pace = Math.max(0, slowing ? Math.floor(own * 0.75) : own);
      mods = gather();
    }
    // The most hit points it can have, with so many from feats and talents. Down to half of them, or below: what only holds then is gathered again.
    const hardened = this.hasDroidSystems ? Math.max(1, ...(itemTypes.droidSystem ?? []).map(item => item.system.hardened ?? 0)) : 1;
    const hpFrom = more => this.isFollower ? Math.max(1, 10 + this.heroicLevel + this.hp.bonus + more) : this.hasProgression ? Math.max(0, prog.hpWith(this.noConstitution ? 0 : mod("con")) + this.hp.bonus + more) : this.hp.max;
    const most = hpFrom((mods.totals.hp ?? 0) + (this.hasDroidSystems ? (SAGA.droidSizes[this.size]?.hp ?? 0) * hardened : 0));
    if ( (most > 0) && ((this.hp.value * 2) <= most) ) {
      states.add("halfHp");
      if ( (this.hp.value * 2) < most ) states.add("belowHalf");
      if ( adding.some(s => [...(s.system?.modifiers ?? [])].some(m => [...(m.state ?? []), ...(m.stateAny ?? [])].some(k => (k === "halfHp") || (k === "belowHalf")))) ) mods = gather();
    }
    this.modifiers = mods;
    this.hasNear = !!masterOf(this.parent) || wallWatched(this.parent) || [...(this.parent.items ?? [])].some(i => (i.system?.modifiers ?? []).some(m => m.nearSquares > 0)) || this.parent.effects.some(e => (e.flags?.["saga-edition"]?.modifiers ?? []).some(m => m.nearSquares > 0));
    const bonus = key => mods.totals[key] ?? 0;
    // The Dark Side Score it is taken to have by what touches only those who have one (a tainted weapon in hand counts for one more).
    this.darkSideTargeted = (this.darkSide ?? 0) + bonus("darkSide.counts");
    this.dodgeBonus = mods.dodge ?? 0;
    // What each weapon is in these hands.
    applyTraits(this.parent, mods);
    this.canTwoWeapons ||= weaponsInHand.some(item => !!item.system.damage2);
    // What it perceives with, and how far each sense reaches.
    this.sensed = sensesOf({ rules: this.rules, own: this.senses ?? [], totals: mods.totals });
    // What it is immune to: from its species, classes, feats and talents, what it wears and carries, the effects on it, and its own list.
    // A grapple check: base attack bonus, the better of Strength and Dexterity, size, and what adds to grapple checks.
    this.grapple = { total: this.bab + (this.isFollower ? mod("str") : Math.max(mod("str"), mod("dex"))) + (SAGA.grappleSize[this.size] ?? 0) + bonus("grapple") + this.conditionPenalty,
      crush: [...(itemTypes.trait ?? []), ...(itemTypes.hazard ?? [])].map(item => item.system.crushDamage).find(Boolean) ?? "" };
    // Languages: those its species and background give, and those chosen. One may be chosen for each point of
    // Intelligence bonus, and more for whatever adds to "languages" (the Linguist feat).
    {
      // What it speaks and what it only understands (languages.mjs): a species that cannot speak a language, a droid without speech,
      // a language had for a while from an effect, what a droid's translator unit has met.
      const droid = !!this.hasDroidSystems, systems = droid ? (itemTypes.droidSystem ?? []) : [];
      const allowed = languagesAllowed({ intMod: mod("int"), more: bonus("languages"), follower: this.isFollower, droid, background: backgroundsOf(itemTypes).reduce((sum, item) => sum + (item.system.extraLanguages ?? 0), 0) });
      this.tongues = tonguesOf({ allowed, droid, speech: systems.some(i => i.system.speech), own: [...(this.languages ?? [])], heard: [...(this.languagesHeard ?? [])],
        species: (itemTypes.species ?? []).map(item => ({ name: item.name, knows: [...(item.system.knows ?? [])], understands: [...(item.system.understands ?? [])], speaksOnlyOwn: !!item.system.speaksOnlyOwn })),
        backgrounds: backgroundsOf(itemTypes).map(item => ({ name: item.name, language: item.system.language ?? "" })),
        lent: [...(this.parent?.effects ?? [])].filter(e => e.active && e.flags?.["saga-edition"]?.language).map(e => ({ name: e.flags["saga-edition"].language, from: e.name })),
        met: Object.values(this.parent?.flags?.["saga-edition"]?.translated ?? {}) });
    }
    this.immune = immunitiesOf({ droid: !!this.hasDroidSystems, own: this.immunities ?? [],
      sources: [...[...new Set([...(itemTypes.species ?? []), ...(itemTypes.trait ?? []), ...backgroundsOf(itemTypes), ...(itemTypes.class ?? []), ...(itemTypes.feat ?? []), ...(itemTypes.talent ?? []), ...gear])]
        .map(item => ({ name: item.name, keys: [...(item.system.immune ?? [])] })), ...effectImmunities(this.parent)] });

    // Damage reduction: the best of what is typed and what talents and effects give. Second winds: one a
    // day, plus any a talent or feat adds.
    // A penalty to damage reduction lowers whichever is the better, never below nothing.
    const drPenalty = mods.reductions.filter(r => (r.value < 0) && !(r.when ?? []).length && !(r.only ?? []).length).reduce((sum, r) => sum + r.value, 0);
    this.dr = Math.max(0, Math.max(this.damageReduction, bonus("dr") - drPenalty) + drPenalty);
    // Every damage reduction with what bypasses it. The typed one on the sheet is bypassed by nothing.
    const drMore = bonus("dr.more");
    this.dr = Math.max(0, this.dr + drMore);
    this.reductions = [...(this.damageReduction ? [{ value: this.damageReduction, bypass: [], source: "" }] : []), ...mods.reductions];
    if ( drMore ) this.reductions = this.reductions.some(r => r.value > 0) ? this.reductions.map(r => (r.value > 0) ? { ...r, value: r.value + drMore } : r) : [...this.reductions, { value: drMore, bypass: [], source: "" }];

    // (By training one with the armor worn: where a lightsaber does not cut through that, it does not cut through what its classes give either.)
    const plate = this.rules.has("reductionLikeArmor") ? (itemTypes.armor ?? []).find(a => a.system.equipped && !a.system.layered && !a.system.shieldRating) : null;
    if ( plate && (itemTypes.upgrade ?? []).some(u => (u.system.fittedTo === plate.id) && u.system.holdsReduction && !u.system.off) ) {
      const own = (itemTypes.class ?? []).map(c => c.name);
      this.reductions = this.reductions.map(r => ((r.value > 0) && own.includes(r.source)) ? { ...r, firm: true } : r);
    }

    // (Armor of a make no lightsaber cuts, by a part of it: whatever damage reduction its wearer has holds against one.)
    if ( (itemTypes.armor ?? []).some(a => a.system.firmsReduction && a.system.equipped && !a.system.broken)
      || (itemTypes.upgrade ?? []).some(u => u.system.firmsReduction && !u.system.off && (itemTypes.armor ?? []).some(a => (a.id === u.system.fittedTo) && a.system.equipped && !a.system.broken)) )
      this.reductions = this.reductions.map(r => (r.value > 0) ? { ...r, firm: true } : r);

    // Hands: how many the creature has, and how many are full. A weapon one size larger than its
    // wielder takes two whatever the grip says.
    const sizeOrder = Object.keys(SAGA.sizes);
    const handsFor = item => (item.type === "weapon") && !((item.system.hands === 1) && this.rules.has("oneHandGrip")) && (weaponHandling(item.system.size, this.size, sizeOrder) === "twoHanded") ? 2 : (item.system.hands ?? 1);
    const inHand = [...(itemTypes.weapon ?? []), ...(itemTypes.equipment ?? []), ...(itemTypes.armor ?? [])].filter(item => (item.system.carry === "held") && !item.system.implant);
    // Melee reach, before whatever a weapon adds.
    this.reach = (species?.system.reach ?? SAGA.defaultReach) + Math.max(0, grown) + (this.modifiers?.totals?.reach ?? 0);
    this.hands = {
      max: Math.max(0, (species?.system.hands ?? SAGA.defaultHands) + bonus("hands")),
      used: inHand.reduce((sum, item) => sum + handsFor(item), 0),
      // (A weapon held in more than one hand: harder to knock away.)
      twoHanded: inHand.some(item => (item.type === "weapon") && (handsFor(item) > 1))
    };
// Only heroic characters catch a second wind unaided; an NPC, or one with nothing but nonheroic levels, needs a feat or talent that grants one.
    // Optional rule: each of those is 1 + class bonus to Fortitude + Constitution modifier second winds (at least 1).
    const windBase = SAGA.options?.multipleSecondWinds
      ? Math.max(1, 1 + (this.defenses.fortitude.classBonus ?? 0) + (this.noConstitution ? 0 : this.abilities.con.mod)) : 1;
    this.secondWind.max = windBase * ((((this.parent?.type === "npc") || (this.hasClasses && !this.heroicLevel)) ? 0 : 1) + bonus("secondWind"));
    // Hit points from feats and talents (Toughness: 1 per level).
    // A big droid has extra hit points for its size.
    // Hardened systems multiply what its size gives to hit points and to damage threshold.
    this.droidHardened = hardened;
    const bonusHp = bonus("hp") + (this.hasDroidSystems ? (SAGA.droidSizes[this.size]?.hp ?? 0) * hardened : 0);
    this.hp.fromFeats = bonusHp;
    // With a level history, maximum hit points are the sum of each level's hit points, plus the
    // Constitution modifier per level (it applies retroactively), plus any typed extra.
    if ( this.hasProgression ) {
      const total = prog.hpWith(this.noConstitution ? 0 : mod("con"));
      this.hp.fromLevels = prog.hp;
      this.hp.fromCon = total - prog.hp;
      this.hp.max = Math.max(0, total + this.hp.bonus + bonusHp);
    }

    // A follower's hit points: 10 and its leader's heroic level, and what its feats add.
    if ( this.isFollower ) this.hp.max = Math.max(1, 10 + this.heroicLevel + this.hp.bonus + bonusHp);

    // How many Force powers the character may have in their suite (Force Training).
    this.forcePowersAllowed = bonus("forcePowers");
    // (Round 9, U) ... of which so many hold only powers of one descriptor (Telekinetic Prodigy: "forcePowers.telekinetic").
    this.forcePowersTied = Object.fromEntries(SAGA.forceDescriptors.map(d => [d, bonus(`forcePowers.${d}`)]).filter(([, n]) => n > 0));

    // Weapon groups the character is proficient with: the choice of every feat with that rule.
    this.weaponProficiencies = new Set(choicesOf("weaponProficiency"));
    for ( const group of [...this.weaponProficiencies] ) for ( const inner of (SAGA.proficiencyIncludes?.[group] ?? []) ) this.weaponProficiencies.add(inner);
    if ( species?.system.variants?.length && !speciesVariant && !mods.pending.includes(species.name) ) mods.pending.push(species.name);
    // Feats that still need their skill or weapon group chosen before they can do anything.
    for ( const item of (itemTypes.feat ?? []) ) {
      const r = item.system.rules;
      if ( (r?.has("skillFocus") && !item.system.chosenSkill) || (r?.has("weaponProficiency") && !item.system.weaponGroup?.trim()) ) {
        if ( !mods.pending.includes(item.name) ) mods.pending.push(item.name);
      }
    }
    if ( this.forcePoints.max !== null ) this.forcePoints.max += bonus(dailyFP ? "forcePointsDaily" : "forcePoints");
    if ( this.rules.has("noForcePoints") ) this.forcePoints.max = 0;

    // Worn armour: one suit at a time.
    // The suit worn. Pieces that are layered with other armor do not take its place: they give what
    // their own modifiers say.
    // (Armor that is not working, disabled by damage, gives nothing.)
    const wornArmor = (itemTypes.armor ?? []).filter(item => item.system.equipped && !item.system.broken);
    const wornSuit = wornArmor.find(item => !item.system.layered && !item.system.shieldRating) ?? wornArmor.find(item => !item.system.shieldRating);
    // A droid's built-in armor works like a suit that never slows it. It does not add to armor worn over it:
    // the better of the two counts.
    const systems = (this.hasDroidSystems || partsOf(this.parent).size) ? (itemTypes.droidSystem ?? []) : [];
    const plating = systems.filter(item => item.system.armorType).sort((a, b) => b.system.armorBonus - a.system.armorBonus)[0] ?? null;
    const builtIn = plating ? { id: plating.id, name: plating.name, system: { armorType: plating.system.armorType, reflex: plating.system.armorBonus,
      fortitude: 0, maxDex: plating.system.maxDex, attuned: false, noSpeedPenalty: true } } : null;
    const worn = (builtIn && (!wornSuit || (builtIn.system.reflex >= wornSuit.system.reflex))) ? builtIn : wornSuit;
    // Its speed is that of its locomotion system, for its size.
    const droidBase = droidSpeed(systems.filter(item => item.system.category === "locomotion").map(item => ({ speeds: item.system.speeds, active: item.system.active })), this.size);
    this.droidSpeed = droidBase;
    // An energy shield that is worn and switched on. It protects while it has something left in it.
    const shieldUp = [...wornArmor, ...systems].find(item => (item.system.shieldRating > 0) && item.system.active);
    this.shield = (shieldUp && (shieldUp.system.shieldCurrent > 0)) ? { item: shieldUp.id, name: shieldUp.name, rating: shieldUp.system.shieldCurrent, against: [...(shieldUp.system.shieldAgainst ?? [])] } : null;
    // A Shield Rating given by effects on the creature (a Force power's): those add up, and the better of this and
    // a worn shield is the one that stands.
    const warded = [...(this.parent.effects ?? [])].filter(e => !e.disabled && ((e.flags?.["saga-edition"]?.shieldNow ?? 0) > 0));
    const fromEffects = warded.reduce((sum, e) => sum + e.flags["saga-edition"].shieldNow, 0);
    if ( fromEffects > (this.shield?.rating ?? 0) ) this.shield = { effects: warded.map(e => e.id), name: warded[0].name, rating: fromEffects, against: [] };
    // Long Stride: 2 squares faster in light armour or none.
    const longStride = (this.rules.has("longStride") && (!worn || (worn.system.armorType === "light"))) ? 2 : 0;
    const armor = armorEffects({
      // Armour attuned to its wearer through the Force is 2 better, and 1 more forgiving of Dexterity.
      armor: worn ? {
        type: worn.system.armorType,
        reflex: worn.system.reflex + (attunedFor(worn, this.parent) ? 2 : 0),
        fortitude: worn.system.fortitude,
        maxDex: (worn.system.maxDex === null) ? null : worn.system.maxDex + (attunedFor(worn, this.parent) ? 1 : 0) + (this.modifiers?.totals?.["armor.maxDex"] ?? 0),
        noSpeedPenalty: !!worn.system.noSpeedPenalty
      } : null,
      // Proficiency by armour type, or with this one suit by name.
      proficiencies: (() => {
        // The choice of every feat with the armor proficiency rule: an armor type, or one suit by name.
        const types = new Set(choicesOf("armorProficiency"));
        if ( worn && types.has(worn.name.trim().toLowerCase()) ) types.add(worn.system.armorType);
        return types;
      })(),
      // A shield that is up brings its own limits, and trouble for a wearer not proficient with its type.
      shield: shieldUp ? { type: shieldUp.system.armorType, maxDex: shieldUp.system.maxDex, // A droid's own shield generator is part of it: no proficiency is asked.
        proficient: (shieldUp.type === "droidSystem") || proficientIn(shieldUp), unskilled: SAGA.shieldUnskilled } : null,
      rules: this.rules,
      // (Worn without proficiency, its check penalty taken as that of armor so many steps lighter.)
      lighter: this.modifiers?.totals?.["armorCheck.step"] ?? 0,
      // (Round 9, U: ... and halved while no fight is on, for armor that says so: "armorCheck.half".)
      halved: ((this.modifiers?.totals?.["armorCheck.half"] ?? 0) > 0) && !globalThis.game?.combats?.some(c => c.started && c.combatants.some(x => x.actorId === this.parent?.id)),
      level: this.heroicLevel,
      dexMod: mod("dex"),
      speed: (droidBase ?? this.speed) + bonus("speed") + longStride
    });
    this.armor = { ...armor, name: worn?.name ?? "", id: worn?.id ?? null };
    // What is borne, against what Strength and size allow: weapons, armor and equipment not dropped.
    const borne = [...(itemTypes.weapon ?? []), ...(itemTypes.armor ?? []), ...(itemTypes.equipment ?? [])].map(item => item.system);
    this.load = carryLoad({ str: this.abilities.str.value, weight: weightOf(borne, SAGA.carry.drag[this.parent?.flags?.["saga-edition"]?.dragOn] ?? SAGA.carry.drag[SAGA.carry.dragOn]), size: (SAGA.carry.size[carrySize(this.size, this.parent?.items ?? [], SAGA.carry.size)] ?? 1) * (gravity?.carry ?? 1) * carryTimes, own: this.loadOwn }, SAGA.carry);
    const load = this.load;
    // Running covers four times speed, three in heavy armor.
    // Far down the condition track a creature moves at half speed.
    // A heavy load slows as slowing armor does, and no further if the armor already has. Overloaded, a
    // creature staggers a square a round.
    const before = (droidBase ?? this.speed) + bonus("speed") + longStride;
    const laden = load.overloaded ? SAGA.carry.overloadedSpeed : (load.heavy && !armor.slowed) ? Math.floor(before * SAGA.carry.speed) : armor.speed;
    const halved = !!step.halfSpeed || ((this.modifiers?.totals?.["halfSpeed"] ?? 0) > 0);
    const paced = load.overloaded ? laden : halved ? Math.max(1, Math.floor(laden / 2)) : laden;
    // (Gravity makes every speed faster or slower: a quarter more, a quarter less, never under 1.)
    // (And something on it may keep it to so many squares, whatever its speed.)
    const cap = this.modifiers?.totals?.["speed.cap"] ?? 0, drawn = gravity ? Math.max(1, Math.floor(paced * gravity.speed)) : paced, pulled = (cap > 0) ? Math.min(drawn, cap) : drawn;
    this.movement = { base: this.speed, full: before, total: pulled, halved, laden: load.heavy && (paced < armor.speed),
      run: (load.overloaded ? pulled : pulled * ((armor.type === "heavy") || load.heavy ? SAGA.runMultiplier.heavy : SAGA.runMultiplier.normal + (this.rules?.has("sprint") ? 1 : 0))) * Math.max(1, this.modifiers?.totals?.["run.times"] || 1) };
    // Speeds of other kinds: the best it has of each, and whatever adds to one it has.
    this.movement.modes = Object.fromEntries(SAGA.speedModes.map(mode => { const best = Math.max(0, bonus(`moves.${mode}`), ...(this.speeds ?? []).filter(s => s.mode === mode).map(s => s.squares)); return [mode, best ? Math.max(1, Math.floor((best + bonus(`moves.${mode}More`)) * (gravity?.speed ?? 1))) : 0]; }).filter(([, n]) => n > 0));
    // In zero gravity a creature flies at its speed, or its own flying speed if that is better.
    if ( gravity?.fly ) this.movement.modes.fly = Math.max(this.movement.modes.fly ?? 0, pulled);

    d.reflex.armor = armor.worn ? armor.armorBonus : 0;
    // A suit's own condition track weighs on its wearer's Reflex Defense alone, added to the wearer's own (itemtargets.mjs).
    d.reflex.suit = suitPenalty(wornSuit);
    d.reflex.suitName = d.reflex.suit ? wornSuit.name : "";
    // (Something on it may strip its equipment of what it gives Fortitude Defense.)
    if ( (this.modifiers?.totals?.["equipment.noFortitude"] ?? 0) > 0 ) armor.fortEquipment = 0;
    d.fortitude.armor = armor.fortEquipment;
    // Flat-footed: no Dexterity bonus to Reflex Defense (a penalty still counts).
    this.flatFooted = !!this.parent?.statuses?.has("flatFooted");
    // Helpless (unconscious): Reflex as with a Dexterity of 0, and Will as with a Wisdom of 0.
    // Overloaded, as flat-footed, a creature has no Dexterity bonus to Reflex Defense.
    const dexToReflex = this.helpless ? -5 : (((this.flatFooted && !this.rules?.has("uncannyDodge")) || load.overloaded || this.rules?.has("noDexterity") || (this.rules?.has("climbing") && !this.rules.has("keepsDexClimbing"))) ? Math.min(0, armor.dexToReflex) : armor.dexToReflex);
    // The Dexterity bonus now counted: what an attacker the creature is unaware of takes away.
    d.reflex.dexBonus = Math.max(0, dexToReflex);
    d.reflex.total = 10 + armor.reflexBase + dexToReflex + (armor.shieldReflex ?? 0) + d.reflex.classBonus + d.reflex.naturalArmor
      + size.reflex + d.reflex.misc + bonus("defense.reflex") + this.conditionPenalty + d.reflex.suit;
    d.fortitude.total = 10 + this.heroicLevel + mod(fortAbility) + d.fortitude.classBonus + armor.fortEquipment
      + d.fortitude.misc + bonus("defense.fortitude") + this.conditionPenalty;
    d.will.total = 10 + this.heroicLevel + (this.helpless ? -5 : mod("wis")) + d.will.classBonus + d.will.misc + bonus("defense.will")
      + (this.implants.untrained ? -2 : 0)
      // (Under something that doubles the track's penalty to Will Defense: the rule "trackDoublesWill".)
      + (this.conditionPenalty * (this.rules?.has("trackDoublesWill") ? 2 : 1));

    // Damage threshold is Fortitude Defence plus size, before the condition penalty.
    // It follows Fortitude Defense down the condition track.
    this.threshold.total = (this.rules?.has("willThreshold") ? Math.max(d.fortitude.total, d.will.total) : d.fortitude.total) + (size.threshold * (this.droidHardened ?? 1)) + this.threshold.misc
      + bonus("threshold");

    const focusSkills = new Set((itemTypes.feat ?? []).filter(item => item.system.rules?.has("skillFocus") && item.system.chosenSkill)
      .map(item => item.system.chosenSkill));
    // So does any feat with that rule held by name with its skill in brackets, such as "Skill Focus (Stealth)" from a species.
    const skillKeys = new Map(Object.keys(SAGA.skills).map(key => [key.toLowerCase(), key]));
    for ( const choice of choicesOf("skillFocus") ) {
      const key = skillKeys.get(choice.replace(/[^a-z]/g, ""));
      // (Held by name, it counts only while that skill is trained.)
      if ( key && trainedIn(key) ) focusSkills.add(key);
    }
    // Skills an item grants are trained whatever the checkbox says, and cost no pick.
    const types = this.parent?.itemTypes ?? {};
    const granters = [...(types.species ?? []), ...(types.feat ?? []), ...(types.talent ?? []), ...moldFor("skill")];
    const granted = new Set([...granters, ...this.namedFeats].flatMap(item => [...(item.system.grantedSkills ?? [])]));
    // One lent for a while: training in it, or for one trained already, Skill Focus.
    for ( const key of lentSkills ) if ( granted.has(key) || this.skills[key]?.trained ) focusSkills.add(key); else granted.add(key);

    // A trained skill given up for another, while that is on: the new one is used untrained.
    const swaps = (types.feat ?? []).filter(i => i.system.rules?.has("skillSwap") && i.system.active && i.system.chosenSkill && i.system.givesUpSkill).map(i => ({ lost: i.system.givesUpSkill, got: i.system.chosenSkill }));
    for ( const [key, skill] of Object.entries(this.skills) ) {
      skill.ability = SAGA.skills[key];
      skill.classSkill = classSkills.has(key);
      skill.granted = granted.has(key);
      skill.picked = skill.trained; // what the player ticked, before anything granted it
      // Skill Focus taken as a feat for this skill sets the focus, whatever the checkbox says.
      skill.focusGranted = focusSkills.has(key);
      if ( skill.focusGranted ) skill.focus = true;
      if ( skill.granted ) skill.trained = true;
      skill.swappedIn = swaps.some(s => s.got === key);
      if ( swaps.some(s => s.lost === key) ) { skill.trained = false; skill.focus = false; skill.swappedOut = true; } else skill.swappedOut = false;
      skill.total = this.halfLevel + mod(skill.ability)
        + (skill.trained ? SAGA.trainedBonus : (untrainedBonus.get(key) ?? 0))
        + (skill.focus ? SAGA.skillFocusBonus : 0)
        + skill.misc + this.conditionPenalty
        + (ARMOR_CHECK_SKILLS.includes(key) ? armor.checkPenalty : 0)
        + ((load.heavy && SAGA.carry.skills.includes(key)) ? SAGA.carry.skillPenalty : 0)
        + ((key === "stealth") ? (size.stealth ?? 0) : 0)
        + bonus(`skill.${key}`) + bonus("skill.all");
    }

    this.skills.useTheForce.total += this.implants.forcePenalty;

    // A talent may let one skill's modifier stand in for another's; the better of the two is used.
    // It can be switched off for each skill (the sheet's settings): then the skill is rolled as itself.
    this.standIns = [];
    this.useStandIns = [];
    for ( const sub of mods.substitutions ) {
      // For one use of the skill alone: looked at when that use is rolled.
      // (Or only untrained, in some case, or so often: looked at when the skill is rolled.)
      if ( sub.use || sub.untrained || sub.per || sub.asks || sub.when?.length || sub.unless?.length ) { this.useStandIns.push(sub); continue; }
      const to = this.skills[sub.skill];
      const from = this.skills[sub.from];
      if ( !to || !from ) continue;
      const off = !!this.plainSkills?.has(sub.skill);
      this.standIns.push({ ...sub, off });
      if ( !off && (from.total > to.total) ) Object.assign(to, { total: from.total, via: sub.from, viaKeeps: !!sub.keeps });
    }

    // How many skills the character may pick as trained: the first class's number plus Intelligence
    // (at least 1), plus whatever species and feats add. Only the first class counts, so it needs a history.
    const firstClass = prog.rows[0]?.cls;
    const sources = [];
    if ( firstClass ) {
      sources.push({ label: firstClass.name, value: firstClass.system.trainedSkills });
      const fromInt = Math.max(1, firstClass.system.trainedSkills + mod("int")) - firstClass.system.trainedSkills;
      sources.push({ ability: "int", value: fromInt });
      for ( const item of [...(types.species ?? []), ...(types.feat ?? []), ...this.namedFeats] ) {
        if ( item.system.bonusTrainedSkills ) sources.push({ label: item.name, value: item.system.bonusTrainedSkills });
      }
    }
    const skillList = Object.values(this.skills);
    this.trainedSkills = {
      // A skill the player trained and a talent later granted still uses up its pick: nothing is refunded.
      picked: skillList.filter(skill => skill.picked).length,
      granted: skillList.filter(skill => skill.granted && !skill.picked).length,
      allowed: firstClass ? sources.reduce((sum, source) => sum + source.value, 0) : null,
      sources
    };

    // Experience: what the next level costs, and whether the character has earned it.
    const nextLevel = this.level + 1;
    // (An apprentice goes no further before its trials.)
    const waits = !!masterOf(this.parent) && (this.level >= SAGA.apprentice.knightAt);
    this.experience = {
      waits,
      next: nextLevel <= MAX_LEVEL ? xpForLevel(nextLevel) : null,
      ready: !waits && (nextLevel <= MAX_LEVEL) && (this.xp >= xpForLevel(nextLevel))
    };

    plainPowers(this.parent);

    this.damage = {
      melee: Math.floor(this.damageLevel / 2) + mod("str") + bonus("damage.melee"),
      ranged: Math.floor(this.damageLevel / 2) + bonus("damage.ranged"),
      // Ataru: Dexterity may replace Strength on lightsaber damage.
      lightsaber: Math.floor(this.damageLevel / 2) + Math.max(mod("str"), this.rules.has("ataru") ? mod("dex") : -Infinity)
        + bonus("damage.melee")
    };
    this.attack = {
      melee: this.bab + mod("str") + this.conditionPenalty + armor.checkPenalty + bonus("attack.melee"),
      ranged: this.bab + mod("dex") + this.conditionPenalty + armor.checkPenalty + bonus("attack.ranged")
    };
    // No creature, but what stands for a wall that is targeted (module/objects.mjs): a thing's Reflex Defense.
    if ( this.parent?.token?.flags?.["saga-edition"]?.thing ) thingFigures(this, this.parent.token.flags["saga-edition"].thing.kind, this.parent.token.flags["saga-edition"].thing);
  }
}
