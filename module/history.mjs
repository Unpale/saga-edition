/**
 * The history of a piece of gear: a short log kept on the item itself, so it goes where the item goes.
 *
 *     The workshop writes to it (what was fitted, taken off, stripped; a nickname given), a change of hands is
 *     noted for an item that already has a past, and its owner can add a line by hand.
 */

const ID = "saga-edition";
export const HISTORY_MAX = 40;
export const HISTORY_HOSTS = ["weapon", "armor", "equipment"];

/** The log with one more line, the oldest dropped once it is full. */
export function withEntry(list = [], entry, max = HISTORY_MAX) {
  const text = String(entry?.text ?? "").trim();
  if ( !text ) return [...list];
  return [...list, { on: String(entry.on ?? ""), who: String(entry.who ?? ""), text }].slice(-max);
}

/** Today, as the log writes it. */
/** The day, by the clock of whoever is playing. */
export const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

/** Write a line in an item's history. */
export async function logHistory(item, text, { who = "" } = {}) {
  if ( !item?.isOwner || !HISTORY_HOSTS.includes(item.type) ) return;
  const list = (item.system.history ?? []).map(e => ({ on: e.on, who: e.who, text: e.text }));
  return item.update({ "system.history": withEntry(list, { on: today(), who: who || item.parent?.name || "", text }) }, { sagaHistory: true });
}

/** The history as a sheet shows it: newest first. */
export function historyView(item) {
  if ( !HISTORY_HOSTS.includes(item?.type) ) return null;
  return (item.system.history ?? []).map((e, index) => ({ index, on: e.on, who: e.who, text: e.text })).reverse();
}

export function registerHistory() {
  const H = (key, data) => game.i18n.format(`SAGA.History.${key}`, data);
  // A nickname given or changed.
  Hooks.on("updateItem", (item, changed, options, userId) => {
    if ( (userId !== game.user.id) || options.sagaHistory || !HISTORY_HOSTS.includes(item.type) ) return;
    const name = changed.system?.nickname;
    if ( (name === undefined) || !item.parent ) return;
    logHistory(item, name ? H("named", { name }) : H("unnamed"));
  });
  // An item with a past that comes into someone's hands.
  Hooks.on("createItem", (item, options, userId) => {
    if ( (userId !== game.user.id) || options.sagaNoStack || !item.parent || !HISTORY_HOSTS.includes(item.type) || !(item.system.history?.length) ) return;
    logHistory(item, H("passed", { name: item.parent.name }));
  });
}
