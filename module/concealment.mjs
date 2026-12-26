/**
 * Concealment: nothing blocks the attack, but something makes the target hard to pinpoint.
 *
 * It is always worked out between two creatures: what one has from the other. It comes from
 *   - regions the GM paints on the scene and gives the Concealment behavior (fog, smoke, foliage ...),
 *   - the scene's lighting, where token vision is on: dim light and darkness,
 *   - the target itself: a status, or anything of theirs that grants concealment,
 * and each source can be seen through by attackers with the right senses.
 *
 * A ranged attacker picks a corner of their space: if any line from it to a corner of the target's
 * space crosses a concealing area, the target has concealment. In melee the target's space must lie
 * wholly inside one.
 */
import { SAGA } from "./config.mjs";
import { reachOf } from "./senses.mjs";
import { squaresApart } from "./threat.mjs";

const ID = "saga-edition";
export const CONCEALMENT_LEVELS = ["none", "concealment", "total"];

const corners = (r, inset = 0) => [
  { x: r.x + inset, y: r.y + inset }, { x: r.x + r.w - inset, y: r.y + inset },
  { x: r.x + inset, y: r.y + r.h - inset }, { x: r.x + r.w - inset, y: r.y + r.h - inset }];

/** Does the line from a to b pass through the zone? Sampled a quarter of a square apart. */
function crosses(zone, a, b, grid) {
  const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / (grid / 4)));
  for ( let i = 0; i <= steps; i++ ) {
    if ( zone.contains(a.x + ((b.x - a.x) * i / steps), a.y + ((b.y - a.y) * i / steps)) ) return true;
  }
  return false;
}

/** Does this zone conceal the target from the attacker, by the rule for the kind of attack? */
function zoneConceals(zone, attacker, target, grid, melee) {
  const inset = grid * 0.02;
  const theirs = corners(target, inset);
  if ( melee ) {
    const centre = { x: target.x + (target.w / 2), y: target.y + (target.h / 2) };
    return [...theirs, centre].every(p => zone.contains(p.x, p.y));
  }
  // The attacker's choice of corner: concealed only if no corner gives clear lines to every corner of the target.
  return corners(attacker, inset).every(from => theirs.some(to => crosses(zone, from, to, grid)));
}

/**
 * The concealment a target has from an attacker.
 * @param {object} o
 * @param {{x,y,w,h}} o.attacker, o.target    Their spaces, in pixels
 * @param {number} o.grid                     Size of a square in pixels
 * @param {boolean} [o.melee]
 * @param {{contains: Function, total: boolean, ignoredBy: string[], kind: string, name?: string}[]} [o.zones]   Concealing areas
 * @param {string[]} [o.senses]               The attacker's senses
 * @param {string|null} [o.light]             Light on the target: "bright", "dim", "dark", or null when lighting is not judged
 * @param {number} [o.own]                    What the target has of itself: 0, 1 (concealment) or 2 (total)
 * @param {boolean} [o.blind]                 The attacker cannot see at all
 * @param {boolean} [o.upgrade]               The target's concealment counts as total
 * @param {number|null} [o.distance]          Squares between them
 * @param {number|null} [o.limited]           Limited Vision: from this many squares on, the attacker sees nothing
 * @param {boolean} [o.unseen]                The attacker sees through the Force and the target is invisible to it
 * @returns {{level: string, sources: {kind: string, name: string, level: number}[]}}
 */
