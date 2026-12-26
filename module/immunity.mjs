/**
 * Immunities. What a creature cannot be touched by, from fields:
 *
 *   - An item names immunities in its "immune" field (a species, a class, a talent, a feat, worn armor,
 *     carried gear, a droid system); an effect a creature carries may name some for as long as it lasts;
 *     and a creature has a list of its own on its sheet. A droid has those of SAGA.droidImmunities.
 *   - Each immunity is one of SAGA.immunities, which says what kinds of effect it turns away: all of
 *     "all", one of "any" where that is given, and none of "not".
 *   - Whatever can be turned away says what kinds of effect it is: a hazard and a skill use in their
 *     "kinds" field, a Force power by its descriptors, a check by the kinds ticked for it, stun damage
 *     by being stun damage. A check set against a defense is also of the kind "<defense>Defense".
 *   - A creature's own immunity may stop at a strength ("up to"), and a hazard may have one ("grade"):
 *     radiation that is mild, moderate, severe or extreme is 1 to 4.
 */
import { SAGA } from "./config.mjs";

/** Whether an immunity of this definition turns away something of these kinds. */
export function covers(def, kinds = []) {
  if ( !def ) return false;
  const has = kind => kinds.includes(kind);
  return (def.all ?? []).every(has) && (!(def.any ?? []).length || def.any.some(has)) && !(def.not ?? []).some(has);
}

/**
 * The first of a creature's immunities that turns this away, or null.
 * @param {{key: string, upTo: number|null}[]} list   Its immunities (see immunitiesOf)
 * @param {string[]} kinds                            The kinds of effect this is
 * @param {number|null} [grade]                       How strong it is, where it has a strength
 */
export function immuneTo(list, kinds = [], grade = null) {
  if ( !kinds.length ) return null;
  return (list ?? []).find(entry => covers(SAGA.immunities[entry.key], kinds)
    && ((entry.upTo === null) || (entry.upTo === undefined) || (grade === null) || (grade === undefined) || (grade <= entry.upTo))) ?? null;
}

/** What a creature is immune to when this one does it: a mind open to its friends is not closed to what they mean well. */
export function immunitiesAgainst(them, by) {
  let list = them?.system?.immune ?? [];
  // (One whose Force powers reach droids' minds (the rule "droidMinds"): what a droid is immune to as a droid no longer covers a Force power.)
  if ( by?.system?.rules?.has?.("droidMinds") ) list = list.map(e => ((e.key === "mindAffecting") && (e.from === "droid")) ? { ...e, key: "mindAffectingOther" } : e);
  if ( !them?.system?.rules?.has("openMind") || !by ) return list;
  // (Opened by something another put on it, a droid commander's network, it is open to that one alone.)
  const own = [...(them.items ?? [])].some(i => [...(i.system?.rules ?? [])].includes("openMind"));
  const links = own ? [] : [...(them.effects ?? [])].filter(e => e.active && (e.flags?.["saga-edition"]?.rules ?? []).includes("openMind")).map(e => e.flags["saga-edition"].fromActor);
  if ( links.length && !links.includes(by.uuid) ) return list;
  const side = a => (a.token ?? a.getActiveTokens?.(false, true)[0] ?? a.prototypeToken)?.disposition;
  return (side(them) === side(by)) ? list.filter(e => !["mindAffecting", "mindAffectingPower"].includes(e.key)) : list;
}

/**
 * A creature's immunities, from everything that gives it one.
 * @param {object} o
 * @param {boolean} [o.droid]                             It is a droid
 * @param {{name: string, keys: Iterable<string>}[]} [o.sources]   Items and effects, and what each names
 * @param {{kind: string, upTo: number|null, note: string}[]} [o.own]   Its own list
 * @returns {{key: string, upTo: number|null, note: string, from: string, own: boolean}[]}
 */
export function immunitiesOf({ droid = false, sources = [], own = [] } = {}) {
  const out = [], seen = new Set();
  const add = (key, from) => { if ( (key in SAGA.immunities) && !seen.has(key) ) { seen.add(key); out.push({ key, upTo: null, note: "", from, own: false }); } };
  if ( droid ) for ( const key of SAGA.droidImmunities ) add(key, "droid");
  for ( const source of sources ) for ( const key of source.keys ?? [] ) add(key, source.name);
  for ( const entry of own ) if ( entry.kind in SAGA.immunities ) out.push({ key: entry.kind, upTo: entry.upTo ?? null, note: entry.note ?? "", from: "", own: true });
  return out;
}

/* -------------------------------------------- */
/*  With Foundry                                */
/* -------------------------------------------- */

/** An immunity in words: "Radiation (up to 3; 24 hours)". */
export function immunityText(entry) {
  const more = [(entry.upTo === null) || (entry.upTo === undefined) ? "" : game.i18n.format("SAGA.Immune.upToText", { grade: entry.upTo }), entry.note].filter(Boolean);
  return `${game.i18n.localize(`SAGA.Immune.name.${entry.key}`)}${more.length ? ` (${more.join("; ")})` : ""}`;
}

/** For a sheet: each immunity with its words and where it comes from. */
export function immunityLabels(list = []) {
  return list.map(entry => ({ ...entry, text: immunityText(entry),
    tip: entry.own ? "" : game.i18n.format("SAGA.Immune.from", { name: entry.from === "droid" ? game.i18n.localize("SAGA.Immune.droid") : entry.from }) }));
}

/** The line a card says when what was rolled does nothing to a creature. */
export function immuneLine(name, entry) {
  return game.i18n.format("SAGA.Immune.card", { name, what: immunityText(entry) });
}
