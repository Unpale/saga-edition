/**
 * What a feat or a talent asks for before it may be taken, read from its own fields (needFields in data/item.mjs), and the rule
 * that Skill Focus is for a trained skill. A player is refused what they do not qualify for; the GM is told and may go on.
 * The first part touches nothing of Foundry and can be tested on its own.
 */
import { SAGA } from "./config.mjs";
import { prestigeUnmet, prestigeWho } from "./prestige.mjs";

const low = text => String(text ?? "").trim().toLowerCase();
const list = of => [...(of ?? [])];
const PLAIN = ["minLevel", "minBab", "needScores", "needSkills", "anySkill", "needSpecies", "needBody", "needDarkSide", "needDarkSideWis", "needTalents", "needTalentTrees", "needTalentsAlso", "needTechniques",
  "needSecrets", "needSystems", "needLanguages", "needFeatures", "needTradition", "needSize", "needArmor", "needArmorTypes", "needMounted", "needImplant", "needDestiny", "needApproval", "needSameChoice", "needInstead"];

/** The fields to ask a compendium's index for. */
export const NEED_INDEX = ["prerequisites", "requirements", ...PLAIN].map(key => `system.${key}`);

/** An index entry's (or an item's) needs, as plain values. */
export function needsOf(system) {
  const out = { prerequisites: list(system?.prerequisites), requirements: system?.requirements ?? "", choice: (system?.weaponGroup ?? "").trim() };
  for ( const key of PLAIN ) { const v = system?.[key]; if ( v !== undefined ) out[key] = (v instanceof Set) ? [...v] : v; }
  return out;
}

/** Whether something is known by a name: as it stands, either side of "A | B", or, for a name without its choice, with any choice. */
export function knowsName(names, wanted, exoticMelee = []) {
  const have = [...names].map(low);
  return String(wanted).split("|").map(low).filter(Boolean).flatMap(name => name.includes(ANY_EXOTIC) ? [...exoticMelee].map(group => name.replace(ANY_EXOTIC, low(group))) : [name])
    .some(name => have.some(h => (h === name) || h.startsWith(`${name} (`)));
}
/** A choice in brackets that is any exotic melee weapon there is: "Double Attack (@exoticMelee)". */
const ANY_EXOTIC = "@exoticmelee";

/** How many a droid has of the systems of one line: "Claw | Hand", so many of them together, "Tool x2", or any of a category, "@appendage". */
export function systemsShort(line, systems = []) {
  const [, text, times] = /^(.*?)(?:\s+x\s*(\d+))?$/i.exec(String(line).trim()), names = text.split("|").map(n => n.trim()).filter(Boolean), need = Number(times) || 1;
  const have = systems.filter(s => names.some(n => n.startsWith("@") ? (low(n.slice(1)) === low(s.category)) : ((low(n) === low(s.name)) || low(s.name).startsWith(`${low(n)}, `)))).reduce((sum, s) => sum + Math.max(1, s.quantity ?? 1), 0);
  return (have >= need) ? null : { name: names.join(" / "), need, have };
}

/** Whether armor is there as asked: "worn", a suit of these types on them that they are proficient with; "proficient", with what they wear, else with a suit of theirs, else with any type. */
export function armorShort(how, types, armor = {}) {
  const fits = suit => suit.proficient && (!types.length || types.includes(suit.type));
  if ( how === "worn" ) return !(armor.worn && fits(armor.worn));
  if ( armor.worn ) return !fits(armor.worn);
  return (armor.owned ?? []).length ? !armor.owned.some(fits) : !armor.any;
}

/** The feats that are held, but not for the weapon group this one is taken for. */
export function choiceUnmet(needs, group, who) {
  const exotic = who.exoticAlike && [...(who.exotic ?? [])].map(low).includes(low(group));
  return list(needs).filter(name => !(exotic ? [...who.exotic].some(g => knowsName(who.names ?? [], `${name} (${g})`)) : knowsName(who.names ?? [], `${name} (${group})`)));
}

