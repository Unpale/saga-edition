/**
 * Ammunition, reloading, and retractable stocks.
 *
 *   - A weapon is loaded with something (a power pack, a clip, a missile) that holds a number of shots.
 *     An attack uses one; autofire uses ten; an option may set its own number (Burst Fire: five).
 *   - A weapon run from a power generator uses none.
 *   - Reloading takes the action the weapon says (a move action unless it says otherwise), provokes
 *     attacks of opportunity, and uses up a spare load carried by the character.
 *   - Folding or extending a retractable stock is a move action. Folded, the weapon counts as a pistol
 *     for proficiency and range, can make attacks of opportunity, and cannot be braced. Extended, it
 *     counts as a rifle and is clumsy in one hand.
 *
 * The pure parts touch nothing of Foundry and can be tested on their own.
 */
import { sfx, ownsOf } from "./sounds.mjs";
import { actionFor } from "./modifiers.mjs";
import { SAGA } from "./config.mjs";
import { takeAction } from "./turn.mjs";
import { takes } from "./loads-rules.mjs";
import { onDistracted } from "./threat.mjs";

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** Whether shots are counted for this weapon now. */
export function countsShots(weapon) {
  return (weapon.ammoCapacity > 0) && !((weapon.generator === "required") || ((weapon.generator === "optional") && weapon.onGenerator));
}

/**
 * Shots an attack uses.
 * @param {object} o
 * @param {boolean} o.autofire
 * @param {number[]} [o.options]   What ticked options set (the first that sets anything wins)
 */
export function shotsFor({ autofire = false, options = [] } = {}) {
  const set = options.find(n => n > 0);
  return set ?? (autofire ? SAGA.autofireShots : 1);
}

/**
 * Take shots from a weapon.
 * @returns {{ok: boolean, left: number}}  ok false: not enough loaded
 */
export function fire(weapon, shots) {
  if ( !countsShots(weapon) ) return { ok: true, left: weapon.ammoLeft ?? 0 };
  if ( (weapon.ammoLeft ?? 0) < shots ) return { ok: false, left: weapon.ammoLeft ?? 0 };
  return { ok: true, left: weapon.ammoLeft - shots };
}

/** The spare load a character carries for a weapon: a piece of equipment named as what the weapon is loaded with. */
export function spareFor(items, type) {
  const want = String(type ?? "").trim().toLowerCase();
  if ( !want ) return null;
  return items.find(item => (item.type === "equipment") && ((item.system.quantity ?? 0) > 0) && !["dropped"].includes(item.system.carry)
    && item.name.trim().toLowerCase().replace(/s$/, "") === want.replace(/s$/, "")) ?? null;
}

/** The other position of a stock. */
export function otherStock(stock) {
  return stock === "folded" ? "extended" : "folded";
}

/* -------------------------------------------- */

const A = (key, data) => game.i18n.format(`SAGA.Ammo.${key}`, data);

/** How many spare loads of a kind a character carries. */
export function sparesOf(items, type) {
  const want = String(type ?? "").trim().toLowerCase().replace(/s$/, "");
  if ( !want ) return 0;
  return items.filter(item => (item.type === "equipment") && (item.system.carry !== "dropped") && (item.name.trim().toLowerCase().replace(/s$/, "") === want))
    .reduce((sum, item) => sum + (item.system.quantity ?? 0), 0);
}

/**
 * What a weapon's ammunition gauge shows: what it is loaded with, how full it is, and the spares its owner
 * carries. null: the weapon counts no shots, or the world counts none.
 */
