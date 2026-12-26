/**
 * Ground and ways of moving over it, on what Foundry itself has for them:
 *   - withdrawing is a kind of movement a token can be set to, at half speed, that provokes nothing;
 *   - being pushed is Foundry's own "displace": no movement of the creature's, so it costs and provokes nothing;
 *   - difficult ground is a region with Foundry's movement cost, placed for as long as it lasts; whoever is sure-footed pays
 *     nothing more for it;
 *   - a line is placed with Foundry's region tool (the mouse wheel turns it).
 */
import { relay, onRelay } from "./relay.mjs";

const ID = "saga-edition";
const G = (key, data) => data ? game.i18n.format(`SAGA.Ground.${key}`, data) : game.i18n.localize(`SAGA.Ground.${key}`);

/** Called at init: the kinds of movement, and what ground costs whom. */
export function configureGround() {
  const actions = CONFIG.Token.movement.actions;
  actions.sagaWithdraw = { label: "SAGA.Ground.withdraw", icon: "fa-solid fa-person-walking-arrow-right", img: "icons/svg/walk.svg", order: 0.5, speedMultiplier: 0.5, terrainAction: "walk", costMultiplier: 2 };
  actions.sagaWithdraw.getCostFunction = token => ((token?.actor?.system?.modifiers?.totals?.["withdraw.full"] > 0) || (token?.actor?.system?.rules?.has?.("slipsAway") && token.parent?.tokens?.some(t => t.actor?.effects?.some(e => (e.flags?.[ID]?.mark === "Dodge") && (e.flags[ID].fromActor === token.actor.uuid))))) ? cost => cost : (() => { const speed = token?.actor?.system?.movement?.total || 6, more = token?.actor?.system?.modifiers?.totals?.["withdraw.more"] ?? 0, n = Math.min(speed, Math.floor(speed / 2) + more); return cost => cost * speed / Math.max(1, n); })();
  actions.sagaRun = { label: "SAGA.Ground.run", icon: "fa-solid fa-person-running", img: "icons/svg/walk.svg", order: 0.6, terrainAction: "walk" };
  // Phasing: through walls, objects and creatures, for one under something that gives the rule (the Phase power). Where it must stop: registerGround.
  actions.sagaPhase = { label: "SAGA.Ground.phase", icon: "fa-solid fa-ghost", img: "icons/svg/invisible.svg", order: 0.7, terrainAction: "walk", canSelect: token => phases(token?.actor) };
  // (Walls do not hold a move made that way, for whoever makes it.)
  const Plain = CONFIG.Token.objectClass;
  CONFIG.Token.objectClass = class SagaPhasingToken extends Plain {
    /** @override */
    constrainMovementPath(waypoints, options = {}) {
      const through = phases(this.document?.actor) && waypoints.some((w, i) => (i > 0) && ((w.action ?? this.document.movementAction) === "sagaPhase"));
      return super.constrainMovementPath(waypoints, through ? { ...options, ignoreWalls: true } : options);
    }
  };
  // Climbing, swimming and the like, for one with a speed of that kind: a square costs as much of its speed as a square of that speed is.
  for ( const mode of ["climb", "swim", "burrow", "fly"] ) {
    const a = actions[mode], usual = a?.getCostFunction;
    if ( a ) a.getCostFunction = (token, options) => {
      const m = token?.actor?.system?.movement, own = m?.modes?.[mode];
      if ( !own ) return usual ? usual(token, options) : (a.costMultiplier && (a.costMultiplier !== 1)) ? cost => cost * a.costMultiplier : cost => cost;
      return cost => cost * ((m.total || 6) / own);
    };
  }
  const Base = CONFIG.Token.movement.TerrainData;
  CONFIG.Token.movement.TerrainData = class SagaTerrain extends Base {
    /** @override */
    static getMovementCostFunction(token, options) {
      const base = super.getMovementCostFunction(token, options);
      // (Ground that cannot be crossed at all is no easier for the sure-footed.)
      let usual = (token?.actor?.system?.rules?.has?.("surefooted") || token?.actor?.effects?.some(e => e.active && [...(e.flags?.[ID]?.rules ?? [])].includes("surefooted"))) ? (from, to, distance, segment) => Number.isFinite(segment?.terrain?.difficulty ?? 1) ? distance * Math.min(1, segment?.terrain?.difficulty ?? 1) : Infinity : base;
      // Wheels: every square of difficult ground costs what it takes beyond a plain one twice over.
      if ( token?.actor?.system?.rules?.has?.("roughDoubled") ) { const was = usual; usual = (from, to, distance, segment) => { const cost = was(from, to, distance, segment); return (Number.isFinite(cost) && (cost > distance)) ? distance + ((cost - distance) * 2) : cost; }; }
      const scene = token?.parent, grid = globalThis.canvas?.grid, at = to => { try { const p = grid.getCenterPoint(to); return { x: p.x, y: p.y, elevation: to.k ?? token.elevation ?? 0 }; } catch { return null; } };
      // Difficult ground of its own making: as plain ground to it.
      const own = token?.actor ? (scene?.regions ?? []).filter(r => r.flags?.[ID]?.maker === token.actor.uuid) : [];
      if ( own.length && grid ) { const was = usual; usual = (from, to, distance, segment) => { const p = at(to); return (p && own.some(r => r.testPoint?.(p))) ? distance : was(from, to, distance, segment); }; }
      // Somebody's zone that is difficult ground for the other side: a square of it costs twice, once however rough it was.
      const hard = (token?.actor && grid && !(token.actor.system.rules?.has?.("surefooted") || token.actor.effects.some(e => e.active && [...(e.flags?.[ID]?.rules ?? [])].includes("surefooted")))) ? (globalThis.SAGA_roughZones?.(token) ?? []) : [];
      if ( hard.length ) { const was = usual; usual = (from, to, distance, segment) => { const p = at(to), cost = was(from, to, distance, segment); return (p && hard.some(z => (p.x > z.x) && (p.x < z.x + z.w) && (p.y > z.y) && (p.y < z.y + z.h))) ? Math.max(cost, distance * 2) : cost; }; }
      // A trap room whose hazards make its ground hard to cross, or that flows one way (a belt, a wind): what its squares cost to enter.
      const rooms = grid ? (globalThis.SAGA_groundZones?.(token) ?? []) : [];
      if ( rooms.length ) {
        const was = usual, sure = !!(token?.actor?.system?.rules?.has?.("surefooted") || token?.actor?.effects?.some(e => e.active && [...(e.flags?.[ID]?.rules ?? [])].includes("surefooted")));
        usual = (from, to, distance, segment) => {
          const p = at(to), cost = was(from, to, distance, segment);
          return (p && Number.isFinite(cost)) ? rooms.filter(z => z.region.testPoint?.(p)).reduce((n, z) => groundCost(n, distance, z, (from?.i !== undefined) ? { dx: to.j - from.j, dy: to.i - from.i } : null, sure), cost) : cost;
        };
      }
      // A step on the diagonal costs what a straight one does, where the map has it cost more.
      if ( grid && (token?.actor?.effects?.some(e => e.active && [...(e.flags?.[ID]?.rules ?? [])].includes("evenDiagonals")) || token?.actor?.system?.rules?.has?.("evenDiagonals")) ) {
        const was = usual, one = scene.grid.distance;
        usual = (from, to, distance, segment) => { const cost = was(from, to, distance, segment), slant = (from?.i !== undefined) && (Math.abs(from.i - to.i) === 1) && (Math.abs(from.j - to.j) === 1); return (slant && (distance > one)) ? cost * one / distance : cost; };
      }
      // The first square of difficult ground in a move as plain ground (Trailblazer).
      if ( (token?.actor?.system?.modifiers?.totals?.["rough.first"] ?? 0) > 0 ) {
        const was = usual; let spared = false;
        usual = (from, to, distance, segment) => { const cost = was(from, to, distance, segment); if ( !spared && Number.isFinite(cost) && (cost > distance) ) { spared = true; return distance; } return cost; };
      }
      // A move given at a price: each square an enemy threatens or stands in costs so many.
      const combatant = token?.actor ? game.combat?.getCombatantsByActor?.(token.actor)?.[0] : null, given = combatant?.getFlag?.(ID, "freeMove");
      // (Tumbling, the rule "tumbling" from the Tumble use of Acrobatics: each such square counts as 2.)
      const tumbles = !!grid && (token?.actor?.system?.rules?.has?.("tumbling") || !!token?.actor?.effects?.some(e => e.active && [...(e.flags?.[ID]?.rules ?? [])].includes("tumbling")));
      const priced = ((given?.costThreatened > 1) && (given.left > 0)) ? given.costThreatened : tumbles ? 2 : 0;
      if ( priced && grid ) {
        const was = usual;
        usual = (from, to, distance, segment) => {
          const p = at(to), sz = scene.grid.size, space = p ? { x: p.x - (sz * (token.width ?? 1) / 2), y: p.y - (sz * (token.height ?? 1) / 2), w: sz * (token.width ?? 1), h: sz * (token.height ?? 1) } : null;
          const hot = space && (globalThis.SAGA_threateners?.(token, space)?.length || scene.tokens.some(t => (t !== token) && t.actor && (t.disposition !== token.disposition) && (Math.abs(t.x - space.x) < sz * (t.width ?? 1)) && (Math.abs(t.y - space.y) < sz * (t.height ?? 1))));
          return was(from, to, distance, segment) * (hot ? priced : 1);
        };
      }
      return usual;
    }
  };
}


