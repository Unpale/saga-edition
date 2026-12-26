/**
 * What a weapon leaves hanging over its area: the smoke of a smoke grenade.
 *
 * Four fields of the weapon say so: `leavesCloud` (what kind of concealing area it is, SAGA.concealmentKinds), `leavesRounds` (how long
 * it hangs there; 0: until somebody clears it), `leavesTurn` (until the end of its user's next turn; with no fight, a round) and `leavesHazard` (a hazard by name, which attacks whoever begins a turn in it).
 * As the attack is made the GM's client puts a Region over the squares of its area, with a Concealment behavior on it
 * (region-concealment.mjs: all that asks about concealment reads it there); flags.saga-edition.cloud: { message, hazard, end, turn }.
 * Its end is told by the clock, as a timer's is, or by the turn order (`turn`: { combat, combatant, round }, the turn it is gone after).
 */
import { onRelay, relay } from "./relay.mjs";
import { areaSquares } from "./area.mjs";
import { shownTime } from "./clock.mjs";
import { rowsOf } from "./explosives.mjs";
import { fightOf, startFor } from "./effects.mjs";

const ID = "saga-edition", COLOR = "#8d99a3";
const cloudOf = region => region?.flags?.[ID]?.cloud ?? null;

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** What an attack with this weapon leaves, from its fields. Null: nothing. */
export function cloudFrom(weapon, now) {
  const s = weapon?.system;
  return s?.leavesCloud ? { kind: s.leavesCloud, hazard: s.leavesHazard ?? "", end: s.leavesTurn ? now + 6 : (s.leavesRounds > 0) ? now + s.leavesRounds * 6 : null } : null;
}

/** Whether what a cloud's end was set to has come. */
export const cloudOver = (cloud, now) => Number.isFinite(cloud?.end) && (cloud.end <= now);

/** Whether the turn a cloud lasts to is over. fight: the turn order as it stands, { round, turn, order: the combatants' ids }; null: that fight is no more. */
export function turnOver(until, fight) {
  if ( !until ) return false;
  const at = fight?.order.indexOf(until.combatant) ?? -1;
  return (at < 0) || (fight.round > until.round) || ((fight.round === until.round) && ((fight.turn ?? 0) > at));
}

/** A hazard as it strikes for one turn begun in the cloud: once, for it comes from the cloud and not from what it left on the creature; the concealment is the cloud's own. */
export function hazardInCloud(h) {
  const bare = r => ([...(r.statuses ?? [])].join() === "concealed") && ![...(r.blocksActions ?? [])].length && ![...(r.rules ?? [])].length && !r.target && !r.steps && !r.damage && !r.prone && !r.move && !r.setsHazard;
  return { ...h, recurs: "once", staysOnMiss: false, riders: (h.riders ?? []).filter(r => !bare(r)) };
}

/* -------------------------------------------- */

/** Put it down. On the GM's client. */
async function lay({ message: id }, user) {
  const message = game.messages.get(id), r = message?.flags?.[ID]?.roll, actor = r?.actor ? await fromUuid(r.actor) : null, weapon = actor?.items?.get(r?.item ?? "");
  if ( !weapon || !r.areaIn || (!user.isGM && !actor.testUserPermission(user, "OWNER")) ) return false;
  const cloud = cloudFrom(weapon, shownTime()), from = actor.token ?? actor.getActiveTokens(false, true)[0] ?? null, scene = game.scenes.get(message.speaker?.scene) ?? from?.parent;
  if ( !cloud || !scene || scene.regions.some(x => cloudOf(x)?.message === id) ) return false;
  // (In a fight it goes by the turn order.)
  const fight = weapon.system.leavesTurn ? fightOf(actor) : null, who = fight?.getCombatantsByActor(actor)[0] ?? null, turn = who ? { combat: fight.id, combatant: who.id, round: startFor(fight, who).round + 1 } : null;
  const grid = scene.grid.size, level = scene.tokens.get(message.speaker?.token)?.level ?? from?.level ?? "";
  await scene.createEmbeddedDocuments("Region", [{ name: weapon.name, color: COLOR, visibility: CONST.REGION_VISIBILITY.ALWAYS, levels: level ? [level] : [], shapes: rowsOf(areaSquares(r.areaIn, grid), grid),
    behaviors: [{ type: "concealment", name: weapon.name, system: { kind: cloud.kind, total: false, ignoredBy: [] } }], flags: { [ID]: { cloud: { message: id, hazard: cloud.hazard, end: turn ? null : cloud.end, turn } } } }]);
  return true;
}

/** Clouds whose time is up. */
function blowAway() {
  if ( !game.users.activeGM?.isSelf ) return;
  const now = shownTime(), asItStands = id => { const c = game.combats.get(id); return c?.started ? { round: c.round, turn: c.turn, order: c.turns.map(x => x.id) } : null; };
  for ( const scene of game.scenes ) { const over = scene.regions.filter(r => { const c = cloudOf(r); return c && (cloudOver(c, now) || (c.turn && turnOver(c.turn, asItStands(c.turn.combat)))); }).map(r => r.id); if ( over.length ) scene.deleteEmbeddedDocuments("Region", over); }
}

/** A creature begins its turn: every cloud it stands in that carries a hazard attacks it, one of a kind once. */
export async function turnInCloud(token) {
  const names = new Set((token?.parent?.regions ?? []).filter(r => cloudOf(r)?.hazard && !cloudOver(cloudOf(r), shownTime()) && r.tokens.has(token)).map(r => cloudOf(r).hazard));
  if ( !names.size || !token.actor || token.actor.statuses?.has("dead") ) return 0;
  const { hazardByName, hazardAttack } = await import("./hazards.mjs");
  for ( const name of names ) {
    const hazard = await hazardByName(name);
    if ( !hazard ) { ui.notifications.warn(game.i18n.format("SAGA.Hazard.unknown", { name })); continue; }
    await hazardAttack({ name: hazard.name, type: "hazard", img: hazard.img, system: hazardInCloud(hazard.system.toObject()) }, { tokens: [token], trap: true });
  }
  return names.size;
}

/** Called once, at init. */
export function registerClouds() {
  onRelay("cloudLay", lay);
  Hooks.on("createChatMessage", (message, options, userId) => {
    const r = message.flags?.[ID]?.roll;
    if ( (userId === game.user.id) && r?.areaIn && r.card?.attack && r.item && fromUuidSync(r.actor)?.items?.get(r.item)?.system.leavesCloud ) relay("cloudLay", { message: message.id });
  });
  Hooks.on("updateCombat", (combat, changed, options) => {
    if ( (("turn" in changed) || ("round" in changed)) && (options?.direction !== -1) && combat.started && game.users.activeGM?.isSelf && combat.combatant?.token ) turnInCloud(combat.combatant.token);
  });
  for ( const hook of ["updateWorldTime", "updateCombat", "deleteCombat"] ) Hooks.on(hook, blowAway);
  Hooks.once("ready", () => setInterval(blowAway, 1000));
}
