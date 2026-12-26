/**
 * The workstation: one shared place where things are built and modified.
 *
 * It is an actor of its own type that every player owns, so that anyone can work at it with no GM connected. Its
 * items are the shared loot (and the things being worked on, marked `held`); its `station` flag holds the
 * projects, the salvage, what was finished and the credits owed back to characters whose owner was away.
 *
 * A project is an item and a list of steps: buy it or build it, take parts off, make room, fit parts. The steps
 * are the ones the workshop plans, and what each does to the item is done by the same code as anywhere else
 * (module/upgrades.mjs). Here the check is the crafter's, helped by assistants, and the cost comes out of what
 * was paid into the project: credits and salvage.
 *
 * With the calendar on, a roll stays as made and is decided when the day it takes is over. With it off, a roll
 * is decided at once.
 *
 * The pure parts touch nothing of Foundry and can be tested on their own.
 */

import { addTool } from "./toolbar.mjs";
import { dayWord } from "./calendar.mjs";
import { SAGA } from "./config.mjs";
import { creditText } from "./config.mjs";
import { downtimeOn, stateNow, loadOn, schedule } from "./downtime.mjs";
import { featCovers } from "./upgrades.mjs";
import { fitUpgrade, fitNeed, removeNeed, isMade, roughTime, rollMechanics, settle, afterCard } from "./upgrades.mjs";
import { BUILDABLE, buildNeed, buildDc, materialsCost, pickBuildable } from "./projects.mjs";
import { openWorkshop } from "./workshop.mjs";
import { promptCheck, rollCheck } from "./rolls.mjs";
import { changeCredits } from "./ledger.mjs";
import { logHistory } from "./history.mjs";
import { relay, onRelay } from "./relay.mjs";
import { baseCost, droidPartCost, nonstandardOn } from "./yard.mjs";
import { YARD, yardSubject, isVehicle, yardLabel, yardPrice, yardNeed, yardRefusal, yardSettle, openYard, workForce, costOf, frameData } from "./yard.mjs";
import { droidCost } from "./droid.mjs";
import { pickFrom } from "./picker.mjs";

const ID = "saga-edition";
const HOSTS = ["weapon", "armor", "equipment"];
const LOOT = [...HOSTS, "upgrade", "droidSystem", "vehicleSystem"];
const S = (key, data) => data ? game.i18n.format(`SAGA.Station.${key}`, data) : game.i18n.localize(`SAGA.Station.${key}`);
const escape = text => foundry.utils.escapeHTML(String(text ?? ""));
const cr = n => (Number(n) || 0).toLocaleString("en-US");
const signed = n => `${n < 0 ? "−" : "+"}${Math.abs(n)}`;
const sum = (list, of) => (list ?? []).reduce((total, x) => total + (of(x) || 0), 0);

/** The workstation has nothing of its own but whether there is a tool kit to work with. */
export class WorkstationData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return { toolKit: new foundry.data.fields.BooleanField({ initial: true }) };
  }
}

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/**
 * What the next try at a step takes out of the project. A part costs its price, half of it after a fitting that
 * failed, nothing when a loose part of that name is already at hand. Stripping costs its price each time. Taking
 * a part off costs nothing. Materials are paid for once.
 */
export function nextPrice(step, spare = false) {
  if ( step.state === "done" ) return 0;
  const price = step.price ?? 0;
  if ( step.kind === "remove" ) return 0;
  if ( step.kind === "build" ) return step.charged ? 0 : price;
  if ( step.kind === "fit" ) return (step.state === "failed") ? Math.round(price / 2) : spare ? 0 : price;
  return price;
}

/** Where a project's money stands: what it comes to, what went in, what is used, what is free and what is missing. */
export function totals(p, priceOf = s => nextPrice(s)) {
  const charged = sum(p.steps, s => s.charged), ahead = sum(p.steps, s => priceOf(s));
  const salvage = sum(p.salvage, s => s.value), credits = sum(p.funds, f => f.amount);
  const total = charged + ahead, funded = salvage + credits;
  return { total, charged, salvage, credits, funded, free: funded - charged, toGo: Math.max(0, total - funded) };
}

/** A project with what its rolled checks have used: a try whose result is known, though its day is not over, has had its price. */
export const withRolled = (p, priceOf = s => nextPrice(s)) => ({ ...p, steps: (p.steps ?? []).map(s => (s.roll && !s.roll.plain) ? { ...s, charged: (s.charged ?? 0) + priceOf(s) } : s) });

/** Who gets what back when a project ends. Salvage is used up first, then credits in the order they were paid in. */
export function refunds(p) {
  const t = totals(p);
  let used = Math.max(0, t.charged - t.salvage);
  const back = [];
  for ( const f of p.funds ?? [] ) {
    const take = Math.min(f.amount, used);
    used -= take;
    if ( f.amount > take ) back.push({ actor: f.actor, name: f.name, amount: f.amount - take });
  }
  return back;
}

/**
 * When work of so many hours is over, for a project whose earlier work ends at `busy` ({ day, used }).
 * @returns {{ready: number, busy: object}} ready: the day by which it is decided (once the day before has ended)
 */
export function clock(busy, today, hours, cap = 8, load = () => 0) {
  // (load: the hours of a day already given to other work, on the calendar or on another project.)
  let { day, used } = (busy && (busy.day >= today)) ? busy : { day: today, used: 0 };
  let left = Math.max(0, hours), last = day;
  const taken = d => Math.max(0, Number(load(d)) || 0);
  for ( let guard = 0; (left > 1e-9) && (guard < 4000); guard++ ) {
    const free = cap - used - taken(day);
    if ( free <= 1e-9 ) { day++; used = 0; continue; }
    const take = Math.min(free, left);
    used += take; left -= take; last = day;
    if ( left > 1e-9 ) { day++; used = 0; }
  }
  if ( (used + taken(day)) >= (cap - 1e-9) ) { day++; used = 0; }
  return { ready: last + 1, busy: { day, used: Math.round(used * 100) / 100 } };
}

/** What the assistants add to a check: so much for each who made theirs. */
export function aidOf(step, aid = { dc: 10, bonus: 2 }) {
  return (step.aids ?? []).filter(a => a.total >= aid.dc).length * aid.bonus;
}

/** Hours as words. */
const span = hours => (hours >= 8) ? ((hours / 8 === 1) ? S("day") : S("days", { n: Math.ceil(hours / 8) })) : (hours === 1) ? S("hour") : (hours < 1) ? `${Math.round(hours * 60)} min` : S("hours", { n: hours });

/* -------------------------------------------- */
/*  The record                                  */
/* -------------------------------------------- */

export const station = () => game.actors?.find(a => a.type === "workstation") ?? null;
const blank = () => ({ projects: [], salvage: [], done: [], refunds: [] });
const read = () => ({ ...blank(), ...foundry.utils.deepClone(station()?.getFlag(ID, "station") ?? {}) });

/** One change at a time: the record is read again just before each is written. */
let queue = Promise.resolve();
function change(fn) {
  const run = async () => { const st = read(); const out = await fn(st); await station().setFlag(ID, "station", st); return out; };
  queue = queue.then(run, run);
  return queue;
}
const onProject = (id, fn) => change(st => { const p = st.projects.find(x => x.id === id); return p ? fn(p, st) : null; });

const today = () => stateNow().day ?? 1;
/** The hours of a day a crafter has already given away: to what is on the calendar, and to other projects whose work they rolled for. */
const loadFor = (who, pid) => { const st = stateNow(), others = read().projects.filter(r => (r.id !== pid) && who && (r.crafter === who) && r.busy); return day => (who ? loadOn(st, who, day) : 0) + sum(others.filter(r => r.busy.day >= day), r => (day < r.busy.day) ? SAGA.station.perDay : r.busy.used); };
const say = (text, actor = null) => foundry.documents.ChatMessage.implementation.create({ speaker: actor ? foundry.documents.ChatMessage.implementation.getSpeaker({ actor }) : { alias: S("name") }, content: `<p>${escape(text)}</p>` });
const warn = text => { ui.notifications.warn(text); return null; };
const note = (p, text) => { p.log = [...(p.log ?? []), { day: today(), text }]; };
const me = () => game.user.character?.name ?? game.user.name;

/** A loose part of the workstation's that would do for a step: an upgrade of that name, on nothing and on no project. */
function spareOn(W, step) {
  if ( (step.kind !== "fit") || step.part || (step.state === "done") ) return null;
  const name = String(step.name ?? "").trim().toLowerCase();
  return (W.itemTypes.upgrade ?? []).find(u => !u.system.fittedTo && !u.getFlag(ID, "held") && (u.name.trim().toLowerCase() === name)) ?? null;
}

/** What is fitted to an item. */
/** What a project is about: a droid or a vehicle (by its uuid), or an item the workstation holds. */
const actorOf = p => p?.actor ? fromUuidSync(p.actor) : null;
const subjectOf = (W, p) => p?.actor ? actorOf(p) : W.items.get(p?.item);
const crafterOf = p => p?.crafter ? fromUuidSync(p.crafter) : null;
/** What the next try at a step takes out of the project. */
const priceNow = (W, p, step) => YARD.has(step.kind) ? yardPrice(W, p, step, actorOf(p), crafterOf(p)) : nextPrice(step, !!spareOn(W, step));

const partsOf = item => (item?.parent?.itemTypes?.upgrade ?? []).filter(u => u.system.fittedTo === item.id);

/** Move an item, with what is fitted to it, from where it is to another actor. */
async function move(item, to, flags = {}) {
  const from = item.parent, docs = [item, ...((item.type === "upgrade") ? [] : partsOf(item))];
  const clash = docs.some(d => to.items.has(d.id)), ids = new Map(docs.map(d => [d.id, clash ? foundry.utils.randomID() : d.id]));
  const data = docs.map(d => {
    const o = d.toObject();
    o._id = ids.get(d.id);
    if ( o.system.fittedTo ) o.system.fittedTo = ids.get(o.system.fittedTo) ?? "";
    if ( "container" in o.system ) o.system.container = "";
    const own = { ...(o.flags?.[ID] ?? {}) };
    for ( const key of ["held", "new", "lock", "order"] ) delete own[key];
    o.flags = { ...(o.flags ?? {}), [ID]: (d === item) ? { ...own, ...flags } : own };
    return o;
  });
  const made = await to.createEmbeddedDocuments("Item", data, { keepId: true });
  if ( from ) await from.deleteEmbeddedDocuments("Item", docs.map(d => d.id), { sagaUndone: true });
  return made[0];
}