/** The other way to meet it all, as needs of its own; null: there is none. */
const insteadOf = i => {
  if ( !i ) return null;
  const need = { prerequisites: list(i.names), needScores: Object.fromEntries(["str", "dex", "con", "int", "wis", "cha"].map(key => [key, i[key] ?? 0])), needSkills: list(i.skills), needSpecies: list(i.species), needBody: i.body ?? "", needTalents: i.talents ?? 0, needTalentTrees: list(i.trees) };
  return (need.prerequisites.length || Object.values(need.needScores).some(Boolean) || need.needSkills.length || need.needSpecies.length || need.needBody || need.needTalents) ? need : null;
};

const SIZES = Object.keys(SAGA.sizes);

/**
 * What a character lacks for a feat or a talent.
 * @param {object} need   See needsOf
 * @param {object} who    names (all they know, a choice in brackets), scores, and what prestigeWho gives
 * @returns {{key: string, data: object}[]}
 */
export function needsUnmet(need, who) {
  const out = [], miss = (key, data = {}) => out.push({ key, data });
  for ( const name of list(need.prerequisites) ) if ( !knowsName(who.names ?? [], name, who.exoticMelee) ) miss("name", { name: name.split("|").map(n => n.trim()).join(" / ") });
  for ( const [ability, least] of Object.entries(need.needScores ?? {}) ) if ( least && ((who.scores?.[ability] ?? 0) < least) ) miss("score", { ability, need: least });
  const trained = new Set(who.trained ?? []), skills = list(need.needSkills);
  if ( need.anySkill ) { if ( skills.length && !skills.some(k => trained.has(k)) ) miss("anySkill", { skills }); }
  else for ( const skill of skills ) if ( !trained.has(skill) ) miss("skill", { skills: [skill] });
  const kinds = list(need.needSpecies);
  if ( kinds.length && !kinds.some(k => knowsName([who.species ?? ""], k)) ) miss("species", { name: kinds.join(" / ") });
  if ( (need.needBody === "droid") && !who.droid ) miss("droid");
  if ( (need.needBody === "living") && who.droid ) miss("living");
  if ( (need.needBody === "cyborg") && !who.cyborg ) miss("cyborg");
  if ( (need.needBody === "droidOrCyborg") && !who.droid && !who.cyborg ) miss("droidOrCyborg");
  if ( (need.needDarkSide ?? 0) > (who.darkSide ?? 0) ) miss("darkSide", { need: need.needDarkSide });
  for ( const line of list(need.needSystems) ) { const short = systemsShort(line, who.fitted); if ( short ) miss((short.need > 1) ? "systems" : "system", short); }
  const speaks = [...(who.languages ?? [])].map(low), features = [...(who.features ?? [])].map(low);
  for ( const name of list(need.needLanguages) ) if ( !speaks.includes(low(name)) ) miss("language", { name });
  for ( const name of list(need.needFeatures) ) if ( !features.includes(low(name)) ) miss("feature", { name });
  if ( need.needSize && (SIZES.indexOf(who.size ?? "medium") < SIZES.indexOf(need.needSize)) ) miss("size", { size: need.needSize });
  if ( need.needArmor && armorShort(need.needArmor, list(need.needArmorTypes), who.armor) ) miss((need.needArmor === "worn") ? "armorWorn" : "armor", { armors: list(need.needArmorTypes) });
  if ( need.needMounted && !who.mounted ) miss("mounted");
  if ( need.needImplant && !(who.implants > 0) ) miss("implant");
  if ( need.needDestiny && !who.destiny ) miss("destiny");
  if ( need.needApproval && !who.gm ) miss("approval");
  if ( (need.needSecrets ?? 0) > (who.secrets ?? 0) ) miss("secrets", { need: need.needSecrets, have: who.secrets ?? 0 });
  if ( need.needTradition && ![...(who.traditions ?? [])].map(low).includes(low(need.needTradition)) ) miss("tradition", { name: need.needTradition });
  // Held for the weapon this one is for; with none chosen yet, for one at least.
  const same = list(need.needSameChoice);
  if ( need.choice ) for ( const name of choiceUnmet(same, need.choice, who) ) miss("sameChoice", { name, group: need.choice });
  else for ( const name of same ) if ( ((name === "Weapon Proficiency") || knowsName(who.names ?? [], name)) && !(who.names ?? []).some(n => low(n).startsWith(`${low(name)} (`)) ) miss("chosen", { name });
  // (Talents by name that count beside those of the trees.)
  const { minLevel, minBab, needTalents, needTalentTrees, needTechniques } = need, also = list(need.needTalentsAlso).map(low), tree = list(needTalentTrees)[0];
  const counted = (also.length && tree) ? { ...who, talents: (who.talents ?? []).map(t => also.includes(low(t.name)) ? { ...t, tree } : t) } : who;
  out.push(...prestigeUnmet({ minLevel, minBab, needTalents, needTalentTrees, needTechniques, needDarkSideWis: need.needDarkSideWis }, counted));
  const other = out.length ? insteadOf(need.needInstead) : null, lacks = other ? needsUnmet(other, who) : null;
  return lacks ? (lacks.length ? [...out, { key: "instead", data: { unmet: lacks } }] : []) : out;
}

