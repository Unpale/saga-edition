/**
 * Special initiative actions: Delay and Ready.
 *
 *   Delay   Take no action when your turn comes, and act later instead. When you do act, your
 *           initiative count becomes that point in the order, for the rest of the encounter.
 *   Ready   As a standard action, name a standard, move or swift action and the circumstances for it.
 *           Before your next turn you may take it as a reaction; the count on which you take it becomes
 *           your initiative. If your next turn comes first, the readied action is lost.
 *
 * The pure parts touch nothing of Foundry and can be tested on their own.
 */
import { takeAction, turnOf } from "./turn.mjs";
import { relay } from "./relay.mjs";

const ID = "saga-edition";
/** How far apart two initiative counts are when one creature is slotted right beside another. */
export const SLOT = 0.01;

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** The initiative count of a creature that stops delaying: just after whoever is acting. */
export function countAfter(acting) {
  return Math.round(((acting ?? 0) - SLOT) * 100) / 100;
}

/** The initiative count of a creature taking its readied action: that of whoever it reacts to, and ahead of them. */
export function countBefore(acting) {
  return Math.round(((acting ?? 0) + SLOT) * 100) / 100;
}

/* -------------------------------------------- */

const W = (key, data) => game.i18n.format(`SAGA.Waiting.${key}`, data);
const escape = text => foundry.utils.escapeHTML(String(text ?? ""));
const say = (actor, text) => foundry.documents.ChatMessage.implementation.create({
  speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), content: `<p>${escape(text)}</p>`
});

/** The combatant of an actor in a fight under way, whoever's turn it is. */
export function entryIn(actor) {
  for ( const combat of [game.combat, ...(game.combats ?? [])].filter(Boolean) ) {
    if ( !combat.started ) continue;
    const entry = combat.combatants.find(c => c.actor === actor);
    if ( entry ) return entry;
  }
  return null;
}

/** The turn is over. (The end of a surprise round is the GM's to write down, so a player's is passed on to them.) */
export async function passTurn(combat) {
  if ( !combat?.combatant?.isOwner ) return;
  return (combat.surprise && !game.user.isGM && game.users.activeGM) ? relay("endTurn", { combat: combat.id, entry: combat.combatant.id }) : combat.nextTurn();
}

/** Delay: no action now. The turn passes to the next in the order. */
export async function delay(actor) {
  const entry = turnOf(actor, { crew: false });
  if ( !entry?.isOwner ) return;
  await entry.setFlag(ID, "delaying", true);
  await say(actor, W("delays", { name: entry.name }));
  return passTurn(entry.parent);
}

/** Stop delaying: act right after whoever is acting now, on that count from here on. */
export async function actNow(actor) {
  const entry = entryIn(actor);
  if ( !entry?.isOwner || !entry.getFlag(ID, "delaying") ) return;
  const combat = entry.parent, acting = combat.combatant;
  if ( acting === entry ) return entry.unsetFlag(ID, "delaying");
  const count = countAfter(acting?.initiative);
  await entry.update({ initiative: count, [`flags.${ID}.delaying`]: false });
  return say(actor, W("acts", { name: entry.name, after: acting?.name ?? "", count }));
}

/** Ready an action: a standard action now, to act later as a reaction. What for is said at the table, not written down. */
export async function ready(actor) {
  const entry = turnOf(actor, { crew: false });
  if ( !entry?.isOwner ) return;
  if ( !(await takeAction(actor, "standard", { what: W("readyTitle") })) ) return;
  await entry.setFlag(ID, "readied", true);
  return say(actor, W("readies", { name: entry.name }));
}

/** Take the readied action, as a reaction: the count on which it is taken becomes the creature's own. */
export async function takeReadied(actor) {
  const entry = entryIn(actor);
  const readied = entry?.getFlag(ID, "readied");
  if ( !entry?.isOwner || !readied ) return;
  const combat = entry.parent, acting = combat.combatant;
  const count = (acting && (acting !== entry) && !actor.system.rules?.has("keepsCount")) ? countBefore(acting.initiative) : entry.initiative;
  await entry.update({ initiative: count, [`flags.${ID}.readied`]: null, [`flags.${ID}.tookReady`]: `${combat.round}.${acting?.id ?? ""}` });
  return say(actor, W("takes", { name: entry.name, count }));
}

/** A turn begins: whoever was still delaying acts normally, and a readied action not yet taken is lost. Run by the GM's client. */
export async function beginTurnWaiting(combat) {
  const entry = combat.combatant;
  if ( !entry ) return;
  if ( entry.getFlag(ID, "delaying") ) await entry.setFlag(ID, "delaying", false);
  const readied = entry.getFlag(ID, "readied");
  if ( readied ) {
    await entry.setFlag(ID, "readied", null);
    await say(entry.actor, W("lost", { name: entry.name }));
  }
}

/** What the sheet shows of waiting. */
export function waitingContext(actor) {
  const entry = entryIn(actor);
  if ( !entry ) return null;
  const readied = entry.getFlag(ID, "readied") ?? null;
  return { delaying: !!entry.getFlag(ID, "delaying"), readied,
    readiedText: "" };
}

/**
 * The turn order shows who is waiting, and lets them stop: a delaying creature can act now, a readied action
 * can be taken, and whoever's turn it is can delay or ready from here.
 */
function onRenderTracker(app, html) {
  const combat = app.viewed ?? game.combat;
  if ( !combat?.started ) return;
  const root = html instanceof HTMLElement ? html : html[0];
  const button = (action, icon, label, tip) => `<a data-saga-wait="${action}" data-tooltip="${escape(tip)}"><i class="fa-solid ${icon}" inert></i> ${escape(label)}</a>`;
  for ( const row of root?.querySelectorAll("[data-combatant-id]") ?? [] ) {
    const entry = combat.combatants.get(row.dataset.combatantId);
    if ( !entry?.actor ) continue;
    const delaying = !!entry.getFlag(ID, "delaying"), readied = entry.getFlag(ID, "readied") ?? null;
    const acting = (combat.combatant === entry), mine = entry.isOwner;
    const parts = [];
    if ( delaying ) parts.push(`<span class="tag delaying"><i class="fa-solid fa-hourglass-start" inert></i> ${escape(W("delaying"))}</span>`, (mine && !acting) ? button("actNow", "fa-play", W("actNow"), W("actNowTip")) : "");
    if ( readied ) {
      parts.push(`<span class="tag readied"><i class="fa-solid fa-hourglass-half" inert></i> ${escape(W("readied"))}</span>`, mine ? button("takeReadied", "fa-bolt", W("take"), W("takeTip")) : "");
    }
    if ( acting && mine && !delaying ) parts.push(button("delay", "fa-hourglass-start", W("delay"), W("delayTip")), readied ? "" : button("ready", "fa-hourglass-half", W("ready"), W("readyTip")));
    if ( !parts.filter(Boolean).length ) continue;
    row.classList.toggle("saga-delaying", delaying);
    const line = document.createElement("div");
    line.className = "saga-waits";
    line.innerHTML = parts.join("");
    (row.querySelector(".token-name") ?? row).append(line);
    line.addEventListener("click", event => {
      const a = event.target.closest("[data-saga-wait]");
      if ( !a ) return;
      event.preventDefault(); event.stopPropagation();
      ({ delay, ready, actNow, takeReadied })[a.dataset.sagaWait]?.(entry.actor);
    });
  }
}

export function registerWaiting() {
  Hooks.on("renderCombatTracker", onRenderTracker);
}
