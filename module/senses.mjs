/**
 * Senses: what a creature perceives with, beyond ordinary sight.
 *
 * A creature has a sense from a rule flag on something it owns (a species, a feat, an implant, an effect)
 * or from its own list on the sheet. Some reach a number of squares; that number is the usual one for the
 * sense unless the creature's own entry or a modifier says otherwise.
 *
 *   lowLightVision   poor light does not conceal from it
 *   darkvision       neither poor light nor darkness conceals from it
 *   sightless        it does not use eyes: light means nothing to it, and it cannot be blinded
 *   forceSight       sight through the Force: as sightless; ordinary concealment costs its Perception nothing;
 *                    whatever is invisible to the Force has total concealment from it
 *   limitedVision    whatever is that many squares away or more has total concealment from it
 *   scent            within its reach, concealment costs its Perception nothing
 *   heatSense        the same, by warmth
 *   tremorsense      within its reach, it knows where anything touching the ground is, with no check
 *   motionVision     -5 on attacks against a target that has not moved in the last round
 *   thermalVision, sonar   mean something only to a concealing area that lists them
 */
import { SAGA } from "./config.mjs";
import { glowOf, shineOn } from "./blades.mjs";
import { immuneTo } from "./immunity.mjs";

const ID = "saga-edition";

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/**
 * The senses a creature has, each with how far it reaches (null: it has no reach to speak of).
 * @param {object} o
 * @param {Iterable<string>} [o.rules]                  Rule flags from what it owns
 * @param {{kind: string, range: number|null}[]} [o.own]   Its own list
 * @param {Record<string, number>} [o.totals]           Modifier totals: "sense.scent" and the like set a reach
 * @returns {{kind: string, range: number|null, own: boolean}[]}
 */
export function sensesOf({ rules = [], own = [], totals = {} } = {}) {
  const found = new Map();
  const put = (kind, range, mine) => {
    if ( !SAGA.creatureSenses.includes(kind) ) return;
    const usual = SAGA.senseRanges[kind] ?? null;
    const reach = (usual === null) ? null : Math.max(0, Number.isFinite(range) ? range : usual);
    const had = found.get(kind);
    found.set(kind, { kind, range: (had && (had.range !== null)) ? Math.max(had.range, reach) : reach, own: mine || !!had?.own });
  };
  for ( const rule of rules ) put(rule, null, false);
  for ( const entry of own ) put(entry.kind, entry.range ?? null, true);
  // A feat that widens a sense: the widest counts.
  for ( const sense of found.values() ) {
    if ( sense.range !== null ) sense.range = Math.max(sense.range, totals[`sense.${sense.kind}`] ?? 0);
  }
  return SAGA.creatureSenses.filter(kind => found.has(kind)).map(kind => found.get(kind));
}

/** The reach of one of them, or null when the creature lacks it (Infinity for a sense with no reach). */
export function reachOf(senses, kind) {
  const sense = (senses ?? []).find(s => s.kind === kind);
  return sense ? (sense.range ?? Infinity) : null;
}

/**
 * What a Perception check to notice a creature has to overcome, once the senses of whoever checks are counted.
 * @param {object} o
 * @param {{kind: string, range: number|null}[]} o.senses
 * @param {string} o.level           The target's concealment from them: "none", "concealment" or "total"
 * @param {number|null} o.distance   Squares between them; null when it is not known
 * @param {boolean} [o.grounded]     The target touches the ground
 * @returns {{level: string, by: string, auto: boolean}}  by: the sense that settled it; auto: no check is needed
 */
export function noticeWith({ senses = [], level = "none", distance = null, grounded = true } = {}) {
  const within = kind => { const reach = reachOf(senses, kind); return (reach !== null) && (distance !== null) && (distance <= reach); };
  if ( grounded && within("tremorsense") ) return { level: "none", by: "tremorsense", auto: true };
  if ( level === "none" ) return { level, by: "", auto: false };
  for ( const kind of ["scent", "heatSense"] ) if ( within(kind) ) return { level: "none", by: kind, auto: false };
  if ( (level === "concealment") && (reachOf(senses, "forceSight") !== null) ) return { level: "none", by: "forceSight", auto: false };
  return { level, by: "", auto: false };
}

/** Has it stayed still through the last round? `last` is the round it last moved in, null if it never has. */
export function stoodStill(last, round) {
  return (last === null) || (last === undefined) || (last < round - 1);
}

/* -------------------------------------------- */
/*  Foundry parts                               */
/* -------------------------------------------- */