/** Give a character credits: now if this user may, otherwise left for whoever can when they are next here. */
async function payBack(st, back, why) {
  for ( const b of back ) {
    const actor = await fromUuid(b.actor);
    if ( actor?.isOwner ) await changeCredits(actor, b.amount, why);
    else st.refunds.push({ ...b, why });
  }
}

/** Whether this client is the one to do what has to be done once: the GM's, or with no GM the first player's. */
const mine = () => game.users.activeGM ? game.users.activeGM.isSelf : (game.users.filter(u => u.active).sort((a, b) => a.id.localeCompare(b.id))[0]?.isSelf ?? false);

/** Credits owed to characters this user owns are paid. */
async function claim() {
  const W = station(), list = W?.isOwner ? read().refunds : [];
  if ( !list.length ) return;
  // With a GM here the GM pays them all; with none, each player takes what is owed to their own characters.
  const gm = game.users.activeGM;
  if ( gm && !gm.isSelf ) return;
  const owed = [];
  for ( const r of list ) {
    const actor = await fromUuid(r.actor);
    if ( !actor ) { if ( game.user.isGM ) owed.push({ r }); continue; }
    if ( !actor.isOwner ) continue;
    if ( !game.user.isGM && game.users.some(u => u.active && (u.id < game.user.id) && actor.testUserPermission(u, "OWNER")) ) continue;
    owed.push({ r, actor });
  }
  if ( !owed.length ) return;
  const keys = new Set(owed.map(o => JSON.stringify(o.r)));
  await change(st => { st.refunds = st.refunds.filter(r => !keys.has(JSON.stringify(r))); });
  for ( const o of owed ) if ( o.actor ) await changeCredits(o.actor, o.r.amount, o.r.why);
}

/* -------------------------------------------- */
/*  Starting, changing and ending a project     */
/* -------------------------------------------- */

const asStep = s => ({ id: foundry.utils.randomID(), kind: s.kind ?? "fit", uuid: s.uuid ?? "", name: s.name ?? "", price: s.price ?? 0, slots: s.slots ?? 0, scratch: !!s.scratch, what: s.what ?? "", rough: !!s.rough, part: s.part ?? "", state: "todo", tries: 0, charged: 0, aids: [] });

async function open(item, mode, steps = [], { plan = true } = {}) {
  const about = (item.documentName === "Actor") ? { actor: item.uuid, item: "" } : { item: item.id };
  const p = { id: foundry.utils.randomID(), name: item.name, img: item.img, ...about, mode, by: me(), crafter: "", helpers: [], steps, funds: [], salvage: [], busy: null, log: [], day: today() };
  await item.setFlag(ID, about.actor ? "atStation" : "held", p.id);
  await change(st => { note(p, S("started", { who: p.by, item: p.name })); st.projects.push(p); });
  await say(S("started", { who: p.by, item: p.name }));
  app?.show(p.id);
  if ( plan && (about.actor || HOSTS.includes(item.type)) ) planFor(p.id);
  return p;
}

/**
 * A droid's or a craft's part that someone carries is put on it: that is work like any other fitting, so the part goes to
 * the workstation's shelf and the fitting becomes a step of a project on that droid or craft (its check and its time, for
 * no more credits: the part is there). The GM may fit it at once instead.
 * @param {Actor} actor    The droid or the craft
 * @param {Item} bag       The part as it is carried
 * @param {Item} source    The system it is
 * @returns {Promise<boolean>} true: it went to the workstation (or was called off), and nothing is to be fitted now
 */
export async function partToStation(actor, bag, source) {
  const W = station();
  if ( !W || !yardSubject(actor) || !actor.isOwner ) return false;
  if ( game.user.isGM ) {
    const how = await foundry.applications.api.DialogV2.wait({ window: { title: source.name, icon: "fa-solid fa-screwdriver-wrench" }, rejectClose: false,
      content: `<p>${escape(S("partAsk", { part: source.name, name: actor.name }))}</p>`,
      buttons: [{ action: "station", label: S("partStation"), icon: "fa-solid fa-screwdriver-wrench", default: true }, { action: "now", label: S("partNow"), icon: "fa-solid fa-bolt" }] });
    if ( how === "now" ) return false;
    if ( how !== "station" ) return true;
  }
  const v = isVehicle(actor), s = source.system;
  const step = v ? { kind: "vfit", uuid: source.uuid, name: source.name, ep: s.emplacementPoints ?? 0, base: baseCost(actor, s), nonstandard: nonstandardOn(actor, s) }
    : { kind: "dfit", uuid: source.uuid, name: source.name, category: s.category, base: droidPartCost(actor, s, source.name), tool: false, weapon: false };
  const p = read().projects.find(x => x.actor === actor.uuid) ?? await open(actor, "own", [], { plan: false });
  if ( !p ) return true;
  const data = source.toObject(); delete data._id;
  await W.createEmbeddedDocuments("Item", [data]);
  await onProject(p.id, q => { q.steps.push({ ...step, id: foundry.utils.randomID(), state: "todo", tries: 0, charged: 0, aids: [] }); note(q, S("partPlanned", { who: me(), part: source.name })); });
  const { usePart } = await import("./shop.mjs");
  await usePart(bag);
  ui.notifications.info(S("partSent", { part: source.name, name: actor.name }));
  openWorkstation()?.show?.(p.id);
  return true;
}

/** Start a project on a droid or a vehicle someone has. */
export async function startActor(actor) {
  if ( !station() || !yardSubject(actor) ) return null;
  if ( !actor.isOwner ) return warn(S("notYours", { name: actor.name }));
  if ( read().projects.some(p => p.actor === actor.uuid) ) return warn(S("seated", { name: actor.name }));
  return open(actor, "own");
}

/** Start a project on a thing someone has: it leaves their sheet until the work is done. */
export async function startFrom(item) {
  const W = station();
  if ( !W || !item ) return null;
  if ( !HOSTS.includes(item.type) || item.system.useOnly ) return warn(S("notThis", { name: item.name }));
  if ( item.parent === W ) { if ( item.getFlag(ID, "held") ) return null; await item.update({ [`flags.${ID}.new`]: new foundry.data.operators.ForcedDeletion() }); return open(item, "own"); }
  if ( item.parent && !item.parent.isOwner ) return warn(S("notYours", { name: item.name }));
  if ( !item.parent && !game.user.isGM ) return warn(S("notYours", { name: item.name }));
  const held = item.parent ? await move(item, W) : (await W.createEmbeddedDocuments("Item", [item.toObject()]))[0];
  return open(held, "own");
}

/** Start a project on a thing chosen from the compendiums: built from materials, or bought. */
/** Choose a droid or a vehicle from its compendium. */
async function pickActor(pack, what) {
  const sizeOf = key => game.i18n.localize((SAGA.sizes[key] ?? SAGA.sizes[String(key).replace(/(Frigate|Cruiser|Station)$/, "")])?.label ?? "") || key || "";
  const index = [...(pack ? await pack.getIndex({ fields: ["img", "system.size", "system.kind", "system.cost", "system.cl"] }) : [])];
  const list = index.map(e => {
    const s = e.system ?? {}, kind = (what === "vehicle") && s.kind ? game.i18n.localize(`SAGA.Vehicle.kinds.${s.kind}`) : "";
    const words = [kind, sizeOf(s.size)].filter(Boolean).join(" \u00b7 ");
    return { id: e._id, _id: e._id, name: e.name, img: e.img || "icons/svg/mystery-man.svg", words, cost: (what === "vehicle") && s.cost ? `${String(s.cost).slice(0, 26)}` : "", hay: `${e.name} ${words}`.toLowerCase() };
  });
  return pickFrom(list, { title: S(`make.${what}`), placeholder: S("make.search") });
}

/** Make an actor for a project: here if this user may, otherwise by the GM's client. */
export async function makeActor(data) {
  const token = foundry.utils.randomID();
  delete data._id; delete data.folder;
  data.ownership = { default: 0, [game.user.id]: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER };
  data.flags = { ...(data.flags ?? {}), [ID]: { ...(data.flags?.[ID] ?? {}), ordered: token } };
  if ( game.user.can("ACTOR_CREATE") ) return foundry.documents.Actor.implementation.create(data);
  const id = await relay("stationActor", data, { noGM: "SAGA.Relay.noGMNew" });
  for ( let i = 0; id && (i < 20); i++ ) { const made = game.actors.get(id) ?? game.actors.find(a => a.getFlag(ID, "ordered") === token); if ( made ) return made; await new Promise(r => setTimeout(r, 100)); }
  return null;
}

/** Start a project on a droid or a vehicle out of the compendiums, or on a new starship design. */
async function startYard(what) {
  const D2 = foundry.applications.api.DialogV2, form = (ev, button) => new foundry.applications.ux.FormDataExtended(button.form).object;
  if ( what === "design" ) {
    // A design begins as the smallest frame, unnamed: the frame, what it gives up and its name are all chosen in its window.
    const key = "lightFighter", d = frameData(key, {});
    const actor = await makeActor({ name: S("make.designName"), type: "vehicle", system: d.system, flags: { [ID]: { frame: { key, worse: {} } } } });
    if ( !actor ) return null;
    return open(actor, "design", [{ id: foundry.utils.randomID(), kind: "design", name: "", state: "todo", tries: 0, charged: 0, aids: [] }, { ...asStep({ kind: "buy", name: S(`frame.${key}`), price: SAGA.yard.frames[key].cost }) }]);
  }
  // Which one: found by searching the compendium, never typed from memory.
  const pack = game.packs.get(`${ID}.${(what === "droid") ? "droids" : "vehicles"}`);
  const entry = await pickActor(pack, what);
  if ( !entry ) return null;
  const how = (what !== "droid") ? { how: "buy" } : await D2.wait({ window: { title: entry.name, icon: "fa-solid fa-hammer" }, classes: ["saga", "saga-roll-window"], position: { width: 460 }, rejectClose: false,
    content: `<div class="saga-roll-dialog"><div class="form-group"><label>${escape(S("complexity"))}</label><div class="form-fields"><select name="complexity">${Object.keys(SAGA.build.dc).map(k => `<option value="${k}" ${k === "complex" ? "selected" : ""}>${escape(game.i18n.format(`SAGA.Project.complex.${k}`, { dc: SAGA.build.dc[k] }))}</option>`).join("")}</select></div></div></div>`,
    buttons: [{ action: "buy", label: S("buyIt"), icon: "fa-solid fa-coins", default: true, callback: () => ({ how: "buy" }) }, { action: "build", label: S("buildIt"), icon: "fa-solid fa-hammer", callback: (ev, button) => ({ how: "build", ...form(ev, button) }) }] });
  if ( !how?.how ) return null;
  const source = await pack.getDocument(entry._id), actor = await makeActor(source.toObject());
  if ( !actor ) return null;
  const cost = isVehicle(actor) ? costOf(actor.system.cost) : droidCost(actor.itemTypes.droidSystem.map(i => ({ name: i.name, ...i.system })), actor.system.size).total;
  const first = (how.how === "buy") ? asStep({ kind: "buy", name: actor.name, price: cost })
    : { ...asStep({ kind: "build", name: actor.name, price: cost }), complexity: how.complexity, size: actor.system.size, mods: [], dc: buildDc(how.complexity, []), need: buildNeed(actor.system.size), built: 0, hours: 0 };
  return open(actor, how.how, [first]);
}

