/**
 * Riding a creature. A rider has the uuid of their mount in a flag; the mount's token carries the rider's along, and what
 * the rider's talents do for a mount finds it here.
 *
 * Mounting and dismounting is a move action. A mount is a beast on the rider's side, at least one size larger than its rider,
 * next to them, and never a player's character.
 */
import { SAGA } from "./config.mjs";
import { relay } from "./relay.mjs";
import { takeAction } from "./turn.mjs";
import { placeOf } from "./near.mjs";
import { squaresApart } from "./threat.mjs";
import { vehicleOf } from "./leading.mjs";
import { kindOf } from "./templates.mjs";

const ID = "saga-edition";
const M = (key, data) => data ? game.i18n.format(`SAGA.Riding.${key}`, data) : game.i18n.localize(`SAGA.Riding.${key}`);
const tokenOf = actor => actor?.token ?? actor?.getActiveTokens?.(false, true)[0] ?? null;

/** What a creature rides: a beast, or a craft small enough to be ridden. Null: nothing. */
export function mountOf(actor) {
  let mount = null;
  try { const uuid = actor?.flags?.[ID]?.mount; mount = uuid ? fromUuidSync(uuid) : null; } catch { mount = null; }
  return mount ?? vehicleOf(actor) ?? null;
}

/** What is ridden, when it suits an effect limited to some kinds of craft (Mounted Defense: a beast or a speeder bike). */
export function mountFor(actor, def) {
  const mount = mountOf(actor), kinds = [...(def?.mountKinds ?? [])];
  if ( !mount || (mount.type !== "vehicle") || !kinds.length ) return mount;
  return SAGA.craftKinds(mount).some(k => kinds.includes(k)) ? mount : null;
}

/**
 * A beast not of the rider's side whose attitude toward this rider was moved to indifferent or better (its own attitude toward them, not the one
 * it has for everyone), for one who rides what they have charmed (the rule "ridesCharmed").
 */
const charmed = (beast, rider) => !!rider.system.rules?.has("ridesCharmed") && ["indifferent", "friendly", "helpful"].includes(beast.flags?.[ID]?.attitudes?.[rider.id] ?? "");
/** The creature targeted, when it can be ridden by this one. */
export function rideable(actor) {
  const me = tokenOf(actor), them = [...(game.user?.targets ?? [])][0]?.document, order = Object.keys(SAGA.sizes);
  // (A mount is a beast: of a beast class, listed as one, or a creature of a beast's wits, as a beast follower is. Never a player's own character.)
  if ( !me || !them?.actor || (them.parent !== me.parent) || (them.actor === actor) || ["vehicle", "character"].includes(them.actor.type) ) return null;
  const beast = (kindOf(them.actor) === "beast") || (!them.actor.system.hasDroidSystems && ((them.actor.system.abilities?.int?.value ?? 10) <= 2));
  if ( !beast ) return null;
  if ( them.actor.system.hasDroidSystems || (order.indexOf(them.actor.system.size) <= order.indexOf(actor.system.size)) || ((them.disposition !== me.disposition) && !charmed(them.actor, actor)) ) return null;
  return (squaresApart(placeOf(me), placeOf(them), me.parent.grid.size) <= 1) ? them : null;
}

/** Get on the creature targeted, or off the one ridden. */
export async function mountUp(actor) {
  if ( actor.flags?.[ID]?.mount ) {
    if ( !(await takeAction(actor, "move", { what: M("off") })) ) return;
    return actor.unsetFlag(ID, "mount");
  }
  const them = rideable(actor), me = tokenOf(actor);
  if ( !them ) return ui.notifications.warn(M("cannot"));
  if ( !(await takeAction(actor, "move", { what: M("on") })) ) return;
  await actor.setFlag(ID, "mount", them.actor.uuid);
  return relay("pushToken", { uuid: me.uuid, x: them._source.x, y: them._source.y });
}

/** Which turn of which fight it is. Empty: no fight is on. */
const turnKey = () => { const c = game.combat; return c?.started ? `${c.id}.${c.round}.${c.turn}` : ""; };
/** The way a mount was ridden this turn; out of a fight, its last move. */
export const riddenPath = token => { const r = token.flags?.[ID]?.ridden; return (r && (r.turn === turnKey())) ? r.path : []; };

/** What the sheet shows of it. */
export function ridingContext(actor) {
  const uuid = actor.flags?.[ID]?.mount, mount = uuid ? mountOf(actor) : null;
  return { on: mount?.name ?? "", may: !!mount || !!rideable(actor) };
}

/** In a fight, a mount takes its turn right after its rider's. */
async function keepWithRider(rider) {
  const combat = game.combat, mount = mountOf(rider);
  if ( !combat || !mount || (mount.type === "vehicle") ) return;
  const a = combat.combatants.find(c => c.actor === rider), b = combat.combatants.find(c => c.actor === mount);
  if ( !a || !b || (a.initiative === null) || !game.user.isGM ) return;
  const want = a.initiative - 0.01;
  if ( b.initiative !== want ) await b.update({ initiative: want });
}

export function registerRiding() {
  Hooks.on("updateCombatant", (c, changed) => { if ( game.users.activeGM?.isSelf && ("initiative" in changed) && c.actor?.flags?.[ID]?.mount ) keepWithRider(c.actor); });
  Hooks.on("updateActor", (actor, changed) => { if ( game.users.activeGM?.isSelf && foundry.utils.hasProperty(changed, `flags.${ID}.mount`) && actor.flags?.[ID]?.mount ) keepWithRider(actor); });
  // A rider goes where the mount goes; having moved away by themselves, they are no longer on it.
  Hooks.on("moveToken", (token, movement, options) => {
    if ( !game.users.activeGM?.isSelf || !token.actor ) return;
    const to = { x: movement.destination.x, y: movement.destination.y };
    for ( const t of token.parent.tokens ) if ( t.actor && (t !== token) && (t.actor.flags?.[ID]?.mount === token.actor.uuid) ) t.update({ ...to, action: "displace" }, { sagaPushed: true, animate: true });
    // Where a mount went this turn is kept, whether or not it has a place of its own in the turn order.
    if ( !options?.sagaPushed && token.parent.tokens.some(t => t.actor?.flags?.[ID]?.mount === token.actor.uuid) ) {
      const now = turnKey(), had = token.flags?.[ID]?.ridden, went = [movement.origin, ...(movement.passed?.waypoints ?? []), movement.destination].map(p => ({ x: p.x, y: p.y }));
      token.update({ [`flags.${ID}.ridden`]: { turn: now, path: [...((now && (had?.turn === now)) ? had.path : []), ...went] } });
    }
    if ( options?.sagaPushed || !token.actor.flags?.[ID]?.mount ) return;
    const under = tokenOf(mountOf(token.actor)), g = token.parent.grid.size;
    if ( under && ((Math.abs(to.x - under._source.x) >= under.width * g) || (Math.abs(to.y - under._source.y) >= under.height * g)) ) token.actor.unsetFlag(ID, "mount");
  });
  // (The button comes and goes with who is targeted.)
  Hooks.on("targetToken", user => { if ( user === game.user ) for ( const a of game.actors ) {
    if ( !a.isOwner || !a.sheet?.rendered || (a.type === "vehicle") ) continue;
    if ( ridingContext(a).may !== !!a.sheet.element?.querySelector("[data-action=mountUp]") ) a.sheet.render();
  } });
}
