/**
 * Minions: a talent that brings one (Attract Minion and those like it) is used to pick, from the compendium's nonheroic
 * characters, one whose level is no more than the talent allows. It joins as a character of its own, owned by whoever
 * owns its master, and marked as theirs.
 */
import { evalFormula } from "./formula.mjs";

const ID = "saga-edition";
const M = (key, data) => game.i18n.format(`SAGA.Minion.${key}`, data ?? {});

/** Those who serve this character. */
export const minionsOf = actor => game.actors.filter(a => a.flags?.[ID]?.minionOf === actor.uuid);

export async function bringMinion(actor, item, def) {
  const most = Math.max(1, Math.floor(evalFormula(def.bringsMinion, { level: actor.system.level ?? 1 })));
  const pack = game.packs.get("saga-edition.npcs");
  if ( !pack ) return false;
  const all = await pack.getDocuments();
  const fit = all.filter(a => { const classes = a.itemTypes?.class ?? []; return classes.length && classes.every(c => c.system.nonheroic && !c.system.beast) && ((a.system.level ?? 0) <= most); })
    .sort((a, b) => (b.system.level ?? 0) - (a.system.level ?? 0) || a.name.localeCompare(b.name));
  if ( !fit.length ) { ui.notifications.warn(M("none", { level: most })); return false; }
  const { pickFrom } = await import("./picker.mjs");
  const got = await pickFrom(fit.map(a => ({ id: a.id, name: a.name, img: a.img, words: M("level", { level: a.system.level ?? 0 }) })), { title: M("pick", { name: item.name, level: most }) });
  const base = got ? fit.find(a => a.id === got.id) : null;
  if ( !base ) return false;
  const data = base.toObject(); delete data._id;
  data.ownership = actor.toObject().ownership; data.folder = actor.folder?.id ?? null;
  data.flags = { ...(data.flags ?? {}), [ID]: { ...(data.flags?.[ID] ?? {}), minionOf: actor.uuid } };
  const made = await foundry.documents.Actor.implementation.create(data);
  if ( made ) await foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), content: `<p>${foundry.utils.escapeHTML(M("joined", { name: made.name, master: actor.name }))}</p>` });
  return !!made;
}
