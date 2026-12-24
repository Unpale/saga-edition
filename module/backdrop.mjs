/**
 * Space backdrops: animated scenery for starship scenes, drawn by code under the tokens and the grid.
 *
 * A scene carries the flag `backdrop`: `{ kind, seed, options }`. `kind` names a look, `seed` makes the same scene look
 * the same every time and for everybody, `options` are the look's own settings. Every client draws its own picture
 * out of those three, so nothing is sent while it plays.
 *
 * A look is anything given to `registerBackdrop(key, def)`:
 *
 *     def = { label: "<i18n key>", make({ width, height, seed, options, PIXI }) }
 *     make returns { view: PIXI.Container, tick?(dtSeconds, tSeconds), destroy?() }
 *
 * `width` and `height` are the scene's size in pixels; the view is placed on the scene's top left corner and cut off
 * at its edges. `make` is also handed `renderer`, for looks that draw parts of themselves once into a texture. A look
 * may add `group` (where it stands in the list) and `fields` (its settings, see FIELD TYPES below), and what it makes
 * may carry `ready`, a promise kept once the pictures it waits for have loaded; none of the three is needed.
 *
 * A player who asks for a still picture gets one: the look is drawn once into a texture and only that is shown, which
 * costs next to nothing each frame. That is also the way out for a slow computer.
 *
 * The looks that come with the system are in backdrop-looks.mjs, the pieces they are made of in backdrop-parts.mjs.
 */
import { registerLooks } from "./backdrop-looks.mjs";

const ID = "saga-edition";
const B = (key, data) => data ? game.i18n.format(`SAGA.Backdrop.${key}`, data) : game.i18n.localize(`SAGA.Backdrop.${key}`);
const escape = text => foundry.utils.escapeHTML(String(text ?? ""));

/* ---------- The pure parts ---------- */

const REGISTRY = new Map();

/** The groups of the list, in the order they are shown. A look without one comes last. */
export const GROUPS = ["quiet", "huge", "cloud", "danger", "others", "motion", "strange"];

/** Add a look to the list. */
export function registerBackdrop(key, def) {
  if ( !key || (typeof def?.make !== "function") ) throw new Error("A backdrop needs a key and a make function.");
  REGISTRY.set(String(key), def);
}

/** Every look: `{ key, label, group, fields, make }`, in the order of the list. */
export function backdrops() {
  const place = d => { const i = GROUPS.indexOf(d.group); return i < 0 ? GROUPS.length : i; };
  return [...REGISTRY].map(([key, def]) => ({ fields: [], group: "", ...def, key })).sort((a, b) => place(a) - place(b));
}

/** A flag's content made whole: an unknown or missing look is no backdrop. */
export function cleanBackdrop(raw) {
  const kind = REGISTRY.has(raw?.kind) ? raw.kind : "";
  const seed = Number.isFinite(Number(raw?.seed)) ? Math.trunc(Number(raw.seed)) : 1;
  return { kind, seed, options: (raw?.options && (typeof raw.options === "object")) ? { ...raw.options } : {} };
}

/** A scene's backdrop: `{ kind, seed, options }`; `kind: ""` is none. */
export function backdropOf(scene) {
  return cleanBackdrop(scene?.flags?.[ID]?.backdrop);
}

/*
 * FIELD TYPES. A look's settings are a list of fields: `{ key, type, label, initial, group?, when? }`.
 *   range   a number between `min` and `max` in steps of `step`
 *   bool    yes or no
 *   tint    a colour, "#rrggbb"
 *   image   a picture file, chosen with the file picker
 *   choice  one of `choices`: `{ value: "<i18n key>" }`
 * `group` is the i18n key of the heading it stands under; `when: { key, is }` shows it only while another field has that value.
 */

/** A look's options made whole: every field has a value of its kind, within its limits; a look without fields gets what was stored. */
export function optionsFor(def, raw = {}) {
  if ( !def?.fields?.length ) return { ...(raw ?? {}) };
  const out = {};
  for ( const f of def.fields ) {
    const v = raw?.[f.key];
    if ( f.type === "range" ) {
      const n = (v === "" || v === null || v === undefined) ? NaN : Number(v);
      out[f.key] = Number.isFinite(n) ? Math.min(f.max ?? Infinity, Math.max(f.min ?? -Infinity, n)) : (f.initial ?? 0);
    }
    else if ( f.type === "bool" ) out[f.key] = (v === undefined || v === null) ? !!f.initial : (v === true || v === "true" || v === 1 || v === "on");
    else if ( f.type === "tint" ) out[f.key] = /^#[0-9a-f]{6}$/i.test(String(v ?? "")) ? String(v).toLowerCase() : (f.initial ?? "#ffffff");
    else if ( f.type === "choice" ) out[f.key] = Object.keys(f.choices ?? {}).includes(String(v)) ? String(v) : String(f.initial ?? Object.keys(f.choices ?? {})[0] ?? "");
    else out[f.key] = (typeof v === "string") ? v : (f.initial ?? "");
  }
  return out;
}

