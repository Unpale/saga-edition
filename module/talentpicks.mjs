/**
 * Talents chosen for another talent: one of a tree that comes with it (a stolen form), or some kept ready that it only lends
 * for a while. The talent says where they come from and how many (picksFrom, picksCount, picksLend); "picked" holds their names,
 * and what is owned follows that field, whoever changes it. One it lends is named in its effects as "@picked1", "@picked2".
 */

import { NEED_INDEX, needsOf, needsUnmet, needWords, needsWho } from "./needs.mjs";

const ID = "saga-edition";
const T = (key, data) => data ? game.i18n.format(`SAGA.Talent.${key}`, data) : game.i18n.localize(`SAGA.Talent.${key}`);
const low = text => String(text ?? "").trim().toLowerCase();

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/**
 * The talents that may be chosen, each with what is missing for it.
 * @param {object[]} list  { id, name, img, tree, openTo, prerequisites, requirements, repeatable }
 * @param {object} o       from: a tree, or "@open"; trees: those of the ordinary classes; open: who its trees are open to besides
 *                         ("forceSensitive", "droid3"); owned, known, picked: names (known: talents and feats); who: see needs.mjs
 */
export function pickable(list, { from = "", trees = [], open = [], owned = [], known = [], picked = [], who = null } = {}) {
  const set = names => new Set([...names].map(low)), T = set(trees), mine = set(owned), have = set(known), taken = set(picked), want = low(from);
  return list.filter(t => (want === "@open") ? (T.has(low(t.tree)) || (!!t.openTo && open.includes(t.openTo))) : (low(t.tree) === want))
    .filter(t => !taken.has(low(t.name)) && (!mine.has(low(t.name)) || (t.repeatable && (want !== "@open"))))
    .map(t => ({ ...t, missing: who ? needWords(needsUnmet(t, who)) : [...(t.prerequisites ?? [])].filter(name => !name.split("|").some(one => have.has(low(one)))) }))
    .sort((a, b) => (a.missing.length ? 1 : 0) - (b.missing.length ? 1 : 0) || a.tree.localeCompare(b.tree) || a.name.localeCompare(b.name));
}

/** The name behind "@picked2": the second of those chosen. Any other name stands. Null: not chosen yet. */
export function pickedName(lends, picked) {
  const m = /^@picked(\d+)$/.exec(String(lends ?? "").trim());
  return m ? ([...(picked ?? [])][Number(m[1]) - 1] ?? null) : String(lends ?? "");
}

/** What a talent's given ones become as the names chosen change: names to add, ids to take away. */
export function pickedChange(picked, given) {
  const want = [...(picked ?? [])], names = new Set(want.map(low)), have = new Set(given.map(i => low(i.name)));
  return { add: want.filter(name => !have.has(low(name))), drop: given.filter(i => !names.has(low(i.name))).map(i => i.id) };
}

/* -------------------------------------------- */

const givenOf = item => (item.parent?.itemTypes?.talent ?? []).filter(t => t.flags?.[ID]?.givenBy === item.id);
/** How many are still to be chosen. */
export const picksLeft = item => Math.max(0, (item.system.picksCount ?? 0) - [...(item.system.picked ?? [])].length);

/** What the sheet shows on the talent's row. */
export const picksView = item => (item.system.picksCount > 0) ? { left: picksLeft(item), names: [...(item.system.picked ?? [])] } : null;

