import { sheetView } from "../organizations.mjs";
import { dayWord } from "../calendar.mjs";
import { powerMix } from "../mindfields.mjs";
import { ScrollingSheet } from "./scrolling.mjs";
import { SAGA, hpMode } from "../config.mjs";
import { rollModifiers, actionFor } from "../modifiers.mjs";
import { useEffect, refreshUses, spendItemUse, endSpan, usesOf, usedUp, giveBackUses } from "../effects.mjs";
import { mountUp, ridingContext } from "../riding.mjs";
import { goodsContext, takeGoods, classPicks, choosePick, unpick } from "../features.mjs";
import { grappleContext, grab, grapple, breakGrab, release } from "../grapple.mjs";
import { noPower, newCell, useCharge, poweredContext } from "../running.mjs";
import { openDowntime, downtimeOn, stateNow } from "../downtime.mjs";
import { rollCheck, rollWeaponAttack, rollWeaponDamage, weaponNumbers, promptCheck, unarmedStrike } from "../rolls.mjs";
import { objectNote } from "../itemtargets.mjs";
import { catchSecondWind } from "../damage.mjs";
import { browseCompendium } from "../browse.mjs";
import { onLevelsCompleted, useForcePoint } from "../forcepoints.mjs";
import { takeAction, takeFreeAction, toggleSlot, turnContext } from "../turn.mjs";
import { recover, tryToWake, restEightHours, rechargeShield, rechargeable } from "../recovery.mjs";
import { carryAction, drawOf, inFight } from "../turn.mjs";
import { onDistracted } from "../threat.mjs";
import { delay, actNow, ready, takeReadied, waitingContext } from "../waiting.mjs";
import { toggleProne, toggleSqueeze, movementSkill } from "../conditions.mjs";
import { reload, toggleStock, countsShots, tracksAmmo, ammoView } from "../ammo.mjs";
import { modeView, switchMode } from "../firemode.mjs";
import { borrowContext, borrowAct } from "../temptation.mjs";
import { holocronContext, holocronAct, mayLearn } from "../holocron.mjs";
import { practiceContext, openSaber, growCrystal, finishWork, abandonWork } from "../practice.mjs";
import { bladeView, switchBlade, attune, mayAttune, inherits, crystalIn } from "../blades.mjs";
import { leaveHeirloom } from "../heirloom.mjs";
import { openLedger, ledgerContext, changeCredits } from "../ledger.mjs";
import { splitChoice } from "../registry.mjs";
import { installPart, bodyContext, reopenPart } from "../implants.mjs";
import { aboardContext, crewAct, shipOrder } from "../vehicle.mjs";
import { upgradesContext, fitUpgrade, gainSlot } from "../upgrades.mjs";
import { prestigeUnmet, prestigeWho } from "../prestige.mjs";
import { openUsePanel, rollUse, shortcutsFor, findUse } from "../skilluse.mjs";
import { lyingIn, fullWeight, noRoomIn, headClash } from "../carry.mjs";
import { siteText } from "../darksite.mjs";
import { openWorkshop, namesOf } from "../workshop.mjs";
import { stepCount, liesIn, handOver } from "../stacks.mjs";
import { OBJECTS } from "../loot-rules.mjs";
import { lentPower, performRegimen, useSecret, mayJoinTradition, regimenContext, usePower, traditionWarning } from "../force.mjs";
import { unleashedContext, useUnleashed } from "../unleashed.mjs";
import { followersContext, followerAct } from "../followers.mjs";
import { droidsContext, droidAct, openProtocol } from "../protocol.mjs";
import { picksView } from "../talentpicks.mjs";
import { traitView } from "../techtraits.mjs";
import { exampleView } from "../example.mjs";
import { commanderOf } from "../leading.mjs";
import { apprenticesContext, apprenticeAct } from "../apprentice.mjs";
import { parseNeeds } from "../worngear.mjs";
import { onlyWay, isDroid, partsOf, partCategories, droidContext, repairDroid, toggleShutDown, rechargeDroid, fitDroidSystem, maintenanceCheck, countRunning } from "../droid.mjs";
import { languageContext, addLanguage, toggleHeard, removeLanguage, translate, forgetTranslated } from "../languages.mjs";
import { destinyContext, grantDestinyBonus, applyDestinyPenalty, fulfilDestiny, spendDestinyPoint, mayTakeDestiny, nobleSacrifice, offerVengeance } from "../destiny.mjs";
import { weaponHandling } from "../range.mjs";
import { senseLabels } from "../senses.mjs";
import { immunityLabels } from "../immunity.mjs";
import { buildProgression, progressionView, seedProgression, xpForLevel, historyViolation, droppedChoices, chosenIds, openPlaces, whoAtLevel, keptRoll, rollsLeft, ITEM_CHOICES } from "../progression.mjs";
import { NEED_INDEX, needsOf, needsUnmet, needWords, needsWho, mayGoOn, hasRoom } from "../needs.mjs";
import { unlicensed } from "../loot-rules.mjs";

const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ActorSheetV2 } = foundry.applications.sheets;

const part = name => `systems/saga-edition/templates/actor/${name}.hbs`;
const signed = n => (n >= 0 ? `+${n}` : `${n}`);

/** Items whose effects may have a price that is asked for as they are used. (A Force power's or technique's is a choice in the power's dialog.) */
const PAID_ON_USE = new Set(["talent", "feat", "class", "species"]);

/**
 * The character sheet. A header that never scrolls away holds what a player checks every turn
 * (hit points, condition, defences, Force points); everything else lives in tabs.
 */
export class SagaActorSheet extends ScrollingSheet(HandlebarsApplicationMixin(ActorSheetV2)) {
  static DEFAULT_OPTIONS = {
    classes: ["saga", "sheet", "actor", "themed", "theme-dark"],
    position: { width: 1000, height: 1100 },
    window: { resizable: true },
    form: { submitOnChange: true },
    actions: {
      showPortrait: SagaActorSheet.#showPortrait,
      openOrganization: async function() { (await import("../organization-window.mjs")).openOrganizations({ id: sheetView(this.document)?.id, tab: "members" }); },
      rollSkill: SagaActorSheet.#rollSkill,
      skillUses: SagaActorSheet.#skillUses,
      rollAbility: SagaActorSheet.#rollAbility,
      rollAttack: SagaActorSheet.#rollAttack,
      rollUnarmedDamage: SagaActorSheet.#rollUnarmedDamage,
      rollWeaponAttack: SagaActorSheet.#rollWeaponAttack,
      rollWeaponDamage: SagaActorSheet.#rollWeaponDamage,
      setCondition: SagaActorSheet.#setCondition,
      clearAttitude: SagaActorSheet.#clearAttitude,
      toggleItem: SagaActorSheet.#toggleItem,
      toggleSpent: SagaActorSheet.#toggleSpent,
      toggleWorn: SagaActorSheet.#toggleWorn,
      toggleUsed: SagaActorSheet.#toggleUsed,
      useEffect: SagaActorSheet.#useEffect,
      rollUse: SagaActorSheet.#rollUse,
      toggleStandIn: SagaActorSheet.#toggleStandIn,
      useHazard: SagaActorSheet.#useHazard,
      useOwnedHazard: SagaActorSheet.#useOwnedHazard,
      pickBackgroundSkill: SagaActorSheet.#pickBackgroundSkill,
      grab: SagaActorSheet.#grab,
      mountUp: SagaActorSheet.#mountUp,
      classGoods: SagaActorSheet.#classGoods,
      classPick: SagaActorSheet.#classPick,
      classUnpick: SagaActorSheet.#classUnpick,
      pickTalents: async function(event, target) { const item = this.actor.items.get(target.closest("[data-item-id]").dataset.itemId); return (await import("../talentpicks.mjs")).pickTalents(this.actor, item); },
      unpickTalent: async function(event, target) { const item = this.actor.items.get(target.closest("[data-item-id]").dataset.itemId); return (await import("../talentpicks.mjs")).unpickTalent(item, target.dataset.name); },
      switchTrait: async function(event, target) { const item = this.actor.items.get(target.closest("[data-item-id]").dataset.itemId); return (await import("../techtraits.mjs")).switchTrait(this.actor, item); },
      chooseExample: async function(event, target) { const item = this.actor.items.get(target.closest("[data-item-id]").dataset.itemId); return (await import("../example.mjs")).chooseExample(this.actor, item); },
      grapple: SagaActorSheet.#grapple,
      breakGrab: SagaActorSheet.#breakGrab,
      releaseHold: SagaActorSheet.#releaseHold,
      addLanguage: SagaActorSheet.#addLanguage,
      removeLanguage: SagaActorSheet.#removeLanguage,
      toggleHeard: SagaActorSheet.#toggleHeard,
      translateLanguage: SagaActorSheet.#translateLanguage,
      forgetTranslated: SagaActorSheet.#forgetTranslated,
      resetAbility: SagaActorSheet.#resetAbility,
      addSpeed: SagaActorSheet.#addSpeed,
      removeSpeed: SagaActorSheet.#removeSpeed,
      newCell: SagaActorSheet.#newCell,
      addSense: SagaActorSheet.#addSense,
      removeSense: SagaActorSheet.#removeSense,
      addImmunity: SagaActorSheet.#addImmunity,
      removeImmunity: SagaActorSheet.#removeImmunity,
      useCharge: SagaActorSheet.#useCharge,
      followerDo: SagaActorSheet.#followerDo,
      droidDo: SagaActorSheet.#droidDo,
      openProtocol: SagaActorSheet.#openProtocol,
      openCommander: SagaActorSheet.#openCommander,
      apprenticeDo: SagaActorSheet.#apprenticeDo,
      openDowntime: () => openDowntime(),
      secondWind: SagaActorSheet.#secondWind,
      removeEffect: SagaActorSheet.#removeEffect,
      toggleGrip: SagaActorSheet.#toggleGrip,
      toggleActive: SagaActorSheet.#toggleActive,
      resetUses: SagaActorSheet.#resetUses,
      regainAll: SagaActorSheet.#regainAll,
      gainLevel: SagaActorSheet.#gainLevelAction,
      removeLevel: SagaActorSheet.#removeLevel,
      moveLevel: SagaActorSheet.#moveLevel,
      rollLevelHp: SagaActorSheet.#rollLevelHp,
      rollPurse: SagaActorSheet.#rollPurse,
      openGivenFeat: SagaActorSheet.#openGivenFeat,
      lockLevel: SagaActorSheet.#lockLevel,
      unlockLevel: SagaActorSheet.#unlockLevel,
      seedProgression: SagaActorSheet.#seedProgressionAction,
      createItem: SagaActorSheet.#createItem,
      browseItems: SagaActorSheet.#browseItems,
      useForcePoint: SagaActorSheet.#useForcePoint,
      toggleTurnSlot: SagaActorSheet.#toggleTurnSlot,
      recover: SagaActorSheet.#recover,
      delay: SagaActorSheet.#delay,
      actNow: SagaActorSheet.#actNow,
      ready: SagaActorSheet.#ready,
      takeReadied: SagaActorSheet.#takeReadied,
      toggleProne: SagaActorSheet.#toggleProne,
      toggleSqueeze: SagaActorSheet.#toggleSqueeze,
      rechargeShield: SagaActorSheet.#rechargeShield,
      reloadWeapon: SagaActorSheet.#reloadWeapon,
      repairDroid: SagaActorSheet.#repairDroid,
      toggleShutDown: SagaActorSheet.#toggleShutDown,
      rechargeDroid: SagaActorSheet.#rechargeDroid,
      fitDroid: SagaActorSheet.#fitDroid,
      maintainDroid: SagaActorSheet.#maintainDroid,
      pickDroidBuilder: SagaActorSheet.#pickDroidBuilder,
      countRunning: SagaActorSheet.#countRunning,
      reopenPart: SagaActorSheet.#reopenPart,
      crewAct: SagaActorSheet.#crewAct,
      shipOrder: SagaActorSheet.#shipOrder,
      performRegimen: SagaActorSheet.#performRegimen,
      useSecret: SagaActorSheet.#useSecret,
      useUnleashed: SagaActorSheet.#useUnleashed,
      usePower: SagaActorSheet.#usePower,
      maintainPower: SagaActorSheet.#maintainPower,
      gainSlot: SagaActorSheet.#gainSlot,
      openVehicle: SagaActorSheet.#openVehicle,
      toggleStock: SagaActorSheet.#toggleStock,
      switchBlade: SagaActorSheet.#switchBlade,
      attuneBlade: SagaActorSheet.#attuneBlade,
      destinyHeirloom: SagaActorSheet.#destinyHeirloom,
      buildSaber: SagaActorSheet.#buildSaber,
      growCrystal: SagaActorSheet.#growCrystal,
      finishWork: SagaActorSheet.#finishWork,
      abandonWork: SagaActorSheet.#abandonWork,
      holocronDo: SagaActorSheet.#holocronDo,
      borrowDo: SagaActorSheet.#borrowDo,
      tryToWake: SagaActorSheet.#tryToWake,
      endPersistent: SagaActorSheet.#endPersistent,
      rest: SagaActorSheet.#rest,
      freeAction: SagaActorSheet.#freeAction,
      spendDestinyPoint: SagaActorSheet.#spendDestinyPoint,
      destinyBonus: SagaActorSheet.#destinyBonus,
      destinyPenalty: SagaActorSheet.#destinyPenalty,
      destinyFulfil: SagaActorSheet.#destinyFulfil,
      destinySacrifice: SagaActorSheet.#destinySacrifice,
      destinyVengeance: SagaActorSheet.#destinyVengeance,
      editItem: SagaActorSheet.#editItem,
      openWorkshop: SagaActorSheet.#openWorkshop,
      stackStep: SagaActorSheet.#stackStep,
      setMode: SagaActorSheet.#setMode,
      openLedger: SagaActorSheet.#openLedger,
      deleteItem: SagaActorSheet.#deleteItem
    }
  };

  static PARTS = {
    header: { template: part("header") },
    tabs: { template: "templates/generic/tab-navigation.hbs" },
    core: { template: part("core"), scrollable: [""] },
    force: { template: part("force"), scrollable: [""] },
    gear: { template: part("gear"), scrollable: [""] },
    crafting: { template: part("crafting"), scrollable: [""] },
    talents: { template: part("talents"), scrollable: [""] },
    feats: { template: part("feats"), scrollable: [""] },
    followers: { template: part("followers"), scrollable: [""] },
    classes: { template: part("classes"), scrollable: [""] },
    droid: { template: part("droid"), scrollable: [""] },
    starship: { template: part("starship"), scrollable: [""] },
    destiny: { template: part("destiny"), scrollable: [""] },
    notes: { template: part("notes"), scrollable: [""] },
    settings: { template: part("settings"), scrollable: [""] }
  };

  /** Ordered by how often a player reaches for each during play. */
  static TABS = {
    primary: {
      initial: "core",
      labelPrefix: "SAGA.Tab",
      tabs: [
        { id: "core", icon: "fa-solid fa-crosshairs" },
        { id: "force", icon: "fa-solid fa-hand-sparkles" },
        { id: "gear", icon: "fa-solid fa-toolbox" },
        { id: "crafting", icon: "fa-solid fa-screwdriver-wrench" },
        { id: "talents", icon: "fa-solid fa-diagram-project" },
        { id: "feats", icon: "fa-solid fa-medal" },
        { id: "followers", icon: "fa-solid fa-people-group" },
        { id: "classes", icon: "fa-solid fa-layer-group" },
        { id: "droid", icon: "fa-solid fa-robot" },
        { id: "starship", icon: "fa-solid fa-shuttle-space" },
        { id: "destiny", icon: "fa-solid fa-star" },
        { id: "notes", icon: "fa-solid fa-book-open" },
        { id: "settings", icon: "fa-solid fa-gear", label: "", cssClass: "settings" }
      ]
    }
  };

  /** Someone allowed only a limited view sees a smaller window: the picture, the name and the description. */
  _initializeApplicationOptions(options) {
    options = super._initializeApplicationOptions(options);
    if ( options.document?.limited ) {
      options.position = { ...options.position, width: 720, height: "auto" };
      options.classes = [...options.classes, "limited"];
    }
    return options;
  }

  /** @override */
  _configureRenderParts(options) {
    if ( this.actor.limited ) return { limited: { template: part("limited") } };
    return super._configureRenderParts(options);
  }