/** Whether a field is shown, given the values of the others. */
export function fieldShown(field, values) {
  if ( !field.when ) return true;
  return String(values?.[field.when.key] ?? "") === String(field.when.is);
}

/** Build a backdrop's picture. Null when there is none to build. */
export function makeBackdrop(data, { width, height, PIXI, renderer = null }) {
  const { kind, seed, options } = cleanBackdrop(data), def = REGISTRY.get(kind);
  if ( !def ) return null;
  const made = def.make({ width, height, seed, options: optionsFor(def, options), PIXI, renderer });
  return made?.view ? made : null;
}

/** The moment a still picture shows: far enough in for everything to be on its way. */
export const STILL_AT = 40;
/** The longer side of a still picture, in pixels, at most. */
const STILL_MOST = 4096;

/* ---------- On the map ---------- */

let live = null;   // { made, holder, time, still, drawn }

function clear() {
  if ( !live ) return;
  try { canvas.app?.ticker?.remove(onTick); } catch ( err ) { /* the ticker is gone with the map */ }
  try { live.made.destroy?.(); } catch ( err ) { console.error(err); }
  try { if ( !live.holder.destroyed ) live.holder.destroy({ children: true }); } catch ( err ) { console.error(err); }
  live = null;
}

function onTick() {
  if ( !live?.made.tick ) return;
  const dt = Math.min(0.1, (canvas.app.ticker.deltaMS ?? 16) / 1000);
  if ( live.still ) {
    if ( !live.drawn ) { live.made.tick(0, STILL_AT); live.drawn = true; }
    return;
  }
  live.time += dt;
  live.made.tick(dt, live.time);
}

/** Draw the viewed scene's backdrop anew: under everything else on the map, cut off at the scene's edges. */
function draw() {
  clear();
  if ( !canvas?.ready || !canvas.scene || !canvas.primary ) return;
  const data = backdropOf(canvas.scene);
  if ( !data.kind ) return;
  const rect = canvas.dimensions.sceneRect;
  let made = null;
  try { made = makeBackdrop(data, { width: rect.width, height: rect.height, PIXI, renderer: canvas.app.renderer }); }
  catch ( err ) { console.error("Saga Edition | The backdrop could not be drawn.", err); return; }
  if ( !made ) return;
  const holder = new PIXI.Container();
  holder.eventMode = "none";
  holder.position.set(rect.x, rect.y);
  const edge = new PIXI.Graphics().beginFill(0xffffff, 1).drawRect(0, 0, rect.width, rect.height).endFill();
  holder.addChild(made.view, edge);
  made.view.mask = edge;
  // Below the scene's own picture, the tiles and the tokens; the grid is drawn over all of those.
  holder.elevation = -Infinity; holder.sort = -Infinity; holder.zIndex = -1;
  canvas.primary.addChild(holder);
  canvas.primary.sortDirty = true;
  const mine = live = { made, holder, time: 0, still: !!game.settings.get(ID, "backdropStill"), drawn: false };
  if ( !live.still ) {
    if ( made.tick ) { made.tick(0, 0); canvas.app.ticker.add(onTick); }
    return;
  }
  made.tick?.(0, STILL_AT);
  live.drawn = true;
  // A still picture: once its own pictures have come, the look is drawn into one texture and then let go.
  const freeze = () => {
    if ( (live !== mine) || holder.destroyed ) return;
    try {
      const k = Math.min(1, STILL_MOST / Math.max(rect.width, rect.height)), hold = new PIXI.Container();
      const texture = PIXI.RenderTexture.create({ width: Math.ceil(rect.width * k), height: Math.ceil(rect.height * k), resolution: 1, scaleMode: PIXI.SCALE_MODES.LINEAR, mipmap: PIXI.MIPMAP_MODES.ON });
      made.view.mask = null;
      holder.removeChild(made.view);
      hold.addChild(made.view); hold.scale.set(k);
      canvas.app.renderer.render(hold, { renderTexture: texture, clear: true });
      hold.removeChild(made.view); hold.destroy();
      // Smaller copies of the picture, so that it does not sparkle when the map is seen from far off.
      try { const gl = canvas.app.renderer.gl; canvas.app.renderer.texture.bind(texture.baseTexture, 0); gl.generateMipmap(gl.TEXTURE_2D); } catch ( err ) { /* it only sparkles a little */ }
      const picture = new PIXI.Sprite(texture);
      picture.width = rect.width; picture.height = rect.height;
      holder.addChildAt(picture, 0);
      picture.mask = edge;
      try { made.destroy?.(); } catch ( err ) { console.error(err); }
      if ( !made.view.destroyed ) made.view.destroy({ children: true });
      mine.made = { view: picture, destroy: () => texture.destroy(true) };
    } catch ( err ) { console.error("Saga Edition | The backdrop's still picture could not be made.", err); }
  };
  Promise.race([Promise.resolve(made.ready), new Promise(done => setTimeout(done, 8000))]).then(freeze, freeze);
}

