/**
 * Placing an area on the map.
 *
 * The squares the area would cover are lit up and follow the pointer: a burst or an autofire spray
 * snaps to the corners of squares, a cone swings round the corner of the attacker's space nearest the
 * pointer. A click sets it; Escape or a right-click calls it off. The squares stay lit for a few
 * seconds afterwards so the table can see where it landed.
 *
 * The shapes themselves are worked out in module/area.mjs. This file only draws and listens.
 */

import { areaSquares, directionTo } from "./area.mjs";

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

/**
 * Let the user place an area.
 * @param {object} o
 * @param {"burst"|"autofire"|"cone"} o.kind
 * @param {number} o.radius           Radius of a burst, or length of a cone, in squares
 * @param {TokenDocument} [o.token]   The attacker's token: a cone starts from one of its corners
 * @param {string} [o.hint]           What to tell the user while they choose
 * @returns {Promise<object|null>}    The area ({ kind, radius, centre } or { kind, radius, origin, direction }), or null if called off
 */
export function placeArea({ kind, radius, token = null, hint = "" }) {
  if ( !canvas?.ready ) return Promise.resolve(null);
  if ( hint ) ui.notifications.info(hint);
  const stage = canvas.stage;
  clearTimeout(clearTimer);

  /** The area as it would be with the pointer here. */
  const areaAt = point => {
    if ( kind === "cone" ) {
      // From the corner of the attacker's space nearest the pointer, towards the pointer.
      const origin = cornersOf(token).reduce((best, c) => (Math.hypot(c.x - point.x, c.y - point.y) < Math.hypot(best.x - point.x, best.y - point.y)) ? c : best);
      return { kind, radius, origin, direction: directionTo(origin, point) };
    }
    // (A square with an odd number of squares to a side is centred on one of them.)
    const corner = canvas.grid.getSnappedPoint({ x: point.x, y: point.y }, { mode: CONST.GRID_SNAPPING_MODES[((kind === "square") && (Math.round(radius * 2) % 2)) ? "CENTER" : "VERTEX"] });
    return { kind, radius, centre: { x: corner.x, y: corner.y } };
  };

  return new Promise(resolve => {
    let current = null;
    const finish = result => {
      stage.off("pointermove", onMove);
      stage.off("pointerdowncapture", onDown);
      window.removeEventListener("keydown", onKey, true);
      if ( result ) clearArea(LINGER); else clearArea();
      resolve(result);
    };
    const onMove = event => {
      current = areaAt(event.getLocalPosition(stage));
      showArea(current);
    };
    const onDown = event => {
      event.stopPropagation();
      if ( event.button === 2 ) return finish(null);
      current = areaAt(event.getLocalPosition(stage));
      showArea(current);
      finish(current);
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
