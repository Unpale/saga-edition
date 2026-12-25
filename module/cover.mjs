/**
 * Cover between an attacker and a target, by the rule of corners.
 *
 * The attacker picks one corner of their space. If any straight line from it to a corner of the target's
 * space passes through a barrier or a square another creature occupies, the target has cover. The
 * attacker picks the corner that serves them best, so the target has cover only if every corner gives it.
 *
 *   - A line that only runs along a wall, or touches its end or a creature's edge, does not count.
 *   - An adjacent target never has cover.
 *   - A low object gives cover unless it is in the attacker's own space or the squares next to it:
 *     the attacker shoots over those.
 *   - A wall marked as a narrow opening gives improved cover.
 *   - With no clear line from any corner to any corner, there is no line of effect: total cover.
 *
 * coverBetween() is plain geometry and touches nothing of Foundry, so it can be tested on its own.
 * coverForTokens() gathers the walls and creatures of a scene for it.
 */

import { coverLines } from "./freeobjects.mjs";

const ID = "saga-edition";

/** Cover levels, from none to total. */
export const COVER_LEVELS = ["none", "cover", "improved", "total"];

/** The cover bonus to Reflex Defense of each level. Total cover has none: the target cannot be attacked. */
export const COVER_BONUS = { none: 0, cover: 5, improved: 10, total: 0 };

const EPS = 1e-6;
const cross = (ax, ay, bx, by) => (ax * by) - (ay * bx);

/**
 * Where segment p-q properly crosses segment a-b: a point strictly inside both. Touching an end, or
 * running along the other segment, is not a crossing.
 * @returns {{x: number, y: number}|null}
 */
export function crossing(p, q, a, b, slack = 0) {
  const rx = q.x - p.x, ry = q.y - p.y;
  const sx = b.x - a.x, sy = b.y - a.y;
  const denom = cross(rx, ry, sx, sy);
  if ( Math.abs(denom) < EPS ) return null; // parallel, or along the wall
  const t = cross(a.x - p.x, a.y - p.y, sx, sy) / denom;
  const u = cross(a.x - p.x, a.y - p.y, rx, ry) / denom;
  if ( (t <= EPS) || (t >= 1 - EPS) || (u <= EPS) || (u >= 1 - EPS) ) return null;
  const hit = { x: p.x + (t * rx), y: p.y + (t * ry) };
  // Passing within a hair of the wall's end is nicking its corner, not passing through it.
  if ( slack && (Math.min(Math.hypot(hit.x - a.x, hit.y - a.y), Math.hypot(hit.x - b.x, hit.y - b.y)) < slack) ) return null;
  return hit;
}

/** Does segment p-q pass through the inside of a rectangle? Running along an edge or touching a corner does not count. */
export function throughRect(p, q, rect) {
  // Clip the segment to the rectangle's open interior (Liang-Barsky) and see whether anything is left.
  let t0 = 0, t1 = 1;
  const dx = q.x - p.x, dy = q.y - p.y;
  const edges = [[-dx, p.x - rect.x], [dx, rect.x + rect.w - p.x], [-dy, p.y - rect.y], [dy, rect.y + rect.h - p.y]];
  for ( const [d, n] of edges ) {
    if ( Math.abs(d) < EPS ) { if ( n <= EPS ) return false; continue; } // parallel to this side and not inside it
    const t = n / d;
    if ( d < 0 ) t0 = Math.max(t0, t); else t1 = Math.min(t1, t);
    if ( t0 >= t1 - EPS ) return false;
  }
  return (t1 - t0) > EPS;
}

/**
 * The four corners of a rectangle, each drawn in by a hair towards its middle. Walls usually lie exactly on
 * the lines of the grid, and so do corners: a corner sitting on a wall must count as being on its own
 * side of it, or a wall between two neighbours would never be crossed.
 */
const corners = (r, inset = 0) => [{ x: r.x + inset, y: r.y + inset }, { x: r.x + r.w - inset, y: r.y + inset },
  { x: r.x + inset, y: r.y + r.h - inset }, { x: r.x + r.w - inset, y: r.y + r.h - inset }];

