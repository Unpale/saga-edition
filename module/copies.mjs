/**
 * Copies kept up to date.
 *
 * What a character owns is a copy of a compendium entry, made on the day it was added. When the entry later gains a
 * field (an upgrade's lines, where a piece of gear is worn, an effect's new switch), the copy does not have it, and
 * behaves as it did before. This brings such copies up: every field of the copy that is still as a new, empty item
 * has it, and that the entry now fills, is taken from the entry. Nothing a copy has of its own is touched, and what
 * a copy is in the middle of (how many, where it is carried, what is left in it: SAGA.copies.keep) is never taken.
 *
 * The GM's button is in the game settings: it says what would change, and does it when told to.
 */

import { SAGA } from "./config.mjs";

const ID = "saga-edition";
const C = (key, data) => data ? game.i18n.format(`SAGA.Copies.${key}`, data) : game.i18n.localize(`SAGA.Copies.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/* -------------------------------------------- */
/*  Pure                                        */
/* -------------------------------------------- */

/**
 * The fields a copy takes from its entry: those it still has as a blank item has them, and the entry has otherwise.
 * @param {object} copy      The copy's system data
 * @param {object} source    The entry's system data
 * @param {object} initial   A blank item's system data
 * @param {string[]} keep    Fields that are the copy's own state, never taken
 * @returns {Record<string, any>} field: the entry's value
 */
export function fillFrom(copy, source, initial, keep = []) {
  const out = {};
  for ( const key of Object.keys(source ?? {}) ) {
    if ( keep.includes(key) || !(key in (initial ?? {})) ) continue;
    if ( same(copy?.[key], initial[key]) && !same(source[key], initial[key]) ) out[key] = source[key];
  }
  return out;
}

/* -------------------------------------------- */
/*  In the world                                */
/* -------------------------------------------- */

let index = null;
/** Every entry of the system's item packs, by type and name. */
async function entries() {
  if ( index ) return index;
  index = new Map();
  for ( const pack of game.packs.filter(p => (p.metadata.packageName === ID) && (p.documentName === "Item")) )
    for ( const e of await pack.getIndex() ) index.set(`${e.type}|${e.name.trim().toLowerCase()}`, e.uuid);
  return index;
}

/** The entry a copy was made from: the one it remembers, or the one of its type and name. */
async function entryOf(item) {
  const known = item._stats?.compendiumSource;
  if ( known?.startsWith(`Compendium.${ID}.`) ) { const doc = await fromUuid(known); if ( doc && (doc.type === item.type) ) return doc; }
  const uuid = (await entries()).get(`${item.type}|${item.name.trim().toLowerCase()}`);
  return uuid ? fromUuid(uuid) : null;
}

/**
 * What bringing an actor's copies up to date would change.
 * @returns {Promise<{id: string, name: string, changes: object}[]>} an entry for each item with something to take
 */
export async function behind(actor) {
  const out = [];
  for ( const item of actor.items ) {
    const entry = await entryOf(item);
    if ( !entry ) continue;
    const blank = new item.system.constructor().toObject(), changes = fillFrom(item.system.toObject(), entry.system.toObject(), blank, SAGA.copies.keep);
    if ( Object.keys(changes).length ) out.push({ id: item.id, name: item.name, changes });
  }
  return out;
}

/** Bring an actor's copies up to date. Returns how many items changed. */
export async function bringUp(actor) {
  const list = await behind(actor);
  if ( list.length ) await actor.updateEmbeddedDocuments("Item", list.map(x => ({ _id: x.id, system: x.changes })));
  return list.length;
}

/** The GM's window: who has copies behind their entries, and the button that brings them up. */
export async function openCopies() {
  if ( !game.user.isGM ) return;
  const found = [];
  for ( const actor of game.actors ) { if ( !actor.items.size ) continue; const list = await behind(actor); if ( list.length ) found.push({ actor, list }); }
  if ( !found.length ) return ui.notifications.info(C("none"));
  const content = `<div class="saga-roll-dialog"><ul class="saga-copies">${found.map(f => `<li><strong>${esc(f.actor.name)}</strong> ${esc(f.list.map(x => x.name).join(", "))}</li>`).join("")}</ul></div>`;
  const go = await foundry.applications.api.DialogV2.confirm({ window: { title: C("title"), icon: "fa-solid fa-rotate" }, classes: ["saga", "saga-roll-window"], position: { width: 520 }, rejectClose: false, content,
    yes: { label: C("go", { n: found.reduce((sum, f) => sum + f.list.length, 0) }), icon: "fa-solid fa-rotate" }, no: { label: C("leave") } });
  if ( !go ) return;
  let n = 0;
  for ( const f of found ) n += await bringUp(f.actor);
  ui.notifications.info(C("done", { n }));
}

/** The settings menu wants a window: this one only opens the dialog. */
class CopiesMenu extends foundry.applications.api.ApplicationV2 {
  async render() { openCopies(); return this; }
}

/** Called once, at init. */
export function registerCopies() {
  game.settings.registerMenu(ID, "copies", { name: "SAGA.Copies.title", label: "SAGA.Copies.menu", hint: "SAGA.Copies.hint", icon: "fa-solid fa-rotate", type: CopiesMenu, restricted: true });
}