  /** The picture, full size. */
  static #showPortrait() {
    const ImagePopout = foundry.applications.apps.ImagePopout;
    return new ImagePopout({ src: this.actor.img, uuid: this.actor.uuid, window: { title: this.actor.name } }).render({ force: true });
  }

  /** Items whose description is opened inline. Kept per sheet, not saved. */
  #expanded = new Set();

  /* -------------------------------------------- */
  /*  Rendering                                   */
  /* -------------------------------------------- */

  /** The Droid tab only exists for characters with droid systems switched on. */
  _prepareTabs(group) {
    const tabs = super._prepareTabs(group);
    if ( tabs.settings ) tabs.settings.tooltip = game.i18n.localize("SAGA.Tab.settings");
    // Destinies are a rule a world may leave out: with it goes their tab.
    if ( (group === "primary") && (SAGA.options?.destinies === false) && tabs.destiny ) {
      delete tabs.destiny;
      if ( this.tabGroups.primary === "destiny" ) { this.tabGroups.primary = "core"; Object.assign(tabs.core, { active: true, cssClass: "active" }); }
    }
    // Followers have a tab where there are any, or something that brings them.
    if ( (group === "primary") && tabs.followers && !followersContext(this.actor, weaponNumbers) && !apprenticesContext(this.actor) && !droidsContext(this.actor) ) {
      delete tabs.followers;
      if ( this.tabGroups.primary === "followers" ) { this.tabGroups.primary = "core"; Object.assign(tabs.core, { active: true, cssClass: "active" }); }
    }
    if ( (group === "primary") && !this.actor.system.hasDroidSystems && !partsOf(this.actor).size ) {
      delete tabs.droid;
      if ( this.tabGroups.primary === "droid" ) {
        this.tabGroups.primary = "core";
        Object.assign(tabs.core, { active: true, cssClass: "active" });
      }
    }
    return tabs;
  }

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const actor = this.actor;
    const system = actor.system;
    if ( actor.limited ) {
      const description = await foundry.applications.ux.TextEditor.implementation.enrichHTML(system.biography ?? "", { relativeTo: actor, secrets: false });
      const shownDetails = SAGA.bioDetails.map(key => ({ label: `SAGA.Bio.${key}`, value: ((key === "weight") && system.bodyWeight) ? `${system.bodyWeight} kg` : (system.details?.[key] ?? "").trim() })).filter(d => d.value);
      return Object.assign(context, { actor, description: description.trim(), shownDetails, species: system.speciesName ?? "" });
    }
    const rows = await this.#prepareItems();

    Object.assign(context, { actor, system, editable: this.isEditable, isGM: game.user.isGM });
    context.destiny = destinyContext(actor);
    context.unleashed = unleashedContext(actor);
    context.followers = followersContext(actor, weaponNumbers);
    context.apprentices = apprenticesContext(actor);
    context.commanded = droidsContext(actor);
    const commander = commanderOf(actor);
    context.commander = commander ? { name: commander.name, img: commander.img } : null;
    context.maySimplify = game.user.isGM && (!!SAGA.options?.simpleDroids || !!system.protocol?.on) && !!system.hasDroidSystems && !actor.pack && (actor.type !== "vehicle");
    context.destiniesOn = SAGA.options?.destinies !== false;
    context.grapple = grappleContext(actor);
    context.riding = ridingContext(actor);
    context.tongues = languageContext(actor);
    // The background, where that rule is in use: its relevant skills as a choice of so many.
    context.backgroundsOn = !!SAGA.options?.backgrounds;
    // One taken while the rule was in use is still listed, doing nothing, so that it can be removed.
    context.backgroundsIdle = context.backgroundsOn ? [] : (actor.itemTypes.background ?? []).map(item => ({ id: item.id, name: item.name }));
    context.backgrounds = !context.backgroundsOn ? [] : (actor.itemTypes.background ?? []).map(item => { const b = item.system, taken = [...b.chosen].filter(key => b.relevant.includes(key)).slice(0, b.picks);
      return { id: item.id, name: item.name, category: game.i18n.localize(`SAGA.Background.categories.${b.category}`), picks: b.picks, left: Math.max(0, b.picks - taken.length), language: b.language, untrainedBonus: b.untrainedBonus,
        skills: b.relevant.map(key => ({ key, label: game.i18n.localize(`SAGA.Skill.${key}`), on: taken.includes(key) })) }; });
    context.turn = turnContext(actor);
    context.droid = droidContext(actor);
    context.body = bodyContext(actor);
    context.aboard = aboardContext(actor);
    context.droidFit = Object.fromEntries(Object.entries(SAGA.droidFit).map(([category, steps]) => [category, steps.map(s => ({ ...s, label: game.i18n.localize(`SAGA.Skill.${s.skill}`) }))]));
    context.droidInstall = Object.fromEntries(SAGA.droidSystemCategories.map(category => [category, game.i18n.localize(`SAGA.Droid.install.${category}`)]));
    context.waiting = waitingContext(actor);
    const shield = rechargeable(actor);
    // A Shield Rating that effects give (a Force power): shown, with nothing to recharge.
    context.effectShield = actor.system.shield?.effects ? { name: actor.system.shield.name, rating: actor.system.shield.rating } : null;
    context.recharge = shield ? { name: shield.name, current: shield.system.shieldCurrent, rating: shield.system.shieldRating } : null;
    context.conditions = {
      prone: actor.statuses.has("prone"), squeezing: actor.statuses.has("squeezing"), immobilized: actor.statuses.has("immobilized"),
      canSqueeze: Object.keys(SAGA.sizes).indexOf(system.size) >= Object.keys(SAGA.sizes).indexOf("large")
    };

    // Header
    context.hpPercent = system.hp.max > 0
      ? Math.clamp(Math.round((system.hp.value / system.hp.max) * 100), 0, 100) : 0;
    context.conditionSteps = SAGA.conditionTrack.map((step, index) => ({
      index,
      label: `SAGA.Condition.${index}`,
      active: index === system.condition,
      passed: index < system.condition
    }));
    context.conditionEffect = system.helpless
      ? game.i18n.localize("SAGA.Condition.effectHelpless")
      : system.conditionPenalty
        ? game.i18n.format("SAGA.Condition.effect", { penalty: system.conditionPenalty })
        : game.i18n.localize("SAGA.Condition.effectNone");
    context.sizes = Object.fromEntries(Object.entries(SAGA.sizes).map(([key, size]) => [key, size.label]));
    context.defenses = ["reflex", "fortitude", "will"].map(key => ({
      key, label: `SAGA.Defense.${key}`, isReflex: key === "reflex", ...system.defenses[key]
    }));
    // What the worn armour is doing, in plain words.
    const worn = system.armor;
    context.armorNotes = [];
    if ( worn.worn ) {
      const t = (key, data) => game.i18n.format(`SAGA.Armor.${key}`, data);
      context.armorNotes.push({
        text: t("wearing", { name: worn.name, type: game.i18n.localize(`SAGA.ArmorType.${worn.type}`) })
          + " " + t(`uses.${worn.reflexUses}`, { bonus: signed(worn.armorBonus) })
      });
      if ( worn.dexCapped ) context.armorNotes.push({ text: t("dexCapped", { max: signed(worn.maxDex) }) });
      if ( worn.slowed ) context.armorNotes.push({ text: t("slowed", { speed: worn.speed }) });
      if ( !worn.proficient ) context.armorNotes.push({ warn: true, text: t("notProficient", { penalty: worn.checkPenalty }) });
    }
    // (The suit's own condition track.)
    const suited = system.defenses.reflex;
    if ( suited.suit ) context.armorNotes.push({ warn: true, text: game.i18n.format("SAGA.Armor.condition", { name: suited.suitName, penalty: signed(suited.suit) }) });
    // Buffs and debuffs currently on the character.
    context.effects = actor.effects.filter(effect => effect.active).map(effect => ({
      id: effect.id,
      name: effect.name,
      img: effect.img,
      remaining: Number.isFinite(effect.duration.remaining) ? effect.duration.label : "",
      tooltip: [effect.description, ...(effect.flags?.["saga-edition"]?.modifiers ?? []).map(m => {
        const value = m.value ? `${m.value > 0 ? "+" : ""}${m.value} ` : "";
        return `${value}${m.type ? `${m.type} ` : ""}${m.target}${m.condition ? `: ${m.condition}` : ""}`;
      })].filter(Boolean).join("\n")
    }));
    context.secondWind = {
      left: Math.max(0, system.secondWind.max - system.secondWind.used),
      max: system.secondWind.max,
      ready: (system.secondWind.used < system.secondWind.max) && !system.secondWind.spent
        && (system.hp.value <= Math.floor(system.hp.max / 2))
    };
    context.movement = system.movement;
    context.speedBase = system._source.speed;
    context.quickRolls = ["initiative", "perception"].map(key => ({
      key, label: `SAGA.Skill.${key}`, total: signed(system.skills[key].total)
    }));

    // Core
    context.abilities = Object.entries(SAGA.abilities).map(([key, label]) => ({
      key,
      label,
      abbr: `SAGA.AbilityAbbr.${key}`,
      value: system.abilities[key].base,
      total: system.abilities[key].value,
      increase: (() => {
        // Level-up increases and the species modifier, shown beside the typed score.
        const extra = system.abilities[key].increase + (system.abilities[key].species ?? 0) + (system.abilities[key].gear ?? 0);
        return extra ? `${extra > 0 ? "+" : "\u2212"}${Math.abs(extra)}` : "";
      })(),
      mod: signed(system.abilities[key].mod),
      absent: system.noConstitution && (key === "con")
    }));
    context.skills = Object.entries(system.skills).map(([key, skill]) => ({
      key,
      label: `SAGA.Skill.${key}`,
      ability: `SAGA.AbilityAbbr.${skill.ability}`,
      classSkill: skill.classSkill,
      // Only class skills can be trained. A box already ticked stays usable so it can be cleared.
      cannotTrain: system.hasClasses && !skill.classSkill && !skill.picked,
      granted: skill.granted,
      trained: skill.trained,
      focus: skill.focus,
      focusGranted: skill.focusGranted,
      misc: skill.misc,
      total: signed(skill.total),
      via: skill.via ? game.i18n.localize(`SAGA.Skill.${skill.via}`) : "",
      notes: rollModifiers(system.modifiers.reminders, [`skill.${key}`, "skill.all"]).notes.join("\n")
    }));
    context.defenseNotes = ["reflex", "fortitude", "will"].flatMap(key =>
      rollModifiers(system.modifiers.reminders, [`defense.${key}`]).notes
        .map(note => `${game.i18n.localize(`SAGA.Defense.${key}`)} \u2013 ${note}`));
    context.defenseNotes.push(...rollModifiers(system.modifiers.reminders, ["damageTaken"]).notes
      .map(note => `${game.i18n.localize("SAGA.Damage.whenHit")} \u2013 ${note}`));
    context.speedNotes = rollModifiers(system.modifiers.reminders, ["speed"]).notes.join("\n");
    context.forcePointNotes = rollModifiers(system.modifiers.reminders, [SAGA.options?.dailyForcePoints ? "forcePointsDaily" : "forcePoints"]).notes.join("\n");
    // What still waits for a choice: a talent on the Talents tab, all the rest with the feats.
    const waits = system.modifiers.pending.map(name => { const item = actor.items.find(i => (i.name === name) && ["talent", "feat"].includes(i.type)) ?? actor.items.find(i => i.name === name); return { name, id: item?.id ?? "", talent: item?.type === "talent" }; });
    context.pendingTalents = waits.filter(w => w.talent);
    context.pendingFeats = waits.filter(w => !w.talent);
    context.givenFeats = await SagaActorSheet.#givenFeats(actor);
    const ts = system.trainedSkills;
    context.trainedSkills = {
      ...ts,
      hasAllowance: ts.allowed !== null,
      state: ts.allowed === null ? "" : ts.picked > ts.allowed ? "over" : ts.picked < ts.allowed ? "under" : "full",
      breakdown: ts.sources.map(source => {
        const label = source.ability ? game.i18n.localize(SAGA.abilities[source.ability]) : source.label;
        return `${label} ${signed(source.value)}`;
      }).join(", ")
    };
    context.attack = { melee: signed(system.attack.melee), ranged: signed(system.attack.ranged) };
    const fist = unarmedStrike(actor);
    context.unarmed = fist ? `${fist.system.damage} ${signed(weaponNumbers(actor, fist).damage)}` : "";
    // Shortcuts: the skill uses made in a fight, those of the Force, and whatever of the character's own is used in one.
    const signedNumber = n => `${n >= 0 ? "+" : "\u2212"}${Math.abs(n)}`;
    context.combatUses = shortcutsFor(actor, "combat").map(u => ({ ...u, bonus: signedNumber(u.total) }));
    context.forceUses = shortcutsFor(actor, "force").map(u => ({ ...u, bonus: signedNumber(u.total) }));
    const pressed = (effect, item) => !(effect.addTo || effect.alongside || effect.withItem || effect.snare || effect.atResult || (effect.atMargin !== null && effect.atMargin !== undefined) || (effect.atFailBy !== null && effect.atFailBy !== undefined) || (effect.cost && !PAID_ON_USE.has(item.type)) || effect.trigger || (effect.onWay > 0) || effect.optional || effect.afterHits || (effect.inZone && !effect.placesZone && !effect.endsZone));
    // (One that gives a skill use is there already, as that use.)
    context.combatItems = actor.items.filter(item => (item.type !== "trait") && (item.system.shortcut === "combat") && ![...(item.system.grantsUses ?? [])].length && (item.system.effects ?? []).some(e => pressed(e, item))).map(item => ({ id: item.id, name: item.name, action: item.system.action ?? "",
      effects: item.system.effects.map((effect, index) => ({ index, label: effect.label || game.i18n.localize("SAGA.ForceLore.use"), show: pressed(effect, item) })).filter(e => e.show) }));
    context.combatBlock = !!(context.combatUses.length || context.combatItems.length);
    // What its kind can do: special abilities, and the hazards it owns (a poison, a roar), each with how it comes into play.
    const A = (key, data) => data ? game.i18n.format(`SAGA.Trait.${key}`, data) : game.i18n.localize(`SAGA.Trait.${key}`);
    context.creatureAbilities = [
      ...(actor.itemTypes.trait ?? []).map(item => ({ id: item.id, name: item.name, action: item.system.action ?? "", used: !!item.system.used,
        note: item.system.fastHealing ? A("healsNote", { healed: item.system.fastHealing }) : "",
        effects: (item.system.effects ?? []).map((effect, index) => ({ index, label: effect.label || game.i18n.localize("SAGA.ForceLore.use"), show: pressed(effect, item) })).filter(e => e.show) })),
      ...(actor.itemTypes.hazard ?? []).map(item => { const h = item.system; return { id: item.id, name: item.name, action: h.action ?? "", used: !!(h.limit && h.used), hazard: true,
        effects: (h.effects ?? []).map((effect, index) => ({ index, label: effect.label || game.i18n.localize("SAGA.ForceLore.use"), show: pressed(effect, item) })).filter(e => e.show),
        note: [[...(h.onDamage ?? [])].length ? A("onDamage", { weapons: [...h.onDamage].map(n => (n === "*") ? A("anyWeapon") : n).join(", ") }) : "", h.aura ? A("aura", { squares: h.aura }) : "",
          h.reach ? A("reach", { squares: h.reach }) : "", h.limit ? game.i18n.localize(`SAGA.Limit.${h.limit}`) : ""].filter(Boolean).join(" · "),
        label: ((h.attack !== null) && (h.attack !== undefined) && h.defense) ? `${signedNumber(h.attack)} ${A("versus")} ${game.i18n.localize(`SAGA.Defense.${h.defense}`)}` : A("use") }; })
    ].sort((a, b) => a.name.localeCompare(b.name));
    context.speedsLine = Object.entries(actor.system.movement?.modes ?? {}).map(([mode, n]) => `${game.i18n.localize(`SAGA.SpeedMode.${mode}`)} ${n}`).join(", ");
    context.speedModes = Object.fromEntries(SAGA.speedModes.map(key => [key, game.i18n.localize(`SAGA.SpeedMode.${key}`)]));
    context.standIns = (actor.system.standIns ?? []).map(sub => ({ skill: sub.skill, on: !sub.off,
      text: game.i18n.format("SAGA.Settings.standIn", { skill: game.i18n.localize(`SAGA.Skill.${sub.skill}`), by: game.i18n.localize(`SAGA.Skill.${sub.from}`), source: sub.source }) }));
    context.attitudes = Object.fromEntries(SAGA.attitudes.map(key => [key, game.i18n.localize(`SAGA.Attitude.${key}`)]));
    context.isGM = game.user.isGM;
    context.organization = sheetView(actor);
    context.attitudesToward = game.user.isGM ? (await import("../attitude.mjs")).attitudesToward(actor) : [];
    // A lightsaber in hand has its switch beside its name, wherever it is listed.
    for ( const row of rows.weapon ) if ( row.item.system.lightsaber && (row.item.system.carry === "held") ) row.blade = { lit: row.item.system.lit, color: bladeView(row.item).color };
    for ( const row of rows.weapon ) if ( (row.attune = mayAttune(actor, row.item)) ) row.attuneAction = inherits(actor, row.item) ? "" : "fullRound";
    context.weapons = rows.weapon.map(row => {
      const kind = row.item.system.ranged ? "ranged" : "melee";
      const w = weaponNumbers(actor, row.item);
      return {
        ...row,
        kind: `SAGA.Roll.${kind}`,
        attack: signed(w.attack),
        damage: row.item.system.damage || w.formula,
        damageBonus: signed(w.damage),
        // A melee weapon that can be thrown has a second line for throwing it.
        thrown: (!row.item.system.ranged && row.item.system.thrown) ? (() => {
          const t = weaponNumbers(actor, row.item, undefined, { thrown: true });
          return { attack: signed(t.attack), damage: `${row.item.system.damage} ${signed(t.damage)}` };
        })() : null,
        // The ways it can be used, when it has more than one.
        forms: row.item.system.forms?.length ? Object.fromEntries(row.item.system.forms.map(form => [form.label, form.label])) : null,
        formValue: row.item.system.activeForm?.label ?? "",
        // What it is loaded with, and its stock.
        ammo: ammoView(actor, row.item),
        modes: modeView(row.item),
        generator: row.item.system.generator ? game.i18n.localize(countsShots(row.item.system) ? "SAGA.Ammo.offGenerator" : "SAGA.Ammo.onGenerator") : "",
        stock: row.item.system.stock ? { label: game.i18n.localize(`SAGA.Item.Stock${row.item.system.stock === "folded" ? "Folded" : "Extended"}`),
          to: game.i18n.localize(row.item.system.stock === "folded" ? "SAGA.Ammo.extend" : "SAGA.Ammo.fold") } : null,
        // Gun Club: a ranged weapon can also be swung as a club.
        club: (row.item.system.ranged && system.rules.has("gunClub")) ? (() => {
          const c = weaponNumbers(actor, row.item, undefined, { asClub: true });
          return { attack: signed(c.attack), damage: `${c.formula} ${signed(c.damage)}` };
        })() : null
      };
    });

    // Item lists
    context.items = rows;
    context.talentTrees = this.#group(rows.talent, row => row.item.system.tree.trim(),
      game.i18n.localize("SAGA.Talent.noTree"));
    context.droidSystems = SAGA.droidSystemCategories.filter(c => !context.droid?.shell || partCategories(partsOf(actor)).includes(c) || rows.droidSystem.some(row => row.item.system.category === c)).map(category => ({
      category,
      label: `SAGA.DroidSystem.${category}`,
      rows: rows.droidSystem.filter(row => row.item.system.category === category)
    }));
    context.force = this.#suite(rows.forcePower, system.skills.useTheForce.total, "useTheForce");
    context.force.allowed = system.forcePowersAllowed;
    // (What is only lent for a while does not count against it.)
    context.force.over = (actor.type === "character") && (rows.forcePower.filter(row => !lentPower(row.item)).length > context.force.allowed);
    context.force.counted = !!context.force.allowed || context.force.over;
    // Places that ask for a dark side power, or take none of the light side: what does not fit them is said, nothing refused.
    const marked = key => context.force.rows.filter(row => [...(row.item.system.descriptors ?? [])].includes(key)).length, asks = key => actor.system.modifiers?.totals?.[`suite.${key}`] ?? 0;
    const lacks = powerMix({ dark: marked("darkSide"), light: marked("lightSide"), total: context.force.total, allowed: context.force.allowed, needDark: asks("dark"), noLight: asks("notLight") });
    context.force.unfit = [lacks.dark ? game.i18n.format("SAGA.Force.needsDark", { n: asks("dark"), have: marked("darkSide") }) : "", lacks.light ? game.i18n.format("SAGA.Force.tooLight", { n: lacks.light }) : ""].filter(Boolean);
    // Each power shows what it is marked as, and the lightsaber form it belongs to.
    for ( const row of context.force.rows ) row.tags = [...(row.tags ?? []), ...[...(row.item.system.descriptors ?? [])].map(key => game.i18n.localize(`SAGA.ForcePower.descriptor.${key}`)), row.item.system.form].filter(Boolean);
    context.starship = this.#suite(rows.maneuver, system.skills.pilot.total, "pilot");
    // Starship Tactics gives 1 + Wisdom modifier (at least 1) maneuvers each time it is taken.
    // (The table's optional rule gives the feat once more, held by name; with the maneuvers switched off for the game, the tab says so.)
    const freeTactics = (SAGA.options?.freeStarshipTactics && (system.featNames ?? []).slice((actor.itemTypes.feat ?? []).length).includes(SAGA.freeTacticsFeat)) ? 1 : 0;
    context.starship.off = SAGA.options?.starshipManeuvers === false;
    context.starship.free = freeTactics ? game.i18n.format("SAGA.Maneuver.freeFeat", { feat: SAGA.freeTacticsFeat }) : "";
    const tactics = freeTactics + actor.items.filter(item => item.system.rules?.has?.("starshipTactics")).length;
    context.starship.allowed = tactics * Math.max(1, 1 + (system.abilities.wis?.mod ?? 0));
    context.starship.over = context.starship.total > context.starship.allowed;
    // What else the character has learned of the Force, each kind in its own list.
    context.forceLore = [["forceTradition", "fa-people-group"], ["forceTechnique", "fa-hand-sparkles"], ["forceSecret", "fa-key"], ["forceRegimen", "fa-person-praying"]]
      .map(([type, icon]) => ({ type, icon, label: `SAGA.ForceLore.heading.${type}`, empty: `SAGA.ForceLore.empty.${type}`,
        // How many the character's classes have given, beside how many they have.
        // (A regimen with nothing that lets one be known: 0 of them, so having one shows.)
        allowed: { forceTechnique: system.forceTechniquesAllowed, forceSecret: system.forceSecretsAllowed, forceRegimen: actor.system.modifiers?.totals?.forceRegimens || 0 }[type] ?? null, owned: rows[type].length,
        // What does not fit the rules: said under the list, nothing refused.
        warnings: (type === "forceTradition") ? rows[type].map(row => traditionWarning(actor, row.item)).filter(Boolean) : [],
        rows: rows[type].map(row => ({ ...row, secret: type === "forceSecret", perform: type === "forceRegimen",
          tags: [...(row.tags ?? []), ...((type === "forceTradition") && row.item.system.tree ? [row.item.system.tree] : []), ...(row.item.system.power ? [row.item.system.power] : []),
            ...((type === "forceRegimen") && row.item.system.time ? [row.item.system.time] : [])] })) }));
    context.regimen = regimenContext(actor);
    // Force Practice: the slow work, with the regimens in it and whatever talents are marked for it.
    context.practice = { ...practiceContext(actor), uses: shortcutsFor(actor, "practice").map(u => ({ ...u, bonus: signedNumber(u.total) })), talents: rows.talent.filter(row => row.item.system.practice), regimens: context.forceLore.find(l => l.type === "forceRegimen") };
    context.forceLore = context.forceLore.filter(l => l.type !== "forceRegimen");
    context.holocrons = holocronContext(actor);
    context.borrowed = borrowContext(actor);
    context.upgrades = upgradesContext(actor);
    // Everything on the body weighs on it: weapons, armor and equipment, except what has been dropped.
    const physicalRows = [...rows.weapon, ...rows.armor, ...rows.equipment];
    const load = system.load;
    context.totalWeight = load.weight;
    // The load against what Strength and size allow, and what a heavy one costs.
    const G = (key, data) => data ? game.i18n.format(`SAGA.Load.${key}`, data) : game.i18n.localize(`SAGA.Load.${key}`);
    context.ledger = ledgerContext(this.actor);
    // A way to the shops, while there is one to go to.
    context.shops = (game.user.isGM || !game.settings.get("saga-edition", "vendorsLocked")) && game.settings.get("saga-edition", "vendors").list.some(v => v.open);
    context.powered = poweredContext(this.actor);
    // Immunities: those that come from what it owns are named; its own are edited in place.
    const immune = immunityLabels(system.immune ?? []);
    context.immune = {
      given: immune.filter(i => !i.own), any: immune.length > 0, line: immune.map(i => i.text).join(", "),
      own: (this.actor._source.system.immunities ?? []).map((i, index) => ({ index, kind: i.kind, upTo: i.upTo ?? "", note: i.note ?? "" })),
      kinds: Object.fromEntries(Object.keys(SAGA.immunities).map(key => [key, game.i18n.localize(`SAGA.Immune.name.${key}`)]))
    };
    // Senses: those that come from what it owns are named; its own are edited in place.
    const sensed = senseLabels(system.sensed), ownSenses = this.actor._source.system.senses ?? [];
    context.senses = {
      given: sensed.filter(s => !s.own), any: sensed.length > 0,
      own: ownSenses.map((s, index) => ({ index, kind: s.kind, range: s.range ?? "", usual: SAGA.senseRanges[s.kind] ?? "", ranged: s.kind in SAGA.senseRanges,
        tip: game.i18n.localize(`SAGA.Sense.does.${s.kind}`) })),
      kinds: Object.fromEntries(SAGA.creatureSenses.map(kind => [kind, game.i18n.localize(`SAGA.Sense.${kind}`)])),
      line: sensed.map(s => s.text).join(", ")
    };
    context.downtime = downtimeOn() ? { day: dayWord(stateNow().day, true), period: stateNow().period?.label ?? "" } : null;
    // What a class itself lets its character do to a creature (an assassin's mark): a button for each.
    context.classUses = this.actor.itemTypes.class.flatMap(c => (c.system.effects ?? []).map((effect, index) => ({ id: c.id, index, addTo: effect.addTo || ((effect.alongside || effect.withItem || effect.snare || effect.atResult || (effect.atMargin !== null && effect.atMargin !== undefined) || (effect.cost && !PAID_ON_USE.has("class")) || effect.trigger || (effect.onWay > 0) || effect.optional || effect.setAction || effect.setMaintain || effect.setArea || effect.areaTimes || effect.damageTimes || effect.checkBonus || effect.defensePenalty || effect.afterHits || (effect.inZone && !effect.placesZone && !effect.endsZone)) ? "*" : ""),
      label: (effect.label || c.name) + (usesOf(this.actor, c, index) ? ` ${usesOf(this.actor, c, index).left}/${usesOf(this.actor, c, index).max}` : ""), locked: (effect.fromLevel > 0) && ((c.system.levels ?? 0) < effect.fromLevel), tooltip: `${c.name}: ${game.i18n.localize(`SAGA.Effect.applies.${effect.applies}`)}, ${game.i18n.localize(`SAGA.Effect.duration.${effect.duration}`)}` })).filter(e => !e.addTo && !e.locked));
    if ( this.actor.system.suspended?.size ) context.classUses = context.classUses.filter(u => !this.actor.system.suspended.has(u.id));
    context.classGoods = goodsContext(this.actor);
    context.classPicks = classPicks(this.actor);
    context.suspendedNote = this.actor.system.suspended?.size ? game.i18n.format("SAGA.Class.suspended", { names: this.actor.itemTypes.class.filter(c => this.actor.system.suspended.has(c.id)).map(c => c.name).join(", ") }) : "";
    // On the creature sheet they stand with its other abilities.
    if ( this.actor.type === "npc" ) context.creatureAbilities = [...(context.creatureAbilities ?? []), ...context.classUses.map(u => ({ id: u.id, name: u.label, action: this.actor.items.get(u.id)?.system.effects[u.index]?.action ?? "", note: this.actor.items.get(u.id)?.name ?? "", classUse: true, effects: [{ index: u.index, label: game.i18n.localize("SAGA.Trait.use") }] }))];
    context.load = { ...load, label: G(`state.${load.state}`), warn: load.heavy,
      dragged: [...this.actor.items].some(i => i.system.carry === "dragged"), dragOn: this.actor.flags?.["saga-edition"]?.dragOn ?? SAGA.carry.dragOn,
      surfaces: Object.fromEntries(Object.keys(SAGA.carry.drag).map(k => [k, game.i18n.localize(`SAGA.Carry.dragOn.${k}`)])),
      tip: [G("heavyAt", load), G("lift", load), G("strain", load), ...(load.heavy ? [G("heavyCost", { penalty: SAGA.carry.skillPenalty, skills: SAGA.carry.skills.map(key => game.i18n.localize(`SAGA.Skill.${key}`)).join(", ") })] : []),
        ...(load.overloaded ? [G("overloadedCost")] : []), ...(load.state === "tooMuch" ? [G("tooMuchCost")] : [])].join("<br>") };
    // What each container holds against what it can.
    for ( const row of rows.equipment ) {
      if ( !row.item.system.isContainer ) continue;
      const gear = physicalRows.map(r => r.item), within = lyingIn(row.item.id, gear), inside = within.reduce((sum, i) => sum + fullWeight(i, gear), 0);
      const { capacity: holds, slots } = row.item.system;
      row.tags = [...(row.tags ?? []), ...(slots > 0 ? [G("slots", { used: within.reduce((sum, i) => sum + (i.system.quantity ?? 1), 0), slots })] : []), ...((holds > 0) ? [G("holds", { inside: Math.round(inside * 10) / 10, holds })] : inside ? [G("holdsAny", { inside: Math.round(inside * 10) / 10 })] : [])];
    }
    context.hands = { ...system.hands, over: system.hands.used > system.hands.max };
    // Where each thing is: the choices depend on what it is and on which containers the character has.
    const containers = rows.equipment.filter(row => row.item.system.isContainer);
    const C = key => game.i18n.localize(`SAGA.Carry.${key}`);
    // A part that is in the body is no gear: it stands there with its place, and is neither carried nor sold.
    for ( const place of context.body?.rows ?? [] ) for ( const part of place.parts ) {
      const row = rows.equipment.find(r => r.id === part.id);
      if ( row ) part.row = { ...row, tags: [place.label, part.kind, ...(part.rejected ? [game.i18n.localize("SAGA.Implant.rejectedTag")] : []), ...(row.tags ?? [])] };
    }
    rows.equipment = rows.equipment.filter(row => !row.item.system.implant);
    for ( const row of physicalRows ) {
      if ( row.item.system.implant ) continue;
      const s = row.item.system;
      const options = {};
      if ( row.item.type !== "armor" ) { options["held:1"] = C("held1"); options["held:2"] = C("held2"); }
      if ( row.item.type !== "weapon" ) options.worn = C("worn");
      options.carried = C("carried");
      options.dragged = C("dragged");
      for ( const box of containers ) if ( ((s.carry === "stowed") && (s.container === box.item.id)) || !liesIn(row.item.id, box.item.id, this.actor.items) ) options[`stowed:${box.item.id}`] = game.i18n.format("SAGA.Carry.stowedIn", { name: box.item.name });
      options.dropped = C("dropped");
      // (A container that is gone leaves its contents merely carried.)
      const at = ((s.carry === "stowed") && !containers.some(box => box.item.id === s.container)) ? "carried" : s.carry;
      row.carryValue = (at === "held") ? `held:${s.hands}` : (at === "stowed") ? `stowed:${s.container}` : at;
      if ( !(row.carryValue in options) ) row.carryValue = "carried";
      // Each other place says what it takes to put the thing there from where it is now.
      for ( const key of Object.keys(options) ) {
        if ( key === row.carryValue ) continue;
        const cost = carryAction(at, key.split(":")[0], { weapon: row.item.type === "weapon", quickDraw: system.rules.has("quickDraw"), draw: drawOf(this.actor, row.item) });
        const one = cost.action && (cost.action !== "none") ? game.i18n.localize(`SAGA.Action.${cost.action}`) : "";
        const label = cost.action === "none" ? C("notInFight") : (cost.action ? ((cost.times > 1) ? game.i18n.format("SAGA.Action.several", { times: cost.times, action: one }) : one) : C("free"));
        options[key] = `${options[key]} \u2013 ${label}`;
      }
      // (A creature's own bite or claw is part of it: never drawn, stowed or dropped.)
      row.carryOptions = (row.item.system.useOnly || ((row.item.type === "weapon") && row.item.system.natural)) ? null : options;
      row.away = ["stowed", "dropped"].includes(at);
    }
    context.degrees = { 1: "SAGA.Droid.degree1", 2: "SAGA.Droid.degree2", 3: "SAGA.Droid.degree3",
      4: "SAGA.Droid.degree4", 5: "SAGA.Droid.degree5" };

    // Level history
    const talentCatalog = await SagaActorSheet.#talentCatalog();
    const prog = this.#history();
    context.levels = progressionView(prog, {
      classes: actor.itemTypes.class,
      talents: actor.itemTypes.talent.filter(item => !item.getFlag("saga-edition", "borrowed")),
      feats: actor.itemTypes.feat,
      abilities: Object.fromEntries(Object.entries(SAGA.abilities).filter(([k]) => !((k === "con") && system.noConstitution)).map(([k, label]) => [k, game.i18n.localize(label)])),
      loc: (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key)),
      isGM: game.user.isGM,
      catalog: talentCatalog,
      featCatalog: await SagaActorSheet.#featCatalog(),
      extraTrees: SagaActorSheet.#extraTrees(system, [...talentCatalog,
        ...actor.itemTypes.talent.map(item => ({ tree: item.system.tree, openTo: item.system.openTo }))]),
      known: needsWho(actor).names,
      who: needsWho(actor),
      words: needWords,
      purseRolled: !!actor.getFlag("saga-edition", "purseRolled")
    });
    const number = n => n.toLocaleString(game.i18n.lang);
    const canGain = game.user.isGM || system.experience.ready || (system.level === 0);
    context.xp = {
      value: number(system.xp),
      next: system.experience.next === null ? null : number(system.experience.next),
      ready: system.experience.ready,
      canEdit: game.user.isGM,
      canGain,
      needed: system.experience.next === null ? "" : game.i18n.format("SAGA.XP.needed", {
        xp: number(system.experience.next), level: system.level + 1
      })
    };
    context.levelClasses = actor.itemTypes.class.map(c => ({ id: c.id, name: c.name, levels: c.system.levels }));
    context.needsHistory = !system.hasProgression && actor.itemTypes.class.some(c => c.system.levels > 0);
    // Everything the maximum is made of; what adds nothing is left out.
    context.hpBreakdown = system.hasProgression ? [game.i18n.format("SAGA.Progress.hpFrom.levels", { n: system.hp.fromLevels }),
      ...[["con", system.hp.fromCon], [system.hasDroidSystems ? "size" : "feats", system.hp.fromFeats], ["other", system.hp.bonus]].filter(([, n]) => n).map(([key, n]) => game.i18n.format(`SAGA.Progress.hpFrom.${key}`, { n: signed(n) }))].join(", ") : "";

    // Notes
    const enrich = html => foundry.applications.ux.TextEditor.implementation.enrichHTML(html, {
      relativeTo: actor, rollData: actor.getRollData(), secrets: actor.isOwner
    });
    context.notes = {
      field: system.schema.fields.notes, value: system.notes, enriched: await enrich(system.notes)
    };
    context.biography = {
      field: system.schema.fields.biography, value: system.biography, enriched: await enrich(system.biography)
    };
    context.bioDetails = SAGA.bioDetails.map(key => ({ key, label: `SAGA.Bio.${key}`, value: system.details?.[key] ?? "", weighs: key === "weight" }));
    return context;
  }

  /** @override */
  async _preparePartContext(partId, context, options) {
    context = await super._preparePartContext(partId, context, options);
    context.tab = context.tabs?.[partId];
    return context;
  }

  /** @override */
  async _onRender(context, options) {
    await super._onRender(context, options);
    if ( this.actor.limited ) return;
    // A right-click on gear offers to sell it (once for the window: it stays across renders).
    if ( this.isEditable && !this.element.dataset.sagaSell ) { this.element.dataset.sagaSell = "1"; (await import("../selling.mjs")).sellMenu(this); }
    this.element.querySelector("[data-open-shop]")?.addEventListener("click", async () => (await import("../shop-window.mjs")).openMarket({ actor: this.actor }));
    this.element.querySelector("[data-open-station]")?.addEventListener("click", async () => (await import("../workstation.mjs")).openWorkstation());
    this.element.querySelector(".level-history")?.addEventListener("change", event => this.#onLevelChange(event));
    // Hit points typed below nothing are damage, as in the small box beside them; they never pass the most there can be, where that is worked out.
    this.element.querySelector('input[name="system.hp.value"]')?.addEventListener("change", async event => {
      const typed = Math.trunc(Number(event.target.value)) || 0, hp = this.actor.system.hp;
      if ( typed >= 0 ) { if ( !this.element.querySelector('input[name="system.hp.max"]') && (typed > hp.max) ) event.target.value = hp.max; return; }
      event.stopPropagation();
      event.target.value = hp.value;
      return (await import("../damage.mjs")).applyDamageTo(this.actor, -typed);
    });
    for ( const input of this.element.querySelectorAll("[data-immune]") ) {
      input.addEventListener("change", event => {
        event.stopPropagation();
        const list = foundry.utils.deepClone(this.actor._source.system.immunities ?? []), row = list[Number(input.dataset.index)];
        if ( !row ) return;
        if ( input.dataset.immune === "kind" ) row.kind = input.value;
        else if ( input.dataset.immune === "upTo" ) row.upTo = (input.value === "") ? null : Math.max(0, Math.trunc(Number(input.value)) || 0);
        else row.note = input.value.trim();
        return this.actor.update({ "system.immunities": list });
      });
    }
    for ( const input of this.element.querySelectorAll("[data-language]") ) {
      input.addEventListener("change", event => {
        event.stopPropagation();
        const list = [...(this.actor._source.system.languages ?? [])];
        list[Number(input.dataset.index)] = input.value.trim();
        return this.actor.update({ "system.languages": list });
      });
    }
    for ( const input of this.element.querySelectorAll("[data-speed]") ) {
      input.addEventListener("change", event => {
        event.stopPropagation();
        const speeds = foundry.utils.deepClone(this.actor._source.system.speeds ?? []), row = speeds[Number(input.dataset.index)];
        if ( !row ) return;
        if ( input.dataset.speed === "mode" ) row.mode = input.value; else row.squares = Math.max(0, Math.trunc(Number(input.value)) || 0);
        return this.actor.update({ "system.speeds": speeds });
      });
    }
    for ( const input of this.element.querySelectorAll("[data-sense]") ) {
      input.addEventListener("change", event => {
        event.stopPropagation();
        const senses = foundry.utils.deepClone(this.actor._source.system.senses ?? []), row = senses[Number(input.dataset.index)];
        if ( !row ) return;
        if ( input.dataset.sense === "kind" ) Object.assign(row, { kind: input.value, range: null });
        else row.range = (input.value === "") ? null : Math.max(0, Math.trunc(Number(input.value)) || 0);
        return this.actor.update({ "system.senses": senses });
      });
    }
    for ( const select of this.element.querySelectorAll("select[data-form]") ) {
      select.addEventListener("change", async event => {
        event.stopPropagation();
        const item = this.actor.items.get(select.closest("[data-item-id]")?.dataset.itemId);
        if ( !item ) return;
        const to = select.value, from = item.system.activeForm?.label ?? "", { mayForm, setForm } = await import("../weaponforms.mjs");
        // One that has to run its time first, or only comes by itself.
        if ( !mayForm(item, to) ) { select.value = from; return; }
        // A form an upgrade gives (a bayonet mounted) may take an action to change to or from.
        const giver = (this.actor.itemTypes.upgrade ?? []).find(u => (u.system.fittedTo === item.id) && !u.system.off && (u.system.alters ?? []).some(a => a.form && ((a.form === to) || (a.form === from))));
        const mounting = !!giver?.system.mounts && (giver.system.alters ?? []).some(a => a.form === to);
        let onto = null;
        if ( mounting ) {
          // What it goes on: a ranged weapon of Medium size. The one it was on before, the only one there is, or the one picked.
          const fits = this.actor.itemTypes.weapon.filter(w => (w.id !== item.id) && w._source.system.ranged && ((w._source.system.size || "medium") === "medium"));
          if ( !fits.length ) { ui.notifications.warn(game.i18n.format("SAGA.Upgrade.mountNone", { name: item.name })); select.value = from; return; }
          onto = fits.find(w => w.id === giver.system.mountOn) ?? ((fits.length === 1) ? fits[0] : null);
          if ( !onto ) {
            const picked = await foundry.applications.api.DialogV2.prompt({ window: { title: game.i18n.format("SAGA.Upgrade.mountTitle", { name: item.name }), icon: "fa-solid fa-link" }, classes: ["saga", "saga-roll-window"], position: { width: 420 }, rejectClose: false,
              content: `<div class="saga-roll-dialog"><div class="form-group"><label>${foundry.utils.escapeHTML(game.i18n.localize("SAGA.Upgrade.mountOnto"))}</label><div class="form-fields"><select name="onto">${fits.map(w => `<option value="${w.id}">${foundry.utils.escapeHTML(w.name)}</option>`).join("")}</select></div></div></div>`,
              ok: { callback: (ev, button) => new foundry.applications.ux.FormDataExtended(button.form).object } });
            onto = picked?.onto ? this.actor.items.get(picked.onto) : null;
            if ( !onto ) { select.value = from; return; }
          }
        }
        // (Or its own: a weapon switched to another setting.)
        const cost = giver ? giver.system.formAction : (item.system.forms.find(f => f.label === to)?.action || item.system.formAction);
        if ( cost && !(await takeAction(this.actor, cost, { what: `${(giver ?? item).name}: ${to}` })) ) { select.value = from; return; }
        if ( onto && (giver.system.mountOn !== onto.id) ) await giver.update({ "system.mountOn": onto.id });
        // Taken off again, the weapon it was on goes back to being itself.
        if ( giver?.system.mounts && !mounting ) { const was = this.actor.items.get(giver.system.mountOn); if ( was && (was._source.system.form === item.name) ) await was.update({ "system.form": "" }); }
        setForm(item, to);
      });
    }
    // Choosing what an upgrade is fitted to fits it there (a Mechanics check); with Shift held, it is simply set.
    for ( const select of this.element.querySelectorAll("select[data-upgrade-host]") ) {
      let shift = false;
      select.addEventListener("pointerdown", event => { shift = event.shiftKey; });
      select.addEventListener("change", async event => {
        event.stopPropagation();
        await fitUpgrade(this.actor, this.actor.items.get(select.closest("[data-item-id]").dataset.itemId), select.value, { byHand: shift });
        this.render();
      });
    }
    for ( const select of this.element.querySelectorAll("select[data-carry]") ) {
      select.addEventListener("change", event => { event.stopPropagation(); this.#onCarryChange(select); });
    }
  }

  /** Where a piece of gear is was changed: in a hand or two, worn, carried, stowed in a container, or dropped. */
  async #onCarryChange(select) {
    const item = this.actor.items.get(select.closest("[data-item-id]")?.dataset.itemId);
    if ( !item ) return;
    const [carry, extra] = select.value.split(":");
    // A creature holds only what it has hands for. Refused before anything is spent.
    if ( (carry === "held") && !this.#handsFor(item, Number(extra) || 1) ) return this.render();
    // One thing is worn on the head, and armor with a helmet leaves no room for another. (A player is refused; the GM is told, and may.)
    if ( carry === "worn" ) {
      const clash = headClash(item, this.actor.items);
      if ( clash ) { ui.notifications.warn(game.i18n.format("SAGA.Item.headTaken", { item: item.name, other: clash.name })); if ( !game.user.isGM ) return this.render(); }
    }
    // A container holds only so much, and does not go into what lies in it. Refused before anything is spent; too much in it, the GM is told, and may.
    if ( carry === "stowed" ) {
      const box = this.actor.items.get(extra);
      if ( !box || liesIn(item.id, extra, this.actor.items) ) return this.render();
      const no = noRoomIn(box, item, this.actor.items, SAGA.sizes), kg = n => Math.round(n * 10) / 10;
      if ( no ) {
        ui.notifications.warn(game.i18n.format((no.key === "full") ? "SAGA.Load.full" : (no.key === "slots") ? "SAGA.Load.noSlots" : no.box.system.slotTiny ? "SAGA.Load.slotTiny" : "SAGA.Load.slotFull",
          { name: no.box.name, holds: no.box.system.capacity, slots: no.box.system.slots, free: no.free, need: no.need, most: no.box.system.slotWeight, inside: kg(no.inside), item: item.name, more: kg(no.more) }));
        if ( !game.user.isGM ) return this.render();
      }
    }
    // What moving it takes of the turn. Called off, it stays where it was. (Out of a container that is gone, it is merely carried.)
    const from = ((item.system.carry === "stowed") && !this.actor.items.has(item.system.container)) ? "carried" : item.system.carry;
    const cost = carryAction(from, carry, { weapon: item.type === "weapon", quickDraw: this.actor.system.rules.has("quickDraw"), draw: drawOf(this.actor, item) });
    // A suit of armor goes on or comes off no faster than a fight is over: a player is refused, the GM told. (A shield, a helmet by itself and other gear are no suit.)
    if ( (item.type === "armor") && (item.system.armorType !== "shield") && !item.system.layered && ((from === "worn") || (carry === "worn")) && inFight(this.actor) ) { ui.notifications.warn(game.i18n.format("SAGA.Carry.suitInFight", { item: item.name })); if ( !game.user.isGM ) return this.render(); }
    // (Undone, the thing goes back where it was.)
    const back = { id: foundry.utils.randomID(), item: item.uuid, to: carry, set: { "system.carry": item.system.carry, "system.container": item.system.container ?? "", ...((item.system.hands !== undefined) ? { "system.hands": item.system.hands } : {}), ...(item.system.lightsaber ? { "system.lit": item.system.lit } : {}) } };
    if ( cost.action && (cost.action !== "none") && !(await takeAction(this.actor, cost.action, { times: cost.times ?? 1, back, what: `${item.name}: ${game.i18n.localize(`SAGA.Carry.did.${cost.what}`)}`, deed: { draw: "draw", holster: "draw", drop: "drop" }[cost.what] ?? "handle" })) ) return this.render();
    // Picking a thing up, or getting it out of where it is stowed, lets the guard down.
    if ( cost.provokes ) onDistracted(this.actor, cost.what);
    const update = { _id: item.id, "system.carry": carry, "system.container": carry === "stowed" ? (extra ?? "") : "" };
    if ( carry === "held" ) update["system.hands"] = Number(extra) || 1;
    const updates = [update];
    // One suit of armor is worn at a time: putting one on takes the other off.
    if ( (item.type === "armor") && (carry === "worn") && !item.system.layered ) {
      for ( const other of this.actor.itemTypes.armor ) if ( (other.id !== item.id) && other.system.equipped && !other.system.layered ) updates.push({ _id: other.id, "system.carry": "carried" });
    }
    // The same for the head.
    if ( (item.system.wear === "head") && (carry === "worn") ) {
      for ( const other of this.actor.itemTypes.equipment ) if ( (other.id !== item.id) && (other.system.wear === "head") && (other.system.carry === "worn") ) updates.push({ _id: other.id, "system.carry": "carried" });
    }
    return this.actor.updateEmbeddedDocuments("Item", updates);
  }

  /**
   * Replace the level history after letting `change` edit a copy of it. A feat or talent that a level brought in goes when no
   * level has it any more, and so does the one another has just been chosen in place of (`replaced`, its id).
   */
  async #updateProgression(change, { replaced = "", kept = null } = {}) {
    const items = this.actor.items, before = foundry.utils.deepClone(this.actor.system._source.progression), list = foundry.utils.deepClone(before);
    await change(list);
    const done = await this.actor.update({ "system.progression": list, ...(kept ? { "flags.saga-edition.hitDice": kept } : {}) });
    const gone = droppedChoices(before, this.actor.system._source.progression, id => !!items.get(id)?.getFlag("saga-edition", "fromLevel"), replaced).filter(id => items.has(id));
    if ( gone.length ) {
      const names = gone.map(id => items.get(id).name).join(", ");
      await this.actor.deleteEmbeddedDocuments("Item", gone);
      ui.notifications.info(game.i18n.format("SAGA.Progress.takenOff", { name: this.actor.name, names }));
    }
    return done;
  }

  /**
   * Talent trees open to this character whatever class a level is in: the general Force trees and the
   * character's own tradition for the Force-sensitive, and the tree of a droid's degree.
   */
  static #extraTrees(system, talents) {
    const sensitive = system.rules.has("forceSensitivity");
    const droid = system.hasDroidSystems ? `droid${system.droid.degree}` : null;
    // Each talent says who its tree is open to.
    const trees = talents.filter(t => (sensitive && (t.openTo === "forceSensitive")) || (droid && (t.openTo === droid))).map(t => t.tree);
    if ( sensitive && system.forceTradition.trim() ) trees.push(system.forceTradition.trim());
    // The talent tree of each Force tradition the character belongs to.
    if ( sensitive ) for ( const tradition of (system.parent?.itemTypes?.forceTradition ?? []) ) trees.push(tradition.system.tree.trim());
    return [...new Set(trees.filter(Boolean))];
  }

  /** The level history, walked. */
  #history() {
    return buildProgression(this.actor.system.progression, id => this.actor.items.get(id), { hpMode: hpMode(), speciesFeats: this.actor.itemTypes.species[0]?.system.bonusFeats ?? 0 });
  }

  /**
   * Whether a feat or talent brought in from outside the level history may be taken: what it asks for is met, it is not known already,
   * its tree is open to the character, and a level has a place for it. A player is refused what does not fit; the GM is asked.
   */
  async #mayTake(item) {
    const actor = this.actor, system = actor.system, type = item.type, L = (key, data) => game.i18n.format(`SAGA.Needs.${key}`, data ?? {}), low = t => String(t ?? "").trim().toLowerCase();
    const lines = needWords(needsUnmet(needsOf(item.system), needsWho(actor))), own = actor.itemTypes[type] ?? [];
    if ( !item.system.repeatable && own.some(i => low(i.name) === low(item.name)) ) lines.unshift(L("known"));
    // (A feat already theirs by name, from a class or a species, needs no place: this is its page on the sheet.)
    const byName = (type === "feat") && (system.featNames ?? []).slice((actor.itemTypes.feat ?? []).length).some(n => low(n) === low(item.name));
    if ( !byName && !system.isFollower && (system.hasProgression || !system.hasClasses) ) {
      const catalog = (type === "talent") ? await SagaActorSheet.#talentCatalog() : [], prog = this.#history();
      const extraTrees = SagaActorSheet.#extraTrees(system, [...catalog, ...own.map(i => ({ tree: i.system.tree, openTo: i.system.openTo }))]), forceTrees = catalog.filter(t => t.force).map(t => t.tree);
      const as = i => ({ name: i.name, tree: i.system.tree, choice: i.system.weaponGroup }), places = openPlaces(prog, type, { owned: id => actor.items.has(id), extraTrees, forceTrees });
      const trees = new Set([...extraTrees, ...prog.rows.flatMap(r => r.cls ? [...(r.cls.system.talentTrees ?? []), r.cls.system.pickTree, ...(r.cls.system.anyForceTree ? forceTrees : [])] : [])].map(low).filter(Boolean));
      const chosen = chosenIds(system.progression), given = i => ["givenBy", "fromEffect", "lasts", "borrowed", "lent"].some(key => i.flags?.["saga-edition"]?.[key]);
      if ( (type === "talent") && !trees.has(low(item.system.tree)) ) lines.push(L("tree", { tree: item.system.tree || item.name }));
      else if ( !hasRoom(places, own.filter(i => !chosen.has(i.id) && !given(i)).map(as), as(item)) ) lines.push(L(`noRoom.${type}`));
    }
    return mayGoOn(item.name, lines);
  }

  /** The system's talents compendium, as a light list for the level history. */
  static async #talentCatalog() {
    const pack = game.packs.get("saga-edition.talents");
    if ( !pack ) return [];
    const index = await pack.getIndex({ fields: ["system.tree", ...NEED_INDEX, "system.repeatable", "system.openTo", "system.forceTalent"] });
    return index.map(entry => ({
      id: entry._id,
      name: entry.name,
      tree: entry.system?.tree ?? "",
      openTo: entry.system?.openTo ?? "",
      force: !!entry.system?.forceTalent || (entry.system?.openTo === "forceSensitive"),
      ...needsOf(entry.system),
      repeatable: !!entry.system?.repeatable
    }));
  }

  /** The system's feats compendium, as a light list for the level history. */
  static async #featCatalog() {
    const pack = game.packs.get("saga-edition.feats");
    if ( !pack ) return [];
    const index = await pack.getIndex({ fields: [...NEED_INDEX, "system.repeatable"] });
    return index.map(entry => ({
      id: entry._id,
      name: entry.name,
      ...needsOf(entry.system),
      repeatable: !!entry.system?.repeatable
    }));
  }

  /** A class select, hit point box or choice in the level history was changed. */
  async #onLevelChange(event) {
    const control = event.target.closest("[data-level-field]");
    if ( !control ) return;
    event.stopPropagation(); // not a form field: keep the sheet's own submit out of it
    const index = Number(control.closest("[data-level-index]").dataset.levelIndex);
    const field = control.dataset.levelField;
    let value = control.value, replaced = "";
    // A level given another class: a roll of another die goes with the old one. (More than the die can show is the GM's to say.)
    const dieOf = id => this.actor.items.get(id)?.system.hitDie ?? 0, was = this.actor.system._source.progression[index];
    const otherDie = (field === "classId") && !!was?.hpRolled && (dieOf(was.classId) !== dieOf(value));
    if ( (field === "hp") && ((Number.parseInt(value) || 0) > dieOf(was?.classId)) && dieOf(was?.classId) ) ui.notifications.warn(game.i18n.format("SAGA.Progress.overDie", { hp: Number.parseInt(value), die: dieOf(was.classId) }));
    const change = list => {
      const entry = list[index];
      entry.choices ??= {};
      if ( field === "classId" ) { entry.classId = value; if ( otherDie ) Object.assign(entry, { hp: 0, hpRolled: false }); }
      else if ( field === "hp" ) entry.hp = Math.max(0, Number.parseInt(value) || 0);
      else if ( field.startsWith("abilities.") ) {
        const picks = [entry.choices.abilities?.[0] ?? null, entry.choices.abilities?.[1] ?? null];
        picks[Number(field.split(".")[1])] = value || null;
        entry.choices.abilities = picks;
      }
      else if ( field.startsWith("startingFeats.") ) {
        const picks = [...(entry.choices.startingFeats ?? [])];
        picks[Number(field.split(".")[1])] = value || null;
        entry.choices.startingFeats = picks;
      }
      else entry.choices[field] = value || null;
    };

    // A talent picked from the compendium is first added to the character, then assigned to the level: not where the level may not be changed.
    if ( ITEM_CHOICES.includes(field) && value.startsWith("pack:") ) {
      const s = this.actor.system._source, wanted = foundry.utils.deepClone(s.progression);
      change(wanted);
      const refused = game.user.isGM ? null : historyViolation(s.progression, wanted, s.xp, id => this.actor.items.has(id));
      if ( refused ) { ui.notifications.warn(`SAGA.Progress.denied.${refused}`, { localize: true }); return this.render(); }
      const packId = ["talent", "classPick"].includes(field) ? "saga-edition.talents" : "saga-edition.feats";
      // (One a class lists for a single choice comes with it: "id|Pistols".)
      const [id, choice] = value.slice(5).split("|"), source = await game.packs.get(packId)?.getDocument(id);
      if ( !source ) return;
      // What it asks for, as the character was at that level: a player is refused, the GM is asked.
      const lacking = needWords(needsUnmet(needsOf(source.system), whoAtLevel(needsWho(this.actor), this.#history(), index)));
      if ( !(await mayGoOn(choice ? `${source.name} (${choice})` : source.name, lacking)) ) return this.render();
      const [created] = await this.actor.createEmbeddedDocuments("Item", [foundry.utils.mergeObject(source.toObject(), { flags: { "saga-edition": { fromLevel: true } }, ...(choice ? { system: { weaponGroup: choice } } : {}) })]);
      if ( !created ) return this.render();
      replaced = s.progression[index].choices?.[field] ?? "";
      value = created.id;
    }
    return this.#updateProgression(change, { replaced, kept: otherDie ? this.#keepRoll(index) : null });
  }

  /** The hit dice kept, with the one rolled for a level that is given up: a player's stands for the next level with that die. */
  #keepRoll(index) {
    const list = this.actor.system._source.progression, entry = list[index], kept = this.actor.getFlag("saga-edition", "hitDice") ?? [];
    if ( game.user.isGM || !entry?.hpRolled || !entry.hp ) return null;
    return [...kept, { die: this.actor.items.get(entry.classId)?.system.hitDie ?? 0, hp: entry.hp, of: list.length }];
  }

  /** The feats held by name alone (a class's starting feats, a species'), with whatever gives them and the page to read. */
  static async #givenFeats(actor) {
    const names = [...new Set((actor.system.featNames ?? []).slice((actor.itemTypes.feat ?? []).length))], own = new Set((actor.itemTypes.feat ?? []).flatMap(i => [i.name, i.system.weaponGroup ? `${i.name} (${i.system.weaponGroup})` : i.name]).map(n => n.toLowerCase()));
    if ( !names.length ) return [];
    const pages = new Map([...(await game.packs.get("saga-edition.feats")?.getIndex() ?? [])].map(e => [e.name.toLowerCase(), e]));
    const gives = (item, name) => [...(item.system.grantsFeats ?? []), ...(item.system.startingFeats ?? []), ...(item.system.conditionalFeats ?? []).map(c => c.feat)].includes(name);
    const givers = ["class", "species", "background", "trait", "talent", "feat"].flatMap(type => actor.itemTypes[type] ?? []);
    return names.filter(name => !own.has(name.toLowerCase())).map(name => { const page = pages.get(name.toLowerCase()) ?? pages.get(splitChoice(name).base.toLowerCase()); return { name, uuid: page?.uuid ?? "", img: page?.img ?? "icons/svg/book.svg", from: givers.find(i => gives(i, name))?.name ?? "" }; })
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  /** Whether this user may add a level now. Players need the experience for it; the GM does not. */
  #mayGainLevel() {
    const system = this.actor.system;
    if ( system.experience.waits ) { ui.notifications.warn(game.i18n.format("SAGA.Apprentice.trials", { name: this.actor.name })); if ( !game.user.isGM ) return false; }
    if ( game.user.isGM ) return true;
    const next = system._source.progression.length + 1;
    if ( system.xp >= xpForLevel(next) ) return true;
    ui.notifications.warn("SAGA.Progress.denied.xp", { localize: true });
    return false;
  }

  /** Add one level of a class to the end of the history, first building the history if there is none. */
  async #gainLevel(classId) {
    if ( !this.#mayGainLevel() ) return;
    // A class no one lost to the dark side goes on with.
    const cls = this.actor.items.get(classId), s = this.actor.system;
    if ( cls?.system.refusesDark && ((s.darkSide ?? 0) >= Math.max(1, s.abilities.wis.value)) ) { ui.notifications.warn(game.i18n.format("SAGA.Class.refused", { name: cls.name })); if ( !game.user.isGM ) return; }
    return this.#updateProgression(list => {
      if ( !list.length ) list.push(...seedProgression(this.actor.itemTypes.class));
      list.push({ classId, hp: 0, choices: {} });
    });
  }

  /** Turn every owned item into a display row, keyed by item type. */
  async #prepareItems() {
    const rows = Object.fromEntries(SAGA.itemTypes.map(type => [type, []]));
    for ( const item of this.actor.items ) {
      if ( !(item.type in rows) ) continue;
      const expanded = this.#expanded.has(item.id);
      // Gear goes by its nickname, or by the name its upgrades give it.
      const gear = ["weapon", "armor", "equipment"].includes(item.type);
      const names = gear ? namesOf(item) : null;
      rows[item.type].push({
        item,
        id: item.id,
        name: names ? names.shown : item.name,
        aka: names?.changed ? item.name : "",
        // A weapon that counts its shots shows them on its row.
        ammo: (item.type === "weapon") ? ammoView(this.actor, item) : null,
        modes: (item.type === "weapon") ? modeView(item) : null,
        broken: !!item.system.broken,
        objectNote: objectNote(item),
        unlicensed: unlicensed(item),
        // A stack has its count on the row, with a step either way.
        stack: (["equipment", "weapon"].includes(item.type) && item.system.stackable) ? { count: item.system.quantity ?? 0, none: !(item.system.quantity > 0), fixed: !!item.system.useOnly && !game.user.isGM } : null,
        // (Something only to be used is not altered by whoever carries it.)
        workshop: gear && !item.system.useOnly, fixed: !!item.system.useOnly && !game.user.isGM,
        img: item.img,
        expanded,
        spent: !!item.system.spent,
        // A power being kept going: the action that keeps it going another round.
        maintain: (item.type === "forcePower") ? (kept => (kept && !kept.flags["saga-edition"].last) ? (kept.flags["saga-edition"].maintainAction || item.system.maintain) : "")(this.actor.effects.find(e => e.flags?.["saga-edition"]?.maintains === item.id)) : "",
        limit: item.system.limit ?? "",
        used: usedUp(item),
        action: item.system.action ?? "", actionTimes: item.system.actionTimes ?? 1,
        // With several uses, how many are left.
        usesLeft: (item.system.limit && (item.system.maxUses > 1)) ? `${Math.max(0, item.system.maxUses - (item.system.usedCount ?? 0))}/${item.system.maxUses}` : "",
        // (A droid's only locomotion is in use whatever its switch says: nothing to switch.)
        activatable: !!item.system.activatable && !onlyWay(this.actor, item),
        // Talents chosen for this one; the trait a signature device works with now; what a shared talent is worth more in.
        picks: (item.type === "talent") ? picksView(item) : null, trait: traitView(item), example: exampleView(item),
        active: !!item.system.active,
        melee: (item.type === "weapon") && !item.system.ranged,
        // A weapon one size larger than its wielder is always held in both hands.
        twoHanded: (item.system.hands === 2) || !this.actor.system.rules?.has("oneHandGrip") && (weaponHandling(item.system.size, this.actor.system.size, Object.keys(SAGA.sizes)) === "twoHanded"),
        hazard: (item.type === "equipment") ? (item.system.hazard ?? "") : "",
        effects: (item.system.effects ?? []).map((effect, index) => ({
          addTo: effect.addTo || ((effect.alongside || effect.withItem || effect.snare || effect.atResult || (effect.atMargin !== null && effect.atMargin !== undefined) || (effect.cost && !PAID_ON_USE.has(item.type)) || effect.trigger || (effect.onWay > 0) || effect.optional || effect.setAction || effect.setMaintain || effect.setArea || effect.areaTimes || effect.damageTimes || effect.checkBonus || effect.defensePenalty || effect.afterHits || (effect.inZone && !effect.placesZone && !effect.endsZone)) ? "*" : ""),
          action: effect.action || item.system.action || "",
          index,
          label: effect.label || game.i18n.localize("SAGA.Effect.use"),
          tooltip: `${game.i18n.localize(`SAGA.Effect.applies.${effect.applies}`)}, ${game.i18n.localize(`SAGA.Effect.duration.${effect.duration}`)}`
        })).filter(effect => !effect.addTo), // those ride along with another talent's button
        worn: !!item.system.equipped,
        levels: item.system.levels,
        tags: [...this.#tags(item), ...(item.flags?.["saga-edition"]?.coated?.name ? [game.i18n.format("SAGA.Hazard.onIt", { poison: item.flags["saga-edition"].coated.name })] : [])],
        description: expanded ? await foundry.applications.ux.TextEditor.implementation.enrichHTML(
          item.system.description, { relativeTo: item, secrets: item.isOwner }) : ""
      });
    }
    for ( const list of Object.values(rows) ) list.sort((a, b) => a.item.sort - b.item.sort);
    return rows;
  }

  /** Short facts shown beside an item's name, so the list answers questions without opening anything. */
  #tags(item) {
    const s = item.system;
    const bonus = (key, n) => `${game.i18n.localize(key)} ${signed(n)}`;
    switch ( item.type ) {
      case "class": return [
        `d${s.hitDie}`,
        game.i18n.localize(`SAGA.Class.babTag.${s.bab}`),
        ...["reflex", "fortitude", "will"].filter(key => s[key]).map(key => bonus(`SAGA.Defense.${key}`, s[key]))
      ];
      case "weapon": {
        // Light, one-handed, two-handed or too large, for this character.
        const handling = weaponHandling(s.size, this.actor.system.size, Object.keys(SAGA.sizes));
        const types = [s.damageType, s.damageTypeAlt].filter(Boolean).map(type => game.i18n.localize(`SAGA.DamageType.${type}`))
          .join(s.damageTypeMode === "or" ? " / " : " + ");
        return [s.damage2 ? `${s.damage}/${s.damage2}` : s.damage, types, s.group, handling ? game.i18n.localize(`SAGA.Handling.${handling}`) : null,
          s.reach ? game.i18n.format("SAGA.Item.ReachTag", { reach: s.reach }) : null, s.thrown ? game.i18n.localize("SAGA.Item.ThrownTag") : null].filter(Boolean);
      }
      case "armor": return [
        game.i18n.localize(`SAGA.ArmorType.${s.armorType}`),
        bonus("SAGA.Defense.reflex", s.reflex),
        s.fortitude ? bonus("SAGA.Defense.fortitude", s.fortitude) : null,
        s.maxDex === null ? null : bonus("SAGA.Item.MaxDexShort", s.maxDex),
        s.shieldRating ? game.i18n.format("SAGA.Item.ShieldTag", { now: s.active ? s.shieldCurrent : s.shieldRating, rating: s.shieldRating }) : null,
        (s.shieldRating && s.charges) ? game.i18n.format("SAGA.Item.ChargesTag", { left: s.chargesLeft, charges: s.charges }) : null,
        (s.fit && (s.fit !== "medium")) ? game.i18n.format("SAGA.Item.FitTag", { size: game.i18n.localize(SAGA.sizes[s.fit].label) }) : null,
        s.powered ? game.i18n.localize("SAGA.Item.PoweredTag") : null
      ].filter(Boolean);
      case "equipment": return [
        ((s.quantity === 1) || s.stackable) ? null : `\u00d7${s.quantity}`,
        s.weight ? `${s.weight} kg` : null
      ].filter(Boolean);
      default: return [];
    }
  }

  /** Group rows under a heading, keeping headings in alphabetical order. */
  #group(rows, getKey, fallback) {
    const groups = new Map();
    for ( const row of rows ) {
      const key = getKey(row) || fallback;
      if ( !groups.has(key) ) groups.set(key, []);
      groups.get(key).push(row);
    }
    return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([label, list]) => ({ label, rows: list }));
  }

  /** A suite of use-once abilities (Force powers, starship maneuvers) and the skill that drives it. */
  #suite(rows, skillTotal, skill) {
    return {
      rows,
      skill,
      skillTotal: signed(skillTotal),
      ready: rows.filter(row => !row.spent).length,
      total: rows.length,
      anySpent: rows.some(row => row.spent),
      // Where the dark side is strong: what that gives, and what it costs.
      site: siteText(this.actor)
    };
  }

  /** Dropping a class is gaining a level in it. The class item is added only the first time. */
  async _onDropItem(event, item) {
    // Out of the workstation's loot: it is taken, not copied.
    if ( item.parent?.type === "workstation" ) return (await import("../workstation.mjs")).takeLoot(item, this.actor);
    // Out of a vehicle's cargo, the same.
    if ( (item.parent?.type === "vehicle") && (item.type !== "vehicleSystem") ) return (await import("../cargo.mjs")).takeCargo(item, this.actor);
    // A droid part bought in a shop becomes the system it is once it is put on a droid.
    if ( item.getFlag?.("saga-edition", "part") && isDroid(this.actor) ) {
      const { partOf, usePart } = await import("../shop.mjs"), system = await partOf(item, "droidSystem");
      if ( system && await (await import("../workstation.mjs")).partToStation(this.actor, item, system) ) return null;
      if ( system ) { const made = await this._onDropItem(event, system); if ( made ) await usePart(item); return made; }
    }
    // Out of another character's hands: it is handed over, not copied. (One in a compendium has nothing to give.)
    if ( (item.parent instanceof foundry.documents.Actor) && (item.parent !== this.actor) && !item.inCompendium && OBJECTS.includes(item.type) && this.actor.isOwner ) return handOver(item, this.actor);
    // Some species are only for followers.
    if ( (item.type === "species") && item.system.followersOnly && (item.parent !== this.actor) && !this.actor.system.isFollower ) { ui.notifications.warn("SAGA.Follower.notAlone", { localize: true }); return null; }
    // A character has one species: a new one replaces the old, and sets size and base speed.
    if ( (item.type === "species") && (item.parent !== this.actor) && this.actor.isOwner ) {
      const old = this.actor.itemTypes.species.map(s => s.id);
      const data = item.toObject();
      // A species with alternative ability modifiers asks which one this character has.
      // (A few are buttons; many are a list, and so is what it keeps, the bonus feat or the trained skill.)
      const asks = (data.system.variants?.length > 0) && !data.system.variant;
      if ( data.system.featOrSkill || (asks && (data.system.variants.length > 6)) ) {
        const L = key => foundry.utils.escapeHTML(game.i18n.localize(`SAGA.Species.${key}`));
        const row = (name, label, options) => `<div class="form-group"><label>${label}</label><div class="form-fields"><select name="${name}">${options}</select></div></div>`;
        const picked = await foundry.applications.api.DialogV2.prompt({ window: { title: item.name }, position: { width: 420 }, rejectClose: false,
          content: `${asks ? row("variant", L("variantLabel"), data.system.variants.map(v => `<option>${foundry.utils.escapeHTML(v.label)}</option>`).join("")) : ""}${data.system.featOrSkill ? row("keeps", L("keeps"), `<option value="feat">${L("keepsFeat")}</option><option value="skill">${L("keepsSkill")}</option>`) : ""}`,
          ok: { label: L("take"), callback: (event, button) => new foundry.applications.ux.FormDataExtended(button.form).object } });
        if ( !picked ) return null;
        if ( picked.variant ) data.system.variant = picked.variant;
        if ( picked.keeps ) { data.system.bonusFeats = (picked.keeps === "feat") ? 1 : 0; data.system.bonusTrainedSkills = (picked.keeps === "skill") ? 1 : 0; }
      }
      else if ( asks ) {
        const pick = await foundry.applications.api.DialogV2.wait({
          window: { title: item.name },
          content: `<p>${game.i18n.localize("SAGA.Species.variantAsk")}</p>`,
          buttons: data.system.variants.map((v, i) => ({ action: `v${i}`, label: v.label, callback: () => v.label })),
          rejectClose: false
        });
        if ( !pick ) return null;
        data.system.variant = pick;
      }
      // Bonus feats chosen from a few: each asked now, and then held by name.
      for ( const entry of [...(data.system.featChoices ?? [])] ) {
        const options = entry.split("|").map(text => text.trim()).filter(Boolean);
        const pick = (options.length < 2) ? options[0] : (options.length > 5) ? (await (await import("../picker.mjs")).pickFrom(options.map(name => ({ id: name, name, img: "icons/svg/book.svg", words: "" })), { title: item.name }))?.id : await foundry.applications.api.DialogV2.wait({ window: { title: game.i18n.localize("SAGA.Species.chooseFeat") },
          content: `<p>${foundry.utils.escapeHTML(item.name)}</p>`, buttons: options.map((option, i) => ({ action: `f${i}`, label: option, callback: () => option })), rejectClose: false });
        if ( !pick ) return null;
        data.system.grantsFeats = [...(data.system.grantsFeats ?? []), pick];
      }
      // One exotic weapon it is at home with ("@chosen" among those): picked from the compendium, by name.
      if ( !data.system.weaponGroup && [...(data.system.familiarWeapons ?? [])].some(name => String(name).startsWith("@chosen")) ) {
        const all = await game.packs.get("saga-edition.weapons")?.getIndex({ fields: ["img", "system.group"] }) ?? [];
        const usual = ["grenades", "pistols", "rifles", "lightsabers", "simple weapons", "heavy weapons", "advanced melee weapons", "vehicle weapons"];
        const got = await (await import("../picker.mjs")).pickFrom([...new Map([...all].filter(e => e.system?.group && !usual.includes(e.system.group.toLowerCase())).map(e => [e.system.group, e])).values()].map(e => ({ id: e.system.group, name: e.system.group, img: e.img, words: "" })), { title: item.name });
        if ( !got ) return null;
        data.system.weaponGroup = got.id;
      }
      // The climate it is adapted to, or the cybernetic enhancement or bio-implant it begins with: chosen now, and kept on the species.
      let begins = null;
      if ( (data.system.picks === "climate") && !data.system.chosen ) {
        const pick = await foundry.applications.api.DialogV2.wait({ window: { title: item.name }, rejectClose: false, content: `<p>${foundry.utils.escapeHTML(game.i18n.localize("SAGA.Species.climateAsk"))}</p>`,
          buttons: CONFIG.SAGA.climates.map(key => ({ action: key, label: game.i18n.localize(`SAGA.Species.climate.${key}`), callback: () => key })) });
        if ( !pick ) return null;
        data.system.chosen = pick;
      }
      if ( ["cybernetic", "bioImplant"].includes(data.system.picks) && !data.system.chosen ) {
        const gear = game.packs.get("saga-edition.equipment"), all = await gear?.getIndex({ fields: ["img", "system.implant", "system.category"] }) ?? [];
        const got = await (await import("../picker.mjs")).pickFrom([...all].filter(e => e.system?.implant === data.system.picks).map(e => ({ id: e._id, name: e.name, img: e.img, words: e.system.category ?? "" })), { title: item.name });
        if ( !got ) return null;
        begins = (await gear.getDocument(got.id))?.toObject() ?? null;
        if ( begins ) { delete begins._id; data.system.chosen = begins.name; }
      }
      // Scores all its members have: written over the character's own only when told to.
      const scores = Object.fromEntries([...String(data.system.startingScores ?? "").matchAll(/\b(str|dex|con|int|wis|cha)\s+(\d+)/gi)].map(m => [m[1].toLowerCase(), Number(m[2])]));
      const setScores = Object.keys(scores).length && await foundry.applications.api.DialogV2.confirm({ window: { title: item.name }, rejectClose: false,
        content: `<p>${foundry.utils.escapeHTML(game.i18n.format("SAGA.Species.scoresAsk", { scores: Object.entries(scores).map(([k, v]) => `${game.i18n.localize(`SAGA.Ability.${k}`)} ${v}`).join(", ") }))}</p>` });
      const made = await this.actor.createEmbeddedDocuments("Item", [data]);
      if ( begins ) await this.actor.createEmbeddedDocuments("Item", [begins]);
      if ( setScores ) await this.actor.update(Object.fromEntries(Object.entries(scores).map(([k, v]) => [`system.abilities.${k}.value`, v])));
      old.push(...this.actor.itemTypes.weapon.filter(w => w.getFlag("saga-edition", "fromSpecies")).map(w => w.id));
      if ( old.length ) await this.actor.deleteEmbeddedDocuments("Item", old);
      const wanted = [...(item.system.naturalWeapons ?? [])].map(name => name.trim().toLowerCase()).filter(Boolean);
      const pack = wanted.length ? game.packs.get("saga-edition.weapons") : null;
      if ( pack ) {
        const entries = pack.index.filter(e => wanted.includes(e.name.trim().toLowerCase()));
        const weapons = (await Promise.all(entries.map(e => pack.getDocument(e._id)))).map(w => {
          const o = w.toObject();
          foundry.utils.setProperty(o, "flags.saga-edition.fromSpecies", true);
          return o;
        });
        if ( weapons.length ) await this.actor.createEmbeddedDocuments("Item", weapons);
      }
      // Gear its members start with: from the armor and equipment compendiums, by name.
      const kit = [...(item.system.givesGear ?? [])].map(name => name.trim().toLowerCase()).filter(Boolean);
      for ( const id of (kit.length ? ["saga-edition.armor", "saga-edition.equipment"] : []) ) {
        const gearPack = game.packs.get(id);
        const found = gearPack ? gearPack.index.filter(e => kit.includes(e.name.trim().toLowerCase())) : [];
        // (What it must wear, it comes wearing.)
        const needs = parseNeeds(item.system.needsWorn).map(n => n.gear.toLowerCase());
        const gear = (await Promise.all(found.map(e => gearPack.getDocument(e._id)))).map(g => { const o = g.toObject(); delete o._id; if ( needs.includes(g.name.trim().toLowerCase()) ) o.system.carry = "worn"; return o; });
        if ( gear.length ) await this.actor.createEmbeddedDocuments("Item", gear);
      }
      // (A choice of the species may have a size and speed of its own.)
      const variantNow = (data.system.variants ?? []).find(v => v.label === data.system.variant);
      await this.actor.update({ "system.size": variantNow?.size || item.system.size, "system.speed": variantNow?.speed || item.system.speed });
      // A droid chassis makes the character a droid of its degree, and comes with its systems.
      if ( item.system.droidDegree > 0 ) {
        await this.actor.update({ "system.noConstitution": true, "system.hasDroidSystems": true, "system.droid.degree": item.system.droidDegree });
        const gone = this.actor.itemTypes.droidSystem.filter(s => s.getFlag("saga-edition", "fromChassis")).map(s => s.id);
        if ( gone.length ) await this.actor.deleteEmbeddedDocuments("Item", gone);
        const systemsPack = game.packs.get("saga-edition.droid-systems");
        // "Walking | Tracked | Wheeled": the chassis is built with one of them, chosen now.
        const listed = [];
        for ( const entry of (item.system.droidSystems ?? []) ) {
          const options = entry.split("|").map(text => text.trim()).filter(Boolean);
          if ( options.length < 2 ) { listed.push(entry); continue; }
          const picked = await foundry.applications.api.DialogV2.prompt({
            window: { title: game.i18n.format("SAGA.Droid.chooseSystem", { name: item.name }), icon: "fa-solid fa-gears" }, classes: ["saga", "saga-roll-window"], position: { width: 380 },
            content: `<div class="saga-roll-dialog"><div class="form-group"><label>${game.i18n.localize("SAGA.Droid.chooseSystemLabel")}</label><div class="form-fields">
              <select name="pick">${options.map(option => `<option>${foundry.utils.escapeHTML(option)}</option>`).join("")}</select></div></div></div>`,
            ok: { callback: (event, button) => button.form.elements.pick.value }, rejectClose: false });
          listed.push(picked || options[0]);
        }
        const wantedSystems = listed.map(entry => /^(.*?)(?:\s*[x\u00d7*]\s*(\d+))?$/.exec(entry.trim())).filter(Boolean).map(m => ({ name: m[1].trim().toLowerCase(), quantity: Number(m[2]) || 1 }));
        const built = [];
        for ( const want of (systemsPack ? wantedSystems : []) ) {
          const entry = systemsPack.index.find(e => e.name.trim().toLowerCase() === want.name);
          if ( !entry ) continue;
          const o = (await systemsPack.getDocument(entry._id)).toObject();
          o.system.quantity = want.quantity;
          foundry.utils.setProperty(o, "flags.saga-edition.fromChassis", true);
          built.push(o);
        }
        if ( built.length ) await this.actor.createEmbeddedDocuments("Item", built);
      }
      return made[0] ?? null;
    }
    // A Force tradition has its own conditions for joining.
    if ( (item.type === "forceTradition") && (item.parent !== this.actor) && !mayJoinTradition(this.actor, item) ) return null;
    // A Force power nobody knows any more is learned from a holocron.
    if ( (item.parent !== this.actor) && !mayLearn(this.actor, item) ) return null;
    // One destiny is pursued at a time; the fulfilled ones are kept.
    if ( (item.type === "destiny") && (item.parent !== this.actor) && !mayTakeDestiny(this.actor) ) return null;
    // A rule the world leaves out takes nothing; and a character has one background.
    if ( (item.parent !== this.actor) && (((item.type === "destiny") && (SAGA.options?.destinies === false)) || ((item.type === "background") && !SAGA.options?.backgrounds)) ) { ui.notifications.warn(game.i18n.format("SAGA.Background.ruleOff", { type: game.i18n.localize(`TYPES.Item.${item.type}`) })); return null; }
    if ( (item.type === "background") && (item.parent !== this.actor) && (this.actor.itemTypes.background ?? []).length ) { ui.notifications.warn(game.i18n.localize("SAGA.Background.onlyOne")); return null; }
    // A droid has no connection to the Force.
    if ( isDroid(this.actor) && (item.parent !== this.actor) && ((item.type === "forcePower") || ((item.type === "feat") && item.system.rules?.has("forceSensitivity"))) ) {
      ui.notifications.warn("SAGA.Droid.noForce", { localize: true });
      return null;
    }
    // A feat or a talent is taken only by one who may have it.
    if ( ["feat", "talent"].includes(item.type) && (item.parent !== this.actor) && this.actor.isOwner && (this.actor.type === "character") && !(await this.#mayTake(item)) ) return null;
    // A cybernetic, implant or bio-implant is installed: what that takes is said, and its rejection rolled.
    if ( (item.type === "equipment") && item.system.implant && (item.parent !== this.actor) && this.actor.isOwner ) return installPart(this.actor, item);
    if ( (item.type !== "class") || (item.parent === this.actor) || !this.actor.isOwner ) {
      return super._onDropItem(event, item);
    }
    if ( isDroid(this.actor) && item.system.noDroids ) { ui.notifications.warn(game.i18n.format("SAGA.Droid.noClass", { name: item.name })); return null; }
    if ( !this.#mayGainLevel() ) return null;
    const find = () => this.actor.itemTypes.class.find(c => c.name === item.name);
    let cls = find();
    // A prestige class has conditions for its first level. A player who does not meet them is told which;
    // the GM is told too and may let it stand.
    if ( !cls && item.system.prestige ) {
      const unmet = prestigeUnmet(item.system, prestigeWho(this.actor)).map(u => game.i18n.format(`SAGA.Prestige.unmet.${u.key}`, { ...u.data, skill: u.data.skill ? game.i18n.localize(`SAGA.Skill.${u.data.skill}`) : "" }));
      if ( unmet.length ) {
        const list = `<p>${game.i18n.format("SAGA.Prestige.notMet", { name: item.name })}</p><ul>${unmet.map(line => `<li>${foundry.utils.escapeHTML(line)}</li>`).join("")}</ul>`;
        if ( !game.user.isGM ) { ui.notifications.warn(`${game.i18n.format("SAGA.Prestige.notMet", { name: item.name })} ${unmet.join("; ")}`); return null; }
        const sure = await foundry.applications.api.DialogV2.confirm({ window: { title: item.name }, content: `${list}<p>${game.i18n.localize("SAGA.Prestige.anyway")}</p>`, rejectClose: false });
        if ( !sure ) return null;
      }
    }
    if ( !cls ) {
      // Bring the class in with no levels of its own: the history counts them.
      const data = item.toObject();
      data.system.levels = 0;
      await this.actor.createEmbeddedDocuments("Item", [data]);
      cls = find();
    }
    if ( cls ) await this.#gainLevel(cls.id);
    return cls ?? null;
  }

  /* -------------------------------------------- */
  /*  Rolls                                       */
  /* -------------------------------------------- */

  /** Open the skill uses panel at one skill. */
  static #skillUses(event, target) {
    return openUsePanel(this.actor, target.dataset.skill);
  }

  static async #rollSkill(event, target) {
    const key = target.dataset.skill;
    // An immobilized creature makes no checks with the skills of movement.
    if ( this.actor.statuses.has("immobilized") && movementSkill(key) ) return ui.notifications.warn("SAGA.Conditions.noMovementSkill", { localize: true });
    // A plain check of the skill; a shift-click rolls it at once. Its uses are behind the book beside its name.
    return rollUse(this.actor, key, null, { prompt: promptCheck, fast: event.shiftKey });
  }

  static async #rollAbility(event, target) {
    const key = target.dataset.ability;
    const system = this.actor.system;
    const { rollStandIn, whereFacts } = await import("../skilluse.mjs"), stood = event.shiftKey ? undefined : await rollStandIn(this.actor, `ability.${key}`);
    if ( stood !== undefined ) return stood;
    // Another creature targeted: the check may be made to help theirs (Aid Another, for an ability check as for a skill's).
    const { rollAbilityAid, endAbilityEffects } = await import("../skilluse.mjs"), aided = await rollAbilityAid(this.actor, key, { prompt: promptCheck, fast: event.shiftKey });
    if ( aided !== undefined ) return aided;
    const message = await promptCheck(this.actor, {
      // An ability check is the die and the ability's modifier (Core Rulebook, Abilities: "Ability Checks"): no level in it.
      mod: system.abilities[key].mod + system.conditionPenalty
        + (system.modifiers.totals[`ability.${key}`] ?? 0),
      flavor: game.i18n.format("SAGA.Roll.AbilityCheck", { ability: game.i18n.localize(SAGA.abilities[key]) }),
      targets: [`ability.${key}`],
      // Where it is made (aboard a starship), for what is tied to that.
      use: { when: whereFacts(this.actor) },
      fast: event.shiftKey
    });
    // What was waiting for the next check of this ability is used up.
    if ( message ) await endAbilityEffects(this.actor, key, message);
    // Strength, with a wall or the like targeted: an attempt to break it.
    if ( (key === "str") && message ) await (await import("../objects.mjs")).forceThing(this.actor, message);
    return message;
  }

  static #rollAttack(event, target) {
    const kind = target.dataset.attack;
    // With nothing else named, a melee attack is made with the body: it has damage of its own.
    const strike = (kind === "melee") ? unarmedStrike(this.actor) : null;
    if ( strike ) return rollWeaponAttack(this.actor, strike, { fast: event.shiftKey });
    return promptCheck(this.actor, {
      mod: this.actor.system.attack[kind],
      flavor: game.i18n.localize(`SAGA.Roll.${kind}Attack`),
      targets: [`attack.${kind}`],
      attack: { kind, group: "" },
      fast: event.shiftKey
    });
  }

  static #rollUnarmedDamage() {
    const strike = unarmedStrike(this.actor);
    if ( strike ) return rollWeaponDamage(this.actor, strike);
  }

  static #rollWeaponAttack(event, target) {
    return rollWeaponAttack(this.actor, this.#item(target), { asClub: !!target.dataset.club, thrown: !!target.dataset.thrown, fast: event.shiftKey });
  }

  static #rollWeaponDamage(event, target) {
    return rollWeaponDamage(this.actor, this.#item(target), { asClub: !!target.dataset.club, thrown: !!target.dataset.thrown });
  }

  /** Catch a second wind, listing anything a talent adds to it. */
  static async #secondWind() {
    return catchSecondWind(this.actor, rollModifiers(this.actor.system.modifiers.reminders, ["secondWind"]).notes);
  }

  /* -------------------------------------------- */
  /*  Sheet actions                               */
  /* -------------------------------------------- */

  #item(target) {
    return this.actor.items.get(target.closest("[data-item-id]")?.dataset.itemId);
  }

  /** What the creature felt toward one character goes: it stands toward them as toward everyone. */
  static async #clearAttitude(event, target) {
    if ( game.user.isGM ) await this.actor.unsetFlag("saga-edition", `attitudes.${target.dataset.id}`);
  }

  static #setCondition(event, target) {
    return this.actor.update({ "system.condition": Number(target.dataset.step) });
  }

  static #toggleItem(event, target) {
    const id = target.closest("[data-item-id]").dataset.itemId;
    if ( !this.#expanded.delete(id) ) this.#expanded.add(id);
    return this.render();
  }

  /** Use one of a talent's or feat's buffs or debuffs: on yourself, or on your targets. */
  /** Use a thing that is a hazard (a dose of poison) on whoever is targeted: the hazard attacks, and one of a stack is used up. */
  static async #useHazard(event, target) {
    const item = this.#item(target);
    if ( !item?.system.hazard ) return;
    if ( item.system.stackable && !(item.system.quantity > 0) ) return ui.notifications.warn(game.i18n.format("SAGA.Stack.noneToGive", { name: item.name }));
    const { hazardByName, hazardAttack } = await import("../hazards.mjs");
    const hazard = await hazardByName(item.system.hazard);
    if ( !hazard ) return ui.notifications.warn(game.i18n.format("SAGA.Hazard.unknown", { name: item.system.hazard }));
    // A contact poison may instead go on a weapon in hand: it is then for that weapon's next hit that deals damage.
    const blades = (hazard.system.kinds ?? []).includes?.("contact") || [...(hazard.system.kinds ?? [])].includes("contact")
      ? (this.actor.itemTypes.weapon ?? []).filter((await import("../poison.mjs")).takesContact) : [];
    if ( blades.length ) {
      const { coatWeapon } = await import("../hazards.mjs"), how = await foundry.applications.api.DialogV2.wait({ window: { title: item.name }, rejectClose: false,
        content: `<p>${foundry.utils.escapeHTML(game.i18n.format("SAGA.Hazard.coatAsk", { name: item.name }))}</p>`,
        buttons: [{ action: "now", label: game.i18n.localize("SAGA.Hazard.useNow") }, ...blades.map(w => ({ action: w.id, label: game.i18n.format("SAGA.Hazard.coatOn", { weapon: w.name }) }))] });
      if ( !how ) return;
      if ( how !== "now" ) return coatWeapon(this.actor, item, this.actor.items.get(how));
    }
    // An explosive or a mine is put down first, and set.
    if ( hazard.system.explosive ) return (await import("../explosives.mjs")).setExplosive(hazard, { actor: this.actor, item });
    const card = await hazardAttack(hazard);
    if ( card?.id && item.system.stackable && (item.system.quantity > 0) ) await item.update({ "system.quantity": item.system.quantity - 1 });
  }

  /** An immunity of the creature's own: the first it does not have yet. */
  static #addImmunity() {
    const list = foundry.utils.deepClone(this.actor._source.system.immunities ?? []);
    const has = new Set((this.actor.system.immune ?? []).map(i => i.key)), keys = Object.keys(SAGA.immunities);
    list.push({ kind: keys.find(key => !has.has(key)) ?? keys[0], upTo: null, note: "" });
    return this.actor.update({ "system.immunities": list });
  }

  static #removeImmunity(event, target) {
    const list = foundry.utils.deepClone(this.actor._source.system.immunities ?? []);
    list.splice(Number(target.dataset.index), 1);
    return this.actor.update({ "system.immunities": list });
  }

  /** A sense of the creature's own: the first it does not have yet. */
  static #addSense() {
    const senses = foundry.utils.deepClone(this.actor._source.system.senses ?? []);
    const has = new Set((this.actor.system.sensed ?? []).map(s => s.kind));
    senses.push({ kind: SAGA.creatureSenses.find(kind => !has.has(kind)) ?? SAGA.creatureSenses[0], range: null });
    return this.actor.update({ "system.senses": senses });
  }

  static #removeSense(event, target) {
    const senses = foundry.utils.deepClone(this.actor._source.system.senses ?? []);
    senses.splice(Number(target.dataset.index), 1);
    return this.actor.update({ "system.senses": senses });
  }

  /** Put a new energy cell in an upgrade that runs on one. */
  static #newCell(event, target) {
    const item = this.#item(target);
    return item ? newCell(this.actor, item) : null;
  }

  /** One use of an upgrade that drains its cell each time. */
  static #useCharge(event, target) {
    const item = this.#item(target);
    return item ? useCharge(this.actor, item) : null;
  }

  /** Roll one skill use from its shortcut. A shift-click rolls it at once. */
  static #rollUse(event, target) {
    const use = findUse(target.dataset.use, this.actor);
    return use ? rollUse(this.actor, target.dataset.skill, use, { prompt: promptCheck, fast: event.shiftKey }) : null;
  }

  /** Switch a stand-in skill on or off: with it off, the skill is rolled as itself. */
  static #toggleStandIn(event, target) {
    const off = new Set(this.actor.system.plainSkills ?? []);
    if ( target.checked ) off.delete(target.dataset.skill); else off.add(target.dataset.skill);
    return this.actor.update({ "system.plainSkills": [...off] });
  }

  static #useEffect(event, target) {
    return useEffect(this.actor, this.#item(target), Number(target.dataset.index));
  }

  /** Something the creature does that is a hazard of its own: it attacks whoever it reaches or whoever is targeted. */
  static async #useOwnedHazard(event, target) {
    const { useOwnedHazard } = await import("../hazards.mjs");
    return useOwnedHazard(this.actor, this.#item(target));
  }

  /** One of a background's relevant skills is taken as a class skill, or given back: so many may be taken. */
  static #pickBackgroundSkill(event, target) {
    const item = this.#item(target), key = target.dataset.skill;
    if ( !item ) return;
    const b = item.system, taken = [...b.chosen].filter(k => b.relevant.includes(k));
    const next = taken.includes(key) ? taken.filter(k => k !== key) : (taken.length < b.picks) ? [...taken, key] : (b.picks === 1) ? [key] : null;
    if ( !next ) return ui.notifications.warn(game.i18n.format("SAGA.Background.noMore", { picks: b.picks }));
    return item.update({ "system.chosen": next });
  }

  static #grab() { return grab(this.actor); }
  static #mountUp() { return mountUp(this.actor); }
  static #classPick(event, target) { return choosePick(this.actor, this.actor.items.get(target.closest("[data-item-id]").dataset.itemId)); }
  static #classUnpick(event, target) { return unpick(this.actor.items.get(target.closest("[data-item-id]").dataset.itemId), target.dataset.talent); }
  static #classGoods(event, target) { return takeGoods(this.actor, this.actor.items.get(target.closest("[data-item-id]").dataset.itemId), Number(target.dataset.index)); }
  static #grapple() { return grapple(this.actor); }
  static #breakGrab() { return breakGrab(this.actor); }
  static #releaseHold(event, target) { return release(this.actor, game.scenes.get(target.dataset.scene)?.tokens.get(target.dataset.token) ?? null); }
  // Languages are chosen by search, never typed; one more than allowed is refused to a player (languages.mjs).
  static #addLanguage() { return addLanguage(this.actor); }
  static #removeLanguage(event, target) { return removeLanguage(this.actor, Number(target.dataset.index)); }
  static #toggleHeard(event, target) { return toggleHeard(this.actor, Number(target.dataset.index)); }
  static #translateLanguage() { return translate(this.actor); }
  static #forgetTranslated(event, target) { return forgetTranslated(this.actor, target.dataset.name); }

  /** A spent ability is ready again. */
  static #resetAbility(event, target) { return this.#item(target)?.update({ "system.used": false }); }

  static #addSpeed() { return this.actor.update({ "system.speeds": [...this.actor.system.toObject().speeds, { mode: "fly", squares: this.actor.system.speed }] }); }
  static #removeSpeed(event, target) { const list = this.actor.system.toObject().speeds; list.splice(Number(target.dataset.index), 1); return this.actor.update({ "system.speeds": list }); }

  /** Remove a buff or debuff from this character. */
  static #removeEffect(event, target) {
    return this.actor.effects.get(target.closest("[data-effect-id]").dataset.effectId)?.delete();
  }

  /** Hold a melee weapon in one hand or two. */
  /**
   * Whether the creature has the hands to hold an item in so many of them, counting what it already holds.
   * Says why not when it has not.
   */
  #handsFor(item, wanted = 1) {
    const system = this.actor.system, sizes = Object.keys(SAGA.sizes);
    const needs = (thing, hands) => ((thing.type === "weapon") && !((hands === 1) && system.rules?.has("oneHandGrip")) && (weaponHandling(thing.system.size, system.size, sizes) === "twoHanded")) ? 2 : hands;
    const others = [...this.actor.itemTypes.weapon, ...this.actor.itemTypes.equipment, ...this.actor.itemTypes.armor].filter(other => (other.id !== item.id) && (other.system.carry === "held"));
    const full = others.reduce((sum, other) => sum + needs(other, other.system.hands ?? 1), 0);
    const need = needs(item, wanted), max = system.hands?.max ?? SAGA.defaultHands;
    if ( full + need <= max ) return true;
    ui.notifications.warn(game.i18n.format("SAGA.Carry.noHands", { item: item.name, need, free: Math.max(0, max - full), held: others.map(other => other.name).join(", ") }));
    return false;
  }

  static #toggleGrip(event, target) {
    const item = this.#item(target);
    // Taking it in both hands needs the other hand free.
    if ( item && (item.system.hands !== 2) && (item.system.carry === "held") && !this.#handsFor(item, 2) ) return null;
    return item?.update({ "system.hands": item.system.hands === 2 ? 1 : 2 });
  }

  /** Mark a limited-use talent or feat as used, or ready again. */
  static #toggleUsed(event, target) {
    const item = this.#item(target);
    if ( !item ) return;
    // Used up: make it ready again. Otherwise spend one use.
    if ( usedUp(item) ) return giveBackUses(item);
    return SagaActorSheet.#actThen(this.actor, item, () => spendItemUse(item));
  }

  /** Switch an activated talent or feat on or off. Its bonuses apply only while it is on. */
  static async #toggleActive(event, target) {
    const item = this.#item(target);
    if ( !item ) return;
    const on = !item.system.active;
    // A lightsaber's crystal: its benefit comes with being attuned to the weapon.
    const saber = on ? crystalIn(item) : null;
    if ( saber ) return attune(this.actor, saber);
    // What runs on an energy cell needs something left in it.
    const dry = on ? noPower(this.actor, item) : "";
    if ( dry ) return ui.notifications.warn(game.i18n.format("SAGA.Run.noPower", { name: dry }));
    // A thing that runs on charges (a jet pack) needs one left.
    const { runsOnCharges, switchOn, raiseShield } = await import("../charges.mjs"), charged = on && runsOnCharges(item);
    if ( charged && !(item.system.chargesLeft > 0) ) return ui.notifications.warn(game.i18n.format("SAGA.Charge.none", { name: item.name }));
    // Switching something on takes the action it is marked with.
    const cost = actionFor(this.actor.system.modifiers?.reminders, "switch", item.system.action, item.system.actionTimes ?? 1, { tags: [item.name, ...(item.system.tags ?? [])].map(t => String(t).trim().toLowerCase()) });
    if ( on && !(await takeAction(this.actor, cost.kind, { times: cost.times, what: item.name, deed: ["armor", "equipment", "weapon", "droidSystem"].includes(item.type) ? "activate" : "" })) ) return;
    if ( charged ) return switchOn(this.actor, item);
    if ( !(item.system.shieldRating > 0) ) return item.update({ "system.active": on });
    if ( !on ) return item.update({ "system.active": false, "system.shieldCurrent": 0 });
    // An energy shield: once an encounter, for one charge. It comes up at its full rating.
    return raiseShield(item);
  }

  /** A new encounter or a new day: everything limited to that span is ready again. */
  static async #resetUses(event, target) {
    const day = target.dataset.limit === "day";
    if ( day ) return (await import("../time.mjs")).newDayFor(this.actor);
    // A new encounter allows another second wind.
    await this.actor.update({ "system.secondWind.spent": false });
    await endSpan(this.actor, "encounter");
    return refreshUses(this.actor, "encounter");
  }

  static #spendDestinyPoint() {
    return spendDestinyPoint(this.actor, { rollCrit: (actor, weapon) => rollWeaponDamage(actor, weapon, { crit: true }) });
  }

  static #destinyBonus() { return grantDestinyBonus(this.actor); }

  static #destinyPenalty() { return applyDestinyPenalty(this.actor); }

  static #destinyFulfil() { return fulfilDestiny(this.actor); }

  static #destinySacrifice() { return nobleSacrifice(this.actor); }

  static #destinyHeirloom() { return leaveHeirloom(this.actor); }

  static #destinyVengeance() { return offerVengeance(this.actor); }

  /** Take the action an item is marked with, then do what using it does. Called off, nothing happens. */
  static async #actThen(actor, item, then) {
    if ( !(await takeAction(actor, item.system.action, { times: item.system.actionTimes ?? 1, what: item.name })) ) return;
    return then();
  }

  /** A follower's card or an order on the Followers tab. */
  static #apprenticeDo(event, target) { return apprenticeAct(target.dataset.apprentice ? game.actors.get(target.dataset.apprentice) : this.actor, target.dataset.do); }
  static #droidDo(event, target) { return droidAct(this.actor, target.dataset, event); }
  static #openProtocol() { return openProtocol(this.actor); }
  static #openCommander() { return commanderOf(this.actor)?.sheet.render({ force: true }); }
  static #followerDo(event, target) { return followerAct(this.actor, target.dataset, event); }

  static #recover() { return recover(this.actor); }

  static #delay() { return delay(this.actor); }

  static #actNow() { return actNow(this.actor); }

  static #ready() { return ready(this.actor); }

  static #takeReadied() { return takeReadied(this.actor); }

  static #toggleProne() { return toggleProne(this.actor); }

  static #toggleSqueeze() { return toggleSqueeze(this.actor); }

  static #rechargeShield() { return rechargeShield(this.actor); }

  static #repairDroid() { return repairDroid(this.actor); }

  static #toggleShutDown() { return toggleShutDown(this.actor); }

  static #rechargeDroid() { return rechargeDroid(this.actor); }
  static #countRunning() { return game.user.isGM ? countRunning(this.actor) : null; }
  static #reopenPart(event, target) { return game.user.isGM ? reopenPart(this.actor, target.dataset.part) : null; }
  static #fitDroid(event, target) { return fitDroidSystem(this.actor, target.dataset.category, target.dataset.skill); }
  static #maintainDroid() { return maintenanceCheck(this.actor); }
  /** The GM says who built this droid, for one built before that was kept: picked by search; nobody, to clear it. */
  static async #pickDroidBuilder() {
    if ( !game.user.isGM ) return;
    const { pickFrom } = await import("../picker.mjs"), { builtChange } = await import("../yard.mjs"), V = key => game.i18n.localize(`SAGA.Vehicle.${key}`);
    const list = [{ id: "", name: V("nobody"), img: "icons/svg/cancel.svg", words: "" }, ...game.actors.filter(a => ["character", "npc"].includes(a.type) && (a !== this.actor)).sort((a, b) => a.name.localeCompare(b.name)).map(a => ({ id: a.id, name: a.name, img: a.img, words: "" }))];
    const got = await pickFrom(list, { title: V("pickBuilder") });
    return got ? this.actor.update(builtChange(false, got.id ? game.actors.get(got.id) : null)) : null;
  }

  /** Do something from the station this character holds aboard a vehicle. */
  static #crewAct(event, target) {
    const station = target.closest("[data-station-id]");
    return crewAct(fromUuidSync(station.dataset.vehicle), station.dataset.stationId, target.dataset.act, { weapon: target.dataset.weapon, item: target.dataset.item });
  }

  static #shipOrder(event, target) { return shipOrder(fromUuidSync(target.closest("[data-station-id]").dataset.vehicle), target.dataset.act, target.dataset.item); }

  static #openVehicle(event, target) { return fromUuidSync(target.dataset.uuid)?.sheet.render(true); }

  static #performRegimen(event, target) { return performRegimen(this.actor, this.#item(target)); }

  static #useUnleashed(event, target) { return useUnleashed(this.actor, target.dataset.uuid); }
  static #useSecret(event, target) { return useSecret(this.actor, this.#item(target)); }

  static #usePower(event, target) { return usePower(this.actor, this.#item(target)); }
  static #maintainPower(event, target) { return usePower(this.actor, this.#item(target), { maintain: true }); }

  /** Strip an item, or make it larger, for another upgrade slot. */
  static #gainSlot(event, target) { return gainSlot(this.actor, this.#item(target)); }

  static #reloadWeapon(event, target) { const item = this.#item(target); return item ? reload(this.actor, item) : null; }

  /** Attune to a lightsaber of one's own making. */
  static #buildSaber() { return openSaber(this.actor); }
  static #growCrystal() { return growCrystal(this.actor); }
  static #finishWork(event, target) { return finishWork(this.actor, target.closest("[data-work]")?.dataset.work); }
  static #borrowDo(event, target) { return borrowAct(this.actor, target.dataset.do); }

  static #holocronDo(event, target) { return holocronAct(this.actor, target.dataset.do, this.#item(target)); }
  static #abandonWork(event, target) { return abandonWork(this.actor, target.closest("[data-work]")?.dataset.work); }
  static #attuneBlade(event, target) { const item = this.#item(target); return item ? attune(this.actor, item) : null; }

  /** Light a lightsaber, or put it out. */
  static #switchBlade(event, target) { const item = this.#item(target); return item ? switchBlade(this.actor, item) : null; }

  static #toggleStock(event, target) { const item = this.#item(target); return item ? toggleStock(this.actor, item) : null; }

  static #tryToWake() { return tryToWake(this.actor); }
  static async #endPersistent(event, target) { const { persistentEnds } = await import("../recovery.mjs"); return this.actor.update(persistentEnds(this.actor, target.dataset.why)); }

  static #rest() { return restEightHours(this.actor); }

  static #toggleTurnSlot(event, target) { return toggleSlot(this.actor, target.dataset.slot); }

  static #freeAction() { return takeFreeAction(this.actor); }

  /** Spend a Force Point on something other than a roll. */
  static #useForcePoint() {
    return useForcePoint(this.actor);
  }

  static #toggleSpent(event, target) {
    const item = this.#item(target);
    if ( !item ) return;
    // Getting it back takes nothing; using it takes its action.
    if ( item.system.spent ) return item.update({ "system.spent": false });
    return SagaActorSheet.#actThen(this.actor, item, () => item.update({ "system.spent": true }));
  }

  /** Put a suit of armour on or take it off. Putting one on takes any other off. */
  static #toggleWorn(event, target) {
    const item = this.#item(target);
    const wear = !item.system.equipped;
    const updates = this.actor.itemTypes.armor
      .filter(other => (other.id === item.id) || (wear && other.system.equipped))
      .map(other => ({ _id: other.id, "system.carry": ((other.id === item.id) && wear) ? "worn" : "carried" }));
    return this.actor.updateEmbeddedDocuments("Item", updates);
  }

  static #regainAll(event, target) {
    const updates = this.actor.itemTypes[target.dataset.type]
      .filter(item => item.system.spent)
      .map(item => ({ _id: item.id, "system.spent": false }));
    return this.actor.updateEmbeddedDocuments("Item", updates);
  }

  static #gainLevelAction(event, target) {
    return this.#gainLevel(target.dataset.classId);
  }

  static #seedProgressionAction() {
    return this.#updateProgression(list => {
      if ( !list.length ) list.push(...seedProgression(this.actor.itemTypes.class));
    });
  }

  static #levelIndex(target) {
    return Number(target.closest("[data-level-index]").dataset.levelIndex);
  }

  static #removeLevel(event, target) {
    const index = SagaActorSheet.#levelIndex(target);
    return this.#updateProgression(list => { list.splice(index, 1); }, { kept: this.#keepRoll(index) });
  }

  static #moveLevel(event, target) {
    const index = SagaActorSheet.#levelIndex(target);
    const to = index + Number(target.dataset.direction);
    return this.#updateProgression(list => {
      if ( (to < 0) || (to >= list.length) ) return;
      [list[index], list[to]] = [list[to], list[index]];
    });
  }

  /** Roll this level's hit die and record the result. The first level is never rolled. */
  static async #rollLevelHp(event, target) {
    const index = SagaActorSheet.#levelIndex(target);
    const cls = this.actor.items.get(this.actor.system.progression[index]?.classId);
    if ( !cls || (!game.user.isGM && this.actor.system.progression[index].hp) ) return;
    // One rolled before for a level that was given up again stands.
    const kept = [...(this.actor.getFlag("saga-edition", "hitDice") ?? [])], at = game.user.isGM ? -1 : keptRoll(kept, cls.system.hitDie);
    if ( at >= 0 ) {
      const [{ hp }] = kept.splice(at, 1);
      ui.notifications.info(game.i18n.format("SAGA.Progress.rollStands", { die: cls.system.hitDie, hp }));
      return this.#updateProgression(list => { Object.assign(list[index], { hp, hpRolled: true }); }, { kept });
    }
    const roll = await new foundry.dice.Roll(`1d${cls.system.hitDie}`).evaluate();
    await roll.toMessage({
      speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor: this.actor }),
      flavor: game.i18n.format("SAGA.Progress.hpRoll", { level: index + 1, class: cls.name })
    });
    return this.#updateProgression(list => { Object.assign(list[index], { hp: roll.total, hpRolled: true }); });
  }

  /** The starting credits of the first class, rolled into the purse: once for a character. */
  static async #rollPurse() {
    const s = this.actor.system._source, entry = s.progression[0], cls = this.actor.items.get(entry?.classId), formula = cls?.system.startingCredits;
    if ( !formula || this.actor.getFlag("saga-edition", "purseRolled") || (entry.locked && !game.user.isGM) ) return;
    const roll = await new foundry.dice.Roll(formula).evaluate(), why = game.i18n.format("SAGA.Progress.purse", { class: cls.name });
    await this.actor.setFlag("saga-edition", "purseRolled", true);
    await roll.toMessage({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor: this.actor }), flavor: why });
    return changeCredits(this.actor, roll.total, why);
  }

  static async #openGivenFeat(event, target) { return (await fromUuid(target.dataset.uuid))?.sheet.render(true); }

  /** Search the compendiums for an item of this kind and add it. */
  static async #browseItems(event, target) {
    return browseCompendium(this, target.dataset.type);
  }

  /** Lock this level and every level before it. Only the GM can undo it, so ask first. */
  static async #lockLevel(event, target) {
    const index = SagaActorSheet.#levelIndex(target);
    const confirmed = await foundry.applications.api.DialogV2.confirm({
      window: { title: "SAGA.Lock.title" },
      content: `<p>${game.i18n.format("SAGA.Lock.confirm", { level: index + 1 })}</p>`
    });
    if ( !confirmed ) return;
    // Locking a level is what completes it: the levels newly completed bring their Force Points and Destiny Point.
    const source = this.actor.system._source;
    const before = Math.max(source.forcePoints?.grantedLevel ?? 0, source.progression.filter(entry => entry.locked).length);
    await this.#updateProgression(list => { for ( let i = 0; i <= index; i++ ) list[i].locked = true; }, { kept: this.actor.getFlag("saga-edition", "hitDice")?.length ? rollsLeft(this.actor.getFlag("saga-edition", "hitDice"), index + 1) : null });
    return onLevelsCompleted(this.actor, before, index + 1);
  }

  static #unlockLevel(event, target) {
    if ( !game.user.isGM ) return;
    const index = SagaActorSheet.#levelIndex(target);
    return this.#updateProgression(list => { list[index].locked = false; });
  }

  static #createItem(event, target) {
    const { type, category, tree } = target.dataset;
    if ( (type === "destiny") && !mayTakeDestiny(this.actor) ) return null;
    if ( ((type === "destiny") && (SAGA.options?.destinies === false)) || ((type === "background") && (!SAGA.options?.backgrounds || (this.actor.itemTypes.background ?? []).length)) ) return null;
    const name = game.i18n.format("DOCUMENT.New", { type: game.i18n.localize(`TYPES.Item.${type}`) });
    const system = {};
    if ( category ) system.category = category;
    if ( tree ) system.tree = tree;
    if ( type === "class" ) system.levels = 0; // levels come from the level history
    return foundry.documents.Item.implementation.create({ name, type, system }, { parent: this.actor });
  }

  /** One more or one fewer of a stack. Shift: five at a time. */
  static #openLedger() { return openLedger(this.actor); }

  static #setMode(event, target) { const item = this.#item(target); return item ? switchMode(this.actor, item, target.dataset.mode) : null; }

  static #stackStep(event, target) {
    const item = this.#item(target);
    if ( !item ) return null;
    return item.update({ "system.quantity": stepCount(item.system.quantity, Number(target.dataset.by) * (event.shiftKey ? 5 : 1)) });
  }

  /** Open the workshop for a weapon, a suit of armor or a piece of equipment. */
  static #openWorkshop(event, target) {
    return openWorkshop(this.actor, this.#item(target));
  }

  static #editItem(event, target) {
    return this.#item(target)?.sheet.render(true);
  }

  static #deleteItem(event, target) {
    return this.#item(target)?.deleteDialog();
  }
}
