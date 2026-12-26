import { drawCard, drawHazard } from "./module/card.mjs";
import { undoDamage } from "./module/damage.mjs";
import { SAGA } from "./module/config.mjs";
import { loadFeatRegistry, watchFeats } from "./module/registry.mjs";
import { CreatureData } from "./module/data/actor.mjs";
import * as itemData from "./module/data/item.mjs";
import { SagaActorSheet } from "./module/sheets/actor-sheet.mjs";
import { SagaNpcSheet } from "./module/sheets/npc-sheet.mjs";
import { SagaItemSheet } from "./module/sheets/item-sheet.mjs";
import { configureEffects } from "./module/effects.mjs";
import { configureRolls } from "./module/rolls.mjs";
import { configureCover } from "./module/walls.mjs";
import { configureThings, registerThings } from "./module/objects.mjs";
import { configureKeys } from "./module/keys.mjs";
import { registerActionHelper } from "./module/actions.mjs";
import { registerConcealment } from "./module/region-concealment.mjs";
import { registerForcePoints } from "./module/forcepoints.mjs";
import { registerDestiny } from "./module/destiny.mjs";
import { configureCombat } from "./module/combat.mjs";
import { registerTurn } from "./module/turn.mjs";
import { registerHud } from "./module/hud.mjs";
import { registerReactions } from "./module/reactions.mjs";
import { registerRecovery } from "./module/recovery.mjs";
import { registerThreat } from "./module/threat.mjs";
import { registerWaiting } from "./module/waiting.mjs";
import { registerConditions } from "./module/conditions.mjs";
import { registerDroid } from "./module/droid.mjs";
import { registerVehicle } from "./module/vehicle.mjs";
import { registerScan } from "./module/scan.mjs";
import { registerFleet } from "./module/fleet.mjs";
import { registerBattalions } from "./module/battalion.mjs";
import { registerGunnery } from "./module/gunnery.mjs";
import { registerSpecials } from "./module/specials.mjs";
import { registerManeuvers } from "./module/maneuvers.mjs";
import { registerForce } from "./module/force.mjs";
import { registerSkillUses } from "./module/skilluse.mjs";
import { registerWorkshop } from "./module/workshop.mjs";
import { registerAmmo } from "./module/ammo.mjs";
import { registerStacks } from "./module/stacks.mjs";
import { registerFireModes } from "./module/firemode.mjs";
import { registerHistory } from "./module/history.mjs";
import { registerRelay } from "./module/relay.mjs";
import { registerLedger } from "./module/ledger.mjs";
import { registerSabers } from "./module/sabers.mjs";
import { registerShop } from "./module/shop.mjs";
import { registerOrganizations } from "./module/organizations.mjs";
import { registerMissions } from "./module/missions.mjs";
import { registerOrganizationWindow } from "./module/organization-window.mjs";
import { registerNear } from "./module/near.mjs";
import { configureGround, registerGround } from "./module/ground.mjs";
import { registerTriggers } from "./module/triggers.mjs";
import { registerRunning } from "./module/running.mjs";
import { registerDevices } from "./module/devices.mjs";
import { registerDoses } from "./module/doses.mjs";
import { registerCopies } from "./module/copies.mjs";
import { registerDowntime } from "./module/downtime.mjs";
import { registerTime } from "./module/time.mjs";
import { registerClock } from "./module/clock.mjs";
import { registerCalendar } from "./module/calendar.mjs";
import { registerBombs } from "./module/bombs.mjs";
import { registerHazards } from "./module/hazards.mjs";
import { registerGrapple } from "./module/grapple.mjs";
import { registerZones } from "./module/zone.mjs";
import { registerTurrets } from "./module/turret.mjs";
import { registerDuel } from "./module/duel.mjs";
import { configureShared } from "./module/sharedsight.mjs";
import { registerCreatures } from "./module/creatures.mjs";
import { registerAttitude } from "./module/attitude.mjs";
import { registerCaption } from "./module/caption.mjs";
import { registerContacts } from "./module/contacts.mjs";
import { registerBriefing } from "./module/briefing.mjs";
import { registerDeeds } from "./module/deeds.mjs";
import { registerAttacks } from "./module/attacks.mjs";
import { registerSkillDeeds } from "./module/skilldeeds.mjs";
import { registerMindDeeds } from "./module/minddeeds.mjs";
import { registerFeatures } from "./module/features.mjs";
import { registerTalentPicks } from "./module/talentpicks.mjs";
import { registerNeeds } from "./module/needs.mjs";
import { registerTechTraits } from "./module/techtraits.mjs";
import { registerWornGear } from "./module/worngear.mjs";
import { registerSquadTactics } from "./module/squadtactics.mjs";
import { registerTemplates } from "./module/templates.mjs";
import { registerRiding } from "./module/riding.mjs";
import { registerFitted } from "./module/fitted.mjs";
import { registerChallenges } from "./module/challenge-builder.mjs";
import { registerEncounters } from "./module/encounter.mjs";
import { registerDice } from "./module/dice.mjs";
import { registerGamble } from "./module/gambling-window.mjs";
import { registerSounds } from "./module/sounds.mjs";
import { registerSoundMenu } from "./module/sound-window.mjs";
import { registerBackdrops } from "./module/backdrop.mjs";
import { registerToolbar } from "./module/toolbar.mjs";
import { registerSession } from "./module/session.mjs";
import { registerSenses } from "./module/senses.mjs";
import { registerProjects } from "./module/projects.mjs";
import { registerWorkstation, WorkstationData } from "./module/workstation.mjs";
import { registerCrawl } from "./module/crawl.mjs";
import { registerConsoles } from "./module/consoles.mjs";
import { registerLocks } from "./module/locks.mjs";
import { registerExplosives } from "./module/explosives.mjs";
import { registerClouds } from "./module/clouds.mjs";
import { registerForms } from "./module/weaponforms.mjs";
import { registerCutter } from "./module/cutter.mjs";
import { registerBankShot } from "./module/bankshot.mjs";
import { registerArtillery } from "./module/artillery.mjs";
import { registerDarkSites } from "./module/darksite.mjs";
import { registerUsedWith } from "./module/usedwith.mjs";
import { registerCraftRules } from "./module/craftrules.mjs";
import { registerTemptation } from "./module/temptation.mjs";
import { registerHeirlooms } from "./module/heirloom.mjs";
import { registerProtocol } from "./module/protocol.mjs";
import { registerUpkeep } from "./module/upkeep.mjs";
import { registerIdeas } from "./module/ideas-window.mjs";
import { registerMissiles } from "./module/missiles.mjs";
import { registerCargo } from "./module/cargo.mjs";
import { registerLoot } from "./module/loot.mjs";
import { registerAftermath } from "./module/aftermath.mjs";
import { registerStation } from "./module/station.mjs";
import { registerUnleashed } from "./module/unleashed.mjs";
import { registerFollowers } from "./module/followers.mjs";
import { registerApprentices } from "./module/apprentice.mjs";
import { registerHolocrons } from "./module/holocron.mjs";
import { registerTheme } from "./module/theme.mjs";
import { registerGalaxy } from "./module/galaxy.mjs";
import { registerHyperspace } from "./module/backdrop-hyperspace.mjs";
import { registerJump } from "./module/jump.mjs";
import { registerCentre } from "./module/centre.mjs";
import { registerNpcPaste } from "./module/npc-paste.mjs";
import { applyDamageTo } from "./module/damage.mjs";
import { VehicleData, VehicleSystemData } from "./module/data/vehicle.mjs";
import { SagaVehicleSheet } from "./module/sheets/vehicle-sheet.mjs";