/** The senses as the sheet names them: "Scent 10 sq." */
export function senseLabels(senses) {
  const squares = game.i18n.localize("SAGA.Sense.squares");
  return (senses ?? []).map(s => ({ ...s, label: game.i18n.localize(`SAGA.Sense.${s.kind}`), tip: game.i18n.localize(`SAGA.Sense.does.${s.kind}`),
    text: `${game.i18n.localize(`SAGA.Sense.${s.kind}`)}${s.range !== null ? ` ${s.range} ${squares}` : ""}` }));
}

/** Is this token standing on the ground, as far as the scene tells? */
export function onGround(token) {
  const flying = [CONFIG.specialStatusEffects?.FLY, CONFIG.specialStatusEffects?.HOVER].filter(Boolean);
  return !flying.some(status => token.actor?.statuses?.has(status)) && !((token.elevation ?? 0) > 0);
}

/* -------------------------------------------- */
/*  What tokens see                             */
/* -------------------------------------------- */

const visionOn = () => { try { return game.settings.get(ID, "senseVision"); } catch { return true; } };
/** The rules that show on the map while an effect lasts (Sense Surroundings). */
const MAP_RULES = ["perceiveConcealed", "perceiveThrough", "perceiveForceInvisible", "perceiveForceInvisibleThrough"];
const signature = actor => [Object.values(glowOf(actor) ?? {}).join("/"), ...(actor?.system?.sensed ?? []).map(s => `${s.kind}:${s.range}`), ...MAP_RULES.filter(rule => actor?.system?.rules?.has(rule))].join(",");

/**
 * A token with vision sees the scene as its creature's senses allow: in the dark with Darkvision (in
 * shades of grey), without eyes or with Force Sight; and it feels what moves on the ground with Tremorsense.
 * Worked out each time the token's data is prepared, so nothing is written to the token.
 */
function seeBySenses(token) {
  const sensed = token.actor?.system?.sensed;
  token._sagaSenses = signature(token.actor);
  if ( !visionOn() || !sensed?.length || !token.sight.enabled ) return;
  const kinds = sensed.map(s => s.kind);
  if ( !kinds.some(kind => ["darkvision", "sightless", "forceSight"].includes(kind)) ) return;
  token.sight.range = Infinity;
  if ( kinds.includes("darkvision") && (token.sight.visionMode === "basic") ) {
    token.sight.visionMode = "darkvision";
    Object.assign(token.sight, CONFIG.Canvas.visionModes.darkvision?.vision?.defaults ?? {});
  }
}

/**
 * What it perceives without seeing, as Foundry's detection modes: each shows the tokens it finds with an outline.
 *   feelTremor         Tremorsense: whatever is on the ground within reach, walls or not
 *   sagaSmell          Scent and Heat Sense: whoever is within reach and not behind a wall, light or no light
 *   sagaSurroundings   Sense Surroundings: whoever is not behind a wall, light or no light
 *   sagaThrough        Sense Surroundings at the higher result: whoever is there, walls or not
 * Limited Vision cuts ordinary sight off at its reach.
 */
function feelBySenses(token) {
  const actor = token.actor, sensed = actor?.system?.sensed ?? [], rules = actor?.system?.rules;
  if ( !visionOn() || !actor || !token.sight.enabled ) return;
  const unit = token.parent?.grid?.distance ?? 1, modes = token.detectionModes;
  const tremor = reachOf(sensed, "tremorsense");
  if ( tremor !== null ) modes.feelTremor ??= { enabled: true, range: tremor * unit };
  const smell = Math.max(reachOf(sensed, "scent") ?? 0, reachOf(sensed, "heatSense") ?? 0);
  if ( smell > 0 ) modes.sagaSmell = { enabled: true, range: smell * unit };
  if ( rules?.has("perceiveConcealed") ) modes.sagaSurroundings = { enabled: true, range: Infinity };
  if ( rules?.has("perceiveThrough") ) modes.sagaThrough = { enabled: true, range: Infinity };
  const limited = reachOf(sensed, "limitedVision");
  if ( limited !== null ) for ( const id of ["lightPerception", "basicSight"] ) if ( modes[id] ) modes[id].range = Math.min(modes[id].range ?? Infinity, (limited - 0.5) * unit);
}