export async function startNew() {
  const W = station();
  if ( !W ) return null;
  const what = await foundry.applications.api.DialogV2.wait({ window: { title: S("startTitle"), icon: "fa-solid fa-hammer" }, classes: ["saga", "saga-roll-window"], position: { width: 420 }, rejectClose: false, content: "",
    buttons: [{ action: "item", label: S("make.item"), icon: "fa-solid fa-box", default: true }, { action: "droid", label: S("make.droid"), icon: "fa-solid fa-robot" }, { action: "vehicle", label: S("make.vehicle"), icon: "fa-solid fa-shuttle-space" }, { action: "design", label: S("make.design"), icon: "fa-solid fa-compass-drafting" }] });
  if ( !what ) return null;
  if ( what !== "item" ) return startYard(what);
  return pickBuildable(W, "", async source => {
    if ( !source || !BUILDABLE.includes(source.type) ) return;
    const s = source.system, sizes = Object.keys(SAGA.sizes), size = sizes.includes(s.size) ? s.size : "small", B = k => game.i18n.localize(`SAGA.Project.${k}`), Bf = (k, d) => game.i18n.format(`SAGA.Project.${k}`, d);
    const how = await foundry.applications.api.DialogV2.wait({ window: { title: S("startTitle"), icon: "fa-solid fa-hammer" }, classes: ["saga", "saga-roll-window"], position: { width: 480 }, rejectClose: false,
      content: s.lightsaber ? `<div class="saga-roll-dialog"><p><strong>${escape(source.name)}</strong></p><p>${escape(game.i18n.localize("SAGA.Practice.notHere"))}</p></div>` : `<div class="saga-roll-dialog"><p><strong>${escape(source.name)}</strong></p>
        <div class="form-group"><label>${escape(S("complexity"))}</label><div class="form-fields"><select name="complexity">${Object.keys(SAGA.build.dc).map(k => `<option value="${k}" ${k === "moderate" ? "selected" : ""}>${escape(Bf(`complex.${k}`, { dc: SAGA.build.dc[k] }))}</option>`).join("")}</select></div></div>
        <div class="form-group"><label>${escape(S("size"))}</label><div class="form-fields"><select name="size">${sizes.map(k => `<option value="${k}" ${k === size ? "selected" : ""}>${escape(game.i18n.localize(SAGA.sizes[k].label))} – ${escape(Bf((buildNeed(k) === 1) ? "sizeWorkOne" : "sizeWork", { hp: buildNeed(k) }))}</option>`).join("")}</select></div></div>
        ${Object.keys(SAGA.build.mods).map(k => `<label class="saga-tick"><input type="checkbox" name="mod.${k}"><span>${escape(B(`mod.${k}`))} <small>${signed(SAGA.build.mods[k])}</small></span></label>`).join("")}</div>`,
      buttons: [...(s.lightsaber ? [] : [{ action: "build", label: `${S("buildIt")} · ${S("buildCost", { cost: cr(materialsCost(source.type, s.cost)) })}`, icon: "fa-solid fa-hammer", default: true, callback: (ev, button) => ({ how: "build", ...new foundry.applications.ux.FormDataExtended(button.form).object }) }]),
        { action: "buy", label: `${S("buyIt")} · ${S("buyCost", { cost: cr(s.cost) })}`, icon: "fa-solid fa-coins", callback: () => ({ how: "buy" }) }] });
    if ( !how?.how ) return;
    const data = source.toObject(); delete data._id;
    if ( data.type === "upgrade" ) Object.assign(data.system, { fittedTo: "", scratchBuilt: how.how === "build" });
    const [item] = await W.createEmbeddedDocuments("Item", [data]);
    const mods = Object.keys(SAGA.build.mods).filter(k => how[`mod.${k}`]);
    const first = (how.how === "buy") ? { ...asStep({ kind: "buy", name: source.name, price: s.cost ?? 0 }) }
      : { ...asStep({ kind: "build", name: source.name, price: materialsCost(source.type, s.cost) }), complexity: how.complexity, size: how.size, mods, dc: buildDc(how.complexity, mods), need: buildNeed(how.size), built: 0, hours: 0 };
    return open(item, how.how, [first]);
  });
}

/** Choose what is to be done to a project's item: the workshop, which hands back the steps. */
export function planFor(pid) {
  const W = station(), p = read().projects.find(x => x.id === pid), item = W?.items.get(p?.item), actor = actorOf(p);
  const raw = s => ({ ...s, id: foundry.utils.randomID(), state: "todo", tries: 0, charged: 0, aids: [] });
  // A design's frame changed in its window: the frame to be paid for is the one chosen.
  const onFrame = key => onProject(pid, q => { const b = q.steps.find(s => (s.kind === "buy") && (s.state !== "done")); if ( b ) { b.name = S(`frame.${key}`); b.price = SAGA.yard.frames[key].cost; } });
  if ( actor ) return openYard(actor, { project: p, onFrame, onPlan: steps => onProject(pid, q => { q.steps.push(...steps.map(raw)); note(q, S("planned", { who: me() })); }) });
  if ( !item || !HOSTS.includes(item.type) ) return null;
  return openWorkshop(W, item, { funds: () => { const q = read().projects.find(x => x.id === pid); return q ? totals(q, s => priceNow(W, q, s)).free : 0; }, onPlan: steps => onProject(pid, q => { q.steps.push(...steps.map(asStep)); note(q, S("planned", { who: me() })); }) });
}

/** Take a step off the plan. What it has cost already stays spent; a part it left loose goes to the loot. */
export async function dropStep(pid, sid) {
  const W = station();
  let over = false;
  const part = await onProject(pid, p => {
    const step = p.steps.find(s => s.id === sid);
    if ( !step || (step.state === "done") || step.roll || ["buy", "build"].includes(step.kind) ) return null;
    if ( step.charged ) p.spent = (p.spent ?? 0) + step.charged;
    p.steps = p.steps.filter(s => s.id !== sid);
    note(p, S("planned", { who: me() }));
    over = p.steps.length && p.steps.every(s => s.state === "done");
    return (step.kind === "fit") ? step.part : null;
  });
  if ( part ) await W.items.get(part)?.unsetFlag(ID, "held");
  if ( over ) await close(pid, { finished: true });
}

/** End a project: its item goes to the loot (or is gone, if it was never bought or built) and unused credits go back. */
async function close(pid, { finished }) {
  const W = station();
  let ended = null;
  await change(async st => {
    const p = st.projects.find(x => x.id === pid);
    if ( !p ) return;
    const item = W.items.get(p.item), real = finished || (p.mode === "own") || p.steps.some(s => ["buy", "build"].includes(s.kind) && (s.state === "done"));
    const used = withRolled(p, s => priceNow(W, p, s)), t = totals(used), back = refunds(used);
    await payBack(st, back, S("refund", { item: p.name }));
    for ( const b of back ) note(p, S("refunded", { name: b.name, amount: cr(b.amount) }));
    // Salvage nothing was spent from goes back on the shelf whole.
    if ( !t.charged ) st.salvage.push(...(p.salvage ?? []));
    for ( const u of (W.itemTypes.upgrade ?? []).filter(u => (u.getFlag(ID, "held") === p.id) && !u.system.fittedTo) ) await u.unsetFlag(ID, "held");
    const actor = actorOf(p);
    if ( actor?.isOwner ) { await actor.unsetFlag(ID, "atStation"); if ( !real && (p.mode !== "own") ) await actor.delete(); }
    if ( item && real ) await item.update({ [`flags.${ID}.held`]: new foundry.data.operators.ForcedDeletion(), [`flags.${ID}.new`]: true });
    else if ( item ) await W.deleteEmbeddedDocuments("Item", [item.id, ...partsOf(item).map(u => u.id)], { sagaUndone: true });
    st.projects = st.projects.filter(x => x.id !== pid);
    if ( finished ) st.done.unshift({ id: p.id, name: item?.name ?? actor?.name ?? p.name, img: p.img, who: (await fromUuid(p.crafter))?.name ?? p.by, day: today(), cost: t.charged, log: p.log });
    ended = p;
  });
  if ( ended ) await say(S(!finished ? "cancelled" : ended.actor ? "finishedActor" : "finished", { who: me(), item: ended.name }));
}

export async function cancel(pid) {
  const p = read().projects.find(x => x.id === pid);
  if ( !p ) return;
  const sure = await foundry.applications.api.DialogV2.confirm({ window: { title: p.name }, content: `<p>${escape(S("cancelAsk", { item: p.name }))}</p>`, rejectClose: false });
  if ( sure ) return close(pid, { finished: false });
}

/* -------------------------------------------- */
/*  Crew, credits and salvage                   */
/* -------------------------------------------- */

/** Put a character on a project: the crafter if it has none, otherwise an assistant, who must be trained. */
export async function seat(pid, actor) {
  if ( !actor || !["character", "npc"].includes(actor.type) ) return null;
  if ( !actor.isOwner ) return warn(S("notOwner", { name: actor.name }));
  return onProject(pid, p => {
    if ( (p.crafter === actor.uuid) || p.helpers.includes(actor.uuid) ) return warn(S("seated", { name: actor.name }));
    if ( !p.crafter ) { p.crafter = actor.uuid; return true; }
    if ( !actor.system.skills?.mechanics?.trained ) return warn(S("untrained", { name: actor.name }));
    p.helpers.push(actor.uuid);
    return true;
  });
}

/** Choose who works on a project, out of the characters one may roll for: its crafter, or once it has one an assistant (trained). */
export async function pickSeat(pid) {
  const p = read().projects.find(x => x.id === pid);
  if ( !p ) return null;
  const lead = !p.crafter, taken = new Set([p.crafter, ...p.helpers]);
  const can = game.actors.filter(a => ["character", "npc"].includes(a.type) && a.isOwner && !taken.has(a.uuid) && (lead || a.system.skills?.mechanics?.trained));
  if ( !can.length ) return warn(S(lead ? "nobodyToSeat" : "nobodyToHelp"));
  // (Those the players play first.)
  const got = await pickFrom(can.map(a => ({ id: a.uuid, name: a.name, img: a.img, words: `${game.i18n.localize("SAGA.Skill.mechanics")} ${signed(a.system.skills?.mechanics?.total ?? 0)}`, first: (a.type === "character") && a.hasPlayerOwner })), { title: S(lead ? "crafter" : "assistant") });
  return got ? seat(pid, await fromUuid(got.id)) : null;
}