/** Set a scene's backdrop. Only a GM can; everybody looking at the scene sees it change. */
export async function setBackdrop(scene, { kind = "", seed = 1, options = {} } = {}) {
  if ( !scene ) return null;
  if ( !game.user.isGM ) { ui.notifications.warn(B("gmOnly")); return null; }
  const data = cleanBackdrop({ kind, seed, options });
  const whole = foundry.data?.operators?.ForcedReplacement?.create;
  return scene.update({ [`flags.${ID}.backdrop`]: whole ? whole(data) : data });
}

/* ---------- In the scene's configuration ---------- */

const NAME = `flags.${ID}.backdrop`;

function fieldHTML(f, value) {
  const name = `${NAME}.options.${f.key}`, label = escape(game.i18n.localize(f.label));
  let input;
  if ( f.type === "range" ) input = `<range-picker name="${name}" min="${f.min}" max="${f.max}" step="${f.step ?? 1}" value="${escape(value)}"></range-picker>`;
  else if ( f.type === "bool" ) input = `<input type="checkbox" name="${name}" ${value ? "checked" : ""}>`;
  else if ( f.type === "tint" ) input = `<color-picker name="${name}" value="${escape(value)}"></color-picker>`;
  else if ( f.type === "image" ) input = `<file-picker type="image" name="${name}" value="${escape(value)}"></file-picker>`;
  else if ( f.type === "choice" ) input = `<select name="${name}">${Object.entries(f.choices).map(([k, l]) => `<option value="${escape(k)}" ${String(value) === k ? "selected" : ""}>${escape(game.i18n.localize(l))}</option>`).join("")}</select>`;
  else input = `<input type="text" name="${name}" value="${escape(value)}">`;
  return `<div class="form-group" data-field="${escape(f.key)}"><label>${label}</label><div class="form-fields">${input}</div></div>`;
}

/** The fields of a look, under their headings. */
function optionsHTML(def, values) {
  const groups = [];
  for ( const f of def?.fields ?? [] ) {
    let g = groups.find(x => x.label === (f.group ?? ""));
    if ( !g ) groups.push(g = { label: f.group ?? "", rows: [] });
    g.rows.push(fieldHTML(f, values[f.key]));
  }
  return groups.map(g => `<fieldset>${g.label ? `<legend>${escape(game.i18n.localize(g.label))}</legend>` : ""}${g.rows.join("")}</fieldset>`).join("");
}

function tabHTML(scene, active) {
  const data = backdropOf(scene), all = backdrops(), def = all.find(d => d.key === data.kind);
  const option = d => `<option value="${escape(d.key)}" ${d.key === data.kind ? "selected" : ""}>${escape(game.i18n.localize(d.label))}</option>`;
  const lists = [...GROUPS, ""].map(g => {
    const mine = all.filter(d => (GROUPS.includes(d.group) ? d.group : "") === g);
    if ( !mine.length ) return "";
    return g ? `<optgroup label="${escape(B(`group.${g}`))}">${mine.map(option).join("")}</optgroup>` : mine.map(option).join("");
  }).join("");
  return `<section class="tab scrollable saga-backdrop${active ? " active" : ""}" data-group="sheet" data-tab="sagaBackdrop">
    <fieldset>
      <legend>${escape(B("title"))}</legend>
      <div class="form-group"><label>${escape(B("look"))}</label><div class="form-fields">
        <select name="${NAME}.kind"><option value="">${escape(B("none"))}</option>${lists}</select></div></div>
      <div class="form-group"><label>${escape(B("seed"))}</label><div class="form-fields">
        <input type="number" step="1" name="${NAME}.seed" value="${data.seed}">
        <button type="button" data-backdrop-reseed>${escape(B("reseed"))}</button></div></div>
      <canvas class="saga-backdrop-preview" width="560" height="315"></canvas>
    </fieldset>
    <div data-backdrop-options>${def ? optionsHTML(def, optionsFor(def, data.options)) : ""}</div>
  </section>`;
}

/** What the tab's controls say right now. */
function readTab(section) {
  const options = {};
  for ( const el of section.querySelectorAll(`[name^="${NAME}.options."]`) ) {
    options[el.name.slice(NAME.length + 9)] = (el.type === "checkbox") ? el.checked : el.value;
  }
  return { kind: section.querySelector(`[name="${NAME}.kind"]`)?.value ?? "", seed: Number(section.querySelector(`[name="${NAME}.seed"]`)?.value) || 1, options };
}

