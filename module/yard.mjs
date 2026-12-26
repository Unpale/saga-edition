/**
 * Droids and vehicles at the workstation: what each kind of step asks, costs and does, and the window the work
 * is planned in.
 *
 * Step kinds:
 *   dfit, dremove   a droid system put on or taken off: a check by the kind of system
 *   vfit, vremove   a vehicle system: emplacement points, a cost by the vehicle's size, days by its work force
 *                   (one that changes a weapon names it: `host` is the weapon's id, or "plan:" and the tag of the step that installs it)
 *   vgain           emplacement points had by giving up cargo, or escape pods on the largest craft
 *   trait           a Tech Specialist modification of the droid or vehicle itself
 *   custom          a Starship Designer customization of a system, the hull or the emplacement points
 *   design          the design of a new starship from a stock frame
 *
 * The numbers are in SAGA.yard (config.mjs). The pure parts touch nothing of Foundry.
 */

import { SAGA } from "./config.mjs";
import { creditText } from "./config.mjs";
import { misfit } from "./craftrules.mjs";
import { droidCost } from "./droid.mjs";
import { YARD_ART, YARD_KIND } from "./schematics.mjs";
import { isRefit, isHost, hostOf, refitsOn, refitPrice, countOf, systemCost, hostsFor, askHost } from "./refit.mjs";

const ID = "saga-edition";
const Y = (key, data) => data ? game.i18n.format(`SAGA.Yard.${key}`, data) : game.i18n.localize(`SAGA.Yard.${key}`);
const escape = text => foundry.utils.escapeHTML(String(text ?? ""));
const cr = n => (Number(n) || 0).toLocaleString("en-US");

export const YARD = new Set(["dfit", "dremove", "vfit", "vremove", "vgain", "trait", "custom", "design"]);

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/**
 * What fitting a vehicle system takes.
 * @param {object} o  { ep, base, nonstandard, free, costMod, workers, bonus, half }
 *   ep: its emplacement points; base: its cost on this vehicle; free: the points the vehicle has left;
 *   bonus: what an earlier near miss adds to the check; half: a second try after a near miss
 */
export function installNeed({ ep = 0, base = 0, nonstandard = false, free = 0, costMod = 1, workers = 1, bonus = 0, half = false }) {
  const R = SAGA.yard, points = ep * (nonstandard ? R.nonstandard.points : 1), short = Math.max(0, points - Math.max(0, free));
  const part = half ? R.install.retry : 1;
  const days = (points * costMod / Math.max(1, workers) + short * SAGA.emplacementShort.days) * part;
  return { points, short, dc: R.install.dc + points + short * SAGA.emplacementShort.dc - bonus, days,
    price: Math.round(base * (nonstandard ? R.nonstandard.cost : 1) * (1 + short * SAGA.emplacementShort.cost / 100) * part) };
}

/** What a failed installation means: by less than so much it can be tried again for part of the cost, with a bonus. */
export function installMiss(total, dc) {
  return ((dc - total) < SAGA.yard.install.total) ? { state: "failed", bonus: SAGA.yard.install.bonus, half: true } : { state: "todo", bonus: 0, half: false };
}

/** A Starship Designer customization: the nth on its system (0 for the first), on a try after so many that failed (each again costs half). */
export function customNeed({ prior = 0, costMod = 1, tries = 0 }) {
  const R = SAGA.yard.custom, price = Math.round((R.cost + R.costEach * prior) * costMod * (tries ? R.retry : 1));
  return { dc: R.dc + R.dcEach * prior - R.bonus * tries, price, days: Math.max(1, Math.ceil(price / R.per)) };
}

/** Designing a starship: days and DC grow with what the design comes to, shared out among the designers. */
export function designNeed(cost, designers = 1) {
  const R = SAGA.yard.design, more = Math.max(0, Math.floor((cost / Math.max(1, designers) - R.first) / R.each));
  return { dc: R.dc + Math.max(0, Math.floor((cost - R.first) / R.each)), days: R.days + more };
}

/** A Tech Specialist modification of a droid or a vehicle: a share of what it cost, and a day for each so many credits. */
export function traitNeed(cost, superior = false) {
  const R = superior ? SAGA.yard.superior : SAGA.yard.trait, price = Math.max(R.min, Math.round((cost ?? 0) / R.share));
  return { dc: R.dc, price, days: Math.max(1, Math.ceil(price / R.per)) };
}

/** A hyperdrive a class better. */
export function betterDrive(cls) {
  const steps = SAGA.yard.hyperdrives, at = steps.indexOf(cls);
  return (at >= 0) ? steps[Math.min(steps.length - 1, at + 1)] : cls;
}

/** The first number in a cost given in words. */
export const costOf = text => Number(String(text ?? "").replace(/[,.\s](?=\d{3})/g, "").match(/\d+/)?.[0] ?? 0);

/* -------------------------------------------- */
/*  What a subject is                           */
/* -------------------------------------------- */

export const isVehicle = actor => actor?.type === "vehicle";
export const isDroidActor = actor => !!actor?.system?.hasDroidSystems;
/** The escape pods a craft comes with: enough for everyone aboard, for the kinds that have them. */
export const stockPods = (kind, crew, passengers) => SAGA.yard.pods.kinds.includes(kind) ? Math.ceil(((crew ?? 0) + (passengers ?? 0)) / SAGA.yard.pods.holds) : 0;
/** Pods a craft had before any were taken out, and how many go for each point. */
const podsOf = actor => { const out = actor.getFlag(ID, "gained")?.podsOut ?? 0, had = (actor.system.escapePods ?? 0) + out; return { had, each: Math.ceil(had * SAGA.yard.pods.share / 100), left: actor.system.escapePods ?? 0 }; };

export const yardSubject = actor => isVehicle(actor) || isDroidActor(actor);
const costMod = actor => SAGA.vehicleCostModifier[actor.system.size] ?? 1;
const systemsOf = actor => actor.items.filter(i => i.type === (isVehicle(actor) ? "vehicleSystem" : "droidSystem"));
const usedPoints = actor => systemsOf(actor).filter(i => !i.system.stock).reduce((sum, i) => sum + (i.system.emplacementPoints ?? 0) * countOf(i), 0);
/**
 * Whether a system is nonstandard for a craft: its stock version has nothing similar. Told only for the kinds of system
 * that are alike within their kind (SAGA.yard.nonstandard.kinds), and only on a craft whose stock systems are known;
 * the mark stays the GM's to change.
 */
export const apartFrom = (stock, category, kinds = SAGA.yard.nonstandard.kinds ?? []) => (stock.length > 0) && kinds.includes(category) && !stock.includes(category);
export const nonstandardOn = (actor, s) => apartFrom((actor?.itemTypes?.vehicleSystem ?? []).filter(i => i.system.stock).map(i => i.system.category), s?.category);
export const baseCost = (actor, s) => (s.costBase ?? 0) * (s.costBySize ? costMod(actor) : 1);
export const droidPartCost = (actor, s, name = "") => { const have = actor.itemTypes.droidSystem.map(i => ({ name: i.name, ...i.system })); return Math.max(0, droidCost([...have, { name, ...s }], actor.system.size).total - droidCost(have, actor.system.size).total); };
const worthOf = actor => isVehicle(actor) ? costOf(actor.system.cost) : droidCost(actor.itemTypes.droidSystem.map(i => ({ name: i.name, ...i.system })), actor.system.size).total;
const has = (who, rule) => !!who?.system?.rules?.has(rule);

/** How many work on a vehicle: what the project says, held to what its size needs and allows. */
export function workForce(p, actor) {
  const min = SAGA.yard.workForce[actor.system.size] ?? 1, max = min * SAGA.yard.workForceMax;
  return { min, max, n: Math.min(max, Math.max(1, p.workers ?? Math.max(min, 1 + (p.helpers?.length ?? 0)))) };
}

/** What a step's upgrade goes on: the weapon aboard, once it is. */
const stepHost = (p, step, actor) => { const tag = String(step.host ?? "").startsWith("plan:") ? step.host.slice(5) : ""; return actor?.items.get(tag ? (p.steps?.find(s => s.tag === tag)?.made ?? "") : (step.host ?? "")) ?? null; };
/** The fields of a weapon, or of an upgrade of one, that choosing and pricing go by. */
const gist = s => ({ ...Object.fromEntries(["category", "damage", "multiplier", "weaponKind", "costBase", "costTimes", "quantity", "battery", "availability", "pointDefense", "shotsEach", "tractor", "refit", "addsDice"].map(k => [k, s[k]])), builtIn: [...(s.builtIn ?? [])], fits: [...(s.fits ?? [])] });

/** How many customizations a system, or the vehicle itself, has had. */
const customCount = (actor, step) => step.target ? (actor.items.get(step.target)?.getFlag(ID, "custom") ?? 0) : (actor.getFlag(ID, "custom")?.[step.type] ?? 0);

/** How many customizations a step's system will have had when its turn comes: those done, and those planned before it. */
function customPrior(p, step, actor) {
  let n = customCount(actor, step);
  for ( const s of p.steps ?? [] ) { if ( (s === step) || (s.id && (s.id === step.id)) ) break; if ( (s.state !== "done") && (s.kind === "custom") && (s.type === step.type) && ((s.target ?? "") === (step.target ?? "")) ) n += 1; }
  return n;
}

/**
 * The emplacement points a stock starship leaves unused: its own number where it has one, else what its maker's stock ships have
 * (one maker's have five), else one. Only starships have any to speak of by this rule.
 */
export function stockSpare({ own = null, maker = "", kind = "" }, rule = SAGA.yard) {
  if ( Number.isFinite(own) ) return own;
  return (rule.spareKinds.includes(kind) && rule.makerSpare[maker]) || rule.spare;
}

/**
 * What a craft or droid of the world lacks of its compendium entry's facts. Only what was never set is filled: a maker where there is none,
 * the unused emplacement points where the craft still has the usual one and its entry has more, escape pods where it has none and its entry has some.
 * @returns {object}  { maker?, emplacement?, escapePods? }: the new values
 */
