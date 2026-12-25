/**
 * Friends picked out for something and remembered for the fight: a squad on foot, a squadron of craft. Named the first
 * time something is for them, from whoever is in sight; from then on everything for the squad goes to the same ones.
 * And small things that go by who carries whose effect: the ally linked to somebody, swift actions put into one thing turn after turn.
 */
import { squaresApart } from "./threat.mjs";
import { tokenIn } from "./standing.mjs";
import { placeOf } from "./near.mjs";
import { evalFormula, formulaData } from "./formula.mjs";
import { relay } from "./relay.mjs";

const ID = "saga-edition";
const A = (key, data) => data ? game.i18n.format(`SAGA.Squad.${key}`, data) : game.i18n.localize(`SAGA.Squad.${key}`);
const fightNow = () => game.combat?.started ? game.combat.id : "";

/** Who was named, if it was in this fight. */
export const namedIn = (had, fight) => (fight && (had?.fight === fight)) ? [...(had.who ?? [])] : [];

/**
 * Actions put into one thing on turns that follow each other: what is remembered after one more.
 * Null: this turn's has been put in already. A round missed starts it over; so does another fight.
 */
export function nextInRow(had, { fight, round }) {
  if ( !had || (had.fight !== fight) || (had.round < round - 1) || (had.round > round) ) return { n: 1, fight, round };
  return (had.round === round) ? null : { n: had.n + 1, fight, round };
}

/** The numbers of an item's owner, for a formula. */
const numbersFor = (actor, item) => formulaData({ system: actor.system, classes: actor.itemTypes?.class ?? [], talents: actor.itemTypes?.talent ?? [], feats: actor.itemTypes?.feat ?? [], tree: item?.system?.tree, ownLevel: (item?.type === "class") ? item.system.levels : null });

/** How many an effect lets its user pick. 0: as many as there are. */
export const mostOf = (actor, item, formula) => formula ? Math.max(1, Math.floor(evalFormula(formula, numbersFor(actor, item)))) : 0;

/** So many of them, picked by their names when there are more. */
export async function pickSome(tokens, most, title) {
  if ( !(most > 0) || (tokens.length <= most) ) return tokens;
  const { chooseSome } = await import("./features.mjs");
  return chooseSome(tokens, most, title);
}

/**
 * The squad ("squad": creatures on foot) or squadron ("squadron": craft) of whoever leads it, without the leader.
 * None named in this fight yet: picked now. Nobody is in two.
 */
export async function squadFor(actor, kind, most, title) {
  const { nearTo } = await import("./triggers.mjs"), fight = fightNow();
  const near = nearTo(actor, 999, "allies").filter(t => (t.actor.type === "vehicle") === (kind === "squadron"));
  const named = namedIn(actor.getFlag(ID, kind), fight), still = near.filter(t => named.includes(t.id));
  if ( still.length ) return still;
  const taken = new Set(near.flatMap(t => namedIn(t.actor.getFlag(ID, kind), fight)));
  const free = near.filter(t => !taken.has(t.id));
  if ( !free.length ) { ui.notifications.warn(A(kind === "squadron" ? "noCraft" : "nobody", { name: actor.name })); return []; }
  const got = await pickSome(free, most, title);
  if ( got.length && fight ) await actor.setFlag(ID, kind, { fight, who: got.map(t => t.id) });
  return got;
}

/** The creature on a friend's scene that carries an effect of this item, put there by this actor. */
export function linkedTo(actor, item) {
  const mine = tokenIn(actor);
  return (mine?.parent?.tokens ?? []).find(t => t.actor && (t.actor !== actor) && !t.actor.statuses?.has("dead")
    && t.actor.effects.some(e => e.active && (e.flags?.[ID]?.of === item.name) && (e.flags[ID].fromActor === actor.uuid)))?.actor ?? null;
}

/** Every enemy beside the creature that carries this item's mark moves so many squares straight away from it. */
export async function pushAround(actor, item, squares, kinds = [], { self = false, beats = "", spare = null } = {}) {
  // (`self`: about its user. `beats`: only those whose defense of that kind the item's latest check meets; `spare` is left where it is.)
  const about = self ? actor : linkedTo(actor, item), doc = tokenIn(about);
  const check = beats ? (game.messages.contents.slice(-40).reverse().find(m => (m.flags?.[ID]?.power?.ctx?.item === item.uuid) || ((m.flags?.[ID]?.roll?.actor === actor.uuid) && (m.flags[ID].roll.use?.item === item.uuid)))?.flags[ID].roll?.total ?? null) : null;
  if ( !doc ) return ui.notifications.warn(A("noneMarked", { what: item.name }));
  const { roomBehind } = await import("./contest.mjs"), { immuneTo, immunitiesAgainst } = await import("./immunity.mjs"), g = doc.parent.grid.size, at = { x: doc.x + (doc.width * g / 2), y: doc.y + (doc.height * g / 2) };
  for ( const t of doc.parent.tokens ) {
    if ( !t.actor || t.hidden || (t.disposition === doc.disposition) || t.actor.statuses?.has("dead") || (squaresApart(placeOf(doc), placeOf(t), g) > 1) ) continue;
    if ( kinds.length && immuneTo(immunitiesAgainst(t.actor, actor), kinds) ) continue;
    if ( (t.actor === spare) || (beats && !((check ?? -Infinity) >= (t.actor.system.defenses?.[beats]?.total ?? Infinity))) ) continue;
    const to = roomBehind(t, at, squares);
    if ( to.n ) await relay("pushToken", { uuid: t.uuid, x: t.x + (to.x * g), y: t.y + (to.y * g) });
  }
}

/** The damage of the last attack on a creature that dealt or would have dealt any: what negating it stopped. */
export function lastHurt(actor, messages = game.messages.contents.slice(-25)) {
  for ( const m of [...messages].reverse() ) {
    const f = m.flags?.[ID];
    if ( (f?.undo?.actor === actor.uuid) && (f.dealt?.amount > 0) ) return f.dealt.amount;
    if ( (f?.roll?.verdict?.kind === "attack") && (f.roll.verdict.target === actor.uuid) && (f.roll.damageRoll?.total > 0) ) return f.roll.damageRoll.total;
  }
  return 0;
}
