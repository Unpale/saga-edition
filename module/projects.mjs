/**
 * Crafting projects: an object built from scratch, an hour's work at a time.
 *
 *     Building an object takes raw materials worth what the finished object costs, and work: each hour is a
 *     Mechanics check against the object's complexity, and a success builds 1d8 of the hit points it needs
 *     (an object's own hit points, times a number for its size). A character with the Scavenger feat can
 *     spend an hour scavenging for one project, once: a Perception check, times 30 credits, of materials.
 *     An upgrade built this way is scratch-built: twice its cost in materials, and harder to fit.
 *     Projects are kept on the character; the tables are in config.mjs.
 */
import { SAGA } from "./config.mjs";
import { creditText } from "./config.mjs";

const ID = "saga-edition";
const P = (key, data) => data ? game.i18n.format(`SAGA.Project.${key}`, data) : game.i18n.localize(`SAGA.Project.${key}`);
const escape = text => foundry.utils.escapeHTML(String(text ?? ""));
const cr = n => (Number(n) || 0).toLocaleString("en-US");
export const BUILDABLE = ["weapon", "armor", "equipment", "upgrade"];

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** The hit points of work an object of a size takes: its own, times the number for its size. */
export function buildNeed(size) {
  const b = SAGA.build;
  return (b.hp[size] ?? b.hp.medium) * (b.times[size] ?? 1);
}

/** The DC of an hour's work: the object's complexity, and whatever of the circumstances apply. */
export function buildDc(complexity, mods = []) {
  const b = SAGA.build;
  return (b.dc[complexity] ?? b.dc.moderate) + mods.reduce((sum, key) => sum + (b.mods[key] ?? 0), 0);
}

/** What a project's materials come to: the object's cost, twice for an upgrade (it is scratch-built). */
export function materialsCost(type, cost) {
  return Math.max(0, cost ?? 0) * ((type === "upgrade") ? SAGA.upgrades.scratchCost : 1);
}

/* -------------------------------------------- */
/*  Choosing what to build                      */
/* -------------------------------------------- */

/** Every name that can be built, for the box a project is started from. */
let names = null;
async function loadNames() {
  names = [];
  for ( const key of ["weapons", "armor", "equipment", "upgrades"] ) {
    const pack = game.packs.get(`${ID}.${key}`);
    const index = pack ? await pack.getIndex({ fields: ["img", "system.cost", "system.group", "system.category", "system.kind", "system.armorType"] }) : [];
    for ( const e of index ) names.push({ name: e.name, uuid: e.uuid, kind: key, img: e.img, cost: e.system?.cost ?? 0, words: [e.system?.group, e.system?.category, (key === "upgrades") ? e.system?.kind : "", e.system?.armorType].filter(Boolean).join(" ") });
  }
  const kindOf = { weapon: "weapons", armor: "armor", equipment: "equipment", upgrade: "upgrades" };
  for ( const item of game.items ) if ( BUILDABLE.includes(item.type) ) names.push({ name: item.name, uuid: item.uuid, kind: kindOf[item.type], world: true, img: item.img, cost: item.system.cost ?? 0, words: [item.system.group, item.system.category].filter(Boolean).join(" ") });
  names.sort((a, b) => a.name.localeCompare(b.name));
  return names;
}

/**
 * Whether a thing answers a search: every word typed is somewhere in its name or in what it is (its group, its
 * category), whatever the order and wherever in the word. "bla pis" finds the Heavy Blaster Pistol.
 */
export function matches(entry, query) {
  const hay = `${entry.name} ${entry.words ?? ""}`.toLowerCase();
  return String(query ?? "").toLowerCase().split(/\s+/).filter(Boolean).every(word => hay.includes(word));
}

/** What a search finds, best first: a name that starts with what was typed, then one with a word that does, then the rest. */
export function searchBuildable(list, query, kind = "") {
  const q = String(query ?? "").trim().toLowerCase();
  const rank = e => { const n = e.name.toLowerCase(); return !q ? 2 : n.startsWith(q) ? 0 : n.split(/[\s,()-]+/).some(w => w.startsWith(q.split(/\s+/)[0])) ? 1 : 2; };
  return list.filter(e => (!kind || (e.kind === kind)) && matches(e, q)).sort((a, b) => (rank(a) - rank(b)) || a.name.localeCompare(b.name));
}

