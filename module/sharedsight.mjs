/**
 * Sight shared among droids (the rule "droidsShareSight"): while one with it stands on the scene, whoever looks through one of its
 * droid friends looks through all of them, and through it. Line of effect is each one's own.
 */
const isDroid = actor => !!actor?.system?.hasDroidSystems;
/** Whose eyes are lent: a droid's, and those of the one whose droids share their sight (what it sees, its droids see). */
export const lendsSight = actor => isDroid(actor) || !!actor?.system?.rules?.has?.("droidsShareSight");
const up = actor => actor && !actor.system.helpless && !actor.statuses?.has("dead") && !actor.statuses?.has("deaf");

/** The sides whose droids share their sight. */
const sharing = scene => new Set((scene?.tokens ?? []).filter(t => up(t.actor) && t.actor.system.rules?.has("droidsShareSight")).map(t => t.disposition));

/** Called at init: a token may be looked through because a friend of its is. */
export function configureShared() {
  const Base = CONFIG.Token.objectClass;
  CONFIG.Token.objectClass = class SagaToken extends Base {
    /** @override */
    _isVisionSource() {
      if ( super._isVisionSource() ) return true;
      const doc = this.document;
      if ( !canvas.visibility.tokenVision || !this.hasSight || (doc.level !== canvas.level?.id) || (doc.hidden && !game.user.isGM) || !lendsSight(this.actor) || !up(this.actor) ) return false;
      if ( !sharing(doc.parent).has(doc.disposition) ) return false;
      const mine = t => (t !== this) && (t.document.disposition === doc.disposition) && isDroid(t.actor) && up(t.actor);
      if ( this.layer.controlled.length ) return this.layer.controlled.some(mine);
      return !game.user.isGM && this.layer.placeables.some(t => mine(t) && t.actor.testUserPermission(game.user, "OBSERVER"));
    }
  };
  Hooks.on("controlToken", () => { if ( canvas.ready && sharing(canvas.scene).size ) canvas.perception.update({ initializeVision: true, refreshVision: true }); });
}
