/**
 * Painting squares on the map: the line a strafing run flies over, and the block of space Focused Fire falls on.
 * The squares light up as the pointer moves. What they come to (a strafing run's penalty) is written beside the pointer.
 * Escape or the right button calls it off. The shapes are worked out in module/fleet.mjs.
 */
import { lineSquares, blockSquares } from "./fleet.mjs";
import { clearArea } from "./placement.mjs";

const LAYER = "saga-area", COLOR = 0xE0A030, LINGER = 8000;

/** Light up squares. */
export function showSquares(squares) {
  const grid = canvas.interface.grid, g = canvas.grid.size;
  if ( !grid.highlightLayers[LAYER] ) grid.addHighlightLayer(LAYER);
  grid.clearHighlightLayer(LAYER);
  for ( const s of squares ) grid.highlightPosition(LAYER, { x: s.i * g, y: s.j * g, color: COLOR, border: COLOR, alpha: 0.3 });
}

/**
 * Let the user paint.
 * @param {object} o
 * @param {(at: {i: number, j: number}, from: {i: number, j: number}|null) => object[]} o.shape   The squares for where the pointer is
 * @param {boolean} [o.drag]       The first click sets one end, the second the other
 * @param {(squares: object[]) => string} [o.say]   What to write beside the pointer
 * @param {string} [o.hint]
 * @returns {Promise<{i: number, j: number}[]|null>}   null: called off
 */
function paint({ shape, drag = false, say = null, hint = "" }) {
  if ( !canvas?.ready ) return Promise.resolve(null);
  const note = hint ? ui.notifications.info(hint, { permanent: true }) : null;
  const stage = canvas.stage, g = canvas.grid.size;
  const label = document.createElement("div");
  label.className = "saga-paint-label";
  label.hidden = true;
  document.body.append(label);
  return new Promise(resolve => {
    let from = null;
    const at = event => { const p = event.getLocalPosition(stage); return { i: p.x / g, j: p.y / g }; };
    const draw = event => {
      const squares = shape(at(event), from);
      showSquares(squares);
      const text = (say && (from || !drag)) ? say(squares) : "";
      label.hidden = !text;
      if ( text ) { label.textContent = text; label.style.left = `${event.client.x + 18}px`; label.style.top = `${event.client.y + 18}px`; }
      return squares;
    };
    const finish = result => {
      stage.off("pointermove", draw);
      stage.off("pointerdowncapture", onDown);
      window.removeEventListener("keydown", onKey, true);
      label.remove();
      if ( note ) ui.notifications.remove?.(note);
      if ( result ) clearArea(LINGER); else clearArea();
      resolve(result);
    };
    const onDown = event => {
      event.stopPropagation();
      if ( event.button === 2 ) return finish(null);
      if ( drag && !from ) { from = at(event); draw(event); return; }
      finish(draw(event));
    };
    const onKey = event => {
      if ( event.key !== "Escape" ) return;
      event.stopPropagation();
      finish(null);
    };
    stage.on("pointermove", draw);
    stage.on("pointerdowncapture", onDown);  // Before the token under the pointer takes the click for itself.
    window.addEventListener("keydown", onKey, true);
  });
}

const square = p => ({ i: Math.floor(p.i), j: Math.floor(p.j) });

/** A straight line one square wide, from a first click to a second. */
export const paintLine = ({ min, max, say, hint }) => paint({ drag: true, say, hint, shape: (at, from) => from ? lineSquares(square(from), square(at), min, max) : [square(at)] });

/** Where shells fall: a block of n by n squares, and the square within it that was picked. shift: where that square goes with the pointer here. */
export async function paintStrike({ n, hint, shift = null }) {
  const { squareAt, middleOf } = await import("./artillery.mjs");
  let last = null;
  const squares = await paint({ hint, shape: at => { last = shift ? shift(at) : squareAt(at); return blockSquares(middleOf(last, n), n); } });
  clearArea();  // (The strike's own marker takes over.)
  return squares && last;
}

/** A block of n by n squares under the pointer. */
export const paintBlock = ({ n, hint }) => paint({ hint, shape: at => blockSquares(at, n) });
