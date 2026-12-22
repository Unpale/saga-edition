/**
 * Where sounds are chosen: the Sound Effects window in the game settings, for the moments of play, and the Sounds section on the sheets of weapons, ships'
 * weapons, Force powers, hazards and actors, for their own.   module/sounds.mjs
 */
import { SAGA } from "./config.mjs";
import { setFor, stored, storedKinds, slotsOf, kindOf, sound } from "./sounds.mjs";

const ID = "saga-edition";
const S = (key, data) => data ? game.i18n.format(`SAGA.Sound.${key}`, data) : game.i18n.localize(`SAGA.Sound.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));

const nameOf = path => decodeURIComponent(String(path).split("/").pop()).replace(/\.\w+$/, "");
let trying = null;

/** One row: a name, its files, and once there are any their volume and a button to play one. gm: true or false for a "GM only" chip, null for none. */
const rowHTML = (key, name, s, { gm = null, fixed = false } = {}) => `<li data-moment="${key}" class="${s.files.length ? "set" : ""}"><b>${esc(name)}</b>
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

class SoundWindow extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = { id: "saga-sounds", classes: ["saga", "saga-attack", "saga-sounds"], tag: "div", window: { icon: "fa-solid fa-volume-high", resizable: true, title: "SAGA.Sound.title" }, position: { width: 660, height: 620 } };
  group = Object.keys(SAGA.sounds)[0];

  /** @override */
  async _renderHTML() {
    const all = stored(), many = g => Object.keys(SAGA.sounds[g]).filter(k => setFor(k, all).files.length).length;
    return `<div class="chips groups">${Object.keys(SAGA.sounds).map(g => `<button type="button" class="saga-chip${(g === this.group) ? " on" : ""}" data-group="${g}"><span>${esc(S(`group.${g}`))}${many(g) ? ` <small>${many(g)}</small>` : ""}</span></button>`).join("")}</div>
      <h4>${esc(S(`group.${this.group}`))}</h4>
      <ul>${Object.entries(SAGA.sounds[this.group]).map(([key, def]) => {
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
    for ( const li of content.querySelectorAll("[data-moment]") ) {
      const key = li.dataset.moment, change = fn => { const all = foundry.utils.deepClone(stored()), { gm, ...s } = setFor(key, all); all[key] = { ...s, gm: !!all[key]?.gm }; fn(all[key]); return game.settings.set(ID, "sounds", all); };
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

/** Which copies each open sheet is setting: "one" or "every". */
const scopes = new WeakMap();
const slotOf = (all, slot) => ({ files: all?.[slot]?.files ?? [], volume: all?.[slot]?.volume ?? 0.8 });

/** Fill the place for it on a sheet, if it has one: a row for each sound the thing can have, for this copy or for every one of its name. */
function drawOwn(sheet, element) {
  const place = element.querySelector("[data-own-sounds]"), doc = sheet.document, slots = place ? slotsOf(doc) : [];
  if ( !place ) return;
  place.hidden = !slots.length;
  if ( !slots.length ) return;
  // A character is one of a kind; what every copy has is the GM's to set; one in a locked compendium cannot be changed itself.
  const every = game.user.isGM && (doc.type !== "character"), one = sheet.isEditable, mine = () => doc.flags?.[ID]?.sounds ?? {}, kinds = () => storedKinds()[kindOf(doc)] ?? {};
  if ( !every && !one ) { place.hidden = true; return; }
  const has = all => Object.values(all).filter(s => s.files?.length).length;
  const scope = !one ? "every" : !every ? "one" : (scopes.get(sheet) ?? (has(mine()) ? "one" : "every")), now = (scope === "one") ? mine : kinds;
  const name = (doc.documentName === "Actor") ? (doc.token?.baseActor?.name ?? doc.name) : doc.name;
  const chip = (key, label, n) => `<button type="button" class="saga-chip${(scope === key) ? " on" : ""}" data-scope="${key}" aria-pressed="${scope === key}"><span>${esc(label)}${n ? ` <small>${n}</small>` : ""}</span></button>`;
  place.innerHTML = `<div class="chips set">${every ? chip("every", S("every", { name }), has(kinds())) : ""}${(one && every) ? chip("one", S("onlyThis"), has(mine())) : ""}</div>
    <ul class="saga-soundrows">${slots.map(([slot, word]) => rowHTML(slot, S(`slot.${word}`), slotOf(now(), slot))).join("")}</ul>`;
  for ( const b of place.querySelectorAll("[data-scope]") ) b.addEventListener("click", () => { scopes.set(sheet, b.dataset.scope); drawOwn(sheet, element); });
  for ( const li of place.querySelectorAll("[data-moment]") ) {
    const slot = li.dataset.moment;
    wire(li, () => slotOf(now(), slot), fn => {
      const s = foundry.utils.deepClone(slotOf(now(), slot)); fn(s);
      scopes.set(sheet, scope);
      if ( scope === "one" ) return doc.update({ [`flags.${ID}.sounds.${slot}`]: s });
      const all = foundry.utils.deepClone(storedKinds()), key = kindOf(doc);
      all[key] = { ...all[key], [slot]: s };
      if ( !has(all[key]) ) delete all[key];
      return game.settings.set(ID, "soundsOfKind", all);
    });
  }
}
