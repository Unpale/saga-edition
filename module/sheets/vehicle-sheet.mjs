import { upkeepContext, isShip } from "../upkeep.mjs";
import { ScrollingSheet } from "./scrolling.mjs";
import { SAGA } from "../config.mjs";
import { browseCompendium } from "../browse.mjs";
import * as Cargo from "../cargo.mjs";
import { keyOf, pressKey, mayGoOn } from "../craftrules.mjs";
import { crewManeuvers, crewManeuverRoom } from "../vehicle.mjs";
import { vehicleView, stationView, systemsOf, weaponView, crewAct, addStation, editStation, seat, isVehicle, editGroup, shipOrders, shipOrder } from "../vehicle.mjs";
import { isUnit, isTroops, attrition } from "../battalion.mjs";
import { isRefit, refitsOn, hostOf, hostsFor, askHost, moveRefit, countOf, systemCost } from "../refit.mjs";
import { percentOf, vitalsOf, vitalsDelta, recentDeltas, deltaText, isMine, DELTA_LASTS } from "./vehicle-display.mjs";

const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ActorSheetV2 } = foundry.applications.sheets;
const part = name => `systems/saga-edition/templates/vehicle/${name}.hbs`;
const signed = n => (n >= 0 ? `+${n}` : `${n}`);
const V = key => game.i18n.localize(`SAGA.Vehicle.${key}`);

/**
 * The vehicle sheet. The header holds what everyone aboard checks every round: hit points, shields, the
 * condition track, the defenses as the present crew makes them, and how it is being flown. The Crew tab is
 * the stations: who sits where, what each can do, and the weapons fired from there.
 */
export class SagaVehicleSheet extends ScrollingSheet(HandlebarsApplicationMixin(ActorSheetV2)) {
  static DEFAULT_OPTIONS = {
    classes: ["saga", "sheet", "actor", "vehicle", "themed", "theme-dark"],
    position: { width: 980, height: 1000 },
    window: { resizable: true },
    form: { submitOnChange: true },
    actions: {
      setCondition: SagaVehicleSheet.#setCondition,
      crewAct: SagaVehicleSheet.#crewAct,
      shipOrder: SagaVehicleSheet.#shipOrder,
      endEffect: SagaVehicleSheet.#endEffect,
      mendSystem: SagaVehicleSheet.#mendSystem,
      addStation: SagaVehicleSheet.#addStation,
      removeStation: SagaVehicleSheet.#removeStation,
      unseat: SagaVehicleSheet.#unseat,
      openOccupant: SagaVehicleSheet.#openOccupant,
      createItem: SagaVehicleSheet.#createItem,
      browseItems: SagaVehicleSheet.#browseItems,
      editItem: SagaVehicleSheet.#editItem,
      deleteItem: SagaVehicleSheet.#deleteItem,
      toggleShield: SagaVehicleSheet.#toggleShield,
      reloadWeapon: SagaVehicleSheet.#reloadWeapon,
      removeMember: SagaVehicleSheet.#removeMember,
      addSpeed: SagaVehicleSheet.#addSpeed,
      removeSpeed: SagaVehicleSheet.#removeSpeed,
      releaseHold: SagaVehicleSheet.#releaseHold,
      setupStations: SagaVehicleSheet.#setupStations,
      toggleSystem: SagaVehicleSheet.#toggleSystem,
      systemKey: SagaVehicleSheet.#systemKey,
      openPort: SagaVehicleSheet.#openPort,
      openLoan: SagaVehicleSheet.#openLoan,
      pickBuilder: SagaVehicleSheet.#pickBuilder,
      browseManeuvers: SagaVehicleSheet.#browseManeuvers,
      addCrewFeat: SagaVehicleSheet.#addCrewFeat,
      removeCrewFeat: SagaVehicleSheet.#removeCrewFeat,
      openCrewFeat: SagaVehicleSheet.#openCrewFeat
    }
  };

  static PARTS = {
    header: { template: part("header") },
    tabs: { template: "templates/generic/tab-navigation.hbs" },
    crew: { template: part("crew"), scrollable: [""] },
    systems: { template: part("systems"), scrollable: [""] },
    cargo: { template: part("cargo"), templates: [part("cargo-row")], scrollable: [""] },
    details: { template: part("details"), scrollable: [""] },
    notes: { template: part("notes"), scrollable: [""] }
  };