export function ammoView(actor, item) {
  const s = item?.system;
  if ( !s || !tracksAmmo() || !(s.ammoCapacity > 0) ) return null;
  const counted = countsShots(s), left = Math.max(0, s.ammoLeft ?? 0);
  const spares = !actor ? null : s.loads ? actor.items.filter(i => takes(s, i)).reduce((n, i) => n + (i.system.quantity ?? 1), 0) : s.formAmmo ? null : sparesOf(actor.items.contents, s.ammoType);
  return { type: (s.formAmmo ? s.activeForm.label : s.ammoType) || A("ammunition"), left, capacity: s.ammoCapacity, pct: Math.round(Math.min(1, left / s.ammoCapacity) * 100), counted, action: s.reloadAction,
    empty: counted && (left <= 0), low: counted && (left > 0) && (left <= s.ammoCapacity * 0.2),
    spares, spareLabel: (spares === null) ? "" : A(spares ? "spares" : "noSpares", { count: spares }),
    note: counted ? "" : game.i18n.localize("SAGA.Ammo.onGenerator") };
}

/** The gauge as HTML, for windows that are built in script. */
export function ammoGaugeHTML(view, { reload = false } = {}) {
  if ( !view ) return "";
  const e = text => foundry.utils.escapeHTML(String(text ?? ""));
  return `<div class="saga-ammo${view.empty ? " empty" : view.low ? " low" : ""}">
    <i class="fa-solid fa-car-battery" inert></i><span class="kind">${e(view.type)}</span>
    ${view.counted ? `<span class="bar"><i style="width:${view.pct}%"></i></span><span class="num">${view.left} / ${view.capacity}</span>` : `<span class="note">${e(view.note)}</span>`}
    ${view.spareLabel ? `<span class="spare">${e(view.spareLabel)}</span>` : ""}
    ${reload ? `<button type="button" data-reload data-tooltip="${e(game.i18n.localize("SAGA.Ammo.reloadTip"))}">${e(game.i18n.localize("SAGA.Ammo.reload"))}</button>` : ""}
  </div>`;
}

/** Whether the world counts ammunition at all: a setting of the GM's. */
export const tracksAmmo = () => SAGA.options?.ammunitionTracking !== false;

export function registerAmmo() {
  SAGA.options ??= {};
  game.settings.register("saga-edition", "ammunitionTracking", {
    name: "SAGA.Settings.ammunitionTracking.name", hint: "SAGA.Settings.ammunitionTracking.hint", scope: "world", config: true, type: Boolean, default: true,
    onChange: value => { SAGA.options.ammunitionTracking = !!value; for ( const actor of (game.actors ?? []) ) if ( actor.sheet?.rendered ) actor.sheet.render(); }
  });
  SAGA.options.ammunitionTracking = !!game.settings.get("saga-edition", "ammunitionTracking");
}
const say = (actor, text) => foundry.documents.ChatMessage.implementation.create({
  speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), content: `<p>${foundry.utils.escapeHTML(text)}</p>`
});

/** So many are left in it: in the form that has shots of its own, or of what it fires (loads.mjs), or in its load. */
async function store(item, left) {
  const s = item.system;
  if ( s.loads ) return (await import("./loads.mjs")).fireLoad(item);
  if ( s.formAmmo ) return item.update({ "system.forms": item._source.system.forms.map(f => (f.label === s.activeForm.label) ? { ...f, ammoLeft: left } : f) });
  return item.update({ "system.ammoLeft": left });
}

/** The shots an attack with a weapon really takes: more for the form it is in, or on stun. */
const shotsTaken = (s, shots, stun) => (shots * (s.formShots || 1)) + (((stun ?? ((s.stun === "only") || ((s.stun === "setting") && s.stunOn))) && s.stunShots) ? s.stunShots : 0);

/** Not enough is loaded: said, and with a spare load in the gear reloading is offered there and then. It takes its action, so the attack is off either way. */
async function runDry(item, shots) {
  const s = item.system, actor = item.parent, spare = (actor && !s.formAmmo) ? spareFor(actor.items.contents, s.ammoType) : null;
  sfx("empty", { actor, own: ownsOf(item) });
  const said = A(s.ammoLeft > 0 ? "notEnough" : "empty", { weapon: item.name, need: shots, left: s.ammoLeft ?? 0 });
  if ( !spare || !actor.isOwner ) { ui.notifications.warn(said); return false; }
  const sure = await foundry.applications.api.DialogV2.confirm({ window: { title: A("reload") },
    content: `<p>${foundry.utils.escapeHTML(said)}</p><p>${foundry.utils.escapeHTML(A("reloadNow", { type: spare.name, left: spare.system.quantity }))}</p>`, rejectClose: false });
  if ( sure ) await reload(actor, item);
  return false;
}

