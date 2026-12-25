/**
 * Heirloom items: a weapon, armor or other gear that was there when a destiny was fulfilled, or when its owner died
 * pursuing one, and keeps a benefit from it for whoever has it next.
 *
 * Which benefit is the item's `heirloom` field. What each does is in SAGA.heirlooms, written onto the item as ordinary
 * modifiers and effects marked `heirloom` when the field is set, and taken off again when it is cleared. A lightsaber
 * that is one can be attuned to by somebody other than its builder: see blades.mjs.
 */
import { SAGA } from "./config.mjs";

const ID = "saga-edition";
const L = (key, data) => data ? game.i18n.format(`SAGA.Heirloom.${key}`, data) : game.i18n.localize(`SAGA.Heirloom.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));

/** Heirloom items are an optional rule (Legacy Era Campaign Guide, p. 97): a world setting, off unless the GM turns it on. One already made keeps its benefit either way. */
export const heirloomsOn = () => !!SAGA.options?.heirloomItems;

/** The gear that can be one. */
export const HEIRLOOM_TYPES = ["weapon", "armor", "equipment"];

/** An item's own lines without those of an heirloom, and with those of this kind. Takes and gives plain data. */
export function heirloomLines({ modifiers = [], effects = [] }, kind, words = key => key) {
  const has = SAGA.heirlooms[kind] ?? {}, own = list => list.filter(x => !x.heirloom);
  const said = x => ({ ...x, heirloom: true, ...(x.condition ? { condition: words(x.condition) } : {}), ...(x.label ? { label: words(x.label) } : {}) });
  return { modifiers: [...own(modifiers), ...(has.modifiers ?? []).map(said)], effects: [...own(effects), ...(has.effects ?? []).map(said)] };
}

/** An heirloom, and its owner's signature device, leave room for one more modification than the rules allow. In the shape of something fitted to it. */
export const roomFor = item => [(item?.system?.heirloom && SAGA.heirlooms[item.system.heirloom]?.oneMoreOf) || "", item?.system?.signature ? "modification" : ""].filter(Boolean).map(oneMoreOf => ({ name: "", alone: "", oneMoreOf }));

/** What of a character's could become one: gear of their own that is there, one of a kind. */
export const mayBecome = actor => HEIRLOOM_TYPES.flatMap(type => actor.itemTypes?.[type] ?? []).filter(i => !i.system.heirloom && !i.system.natural && !i.system.useOnly && (i.system.carry !== "dropped") && !((i.system.quantity ?? 1) > 1));

/** The two choices, for a dialog: which item, and which benefit. `none` names the choice of making none. */
export function heirloomFields(actor, none = "") {
  if ( !heirloomsOn() ) return "";
  const order = ["held", "worn", "carried", "stowed"], items = mayBecome(actor).sort((a, b) => (order.indexOf(a.system.carry) - order.indexOf(b.system.carry)) || a.name.localeCompare(b.name));
  if ( !items.length ) return "";
  const group = type => { const of = items.filter(i => i.type === type); return of.length ? `<optgroup label="${esc(none ? L("make", { type: game.i18n.localize(`TYPES.Item.${type}`) }) : game.i18n.localize(`TYPES.Item.${type}`))}">${of.map(i => `<option value="${i.id}">${esc(i.system.nickname || i.name)}</option>`).join("")}</optgroup>` : ""; };
  return `<div class="form-group"><label>${esc(L(none ? "insteadOf" : "which"))}</label><div class="form-fields"><select name="heirloom">${none ? `<option value="">${esc(none)}</option>` : ""}${HEIRLOOM_TYPES.map(group).join("")}</select></div></div>
    <div data-heirloom${none ? " hidden" : ""}><div class="form-group"><label>${esc(L("benefit"))}</label><div class="form-fields"><select name="heirloomKind">${Object.keys(SAGA.heirlooms).map(k => `<option value="${k}">${esc(L(`kind.${k}`))}</option>`).join("")}</select></div></div>
    <p class="hint" data-heirloom-says>${esc(L(`does.${Object.keys(SAGA.heirlooms)[0]}`))}</p></div>`;
}

/** Keep such a dialog to what matters: the benefit once an item is picked, the ordinary reward while none is. */
export function wireHeirloomFields(root) {
  const item = root.querySelector("select[name=heirloom]"), kind = root.querySelector("select[name=heirloomKind]");
  if ( !item ) return;
  item.addEventListener("change", () => {
    root.querySelector("[data-heirloom]").hidden = !item.value;
    for ( const el of root.querySelectorAll("[data-reward]") ) el.hidden = !!item.value;
  });
  kind.addEventListener("change", () => { root.querySelector("[data-heirloom-says]").textContent = L(`does.${kind.value}`); });
}

/** Make an item one, and write it in the item's history. A blade its builder is attuned to stays theirs alone. */
export async function makeHeirloom(actor, item, kind, how = "fulfilled") {
  if ( !item || !(kind in SAGA.heirlooms) ) return null;
  const s = item.system;
  await item.update({ "system.heirloom": kind, "system.heirloomOf": actor.name, ...((s.selfBuilt && !s.attunedTo) ? { "system.attunedTo": actor.uuid } : {}) });
  const { logHistory } = await import("./history.mjs");
  await logHistory(item, L(`history.${how}`, { name: actor.name }));
  return item;
}

/** What is said of a new one. */
export const heirloomCard = item => `<p><strong>${esc(L("card", { item: item.system.nickname || item.name, kind: L(`kind.${item.system.heirloom}`) }))}</strong></p><p>${esc(L(`does.${item.system.heirloom}`))}</p>`;

/** Somebody died pursuing their destiny, and leaves an heirloom in place of what their death would otherwise bring. */
export async function leaveHeirloom(actor) {
  if ( !game.user.isGM || !heirloomsOn() ) return;
  const fields = heirloomFields(actor);
  if ( !fields ) return ui.notifications.warn(L("nothing", { name: actor.name }));
  const picked = await foundry.applications.api.DialogV2.prompt({
    window: { title: L("leave"), icon: "fa-solid fa-gem" }, classes: ["saga", "saga-roll-window"], position: { width: 460 },
    content: `<div class="saga-roll-dialog"><p class="hint">${esc(L("leaveHint", { name: actor.name }))}</p>${fields}</div>`, render: (event, dialog) => wireHeirloomFields(dialog.element),
    ok: { label: L("leaveButton"), callback: (event, button) => new foundry.applications.ux.FormDataExtended(button.form).object }, rejectClose: false
  });
  const item = picked && await makeHeirloom(actor, actor.items.get(picked.heirloom), picked.heirloomKind, "died");
  if ( !item ) return;
  const Message = foundry.documents.ChatMessage.implementation;
  return Message.create({ speaker: Message.getSpeaker({ actor }), content: `<div class="saga-destiny-card">${heirloomCard(item)}</div>` });
}

export function registerHeirlooms() {
  // The field set, by a destiny or by hand on the item's sheet: what the benefit does goes on the item, and the old one's off it.
  Hooks.on("preUpdateItem", (item, change) => {
    const to = foundry.utils.getProperty(change, "system.heirloom");
    if ( (to === undefined) || !HEIRLOOM_TYPES.includes(item.type) || (to === item.system.heirloom) ) return;
    const now = item.system.toObject(), given = foundry.utils.getProperty(change, "system") ?? {};
    const lines = heirloomLines({ modifiers: Array.isArray(given.modifiers) ? given.modifiers : now.modifiers, effects: Array.isArray(given.effects) ? given.effects : now.effects }, to, key => L(`line.${key}`));
    foundry.utils.setProperty(change, "system.modifiers", lines.modifiers);
    foundry.utils.setProperty(change, "system.effects", lines.effects);
  });
}
