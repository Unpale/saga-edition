/**
 * Placing an area on the map.
 *
 * The squares the area would cover are lit up and follow the pointer: a burst or an autofire spray
 * snaps to the corners of squares; a cone opens from the corner clicked first, one of the attacker's space, and
 * swings round it with the pointer. A click sets it; Escape or a right-click calls it off. The squares stay lit for a few
 * seconds afterwards so the table can see where it landed.
 *
 * The shapes themselves are worked out in module/area.mjs. This file only draws and listens.
 */

import { areaSquares, coneWay } from "./area.mjs";

const LAYER = "saga-area";
const COLOR = 0xE0A030;
const LINGER = 8000;

let clearTimer = null;

/** Light up the squares of an area. */
export function showArea(area) {
  const grid = canvas.interface.grid;
  if ( !grid.highlightLayers[LAYER] ) grid.addHighlightLayer(LAYER);
  grid.clearHighlightLayer(LAYER);
  for ( const sq of areaSquares(area, canvas.grid.size) ) grid.highlightPosition(LAYER, { x: sq.x, y: sq.y, color: COLOR, border: COLOR, alpha: 0.3 });
}

/** Put the lights out, now or after a while. */
export function clearArea(after = 0) {
  clearTimeout(clearTimer);
  const off = () => canvas?.interface?.grid?.clearHighlightLayer(LAYER);
  if ( after ) clearTimer = setTimeout(off, after); else off();
}

/** The four corners of a token's space. */
function cornersOf(token) {
  const size = token.parent.grid.size;
  const w = token.width * size, h = token.height * size;
  return [{ x: token.x, y: token.y }, { x: token.x + w, y: token.y }, { x: token.x, y: token.y + h }, { x: token.x + w, y: token.y + h }];
}

/** The corner a cone opens from, marked on the map: every one that may be taken faintly, the one pointed at in full. */
function markCorner(at, among = []) {
  const g = new PIXI.Graphics(), r = canvas.grid.size * 0.09;
  for ( const c of among ) g.beginFill(COLOR, 0.25).drawCircle(c.x, c.y, r).endFill();
  g.lineStyle(2, COLOR, 0.95).beginFill(COLOR, 0.35).drawCircle(at.x, at.y, r * 1.7).endFill();
  g.eventMode = "none";
  return canvas.interface.addChild(g);
}

/** Windows folded to their title bars while something is pointed out on the map, and unfolded after the last click of it. */
let aside = [], unfold = null;
function stepAside() {
  clearTimeout(unfold);
  for ( const app of foundry.applications.instances.values() ) if ( app.rendered && app.hasFrame && !app.minimized && (app.options.window?.minimizable !== false) && !aside.includes(app) ) { aside.push(app); app.minimize(); }
}
function comeBack() {
  clearTimeout(unfold);
  unfold = setTimeout(() => { const list = aside; aside = []; for ( const app of list ) if ( app.rendered && app.minimized ) app.maximize(); }, 400);
}

/** Follow the pointer until a click settles it (`at` of where it is), or Escape or a right-click calls it off (null). */
function pointed({ at, show, done, hint }) {
  if ( hint ) ui.notifications.info(hint);
  stepAside();
  const stage = canvas.stage;
  return new Promise(resolve => {
    const finish = result => {
      stage.off("pointermove", onMove);
      stage.off("pointerdowncapture", onDown);
      window.removeEventListener("keydown", onKey, true);
      comeBack();
      done(result);
      resolve(result);
    };
    const onMove = event => show(at(event.getLocalPosition(stage)));
    const onDown = event => {
      event.stopPropagation();
      if ( event.button === 2 ) return finish(null);
      const got = at(event.getLocalPosition(stage));
      show(got);
      finish(got);
    };
    const onKey = event => {
      if ( event.key !== "Escape" ) return;
      event.stopPropagation();
      finish(null);
    };
    stage.on("pointermove", onMove);
    // (Before the tokens hear of it: an area may be put down on top of one.)
    stage.on("pointerdowncapture", onDown);
    window.addEventListener("keydown", onKey, true);
  });
}

