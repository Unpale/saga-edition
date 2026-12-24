/**
 * What passes between two who fight hand to hand: a lightsaber put out by cortosis, a mover stopped by a strike at its
 * passing, a shout on the way of a charge, dice of damage given up for a shove, and movement held to one move action.
 *
 * All of it is switched on by fields of an effect (`bladeOut`, `stopsMove`, `rollsGrapple`, `onWay`, `givesDice`) or by the
 * rule `oneMove`. Nothing here is loaded by a window, and what needs one is brought in when it is needed.
 */
import { SAGA } from "./config.mjs";
import { relay, onRelay } from "./relay.mjs";
import { placeOf } from "./near.mjs";
import { squaresApart } from "./threat.mjs";
import { turnOf } from "./turn.mjs";

const ID = "saga-edition";
const D = (key, data) => data ? game.i18n.format(`SAGA.Duel.${key}`, data) : game.i18n.localize(`SAGA.Duel.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const tokenOf = actor => actor?.token ?? actor?.getActiveTokens?.(false, true)[0] ?? null;
const say = (actor, text, rolls = []) => foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), rolls, content: `<p>${esc(text)}</p>` });

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** How many dice there are to give up: those added to the weapon's own, and those of the parts added besides ("1d6"). */
export const countDice = (dice, extra = []) => Math.max(0, dice || 0) + extra.reduce((n, part) => n + Number(/^\s*\(?(\d+)\)?d\d/.exec(String(part))?.[1] ?? 0), 0);

/** The same with so many given up: the parts added besides go first, then the weapon's own. */
export function withoutDice(gone, dice, extra = []) {
  let left = Math.max(0, gone);
  const kept = extra.map(part => { const m = /^(\s*)\(?(\d+)\)?(d\d.*)$/.exec(String(part)); if ( !m || !left ) return part;
    const cut = Math.min(left, Number(m[2])); left -= cut; return (Number(m[2]) > cut) ? `${m[1]}${Number(m[2]) - cut}${m[3]}` : ""; }).filter(Boolean);
  return { dice: (dice || 0) - left, extra: kept };
}

/** Whether a space comes within so many squares of the straight way from one space to another (the spaces in pixels). */
export function besideWay(from, to, space, within, g) {
  const dx = (to.x - from.x) / g, dy = (to.y - from.y) / g, n = Math.round(Math.max(Math.abs(dx), Math.abs(dy)));
  for ( let i = 0; i < Math.max(1, n); i++ ) {
    const at = { ...from, x: from.x + (Math.round(dx * i / Math.max(1, n)) * g), y: from.y + (Math.round(dy * i / Math.max(1, n)) * g) };
    if ( squaresApart(at, space, g) <= within ) return true;
  }
  return false;
}

/* -------------------------------------------- */
/*  A lightsaber put out                        */
/* -------------------------------------------- */

/** The lightsaber somebody last struck at this one with, or whichever they hold lit, goes out; for so many rounds it cannot be lit. */
export async function putOut(actor, other, { rounds = 0, message = "", why = "" } = {}) {
  const aimed = m => { const r = m?.flags?.[ID]?.roll; return (r?.verdict?.kind === "attack") && (r.actor === other?.uuid); };
  const card = [game.messages.get(message), ...game.messages.contents.slice(-25).toReversed()].find(aimed);
  const lit = (other?.itemTypes?.weapon ?? []).filter(w => w.system.lightsaber && w.system.lit), blade = lit.find(w => w.id === card?.flags[ID].roll.item) ?? lit[0];
  if ( !blade ) return ui.notifications.info(D("noBlade", { name: other?.name ?? "?" }));
  await relay("putOut", { item: blade.uuid, rounds });
  return say(actor, D((rounds > 0) ? "outFor" : "out", { name: other.name, blade: blade.name, n: rounds, why }));
}

/* -------------------------------------------- */
/*  Stopped on the way                          */
/* -------------------------------------------- */

/** Whether an attack's own total also beats a Grapple check its target makes now. */
export async function beatsGrapple(other, total, why) {
  const roll = await new foundry.dice.Roll("1d20 + @mod", { mod: other.system.grapple?.total ?? 0 }).evaluate(), won = total > roll.total;
  await say(other, D(won ? "grappleLost" : "grappleHeld", { name: other.name, n: roll.total, total, why }), [roll]);
  return won;
}

/* -------------------------------------------- */
/*  On the way of a charge                      */
/* -------------------------------------------- */

/** The enemies within so many squares of the way from somebody to their target, the target itself left out. */
export function foesOnWay(actor, them, within) {
  const me = tokenOf(actor), to = tokenOf(them);
  if ( !me || !to || (me.parent !== to.parent) ) return [];
  return me.parent.tokens.filter(t => t.actor && (t !== me) && (t !== to) && !t.hidden && (t.disposition !== me.disposition) && !t.actor.statuses?.has("dead")
    && besideWay(placeOf(me), placeOf(to), placeOf(t), within, me.parent.grid.size)).map(t => ({ actor: t.actor, document: t, id: t.id, name: t.name }));
}

/* -------------------------------------------- */
/*  Dice given up                               */
/* -------------------------------------------- */

/** The effect that lets somebody give up extra dice of damage, if they have one: { item, def }. */
export function giverOf(actor) {
  for ( const item of actor?.items ?? [] ) if ( !actor.system.suspended?.has?.(item.id) ) for ( const def of item.system.effects ?? [] ) if ( def.givesDice ) return { item, def };
  return null;
}

/** How many of them: a button for each number, with what it brings. Closed, none. */
export async function askDice(item, most) {
  const got = await foundry.applications.api.DialogV2.wait({ window: { title: item.name }, classes: ["saga", "saga-roll-window"], rejectClose: false, content: `<p>${esc(D("diceAsk"))}</p>`,
    buttons: Array.from({ length: most + 1 }, (x, n) => ({ action: `n${n}`, label: n ? D((n === 1) ? "dieFor" : "diceFor", { n, squares: 2 * n }) : D("diceKeep"), default: !n, callback: () => n })) });
  return Number(got) || 0;
}

/** Called once, at init. */
export function registerDuel() {
  onRelay("putOut", async ({ item, rounds = 0 }) => (await fromUuid(item))?.update({ "system.lit": false, [`flags.${ID}.outUntil`]: (rounds > 0) ? game.time.worldTime + (rounds * (CONFIG.time.roundTime || 6)) : 0 }));
  // Struck as it passed, a mover is back on the square it was leaving: that move is over, and it does not charge this turn.
  onRelay("haltMove", async ({ actor, by }) => {
    const them = fromUuidSync(actor), entry = turnOf(them), doc = tokenOf(them);
    if ( !entry || !doc ) return;
    const told = entry.getFlag(ID, "provoked"), striker = tokenOf(fromUuidSync(by)), key = (entry.tokenId === doc.id) ? striker?.id : `${doc.id}:${striker?.id}`;
    const at = (told?.stamp === `${entry.parent.round}.${entry.parent.turn}`) ? told.at?.[key] : null;
    if ( at && ((at.x !== doc._source.x) || (at.y !== doc._source.y)) ) await relay("pushToken", { uuid: doc.uuid, x: at.x, y: at.y });
    const pool = entry.getFlag(ID, "actions");
    if ( pool ) await entry.setFlag(ID, "actions", { ...pool, moving: false, segMoves: 0, noCharge: true });
  });
  // Held to one move action a turn, and no run.
  Hooks.on("preMoveToken", (token, movement, options) => {
    if ( options?.sagaPushed || !token.actor?.system.rules?.has?.("oneMove") || (movement.destination && (movement.destination.x === token._source.x) && (movement.destination.y === token._source.y)) ) return;
    const entry = turnOf(token.actor);
    if ( !entry || (SAGA.options?.actionTracking === false) ) return;
    const runs = (token.movementAction === "sagaRun") || [...(movement.passed?.waypoints ?? []), ...(movement.pending?.waypoints ?? [])].some(w => w.action === "sagaRun");
    const cost = (movement.history?.cost ?? 0) + (movement.passed?.cost ?? 0) + (movement.pending?.cost ?? 0), pool = entry.getFlag(ID, "actions") ?? {};
    // (Squares given at no action, used already or still to use, do not count.)
    const given = entry.getFlag(ID, "freeMove"), free = (given && (given.round === entry.parent.round) && (given.turn === entry.parent.turn)) ? Math.max(0, given.left ?? 0) : 0;
    const squares = Math.round(cost / (token.parent.grid.distance || 1)) - (pool.gifted ?? 0) - free, speed = token.actor.system.movement?.total ?? token.actor.system.speed ?? 6;
    if ( !runs && (squares <= speed) ) return;
    ui.notifications.warn(D(runs ? "noRun" : "oneMove", { name: token.name, n: speed }));
    return game.user.isGM;
  });
}