/** Whether a token stands on ground that costs more to cross: a region with Foundry's movement cost (difficult terrain, a low object), or somebody's zone that is rough for it. */
export function standsRough(token) {
  const scene = token?.parent, g = scene?.grid?.size;
  if ( !scene || !g ) return false;
  const p = { x: token.x + ((token.width ?? 1) * g / 2), y: token.y + ((token.height ?? 1) * g / 2), elevation: token.elevation ?? 0 };
  if ( scene.regions.some(r => r.behaviors.some(b => (b.type === "modifyMovementCost") && !b.disabled && Object.values(b.system?.difficulties ?? {}).some(d => (d ?? 1) > 1)) && r.testPoint?.(p)) ) return true;
  return (globalThis.SAGA_roughZones?.(token) ?? []).some(z => (p.x > z.x) && (p.x < z.x + z.w) && (p.y > z.y) && (p.y < z.y + z.h));
}

/** The step a flow takes, by its bearing in degrees (0 east, 90 south): [dx, dy] in squares. */
export const flowStep = degrees => { const a = Number(degrees) * Math.PI / 180; return [Math.round(Math.cos(a)), Math.round(Math.sin(a))]; };

/**
 * What a square of a trap room costs to enter. Difficult ground: twice a plain square, once however rough it already was, and nothing more
 * to the sure-footed. A flow: its own price going with it, another going against it; across it, nothing.
 * @param {number} cost       What the square cost before
 * @param {number} distance   What a plain square costs
 * @param {object} room       { rough, with, against, flow }: flow in degrees, null or "" for none
 * @param {object|null} step  { dx, dy } of the step in squares
 */
