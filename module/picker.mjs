/**
 * Choosing a thing by searching for it. Nothing that is in the compendiums or the world is ever asked for by a
 * typed name: nobody can know how a name was written down. This is the one window for it.
 *
 * pickFrom(list, { title, placeholder })   one of a list of { id, name, img, words, cost }
 * pickName(types)                          the name of an item of one of these types, from every pack and the world
 * addFinders(root)                         a search button beside each field of an item's editor that holds such names
 */

const ID = "saga-edition";
const escape = text => foundry.utils.escapeHTML(String(text ?? ""));
const P = (key, data) => data ? game.i18n.format(`SAGA.Picker.${key}`, data) : game.i18n.localize(`SAGA.Picker.${key}`);

/** What a search finds, best first: every word typed is in the name or in what the thing is; a name that starts with it leads. */
export function searchList(list, query) {
  const q = String(query ?? "").trim().toLowerCase(), words = q.split(/\s+/).filter(Boolean);
  const hay = e => e.hay ?? `${e.name} ${e.words ?? ""}`.toLowerCase();
  return list.filter(e => words.every(w => hay(e).includes(w))).sort((a, b) => (Number(!!b.first) - Number(!!a.first)) || (Number(!a.name.toLowerCase().startsWith(q)) - Number(!b.name.toLowerCase().startsWith(q))) || a.name.localeCompare(b.name));
}

