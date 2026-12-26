/**
 * Prestige classes.
 *
 * A prestige class is a class with conditions for taking its first level, features gained at set class
 * levels, and for some a Force technique or Force secret at set levels. All of that is in the class item's
 * own fields: nothing about a particular class is written here.
 *
 * The pure parts touch nothing of Foundry and can be tested on their own.
 */
import { SAGA } from "./config.mjs";

const lower = text => String(text ?? "").trim().toLowerCase();

/**
 * What a character still lacks for the first level of a prestige class.
 * @param {object} need   The class's fields: minLevel, minBab, needSkills, needFeats, needTalents, needTalentTrees,
 *                        needForceTalents, needTechniques, needPowers, needDarkSideWis, needDroid, needSpecies
 * @param {object} who    level, bab, trained (skill keys), feats (names), talents ({tree, force}), techniques,
 *                        powers (names), darkSide, wis, droid, species
 * @returns {{key: string, data: object}[]}  One entry for each condition not met; empty when all are
 */
export function prestigeUnmet(need, who) {
  const out = [];
  const miss = (key, data = {}) => out.push({ key, data });
  if ( (need.minLevel ?? 0) > (who.level ?? 0) ) miss("level", { need: need.minLevel, have: who.level ?? 0 });
  if ( (need.minBab ?? 0) > (who.bab ?? 0) ) miss("bab", { need: need.minBab, have: who.bab ?? 0 });
  const trained = new Set([...(who.trained ?? [])]);
  for ( const skill of (need.needSkills ?? []) ) if ( !trained.has(skill) ) miss("skill", { skill });
  // A feat held with a choice in brackets counts for the feat without one, and the other way round does not.
  const feats = new Set([...(who.feats ?? [])].map(lower));
  const hasFeat = name => feats.has(lower(name)) || [...feats].some(f => f.startsWith(`${lower(name)} (`));
  for ( const entry of (need.needFeats ?? []) ) {
    const any = String(entry).split("|").map(s => s.trim()).filter(Boolean);
    if ( !any.some(hasFeat) ) miss("feat", { feat: any.join(" or ") });
  }
  if ( (need.needTalents ?? 0) > 0 ) {
    const trees = [...(need.needTalentTrees ?? [])].map(lower);
    const counted = (who.talents ?? []).filter(t => need.needForceTalents ? !!t.force : (!trees.length || trees.includes(lower(t.tree)))).length;
    if ( counted < need.needTalents ) miss(need.needForceTalents ? "forceTalents" : "talents", { need: need.needTalents, have: counted, trees: [...(need.needTalentTrees ?? [])].join(", ") });
  }
  const named = (wanted, have, key) => { const set = new Set([...(have ?? [])].map(lower)); for ( const name of (wanted ?? []) ) if ( !set.has(lower(name)) ) miss(key, { name }); };
  named(need.needTalentNames, who.talentNames, "talentName");
  named(need.needSystems, who.systems, "system");
  if ( lower(need.needTradition) ) named([need.needTradition], who.traditions, "tradition");
  if ( (need.needTechniques ?? 0) > (who.techniques ?? 0) ) miss("techniques", { need: need.needTechniques, have: who.techniques ?? 0 });
  const powers = new Set([...(who.powers ?? [])].map(lower));
  for ( const power of (need.needPowers ?? []) ) if ( !powers.has(lower(power)) ) miss("power", { power });
  if ( need.needDarkSideWis && ((who.darkSide ?? 0) < (who.wis ?? 10)) ) miss("darkSide", { need: who.wis ?? 10, have: who.darkSide ?? 0 });
  if ( need.needDroid && !who.droid ) miss("droid");
  if ( lower(need.needSpecies) && (lower(need.needSpecies) !== lower(who.species)) ) miss("species", { species: need.needSpecies });
  // Membership of an organization of one of the kinds named, and a lightsaber of its own making.
  const kinds = [...(need.needOrgTypes ?? [])].map(lower).filter(Boolean);
  if ( kinds.length && !kinds.some(k => [...(who.orgTypes ?? [])].map(lower).includes(k)) ) miss("organization", { kinds: kinds.join(", ") });
  if ( need.needBuiltLightsaber && !who.builtLightsaber ) miss("builtLightsaber");
  return out;
}

