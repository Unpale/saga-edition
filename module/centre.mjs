/**
 * Centre the map on a ship. When a fight in space runs off towards the edge of the map, the GM picks a ship and everything that lies on
 * the scene is shifted by whole squares so that this ship sits in the middle again: tokens (missiles in flight and other stand-ins
 * among them), walls, lights, sounds, notes, drawings, tiles, regions (hazards, mines, zones, templates), and what the system keeps in
 * the scene's own flags by place (consoles and their beams, artillery strikes).
 *
 * Nothing has moved: the tokens are displaced without animation, and the update carries `sagaPushed` (no movement counted, nothing
 * provoked, no mine or device set off, nobody let go of) and `sagaShift` (for the few watchers that react to a push as well).
 * One update for each kind of document, so each is one step of Foundry's own undo.
 *
 *     GM Tools > Centre the Map on a Ship: the ship that is selected, the only ship there is, or one chosen from a list.
 *
 * Every client that looks at the scene then turns its view to the ship (the system's socket, `op: "centreView"`).
 * One Ctrl+Z takes the whole of it back, whatever layer the GM has open: while the shift is still the last thing in the history of every
 * layer it wrote to (`stillLast`), the key is taken before Foundry's own undo, those steps are dropped from the histories and everything
 * is shifted back the same way, as no move. Once anything else was done on one of those layers the key is Foundry's again.
 */
import { addTool } from "./toolbar.mjs";

const ID = "saga-edition";

/* -------------------------------------------- */
/*  The arithmetic: plain data in, plain data out
/* -------------------------------------------- */

/**
 * How far everything is shifted so that a ship comes to the middle: whole squares, the nearest there are.
 * @param {{x: number, y: number, width: number, height: number}} ship   a token: its corner in pixels, its size in squares
 * @param {number} grid                                                  the side of a square in pixels
 * @param {{x: number, y: number, width: number, height: number}} rect   the map itself, without the margin round it
 * @returns {{dx: number, dy: number}} in pixels
 */
export function shiftFor(ship, grid, rect) {
  const g = Math.max(1, grid), whole = n => (Math.round(n / g) * g) || 0;
  return { dx: whole(rect.x + (rect.width / 2) - (ship.x + (ship.width * g / 2))), dy: whole(rect.y + (rect.height / 2) - (ship.y + (ship.height * g / 2))) };
}

const at = (o, dx, dy) => ({ ...o, x: o.x + dx, y: o.y + dy });

/** One shape of a region, in its new place. `grid`: the side of a square, for a shape that is a list of squares. */
export function shiftShape(shape, dx, dy, grid) {
  const s = { ...shape };
  if ( Number.isFinite(s.x) && Number.isFinite(s.y) ) { s.x += dx; s.y += dy; }
  if ( Array.isArray(s.points) ) s.points = s.points.map((n, i) => n + ((i % 2) ? dy : dx));
  if ( s.origin && Number.isFinite(s.origin.x) ) s.origin = at(s.origin, dx, dy);
  if ( Array.isArray(s.offsets) ) s.offsets = s.offsets.map(o => ({ ...o, i: o.i + Math.round(dy / grid), j: o.j + Math.round(dx / grid) }));
  if ( s.base && (typeof s.base === "object") ) s.base = shiftShape(s.base, dx, dy, grid);
  return s;
}

/**
 * Every change that shifts a scene.
 * @param {object} scene   the scene as plain data (`scene.toObject()`): its embedded lists and its flags
 * @param {number} dx      pixels, a whole number of squares
 * @param {number} dy
 * @param {number} grid    the side of a square in pixels
 * @returns {{updates: Record<string, object[]>, flags: object|null}}  for each kind of document the changes by `_id`; the scene's own flags that change
 */