export function groundCost(cost, distance, room, step = null, sure = false) {
  let out = (room.rough && !sure) ? Math.max(cost, distance * 2) : cost;
  if ( step && (room.flow !== null) && (room.flow !== undefined) && (room.flow !== "") ) {
    const [fx, fy] = flowStep(room.flow), along = (step.dx * fx) + (step.dy * fy);
    if ( (along > 0) && (room.with > 0) ) out *= room.with;
    else if ( (along < 0) && (room.against > 0) ) out *= room.against;
  }
  return out;
}

/** Whether a creature has a rule by itself or by an effect on it. */
const ruled = (actor, key) => !!actor && (!!actor.system?.rules?.has?.(key) || !!actor.effects?.some(e => e.active && [...(e.flags?.[ID]?.rules ?? [])].includes(key)));
/** Whether a creature may move the phasing way now. */
export const phases = actor => ruled(actor, "phasing");

/**
 * Whether a space is taken: by another creature's token on the scene (not hidden ones, not things without an actor that block nothing), or by a wall that
 * stops movement running through it.
 * @param {object} space   { x, y, w, h } in pixels
 * @param {object[]} others  [{ x, y, w, h }]
 * @param {object[]} walls   [{ a: {x, y}, b: {x, y} }]
 */
export function spaceTaken(space, others = [], walls = []) {
  const E = 1e-6, hit = o => (o.x < space.x + space.w - E) && (o.x + o.w > space.x + E) && (o.y < space.y + space.h - E) && (o.y + o.h > space.y + E);
  if ( others.some(hit) ) return true;
  // (A wall along an edge of the space leaves it free; one that cuts through its inside does not. Liang-Barsky against the space shrunk a little.)
  const x0 = space.x + 1, y0 = space.y + 1, x1 = space.x + space.w - 1, y1 = space.y + space.h - 1;
  return walls.some(({ a, b }) => { const dx = b.x - a.x, dy = b.y - a.y; let t0 = 0, t1 = 1;
    for ( const [p, q] of [[-dx, a.x - x0], [dx, x1 - a.x], [-dy, a.y - y0], [dy, y1 - a.y]] ) {
      if ( Math.abs(p) < E ) { if ( q < 0 ) return false; continue; }
      const r = q / p; if ( p < 0 ) { if ( r > t1 ) return false; if ( r > t0 ) t0 = r; } else { if ( r < t0 ) return false; if ( r < t1 ) t1 = r; }
    }
    return t1 - t0 > E; });
}