export async function unseat(pid, uuid) {
  const actor = await fromUuid(uuid);
  if ( actor && !actor.isOwner ) return warn(S("notOwner", { name: actor.name }));
  return onProject(pid, p => { if ( p.crafter === uuid ) p.crafter = ""; p.helpers = p.helpers.filter(h => h !== uuid); });
}

/** Put credits into a project, from a character of one's own. */
export async function chipIn(pid) {
  const W = station(), p = read().projects.find(x => x.id === pid);
  if ( !p ) return;
  const left = totals(p, s => priceNow(W, p, s)).toGo;
  const mineOnly = game.actors.filter(a => (a.type === "character") && a.isOwner && ((a.system.credits ?? 0) > 0) && (game.user.isGM ? a.hasPlayerOwner : true));
  const who = mineOnly.length ? mineOnly : game.actors.filter(a => ["character", "npc"].includes(a.type) && a.isOwner && ((a.system.credits ?? 0) > 0));
  if ( !who.length ) return warn(S("noTaker"));
  const first = who.find(a => a === game.user.character) ?? who[0];
  const picked = await foundry.applications.api.DialogV2.prompt({ window: { title: S("chipTitle", { item: p.name }), icon: "fa-solid fa-coins" }, classes: ["saga", "saga-roll-window"], position: { width: 420 }, rejectClose: false,
    content: `<div class="saga-roll-dialog"><div class="form-group"><label>${escape(S("chipWho"))}</label><div class="form-fields"><select name="who">${who.map(a => `<option value="${a.uuid}" ${a === first ? "selected" : ""}>${escape(S("chipHas", { name: a.name, credits: cr(a.system.credits) }))}</option>`).join("")}</select></div></div>
      <div class="form-group"><label>${escape(S("chipAmount"))}</label><div class="form-fields"><input type="number" name="amount" min="1" step="1" value="${Math.max(0, Math.min(left, first.system.credits ?? 0))}" autofocus></div></div></div>`,
    ok: { label: S("chipIn"), callback: (ev, button) => new foundry.applications.ux.FormDataExtended(button.form).object } });
  const actor = picked?.who ? await fromUuid(picked.who) : null, amount = Math.min(left, Math.floor(Number(picked?.amount) || 0));
  if ( !actor || !(amount > 0) ) return;
  if ( amount > (actor.system.credits ?? 0) ) return warn(game.i18n.format("SAGA.Project.cannotPay", { amount: cr(amount), have: cr(actor.system.credits) }));
  await changeCredits(actor, -amount, S("why", { item: p.name }));
  return onProject(pid, q => { q.funds.push({ actor: actor.uuid, name: actor.name, amount }); note(q, S("chipped", { name: actor.name, amount: cr(amount) })); });
}

/** Put a piece of salvage into a project. What it is worth beyond what is needed is lost. */
export async function useSalvage(pid, sid) {
  const W = station(), st = read(), p = st.projects.find(x => x.id === pid), piece = st.salvage.find(x => x.id === sid);
  if ( !p || !piece ) return;
  // One piece of salvage for a project, and no more.
  if ( (p.salvage ?? []).length ) return warn(S("oneSalvage", { item: p.name }));
  const left = totals(p, s => priceNow(W, p, s)).toGo;
  if ( !(left > 0) ) return warn(S("needsNothing", { item: p.name }));
  const sure = await foundry.applications.api.DialogV2.confirm({ window: { title: p.name }, rejectClose: false,
    content: `<p>${escape(S("useSalvage", { amount: cr(piece.value), item: p.name }))}</p>${(piece.value > left) ? `<p class="hint">${escape(S("salvageOver", { left: cr(left) }))}</p>` : ""}` });
  if ( !sure ) return;
  return change(now => {
    const q = now.projects.find(x => x.id === pid), at = now.salvage.findIndex(x => x.id === sid);
    // What it still needs is worked out again here: something else may have gone in while the question was up.
    const need = q ? totals(q, s => priceNow(W, q, s)).toGo : 0;
    if ( !q || (at < 0) || !(need > 0) || (q.salvage ?? []).length ) return;
    const [got] = now.salvage.splice(at, 1), worth = Math.min(got.value, need);
    q.salvage.push({ ...got, value: worth });
    note(q, S("salvageUsed", { amount: cr(worth) }));
  });
}

/* -------------------------------------------- */
/*  The loot                                    */
/* -------------------------------------------- */

/** What each point of a salvager's check gets out of a thing: nothing unless it is scrap. */
const scrapOf = item => item?.system?.isScrap ? (item.system.scrap ?? 0) : 0;

const lootOf = W => W.items.filter(i => LOOT.includes(i.type) && !i.getFlag(ID, "held") && !((i.type === "upgrade") && i.system.fittedTo));

/** Put something in the shared loot: moved from a character's sheet, copied from anywhere else by the GM. */
export async function addLoot(item) {
  const W = station();
  if ( !W || !item || (item.parent === W) ) return null;
  if ( !LOOT.includes(item.type) ) return warn(S("notThis", { name: item.name }));
  if ( item.parent ? !item.parent.isOwner : !game.user.isGM ) return warn(S("notYours", { name: item.name }));
  if ( !item.parent ) return W.createEmbeddedDocuments("Item", [item.toObject()]);
  const from = item.parent.name;
  await move(item, W);
  return say(S("put", { name: from, item: item.name }));
}

/** Take something out of the loot, for a character of one's own. */
export async function takeLoot(item, actor) {
  if ( !item || !actor?.isOwner || item.getFlag(ID, "held") ) return null;
  const lock = item.getFlag(ID, "lock");
  if ( lock && (lock.user !== game.user.id) && !game.user.isGM ) return warn(S("isLocked", { name: item.name, who: lock.name }));
  const name = item.name;
  await move(item, actor);
  await say(S("took", { name: actor.name, item: name }));
  return null;
}

/** Lock a thing in the loot against being taken or salvaged by anyone else, or unlock it. */
export async function lockLoot(item) {
  const lock = item.getFlag(ID, "lock");
  if ( lock && (lock.user !== game.user.id) && !game.user.isGM ) return warn(S("isLocked", { name: item.name, who: lock.name }));
  return lock ? item.unsetFlag(ID, "lock") : item.setFlag(ID, "lock", { user: game.user.id, name: game.user.name });
}

/** Turn scrap into salvage, from the items here or straight off a sheet: a Perception check by a character with the feat, times what the scrap gives for each point. */
export async function salvageLoot(item) {
  const each = scrapOf(item);
  if ( !item || item.getFlag(ID, "held") ) return;
  if ( !(each > 0) ) return warn(S("notScrap", { name: item.name }));
  if ( item.parent ? !item.parent.isOwner : !game.user.isGM ) return warn(S("notYours", { name: item.name }));
  const lock = item.getFlag(ID, "lock");
  if ( lock ) return warn(S("isLocked", { name: item.name, who: lock.name }));
  const able = game.actors.filter(a => ["character", "npc"].includes(a.type) && a.isOwner && a.system.rules?.has("scavenger"));
  if ( !able.length ) return warn(S("noSalvager"));
  let actor = able.find(a => a === game.user.character) ?? able[0];
  if ( able.length > 1 ) {
    const picked = await foundry.applications.api.DialogV2.prompt({ window: { title: S("salvaging", { item: item.name }) }, classes: ["saga", "saga-roll-window"], position: { width: 380 }, rejectClose: false,
      content: `<div class="saga-roll-dialog"><div class="form-group"><label>${escape(S("salvager"))}</label><div class="form-fields"><select name="who">${able.map(a => `<option value="${a.uuid}" ${a === actor ? "selected" : ""}>${escape(a.name)}</option>`).join("")}</select></div></div></div>`,
      ok: { label: S("salvage"), callback: (ev, button) => new foundry.applications.ux.FormDataExtended(button.form).object } });
    if ( !picked?.who ) return;
    actor = await fromUuid(picked.who);
  }
  const title = S("salvaging", { item: item.name });
  const message = await promptCheck(actor, { mod: actor.system.skills.perception.total, flavor: title, targets: ["skill.perception", "skill.all"],
    use: { take20: false, notice: false, resolve: () => ({ notes: [S("scrapTip", { each })] }) } });
  if ( !message ) return;
  const total = await settle(message, actor, { title, text: t => S("salvageCame", { total: t, worth: cr(Math.max(0, t) * each) }), enough: () => false });
  const worth = Math.max(0, total) * each, name = item.name, img = item.img;
  // (It may have gone while the check stood open. One from a compendium or the world stays where it is.)
  if ( item.parent && !item.parent.items.has(item.id) ) return;
  if ( item.parent ) { const n = item.system.quantity ?? 1; if ( n > 1 ) await item.update({ "system.quantity": n - 1 }); else await item.delete(); }
  await change(st => { st.salvage.push({ id: foundry.utils.randomID(), name, img, value: worth, by: actor.name }); });
  // Scavenging takes an hour: it is the salvager's on the calendar.
  if ( downtimeOn() ) await schedule({ kind: "custom", actor: actor.uuid, ref: { actor: actor.uuid }, label: title, hours: SAGA.station.salvageHours, from: today(), checks: 0, dc: 0, skill: "perception", take10: false, take20: false, shared: false });
  return say(S("salvaged", { name: actor.name, item: name, total, each, worth: cr(worth) }), actor);
}

/* -------------------------------------------- */
/*  The work                                    */
/* -------------------------------------------- */

const labelOf = step => YARD.has(step.kind) ? yardLabel(step) : S(`step.${((step.kind === "strip") && (step.state === "failed")) ? "fix" : step.kind}`, { name: step.name });

/**
 * What a step on an item asks of whoever does it: the check, the working hours, whether it may be taken at 10, and
 * whether helpers share the time out (a modification made by hand).
 */
