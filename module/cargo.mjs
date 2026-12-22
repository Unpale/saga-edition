/**
 * Cargo: what a vehicle carries. The things are items of the vehicle's own (embedded in it), each marked with the hold it is in
 * (flags.saga-edition.hold; nothing: the main hold). The holds are worked out, not kept: the main one from the vehicle's cargo capacity
 * and what its systems add, a hidden one for each system that has one (hidesShare, hidesKg), and the containers put aboard
 * (system.containers). A hidden one the party does not know of is in system.unknownHolds, and is never shown to a player.
 *
 * Anyone in the party may move cargo: whoever has a character aboard, may edit the vehicle, or any player once the GM opened it to the
 * party (system.cargoOpen). A move is always done by the GM's client, by relay, and judged there again.
 */

import { SAGA } from "./config.mjs";
import { relay, onRelay } from "./relay.mjs";
import { cargoTons } from "./yard.mjs";
import { weightOf, fitsIn } from "./carry.mjs";

const ID = "saga-edition", ADRIFT = "adrift";
const G = (key, data) => data ? game.i18n.format(`SAGA.Cargo.${key}`, data) : game.i18n.localize(`SAGA.Cargo.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));

/** The kinds of thing that can be stowed. (A vehicle system aboard a vehicle is fitted to it.) */
export const STOWABLE = ["weapon", "armor", "equipment", "upgrade", "droidSystem"];

/** A weight in words: tons from a ton up. */
export const massText = kg => (kg >= 1000) ? `${Number((kg / 1000).toFixed(2)).toLocaleString("en-US")} t` : `${Number(kg.toFixed(1)).toLocaleString("en-US")} kg`;

/**
 * The holds of a vehicle. Pure.
 * @param {object} v         { cargo: words, mod: the size's cost modifier, containers }
 * @param {object[]} systems { id, name, quantity, cargoAdds, hidesShare, hidesKg, disguised, noticeDc, findDc }
 * @returns {object[]}  { id, name, capacity (kg; null: not known), hidden, noticeDc, findDc, obvious, own }
 */
export function holdsFrom({ cargo, mod = 1, containers = [] }, systems = []) {
  const base = cargoTons(cargo), many = s => Math.max(1, s.quantity ?? 1), out = [];
  let main = (base ?? 0) * 1000, concealed = 0;
  for ( const s of systems ) if ( s.hidesKg > 0 ) concealed += s.hidesKg * mod * many(s);
  // Too much of a ship given to such compartments, and anyone sees there is space missing.
  const obvious = (base !== null) && (concealed > base * 1000 * SAGA.cargo.obviousShare);
  for ( const s of systems ) {
    main += (s.cargoAdds ?? 0) * mod * 1000 * many(s);
    const capacity = (s.hidesShare > 0) ? Math.min(1, s.hidesShare * many(s) / 100) * (base ?? 0) * 1000 : (s.hidesKg > 0) ? s.hidesKg * mod * many(s) : 0;
    if ( !(s.hidesShare > 0) && !(s.hidesKg > 0) ) continue;
    main -= capacity;
    out.push({ id: s.id, name: s.name, capacity, hidden: true, own: false, findDc: s.findDc ?? 0, noticeDc: (s.noticeDc > 0) ? s.noticeDc + (s.disguised ? SAGA.cargo.disguised : 0) : 0, obvious: obvious && (s.hidesKg > 0) });
  }
  const adds = systems.some(s => s.cargoAdds > 0);
  return [{ id: "", name: "", capacity: ((base === null) && !adds) ? null : Math.max(0, main), hidden: false, own: false }, ...out,
    ...containers.map(c => ({ id: c.id, name: c.name, capacity: (c.capacity > 0) ? c.capacity : null, hidden: !!c.hidden, own: true, noticeDc: 0, findDc: c.dc || SAGA.cargo.findDc }))];
}

/**
 * What a look round a vehicle turns up. Pure.
 * @param {object[]} hidden  its hidden holds
 * @param {boolean} detailed  taken apart section by section, not a walk through
 * @returns {{found: object[], noticed: object[]}}  noticed: there is a section nobody can get into
 */
export function searched(hidden, total, detailed) {
  const found = hidden.filter(h => h.obvious || (detailed && (total >= h.findDc)));
  return { found, noticed: hidden.filter(h => !found.includes(h) && (h.noticeDc > 0) && (total >= h.noticeDc)) };
}

/* -------------------------------------------- */

const isCraft = actor => actor?.type === "vehicle";
const modOf = vehicle => SAGA.vehicleCostModifier[vehicle.system.size] ?? 1;
export function holdsOf(vehicle) {
  const s = vehicle.system;
  const list = holdsFrom({ cargo: s.cargo, mod: modOf(vehicle), containers: s.containers ?? [] }, (vehicle.itemTypes.vehicleSystem ?? []).map(i => ({ id: i.id, name: i.name, ...Object.fromEntries(["quantity", "cargoAdds", "hidesShare", "hidesKg", "disguised", "noticeDc", "findDc"].map(k => [k, i.system[k]])) })));
  for ( const h of list ) h.known = !h.hidden || !s.unknownHolds.has(h.id);
  return list;
}
/** The cargo of a vehicle: not what comes built into a thing that is itself there. */
const cargoOf = vehicle => vehicle.items.filter(i => STOWABLE.includes(i.type) && !(i.system.fittedTo && vehicle.items.has(i.system.fittedTo)) && !vehicle.items.has(i.flags?.[ID]?.givenBy));
/** Which hold a thing is in. One whose hold is gone is in the main one. */
function holdOf(item, holds) {
  const at = item.flags?.[ID]?.hold ?? "";
  return ((at === ADRIFT) || holds.some(h => h.id === at)) ? at : "";
}
const boxOf = item => (item.system.container && item.parent.items.get(item.system.container)?.system.isContainer) ? item.system.container : "";
const massOf = list => weightOf(list.map(i => ({ weight: i.system.weight, quantity: i.system.quantity, carry: "stowed" })));

/** May this user move a vehicle's cargo? */
export function mayUse(vehicle, user = game.user) {
  if ( !isCraft(vehicle) ) return false;
  if ( user.isGM || vehicle.testUserPermission(user, "OWNER") || vehicle.system.cargoOpen ) return true;
  return game.actors.some(a => (a.flags?.[ID]?.vehicle === vehicle.uuid) && a.testUserPermission(user, "OWNER"));
}

/** What the Cargo tab shows. */
export function cargoView(vehicle) {
  const gm = game.user.isGM, holds = holdsOf(vehicle), all = cargoOf(vehicle), may = mayUse(vehicle);
  const row = item => ({ id: item.id, name: item.name, img: item.img, count: (item.system.quantity ?? 1) > 1 ? item.system.quantity : 0, mass: massText(massOf([item])), box: !!item.system.isContainer,
    room: item.system.isContainer ? `${massText(massOf(all.filter(i => i.system.container === item.id)))}${item.system.capacity > 0 ? ` / ${massText(item.system.capacity)}` : ""}` : "",
    inside: item.system.isContainer ? all.filter(i => i.system.container === item.id).map(row) : [] });
  const block = (hold, list) => {
    const mass = massOf(list), cap = hold.capacity, full = (cap !== null) && (mass > cap + 1e-9);
    return { ...hold, name: hold.name || G("main"), rows: list.filter(i => !boxOf(i)).sort((a, b) => (a.sort - b.sort) || a.name.localeCompare(b.name)).map(row),
      load: (cap === null) ? massText(mass) : `${massText(mass)} / ${massText(cap)}`, part: cap ? Math.min(100, Math.round(mass / cap * 100)) : 0, full,
      dcs: (gm && hold.hidden) ? (hold.obvious ? G("obvious") : [hold.noticeDc ? G("dcNotice", { dc: hold.noticeDc }) : "", G("dcFind", { dc: hold.findDc })].filter(Boolean).join(", ")) : "" };
  };
  const shown = holds.filter(h => gm || h.known).map(h => block(h, all.filter(i => holdOf(i, holds) === h.id)));
  const lost = all.filter(i => holdOf(i, holds) === ADRIFT);
  if ( gm && lost.length ) shown.push({ ...block({ id: ADRIFT, name: G("adrift"), capacity: null, hidden: false }, lost), adrift: true });
  return { gm, may, open: vehicle.system.cargoOpen, holds: shown, jettison: may && (vehicle.itemTypes.vehicleSystem ?? []).some(i => i.system.jettison) };
}

/* -------------------------------------------- */
/*  Moving things                               */
/* -------------------------------------------- */

const warn = text => { ui.notifications.warn(text); return null; };

/** How many of a pile: all of it when there is one, or asked. */
async function howMany(item) {
  const n = item.system.quantity ?? 1;
  if ( !(n > 1) ) return 1;
  const picked = await foundry.applications.api.DialogV2.prompt({ window: { title: item.name }, classes: ["saga", "saga-roll-window"], position: { width: 320 }, rejectClose: false,
    content: `<div class="form-group"><label>${esc(G("howMany"))}</label><div class="form-fields"><input type="number" name="n" value="${n}" min="1" max="${n}" step="1" autofocus></div></div>`,
    ok: { label: G("move"), callback: (ev, button) => Number(button.form.elements.n.value) } });
  return picked ? Math.min(n, Math.max(1, Math.floor(picked))) : 0;
}

/** Everything that goes with a thing: what is fitted to it, and what is in it. */
function partyOf(item) {
  const out = [item];
  for ( let i = 0; i < out.length; i++ ) for ( const other of item.parent.items ) if ( !out.includes(other) && ((other.system.fittedTo === out[i].id) || (out[i].system.isContainer && (other.system.container === out[i].id))) ) out.push(other);
  return out;
}

/** The room there is: true, or the GM is told and may go on, a player is refused. */
function roomFor(vehicle, item, n, hold, box) {
  const holds = holdsOf(vehicle), target = holds.find(h => h.id === hold), crate = box ? vehicle.items.get(box) : null, all = cargoOf(vehicle);
  const coming = partyOf(item), here = (item.parent === vehicle) ? new Set(coming.map(i => i.id)) : new Set();
  const mass = massOf(coming.slice(1)) + (item.system.weight ?? 0) * n;
  const tight = (capacity, inside) => !!capacity && !fitsIn(capacity, massOf(inside.filter(i => !here.has(i.id))), mass);
  const name = (crate && tight(crate.system.capacity, all.filter(i => i.system.container === box))) ? crate.name
    : (((target?.capacity ?? null) !== null) && ((target.capacity === 0) || tight(target.capacity, all.filter(i => holdOf(i, holds) === hold)))) ? (target.name || G("main")) : "";
  if ( !name ) return true;
  ui.notifications.warn(G(game.user.isGM ? "fullGM" : "full", { item: item.name, hold: name }));
  return game.user.isGM;
}

/** Put a thing in one of a vehicle's holds (box: in a container that lies there). Moved from whoever has it; from a compendium or the sidebar, the GM's copy. */
export async function stow(vehicle, item, hold = "", box = "") {
  if ( !mayUse(vehicle) ) return warn(G("notOpen", { name: vehicle.name }));
  if ( !STOWABLE.includes(item.type) ) return warn(G("notCargo", { name: item.name }));
  if ( (box === item.id) || !vehicle.items.get(box)?.system.isContainer ) box = "";
  if ( !item.parent ) {
    if ( !game.user.isGM ) return warn(G("notYours", { name: item.name }));
    if ( !roomForNew(vehicle, item, hold, box) ) return null;
    const data = item.toObject(); delete data._id; delete data.folder;
    data.flags = { ...(data.flags ?? {}), [ID]: { ...(data.flags?.[ID] ?? {}), hold } };
    if ( "carry" in data.system ) data.system.carry = "stowed";
    if ( "container" in data.system ) data.system.container = box;
    return vehicle.createEmbeddedDocuments("Item", [data], { sagaNoStack: true });
  }
  if ( !item.parent.isOwner && !(isCraft(item.parent) && mayUse(item.parent)) ) return warn(G("notYours", { name: item.name }));
  if ( (item.parent === vehicle) && (holdOf(item, holdsOf(vehicle)) === hold) && (boxOf(item) === box) ) return null;
  const n = await howMany(item);
  if ( !n || !roomFor(vehicle, item, n, hold, box) ) return null;
  return relay("cargoMove", { item: item.uuid, to: vehicle.uuid, hold, box, n });
}
const roomForNew = (vehicle, item, hold, box) => roomFor(vehicle, { ...{ id: "", name: item.name, system: item.system, parent: { items: [] } } }, item.system.quantity ?? 1, hold, box);

/** Take a thing out of a vehicle's hold, for a character of one's own. */
export async function takeCargo(item, actor) {
  if ( !actor?.isOwner ) return null;
  if ( !mayUse(item.parent) ) return warn(G("notOpen", { name: item.parent.name }));
  const n = await howMany(item);
  return n ? relay("cargoMove", { item: item.uuid, to: actor.uuid, hold: "", box: "", n }) : null;
}

/** The move itself, on the GM's client. */
async function move({ item: uuid, to: toUuid, hold = "", box = "", n = 1 }, user) {
  const item = await fromUuid(uuid), to = await fromUuid(toUuid), from = item?.parent;
  if ( !item || !to || !from || !STOWABLE.includes(item.type) ) return false;
  const may = actor => isCraft(actor) ? mayUse(actor, user) : actor.testUserPermission(user, "OWNER");
  if ( !may(from) || !may(to) ) return false;
  // Out of, or into, a hold the party does not know of, or what is drifting outside: the GM's alone.
  const closed = (craft, id) => !user.isGM && ((id === ADRIFT) || (holdsOf(craft).find(h => h.id === id)?.known === false));
  if ( isCraft(from) && closed(from, holdOf(item, holdsOf(from))) ) return false;
  if ( isCraft(to) && closed(to, hold) ) return false;
  const count = item.system.quantity ?? 1, some = (n < count), party = some ? [item] : partyOf(item);
  if ( from === to ) {
    if ( some ) return void await place(to, [split(item, n, { hold, box })], [], item, count - n);
    return void await to.updateEmbeddedDocuments("Item", party.map(i => ({ _id: i.id, [`flags.${ID}.hold`]: hold, ...(((i === item) && ("container" in i.system)) ? { "system.container": box } : {}) })));
  }
  if ( some ) return void await place(to, [split(item, n, { hold: isCraft(to) ? hold : null, box })], [], item, count - n);
  // Ids are kept, so what is fitted or stowed still points at the right thing; new ones all round where one is taken.
  const clash = party.some(i => to.items.has(i.id)), ids = new Map(party.map(i => [i.id, clash ? foundry.utils.randomID() : i.id]));
  const data = party.filter(i => !party.some(p => p.id === i.flags?.[ID]?.givenBy)).map(i => {
    const o = i.toObject();
    o._id = ids.get(i.id);
    if ( o.system.fittedTo ) o.system.fittedTo = ids.get(o.system.fittedTo) ?? "";
    if ( "container" in o.system ) o.system.container = (i === item) ? (isCraft(to) ? box : "") : (ids.get(o.system.container) ?? "");
    if ( "carry" in o.system ) o.system.carry = "stowed";
    const own = { ...(o.flags?.[ID] ?? {}) };
    delete own.hold;
    if ( isCraft(to) ) own.hold = hold;
    o.flags = { ...(o.flags ?? {}), [ID]: own };
    return o;
  });
  await place(to, data, party.map(i => i.id), item);
}

/** Some of a pile, as a thing of its own. */
function split(item, n, { hold, box }) {
  const o = item.toObject();
  delete o._id;
  o.system.quantity = n;
  if ( "carry" in o.system ) o.system.carry = "stowed";
  if ( "container" in o.system ) o.system.container = (hold === null) ? "" : box;
  o.flags = { ...(o.flags ?? {}), [ID]: { ...(o.flags?.[ID] ?? {}) } };
  if ( hold === null ) delete o.flags[ID].hold; else o.flags[ID].hold = hold;
  return o;
}

/** Put what comes where it goes, on a pile of the same where there is one, and take it from where it was. */
async function place(to, data, gone, item, left = null) {
  const first = data[0], craft = isCraft(to), from = item.parent;
  const pile = (craft && first.system.stackable && (data.length === 1)) ? cargoOf(to).find(i => (i.id !== item.id) && i.system.stackable && (i.type === first.type) && (i.name.trim().toLowerCase() === first.name.trim().toLowerCase())
    && ((i.flags?.[ID]?.hold ?? "") === (first.flags?.[ID]?.hold ?? "")) && (boxOf(i) === (first.system.container ?? ""))) : null;
  if ( pile ) await pile.update({ "system.quantity": (pile.system.quantity ?? 0) + (first.system.quantity ?? 1) });
  else await to.createEmbeddedDocuments("Item", data, { keepId: true, sagaNoStack: craft });
  if ( left !== null ) await item.update({ "system.quantity": left });
  const there = gone.filter(id => from.items.has(id));
  if ( there.length ) await from.deleteEmbeddedDocuments("Item", there, { sagaUndone: true });
}

/* -------------------------------------------- */
/*  Goods, containers, jettison                 */
/* -------------------------------------------- */

const ask = (title, content, label) => foundry.applications.api.DialogV2.prompt({ window: { title }, classes: ["saga", "saga-roll-window"], position: { width: 380 }, rejectClose: false, content,
  ok: { label, callback: (ev, button) => new foundry.applications.ux.FormDataExtended(button.form).object } });
const line = (label, inner) => `<div class="form-group"><label>${esc(label)}</label><div class="form-fields">${inner}</div></div>`;
const massField = (value = "") => `<input type="number" name="mass" min="0" step="any" value="${value}"><select name="unit"><option value="1">kg</option><option value="1000" selected>${esc(G("tons"))}</option></select>`;

/** Goods that are no item of any list: so many tons of ore. */
export async function addGoods(vehicle) {
  const got = await ask(G("goods"), line(G("what"), `<input type="text" name="name" autofocus>`) + line(G("each"), massField(1)) + line(G("many"), `<input type="number" name="n" value="1" min="1" step="1">`), G("load"));
  if ( !got?.name?.trim() ) return null;
  const weight = Math.max(0, Number(got.mass) || 0) * Number(got.unit), quantity = Math.max(1, Math.floor(Number(got.n) || 1)), name = got.name.trim();
  if ( !roomFor(vehicle, { id: "", name, system: { weight, quantity }, parent: { items: [] } }, quantity, "", "") ) return null;
  return relay("cargoGoods", { vehicle: vehicle.uuid, name, weight, quantity });
}

/** A container put aboard, or changed: its name, what it holds and whether it is hidden. */
export async function editContainer(vehicle, id = "") {
  const list = vehicle.system.toObject().containers ?? [], one = list.find(c => c.id === id) ?? { name: "", capacity: 1000, hidden: false, dc: SAGA.cargo.findDc };
  const got = await ask(G("container"), line(G("name"), `<input type="text" name="name" value="${esc(one.name)}" autofocus>`)
    + line(G("holds"), `<input type="number" name="mass" min="0" step="any" value="${one.capacity >= 1000 ? one.capacity / 1000 : one.capacity}"><select name="unit"><option value="1">kg</option><option value="1000" ${one.capacity >= 1000 ? "selected" : ""}>${esc(G("tons"))}</option></select>`)
    + line(G("hidden"), `<select name="hidden"><option value="">${esc(G("inSight"))}</option><option value="1" ${one.hidden ? "selected" : ""}>${esc(G("hiddenYes"))}</option></select>`)
    + line(G("findDc"), `<input type="number" name="dc" min="0" step="1" value="${one.dc || SAGA.cargo.findDc}">`), G("keep"));
  if ( !got ) return null;
  const made = { id: one.id ?? foundry.utils.randomID(), name: got.name.trim() || G("container"), capacity: Math.max(0, Number(got.mass) || 0) * Number(got.unit), hidden: !!got.hidden, dc: Math.max(0, Number(got.dc) || 0) };
  const unknown = new Set(vehicle.system.unknownHolds);
  if ( made.hidden && !one.hidden && game.user.isGM ) unknown.add(made.id);
  return vehicle.update({ "system.containers": one.id ? list.map(c => (c.id === id) ? made : c) : [...list, made], "system.unknownHolds": [...unknown] });
}

/** Off it goes; what was in it is left in the main hold. */
export async function removeContainer(vehicle, id) {
  const inside = vehicle.items.filter(i => i.flags?.[ID]?.hold === id);
  if ( inside.length ) await vehicle.updateEmbeddedDocuments("Item", inside.map(i => ({ _id: i.id, [`flags.${ID}.hold`]: "" })));
  return vehicle.update({ "system.containers": (vehicle.system.toObject().containers ?? []).filter(c => c.id !== id), "system.unknownHolds": [...vehicle.system.unknownHolds].filter(x => x !== id) });
}

/** Whether the party knows of a hidden hold. */
export function toggleKnown(vehicle, id) {
  const unknown = new Set(vehicle.system.unknownHolds);
  if ( !unknown.delete(id) ) unknown.add(id);
  return vehicle.update({ "system.unknownHolds": [...unknown] });
}

/** Open to the party, or not: its sheet can then be opened by every player. */
export function toggleOpen(vehicle) {
  const open = !vehicle.system.cargoOpen, O = CONST.DOCUMENT_OWNERSHIP_LEVELS, was = vehicle.flags?.[ID]?.cargoWas, now = vehicle.ownership.default ?? 0;
  const change = { "system.cargoOpen": open };
  if ( open && (now < O.OBSERVER) ) { change["ownership.default"] = O.OBSERVER; change[`flags.${ID}.cargoWas`] = now; }
  if ( !open && Number.isInteger(was) ) { change["ownership.default"] = was; change[`flags.${ID}.cargoWas`] = null; }
  return vehicle.update(change);
}

/** Let a hold's cargo go into space: a swift action of whoever flies the ship or runs its systems. */
export async function jettison(vehicle, hold) {
  const holds = holdsOf(vehicle), list = cargoOf(vehicle).filter(i => holdOf(i, holds) === hold), name = holds.find(h => h.id === hold)?.name || G("main");
  if ( !list.length ) return null;
  const sure = await foundry.applications.api.DialogV2.confirm({ window: { title: G("jettison") }, rejectClose: false, content: `<p>${esc(G("jettisonSure", { hold: name }))}</p>` });
  if ( !sure ) return null;
  const me = game.actors.find(a => (a.flags?.[ID]?.vehicle === vehicle.uuid) && a.isOwner);
  if ( me ) { const { takeAction } = await import("./turn.mjs"); if ( !(await takeAction(me, "swift", { what: G("jettison") })) ) return null; }
  return relay("cargoJettison", { vehicle: vehicle.uuid, hold });
}

const tell = (content, { gm = false, alias } = {}) => { const C = foundry.documents.ChatMessage.implementation;
  return C.create({ speaker: { alias }, ...(gm ? { whisper: C.getWhisperRecipients("GM").map(u => u.id) } : {}), content: `<div class="saga-effect-card"><p>${esc(content)}</p></div>` }); };

/* -------------------------------------------- */
/*  Searching a ship                            */
/* -------------------------------------------- */

const USE = "perception-search";

/** Look the vehicle over for hidden holds: a character of the party's on a strange ship, or the GM's inspector on theirs. */
export async function searchShip(vehicle) {
  const { sitter } = await import("./consoles.mjs"), actor = (canvas.ready ? sitter(canvas.scene)?.actor : null) ?? game.user.character;
  if ( !actor?.system.skills ) return warn(G(game.user.isGM ? "pickInspector" : "pickSearcher"));
  const { findUse, rollUse } = await import("./skilluse.mjs"), use = findUse(USE, actor), { spanText } = await import("./clock.mjs"), mod = modOf(vehicle);
  const time = how => SAGA.cargo[how] * mod;
  const how = await foundry.applications.api.DialogV2.wait({ window: { title: G("search") }, classes: ["saga", "saga-roll-window"], position: { width: 420 }, rejectClose: false, content: `<p>${esc(G("searchAsk", { name: actor.name, ship: vehicle.name }))}</p>`,
    buttons: ["routine", "detailed"].map(k => ({ action: k, label: `${G(k)} (${spanText(time(k))})` })) });
  if ( !how || !use ) return null;
  const { promptCheck } = await import("./rolls.mjs");
  await rollUse(actor, "perception", use, { prompt: promptCheck, call: { id: `cargo:${vehicle.uuid}:${how}:${actor.hasPlayerOwner ? "party" : "other"}`, dc: SAGA.cargo.findDc, hidden: true } });
}

/** The totals judged so far: a roll raised afterwards is judged again. */
const judged = new Map();

async function judge(message, again = false) {
  const roll = message.flags?.[ID]?.roll, [what, uuid, how, who] = String(roll?.call ?? "").split(":");
  if ( (what !== "cargo") || !game.users.activeGM?.isSelf || !Number.isFinite(roll.total) || (again && !(roll.total > judged.get(message.id))) ) return;
  const vehicle = await fromUuid(uuid), name = message.speaker?.alias ?? "";
  if ( !isCraft(vehicle) ) return;
  judged.set(message.id, roll.total);
  const party = who === "party", hidden = holdsOf(vehicle).filter(h => h.hidden && (!party || !h.known)), { found, noticed } = searched(hidden, roll.total, how === "detailed");
  if ( !again ) relay("clockNote", { actor: roll.actor ?? vehicle.uuid, use: G("search"), seconds: SAGA.cargo[how] * modOf(vehicle), take20: false });
  // What the party finds it knows of from now on; what an inspector finds is the GM's to play out.
  if ( found.length ) {
    if ( party ) await vehicle.update({ "system.unknownHolds": [...vehicle.system.unknownHolds].filter(id => !found.some(h => h.id === id)) });
    await tell(G("found", { name, what: found.map(h => h.name).join(", ") }), { gm: !party, alias: vehicle.name });
  }
  if ( noticed.length ) await tell(G("noticed", { name }), { gm: !party, alias: vehicle.name });
  if ( !found.length && !noticed.length && !again ) await tell(G("nothing", { name }), { gm: !party, alias: vehicle.name });
}

/* -------------------------------------------- */

/** The craft whose token is at a point of the map. */
const craftAt = ({ x, y }) => canvas.tokens.placeables.filter(t => isCraft(t.actor) && t.visible && t.bounds.contains(x, y)).sort((a, b) => a.bounds.width - b.bounds.width)[0]?.actor;

/** Called at init. */
export function registerCargo() {
  onRelay("cargoMove", move);
  onRelay("cargoGoods", async ({ vehicle: uuid, name, weight, quantity }, user) => {
    const vehicle = await fromUuid(uuid);
    if ( mayUse(vehicle, user) ) await place(vehicle, [{ name, type: "equipment", img: "icons/svg/item-bag.svg", system: { weight, quantity, stackable: true, carry: "stowed" }, flags: { [ID]: { hold: "" } } }], [], { id: "", parent: vehicle });
  });
  onRelay("cargoJettison", async ({ vehicle: uuid, hold }, user) => {
    const vehicle = await fromUuid(uuid);
    if ( !mayUse(vehicle, user) || !vehicle.itemTypes.vehicleSystem.some(i => i.system.jettison) ) return false;
    const holds = holdsOf(vehicle), out = cargoOf(vehicle).filter(i => holdOf(i, holds) === hold);
    await vehicle.updateEmbeddedDocuments("Item", out.map(i => ({ _id: i.id, [`flags.${ID}.hold`]: ADRIFT })));
    await tell(G("jettisoned", { ship: vehicle.name }), { alias: vehicle.name });
    await tell(G("jettisonDc", { dc: SAGA.cargo.jettisonDc }), { gm: true, alias: vehicle.name });
  });
  // A thing let go over a craft on the map goes into its main hold.
  Hooks.on("dropCanvasData", (canvas, data) => {
    if ( data.type !== "Item" ) return;
    const vehicle = craftAt(data);
    if ( !vehicle ) return;
    const kind = fromUuidSync(data.uuid)?.type;
    if ( !STOWABLE.includes(kind) ) return;
    fromUuid(data.uuid).then(async item => { if ( item && (item.parent !== vehicle) && (await stow(vehicle, item)) ) ui.notifications.info(G("aboard", { item: item.name, ship: vehicle.name })); });
    return false;
  });
  Hooks.on("createChatMessage", message => judge(message));
  Hooks.on("updateChatMessage", message => { if ( judged.has(message.id) ) judge(message, true); });
}