/** Whether a token would stand in a taken space at a place of its scene. */
export function takenAt(token, at) {
  const scene = token.parent, g = scene.grid.size, rect = (t, p = t) => ({ x: p.x, y: p.y, w: (t.width ?? 1) * g, h: (t.height ?? 1) * g });
  return spaceTaken(rect(token, at), scene.tokens.filter(t => (t !== token) && t.actor && !t.hidden && !t.flags?.[ID]?.thing?.passable).map(t => rect(t)),
    scene.walls.filter(w => (w.move !== CONST.WALL_MOVEMENT_TYPES.NONE) && !((w.door !== CONST.WALL_DOOR_TYPES.NONE) && (w.ds === CONST.WALL_DOOR_STATES.OPEN))).map(w => ({ a: { x: w.c[0], y: w.c[1] }, b: { x: w.c[2], y: w.c[3] } })));
}

/** Whether a movement took a token anywhere. (Foundry tells of a change of size or height as one, too.) */
export const wentSomewhere = movement => !!movement?.passed?.waypoints?.length && (movement.origin.x !== movement.destination.x || movement.origin.y !== movement.destination.y || movement.passed.waypoints.length > 1);

/** Squares a movement took, difficult ground and all. */
export function squaresOf(token, movement) {
  const grid = token.parent.grid, passed = movement?.passed ?? {}, far = Number.isFinite(passed.cost) && (passed.cost > 0) ? passed.cost : (passed.distance ?? 0);
  return Math.round(far / grid.distance);
}

/** Every place a token stood in along a movement, where it began included and where it ended left out. */
export function placesLeft(token, movement) {
  const g = token.parent.grid.size;
  return [movement.origin, ...movement.passed.waypoints.slice(0, -1)].map(p => ({ x: p.x, y: p.y, w: (p.width ?? token.width) * g, h: (p.height ?? token.height) * g }));
}