/** The squares a rectangle covers, one rectangle per square of the grid. */
function squares(rect, grid) {
  const out = [];
  const nx = Math.max(1, Math.round(rect.w / grid)), ny = Math.max(1, Math.round(rect.h / grid));
  for ( let i = 0; i < nx; i++ ) for ( let j = 0; j < ny; j++ ) out.push({ x: rect.x + (i * rect.w / nx), y: rect.y + (j * rect.h / ny), w: rect.w / nx, h: rect.h / ny });
  return out;
}

/** The gap between two rectangles in each direction: 0 when they touch or overlap. */
function gap(a, b) {
  return Math.max(0, a.x - (b.x + b.w), b.x - (a.x + a.w), a.y - (b.y + b.h), b.y - (a.y + a.h));
}

/**
 * Work out the cover a target has from an attacker.
 * @param {object} o
 * @param {{x,y,w,h}} o.attacker     The attacker's space, in pixels
 * @param {{x,y,w,h}} o.target       The target's space
 * @param {number} o.grid            The size of one square, in pixels
 * @param {{a:{x,y}, b:{x,y}, kind:"wall"|"low"|"improved"}[]} [o.walls]  Barriers, as lines
 * @param {{x,y,w,h, name?:string}[]} [o.creatures]  The spaces of every other creature
 * @param {boolean} [o.melee]        A melee attack: a creature bigger than one square may count from any one of its squares
 * @returns {{level: "none"|"cover"|"improved"|"total", reasons: string[], adjacent: boolean}}
 *   reasons: what gives the cover, as "wall", "low", "improved", "creature:<name>" or "terrain" (squares that give cover by themselves)
 */
export function coverBetween({ attacker, target, grid, walls = [], creatures = [], melee = false }) {
  const adjacent = gap(attacker, target) < EPS;
  // The attacker's choice of corner: any corner of any square of their space.
  const inset = grid * 1e-4, slack = grid * 1e-2;
  const from = new Map();
  for ( const sq of squares(attacker, grid) ) for ( const c of corners(sq, inset) ) from.set(`${c.x},${c.y}`, c);
  // The target's corners. In melee a big creature may be judged by any one of its squares, whichever suits the attacker.
  const targetSets = melee ? squares(target, grid).map(sq => corners(sq, inset)) : [corners(target, inset)];
  // Low objects in the attacker's own space or next to it are shot over.
  const near = { x: attacker.x - grid, y: attacker.y - grid, w: attacker.w + (2 * grid), h: attacker.h + (2 * grid) };
  const inside = (pt, r) => (pt.x > r.x - EPS) && (pt.x < r.x + r.w + EPS) && (pt.y > r.y - EPS) && (pt.y < r.y + r.h + EPS);

  let best = null;
  for ( const to of targetSets ) {
    for ( const c of from.values() ) {
      let level = 0;           // the worst any line from this corner meets
      let blockedLines = 0;    // lines stopped by a full wall
      const reasons = new Set();
      for ( const t of to ) {
        let blocked = false;
        for ( const wall of walls ) {
          const hit = crossing(c, t, wall.a, wall.b, slack);
          if ( !hit ) continue;
          if ( wall.kind === "low" ) {
            if ( inside(hit, near) ) continue;
            level = Math.max(level, 1); reasons.add("low");
          }
          else if ( wall.kind === "improved" ) { level = Math.max(level, 2); reasons.add("improved"); }
          else { blocked = true; level = Math.max(level, 1); reasons.add("wall"); }
        }
        for ( const creature of creatures ) {
          if ( throughRect(c, t, creature) ) { level = Math.max(level, creature.better ? 2 : 1); reasons.add(creature.terrain ? "terrain" : `creature:${creature.name ?? ""}`); }
        }
        if ( blocked ) blockedLines++;
      }
      // Every line from this corner stopped by a wall: from here there is no line of effect.
      if ( blockedLines === to.length ) level = 3;
      if ( !best || (level < best.level) ) best = { level, reasons };
      if ( best.level === 0 ) break;
    }
    if ( best?.level === 0 ) break;
  }
  let level = COVER_LEVELS[best?.level ?? 0];
  // An adjacent opponent never has cover. With a solid wall between them they still cannot be attacked.
  if ( adjacent && (level !== "total") ) return { level: "none", reasons: [], adjacent };
  return { level, reasons: level === "none" ? [] : [...best.reasons], adjacent };
}