async function stepNeed(step, quick = false) {
  const kind = step.kind ?? "fit", T = SAGA.upgrades.timeHours;
  if ( quick && ["fit", "remove"].includes(kind) ) { const base = await stepNeed(step); return { ...base, hours: T["1 minute"], quick: true }; }
  if ( kind === "strip" ) return { dc: SAGA.upgrades.strip.dc, hours: (step.state === "failed") ? 1 : SAGA.upgrades.strip.hours, take10: true, shared: false };
  if ( kind === "remove" ) { const r = removeNeed(station()?.items.get(step.part)?.system ?? { slots: step.slots, scratchBuilt: step.scratch }); return { dc: r.dc, hours: T[step.rough ? roughTime(r.time) : r.time] ?? 1, take10: true, take20: !step.rough, shared: false }; }
  const s = (await fromUuid(step.uuid))?.system ?? {};
  const need = fitNeed({ slots: step.slots, scratchBuilt: step.scratch, fitDc: s.fitDc, fitDaysPer: s.fitDaysPer, fitTime: s.fitTime }, step.price);
  // (Only those with Tech Specialist may assist an advanced modification.)
  return { dc: need.dc, hours: need.days ? need.days * SAGA.station.perDay : (T[need.time] ?? 1), take10: !isMade(s), shared: isMade(s), helperRule: (s.needsRule === SAGA.yard.superior.rule) ? SAGA.yard.superior.helperRule : "" };
}

/** Whether its crafter may swap a part on this item in a minute: a lightsaber they made, and the rule for it (Quick Modification). */
export const quickOn = (item, crafter) => !!(item?.system?.lightsaber && crafter && (item.system.madeBy === crafter.uuid) && crafter.system?.rules?.has("quickModification"));

/** What the next step asks: the check, the hours, whether it may be taken at 10. Null: it is bought, not worked. */
async function needOf(p, step, item) {
  if ( YARD.has(step.kind) ) return yardNeed(p, step, actorOf(p), crafterOf(p));
  if ( ["buy", "enlarge"].includes(step.kind) ) return null;
  if ( step.kind === "build" ) return { dc: step.dc, hours: 1, take10: true, shared: false };
  const need = await stepNeed(step, quickOn(item, crafterOf(p)));
  if ( ((step.kind ?? "fit") !== "fit") || !item?.system.signature ) return need;
  // On a signature device: taken at 10 if wished, and harder when it is the second.
  const { signatureNeed } = await import("./techtraits.mjs"), sig = signatureNeed((await fromUuid(step.uuid))?.system ?? {}, need.dc, { signature: true, others: station().items.filter(i => (i.type === "upgrade") && (i.system.fittedTo === item.id)).map(i => i.system) });
  return { ...need, dc: sig.dc, take10: need.take10 || sig.take10 };
}

/** The helpers of a project who count for a step: all of them, or those who have what the work asks of a helper (Superior Tech: Tech Specialist). */
export const helpersFor = (helpers, need, has = uuid => !!fromUuidSync(uuid)?.system?.rules?.has(need.helperRule)) => need?.helperRule ? [...(helpers ?? [])].filter(has) : [...(helpers ?? [])];

/** An assistant's check for the step in hand. */
export async function assist(pid, uuid) {
  const p = read().projects.find(x => x.id === pid), step = p?.steps.find(s => s.state !== "done"), helper = await fromUuid(uuid);
  if ( !step || !helper || (step.aids ?? []).some(a => a.who === uuid) ) return;
  if ( !helper.isOwner ) return warn(S("notOwner", { name: helper.name }));
  // Work that only some may assist: a player is refused, the GM is told and may go on.
  const asked = (await needOf(p, step, station().items.get(p.item)))?.helperRule;
  if ( asked && !helper.system.rules?.has(asked) ) { warn(S("helperNeeds", { name: helper.name, rule: game.i18n.localize(`SAGA.Rule.${asked}`).split(":")[0] })); if ( !game.user.isGM ) return; }
  const message = await rollMechanics(helper, S("assisting", { step: `${labelOf(step)} (${p.name})` }), { take10: true, take20: false, dc: SAGA.downtime.aid.dc });
  if ( !message ) return;
  const total = afterCard(message, helper);
  return onProject(pid, q => { const s = q.steps.find(x => x.id === step.id); if ( s && (s.state !== "done") ) s.aids = [...(s.aids ?? []), { who: uuid, name: helper.name, total, msg: message.id }]; });
}

/** The hours of a building day on a card: a check for each, against the DC. */
export function hoursCard(title, dice, mod, dc, aid = 0) {
  const all = dice.map(d => ({ d, total: d + mod + aid }));
  return `<div class="saga-receipt saga-hours"><p class="head"><strong>${escape(title)}</strong></p><ul>${all.map((h, i) => `<li><span>${escape(S("hourLine", { n: i + 1, die: h.d, mod: signed(mod), aid: aid ? ` ${signed(aid)}` : "" }))}</span><span><b>${h.total}</b> ${escape(S((h.total >= dc) ? "hourMade" : "hourFailed"))}</span></li>`).join("")}</ul>
    <p class="foot">${escape(S("hoursMade", { made: all.filter(h => h.total >= dc).length, n: all.length, dc }))}</p></div>`;
}

/** The crafter's try at the step in hand. */
export async function work(pid, { take10 = false, take20 = false } = {}) {
  const W = station(), p = read().projects.find(x => x.id === pid), step = p?.steps.find(s => s.state !== "done");
  if ( !step || step.roll ) return;
  const item = W.items.get(p.item), kind = step.kind;
  const price = priceNow(W, p, step), t = totals(p, s => priceNow(W, p, s));
  if ( price > t.free ) return warn(S("short", { step: labelOf(step), price: cr(price), free: cr(Math.max(0, t.free)) }));
  const need = await needOf(p, step, item);
  if ( !need ) return settleStep(pid, step.id, true, {});
  // Work with no check to it (a system taken off a vehicle): it only takes its time.
  if ( need.noCheck ) {
    const no = yardRefusal(p, step, actorOf(p), crafterOf(p));
    if ( no ) return warn(no);
    if ( !downtimeOn() || !need.hours ) return settleStep(pid, step.id, true, { who: me(), plain: true });
    return onProject(pid, q => { const s = q.steps.find(x => x.id === step.id); if ( !s || s.roll ) return; const c = clock(q.busy, today(), need.hours, SAGA.station.perDay, loadFor(q.crafter, q.id)); s.roll = { total: 0, dc: 0, by: "", who: me(), ready: c.ready, plain: true }; q.busy = c.busy; });
  }
  const crafter = p.crafter ? await fromUuid(p.crafter) : null;
  if ( !crafter ) return warn(S("noCrafter"));
  if ( !crafter.isOwner ) return warn(S("notOwner", { name: crafter.name }));
  if ( SAGA.station.kit.includes(kind) && !W.system.toolKit ) return warn(S("noKit"));
  if ( item?.system.broken && !((kind === "strip") && (step.state === "failed")) ) return warn(S("fixFirst", { item: item.name }));
  if ( kind === "fit" ) {
    const source = await fromUuid(step.uuid);
    if ( !source ) return warn(S("partGone", { name: step.name }));
    const rule = source.system.needsRule;
    if ( rule && !crafter.system.rules?.has(rule) ) return warn(S("needsFeat", { name: step.name, rule: game.i18n.localize(`SAGA.Rule.${rule}`) }));
    // A feat taken for one kind of gear does that kind only: a player is refused, the GM is told.
    if ( rule && item && !featCovers(crafter.itemTypes?.feat, rule, item.type) ) { ui.notifications.warn(game.i18n.format("SAGA.Upgrade.wrongGear", { name: step.name, rule: game.i18n.localize(`SAGA.Rule.${rule}`), kind: game.i18n.localize(`SAGA.Item.gearKind.${item.type}`) })); if ( !game.user.isGM ) return null; }
  }
  if ( YARD.has(kind) ) { const no = yardRefusal(p, step, actorOf(p), crafter); if ( no ) return warn(no); }
  if ( take10 && !need.take10 ) return;
  // Taking 20 is for work whose failure costs nothing (a part taken off with care): twenty times as long.
  if ( take20 && !need.take20 ) return;
  if ( take20 ) need.hours *= SAGA.station.take20Times;
  // A second check that goes with the Mechanics one (a droid's processor): made first, and both must be made.
  let also = true;
  for ( const key of (need.skills ?? []).filter(k => k !== "mechanics") ) {
    const sk = crafter.system.skills[key], flavor = `${labelOf(step)} (${p.name})`;
    const m = take10 ? await rollCheck(crafter, { mod: sk.total, flavor, targets: [`skill.${key}`, "skill.all"], choices: { mode: "take10", dc: { value: need.dc, label: S("against", { dc: need.dc }) } } })
      : await promptCheck(crafter, { mod: sk.total, flavor, targets: [`skill.${key}`, "skill.all"], untrained: !sk.trained, use: { take10: false, take20: false, notice: false, resolve: () => ({ dc: { value: need.dc, label: S("against", { dc: need.dc }) }, notes: [] }) } });
    if ( !m ) return;
    also = also && (afterCard(m, crafter) >= need.dc);
  }
  // (A thing being built is named in its step already.)
  const title = labelOf(step).includes(p.name) ? labelOf(step) : `${labelOf(step)} (${p.name})`, skill = crafter.system.skills.mechanics, tracked = downtimeOn();
  // Building with the calendar: the hours left of a working day are rolled at once.
  if ( (kind === "build") && tracked ) {
    // No more hours than could be needed: each that makes its check builds at least one.
    const cap = SAGA.station.perDay, from = (p.busy && (p.busy.day >= today())) ? p.busy.used : 0, n = Math.max(1, Math.min(cap - from, step.need - (step.built ?? 0)));
    const roll = take10 ? null : await new foundry.dice.Roll(`${n}d20`).evaluate();
    const totals_ = take10 ? Array(n).fill(10 + skill.total) : roll.dice[0].results.map(r => r.result + skill.total);
    if ( roll ) await foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor: crafter }), rolls: [roll], sound: CONFIG.sounds.dice,
      content: hoursCard(title, roll.dice[0].results.map(r => r.result), skill.total, need.dc, aidOf(step, SAGA.downtime.aid)) });
    return onProject(pid, q => { const s = q.steps.find(x => x.id === step.id); if ( !s || s.roll ) return; const c = clock(q.busy, today(), n, cap, loadFor(q.crafter, q.id)); s.roll = { totals: totals_, dc: need.dc, by: crafter.uuid, who: crafter.name, ready: c.ready }; q.busy = c.busy; });
  }
  const message = (take10 || take20) ? await rollCheck(crafter, { mod: skill.total, flavor: title, targets: ["skill.mechanics", "skill.all"], choices: { mode: take20 ? "take20" : "take10", dc: { value: need.dc, label: S("against", { dc: need.dc }) } } })
    : await rollMechanics(crafter, title, { take10: false, take20: false, dc: need.dc });
  if ( !message ) return;
  if ( tracked ) {
    const hours = need.shared ? Math.ceil(need.hours / (1 + helpersFor(p.helpers, need).length)) : need.hours;
    return onProject(pid, q => { const s = q.steps.find(x => x.id === step.id); if ( !s || s.roll ) return; const c = clock(q.busy, today(), hours, SAGA.station.perDay, loadFor(q.crafter, q.id)); s.roll = { total: afterCard(message, crafter), msg: message.id, dc: need.dc, by: crafter.uuid, who: crafter.name, ready: c.ready, also }; q.busy = c.busy; });
  }
  const aid = aidOf(read().projects.find(x => x.id === pid)?.steps.find(s => s.id === step.id) ?? step, SAGA.downtime.aid);
  const total = (take10 || take20) ? afterCard(message, crafter) : await settle(message, crafter, { title, text: now => S("shortBy", { total: now + aid, dc: need.dc, by: need.dc - now - aid }), enough: now => (now + aid) >= need.dc });
  return settleStep(pid, step.id, also && ((total + aid) >= need.dc), { total, aid, dc: need.dc, who: crafter.name, crafter });
}