/** The detection modes of the system. Run once, at init. */
function registerModes() {
  const { DetectionMode } = foundry.canvas.perception;
  const Outline = foundry.canvas.rendering.filters.OutlineOverlayFilter;
  const isToken = target => target instanceof foundry.canvas.placeables.Token;
  // Through the Force nothing is felt of what is invisible to it, short of a result that reaches even that.
  const forceHides = (visionSource, target, rule) => !!target.actor?.system?.rules?.has("forceInvisible") && !visionSource.object?.actor?.system?.rules?.has(rule);
  // Nor of what is immune to being sensed this way.
  const unfelt = target => !!immuneTo(target.actor?.system?.immune, ["senseSurroundings"]);
  class SmellMode extends DetectionMode {
    static getDetectionFilter() { return this._detectionFilter ??= Outline.create({ outlineColor: [1, 0.72, 0.3, 1], knockout: true }); }
    _canDetect(visionSource, target) { return isToken(target); }
  }
  class SurroundingsMode extends DetectionMode {
    static getDetectionFilter() { return this._detectionFilter ??= Outline.create({ outlineColor: [0.55, 0.8, 1, 1], knockout: false }); }
    _canDetect(visionSource, target) { return isToken(target) && !unfelt(target) && !forceHides(visionSource, target, "perceiveForceInvisible"); }
  }
  class ThroughMode extends DetectionMode {
    static getDetectionFilter() { return this._detectionFilter ??= Outline.create({ outlineColor: [0.55, 0.8, 1, 1], knockout: true, wave: true }); }
    _canDetect(visionSource, target) { return isToken(target) && !unfelt(target) && !forceHides(visionSource, target, "perceiveForceInvisibleThrough"); }
  }
  const type = DetectionMode.DETECTION_TYPES.OTHER;
  Object.assign(CONFIG.Canvas.detectionModes, {
    sagaSmell: new SmellMode({ id: "sagaSmell", label: "SAGA.Sense.mode.smell", tokenConfig: false, walls: true, angle: false, type }),
    sagaSurroundings: new SurroundingsMode({ id: "sagaSurroundings", label: "SAGA.Sense.mode.surroundings", tokenConfig: false, walls: true, angle: false, type }),
    sagaThrough: new ThroughMode({ id: "sagaThrough", label: "SAGA.Sense.mode.through", tokenConfig: false, walls: false, angle: false, type })
  });
}

/** The creature's senses changed: its tokens on the scene in view are worked out again. */
function seeAgain(actor, force = false) {
  if ( (actor?.documentName !== "Actor") || !globalThis.canvas?.ready ) return;
  let changed = false;
  for ( const token of actor.getActiveTokens(false, true) ) {
    if ( !force && (token._sagaSenses === signature(actor)) ) continue;
    token.reset();
    // Its light too: a lightsaber lit or put out.
    token.object?.initializeLightSource();
    changed = true;
  }
  if ( changed ) canvas.perception.update({ initializeVision: true, refreshVision: true, refreshLighting: true });
}

/** What a hero's token starts as: its own sheet, a friend, with eyes. Only for one made from nothing: a copy or an import keeps what it has. */
export const heroToken = data => ((data?.type === "character") && !data.prototypeToken) ? { actorLink: true, disposition: 1, sight: { enabled: true } } : null;

/** Foundry setup. */
export function registerSenses() {
  Hooks.on("preCreateActor", (actor, data) => { const token = heroToken(data); if ( token ) actor.updateSource({ prototypeToken: token }); });
  game.settings.register(ID, "senseVision", { name: "SAGA.Sense.vision.name", hint: "SAGA.Sense.vision.hint", scope: "world", config: true, type: Boolean, default: true,
    onChange: () => { for ( const token of canvas.scene?.tokens ?? [] ) if ( token.actor ) seeAgain(token.actor, true); } });
  registerModes();
  const Base = CONFIG.Token.documentClass;
  CONFIG.Token.documentClass = class SagaTokenDocument extends Base {
    /** @override */
    _prepareDetectionModes() {
      try { shineOn(this); seeBySenses(this); } catch ( err ) { /* the actor is not ready yet: it is worked out again when it is */ }
      super._prepareDetectionModes();
      try { feelBySenses(this); } catch ( err ) { /* as above */ }
    }
  };
  Hooks.on("updateActor", actor => seeAgain(actor));
  for ( const hook of ["createItem", "updateItem", "deleteItem", "createActiveEffect", "updateActiveEffect", "deleteActiveEffect"] ) {
    Hooks.on(hook, doc => seeAgain(doc.parent?.documentName === "Actor" ? doc.parent : doc.parent?.parent));
  }
  Hooks.on("canvasReady", () => { for ( const token of canvas.scene?.tokens ?? [] ) if ( token.actor ) seeAgain(token.actor); });
}