/**
 * Whether a weapon holds the shots an attack takes, asked before anything of the attack is chosen on the map or paid for. Takes none.
 * @returns {Promise<boolean>} false: not enough loaded, and the attack is off
 */
export async function enoughShots(item, shots, { stun = null } = {}) {
  const s = item?.system, primed = item?.getFlag?.("saga-edition", "primed");
  if ( !s || !tracksAmmo() || !countsShots(s) ) return true;
  const need = primed?.ready ? (s.primeShots || shots) : primed ? shots : shotsTaken(s, shots, stun);
  return fire(s, need).ok || runDry(item, need);
}

/**
 * An attack is about to be made with a weapon: its shots are taken.
 * @returns {Promise<boolean>} false: not enough loaded, and the attack is off
 */
export async function useShots(item, shots, { stun = null } = {}) {
  const s = item?.system;
  if ( !s ) return true;
  // Primed: the next attack uses the primed shot, if it was ready; made too soon, the priming is lost.
  const primed = item.getFlag?.("saga-edition", "primed");
  if ( primed && item.isOwner ) { await item.unsetFlag("saga-edition", "primed"); if ( primed.ready ) { await item.setFlag("saga-edition", "primedShot", true); shots = s.primeShots || shots; } }
  else shots = shotsTaken(s, shots, stun);
  // (Shots that leave it are counted for a barrel that overheats, whether or not its ammunition is.)
  const heat = () => import("./parts.mjs").then(m => m.shotsLeft(item, shots));
  if ( !tracksAmmo() || !countsShots(s) ) { await heat(); return true; }
  const fired = fire(s, shots);
  if ( !fired.ok ) return runDry(item, shots);
  if ( item.isOwner && item.parent ) await store(item, fired.left);
  await heat();
  return true;
}

/** Reload a weapon. */
export async function reload(actor, item) {
  const s = item.system;
  if ( s.loads ) return (await import("./loads.mjs")).loadUp(actor, item);
  if ( !tracksAmmo() || !(s.ammoCapacity > 0) ) return;
  if ( s.ammoLeft >= s.ammoCapacity ) return ui.notifications.info(A("full", { weapon: item.name }));
  const spare = s.formAmmo ? null : spareFor(actor.items.contents, s.ammoType);
  if ( !spare ) {
    const sure = await foundry.applications.api.DialogV2.confirm({ window: { title: A("reload") },
      content: `<p>${foundry.utils.escapeHTML(A("noSpare", { type: (s.formAmmo ? s.activeForm.label : s.ammoType) || A("ammunition"), weapon: item.name }))}</p>`, rejectClose: false });
    if ( !sure ) return;
  }
  const cost = actionFor(actor.system.modifiers?.reminders, "reload", s.reloadAction);
  if ( !(await takeAction(actor, cost.kind, { times: cost.times, what: A("reloading", { weapon: item.name }), deed: "handle" })) ) return;
  // Loading a weapon lets the guard down.
  onDistracted(actor, "load");
  if ( spare ) await spare.update({ "system.quantity": spare.system.quantity - 1 });
  await store(item, s.ammoCapacity);
  return say(actor, A(spare ? "reloadedWith" : "reloaded", { name: actor.name, weapon: item.name, type: s.ammoType, left: spare ? spare.system.quantity : 0 }));
}

/** Fold or extend a weapon's stock: a move action. */
export async function toggleStock(actor, item) {
  const s = item.system;
  if ( !s.stock ) return;
  const to = otherStock(s.stock);
  if ( !(await takeAction(actor, SAGA.stock.action, { what: A(`stock.${to}`, { weapon: item.name }), deed: "handle" })) ) return;
  return item.update({ "system.stock": to });
}