/**
 * Do two creatures flank a third? Both must be next to it, and the line between their middles must cross
 * its space from one side to the opposite side (or from corner to opposite corner).
 * @param {{x,y,w,h}} a       One attacker's space
 * @param {{x,y,w,h}} b       The other's
 * @param {{x,y,w,h}} target  The space of the creature between them
 */
export function flanks(a, b, target) {
  if ( (gap(a, target) > EPS) || (gap(b, target) > EPS) ) return false;
  const p = { x: a.x + (a.w / 2), y: a.y + (a.h / 2) }, q = { x: b.x + (b.w / 2), y: b.y + (b.h / 2) };
  const dx = q.x - p.x, dy = q.y - p.y;
  // Clip the line to the target's space, remembering which sides it comes in and goes out by.
  const sides = [["left", -dx, p.x - target.x], ["right", dx, target.x + target.w - p.x], ["top", -dy, p.y - target.y], ["bottom", dy, target.y + target.h - p.y]];
  let t0 = 0, t1 = 1;
  const marks = [];
  for ( const [side, d, n] of sides ) {
    if ( Math.abs(d) < EPS ) { if ( n < -EPS ) return false; continue; }
    const t = n / d;
    marks.push({ side, t, entering: d < 0 });
    if ( d < 0 ) t0 = Math.max(t0, t); else t1 = Math.min(t1, t);
  }
  if ( t0 > t1 + EPS ) return false;
  const near = (x, y) => Math.abs(x - y) < 1e-4;
  const inBy = marks.filter(m => m.entering && near(m.t, t0)).map(m => m.side);
  const outBy = marks.filter(m => !m.entering && near(m.t, t1)).map(m => m.side);
  const opposite = { left: "right", right: "left", top: "bottom", bottom: "top" };
  return inBy.some(side => outBy.includes(opposite[side]));
}

/* -------------------------------------------- */
/*  Reading a scene                             */
/* -------------------------------------------- */

/** What a wall is for cover: "low" or "improved" as set on the wall, a plain "wall" if it blocks movement, or null. */
export function wallCoverKind(wall) {
  const flag = wall.flags?.[ID]?.cover;
  if ( (flag === "low") || (flag === "improved") ) return flag;
  // An open door is no barrier. A wall that does not stop movement (a window drawn for sight only) is none either.
  if ( wall.door && (wall.ds === CONST.WALL_DOOR_STATES.OPEN) ) return null;
  return wall.move === CONST.WALL_MOVEMENT_TYPES.NONE ? null : "wall";
}

const tokenRect = (token, grid) => ({ x: token.x, y: token.y, w: token.width * grid, h: token.height * grid, name: token.name });

/** The barriers and creatures of a scene, on one floor, for coverBetween. */
/** Squares from one space to another, a diagonal step counting as two. */
function squaresOff(a, b, grid) {
  const off = (p, P, q, Q) => ((p < Q - EPS) && (q < P - EPS)) ? 0 : Math.round(Math.max(p - Q, q - P) / grid) + 1;
  return off(a.x, a.x + a.w, b.x, b.x + b.w) + off(a.y, a.y + a.h, b.y, b.y + b.h);
}

