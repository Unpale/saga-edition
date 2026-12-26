/**
 * Poison of a creature's own making: a hazard worked out from its user's numbers, put on a blade in hand. The next hit that
 * deals damage and meets Fortitude Defense too leaves it in the creature, to come back on each of its turns.
 */
import { evalFormula, formulaData, readyDice } from "./formula.mjs";

const ID = "saga-edition";

/** The hazard an effect describes, for whoever made it. `numbers`: of its maker. */
export function poisonOf(def, name, img, numbers, words = {}) {
  const n = text => Math.floor(evalFormula(text || "0", numbers));
  return { name, type: "hazard", img, system: { attack: n(def.poisonAttack), defense: "fortitude", damage: def.poisonDamage ? readyDice(def.poisonDamage, numbers) : "", steps: -1,
    recurs: "turnStart", endsOnMiss: true, livingOnly: true, kinds: ["poison"], skills: def.poisonDc ? [{ skill: "treatInjury", dc: n(def.poisonDc), requires: words.needs ?? "", text: "", ends: true }] : [] } };
}

/** The same poison as this one uses it: a better attack, harder to cure, and no Dexterity bonus while it is in someone. */
export function asUsedBy(hazard, { attack = 0, dc = 0, deniesDex = false } = {}) {
  const h = hazard.system, own = (h.kinds?.has ? h.kinds.has("poison") : (h.kinds ?? []).includes("poison"));
  if ( !own || (!attack && !dc && !deniesDex) ) return hazard;
  const s = h.toObject ? h.toObject() : { ...h };
  return { name: hazard.name, type: "hazard", img: hazard.img, ...(hazard.uuid ? { uuid: hazard.uuid } : {}), system: { ...s, attack: Number.isFinite(s.attack) ? s.attack + attack : s.attack, skills: (s.skills ?? []).map(k => ({ ...k, dc: k.dc + dc })), carries: deniesDex ? ["noDexterity"] : [] } };
}

/** What a poisoner's talents add to every poison of theirs. */
export const poisoner = actor => ({ attack: actor.system.modifiers?.totals?.["poison.attack"] ?? 0, dc: actor.system.modifiers?.totals?.["poison.dc"] ?? 0, deniesDex: !!actor.system.rules?.has("poisonDeniesDex") });

/** Whether there is any of it left in hand (grenades and knives are counted). */
const inHand = w => (w.system.carry === "held") && !(w.system.quantity <= 0);
/** A blade a poison can go on: one that cuts or stabs, and not with energy. */
export const takesPoison = w => { const types = [w.system.damageType, w.system.damageTypeAlt]; return inHand(w) && types.some(t => ["slashing", "piercing"].includes(t)) && !types.includes("energy") && !w.system.lightsaber; };

/** A weapon a contact poison can go on: one that wounds with something solid (a blade, a club, a dart). Not a bolt, a blade of energy, a sound or a blast. */
export const takesContact = w => { const s = w.system, types = [s.damageType, s.damageTypeAlt]; return inHand(w) && !s.natural && !!s.damage && types.some(t => ["bludgeoning", "slashing", "piercing"].includes(t)) && !types.includes("energy") && !s.lightsaber && !s.area; };

/** Put it on a blade in hand; with several, the one picked. */
export async function coatOwn(actor, item, def) {
  const fit = (actor.itemTypes?.weapon ?? []).filter(takesPoison);
  let weapon = fit[0];
  if ( fit.length > 1 ) { const { pickFrom } = await import("./picker.mjs"), got = await pickFrom(fit.map(w => ({ id: w.id, name: w.name, img: w.img, words: "" })), { title: item.name }); weapon = got ? actor.items.get(got.id) : null; }
  if ( !weapon ) return ui.notifications.warn(game.i18n.format("SAGA.Effect.noBlade", { name: actor.name }));
  const numbers = formulaData({ system: actor.system, classes: actor.itemTypes?.class ?? [], talents: actor.itemTypes?.talent ?? [], feats: actor.itemTypes?.feat ?? [], tree: item.system.tree });
  await weapon.setFlag(ID, "coated", { name: item.name, inline: poisonOf(def, item.name, item.img, numbers) });
  return foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }),
    content: `<p>${foundry.utils.escapeHTML(game.i18n.format("SAGA.Hazard.coated", { name: actor.name, weapon: weapon.name, poison: item.name }))}</p>` });
}
