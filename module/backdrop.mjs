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
import { addTool } from "./toolbar.mjs";
import { registerWeather } from "./weather.mjs";
import { knownWorld, presetOf, worldChoices } from "./worlds.mjs";
import { SKIES, ROCKS } from "./backdrop-skies.mjs";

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
  return { kind, seed, options: (raw?.options && (typeof raw.options === "object")) ? { ...raw.options } : {}, brightness: brightnessOf(raw?.brightness) };
}

/** How bright the whole backdrop is shown, in hundredths: 100 as it was made, down to 10, up to 200. Dimmer scenery leaves the tokens easier to read. */
export function brightnessOf(value) {
  const n = (value === "" || value === null || value === undefined) ? NaN : Number(value);
  return Number.isFinite(n) ? Math.min(200, Math.max(10, Math.round(n))) : 100;
}

/**
 * How a brightness reaches the picture. A look that says `gain: true` is handed `gain` (1 = as made) and builds itself that
 * bright, which costs nothing while it runs. Any other look can only be dimmed, by a black veil over it (`veil`, 0 = none).
 */
export function brightnessFor(def, brightness) {
  const gain = brightnessOf(brightness) / 100;
  return def?.gain ? { gain, veil: 0 } : { gain: 1, veil: Math.max(0, 1 - gain) };
}

/** A scene's backdrop: `{ kind, seed, options, brightness }`; `kind: ""` is none. */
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
 *   seed    a whole number with a button for another; 0 (nothing stored) is filled with a fresh one when the tab is opened
 *   world   one of the known worlds (worlds.mjs), chosen by search; choosing one sets the other fields of the look from it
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
    else if ( f.type === "seed" ) { const n = Math.trunc(Number(v)); out[f.key] = (Number.isFinite(n) && (n > 0)) ? n : 0; }
    else out[f.key] = (typeof v === "string") ? v : (f.initial ?? "");
  }
  return out;
}

/** Whether a field is shown, given the values of the others. */
export function fieldShown(field, values) {
  if ( !field.when ) return true;
  return String(values?.[field.when.key] ?? "") === String(field.when.is);
}

/*
 * HANDLES. A look whose parts can be put in place by hand names them: `handles: [{ id, x, y, label, when? }]`, where `x` and `y`
 * are the keys of two range fields that hold a place in hundredths of the map's width and height.
 */

/** The handles of a look as they stand with these options: `{ id, label, xKey, yKey, x, y }`, in pixels from the scene's corner. */
export function handlesOf(def, options, width, height) {
  return (def?.handles ?? []).filter(h => fieldShown(h, options)).map(h => ({ id: h.id, label: h.label, xKey: h.x, yKey: h.y, sizeKey: h.size, turnKey: h.turn, x: width * Number(options[h.x] ?? 0) / 100, y: height * Number(options[h.y] ?? 0) / 100 }));
}

/** A place in hundredths after its handle was dragged `delta` pixels along a side of `size` pixels: in the field's steps, within its limits. */
export function movedValue(start, delta, size, field = {}) {
  const step = field.step || 1, raw = Number(start) + (size ? delta / size * 100 : 0);
  const stepped = Math.round(raw / step) * step;
  return Math.min(field.max ?? Infinity, Math.max(field.min ?? -Infinity, Number(stepped.toFixed(6))));
}

/** The options after one handle was dragged by `dx`, `dy` pixels. The options handed in are left as they were. */
export function moveHandle(def, options, handle, dx, dy, width, height) {
  const field = key => def?.fields?.find(f => f.key === key);
  return { ...options, [handle.xKey]: movedValue(options[handle.xKey], dx, width, field(handle.xKey)), [handle.yKey]: movedValue(options[handle.yKey], dy, height, field(handle.yKey)) };
}

/** Where a handle is shown: in its own place, or at the nearest point inside `bounds` when that place is off the map. */
export function shownAt(x, y, bounds, inset = 0) {
  return { x: Math.min(bounds.x + bounds.width - inset, Math.max(bounds.x + inset, x)), y: Math.min(bounds.y + bounds.height - inset, Math.max(bounds.y + inset, y)) };
}