/** How many skills are picked before and after a change to a character's boxes, where that is more than they may pick; else null. */
export function trainedOver(skills, changes, allowed) {
  if ( (allowed === null) || (allowed === undefined) ) return null;
  const was = Object.values(skills ?? {}).filter(s => s.picked).length;
  const now = Object.entries(skills ?? {}).filter(([key, s]) => changes?.[key]?.trained ?? s.picked).length;
  return ((now > allowed) && (now > was)) ? now : null;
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
  ...(data.name ? { name: data.name.replace(/@exoticMelee/i, game.i18n.localize("SAGA.Needs.anyExotic")).replace(/@(\w+)/g, (all, key) => game.i18n.localize(`SAGA.DroidSystem.${key}`)) } : {}), size: data.size ? game.i18n.localize(SAGA.sizes[data.size].label) : "",
  armors: (data.armors?.length ? data.armors : SAGA.armorTypes.filter(t => t !== "shield")).map(t => game.i18n.localize(`SAGA.ArmorType.${t}`)).join(" / "), other: data.unmet ? needWords(data.unmet).join(", ") : "",
  ability: data.ability ? game.i18n.localize(SAGA.abilities[data.ability]) : "", skills: (data.skills ?? []).map(skillName).join(" / ") }));

/** What an actor brings to those needs. */
export function needsWho(actor) {
  const s = actor.system, types = actor.itemTypes, base = prestigeWho(actor);
  const chosen = i => (i.system.weaponGroup ?? "").trim() || (i.system.chosenSkill ? skillName(i.system.chosenSkill) : "");
  const items = ["feat", "talent", "forcePower", "forceTechnique", "forceSecret"].flatMap(type => types[type] ?? []);
  const known = [...items.map(i => i.name), ...(s.featNames ?? [])].map(low), trained = suit => known.includes(`armor proficiency (${low(suit.system.armorType)})`) || known.includes(`armor proficiency (${low(suit.name)})`);
  return { ...base, gm: game.user.isGM, size: s.size, cyborg: !!s.rules?.has("cyborgHybrid"), implants: s.implants?.brain ?? 0, destiny: (SAGA.options?.destinies !== false) && (types.destiny ?? []).some(d => d.system.status !== "fulfilled"),
    fitted: (types.droidSystem ?? []).map(i => ({ name: i.name, category: i.system.category, quantity: i.system.quantity ?? 1 })), languages: s.tongues?.speaks ?? [], secrets: (types.forceSecret ?? []).filter(i => !i.flags?.["saga-edition"]?.fromEffect).length,
    features: (types.class ?? []).flatMap(c => [...(c.system.features ?? [])].filter(f => f.level <= (c.system.levels ?? 0)).map(f => f.name)), mounted: (types.weapon ?? []).some(w => w.system.mounted && !w.system.natural),
    armor: { worn: s.armor?.worn ? { type: s.armor.type, proficient: !!s.armor.proficient } : null, owned: (types.armor ?? []).filter(i => i.system.armorType !== "shield").map(i => ({ type: i.system.armorType, proficient: trained(i) })), any: known.some(n => n.startsWith("armor proficiency (")) },
    exotic: [...(SAGA.groupsOf?.exotic ?? [])], exoticMelee: [...(SAGA.groupsOf?.exoticMelee ?? [])], exoticAlike: !!s.rules?.has("exoticAlike"),
    scores: Object.fromEntries(Object.entries(s.abilities ?? {}).map(([key, a]) => [key, a.value])),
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
  return toldOf(game.i18n.format("SAGA.Needs.focus", { name: actor.name, skill: keys.map(skillName).join(", ") }), doc);
}

/** Whether a maneuver is not for one who came to them as a gunner alone, without what a pilot needs for the feat: only those of gunners are. */
export const gunnersOnly = ({ rules, pilot, descriptors }) => !!rules?.has("gunneryTraining") && !(rules.has("vehicularCombat") && pilot) && ![...(descriptors ?? [])].includes("gunner");

/** Refused to a player, whose sheet shows again what is so; told to the GM. */
function toldOf(text, doc) {
  ui.notifications.warn(text);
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
    // More trained skills than the first class, Intelligence, species and feats give.
    const allowed = actor.system.trainedSkills?.allowed ?? null;
    if ( trainedOver(actor.system.skills, changes.system.skills, allowed) && !toldOf(game.i18n.format("SAGA.Needs.trainedFull", { name: actor.name, allowed }), actor) ) return false;
  });
  // The weapon group a feat or talent is for, where another is needed for that same group.
  Hooks.on("preUpdateItem", (item, changes, options, userId) => {
    const actor = heroOf(item), group = changes.system?.weaponGroup?.trim?.();
    if ( (userId !== game.user.id) || !actor || !["feat", "talent"].includes(item.type) || !group || (low(group) === low(item.system.weaponGroup)) ) return;
    const lacks = choiceUnmet(item.system.needSameChoice, group, needsWho(actor));
    if ( lacks.length && !toldOf(game.i18n.format("SAGA.Needs.groupFirst", { name: item.name, feat: lacks.join(", "), group }), item) ) return false;
  });
  Hooks.on("preUpdateItem", (item, changes, options, userId) => {
    if ( (userId !== game.user.id) || (item.type !== "feat") || (changes.system?.chosenSkill === undefined) || (changes.system.chosenSkill === item.system.chosenSkill) ) return;
    if ( !focusAllowed(heroOf(item), wrong(heroOf(item), item.system.rules, changes.system.chosenSkill), item) ) return false;
  });
  Hooks.on("preCreateItem", (item, data, options, userId) => {
    const pilot = (item.type === "maneuver") ? heroOf(item) : null;
    if ( (userId === game.user.id) && pilot && !SAGA.options?.freeStarshipTactics && gunnersOnly({ rules: pilot.system.rules, pilot: !!pilot.system.skills?.pilot?.trained, descriptors: item.system.descriptors }) && !toldOf(game.i18n.format("SAGA.Needs.gunnersOnly", { name: pilot.name, maneuver: item.name }), pilot) ) return false;
    if ( (userId !== game.user.id) || (item.type !== "feat") ) return;
    if ( !focusAllowed(heroOf(item), wrong(heroOf(item), item.system.rules, item.system.chosenSkill)) ) return false;
  });
}