/** The window a thing to build is chosen from: a search that narrows as it is typed, and a filter by kind. */
class BuildPicker extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = { classes: ["saga", "saga-build-picker"], tag: "div", window: { icon: "fa-solid fa-hammer", resizable: true }, position: { width: 560, height: 620 } };
  static KINDS = ["", "weapons", "armor", "equipment", "upgrades"];
  static SHOWN = 150;

  constructor(actor, query = "", onPick = null) { super({ id: `saga-build-picker-${actor.id}` }); this.actor = actor; this.query = query; this.kind = ""; this.onPick = onPick; }

  get title() { return P("pickTitle", { name: this.actor.name }); }

  #rows() {
    const found = searchBuildable(names ?? [], this.query, this.kind);
    const row = e => `<li data-pick="${escape(e.uuid)}"><img src="${escape(e.img || "icons/svg/item-bag.svg")}" alt=""><span class="n">${escape(e.name)}${e.world ? ` <small>${escape(P("pickWorld"))}</small>` : ""}</span>
      <span class="k">${escape(P(`kind.${e.kind}`))}${e.words ? ` \u00b7 ${escape(e.words)}` : ""}</span><span class="c">${e.cost ? `${creditText(cr(e.cost))}` : "\u2013"}</span></li>`;
    return `<p class="count">${escape(P("pickCount", { n: found.length }))}${found.length > BuildPicker.SHOWN ? ` ${escape(P("pickMore", { n: BuildPicker.SHOWN }))}` : ""}</p>
      <ul class="found">${found.slice(0, BuildPicker.SHOWN).map(row).join("") || `<li class="none">${escape(P("pickNone"))}</li>`}</ul>`;
  }

  /** @override */
  async _renderHTML() {
    if ( !names ) await loadNames();
    return `<div class="saga-picker"><div class="bar"><input type="search" name="q" value="${escape(this.query)}" placeholder="${escape(P("pickSearch"))}" autocomplete="off" autofocus>
        <div class="seg">${BuildPicker.KINDS.map(k => `<button type="button" data-kind="${k}" class="${k === this.kind ? "on" : ""}">${escape(P(`kind.${k || "all"}`))}</button>`).join("")}</div></div>
      <div class="results">${this.#rows()}</div></div>`;
  }

  /** @override */
  _replaceHTML(result, content) {
    content.innerHTML = result;
    const input = content.querySelector("input[name=q]"), results = content.querySelector(".results");
    // Typing narrows the list where it stands: the box keeps its place and what was typed.
    input.addEventListener("input", () => { this.query = input.value; results.innerHTML = this.#rows(); });
    input.addEventListener("keydown", event => { if ( event.key === "Enter" ) { event.preventDefault(); results.querySelector("[data-pick]")?.click(); } });
    content.onclick = async event => {
      const kind = event.target.closest("[data-kind]"), pick = event.target.closest("[data-pick]");
      if ( kind ) { this.kind = kind.dataset.kind; for ( const b of content.querySelectorAll("[data-kind]") ) b.classList.toggle("on", b === kind); results.innerHTML = this.#rows(); return input.focus(); }
      if ( pick ) { const source = await fromUuid(pick.dataset.pick); await this.close(); return this.onPick?.(source); }
    };
    setTimeout(() => { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }, 50);
  }
}

/** Open the list of what can be built, starting from whatever was typed. */
export function pickBuildable(actor, query = "", onPick = null) {
  if ( !actor?.isOwner ) return null;
  const app = new BuildPicker(actor, query, onPick);
  app.render({ force: true });
  return app;
}

export function registerProjects() {
  // The list of what can be built is read again when the GM makes or changes an item in the world.
  for ( const hook of ["createItem", "deleteItem"] ) Hooks.on(hook, item => { if ( !item.parent ) names = null; });
}
