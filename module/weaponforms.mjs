/**
 * Forms of a weapon that end by themselves, and what else a form has of its own.
 *
 * A form (a weapon's `forms`) may name the action it takes to go into it (`action`), last only to the end of its user's next turn (`lastsTurn`) and
 * then pass into another (`next`; none: the first), be one its user cannot leave before that (`locked`), or one that only comes by itself
 * (`comesAlone`). A retrosaber is dialed up, burns out, and is itself again. What is under way is the weapon's flag `formUntil`: { combat,
 * combatant, round }, the turn it is over after (clouds.mjs turnOver), or with no fight { end } on the clock. The GM's client passes it on.
 */
import { fightOf, startFor } from "./effects.mjs";
import { turnOver } from "./clouds.mjs";
import { shownTime } from "./clock.mjs";

const ID = "saga-edition";
const T = (key, data) => game.i18n.format(`SAGA.Forms.${key}`, data);
const called = item => item.system.nickname || item.name;

/** Why a weapon may not be put from one form into another by hand: "locked", "alone", or "" where it may. running: the form it is in is timed and not over. */
export const barsForm = (from, to, running) => (running && from?.locked) ? "locked" : to?.comesAlone ? "alone" : "";

/** The end of a form begun now: of its user's next turn, or a round where there is no fight. */
function untilNow(item) {
  const actor = item.parent, fight = fightOf(actor), who = fight?.getCombatantsByActor(actor)[0] ?? null;
  return who ? { combat: fight.id, combatant: who.id, round: startFor(fight, who).round + 1 } : { end: shownTime() + 6 };
}
const formNamed = (item, label) => (item.system.forms ?? []).find(f => f.label === label) ?? item.system.forms?.[0] ?? null;

/** Whether a weapon may go into a form: a player is refused, the GM told and may go on. */
export function mayForm(item, to) {
  const why = barsForm(item.system.activeForm, formNamed(item, to), !!item.getFlag(ID, "formUntil"));
  if ( !why ) return true;
  ui.notifications.warn(T(why, { weapon: called(item), form: (why === "locked") ? item.system.activeForm.label : to }));
  return game.user.isGM;
}
/** Put it into a form, with what the form brings. */
export async function setForm(item, to) {
  const form = formNamed(item, to);
  return item.update({ "system.form": to, [`flags.${ID}.formUntil`]: form?.lastsTurn ? untilNow(item) : new foundry.data.operators.ForcedDeletion() });
}

/** The weapons under way, by uuid: kept by every client, passed on by the active GM's. */
const timed = new Set();
const note = item => { if ( item?.getFlag?.(ID, "formUntil") ) timed.add(item.uuid); else timed.delete(item?.uuid); };
async function passOn() {
  if ( !timed.size || !game.users.activeGM?.isSelf ) return;
  const asItStands = id => { const c = game.combats.get(id); return c?.started ? { round: c.round, turn: c.turn, order: c.turns.map(x => x.id) } : null; };
  for ( const uuid of [...timed] ) {
    const item = fromUuidSync(uuid), until = item?.getFlag?.(ID, "formUntil");
    if ( !until ) { timed.delete(uuid); continue; }
    if ( !(until.combat ? turnOver(until, asItStands(until.combat)) : (until.end <= shownTime())) ) continue;
    timed.delete(uuid);
    const was = item.system.activeForm, next = was?.next ? formNamed(item, was.next) : null;
    await setForm(item, next?.label ?? "");
    await foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor: item.parent }), content: `<p>${foundry.utils.escapeHTML(T("passes", { weapon: called(item), form: item.system.activeForm?.label ?? "", was: was?.label ?? "" }))}</p>` });
  }
}

/** Called once, at init. */
export function registerForms() {
  for ( const hook of ["createItem", "updateItem"] ) Hooks.on(hook, note);
  for ( const hook of ["updateCombat", "deleteCombat", "updateWorldTime"] ) Hooks.on(hook, passOn);
  Hooks.once("ready", () => {
    for ( const a of [...game.actors, ...[...game.scenes].flatMap(s => s.tokens.filter(t => !t.actorLink).map(t => t.actor))].filter(Boolean) ) for ( const w of a.itemTypes?.weapon ?? [] ) note(w);
    setInterval(passOn, 1000);
  });
}