function sceneInputs(scene, level, exclude = [], sheltered = null) {
  const grid = scene.grid.size;
  // A wall listing no floor is on every floor.
  const onLevel = wall => !wall.levels?.size || !level || wall.levels.has(level);
  const walls = [];
  for ( const wall of scene.walls ) {
    const kind = onLevel(wall) ? wallCoverKind(wall) : null;
    if ( kind ) walls.push({ a: { x: wall.c[0], y: wall.c[1] }, b: { x: wall.c[2], y: wall.c[3] }, kind });
  }
  // Squares filled with low objects: each of their four sides is a low wall.
  for ( const r of scene.regions ?? [] ) if ( r.flags?.[ID]?.lowCover ) for ( const s of r.shapes ) {
    const [x, y, X, Y] = [s.x, s.y, s.x + s.width, s.y + s.height];
    for ( const [a, b, c, d] of [[x, y, X, y], [X, y, X, Y], [X, Y, x, Y], [x, Y, x, y]] ) walls.push({ a: { x: a, y: b }, b: { x: c, y: d }, kind: "low" });
  }
  // Free-standing objects (module/freeobjects.mjs): a low one is a low wall on each side, a barrier a wall; never the one that is itself attacked.
  if ( scene.tiles ) walls.push(...coverLines(scene, level, exclude));
  const creatures = scene.tokens.filter(t => !exclude.includes(t) && t.actor && !t.hidden && !t.flags?.[ID]?.thing && (!t.level || !level || (t.level === level)))
    // (One of the target's own side, near it, may be better cover than a body is.)
    .map(t => ({ ...tokenRect(t, grid), better: !!sheltered && (t.disposition === sheltered.disposition) && !!t.actor.system.rules?.has("betterSoftCover") && (squaresOff(tokenRect(t, grid), tokenRect(sheltered, grid), grid) <= 3) }));
  return { grid, walls, creatures };
}

/**
 * The squares between two spaces that give cover by themselves (a trap room whose hazard says so: asteroids, debris), a run along each row as one
 * rectangle. The squares the attacker is in are none: it shoots out of them, neither into nor through.
 */
function terrainRects(scene, level, attacker, target) {
  const grid = scene.grid.size, rooms = [...(scene.regions ?? [])].filter(r => { const z = r.flags?.[ID]?.danger; return z?.on && z.ground?.cover && (!r.levels?.size || !level || r.levels.has(level)); });
  if ( !rooms.length ) return [];
  const out = [], i0 = Math.floor(Math.min(attacker.x, target.x) / grid + EPS), i1 = Math.ceil(Math.max(attacker.x + attacker.w, target.x + target.w) / grid - EPS);
  const j0 = Math.floor(Math.min(attacker.y, target.y) / grid + EPS), j1 = Math.ceil(Math.max(attacker.y + attacker.h, target.y + target.h) / grid - EPS);
  const mine = (x, y) => (x > attacker.x) && (x < attacker.x + attacker.w) && (y > attacker.y) && (y < attacker.y + attacker.h);
  for ( let j = j0; j < j1; j++ ) for ( let i = i0, from = null; i <= i1; i++ ) {
    const x = (i + 0.5) * grid, y = (j + 0.5) * grid, on = (i < i1) && !mine(x, y) && rooms.some(r => r.testPoint({ x, y, elevation: attacker.elevation ?? 0 }));
    if ( on ) from ??= i;
    else if ( from !== null ) { out.push({ x: from * grid, y: j * grid, w: (i - from) * grid, h: grid, terrain: true }); from = null; }
  }
  return out;
}

/** The cover a craft has from another for the squares alone that lie between them: what vehicle combat takes of the map. */
export function terrainCover(attacker, target) {
  const scene = attacker?.parent;
  if ( !scene || (target?.parent !== scene) ) return { level: "none", reasons: [] };
  const grid = scene.grid.size, a = tokenRect(attacker, grid), t = tokenRect(target, grid);
  return coverBetween({ attacker: a, target: t, grid, creatures: terrainRects(scene, attacker.level, { ...a, elevation: attacker.elevation }, t) });
}

/** Whether two tokens stand on the same floor of their scene. */
export const sameFloor = (a, b) => !a?.level || !b?.level || (a.level === b.level);

/**
 * The cover one token has from another on their scene.
 * @param {TokenDocument} attacker
 * @param {TokenDocument} target
 * @param {object} [o]
 * @param {boolean} [o.melee]
 */
export function coverForTokens(attacker, target, { melee = false } = {}) {
  const scene = attacker.parent;
  if ( !scene || (target.parent !== scene) ) return { level: "none", reasons: [], adjacent: false };
  const { grid, walls, creatures } = sceneInputs(scene, attacker.level, [attacker, target], target);
  const a = tokenRect(attacker, grid), t = tokenRect(target, grid);
  creatures.push(...terrainRects(scene, attacker.level, { ...a, elevation: attacker.elevation }, t));
  const found = coverBetween({ attacker: a, target: t, grid, walls, creatures, melee });
  // (The shelter of a friendly craft: module/fleet.mjs.)
  return ((found.level === "none") && globalThis.SAGA_sheltered?.(attacker, target)) ? { ...found, level: "cover", reasons: [...found.reasons, "shelter"] } : found;
}

