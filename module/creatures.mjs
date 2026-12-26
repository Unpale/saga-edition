/**
 * Creature traits that come and go by themselves.
 *   - Light susceptibility ("lightSusceptible"): two persistent steps down the condition track while the creature stands in
 *     light, given back as soon as it is out of it. Judged where lighting is (see concealment.mjs): on moving, and as its turn begins.
 *   - Regeneration ("regenerates"): at 0 hit points it does not die (damage.mjs) but lies inert for rounds equal to half its
 *     maximum hit points, then regains 1 hit point at the start of each of its turns until it is whole. Counted in a fight only.
 *   - A field where the Force fails ("nullifiesForce"): within 6 squares of such a creature no Force power is used and no Use the
 *     Force check made. A player is stopped; the GM is told and may go on.
 */
import { lightAt } from "./concealment.mjs";
import { tokensNear } from "./cover.mjs";

const ID = "saga-edition";
const C = (key, data) => game.i18n.format(`SAGA.Creature.${key}`, data ?? {});
const say = (actor, text) => foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), content: `<p>${foundry.utils.escapeHTML(text)}</p>` });
const bottom = () => CONFIG.SAGA.conditionTrack.length - 1;

/** Light falls on it, or no longer does: its two steps are taken, or given back. */
async function judgeLight(token) {
  const actor = token?.actor;
  if ( !actor?.system?.rules?.has?.("lightSusceptible") || !("condition" in actor.system) ) return;
  const g = token.parent.grid.size, light = lightAt(token.parent, { x: token.x + ((token.width ?? 1) * g / 2), y: token.y + ((token.height ?? 1) * g / 2) });
  if ( light === null ) return;
  const lit = light !== "dark", had = actor.getFlag(ID, "lightSteps") ?? 0;
  if ( lit && !had ) {
    const to = Math.min(bottom(), actor.system.condition + 2);
    await actor.update({ "system.condition": to, "system.conditionPersistent": true, [`flags.${ID}.lightSteps`]: to - actor.system.condition });
    return say(actor, C("lit", { name: actor.name }));
  }
  if ( !lit && had ) {
    await actor.update({ "system.condition": Math.max(0, actor.system.condition - had), [`flags.${ID}.-=lightSteps`]: null, ...(actor.system.persistentFrom?.length ? {} : { "system.conditionPersistent": false }) });
    return say(actor, C("dark", { name: actor.name }));
  }
}

/** Whether the Force fails where this creature stands: a creature that nullifies it within 6 squares. */
export function forceNullified(actor) {
  const token = actor?.token ?? actor?.getActiveTokens?.(false, true)[0];
  if ( !token ) return null;
  if ( actor.system.rules?.has?.("nullifiesForce") ) return actor;
  return tokensNear(token, 6).map(t => t.actor).find(a => a?.system?.rules?.has?.("nullifiesForce") && !a.statuses?.has("dead")) ?? null;
}
/**
 * Asked before Force use: false when it is stopped. Without Force Sensitivity there is no Use the Force check and no power: a player is
 * refused, the GM told. (Asked twice for one roll, by the power and by its check: said once.)
 */
let lackSaid = { who: "", at: 0 };
export function mayUseForce(actor, key = "") {
  // (A use something of its own gives it, telepathy a species is born with, asks for no sensitivity.)
  const given = !!key && [...(actor?.items ?? [])].some(i => ["species", "trait"].includes(i.type) && [...(i.system.grantsUses ?? [])].includes(key));
  if ( !given && actor?.system?.rules?.has && !actor.system.rules.has("forceSensitivity") ) {
    if ( (lackSaid.who !== actor.uuid) || (Date.now() - lackSaid.at > 3000) ) ui.notifications.warn(C(game.user.isGM ? "insensitiveGM" : "insensitive", { name: actor.name }));
    lackSaid = { who: actor.uuid, at: Date.now() };
    if ( !game.user.isGM ) return false;
  }
  const by = forceNullified(actor);
  if ( !by ) return true;
  ui.notifications.warn(C(game.user.isGM ? "nullifiedGM" : "nullified", { name: actor.name, by: by.name }));
  return game.user.isGM;
}

/** Powers kept going by whoever stands where the Force fails end: a power-user that walked in, or all those the field was carried to. */
async function endsPowers(token) {
  if ( !token?.actor || !token.parent ) return;
  const carries = token.actor.system.rules?.has?.("nullifiesForce") && !token.actor.statuses?.has("dead");
  const about = [token, ...(carries ? tokensNear(token, 6) : [])].map(t => t.actor).filter(Boolean);
  for ( const actor of new Set(about) ) {
    const kept = actor.effects.filter(e => e.flags?.[ID]?.maintains);
    if ( !kept.length || !forceNullified(actor) ) continue;
    for ( const e of kept ) if ( actor.effects.has(e.id) ) await e.delete({ sagaEnd: true });
    await say(actor, C("powersEnd", { name: actor.name, powers: [...new Set(kept.map(e => e.flags[ID].power || e.name))].join(", ") }));
  }
}

export function registerCreatures() {
  Hooks.on("moveToken", (token, movement, options) => { if ( game.users.activeGM?.isSelf ) setTimeout(async () => { await judgeLight(token); await endsPowers(token); }, 600); });
  Hooks.on("updateCombat", async (combat, changed) => {
    if ( !game.users.activeGM?.isSelf || !(("turn" in changed) || ("round" in changed)) || !combat.started ) return;
    const token = combat.combatant?.token, actor = token?.actor;
    if ( !actor ) return;
    await judgeLight(token);
    // Regenerating: inert until its round comes, then a hit point at the start of each of its turns.
    if ( actor.system.rules?.has?.("regenerates") && actor.system.hp ) {
      const hp = actor.system.hp, at = actor.getFlag(ID, "regenFrom");
      if ( (hp.value <= 0) && (at === undefined) ) { await actor.setFlag(ID, "regenFrom", combat.round + Math.floor(hp.max / 2)); return say(actor, C("inert", { name: actor.name, n: Math.floor(hp.max / 2) })); }
      if ( (at !== undefined) && (combat.round >= at) && (hp.value < hp.max) ) {
        await actor.update({ "system.hp.value": hp.value + 1 });
        if ( actor.statuses.has("unconscious") && (actor.system.hp.value > 0) ) await actor.toggleStatusEffect("unconscious", { active: false });
        await say(actor, C("regenerates", { name: actor.name }));
      }
      if ( (at !== undefined) && (actor.system.hp.value >= hp.max) ) await actor.unsetFlag(ID, "regenFrom");
    }
  });
  // Brought down to nothing between its turns: the count starts.
  Hooks.on("updateActor", async (actor, changed) => {
    if ( !game.users.activeGM?.isSelf || !actor.system.rules?.has?.("regenerates") || (foundry.utils.getProperty(changed, "system.hp.value") === undefined) ) return;
    if ( (actor.system.hp.value <= 0) && (actor.getFlag(ID, "regenFrom") === undefined) && game.combat?.started ) { await actor.setFlag(ID, "regenFrom", game.combat.round + Math.floor(actor.system.hp.max / 2)); await say(actor, C("inert", { name: actor.name, n: Math.floor(actor.system.hp.max / 2) })); }
  });
}
