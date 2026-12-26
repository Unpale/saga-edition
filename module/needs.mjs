/**
 * What a feat or a talent asks for before it may be taken, read from its own fields (needFields in data/item.mjs), and the rule
 * that Skill Focus is for a trained skill. A player is refused what they do not qualify for; the GM is told and may go on.
 * The first part touches nothing of Foundry and can be tested on its own.
 */
import { SAGA } from "./config.mjs";
import { prestigeUnmet, prestigeWho } from "./prestige.mjs";

const low = text => String(text ?? "").trim().toLowerCase();
const list = of => [...(of ?? [])];
const PLAIN = ["minLevel", "minBab", "needScores", "needSkills", "anySkill", "needSpecies", "needBody", "needDarkSide", "needTalents", "needTalentTrees", "needTechniques"];

/** The fields to ask a compendium's index for. */
export const NEED_INDEX = ["prerequisites", "requirements", ...PLAIN].map(key => `system.${key}`);

/** An index entry's (or an item's) needs, as plain values. */
export function needsOf(system) {
  const out = { prerequisites: list(system?.prerequisites), requirements: system?.requirements ?? "" };
  for ( const key of PLAIN ) { const v = system?.[key]; if ( v !== undefined ) out[key] = (v instanceof Set) ? [...v] : v; }
  return out;
}

/** Whether something is known by a name: as it stands, either side of "A | B", or, for a name without its choice, with any choice. */
export function knowsName(names, wanted) {
  const have = [...names].map(low);
  return String(wanted).split("|").map(low).filter(Boolean).some(name => have.some(h => (h === name) || h.startsWith(`${name} (`)));
}

/**
 * What a character lacks for a feat or a talent.
 * @param {object} need   See needsOf
 * @param {object} who    names (all they know, a choice in brackets), scores, and what prestigeWho gives
 * @returns {{key: string, data: object}[]}
 */
export function needsUnmet(need, who) {
  const out = [], miss = (key, data = {}) => out.push({ key, data });
  for ( const name of list(need.prerequisites) ) if ( !knowsName(who.names ?? [], name) ) miss("name", { name: name.split("|").map(n => n.trim()).join(" / ") });
  for ( const [ability, least] of Object.entries(need.needScores ?? {}) ) if ( least && ((who.scores?.[ability] ?? 0) < least) ) miss("score", { ability, need: least });
  const trained = new Set(who.trained ?? []), skills = list(need.needSkills);
  if ( need.anySkill ) { if ( skills.length && !skills.some(k => trained.has(k)) ) miss("anySkill", { skills }); }
  else for ( const skill of skills ) if ( !trained.has(skill) ) miss("skill", { skills: [skill] });
  const kinds = list(need.needSpecies);
  if ( kinds.length && !kinds.some(k => knowsName([who.species ?? ""], k)) ) miss("species", { name: kinds.join(" / ") });
  if ( (need.needBody === "droid") && !who.droid ) miss("droid");
  if ( (need.needBody === "living") && who.droid ) miss("living");
  if ( (need.needDarkSide ?? 0) > (who.darkSide ?? 0) ) miss("darkSide", { need: need.needDarkSide });
  const { minLevel, minBab, needTalents, needTalentTrees, needTechniques } = need;
  return [...out, ...prestigeUnmet({ minLevel, minBab, needTalents, needTalentTrees, needTechniques }, who)];
}

/** Whether a class's bonus feat list has a feat: by name, or for the choice made with it ("Weapon Proficiency (Pistols)"); with none made yet, for any. */
export function onFeatList(names, feat, choice = "") {
  const have = [...names].map(low), name = low(feat);
  return have.includes(name) || (choice ? have.includes(`${name} (${low(choice)})`) : have.some(n => n.startsWith(`${name} (`)));
}

/**
 * Whether one more feat or talent has a level to go to. Those had already and tied to no level take places first, each one it fits.
 * @param {((item: object) => boolean)[]} open   The places not filled yet: whether one takes an item
 * @param {object[]} loose                       What is owned and fills none
 */
export function hasRoom(open, loose, item) {
  const filled = items => {
    const at = open.map(() => null);
    const seat = (it, tried) => open.some((fits, i) => {
      if ( tried.has(i) || !fits(it) ) return false;
      tried.add(i);
      if ( at[i] && !seat(at[i], tried) ) return false;
      at[i] = it;
      return true;
    });
    return items.filter(it => seat(it, new Set())).length;
  };
  return filled([...loose, item]) > filled(loose);
}