export function concealmentBetween({ attacker, target, grid, melee = false, zones = [], senses = [], light = null, own = 0, blind = false, upgrade = false, distance = null, limited = null, unseen = false }) {
  const sources = [];
  const sees = ignoredBy => ignoredBy.some(sense => senses.includes(sense));
  for ( const zone of zones ) {
    const ignoredBy = zone.ignoredBy?.length ? zone.ignoredBy : (SAGA.concealmentKinds[zone.kind]?.ignoredBy ?? []);
    if ( sees(ignoredBy) || !zoneConceals(zone, attacker, target, grid, melee) ) continue;
    sources.push({ kind: zone.kind, name: zone.name ?? "", level: zone.total ? 2 : 1 });
  }
  if ( (light === "dark") && !sees(SAGA.concealmentKinds.darkness.ignoredBy) ) sources.push({ kind: "darkness", name: "", level: 2 });
  if ( (light === "dim") && !sees(SAGA.concealmentKinds.poorLight.ignoredBy) ) sources.push({ kind: "poorLight", name: "", level: 1 });
  if ( own > 0 ) sources.push({ kind: "own", name: "", level: Math.min(2, own) });
  if ( blind ) sources.push({ kind: "blind", name: "", level: 2 });
  if ( (limited !== null) && (distance !== null) && (distance >= limited) ) sources.push({ kind: "limitedVision", name: "", level: 2 });
  if ( unseen ) sources.push({ kind: "forceInvisible", name: "", level: 2 });
  // Several sources do not add up: the heaviest counts.
  let level = Math.max(0, ...sources.map(s => s.level));
  if ( upgrade && (level === 1) ) level = 2;
  return { level: CONCEALMENT_LEVELS[level], sources: sources.filter(s => s.level === Math.max(...sources.map(x => x.level))) };
}

/** What a creature's own concealment comes to that goes by distance and light: { value, beyond, inLight } each. Light not judged is ordinary light. */
export function concealedBy(list, distance, light) {
  const poor = ["dim", "dark"].includes(light);
  return Math.max(0, ...list.filter(m => (distance > (m.beyond ?? 0)) && (!m.inLight || ((m.inLight === "dim") === poor))).map(m => m.value ?? 0));
}

/** The light falling on a point of the viewed scene: null where lighting is not judged. */
export function lightAt(scene, point) {
  try {
    if ( !globalThis.canvas?.ready || (canvas.scene !== scene) || !scene.tokenVision ) return null;
    if ( !game.settings.get(ID, "lightConcealment") ) return null;
    const fx = canvas.effects;
    if ( !fx.testInsideLight(point) ) return "dark";
    const global = canvas.environment?.globalLightSource;
    if ( global?.active ) {
      const { min, max } = global.data.darkness;
      const darkness = fx.getDarknessLevel(point);
      if ( (darkness >= min) && (darkness <= max) ) return "bright";
    }
    for ( const source of fx.lightSources ) {
      if ( !source.active || (source === global) || !source.testPoint?.(point) ) continue;
      if ( Math.hypot(point.x - source.x, point.y - source.y) <= (source.data.bright ?? 0) ) return "bright";
    }
    return "dim";
  } catch ( err ) {
    return null;
  }
}

/**
 * The light on a creature's space: that of its best-lit part, among its middle and the middle of each
 * square it fills. A big creature half in the light can be seen.
 */
function lightOn(scene, space, grid, elevation) {
  const points = [{ x: space.x + (space.w / 2), y: space.y + (space.h / 2) }];
  for ( let x = space.x + (grid / 2); x < space.x + space.w; x += grid ) for ( let y = space.y + (grid / 2); y < space.y + space.h; y += grid ) points.push({ x, y });
  const order = ["dark", "dim", "bright"];
  let best = null;
  for ( const p of points ) {
    const light = lightAt(scene, { ...p, elevation });
    if ( light === null ) return null;
    if ( (best === null) || (order.indexOf(light) > order.indexOf(best)) ) best = light;
  }
  return best;
}

/** The concealing areas of a scene: its regions with a Concealment behavior that is switched on. */
export function concealmentZones(scene, elevation = 0) {
  const zones = [];
  for ( const region of scene.regions ?? [] ) {
    for ( const behavior of region.behaviors ?? [] ) {
      if ( (behavior.type !== "concealment") || behavior.disabled ) continue;
      zones.push({ name: region.name, kind: behavior.system.kind, total: !!behavior.system.total, ignoredBy: [...(behavior.system.ignoredBy ?? [])],
        contains: (x, y) => region.testPoint({ x, y, elevation }) });
    }
  }
  return zones;
}