/**
 * The cover a token has from a point on its scene: the centre of a burst or of a splash.
 * @param {{x: number, y: number}} point
 * @param {TokenDocument} target
 * @param {TokenDocument[]} [ignore]   Creatures that are not in the way (the one a splash is centred on)
 */
export function coverFromPoint(point, target, ignore = []) {
  const scene = target.parent;
  if ( !scene ) return { level: "none", reasons: [], adjacent: false };
  const { grid, walls, creatures } = sceneInputs(scene, target.level, [target, ...ignore]);
  const a = { x: point.x, y: point.y, w: 0, h: 0 }, t = tokenRect(target, grid);
  return coverBetween({ attacker: a, target: t, grid, walls, creatures: [...creatures, ...terrainRects(scene, target.level, { ...a, elevation: target.elevation }, t)] });
}

/** A token's space on its scene, in pixels. */
export function spaceOf(token) {
  return tokenRect(token, token.parent.grid.size);
}

/**
 * Does a token flank another with the help of an ally? An ally is any other creature on the attacker's
 * side that is next to the target and can act.
 * @param {TokenDocument} attacker
 * @param {TokenDocument} target
 */
/** Whether a creature counts as next to another for flanking though it stands off: by a mark of its own on it, with a ranged weapon, within 6 squares. */
export function flanksFromAfar(token, target) {
  const g = token.parent?.grid.size, marked = target.actor?.effects?.some(e => e.active && e.flags?.["saga-edition"]?.flanksFrom && (e.flags["saga-edition"].fromActor === token.actor?.uuid));
  if ( !marked ) return false;
  const a = tokenRect(token, g), t = tokenRect(target, g);
  return Math.max(a.x - (t.x + t.w), t.x - (a.x + a.w), a.y - (t.y + t.h), t.y - (a.y + a.h)) <= (6 * g);
}
/** Where it then stands: the square beside the target nearest to it. */
function sideOf(token, target, grid) {
  const a = tokenRect(token, grid), t = tokenRect(target, grid), near = (p, lo, hi) => Math.min(Math.max(p, lo - grid), hi);
  return { x: near(a.x, t.x, t.x + t.w), y: near(a.y, t.y, t.y + t.h), w: grid, h: grid };
}

export function flankedBy(attacker, target) {
  const scene = attacker.parent;
  if ( !scene || (target.parent !== scene) ) return false;
  const grid = scene.grid.size;
  const stand = who => flanksFromAfar(who, target) ? sideOf(who, target, grid) : tokenRect(who, grid), a = stand(attacker), t = tokenRect(target, grid);
  return scene.tokens.some(other => (other !== attacker) && (other !== target) && other.actor && !other.hidden && !other.flags?.[ID]?.thing
    && (other.disposition === attacker.disposition) && !other.actor.system.helpless && !other.actor.system.rules?.has("threatensNothing")
    && (!other.level || !attacker.level || (other.level === attacker.level))
    && flanks(a, stand(other), t)) || partnersFlank(attacker, target, scene, grid) || startFlanks(attacker, a, t, scene);
}

/** One who flanks with the space it stood in when something began (an effect of its own keeps that space): from there and from here. */
function startFlanks(attacker, a, t, scene) {
  const was = attacker.actor?.effects?.find(e => e.active && (e.flags?.[ID]?.flanksStart?.scene === scene.id))?.flags[ID].flanksStart;
  return !!was && ((was.x !== attacker.x) || (was.y !== attacker.y)) && flanks(a, { x: was.x, y: was.y, w: a.w, h: a.h }, t);
}

/**
 * Two who flank whatever stands next to both of them, wherever they stand: one carries an effect that says so (flanksWith: the name of
 * the effect by which it marked the other), the two are next to each other, and the attacker is one of them.
 */