// Heroes and NPCs share one set of rules; separate classes keep room for them to diverge later.
class CharacterData extends CreatureData {}
class NpcData extends CreatureData {}

// A roll's chat card is drawn first, before anything else attaches its listeners to the message.
Hooks.on("renderChatMessageHTML", (message, html) => { if ( !drawCard(message, html) && !drawHazard(message, html) ) html.classList.add("saga-note-message"); });

// Damage that was applied is undone from its note: a right-click on the note offers it.
// The entry is written both ways menus have been described across versions: the message's element may come first or second.
const noteOf = (...args) => { const el = args.find(x => (x instanceof Element) || x?.[0] instanceof Element); const node = (el instanceof Element) ? el : el?.[0];
  return game.messages.get(node?.closest?.("[data-message-id]")?.dataset.messageId); };
const mayUndo = (...args) => { const u = noteOf(...args)?.flags?.["saga-edition"]; return !!u?.undo && !u.undone && !!fromUuidSync(u.undo.actor)?.isOwner; };
const undoEntry = { label: "SAGA.Damage.undo", icon: '<i class="fa-solid fa-rotate-left"></i>', visible: mayUndo, onClick: (...args) => undoDamage(noteOf(...args)) };
Hooks.on("getChatMessageContextOptions", (app, options) => { if ( !options.includes(undoEntry) ) options.push(undoEntry); });
Hooks.on("renderChatMessageHTML", (message, html) => { if ( message.flags?.["saga-edition"]?.undone ) html.classList.add("saga-undone"); });