/** How many of something a class has given by a class level: the listed levels reached. */
export function gainedBy(levels, classLevel) {
  return [...(levels ?? [])].map(Number).filter(n => n > 0 && n <= classLevel).length;
}

/** A class's features, one to a line, as the item sheet shows and takes them: "2: Vehicle Dodge - what it does". */
export function featuresText(features) {
  return (features ?? []).map(f => `${f.level}: ${f.name} - ${f.text}`).join("\n");
}

/** The goods of a class, one to a line: "Contraband: 2000 * floor(@classLevel / 2) | rare, illegal | from 2 | paid". */
export function goodsText(goods) {
  return (goods ?? []).map(g => [`${g.name}: ${g.each}`, [...(g.availability ?? [])].join(", "), ...((g.fromLevel > 1) ? [`from ${g.fromLevel}`] : []), ...(g.pays ? ["paid"] : []), ...(g.adds ? ["adds up"] : []), ...(g.craft ? ["craft"] : [])].join(" | ")).join("\n");
}
export function parseGoods(text, kinds = []) {
  return String(text ?? "").split("\n").map(line => /^\s*(.+?)\s*:\s*([^|]+?)\s*(?:\|(.*))?$/.exec(line)).filter(Boolean).map(m => {
    const parts = String(m[3] ?? "").split("|").map(p => p.trim().toLowerCase()), words = parts.flatMap(p => p.split(",").map(w => w.trim()));
    return { name: m[1], each: m[2], availability: kinds.filter(k => words.includes(k)), fromLevel: Number(parts.map(p => /^from (\d+)$/.exec(p)).find(Boolean)?.[1] ?? 1), pays: parts.includes("paid"), adds: parts.includes("adds up"), craft: parts.includes("craft") };
  });
}

export function parseFeatures(text) {
  return String(text ?? "").split("\n").map(line => /^\s*(\d+)\s*:\s*(.+?)\s+-\s+(.+)$/.exec(line)).filter(Boolean)
    .map(m => ({ level: Number(m[1]), name: m[2].trim(), text: m[3].trim() })).sort((a, b) => a.level - b.level);
}

/** The kinds of the organizations a character is a member of (the world's organizations, kept in a setting). */
export function orgTypesOf(actor) {
  try { return (game.settings.get("saga-edition", "organizations")?.list ?? []).filter(o => (o.members ?? []).some(m => m.uuid === actor.uuid)).map(o => o.type); } catch { return []; }
}

/** What the sheet knows of a character, for prestigeUnmet. */
export function prestigeWho(actor) {
  const s = actor.system, types = actor.itemTypes;
  return {
    level: s.level, bab: s.bab,
    trained: Object.entries(s.skills).filter(([, skill]) => skill.trained).map(([key]) => key),
    feats: s.featNames ?? [],
    talents: (types.talent ?? []).map(t => ({ name: t.name, tree: t.system.tree, force: !!t.system.forceTalent || (t.system.openTo === "forceSensitive") })),
    talentNames: (types.talent ?? []).map(t => t.name), systems: (types.droidSystem ?? []).map(i => i.name), traditions: [...(types.forceTradition ?? []).map(i => i.name), ...(types.equipment ?? []).map(i => SAGA.holocron.kinds[i.system.holocron?.kind]?.tradition).filter(Boolean)],
    techniques: (types.forceTechnique ?? []).length, powers: (types.forcePower ?? []).map(p => p.name),
    darkSide: s.darkSide ?? 0, wis: s.abilities.wis.value, droid: !!s.hasDroidSystems, species: s.speciesName ?? "",
    orgTypes: orgTypesOf(actor), builtLightsaber: (types.weapon ?? []).some(w => w.system.lightsaber && (w.system.selfBuilt || (w.system.madeBy === actor.uuid)))
  };
}