export function bringUp(mine, theirs, rule = SAGA.yard) {
  const out = {};
  if ( !mine.maker && theirs.maker ) out.maker = theirs.maker;
  if ( (mine.emplacement === rule.spare) && (theirs.emplacement > rule.spare) ) out.emplacement = theirs.emplacement;
  if ( !mine.escapePods && (theirs.escapePods > 0) ) out.escapePods = theirs.escapePods;
  return out;
}

/** The world's craft and droids against their compendium entries (by where they came from, else by name): what would change, shown first; the GM then says yes. */
export async function bringUpWorld() {
  if ( !game.user.isGM ) return;
  const esc = text => foundry.utils.escapeHTML(String(text ?? "")), rows = [];
  for ( const [pack, mine, facts] of [["vehicles", a => isVehicle(a) && !a.system.unit?.kind, s => ({ maker: s.maker ?? "", emplacement: s.emplacement, escapePods: s.escapePods })], ["droids", a => isDroidActor(a) && !isVehicle(a), s => ({ maker: s.droid?.maker ?? "" })]] ) {
    const pk = game.packs.get(`${ID}.${pack}`), index = pk ? await pk.getIndex() : [];
    for ( const actor of game.actors.filter(mine) ) {
      const from = actor._stats?.compendiumSource ?? "", entry = index.find(e => from.endsWith(`.${e._id}`)) ?? index.find(e => e.name === actor.name);
      // (One with no entry of its own, a craft the GM made: what the rule gives its maker's stock ships.)
      const source = entry ? await pk.getDocument(entry._id) : null, own = facts(actor.system);
      const change = bringUp(own, source ? facts(source.system) : { maker: "", emplacement: (pack === "vehicles") ? stockSpare({ maker: own.maker, kind: actor.system.kind }) : 0, escapePods: 0 });
      if ( Object.keys(change).length ) rows.push({ actor, change, droid: pack === "droids" });
    }
  }
  if ( !rows.length ) return ui.notifications.info(Y("facts.none"));
  const cell = (c, key) => (c[key] === undefined) ? "–" : esc(c[key]);
  const go = await foundry.applications.api.DialogV2.confirm({ window: { title: Y("facts.title"), icon: "fa-solid fa-industry" }, classes: ["saga", "saga-roll-window"], position: { width: 560 }, rejectClose: false,
    content: `<table class="saga-facts"><thead><tr><th>${esc(Y("facts.craft"))}</th><th>${esc(game.i18n.localize("SAGA.Vehicle.maker"))}</th><th>${esc(game.i18n.localize("SAGA.Vehicle.emplacement"))}</th><th>${esc(game.i18n.localize("SAGA.Vehicle.escapePods"))}</th></tr></thead><tbody>${rows.map(r => `<tr><td>${esc(r.actor.name)}</td><td>${cell(r.change, "maker")}</td><td>${cell(r.change, "emplacement")}</td><td>${cell(r.change, "escapePods")}</td></tr>`).join("")}</tbody></table>`,
    yes: { label: Y("facts.apply", { n: rows.length }) }, no: { label: game.i18n.localize("Cancel") } });
  if ( !go ) return;
  for ( const r of rows ) await r.actor.update(r.droid ? { "system.droid.maker": r.change.maker } : Object.fromEntries(Object.entries(r.change).map(([k, v]) => [`system.${k}`, v])));
  return ui.notifications.info(Y("facts.done", { n: rows.length }));
}

/** Who built a droid or a craft: { uuid, name }. (Not its maker, the company whose design it is.) */
export const builderOf = actor => { const s = isVehicle(actor) ? actor?.system : actor?.system?.droid; return { uuid: s?.builtBy ?? "", name: s?.builtByName ?? "" }; };
/** The change that writes a droid's or craft's builder. */
export const builtChange = (vehicle, who) => { const at = vehicle ? "system" : "system.droid"; return { [`${at}.builtBy`]: who?.uuid ?? "", [`${at}.builtByName`]: who?.name ?? "" }; };
/** A droid or craft has been built: whoever led the work is its builder (helpers are not). */
export const markBuilt = (actor, who) => (yardSubject(actor) && who) ? actor.update(builtChange(isVehicle(actor), who)) : null;
/** Whether a crafter gives traits as a Biotech Specialist does, and whether a craft is biotech: a living one. */
const biotechHand = who => (who?.items ?? []).some(i => [...(i.system?.grantsUses ?? [])].includes(SAGA.yard.biotech.use));
const biotechCraft = actor => isVehicle(actor) && (!!actor.system?.rules?.has?.(SAGA.yard.biotech.rule) || (actor.itemTypes?.trait ?? []).some(i => i.system.rules?.has?.(SAGA.yard.biotech.rule)));
/** Whether a crafter may give this machine a trait: a Tech Specialist any, a Biotech Specialist a living craft (its Dexterity or its speed). */
/** Whether a trait is one of Superior Tech's, and whether a crafter's Superior Tech was taken for this kind of machine (one with nothing chosen covers all). */
export const superiorTrait = t => [...SAGA.yard.superior.droid, ...SAGA.yard.superior.vehicle].includes(t);
export const superiorHand = (crafter, actor) => (crafter?.itemTypes?.feat ?? []).some(f => f.system.rules?.has(SAGA.yard.superior.rule) && (!f.system.chosenGear || (f.system.chosenGear === (isVehicle(actor) ? "vehicle" : "droid"))));
export const mayTrait = (crafter, actor, trait = "") => superiorTrait(trait) ? superiorHand(crafter, actor) : has(crafter, "techSpecialist") || (biotechHand(crafter) && biotechCraft(actor) && (!trait || SAGA.yard.biotech.traits.includes(trait)));
/** Whether a machine is this crafter's signature device: its Mechanics checks may then be taken at 10. */
const signatureOf = (crafter, actor) => !!crafter && !!actor && (crafter.getFlag?.(ID, "signatureMachine") === actor.uuid) && (actor.getFlag?.(ID, "signatureOf") === crafter.uuid);

/** A loose part on the workstation's shelf that would do for a step. */
export function yardSpare(W, step) {
  const type = (step.kind === "vfit") ? "vehicleSystem" : (step.kind === "dfit") ? "droidSystem" : "";
  if ( !type || (step.state === "done") ) return null;
  const name = String(step.name ?? "").trim().toLowerCase();
  return W.items.find(i => (i.type === type) && !i.getFlag(ID, "held") && (i.name.trim().toLowerCase() === name)) ?? null;
}

/** The emplacement points a vehicle has left for a step, once the steps planned before it are in. */
function freeFor(p, step, actor, crafter) {
  let free = (actor.system.emplacement ?? 0) - usedPoints(actor);
  for ( const s of p.steps ) {
    if ( s === step || s.id === step.id ) break;
    if ( s.state === "done" ) continue;
    if ( s.kind === "vfit" ) free -= s.ep * ((s.nonstandard && !has(crafter, "starshipDesigner")) ? SAGA.yard.nonstandard.points : 1);
    if ( (s.kind === "custom") && (s.type === "emplacement") ) free += 1;
    if ( s.kind === "vgain" ) free += s.n ?? 0;
    // (One that was added gives back what it takes now; with a weapon goes what is on it.)
    const gone = (s.kind === "vremove") ? actor.items.get(s.part) : null;
    if ( gone ) free += (gone.system.stock ? (s.ep ?? 0) : (gone.system.emplacementPoints ?? 0) * countOf(gone)) + (s.more ?? 0);
  }
  return free;
}

const vfitNeed = (p, step, actor, crafter) => installNeed({ ep: step.ep, base: step.base, nonstandard: step.nonstandard && !has(crafter, "starshipDesigner"), free: freeFor(p, step, actor, crafter),
  costMod: costMod(actor), workers: workForce(p, actor).n, bonus: step.bonus ?? 0, half: !!step.half });

/* -------------------------------------------- */
/*  What a step asks, costs and does            */
/* -------------------------------------------- */

export const yardLabel = step => (step.kind === "vgain") ? step.name : (step.kind === "design") ? Y("step.designIt") : step.hostName ? Y("step.vfitOn", { name: step.name, host: step.hostName }) : Y(`step.${step.kind}`, { name: step.name });

/** What the next try at a step costs. */
export function yardPrice(W, p, step, actor, crafter) {
  if ( !actor || (step.state === "done") ) return 0;
  if ( step.kind === "vfit" ) return yardSpare(W, step) && !step.tries ? 0 : vfitNeed(p, step, actor, crafter).price;
  if ( step.kind === "dfit" ) return (step.tries || yardSpare(W, step)) ? 0 : (step.base ?? 0);
  if ( step.kind === "trait" ) return traitNeed(worthOf(actor), superiorTrait(step.trait)).price;
  if ( step.kind === "custom" ) return customNeed({ prior: customPrior(p, step, actor), costMod: costMod(actor), tries: step.tries ?? 0 }).price;
  return 0;
}