/** What a step's check does to the item and to the project. */
async function settleStep(pid, sid, made, { total = 0, aid = 0, dc = 0, who = "", crafter = null, many = null, plain = false } = {}) {
  const W = station(), p = read().projects.find(x => x.id === pid), step = p?.steps.find(s => s.id === sid);
  if ( !step || (step.state === "done") ) return;
  const item = W.items.get(p.item), kind = step.kind, spare = spareOn(W, step), price = priceNow(W, p, step);
  let state = made ? "done" : "failed", extra = {}, tail = "", key = made ? "ok" : "fail";
  if ( YARD.has(kind) ) {
    const out = await yardSettle(W, p, step, actorOf(p), made, { total: total + aid, dc, crafter });
    state = out.state; extra = out.extra; tail = out.tail ? ` ${out.tail}` : "";
    if ( ["vremove", "vgain"].includes(kind) ) plain = true;
  }
  else if ( kind === "remove" ) {
    const part = W.items.get(step.part);
    if ( part && (part.system.fittedTo === item?.id) ) {
      await fitUpgrade(W, part, "", { quiet: true, rough: !!step.rough, decided: made });
      const still = W.items.get(step.part);
      state = (!still || !still.system.fittedTo) ? "done" : "failed";
      // Off the item it is a spare part, in the loot.
      if ( still && !still.system.fittedTo ) await still.unsetFlag(ID, "held");
    } else state = "done";
  }
  else if ( kind === "strip" ) {
    const what = (step.state === "failed") ? (item.system.pendingStrip || step.what) : step.what;
    if ( made ) { await item.update({ "system.broken": false, "system.pendingStrip": "", "system.stripped": [...(item.system.stripped ?? []), what] }); await logHistory(item, game.i18n.format("SAGA.Upgrade.log.stripped", { what: game.i18n.localize(`SAGA.Upgrade.strip.${what}`) }), { who }); }
    else await item.update({ "system.broken": true, "system.pendingStrip": what });
  }
  else if ( kind === "enlarge" ) await item.update({ "system.enlarged": true });
  else if ( kind === "fit" ) {
    const source = await fromUuid(step.uuid);
    let doc = step.part ? W.items.get(step.part) : spare;
    const created = !doc;
    if ( !doc ) {
      if ( !source ) return warn(S("partGone", { name: step.name }));
      const data = source.toObject();
      Object.assign(data.system, { fittedTo: "", cost: step.price, costShare: 0, costMin: 0, costText: "", scratchBuilt: !!step.scratch || !!source.system.scratchBuilt });
      [doc] = await W.createEmbeddedDocuments("Item", [data]);
    }
    await doc.setFlag(ID, "held", p.id);
    if ( made ) {
      await fitUpgrade(W, doc, item.id, { byHand: true, quiet: true });
      // It does not go on this item after all: nothing was tried, nothing is spent.
      if ( W.items.get(doc.id)?.system.fittedTo !== item.id ) { if ( created ) await W.items.get(doc.id)?.delete({ sagaUndone: true }); else await W.items.get(doc.id)?.unsetFlag(ID, "held"); return; }
      await logHistory(item, game.i18n.format("SAGA.Order.log.fitted", { name: step.name, who }), { who });
      extra = { part: "" };
    } else {
      const lost = !!(source ?? doc).system.failLoses;
      if ( lost ) { await W.items.get(doc.id)?.delete({ sagaUndone: true }); state = "todo"; tail = S("did.lost"); }
      extra = { part: lost ? "" : doc.id };
    }
  }
  else if ( kind === "build" ) {
    // Each hour that made its check builds a die of the work.
    const wins = many ? many.filter(x => (x + aid) >= dc).length : (made ? 1 : 0), hours = many ? many.length : 1;
    let built = 0;
    if ( wins ) { const roll = await new foundry.dice.Roll(`${wins}${SAGA.build.die.replace(/^1/, "")}`).evaluate(); await roll.toMessage({ speaker: crafter ? foundry.documents.ChatMessage.implementation.getSpeaker({ actor: crafter }) : { alias: S("name") }, flavor: escape(labelOf(step)) }); built = roll.total; }
    const now = Math.min(step.need, (step.built ?? 0) + built);
    built = now - (step.built ?? 0);
    state = (now >= step.need) ? "done" : "todo";
    extra = { built: now, hours: (step.hours ?? 0) + hours };
    // Finished: whoever built it is its maker.
    const maker = crafter ?? (p.crafter ? await fromUuid(p.crafter) : null);
    if ( (state === "done") && item && maker && ("madeBy" in (item.system ?? {})) ) await item.update({ "system.madeBy": maker.uuid, "system.madeByName": maker.name });
    // (A droid or a craft built here: the same, in its own fields.)
    if ( (state === "done") && maker && actorOf(p) ) await (await import("./yard.mjs")).markBuilt(actorOf(p), maker);
    key = built ? "built" : "noWork";
    tail = built ? "" : "";
    if ( many ) total = `${wins}/${hours}`;
    extra.n = built;
  }
  else if ( kind === "buy" ) key = "bought";
  const shown = aid ? S("did.aid", { total, aid }) : total;
  const text = plain ? S("did.plain", { step: labelOf(step) }) : ((kind === "buy") || (kind === "enlarge")) ? S("did.bought", { step: labelOf(step) }) : S(`did.${key}`, { who, step: labelOf(step), total: shown, dc, n: extra.n ?? 0 }) + tail;
  delete extra.n;
  const over = await onProject(pid, q => {
    const s = q.steps.find(x => x.id === sid);
    if ( !s ) return false;
    Object.assign(s, extra, { state, tries: (s.tries ?? 0) + 1, charged: (s.charged ?? 0) + price, aids: [] });
    delete s.roll;
    note(q, text);
    return q.steps.length && q.steps.every(x => x.state === "done");
  });
  await say(`${p.name}: ${text}`, crafter);
  if ( over ) await close(pid, { finished: true });
}

/** With the calendar: rolls whose day is over are decided. Done once, by the GM's client or the first player's. */
export async function settleDue() {
  const W = station();
  if ( !W?.isOwner || !downtimeOn() || !mine() ) return;
  const day = today();
  for ( const p of read().projects ) for ( const step of p.steps ) {
    const r = step.roll;
    if ( !r || (r.ready > day) ) continue;
    const crafter = await fromUuid(r.by), aid = aidOf(step, SAGA.downtime.aid);
    if ( r.totals ) { await settleStep(p.id, step.id, true, { aid, dc: r.dc, who: r.who, crafter, many: r.totals }); continue; }
    const message = game.messages.get(r.msg), total = (message && crafter) ? afterCard(message, crafter) : r.total;
    await settleStep(p.id, step.id, (r.also !== false) && ((total + aid) >= r.dc), { total, aid, dc: r.dc, who: r.who, crafter, plain: !!r.plain });
  }
}

/* -------------------------------------------- */
/*  The window                                  */
/* -------------------------------------------- */