export function shiftScene(scene, dx, dy, grid) {
  const updates = {}, put = (kind, list) => { if ( list.length ) updates[kind] = list; }, moved = list => (list ?? []).map(d => ({ _id: d._id, x: d.x + dx, y: d.y + dy }));
  if ( !dx && !dy ) return { updates, flags: null };
  put("Wall", (scene.walls ?? []).map(w => ({ _id: w._id, c: w.c.map((n, i) => n + ((i % 2) ? dy : dx)) })));
  put("AmbientLight", moved(scene.lights));
  put("AmbientSound", moved(scene.sounds));
  put("Note", moved(scene.notes));
  put("Drawing", moved(scene.drawings));
  put("Tile", moved(scene.tiles));
  // (The way a mount went this turn is kept on its token by place.)
  put("Token", (scene.tokens ?? []).map(t => { const path = t.flags?.[ID]?.ridden?.path;
    return { _id: t._id, x: t.x + dx, y: t.y + dy, ...(Array.isArray(path) ? { [`flags.${ID}.ridden.path`]: path.map(p => at(p, dx, dy)) } : {}) }; }));
  // (A region that is fastened to a token goes where its token goes: Foundry sees to that.)
  const ids = new Set((scene.tokens ?? []).map(t => t._id));
  put("Region", (scene.regions ?? []).filter(r => !ids.has(r.attachment?.token)).map(r => ({ _id: r._id, shapes: (r.shapes ?? []).map(s => shiftShape(s, dx, dy, grid)) })));
  // What the scene itself keeps by place: consoles (and where a beam or a wire of theirs ends), strikes called down on a square.
  const own = scene.flags?.[ID] ?? {}, flags = {};
  for ( const [id, c] of Object.entries(own.consoles ?? {}) ) {
    if ( !c || !Number.isFinite(c.x) || !Number.isFinite(c.y) ) continue;
    flags[`flags.${ID}.consoles.${id}.x`] = c.x + dx; flags[`flags.${ID}.consoles.${id}.y`] = c.y + dy;
    if ( c.to && Number.isFinite(c.to.x) ) flags[`flags.${ID}.consoles.${id}.to`] = at(c.to, dx, dy);
  }
  // (A strike counts its squares across first: i across, j down.)
  const di = Math.round(dx / grid), dj = Math.round(dy / grid), square = s => ({ ...s, i: s.i + di, j: s.j + dj });
  for ( const [id, s] of Object.entries(own.strikes ?? {}) ) for ( const key of ["at", "aim"] ) if ( s?.[key] && Number.isFinite(s[key].i) ) flags[`flags.${ID}.strikes.${id}.${key}`] = square(s[key]);
  return { updates, flags: Object.keys(flags).length ? flags : null };
}

/** How many of these tokens would lie wholly off the map after the shift. */
export function strays(tokens, dx, dy, grid, rect) {
  return (tokens ?? []).filter(t => { const x = t.x + dx, y = t.y + dy; return (x + (t.width * grid) <= rect.x) || (y + (t.height * grid) <= rect.y) || (x >= rect.x + rect.width) || (y >= rect.y + rect.height); }).length;
}

/**
 * Where each of these entries of a fight began its turn (the flag `turnFrom`), in its new place: what is measured from there stays as it was.
 * @param {{_id: string, sceneId?: string, flags?: object}[]} combatants   as plain data
 * @returns {object[]} the changes by `_id`
 */
export function shiftTurns(combatants, dx, dy) {
  return (combatants ?? []).filter(c => Number.isFinite(c.flags?.[ID]?.turnFrom?.x) && Number.isFinite(c.flags[ID].turnFrom.y)).map(c => ({ _id: c._id, [`flags.${ID}.turnFrom`]: at(c.flags[ID].turnFrom, dx, dy) }));
}

/**
 * Whether a shift is still the last thing that was done: the newest step in the history of every layer it wrote to is the one it left there.
 * @param {[object, object][]} steps   for each layer: the step the shift left, the newest step there now
 */
