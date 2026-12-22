/** The Sound Effects window: for each moment of play its files, how loud, and who hears it.   module/sounds.mjs */
import { SAGA } from "./config.mjs";
import { setFor, choose, stored, sound } from "./sounds.mjs";

const ID = "saga-edition";
const S = (key, data) => data ? game.i18n.format(`SAGA.Sound.${key}`, data) : game.i18n.localize(`SAGA.Sound.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));

const nameOf = path => decodeURIComponent(String(path).split("/").pop()).replace(/\.\w+$/, "");
let trying = null;
class SoundWindow extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = { id: "saga-sounds", classes: ["saga", "saga-attack", "saga-sounds"], tag: "div", window: { icon: "fa-solid fa-volume-high", resizable: true, title: "SAGA.Sound.title" }, position: { width: 660, height: 620 } };
  group = Object.keys(SAGA.sounds)[0];

  /** @override */
  async _renderHTML() {
    const all = stored(), many = g => Object.keys(SAGA.sounds[g]).filter(k => setFor(k, all).files.length).length;
    return `<div class="chips groups">${Object.keys(SAGA.sounds).map(g => `<button type="button" class="saga-chip${(g === this.group) ? " on" : ""}" data-group="${g}"><span>${esc(S(`group.${g}`))}${many(g) ? ` <small>${many(g)}</small>` : ""}</span></button>`).join("")}</div>
      <h4>${esc(S(`group.${this.group}`))}</h4>
      <ul>${Object.entries(SAGA.sounds[this.group]).map(([key, def]) => {
        const s = setFor(key, all), name = S(`moment.${key}`);
        return `<li data-moment="${key}" class="${s.files.length ? "set" : ""}"><b>${esc(name)}</b>
          <div class="files">${s.files.map((f, i) => `<span class="file" data-tooltip="${esc(decodeURIComponent(f))}">${esc(nameOf(f))}<button type="button" data-drop="${i}" aria-label="${esc(S("remove", { name: nameOf(f) }))}"><i class="fa-solid fa-xmark" inert></i></button></span>`).join("")}
            <button type="button" class="more" data-add aria-label="${esc(S("addTo", { name }))}"><i class="fa-solid fa-plus" inert></i> ${esc(S("add"))}</button></div>
          ${s.files.length ? `<input type="range" name="volume" min="0" max="1" step="0.05" value="${s.volume}" aria-label="${esc(S("volumeOf", { name }))}" data-tooltip="${esc(S("volume"))}">
          <button type="button" class="saga-chip${s.gm ? " on" : ""}" data-gm aria-pressed="${s.gm}"${def.gm ? " disabled" : ""}><span>${esc(S("gmOnly"))}</span></button>
          <button type="button" class="saga-chip act" data-try aria-label="${esc(S("tryIt", { name }))}"><i class="fa-solid fa-play" inert></i></button>` : ""}</li>`;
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
      li.querySelector("[data-add]").addEventListener("click", () => {
        const files = setFor(key, stored()).files, FP = foundry.applications.apps.FilePicker.implementation;
        new FP({ type: "audio", current: files.at(-1) ?? "", callback: path => change(s => { if ( path && !s.files.includes(path) ) s.files = [...s.files, path]; }) }).render({ force: true });
      });
      for ( const b of li.querySelectorAll("[data-drop]") ) b.addEventListener("click", () => change(s => { s.files = s.files.filter((f, i) => i !== Number(b.dataset.drop)); }));
      li.querySelector("[name=volume]")?.addEventListener("change", event => change(s => { s.volume = Number(event.target.value); }));
      li.querySelector("[data-gm]")?.addEventListener("click", () => change(s => { s.gm = !s.gm; }));
      li.querySelector("[data-try]")?.addEventListener("click", async () => {
        trying?.stop?.();
        const s = choose(key, stored()), mine = game.settings.get(ID, "soundVolume") / 100;
        if ( !(mine > 0) ) return ui.notifications.warn(S("muted"));
        trying = await sound(s.src, s.volume * mine);
        if ( !trying ) ui.notifications.error(S("missing", { name: nameOf(s.src) }));
      });
    }
  }
  /** @override */
  _onClose(options) { super._onClose?.(options); trying?.stop?.(); }
}

/** Its button in the game settings, for the GM. */
export function registerSoundMenu() {
  game.settings.registerMenu(ID, "soundWindow", { name: "SAGA.Sound.title", label: "SAGA.Sound.menu", hint: "SAGA.Sound.menuHint", icon: "fa-solid fa-volume-high", type: SoundWindow, restricted: true });
}
