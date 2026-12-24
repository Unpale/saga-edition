/**
 * Search the compendiums for something to add to a character: every Item compendium the user can
 * see is looked through for entries of the wanted type, whichever system or module it comes from.
 * Picking one adds it exactly as dragging it onto the sheet would.
 */
import { openTo, lostPowers, taughtTo } from "./holocron.mjs";

const escape = text => foundry.utils.escapeHTML(String(text ?? ""));

/**
 * @param {ActorSheet} sheet    The sheet to add to
 * @param {string} type         The item type looked for ("talent", "weapon" ...)
 */
export async function browseCompendium(sheet, type) {
  const L = (key, data) => data ? game.i18n.format(`SAGA.Browse.${key}`, data) : game.i18n.localize(`SAGA.Browse.${key}`);
  const kind = game.i18n.localize(`TYPES.Item.${type}`);
  let entries = [];
  for ( const pack of game.packs ) {
    if ( (pack.documentName !== "Item") || !pack.visible ) continue;
    const index = await pack.getIndex({ fields: ["type", "system.tree", "system.group", "system.category", "system.followersOnly"] });
    for ( const entry of index ) {
      if ( (entry.type !== type) || (entry.system?.followersOnly && !sheet.actor.system.isFollower) ) continue;
      entries.push({ uuid: entry.uuid ?? `Compendium.${pack.collection}.Item.${entry._id}`, name: entry.name, img: entry.img,
        // A vehicle system is listed by what kind of system it is; anything else by its tree, group or category.
        note: [(entry.type === "vehicleSystem") ? game.i18n.localize(`SAGA.VehicleSystem.categories.${entry.system?.category ?? "other"}`) : (entry.system?.tree || entry.system?.group || entry.system?.category || "")].filter(Boolean).join(" · "), pack: pack.metadata.label });
    }
  }
  // A power lost to this campaign is found only by whoever has a holocron that teaches it. (The GM sees them all.)
  if ( (type === "forcePower") && !game.user.isGM ) entries = openTo(entries, lostPowers(), taughtTo(sheet.actor));
  entries.sort((a, b) => a.name.localeCompare(b.name));
  const rows = entries.map(e => `<li data-uuid="${escape(e.uuid)}" data-search="${escape(`${e.name} ${e.note}`.toLowerCase())}">
      <img src="${escape(e.img)}" alt="" loading="lazy"><span class="name">${escape(e.name)}</span><small>${escape(e.note)}</small>
      <a class="view" data-view data-tooltip="${escape(L("view"))}"><i class="fa-solid fa-eye" inert></i></a>
      <a class="take" data-take data-tooltip="${escape(L("add"))}"><i class="fa-solid fa-plus" inert></i></a></li>`).join("");
  const dialog = new foundry.applications.api.DialogV2({
    window: { title: L("title", { kind, name: sheet.actor.name }) },
    position: { width: 520 },
    content: `<div class="saga-browse">
        <input type="search" name="q" placeholder="${escape(L("search", { count: entries.length }))}" autocomplete="off">
        ${entries.length ? `<ul>${rows}</ul>` : `<p class="hint">${escape(L("none", { kind }))}</p>`}
        <p class="hint" data-status></p>
      </div>`,
    buttons: [{ action: "close", label: L("done"), default: true }]
  });
  await dialog.render({ force: true });
  const root = dialog.element;
  const search = root.querySelector("input[name=q]"), status = root.querySelector("[data-status]");
  search?.addEventListener("input", () => {
    const words = search.value.toLowerCase().split(/\s+/).filter(Boolean);
    for ( const li of root.querySelectorAll("li[data-uuid]") ) li.hidden = !words.every(word => li.dataset.search.includes(word));
  });
  // Enter in the search box must not close the dialog.
  search?.addEventListener("keydown", event => { if ( event.key === "Enter" ) event.preventDefault(); });
  root.querySelector("ul")?.addEventListener("click", async event => {
    const li = event.target.closest("li[data-uuid]");
    if ( !li ) return;
    const item = await fromUuid(li.dataset.uuid);
    if ( !item ) return;
    if ( event.target.closest("[data-view]") ) return item.sheet.render(true);
    if ( !event.target.closest("[data-take]") && (event.detail < 2) ) return;   // the plus, or a double click on the line
    const made = await sheet._onDropItem(event, item);
    if ( made !== null ) status.textContent = L("added", { name: item.name });
  });
  search?.focus();
  return dialog;
}
