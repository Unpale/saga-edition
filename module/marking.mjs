/**
 * What marking a creature asks of it. A talent that singles a creature out often says which it may be: one its user has just
 * damaged or hit, one in sight, one beyond point-blank range, one without cover. The effect names them in `markNeeds`; the
 * log of the fight (events.mjs) and the map answer. What cannot be told (no fight under way, no token on the map) is not held
 * against the mark. Where one is known not to hold, a player is refused and the GM is told and goes on.
 */
import { markFacts, markUnmet } from "./events.mjs";
import { inSight, coverForTokens, spaceOf } from "./cover.mjs";
import { squaresApart } from "./threat.mjs";
import { rangeLimits } from "./range.mjs";
import { tokenIn } from "./standing.mjs";
import { SAGA } from "./config.mjs";

/** What the map tells of one token as seen from another: sight, cover, and whether it is beyond the point-blank range of the ranged weapon in hand. */
export function mapFacts(actor, mine, doc) {
  if ( !mine || !doc || (doc.parent !== mine.parent) ) return {};
  const facts = { inSight: inSight(mine, doc), noCover: coverForTokens(mine, doc).level === "none" };
  const gun = actor.items.find(i => (i.type === "weapon") && i.system.ranged && (i.system.carry === "held")), limits = gun ? rangeLimits(gun.system, SAGA.weaponRanges) : null;
  if ( limits ) facts.beyondPointBlank = squaresApart(spaceOf(mine), spaceOf(doc), mine.parent.grid.size) > limits[0];
  return facts;
}

/**
 * Whether an effect may be put on these creatures. Each condition that does not hold is said.
 * @returns {boolean}  false: a player is refused
 */
export function mayMark(actor, item, def, tokens) {
  const mine = tokenIn(actor);
  let fine = true;
  for ( const t of tokens ?? [] ) {
    const doc = t?.document ?? t, them = doc?.actor ?? t?.actor;
    if ( !them || (them === actor) ) continue;
    const unmet = markUnmet(def.markNeeds, { ...markFacts(actor, them), ...mapFacts(actor, mine, doc) });
    if ( !unmet.length ) continue;
    fine = false;
    ui.notifications.warn(game.i18n.format("SAGA.Mark.unmet", { name: def.label ? `${item.name}: ${def.label}` : item.name, target: doc.name ?? them.name, needs: unmet.map(n => game.i18n.localize(`SAGA.Mark.need.${n}`)).join(", ") }));
  }
  return fine || game.user.isGM;
}