export const stillLast = steps => (steps.length > 0) && steps.every(([left, now]) => !!left && (left === now));

/** The order the kinds are written in. Tokens come before regions: what Foundry then works out about who stands in which region is its last word. */
export const ORDER = ["Wall", "AmbientLight", "AmbientSound", "Note", "Drawing", "Tile", "Token", "Region"];

/* -------------------------------------------- */
/*  In Foundry
/* -------------------------------------------- */

const C = (key, data) => data ? game.i18n.format(`SAGA.Jump.centre.${key}`, data) : game.i18n.localize(`SAGA.Jump.centre.${key}`);
const isShip = t => (t.actor?.type === "vehicle") && !t.flags?.[ID]?.thing;

/** The last shift this GM made, while it can be taken back: { scene, dx, dy, steps: [[layer, the step it left in that layer's history]] }. */
let last = null;
const stepsNow = () => (last?.steps ?? []).map(([layer, step]) => [step, layer.history.at(-1)]);

/**
 * Write a shift. `back`: it takes an earlier one back, and leaves nothing in the histories.
 * @returns {Promise<[object, object][]>} for each layer written to, the step that is now the newest in its history
 */
async function write(scene, dx, dy, { back = false } = {}) {
  const g = scene.grid.size, { updates, flags } = shiftScene(scene.toObject(), dx, dy, g), steps = [];
  const options = { animate: false, sagaPushed: true, sagaShift: true, ...(back ? { isUndo: true, sagaWhole: true } : {}) };
  // (First what the scene keeps itself: whoever sits at a console is then still beside it when their token is looked at.)
  if ( flags ) await scene.update(flags, options);
  for ( const kind of ORDER ) {
    const list = updates[kind];
    if ( !list ) continue;
    // A token is set down in its new place: no path, no walls in its way, no cost, no ruler.
    const how = (kind === "Token") ? { movement: Object.fromEntries(list.map(u => [u._id, { waypoints: [{ x: u.x, y: u.y, action: "displace" }], method: back ? "undo" : "api", autoRotate: false, showRuler: false, constrainOptions: { ignoreWalls: true, ignoreCost: true } }])) } : {};
    await scene.updateEmbeddedDocuments(kind, list, { ...options, ...how });
    const layer = (!back && (canvas.scene === scene)) ? canvas.getLayerByEmbeddedName(kind) : null, step = layer?.history.at(-1);
    if ( !step || (step.type !== "update") || !step.data.every(d => list.some(u => u._id === d._id)) ) continue;
    // Undone with Foundry's own undo, the tokens are set back the same way: that is no move either.
    if ( kind === "Token" ) Object.assign(step.options, { sagaPushed: true, sagaShift: true });
    steps.push([layer, step]);
  }
  // Whoever is in a fight here began their turn somewhere: that place has shifted too.
  for ( const combat of game.combats ) {
    const turns = shiftTurns(combat.combatants.filter(c => (c.sceneId ?? combat.scene?.id) === scene.id).map(c => c.toObject()), dx, dy);
    if ( turns.length ) await combat.updateEmbeddedDocuments("Combatant", turns, options);
  }
  return steps;
}

/** Ctrl+Z: the last shift is taken back whole, if it is still the last thing done. False: the key is not ours. */
export function undoShift() {
  if ( !game.user.isGM || !last || !canvas?.ready || (canvas.scene?.id !== last.scene) ) return false;
  if ( !stillLast(stepsNow()) ) { last = null; return false; }
  const { dx, dy, steps } = last, scene = canvas.scene;
  last = null;
  for ( const [layer] of steps ) layer.history.pop();
  write(scene, -dx, -dy, { back: true }).then(() => ui.notifications.info(C("undone")));
  return true;
}

/** A client is told where the ship now is: it turns its view there, if it looks at that scene. */
function lookAt({ scene, x, y } = {}) {
  if ( canvas?.ready && (canvas.scene?.id === scene) && Number.isFinite(x) && Number.isFinite(y) ) canvas.animatePan({ x, y, duration: 600 });
}

