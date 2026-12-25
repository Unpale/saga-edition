/**
 * Conditions a creature can be in on the map: prone, squeezing, immobilized.
 *
 *   Prone        Falling prone is a swift action, standing up a move action. What being prone does to
 *                attacks is in SAGA.coreRules.
 *   Squeezing    A creature of Large size or bigger can squeeze through a space half as wide as its
 *                fighting space: while it does, its token is half as wide. It must end its movement where
 *                it fits whole, it cannot squeeze past an opponent, and a big droid or a vehicle cannot
 *                squeeze at all. The rule sets no cost and no penalty, so none is applied: what is checked
 *                against the map's walls when it moves is said (a player's droid is refused the squeeze).
 *   Immobilized  It cannot move from its space by its own will, nor make checks with the skills of
 *                movement. Others can still move it.
 *
 * The pure parts touch nothing of Foundry and can be tested on their own.
 */
import { SAGA } from "./config.mjs";
import { takeAction } from "./turn.mjs";
import { throughRect } from "./cover.mjs";
import { squaresApart } from "./threat.mjs";

const ID = "saga-edition";

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** The size of a token while its creature squeezes: half as wide. Null: it is too small to squeeze. */
export function squeezedSize(width, height) {
  if ( (width <= 1) && (height <= 1) ) return null;
  return { width: Math.max(0.5, width / 2), height: Math.max(0.5, height / 2) };
}

/** Why a creature cannot squeeze: "tooSmall" below Large, "frame" for a droid or a vehicle (it cannot compress its frame). "": it can. */
export function squeezeBar({ width = 1, height = 1, droid = false, vehicle = false } = {}) {
  if ( !squeezedSize(width, height) ) return "tooSmall";
  return (droid || vehicle) ? "frame" : "";
}

/**
 * Whether a creature fits whole where its token stands: some space of its full size that holds the token's own is cut by no wall.
 * @param {{x,y,w,h}} at      The token's space now, in pixels (half as wide while it squeezes)
 * @param {{w,h}} full        Its full size, in pixels
 * @param {{a:{x,y},b:{x,y}}[]} walls   What stops movement
 * @param {number} grid
 */
export function fitsWhole(at, full, walls, grid) {
  const xs = [], ys = [];
  for ( let dx = 0; dx <= full.w - at.w + 1e-6; dx += grid ) xs.push(at.x - dx);
  for ( let dy = 0; dy <= full.h - at.h + 1e-6; dy += grid ) ys.push(at.y - dy);
  return xs.some(x => ys.some(y => !walls.some(w => throughRect(w.a, w.b, { x, y, w: full.w, h: full.h }))));
}

/** Whether an immobilized creature may make this skill check. */
export function movementSkill(key) {
  return SAGA.movementSkills.includes(key);
}

/* -------------------------------------------- */

/** Fall prone (a swift action) or stand up (a move action). */
export async function toggleProne(actor) {
  const prone = actor.statuses.has("prone");
  const what = game.i18n.localize(prone ? "SAGA.Conditions.standUp" : "SAGA.Conditions.fallProne");
  if ( !(await takeAction(actor, prone ? "move" : "swift", { what, deed: prone ? "walk" : "prone" })) ) return;
  return actor.toggleStatusEffect("prone", { active: !prone });
}

/** Start or stop squeezing. */
export async function toggleSqueeze(actor) {
  const on = actor.statuses.has("squeezing");
  if ( !on ) {
    const tokens = actor.getActiveTokens().map(t => t.document);
    if ( tokens.length && tokens.every(t => !squeezedSize(t.width, t.height)) ) return ui.notifications.warn("SAGA.Conditions.tooSmall", { localize: true });
    // A big droid or a vehicle cannot squeeze: a player is refused, the GM is told and goes on.
    if ( squeezeBar({ width: 2, height: 2, ...frameOf(actor) }) === "frame" ) {
      ui.notifications.warn(game.i18n.format("SAGA.Conditions.noSqueezeFrame", { name: actor.name }));
      if ( !game.user.isGM ) return;
    }
  }
  return actor.toggleStatusEffect("squeezing", { active: !on });
}

