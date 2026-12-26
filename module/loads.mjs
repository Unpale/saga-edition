/**
 * A weapon that fires other weapons: a grenade launcher and its grenades.
 *
 * `loads` is the weapon group it takes (Grenades), `loadsNot` names those it does not, `loadsDice` how many dice more or less they deal out of it.
 * Loading it (its reload action) takes them out of its user's gear and keeps each whole in `loaded`: { name, img, system, fired }. The one that is
 * fired is `chamber`: as it is worked out (WeaponData#prepareBaseData) the weapon has that one's damage, types, stun setting, area, defense, effects
 * and what it leaves behind; its attack, range and handling stay its own. One fired stays there until the next is chosen, so that its card still finds it.
 */
import { takeAction } from "./turn.mjs";
import { actionFor } from "./modifiers.mjs";
import { live, takes, kindsIn } from "./loads-rules.mjs";

const T = (key, data) => data ? game.i18n.format(`SAGA.Loads.${key}`, data) : game.i18n.localize(`SAGA.Loads.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));

/** Before an attack: which of them is fired. False: it is empty, or the attack was called off. */
export async function chooseLoad(actor, item) {
  const kinds = kindsIn(item._source.system.loaded);
  if ( !kinds.length ) {
    const some = actor.items.some(i => takes(item.system, i));
    if ( !some || !actor.isOwner ) { ui.notifications.warn(T("empty", { weapon: item.name, what: item.system.loads })); return false; }
    await loadUp(actor, item);
    return false;
  }
  let one = kinds[0];
  if ( kinds.length > 1 ) {
    const got = await (await import("./picker.mjs")).pickFrom(kinds.map(k => ({ id: String(k.i), name: k.name, img: k.img, words: T("left", { n: k.n }) })), { title: item.name });
    if ( !got ) return false;
    one = kinds.find(k => String(k.i) === got.id);
  }
  if ( (item.system.chamber !== one.i) && item.isOwner ) await item.update({ "system.chamber": one.i });
  return true;
}
/** The one in the chamber is gone. */
export const fireLoad = item => item.update({ "system.loaded": item._source.system.loaded.map((l, i) => (i === item.system.chamber) ? { ...l, fired: true } : l) });

/** Load it: out of the gear, as many as there is room for, of whichever kinds are said; for its reload action. */
export async function loadUp(actor, item) {
  const s = item.system, still = live(item._source.system.loaded), room = (s.ammoCapacity || 1) - still.length, gear = actor.items.filter(i => takes(s, i));
  if ( room <= 0 ) return ui.notifications.info(game.i18n.format("SAGA.Ammo.full", { weapon: item.name }));
  if ( !gear.length ) return ui.notifications.warn(T("none", { name: actor.name, what: s.loads }));
  let rest = room;
  const first = gear.map(g => { const n = Math.min(rest, g.system.quantity ?? 1); rest -= n; return n; });
  const got = await foundry.applications.api.DialogV2.prompt({ window: { title: T("title", { weapon: item.name }), icon: "fa-solid fa-bomb" }, classes: ["saga", "saga-roll-window"], position: { width: 420 }, rejectClose: false,
    content: `<div class="saga-roll-dialog saga-attack saga-set-charge saga-bomb"><p class="hint">${esc(T("room", { n: room }))}</p>${gear.map((g, i) => `<div class="form-group"><label>${esc(g.name)} <small>${g.system.quantity ?? 1}</small></label><div class="form-fields"><input type="number" name="n.${i}" min="0" max="${Math.min(room, g.system.quantity ?? 1)}" step="1" value="${first[i]}"></div></div>`).join("")}</div>`,
    ok: { label: T("load"), icon: "fa-solid fa-bomb", callback: (event, button) => gear.map((g, i) => Math.max(0, Math.min(g.system.quantity ?? 1, Math.floor(Number(button.form.elements[`n.${i}`].value) || 0)))) } });
  const all = got?.reduce((n, x) => n + x, 0) ?? 0;
  if ( !all ) return;
  if ( all > room ) return ui.notifications.warn(T("tooMany", { weapon: item.name, n: room }));
  const cost = actionFor(actor.system.modifiers?.reminders, "reload", s.reloadAction);
  if ( !(await takeAction(actor, cost.kind, { times: cost.times, what: game.i18n.format("SAGA.Ammo.reloading", { weapon: item.name }), deed: "handle" })) ) return;
  const add = [];
  for ( const [i, g] of gear.entries() ) {
    if ( !got[i] ) continue;
    const { system } = g.toObject();
    for ( let k = 0; k < got[i]; k++ ) add.push({ name: g.name, img: g.img, system, fired: false });
    // (A stack counts down; a line of one is gone.)
    const q = g.system.quantity ?? 1;
    if ( g.system.stackable || (q > got[i]) ) await g.update({ "system.quantity": q - got[i] }); else await g.delete();
  }
  await item.update({ "system.loaded": [...still.map(({ i, ...l }) => l), ...add], "system.chamber": 0 });
  return foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }),
    content: `<p>${esc(T("loaded", { name: actor.name, weapon: item.name, what: kindsIn(item._source.system.loaded).map(k => (k.n > 1) ? `${k.n} × ${k.name}` : k.name).join(", ") }))}</p>` });
}