/** Let the user pick the corner a cone opens from: one of a token's space, or with no token any on the map. */
export function pickCorner({ token = null, hint = "" } = {}) {
  if ( !canvas?.ready ) return Promise.resolve(null);
  const among = token ? cornersOf(token) : [];
  let mark = null;
  const off = () => { mark?.destroy(); mark = null; };
  return pointed({ hint, done: off, show: c => { off(); mark = markCorner(c, among); },
    at: p => among.length ? among.reduce((best, c) => (Math.hypot(c.x - p.x, c.y - p.y) < Math.hypot(best.x - p.x, best.y - p.y)) ? c : best)
      : (({ x, y }) => ({ x, y }))(canvas.grid.getSnappedPoint({ x: p.x, y: p.y }, { mode: CONST.GRID_SNAPPING_MODES.VERTEX })) });
}

/**
 * Let the user pick where a token comes to rest: its space is lit where it would stand and follows the pointer.
 * `snap` turns the pointer's place into the top left corner of the nearest spot allowed. Null: called off.
 */
export function placeToken({ token, snap, hint = "" }) {
  if ( !canvas?.ready ) return Promise.resolve(null);
  const size = canvas.grid.size, grid = canvas.interface.grid;
  clearTimeout(clearTimer);
  const show = spot => {
    if ( !grid.highlightLayers[LAYER] ) grid.addHighlightLayer(LAYER);
    grid.clearHighlightLayer(LAYER);
    if ( spot ) for ( let i = 0; i < token.width; i++ ) for ( let j = 0; j < token.height; j++ ) grid.highlightPosition(LAYER, { x: spot.x + (i * size), y: spot.y + (j * size), color: COLOR, border: COLOR, alpha: 0.3 });
  };
  return pointed({ hint, at: snap, show, done: result => clearArea(result ? 1500 : 0) });
}

/**
 * Let the user place an area. A cone takes two clicks: the corner it opens from, then the way it points.
 * @param {object} o
 * @param {"burst"|"autofire"|"square"|"cone"} o.kind
 * @param {number} o.radius           Radius of a burst, or length of a cone, in squares
 * @param {TokenDocument} [o.token]   The attacker's token: a cone starts from one of its corners
 * @param {{x,y}} [o.origin]          The corner a cone opens from, where it was picked already
 * @param {string} [o.hint]           What to tell the user while they choose
 * @returns {Promise<object|null>}    The area ({ kind, radius, centre } or { kind, radius, origin, direction }), or null if called off
 */
export async function placeArea({ kind, radius, token = null, origin = null, hint = "" }) {
  if ( !canvas?.ready ) return null;
  const cone = kind === "cone", size = canvas.grid.size;
  const space = (cone && !origin && token) ? { x: token.x, y: token.y, w: token.width * size, h: token.height * size } : null;
  if ( cone && !origin && !(origin = await pickCorner({ token, hint: game.i18n.localize("SAGA.Area.pick.corner") })) ) return null;
  clearTimeout(clearTimer);
  const mark = cone ? markCorner(origin) : null;

  /** The area as it would be with the pointer here. */
  const areaAt = point => {
    if ( cone ) return { kind, radius, origin, direction: coneWay(origin, point, space, size) };
    // (A square with an odd number of squares to a side is centred on one of them.)
    const corner = canvas.grid.getSnappedPoint({ x: point.x, y: point.y }, { mode: CONST.GRID_SNAPPING_MODES[((kind === "square") && (Math.round(radius * 2) % 2)) ? "CENTER" : "VERTEX"] });
    return { kind, radius, centre: { x: corner.x, y: corner.y } };
  };
  return pointed({ hint, at: areaAt, show: showArea, done: result => { mark?.destroy(); if ( result ) clearArea(LINGER); else clearArea(); } });
}
