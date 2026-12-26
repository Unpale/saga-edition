/**
 * Looting the dead. On the token of any dead enemy: what it was carrying, by what is on its sheet, to be taken by any of the players'
 * characters or put in the hold of a ship of theirs. (The rules of it: loot-rules.mjs.)
 *
 *   - A player opens it with a double-click on the token, the GM with a button in the token's right-click panel. Both have "Spoils" in
 *     the toolbar's menu: every dead enemy on the map.
 *   - What is taken is moved by the GM's client (relay "lootTake"), one after the other, so that no two can have the same thing.
 *   - A body can be kept from the players by the GM (flag `lootShut` on the actor).
 *   - After a fight the GM gets a card with those who fell in it, and may show it to the players (aftermath.mjs).
 */
import { SAGA, creditText } from "./config.mjs";
import { relay, onRelay } from "./relay.mjs";
import { addTool } from "./toolbar.mjs";
import { today } from "./history.mjs";
import { namesOf } from "./workshop.mjs";
import { changeCredits } from "./ledger.mjs";
import { ammoView } from "./ammo.mjs";
import { registerChips, isLoaded } from "./chips.mjs";
import { mayUse, roomFor } from "./cargo.mjs";
import { lootOf, lootable, withParts, divide, countOf, licenceTaken, ratingOf, takenData, joins } from "./loot-rules.mjs";