function partnersFlank(attacker, target, scene, grid) {
  const touch = (p, q) => { const a = tokenRect(p, grid), b = tokenRect(q, grid); return sameFloor(p, q) && (Math.max(a.x - (b.x + b.w), b.x - (a.x + a.w), a.y - (b.y + b.h), b.y - (a.y + a.h)) <= EPS); };
  const named = (e, name) => e.active && ((e.flags?.[ID]?.of === name) || e.name.toLowerCase().includes(name.toLowerCase()));
  const able = t => !!t.actor && !t.hidden && !t.actor.system.helpless;
  for ( const one of scene.tokens ) {
    if ( !able(one) || (one === target) || (one.disposition === target.disposition) ) continue;
    for ( const e of one.actor.effects ?? [] ) {
      const mark = e.active ? String(e.flags?.[ID]?.flanksWith ?? "").trim() : "";
      if ( !mark ) continue;
      const other = scene.tokens.find(t => (t !== one) && (t !== target) && able(t) && t.actor.effects?.some(x => named(x, mark) && (x.flags?.[ID]?.fromActor === one.actor.uuid)));
      if ( other && [one, other].includes(attacker) && touch(one, other) && touch(one, target) && touch(other, target) ) return true;
    }
  }
  return false;
}

/**
 * Where the attacker's allies stand: is one next to the attacker, and is one next to the target?
 * An ally is any other creature on the attacker's side that can act.
 * @returns {{nearAttacker: boolean, nearTarget: boolean, counts: {allyAdjacent: number, allyNearTarget: number}}}
 */
/**
 * The creatures round a token: those next to it (corners count), or within a number of squares, a diagonal
 * step counting as two.
 * @param {TokenDocument} token
 * @param {number} squares
 * @param {object} [o]
 * @param {boolean} [o.adjacent]   Only those next to it
 * @returns {TokenDocument[]}
 */
export function tokensNear(token, squares, { adjacent = false } = {}) {
  const scene = token.parent;
  if ( !scene ) return [];
  const grid = scene.grid.size, a = tokenRect(token, grid);
  // Squares apart along one axis: none when the two spaces share a column or a row.
  const apart = (a0, a1, b0, b1) => ((a0 < b1 - EPS) && (b0 < a1 - EPS)) ? 0 : Math.round(Math.max(a0 - b1, b0 - a1) / grid) + 1;
  return scene.tokens.filter(other => {
    if ( (other === token) || !other.actor || other.hidden || other.flags?.[ID]?.thing ) return false;
    if ( other.level && token.level && (other.level !== token.level) ) return false;
    const r = tokenRect(other, grid);
    if ( adjacent ) return gap(r, a) < EPS;
    return apart(a.x, a.x + a.w, r.x, r.x + r.w) + apart(a.y, a.y + a.h, r.y, r.y + r.h) <= squares;
  });
}

/**
 * The tokens of those of these actors who hold a ranged weapon, are fit to use it and have line of sight to the target.
 * With no target: all who hold one, on the scene being viewed.
 * @param {Actor[]} actors
 * @param {TokenDocument|null} target
 */
export function armedInSight(actors, target) {
  const scene = target?.parent ?? globalThis.canvas?.scene;
  return actors.filter(a => !a.system.helpless && (a.itemTypes.weapon ?? []).some(w => w.system.ranged && ((w.system.carry === "held") || w.system.natural)))
    .map(a => scene?.tokens.find(t => t.actorId === a.id)).filter(Boolean)
    .filter(t => !target || inSight(t, target));
}

/** Those of these actors whose ranged weapon in hand is set on autofire (or fires no other way) and who see a point of the scene. */
export function autofireInSight(actors, point, scene = globalThis.canvas?.scene) {
  const fires = w => w.system.ranged && ((w.system.carry === "held") || w.system.natural) && w.system.autofire && (w.system.autofireOn || !w.system.single);
  return actors.filter(a => !a.system.helpless && (a.itemTypes.weapon ?? []).some(fires)).map(a => scene?.tokens.find(t => t.actorId === a.id)).filter(Boolean)
    .filter(t => inSight(t, { parent: t.parent, x: point.x, y: point.y, width: 0, height: 0, elevation: t.elevation ?? 0 }));
}