/** Shift everything on a scene so that this token sits in the middle. GM only. */
export async function centreOn(token) {
  const scene = token?.parent;
  if ( !game.user.isGM || !scene ) return false;
  if ( scene.grid.isHexagonal ) { ui.notifications.warn(C("squaresOnly")); return false; }
  const g = scene.grid.size, r = scene.dimensions.sceneRect, rect = { x: r.x, y: r.y, width: r.width, height: r.height };
  const src = token._source, { dx, dy } = shiftFor({ x: src.x, y: src.y, width: src.width, height: src.height }, g, rect);
  if ( !dx && !dy ) { ui.notifications.info(C("already", { name: token.name })); return false; }
  const data = scene.toObject(), view = { scene: scene.id, x: src.x + dx + (src.width * g / 2), y: src.y + dy + (src.height * g / 2) };
  last = null;
  const steps = await write(scene, dx, dy);
  if ( steps.length ) last = { scene: scene.id, dx, dy, steps };
  // Everybody who looks at this scene turns to the ship.
  game.socket.emit(`system.${ID}`, { op: "centreView", data: view });
  lookAt(view);
  const off = strays(data.tokens.filter(t => !t.flags?.[ID]?.thing), dx, dy, g, rect);
  ui.notifications[off ? "warn" : "info"](C(off ? "doneStrays" : "done", { name: token.name, n: off }));
  return true;
}

/** The GM's button: the ship that is selected, the only one there is, or one from a list. */
export async function openCentre() {
  const scene = canvas?.scene;
  if ( !game.user.isGM || !canvas?.ready || !scene ) return;
  const ships = scene.tokens.filter(isShip);
  if ( !ships.length ) return ui.notifications.warn(C("noShips"));
  const held = canvas.tokens.controlled.map(t => t.document).filter(isShip);
  if ( held.length === 1 ) return centreOn(held[0]);
  if ( ships.length === 1 ) return centreOn(ships[0]);
  const { pickFrom } = await import("./picker.mjs");
  const pick = await pickFrom(ships.map(t => ({ id: t.id, name: t.name, img: t.texture?.src ?? "", words: t.hidden ? C("hidden") : "" })), { title: C("title"), placeholder: C("search") });
  if ( pick ) return centreOn(scene.tokens.get(pick.id));
}

/** Called at init. */
export function registerCentre() {
  // A shift that is undone: where a turn began goes back with its token.
  Hooks.on("moveToken", (token, movement, options, user) => {
    if ( ((user?.id ?? user) !== game.user.id) || !options?.isUndo || !options.sagaShift || options.sagaWhole ) return;
    const dx = movement.destination.x - movement.origin.x, dy = movement.destination.y - movement.origin.y;
    for ( const combat of game.combats ) {
      const turns = shiftTurns(combat.combatants.filter(c => (c.tokenId === token.id) && ((c.sceneId ?? combat.scene?.id) === token.parent.id)).map(c => c.toObject()), dx, dy);
      if ( turns.length ) combat.updateEmbeddedDocuments("Combatant", turns);
    }
  });
  // Ctrl+Z, before Foundry's own: only while a shift is the last thing done.
  game.keybindings.register(ID, "undoCentre", { name: "SAGA.Jump.centre.undoKey", uneditable: [{ key: "KeyZ", modifiers: ["Control"] }], restricted: true, precedence: CONST.KEYBINDING_PRECEDENCE.PRIORITY, onDown: () => undoShift() });
  Hooks.once("ready", () => game.socket.on(`system.${ID}`, ({ op, data } = {}) => { if ( op === "centreView" ) lookAt(data); }));
  addTool("sagaCentre", { group: "space", title: "SAGA.Jump.centre.title", icon: "fa-solid fa-arrows-to-dot", open: () => openCentre(), gm: true });
}