class Workstation extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = { id: "saga-workstation", classes: ["saga", "saga-station"], tag: "div", window: { icon: "fa-solid fa-screwdriver-wrench", resizable: true }, position: { width: 860, height: 640 } };

  constructor() { super(); this.at = ""; this.tab = "projects"; this.logOpen = false; }

  get title() { return S("title"); }

  show(id) { this.at = id; this.tab = "projects"; if ( this.rendered ) this.render(); }

  async #project(W, p, st) {
    const item = subjectOf(W, p), t = totals(p, s => priceNow(W, p, s)), next = p.steps.find(s => s.state !== "done"), tracked = downtimeOn();
    const crafter = p.crafter ? await fromUuid(p.crafter) : null, mod = crafter?.system.skills?.mechanics?.total ?? 0;
    const need = next ? await needOf(p, next, item) : null;
    const lines = [];
    for ( const step of p.steps ) {
      const label = escape(labelOf(step));
      if ( step.state === "done" ) { lines.push(`<li class="done"><i class="mark ok" inert></i><span>${label}</span></li>`); continue; }
      if ( step !== next ) { lines.push(`<li class="later"><i class="mark" inert></i><span>${label}</span>${["buy", "build"].includes(step.kind) ? "" : `<a role="button" tabindex="0" data-drop-step="${step.id}" data-tooltip="${escape(S("dropStep"))}" aria-label="${escape(S("dropStep"))}"><i class="fa-solid fa-xmark" inert></i></a>`}</li>`); continue; }
      const price = priceNow(W, p, step);
      const sub = [!need || need.noCheck ? S("bought") : ((need.skills ?? []).length > 1) ? S("dcTwo", { dc: need.dc }) : S("dc", { dc: need.dc }), (step.kind === "build") ? `${S("work", { built: step.built ?? 0, need: step.need })} · ${S("eachHour")}` : (need && need.hours) ? span(need.shared ? Math.ceil(need.hours / (1 + p.helpers.length)) : need.hours) : "", price ? `${creditText(cr(price))}` : ""].filter(Boolean).join(" · ");
      const cap = SAGA.station.perDay, left = Math.max(1, Math.min((p.busy && (p.busy.day >= today())) ? cap - p.busy.used : cap, (step.need ?? cap) - (step.built ?? 0)));
      const buttons = step.roll ? "" : !need ? `<button type="button" class="primary" data-work>${escape(S("pay"))}</button>` : need.noCheck ? `<button type="button" class="primary" data-work>${escape(S("go"))}</button>`
        : `${need.take10 ? `<button type="button" data-work="10">${escape(S("take10"))}</button>` : ""}${need.take20 ? `<button type="button" data-work="20" data-tooltip="${escape(S("take20Tip", { time: span(need.hours * SAGA.station.take20Times) }))}">${escape(S("take20"))}</button>` : ""}<button type="button" class="primary" data-work>${escape(((step.kind === "build") && tracked) ? S("workDay", { n: left, mod: signed(mod) }) : S("roll", { mod: signed(mod) }))}</button>`;
      const rule = (step.kind === "fit") ? (await fromUuid(step.uuid))?.system.needsRule : "";
      const warnings = [YARD.has(step.kind) ? yardRefusal(p, step, actorOf(p), crafter) : "", (rule && crafter && !crafter.system.rules?.has(rule)) ? S("needsFeat", { name: step.name, rule: game.i18n.localize(`SAGA.Rule.${rule}`) }) : "", (price > t.free) ? S("short", { step: labelOf(step), price: cr(price), free: cr(Math.max(0, t.free)) }) : "", (need && !need.noCheck && !crafter) ? S("noCrafter") : "", (SAGA.station.kit.includes(step.kind) && !W.system.toolKit) ? S("noKit") : ""].filter(Boolean);
      lines.push(`<li class="now"><div class="what"><strong>${label}</strong><small>${escape(sub)}</small>
        ${step.roll ? `<small class="wait">${escape(step.roll.totals ? S("waitingMany", { n: step.roll.totals.length, day: dayWord(step.roll.ready - 1) }) : step.roll.plain ? S("waitingPlain", { day: dayWord(step.roll.ready - 1) }) : S("waiting", { total: step.roll.total, day: dayWord(step.roll.ready - 1) }))}</small>` : ""}
        ${warnings.map(w => `<small class="warn"><i class="fa-solid fa-triangle-exclamation" inert></i> ${escape(w)}</small>`).join("")}</div>
        <div class="go">${buttons}${["buy", "build"].includes(step.kind) || step.roll ? "" : `<a role="button" tabindex="0" data-drop-step="${step.id}" data-tooltip="${escape(S("dropStep"))}" aria-label="${escape(S("dropStep"))}"><i class="fa-solid fa-xmark" inert></i></a>`}</div></li>`);
    }
    // The crew: the crafter, then whoever assists.
    const face = async (uuid, lead) => {
      const a = await fromUuid(uuid);
      if ( !a ) return "";
      const aidRow = (next?.aids ?? []).find(x => x.who === uuid), ok = aidRow && (aidRow.total >= SAGA.downtime.aid.dc);
      const badge = lead ? `<b class="num">${signed(a.system.skills?.mechanics?.total ?? 0)}</b>` : aidRow ? `<b class="${ok ? "ok" : "no"}">${escape(ok ? S("helped", { bonus: SAGA.downtime.aid.bonus }) : S("noHelp"))}</b>` : `<b>${escape(S("assist"))}</b>`;
      const tip = lead ? S("crafterTip", { name: a.name, mod: signed(a.system.skills?.mechanics?.total ?? 0) }) : aidRow ? S("helperDone", { name: a.name, total: aidRow.total }) : S("helperTip", { name: a.name, dc: SAGA.downtime.aid.dc });
      return `<a role="button" tabindex="0" class="face${lead ? " lead" : ""}" data-face="${escape(uuid)}" ${lead ? "" : "data-helper"} data-tooltip="${escape(tip)}" aria-label="${escape(tip)}"><img src="${escape(a.img)}" alt="">${badge}</a>`;
    };
    const crew = `${crafter ? await face(p.crafter, true) : `<a role="button" tabindex="0" class="face empty" data-seat data-tooltip="${escape(S("dropCrafter"))}" aria-label="${escape(S("dropCrafter"))}"><i class="fa-solid fa-plus" inert></i><b>${escape(S("crafter"))}</b></a>`}
      ${(await Promise.all(p.helpers.map(h => face(h, false)))).join("")}${crafter ? `<a role="button" tabindex="0" class="face empty" data-seat data-tooltip="${escape(S("dropHelper"))}" aria-label="${escape(S("dropHelper"))}"><i class="fa-solid fa-plus" inert></i></a>` : ""}`;
    // Paid: salvage, then credits, against what it all comes to.
    const pct = n => t.total ? Math.min(100, Math.round(100 * n / t.total)) : 0;
    const tip = [...(p.funds ?? []).map(f => S("tipCredits", { name: f.name, amount: cr(f.amount) })), ...(p.salvage ?? []).map(s => S("tipSalvage", { name: s.name, amount: cr(s.value) }))].map(escape).join("<br>") || escape(S("tipNone"));
    // When it would be ready, if every check is made.
    let when = "";
    if ( tracked && next ) {
      let busy = p.busy, ready = 0, about = false;
      for ( const step of p.steps.filter(s => s.state !== "done") ) {
        if ( step.roll ) { ready = Math.max(ready, step.roll.ready); continue; }
        const n = await needOf(p, step, item);
        if ( !n ) continue;
        const hours = (step.kind === "build") ? Math.ceil(Math.max(0, step.need - (step.built ?? 0)) / SAGA.station.buildAverage) : n.shared ? Math.ceil(n.hours / (1 + helpersFor(p.helpers, n).length)) : n.hours;
        if ( step.kind === "build" ) about = true;
        const c = clock(busy, today(), hours, SAGA.station.perDay); busy = c.busy; ready = Math.max(ready, c.ready);
      }
      if ( ready ) when = S(about ? "readyAbout" : "ready", { day: dayWord(ready) });
    }
    return `<header><a role="button" tabindex="0" class="name" data-open-item="${escape(p.item)}" data-tooltip="${escape(S("openItem", { name: item?.name ?? p.name }))}">${escape(item?.name ?? p.name)}</a><span class="by">${escape(p.by)}</span><span class="grow"></span>
        ${when ? `<span class="when">${escape(when)}</span>` : ""}
        ${item && (p.actor || HOSTS.includes(item.type)) ? `<a role="button" tabindex="0" data-plan data-tooltip="${escape(S("plan"))}" aria-label="${escape(S("plan"))}"><i class="fa-solid fa-pen" inert></i></a>` : ""}
        <a role="button" tabindex="0" data-cancel data-tooltip="${escape(S("cancel"))}" aria-label="${escape(S("cancel"))}"><i class="fa-solid fa-trash" inert></i></a></header>
      <ol class="steps">${lines.join("") || `<li class="later"><span>${escape(S("noSteps"))}</span></li>`}</ol>
      <div class="rowline" data-drop="crew"><span class="lbl">${escape(S("crew"))}</span><div class="crew">${crew}</div>${(p.actor && isVehicle(item)) ? (w => `<label class="workers" data-tooltip="${escape(S("workersTip", { min: w.min, max: w.max }))}">${escape(S("workers"))} <input type="number" data-workers min="1" max="${w.max}" step="1" value="${w.n}"></label>`)(workForce(p, item)) : ""}</div>
      <div class="rowline" data-drop="paid"><span class="lbl">${escape(S("paid"))} <i class="fa-regular fa-circle-question" data-tooltip="${tip}" tabindex="0"></i></span>
        <div class="paid"><div class="bar"><i class="s" style="width:${pct(t.salvage)}%"></i><i class="c" style="width:${pct(Math.min(t.credits, Math.max(0, t.total - t.salvage)))}%"></i></div>
          <small><b>${cr(Math.min(t.funded, Math.max(t.total, t.funded)))}</b> ${escape(t.toGo ? S("paidLine", { total: cr(t.total), left: cr(t.toGo) }) : S("paidFull", { total: cr(t.total) }))}</small></div>
        <button type="button" data-chip>${escape(S("chipIn"))}</button></div>
      <details class="log" ${this.logOpen ? "open" : ""}><summary>${escape(S("log", { n: (p.log ?? []).length }))}</summary><ul>${[...(p.log ?? [])].reverse().map(e => `<li><small>${e.day}</small> ${escape(e.text)}</li>`).join("")}</ul></details>`;
  }

  /** @override */
  async _renderHTML() {
    const W = station();
    if ( !W ) return `<p class="hint">${escape(S("empty"))}</p>`;
    const st = read();
    if ( !st.projects.some(p => p.id === this.at) ) this.at = st.projects[0]?.id ?? "";
    const p = st.projects.find(x => x.id === this.at);
    const names = await Promise.all(st.projects.map(async q => (await fromUuid(q.crafter))?.name ?? q.by));
    const list = st.projects.map((q, i) => {
      const done = q.steps.filter(s => s.state === "done").length, next = q.steps.find(s => s.state !== "done");
      const where = !q.steps.length ? S("noSteps") : (next?.kind === "build") ? S("work", { built: next.built ?? 0, need: next.need }) : S("stepOf", { i: Math.min(q.steps.length, done + 1), n: q.steps.length });
      return `<a role="button" tabindex="0" class="proj${(q.id === this.at) && (this.tab === "projects") ? " on" : ""}" data-show="${q.id}"><strong>${escape(subjectOf(W, q)?.name ?? q.name)}</strong><small>${escape(names[i])} · ${escape(where)}</small></a>`;
    }).join("");
    const main = (this.tab === "done") ? `<header><span class="name">${escape(S("completed", { n: st.done.length }))}</span></header>
        ${st.done.map(d => `<details class="was"><summary><img src="${escape(d.img)}" alt=""><strong>${escape(d.name)}</strong><small>${escape(S("doneLine", { who: d.who, day: dayWord(d.day), cost: cr(d.cost) }))}</small></summary><ul>${(d.log ?? []).map(e => `<li><small>${e.day}</small> ${escape(e.text)}</li>`).join("")}</ul></details>`).join("") || `<p class="hint">${escape(S("noneDone"))}</p>`}`
      : p ? await this.#project(W, p, st) : `<p class="hint none">${escape(S("empty"))}</p>`;
    const tile = item => {
      const f = item.flags?.[ID] ?? {}, parts = partsOf(item).map(u => u.name), each = scrapOf(item);
      const tip = [parts.length ? S("fittedTip", { name: item.name, parts: parts.join(", ") }) : item.name, each > 0 ? S("scrapTip", { each }) : "", f.sale ? S("sells", { amount: cr(f.sale) }) : "", f.lock ? S("locked", { name: f.lock.name }) : ""].filter(Boolean).map(escape).join("<br>");
      return `<a role="button" tabindex="0" class="tile${f.new ? " new" : ""}" draggable="true" data-loot="${item.id}" data-tooltip="${tip}" aria-label="${escape(item.name)}"><img src="${escape(item.img)}" alt="">
        ${f.new ? `<b class="top">${escape(S("new"))}</b>` : ""}${each > 0 ? `<i class="fa-solid fa-recycle scrap" inert></i>` : ""}${f.lock ? `<i class="fa-solid fa-lock lock" inert></i>` : ""}</a>`;
    };
    return `<div class="st"><div class="st-main">
        <nav class="st-list" data-drop="start">${list}
          <a role="button" tabindex="0" class="proj start" data-start><i class="fa-solid fa-plus" inert></i> ${escape(S("start"))}</a>
          <a role="button" tabindex="0" class="proj quiet${this.tab === "done" ? " on" : ""}" data-done>${escape(S("completed", { n: st.done.length }))}</a>
          <span class="grow"></span>
          ${game.user.isGM ? `<a role="button" tabindex="0" class="kit${W.system.toolKit ? " on" : ""}" data-kit data-tooltip="${escape(S("kitTip"))}"><i class="lamp" inert></i> ${escape(S(W.system.toolKit ? "kitOn" : "kitOff"))}</a>` : ""}
        </nav>
        <section class="st-open" data-drop="${p && (this.tab === "projects") ? "project" : "start"}">${main}</section></div>
      <footer class="st-shelf">
        <div class="st-salvage" data-drop="salvage"><h5>${escape(S("salvage"))}</h5><div class="tiles">${st.salvage.map(s => `<a role="button" tabindex="0" class="tile piece" draggable="true" data-salvage="${s.id}" data-tooltip="${escape(S("tipSalvage", { name: s.name, amount: cr(s.value) }))}" aria-label="${escape(S("tipSalvage", { name: s.name, amount: cr(s.value) }))}"><i class="fa-solid fa-recycle" inert></i><b class="top">${cr(s.value)}</b></a>`).join("") || `<span class="hint">${escape(S("dropScrap"))}</span>`}</div></div>
        <div class="st-loot" data-drop="loot"><h5>${escape(S("loot"))}</h5><div class="tiles">${lootOf(W).map(tile).join("") || `<span class="hint">${escape(S("dropLoot"))}</span>`}</div></div>
      </footer></div>`;
  }

  /** @override */
  _replaceHTML(result, content) {
    const scroll = content.querySelector(".st-open")?.scrollTop ?? 0;
    content.innerHTML = result;
    const openEl = content.querySelector(".st-open"); if ( openEl ) openEl.scrollTop = scroll;
    content.querySelector("details.log")?.addEventListener("toggle", event => { this.logOpen = event.target.open; });
    content.querySelector("[data-workers]")?.addEventListener("change", event => onProject(this.at, q => { q.workers = Math.max(1, Math.floor(Number(event.target.value) || 1)); }));
    // The listeners go on once for each time the window is opened.
    if ( content.dataset.wired ) return;
    content.dataset.wired = "1";
    content.addEventListener("click", this.#onClick);
    content.addEventListener("keydown", event => { if ( (event.key === "Enter") && event.target.matches("a[role=button]") ) { event.preventDefault(); event.target.click(); } });
    content.addEventListener("contextmenu", this.#onMenu);
    content.addEventListener("dragstart", event => {
      const loot = event.target.closest?.("[data-loot]"), piece = event.target.closest?.("[data-salvage]");
      if ( loot ) event.dataTransfer.setData("text/plain", JSON.stringify({ type: "Item", uuid: station().items.get(loot.dataset.loot)?.uuid }));
      else if ( piece ) event.dataTransfer.setData("text/plain", JSON.stringify({ type: "sagaSalvage", id: piece.dataset.salvage }));
    });
    content.addEventListener("dragover", event => event.preventDefault());
    content.addEventListener("drop", this.#onDrop);
  }

  #onDrop = async event => {
    event.preventDefault();
    let data; try { data = JSON.parse(event.dataTransfer.getData("text/plain")); } catch { return; }
    const zone = event.target.closest("[data-drop]")?.dataset.drop, W = station();
    if ( (data.type === "sagaSalvage") && this.at ) return useSalvage(this.at, data.id);
    if ( data.type === "Actor" ) {
      // A vehicle, or a droid dropped among the projects, is a project of its own; a character on a project is crew.
      const who = await fromUuid(data.uuid);
      if ( yardSubject(who) && (isVehicle(who) || (zone === "start") || !this.at || (this.tab !== "projects")) ) return startActor(who);
      if ( this.at && (this.tab === "projects") ) return seat(this.at, who);
      return;
    }
    if ( data.type !== "Item" ) return;
    const item = await fromUuid(data.uuid);
    if ( !item ) return;
    if ( zone === "salvage" ) return salvageLoot(item);
    if ( zone === "loot" ) return addLoot(item);
    if ( zone === "start" ) return startFrom(item);
    // On an open project: a thing from a sheet is a new project.
    if ( item.parent !== W ) return startFrom(item);
  };

  #onMenu = async event => {
    const face = event.target.closest("[data-face]"), loot = event.target.closest("[data-loot]");
    if ( face ) { event.preventDefault(); return unseat(this.at, face.dataset.face); }
    if ( !loot ) return;
    event.preventDefault();
    const item = station().items.get(loot.dataset.loot);
    if ( !item ) return;
    const takers = game.actors.filter(a => (a.type === "character") && a.isOwner && (game.user.isGM ? a.hasPlayerOwner : true)).slice(0, 6), lock = item.getFlag(ID, "lock");
    const how = await foundry.applications.api.DialogV2.wait({ window: { title: item.name }, classes: ["saga", "saga-roll-window"], position: { width: 380 }, rejectClose: false, content: "",
      buttons: [...takers.map((a, i) => ({ action: `take.${a.id}`, label: S("take", { name: a.name }), icon: "fa-solid fa-hand", default: i === 0 })), { action: "lock", label: S(lock ? "unlock" : "lock"), icon: `fa-solid ${lock ? "fa-lock-open" : "fa-lock"}` }, { action: "open", label: S("openIt"), icon: "fa-solid fa-pen-to-square" },
        ...(game.user.isGM ? [{ action: "delete", label: S("remove"), icon: "fa-solid fa-trash" }] : [])] });
    if ( how?.startsWith?.("take.") ) return takeLoot(item, game.actors.get(how.slice(5)));
    if ( how === "lock" ) return lockLoot(item);
    if ( how === "open" ) return item.sheet.render({ force: true });
    if ( how === "delete" ) return station().deleteEmbeddedDocuments("Item", [item.id, ...partsOf(item).map(u => u.id)], { sagaUndone: true });
  };

  #onClick = async event => {
    const at = sel => event.target.closest(sel), W = station();
    if ( at("[data-show]") ) return this.show(at("[data-show]").dataset.show);
    if ( at("[data-done]") ) { this.tab = (this.tab === "done") ? "projects" : "done"; return this.render(); }
    if ( at("[data-start]") ) return startNew();
    if ( at("[data-kit]") ) return W.update({ "system.toolKit": !W.system.toolKit });
    if ( at("[data-loot]") ) return W.items.get(at("[data-loot]").dataset.loot)?.sheet.render({ force: true });
    if ( at("[data-salvage]") ) return this.at ? useSalvage(this.at, at("[data-salvage]").dataset.salvage) : null;
    if ( !this.at ) return;
    if ( at("[data-open-item]") ) return subjectOf(W, read().projects.find(x => x.id === this.at))?.sheet.render({ force: true });
    if ( at("[data-plan]") ) return planFor(this.at);
    if ( at("[data-cancel]") ) return cancel(this.at);
    if ( at("[data-drop-step]") ) return dropStep(this.at, at("[data-drop-step]").dataset.dropStep);
    if ( at("[data-chip]") ) return chipIn(this.at);
    if ( at("[data-seat]") ) return pickSeat(this.at);
    if ( at("[data-work]") ) { const b = at("[data-work]"); b.disabled = true; try { await work(this.at, { take10: b.dataset.work === "10", take20: b.dataset.work === "20" }); } finally { b.disabled = false; } return; }
    if ( at("[data-helper]") ) return assist(this.at, at("[data-helper]").dataset.face);
  };
}

