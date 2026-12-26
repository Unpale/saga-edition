/**
 * What goes on round an attack: who may not be attacked and when that is over, what the attacker has already hit this
 * turn, how far it has gone, what is told to each creature in an area, and what is done in place of an attack of
 * opportunity.
 *
 * Nothing here knows any item by name. An effect says whom its carrier may not attack (noAttackOn) and what ends that
 * (endsWhenTried); see module/data/item.mjs.
 */
import { squaresApart } from "./threat.mjs";
import { placeOf } from "./near.mjs";
import { onRelay, relay } from "./relay.mjs";
import { tokenIn } from "./standing.mjs";

const ID = "saga-edition";
const A = (key, data) => data ? game.i18n.format(`SAGA.Attacking.${key}`, data) : game.i18n.localize(`SAGA.Attacking.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/**
 * Whether an autofire attack covers the very squares of the one the same attacker made on its last turn.
 * @param {object} spot     { x, y }: the corner its squares meet at
 * @param {object[]} cards  the rolls of earlier cards: { actor, round: "combat.round", when, areaIn, scene }
 * @param {object} now      { actor, fight, round, scene }
 */
export const sameSpot = (spot, cards, now) => !!spot && !!now.fight && (cards ?? []).some(r => (r?.actor === now.actor) && (r.round === `${now.fight}.${now.round - 1}`) && (r.scene === now.scene)
  && (r.areaIn?.kind === "autofire") && (r.when ?? []).includes("autofire") && (Math.abs((r.areaIn.centre?.x ?? Infinity) - spot.x) < 1) && (Math.abs((r.areaIn.centre?.y ?? Infinity) - spot.y) < 1));

/**
 * Whether an effect keeps its carrier from an attack.
 * @param {object} bar   { on, within, still, coverFrees }: what the effect says
 * @param {object} at    { source, side, marked: the one attacked is the source, of its side, marked by it; between: squares from the
 *                       source to the one attacked; near: squares from the source to the attacker; friend: squares from the source to
 *                       its nearest friend; melee, opportunity, covered }
 */
export function barred(bar, at) {
  if ( !bar?.on || (bar.still && at.opportunity) || (bar.coverFrees && at.covered) ) return false;
  const close = n => !bar.within || ((n !== null) && (n !== undefined) && (n <= bar.within));
  switch ( bar.on ) {
    case "source": return !!at.source && close(at.near);
    case "marked": return !!at.marked;
    case "others": return !at.source && close(at.between);
    case "side": return !!at.source || !!at.side;
    case "companion": return !!at.source && close(at.friend);
    case "melee": return !!at.melee && close(at.near);
  }
  return false;
}

/**
 * Whether something done ends an effect that lasts until it is tried.
 * @param {string} until   mine, mineAll, side, any
 * @param {object} did     { mine: by the effect's source; friend: by one of the source's side; attack: an attack, not a check;
 *                         carrier: done to the one carrying it; carriers: to that one's side }
 */
export function endedBy(until, did) {
  switch ( until ) {
    case "mine": return !!did.mine && !!did.carrier;
    case "mineAll": return !!did.mine && (!!did.carrier || !!did.carriers);
    case "side": return !!did.attack && (!!did.mine || !!did.friend) && !!did.carrier;
    case "any": return !!did.mine && !!did.attack;
  }
  return false;
}

/** What the attacks made before this one in the same turn make of it. @param {{target: string, hit: boolean, ranged: boolean}[]} before  In order */
export function sequence(before, target) {
  const last = before.at(-1), first = before[0], out = [];
  if ( last?.hit && (last.target === target) ) out.push("hitBefore", last.ranged ? "hitBeforeRanged" : "hitBeforeMelee");
  if ( first?.hit && (first.target === target) ) out.push("firstHit");
  return out;
}

/** What so much movement makes true: squares moved, and squares from where the turn began. */
export const travelled = (moved, away) => [...(((moved >= 2) && (away > 0)) ? ["movedTwo"] : []), ...((away >= 2) ? ["awayTwo"] : []), ...((away >= 3) ? ["awayThree"] : [])];

/* -------------------------------------------- */
/*  On the map                                  */
/* -------------------------------------------- */

// (From the world's documents, whichever scene is in view: see standing.mjs.)
const tokenOf = actor => tokenIn(actor);
const apart = (a, b) => (a && b && (a.parent === b.parent)) ? squaresApart(placeOf(a), placeOf(b), a.parent.grid.size) : null;
const upright = t => t.actor && !t.hidden && !t.actor.statuses?.has("dead") && !t.actor.system.helpless;

/** Why a creature may not attack another now: a line for each effect that says so. */
export async function refusals(actor, target, { melee = false, opportunity = false } = {}) {
  const out = [], mine = tokenOf(actor);
  for ( const e of actor.effects ?? [] ) {
    const f = e.flags?.[ID], bar = f?.bars;
    if ( !e.active || !bar?.on ) continue;
    // (From every attack, whoever it is on and whoever put it there: a bolt that cuts motor control.)
    if ( bar.on === "any" ) { out.push(A("noAttack", { name: actor.name, why: e.name })); continue; }
    const by = fromUuidSync(f.fromActor ?? ""), from = tokenOf(by), them = target?.actor;
    if ( !by || (by === actor) || (!them && (bar.on !== "melee")) ) continue;
    const friends = (from?.parent?.tokens ?? []).filter(t => (t !== from) && (t.disposition === from.disposition) && upright(t)).map(t => apart(from, t));
    let covered = false;
    if ( bar.coverFrees && mine && from && (mine.parent === from.parent) ) { const { coverForTokens } = await import("./cover.mjs"); covered = coverForTokens(mine, from, { melee }).level !== "none"; }
    if ( barred(bar, { source: them === by, side: !!from && !!target && (target.disposition === from.disposition), marked: !!them?.effects?.some(x => x.active && (x !== e) && (x.flags?.[ID]?.fromActor === by.uuid) && (x.flags[ID].mark === f.mark)),
      between: apart(from, target), near: apart(from, mine), friend: friends.length ? Math.min(...friends) : null, melee, opportunity, covered }) )
      out.push(A(bar.on === "melee" ? "noMelee" : "refused", { name: actor.name, target: target?.name ?? "", why: e.name }));
  }
  return out;
}

/** Whether something keeps a creature from every attack, whoever it is on: said in a word. */
export function neverAttacks(actor) {
  const e = [...(actor.effects ?? [])].find(x => x.active && (x.flags?.[ID]?.bars?.on === "any"));
  if ( e ) ui.notifications.warn(A("noAttack", { name: actor.name, why: e.name }));
  return !!e;
}

/** Whether an attack may go on: a player's is refused, the GM is told and may go on. */
export async function mayAttack(actor, { melee = false, opportunity = false } = {}) {
  const lines = [];
  for ( const t of (game.user.targets?.size ? [...game.user.targets].map(t => t.document) : [null]) ) lines.push(...await refusals(actor, t, { melee, opportunity }));
  for ( const line of new Set(lines) ) ui.notifications.warn(line);
  return !lines.length || game.user.isGM;
}

/** This turn of the fight under way, as a word to know its attacks by. */
export const turnKey = actor => {
  const on = [game.combat, ...(game.combats ?? [])].filter(c => c?.started);
  const c = (actor ? on.find(x => x.combatants.some(e => e.actor === actor)) : null) ?? (game.combat?.started ? game.combat : null);
  return c ? `${c.id}.${c.round}.${c.turn}` : "";
};

/** What an attacker's earlier attacks in this same turn make of one on this creature. */
export function sequenceOn(actor, them) {
  const key = turnKey(actor);
  if ( !key || !them ) return [];
  const before = game.messages.contents.slice(-60).map(m => m.flags?.[ID]?.roll).filter(r => r && (r.turn === key) && (r.actor === actor.uuid) && (r.verdict?.kind === "attack"))
    .map(r => ({ target: r.verdict.target, ranged: (r.when ?? []).includes("ranged"), hit: (r.natural !== 1) && ((r.natural === 20) || ((r.total ?? 0) >= (r.verdict.defense ?? Infinity))) }));
  return sequence(before, them.uuid);
}

/** How far a combatant has gone this turn, as circumstances. */
export function travelOf(entry) {
  const from = entry?.getFlag?.(ID, "turnFrom"), t = entry?.token;
  if ( !from || !t ) return [];
  const g = t.parent?.grid.size || 1, at = t._source ?? t, dx = Math.round(Math.abs(at.x - from.x) / g), dy = Math.round(Math.abs(at.y - from.y) / g),
    // (Counted as the rules count: a diagonal step is two squares, but the square next door is one square away.)
    away = (Math.max(dx, dy) <= 1) ? Math.max(dx, dy) : dx + dy, pool = entry.getFlag(ID, "actions") ?? {};
  return travelled(Math.max(away, pool.raw ?? pool.moved ?? 0), away);
}

/** Caught by surprise, and in it all the same: a place in the surprise round. */
async function joinSurprise(actor, only = []) {
  const combat = game.combats.find(c => c.started && c.getFlag(ID, "surprise") && c.combatants.some(x => x.actor === actor)), entry = combat?.combatants.find(x => x.actor === actor);
  if ( !entry || (entry.getFlag(ID, "aware") !== false) ) return;
  await entry.setFlag(ID, "aware", true);
  // (Let in for some things alone, by the effect's own list: combat.mjs surprisedOnly reads them, turn.mjs asks.)
  if ( only.length ) await entry.setFlag(ID, "only", only);
  if ( entry.initiative === null ) await combat.rollInitiative([entry.id]);
  await foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), content: `<p>${esc(A("acts", { name: actor.name }))}</p>` });
}

/** A thrown weapon called back to hand. */
async function recall(actor) {
  const down = (actor.itemTypes?.weapon ?? []).filter(w => w.system.carry === "dropped");
  if ( !down.length ) return ui.notifications.info(A("nothingDown", { name: actor.name }));
  const { pickFrom } = await import("./picker.mjs"), got = (down.length === 1) ? down[0] : actor.items.get((await pickFrom(down.map(w => ({ id: w.id, name: w.name, img: w.img, words: "" })), { title: A("whichBack") }))?.id);
  if ( got ) return got.update({ "system.carry": "held" });
}

/** An attack that missed deals half its damage: its card says so, and its damage goes by that. */
async function halfAnyway(item, other, vars) {
  const t = tokenOf(other);
  if ( !t || !vars.message ) return;
  return relay("shareAttack", { message: vars.message, rows: [{ scene: t.parent.id, token: t.id, name: t.name, cover: "none", share: "half" }], line: A("halfAnyway", { name: t.name, why: item.name }) });
}

/** Do whichever of these an effect says. */
export async function doAttackDeed(actor, item, def, other, vars) {
  if ( def.actsSurprised ) await relay("joinSurprise", { actor: actor.uuid, only: [...(def.actsOnlyFor ?? [])].map(n => String(n).trim()).filter(Boolean) });
  if ( def.recallsWeapon ) await recall(actor);
  if ( def.halfOnMiss ) await halfAnyway(item, other, vars);
}
export const ATTACK_DEEDS = ["actsSurprised", "recallsWeapon", "halfOnMiss"];

/** What a creature may do in place of an attack of opportunity: a button for each. */
export function sacrificesOf(actor, mover, ready) {
  return [...(actor?.items ?? [])].flatMap(item => [...(item.system.effects ?? [])].map((def, index) => ({ def, index })).filter(x => x.def.sacrifices && ready(actor, item, x.index))
    .map(x => `<button type="button" data-saga-instead="${esc([actor.uuid, item.id, x.index, mover?.uuid ?? ""].join("|"))}">${esc(A("instead", { name: actor.name, what: item.name }))}</button>`)).join("");
}

/* -------------------------------------------- */

/** End what lasts until something is tried, once it is. */
async function endTried(by, struck, attack) {
  const mine = tokenOf(by), sides = new Set(struck.map(a => tokenOf(a)?.disposition));
  const about = new Set([...(mine?.parent?.tokens ?? [])].map(t => t.actor).filter(Boolean).concat(struck));
  for ( const who of about ) {
    const at = tokenOf(who), over = [...(who.effects ?? [])].filter(e => { const f = e.flags?.[ID];
      return f?.endsWhenTried && endedBy(f.endsWhenTried, { mine: f.fromActor === by.uuid, friend: !!mine && (String(mine.disposition) === f.side), attack, carrier: struck.includes(who), carriers: !!at && sides.has(at.disposition) }); }).map(e => e.id);
    if ( over.length ) await who.deleteEmbeddedDocuments("ActiveEffect", over);
  }
}

/** Called once, at init. */
export function registerAttacks() {
  onRelay("joinSurprise", ({ actor, only }) => { const a = fromUuidSync(actor); return a ? joinSurprise(a, only ?? []) : null; });
  Hooks.on("createChatMessage", async message => {
    const r = message.flags?.[ID]?.roll;
    if ( !game.users.activeGM?.isSelf || !r?.actor || r.initiative ) return;
    const by = fromUuidSync(r.actor), rows = (r.area ?? []).map(x => ({ ...x, doc: game.scenes.get(x.scene)?.tokens.get(x.token) })).filter(x => x.doc?.actor && (x.doc.actor !== by));
    const one = r.verdict?.target ?? r.verdict?.on, attack = (r.verdict?.kind === "attack") || (rows.length > 0) || !!r.card?.attack;
    if ( !by ) return;
    // By something on it, attacking here lets its giver strike.
    if ( r.card?.attack ) { const at = tokenOf(by), givers = by.effects.filter(e => e.active && e.flags?.[ID]?.attackProvokes).map(e => e.flags[ID].fromActor);
      if ( at && givers.length ) await (await import("./threat.mjs")).provokes(at, givers, "attack"); }
    const struck = [...new Set([...(one ? [fromUuidSync(one)] : []), ...rows.map(x => x.doc.actor)])].filter(Boolean);
    if ( attack || struck.length ) await endTried(by, struck, attack);
    if ( !rows.length || !r.card?.attack ) return;
    // Told for each creature in the area: to whoever made the attack, and to one it missed.
    const { tell, listensFor } = await import("./triggers.mjs"), from = tokenOf(by), when = [...(r.when ?? []), "area"];
    for ( const x of rows ) {
      if ( (x.doc.disposition !== from?.disposition) && listensFor(by, "areaEach") ) await tell(by, x.doc.actor, ["areaEach"], { when, tags: r.tags ?? [], message: message.id });
      if ( (x.hit === false) && listensFor(x.doc.actor, "areaMissed") ) await tell(x.doc.actor, by, ["areaMissed"], { when, message: message.id });
    }
  });
  // Whoever keeps another from attacking by standing still has moved.
  Hooks.on("updateToken", (doc, changed, options) => {
    if ( !game.users.activeGM?.isSelf || options?.sagaShift || !(("x" in changed) || ("y" in changed)) || !doc.actor ) return;
    for ( const t of doc.parent?.tokens ?? [] ) {
      const over = [...(t.actor?.effects ?? [])].filter(e => (e.flags?.[ID]?.endsWhenTried === "any") && (e.flags[ID].fromActor === doc.actor.uuid)).map(e => e.id);
      if ( over.length ) t.actor.deleteEmbeddedDocuments("ActiveEffect", over);
    }
  });
  Hooks.on("renderChatMessageHTML", (message, html) => {
    for ( const button of html.querySelectorAll("[data-saga-instead]") ) {
      const [who, id, index, mover] = button.dataset.sagaInstead.split("|"), actor = fromUuidSync(who), item = actor?.items?.get(id);
      if ( !item || !actor.isOwner || !game.messages.contents.slice(-20).includes(message) ) { button.disabled = true; continue; }
      button.addEventListener("click", async () => {
        button.disabled = true;
        const { useOpportunity } = await import("./threat.mjs"), { takeUp } = await import("./triggers.mjs");
        await useOpportunity(actor, { natural: true });
        return takeUp(actor, item, Number(index), mover ? fromUuidSync(mover) : null, "", {});
      });
    }
  });
}