  static TABS = {
    primary: {
      initial: "crew",
      labelPrefix: "SAGA.Vehicle.tab",
      tabs: [
        { id: "crew", icon: "fa-solid fa-users" },
        { id: "systems", icon: "fa-solid fa-gears" },
        { id: "cargo", icon: "fa-solid fa-boxes-stacked" },
        { id: "details", icon: "fa-solid fa-clipboard-list" },
        { id: "notes", icon: "fa-solid fa-book-open" }
      ]
    }
  };

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const vehicle = this.actor, system = vehicle.system;
    const view = vehicleView(vehicle);
    const choices = (keys, prefix) => Object.fromEntries(keys.map(key => [key, `${prefix}.${key || "none"}`]));
    Object.assign(context, { actor: vehicle, system, view, editable: this.isEditable });
    context.hpMore = (system.hp.own && (system.hp.max > system.hp.own)) ? game.i18n.format("SAGA.Vehicle.hpMore", { own: system.hp.own, max: system.hp.max }) : "";
    context.kinds = choices(Object.keys(SAGA.vehicleKinds).filter(k => k !== "battalion"), "SAGA.Vehicle.kinds");
    context.sizes = choices(Object.keys(SAGA.vehicleSizes), "SAGA.Vehicle.sizes");
    context.scales = choices(["character", "starship"], "SAGA.Vehicle.scales");
    context.covers = choices(Object.keys(SAGA.crewCover), "SAGA.Vehicle.covers");
    context.firingActions = { "": "SAGA.Vehicle.firingFree", ...choices(["swift", "move", "standard", "fullRound"], "SAGA.Action") };
    context.stationCovers = { "": V("covers.same"), ...choices(Object.keys(SAGA.crewCover), "SAGA.Vehicle.covers") };
    context.qualities = choices(Object.keys(SAGA.crewQuality), "SAGA.Vehicle.qualities");
    context.roles = choices(SAGA.crewRoles, "SAGA.Vehicle.roles");
    context.isStarship = SAGA.craftIs(this.actor, "starship");
    context.kindChoices = Object.fromEntries(Object.keys(SAGA.vehicleKinds).filter(k => (k !== system.kind) && (k !== "battalion")).map(k => [k, game.i18n.localize(`SAGA.Vehicle.kinds.${k}`)]));
    context.alsoKinds = [...(system.kinds ?? [])];
    context.weakChoices = Object.fromEntries(SAGA.damageTypes.map(k => [k, game.i18n.localize(`SAGA.DamageType.${k}`)])); context.weakTo = [...(system.weakTo ?? [])];
    context.immuneChoices = Object.fromEntries(Object.keys(SAGA.immunities).map(k => [k, game.i18n.localize(`SAGA.Immune.name.${k}`)])); context.immunities = [...(system.immunities ?? [])];
    context.speedModes = Object.fromEntries(SAGA.vehicleSpeedModes.map(m => [m, game.i18n.localize(`SAGA.Vehicle.speedModes.${m}`)]));
    context.otherSpeeds = (system.speeds ?? []).map((s, i) => ({ ...s, i }));
    context.hpPercent = system.hp.max ? Math.round(Math.max(0, Math.min(1, system.hp.value / system.hp.max)) * 100) : 0;
    context.conditionSteps = SAGA.conditionTrack.map((step, index) => ({ index, label: step.label, active: index === system.condition, passed: index < system.condition }));
    context.readouts = [
      { label: "SAGA.Defense.reflex", value: view.reflex, note: `${V("flatFooted")} ${view.flatFooted}`, tip: V(view.usesLevel ? "reflexLevel" : "reflexArmor") },
      { label: "SAGA.Defense.fortitude", value: view.fortitude },
      { label: "SAGA.Threshold", value: view.threshold },
      { label: "SAGA.DR.label", value: view.dr },
      { label: "SAGA.Speed", value: view.speed, note: V(`scales.${system.scale}`) },
      { label: "SAGA.Vehicle.grapple", value: signed(view.grapple) },
      { label: "SAGA.Vehicle.initiative", value: signed(view.pilot.initiative) }
    ];
    // A battalion: what it is made of, its attrition, and the numbers of its people.
    const unit = system.unit, U = key => game.i18n.localize(`SAGA.Unit.${key}`);
    context.troops = isTroops(vehicle);
    context.unit = isUnit(vehicle) ? {
      base: unit.base, strengths: choices(Object.keys(SAGA.unit.hpTimes), "SAGA.Unit.strengths"), advantaged: context.troops && (unit.strength === "advantaged"),
      marks: attrition(system.hp.max).map((n, i) => ({ n, passed: i < unit.lost })),
      qualityChoices: Object.fromEntries(SAGA.unitQualities.map(k => [k, U(`quality.${k}`)])), qualities: [...unit.qualities], tags: (context.troops && (unit.strength === "advantaged")) ? [...unit.qualities].map(k => ({ label: U(`quality.${k}`), tip: U(`qualityTip.${k}`) })) : [],
      officers: Object.fromEntries(SAGA.unitRoles.filter(r => r !== "commander").map(r => [r, V(`roles.${r}`)])),
      numbers: ["reflex", "flatFooted", "fortitude", "will", "bab", "grapple", "initiative", "perception", "knowledgeTactics", "treatInjury", "ride", "mountDc"].map(key => ({ key, label: `SAGA.Unit.${key}`, value: unit[key] }))
    } : null;
    if ( context.troops ) context.readouts.splice(2, 0, { label: "SAGA.Defense.will", value: view.will });
    if ( context.unit ) for ( const r of context.readouts ) delete r.tip;
    context.shield = view.shieldInfo;
    // The crew's display: the shields as a gauge of their own, bonus hit points, and the stations being set up or not.
    context.shieldPercent = percentOf(view.shieldInfo?.current, view.shieldInfo?.max);
    context.tempHp = system.hp.temp ?? 0;
    context.setup = (this.#setup || !system.stations.length) && this.isEditable && !isTroops(vehicle);
    // What sensors make of it: the make a search reads, and the Stealth result it hides with.
    const flags = vehicle.flags?.["saga-edition"] ?? {};
    context.profile = { make: flags.make ?? "", makeDefault: vehicle.name, unknownMake: !!flags.unknownMake, hiding: flags.hiding || null };
    context.abilities = ["str", "dex", "int"].map(key => ({ key, label: `SAGA.AbilityAbbr.${key}`, value: system.abilities[key].value, mod: signed(view[key]) }));
    // How it is being flown: what the pilot has set, said in a word each.
    const st = system.state;
    context.states = [
      !st.powered && "unpowered", vehicle.statuses.has("dead") ? "destroyed" : view.disabled && "disabled", st.fullStop && "fullStop", st.allOut && "allOut", st.attackRun && "attackRun",
      st.defensive && `defensive.${st.defensive}`, st.dogfight && "dogfight", st.gunnersHindered && "gunnersHindered", (st.speedBoost > 0) && "speedBoost",
      view.held && "held", system.group.leader && "inGroup", view.group.length && "leadsGroup", system.conditionPersistent && "persistent"
    ].filter(Boolean).map(key => V(`state.${key}`));
    if ( context.unit ) { const o = vehicle.flags?.["saga-edition"]?.orders ?? {}; context.states.push(...["march", "charge", "defend", "balked"].filter(k => o[k]).map(k => U(`states.${k}`)), ...(unit.disbanded ? [U("states.disbanded")] : [])); }
    // What it has run up between ports, and the loan on it.
    context.upkeep = upkeepContext(vehicle);
    context.ship = isShip(vehicle);
    context.states.push(...(context.upkeep?.states ?? []));
    context.held = view.held ? view.holder.name : "";
    // The fighter group this craft leads: only craft that can dogfight form one.
    context.group = SAGA.craftIs(this.actor, "dogfight") ? {
      members: view.group.map(member => ({ uuid: member.uuid, name: member.name })),
      benefits: choices(["battery", "checks"], "SAGA.Vehicle.group.benefits"),
      leader: (() => { try { return system.group.leader ? fromUuidSync(system.group.leader)?.name ?? "" : ""; } catch { return ""; } })()
    } : null;
    context.hyperdriveClass = view.hyperdrive;
    // What the bridge can order, and what is on the craft now: an attack pattern, a hit's after-effects, an enemy ship's tactic.
    context.orders = shipOrders(vehicle, view);
    context.effects = [...vehicle.effects].filter(e => e.active && e.flags?.["saga-edition"]).map(e => ({ id: e.id, name: e.name, tip: e.description, fixed: !!(e.flags["saga-edition"].tactic || e.flags["saga-edition"].tacticTurn) }));
    for ( const m of (vehicle.flags?.["saga-edition"]?.maneuvers ?? []) ) context.effects.push({ id: "", name: m.targetName && ["angle", "focus"].includes(m.does) ? `${m.name}: ${m.targetName}` : m.name, tip: "", fixed: true });
    context.isGM = game.user.isGM;
    // Optional rule: the maneuvers the GM has given the ship's generic crew, and how many it may have.
    // What the crew its statistics give it knows (system.crewFeats): shown where there is any, and to the GM, who adds to it.
    context.crewFeats = (system.crewFeats?.length || (game.user.isGM && !isTroops(vehicle))) ? (system.crewFeats ?? []).map((e, index) => ({ ...e, index, chosen: SAGA.vehicleKinds[e.chosen] ? game.i18n.localize(`SAGA.Vehicle.kinds.${e.chosen}`) : e.chosen })) : null;
    const cm = crewManeuvers(vehicle);
    context.crewManeuvers = cm.open ? { ...cm, list: (vehicle.itemTypes.maneuver ?? []).map(i => ({ id: i.id, name: i.name, gunner: i.system.crew === "gunner" })), count: game.i18n.format("SAGA.Vehicle.crewManeuver.count", cm) } : null;
    // A signature device's two traits: the one that works is the craft's own figures; the one that waits is named.
    if ( flags.trait ) context.states.push(game.i18n.format("SAGA.Vehicle.traitNow", { trait: game.i18n.localize(`SAGA.Yard.trait.${flags.trait}`) }));
    if ( flags.traitSpare ) context.states.push(game.i18n.format("SAGA.Vehicle.traitSpare", { trait: game.i18n.localize(`SAGA.Yard.trait.${flags.traitSpare}`) }));
    if ( flags.hiding > 0 ) context.states.push(game.i18n.format("SAGA.Bridge.sheet.hidingState", { total: flags.hiding }));
    // A station is the viewer's own when one of their characters sits in it.
    const own = game.actors.filter(a => a.isOwner).map(a => a.uuid);
    // (Their own come first: on a ship with many stations nobody scrolls to find theirs.)
    context.stations = system.stations.map(station => ({ ...stationView(vehicle, station, view), mine: isMine(station.actor, own, game.user.isGM) })).sort((a, b) => Number(b.mine) - Number(a.mine));
    const stationChoices = { "": V("pilotStation"), ...Object.fromEntries(system.stations.filter(s => s.role !== "passenger").map(s => [s.id, s.label?.trim() || V(`roles.${s.role}`)])) };
    context.systems = SAGA.vehicleSystemCategories.map(category => ({
      category, label: `SAGA.VehicleSystem.categories.${category}`,
      // An upgrade of a weapon stands under the weapon it is on.
      rows: systemsOf(vehicle).filter(item => (item.system.category === category) && !hostOf(item)).flatMap(item => [item, ...refitsOn(item)]).map(item => {
        const s = item.system, refit = isRefit(s), w = ((category === "weapon") && !refit) ? weaponView(vehicle, item, view) : null;
        return { id: item.id, name: item.name, img: item.img, quantity: s.quantity > 1 ? s.quantity : 0, isWeapon: !!w, seated: !!w || s.modifiers.some(m => [...(m.when ?? [])].some(k => ["fittedHere", "strangerHere"].includes(k))), station: s.station, stationChoices, key: keyOf(item),
          refit, fitted: refit && !!hostOf(item), fittedTo: hostOf(item)?.id ?? "", hosts: refit ? { "": game.i18n.localize("SAGA.Refit.loose"), ...Object.fromEntries(hostsFor(vehicle, s, { but: item.id }).filter(h => game.user.isGM || !h.why || (h.id === s.fittedTo)).map(h => [h.id, h.name])) } : null,
          facts: [w ? `${signed(w.attack.total)}` : "", w ? w.damageText : "", s.shieldRating ? `${V("shieldShort")} ${s.shieldCurrent} / ${s.shieldRating}` : "",
            s.armorBonus ? `${V("armorShort")} +${s.armorBonus}` : "", s.battery > 1 ? `${V("batteryShort")} ${s.battery}` : "", s.emplacementPoints ? `${s.emplacementPoints * (refit ? countOf(item) : 1)} EP` : ""].filter(Boolean).join(" · "),
          ammo: (s.ammoCapacity > 0) ? { left: s.ammoLeft, capacity: s.ammoCapacity, type: s.ammoType } : null,
          isShield: s.shieldRating > 0, switchable: !!s.activatable && !(s.shieldRating > 0), active: s.active, stock: s.stock, out: !!item.flags?.["saga-edition"]?.out };
      })
    }));
    // What has been added to the stock design: the emplacement points it takes against those the design leaves spare, and what it cost.
    const added = systemsOf(vehicle).filter(item => !item.system.stock);
    const used = added.reduce((sum, item) => sum + (item.system.emplacementPoints ?? 0) * countOf(item), 0);
    const short = Math.max(0, used - system.emplacement), rule = SAGA.emplacementShort, bySize = SAGA.vehicleCostModifier[system.size] ?? 1;
    context.emplacement = { used, spare: system.emplacement, short, costModifier: bySize,
      shortText: short ? game.i18n.format("SAGA.Vehicle.emplacementShort", { short, days: short * rule.days, dc: short * rule.dc, cost: short * rule.cost }) : "",
      cost: added.reduce((sum, item) => sum + systemCost(item, bySize), 0).toLocaleString() };
    context.notes = { field: system.schema.fields.notes, value: system.notes,
      enriched: await foundry.applications.ux.TextEditor.implementation.enrichHTML(system.notes ?? "", { relativeTo: vehicle }) };
    context.cargo = Cargo.cargoView(vehicle);
    context.kindRule = V(`kindRule.${system.kind}`);
    return context;
  }

