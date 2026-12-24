/**
 * Conditions a creature can be in on the map: prone, squeezing, immobilized.
 *
 *   Prone        Falling prone is a swift action, standing up a move action. What being prone does to
 *                attacks is in SAGA.coreRules.
 *   Squeezing    A creature of Large size or bigger can squeeze through a space half as wide as its
 *                fighting space: while it does, its token is half as wide.
 *   Immobilized  It cannot move from its space by its own will, nor make checks with the skills of
 *                movement. Others can still move it.
 *
 * The pure parts touch nothing of Foundry and can be tested on their own.
 */
import { SAGA } from "./config.mjs";
import { takeAction } from "./turn.mjs";

const ID = "saga-edition";

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** The size of a token while its creature squeezes: half as wide. Null: it is too small to squeeze. */
export function squeezedSize(width, height) {
  if ( (width <= 1) && (height <= 1) ) return null;
  return { width: Math.max(0.5, width / 2), height: Math.max(0.5, height / 2) };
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

/** Wire the conditions. Called once, at init. */
export function registerConditions() {
  // Foundry 14 keeps only the latest change to an unlinked token that starts without a record of its own, so it gets an empty one.
  Hooks.on("preCreateToken", token => { if ( !token.actorLink && token.actorId && !token._source.delta ) token.updateSource({ delta: { system: {} } }); });
  Hooks.on("createActiveEffect", effect => onSqueeze(effect, true));
  Hooks.on("deleteActiveEffect", effect => onSqueeze(effect, false));
  // An immobilized creature does not move itself. The GM moves it when something else does.
  Hooks.on("preUpdateToken", (token, changed) => {
    if ( game.user.isGM || !(("x" in changed) || ("y" in changed)) ) return;
    if ( token.actor?.statuses?.has("immobilized") ) {
      ui.notifications.warn(game.i18n.format("SAGA.Conditions.cannotMove", { name: token.name }));
      return false;
    }
  });
}