/** Modifiers lent to this creature by allies near enough and in sight (Stalwart Subordinates), with this target. */
export function lentNear(actor, target) {
  const me = actor?.token ?? actor?.getActiveTokens?.(false, true)[0];
  if ( !me?.parent ) return [];
  const g = me.parent.grid.size, out = [];
  const box = t => ({ x: t._source?.x ?? t.x, y: t._source?.y ?? t.y, w: t.width * g, h: t.height * g });
  // (Counted as module/threat.mjs counts squares apart: next to each other is 1.)
  const squares = (a, b) => { const gap = Math.max(a.x - (b.x + b.w), b.x - (a.x + a.w), a.y - (b.y + b.h), b.y - (a.y + a.h)); return (gap < 0) ? 0 : Math.round(gap / g) + 1; };
  for ( const t of me.parent.tokens ) {
    if ( !t.actor || (t === me) || (t.actor === actor) || t.hidden || (t.disposition !== me.disposition) || t.actor.system.helpless ) continue;
    for ( const item of t.actor.items ) for ( const m of item.system.modifiers ?? [] ) {
      if ( !(m.lentWithin > 0) || (m.target !== target) || t.actor.system.suspended?.has?.(item.id) ) continue;
      if ( (squares(box(me), box(t)) <= m.lentWithin) && inSight(t, me) ) out.push({ ...m, source: item.name, giver: t.actor });
    }
  }
  return out;
}

/** Whether nothing solid to sight stands between the middles of two tokens. */
export function inSight(from, to) {
  if ( from.parent !== to.parent ) return false;
  const half = t => ({ x: t.x + ((t.width * t.parent.grid.size) / 2), y: t.y + ((t.height * t.parent.grid.size) / 2), elevation: t.elevation ?? 0 });
  const test = globalThis.CONFIG?.Canvas?.polygonBackends?.sight;
  if ( !test || (from.parent !== globalThis.canvas?.scene) ) return true;
  try { return !test.testCollision(half(from), half(to), { type: "sight", mode: "any", level: canvas.level ?? undefined }); } catch { return true; }
}

export function alliesNear(attacker, target) {
  const scene = attacker.parent;
  if ( !scene ) return { nearAttacker: false, nearTarget: false, closer: 0, counts: { allyAdjacent: 0, allyNearTarget: 0, nearest: 9999 } };
  const grid = scene.grid.size;
  const a = tokenRect(attacker, grid), t = (target && (target.parent === scene)) ? tokenRect(target, grid) : null;
  const mates = scene.tokens.filter(other => (other !== attacker) && (other !== target) && other.actor && !other.hidden && !other.flags?.[ID]?.thing
    && (other.disposition === attacker.disposition) && !other.actor.system.helpless
    && (!other.level || !attacker.level || (other.level === attacker.level)));
  const allies = mates.map(other => tokenRect(other, grid));
  const besideAttacker = allies.filter(r => gap(r, a) < EPS).length, besideTarget = t ? allies.filter(r => gap(r, t) < EPS).length : 0;
  // Their names, for what counts only allies of a kind; and those next to both.
  const nameOf = i => String(mates[i].actor?.name ?? mates[i].name).toLowerCase();
  const named = { allyAdjacent: [], allyNearTarget: [], allyBoth: [] };
  allies.forEach((r, i) => { const byA = gap(r, a) < EPS, byT = !!t && (gap(r, t) < EPS); if ( byA ) named.allyAdjacent.push(nameOf(i)); if ( byT ) named.allyNearTarget.push(nameOf(i)); if ( byA && byT ) named.allyBoth.push(nameOf(i)); });
  // Allies that stand nearer the target than the attacker does.
  const own = t ? gap(a, t) : 0;
  const closer = t ? allies.filter(r => gap(r, t) < own - EPS).length : 0;
  // How many squares away the attacker's nearest ally is: 1 in the next square. 9999 with no ally on the map.
  const nearest = allies.length ? Math.min(...allies.map(r => Math.round(gap(r, a) / grid) + 1)) : 9999;
  return { nearAttacker: besideAttacker > 0, nearTarget: besideTarget > 0, closer, counts: { allyAdjacent: besideAttacker, allyNearTarget: besideTarget, allyBoth: named.allyBoth.length, nearest, named } };
}
