/**
 * Biotech that takes training (Legacy Era Campaign Guide, Yuuzhan Vong Biotech, Biotech Equipment Template).
 *
 * Some biotech devices need special training: which ones is the GM's mark on a device, the tag "biotech training" among the
 * item's own tags. Whoever is at home with biotech (the rule `biotechAdept`: the Yuuzhan Vong, and the feats and talents of
 * biotech) uses them as anything else; everyone else takes -5 on an attack made with one (a line of `SAGA.coreRules`, tied to
 * the weapon by its tag) and on a skill check made with one. A skill check is made with a device where the system can tell:
 * the use rolled needs or uses up a thing the device is or serves as, or a line of the device's own adds to that roll.
 * Where nothing says a device is in use, nothing is added.
 */
import { SAGA } from "./config.mjs";

const TAG = "biotech training", THINGS = new Set(["weapon", "armor", "equipment"]);
const low = v => String(v ?? "").trim().toLowerCase();

/** Whether a thing is biotech its user must be trained for. */
export const takesTraining = item => THINGS.has(item?.type) && [...(item.system?.tags ?? [])].some(t => low(t) === TAG);

/** What the untrained take off a roll made with such a thing (the number of the core rule). */
export const biotechPenalty = () => (SAGA.coreRules ?? []).find(r => r.spares === "biotechAdept")?.modifiers?.[0]?.value ?? 0;

/**
 * The device that takes training with which a skill check is made, or null.
 * @param {object[]} items          The character's things: { name, type, system: { tags, carry, broken, servesAs, modifiers } }
 * @param {object} o
 * @param {string[]} o.targets      What the roll counts as ("skill.treatInjury", "skill.all")
 * @param {string[]} [o.needs]      What the use rolled needs or uses up, by name ("Medpac | Medical Kit")
 * @param {string} [o.useKey]       The use rolled
 * @param {string[]} [o.sources]    Whose options were taken on the roll, by name
 */
export function deviceInUse(items, { targets = [], needs = [], useKey = "", sources = [] } = {}) {
  const wanted = needs.flatMap(n => String(n).split("|")).map(low).filter(Boolean), taken = sources.map(low);
  for ( const item of items ?? [] ) {
    const s = item.system ?? {};
    if ( !takesTraining(item) || s.broken || ["stowed", "dropped"].includes(s.carry) ) continue;
    // The use needs it, or what it serves as.
    const called = [low(item.name), ...[...(s.servesAs ?? [])].map(low)];
    if ( wanted.some(n => called.some(c => c.includes(n))) ) return item;
    // A line of its own adds to this roll: one that counts by itself, or an option of it that was taken.
    const adds = [...(s.modifiers ?? [])].some(m => targets.includes(m.target) && (!m.skillUse || (m.skillUse === useKey)) && !["barred", "unbarred"].includes(m.kind ?? "")
      && (((!m.condition && !m.confirm && !m.kind) && ((m.value ?? 0) || m.formula)) || taken.includes(low(item.name))));
    if ( adds ) return item;
  }
  return null;
}

/** The line a skill check made with such a device carries, for one not at home with biotech: [{ value, label }] or nothing. */
export function unfamiliarLine(actor, o) {
  if ( !actor?.items || actor.system?.rules?.has?.("biotechAdept") ) return [];
  const item = deviceInUse([...actor.items], o), value = biotechPenalty();
  return (item && value) ? [{ value, label: game.i18n.format("SAGA.Core.biotechWith", { name: item.name }) }] : [];
}