let app = null;

export function openWorkstation() {
  if ( !station() ) return warn(S("empty"));
  app ??= new Workstation();
  app.render({ force: true });
  return app;
}

/** The project a droid or a craft is on, while work on it is under way (a step rolled for and not yet decided). Null: it is free. */
export const underWork = actor => { const id = actor?.flags?.[ID]?.atStation; const p = id ? (station()?.getFlag(ID, "station")?.projects ?? []).find(x => x.id === id) : null; return (p?.steps ?? []).some(s => s.roll) ? p : null; };

export function registerWorkstation() {
  // A droid or a craft that is being worked on stays where it is: a player's move of it is refused, the GM is told.
  Hooks.on("preUpdateToken", (token, changed, options, userId) => {
    if ( (userId !== game.user.id) || !(("x" in changed) || ("y" in changed)) || !underWork(token.actor) ) return;
    ui.notifications.warn(S("underWork", { name: token.name }));
    if ( !game.user.isGM ) return false;
  });
  // A maker who takes a new name: what they made keeps it, for when they are gone.
  Hooks.on("updateActor", async (actor, changed) => {
    if ( !("name" in changed) || !game.users.activeGM?.isSelf ) return;
    const items = [...game.items, ...game.actors.contents.flatMap(a => [...a.items])].filter(i => i.system?.madeBy === actor.uuid);
    for ( const i of items ) if ( i.system.madeByName !== actor.name ) await i.update({ "system.madeByName": actor.name });
  });
  addTool("sagaWorkstation", { group: "downtime", title: "SAGA.Station.title", icon: "saga-art saga-art-workstation", open: () => openWorkstation() });
  onRelay("stationActor", async data => (await foundry.documents.Actor.implementation.create(data))?.id ?? false);
  Hooks.once("ready", async () => {
    // There is one, made by the GM the first time, and everyone owns it.
    if ( !station() && game.users.activeGM?.isSelf ) await foundry.documents.Actor.implementation.create({ name: S("name"), type: "workstation", img: "icons/svg/upgrade.svg", ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER } });
    await claim();
    await settleDue();
  });
  // It is not a creature: it is not in the list of them.
  Hooks.on("renderActorDirectory", (dir, html) => { const W = station(); if ( W ) (html.querySelector?.(`[data-entry-id="${W.id}"]`) ?? html[0]?.querySelector?.(`[data-entry-id="${W.id}"]`))?.remove(); });
  const redraw = () => { if ( app?.rendered ) app.render(); };
  Hooks.on("updateActor", actor => { if ( actor.type === "workstation" ) { redraw(); claim(); } else if ( app?.rendered ) redraw(); });
  for ( const hook of ["createItem", "updateItem", "deleteItem"] ) Hooks.on(hook, item => { if ( item.parent?.type === "workstation" ) redraw(); });
  Hooks.on("updateSetting", setting => { if ( setting.key === `${ID}.downtimeState` ) settleDue().then(redraw); });
  Hooks.on("userConnected", () => claim());
}