/** Hide the fields that do not matter with the choices made. */
function showFields(section, def, values) {
  for ( const f of def?.fields ?? [] ) {
    const row = section.querySelector(`[data-field="${f.key}"]`);
    if ( row ) row.hidden = !fieldShown(f, values);
  }
  for ( const set of section.querySelectorAll("[data-backdrop-options] fieldset") ) set.hidden = ![...set.querySelectorAll(".form-group")].some(r => !r.hidden);
}

/** A small picture of what the controls describe, drawn with the map's own renderer. */
function preview(section, scene) {
  const target = section.querySelector("canvas.saga-backdrop-preview"), renderer = globalThis.canvas?.app?.renderer;
  if ( !target || !renderer ) { if ( target ) target.hidden = true; return; }
  const data = readTab(section), ctx = target.getContext("2d");
  const size = scene.dimensions ?? {}, width = size.sceneWidth || scene.width || 4000, height = size.sceneHeight || scene.height || 3000;
  target.height = Math.round(target.width * height / width);
  ctx.fillStyle = "#000"; ctx.fillRect(0, 0, target.width, target.height);
  let made = null, texture = null;
  try {
    made = makeBackdrop(data, { width, height, PIXI, renderer });
    if ( !made ) return;
    made.tick?.(0, STILL_AT);
    const k = target.width / width, hold = new PIXI.Container();
    hold.addChild(made.view); hold.scale.set(k);
    texture = PIXI.RenderTexture.create({ width: target.width, height: target.height, resolution: 1 });
    renderer.render(hold, { renderTexture: texture, clear: true });
    ctx.drawImage(renderer.extract.canvas(texture), 0, 0, target.width, target.height);
    hold.removeChild(made.view); hold.destroy();
  } catch ( err ) { console.error("Saga Edition | The backdrop's preview could not be drawn.", err); }
  finally { try { made?.destroy?.(); made?.view?.destroy?.({ children: true }); } catch ( err ) { /* already gone */ } texture?.destroy(true); }
}

function onRenderSceneConfig(app, element) {
  const scene = app.document, root = element instanceof HTMLElement ? element : element?.[0];
  if ( !root || !scene || !game.user.isGM ) return;
  const nav = root.querySelector("nav.sheet-tabs, nav.tabs"), form = root.querySelector(".window-content") ?? root;
  const active = app.tabGroups?.sheet === "sagaBackdrop";
  if ( nav && !nav.querySelector('[data-tab="sagaBackdrop"]') ) {
    nav.insertAdjacentHTML("beforeend", `<a data-action="tab" data-group="sheet" data-tab="sagaBackdrop"${active ? ' class="active"' : ""}><i class="fa-solid fa-meteor" inert></i><span>${escape(B("tab"))}</span></a>`);
  }
  if ( root.querySelector("section.saga-backdrop") ) return;
  const footer = form.querySelector(":scope > footer, :scope > .form-footer");
  const html = tabHTML(scene, active || !nav);
  if ( footer ) footer.insertAdjacentHTML("beforebegin", html); else form.insertAdjacentHTML("beforeend", html);
  const section = root.querySelector("section.saga-backdrop");
  let wait = null;
  const defNow = () => backdrops().find(d => d.key === readTab(section).kind);
  const refresh = () => {
    const def = defNow(), now = readTab(section);
    showFields(section, def, def ? optionsFor(def, now.options) : {});
    clearTimeout(wait);
    wait = setTimeout(() => { preview(section, scene); if ( now.options.picture ) setTimeout(() => section.isConnected && preview(section, scene), 900); }, 200);
  };
  section.addEventListener("change", event => {
    if ( event.target.name === `${NAME}.kind` ) {
      const def = defNow();
      section.querySelector("[data-backdrop-options]").innerHTML = def ? optionsHTML(def, optionsFor(def, backdropOf(scene).options)) : "";
    }
    refresh();
  });
  section.addEventListener("click", event => {
    if ( !event.target.closest("[data-backdrop-reseed]") ) return;
    section.querySelector(`[name="${NAME}.seed"]`).value = Math.floor(Math.random() * 100000);
    refresh();
  });
  refresh();
}

export function registerBackdrops() {
  registerLooks(registerBackdrop);
  game.settings.register(ID, "backdropStill", { name: "SAGA.Backdrop.still.name", hint: "SAGA.Backdrop.still.hint", scope: "client", config: true, type: Boolean, default: false, onChange: () => draw() });
  Hooks.on("canvasReady", draw);
  Hooks.on("canvasTearDown", clear);
  Hooks.on("updateScene", (scene, changed) => {
    if ( scene.isView && foundry.utils.hasProperty(changed, `flags.${ID}.backdrop`) ) draw();
  });
  Hooks.on("renderSceneConfig", onRenderSceneConfig);
}
