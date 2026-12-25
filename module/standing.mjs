/**
 * Where a creature stands and which fight it is in, read from the world's documents and never from the canvas.
 *
 * What the GM's client settles for others (offers on movement, what damage sets off, allies' checks, opposed answers) must come
 * out the same whichever scene that client has in view. `actor.getActiveTokens()` and `game.combat` both follow the view: the
 * first knows only the tokens of the scene on the canvas, the second is the fight of that scene. These two do not.
 */

/** The started fight a creature (or the craft it is aboard) is in; with none, the one in view if it has started. */
export function fightOf(actor) {
  const on = [...(game.combats ?? [])].filter(c => c.started);
  let craft = null;
  try { const u = actor?.flags?.["saga-edition"]?.vehicle; craft = u ? fromUuidSync(u) : null; } catch { craft = null; }
  return (actor ? (on.find(c => c.combatants.some(e => e.actor === actor)) ?? (craft ? on.find(c => c.combatants.some(e => e.actor === craft)) : null)) : null)
    ?? (game.combat?.started ? game.combat : null);
}

/** Which of several tokens of one creature is meant: the one in a started fight, else the one in view, else on the active scene, else the first. */
export function pickToken(tokens, { fighting = [], viewed = null } = {}) {
  const all = [...(tokens ?? [])].filter(Boolean);
  return all.find(t => fighting.includes(t)) ?? all.find(t => viewed && (t.parent === viewed)) ?? all.find(t => t.parent?.active) ?? all[0] ?? null;
}

/**
 * A creature's token document: its own for an unlinked one; for a linked one the token it has in a fight under way, else the
 * one on the scene in view, else the one on the active scene, else any it has. Null: it stands nowhere.
 */
export function tokenIn(actor) {
  if ( !actor ) return null;
  if ( actor.token ) return actor.token;
  const fighting = [...(game.combats ?? [])].filter(c => c.started).flatMap(c => c.combatants.filter(e => e.actor === actor).map(e => e.token)).filter(Boolean);
  if ( fighting.length ) return fighting[0];
  const seen = actor.getActiveTokens?.(false, true)?.[0];
  if ( seen ) return seen;
  return pickToken(actor.getDependentTokens?.() ?? [], { viewed: globalThis.canvas?.scene ?? null });
}