/**
 * The concealment one token has from another, from the scene they are on.
 * @returns {{level: string, why: string[], distance: number}}
 */
/** Whether a creature does not see with eyes: blinded, or with a sense in place of sight. */
export const seesNot = actor => !!actor?.statuses?.has("blind") || (actor?.system?.sensed ?? []).some(s => ["sightless", "forceSight"].includes(s.kind));

export function concealmentForTokens(from, target, { melee = false } = {}) {
  const scene = target.parent, grid = scene.grid.size;
  const rect = t => ({ x: t.x, y: t.y, w: (t.width ?? 1) * grid, h: (t.height ?? 1) * grid });
  const them = target.actor, me = from.actor;
  const rules = me?.system.rules ?? new Set();
  const space = rect(target);
  // What the attacker perceives with. Without eyes, being blinded takes nothing away.
  const sensed = me?.system.sensed ?? SAGA.senses.filter(sense => rules.has(sense)).map(kind => ({ kind, range: null }));
  const kinds = sensed.map(sense => sense.kind);
  const eyeless = kinds.includes("sightless") || kinds.includes("forceSight");
  const distance = squaresApart(rect(from), space, grid);
  // (Something on the one looking that says the other is concealed from them: Flash and Clear.)
  const hides = f => (f.fromActor === them.uuid) || ((f.concealsAlso === "side") && (String(target.disposition) === String(f.side)))
    || ((f.concealsAlso === "marked") && !!them.effects?.some(x => x.active && (x.flags?.[ID]?.fromActor === f.fromActor) && (x.flags[ID].mark === f.mark)));
  const marked = !!me?.effects?.some(e => e.active && them && ((e.flags?.[ID]?.allConcealed === "concealment") || (e.flags?.[ID]?.givesConcealment && hides(e.flags[ID]))));
  if ( rules.has("ignoresConcealment") || them?.system.rules?.has("noConcealment") ) return { level: "none", why: [], distance };
  const lost = rules.has("allConcealedTotal") || !!me?.effects?.some(e => e.active && them && ((e.flags?.[ID]?.allConcealed === "total") || (e.flags?.[ID]?.givesTotalConcealment && hides(e.flags[ID]))));
  // (At home in the dark: in poor light nobody without darkvision sees it at all.)
  const light = lightOn(scene, space, grid, target.elevation ?? 0), gloom = ["dim", "dark"].includes(light) && !!them?.system.rules?.has("hidesInPoorLight") && !kinds.includes("darkvision");
  const own = Math.max((lost || gloom) ? 2 : 0, marked ? 1 : 0, them?.statuses?.has("totalConcealment") ? 2 : 0, them?.statuses?.has("concealed") ? 1 : 0,
    Math.min(2, them?.system.modifiers?.totals?.concealment ?? 0),
    concealedBy((them?.system.modifiers?.reminders ?? []).filter(r => (r.target === "concealment") && (r.beyond || r.inLight)), distance, light));
  const found = concealmentBetween({
    attacker: rect(from), target: space, grid, melee, zones: concealmentZones(scene, target.elevation ?? 0),
    senses: kinds, distance, limited: reachOf(sensed, "limitedVision"),
    unseen: kinds.includes("forceSight") && !!them?.system.rules?.has("forceInvisible") && !rules.has("perceiveForceInvisible"),
    light,
    own, blind: !!me?.statuses?.has("blind") && !eyeless, upgrade: !!them?.system.rules?.has("totalConcealment") });
  const why = found.sources.map(s => s.name ? `${game.i18n.localize(`SAGA.Concealment.kind.${s.kind}`)} (${s.name})` : game.i18n.localize(`SAGA.Concealment.kind.${s.kind}`));
  return { level: found.level, why: [...new Set(why)], distance };
}