/** Choose what is still to be chosen, one after another. */
export async function pickTalents(actor, item) {
  const pack = game.packs.get(`${ID}.talents`);
  if ( !pack || !actor.isOwner ) return;
  const index = await pack.getIndex({ fields: ["img", "system.tree", "system.openTo", ...NEED_INDEX, "system.repeatable"] });
  const list = [...index].map(e => ({ id: e._id, name: e.name, img: e.img, tree: e.system?.tree ?? "", openTo: e.system?.openTo ?? "", ...needsOf(e.system), repeatable: !!e.system?.repeatable }));
  const classes = await game.packs.get(`${ID}.classes`)?.getIndex({ fields: ["system.prestige", "system.talentTrees"] }) ?? [];
  const trees = [...classes, ...game.items.filter(i => i.type === "class")].filter(c => !c.system?.prestige).flatMap(c => [...(c.system?.talentTrees ?? [])]);
  const s = actor.system, open = [...(s.rules?.has("forceSensitivity") ? ["forceSensitive"] : []), ...(s.hasDroidSystems ? [`droid${s.droid.degree}`] : [])];
  const { pickFrom } = await import("./picker.mjs");
  while ( picksLeft(item) > 0 ) {
    const owned = (actor.itemTypes.talent ?? []).filter(t => !t.flags?.[ID]?.fromEffect && !t.flags?.[ID]?.lasts).map(t => t.name), known = [...owned, ...(actor.system.featNames ?? [])];
    // (Only the GM is shown those whose prerequisites are not met.)
    const can = pickable(list, { from: item.system.picksFrom, trees, open, owned, known, picked: item.system.picked, who: needsWho(actor) }).filter(t => !t.missing.length || game.user.isGM);
    if ( !can.length ) return ui.notifications.warn(T("pickNone", { name: actor.name }));
    const got = await pickFrom(can.map(t => ({ id: t.id, name: t.name, img: t.img, words: [t.tree, t.requirements, t.missing.length ? T("needsText", { names: t.missing.join(", ") }) : ""].filter(Boolean).join(" · ") })), { title: `${item.name}: ${T("pickTitle", { n: picksLeft(item) })}` });
    if ( !got ) return;
    const t = can.find(x => x.id === got.id);
    if ( t.missing.length && !(await foundry.applications.api.DialogV2.confirm({ window: { title: item.name }, rejectClose: false, content: `<p>${foundry.utils.escapeHTML(T("pickAnyway", { name: actor.name, talent: t.name, names: t.missing.join(", ") }))}</p>` })) ) continue;
    await item.update({ "system.picked": [...(item.system.picked ?? []), t.name] });
  }
}

/** Give one of them up again. */
export const unpickTalent = (item, name) => item.update({ "system.picked": [...(item.system.picked ?? [])].filter(n => n !== name) });

/** What is owned follows the names chosen; one only lent goes by its name on its button. */
async function follow(item) {
  const names = [...(item.system.picked ?? [])];
  if ( item.system.picksLend ) {
    const effects = item.system.toObject().effects ?? [];
    let changed = false;
    for ( const e of effects ) { const name = String(e.lendsTalent ?? "").startsWith("@picked") ? pickedName(e.lendsTalent, names) : ""; if ( name && (e.label !== name) ) { e.label = name; changed = true; } }
    if ( changed ) await item.update({ "system.effects": effects });
    return;
  }
  const { add, drop } = pickedChange(names, givenOf(item)), actor = item.parent, pack = game.packs.get(`${ID}.talents`);
  if ( drop.length ) await actor.deleteEmbeddedDocuments("Item", drop);
  const made = [];
  for ( const name of add ) {
    const doc = (await pack?.getDocuments({ name }))?.[0];
    if ( doc ) { const data = doc.toObject(); delete data._id; made.push(foundry.utils.mergeObject(data, { flags: { [ID]: { givenBy: item.id } } })); }
  }
  if ( made.length ) await actor.createEmbeddedDocuments("Item", made);
}

/** Called once, at init. */
export function registerTalentPicks() {
  const mine = (item, userId) => (userId === game.user.id) && (item.type === "talent") && (item.parent instanceof foundry.documents.Actor);
  const lent = item => !!(item.flags?.[ID]?.lasts || item.flags?.[ID]?.fromEffect);
  // Taken, at a level or on the sheet: what goes with it is chosen at once.
  Hooks.on("createItem", async (item, options, userId) => {
    if ( !mine(item, userId) || !(item.system.picksCount > 0) || lent(item) ) return;
    if ( [...(item.system.picked ?? [])].length ) await follow(item);
    if ( picksLeft(item) && !item.parent.pack ) await pickTalents(item.parent, item);
  });
  Hooks.on("updateItem", (item, changed, options, userId) => { if ( mine(item, userId) && (changed.system?.picked !== undefined) ) follow(item); });
  // One of those given, thrown away by itself, may be chosen anew.
  Hooks.on("deleteItem", (item, options, userId) => {
    const by = mine(item, userId) ? item.parent.items.get(item.flags?.[ID]?.givenBy) : null;
    if ( (by?.type === "talent") && [...(by.system.picked ?? [])].includes(item.name) ) unpickTalent(by, item.name);
  });
}