/** The skills Skill Focus would be on without training, after some changes to a character's trained and focus boxes. */
export function focusUntrained(skills, changes) {
  return Object.entries(changes ?? {}).filter(([key, change]) => {
    const now = skills?.[key];
    if ( !now || !change || !(("trained" in change) || ("focus" in change)) ) return false;
    const focus = now.focusGranted || (change.focus ?? now.focus), trained = now.granted || (change.trained ?? now.picked ?? now.trained);
    const before = now.focus && !now.trained;
    return focus && !trained && !before;
  }).map(([key]) => key);
}

/* -------------------------------------------- */
/*  In the game                                 */
/* -------------------------------------------- */

const skillName = key => game.i18n.localize(`SAGA.Skill.${key}`);

/** What is not met, in words. */
export const needWords = unmet => unmet.map(({ key, data }) => game.i18n.format(`SAGA.Needs.${key}`, { ...data,
  ability: data.ability ? game.i18n.localize(SAGA.abilities[data.ability]) : "", skills: (data.skills ?? []).map(skillName).join(" / ") }));

/** What an actor brings to those needs. */
export function needsWho(actor) {
  const s = actor.system, types = actor.itemTypes, base = prestigeWho(actor);
  const chosen = i => (i.system.weaponGroup ?? "").trim() || (i.system.chosenSkill ? skillName(i.system.chosenSkill) : "");
  const items = ["feat", "talent", "forcePower", "forceTechnique", "forceSecret"].flatMap(type => types[type] ?? []);
  return { ...base, scores: Object.fromEntries(Object.entries(s.abilities ?? {}).map(([key, a]) => [key, a.value])),
    names: [...new Set([...items.flatMap(i => chosen(i) ? [i.name, `${i.name} (${chosen(i)})`] : [i.name]), ...(s.featNames ?? []),
      // (What its species lets it do counts by its name: a rage, a change of shape.)
      ...["species", "trait"].flatMap(type => types[type] ?? []).flatMap(i => [...(i.system.effects ?? [])].map(e => e.label)).filter(Boolean), ...[...(s.weaponProficiencies ?? [])].map(g => `Weapon Proficiency (${g})`)])] };
}

/** Something not met: a player is told and refused, the GM is asked. */
export async function mayGoOn(name, lines) {
  if ( !lines.length ) return true;
  const head = game.i18n.format("SAGA.Prestige.notMet", { name }), escape = foundry.utils.escapeHTML;
  if ( !game.user.isGM ) { ui.notifications.warn(`${head} ${lines.join("; ")}`); return false; }
  return !!(await foundry.applications.api.DialogV2.confirm({ window: { title: name }, rejectClose: false,
    content: `<p>${escape(head)}</p><ul>${lines.map(line => `<li>${escape(line.charAt(0).toUpperCase() + line.slice(1))}</li>`).join("")}</ul><p>${escape(game.i18n.localize("SAGA.Prestige.anyway"))}</p>` }));
}

/** Skill Focus on a skill not trained: whether it may stand. (Refused, the sheet it was set on shows again what is so.) */
function focusAllowed(actor, keys, doc = actor) {
  if ( !keys.length ) return true;
  ui.notifications.warn(game.i18n.format("SAGA.Needs.focus", { name: actor.name, skill: keys.map(skillName).join(", ") }));
  if ( !game.user.isGM ) for ( const app of Object.values(doc.apps ?? {}) ) app.render();
  return game.user.isGM;
}

/** Called once, at init. */
export function registerNeeds() {
  const heroOf = item => ((item.parent instanceof foundry.documents.Actor) && (item.parent.type === "character")) ? item.parent : null;
  const wrong = (actor, rules, skill) => (actor && skill && list(rules).includes("skillFocus") && !actor.system.skills?.[skill]?.trained) ? [skill] : [];
  Hooks.on("preUpdateActor", (actor, changes, options, userId) => {
    if ( (userId !== game.user.id) || (actor.type !== "character") || !changes.system?.skills ) return;
    if ( !focusAllowed(actor, focusUntrained(actor.system.skills, changes.system.skills)) ) return false;
  });
  Hooks.on("preUpdateItem", (item, changes, options, userId) => {
    if ( (userId !== game.user.id) || (item.type !== "feat") || (changes.system?.chosenSkill === undefined) || (changes.system.chosenSkill === item.system.chosenSkill) ) return;
    if ( !focusAllowed(heroOf(item), wrong(heroOf(item), item.system.rules, changes.system.chosenSkill), item) ) return false;
  });
  Hooks.on("preCreateItem", (item, data, options, userId) => {
    if ( (userId !== game.user.id) || (item.type !== "feat") ) return;
    if ( !focusAllowed(heroOf(item), wrong(heroOf(item), item.system.rules, item.system.chosenSkill)) ) return false;
  });
}
