/**
 * When a creature's turn begins: a note of what it is under. Its conditions, with what each does and how it is got
 * rid of, where it stands on the condition track, and whatever effects are on it with when they end. Said only
 * when there is something to say; of a creature no player runs, to the GM alone.
 */
import { roundsOf } from "./effects.mjs";
import { followersOf, commandedBy, tokenOn } from "./leading.mjs";

const ID = "saga-edition";
const R = (key, data) => data ? game.i18n.format(`SAGA.Remind.${key}`, data) : game.i18n.localize(`SAGA.Remind.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));

/** When an effect ends, in words. */
function endsText(effect, combat) {
  // (What is left of it now, not how long it was given for.)
  const d = effect.duration ?? {}, whole = roundsOf(d) ?? 0, rounds = (Number.isFinite(d.remaining) && (d.units === "rounds")) ? Math.min(whole, Math.max(0, Math.ceil(d.remaining))) : whole;
  const who = combat?.combatants.get(effect.start?.combatant?.id ?? effect.start?.combatant)?.name ?? "";
  if ( (d.expiry === "turnStart") && who ) return R((rounds > 1) ? "endsStartRounds" : "endsStart", { who, rounds });
  // On the turn of the one it is counted from, its end is the end of this turn.
  if ( (d.expiry === "turnEnd") && who && ((d.remaining ?? rounds) <= 0) && (combat?.combatant?.id === (effect.start?.combatant?.id ?? effect.start?.combatant)) ) return R("endsThisTurn");
  if ( (d.expiry === "turnEnd") && who ) return R((rounds > 1) ? "endsEndRounds" : "endsEnd", { who, rounds });
  if ( d.expiry === "combatEnd" ) return R("endsFight");
  if ( Number.isFinite(d.value) && (d.value > 0) && d.units && d.label ) return R("endsTime", { time: d.label });
  return R("endsRemoved");
}

export async function remindTurn(combat) {
  const acting = combat.combatant?.actor;
  if ( !acting || !game.users.activeGM?.isSelf ) return;
  await remind(combat, acting, combat.combatant.name, combat.combatant.token);
  // The followers who act on this turn, each for itself.
  for ( const follower of [...followersOf(acting), ...commandedBy(acting, { own: true })] ) if ( !follower.statuses.has("dead") ) await remind(combat, follower, follower.name, tokenOn(follower, combat.combatant.token?.parent));
}

async function remind(combat, actor, called, token) {
  const s = actor.system, lines = [];
  // Conditions: those Foundry shows on the token.
  const fromEffects = new Set();
  for ( const id of actor.statuses ?? [] ) {
    if ( id === "dead" ) continue;
    const known = CONFIG.statusEffects.find(e => e.id === id);
    const name = known ? game.i18n.localize(known.name) : id;
    const key = `SAGA.Remind.status.${id}`;
    lines.push(`<li><b>${esc(name)}</b>${game.i18n.has(key) ? ` ${esc(game.i18n.localize(key))}` : ""}</li>`);
    fromEffects.add(name);
  }
  // The condition track.
  const step = CONFIG.SAGA.conditionTrack[s.condition ?? 0];
  if ( (s.condition ?? 0) > 0 && step ) {
    const what = step.helpless ? R("trackHelpless") : R(step.halfSpeed ? "trackHalf" : "track", { penalty: String(step.penalty).replace("-", "−") });
    lines.push(`<li><b>${esc(R("trackName", { label: game.i18n.localize(step.label) }))}</b> ${esc(what)} ${esc(R(s.conditionPersistent ? "trackPersistent" : "trackRecover"))}</li>`);
  }
  // Whatever else is on it: what it says, and when it ends.
  for ( const e of actor.effects ) {
    if ( e.disabled || e.duration?.expired || fromEffects.has(e.name) || (!e.flags?.[ID] && !e.description) ) continue;
    if ( [...(e.statuses ?? [])].length && !e.flags?.[ID] ) continue;
    const text = (e.description ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    lines.push(`<li><b>${esc(e.name)}</b>${text ? ` ${esc(text)}` : ""} <i>${esc(endsText(e, combat))}</i></li>`);
  }
  if ( !lines.length ) return;
  const C = foundry.documents.ChatMessage.implementation;
  return C.create({
    speaker: C.getSpeaker(token ? { actor, token } : { actor }),
    whisper: actor.hasPlayerOwner ? [] : C.getWhisperRecipients("GM").map(u => u.id),
    content: `<div class="saga-remind"><p class="saga-remind-head">${esc(R("head", { name: called }))}</p><ul>${lines.join("")}</ul></div>`,
    flags: { [ID]: { remind: true } }
  });
}