/** The status came or went: the tokens follow. Run by the GM's client. */
async function onSqueeze(effect, on) {
  const actor = effect.parent;
  if ( !game.users.activeGM?.isSelf || !effect.statuses?.has("squeezing") || !(actor instanceof foundry.documents.Actor) ) return;
  for ( const token of actor.getActiveTokens().map(t => t.document) ) {
    if ( on ) {
      const size = squeezedSize(token.width, token.height);
      if ( !size || token.getFlag(ID, "unsqueezed") ) continue;
      await token.update({ ...size, [`flags.${ID}.unsqueezed`]: { width: token.width, height: token.height } });
    }
    else {
      const was = token.getFlag(ID, "unsqueezed");
      if ( was ) await token.update({ width: was.width, height: was.height, [`flags.${ID}.unsqueezed`]: null });
    }
  }
}

const frameOf = actor => ({ droid: !!(actor?.system?.noConstitution || actor?.system?.hasDroidSystems), vehicle: actor?.type === "vehicle" });

/**
 * A Large or bigger creature moved: said to whoever moved it when it ends where it does not fit whole (the walls of the map tell),
 * and when it squeezed past an opponent. Nothing is undone: the map does not always tell.
 */
function onBigMove(token, movement) {
  const scene = token.parent, actor = token.actor, was = token.getFlag(ID, "unsqueezed");
  if ( !scene || !actor ) return;
  const full = was ?? (((token.width > 1) || (token.height > 1)) ? { width: token.width, height: token.height } : null);
  if ( !full ) return;
  const g = scene.grid.size, to = movement?.destination ?? token._source, at = { x: to.x, y: to.y, w: token.width * g, h: token.height * g };
  const walls = scene.walls.filter(w => (w.move !== CONST.WALL_MOVEMENT_TYPES.NONE) && !(w.door && (w.ds === CONST.WALL_DOOR_STATES.OPEN))).map(w => ({ a: { x: w.c[0], y: w.c[1] }, b: { x: w.c[2], y: w.c[3] } }));
  const say = (key, data = {}) => ui.notifications.warn(game.i18n.format(`SAGA.Conditions.${key}`, { name: token.name, ...data }));
  if ( !fitsWhole(at, { w: full.width * g, h: full.height * g }, walls, g) ) {
    if ( was ) say("endWhereFits");
    else say((squeezeBar({ width: full.width, height: full.height, ...frameOf(actor) }) === "frame") ? "noFitFrame" : "mustSqueeze");
  }
  if ( !was ) return;
  // Past an opponent: a square it went through, not the one it ended in, next to one who can act.
  const through = (movement?.passed?.waypoints ?? []).slice(0, -1).map(p => ({ x: p.x, y: p.y, w: token.width * g, h: token.height * g }));
  const foe = scene.tokens.find(t => (t !== token) && t.actor && !t.hidden && (t.disposition !== token.disposition) && !t.actor.statuses?.has("dead") && !t.actor.system?.helpless
    && through.some(p => squaresApart(p, { x: t.x, y: t.y, w: t.width * g, h: t.height * g }, g) <= 1));
  if ( foe ) say("noSqueezePast", { other: foe.name });
}

/** Wire the conditions. Called once, at init. */
export function registerConditions() {
  // Foundry 14 keeps only the latest change to an unlinked token that starts without a record of its own, so it gets an empty one.
  Hooks.on("preCreateToken", token => { if ( !token.actorLink && token.actorId && !token._source.delta ) token.updateSource({ delta: { system: {} } }); });
  Hooks.on("createActiveEffect", effect => onSqueeze(effect, true));
  Hooks.on("deleteActiveEffect", effect => onSqueeze(effect, false));
  Hooks.on("moveToken", (token, movement, options, user) => { if ( (user?.id === game.user.id) && !options?.sagaPushed && !options?.isUndo ) onBigMove(token, movement); });
  // An immobilized creature does not move itself. The GM moves it when something else does.
  Hooks.on("preUpdateToken", (token, changed) => {
    if ( game.user.isGM || !(("x" in changed) || ("y" in changed)) ) return;
    if ( token.actor?.statuses?.has("immobilized") ) {
      ui.notifications.warn(game.i18n.format("SAGA.Conditions.cannotMove", { name: token.name }));
      return false;
    }
  });
}
