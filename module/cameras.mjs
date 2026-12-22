/**
 * Looking through a station's cameras.
 *
 * A camera is an entry among the scene's consoles (module/consoles.mjs) that nobody talks to (SAGA.consoles.camera.device). While one is
 * watched (console.talk.watch), every player's map goes there and shows what it sees, by a source of sight made here and never saved;
 * whoever is at the keys goes from one to the next. The GM's own map stays as it is, with the camera's view marked on it.
 */
import { SAGA } from "./config.mjs";
import { relay, onRelay } from "./relay.mjs";
import { K, consolesOf, consoleOf, changeConsole, pickPoint } from "./consoles.mjs";
import { wayTo } from "./slicing.mjs";
import { powerless } from "./dangers.mjs";

const esc = text => foundry.utils.escapeHTML(String(text ?? ""));

/** The cameras a console works: all of the map's, or those near it. */
export function camerasOf(scene, con) {
  const reach = SAGA.consoles[con.kind].doors, g = scene.grid.size;
  if ( !["all", "near"].includes(reach) ) return [];
  return consolesOf(scene).filter(d => (d.kind === "camera") && ((reach === "all") || (Math.hypot(d.x - con.x, d.y - con.y) <= SAGA.consoleNear * g)))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}

let view = null;

/** The one a camera is watched from, if any. */
export const watchedFrom = scene => consolesOf(scene).find(c => c.talk?.watch && !c.talk.over && (consoleOf(scene, c.talk.watch)?.kind === "camera")) ?? null;

/** To the next camera, the one before, or (0) back to the screen. */
export const flick = (scene, id, step) => relay("consoleWatch", { scene: scene.id, id, step });
function watchNow({ scene: sid, id, step }) {
  const scene = game.scenes.get(sid);
  return changeConsole(scene, id, con => {
    if ( !con.talk ) return;
    const all = camerasOf(scene, con), at = all.findIndex(c => c.id === con.talk.watch);
    con.talk.watch = (step && all.length) ? all[(at + step + all.length) % all.length].id : null;
  });
}

/** Where a camera's eye is: a little before the wall it hangs on. */
export const eyeOf = (scene, cam) => { const r = (cam.dir ?? 90) * Math.PI / 180, g = scene.grid.size * 0.3; return { x: cam.x + Math.cos(r) * g, y: cam.y + Math.sin(r) * g }; };
export const seesOf = cam => Math.max(1, Number(cam.sees) || SAGA.camera.sees);

function sightFrom(scene, cam) {
  const { x, y } = eyeOf(scene, cam), far = seesOf(cam), g = scene.grid.size, range = far * scene.grid.distance, dark = !!cam.night;
  const mode = { enabled: true, range }, doc = new CONFIG.Token.documentClass({ name: cam.name, x: Math.round(x - g / 2), y: Math.round(y - g / 2), width: 1, height: 1, level: canvas.level?.id,
    sight: { enabled: true, range: dark ? range : 0, angle: SAGA.camera.angle }, detectionModes: { basicSight: { enabled: dark, range: dark ? range : 0 }, lightPerception: mode } }, { parent: scene });
  const object = new CONFIG.Token.objectClass(doc), source = new CONFIG.Canvas.visionSourceClass({ sourceId: "sagaCamera", object }), px = (far + 0.5) * g;
  source.initialize({ x, y, elevation: canvas.level?.elevation?.base ?? 0, level: canvas.level?.id, rotation: (cam.dir ?? 90) - 90, angle: SAGA.camera.angle, radius: dark ? px : 0, lightRadius: px, externalRadius: 0, visionMode: "basic", preview: false, disabled: false });
  source.add();
  return source;
}
const looked = () => canvas.perception.update({ initializeVisionModes: true, refreshVision: true, refreshLighting: true });