/** Put a token somewhere without its having moved: pushed, pulled, swapped. */
export const displace = (uuid, at) => relay("pushToken", { uuid, ...at });

/** Squares round a creature, or within a burst, become difficult (or are cleared) for as long as the fight lasts. */
export const roughGround = data => relay("roughGround", data);

/**
 * Place a line on the map: where it starts, and which way it runs.
 * @param {object} o   { length, width } in squares; token: it starts from its middle
 * @returns {Promise<object|null>}  { kind: "line", origin, rotation, length, width } in pixels and degrees
 */
export async function placeLine({ length, width = 1, token = null, hint = "" }) {
  const g = canvas.grid.size;
  if ( hint ) ui.notifications.info(hint);
  const at = token ? { x: token.x + (token.width * g / 2), y: token.y + (token.height * g / 2) } : { x: 0, y: 0 };
  // Started from somebody, the line stays with them and turns towards the pointer.
  const options = { create: false, ...(token ? { allowRotation: false, onMove: ({ shape, preview, position }) => {
    shape.updateSource({ ...at, rotation: (Math.toDegrees(Math.atan2(position.y - at.y, position.x - at.x)) + 360) % 360 });
    preview.renderFlags.set({ refreshShapes: true });
    return false;
  } } : {}) };
  const region = await canvas.regions.placeRegion({ name: G("line"), shapes: [{ type: "line", ...at, length: length * g, width: width * g, rotation: 0, gridBased: false }], levels: canvas.level ? [canvas.level.id] : [] }, options);
  const s = region?.shapes?.[0];
  if ( !s ) return null;
  const rotation = s.rotation ?? 0, origin = { x: s.x, y: s.y };
  return { kind: "line", origin, rotation, length: length * g, width: width * g, radius: length };
}