/** Why a step cannot be tried by this crafter, in words; empty when it can. */
export function yardRefusal(p, step, actor, crafter) {
  if ( !actor ) return Y("gone");
  if ( (step.kind === "trait") && superiorTrait(step.trait) && !mayTrait(crafter, actor, step.trait) ) return Y("needsFor", { rule: game.i18n.localize("SAGA.Rule.superiorTech").split(":")[0], kind: game.i18n.localize(`SAGA.Item.gearKind.${isVehicle(actor) ? "vehicle" : "droid"}`) });
  if ( (step.kind === "trait") && !mayTrait(crafter, actor, step.trait) ) return Y("needs", { rule: game.i18n.localize("SAGA.Rule.techSpecialist") });
  if ( ["custom", "design"].includes(step.kind) && !has(crafter, "starshipDesigner") ) return Y("needs", { rule: game.i18n.localize("SAGA.Rule.starshipDesigner") });
  if ( (step.kind === "custom") && (customPrior(p, step, actor) >= SAGA.yard.custom.max) ) return Y("customMax", { max: SAGA.yard.custom.max });
  if ( (step.kind === "trait") && actor.getFlag(ID, "trait") ) return Y("traitHas");
  // (A system for craft of another size. One the GM planned all the same has no sizes on its step.)
  if ( (step.kind === "vfit") && misfit(step, actor.system.size, step.name) ) return misfit(step, actor.system.size, step.name);
  if ( ["dfit", "dremove"].includes(step.kind) && (step.category === "processor") && crafter && (crafter.uuid === actor.uuid) ) return Y("ownProcessor");
  if ( step.host && !stepHost(p, step, actor) && (step.state !== "done") && !p.steps.some(s => s.tag && (step.host === `plan:${s.tag}`) && (s.state !== "done")) ) return Y("hostGone");
  if ( (step.kind === "vgain") && (step.how === "cargo") ) { const tons = cargoTons(actor.system.cargo); if ( (tons === null) || (tons < step.n * costMod(actor)) ) return Y("noCargo"); }
  if ( (step.kind === "vgain") && (step.how === "pods") ) { const pods = podsOf(actor); if ( !pods.had || ((pods.each * step.n) > pods.left) || (((actor.getFlag(ID, "gained")?.pods ?? 0) + step.n) > SAGA.yard.pods.max) ) return Y("noPods"); }
  if ( isVehicle(actor) && ["vfit", "vremove", "custom"].includes(step.kind) ) { const w = workForce(p, actor); if ( (p.workers ?? w.n) < w.min ) return Y("tooFew", { min: w.min }); }
  return "";
}

/** The traits a droid or a vehicle may have, and a speed with that trait on it or taken off again. */
export const traitsFor = (actor, crafter = null) => [...(isVehicle(actor) ? ["dex", "shields", "speed"] : ["str", "dex", "int"]), ...(superiorHand(crafter, actor) ? SAGA.yard.superior[isVehicle(actor) ? "vehicle" : "droid"] : [])];
/** Whether anyone this user plays could give this machine one of Superior Tech's traits: they are then offered at the yard. */
const superiorNear = actor => game.actors.some(a => a.isOwner && (a.type !== "vehicle") && superiorHand(a, actor));
export function traitSpeed(v, share, off = false) {
  const more = n => n ? n + Math.max(1, Math.floor(n * share)) : 0;
  if ( !off ) return more(v);
  for ( let n = 1; n < v; n++ ) if ( more(n) === v ) return n;
  return v;
}

/** Give a droid or a vehicle a trait, or take off the one it has ("off"). */
export async function giveTrait(actor, t, off = false) {
  const R = SAGA.yard, way = off ? -1 : 1;
  if ( ["str", "dex", "int"].includes(t) ) await actor.update({ [`system.abilities.${t}.value`]: actor._source.system.abilities[t].value + (way * R.trait.ability) });
  else if ( t === "shields" ) { const gen = actor.items.find(i => (i.type === "vehicleSystem") && (i.system.shieldRating > 0)); if ( gen ) await gen.update({ "system.shieldRating": Math.max(0, gen.system.shieldRating + (way * R.trait.shields)), "system.shieldCurrent": Math.max(0, gen.system.shieldCurrent + (way * R.trait.shields)) }); }
  // (A dovin basal made stronger: a square of speed among the stars, or a little more shield.)
  else if ( t === "dovinSpeed" ) await actor.update({ "system.speed.starship": Math.max(0, actor._source.system.speed.starship + (way * R.biotech.dovin.speed)) });
  else if ( t === "dovinShields" ) { const gen = actor.items.find(i => (i.type === "vehicleSystem") && (i.system.shieldRating > 0)); if ( gen ) await gen.update({ "system.shieldRating": Math.max(0, gen.system.shieldRating + (way * R.biotech.dovin.shields)), "system.shieldCurrent": Math.max(0, gen.system.shieldCurrent + (way * R.biotech.dovin.shields)) }); }
  // Superior Tech's: an ability 4 more (a vehicle's Strength 2), shields 10, a third of the speed; Perception and the ion coating are an effect on it.
  else if ( ["strS", "dexS", "intS"].includes(t) ) { const k = t.slice(0, 3), n = (isVehicle(actor) && (k === "str")) ? R.superior.vehicleStr : R.superior.ability; await actor.update({ [`system.abilities.${k}.value`]: actor._source.system.abilities[k].value + (way * n) }); }
  else if ( t === "shieldsS" ) { const gen = actor.items.find(i => (i.type === "vehicleSystem") && (i.system.shieldRating > 0)); if ( gen ) await gen.update({ "system.shieldRating": Math.max(0, gen.system.shieldRating + (way * R.superior.shields)), "system.shieldCurrent": Math.max(0, gen.system.shieldCurrent + (way * R.superior.shields)) }); }
  else if ( t === "speedS" ) { const own = actor._source.system.speed, to = v => traitSpeed(v, R.superior.speed, off); await actor.update({ "system.speed.character": to(own.character), "system.speed.starship": to(own.starship) }); }
  else if ( ["sensorsS", "ionCoat"].includes(t) ) {
    const was = actor.effects.filter(e => e.flags?.[ID]?.yardTrait === t).map(e => e.id);
    if ( was.length ) await actor.deleteEmbeddedDocuments("ActiveEffect", was);
    const line = (t === "ionCoat") ? { target: "dr", value: R.superior.ionDr, against: ["ion"], condition: "" } : { target: "skill.perception", value: R.superior.perception, condition: "" };
    if ( !off ) await actor.createEmbeddedDocuments("ActiveEffect", [{ name: Y(`trait.${t}`), img: "icons/svg/upgrade.svg", flags: { [ID]: { yardTrait: t, rules: [], modifiers: [line] } } }]);
  }
  else if ( t === "speed" ) { const own = actor._source.system.speed, to = v => traitSpeed(v, R.trait.speed, off); await actor.update({ "system.speed.character": to(own.character), "system.speed.starship": to(own.starship) }); }
  return off ? actor.unsetFlag(ID, "trait") : actor.setFlag(ID, "trait", t);
}

/**
 * What a step asks: { dc, hours, take10, shared, skills, noCheck }.
 * skills: more than one check, each against the DC (a droid's processor).
 */
export function yardNeed(p, step, actor, crafter) {
  const day = SAGA.station.perDay, R = SAGA.yard;
  if ( !actor ) return { dc: 0, hours: 0, take10: true, shared: false };
  if ( ["dfit", "dremove"].includes(step.kind) ) {
    const row = step.tool ? R.droid.tool : (R.droid[step.category] ?? R.droid.accessory);
    const own = crafter && (crafter.uuid === actor.uuid) ? R.droid.self : 0;
    const weapon = (step.weapon && R.droid.weaponDegrees.includes(actor.system.droid?.degree)) ? R.droid.weapon : 0;
    return { dc: row.dc + own + weapon, hours: row.hours, take10: true, shared: false, skills: row.skills ?? ["mechanics"] };
  }
  if ( step.kind === "vfit" ) { const n = vfitNeed(p, step, actor, crafter); return { dc: n.dc, hours: Math.max(1, Math.round(n.days * day * (1 - Math.min(90, crafter?.system.modifiers?.totals?.["install.time"] ?? 0) / 100))), take10: true, shared: false }; }
  if ( step.kind === "vremove" ) { const n = installNeed({ ep: step.ep + (step.more ?? 0), costMod: costMod(actor), workers: workForce(p, actor).n, free: step.ep + (step.more ?? 0) }); return { dc: 0, hours: Math.max(1, Math.round(n.days * day * R.install.remove)), noCheck: true, take10: false, shared: false }; }
  // Giving up cargo or pods is taking something out: half as long as fitting what it frees would take, with no check and no cost.
  if ( step.kind === "vgain" ) { const n = installNeed({ ep: step.n ?? 0, costMod: costMod(actor), workers: workForce(p, actor).n, free: step.n ?? 0 }); return { dc: 0, hours: Math.max(1, Math.round(n.days * day * R.install.remove)), noCheck: true, take10: false, shared: false }; }
  // (A signature device's maker may take 10 on the checks that modify it; a Biotech Specialist's trait never.)
  if ( step.kind === "trait" ) { const sup = superiorTrait(step.trait), n = traitNeed(worthOf(actor), sup); return { dc: n.dc, hours: n.days * day, take10: signatureOf(crafter, actor) && has(crafter, "techSpecialist"), shared: true, helperRule: sup ? R.superior.helperRule : "" }; }
  if ( step.kind === "custom" ) { const n = customNeed({ prior: customPrior(p, step, actor), costMod: costMod(actor), tries: step.tries ?? 0 }); return { dc: n.dc, hours: n.days * day, take10: true, shared: false }; }
  if ( step.kind === "design" ) {
    const cost = costOf(actor.system.cost) + p.steps.filter(s => s.kind === "vfit").reduce((sum, s) => sum + (s.base ?? 0), 0);
    const designers = 1 + (p.helpers ?? []).filter(h => has(fromUuidSync(h), "starshipDesigner")).length, n = designNeed(cost, designers);
    return { dc: n.dc, hours: n.days * day, take10: true, shared: false };
  }
  return { dc: 0, hours: 0, take10: true, shared: false };
}

/** Move a system between an actor and the workstation's shelf. */
async function carry(item, to, flags = {}) {
  const data = item.toObject(); delete data._id;
  if ( isRefit(data.system) ) data.system.fittedTo = "";
  const own = { ...(data.flags?.[ID] ?? {}) }; for ( const key of ["held", "new", "lock", "sale"] ) delete own[key];
  data.flags = { ...(data.flags ?? {}), [ID]: { ...own, ...flags } };
  const [made] = await to.createEmbeddedDocuments("Item", [data]);
  await item.delete();
  return made;
}