/** Whether a backdrop has anything to move by hand. */
export function hasHandles(data) {
  const { kind, options } = cleanBackdrop(data), def = REGISTRY.get(kind);
  return !!def && handlesOf(def, optionsFor(def, options), 1, 1).length > 0;
}

/** The look an update gives a scene, however the update was written; undefined when it does not say. */
export function changedKind(changed) {
  const key = `flags.${ID}.backdrop`, whole = changed?.[key] ?? changed?.flags?.[ID]?.backdrop;
  return changed?.[`${key}.kind`] ?? whole?.kind ?? whole?.value?.kind;
}

/** Whether an update must switch the global light on: the scene had no backdrop, gets one, and would be left unlit. */
export function lightsOn(kindBefore, kindAfter, lit) {
  return !kindBefore && !!kindAfter && REGISTRY.has(kindAfter) && !lit;
}

/** Build a backdrop's picture. Null when there is none to build. */
/** `photos: false` has every look draw its sky and its rocks by code. */
export function makeBackdrop(data, { width, height, PIXI, renderer = null, photos = true }) {
  const { kind, seed, options, brightness } = cleanBackdrop(data), def = REGISTRY.get(kind);
  if ( !def ) return null;
  const { gain, veil } = brightnessFor(def, brightness);
  const made = def.make({ width, height, seed, options: optionsFor(def, options), PIXI, renderer, gain, photos });
  if ( !made?.view ) return null;
  made.veil = veil;
  return made;
}

/** The moment a still picture shows: far enough in for everything to be on its way. */
export const STILL_AT = 40;
/** The longer side of a still picture, in pixels, at most. */
const STILL_MOST = 4096;

/* ---------- The photographs and their credits ---------- */

/** Whether the world uses photographs behind its looks (and real shapes for its rocks). */
const usePhotos = () => { try { return game.settings.get(ID, "backdropPhotos") !== false; } catch ( err ) { return true; } };

/** The credits as they are shown: each picture with who made it, under what terms, and where it is from. */
export function creditsHTML(skies = SKIES, rocks = ROCKS, word = k => k) {
  const row = s => `<li><b>${escape(s.title)}</b><span>${escape(word("credits.by"))} ${escape(s.credit)}</span>
    <span><a href="${escape(s.licenceUrl)}" target="_blank" rel="noopener">${escape(s.licence)}</a> · <a href="${escape(s.source)}" target="_blank" rel="noopener">${escape(word("credits.source"))}</a></span></li>`;
  return `<div class="saga-backdrop-credits"><p>${escape(word("credits.lead"))}</p><ul>${skies.map(row).join("")}${row(rocks)}</ul><p class="note">${escape(word("credits.note"))}</p></div>`;
}

/** "Picture Credits": the photographs' makers, where every user can read them. */
const creditsWindow = () => class CreditsWindow extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = { id: "saga-backdrop-credits", classes: ["saga", "saga-attack"], window: { title: "SAGA.Backdrop.credits.title", icon: "fa-solid fa-camera" }, position: { width: 620, height: "auto" } };
  async _renderHTML() { return creditsHTML(SKIES, ROCKS, B); }
  _replaceHTML(result, content) { content.innerHTML = result; }
};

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

/**
 * Draw the viewed scene's backdrop anew: under everything else on the map, cut off at the scene's edges.
 * `over` draws other data than the scene holds (a part being dragged, not yet stored) and keeps the look's clock running.
 */
