/**
 * A tether fired from a weapon (an ascension gun's grappling dart on its rope).
 *
 * An effect with `tether` (the squares the dart reaches) fires it at a point picked on the map, so many squares up or
 * down; the rope then holds between the token and that point (the token's flag `tether`: { x, y, up, item }). Used again,
 * the wielder rides the line `tetherSpeed` squares toward the point, rising or sinking with it, or lets go. Each firing
 * uses one of the effect's `tetherRopes`; with none left the same Use puts in new ones, up to `tetherMost`, out of gear marked `rope`. Nothing here knows any weapon: it is all the effect's fields.
 *
 * Firing the dart is firing the weapon: the action its effect names, else a standard action (SAGA.tether.fire). Riding the line is movement:
 * a move action (SAGA.tether.ride), and no more than `tetherSpeed` squares in a round of a fight (the token's flag `tetherRode`). A player
 * without the action, or with the round's squares ridden, is refused; the GM is warned and may go on. What the line lifts (`tetherLifts`,
 * kilograms) is set against its rider's own weight (`bodyWeight`; not known, it is left out) and what they carry.
 */
import { SAGA } from "./config.mjs";

const ID = "saga-edition";
const T = (key, data) => data ? game.i18n.format(`SAGA.Tether.${key}`, data) : game.i18n.localize(`SAGA.Tether.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));

/* -------------------------------------------- */
/*  Pure                                        */
/* -------------------------------------------- */

/** How long a line is from a place to a point so many squares away along the ground and so many up or down: in squares. */
export const lineLength = (along, up) => Math.round(Math.hypot(along, up) * 100) / 100;

/**
 * One ride along the line: where it ends.
 * @param {{x: number, y: number, up: number}} from   Where the rider is: pixels, and squares of height
 * @param {{x: number, y: number, up: number}} to     The point the dart holds at
 * @param {number} speed                              Squares a ride covers
 * @param {number} size                               Pixels a square
 * @returns {{x: number, y: number, up: number, moved: number, there: boolean}}
 */
export function rideTo(from, to, speed, size) {
  const along = Math.hypot(to.x - from.x, to.y - from.y) / size, rise = to.up - from.up, left = Math.hypot(along, rise);
  if ( !(left > 0) || (speed >= left) ) return { x: to.x, y: to.y, up: to.up, moved: Math.round(left * 100) / 100, there: true };
  const f = speed / left;
  return { x: from.x + ((to.x - from.x) * f), y: from.y + ((to.y - from.y) * f), up: Math.round((from.up + (rise * f)) * 100) / 100, moved: speed, there: false };
}

/**
 * How many squares of a ride are left this round.
 * @param {number} speed                                   Squares the line covers in a round
 * @param {{fight: string, round: number, n: number}} rode What was ridden, and when (the token's flag)
 * @param {{id: string, round: number}|null} fight         The fight under way: none, and nothing is counted
 */
export const rideLeft = (speed, rode, fight) => (fight && rode && (rode.fight === fight.id) && (rode.round === fight.round)) ? Math.max(0, Math.round((speed - rode.n) * 100) / 100) : speed;

/** What hangs on the line, in kilograms: the rider, where their own weight is known, and what they carry. */
export const onLine = (body, carried) => Math.round(((body ?? 0) + (carried ?? 0)) * 10) / 10;

/** Whether that is more than the line lifts (0: no figure for the line). */
export const tooHeavy = (lifts, weight) => (lifts > 0) && (weight > lifts);

/* -------------------------------------------- */
/*  On the map                                  */
/* -------------------------------------------- */

const say = (actor, text) => foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), content: `<p>${esc(text)}</p>` });
/** Height on the map is kept in the scene's own units: a square is so many of them. */
const perSquare = scene => scene.grid.distance || 1;
const fightNow = actor => [game.combat, ...(game.combats ?? [])].filter(Boolean).find(c => c.started && c.combatants.some(x => x.actor === actor)) ?? null;

/** The action a firing or a ride takes: with none left a player is refused, the GM is warned and may go on. */
const pay = async (actor, kind, what) => (await import("./turn.mjs")).needAction(actor, kind, { what });

/** The ropes left in it: those of the form it is fired in, where that counts its own shots, else the effect's. And writing them. */
const formOf = (item, def) => { const i = def.inForm ? (item._source.system.forms ?? []).findIndex(f => (f.label === def.inForm) && Number.isInteger(f.ammo)) : -1; return (i < 0) ? null : i; };
export const ropesLeft = (item, def) => { const i = formOf(item, def); return (i === null) ? (def.tetherRopes ?? 0) : (item._source.system.forms[i].ammoLeft ?? item._source.system.forms[i].ammo); };
function setRopes(item, index, def, n) {
  const i = formOf(item, def);
  if ( i !== null ) return item.update({ "system.forms": item._source.system.forms.map((f, k) => (k === i) ? { ...f, ammoLeft: n } : f) });
  const effects = item.system.toObject().effects;
  effects[index].tetherRopes = n;
  return item.update({ "system.effects": effects });
}

/** The gear of a character's that can be a new rope for one (kind: "rope" or "cable"). (A copy made before the field was goes by what it was copied from.) */
export async function ropesOf(actor, kind = "rope") {
  const pack = game.packs.get(`${ID}.equipment`), known = pack ? await pack.getIndex({ fields: [`system.${kind}`] }) : [];
  return actor.items.filter(i => (i.type === "equipment") && ((i.system.quantity ?? 1) > 0) && (i.system.carry !== "dropped") && (i.system[kind] || known.find(e => e.uuid === i._stats?.compendiumSource)?.system?.[kind]));
}

/** How many new ropes go in: as many as there is room for, or as there are. */
export const newRopes = (left, most, have) => Math.max(0, Math.min((most ?? 0) - (left ?? 0), have));

/** Its ropes are used up: new ones out of its user's gear, for the action that loading the weapon takes. */
async function loadRope(actor, item, index, def) {
  // (One thing of that gear may be several ropes: it takes no more of them than it has to.)
  const per = Math.max(1, def.tetherPer ?? 1), ropes = await ropesOf(actor, def.tetherTakes || "rope"), have = ropes.reduce((n, i) => n + (i.system.quantity ?? 1), 0) * per, n = newRopes(ropesLeft(item, def), def.tetherMost, have);
  if ( !n ) { ui.notifications.warn(T("noRope", { name: item.name })); return false; }
  const { actionFor } = await import("./modifiers.mjs"), cost = actionFor(actor.system.modifiers?.reminders, "reload", item.system.reloadAction || "move");
  const yes = await foundry.applications.api.DialogV2.confirm({ window: { title: item.name, icon: "fa-solid fa-link" }, rejectClose: false, content: `<p>${esc(T((n > 1) ? "loadAsk" : "loadAskOne", { n, name: ropes[0].name, action: game.i18n.localize(`SAGA.Action.${cost.kind}`) }))}</p>`, yes: { label: T("load") } });
  if ( !yes || !(await pay(actor, cost.kind, `${item.name}: ${T("load")}`)) ) return false;
  let left = Math.ceil(n / per);
  for ( const r of ropes ) { const q = r.system.quantity ?? 1, take = Math.min(q, left); if ( !take ) break; left -= take; if ( q > take ) await r.update({ "system.quantity": q - take }); else await r.delete(); }
  const now = ropesLeft(item, def) + n;
  await setRopes(item, index, def, now);
  await say(actor, T("loaded", { name: actor.name, item: item.name, n: now }));
  return true;
}

/**
 * The Use of a tether: fire it, or with one holding, ride it or let go.
 * @returns {Promise<boolean>} whether anything was done
 */
export async function useTether(actor, item, index, def) {
  if ( !canvas?.ready ) return false;
  const token = actor.getActiveTokens?.()[0]?.document ?? null;
  if ( !token ) { ui.notifications.warn(T("noToken", { name: actor.name })); return false; }
  const scene = token.parent, size = scene.grid.size, held = token.getFlag(ID, "tether");
  const mid = { x: token.x + (token.width * size / 2), y: token.y + (token.height * size / 2), up: (token.elevation ?? 0) / perSquare(scene) };
  if ( held && (held.item === item.uuid) ) {
    // (Down it slides, where that is faster than it is pulled up.)
    if ( (def.tetherDown > 0) && (held.up < mid.up) ) def = { ...def, tetherSpeed: def.tetherDown };
    const how = await foundry.applications.api.DialogV2.wait({ window: { title: item.name, icon: "fa-solid fa-link" }, rejectClose: false,
      content: `<p>${esc(T("holds", { n: lineLength(Math.hypot(held.x - mid.x, held.y - mid.y) / size, held.up - mid.up), speed: def.tetherSpeed }))}</p>`,
      buttons: [...((def.tetherSpeed > 0) ? [{ action: "ride", label: T("ride", { speed: rideLeft(def.tetherSpeed, token.getFlag(ID, "tetherRode"), fightNow(actor)) || def.tetherSpeed, action: game.i18n.localize(`SAGA.Action.${SAGA.tether.ride}`) }), icon: "fa-solid fa-angles-up", default: true }] : []), { action: "go", label: T("letGo"), icon: "fa-solid fa-link-slash" }] });
    if ( how === "go" ) { await token.unsetFlag(ID, "tether"); await say(actor, T("released", { name: actor.name })); return true; }
    if ( how !== "ride" ) return false;
    // No more of the line in one round than it covers: a player is refused, the GM is told and may go on.
    const fight = fightNow(actor), rode = token.getFlag(ID, "tetherRode");
    let left = rideLeft(def.tetherSpeed, rode, fight);
    if ( !(left > 0) ) { ui.notifications.warn(T("rodeAll", { name: actor.name, speed: def.tetherSpeed })); if ( !game.user.isGM ) return false; left = def.tetherSpeed; }
    // More on the rider than the line lifts.
    const body = actor.system.bodyWeight ?? 0, hangs = onLine(body, actor.system.load?.weight);
    if ( tooHeavy(def.tetherLifts ?? 0, hangs) ) { ui.notifications.warn(T(body ? "tooHeavyAll" : "tooHeavy", { name: actor.name, n: hangs, lifts: def.tetherLifts })); if ( !game.user.isGM ) return false; }
    if ( !(await pay(actor, SAGA.tether.ride, `${item.name}: ${T("riding")}`)) ) return false;
    const r = rideTo(mid, held, left, size), spot = canvas.grid.getSnappedPoint({ x: r.x - (token.width * size / 2), y: r.y - (token.height * size / 2) }, { mode: CONST.GRID_SNAPPING_MODES.TOP_LEFT_VERTEX });
    // (The ride's own action is paid: the turn's movement is not charged for these squares again, `sagaPaid`. All else a move sets off still happens.)
    await token.update({ x: spot.x, y: spot.y, elevation: Math.round(r.up * perSquare(scene) * 100) / 100, ...(r.there ? { [`flags.${ID}.tether`]: new foundry.data.operators.ForcedDeletion() } : {}),
      ...(fight ? { [`flags.${ID}.tetherRode`]: { fight: fight.id, round: fight.round, n: Math.round(((def.tetherSpeed - left) + r.moved) * 100) / 100 } } : {}) }, { sagaPaid: true });
    await say(actor, T(r.there ? "arrived" : "rode", { name: actor.name, n: r.moved }));
    return true;
  }
  if ( !(ropesLeft(item, def) > 0) ) return loadRope(actor, item, index, def);
  const P = await import("./placement.mjs"), at = await P.pickCorner({ hint: T("aim", { name: item.name, reach: def.tether }) });
  if ( !at ) return false;
  const picked = await foundry.applications.api.DialogV2.prompt({ window: { title: item.name, icon: "fa-solid fa-link" }, rejectClose: false,
    content: `<div class="saga-roll-dialog"><div class="form-group"><label>${esc(T("height"))}</label><div class="form-fields"><input type="number" name="up" step="1" value="0" autofocus></div></div></div>`,
    ok: { label: T("fire"), icon: "fa-solid fa-link", callback: (event, button) => Number(button.form.elements.up.value) || 0 } });
  if ( (picked === null) || (picked === undefined) ) return false;
  const up = mid.up + picked, long = lineLength(Math.hypot(at.x - mid.x, at.y - mid.y) / size, picked);
  // Farther than the rope reaches: a player is refused, the GM is told and may.
  if ( long > def.tether ) { ui.notifications.warn(T("tooFar", { n: long, reach: def.tether })); if ( !game.user.isGM ) return false; }
  if ( !(await pay(actor, def.action || SAGA.tether.fire, `${item.name}: ${T("fire")}`)) ) return false;
  const now = Math.max(0, ropesLeft(item, def) - 1);
  await setRopes(item, index, def, now);
  await token.setFlag(ID, "tether", { x: at.x, y: at.y, up, item: item.uuid });
  await say(actor, T("fired", { name: actor.name, item: item.name, n: long, left: now }));
  return true;
}