class Picker extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = { classes: ["saga", "saga-build-picker"], tag: "div", window: { icon: "fa-solid fa-magnifying-glass", resizable: true }, position: { width: 560, height: 620 } };
  static SHOWN = 150;

  constructor(list, { title = "", placeholder = "" }, done) { super({ id: `saga-picker-${foundry.utils.randomID()}` }); this.list = list; this.heading = title; this.placeholder = placeholder; this.done = done; this.query = ""; }

  get title() { return this.heading || P("title"); }

  #rows() {
    const found = searchList(this.list, this.query);
    return `<p class="count">${escape(P("count", { n: found.length }))}${found.length > Picker.SHOWN ? ` ${escape(P("more", { n: Picker.SHOWN }))}` : ""}</p>
      <ul class="found">${found.slice(0, Picker.SHOWN).map(e => `<li data-pick="${escape(e.id)}"><img src="${escape(e.img || "icons/svg/item-bag.svg")}" alt=""><span class="n">${escape(e.name)}</span><span class="k">${escape(e.words ?? "")}</span><span class="c">${escape(e.cost ?? "")}</span></li>`).join("") || `<li class="none">${escape(P("none"))}</li>`}</ul>`;
  }

  /** @override */
  async _renderHTML() {
    return `<div class="saga-picker"><div class="bar"><input type="search" name="q" value="${escape(this.query)}" placeholder="${escape(this.placeholder || P("search"))}" autocomplete="off" autofocus></div><div class="results">${this.#rows()}</div></div>`;
  }

  /** @override */
  _replaceHTML(result, content) {
    content.innerHTML = result;
    const input = content.querySelector("input[name=q]"), results = content.querySelector(".results");
    // Typing narrows the list where it stands.
    input.addEventListener("input", () => { this.query = input.value; results.innerHTML = this.#rows(); });
    input.addEventListener("keydown", event => { if ( event.key === "Enter" ) { event.preventDefault(); results.querySelector("[data-pick]")?.click(); } });
    content.onclick = event => { const pick = event.target.closest("[data-pick]"); if ( !pick ) return; this.picked = true; this.done(this.list.find(e => String(e.id) === pick.dataset.pick) ?? null); this.close(); };
    setTimeout(() => input.focus(), 50);
  }

  /** @override */
  _onClose(options) { super._onClose?.(options); if ( !this.picked ) this.done(null); }
}

/** Choose one of a list. Null: the window was closed. */
export function pickFrom(list, options = {}) {
  return new Promise(resolve => new Picker(list, options, resolve).render({ force: true }));
}

/** Choose an item of one of these types, from the world and every compendium, and have its name. */
export async function pickName(types = []) {
  const list = [], seen = new Set();
  const add = (e, where) => { const key = `${e.type}|${e.name}`.toLowerCase(); if ( seen.has(key) ) return; seen.add(key); list.push({ id: e.uuid, name: e.name, img: e.img, words: [game.i18n.localize(`TYPES.Item.${e.type}`), e.system?.group, e.system?.category, e.system?.tree, where].filter(Boolean).join(" · ") }); };
  for ( const item of game.items ) if ( types.includes(item.type) ) add(item, P("world"));
  for ( const pack of game.packs ) {
    if ( (pack.documentName !== "Item") || !pack.visible ) continue;
    for ( const e of await pack.getIndex({ fields: ["type", "img", "system.group", "system.category", "system.tree"] }) ) if ( types.includes(e.type) ) add(e, "");
  }
  const picked = await pickFrom(list, { title: P("find", { what: types.map(t => game.i18n.localize(`TYPES.Item.${t}`)).join(", ") }) });
  return picked?.name ?? null;
}

/**
 * What a feat or talent that is taken for one kind of weapon or armor can be taken for: the groups of all the weapons there are
 * (an exotic weapon is a group of its own), or for armor its types and each suit by name.
 * @param {boolean} armor
 */
export async function pickGroup({ armor = false, title = "", current = "" } = {}) {
  const found = new Map(), type = armor ? "armor" : "weapon";
  const add = (name, img, words, first = false) => { const key = String(name ?? "").trim().toLowerCase(); if ( key && !found.has(key) ) found.set(key, { id: String(name).trim(), name: String(name).trim(), img, words, first }); };
  if ( armor ) for ( const key of CONFIG.SAGA.armorTypes ) found.set(key, { id: key, name: game.i18n.localize(`SAGA.ArmorType.${key}`), img: "icons/svg/shield.svg", words: "", first: true });
  else add("Unarmed", "icons/svg/combat.svg", "");
  const of = e => armor ? add(e.name, e.img, "") : add(e.system?.group, e.img, e.system?.exotic ? game.i18n.localize("SAGA.Upgrade.alter.field.exotic") : "", !e.system?.exotic);
  for ( const pack of game.packs ) if ( (pack.documentName === "Item") && pack.visible ) for ( const e of await pack.getIndex({ fields: ["type", "img", "system.group", "system.exotic"] }) ) if ( e.type === type ) of(e);
  for ( const item of [...game.items, ...game.actors.filter(a => a.isOwner).flatMap(a => a.itemTypes[type] ?? [])] ) if ( item.type === type ) of(item);
  return (await pickFrom([...(current ? [{ id: "", name: P("clear"), img: "icons/svg/cancel.svg", words: "", first: true }] : []), ...found.values()], { title }))?.id ?? null;
}

/**
 * The fields of an item's editor that hold the names of other things, and the kinds of thing each names.
 * A field is told by the path it saves to.
 */
const FINDERS = [
  [/\.weaponNames$/, ["weapon"]],
  [/\.onlyFor$/, ["forcePower", "skillUse"]],
  [/\.targetClasses$/, ["class"]],
  [/\.(addTo|endsMark|withItem|followsSteps)$/, ["talent", "feat"]],
  [/\.(makesItem|blastOf)$/, ["weapon", "equipment"]],
  [/\.lendsTalent$/, ["talent"]],
  [/^system\.picked$/, ["talent"]],
  [/^system\.(grantsFeats|needFeats)$/, ["feat"]],
  [/^system\.needTalentNames$/, ["talent"]],
  [/^system\.prerequisites$/, ["feat", "talent", "forcePower"]],
  [/^system\.(needSpecies|needInstead\.species)$/, ["species"]],
  [/^system\.needSameChoice$/, ["feat"]],
  [/^system\.needTalentsAlso$/, ["talent"]],
  [/^system\.needInstead\.names$/, ["feat", "talent", "forcePower"]],
  [/^system\.needs$/, ["talent", "feat", "forcePower", "equipment", "weapon"]],
  [/^system\.needSystems$/, ["droidSystem", "forceTradition"]],
  [/^system\.(naturalWeapons|builtInWeapons|onDamage)$/, ["weapon"]],
  [/^system\.(needs|consumes|runOn)$/, ["equipment", "weapon"]],
  [/^system\.(hazard|alongside|leavesHazard)$/, ["hazard"]],
  [/^system\.chosenPower$/, ["forcePower"]],
  [/\.extendsPower$/, ["forcePower"]],
  [/\.setsHazard$/, ["hazard"]],
  [/\.turnsInto$/, ["weapon"]],
  [/\.needsEffect$/, ["talent", "feat", "forcePower"]],
  [/^system\.givesWeapons$/, ["weapon"]],
  [/^system\.givesGear$/, ["equipment"]],
  [/^comesWith\.\d+\.name$/, ["equipment", "weapon"]],
  [/\.(goesWith|uncountedWith|forItem|spendsUse)$/, ["talent", "feat"]],
  [/^system\.(follower\.(feats|allFeats)|feats)$/, ["feat"]],
  [/^system\.follower\.(species|allSpecies)$/, ["species"]],
  [/^system\.nativeTo$/, ["species"]],
  [/^system\.madeFor$/, ["species"]]
];

/** Put a search button beside each such field: what is picked is written in, or added to a list of names. */
export function addFinders(root) {
  for ( const input of root.querySelectorAll("input[type=text][data-path], input[type=text][name^='system.']") ) {
    const path = input.dataset.path ?? input.name, types = FINDERS.find(([re]) => re.test(path))?.[1];
    if ( !types || input.disabled || input.readOnly || (input.nextElementSibling?.dataset?.find !== undefined) ) continue;
    const button = document.createElement("a");
    button.dataset.find = ""; button.className = "find-name"; button.setAttribute("role", "button"); button.tabIndex = 0;
    button.dataset.tooltip = P("button"); button.setAttribute("aria-label", P("button"));
    button.innerHTML = `<i class="fa-solid fa-magnifying-glass" inert></i>`;
    const open = async event => {
      event.preventDefault(); event.stopPropagation();
      const name = await pickName(types);
      if ( !name ) return;
      const many = ["List", "Set"].includes(input.dataset.dtype) || /,/.test(input.value) || /Names$|Feats$|Weapons$|Systems$|^system\.(needs|consumes|onDamage)$|\.onlyFor$/.test(path);
      const have = input.value.split(",").map(s => s.trim()).filter(Boolean);
      input.value = many ? [...new Set([...have, name])].join(", ") : name;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    };
    button.addEventListener("click", open);
    button.addEventListener("keydown", event => { if ( event.key === "Enter" ) open(event); });
    input.after(button);
  }
  // A list of names kept as tags: what is picked becomes one more tag.
  for ( const tags of root.querySelectorAll("string-tags[name]") ) {
    const types = FINDERS.find(([re]) => re.test(tags.getAttribute("name")))?.[1], group = tags.querySelector(".input-group") ?? tags;
    if ( !types || tags.hasAttribute("disabled") || group.querySelector("[data-find]") ) continue;
    const button = document.createElement("a");
    button.dataset.find = ""; button.className = "find-name"; button.setAttribute("role", "button"); button.tabIndex = 0;
    button.dataset.tooltip = P("button"); button.setAttribute("aria-label", P("button"));
    button.innerHTML = '<i class="fa-solid fa-magnifying-glass" inert></i>';
    const open = async event => {
      event.preventDefault(); event.stopPropagation();
      const name = await pickName(types);
      if ( !name ) return;
      tags.value = [...new Set([...(tags.value ?? []), name])];
      tags.dispatchEvent(new Event("change", { bubbles: true }));
    };
    button.addEventListener("click", open);
    button.addEventListener("keydown", event => { if ( event.key === "Enter" ) open(event); });
    group.append(button);
  }
}

export { ID };