/** Follow what is being watched on this scene: called when anything of its consoles changes. */
export function followWatch(scene) {
  const con = watchedFrom(scene), mine = con?.talk.user === game.user.id, was = (con && (mine || !game.user.isGM)) ? consoleOf(scene, con.talk.watch) : null, cam = was ? { ...was, broken: was.broken || (powerless(scene, was) ? "dark" : "") } : null;
  if ( !cam ) return endWatch();
  const all = camerasOf(scene, con), key = JSON.stringify([con.id, cam.id, cam.x, cam.y, cam.dir, cam.sees, cam.night, cam.broken, cam.name, all.length]);
  if ( view?.key === key ) return;
  const before = view?.before ?? { x: canvas.stage.pivot.x, y: canvas.stage.pivot.y, scale: canvas.stage.scale.x }, box = view?.box ?? document.createElement("div");
  view?.source?.destroy();
  view = { key, before, box, con: con.id, scene, mine, source: (cam.broken || game.user.isGM || !canvas.visibility.tokenVision) ? null : sightFrom(scene, cam) };
  looked();
  const g = scene.grid.size, r = (cam.dir ?? 90) * Math.PI / 180, far = seesOf(cam);
  canvas.animatePan({ x: cam.x + Math.cos(r) * g * far / 2, y: cam.y + Math.sin(r) * g * far / 2, scale: Math.min(window.innerWidth, window.innerHeight) / ((far + 3) * g), duration: 300 });
  box.id = "saga-camera"; box.className = `saga saga-dialog saga-attack${cam.broken ? " dead" : ""}`;
  const button = (step, icon, label) => `<button type="button" class="saga-chip" data-step="${step}" aria-label="${esc(label)}">${icon ? `<i class="fa-solid ${icon}" inert></i>` : `<span>${esc(label)}</span>`}</button>`;
  box.innerHTML = `<div class="frame"><u></u><u></u><u></u><u></u></div>${cam.broken ? `<div class="lost">${esc(K("noSignal"))}</div>` : ""}
    <div class="bar">${(mine && (all.length > 1)) ? button(-1, "fa-chevron-left", K("before")) : ""}<div class="name" aria-live="polite"><b>${esc(cam.name)}</b><small>${all.findIndex(c => c.id === cam.id) + 1} / ${all.length}</small></div>${(mine && (all.length > 1)) ? button(1, "fa-chevron-right", K("next")) : ""}${mine ? button(0, "", K("back")) : ""}</div>`;
  for ( const b of box.querySelectorAll("[data-step]") ) b.addEventListener("click", () => { b.blur(); flick(scene, con.id, Number(b.dataset.step)); });
  if ( !box.isConnected ) { document.body.append(box); document.body.classList.add("saga-watching"); window.addEventListener("keydown", keys, true); }
}

function endWatch() {
  if ( !view ) return;
  const { source, box, before, scene } = view;
  view = null;
  source?.destroy(); box.remove();
  document.body.classList.remove("saga-watching"); window.removeEventListener("keydown", keys, true);
  if ( !canvas?.ready ) return;
  looked();
  if ( canvas.scene === scene ) canvas.animatePan({ ...before, duration: 300 });
}

/** Whoever is at the keys goes through them with the arrows, and back with Escape. */
function keys(event) {
  const step = { ArrowLeft: -1, ArrowRight: 1, Escape: 0 }[event.key];
  if ( (step === undefined) || !view?.mine || ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName) ) return;
  event.preventDefault(); event.stopPropagation();
  if ( !event.repeat ) flick(view.scene, view.con, step);
}

/** The GM shows a camera what to look at. */
export async function aimCamera(scene, id) {
  const p = await pickPoint(K("aimHint"));
  if ( p ) await changeConsole(scene, id, c => { c.dir = wayTo(c, p); });
}

export function registerCameras() {
  onRelay("consoleWatch", watchNow);
  Hooks.on("canvasTearDown", () => { if ( view ) { view.source?.destroy(); view.source = null; endWatch(); } });
}