/**
 * What a step's check does.
 * @returns {Promise<{state: string, extra: object, tail: string}>}
 */
export async function yardSettle(W, p, step, actor, made, { total = 0, dc = 0, crafter = null } = {}) {
  const kind = step.kind, R = SAGA.yard;
  if ( !actor ) return { state: "todo", extra: {}, tail: "" };
  if ( kind === "dfit" || kind === "vfit" ) {
    if ( !made && (kind === "dfit") ) return { state: "failed", extra: {}, tail: "" };
    // (Round 9, U) A system whose botched fitting wrecks something of the craft (its `fitWrecks`): failed by 10 or more, that is out and the cost is lost.
    if ( !made && (kind === "vfit") && ((dc - total) >= 10) ) {
      const wrecks = (await fromUuid(step.uuid))?.system.fitWrecks;
      if ( wrecks ) {
        await actor.createEmbeddedDocuments("ActiveEffect", [{ name: game.i18n.format("SAGA.Fitted.wrecked", { what: game.i18n.localize(`SAGA.Fitted.wrecks.${wrecks}`) }), img: "icons/svg/hazard.svg", flags: { [ID]: { disables: { kind: wrecks, item: "" }, modifiers: [], rules: [] } } }]);
        return { state: "failed", extra: {}, tail: game.i18n.format("SAGA.Fitted.wreckedBy", { name: step.name, what: game.i18n.localize(`SAGA.Fitted.wrecks.${wrecks}`) }) };
      }
    }
    if ( !made ) { const m = installMiss(total, dc); return { state: m.state, extra: { bonus: m.bonus, half: m.half }, tail: m.half ? Y("nearMiss", { bonus: m.bonus }) : Y("allLost") }; }
    const host = step.host ? stepHost(p, step, actor) : null;
    if ( step.host && !host ) return { state: "todo", extra: {}, tail: Y("hostGone") };
    const spare = yardSpare(W, step), source = spare ?? await fromUuid(step.uuid);
    if ( !source ) return { state: "todo", extra: {}, tail: Y("gone") };
    const data = source.toObject(); delete data._id;
    if ( kind === "vfit" ) {
      const n = vfitNeed(p, step, actor, crafter);
      // (An upgrade's points are for each of the weapons it is on.)
      Object.assign(data.system, { stock: false, emplacementPoints: Math.round(n.points / Math.max(1, step.many ?? 1)), ...(host ? { fittedTo: host.id } : {}) });
      // Fitted with too few points to spare, the craft counts as used and the system does not survive its being disabled.
      if ( n.short ) data.flags = { ...(data.flags ?? {}), [ID]: { ...(data.flags?.[ID] ?? {}), crammed: true } };
    }
    if ( data.flags?.[ID] ) for ( const key of ["held", "new", "lock", "sale"] ) delete data.flags[ID][key];
    const [fitted] = await actor.createEmbeddedDocuments("Item", [data]);
    if ( (kind === "vfit") && actor.getFlag(ID, "frame") ) await actor.update({ "system.cost": String(costOf(actor.system.cost) + (step.base ?? 0)) });
    if ( spare ) await spare.delete();
    return { state: "done", extra: step.tag ? { made: fitted?.id ?? "" } : {}, tail: "" };
  }
  if ( kind === "dremove" || kind === "vremove" ) {
    if ( !made ) return { state: "failed", extra: {}, tail: "" };
    const part = actor.items.get(step.part);
    if ( part ) {
      // A system the design came with gives its points back when it goes.
      if ( (kind === "vremove") && part.system.stock ) await actor.update({ "system.emplacement": (actor.system.emplacement ?? 0) + (step.ep ?? 0) });
      // A droid system is worth what the droid costs more with it: one priced on the droid's locomotion is worth nothing on its own.
      const all = (actor.itemTypes.droidSystem ?? []).map(i => ({ id: i.id, name: i.name, ...i.system })), cost = list => droidCost(list, actor.system.size).total;
      const worth = (kind === "vremove") ? (step.worth ?? baseCost(actor, part.system)) : Math.max(0, cost(all) - cost(all.filter(x => x.id !== part.id)));
      // What was on a weapon comes off with it.
      for ( const [r, cost] of refitsOn(part).map(r => [r, systemCost(r)]) ) await carry(r, W, { sale: Math.round(cost * R.resale) });
      await carry(part, W, { sale: Math.round(worth * R.resale) });
    }
    return { state: "done", extra: {}, tail: "" };
  }
  if ( kind === "vgain" ) {
    const had = actor.getFlag(ID, "gained") ?? {}, change = { "system.emplacement": (actor.system.emplacement ?? 0) + step.n };
    if ( step.how === "cargo" ) change["system.cargo"] = cargoWords(Math.max(0, (cargoTons(actor.system.cargo) ?? 0) - step.n * costMod(actor)));
    const gone = (step.how === "pods") ? Math.min(podsOf(actor).left, podsOf(actor).each * step.n) : 0;
    if ( gone ) change["system.escapePods"] = podsOf(actor).left - gone;
    await actor.update(change);
    await actor.setFlag(ID, "gained", { ...had, [step.how]: (had[step.how] ?? 0) + step.n, ...(gone ? { podsOut: (had.podsOut ?? 0) + gone } : {}) });
    return { state: "done", extra: {}, tail: "" };
  }
  if ( kind === "trait" ) {
    if ( !made ) return { state: "todo", extra: {}, tail: Y("creditsLost") };
    await giveTrait(actor, step.trait);
    return { state: "done", extra: {}, tail: "" };
  }
  if ( kind === "custom" ) {
    if ( !made ) return { state: "failed", extra: {}, tail: Y("customAgain", { bonus: R.custom.bonus }) };
    const part = step.target ? actor.items.get(step.target) : null, n = customCount(actor, step);
    if ( step.type === "emplacement" ) await actor.update({ "system.emplacement": (actor.system.emplacement ?? 0) + 1 });
    else if ( step.type === "hull" ) { const more = Math.floor(Math.floor(actor.system.abilities.str.value / 2) / 10) * 10; await actor.update({ "system.hp.max": actor.system.hp.max + more, "system.hp.value": actor.system.hp.value + more }); }
    else if ( part && (step.type === "hyperdrive") ) await part.update({ "system.hyperdriveClass": betterDrive(part.system.hyperdriveClass) });
    else if ( part && (step.type === "shields") ) await part.update({ "system.shieldRating": part.system.shieldRating + R.custom.shields, "system.shieldCurrent": part.system.shieldCurrent + R.custom.shields });
    else if ( part && (step.type === "weapon") ) await part.update({ "system.attackBonus": (part.system.attackBonus ?? 0) + R.custom.attack });
    if ( part ) await part.setFlag(ID, "custom", n + 1); else await actor.setFlag(ID, "custom", { ...(actor.getFlag(ID, "custom") ?? {}), [step.type]: n + 1 });
    return { state: "done", extra: {}, tail: "" };
  }
  // (A design finished is a ship built: its designer built it.)
  if ( made && (kind === "design") && crafter ) await markBuilt(actor, crafter);
  return { state: made ? "done" : "failed", extra: {}, tail: "" };
}

/* -------------------------------------------- */
/*  The planning window                         */
/* -------------------------------------------- */