const ID = "saga-edition";
const T = (key, data) => data ? game.i18n.format(`SAGA.Loot.${key}`, data) : game.i18n.localize(`SAGA.Loot.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const num = n => Number(n).toLocaleString("en-US");

/* -------------------------------------------- */
/*  Bodies                                      */
/* -------------------------------------------- */

const actorAt = uuid => { try { const a = uuid ? fromUuidSync(uuid) : null; return (a?.documentName === "Actor") ? a : null; } catch { return null; } };
const tokenOf = actor => actor?.token ?? actor?.getActiveTokens?.(false, true)[0] ?? null;
const nameOf = actor => tokenOf(actor)?.name ?? actor.name;
const faceOf = actor => tokenOf(actor)?.texture?.src ?? actor.img;

/** Whether an actor is a dead enemy: a creature or a droid, not a player's, not on the party's side, and dead (or destroyed). */
export function isBody(actor) {
  if ( !["character", "npc"].includes(actor?.type) || !actor.statuses?.has("dead") || actor.hasPlayerOwner ) return false;
  return (tokenOf(actor) ?? actor.prototypeToken)?.disposition !== CONST.TOKEN_DISPOSITIONS.FRIENDLY;
}
/** Whether this user may take things from it. */
export const mayLoot = (actor, user = game.user) => isBody(actor) && (user.isGM || (!actor.getFlag(ID, "lootShut") && !tokenOf(actor)?.hidden));

/** How many things there are to take, its credits counted as one. */
export const spoilsOf = actor => lootOf(actor.items).length + ((actor.system.credits > 0) ? 1 : 0);

/** The dead enemies of a scene. */
const bodiesOn = scene => [...new Set([...(scene?.tokens ?? [])].map(t => t.actor).filter(a => a && mayLoot(a)))];

/** Those who may be given something: the players' characters (a player's own only), those who are where the body is before the rest, then the ships they may load. */
function takers(body) {
  const own = a => game.user.isGM ? a.hasPlayerOwner : a.isOwner;
  const people = game.actors.filter(a => ["character", "npc"].includes(a.type) && own(a)).sort((a, b) => ((a.type === "npc") - (b.type === "npc")) || a.name.localeCompare(b.name));
  const scene = tokenOf(body)?.parent ?? canvas?.scene ?? null, fights = [...(game.combats ?? [])].filter(c => c.started && c.combatants.some(x => x.actor === body));
  const here = new Set([...(scene?.tokens ?? []), ...fights.flatMap(c => [...c.combatants])].map(t => t.actor?.id).filter(Boolean));
  const crewed = v => v.system.cargoOpen || v.hasPlayerOwner || game.actors.some(a => (a.flags?.[ID]?.vehicle === v.uuid) && a.hasPlayerOwner);
  return { people: people.filter(a => here.has(a.id)), away: people.filter(a => !here.has(a.id)), ships: game.actors.filter(a => (a.type === "vehicle") && mayUse(a) && crewed(a)).sort((a, b) => a.name.localeCompare(b.name)) };
}

/* -------------------------------------------- */
/*  Taking: on the GM's client                  */
/* -------------------------------------------- */

let queue = Promise.resolve();
const onTake = (data, user) => { const done = queue.then(() => take(data, user)); queue = done.catch(() => null); return done; };

/** @returns {Promise<boolean>}  false: nothing of it was there any more, or it is not allowed */
async function take({ from, to: toUuid, picks = [], credits = 0 }, user) {
  const body = await fromUuid(from), to = await fromUuid(toUuid), ship = to?.type === "vehicle";
  if ( !body || !to || !mayLoot(body, user) || !(ship ? mayUse(to, user) : (["character", "npc"].includes(to.type) && to.testUserPermission(user, "OWNER"))) ) return false;
  const who = nameOf(body), said = [], line = { on: today(), who: to.name, text: T("history", { name: who }) };
  for ( const pick of picks ) {
    const item = body.items.get(pick.id);
    if ( !item || !lootable(item, body.items) ) continue;
    const { take: n, left } = divide(countOf(item), pick.n ?? Infinity);
    if ( !n ) continue;
    // So many of a stack, or the thing with all that is fitted to it and lies in it.
    const party = left ? [item] : withParts(item, body.items), ids = new Map(party.map(i => [i.id, foundry.utils.randomID()])), one = !item.system.stackable && (item.type !== "equipment");
    const data = party.map(i => takenData(i.toObject(), { id: ids.get(i.id), fittedTo: ids.get(i.system.fittedTo) ?? "", container: (i === item) ? "" : (ids.get(i.system.container) ?? ""), n: ((i === item) && !one) ? n : null,
      licence: licenceTaken(i), owner: body.uuid, hold: ship ? "" : null, line }));
    const pile = (data.length === 1) ? to.items.find(i => joins(i, data[0])) : null;
    if ( pile ) await pile.update({ "system.quantity": (pile.system.quantity ?? 0) + n }, { sagaStack: true });
    else await to.createEmbeddedDocuments("Item", data, { keepId: true, sagaNoStack: true });
    if ( left ) await item.update({ "system.quantity": left });
    else await body.deleteEmbeddedDocuments("Item", party.map(i => i.id).filter(id => body.items.has(id)), { sagaUndone: true });
    const name = namesOf(item).shown;
    said.push((n > 1) ? (item.system.plural ? `${n} ${item.system.plural}` : `${n} × ${name}`) : name);
  }
  const money = ship ? 0 : divide(body.system.credits ?? 0, credits).take;
  if ( money ) {
    await changeCredits(body, -money, T("lost", { name: to.name }));
    await changeCredits(to, money, T("history", { name: who }));
    said.push(creditText(num(money)));
  }
  if ( !said.length ) return false;
  if ( !user.isGM ) await foundry.documents.ChatMessage.implementation.create({ whisper: game.users.filter(u => u.isGM).map(u => u.id), speaker: { alias: to.name }, content: `<p>${esc(T("told", { who: to.name, name: who, what: "\u0000" })).replace("\u0000", said.map(esc).join(", "))}</p>` });
  return true;
}

/* -------------------------------------------- */
/*  The window                                  */
/* -------------------------------------------- */

const open = new Map();
/** Whom this user takes things for: kept from one body to the next. */
let taker = "";

class LootWindow extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = { classes: ["saga", "saga-attack", "saga-loot"], tag: "div", window: { icon: "fa-solid fa-box-open", resizable: true }, position: { width: 480, height: 560 } };

  constructor(actor) { super({ id: `saga-loot-${actor.uuid.replaceAll(".", "-")}` }); this.uuid = actor.uuid; this.called = nameOf(actor); }

  get title() { return T("title", { name: this.called }); }
  get body() { return actorAt(this.uuid); }

  // (With nobody of theirs at hand the GM says who takes it: the first name of the whole world's would be a guess.)
  #to(all) { const near = [...all.people, ...all.ships], list = [...near, ...all.away]; return list.find(a => a.uuid === taker) ?? list.find(a => a === game.user.character) ?? near.find(a => a.getActiveTokens?.().some(t => t.controlled)) ?? all.people[0] ?? (game.user.isGM ? null : (all.away[0] ?? all.ships[0] ?? null)); }

  /** @override */
  async _renderHTML() {
    const body = this.body, all = takers(body), to = this.#to(all), some = !!(all.people.length || all.away.length || all.ships.length), ship = to?.type === "vehicle", money = body?.system.credits ?? 0, off = to ? "" : " disabled";
    this.to = to?.uuid ?? "";
    const tags = item => {
      const s = item.system, rating = ratingOf(item), out = [], ammo = (item.type === "weapon") ? ammoView(null, item) : null;
      if ( item.type === "weapon" ) out.push([s.damage], [s.group]);
      if ( item.type === "armor" ) out.push([game.i18n.localize(`SAGA.ArmorType.${s.armorType}`)]);
      if ( ammo?.counted ) out.push([T("shots", { left: ammo.left, full: ammo.capacity }), ammo.empty]);
      if ( (s.charges > 0) && ("chargesLeft" in s) ) out.push([game.i18n.format("SAGA.Item.ChargesTag", { left: s.chargesLeft, charges: s.charges })]);
      if ( isLoaded(item) ) out.push([creditText(num(s.credits))], [s.creditsLocked ? game.i18n.format("SAGA.Chip.lockedTo", { name: s.creditsForName }) : game.i18n.localize("SAGA.Chip.anonymous")]);
      if ( s.broken ) out.push([game.i18n.localize("SAGA.Item.Broken"), true]);
      const bare = licenceTaken(item) === "none", word = rating ? game.i18n.localize(`SAGA.Availability.${rating}`) : "";
      if ( rating ) out.push(bare ? [(rating === "licensed") ? T("unlicensed") : T("unlicensedFor", { rating: word }), true] : [word]);
      for ( const u of body.items ) if ( (u.type === "upgrade") && (u.system.fittedTo === item.id) ) out.push([u.name]);
      return out.filter(([text]) => text).map(([text, warn]) => `<span class="tag${warn ? " warn" : ""}">${esc(text)}</span>`).join("");
    };
    const row = ({ item, n, inside }) => { const name = namesOf(item).shown; return `<li data-id="${item.id}"><div class="thing"><img src="${esc(item.img)}" alt=""><div class="what"><b>${esc(name)}</b><span class="tags">${tags(item)}</span></div>
      ${(n > 1) ? `<input type="number" name="n" min="1" max="${n}" step="1" value="${n}" aria-label="${esc(T("howMany", { name }))}"><small>/ ${num(n)}</small>` : ""}
      <button type="button" data-take${off} aria-label="${esc(T("takeOne", { name }))}">${esc(T("take"))}</button></div>${inside.length ? `<ul>${inside.map(row).join("")}</ul>` : ""}</li>`; };
    const rows = body ? lootOf(body.items) : [], part = (key, types) => { const those = rows.filter(r => types.includes(r.item.type)); return those.length ? `<h4>${esc(T(key))}</h4><ul class="things">${those.map(row).join("")}</ul>` : ""; };
    const option = a => `<option value="${esc(a.uuid)}"${(a === to) ? " selected" : ""}>${esc(a.name)}</option>`;
    this.all = rows.map(r => ({ id: r.item.id }));
    return `<header><img src="${esc(body ? faceOf(body) : "")}" alt=""><label><span>${esc(T("for"))}</span><select data-to${some ? "" : " disabled"}>${(some && !to) ? `<option value="" selected>${esc(T("choose"))}</option>` : ""}${all.people.map(option).join("")}${all.away.length ? (all.people.length ? `<optgroup label="${esc(T("elsewhere"))}">${all.away.map(option).join("")}</optgroup>` : all.away.map(option).join("")) : ""}${all.ships.length ? `<optgroup label="${esc(T("holds"))}">${all.ships.map(option).join("")}</optgroup>` : ""}${some ? "" : `<option>${esc(T("nobody"))}</option>`}</select></label>
        ${game.user.isGM ? `<label class="saga-chip"><input type="checkbox" data-shut${body?.getFlag(ID, "lootShut") ? "" : " checked"}><span>${esc(T("players"))}</span></label>` : ""}</header>
      <div class="pile">${(money > 0) ? `<h4>${esc(game.i18n.localize("SAGA.Credits"))}</h4><ul class="things"><li><div class="thing"><span class="sum">${esc(creditText(num(money)))}</span>
          <input type="number" class="wide" name="credits" min="1" max="${money}" step="1" value="${money}" aria-label="${esc(game.i18n.localize("SAGA.Credits"))}"${ship ? " disabled" : ""}><button type="button" data-credits${(to && !ship) ? "" : " disabled"}${ship ? ` data-tooltip="${esc(T("noPurse"))}"` : ""}>${esc(T("take"))}</button></div></li></ul>` : ""}
        ${part("weapons", ["weapon"])}${part("armor", ["armor"])}${part("gear", ["equipment", "upgrade"])}
        ${(rows.length || (money > 0)) ? "" : `<p class="hint">${esc(T("empty"))}</p>`}</div>
      <footer class="form-footer"><button type="button" class="primary" data-all${(to && (rows.length || ((money > 0) && !ship))) ? "" : " disabled"}>${esc(T("everything"))}</button></footer>`;
  }

  /** @override */
  _replaceHTML(result, content) {
    const at = content.querySelector(".pile")?.scrollTop ?? 0;
    content.innerHTML = result;
    content.querySelector(".pile").scrollTop = at;
    content.onclick = event => {
      const b = event.target.closest("button"), li = b?.closest("li[data-id]");
      if ( !b || b.disabled ) return;
      const amount = name => b.parentElement.querySelector(`[name="${name}"]`)?.value;
      if ( "take" in b.dataset ) return this.#take([{ id: li.dataset.id, n: Number(amount("n") ?? 1) }]);
      if ( "credits" in b.dataset ) return this.#take([], Number(amount("credits")));
      if ( "all" in b.dataset ) return this.#take(this.all, this.body?.system.credits ?? 0);
    };
    content.onchange = event => {
      if ( "to" in event.target.dataset ) { taker = event.target.value; return this.render(); }
      if ( "shut" in event.target.dataset ) return this.body?.setFlag(ID, "lootShut", !event.target.checked);
    };
  }

  async #take(picks, credits = 0) {
    const body = this.body, to = actorAt(this.to);
    if ( !body || !to || this.busy ) return;
    // Room in the hold: a player is refused, the GM is told.
    if ( to.type === "vehicle" ) picks = picks.filter(p => { const item = body.items.get(p.id); return item && roomFor(to, item, divide(countOf(item), p.n ?? Infinity).take, "", ""); });
    if ( !picks.length && !(credits > 0) ) return;
    this.busy = true;
    this.element.querySelectorAll(".window-content button").forEach(b => { b.disabled = true; });
    try { if ( (await relay("lootTake", { from: this.uuid, to: to.uuid, picks: picks.map(p => (p.n === undefined) ? { id: p.id } : p), credits })) === false ) ui.notifications.warn(T("gone")); }
    finally { this.busy = false; if ( this.rendered ) this.render(); }
  }

  /** @override */
  _onClose(options) { super._onClose(options); open.delete(this.uuid); }
}

/** Open what a body has on it. */
export function openLoot(actor) {
  if ( !actor || !mayLoot(actor) ) { ui.notifications.warn(T("notOpen")); return null; }
  let app = open.get(actor.uuid);
  if ( !app ) open.set(actor.uuid, app = new LootWindow(actor));
  app.render({ force: true });
  if ( app.rendered ) app.bringToFront();
  return app;
}

/* -------------------------------------------- */
/*  Several of them: a list                     */
/* -------------------------------------------- */

const leftOn = uuid => { const a = actorAt(uuid); if ( !a || !mayLoot(a) ) return { text: T("away"), off: true }; const n = spoilsOf(a); return { text: n ? T((n === 1) ? "thing" : "things", { n }) : T("nothing"), off: !n }; };

/** The bodies of a list, each a button that opens it. */
export const bodyRows = bodies => `<ul class="saga-bodies">${bodies.map(b => { const l = leftOn(b.uuid); return `<li${shutTo(b.uuid) ? " class=\"is-shut\"" : ""}><button type="button" data-body="${esc(b.uuid)}"${l.off ? " disabled" : ""}><img src="${esc(b.img)}" alt=""><b>${esc(b.name)}</b>${shutTo(b.uuid) ? `<i class="fa-solid fa-eye-slash" data-tooltip="${esc(T("shut"))}" aria-label="${esc(T("shut"))}"></i>` : ""}<small>${esc(l.text)}</small></button></li>`; }).join("")}</ul>`;
/** For the GM: whether a body is closed to the players (kept from them, or its token hidden). */
const shutTo = uuid => { const a = game.user.isGM ? actorAt(uuid) : null; return !!a && (!!a.getFlag(ID, "lootShut") || !!tokenOf(a)?.hidden); };
export const bodyOf = actor => ({ uuid: actor.uuid, name: nameOf(actor), img: faceOf(actor) });
export const onBody = event => { const b = event.target.closest("[data-body]"); if ( b && !b.disabled ) openLoot(actorAt(b.dataset.body)); return !!b; };

/** Put the bodies before the players: a card everybody can open them from. */
export async function showPlayers(bodies) {
  // (Whoever was kept from them is not among those shown.)
  const those = bodies.filter(b => { const a = actorAt(b.uuid); return a && isBody(a) && !a.getFlag(ID, "lootShut") && !tokenOf(a)?.hidden && spoilsOf(a); });
  if ( !those.length ) { ui.notifications.warn(T("noneShown")); return null; }
  return foundry.documents.ChatMessage.implementation.create({ speaker: { alias: T("spoils") }, flags: { [ID]: { spoils: { bodies: those } } }, content: `<div class="saga-spoils"></div>` });
}

class SpoilsWindow extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = { id: "saga-spoils", classes: ["saga", "saga-attack", "saga-loot"], tag: "div", window: { icon: "fa-solid fa-box-open", resizable: true, title: "SAGA.Loot.spoils" }, position: { width: 360, height: "auto" } };

  /** @override */
  async _renderHTML() {
    this.bodies = bodiesOn(canvas?.scene).map(bodyOf);
    return `<div class="pile">${this.bodies.length ? bodyRows(this.bodies) : `<p class="hint">${esc(T("noDead"))}</p>`}</div>${game.user.isGM ? `<footer class="form-footer"><button type="button" class="primary" data-show${this.bodies.length ? "" : " disabled"}>${esc(T("show"))}</button></footer>` : ""}`;
  }

  /** @override */
  _replaceHTML(result, content) {
    content.innerHTML = result;
    content.onclick = event => { if ( !onBody(event) && event.target.closest("[data-show]:not(:disabled)") ) showPlayers(this.bodies); };
  }
}
let spoils = null;
export function openSpoils() { spoils ??= new SpoilsWindow(); spoils.render({ force: true }); return spoils; }

/** Something changed hands, or somebody died or got up: whatever shows it is drawn again. */
const refresh = foundry.utils.debounce?.(() => {
  for ( const app of open.values() ) if ( app.rendered && !app.busy ) { if ( app.body && mayLoot(app.body) ) app.render(); else app.close(); }
  if ( spoils?.rendered ) spoils.render();
  for ( const b of document.querySelectorAll(".saga-spoils [data-body]") ) { const l = leftOn(b.dataset.body); b.disabled = l.off; b.querySelector("small").textContent = l.text; }
}, 120) ?? (() => {});

/* -------------------------------------------- */

/** Called at init. */
export function registerLoot() {
  registerChips();
  onRelay("lootTake", onTake);
  addTool("sagaLoot", { group: "encounter", title: "SAGA.Loot.spoils", icon: "saga-art saga-art-loot", open: () => openSpoils() });
  for ( const hook of ["createItem", "updateItem", "deleteItem", "updateActor", "createActiveEffect", "deleteActiveEffect", "updateToken", "deleteToken", "canvasReady"] ) Hooks.on(hook, () => refresh());
  // A player's double-click on a dead enemy opens what it was carrying, in place of a sheet that is not theirs.
  const Base = CONFIG.Token.objectClass, theirs = token => !game.user.isGM && !token.actor?.isOwner && mayLoot(token.actor);
  CONFIG.Token.objectClass = class SagaLootToken extends Base {
    /** @override */
    _canView(user, event) {
      if ( super._canView(user, event) ) return true;
      // (What keeps any token from being opened keeps a body too: another tool in hand, one being dragged.)
      if ( !theirs(this) || !this.layer.active || canvas.regions?._placementContext || this.layer._draggedToken || canvas.controls.ruler?.active || (CONFIG.Canvas.rulerClass.canMeasure && (event?.type === "pointerdown")) ) return false;
      return true;
    }
    /** @override */
    _onClickLeft2(event) {
      if ( !theirs(this) ) return super._onClickLeft2(event);
      if ( !this._propagateLeftClick(event) ) event.stopPropagation();
      openLoot(this.actor);
    }
  };
  // The GM's double-click opens the sheet: the body is in the token's right-click panel.
  Hooks.on("renderTokenHUD", (hud, html) => {
    const actor = hud.object?.actor;
    if ( !game.user.isGM || !isBody(actor) ) return;
    const button = document.createElement("button");
    button.type = "button"; button.className = "control-icon"; button.dataset.tooltip = T("open"); button.setAttribute("aria-label", T("open"));
    button.innerHTML = `<i class="fa-solid fa-box-open" inert></i>`;
    button.addEventListener("click", () => openLoot(actor));
    (html.querySelector(".col.left") ?? html).append(button);
  });
}