// A message not everyone can see says so: a crossed-out eye and a word in its header, and a dashed edge.
Hooks.on("renderChatMessageHTML", (message, html) => {
  const whispered = (message.whisper ?? []).length > 0;
  if ( !whispered && !message.blind ) return;
  const header = html.querySelector(".message-header");
  if ( !header || header.querySelector(".saga-private") ) return;
  const to = (message.whisper ?? []).map(id => game.users.get(id)?.name).filter(Boolean).join(", ");
  const key = message.blind ? "SAGA.Chat.blind" : "SAGA.Chat.private";
  const mark = document.createElement("span");
  mark.className = "saga-private";
  mark.dataset.tooltip = to ? game.i18n.format("SAGA.Chat.seenBy", { names: to }) : game.i18n.localize(key);
  mark.innerHTML = `<i class="fa-solid fa-eye-slash" inert></i> ${foundry.utils.escapeHTML(game.i18n.localize(key))}`;
  header.prepend(mark);
  html.classList.add("saga-private-message");
});

// Every dialog opened in a world of this system wears the system's look (see STYLE.md).
Hooks.on("renderDialogV2", app => app.element?.classList.add("saga-dialog"));

Hooks.once("init", () => {
  CONFIG.SAGA = SAGA;
  configureEffects();
  configureRolls();
  configureCover();
  configureKeys();
  configureThings();
  configureShared();
  registerThings();
  registerActionHelper();
  registerConcealment();
  registerForcePoints();
  registerDestiny();
  configureCombat();
  registerTurn();
  registerHud();
  registerReactions();
  registerRecovery();
  registerThreat();
  registerWaiting();
  registerConditions();
  registerDroid();
  registerVehicle({ applyDamageTo });
  registerScan();
  registerFleet();
  registerBattalions();
  registerGunnery();
  registerSpecials();
  registerManeuvers();
  registerForce();
  registerSkillUses();
  registerWorkshop();
  registerAmmo();
  registerStacks();
  registerHistory();
  registerRelay();
  registerLedger();
  registerSabers();
  registerShop();
  registerOrganizations();
  registerMissions();
  registerOrganizationWindow();
  registerNear();
  configureGround();
  // Everything the lists and windows read of a compendium's items, so that each is asked for once.
  CONFIG.Item.compendiumIndexFields = [...new Set([...(CONFIG.Item.compendiumIndexFields ?? []), "system.tree", "system.group", "system.category", "system.followersOnly", "system.cost", "system.kind", "system.armorType", "system.rules", "system.costBase", "system.costBySize", "system.costFactor", "system.costBasis", "system.speeds", "system.availability", "system.reflex", "system.damage", "system.damageType", "system.natural", "system.slots", "system.cl", "system.size", "system.prerequisites", "system.requirements", "system.repeatable", "system.openTo", "system.lightsaber", "system.buildDc", "system.buildCost", "system.growDc", "system.shelf", "system.alone"])];
  registerGround();
  registerTriggers();
  registerProjects();
  registerWorkstation();
  registerCrawl();
  registerConsoles();
  registerLocks();
  registerCargo();
  registerLoot();
  registerAftermath();
  registerExplosives();
  registerClouds();
  registerForms();
  registerCutter();
  registerBankShot();
  registerArtillery();
  registerDarkSites();
  registerUsedWith();
  registerCraftRules();
  registerTemptation();
  registerHeirlooms();
  registerProtocol();
  registerUpkeep();
  registerIdeas();
  registerMissiles();
  registerStation();
  registerUnleashed();
  registerFollowers();
  registerApprentices();
  registerHolocrons();
  registerGalaxy();
  registerHyperspace();
  registerJump();
  registerCentre();
  registerNpcPaste();
  registerRunning();
  registerDevices();
  registerDoses();
  registerCopies();
  registerDowntime();
  registerTime();
  registerCalendar();
  registerClock();
  registerBombs();
  registerHazards();
  registerGrapple();
  registerZones();
  registerTurrets();
  registerDuel();
  registerCreatures();
  registerAttitude();
  registerCaption();
  registerContacts();
  registerBriefing();
  registerDeeds();
  registerAttacks();
  registerSkillDeeds();
  registerMindDeeds();
  registerFeatures();
  registerTalentPicks();
  registerNeeds();
  registerTechTraits();
  registerWornGear();
  registerSquadTactics();
  registerRiding();
  registerFitted();
  registerTemplates();
  registerChallenges();
  registerEncounters();
  registerDice();
  registerGamble();
  registerSounds();
  registerTheme();
  registerSoundMenu();
  registerSession();
  registerBackdrops();
  registerToolbar();
  registerSenses();
  registerFireModes();
  // A status the game needs that Foundry does not bring: attacks tied to a flat-footed target look for it.
  for ( const status of SAGA.statuses ) {
    if ( !CONFIG.statusEffects.some(effect => effect.id === status.id) ) CONFIG.statusEffects.push({ id: status.id, name: `SAGA.Status.${status.id}`, img: status.img });
  }

  game.settings.register("saga-edition", "hpMode", {
    name: "SAGA.Settings.hpMode.name",
    hint: "SAGA.Settings.hpMode.hint",
    scope: "world",
    config: true,
    type: String,
    choices: Object.fromEntries(SAGA.hpModes.map(mode => [mode, `SAGA.Settings.hpMode.${mode}`])),
    default: "rolled",
    requiresReload: true
  });

  Object.assign(CONFIG.Actor.dataModels, { character: CharacterData, npc: NpcData, vehicle: VehicleData, workstation: WorkstationData });
  Object.assign(CONFIG.Item.dataModels, {
    class: itemData.ClassData,
    species: itemData.SpeciesData,
    feat: itemData.FeatData,
    talent: itemData.TalentData,
    forcePower: itemData.ForcePowerData,
    destiny: itemData.DestinyData,
    maneuver: itemData.ManeuverData,
    droidSystem: itemData.DroidSystemData,
    upgrade: itemData.UpgradeData,
    skillUse: itemData.SkillUseData,
    hazard: itemData.HazardData,
    trait: itemData.TraitData,
    background: itemData.BackgroundData,
    forceTechnique: itemData.ForceTechniqueData,
    forceSecret: itemData.ForceSecretData,
    unleashed: itemData.UnleashedData,
    followerTemplate: itemData.FollowerTemplateData,
    forceRegimen: itemData.ForceRegimenData,
    forceTradition: itemData.ForceTraditionData,
    vehicleSystem: VehicleSystemData,
    weapon: itemData.WeaponData,
    armor: itemData.ArmorData,
    equipment: itemData.EquipmentData
  });

  // Shared row used by every list of owned items on the character sheet.
  foundry.applications.handlebars.loadTemplates({
    "saga.itemRow": "systems/saga-edition/templates/actor/item-row.hbs",
    "saga.modifierRow": "systems/saga-edition/templates/modifier-row.hbs",
    "saga.senses": "systems/saga-edition/templates/actor/senses.hbs",
    "saga.immunities": "systems/saga-edition/templates/actor/immunities.hbs",
    "saga.stationActions": "systems/saga-edition/templates/vehicle/station-actions.hbs",
    "saga.shipOrders": "systems/saga-edition/templates/vehicle/ship-orders.hbs"
  });

  const { Actors, Items } = foundry.documents.collections;
  Actors.registerSheet("saga-edition", SagaActorSheet, { types: ["character", "npc"], makeDefault: true, label: "SAGA.Sheet.Actor" });
  // An NPC opens on the sheet made for running many at once; the full one is still there to build it on.
  Actors.registerSheet("saga-edition", SagaNpcSheet, { types: ["npc"], makeDefault: true, label: "SAGA.Sheet.Npc" });
  Actors.registerSheet("saga-edition", SagaVehicleSheet, { types: ["vehicle"], makeDefault: true, label: "SAGA.Sheet.Vehicle" });
  Items.registerSheet("saga-edition", SagaItemSheet, { makeDefault: true, label: "SAGA.Sheet.Item" });
});

Hooks.once("ready", () => {
  watchFeats();
  return loadFeatRegistry();
});