function draw(over = null) {
  const before = live;
  clear();
  if ( !drag ) clearHandles();
  if ( !canvas?.ready || !canvas.scene || !canvas.primary ) return;
  const data = over?.kind ? cleanBackdrop(over) : backdropOf(canvas.scene);
  if ( !data.kind ) return;
  // The same look with the same seed goes on from where its clock stood: moving a sun does not send a comet back to its start.
  const key = `${canvas.scene.id}|${data.kind}|${data.seed}`, was = (before?.key === key) ? before.time : 0;
  const rect = canvas.dimensions.sceneRect;
  let made = null;
  try { made = makeBackdrop(data, { width: rect.width, height: rect.height, PIXI, renderer: canvas.app.renderer, photos: usePhotos() }); }
  catch ( err ) { console.error("Saga Edition | The backdrop could not be drawn.", err); return; }
  if ( !made ) return;
  const holder = new PIXI.Container();
  holder.eventMode = "none";
  holder.position.set(rect.x, rect.y);
  const edge = new PIXI.Graphics().beginFill(0xffffff, 1).drawRect(0, 0, rect.width, rect.height).endFill();
  // The brightness is a veil of black over the whole of it, so it works for any look.
  const veil = new PIXI.Graphics().beginFill(0x000000, 1).drawRect(0, 0, rect.width, rect.height).endFill();
  veil.alpha = made.veil ?? 0;
  holder.addChild(made.view, edge, veil);
  made.view.mask = edge;
  // Below the scene's own picture, the tiles and the tokens; the grid is drawn over all of those.
  holder.elevation = -Infinity; holder.sort = -Infinity; holder.zIndex = -1;
  canvas.primary.addChild(holder);
  canvas.primary.sortDirty = true;
  const mine = live = { made, holder, key, time: was, still: !over && !!game.settings.get(ID, "backdropStill"), drawn: false };
  if ( !drag ) drawHandles();
  if ( !live.still ) {
    if ( made.tick ) { made.tick(0, was); canvas.app.ticker.add(onTick); }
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
export async function setBackdrop(scene, { kind = "", seed = 1, options = {}, brightness = 100 } = {}) {
  if ( !scene ) return null;
  if ( !game.user.isGM ) { ui.notifications.warn(B("gmOnly")); return null; }
  const data = cleanBackdrop({ kind, seed, options, brightness });
  const whole = foundry.data?.operators?.ForcedReplacement?.create;
  return scene.update({ [`flags.${ID}.backdrop`]: whole ? whole(data) : data });
}

/* ---------- Moving its parts by hand ---------- */

let moving = false;    // the GM has switched "Move the Backdrop" on
let handles = null;    // the handles on the map
let offered = false;   // whether the toolbar shows the entry
let drag = null;       // the handle being dragged
let picked = "";       // the piece the wheel and the keys work on
let began = null;      // the backdrop as it was when the tool was switched on
let panel = null;      // the strip that says the tool is on
let saving = null;     // a change by wheel or key waiting to be saved
const undone = [];     // what the backdrop's settings were before each change, the newest last

function clearHandles() {
  if ( handles && !handles.destroyed ) handles.destroy({ children: true });
  handles = null;
}

/** The pieces that can be moved now: each handle of the look whose piece the backdrop on the map has drawn. */
function piecesNow() {
  const data = backdropOf(canvas.scene), def = REGISTRY.get(data.kind), rect = canvas.dimensions.sceneRect;
  if ( !def ) return { data, def, options: {}, list: [] };
  const options = optionsFor(def, data.options), at = live?.made?.pieces ?? {};
  const list = handlesOf(def, options, rect.width, rect.height).filter(h => at[h.id]).map(h => ({ ...h, x: at[h.id].x, y: at[h.id].y, radius: at[h.id].radius, room: at[h.id].room }));
  return { data, def, options, list, rect };
}

/** A ring round the piece as large as the piece is seen, four ticks and its name; the chosen one stands out. */
function handleShape(h, size, chosen) {
  const g = new PIXI.Graphics(), whole = !Number.isFinite(h.radius), r = whole ? size * 1.4 : Math.max(size * 0.8, h.radius), tone = chosen ? 0xbfefff : 0x6ad3e6;
  g.lineStyle({ width: size / (chosen ? 7 : 11), color: tone, alpha: chosen ? 0.95 : 0.6 }).drawCircle(0, 0, r);
  g.lineStyle({ width: size / 16, color: tone, alpha: 0.5 }).drawCircle(0, 0, size * 0.18);
  for ( let i = 0; i < 4; i++ ) { const c = Math.cos(i * Math.PI / 2), s = Math.sin(i * Math.PI / 2); g.moveTo(c * (r - size * 0.3), s * (r - size * 0.3)).lineTo(c * (r + size * 0.3), s * (r + size * 0.3)); }
  const Text = foundry.canvas?.containers?.PreciseText ?? PIXI.Text;
  const name = new Text(game.i18n.localize(h.label), { fontFamily: "Signika", fontSize: Math.round(size * 0.6), fill: tone, stroke: 0x04121a, strokeThickness: Math.max(2, size / 8) });
  name.anchor.set(0.5, 0); name.position.set(0, whole ? r + size * 0.4 : Math.min(r + size * 0.4, size * 2)); name.alpha = chosen ? 1 : 0.8; name.eventMode = "none";
  g.addChild(name);
  return g;
}

/** Save a change, remembering what was there, and draw it for everybody. */
async function saveMove(data, next) {
  undone.push(foundry.utils.deepClone(backdropOf(canvas.scene)));
  if ( undone.length > 50 ) undone.shift();
  await setBackdrop(canvas.scene, { ...data, options: next });
  draw(); drawHandles(); showPanel();
}

/** The wheel with Shift, and the R key: the chosen piece grows, shrinks or turns. Shown at once, saved when the hand rests. */
function nudge(kind, sign) {
  const { data, def, options, list } = piecesNow(), h = list.find(x => x.id === picked), key = h?.[kind === "size" ? "sizeKey" : "turnKey"];
  if ( !key ) return false;
  const f = def.fields.find(x => x.key === key), from = saving?.next ?? options, step = (kind === "size") ? Math.max(f.step ?? 1, Math.abs(Number(from[key])) * 0.06) : (f.step ?? 1);
  let value = Number(from[key]) + sign * step;
  if ( kind === "turn" ) { const span = f.max - f.min + (f.step ?? 1); value = f.min + ((((value - f.min) % span) + span) % span); }
  else value = Math.min(f.max, Math.max(f.min, Math.round(value / (f.step ?? 1)) * (f.step ?? 1)));
  const next = { ...from, [key]: Number(value.toFixed(4)) };
  clearTimeout(saving?.timer);
  saving = { next, timer: setTimeout(() => { const s = saving; saving = null; saveMove(data, s.next); }, 350) };
  draw({ ...data, options: next }); drawHandles();
  return true;
}

/** Put the handles of the viewed scene's backdrop on the map. While the tool is on, nothing else on the map takes the pointer. */
function drawHandles() {
  clearHandles();
  if ( !moving || !game.user.isGM || !canvas?.ready || !canvas.scene || !canvas.controls ) return;
  const { data, def, options, list, rect } = piecesNow();
  if ( !def ) return;
  // The same size on the screen at any zoom.
  const zoom = Math.max(0.01, canvas.stage?.scale?.x ?? 1), size = 26 / zoom, all = canvas.dimensions.rect ?? rect;
  handles = new PIXI.Container();
  handles.zoom = zoom;
  handles.eventMode = "passive";
  // Tokens, the grid and the map itself lie under this while the tool is on: a press that misses every piece reaches none of them.
  const floor = new PIXI.Container();
  floor.hitArea = new PIXI.Rectangle(all.x - all.width, all.y - all.height, all.width * 3, all.height * 3); floor.eventMode = "static";
  handles.addChild(floor);
  const grabs = [];
  // The largest first, so that a small piece in front of a large one is the one that is grabbed.
  for ( const h of list.slice().sort((a, b) => b.radius - a.radius) ) {
    const whole = !Number.isFinite(h.radius), at = shownAt(rect.x + h.x, rect.y + h.y, all, size * 1.5), off = (at.x !== rect.x + h.x) || (at.y !== rect.y + h.y);
    const g = handleShape(off ? { ...h, radius: 0 } : h, size, h.id === picked);
    g.position.set(at.x, at.y);
    g.hitArea = whole ? null : new PIXI.Circle(0, 0, Math.max(size, off ? 0 : h.radius) + size * 0.3);
    g.eventMode = whole ? "none" : "static"; g.cursor = "grab";
    let from = null, home = null, next = null, last = 0;
    const onMove = event => {
      if ( drag !== g ) return;
      const p = event.getLocalPosition(canvas.stage), dx = p.x - from.x, dy = p.y - from.y;
      if ( !whole ) g.position.set(home.x + dx, home.y + dy);
      next = moveHandle(def, options, h, dx, dy, rect.width, rect.height);
      // A piece with only so much room (a photograph must keep covering the map) stops at its end.
      if ( h.room ) { next[h.xKey] = Math.min(h.room.x[1], Math.max(h.room.x[0], next[h.xKey])); next[h.yKey] = Math.min(h.room.y[1], Math.max(h.room.y[0], next[h.yKey])); }
      // The backdrop follows, a few times a second: each time it is built anew with the place as it stands.
      const now = Date.now();
      if ( now - last > 90 ) { last = now; draw({ ...data, options: next }); }
    };
    const onUp = event => {
      if ( drag !== g ) return;
      event.stopPropagation();
      drag = null;
      canvas.stage.off("globalpointermove", onMove); canvas.stage.off("pointerup", onUp); canvas.stage.off("pointerupoutside", onUp);
      // One update for the whole drag; everybody looking at the scene sees the new place.
      if ( next ) saveMove(data, next); else { drawHandles(); showPanel(); }
    };
    const grab = event => {
      if ( (event.button !== 0) || drag ) return;
      event.stopPropagation();
      if ( saving ) { clearTimeout(saving.timer); const s = saving; saving = null; saveMove(data, s.next); return; }
      drag = g; picked = h.id;
      const p = event.getLocalPosition(canvas.stage);
      from = { x: p.x, y: p.y }; home = { x: g.x, y: g.y }; next = null;
      canvas.stage.on("globalpointermove", onMove); canvas.stage.on("pointerup", onUp); canvas.stage.on("pointerupoutside", onUp);
      showPanel();
    };
    if ( whole ) grabs.push(grab); else g.on("pointerdown", grab);
    handles.addChild(g);
  }
  // A press on the open map takes hold of the sky itself where the sky can be moved, and of nothing otherwise.
  floor.cursor = grabs.length ? "grab" : "default";
  floor.on("pointerdown", event => { if ( grabs.length ) grabs[0](event); else if ( event.button === 0 ) { event.stopPropagation(); picked = ""; drawHandles(); showPanel(); } });
  canvas.controls.addChild(handles);
}

/** The strip at the top of the map: that the tool is on, what is chosen, what can be done with it. */
function showPanel() {
  panel?.remove(); panel = null;
  if ( !moving ) return;
  const { list } = piecesNow(), h = list.find(x => x.id === picked), names = list.map(x => game.i18n.localize(x.label)).join(", ");
  const can = [B("move.drag"), h?.sizeKey ? B("move.wheel") : "", h?.turnKey ? B("move.turn") : ""].filter(Boolean).join(" · ");
  panel = document.createElement("section");
  panel.id = "saga-backdrop-move"; panel.className = "saga";
  panel.innerHTML = `<h3><i class="fa-solid fa-arrows-up-down-left-right"></i> ${escape(B("move.title"))}</h3>
    <p class="what">${escape(!list.length ? B("move.nothing") : h ? game.i18n.format("SAGA.Backdrop.move.chosen", { piece: game.i18n.localize(h.label) }) : game.i18n.format("SAGA.Backdrop.move.pick", { pieces: names }))}</p>
    ${(h && list.length) ? `<p class="how">${escape(can)}</p>` : ""}
    <div class="buttons"><button type="button" data-do="undo" ${undone.length ? "" : "disabled"}><i class="fa-solid fa-rotate-left"></i> ${escape(B("move.undo"))}</button>
    <button type="button" data-do="back" ${h ? "" : "disabled"}><i class="fa-solid fa-anchor"></i> ${escape(B("move.back"))}</button>
    <button type="button" data-do="done"><i class="fa-solid fa-check"></i> ${escape(B("move.done"))}</button></div>`;
  panel.addEventListener("click", event => {
    const what = event.target.closest("[data-do]")?.dataset.do;
    if ( what === "undo" ) undoMove(); else if ( what === "back" ) putBack(); else if ( what === "done" ) toggleMoving();
  });
  document.body.append(panel);
}

/** Take back the last change. */
async function undoMove() {
  const was = undone.pop();
  if ( !was ) return;
  await setBackdrop(canvas.scene, was);
  draw(); drawHandles(); showPanel();
}

/** The chosen piece back to where it was, as large and turned as it was, when the tool was switched on. */
function putBack() {
  const { data, options, list } = piecesNow(), h = list.find(x => x.id === picked) ?? handlesOf(REGISTRY.get(data.kind), options, 1, 1).find(x => x.id === picked);
  if ( !h || !began ) return;
  const next = { ...options };
  for ( const key of [h.xKey, h.yKey, h.sizeKey, h.turnKey] ) if ( key && (began.options?.[key] !== undefined) ) next[key] = began.options[key];
  if ( JSON.stringify(next) !== JSON.stringify(options) ) saveMove(data, next);
}

function onMoveKey(event) {
  if ( !moving || event.target?.closest?.("input, textarea, select, [contenteditable]") ) return;
  let took = true;
  if ( event.key === "Escape" ) toggleMoving();
  else if ( (event.ctrlKey || event.metaKey) && (event.key.toLowerCase() === "z") ) undoMove();
  else if ( !event.ctrlKey && !event.metaKey && !event.altKey && (event.key.toLowerCase() === "r") ) took = nudge("turn", event.shiftKey ? -1 : 1);
  else took = false;
  if ( took ) { event.preventDefault(); event.stopImmediatePropagation(); }
}

function onMoveWheel(event) {
  if ( !moving || !event.shiftKey || (event.target !== canvas.app?.view) ) return;
  if ( nudge("size", (event.deltaY || event.deltaX) < 0 ? 1 : -1) ) { event.preventDefault(); event.stopImmediatePropagation(); }
}

function endMoving() {
  if ( saving ) { clearTimeout(saving.timer); const s = saving; saving = null; if ( canvas?.scene ) setBackdrop(canvas.scene, { ...backdropOf(canvas.scene), options: s.next }); }
  moving = false; drag = null; picked = ""; began = null; undone.length = 0;
  window.removeEventListener("keydown", onMoveKey, true); window.removeEventListener("wheel", onMoveWheel, { capture: true });
  clearHandles(); showPanel();
}

/** The GM Tools entry: the same press switches it on and off. */
function toggleMoving() {
  if ( moving ) { endMoving(); ui.notifications.info(B("move.off")); return; }
  if ( !canvas?.scene || !backdropOf(canvas.scene).kind ) return;
  moving = true; drag = null; undone.length = 0;
  began = foundry.utils.deepClone(backdropOf(canvas.scene)); began.options = optionsFor(REGISTRY.get(began.kind), began.options);
  const { list } = piecesNow();
  picked = (list.length === 1) ? list[0].id : "";
  window.addEventListener("keydown", onMoveKey, true); window.addEventListener("wheel", onMoveWheel, { capture: true, passive: false });
  drawHandles(); showPanel();
}

/** Show or hide the entry when the viewed scene gains or loses its backdrop. */
function offerMoving() {
  const now = !!game.user?.isGM && !!canvas?.scene && !!backdropOf(canvas.scene).kind;
  if ( !now && moving ) endMoving();
  else if ( moving ) { drawHandles(); showPanel(); }
  if ( now === offered ) return;
  offered = now;
  try { ui.controls?.render({ reset: true }); } catch ( err ) { /* the toolbar draws itself soon enough */ }
}

/* ---------- In the scene's configuration ---------- */

const NAME = `flags.${ID}.backdrop`;

function fieldHTML(f, value) {
  const name = `${NAME}.options.${f.key}`, label = escape(game.i18n.localize(f.label));
  let input;
  if ( f.hidden ) return `<input type="hidden" name="${name}" value="${escape(value)}">`;   // set on the map with Move the Backdrop
  if ( f.type === "range" ) input = `<range-picker name="${name}" min="${f.min}" max="${f.max}" step="${f.step ?? 1}" value="${escape(value)}"></range-picker>`;
  else if ( f.type === "bool" ) input = `<input type="checkbox" name="${name}" ${value ? "checked" : ""}>`;
  else if ( f.type === "tint" ) input = `<color-picker name="${name}" value="${escape(value)}"></color-picker>`;
  else if ( f.type === "image" ) input = `<file-picker type="image" name="${name}" value="${escape(value)}"></file-picker>`;
  else if ( f.type === "choice" ) input = `<select name="${name}">${Object.entries(f.choices).map(([k, l]) => `<option value="${escape(k)}" ${String(value) === k ? "selected" : ""}>${escape(game.i18n.localize(l))}</option>`).join("")}</select>`;
  else if ( f.type === "seed" ) input = `<input type="number" step="1" min="1" name="${name}" value="${Number(value) || (1 + Math.floor(Math.random() * 999999))}"><button type="button" data-backdrop-reroll="${escape(f.key)}">${escape(B("reseed"))}</button>`;
  else if ( f.type === "world" ) {
    const known = knownWorld(value);
    input = `<input type="hidden" name="${name}" value="${escape(known ? value : "")}"><button type="button" data-backdrop-world>${escape(known?.name ?? B("chooseWorld"))}</button>
      <button type="button" data-backdrop-noworld aria-label="${escape(B("noWorld"))}" data-tooltip="${escape(B("noWorld"))}"${known ? "" : " hidden"}><i class="fa-solid fa-xmark" inert></i></button>`;
  }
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
      <div class="form-group"><label>${escape(B("brightness"))}</label><div class="form-fields">
        <range-picker name="${NAME}.brightness" min="10" max="200" step="5" value="${data.brightness}"></range-picker></div></div>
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
  return { kind: section.querySelector(`[name="${NAME}.kind"]`)?.value ?? "", seed: Number(section.querySelector(`[name="${NAME}.seed"]`)?.value) || 1, options,
    brightness: brightnessOf(section.querySelector(`[name="${NAME}.brightness"]`)?.value) };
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
  target.hidden = !data.kind;                         // no look, nothing to show
  if ( !data.kind ) return;
  const size = scene.dimensions ?? {}, width = size.sceneWidth || scene.width || 4000, height = size.sceneHeight || scene.height || 3000;
  target.height = Math.round(target.width * height / width);
  ctx.fillStyle = "#000"; ctx.fillRect(0, 0, target.width, target.height);
  let made = null, texture = null;
  try {
    made = makeBackdrop(data, { width, height, PIXI, renderer, photos: usePhotos() });
    if ( !made ) return;
    made.tick?.(0, STILL_AT);
    const k = target.width / width, hold = new PIXI.Container();
    hold.addChild(made.view); hold.scale.set(k);
    texture = PIXI.RenderTexture.create({ width: target.width, height: target.height, resolution: 1 });
    renderer.render(hold, { renderTexture: texture, clear: true });
    ctx.drawImage(renderer.extract.canvas(texture), 0, 0, target.width, target.height);
    if ( made.veil ) { ctx.fillStyle = `rgba(0, 0, 0, ${made.veil})`; ctx.fillRect(0, 0, target.width, target.height); }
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
  const field = key => section.querySelector(`[name="${NAME}.options.${key}"]`);
  const put = (key, value) => { const el = field(key); if ( !el ) return; if ( el.type === "checkbox" ) el.checked = !!value; else el.value = value; };
  const showWorld = slug => {
    const known = knownWorld(slug), pick = section.querySelector("[data-backdrop-world]"), none = section.querySelector("[data-backdrop-noworld]");
    if ( pick ) pick.textContent = known?.name ?? B("chooseWorld");
    if ( none ) none.hidden = !known;
  };
  section.addEventListener("click", async event => {
    const reroll = event.target.closest("[data-backdrop-reroll]");
    if ( event.target.closest("[data-backdrop-reseed]") ) section.querySelector(`[name="${NAME}.seed"]`).value = Math.floor(Math.random() * 100000);
    else if ( reroll ) put(reroll.dataset.backdropReroll, 1 + Math.floor(Math.random() * 999999));
    else if ( event.target.closest("[data-backdrop-noworld]") ) { put("world", ""); showWorld(""); }
    else if ( event.target.closest("[data-backdrop-world]") ) {
      // The known worlds, the one this scene is on and those on the star chart first; choosing one sets the look's other fields.
      const [{ pickFrom }, galaxy] = await Promise.all([import("./picker.mjs"), import("./galaxy.mjs").catch(() => null)]);
      const chart = galaxy?.stateNow?.() ?? { worlds: [] }, here = galaxy?.worldOf?.(chart, scene.flags?.[ID]?.world) ?? null;
      const list = worldChoices({ sceneWorld: here, chart: chart.worlds }).map(w => ({ id: w.slug, name: w.name, img: "icons/svg/sun.svg",
        words: [w.first ? B(`worldFrom.${w.first}`) : "", w.region ? game.i18n.localize(`SAGA.Galaxy.region.${w.region}`) : ""].filter(Boolean).join(" · ") }));
      const got = await pickFrom(list, { title: B("field.world"), placeholder: B("worldSearch") });
      if ( !got ) return;
      for ( const [key, value] of Object.entries(presetOf(knownWorld(got.id), readTab(section).kind)) ) put(key, value);
      showWorld(got.id);
    }
    else return;
    refresh();
  });
  refresh();
}

export function registerBackdrops() {
  registerLooks(registerBackdrop);
  registerWeather();
  game.settings.register(ID, "backdropPhotos", { name: "SAGA.Backdrop.photos.name", hint: "SAGA.Backdrop.photos.hint", scope: "world", config: true, type: Boolean, default: true, onChange: () => draw() });
  game.settings.registerMenu(ID, "backdropCredits", { name: "SAGA.Backdrop.credits.title", label: "SAGA.Backdrop.credits.menu", hint: "SAGA.Backdrop.credits.hint", icon: "fa-solid fa-camera", type: creditsWindow(), restricted: false });
  game.settings.register(ID, "backdropStill", { name: "SAGA.Backdrop.still.name", hint: "SAGA.Backdrop.still.hint", scope: "client", config: true, type: Boolean, default: false, onChange: () => draw() });
  addTool("sagaBackdropMove", { group: "scene", title: "SAGA.Backdrop.move.title", icon: "fa-solid fa-arrows-up-down-left-right", gm: true, when: () => !!canvas?.scene && !!backdropOf(canvas.scene).kind, open: () => toggleMoving() });
  Hooks.on("canvasReady", () => { draw(); offerMoving(); });
  Hooks.on("canvasTearDown", () => { if ( moving ) endMoving(); clear(); });
  Hooks.on("updateScene", (scene, changed) => {
    if ( !scene.isView || !foundry.utils.hasProperty(changed, `flags.${ID}.backdrop`) ) return;
    draw(); offerMoving();
  });
  // A space scene is lit everywhere: giving a scene its first backdrop switches its global light on, in the same update.
  Hooks.on("preUpdateScene", (scene, changed, options, userId) => {
    if ( userId !== game.user.id ) return;
    if ( !lightsOn(backdropOf(scene).kind, changedKind(changed), foundry.utils.getProperty(changed, "environment.globalLight.enabled") ?? scene.environment?.globalLight?.enabled) ) return;
    foundry.utils.setProperty(changed, "environment.globalLight.enabled", true);
    ui.notifications.info(B("lit"));
  });
  Hooks.on("canvasPan", () => {
    const zoom = canvas.stage?.scale?.x ?? 1;
    if ( handles && !drag && (Math.abs(zoom / handles.zoom - 1) > 0.08) ) drawHandles();
  });
  Hooks.on("renderSceneConfig", onRenderSceneConfig);
}