export function registerGround() {
  // A phasing move must end in a legal, unoccupied space: a player is refused, the GM is told and may go on. One who may stop inside
  // (the rule phaseStopsInside: Improved Phase) is told when its turn ends there instead.
  Hooks.on("preMoveToken", (token, movement) => {
    const last = movement?.passed?.waypoints?.at(-1), end = movement?.pending?.waypoints?.length ? null : (movement?.destination ?? last);
    if ( !end || (last?.action !== "sagaPhase") || !token.actor || !takenAt(token, end) || ruled(token.actor, "phaseStopsInside") ) return;
    ui.notifications.warn(G("phaseOccupied", { name: token.name }));
    if ( !game.user.isGM ) return false;
  });
  // While something lets a creature phase, its tokens move that way; when it ends they move as before.
  const phaseWay = async (effect, userId, on) => {
    const actor = effect.parent;
    if ( (userId !== game.user.id) || !actor?.getActiveTokens || ![...(effect.flags?.[ID]?.rules ?? [])].includes("phasing") ) return;
    for ( const scene of game.scenes ) for ( const t of scene.tokens ) if ( (t.actor === actor) && t.isOwner ) {
      if ( on && (t.movementAction !== "sagaPhase") ) await t.update({ movementAction: "sagaPhase" });
      else if ( !on && (t.movementAction === "sagaPhase") && !phases(actor) ) await t.update({ movementAction: null });
    }
  };
  Hooks.on("createActiveEffect", (effect, options, userId) => { phaseWay(effect, userId, true); });
  Hooks.on("deleteActiveEffect", (effect, options, userId) => { phaseWay(effect, userId, false); });
  Hooks.on("updateCombat", (combat, changed) => {
    if ( !game.users.activeGM?.isSelf || !(("turn" in changed) || ("round" in changed)) ) return;
    const was = combat.previous?.combatantId ? combat.combatants.get(combat.previous.combatantId) : null, token = was?.token;
    if ( token?.actor && ruled(token.actor, "phaseStopsInside") && phases(token.actor) && takenAt(token, token) ) ui.notifications.warn(G("phaseTurnEnd", { name: token.name }));
  });
  // The scene's gravity and whether it is a starship's deck, set where the scene is set up.
  Hooks.on("renderSceneConfig", (app, html) => {
    const root = (html instanceof HTMLElement) ? html : html?.[0], scene = app.document, L = key => game.i18n.localize(key);
    if ( !root || root.querySelector(".saga-scene-gravity") ) return;
    const now = scene.flags?.[ID]?.gravity || "normal", ship = !!scene.flags?.[ID]?.aboardStarship;
    const box = document.createElement("fieldset");
    box.className = "saga-scene-gravity";
    box.innerHTML = `<legend>${L("SAGA.Gravity.title")}</legend>
      <div class="form-group"><label>${L("SAGA.Gravity.label")}</label><div class="form-fields"><select name="flags.${ID}.gravity">${["normal", "low", "high", "zero"].map(k => `<option value="${k}"${(k === now) ? " selected" : ""}>${L(`SAGA.Gravity.${k}`)}</option>`).join("")}</select></div></div>
      <div class="form-group"><label>${L("SAGA.Gravity.ship")}</label><div class="form-fields"><input type="checkbox" name="flags.${ID}.aboardStarship"${ship ? " checked" : ""}></div></div>`;
    (root.querySelector('.tab[data-tab="basics"]') ?? root.querySelector("form") ?? root).append(box);
  });
  // Changed, the creatures there are worked out again.
  Hooks.on("updateScene", (scene, changed) => { if ( foundry.utils.hasProperty(changed, `flags.${ID}`) ) { for ( const t of scene.tokens ) { t.actor?.reset(); if ( t.actor?.sheet?.rendered ) t.actor.sheet.render(); } } });
  Hooks.on("canvasReady", canvas => { for ( const t of canvas.scene?.tokens ?? [] ) if ( canvas.scene.flags?.[ID]?.gravity ) t.actor?.reset(); });
  onRelay("pushToken", async ({ uuid, x, y }) => (await fromUuid(uuid))?.update({ x, y, action: "displace" }, { sagaPushed: true, animate: true }));
  onRelay("roughGround", async ({ scene: id, centre, radius, name, clear = false, maker = "" }) => {
    const scene = game.scenes.get(id);
    if ( !scene ) return;
    if ( clear ) { const gone = scene.regions.filter(r => r.flags?.[ID]?.rough && r.testPoint?.({ ...centre, elevation: 0 })).map(r => r.id); if ( gone.length ) await scene.deleteEmbeddedDocuments("Region", gone); return; }
    const g = scene.grid.size, half = radius * g, difficulties = Object.fromEntries(Object.entries(CONFIG.Token.movement.actions).filter(([, a]) => (typeof a.deriveTerrainDifficulty !== "function") && (a.terrainAction === undefined)).map(([key]) => [key, ["fly", "blink"].includes(key) ? 1 : 2]));
    await scene.createEmbeddedDocuments("Region", [{ name, color: "#8a6d3b", visibility: CONST.REGION_VISIBILITY.ALWAYS, shapes: [{ type: "rectangle", x: centre.x - half, y: centre.y - half, width: 2 * half, height: 2 * half, rotation: 0 }],
      behaviors: [{ name, type: "modifyMovementCost", system: { difficulties } }], flags: { [ID]: { rough: game.combat?.id ?? "loose", maker } } }]);
  });
  // What the fight made of the ground is gone with it.
  Hooks.on("deleteCombat", combat => {
    if ( !game.users.activeGM?.isSelf ) return;
    for ( const scene of game.scenes ) { const gone = scene.regions.filter(r => r.flags?.[ID]?.rough === combat.id).map(r => r.id); if ( gone.length ) scene.deleteEmbeddedDocuments("Region", gone); }
  });
}