const catalogs = {};
async function loadCatalog(key) {
  if ( catalogs[key] ) return catalogs[key];
  const pack = game.packs.get(`${ID}.${key}`), type = (key === "vehicle-systems") ? "vehicleSystem" : "droidSystem";
  const plain = html => String(html ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const list = (pack ? await pack.getDocuments() : []).map(d => ({ name: d.name, uuid: d.uuid, img: d.img, system: d.system.toObject(), text: plain(d.system.description) }));
  for ( const item of game.items ) if ( item.type === type ) list.push({ name: item.name, uuid: item.uuid, img: item.img, system: item.system.toObject(), text: plain(item.system.description) });
  return catalogs[key] = list.filter(e => e.system.category !== "quirk").sort((a, b) => a.name.localeCompare(b.name));
}

/** Line drawings for the blueprint, one for each kind of thing worked on. Plain shapes, drawn on a 400 by 200 field. */
const artFor = actor => !isVehicle(actor) ? "droid" : (YARD_KIND[actor.system.kind] ?? "speeder");

/** Cargo as a number of tons, from the words it is kept in. Null: it cannot be read. */
export function cargoTons(text) {
  const m = /([\d][\d,.\s]*)\s*(kg|kilograms?|tons?|t\b|metric)/i.exec(String(text ?? ""));
  if ( !m ) return null;
  const n = Number(m[1].replace(/[,\s](?=\d{3})/g, "").replace(/[,\s]/g, ""));
  return Number.isFinite(n) ? (/^k/i.test(m[2]) ? n / 1000 : n) : null;
}
/** Tons as the words a craft keeps its cargo in. */
export const cargoWords = tons => (tons >= 1) ? `${Number(tons.toFixed(1)).toLocaleString("en-US")} tons` : `${Math.round(tons * 1000)} kg`;

/** A length of time kept in words ("2 months"), as days; and days as such words. */
export function spanDays(text) {
  const m = /([\d.]+)\s*(day|week|month|year)/i.exec(String(text ?? ""));
  return m ? Number(m[1]) * ({ day: 1, week: 7, month: 30, year: 365 })[m[2].toLowerCase()] : 0;
}
export function spanWords(days) {
  const say = (n, unit) => `${n} ${unit}${n === 1 ? "" : "s"}`;
  if ( days >= 365 && !(days % 365) ) return say(days / 365, "year");
  if ( days >= 30 && !(days % 30) ) return say(days / 30, "month");
  if ( days >= 7 && !(days % 7) ) return say(days / 7, "week");
  return say(Math.max(1, Math.floor(days)), "day");
}

/** The four things a stock frame can be made worse in, each for more emplacement points. */
export const TRADES = ["crew", "passengers", "cargo", "consumables"];

/**
 * A stock frame as chosen: its numbers with each trade-off applied, and the emplacement points that gives.
 * worse: { crew, passengers, cargo, consumables }, each 0, 25 or 50 (per cent worse).
 */
/** What a frame has of one thing when it is made so much worse in it. */
function tradeValue(f, k, by) {
  if ( k === "crew" ) return Math.ceil(f.crew * (1 + by / 100));
  if ( k === "passengers" ) return Math.floor(f.passengers * (1 - by / 100));
  if ( k === "cargo" ) return (cargoTons(f.cargo) ?? 0) * (1 - by / 100);
  return Math.floor(spanDays(f.consumables) * (1 - by / 100));
}

/**
 * Whether a frame can be made that much worse in one thing: only if it really is worse for it than at the step
 * before. A fighter with no passengers has none to give up.
 */
export function tradeOpen(key, k, by) {
  const f = SAGA.yard.frames[key], steps = [0, 25, 50], at = steps.indexOf(by);
  if ( at <= 0 ) return true;
  return tradeOpen(key, k, steps[at - 1]) && (tradeValue(f, k, by) !== tradeValue(f, k, steps[at - 1]));
}

export function frameData(key, worse = {}) {
  // A choice the frame cannot make counts for nothing.
  const f = SAGA.yard.frames[key], w = k => { const by = Number(worse[k]) || 0; return tradeOpen(key, k, by) ? by : (tradeOpen(key, k, 25) && (by > 25)) ? 25 : 0; }, gain = k => Math.floor(f.points * (SAGA.yard.worsen[w(k)] ?? 0));
  const crew = Math.ceil(f.crew * (1 + w("crew") / 100)), passengers = Math.floor(f.passengers * (1 - w("passengers") / 100));
  const cargo = cargoWords((cargoTons(f.cargo) ?? 0) * (1 - w("cargo") / 100)), consumables = spanWords(spanDays(f.consumables) * (1 - w("consumables") / 100));
  const points = f.points + TRADES.reduce((sum, k) => sum + gain(k), 0);
  return { crew, passengers, cargo, consumables, points, gain,
    system: { kind: f.kind, size: f.size, scale: "starship", abilities: { str: { value: f.str }, dex: { value: f.dex }, int: { value: f.int } }, hp: { value: f.hp, max: f.hp }, damageReduction: f.dr, armor: f.armor,
      speed: { character: f.speed[0], starship: f.speed[1] }, crew, passengers, cargo, consumables, cost: String(f.cost), emplacement: points, escapePods: stockPods(f.kind, crew, passengers) } };
}

const CATS = { vehicle: ["weapon", "engine", "hyperdrive", "shield", "armor", "sensor", "other"], droid: ["locomotion", "processor", "appendage", "accessory"] };

class Yard extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = { classes: ["saga", "saga-workshop-window", "saga-yard"], tag: "div", window: { icon: "fa-solid fa-screwdriver-wrench", resizable: true }, position: { width: 1040, height: 720 } };

  constructor(actor, { onPlan, onFrame = null, project = null }) {
    super({ id: `saga-yard-${actor.id}` });
    this.actor = actor; this.onPlan = onPlan; this.onFrame = onFrame; this.held = project; this.plan = []; this.query = ""; this.cat = "";
    // A design not yet worked on: its frame is still to be chosen, and that is what the window opens on.
    this.view = this.designing ? "frame" : "systems";
  }

  /** Whether this is a new design whose frame may still be changed: nothing of its project is done yet. */
  get designing() { return !!this.actor.getFlag(ID, "frame") && (this.project?.mode === "design") && !(this.project?.steps ?? []).some(s => s.state === "done"); }

  /** The project as it stands now: its crafter, crew and steps may have changed since the window was opened. */
  get project() {
    const W = game.actors.find(a => a.type === "workstation");
    return W?.getFlag(ID, "station")?.projects?.find(p => p.id === this.held?.id) ?? this.held;
  }

  set project(project) { this.held = project; }

  get title() { return Y("title", { name: this.actor.name }); }

  get vehicle() { return isVehicle(this.actor); }

  /** The plan in the order it is worked: what frees emplacement points first, so that what is fitted has them. */
  #order() {
    const first = s => ((s.kind === "vgain") || (s.kind === "vremove") || ((s.kind === "custom") && (s.type === "emplacement"))) ? 0 : 1;
    this.plan = this.plan.map((s, i) => [s, i]).sort((a, b) => (first(a[0]) - first(b[0])) || (a[1] - b[1])).map(x => x[0]);
  }

  /** Every upgrade of a weapon in the plan costs by its weapon and by what is on that already; one whose weapon has left the plan goes too. */
  #refits(leaving) {
    const steps = () => [...(this.project?.steps ?? []).filter(s => s.state !== "done"), ...this.plan], actor = this.actor;
    this.plan = this.plan.filter(s => !s.host || (s.host.startsWith("plan:") ? steps().some(x => `plan:${x.tag}` === s.host) || !!stepHost(this.project ?? {}, s, actor) : (actor.items.has(s.host) && !leaving.has(s.host))));
    const before = {};
    for ( const s of steps() ) {
      if ( !s.host || !s.change ) continue;
      const own = stepHost(this.project ?? {}, s, actor), gun = own?.system ?? steps().find(x => `plan:${x.tag}` === s.host)?.gun;
      const others = [...(own ? refitsOn(own).filter(i => !leaving.has(i.id)).map(i => i.system) : []), ...(before[s.host] ?? [])];
      if ( gun && this.plan.includes(s) ) s.base = refitPrice(s.change, gun.costBase ?? 0, others) * (s.many ?? 1);
      (before[s.host] ??= []).push(s.change);
    }
    return before;
  }

  /** What leaves the craft by the plan: with a weapon, what is on it. */
  #leaving() {
    const ids = new Set(this.plan.filter(x => x.kind.endsWith("remove")).map(x => x.part));
    for ( const id of [...ids] ) { const i = this.actor.items.get(id); if ( i ) for ( const r of refitsOn(i) ) ids.add(r.id); }
    return ids;
  }

  /** The step that fits an upgrade to a weapon aboard or in the plan, once it is chosen which. */
  async #refitStep(e) {
    const leaving = this.#leaving(), planned = this.#refits(leaving), waiting = [...(this.project?.steps ?? []).filter(s => s.state !== "done"), ...this.plan];
    const extra = waiting.filter(s => s.tag && s.gun).map(s => ({ id: `plan:${s.tag}`, name: s.name, system: s.gun, others: [] })), hosts = hostsFor(this.actor, e.system, { extra, leaving, planned });
    const id = await askHost({ name: e.name, system: e.system }, hosts), on = hosts.find(h => h.id === id);
    if ( !on ) return null;
    const many = Math.max(1, on.system.quantity ?? 1) * Math.max(1, on.system.battery ?? 1);
    return { id: foundry.utils.randomID(), kind: "vfit", uuid: e.uuid, name: e.name, ep: (e.system.emplacementPoints ?? 0) * many, base: 0, nonstandard: false, ...(misfit(e.system, this.actor.system.size) ? {} : { smallest: e.system.smallest, largest: e.system.largest }), host: on.id, hostName: on.name, many, change: gist(e.system) };
  }

  /** The project as it would be with this plan added: what each planned step would ask and cost in its turn. */
  #worked() {
    const p = { ...(this.project ?? {}), helpers: this.project?.helpers ?? [], steps: [...(this.project?.steps ?? []), ...this.plan] };
    const crafter = this.project?.crafter ? fromUuidSync(this.project.crafter) : null, W = game.actors.find(a => a.type === "workstation");
    return this.plan.map(s => ({ step: s, need: yardNeed(p, s, this.actor, crafter), price: W ? yardPrice(W, p, s, this.actor, crafter) : 0, no: yardRefusal(p, s, this.actor, crafter) }));
  }

  /** @override */
  async _renderHTML() {
    const actor = this.actor, v = this.vehicle, s = actor.system, list = await loadCatalog(v ? "vehicle-systems" : "droid-systems");
    const worked = this.#worked(), day = SAGA.station.perDay, R = SAGA.yard;
    const leaving = this.#leaving();
    const price = e => v ? baseCost(actor, e.system) : droidPartCost(actor, e.system, e.name);
    const total = worked.reduce((sum, w) => sum + w.price, 0), hours = worked.reduce((sum, w) => sum + (w.need.hours ?? 0), 0), hardest = Math.max(0, ...worked.map(w => w.need.noCheck ? 0 : w.need.dc));
    const station = game.actors.find(a => a.type === "workstation"), maker = this.project?.crafter ? fromUuidSync(this.project.crafter) : null;
    const frameKey = this.designing ? actor.getFlag(ID, "frame").key : "", frameCost = frameKey ? SAGA.yard.frames[frameKey].cost : 0;
    const waiting = (this.project?.steps ?? []).filter(x => (x.state !== "done") && !(frameKey && (x.kind === "buy")));
    const already = waiting.reduce((sum, x) => sum + (YARD.has(x.kind) ? (station ? yardPrice(station, this.project, x, actor, maker) : 0) : (x.price ?? 0)), 0);
    const spent = (this.project?.steps ?? []).reduce((sum, x) => sum + (x.charged ?? 0), 0), whole = frameCost + already + total;
    const days = hours >= day ? `${Math.ceil(hours / day)} ${Y(Math.ceil(hours / day) === 1 ? "day1" : "days")}` : hours ? `${Math.max(1, Math.round(hours))} ${Y(Math.round(hours) <= 1 ? "hour1" : "hours")}` : "–";

    // The rail: a cell for what each system takes of the craft's emplacement points, then what is free, then what is over.
    let rail = "", spec = [];
    if ( v ) {
      const gained = this.plan.filter(x => x.kind === "vgain").reduce((sum, x) => sum + x.n, 0) + this.plan.filter(x => (x.kind === "custom") && (x.type === "emplacement")).length
        + this.plan.filter(x => x.kind === "vremove").reduce((sum, x) => sum + ((actor.items.get(x.part)?.system.stock) ? (x.ep ?? 0) : 0), 0);
      const cap = (s.emplacement ?? 0) + gained;
      const on = systemsOf(actor).filter(i => !i.system.stock && (i.system.emplacementPoints > 0) && !leaving.has(i.id)).map(i => ({ name: i.name, n: i.system.emplacementPoints * countOf(i), cls: "on" }));
      const add = worked.filter(w => w.step.kind === "vfit").map(w => ({ name: w.step.name, n: w.step.ep * ((w.step.nonstandard && !has(this.project?.crafter ? fromUuidSync(this.project.crafter) : null, "starshipDesigner")) ? R.nonstandard.points : 1), cls: "new" }));
      const used = [...on, ...add].reduce((sum, c) => sum + c.n, 0), free = Math.max(0, cap - used), over = Math.max(0, used - cap);
      const cell = c => `<span class="cell ${c.cls}" style="flex:${Math.max(1, c.n)} 1 0" data-tooltip="${escape(c.name)}: ${c.n} EP"><b>${c.n}</b><small>${escape(c.name)}</small></span>`;
      rail = `<div class="rail${over ? " over" : ""}">${[...on, ...add].map(cell).join("")}${free ? `<span class="cell free" style="flex:${free} 1 0"><b>${free}</b><small>${escape(Y("free"))}</small></span>` : ""}</div>
        <p class="railnote">${escape(Y(over ? "railOver" : "railLine", { used, cap, over, days: over * SAGA.emplacementShort.days, dc: over * SAGA.emplacementShort.dc, cost: over * SAGA.emplacementShort.cost }))}</p>`;
      const tons = cargoTons(s.cargo), lost = this.plan.filter(x => (x.kind === "vgain") && (x.how === "cargo")).reduce((sum, x) => sum + x.n, 0) * costMod(actor);
      const gens = systemsOf(actor).filter(i => (i.system.shieldRating > 0) && !leaving.has(i.id)), sr = Math.max(0, ...gens.map(i => i.system.shieldRating));
      const srThen = Math.max(0, ...gens.map(i => i.system.shieldRating + R.custom.shields * this.plan.filter(x => (x.kind === "custom") && (x.type === "shields") && (x.target === i.id)).length), ...this.plan.filter(x => x.kind === "vfit").map(x => list.find(e => e.uuid === x.uuid)?.system.shieldRating ?? 0))
        + (this.plan.some(x => (x.kind === "trait") && (x.trait === "shields")) ? R.trait.shields : 0);
      const drives = i => i.system.hyperdriveClass > 0, best = arr => arr.length ? Math.min(...arr) : 0;
      const hd = best(systemsOf(actor).filter(i => drives(i) && !leaving.has(i.id)).map(i => i.system.hyperdriveClass));
      const hdThen = best([...systemsOf(actor).filter(i => drives(i) && !leaving.has(i.id)).map(i => { let c = i.system.hyperdriveClass; for ( const x of this.plan ) if ( (x.kind === "custom") && (x.type === "hyperdrive") && (x.target === i.id) ) c = betterDrive(c); return c; }), ...this.plan.filter(x => x.kind === "vfit").map(x => list.find(e => e.uuid === x.uuid)?.system.hyperdriveClass ?? 0).filter(Boolean)]);
      const hull = this.plan.filter(x => (x.kind === "custom") && (x.type === "hull")).length * Math.floor(Math.floor(s.abilities.str.value / 2) / 10) * 10;
      const speedUp = this.plan.some(x => (x.kind === "trait") && (x.trait === "speed")), faster = n => n ? n + Math.max(1, Math.floor(n * R.trait.speed)) : 0;
      spec = [[Y("spec.points"), `${usedPoints(actor)} / ${s.emplacement ?? 0}`, `${used} / ${cap}`, over ? "worse" : ""],
        [Y("spec.shields"), sr ? `SR ${sr}` : "–", srThen ? `SR ${srThen}` : "–", ""], [Y("spec.hyperdrive"), hd ? `×${hd}` : "–", hdThen ? `×${hdThen}` : "–", ""],
        [Y("spec.hull"), `${s.hp.max}`, `${s.hp.max + hull}`, ""], [Y("spec.speed"), `${s.speed.starship || s.speed.character}`, `${speedUp ? faster(s.speed.starship || s.speed.character) : (s.speed.starship || s.speed.character)}`, ""],
        [Y("spec.dex"), `${s.abilities.dex.value}`, `${s.abilities.dex.value + (this.plan.some(x => (x.kind === "trait") && (x.trait === "dex")) ? R.trait.ability : 0)}`, ""],
        ...(tons !== null ? [[Y("spec.cargo"), cargoWords(tons), cargoWords(Math.max(0, tons - lost)), lost ? "worse" : ""]] : []),
        ...((s.escapePods > 0) ? [[Y("spec.pods"), `${s.escapePods}`, `${Math.max(0, s.escapePods - podsOf(actor).each * this.plan.filter(x => (x.kind === "vgain") && (x.how === "pods")).reduce((sum, x) => sum + x.n, 0))}`, "worse"]] : [])];
      if ( this.designing ) {
        const fr = actor.getFlag(ID, "frame"), stock = frameData(fr.key, {});
        spec.unshift([Y("trade.crew"), `${stock.crew}`, `${s.crew}`, "worse"], [Y("trade.passengers"), `${stock.passengers}`, `${s.passengers}`, "worse"], [Y("trade.consumables"), stock.consumables, s.consumables, "worse"]);
        // Its points and its cargo are set against the frame as it comes, so that what was given up shows.
        const pts = spec.find(r => r[0] === Y("spec.points")), hold = spec.find(r => r[0] === Y("spec.cargo"));
        if ( pts ) pts[1] = `0 / ${stock.points}`;
        if ( hold ) hold[1] = stock.cargo;
      }
    } else {
      const ab = k => [game.i18n.localize(`SAGA.Ability.${k}`), `${actor._source.system.abilities[k].value}`, `${actor._source.system.abilities[k].value + (this.plan.some(x => (x.kind === "trait") && (x.trait === k)) ? R.trait.ability : 0)}`, ""];
      const count = c => systemsOf(actor).filter(i => (i.system.category === c) && !leaving.has(i.id)).length, plus = c => this.plan.filter(x => (x.kind === "dfit") && (x.category === c)).length;
      spec = [ab("str"), ab("dex"), ab("int"), ...CATS.droid.map(c => [game.i18n.localize(`SAGA.DroidSystem.${c}`), `${systemsOf(actor).filter(i => i.system.category === c).length}`, `${count(c) + plus(c)}`, ""])];
    }
    const specRows = spec.map(([label, was, now, cls]) => `<tr class="${was !== now ? `changed ${cls || "better"}` : ""}"><th>${escape(label)}</th><td>${escape(was)}</td><td class="to">${was !== now ? "→" : ""}</td><td class="now">${was !== now ? escape(now) : ""}</td></tr>`).join("");

    // A design's frame: what it gives up, each choice with the number it comes to and the points it frees.
    let trades = "";
    if ( v && this.designing ) {
      const fr = actor.getFlag(ID, "frame"), worse = fr.worse ?? {};
      const shown = (k, by) => { const d = frameData(fr.key, { [k]: by }); return (k === "crew") ? Y("trade.crewN", { n: d.crew }) : (k === "passengers") ? Y("trade.passengersN", { n: d.passengers }) : d[k]; };
      trades = `<div class="trades"><span class="lbl">${escape(Y("trade.heading"))}</span>${TRADES.map(k => `<div class="trade"><span class="what">${escape(Y(`trade.${k}`))}</span>${[0, 25, 50].map(by => { const pts = Math.floor(SAGA.yard.frames[fr.key].points * (SAGA.yard.worsen[by] ?? 0));
        // (A trade that frees no points is not offered.)
        if ( by && !pts ) return "";
        const open = tradeOpen(fr.key, k, by);
        return `<button type="button" class="${(Number(worse[k]) || 0) === by ? "on" : ""}" data-worse="${k}:${by}" ${open ? "" : "disabled"} ${!open ? `data-tooltip="${escape(Y("trade.cannot"))}"` : (by && !pts) ? `data-tooltip="${escape(Y("trade.nothing"))}"` : ""}>${escape(shown(k, by))}${by ? ` <small>${escape(Y("trade.points", { n: pts }))}</small>` : ""}</button>`; }).join("")}</div>`).join("")}</div>`;
    }
    // What is fitted, as tags on the drawing's side.
    // A Starship Designer's customizations: for a crafter with the feat, and no more than three to a system (or to the hull, or to the points).
    const designer = has(this.project?.crafter ? fromUuidSync(this.project.crafter) : null, "starshipDesigner");
    const customs = (type, target) => (target ? (actor.items.get(target)?.getFlag(ID, "custom") ?? 0) : (actor.getFlag(ID, "custom")?.[type] ?? 0)) + [...(this.project?.steps ?? []).filter(x => x.state !== "done"), ...this.plan].filter(x => (x.kind === "custom") && (x.type === type) && ((x.target ?? "") === target)).length;
    const custom = (type, target = "", name = "") => { const n = customs(type, target), full = n >= R.custom.max;
      return `<button type="button" data-custom="${type}" data-target="${target}" data-name="${escape(name)}" ${(designer && !full) ? "" : "disabled"} data-tooltip="${escape(!designer ? Y("customNeeds") : full ? Y("customMax", { max: R.custom.max }) : Y(`customTip.${type}`))}"><i class="fa-solid fa-star" inert></i>${target ? "" : ` ${escape(Y(`customShort.${type}`))}`} <small>${n}/${R.custom.max}</small></button>`; };
    const fitted = systemsOf(actor).filter(i => i.system.category !== "quirk").map(i => {
      const x = i.system, c = (i.getFlag(ID, "custom") ?? 0) + this.plan.filter(p => (p.kind === "custom") && (p.target === i.id)).length;
      const tools = v ? [x.hyperdriveClass > 0 ? custom("hyperdrive", i.id, i.name) : "", x.shieldRating > 0 ? custom("shields", i.id, i.name) : "", ((x.category === "weapon") && !x.refit) ? custom("weapon", i.id, i.name) : ""].join("") : "";
      return `<li class="${leaving.has(i.id) ? "leaving" : ""}"><span class="n">${escape(i.name)}${hostOf(i) ? ` <small>${escape(hostOf(i).name)}</small>` : ""}${c ? ` <i class="stars" data-tooltip="${escape(Y("customized", { n: c }))}">${"★".repeat(Math.min(3, c))}</i>` : ""}</span>
        <span class="t">${tools}<button type="button" data-remove="${i.id}" ${leaving.has(i.id) ? "disabled" : ""} data-tooltip="${escape(Y("removeTip"))}"><i class="fa-solid fa-minus" inert></i></button></span></li>`;
    }).join("");
    const traits = [...(v ? [...["dex", "shields", "speed"], ...(biotechCraft(actor) ? ["dovinSpeed", "dovinShields", "dovinDamage"] : [])] : ["str", "dex", "int"]), ...(superiorNear(actor) ? R.superior[v ? "vehicle" : "droid"] : [])], hasTrait = !!actor.getFlag(ID, "trait") || this.plan.some(x => x.kind === "trait") || (this.project?.steps ?? []).some(x => x.kind === "trait");
    // More points: cargo given up, and on the largest craft escape pods taken out.
    let more = "";
    if ( v ) {
      const tons = cargoTons(s.cargo), per = costMod(actor), gave = this.plan.filter(x => (x.kind === "vgain") && (x.how === "cargo")).reduce((sum, x) => sum + x.n, 0);
      const podPlan = this.plan.filter(x => (x.kind === "vgain") && (x.how === "pods")).reduce((sum, x) => sum + x.n, 0), pods = (actor.getFlag(ID, "gained")?.pods ?? 0) + podPlan, pod = podsOf(actor);
      const canPods = (pod.had > 0) && (pods < SAGA.yard.pods.max) && ((pod.each * (podPlan + 1)) <= pod.left);
      const canCargo = (tons !== null) && ((tons - (gave + 1) * per) >= 0), big = !!SAGA.yard.workForce[s.size];
      more = `<div class="whole"><span class="lbl">${escape(Y("more"))}</span>
        <button type="button" data-gain="cargo" ${canCargo ? "" : "disabled"} data-tooltip="${escape(Y("cargoTip", { tons: cargoWords(per) }))}"><i class="fa-solid fa-boxes-stacked" inert></i> ${escape(Y("cargo", { tons: cargoWords(per) }))}</button>
        ${big ? `<button type="button" data-gain="pods" ${canPods ? "" : "disabled"} data-tooltip="${escape(pod.had ? Y("podsTip", { left: pod.left, had: pod.had }) : Y("podsNone"))}"><i class="fa-solid fa-life-ring" inert></i> ${escape(Y("pods", { n: pod.each || 0, share: SAGA.yard.pods.share }))}</button>` : ""}
        ${custom("emplacement")}${custom("hull")}</div>`;
    }
    // The shop.
    const cats = CATS[v ? "vehicle" : "droid"], catName = c => v ? game.i18n.localize(`SAGA.VehicleSystem.categories.${c}`) : game.i18n.localize(`SAGA.DroidSystem.${c}`);
    const words = this.query.toLowerCase().split(/\s+/).filter(Boolean);
    const typed = this.query.trim().toLowerCase(), rank = e => { const n = e.name.toLowerCase(); return !typed ? 2 : n.startsWith(typed) ? 0 : n.includes(typed) ? 1 : 2; };
    const found = list.filter(e => (!this.cat || (e.system.category === this.cat)) && words.every(w => `${e.name} ${e.text}`.toLowerCase().includes(w))).sort((a, b) => (rank(a) - rank(b)) || a.name.localeCompare(b.name));
    const selfMore = (!v && maker && (maker.uuid === actor.uuid)) ? R.droid.self : 0;
    const dcOf = e => v ? R.install.dc + (e.system.emplacementPoints ?? 0) : (R.droid[e.system.category] ?? R.droid.accessory).dc + selfMore;
    const wares = found.slice(0, 80).map(e => { const ep = e.system.emplacementPoints ?? 0, cost = price(e), n = this.plan.filter(x => x.uuid === e.uuid).length;
      return `<article class="ware${n ? " in" : ""}"><img src="${escape(e.img || "icons/svg/item-bag.svg")}" alt=""><div class="what"><h4>${escape(e.name)}</h4>
        <p class="meta">${v ? `<span class="pips" data-tooltip="${ep} EP">${ep ? (ep <= 6 ? "■".repeat(ep) : `${ep} EP`) : "□"}</span>` : ""}<span>${escape(catName(e.system.category))}</span><span>DC ${dcOf(e)}</span></p>
        ${e.text ? `<p class="text">${escape(e.text)}</p>` : ""}</div>
        <div class="buy"><span class="price">${(v && (e.system.costTimes > 1)) ? escape(Y("times", { n: e.system.costTimes })) : cost ? `${creditText(cr(cost))}` : escape(e.system.costText || "–")}</span><button type="button" data-add="${escape(e.uuid)}"><i class="fa-solid fa-plus" inert></i> ${escape(Y("add"))}${n ? ` <small>${n}</small>` : ""}</button></div></article>`; }).join("");
    const frames = !this.designing ? "" : Object.entries(SAGA.yard.frames).map(([key, f]) => { const mine = actor.getFlag(ID, "frame")?.key === key;
      return `<article class="ware frame${mine ? " in" : ""}"><div class="what"><h4>${escape(Y(`frame.${key}`))}</h4>
        <p class="meta"><span>${escape(game.i18n.localize(`SAGA.Vehicle.sizes.${f.size}`))}</span><span>${escape(Y("frameLine", { hp: f.hp, speed: f.speed[1], str: f.str, dex: f.dex, int: f.int }))}</span></p>
        <p class="text">${escape(Y("frameCarries", { crew: f.crew, passengers: f.passengers, cargo: f.cargo, consumables: f.consumables }))}</p></div>
        <div class="buy"><span class="price">${creditText(cr(f.cost))}</span><span class="pips">${f.points} EP</span><button type="button" data-frame="${key}" ${mine ? "disabled" : ""}>${escape(Y(mine ? "frameChosen" : "frameChoose"))}</button></div></article>`; }).join("");
    const degree = s.droid?.degree, weaponDegree = !v && R.droid.weaponDegrees.includes(degree);
    const lines = worked.map((w, i) => { const x = w.step;
      return `<li><span class="name">${escape(yardLabel(x))}<small>${w.no ? `<i class="fa-solid fa-triangle-exclamation" inert></i> ${escape(w.no)}` : escape([w.need.noCheck ? "" : `DC ${w.need.dc}`, w.need.hours ? (w.need.hours >= day ? `${Math.ceil(w.need.hours / day)} ${Y(Math.ceil(w.need.hours / day) === 1 ? "day1" : "days")}` : `${Math.max(1, Math.round(w.need.hours * (w.need.hours < 1 ? 60 : 1)))} ${Y(w.need.hours < 1 ? "minutes" : (Math.round(w.need.hours) === 1) ? "hour1" : "hours")}`) : ""].filter(Boolean).join(" · "))}</small></span>
        ${(x.kind === "vfit") ? `<a role="button" tabindex="0" class="mark${x.nonstandard ? " on" : ""}" data-flip="nonstandard" data-i="${i}" data-tooltip="${escape(Y("nonstandardTip", { points: R.nonstandard.points, cost: R.nonstandard.cost }))}">${escape(Y("nonstandard"))}</a>` : ""}
        ${(x.kind === "dfit") && (x.category === "accessory") ? `<a role="button" tabindex="0" class="mark${x.tool ? " on" : ""}" data-flip="tool" data-i="${i}" data-tooltip="${escape(Y("toolTip"))}">${escape(Y("tool"))}</a>` : ""}
        ${(x.kind === "dfit") && weaponDegree && ["accessory", "appendage"].includes(x.category) ? `<a role="button" tabindex="0" class="mark${x.weapon ? " on" : ""}" data-flip="weapon" data-i="${i}" data-tooltip="${escape(Y("weaponTip", { n: R.droid.weapon }))}">${escape(Y("weapon"))}</a>` : ""}
        <span class="price">${w.price ? `${creditText(cr(w.price))}` : ""}</span><a data-unplan="${i}" data-tooltip="${escape(Y("unplan"))}"><i class="fa-solid fa-xmark" inert></i></a></li>`; }).join("");
    const gid = `saga-yard-grid-${actor.id}`;
    return `<div class="saga-workshop yard"><section class="bench">
        <header class="plate"><div class="names">${this.designing ? `<input type="text" class="designname" data-name value="${escape(actor.name)}" aria-label="${escape(Y("designName"))}">` : `<p class="built">${escape(actor.name)}</p>`}<small>${escape([v ? `${game.i18n.localize(`SAGA.Vehicle.kinds.${s.kind}`)} · ${Y("costMod")} ×${costMod(actor)}` : `${Y("degree")} ${degree ?? ""}`, (v ? s.maker : s.droid?.maker) || ""].filter(Boolean).join(" · "))}</small></div>
          <div class="purse"><span>${cr(whole)}</span><small>${escape(Y(frameKey ? "wholeShip" : already ? "wholeProject" : "planCost"))}</small></div></header>
        <div class="stage yardstage"><svg viewBox="0 0 400 200" preserveAspectRatio="xMidYMid meet" aria-hidden="true"><defs><pattern id="${gid}" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M20 0H0V20" class="grid"/></pattern></defs>
          <rect width="400" height="200" fill="url(#${gid})"/><g class="art">${YARD_ART[artFor(actor)]}</g></svg>
          <ul class="fittedtags">${fitted}</ul></div>
        ${rail}
        ${trades}
        <div class="spec"><table><tbody>${specRows}</tbody></table>
          <div class="sums"><div><b>${escape(days)}</b><small>${escape(Y("planTime"))}</small></div><div><b>${hardest ? `DC ${hardest}` : "–"}</b><small>${escape(Y("planHardest"))}</small></div></div></div>
        <div class="whole"><span class="lbl">${escape(Y("whole"))}</span>${traits.map(t => `<button type="button" data-trait="${t}" ${hasTrait ? "disabled" : ""} data-tooltip="${escape(Y("traitTip"))}"><i class="fa-solid fa-wrench" inert></i> ${escape(Y(`trait.${t}`))}</button>`).join("")}</div>
        ${more}</section>
      <section class="shop">${this.designing ? `<div class="views"><button type="button" data-view="frame" class="${this.view === "frame" ? "on" : ""}">${escape(Y("viewFrame"))}</button><button type="button" data-view="systems" class="${this.view === "systems" ? "on" : ""}">${escape(Y("viewSystems"))}</button></div>` : ""}
        ${(this.designing && (this.view === "frame")) ? `<div class="wares"><h3>${escape(Y("viewFrame"))} <small>${Object.keys(SAGA.yard.frames).length}</small></h3>${frames}</div>` : `<div class="filters"><input type="search" name="q" value="${escape(this.query)}" placeholder="${escape(Y("search"))}" autocomplete="off">
          <button type="button" data-cat="" class="${this.cat ? "" : "on"}">${escape(Y("all"))}</button>${cats.map(c => `<button type="button" data-cat="${c}" class="${this.cat === c ? "on" : ""}">${escape(catName(c))}</button>`).join("")}</div>
        <div class="wares"><h3>${escape(Y("catalog"))} <small>${found.length}</small></h3>${wares || `<p class="hint">${escape(Y("none"))}</p>`}</div>`}
        <footer class="till"><ul class="basket">${frameKey ? `<li class="fixed"><span class="name">${escape(Y("frameLineItem", { name: Y(`frame.${frameKey}`) }))}</span><span class="price">${creditText(cr(frameCost))}</span></li>` : ""}${already ? `<li class="fixed"><span class="name">${escape(Y("alreadyLine", { n: waiting.length }))}</span><span class="price">${creditText(cr(already))}</span></li>` : ""}${spent ? `<li class="fixed"><span class="name">${escape(Y("spentLine"))}</span><span class="price">${creditText(cr(spent))}</span></li>` : ""}${lines}</ul>${lines ? "" : `<p class="hint">${escape(Y("emptyPlan"))}</p>`}
          <div class="sum"><span>${escape(Y(frameKey ? "wholeShip" : already ? "wholeProject" : "planCost"))}</span><strong>${creditText(cr(whole))}</strong><small>${escape(days)}</small></div>
          <div class="pay"><button type="button" class="purchase" data-send ${this.plan.length ? "" : "disabled"}><i class="fa-solid fa-clipboard-check" inert></i> ${escape(Y("send"))}</button></div></footer></section></div>`;
  }

  /** @override */
  _replaceHTML(result, content) {
    const scroll = content.querySelector(".wares")?.scrollTop ?? 0;
    content.innerHTML = result;
    const wares = content.querySelector(".wares"); if ( wares ) wares.scrollTop = scroll;
    content.querySelector("[data-name]")?.addEventListener("change", event => { const name = event.target.value.trim(); if ( name ) this.actor.update({ name }); });
    const q = content.querySelector("input[name=q]");
    // Typing narrows the shop where it stands: the box keeps what was typed and where the cursor is.
    q?.addEventListener("input", () => { this.query = q.value; const at = q.selectionStart; this.render().then(() => { const box = this.element.querySelector("input[name=q]"); box?.focus(); box?.setSelectionRange(at, at); }); });
    content.onclick = async event => {
      const at = sel => event.target.closest(sel), v = this.vehicle, actor = this.actor, id = () => foundry.utils.randomID();
      if ( at("[data-add]") ) {
        const e = (await loadCatalog(v ? "vehicle-systems" : "droid-systems")).find(x => x.uuid === at("[data-add]").dataset.add);
        const no = (e && v) ? misfit(e.system, actor.system.size, e.name) : "", sizes = no ? {} : { smallest: e?.system.smallest ?? "", largest: e?.system.largest ?? "" };
        if ( no ) { ui.notifications.warn(no); if ( !game.user.isGM ) return; }
        if ( e && v && isRefit(e.system) ) { const step = await this.#refitStep(e); if ( !step ) return; this.plan.push(step); }
        else if ( e ) this.plan.push(v ? { id: id(), kind: "vfit", uuid: e.uuid, name: e.name, ep: e.system.emplacementPoints ?? 0, base: baseCost(actor, e.system), nonstandard: nonstandardOn(actor, e.system), ...sizes, ...(isHost(e.system) ? { tag: id(), gun: gist(e.system) } : {}) }
          : { id: id(), kind: "dfit", uuid: e.uuid, name: e.name, category: e.system.category, base: droidPartCost(actor, e.system, e.name), tool: false, weapon: false });
      }
      else if ( at("[data-remove]") ) {
        const i = actor.items.get(at("[data-remove]").dataset.remove);
        // What a system takes and is worth is on the system itself (a stock one was given the figures of the listed system it is);
        // a battery is so many of the weapon.
        const like = (v && i) ? (await loadCatalog("vehicle-systems")).find(x => x.name === i.name)?.system : null;
        if ( i && v && isRefit(i.system) ) this.plan.push({ id: id(), kind: "vremove", part: i.id, name: i.name, ep: (i.system.emplacementPoints ?? 0) * countOf(i), worth: systemCost(i) });
        else if ( i ) this.plan.push(v ? { id: id(), kind: "vremove", more: refitsOn(i).reduce((sum, r) => sum + ((r.system.emplacementPoints ?? 0) * countOf(r)), 0), part: i.id, name: i.name, ep: (i.system.emplacementPoints || like?.emplacementPoints || 0) * Math.max(1, i.system.battery ?? 1), worth: baseCost(actor, i.system.costBase ? i.system : (like ?? {})) * Math.max(1, i.system.battery ?? 1) } : { id: id(), kind: "dremove", part: i.id, name: i.name, category: i.system.category });
      }
      else if ( at("[data-trait]") ) { const t = at("[data-trait]").dataset.trait; this.plan.push({ id: id(), kind: "trait", trait: t, name: Y(`trait.${t}`) }); }
      else if ( at("[data-custom]") ) { const b = at("[data-custom]"); this.plan.push({ id: id(), kind: "custom", type: b.dataset.custom, target: b.dataset.target, name: b.dataset.name ? `${Y(`custom.${b.dataset.custom}`)} (${b.dataset.name})` : Y(`custom.${b.dataset.custom}`) }); }
      else if ( at("[data-gain]") ) {
        // One more point each time it is pressed; the same kind of giving up is kept as one line of the plan.
        const how = at("[data-gain]").dataset.gain, had = this.plan.find(x => (x.kind === "vgain") && (x.how === how));
        if ( had ) had.n += 1; else this.plan.push({ id: id(), kind: "vgain", how, n: 1, name: "" });
        for ( const x of this.plan ) if ( x.kind === "vgain" ) x.name = (x.how === "cargo") ? Y("gain.cargo", { n: x.n, tons: cargoWords(x.n * costMod(actor)) }) : Y("gain.pods", { n: x.n, pods: x.n * podsOf(actor).each, share: x.n * SAGA.yard.pods.share });
      }
      else if ( at("[data-flip]") ) { const s = this.plan[Number(at("[data-flip]").dataset.i)], key = at("[data-flip]").dataset.flip; if ( s ) s[key] = !s[key]; }
      else if ( at("[data-unplan]") ) this.plan.splice(Number(at("[data-unplan]").dataset.unplan), 1);
      else if ( at("[data-cat]") ) this.cat = at("[data-cat]").dataset.cat;
      else if ( at("[data-view]") ) this.view = at("[data-view]").dataset.view;
      else if ( at("[data-frame]") || at("[data-worse]") ) {
        // The design is redrawn on the frame chosen, with what it gives up: the craft itself is changed, since it is only a drawing yet.
        const fr = actor.getFlag(ID, "frame") ?? { key: "lightFighter", worse: {} }, key = at("[data-frame]")?.dataset.frame ?? fr.key, worse = { ...(at("[data-frame]") ? {} : fr.worse) };
        if ( at("[data-worse]") ) { const [k, by] = at("[data-worse]").dataset.worse.split(":"); worse[k] = Number(by); }
        const d = frameData(key, worse);
        await actor.update({ system: d.system, [`flags.${ID}.frame`]: { key, worse } });
        // What does not fit the new frame's size or points is seen at once on the rail; the plan is kept.
        for ( const x of this.plan ) if ( (x.kind === "vfit") && !x.host ) { const e = (await loadCatalog("vehicle-systems")).find(c => c.uuid === x.uuid); if ( e ) x.base = baseCost(actor, e.system); }
        await this.onFrame?.(key);
      }
      else if ( at("[data-send]") ) { await this.onPlan?.(this.plan.map(({ id: _, ...s }) => s)); return this.close(); }
      else return;
      this.#order();
      this.#refits(this.#leaving());
      this.render();
    };
  }
}

const open = new Map();

/** Open the window a droid's or a vehicle's work is planned in. onPlan is handed the steps. */
export function openYard(actor, { onPlan, onFrame = null, project = null } = {}) {
  if ( !yardSubject(actor) ) return null;
  let app = open.get(actor.id);
  if ( !app?.rendered ) { app = new Yard(actor, { onPlan, onFrame, project }); open.set(actor.id, app); }
  else if ( project ) Object.assign(app, { onPlan, onFrame, project });
  app.render({ force: true });
  return app;
}
