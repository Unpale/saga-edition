/**
 * Where sounds are chosen: the Sound Effects window in the game settings, for the moments of play, and the Sounds section on the sheets of weapons, ships'
 * weapons, Force powers, hazards and actors, for their own.   module/sounds.mjs
 */
import { SAGA } from "./config.mjs";
import { setFor, stored, storedKinds, slotsOf, kindOf, familyOf, familyKey, soundFamily, sound } from "./sounds.mjs";

const ID = "saga-edition";
const S = (key, data) => data ? game.i18n.format(`SAGA.Sound.${key}`, data) : game.i18n.localize(`SAGA.Sound.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));

const nameOf = path => decodeURIComponent(String(path).split("/").pop()).replace(/\.\w+$/, "");
let trying = null;

/** One row: a name, its files, and once there are any their volume and a button to play one. gm: true or false for a "GM only" chip, null for none. */
const rowHTML = (key, name, s, { gm = null, fixed = false, family = "" } = {}) => `<li data-moment="${key}"${family ? ` data-family="${family}"` : ""} class="${s.files.length ? "set" : ""}"><b>${esc(name)}</b>
  <div class="files">${s.files.map((f, i) => `<span class="file" data-tooltip="${esc(decodeURIComponent(f))}">${esc(nameOf(f))}<button type="button" data-drop="${i}" aria-label="${esc(S("remove", { name: nameOf(f) }))}"><i class="fa-solid fa-xmark" inert></i></button></span>`).join("")}
    <button type="button" class="more" data-add aria-label="${esc(S("addTo", { name }))}"><i class="fa-solid fa-plus" inert></i> ${esc(S("add"))}</button></div>
  ${s.files.length ? `<input type="range" data-volume min="0" max="1" step="0.05" value="${s.volume}" aria-label="${esc(S("volumeOf", { name }))}" data-tooltip="${esc(S("volume"))}">
  ${(gm === null) ? "" : `<button type="button" class="saga-chip${gm ? " on" : ""}" data-gm aria-pressed="${gm}"${fixed ? " disabled" : ""}><span>${esc(S("gmOnly"))}</span></button>`}
  <button type="button" class="saga-chip act" data-try aria-label="${esc(S("tryIt", { name }))}"><i class="fa-solid fa-play" inert></i></button>` : ""}</li>`;

/** Its buttons. get: what is set now, { files, volume }; change(fn): fn is given a copy to change, which is then kept. */
function wire(li, get, change) {
  li.querySelector("[data-add]").addEventListener("click", () => {
    const FP = foundry.applications.apps.FilePicker.implementation;
    new FP({ type: "audio", current: get().files.at(-1) ?? "", callback: path => change(s => { if ( path && !s.files.includes(path) ) s.files = [...s.files, path]; }) }).render({ force: true });
  });
  for ( const b of li.querySelectorAll("[data-drop]") ) b.addEventListener("click", () => change(s => { s.files = s.files.filter((f, i) => i !== Number(b.dataset.drop)); }));
  // (On a sheet: this is no field of its form.)
  li.querySelector("[data-volume]")?.addEventListener("change", event => { event.stopPropagation(); change(s => { s.volume = Number(event.target.value); }); });
  li.querySelector("[data-gm]")?.addEventListener("click", () => change(s => { s.gm = !s.gm; }));
  li.querySelector("[data-try]")?.addEventListener("click", async () => {
    trying?.stop?.();
    const s = get(), src = s.files[Math.floor(Math.random() * s.files.length)], mine = game.settings.get(ID, "soundVolume") / 100;
    if ( !(mine > 0) ) return ui.notifications.warn(S("muted"));
    trying = await sound(src, s.volume * mine);
    if ( !trying ) ui.notifications.error(S("missing", { name: nameOf(src) }));
  });
}

const slotOf = (all, slot) => ({ files: all?.[slot]?.files ?? [], volume: all?.[slot]?.volume ?? 0.8 });
const has = all => Object.values(all ?? {}).filter(s => s?.files?.length).length;
/** Change what every copy of something, or every weapon of a family, has. What is left with nothing goes. */
function changeKind(key, fn) {
  const all = foundry.utils.deepClone(storedKinds()), mine = all[key] ??= {};
  fn(mine);
  if ( !has(mine) && !mine.family ) delete all[key];
  return game.settings.set(ID, "soundsOfKind", all);
}
const changeSlot = (key, slot, fn) => changeKind(key, mine => { mine[slot] = foundry.utils.deepClone(slotOf(mine, slot)); fn(mine[slot]); });
const familyRows = family => SAGA.soundFamilies[family].map(([slot, word]) => rowHTML(slot, S(`slot.${word}`), slotOf(storedKinds()[familyKey(family)], slot), { family })).join("");
/** Lightsabers have a group of their own in the window; the other families are under Weapons. */
const FAMILIES = Object.keys(SAGA.soundFamilies).filter(f => f !== "lightsaber");

class SoundWindow extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = { id: "saga-sounds", classes: ["saga", "saga-attack", "saga-sounds"], tag: "div", window: { icon: "fa-solid fa-volume-high", resizable: true, title: "SAGA.Sound.title" }, position: { width: 660, height: 620 } };
  group = Object.keys(SAGA.sounds)[0];
  /** Under Weapons: which family, "" for any weapon. */
  family = "";

  /** @override */
  async _renderHTML() {
    const all = stored(), kinds = storedKinds(), of = f => has(kinds[familyKey(f)]), general = g => Object.keys(SAGA.sounds[g]).filter(k => setFor(k, all).files.length).length;
    const many = g => general(g) + ((g === "weapons") ? FAMILIES.reduce((n, f) => n + of(f), 0) : (g === "lightsabers") ? of("lightsaber") : 0), weapons = this.group === "weapons";
    const chip = (f, label, n) => `<button type="button" class="saga-chip${(f === this.family) ? " on" : ""}" data-pick="${f}" aria-pressed="${f === this.family}"><span>${esc(label)}${n ? ` <small>${n}</small>` : ""}</span></button>`;
    const moments = Object.entries(SAGA.sounds[this.group]).filter(([, def]) => !def.family);
    return `<div class="chips groups">${Object.keys(SAGA.sounds).map(g => `<button type="button" class="saga-chip${(g === this.group) ? " on" : ""}" data-group="${g}"><span>${esc(S(`group.${g}`))}${many(g) ? ` <small>${many(g)}</small>` : ""}</span></button>`).join("")}</div>
      <h4>${esc(S(`group.${this.group}`))}</h4>
      ${weapons ? `<div class="chips groups">${chip("", S("anyWeapon"), general("weapons"))}${FAMILIES.map(f => chip(f, S(`family.${f}`), of(f))).join("")}</div>` : ""}
      <ul>${(weapons && this.family) ? familyRows(this.family) : ((this.group === "lightsabers") ? familyRows("lightsaber") : "") + moments.map(([key, def]) => {
        const s = setFor(key, all);
        return rowHTML(key, S(`moment.${key}`), s, { gm: s.gm, fixed: !!def.gm });
      }).join("")}</ul>
      <p class="own">${esc(S("ownHint"))}</p>`;
  }

  /** @override */
  _replaceHTML(result, content) {
    const at = content.querySelector("ul")?.scrollTop ?? 0;
    content.innerHTML = result;
    content.querySelector("ul").scrollTop = at;
    for ( const b of content.querySelectorAll("[data-group]") ) b.addEventListener("click", () => { this.group = b.dataset.group; content.querySelector("ul").scrollTop = 0; this.render(); });
    for ( const b of content.querySelectorAll("[data-pick]") ) b.addEventListener("click", () => { this.family = b.dataset.pick; content.querySelector("ul").scrollTop = 0; this.render(); });
    for ( const li of content.querySelectorAll("[data-moment]") ) {
      const key = li.dataset.moment, family = li.dataset.family ? familyKey(li.dataset.family) : "";
      if ( family ) { wire(li, () => slotOf(storedKinds()[family], key), fn => changeSlot(family, key, fn)); continue; }
      const change = fn => { const all = foundry.utils.deepClone(stored()), { gm, ...s } = setFor(key, all); all[key] = { ...s, gm: !!all[key]?.gm }; fn(all[key]); return game.settings.set(ID, "sounds", all); };
      wire(li, () => setFor(key, stored()), change);
    }
  }
  /** @override */
  _onClose(options) { super._onClose?.(options); trying?.stop?.(); }
}

/** Its button in the game settings, for the GM. */
export function registerSoundMenu() {
  game.settings.registerMenu(ID, "soundWindow", { name: "SAGA.Sound.title", label: "SAGA.Sound.menu", hint: "SAGA.Sound.menuHint", icon: "fa-solid fa-volume-high", type: SoundWindow, restricted: true });
  // The Sounds section of the sheets.
  for ( const hook of ["renderItemSheetV2", "renderActorSheetV2"] ) Hooks.on(hook, (sheet, element) => drawOwn(sheet, element));
  Hooks.on("saga.soundsOfKind", () => { for ( const sheet of foundry.applications.instances.values() ) if ( sheet.document && sheet.element ) drawOwn(sheet, sheet.element); });
}

/* -------------------------------------------- */
/*  A thing's own                               */
/* -------------------------------------------- */

/** Which each open sheet is setting: "one", "every" copy or the "family". */
const scopes = new WeakMap();
/** Fill the place for it on a sheet, if it has one: a row for each sound the thing can have, for this copy, for every one of its name, or for its family. */
function drawOwn(sheet, element) {
  const place = element.querySelector("[data-own-sounds]"), doc = sheet.document, slots = place ? slotsOf(doc) : [];
  if ( !place ) return;
  place.hidden = !slots.length;
  if ( !slots.length ) return;
  // A character is one of a kind; what every copy has is the GM's to set; one in a locked compendium cannot be changed itself.
  const every = game.user.isGM && (doc.type !== "character"), one = sheet.isEditable, mine = () => doc.flags?.[ID]?.sounds ?? {}, kinds = () => storedKinds()[kindOf(doc)] ?? {};
  if ( !every && !one ) { place.hidden = true; return; }
  const family = (every && (doc.type === "weapon")) ? familyOf(doc) : "", ofFamily = () => storedKinds()[familyKey(family)] ?? {};
  let scope = !every ? "one" : (scopes.get(sheet) ?? ((one && has(mine())) ? "one" : (has(kinds()) || !family || !has(ofFamily())) ? "every" : "family"));
  if ( (scope === "one") && !one ) scope = "every";
  const now = { one: mine, every: kinds, family: ofFamily }[scope], rows = (scope === "family") ? SAGA.soundFamilies[family] : slots;
  const name = (doc.documentName === "Actor") ? (doc.token?.baseActor?.name ?? doc.name) : doc.name;
  const chip = (key, label, n) => `<button type="button" class="saga-chip${(scope === key) ? " on" : ""}" data-scope="${key}" aria-pressed="${scope === key}"><span>${esc(label)}${n ? ` <small>${n}</small>` : ""}</span></button>`;
  place.innerHTML = `<div class="chips set">${family ? chip("family", S("all", { name: S(`family.${family}`).toLowerCase() }), has(ofFamily())) : ""}${every ? chip("every", S("every", { name }), has(kinds())) : ""}${(one && every) ? chip("one", S("onlyThis"), has(mine())) : ""}
      ${family ? `<label class="family">${esc(S("soundsLike"))} <select data-family-pick>${Object.keys(SAGA.soundFamilies).map(f => `<option value="${f}"${(f === family) ? " selected" : ""}>${esc(S(`family.${f}`))}</option>`).join("")}</select></label>` : ""}</div>
    <ul class="saga-soundrows">${rows.map(([slot, word]) => rowHTML(slot, S(`slot.${word}`), slotOf(now(), slot))).join("")}</ul>`;
  for ( const b of place.querySelectorAll("[data-scope]") ) b.addEventListener("click", () => { scopes.set(sheet, b.dataset.scope); drawOwn(sheet, element); });
  place.querySelector("[data-family-pick]")?.addEventListener("change", event => {
    event.stopPropagation();
    const f = event.target.value;
    scopes.set(sheet, scope);
    if ( scope === "one" ) return doc.update({ [`flags.${ID}.sounds.family`]: f });
    return changeKind(kindOf(doc), mine => { if ( f === soundFamily(doc.system) ) delete mine.family; else mine.family = f; });
  });
  for ( const li of place.querySelectorAll("[data-moment]") ) {
    const slot = li.dataset.moment;
    wire(li, () => slotOf(now(), slot), fn => {
      scopes.set(sheet, scope);
      if ( scope !== "one" ) return changeSlot((scope === "family") ? familyKey(family) : kindOf(doc), slot, fn);
      const s = foundry.utils.deepClone(slotOf(mine(), slot)); fn(s);
      return doc.update({ [`flags.${ID}.sounds.${slot}`]: s });
    });
  }
}