  /** @override */
  async _preparePartContext(partId, context, options) {
    context = await super._preparePartContext(partId, context, options);
    context.tab = context.tabs?.[partId];
    if ( context.troops && context.tabs?.cargo ) context.tabs.cargo.cssClass = `${context.tabs.cargo.cssClass ?? ""} is-hidden`;
    return context;
  }

  /** Whether the stations show their set-up (role, name, cover, removing one) or only what the crew does from them. */
  #setup = false;
  /** The vitals as last drawn, the changes to them not yet faded, and what keeps the sheet up to date while it is open. */
  #seen = null;
  #changes = [];
  #listening = [];
  #fading = null;

  /** While it is open the sheet follows what it shows of others: the round of the fight (shots left), and the people in its stations. @override */
  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    const again = foundry.utils.debounce(() => { if ( this.rendered ) this.render(); }, 150);
    const crew = actor => { if ( this.actor.system.stations.some(st => st.actor === actor.uuid) ) again(); };
    this.#listening = [["updateCombat", again], ["deleteCombat", again], ["updateActor", crew]].map(([hook, fn]) => [hook, Hooks.on(hook, fn)]);
  }

  /** @override */
  _onClose(options) {
    super._onClose(options);
    for ( const [hook, id] of this.#listening ) Hooks.off(hook, id);
    this.#listening = [];
    clearTimeout(this.#fading);
    this.#seen = null;
    this.#changes = [];
  }

  /** What has just changed of hull, shields and condition is written beside it for a few seconds. */
  #showChanges(context) {
    for ( const el of this.element.querySelectorAll(".vital-delta") ) el.remove();
    const now = Date.now(), vitals = vitalsOf({ hp: this.actor.system.hp, shield: context.shield, condition: this.actor.system.condition });
    this.#changes = recentDeltas([...this.#changes, ...vitalsDelta(this.#seen, vitals).map(d => ({ ...d, at: now }))], now);
    this.#seen = vitals;
    for ( const d of this.#changes ) {
      const box = this.element.querySelector(`[data-vital="${d.key === "shieldState" ? "shield" : d.key}"]`), at = (d.key === "condition") ? box?.querySelector(".eyebrow") : box?.querySelector(".hp-fields");
      if ( !at ) continue;
      const mark = document.createElement("b");
      mark.className = `vital-delta ${d.worse ? "worse" : "better"}`;
      mark.style.animationDelay = `-${now - d.at}ms`;
      mark.textContent = (d.key === "shieldState") ? game.i18n.localize(d.by > 0 ? "SAGA.Vehicle.shieldsUp" : "SAGA.Vehicle.shieldsDown")
        : (d.key === "condition") ? game.i18n.format(d.worse ? "SAGA.Bridge.sheet.stepsDown" : "SAGA.Bridge.sheet.stepsUp", { n: Math.abs(d.by) }) : deltaText(d.by);
      if ( d.key === "condition" ) at.append(mark); else at.prepend(mark);
    }
    clearTimeout(this.#fading);
    if ( this.#changes.length ) this.#fading = setTimeout(() => { for ( const el of this.element?.querySelectorAll(".vital-delta") ?? [] ) el.remove(); }, DELTA_LASTS - Math.min(...this.#changes.map(d => now - d.at)));
  }

  /** @override */
  async _onRender(context, options) {
    await super._onRender(context, options);
    this.#cargoRender();
    this.#showChanges(context);
    // A station's own fields, and the station a weapon is fired from: saved field by field.
    for ( const input of this.element.querySelectorAll("[data-station-field]") ) {
      input.addEventListener("change", event => {
        event.stopPropagation();
        editStation(this.actor, input.closest("[data-station-id]").dataset.stationId, { [input.dataset.stationField]: (input.type === "checkbox") ? input.checked : input.value });
      });
    }
    for ( const input of this.element.querySelectorAll("[data-item-field]") ) {
      input.addEventListener("change", event => {
        event.stopPropagation();
        const value = (input.type === "number") ? Number(input.value) : input.value;
        if ( input.dataset.itemField === "fittedTo" ) return moveRefit(this.actor.items.get(input.closest("[data-item-id]").dataset.itemId), value).then(done => done || this.render());
        this.actor.items.get(input.closest("[data-item-id]").dataset.itemId)?.update({ [`system.${input.dataset.itemField}`]: value });
      });
    }
  }

  /** A character dropped on a station takes that seat. @override */
  async _onDropActor(event, actor) {
    // Another craft dropped here joins the fighter group this one leads.
    if ( isVehicle(actor) ) return (actor === this.actor) ? null : editGroup(this.actor, actor);
    if ( !this.actor.isOwner ) return;
    const card = event.target.closest?.("[data-station-id]");
    const id = card?.dataset.stationId ?? this.actor.system.stations.find(st => !st.actor)?.id;
    if ( !id ) return ui.notifications.warn(V("noFreeStation"));
    return seat(this.actor, id, actor);
  }

  /** Only vehicle systems are fitted to a vehicle. @override */
  async _onDropItem(event, item) {
    // A ship's part bought in a shop becomes the system it is.
    const { partOf, usePart } = await import("../shop.mjs"), part = await partOf(item, "vehicleSystem");
    if ( part && await (await import("../workstation.mjs")).partToStation(this.actor, item, part) ) return null;
    if ( part ) { const made = await this.#fit(event, part); if ( made ) await usePart(item); return made; }
    if ( Cargo.STOWABLE.includes(item.type) ) return Cargo.stow(this.actor, item);
    // Optional rule: a maneuver for the ship's generic crew, as many as its quality gives of that kind.
    if ( item.type === "maneuver" ) {
      const why = crewManeuverRoom(crewManeuvers(this.actor), item.system.crew || "pilot");
      if ( why ) { ui.notifications.warn(V(`crewManeuver.${why}`)); if ( !game.user.isGM || (why === "off") ) return null; }
      return super._onDropItem(event, item);
    }
    if ( item.type !== "vehicleSystem" ) { ui.notifications.warn(V("onlySystems")); return null; }
    return this.#fit(event, item);
  }

  /** A system dropped here is fitted: one that changes a weapon, to the weapon chosen for it. */
  async #fit(event, item) {
    if ( !isRefit(item.system) || (item.parent === this.actor) ) return super._onDropItem(event, item);
    const hosts = hostsFor(this.actor, item.system), host = await askHost(item, hosts);
    if ( !host && hosts.length ) return null;
    const made = await super._onDropItem(event, item), doc = [made].flat()[0];
    if ( doc?.update ) await doc.update({ "system.fittedTo": host });
    return made;
  }

  /** The Cargo tab answers to everyone who may move cargo, whether or not they may edit the vehicle. */
  #cargoRender() {
    const tab = this.element.querySelector('.tab[data-tab="cargo"]'), may = Cargo.mayUse(this.actor);
    if ( !this.#cargoBound ) {
      this.#cargoBound = true;
      // Anywhere on the sheet will do. (Caught on its way in: Foundry itself takes nothing from whoever does not own the vehicle.)
      this.element.addEventListener("dragover", event => { if ( Cargo.mayUse(this.actor) ) event.preventDefault(); });
      this.element.addEventListener("drop", event => this.#cargoDrop(event), { capture: true });
    }
    for ( const button of tab.querySelectorAll("button") ) button.disabled = false;
    for ( const el of tab.querySelectorAll("[data-cargo-act]") ) el.addEventListener("click", event => { event.preventDefault(); event.stopPropagation(); this.#cargoAct(el); });
    for ( const row of tab.querySelectorAll("[data-cargo-item]") ) row.addEventListener("dragstart", event => {
      event.stopPropagation();
      const item = this.actor.items.get(row.dataset.cargoItem);
      if ( may && item ) event.dataTransfer.setData("text/plain", JSON.stringify(item.toDragData()));
    });
    for ( const spot of tab.querySelectorAll("[data-hold], [data-box]") ) {
      spot.addEventListener("dragover", event => { if ( !may ) return; for ( const el of tab.querySelectorAll(".drop-here") ) el.classList.remove("drop-here"); (event.target.closest("[data-box]") ?? event.target.closest("[data-hold]"))?.classList.add("drop-here"); });
      spot.addEventListener("dragleave", () => spot.classList.remove("drop-here"));
    }
  }
  #cargoBound = false;

  #cargoDrop(event) {
    const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event), inTab = event.target.closest?.('.tab[data-tab="cargo"]');
    if ( (data?.type !== "Item") || !Cargo.mayUse(this.actor) ) return;
    const known = fromUuidSync(data.uuid), ours = known?.parent === this.actor;
    // A part bought in a shop, let go anywhere but over the cargo, is fitted by whoever may.
    if ( !Cargo.STOWABLE.includes(known?.type) || (!inTab && (ours || (this.isEditable && known.flags?.["saga-edition"]?.part))) ) return;
    event.preventDefault(); event.stopPropagation();
    const box = event.target.closest?.("[data-box]"), hold = event.target.closest?.("[data-hold]")?.dataset.hold ?? "";
    fromUuid(data.uuid).then(async item => { if ( item && (await Cargo.stow(this.actor, item, hold, box?.dataset.box ?? "")) && !inTab ) ui.notifications.info(game.i18n.format("SAGA.Cargo.aboard", { item: item.name, ship: this.actor.name })); });
  }

  async #cargoAct(el) {
    const ship = this.actor, hold = el.closest("[data-hold]")?.dataset.hold ?? "", item = ship.items.get(el.closest("[data-cargo-item]")?.dataset.cargoItem);
    switch ( el.dataset.cargoAct ) {
      case "open": return Cargo.toggleOpen(ship);
      case "goods": return Cargo.addGoods(ship);
      case "container": return Cargo.editContainer(ship, el.closest("[data-hold]") ? hold : "");
      case "uncontainer": return Cargo.removeContainer(ship, hold);
      case "jettison": return Cargo.jettison(ship, hold);
      case "show": return item?.sheet.render(true);
      case "delete": return item?.deleteDialog();
      case "take": {
        const { sitter } = await import("../consoles.mjs"), who = (canvas.ready ? sitter(canvas.scene)?.actor : null) ?? game.user.character;
        if ( !who || isVehicle(who) ) return ui.notifications.warn("SAGA.Cargo.pickTaker", { localize: true });
        return Cargo.takeCargo(item, who);
      }
    }
  }

  #item(target) {
    return this.actor.items.get(target.closest("[data-item-id]")?.dataset.itemId);
  }

  static #setCondition(event, target) {
    return this.actor.update({ "system.condition": Number(target.dataset.step) });
  }

  static #crewAct(event, target) {
    return crewAct(this.actor, target.closest("[data-station-id]").dataset.stationId, target.dataset.act, { weapon: target.dataset.weapon, item: target.dataset.item });
  }

  static #shipOrder(event, target) { return shipOrder(this.actor, target.dataset.act, target.dataset.item); }

  static #endEffect(event, target) { return this.actor.effects.get(target.closest("[data-effect-id]").dataset.effectId)?.delete(); }

  static #mendSystem(event, target) { return this.#item(target)?.unsetFlag("saga-edition", "out"); }

  static async #addStation() {
    const role = await foundry.applications.api.DialogV2.prompt({ window: { title: V("addStation") }, rejectClose: false,
      content: `<div class="form-group"><label>${V("role")}</label><div class="form-fields"><select name="role">${SAGA.crewRoles.map(key => `<option value="${key}"${key === "gunner" ? " selected" : ""}>${V(`roles.${key}`)}</option>`).join("")}</select></div></div>`,
      ok: { callback: (ev, button) => button.form.elements.role.value } });
    return role ? addStation(this.actor, role) : null;
  }

  static #removeStation(event, target) {
    return editStation(this.actor, target.closest("[data-station-id]").dataset.stationId, null);
  }

  static #unseat(event, target) {
    return seat(this.actor, target.closest("[data-station-id]").dataset.stationId, null);
  }

  static async #addCrewFeat() { return (await import("../specials.mjs")).addCrewFeat(this.actor); }
  static #removeCrewFeat(event, target) { const list = this.actor.system.toObject().crewFeats; list.splice(Number(target.dataset.index), 1); return this.actor.update({ "system.crewFeats": list }); }
  static async #openCrewFeat(event, target) { return (await fromUuid(target.dataset.uuid))?.sheet.render(true); }

  static #openOccupant(event, target) {
    return fromUuidSync(target.dataset.uuid)?.sheet.render(true);
  }

  static async #createItem(event, target) {
    const category = target.dataset.category ?? "other";
    const [item] = await this.actor.createEmbeddedDocuments("Item", [{ type: "vehicleSystem", img: "icons/svg/item-bag.svg",
      name: game.i18n.localize(`SAGA.VehicleSystem.new.${category}`), system: { category } }]);
    return item?.sheet.render(true);
  }

  static #browseItems() {
    return browseCompendium(this, "vehicleSystem");
  }

  static #editItem(event, target) {
    return this.#item(target)?.sheet.render(true);
  }

  static #deleteItem(event, target) {
    return this.#item(target)?.deleteDialog();
  }

  /** Raise or lower a shield generator by hand, outside of a crew action. */
  static #toggleShield(event, target) {
    const item = this.#item(target);
    const up = !item.system.active;
    return item.update({ "system.active": up, ...((up && !item.system.shieldCurrent) ? { "system.shieldCurrent": item.system.shieldRating } : {}) });
  }

  static #setupStations() { this.#setup = !this.#setup; return this.render(); }

  /** What a fitted system can be put to besides being switched on (craftrules.mjs). */
  static #systemKey(event, target) { const item = this.#item(target); return item ? pressKey(this.actor, item) : null; }

  /** Switch on or off something fitted that works only while it is on (a cloak). */
  static async #toggleSystem(event, target) {
    const item = this.#item(target);
    if ( !item || (!item.system.active && !mayGoOn(item)) ) return;
    // (Round 9, U) A switch that takes an action of a turn (the system's own "action"): whoever of the crew throws it pays, the pilot where it is the GM.
    if ( item.system.action ) {
      const { takeAction } = await import("../turn.mjs"), { occupantOf, occupantsOf } = await import("../vehicle.mjs");
      const who = occupantsOf(this.actor).includes(game.user.character) ? game.user.character : occupantOf(this.actor, "pilot");
      if ( who && !(await takeAction(who, item.system.action, { times: item.system.actionTimes ?? 1, what: `${item.name} (${this.actor.name})` })) ) return;
    }
    return item.update({ "system.active": !item.system.active });
  }

  static #addSpeed() { return this.actor.update({ "system.speeds": [...(this.actor.system.toObject().speeds ?? []), { mode: "walk", squares: 0 }] }); }
  static #removeSpeed(event, target) { const list = [...(this.actor.system.toObject().speeds ?? [])]; list.splice(Number(target.dataset.index), 1); return this.actor.update({ "system.speeds": list }); }
  static async #openPort() { return (await import("../upkeep-window.mjs")).openPort(this.actor); }
  /** The GM says who built this craft, for one built before that was kept: picked by search; nobody, to clear it. */
  static async #pickBuilder() {
    if ( !game.user.isGM ) return;
    const { pickFrom } = await import("../picker.mjs"), { builtChange } = await import("../yard.mjs"), V = key => game.i18n.localize(`SAGA.Vehicle.${key}`);
    const list = [{ id: "", name: V("nobody"), img: "icons/svg/cancel.svg", words: "" }, ...game.actors.filter(a => ["character", "npc"].includes(a.type)).sort((a, b) => a.name.localeCompare(b.name)).map(a => ({ id: a.id, name: a.name, img: a.img, words: "" }))];
    const got = await pickFrom(list, { title: V("pickBuilder") });
    return got ? this.actor.update(builtChange(true, got.id ? game.actors.get(got.id) : null)) : null;
  }
  static #browseManeuvers() { return browseCompendium(this, "maneuver"); }
  static async #openLoan() { return (await import("../upkeep-window.mjs")).openLoan(this.actor); }
  static #removeMember(event, target) {
    const member = fromUuidSync(target.dataset.uuid);
    return member ? editGroup(this.actor, member, { remove: true }) : this.actor.update({ "system.group.members": this.actor.system.group.members.filter(uuid => uuid !== target.dataset.uuid) });
  }

  /** Let go of a tractor beam's hold by hand. */
  static #releaseHold() {
    return this.actor.update({ "system.state.heldBy": "" });
  }

  /** Restock a weapon's payload. */
  static #reloadWeapon(event, target) {
    const item = this.#item(target);
    return item?.update({ "system.ammoLeft": item.system.ammoCapacity });
  }
}
