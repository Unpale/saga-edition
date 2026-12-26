/**
 * Skill uses: the named things a skill is rolled for (Haggle, Tumble, First Aid).
 *
 * A use is an item of type skillUse. They are not copied onto characters: one list serves the whole world,
 * made of the Skill Uses compendium and any skill-use items in the world's Items directory (a world item
 * replaces the compendium's use of the same key). A character owns a skill-use item only when something
 * gives them a use others do not have.
 *
 * Clicking a skill opens the panel: a box for each of its uses, grouped, each saying what it does. The GM
 * asks for a check from the same panel, with a card that has a Roll button for each character and gathers
 * the results.
 *
 * The pure parts touch nothing of Foundry and can be tested on their own.
 */

import { isLit, warnOut } from "./blades.mjs";
import { addTool } from "./toolbar.mjs";
import { concealmentForTokens, lightAt } from "./concealment.mjs";
import { barredBy, classKeys, rollModifiers, rollOptions } from "./modifiers.mjs";
import { SAGA } from "./config.mjs";
import { usesFoundBy } from "./itemwords.mjs";
import { actionIcon } from "./actions.mjs";
import { perceives } from "./mindfields.mjs";
import { squaresApart } from "./threat.mjs";
import { placeOf } from "./near.mjs";
import { evalFormula, formulaData } from "./formula.mjs";
import { mountOf } from "./riding.mjs";
import { vehicleOf } from "./leading.mjs";
import { tokenIn } from "./standing.mjs";
import { aboardLines } from "./fleet.mjs";
import { stateNow, worldOf } from "./galaxy.mjs";
import { turnContext } from "./turn.mjs";

import { attitudeOf } from "./attitude.mjs";
import { lastHurt } from "./allies.mjs";

const ID = "saga-edition";
const PACK = `${ID}.skill-uses`;
const escape = text => foundry.utils.escapeHTML(String(text ?? ""));
const U = (key, data) => data ? game.i18n.format(`SAGA.SkillUse.${key}`, data) : game.i18n.localize(`SAGA.SkillUse.${key}`);

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** The key modifiers name a use by: "persuasion-haggle". */
export function useKey(skill, name) {
  const slug = text => String(text ?? "").toLowerCase().replace(/['"]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return `${slug(skill)}-${slug(name)}`;
}

/**
 * The uses of one skill, from several lists. A later list replaces an earlier one's use of the same key.
 * @param {object[][]} lists   Lists of { key, name, skills, ... }
 * @param {string} skill
 */
export function usesOf(lists, skill) {
  const byKey = new Map();
  for ( const list of lists ) for ( const use of list ) if ( [...(use.skills ?? [])].includes(skill) ) byKey.set(use.key || use.name, use);
  return [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The order the panel shows uses in: by name, or the ones most rolled first.
 * "Most rolled" counts this character's own rolls of each use. Where the counts are level (a new character
 * has none), the uses marked as common come first, then by name.
 * @param {object[]} uses              { key, name, common }
 * @param {"name"|"used"} order
 * @param {Record<string, number>} [counts]   Rolls made, by use key
 */
export function orderUses(uses, order, counts = {}) {
  const byName = (a, b) => a.name.localeCompare(b.name);
  if ( order !== "used" ) return [...uses].sort(byName);
  const core = use => use.common ? 0 : 1;
  return [...uses].sort((a, b) => ((counts[b.key] ?? 0) - (counts[a.key] ?? 0)) || (core(a) - core(b)) || byName(a, b));
}

/**
 * The difficulty of a use as chosen: a row of its table or its own DC or one typed in, changed by whatever
 * of its circumstances change the DC.
 * @param {object} use      dc, dcs [{label, dc}], adjust [{label, value, to}]
 * @param {object} picked   row (index into dcs, or ""), typed (a number or ""), adjust (indexes ticked), counts (how many, by index, of a line that is for each of something)
 * @returns {{dc: number|null, label: string, check: {value: number, label: string}[]}}
 */
export function useDifficulty(use, { row = "", typed = "", adjust = [], counts = {} } = {}) {
  const table = use.dcs ?? [];
  const chosen = (row !== "" && table[Number(row)]) ? table[Number(row)] : null;
  let dc = (typed !== "" && typed !== null && !Number.isNaN(Number(typed))) ? Number(typed) : chosen ? chosen.dc : (use.dc || null);
  const labels = chosen ? [chosen.label] : [];
  const check = [];
  for ( const index of adjust ) {
    const a = (use.adjust ?? [])[Number(index)];
    const n = !a ? 0 : a.counted ? (Math.trunc(Number(counts[index])) || 0) : 1;
    if ( !n ) continue;
    const value = a.value * n, said = a.counted ? `${a.label} (${n})` : a.label;
    if ( a.to === "dc" ) { if ( dc !== null ) dc += value; labels.push(said); }
    else check.push({ value, label: said });
  }
  return { dc, label: labels.join("; "), check };
}

/**
 * What a result brings: the highest band reached, and the line for success or failure against a DC.
 * row: the line of its table that was chosen; one that is another job than the bands are about has words of its own (`says`, `fails`).
 * leeway: by how much more its maker may fail before the worse of it comes.
 */
export function useOutcome(use, total, dc = null, row = null, leeway = 0) {
  const lines = [], own = !!row?.says;
  const tier = own ? null : [...(use.tiers ?? [])].filter(t => total >= t.dc).sort((a, b) => b.dc - a.dc)[0];
  if ( tier ) lines.push(tier.text);
  if ( dc === null ) return lines;
  const bands = row?.fails?.length ? row.fails : (use.fails ?? []);
  const text = (total >= dc) ? (own ? row.says : use.success) : bands.length ? [...bands].sort((a, b) => b.by - a.by).find(b => (dc - total) >= b.by + ((b.by > 1) ? leeway : 0))?.text : own ? "" : use.failure;
  if ( text ) lines.push(text);
  return lines;
}

/** A use's table rows as the item sheet shows and takes them: "Unfriendly: 30", "Per day: +1 dc each", "Hostile: -10 [attitude:hostile]". */
export function rowsText(rows, kind) {
  const more = r => { const own = [r.auto, r.cuts ? `cuts:${r.cuts}` : "", r.says ? `says:${r.says}` : "", ...(r.fails ?? []).map(b => `fail ${b.by}:${b.text}`)].filter(Boolean).join("; "); return own ? ` [${own}]` : ""; };
  if ( kind === "fails" ) return (rows ?? []).map(r => `${r.text}: ${r.by}`).join("\n");
  if ( kind === "adjust" ) return (rows ?? []).map(r => `${r.label}: ${r.value >= 0 ? "+" : ""}${r.value}${r.to === "dc" ? " dc" : ""}${r.counted ? " each" : ""}${more(r)}`).join("\n");
  return (rows ?? []).map(r => `${r.label}: ${r.dc}${more(r)}`).join("\n");
}

export function parseRows(text, kind) {
  const out = [];
  for ( const line of String(text ?? "").split("\n") ) {
    const m = /^(.+):\s*([+−-]?\d+)\s*(dc)?\s*(each)?\s*(?:\[([^\]]*)\])?\s*$/i.exec(line.trim());
    if ( !m ) continue;
    const own = (m[5] ?? "").split(";").map(t => t.trim()).filter(Boolean), cuts = own.find(t => t.startsWith("cuts:"))?.slice(5) ?? "", says = own.find(t => t.startsWith("says:"))?.slice(5).trim() ?? "";
    const fails = own.map(t => /^fail (\d+):(.*)$/.exec(t)).filter(Boolean).map(b => ({ by: Number(b[1]), text: b[2].trim() })), auto = own.find(t => !/^(cuts:|says:|fail \d+:)/.test(t)) ?? "";
    const number = Number(m[2].replace("−", "-"));
    if ( kind === "fails" ) out.push({ by: Math.max(1, number), text: m[1].trim() });
    else if ( kind === "adjust" ) out.push({ label: m[1].trim(), value: number, to: m[3] ? "dc" : "check", ...(auto ? { auto } : {}), ...(m[4] ? { counted: true } : {}) });
    else out.push({ label: m[1].trim(), dc: number, ...(auto ? { auto } : {}), ...(cuts ? { cuts } : {}), ...(says ? { says } : {}), ...(fails.length ? { fails } : {}) });
  }
  return out;
}

/* -------------------------------------------- */
/*  The world's list                            */
/* -------------------------------------------- */

let packUses = [];

const plain = item => ({ ...item.system.toObject(), key: item.system.key || useKey([...(item.system.skills ?? [])][0] ?? "", item.name), name: item.name, uuid: item.uuid, img: item.img });

/** Read the compendium's uses once the world is up, and again whenever one of them changes. */
async function loadUses() {
  const pack = game.packs.get(PACK);
  packUses = pack ? (await pack.getDocuments()).filter(item => item.type === "skillUse").map(plain) : [];
}

/** Every use the world has: the compendium's, then the world's own, then (for a character) their own. */
export function allUses(actor = null) {
  return [packUses, game.items.filter(item => item.type === "skillUse").map(plain), actor ? (actor.itemTypes?.skillUse ?? []).map(plain) : []];
}

/** Those uses without the ones of an optional rule that is off. */
const played = lists => lists.map(list => list.filter(u => !u.onlyWithRule || SAGA.options?.[u.onlyWithRule]));

export function findUse(key, actor = null) {
  let found = null;
  for ( const list of allUses(actor) ) for ( const use of list ) if ( use.key === key ) found = use;
  return found;
}

usesFoundBy(findUse);

/** For the modifier editor: every use by its key, named with its skill. */
export function useChoices() {
  const out = {};
  for ( const list of allUses() ) for ( const use of list ) {
    const skill = [...(use.skills ?? [])][0];
    out[use.key] = `${skill ? game.i18n.localize(`SAGA.Skill.${skill}`) : "?"}: ${use.name}`;
  }
  return Object.fromEntries(Object.entries(out).sort((a, b) => a[1].localeCompare(b[1])));
}

/* -------------------------------------------- */
/*  Rolling a use                               */
/* -------------------------------------------- */


/** The uses a character has been given: the keys their talents, feats and the like list. */
export function grantedKeys(actor) {
  const out = new Set();
  for ( const item of (actor?.items ?? []) ) for ( const key of (item.system.grantsUses ?? []) ) out.add(key);
  for ( const feat of (actor?.system?.namedFeats ?? []) ) for ( const key of feat.system.grantsUses ) out.add(key);
  // (Aboard a craft: what its systems give its crew, a hyperdrive ring's docking or a holding cell's lock.)
  const craft = (actor && (actor.type !== "vehicle")) ? vehicleOf(actor) : null;
  for ( const item of (craft?.items ?? []) ) for ( const key of (item.system.grantsUses ?? []) ) out.add(key);
  return out;
}

/** Whether a character may make a use: one that must be given needs something that gives it. */
export const mayUse = (actor, use) => !use.granted || !actor || grantedKeys(actor).has(use.key);

/** Whether a character is of the kind that can make a use (a droid's own trick is no living creature's). */
export function fitsMaker(actor, use) {
  if ( !use?.userKind || !actor || (actor.type === "vehicle") ) return true;
  return (actor.system.hasDroidSystems || actor.system.noConstitution) ? (use.userKind === "droid") : (use.userKind === "living");
}

/** Whether a use's "shown while" list holds for a character now. */
export function shownNow(actor, use) {
  const want = [...(use.shownWhen ?? [])];
  if ( !want.length ) return true;
  const states = new Set(actor.system.states ?? []);
  if ( states.has("blockOnly") && (use.repeatGroup === "block-deflect") && [...(use.answers ?? [])].includes("ranged") ) return false;
  const craft = vehicleOf(actor);
  if ( mountOf(actor) && !craft ) states.add("mounted");
  if ( craft ) states.add("aboard");
  // (A speeder or a swoop ridden like a mount, by one who can.)
  if ( craft && (((actor.system.modifiers?.totals?.["ride.vehicles"] ?? 0) > 0) ? SAGA.craftKinds(craft).some(kind => ["speeder", "speederBike"].includes(kind)) : !!actor.flags?.[ID]?.mount) ) states.add("mounted");
  return want.every(key => key.startsWith("!") ? !states.has(key.slice(1)) : states.has(key));
}

/**
 * The uses a character has a shortcut to in one place of the sheet ("combat", "force"): those something of theirs gives
 * them, and the common ones (trained, where the use needs it), while what each is for holds.
 */
export function shortcutsFor(actor, where) {
  const given = grantedKeys(actor), out = new Map();
  for ( const list of allUses(actor) ) for ( const use of list ) {
    if ( use.shortcut !== where ) continue;
    const skill = [...(use.skills ?? [])].find(key => actor.system.skills?.[key]);
    if ( !skill ) continue;
    const s = actor.system.skills[skill];
    // (Nothing of Use the Force is theirs without Force Sensitivity.)
    if ( (skill === "useTheForce") && !actor.system.rules?.has("forceSensitivity") ) continue;
    if ( !given.has(use.key) && (use.granted || !use.common || (use.trained && !s.trained && !untrainedWays(actor, skill).length)) ) continue;
    if ( !fitsMaker(actor, use) || !shownNow(actor, use) ) continue;
    out.set(use.key, { key: use.key, name: use.name, skill, action: use.action ?? "", total: s.total, label: game.i18n.localize(`SAGA.Skill.${s.via ?? skill}`) });
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Movement in one round set against a speed: "movedOverDouble" for more than twice the speed, "movedOverSpeed" for more than the speed, else "". */
export const movedBand = (moved, speed) => (moved > 2 * speed) ? "movedOverDouble" : (moved > speed) ? "movedOverSpeed" : "";

/**
 * A jump: the squares a result clears. So many points of the result clear one square ("per": 4.5 for a long jump, DC 3 a meter; 18 for
 * a high jump, DC 12 a meter); without the running start the DC is doubled, with a pole it is halved.
 */
/** A DC that is a roll ("1d20 + 10"): its dice thrown with the game's own randomness, the rest worked out. Null: not a formula. */
export function rolledDc(formula, random = () => CONFIG.Dice.randomUniform()) {
  const thrown = String(formula ?? "").replace(/(\d*)d(\d+)/gi, (all, n, faces) => { let sum = 0; for ( let i = 0; i < (Number(n) || 1); i++ ) sum += Math.max(1, Math.ceil((1 - random()) * Number(faces))); return String(sum); });
  return /^[0-9+\-*/ ().]+$/.test(thrown) && /\d/.test(thrown) ? evalFormula(thrown, {}) : null;
}
// (A running start that counts only for a jump of so many squares or less (`within`): a longer one is made standing, and clears that much at least.)
export const leapSquares = (total, { per = 0, start = true, pole = false, more = 0, within = 0 } = {}) => (per > 0) ? Math.max(0, (by => start ? by(1) : (within > 0) ? ((by(1) <= within) ? by(1) : Math.max(by(2), within)) : by(2))(k => Math.max(0, Math.floor(total / (per * k * (pole ? 0.5 : 1))))) + (more || 0)) : 0;

/** What gravity makes of a Climb DC and of the squares climbed: low gravity halves the DC and doubles the movement, high gravity doubles the DC and halves the movement (1 square at least). */
export const gravityDc = (dc, gravity) => (gravity === "low") ? Math.floor(dc / 2) : (gravity === "high") ? dc * 2 : dc;
export const gravitySquares = (n, gravity) => (gravity === "low") ? n * 2 : (gravity === "high") ? Math.max(1, Math.floor(n / 2)) : n;

/** The gravity where a creature stands, when it is not the usual: "low", "high", "zero", or "". */
export const gravityAt = actor => { const g = tokenIn(actor)?.parent?.flags?.[ID]?.gravity; return (g && (g !== "normal")) ? g : ""; };

/** Whether a row that holds by itself does: true, false, or null when only the player can say. */
/** Whether a creature is a beast: by a class of its own, or by what its statistics block was listed as. */
export const isBeast = actor => (actor?.itemTypes?.class ?? []).some(c => c.system?.beast) || (actor?.flags?.["saga-edition"]?.listed?.kind === "beast");

/** Whether a creature is plainly no humanoid: a beast, a droid, or one with an Intelligence under 3 (given as plain data, for the test too). */
export const notHumanoid = actor => isBeast(actor) || !!actor?.system?.hasDroidSystems || !!actor?.system?.noConstitution || ((actor?.system?.abilities?.int?.value ?? 10) < 3);

function autoHolds(auto, actor, them) {
  if ( !auto ) return null;
  const [kind, ...rest] = String(auto).split(":"), what = rest.join(":").trim().toLowerCase();
  const owns = name => actor.items.some(item => item.name.toLowerCase().includes(name));
  if ( kind === "self" ) return them ? them === actor : null;
  if ( kind === "notSelf" ) return them ? them !== actor : null;
  if ( kind === "hasItem" ) return owns(what);
  if ( kind === "noItem" ) return !owns(what);
  // (Only the GM's roll counts the creature's attitude toward the one rolling: a player is never shown it.)
  if ( kind === "attitude" ) return (them && game.user.isGM) ? attitudeOf(them, actor) === what : null;
  if ( kind === "targetDroid" ) return them ? !!(them.system.hasDroidSystems || them.system.noConstitution) : null;
  // Asked only of a droid of one of these degrees: of any other droid it does not hold.
  if ( kind === "askIfDegree" ) return (them?.system.hasDroidSystems && !what.split(",").map(n => Number(n.trim())).includes(them.system.droid?.degree)) ? false : null;
  // Not a humanoid, as far as the game can tell: a beast, a droid, or an Intelligence under 3. Of anything else its user says.
  if ( kind === "targetNotHumanoid" ) return !them ? null : notHumanoid(them) ? true : null;
  if ( kind === "targetHigherLevel" ) return them ? (them.system.level ?? 0) > (actor.system.level ?? 0) : null;
  if ( kind === "always" ) return true;
  // How far it has moved this turn of a fight, set against its speed (counted as it moves, see turn.mjs): over its speed, or over twice
  // that, never both. Outside a fight nothing is counted, and its player says.
  if ( (kind === "movedOverSpeed") || (kind === "movedOverDouble") ) {
    const t = turnContext(actor);
    return (t && (t.speed > 0)) ? movedBand(t.moved, t.speed) === kind : null;
  }
  // Asked of everybody but one who has the thing named: for them it does not hold (what the row would cost is theirs for nothing).
  if ( kind === "askUnlessItem" ) return owns(what) ? false : null;
  // ... and of everybody but one with a rule of this name (who follows a scent sees no worse in the dark).
  if ( kind === "askUnlessRule" ) return actor.system.rules?.has(rest.join(":").trim()) ? false : null;
  if ( kind === "targetLiving" ) return them ? !(them.system.hasDroidSystems || them.system.noConstitution) : null;
  // The size of whoever it is made on. (The largest craft have sizes of their own, all of them Colossal to look at.)
  if ( kind === "targetSize" ) { const size = String(them?.system.size ?? "").toLowerCase(); return size ? ((what === "colossal") ? size.startsWith("colossal") : (size === what)) : null; }
  return null;
}

/**
 * How many of what a line is counted by there are now, as far as the game knows: a number, null (its user says), or false (it is not for this check).
 * "targets": creatures aimed at beyond the first; "targetInt": the target's Intelligence modifier; "squares:10": every 10 squares between the two on
 * a map at character scale; "starSquares:1": every square between two craft at starship scale; "targetForce": the Force Points of a living quarry.
 * free: squares at character scale that count for nothing.
 */
function countNow(auto, actor, them, free = 0) {
  const [kind, step] = String(auto ?? "").split(":");
  if ( kind === "targets" ) return Math.max(0, (game.user.targets?.size ?? 0) - 1);
  if ( kind === "targetInt" ) return them ? (them.system.abilities?.int?.mod ?? 0) : null;
  if ( kind === "targetForce" ) return (!them || (them === actor)) ? null : (them.system.hasDroidSystems || them.system.noConstitution) ? 0 : (them.system.forcePoints?.value ?? 0);
  if ( !["squares", "starSquares"].includes(kind) || !them || (them === actor) ) return null;
  // (Whoever is aboard a craft and has no token of their own looks from the craft.)
  const live = t => t?.parent?.tokens?.has(t.id) ? t : null, at = who => live(tokenIn(who)) ?? live(tokenIn(vehicleOf(who))), a = at(actor), b = at(them);
  if ( !a || !b || (a.parent !== b.parent) ) return null;
  const star = [a, b].every(t => (t.actor?.type === "vehicle") && (t.actor.system.scale === "starship"));
  return (star !== (kind === "starSquares")) ? false : Math.floor(Math.max(0, squaresApart(placeOf(a), placeOf(b), a.parent.grid.size) - (star ? 0 : free)) / (Number(step) || 1));
}

/** What something of a character's changes about one use of a skill: "dc", "failBy", "noNeeds", "repeat". */
export function useChange(actor, use, what, facts = []) {
  const tags = [use.name, use.key, ...(use.tags ?? [])].map(t => String(t).toLowerCase());
  return (actor.system.modifiers?.totals?.[`use.${what}`] ?? 0) + rollModifiers(actor.system.modifiers?.reminders ?? [], [`use.${what}`], "", { when: [`use:${use.key}`, ...facts, ...([...(use.skills ?? [])].some(key => actor.system.skills?.[key]?.trained) ? [] : ["untrainedSkill"])], tags }).bonus;
}

/**
 * What lets a character untrained in a skill do what only the trained may, or be as good as trained for one check: so
 * often, or whenever they like. Nobody uses the Force that way without being sensitive to it.
 */
export function untrainedWays(actor, skill, spent = () => false) {
  if ( !actor || actor.system.skills?.[skill]?.trained || ((skill === "useTheForce") && !actor.system.rules?.has("forceSensitivity")) ) return [];
  return (actor.system.modifiers?.reminders ?? []).filter(r => (r.kind === "untrained") && [`skill.${skill}`, "skill.all"].includes(r.target) && (!r.onlyFor?.length || r.onlyFor.includes(skill.toLowerCase())) && !spent(actor, r));
}

/** Whether help with one of a creature's skills cannot fail, because of something of theirs. */
const helpedSurely = (them, skill) => !!them && (((them.system.modifiers?.totals?.["aid.toMe"] ?? 0) + rollModifiers(them.system.modifiers?.reminders ?? [], ["aid.toMe"], "", { tags: [String(skill).toLowerCase()] }).bonus) > 0);

/** Where a check is made, as far as anything asks: aboard a starship (the scene is marked so, or its maker is in one). */
export function whereFacts(actor) {
  const scene = tokenIn(actor)?.parent, craft = actor ? vehicleOf(actor) : null;
  // (Round 9, L: no gravity in the scene; riding a mount; standing in poor light or darkness, where the scene's light is judged.)
  const more = [];
  if ( scene?.flags?.[ID]?.gravity === "zero" ) more.push("zeroGravity");
  if ( actor && mountOf(actor) ) more.push("mounted");
  const token = tokenIn(actor), light = (token?.object && scene) ? lightAt(scene, token.object.center) : null;
  if ( (light === "dim") || (light === "dark") ) more.push("inPoorLight");
  if ( scene?.flags?.[ID]?.station?.owner === "alliance" ) more.push("allianceSystem");
  // (The world the scene is on, against the home its sheet gives.)
  const home = String(actor?.system?.details?.homeworld ?? "").trim().toLowerCase(), world = (home && scene?.flags?.[ID]?.world) ? worldOf(stateNow(), scene.flags[ID].world) : null;
  if ( world && (world.name.trim().toLowerCase() === home) ) more.push("onHomeWorld");
  return [...((scene?.flags?.[ID]?.aboardStarship || (craft && SAGA.vehicleKinds?.[craft.system?.kind]?.starship)) ? ["aboardStarship"] : []), ...more];
}

/** What is known of a check by itself: whom it is made on, where, and whether the skill is trained. */
export function factsAbout(actor, them, skill) {
  const out = [...(skill && !skill.trained ? ["untrainedSkill"] : []), ...whereFacts(actor)];
  // How far its maker has moved this turn of a fight, against its speed (turn.mjs counts it): "movedOverSpeed", "movedOverDouble".
  const mine = actor ? turnContext(actor) : null, band = (mine && (mine.speed > 0)) ? movedBand(mine.moved, mine.speed) : "";
  if ( band ) out.push(band);
  if ( them === actor ) out.push("onSelf");
  if ( !them || (them === actor) ) return out;
  const t = them.system, droid = !!(t.hasDroidSystems || t.noConstitution);
  if ( droid ) out.push("targetDroid");
  // (No cleverer than a beast: an Intelligence of 1 or 2.)
  else if ( (t.abilities?.int?.value ?? 10) <= 2 ) out.push("targetAnimal");
  if ( t.condition > 0 ) out.push("targetConditionDown");
  if ( (t.darkSideTargeted ?? t.darkSide) > 0 ) out.push("targetDarkSide");
  out.push(...classKeys(them));
  if ( t.rules?.has("forceSensitivity") ) out.push("targetForce");
  if ( t.helpless ) out.push("targetHelpless");
  if ( t.knowsElectrum ) out.push("targetKnowsElectrum");
  // (It has moved on its last turn of this fight.)
  if ( (turnContext(them)?.moved ?? 0) > 0 ) out.push("targetMoved");
  const a = tokenIn(actor), b = tokenIn(them);
  if ( a && b && (a.parent === b.parent) && (squaresApart(placeOf(a), placeOf(b), a.parent.grid.size) <= 1) ) out.push("adjacent");
  if ( a && b && (a.parent === b.parent) && (a.disposition !== b.disposition) ) out.push("unwilling");
  if ( a && b && (a.parent === b.parent) && (concealmentForTokens(b, a).level !== "none") ) out.push("concealedFromTarget");
  return out;
}

/** Whether a creature, by its uuid, is a friend in the next square. */
const besideFriend = (actor, uuid) => { const mine = tokenIn(actor), t = tokenIn(fromUuidSync(uuid));
  return !!(mine && t && (t.parent === mine.parent) && (t.disposition === mine.disposition) && (squaresApart(placeOf(mine), placeOf(t), mine.parent.grid.size) <= 1)); };
/** Whether a card is that of a Force power a use answers as it does an attack: one its `answersPowers` names. */
export const answersPower = (use, flags) => { const name = String(flags?.power?.name ?? "").trim().toLowerCase(); return !!name && [...(use?.answersPowers ?? [])].some(n => String(n).trim().toLowerCase() === name); };
/** Whether an attack was made with a weapon no lightsaber turns aside (sound), and this is the use that would: Deflect. */
export const pastDeflect = (use, r) => (use?.repeatGroup === "block-deflect") && [...(use.answers ?? [])].includes("ranged") && !!r?.item && !!fromUuidSync(r.actor ?? "")?.items?.get(r.item)?.system.noDeflect;
/** Those a power's card was aimed at, by their uuid. */
const powerAimed = m => (m.flags?.[ID]?.power?.ctx?.targets ?? []).map(t => game.scenes.get(t.scene)?.tokens.get(t.token)?.actor?.uuid).filter(Boolean);

/** The latest attack a use answers: one on its maker or, where the use is for that, on a friend beside them. */
export function attackOn(actor, use = null) {
  const mine = tokenIn(actor), beside = uuid => besideFriend(actor, uuid);
  // (An attack on an area names nobody: it is on whoever has a line among those it caught.)
  const caught = r => !!mine && !!r?.card?.attack && (r.area ?? []).some(t => (t.token === mine.id) && (t.scene === mine.parent?.id));
  return game.messages.contents.slice(-25).toReversed().find(m => { const r = m.flags?.[ID]?.roll, v = r?.verdict;
    if ( pastDeflect(use, r) ) return false;
    if ( answersPower(use, m.flags?.[ID]) ) { const on = powerAimed(m); return on.includes(actor.uuid) || (!!use.guards && on.some(u => (u !== r?.actor) && beside(u))); }
    return ((v?.kind === "attack") && ((v.target === actor.uuid) || (use?.guards && (v.target !== r.actor) && beside(v.target)))) || caught(r); }) ?? null;
}
/** Whom that attack was made on, when it was not the one answering it. */
const guardedBy = (actor, message) => { const on = powerAimed(message), uuid = on.length ? (on.includes(actor.uuid) ? "" : on.find(u => (u !== message.flags[ID].roll.actor) && besideFriend(actor, u))) : message.flags[ID].roll.verdict?.target; return (!uuid || (uuid === actor.uuid)) ? null : fromUuidSync(uuid); };
/** By how much an attacker makes answering their attack harder. */
function harderBy(message, use) {
  const r = message.flags[ID].roll, m = fromUuidSync(r.actor)?.system?.modifiers;
  return (m?.totals?.["answer.dc"] ?? 0) + rollModifiers(m?.reminders ?? [], ["answer.dc"], r.group ?? "", { when: [...(r.when ?? []), ...(r.aimed ? ["aim"] : [])], tags: [use.name.toLowerCase(), use.key], weaponNames: r.weaponNames ?? [] }).bonus;
}

/** The turn now being played, as a key: what may be done once a turn is counted by it. */
export const turnNow = () => { const c = game.combat; return (c?.started) ? `${c.id}.${c.round}.${c.turn}` : ""; };

/** What does not fit about the creature a use is made on (its reach, its kind, its attitude), and a use made already this turn. */
function targetFacts(actor, use, them) {
  const out = [], asks = use.reach || use.targetKind || use.targetRule || use.attitudeAtLeast || use.inSight || use.needsHold;
  if ( asks && (!them || (them === actor)) ) out.push(U("noTarget"));
  else if ( asks ) {
    const a = tokenIn(actor), b = tokenIn(them);
    const apart = (a && b && (a.parent === b.parent)) ? squaresApart(placeOf(a), placeOf(b), a.parent.grid.size) : null;
    if ( use.reach && (apart !== null) && (apart > use.reach) ) out.push(U("beyondReach", { n: apart, reach: use.reach }));
    // In line of sight: no wall that blocks sight between the two.
    if ( use.inSight && (apart !== null) && a.object && b.object && CONFIG.Canvas.polygonBackends.sight.testCollision(a.object.center, b.object.center, { type: "sight", mode: "any" }) ) out.push(U("outOfSight", { name: them.name }));
    if ( use.needsHold && !(them.effects ?? []).some(e => e.flags?.[ID]?.hold?.by === actor.uuid) ) out.push(game.i18n.format("SAGA.Grapple.notHeld", { name: them.name, by: actor.name }));
    const t = them.system, droid = !!(t.hasDroidSystems || t.noConstitution);
    const beast = classKeys(them).includes("class:beast") || (!droid && ((t.abilities?.int?.value ?? 10) <= 2));
    const fits = { beast, droid, living: !droid && !t.noConstitution }[use.targetKind] ?? true;
    if ( !fits ) out.push(U("notKind", { name: them.name, kind: U(`targetKinds.${use.targetKind}`) }));
    // (Round 9, T) Only on a creature with a rule of its own (a droid of a make that leaves it open to this).
    if ( use.targetRule && !t.rules?.has?.(use.targetRule) ) out.push(U("notRule", { name: them.name, rule: game.i18n.localize(`SAGA.Rule.${use.targetRule}`) }));
    // (Said to the GM only: a player is not told how a creature stands toward them.)
    const order = SAGA.attitudes, need = order.indexOf(use.attitudeAtLeast), now = attitudeOf(them, actor), has = order.indexOf(now);
    if ( game.user.isGM && (need >= 0) && (has < need) ) out.push(U("attitudeLow", { name: them.name, attitude: game.i18n.localize(`SAGA.Attitude.${now}`), need: game.i18n.localize(`SAGA.Attitude.${use.attitudeAtLeast}`) }));
  }
  if ( use.oncePerTurn && turnNow() && (actor.getFlag(ID, `turnUse.${use.key}`) === turnNow()) ) out.push(U("usedThisTurn"));
  return out;
}

/** What a character lacks for a use: the items it needs, by name. */
/** Something a use needs, in words: "Rangefinder or Electrobinoculars". */
const needText = name => name.split("|").map(one => one.trim()).join(` ${U("or")} `);
/** What can be the thing a use needs: gear and what is built into a droid, never a talent or feat that is merely named after it. */
const THINGS = new Set(["equipment", "weapon", "armor", "upgrade", "droidSystem"]);
export function missingItems(actor, use) {
  // (What is used up by a use counts only while one is left.)
  const used = [...(use.consumes ?? [])].map(n => String(n).toLowerCase());
  const have = actor.items.filter(item => THINGS.has(item.type) && (!used.some(n => item.name.toLowerCase().includes(n)) || ((item.system.quantity ?? 1) > 0))).map(item => item.name.toLowerCase());
  // (Round 9, U) What a thing counts as (its `servesAs`): its holder's own, and the systems of the craft they are aboard. `servesOn`: only for
  // a use made on somebody with that status. One that stands for what is used up counts while its payload lasts.
  const onWhom = [...(game.user?.targets ?? [])][0]?.actor ?? null;
  for ( const item of [...actor.items, ...(((actor.type !== "vehicle") ? vehicleOf(actor) : null)?.items ?? [])] ) {
    if ( !(item.system.servesAs?.size > 0) || item.system.broken || item.flags?.[ID]?.out || (item.system.servesOn && !onWhom?.statuses?.has(item.system.servesOn)) ) continue;
    for ( const name of item.system.servesAs ) { const n = String(name).toLowerCase(); if ( !used.some(u => n.includes(u)) || !(item.system.ammoCapacity > 0) || (item.system.ammoLeft > 0) ) have.push(n); }
  }
  // ("Rangefinder | Electrobinoculars": either will do.)
  return [...(use.needs ?? [])].filter(name => !name.split("|").some(one => have.some(owned => owned.includes(one.trim().toLowerCase())))).map(needText);
}

/**
 * What the roll dialog shows and reads for a use.
 * @param {object} use
 * @param {object} [call]  The GM's request this answers: { id, dc, hidden }
 */
function useForDialog(actor, use, call = null, trained = false, them = null, skill = "", spent = () => false) {
  const missing = (use && !useChange(actor, use, "noNeeds")) ? missingItems(actor, use) : [];
  const change = what => use ? useChange(actor, use, what, (what === "sure") ? factsAbout(actor, them, { trained }) : (what === "halfTime") ? whereFacts(actor) : []) : 0;
  // (Round 9, T) Work on a creature that a line of its own makes quicker ("worked.halfTime", for these uses): half the time for one with the Skill Focus
  // the line names who is not of the kind it rules out. It is the same halving as the maker's own, never a second one.
  const theirHalf = !!use?.time && !!them && (them !== actor) && (them.system.modifiers?.reminders ?? []).some(r => { const line = them.items.get(r.item)?.system.modifiers?.[r.index];
    return (r.target === "worked.halfTime") && (r.value > 0) && (r.onlyFor ?? []).some(t => [use.key, String(use.name).toLowerCase()].includes(t)) && (!line?.makerFocus || !!actor.system.skills?.[line.makerFocus]?.focus) && (!line?.makerNot || ((actor.system.hasDroidSystems ? "droid" : "living") !== line.makerNot)); });
  const minutes = change("minutes"), spanNow = !use ? "" : minutes ? U("takesMinutes", { n: minutes }) : (use.time && (change("halfTime") || theirHalf)) ? U("halfTime", { time: use.time }) : use.time;
  // Rounds since it died, where the use is for the newly dead.
  const deadFor = (use?.deadWithin && them?.statuses?.has("dead") && Number.isFinite(them.system.downAt)) ? Math.max(0, Math.round((game.time.worldTime - them.system.downAt) / (CONFIG.time.roundTime || 6))) : null;
  const facts = use ? [spanNow, deadFor === null ? "" : U("deadFor", { n: deadFor, most: use.deadWithin + change("deadWithin") }), use.only, use.retry ? U("retry", { text: use.retry }) : "", ...missing.map(name => U("missing", { name }))].filter(Boolean) : [];
  // A DC the GM gave is the DC: the use's own tables are then not asked about.
  const given = call && (call.dc !== null) && (call.dc !== undefined);
  // A DC that comes from elsewhere: worked out from the creature it is made on, or the attack just made on the user.
  const lastAttack = (use?.dcFrom === "attack") ? attackOn(actor, use) : null, guarded = lastAttack ? guardedBy(actor, lastAttack) : null;
  // The hazards the creature carries that this use is for (those its effects end, or any), and the DC they name for this skill.
  const ends = use ? (use.effects ?? []).flatMap(e => [...(e.endsHazards ?? [])]) : [];
  const borne = (use?.dcFrom === "hazard" && them) ? them.effects.map(e => e.flags?.[ID]?.hazard).filter(h => h && (!ends.length || [...(h.system?.kinds ?? [])].some(kind => ends.includes(kind)))) : [];
  const hazardDc = Math.max(0, ...borne.flatMap(h => (h.system?.skills ?? []).filter(row => [...(use.skills ?? [])].includes(row.skill)).map(row => row.dc ?? 0)));
  const heldDc = (use?.dcFrom === "grapple") ? Math.max(0, ...actor.effects.map(e => e.flags?.[ID]?.hold).filter(h => h && (h.kind !== "grab")).map(h => h.check ?? 0)) : 0;
  const worked = (use?.dcFrom === "formula" && use.dcFormula) ? evalFormula(use.dcFormula, { ...formulaData({ system: actor.system, classes: actor.itemTypes?.class ?? [], talents: [] }),
    target: them ? { level: them.system.level, halfLevel: them.system.halfLevel, threshold: them.system.threshold?.total ?? 0, conMod: them.system.abilities?.con?.mod ?? 0, intMod: them.system.abilities?.int?.mod ?? 0,
      will: them.system.defenses?.will?.total ?? 0, reflex: them.system.defenses?.reflex?.total ?? 0, fortitude: them.system.defenses?.fortitude?.total ?? 0, darkSide: them.system.darkSide ?? 0 } : {} }) : null;
  // (Round 9, L) A DC that something of the creature or the craft it is made on sets for this check ("checkDc", for these uses or this skill): a row of its own, taken unless another is picked.
  const theirKeys = use ? [use.key, use.name, ...(use.tags ?? []), skill].map(t => String(t).toLowerCase()) : [];
  const theirDcs = (use && !given && (worked === null) && them && (them !== actor)) ? (((them.type === "vehicle") ? them.system.craftModifiers : them.system.modifiers)?.reminders ?? []).filter(r => (r.target === "checkDc") && (r.value > 0) && (r.onlyFor ?? []).some(t => theirKeys.includes(t))).map(r => ({ label: `${them.name}, ${r.source}${r.condition ? `: ${r.condition}` : ""}`, dc: r.value, auto: "always" })) : [];
  const dcRows = (use && !given && (worked === null)) ? [...(use.dcs ?? []), ...theirDcs] : [];
  // A row that holds by itself is not asked about: it counts, or it is left out.
  // (A bonus for each Force Point of whoever is looked for is one more line, its number read off them where they are targeted.)
  const freeSquares = use ? change("squaresFree") : 0, perPoint = use ? change("perForcePoint") : 0;
  if ( perPoint ) use = { ...use, adjust: [...(use.adjust ?? []), { label: U("quarryForce"), value: perPoint, to: "check", counted: true, auto: "targetForce" }] };
  const every = use ? (use.adjust ?? []).map((a, i) => { const n = a.counted ? countNow(a.auto, actor, them, freeSquares) : null; return { ...a, i, holds: a.counted ? ((n === false) ? false : null) : autoHolds(a.auto, actor, them), count: n || 0 }; }).filter(a => !(given && a.to === "dc") && !((a.value < 0) && (a.to !== "dc") && (change("noAdjust") || ((a.auto === "self") && change("noSelf"))))) : [];
  const adjust = every.filter(a => a.holds === null), sure = every.filter(a => a.holds === true);
  const rowNow = dcRows.findIndex(r => autoHolds(r.auto, actor, them) === true);
  // A difficulty that is the GM's to name is the GM's to type: a player rolls and the GM judges it, or asks for the check with its DC.
  // (Asked for with what it is set against, a fight opening: the window that asked judges it, and no difficulty is named or typed.)
  const gmNames = !!use && (use.against === "gm") && !given && !game.user.isGM && !call?.against;
  // The damage just taken, where that is the DC.
  const hurtDc = (use?.dcFrom === "damage") ? lastHurt(actor) : 0;
  // Climbing where gravity is not the usual; and a jump's running start, known from the turn's movement in a fight (null: its maker says).
  const gravity = (use?.gravityClimb && ["low", "high"].includes(gravityAt(actor))) ? gravityAt(actor) : "";
  const leaps = (use?.leapPer > 0), ranUp = !leaps ? true : (!(use.leapRunUp > 0) || (change("runUp") === 1)) ? true : (() => { const t = turnContext(actor); return t ? (t.moved >= use.leapRunUp) : null; })();
  let lastLeap = null, lastCuts = "", lastRow = null;
  const asksDc = use && !given && (worked === null) && !gmNames && !call?.against && (["dc", "gm"].includes(use.against) || (use.dcFrom === "attack"));
  const offered = lastAttack ? lastAttack.flags[ID].roll.total + harderBy(lastAttack, use) : hurtDc ? hurtDc : hazardDc ? hazardDc : heldDc ? heldDc : (!dcRows.length && use?.dc) ? use.dc : "";
  const signed = n => `${n >= 0 ? "+" : "−"}${Math.abs(n)}`;
  if ( guarded ) facts.push(U(actor.system.rules?.has("shieldsAllies") ? "forAlly" : "forAllyForce", { name: guarded.name }));
  // Whom it is made on, where the use says: what does not fit is said, not refused.
  if ( use ) facts.push(...targetFacts(actor, use, them));
  // (Round 9, L) What something of theirs makes of a jump: a running start they need not take, squares added to what is cleared.
  const runUp = use ? change("runUp") : 0, farther = use ? change("squares") : 0;
  if ( runUp ) facts.push(U((runUp > 1) ? "runUpWithin" : "runUp", { n: runUp }));
  if ( farther ) facts.push(U("squaresMore", { n: farther }));
  if ( freeSquares ) facts.push(U("squaresFree", { n: freeSquares }));
  const rounds = use?.roundsFree ? Math.floor(evalFormula(use.roundsFree, formulaData({ system: actor.system, classes: actor.itemTypes?.class ?? [], talents: [] })) * (1 + (actor.system.modifiers?.totals?.["breath.times"] ?? 0))) : 0;
  if ( rounds > 0 ) facts.push(U("roundsNoCheck", { n: rounds }));
  // Used before since the character's last turn began: each time costs the next one.
  const times = use ? repeats(actor, use).times : 0, repeated = times ? Math.min(0, use.repeatPenalty + useChange(actor, use, "repeat")) * times : 0;
  if ( repeated ) facts.push(U("repeatedFact", { penalty: signed(repeated), times }));
  if ( worked !== null ) facts.push(U("dcIs", { dc: worked }));
  if ( gmNames ) facts.push(U("gmNames"));
  if ( call?.against ) facts.push(call.against.charAt(0).toUpperCase() + call.against.slice(1));
  if ( gravity ) facts.push(U(`gravity.${gravity}`));
  if ( leaps && (use.leapRunUp > 0) && (ranUp !== null) ) facts.push(U(ranUp ? "runUpYes" : "runUpNo", { n: use.leapRunUp }));
  if ( hazardDc ) facts.push(U("dcHazard", { names: borne.map(h => h.name).join(", "), dc: hazardDc }));
  for ( const a of sure ) facts.push(`${signed(a.value)}${a.to === "dc" ? ` ${U((use?.against === "defense") ? "toDefense" : "toDc")}` : ""} ${a.label}`);
  // What the character has that lets this use take another action (a talent, a technique). Many of them
  // hold only in some case, so it is a choice; the one made last time is offered first.
  const about = factsAbout(actor, them, { trained });
  // (A line with nothing else to decide carries the use among its circumstances: see collectModifiers.)
  const useTag = use ? `use:${use.key}` : "";
  const others = use ? (actor.system.modifiers?.reminders ?? []).filter(r => ((r.skillUse === useTag) || (r.when ?? []).includes(useTag)) && r.action && !r.kind && (r.action !== use.action) && (!r.onlyFor?.length || r.onlyFor.includes(skill.toLowerCase())) && (r.when ?? []).every(k => (k === useTag) || about.includes(k)) && !(r.unless ?? []).some(k => about.includes(k))) : [];
  // One use a creature a day of doing it that way: not on one it was done to today.
  const doneTo = r => `onTarget.${r.item}-${r.index}.${String(them?.uuid ?? "").replaceAll(".", "_")}`;
  for ( let i = others.length - 1; i >= 0; i-- ) if ( others[i].perTarget && them && (game.time.worldTime < (actor.getFlag(ID, doneTo(others[i])) ?? -Infinity) + 86400) ) others.splice(i, 1);
  // Anything done with the skill as a standard action, in another way (one that stands in the action's place).
  if ( use?.action === "standard" ) others.push(...(actor.system.modifiers?.reminders ?? []).filter(r => r.replaces && r.action && (r.action !== "standard") && !r.kind && !r.skillUse && [`skill.${skill}`, "skill.all"].includes(r.target)
    && (!r.onlyFor?.length || r.onlyFor.includes(skill.toLowerCase())) && (r.when ?? []).every(k => about.includes(k)) && !spent(actor, r)));
  // Helping somebody beside one who makes help easy to give.
  const eager = (use && them && about.includes("adjacent") && [...(use.tags ?? [])].includes("aid")) ? (them.system.modifiers?.reminders ?? []).find(r => (r.target === "aid.swift") && (!r.onlyFor?.length || r.onlyFor.includes(skill.toLowerCase()))) : null;
  if ( eager ) others.push({ source: `${them.name}, ${eager.source}`, action: "swift", actionTimes: 1, condition: "" });
  // One step quicker, for anything done with the skill; what takes no action of the turn, in half its time at a penalty.
  if ( use ) for ( const r of (actor.system.modifiers?.reminders ?? []).filter(x => (x.kind === "quicker") && ((x.target === `skill.${skill}`) || (x.target === "skill.all"))) ) {
    const n = use.actionTimes ?? 1, step = (use.action === "swift") ? ((n > 1) ? { action: "swift", actionTimes: n - 1 } : null) : { fullRound: { action: "standard" }, standard: { action: "move" }, move: { action: "swift" } }[use.action] ?? null;
    // (Half the time at a penalty only where the line names the penalty: one that says nothing of longer tasks leaves them alone.)
    if ( step ) others.push({ ...r, actionTimes: 1, ...step }); else if ( !use.action && use.time && (r.value < 0) ) others.push({ ...r, action: "", hurried: r.value });
  }
  // One that may be done only so often, and has been: shown, and not to be taken.
  const off = others.map(r => !!(r.per && spent(actor, r)));
  if ( use?.costsForce ) facts.push(U("costsForce"));
  // One who makes it easier for a friend to do it on them; and more creatures at once, for a Force Point.
  const heard = !!use && !!them && (them !== actor) && !about.includes("unwilling") && (useChange(them, use, "dcHalfFor") > 0);
  const wider = use ? (actor.system.modifiers?.reminders ?? []).filter(r => (r.target === "use.several") && (r.value > 1) && (r.when ?? []).every(k => (k === `use:${use.key}`) || about.includes(k))).sort((a, b) => b.value - a.value)[0] : null;
  let widened = false;
  const tagOf = r => `${r.source}|${r.action}`;
  const last = use ? actor.getFlag(ID, `useActions.${use.key}`) : null;
  // (Never chosen yet: the quickest there is, of those that cost the check nothing.)
  const speed = key => ["reaction", "free", "swift", "move", "standard", "fullRound"].indexOf(key), quick = others.map((r, i) => i).filter(i => !off[i] && !others[i].hurried && !others[i].per && !others[i].perTarget && !(others[i].value < 0) && (speed(others[i].action) >= 0) && (speed(others[i].action) < speed(use?.action))).sort((a, b) => speed(others[a].action) - speed(others[b].action));
  const usual = (last === null || last === undefined) ? (quick[0] ?? -1) : Math.max(-1, others.findIndex((r, i) => (tagOf(r) === last) && !r.per && !r.perTarget && !off[i]));
  let took = others[usual] ?? null;
  // Its penalties halved for a swift action.
  const halves = !!use && !!change("halfAdjust") && [...adjust, ...sure].some(a => (a.value < 0) && (a.to !== "dc"));
  // (One used up is never the one taken, whatever the window sent.)
  const pickedWay = picked => { const i = (picked?.["use.action"] === undefined) ? usual : Number(picked["use.action"]); return off[i] ? -1 : i; };
  const actionOf = picked => others[pickedWay(picked)]?.action ?? use?.action ?? "";
  const actionName = key => key ? game.i18n.localize(`SAGA.Action.${key}`) : U("noAction");
  // (With nothing to say or to choose there is no such part of the window.)
  const inner = !use ? "" : `${others.length ? `<div class="cover-line"><span class="who">${U("takes")}</span><select name="use.action"><option value="-1">${escape(U("usualAction", { action: actionName(use.action) }))}</option>
      ${others.map((r, i) => `<option value="${i}"${i === usual ? " selected" : ""}${off[i] ? " disabled" : ""}>${escape(`${r.hurried ? U("hurried", { penalty: signed(r.hurried) })   : `${(r.actionTimes > 1) ? `${r.actionTimes} x ` : ""}${actionName(r.action)}`}: ${r.source}${(r.condition && (r.condition.length < 60)) ? ` (${r.condition})` : ""}${off[i] ? ` (${game.i18n.localize(`SAGA.Check.used.${r.span || "encounter"}`)})` : ""}`)}</option>`).join("")}</select></div>` : ""}
    ${facts.length ? `<p class="hint">${facts.map(escape).join(" · ")}</p>` : ""}
    ${dcRows.length ? `<div class="cover-line wide"><span class="who">${U("difficulty")}</span><select name="use.row">${use.dc ? `<option value="">${escape(U("usual", { dc: use.dc }))}</option>` : ""}
      ${dcRows.map((r, i) => `<option value="${i}"${i === rowNow ? " selected" : ""}>${escape(r.label)} (${r.dc})</option>`).join("")}</select></div>` : ""}
    ${asksDc ? `<div class="cover-line"><span class="who">${U((use.dcFrom === "attack") ? "attackRoll" : dcRows.length ? "otherDc" : "dc")}</span><input type="number" name="use.typed" value="${offered}" step="1"></div>` : ""}
    ${(use.dcPer > 0) ? `<div class="cover-line"><span class="who">${escape(use.dcPerLabel || U("dc"))} (+${use.dcPer})</span><input type="number" name="use.count" value="0" min="0" step="1"></div>` : ""}
    ${adjust.map(a => a.counted ? `<div class="cover-line"><span class="who">${signed(a.value)} ${escape(a.to === "dc" ? U((use?.against === "defense") ? "toDefense" : "toDc") : "")} ${escape(a.label)}</span><input type="number" name="use.adjust.${a.i}" value="${a.count}"${(a.auto === "targetInt") ? "" : " min=\"0\""} step="1"></div>` : `<label class="saga-tick"><input type="checkbox" name="use.adjust.${a.i}"><span>${signed(a.value)} ${escape(a.to === "dc" ? U((use?.against === "defense") ? "toDefense" : "toDc") : "")} ${escape(a.label)}</span></label>`).join("")}
    ${(leaps && (ranUp === null)) ? `<label class="saga-tick"><input type="checkbox" name="use.runUp" checked><span>${escape(U("leapStart", { n: use.leapRunUp }))}</span></label>` : ""}
    ${(leaps && use.leapPole) ? `<label class="saga-tick"><input type="checkbox" name="use.pole"><span>${escape(U("pole"))}</span></label>` : ""}
    ${halves ? `<label class="saga-tick"><input type="checkbox" name="use.halved"><span>${escape(U("halved"))}</span></label>` : ""}
    ${wider ? `<label class="saga-tick"><input type="checkbox" name="use.several"><span>${escape(U(wider.costsForce ? "severalForce" : "several", { n: wider.value, source: wider.source }))}</span></label>` : ""}
    ${(use.against === "opposed") ? `<p class="hint">${escape(U("opposed", { what: use.opposed }))}</p>` : ""}`;
  const html = inner.trim() ? `<fieldset class="saga-use"><legend>${escape(use.name)} ${actionIcon(use.action)}</legend>${inner}</fieldset>` : "";
  // Results that come easier to some: the row's own number is lower for them.
  const tiers = (use?.tiers ?? []).map(t => (t.covered && use) ? { ...t, dc: t.dc - change("coverTier") } : t);
  return {
    key: use?.key ?? "", given: !!given, opposed: (use?.against === "opposed") || !!call?.opposes, took: () => took, widened: () => widened, leap: () => lastLeap, cuts: () => lastCuts, row: () => lastRow,
    // (Done that way to this creature today.)
    done: async () => { if ( took?.perTarget && them && actor.isOwner ) await actor.setFlag(ID, doneTo(took), game.time.worldTime); },
    when: [...(use ? [`use:${use.key}`] : []), ...about], action: actionOf(null), actionOf, actionTimes: use?.actionTimes ?? 1,
    // Paid as the check is made, by whatever gives the use (a dark side site may pay for a dark side talent).
    costsForce: !!use?.costsForce, payer: use?.costsForce ? (actor.items.find(i => i.system.grantsUses?.has?.(use.key) ?? [...(i.system.grantsUses ?? [])].includes(use.key)) ?? null) : null,
    optionOf: picked => others[pickedWay(picked)] ?? null,
    // What modifiers may ask for by name: the use, any tags it has, and the kinds of effect it is ("fear").
    tags: use ? [use.name, use.key, ...(use.tags ?? []), ...(use.effectKinds ?? [])] : [],
    // The choice is kept for next time.
    remember: async picked => {
      if ( picked?.["use.action"] !== undefined ) took = others[pickedWay(picked)] ?? null;
      if ( wider && picked?.["use.several"] && (!wider.costsForce || (await (await import("./forcepoints.mjs")).spendForcePoint(actor, { item: actor.items.get(wider.item) }))) ) widened = !!(await (await import("./force.mjs")).chooseTargets(actor, { name: use.name }, { most: wider.value }));
      if ( picked?.["use.halved"] ) await (await import("./turn.mjs")).takeAction(actor, "swift", { what: use.name });
      if ( !use || !others.length || (picked?.["use.action"] === undefined) || !actor.isOwner ) return null;
      const tag = others[Number(picked["use.action"])] ? tagOf(others[Number(picked["use.action"])]) : "";
      return (tag !== last) ? actor.setFlag(ID, `useActions.${use.key}`, tag) : null;
    }, take10: use ? use.take10 !== false : true, take20: use ? (use.take20 !== false) && !change("noTake20") : true,
    // (Set against no defense, false: a check whose DC was given with it, and a use that does not say it is against one. An opposed use whose
    // other side no skill answers may still be against a defense, in some cases: null leaves it to what is usual for the skill, and to its maker.)
    versus: (use?.against === "defense") ? use.defense : (given || call?.against || (use && !((use.against === "opposed") && !use.opposedSkill && use.versusToo))) ? false : null, notice: !call?.against && (use ? !!use.seesTarget : !given), kinds: use ? [...(use.effectKinds ?? [])] : [], html, call: call?.id ?? null,
    resolve: (picked = {}) => {
      const counts = Object.fromEntries(adjust.filter(a => a.counted).map(a => { const n = Math.trunc(Number(picked[`use.adjust.${a.i}`] ?? a.count)) || 0; return [a.i, (a.auto === "targetInt") ? n : Math.max(0, n)]; }));
      const ticked = [...adjust.filter(a => a.counted ? counts[a.i] : picked[`use.adjust.${a.i}`]).map(a => a.i), ...sure.map(a => a.i)];
      const d = use ? useDifficulty(theirDcs.length ? { ...use, dcs: dcRows } : use, { row: (worked !== null) ? "" : (picked["use.row"] ?? ((rowNow >= 0) ? String(rowNow) : "")), typed: (worked !== null) ? worked : (picked["use.typed"] ?? (asksDc ? offered : "")), adjust: ticked, counts }) : { dc: null, label: "", check: [] };
      // (A check asked for with its DC may say which line of the table it is: a detonator set, a charge disarmed.)
      const rowOf = (given && call.job) ? ((use?.dcs ?? []).find(r => r.auto === `job:${call.job}`) ?? null) : given ? null : (dcRows[(row => (row === "") ? -1 : Number(row))(picked["use.row"] ?? ((rowNow >= 0) ? String(rowNow) : ""))] ?? null);
      lastRow = rowOf ? { says: rowOf.says ?? "", fails: rowOf.fails ?? [] } : null;
      lastCuts = (dcRows[(row => (row === "") ? -1 : Number(row))(picked["use.row"] ?? ((rowNow >= 0) ? String(rowNow) : ""))] ?? use)?.cuts ?? "";
      // (Round 9, U: a DC that rises with a number given as it is rolled.)
      if ( (use?.dcPer > 0) && (d.dc !== null) ) d.dc += use.dcPer * Math.max(0, Math.floor(Number(picked["use.count"]) || 0));
      // (... and a DC that is itself a roll, made now: a device's own check.)
      if ( use?.dcRoll && !given ) { const theirs = rolledDc(use.dcRoll); if ( theirs !== null ) { d.dc = theirs; d.label = `${use.dcRoll}: ${theirs}`; } }
      // The GM's DC stands; one they kept to themselves is not put on the card.
      const hurry = others[pickedWay(picked)];
      // What the creature it is made on makes of it.
      const tags = use ? [use.name, use.key, ...(use.tags ?? [])].map(t => String(t).toLowerCase()) : [];
      // (It may ask for a skill, or for a line of the use's table.)
      const its = (them?.type === "vehicle") ? them.system.craftModifiers : them?.system.modifiers, theirs = (them && (them !== actor)) ? rollModifiers(its?.reminders ?? [], ["checked"], "", { tags: [...tags, String(skill).toLowerCase(), String(d.label ?? "").toLowerCase()], when: [...(use ? [`use:${use.key}`] : []), ...classKeys(actor)] }) : { bonus: 0, notes: [] };
      const onThem = theirs.bonus + ((them && (them !== actor)) ? (its?.totals?.checked ?? 0) : 0);
      const eased = (use && !given && (d.dc !== null)) ? useChange(actor, use, "dc") : 0;
      if ( eased ) d.dc += eased;
      if ( use && !given && (d.dc !== null) && (change("dcHalf") || heard) ) d.dc = Math.floor(d.dc / 2);
      if ( gravity && !given && (d.dc !== null) ) d.dc = gravityDc(d.dc, gravity);
      if ( leaps ) lastLeap = { per: use.leapPer, start: (ranUp === null) ? (picked["use.runUp"] !== false) : ranUp, pole: !!use.leapPole && !!picked["use.pole"], onMap: !!use.leapOnMap, more: farther || 0, within: (runUp > 1) ? runUp : 0 };
      if ( picked["use.halved"] ) for ( const c of d.check ) if ( c.value < 0 ) c.value = Math.min(-1, Math.ceil(c.value / 2));
      const dc = given ? (call.hidden ? null : call.dc) : d.dc;
      const judged = given ? call.dc : d.dc;
      // Set against a defense, it has no DC of its own: what raises the DC raises that defense for this check.
      const harder = (use?.against === "defense") ? ticked.map(i => { const a = (use.adjust ?? [])[Number(i)]; return a?.counted ? { ...a, value: a.value * counts[i], label: `${a.label} (${counts[i]})` } : a; }).filter(a => a && (a.to === "dc") && a.value) : [];
      return {
        versusMore: harder.reduce((sum, a) => sum + a.value, 0),
        fixed: [...d.check, ...(hurry?.hurried ? [{ value: hurry.hurried, label: hurry.source }] : []), ...(onThem ? [{ value: onThem, label: them.name }] : []), ...(repeated ? [{ value: repeated, label: U("repeated", { times }) }] : [])], notes: [...(use?.against === "opposed" ? [U("opposed", { what: use.opposed })] : []), ...missing.map(name => U("missing", { name })), ...harder.map(a => `${signed(a.value)} ${U("toDefense")} ${a.label}`)],
        // (Help that cannot fail counts whatever was rolled.)
        dc: (dc === null) ? null : { value: dc, label: given ? "" : d.label, sure: !!change("sure") || !!use && [...(use.tags ?? [])].includes("aid") && ((actor.system.modifiers?.totals?.["aid.sure"] ?? 0) > 0 || helpedSurely(them, skill)) },
        outcome: use ? total => useOutcome({ ...use, tiers }, change("sure") ? Math.max(total, Math.min(...tiers.map(t => t.dc), Infinity) === Infinity ? (judged ?? total) : Math.min(...tiers.map(t => t.dc))) : total, (given && call.hidden) ? null : judged, rowOf, change("failBy")) : null,
        // What succeeding switches on for a while.
        gains: (use && ([...(use.successRules ?? [])].length || tiers.some(t => [...(t.rules ?? [])].length)))
          ? { name: use.name, text: use.success ?? "", least: (change("sure") && tiers.length) ? Math.min(...tiers.map(t => t.dc)) : 0, dc: judged ?? null, rules: [...(use.successRules ?? [])], trained: !!trained,
            tiers: tiers.filter(t => [...(t.rules ?? [])].length).map(t => ({ dc: t.dc, text: t.text, rules: [...t.rules], trained: !!t.trained })) } : null
      };
    }
  };
}

/** Whether a use for the newly dead comes too late. */
function tooLateFor(actor, use, aimed) {
  const them = use.deadWithin ? aimed.find(t => t.actor.statuses.has("dead") && Number.isFinite(t.actor.system.downAt))?.actor : null;
  if ( !them ) return "";
  const n = Math.round((game.time.worldTime - them.system.downAt) / (CONFIG.time.roundTime || 6)), most = use.deadWithin + useChange(actor, use, "deadWithin");
  return (n > most) ? U("deadTooLong", { name: them.name, n, most }) : "";
}

/**
 * An ability check that a skill may stand in for, where that skill is the better of the two: which is asked.
 * @returns {Promise<ChatMessage|null|undefined>} undefined: the ability itself is to be rolled; null: called off
 */
export async function rollStandIn(actor, key, { flavor = "", use = undefined } = {}) {
  const s = actor.system, k = key.slice(8), own = s.abilities[k].mod + s.conditionPenalty + (s.modifiers.totals[key] ?? 0), { isSpent: spent, markUsed } = await import("./effects.mjs");
  const way = (s.useStandIns ?? []).filter(x => (x.skill === key) && s.skills[x.from] && !spent(actor, x) && (s.skills[x.from].total > own)).sort((a, b) => s.skills[b.from].total - s.skills[a.from].total)[0];
  if ( !way ) return undefined;
  const signed = n => `${n < 0 ? "\u2212" : "+"}${Math.abs(n)}`, skill = game.i18n.localize(`SAGA.Skill.${way.from}`), ability = game.i18n.localize(SAGA.abilities[k]);
  const which = await foundry.applications.api.DialogV2.wait({ window: { title: way.source }, classes: ["saga", "saga-roll-window"], rejectClose: false, content: "",
    buttons: [{ action: "usual", label: `${ability} ${signed(own)}`, default: true }, { action: "rare", label: `${skill} ${signed(s.skills[way.from].total)} (${way.source})` }] });
  if ( which !== "rare" ) return which ? undefined : null;
  const { promptCheck } = await import("./rolls.mjs");
  const message = await promptCheck(actor, { mod: s.skills[way.from].total, flavor: flavor || `${way.source}: ${skill} (${game.i18n.format("SAGA.Roll.AbilityCheck", { ability })})`, targets: [`skill.${way.from}`, "skill.all"], untrained: !s.skills[way.from].trained, use });
  if ( message ) await markUsed(actor, [way]);
  return message ?? null;
}

/** How often a use that grows harder with repetition was used since the character's last turn began. Counted in a fight only. */
function repeats(actor, use) {
  const group = use?.repeatPenalty ? (use.repeatGroup || use.key) : "";
  const counts = !!(group && game.combat?.started && game.combat.getCombatantsByActor(actor).length);
  return { group, counts, times: counts ? (actor.getFlag(ID, `repeats.${group}`) ?? 0) : 0 };
}

/**
 * Roll a skill for one of its uses, or plainly.
 * @param {Actor} actor
 * @param {string} skill
 * @param {object|null} use        The use, or null for a plain check
 * @param {object} o
 * @param {Function} o.prompt      promptCheck
 * @param {boolean} [o.fast]
 * @param {object} [o.call]        The GM's request this answers
 * @param {object} [o.cutOn]       The line of a hazard's card it is made in answer to: { message, line }
 * @param {boolean} [o.paid]       Given by something whose own use was counted already: the giver's limit is not looked at again
 */
export async function rollUse(actor, skill, use, { prompt, fast = false, call = null, on = null, paid = false, cutOn = null } = {}) {
  if ( (skill === "useTheForce") && !(await import("./creatures.mjs")).mayUseForce(actor, use?.key) ) return;
  // Something of theirs rules the skill out (a quirk, a species): a player is refused, the GM is told and may go on.
  const never = barredBy(actor.system.modifiers?.reminders, skill, use ? [use.name, use.key, ...(use.tags ?? [])] : []);
  if ( never ) { ui.notifications.warn(U("barredSkill", { name: actor.name, skill: game.i18n.localize(`SAGA.Skill.${skill}`), source: never.source })); if ( !game.user.isGM ) return; }
  const s = actor.system.skills[skill];
  // Another skill rolled in this one's place (a talent's doing): the check is that skill's, with all that is its own.
  // One that stands in for a single use is looked at here, and taken when it is the better of the two.
  const wide = (use?.against === "defense") ? useChange(actor, use, "cone") : 0, me = actor.token ?? actor.getActiveTokens?.(false, true)[0];
  if ( wide && me && canvas?.ready && (await foundry.applications.api.DialogV2.confirm({ window: { title: use.name }, rejectClose: false, content: `<p>${escape(U("coneAsk", { n: wide }))}</p>` })) ) {
    const { placeArea } = await import("./placement.mjs"), { inArea } = await import("./area.mjs"), area = await placeArea({ kind: "cone", radius: wide, token: me, hint: game.i18n.localize("SAGA.Area.pick.cone") });
    if ( !area ) return;
    for ( const t of [...game.user.targets] ) t.setTarget(false, { releaseOthers: false });
    for ( const t of canvas.tokens.placeables ) if ( t.actor && (t.document !== me) && !t.document.hidden && (t.document.disposition !== me.disposition) && inArea(placeOf(t.document), area, canvas.grid.size) ) t.setTarget(true, { releaseOthers: false });
  }
  // Made on every enemy within its reach at once: they are targeted now.
  if ( use?.everyEnemy && me && canvas?.ready ) {
    const { nearTo } = await import("./triggers.mjs"), clear = t => !CONFIG.Canvas.polygonBackends.sight.testCollision(me.object.center, t.object.center, { type: "sight", mode: "any" });
    // (Of a use that works on the eyes and the ears: whoever has either to notice it with.)
    const seen = t => (!use.inSight || clear(t)) && (!use.perceivesUser || perceives({ clear: clear(t), blind: !!t.actor.statuses?.has("blind"), deaf: !!t.actor.statuses?.has("deaf") }));
    const foes = nearTo(actor, use.reach || 999, "enemies").map(t => t.document ?? t).filter(t => t.object && !t.hidden && seen(t));
    for ( const t of [...game.user.targets] ) t.setTarget(false, { releaseOthers: false });
    for ( const t of foes ) t.object.setTarget(true, { releaseOthers: false });
    if ( !foes.length ) return ui.notifications.warn(U("noEnemies", { name: use.name }));
  }
  let aimed = [...(game.user.targets ?? [])].filter(token => token.actor);
  // Help with a friend's attack on the creature targeted (Clone Wars Campaign Guide, Perception: Long-Range Spotter): the friend is picked on
  // the map, as for help from the attack window; what the result gives goes on that friend and counts against that creature alone. How far
  // it must be from both is measured: a player is refused, the GM told.
  let spotted = null;
  if ( use?.aidsAttackOn && !on ) {
    spotted = aimed.find(t => t.actor !== actor) ?? null;
    if ( !spotted ) return ui.notifications.warn(U("spotNeedsTarget", { name: use.name }));
    const { pickTarget } = await import("./effects.mjs"), friend = await pickTarget(actor, game.i18n.localize("SAGA.Situation.helpWhom"));
    if ( !friend?.actor || (friend.actor === spotted.actor) ) return;
    const sd = spotted.document ?? spotted, far = t => (t && (t.parent === sd.parent)) ? squaresApart(placeOf(t), placeOf(sd), sd.parent.grid.size) : null;
    const near = (use.apartAtLeast > 0) ? [me, friend.document ?? friend].map(far).filter(n => (n !== null) && (n < use.apartAtLeast)) : [];
    if ( near.length ) { ui.notifications.warn(U("spotTooNear", { name: spotted.name, n: use.apartAtLeast, at: Math.min(...near) })); if ( !game.user.isGM ) return; }
    // The friend must hear and understand its user: of a craft, anybody aboard. (A craft with nobody on record aboard: nothing is known.)
    if ( use.mustHear ) {
      const { unheard } = await import("./languages.mjs"), { comlinkOf, comlinkHolds } = await import("./effects.mjs"), { listenersOf } = await import("./triggers.mjs");
      const fd = friend.document ?? friend, crew = listenersOf(fd).filter(a => a !== actor), together = !me || (me.parent === fd.parent), said = { tongues: actor.system.tongues, mute: !!actor.statuses?.has("silence") };
      const why = crew.map(a => ({ name: a.name, why: unheard(said, { tongues: a.system.tongues, deaf: !!a.statuses?.has("deaf") }, { together, linked: comlinkHolds(comlinkOf(actor), comlinkOf(a)) }) }));
      if ( why.length && why.every(w => w.why) ) { ui.notifications.warn(U(`unheard.${why[0].why}`, { name: actor.name, ally: why[0].name })); if ( !game.user.isGM ) return; }
    }
    aimed = [friend];
  }
  // Made on the pool of its user's command station: every droid of the pool that stands on a map (droid.mjs poolFor).
  if ( use?.onPool && !on ) {
    const pool = await (await import("./droid.mjs")).poolFor(actor);
    if ( pool === null ) return;
    aimed = pool.map(a => tokenIn(a)).filter(Boolean).map(doc => ({ actor: doc.actor, id: doc.id, document: doc, name: doc.name }));
    if ( !aimed.length ) { ui.notifications.warn(U("noPool", { name: use.name })); if ( !game.user.isGM ) return; }
  }
  // (Whether somebody asked for this check: the GM, or a rule that has it made.)
  const called = !!call;
  // Made on a free-standing object (a machine to disable, a thing to repair): what it is set against is the object's own (freeobjects.mjs).
  if ( use && !call ) call = (await import("./freeobjects.mjs")).callFor(use, aimed);
  // Whom it is made on: the creature targeted, or the one the sheet it was rolled from belongs to.
  const them = on ?? aimed[0]?.actor ?? null;
  const facts = factsAbout(actor, them, s), { isSpent: optionSpent, markUsed, itemSpent, spendItemUse } = await import("./effects.mjs");
  // (What a skill comes to for this use: its modifier, and whatever of the character's counts by itself on this use of it.)
  const useTags = use ? [use.name, use.key, ...(use.tags ?? [])].map(t => String(t).toLowerCase()) : [];
  const worth = key => actor.system.skills[key].total + (use ? rollModifiers(actor.system.modifiers?.reminders ?? [], [`skill.${key}`], "", { when: [`use:${use.key}`, ...facts], tags: useTags, skipPlain: true }).bonus : 0);
  const options = (actor.system.useStandIns ?? []).filter(x => (x.skill === skill) && (!x.use || (x.use === use?.key)) && !actor.system.plainSkills?.has(skill) && actor.system.skills[x.from]
    && (!x.untrained || !s.trained) && x.when.every(k => facts.includes(k)) && !x.unless.some(k => facts.includes(k)) && (worth(x.from) > worth(skill)))
    .sort((a, b) => worth(b.from) - worth(a.from));
  const onlyWay = options.find(x => !x.per && !x.asks) ?? null, only = onlyWay?.from ?? null;
  // One that may be done only so often is its player's to take.
  const rare = options.find(x => (x.per || x.asks) && !optionSpent(actor, x) && (worth(x.from) > worth(only ?? skill)));
  let rolled = only ?? (s.via ?? skill);
  // (Whether only the modifier is the other skill's, the check staying one of this skill: the stand-in's own line says.)
  let keeps = onlyWay ? !!onlyWay.keeps : !!(s.via && s.viaKeeps);
  if ( rare && !fast ) {
    const said = key => `${game.i18n.localize(`SAGA.Skill.${key}`)} ${actor.system.skills[key].total >= 0 ? "+" : "\u2212"}${Math.abs(actor.system.skills[key].total)}`;
    const which = await foundry.applications.api.DialogV2.wait({ window: { title: rare.source }, classes: ["saga", "saga-roll-window"], rejectClose: false, content: "",
      buttons: [{ action: "usual", label: said(rolled), default: true }, { action: "rare", label: `${said(rare.from)} (${rare.source})` }] });
    if ( !which ) return;
    if ( which === "rare" ) { rolled = rare.from; keeps = !!rare.keeps; await markUsed(actor, [rare]); }
  }
  // A living craft is healed, not repaired: whatever would give it hit points back by Mechanics is a Treat Injury check.
  if ( (skill === "mechanics") && (them?.type === "vehicle") && (use?.effects ?? []).some(e => e.heal && (e.applies !== "self")) && (await import("./templates.mjs")).hasRule?.(them, "livingCraft") ) { rolled = "treatInjury"; keeps = false; ui.notifications.info(U("healsCraft", { name: them.name })); }
  const by = actor.system.skills[rolled];
  // Trained only, unless something gives the character this very use (a species that has it without training).
  // (Rolled as a skill of theirs that stands in for it, it is that skill's training that counts.)
  const knows = rolled.startsWith("knowledge") && actor.system.rules?.has("untrainedKnowledge");
  // One untrained may be let in by something of theirs: whenever they like, or so often and then only when they say so.
  const barred = !!use?.trained && !by.trained && !knows && !grantedKeys(actor).has(use.key), ways = untrainedWays(actor, rolled, optionSpent);
  let lent = null;
  if ( barred && !ways.some(r => !r.per) || !fast && !by.trained && ways.some(r => r.per && r.value) ) {
    const way = ways.find(r => r.per && (barred || r.value));
    if ( !way ) return ui.notifications.warn(U("trainedOnly", { name: use.name }));
    const which = await foundry.applications.api.DialogV2.wait({ window: { title: way.source }, classes: ["saga", "saga-roll-window"], rejectClose: false, content: barred ? `<p>${escape(U("untrainedAsk", { name: use.name }))}</p>` : "",
      buttons: [...(barred ? [] : [{ action: "usual", label: U("asUntrained"), default: true }]), { action: "lent", label: way.value ? U("asTrained", { source: way.source, bonus: way.value }) : way.source, default: barred }] });
    if ( !which ) return;
    if ( which === "lent" ) lent = way;
  }
  if ( use && !mayUse(actor, use) && !game.user.isGM ) return ui.notifications.warn(U("notGiven", { name: use.name }));
  // Not of the kind that can make it, or made on oneself where it cannot be: a player is refused, the GM is told and may go on.
  if ( use && !fitsMaker(actor, use) ) { ui.notifications.warn(U("notMaker", { name: use.name, who: actor.name, kind: U(`targetKinds.${use.userKind}`) })); if ( !game.user.isGM ) return; }
  if ( use?.notSelf && (on ? [on] : aimed.map(t => t.actor)).includes(actor) ) { ui.notifications.warn(U("notOnSelf", { name: use.name, who: actor.name })); if ( !game.user.isGM ) return; }
  // A droid without a heuristic processor at a skill it is not trained in; and somebody the use cannot do anything for (droid.mjs). A player is refused, the GM told.
  const { untrainedDroid, refusedOn } = await import("./droid.mjs");
  const against = [...((!called && !lent && !knows && !ways.some(r => !r.per) && !(use && grantedKeys(actor).has(use.key)) && untrainedDroid(actor, rolled)) ? [game.i18n.format("SAGA.Droid.untrained", { skill: game.i18n.localize(`SAGA.Skill.${rolled}`) })] : []),
    ...(use ? refusedOn(actor, use, on ? [on] : aimed.map(t => t.actor)) : [])];
  for ( const why of against ) ui.notifications.warn(why);
  if ( against.length && !game.user.isGM ) return;
  // Given by something that may be used only so often: its use goes with the check, and with none left there is no check.
  // (Not where the check is the one that gives that thing's use back: it is made when the use is gone, and takes none.)
  const givers = (use?.granted && !paid) ? actor.items.filter(i => i.system.limit && [...(i.system.grantsUses ?? [])].includes(use.key) && !(use.effects ?? []).some(e => e.regainsUse && (e.regainsUse.trim().toLowerCase() === i.name.trim().toLowerCase()))) : [];
  const giver = givers.find(i => !itemSpent(i, null)) ?? null;
  if ( givers.length && !giver ) { ui.notifications.warn(game.i18n.format("SAGA.Effect.usedUp", { name: givers[0].name })); if ( !game.user.isGM ) return; }
  // (Not before the first round of a fight is over.)
  if ( use?.notFirstRound && game.combat?.started && (game.combat.round <= 1) ) { ui.notifications.warn(U("tooEarly", { name: use.name })); if ( !game.user.isGM ) return; }
  if ( use?.onlyWithRule && !SAGA.options?.[use.onlyWithRule] ) return ui.notifications.warn(U("ruleOff", { name: use.name }));
  // One made with a lightsaber in hand, and every blade held is out.
  if ( [...(use?.shownWhen ?? [])].some(w => w.startsWith("holding") && w.endsWith("ightsaber")) ) { const held = (actor.itemTypes.weapon ?? []).filter(w => w.system.lightsaber && (w.system.carry === "held")); if ( held.length && !held.some(isLit) ) { warnOut(held[0]); if ( !game.user.isGM ) return; } }
  // One made with a weapon in hand that something of theirs has marked (an empowered one): a player without it is refused, the GM is told.
  const unmarked = [...(use?.shownWhen ?? [])].find(w => w.startsWith("holdsMarked:") && !actor.system.states?.has(w));
  if ( unmarked ) { ui.notifications.warn(U("needsMarked", { name: use.name, mark: actor.items.find(i => i.name.toLowerCase() === unmarked.slice(12))?.name ?? unmarked.slice(12) })); if ( !game.user.isGM ) return; }
  if ( use?.lowersDarkSide || use?.oncePerLevel ) {
    const why = (await import("./temptation.mjs")).refusedPlea(use, them);
    if ( why ) ui.notifications.warn(why);
    if ( why && (!game.user.isGM || !them) ) return;
  }
  // A use of a Force power goes with it: none left, it cannot be made.
  const { unspentPower } = await import("./triggers.mjs");
  if ( use?.spendsPower && !unspentPower(actor, use.spendsPower) ) return ui.notifications.warn(game.i18n.format("SAGA.Trigger.noPowerLeft", { name: actor.name, power: use.spendsPower }));
  if ( use ) {
    // What it needs must be to hand. (The GM may roll for a creature whose gear is not listed.)
    const missing = useChange(actor, use, "noNeeds") ? [] : missingItems(actor, use);
    if ( missing.length && !game.user.isGM ) return ui.notifications.warn(U("cannotWithout", { name: use.name, items: missing.join(", ") }));
    // Not on a creature it was already made on, while what that left is still on it; and not again after a failure, where the use says so.
    const again = useChange(actor, use, "again");
    // (Each effect on the creature that allows the use once more, a healing stimulant's, counts for one more.)
    const extra = token => token.actor.effects.filter(e => e.flags?.[ID]?.allowsAgain === use.key).length;
    const blocks = token => token.actor.effects.filter(e => (e.origin === use.uuid) && e.flags?.[ID]?.blocksUse).length;
    let barred = aimed.find(token => blocks(token) > again + extra(token));
    // Something carried that allows it once more: offered, and used up.
    const opener = barred ? actor.items.find(i => ((i.system.quantity ?? 1) > 0) && (i.system.effects ?? []).some(e => e.allowsAgain === use.key)) : null;
    if ( opener && (await foundry.applications.api.DialogV2.confirm({ window: { title: opener.name }, rejectClose: false, content: `<p>${foundry.utils.escapeHTML(U("allowAgain", { item: opener.name, name: barred.name, use: use.name }))}</p>` })) ) {
      const { useEffect } = await import("./effects.mjs"), index = opener.system.effects.findIndex(e => e.allowsAgain === use.key);
      await useEffect(actor, opener, index, { free: true, tokens: [barred] });
      if ( (opener.system.quantity ?? 1) > 1 ) await opener.update({ "system.quantity": opener.system.quantity - 1 }); else await opener.delete();
      barred = aimed.find(token => blocks(token) > again + extra(token));
    }
    if ( barred ) return ui.notifications.warn(U("alreadyOn", { name: use.name, who: barred.name }));
    const { refusedRetry } = await import("./useresults.mjs");
    const why = refusedRetry(actor, use, aimed, again) || tooLateFor(actor, use, aimed);
    if ( why && !game.user.isGM ) return ui.notifications.warn(why);
    if ( why ) ui.notifications.info(why);
  }
  // For a friend it takes a Force Point, unless something spares that.
  const answered = (use?.dcFrom === "attack") ? attackOn(actor, use) : null, ally = answered ? guardedBy(actor, answered) : null;
  if ( ally && !actor.system.rules?.has("shieldsAllies") ) { const { spendForcePoint } = await import("./forcepoints.mjs"); if ( !(await spendForcePoint(actor)) ) return; }
  // Work on a trait of something of one's own, or on a thing that is paid by its cost: which, before anything is rolled.
  // (traitwork.mjs: a droid or vehicle as the signature device and a biotech trait besides what techtraits.mjs does; some of it rolls nothing.)
  const work = use?.traitWork ? await (await import("./traitwork.mjs")).planWork(actor, use) : use?.droidWork ? await (await import("./droid.mjs")).planDroidWork(actor, use, them) : null;
  if ( (use?.traitWork || use?.droidWork) && !work ) return;
  // (Work on a droid's programming may make the check harder, or settle its DC: droid.mjs.)
  if ( work?.use ) use = work.use;
  let thing = null;
  if ( use?.worksOn?.length || use?.worksOn?.size ) {
    const list = [...use.worksOn].flatMap(type => actor.itemTypes?.[type] ?? []).filter(i => !i.system.natural), craft = (them?.type === "vehicle") ? them : null;
    if ( !craft && !list.length ) return ui.notifications.warn(U("nothingToWork", { name: actor.name }));
    const got = craft ? null : await (await import("./picker.mjs")).pickFrom(list.map(i => ({ id: i.id, name: i.name, img: i.img, words: "" })), { title: U("workOnWhich", { name: use.name }) });
    if ( !craft && !got ) return;
    thing = craft ? { name: craft.name, cost: (await import("./yard.mjs")).costOf(craft.system.cost) } : { name: actor.items.get(got.id).name, cost: actor.items.get(got.id).system.cost ?? 0 };
  }
  const label = (rolled === skill) ? game.i18n.localize(`SAGA.Skill.${skill}`) : U("standIn", { skill: game.i18n.localize(`SAGA.Skill.${skill}`), by: game.i18n.localize(`SAGA.Skill.${rolled}`) });
  const trainedNow = by.trained || (lent?.value > 0), asked = (use || call) ? useForDialog(actor, work?.dc ? { ...use, dc: work.dc } : use, call, !!trainedNow, them, rolled, optionSpent) : null;
  // (A plain check knows as much of itself as a named use does: whom it is made on, and whether the skill is trained.)
  // (... and is set against the defense usual for its skill where there is one: anything else about whoever is targeted is not its concern.)
  const known = asked ?? { when: factsAbout(actor, them, { trained: !!trainedNow }), versus: SAGA.skillVersus[rolled] ? null : false };
  // Rolled as another skill in this one's place: whatever lets a check of this skill be rolled again does so for that check.
  const carried = (rolled !== skill) ? rollOptions(actor.system.modifiers?.reminders ?? [], [`skill.${skill}`], "", { when: known.when ?? [], tags: [...useTags, skill.toLowerCase()] }).rerolls : [];
  // Aboard a craft: what is on it for every such check aboard counts here as it does at a station.
  const ship = vehicleOf(actor), shipLines = ship ? aboardLines(ship, [`skill.${rolled}`, "skill.all"]) : [];
  const message = await prompt(actor, { mod: by.total + (lent?.value ?? 0), flavor: use ? `${label}: ${use.name}` : label, targets: [`skill.${rolled}`, "skill.all", ...((skill === "initiative") && (rolled !== skill) ? ["initiative"] : [])], untrained: !trainedNow, fast, optionTargets: ((rolled !== skill) && keeps) ? [`skill.${skill}`] : [],
    // (barAsked: what rules the skill out was looked at above, unless another skill is rolled in its place. needs: the things the use is made with, for biotech.mjs.)
    use: { ...((carried.length || shipLines.length) ? { ...known, resolve: picked => { const r = known.resolve?.(picked) ?? {}; return { ...r, rerolls: [...(r.rerolls ?? []), ...carried], fixed: [...(r.fixed ?? []), ...shipLines] }; } } : known), barAsked: rolled === skill, needs: use ? [...(use.needs ?? []), ...(use.consumes ?? [])] : [] } });
  if ( message && lent ) await markUsed(actor, [lent]);
  if ( message ) await asked?.done();
  if ( message && use?.spendsPower && actor.isOwner ) await unspentPower(actor, use.spendsPower)?.update({ "system.spent": true });
  if ( message && use && actor.isOwner ) {
    // What it costs: paid as it is made (salvaging a droid takes spare parts worth half of it).
    if ( work ) { message.sagaWork = work; if ( work.price ) { const { changeCredits } = await import("./ledger.mjs"); await changeCredits(actor, -work.price, use.name); await work.paid?.(); } }
    if ( use.price ) {
      const them = aimed[0]?.actor, { droidCost } = await import("./droid.mjs"), { evalFormula } = await import("./formula.mjs");
      const cost = them?.system?.hasDroidSystems ? droidCost((them.itemTypes.droidSystem ?? []).map(i => ({ name: i.name, ...i.system })), them.system.size).total : 0;
      const pay = Math.max(0, Math.round(evalFormula(use.price, { cost: thing?.cost ?? cost }) * (useChange(actor, use, "halfCost") ? 0.5 : 1))), on = thing?.name ?? them?.name;
      if ( pay ) { const { changeCredits } = await import("./ledger.mjs"); await changeCredits(actor, -pay, `${use.name}${on ? ` (${on})` : ""}`); }
    }
    // One of what it uses up is spent.
    // (Several kinds may do: the one whose bonus was taken on the roll, then the plain one, then any. The last of it is gone from the sheet.)
    const chosen = (message.flags?.[ID]?.roll?.sources ?? []).map(s => String(s).toLowerCase());
    for ( const name of (use.consumes ?? []) ) {
      const want = String(name).toLowerCase(), fits = actor.items.filter(i => i.name.toLowerCase().includes(want) && ((i.system.quantity ?? 0) > 0));
      const item = fits.find(i => chosen.includes(i.name.toLowerCase())) ?? fits.find(i => i.name.toLowerCase() === want) ?? fits[0];
      // (Round 9, U: nothing of their own left: a thing that counts as it and has a payload gives one of that, a medical bed its charge.)
      if ( !item ) { const stands = [...actor.items, ...(vehicleOf(actor)?.items ?? [])].find(i => [...(i.system.servesAs ?? [])].some(n => String(n).toLowerCase().includes(want)) && (i.system.ammoLeft > 0)); if ( stands?.isOwner ) await stands.update({ "system.ammoLeft": stands.system.ammoLeft - 1 }); continue; }
      if ( item.system.quantity > 1 ) await item.update({ "system.quantity": item.system.quantity - 1 });
      else await item.delete();
    }
    // What its result does.
    // Set against an attack made on the user: who made it, so that what the use does about that attack is for their damage alone.
    const struck = answered, shield = ally ? tokenIn(ally) : null;
    // (The attack it answers: whatever follows from that, a shot sent on or a word to its maker, reads it there. A name given already stands.)
    if ( struck && !message.flags?.[ID]?.answers ) message.sagaAnswers = struck.id;
    await message.update({ ...((struck && !message.flags?.[ID]?.answers) ? { [`flags.${ID}.answers`]: struck.id } : {}), [`flags.${ID}.useResult`]: { use: use.uuid, key: use.key, skill: rolled, ...(spotted ? { madeOn: spotted.actor.uuid } : {}), ...(use.openTo ? { openTo: use.openTo } : {}), attacker: struck?.flags[ID].roll.actor ?? "", ...(asked?.leap?.() ? { leap: asked.leap() } : {}), ...((asked?.row?.() && !call?.hidden) ? { row: asked.row() } : {}), rolled: message.flags?.[ID]?.roll?.total ?? null, ...(asked?.cuts?.() ? { cuts: asked.cuts(), ...(cutOn ? { cutOn } : {}) } : {}), ...(shield ? { shield: { scene: shield.parent.id, token: shield.id } } : {}), targets: (asked?.widened() ? [...game.user.targets].filter(token => token.actor) : aimed).map(token => ({ scene: token.document.parent.id, token: token.id })) } });
    const { settleUse } = await import("./useresults.mjs");
    await settleUse(actor, message, message.flags?.[ID]?.roll?.total ?? message.rolls?.[0]?.total ?? 0, true);
    // (The friend helped is a craft: its gunners read what waits for their next shot at that target from the craft itself, gunnery.mjs.)
    const craft = (spotted && (aimed[0]?.actor?.type === "vehicle")) ? aimed[0].actor : null, r = message.flags?.[ID]?.roll;
    if ( craft && r?.verdict && ((r.total ?? 0) >= (r.verdict.dc ?? Infinity)) ) {
      const { aidGiven } = await import("./effects.mjs"), given = aidGiven(actor, ["attack"], craft), value = SAGA.aidBonus + given.plain + Object.values(given.typed).reduce((a, b) => a + b, 0);
      if ( craft.isOwner ) await craft.setFlag(ID, "helped", [...(craft.flags?.[ID]?.helped ?? []), { value, on: (spotted.document ?? spotted).uuid, by: actor.uuid }]);
      ui.notifications[craft.isOwner ? "info" : "warn"](U("spotted", { friend: craft.name, bonus: `+${value}`, foe: spotted.name }));
    }
  }
  // Its giver's use is spent. (What success sets off of the giver's own is let through although it is Used: see followsOwnUse.)
  if ( message && giver && actor.isOwner ) await spendItemUse(giver);
  // What was waiting for this skill's next check is used up.
  if ( message ) { const { endCheckEffects } = await import("./effects.mjs"); await endCheckEffects(actor, rolled, (game.messages.get(message.id) ?? message).flags?.[ID]?.roll?.sources ?? null); }
  // One more use since the last turn began.
  const again = use ? repeats(actor, use) : null;
  if ( message && again?.counts && actor.isOwner ) await actor.setFlag(ID, `repeats.${again.group}`, again.times + 1);
  // The time it takes: to its character's time bank, or to the GM when it is longer (clock.mjs).
  // (Not when it was done as an action of the turn.)
  if ( message && use?.takesUnit && !asked?.took()?.action && actor.isOwner ) await (await import("./clock.mjs")).spendTime(actor, use, { take20: /^20\b/.test(message.rolls?.[0]?.formula ?? "") });
  // How often each use is rolled is kept on the character: the panel can put the most rolled first.
  if ( message && use && actor.isOwner ) await actor.setFlag(ID, `useCounts.${use.key}`, (actor.getFlag(ID, `useCounts.${use.key}`) ?? 0) + 1);
  return message;
}

/**
 * Aid Another on an ability check (Core Rulebook, Aid Another: the helper makes "the same kind of skill check or ability check"; 10 or
 * more gives +2; no Take 10): asked where the ability is rolled, when another creature that is no enemy is targeted. The check is the
 * helper's own of that ability; what the use gives is for the helped one's next check of it ("skill.@skill" becomes "ability.<key>").
 * Undefined: nothing to ask, the plain check goes on. Null: called off.
 */
/** A check of an ability was made: what lasted until the next one of it is used up. */
export async function endAbilityEffects(actor, key, message = null) {
  const { endCheckEffects } = await import("./effects.mjs");
  return endCheckEffects(actor, `ability.${key}`, message ? ((game.messages.get(message.id) ?? message).flags?.[ID]?.roll?.sources ?? null) : null);
}

export async function rollAbilityAid(actor, key, { prompt, fast = false } = {}) {
  const use = findUse("aid-another", actor), me = tokenIn(actor);
  const aimed = [...(game.user.targets ?? [])].filter(t => t.actor && (t.actor !== actor) && ["character", "npc"].includes(t.actor.type) && (!me || ((t.document.disposition * me.disposition) >= 0)));
  if ( !use || !aimed.length || fast ) return undefined;
  const ability = game.i18n.localize(SAGA.abilities[key]), label = game.i18n.format("SAGA.Roll.AbilityCheck", { ability }), them = aimed[0].actor;
  const which = await foundry.applications.api.DialogV2.wait({ window: { title: label }, classes: ["saga", "saga-roll-window"], rejectClose: false, content: "",
    buttons: [{ action: "plain", label, default: true }, { action: "aid", label: U("abilityAid", { name: aimed[0].name }) }] });
  if ( !which ) return null;
  if ( which !== "aid" ) return undefined;
  const { isSpent } = await import("./effects.mjs"), s = actor.system, asked = useForDialog(actor, use, null, false, them, "", isSpent);
  const message = await prompt(actor, { mod: s.abilities[key].mod + s.conditionPenalty + (s.modifiers.totals[`ability.${key}`] ?? 0), flavor: `${label}: ${use.name}`, targets: [`ability.${key}`], use: asked });
  if ( !message ) return null;
  await asked.done();
  if ( actor.isOwner ) {
    await message.update({ [`flags.${ID}.useResult`]: { use: use.uuid, key: use.key, skill: `ability.${key}`, attacker: "", targets: aimed.slice(0, 1).map(token => ({ scene: token.document.parent.id, token: token.id })) } });
    const { settleUse } = await import("./useresults.mjs");
    await settleUse(actor, message, message.flags?.[ID]?.roll?.total ?? message.rolls?.[0]?.total ?? 0, true);
  }
  return message;
}

/* -------------------------------------------- */
/*  The panel                                   */
/* -------------------------------------------- */

const EXPLAIN_KEY = "saga-edition.skillUsesExplained", ORDER_KEY = "saga-edition.skillUsesOrder";

/** In a few words, what a use is set against. */
function againstText(use) {
  if ( use.against === "defense" ) return U("vs.defense", { defense: game.i18n.localize(`SAGA.Defense.${use.defense || "will"}`) });
  if ( use.against === "opposed" ) return U("vs.opposed", { what: use.opposed });
  if ( use.against === "result" ) return U("vs.result");
  if ( use.against === "gm" ) return U("vs.gm");
  const all = (use.dcs ?? []).map(r => r.dc);
  if ( use.dc ) return U("vs.dc", { dc: use.dc });
  return all.length ? U("vs.dcRange", { low: Math.min(...all), high: Math.max(...all) }) : U("vs.gm");
}

const strip = html => String(html ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

/**
 * The skill uses panel: a box for each use of a skill, grouped, each with what it does. A character's panel
 * rolls; the GM's also asks the players for a check.
 */
class SkillUsePanel extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = {
    classes: ["saga", "saga-uses-window"], tag: "div",
    window: { icon: "fa-solid fa-list-check", resizable: true },
    position: { width: 860, height: 680 }
  };

  constructor({ actor = null, skill = null } = {}) {
    super({ id: `saga-skill-uses-${actor?.id ?? "gm"}` });
    this.actor = actor;
    this.skill = skill ?? Object.keys(SAGA.skills)[0];
    // The order of the boxes: the most rolled first, or by name (kept on this computer).
    this.order = (localStorage.getItem(ORDER_KEY) === "name") ? "name" : "used";
    this.query = "";
    // Which boxes have their explanation unfolded, and whether every box does (kept on this computer).
    this.unfolded = new Set();
    this.explainAll = localStorage.getItem(EXPLAIN_KEY) === "1";
  }

  get title() { return this.actor ? U("panel.titleFor", { name: this.actor.name }) : U("call.title"); }

  /** @override */
  async _renderHTML() {
    const actor = this.actor, lists = played(allUses(actor));
    const signed = n => `${n >= 0 ? "+" : "\u2212"}${Math.abs(n)}`;
    const skills = Object.keys(SAGA.skills);
    const rail = skills.map(key => {
      const s = actor?.system.skills?.[key];
      return `<li class="${key === this.skill ? "on" : ""}${s && !s.trained ? " untrained" : ""}" data-skill="${key}">
        <span class="name">${escape(game.i18n.localize(`SAGA.Skill.${key}`))}</span>${s ? `<span class="total">${signed(s.total)}</span>` : `<span class="total count">${usesOf(lists, key).length}</span>`}</li>`;
    }).join("");
    const s = actor?.system.skills?.[this.skill];
    // A player sees a trained-only use once their character is trained in the skill; the GM sees every use.
    // One that must be given shows only for a character something gives it to.
    const given = actor ? grantedKeys(actor) : new Set();
    const opened = !!actor && (untrainedWays(actor, this.skill).length > 0);
    const uses = usesOf(lists, this.skill).filter(use => (!actor || (mayUse(actor, use) && fitsMaker(actor, use))) && (game.user.isGM || !actor || !use.trained || !!s?.trained || given.has(use.key) || opened));
    const tag = (text, kind = "") => `<span class="tag ${kind}">${escape(text)}</span>`;
    const box = use => {
      const blocked = !!actor && use.trained && !s?.trained && !given.has(use.key) && !opened;
      const missing = (actor && !useChange(actor, use, "noNeeds")) ? missingItems(actor, use) : [];
      const rows = [
        ...(use.dcs ?? []).map(r => `<li><span>${escape(r.label)}</span><b>DC ${r.dc}</b></li>`),
        ...(use.adjust ?? []).map(r => `<li><span>${escape(r.label)}</span><b>${signed(r.value)}${r.to === "dc" ? ` ${escape(U("panel.onDc"))}` : ""}</b></li>`),
        ...(use.tiers ?? []).map(r => `<li><span>${escape(r.text)}</span><b>${r.dc}+</b></li>`)
      ];
      const lines = [
        use.success ? `<p><b>${escape(U("panel.success"))}</b> ${escape(use.success)}</p>` : "",
        use.failure ? `<p><b>${escape(U("panel.failure"))}</b> ${escape(use.failure)}</p>` : "",
        use.retry ? `<p><b>${escape(U("panel.again"))}</b> ${escape(use.retry)}</p>` : "",
        use.only ? `<p><b>${escape(U("panel.only"))}</b> ${escape(use.only)}</p>` : ""
      ].join("");
      return `<article class="use-box${blocked ? " blocked" : ""}${(this.explainAll || this.unfolded.has(use.key)) ? " open" : ""}" data-use="${escape(use.key)}" data-search="${escape(`${use.name} ${strip(use.description)}`.toLowerCase())}">
        <header data-info data-tooltip="${escape(U("panel.explain"))}"><h4><i class="fa-solid fa-chevron-right fold" inert></i> ${escape(use.name)}</h4><span class="when">${use.action ? actionIcon(use.action) : ""}${use.time ? `<small data-tooltip="${escape(use.time)}">${escape(use.time)}</small>` : ""}</span></header>
        <div class="tags">${tag(againstText(use), "against")}${use.trained ? tag(U("panel.trained"), blocked ? "bad" : "") : ""}${[...(use.needs ?? [])].map(needText).map(name => tag(U("panel.needs", { name }), missing.includes(name) ? "bad" : "")).join("")}
          ${use.take10 === false ? tag(U("panel.no10")) : ""}${use.take20 === false ? tag(U("panel.no20")) : ""}</div>
        <div class="more">
          <p class="what">${escape(strip(use.description))}</p>
          ${lines ? `<div class="outcomes">${lines}</div>` : ""}
          ${rows.length ? `<ul class="rows">${rows.join("")}</ul>` : ""}
        </div>
        <footer>${actor ? `<button type="button" class="roll" data-roll${blocked ? " disabled" : ""}><i class="fa-solid fa-dice-d20" inert></i> ${escape(blocked ? U("needsTraining") : U("panel.roll"))}</button>` : ""}
          ${game.user.isGM ? `<button type="button" class="ask" data-ask data-tooltip="${escape(U("call.title"))}"><i class="fa-solid fa-bullhorn" inert></i>${actor ? "" : ` ${escape(U("call.ask"))}`}</button>` : ""}
          <a class="open" data-open data-tooltip="${escape(U("panel.open"))}"><i class="fa-solid fa-pen-to-square" inert></i></a></footer>
      </article>`;
    };
    const ordered = orderUses(uses, this.order, actor?.getFlag(ID, "useCounts") ?? {});
    const sections = ordered.length ? `<div class="use-grid">${ordered.map(box).join("")}</div>` : "";
    return `<div class="saga-uses">
      <nav class="rail"><ul>${rail}</ul></nav>
      <div class="main">
        <header class="bar">
          <div class="skill"><h2>${escape(game.i18n.localize(`SAGA.Skill.${this.skill}`))}</h2>${s ? `<span class="total">${signed(s.total)}</span><span class="state">${escape(U(s.trained ? "panel.isTrained" : "panel.isUntrained"))}</span>` : ""}</div>
          <div class="tools">
            <input type="search" name="q" value="${escape(this.query)}" placeholder="${escape(U("panel.search"))}" autocomplete="off">
            <button type="button" class="explain${this.explainAll ? " on" : ""}" data-explain data-tooltip="${escape(U("panel.explainAll"))}"><i class="fa-solid fa-book-open" inert></i></button>
            <div class="seg">${["used", "name"].map(key => `<button type="button" data-order="${key}" class="${key === this.order ? "on" : ""}" data-tooltip="${escape(U(`panel.orderTip.${key}`))}">${escape(U(`panel.order.${key}`))}</button>`).join("")}</div>
            ${actor ? `<button type="button" class="roll plain" data-plain><i class="fa-solid fa-dice-d20" inert></i> ${escape(U("plain"))}</button>` : ""}
            ${game.user.isGM ? `<button type="button" class="ask" data-ask-plain data-tooltip="${escape(U("call.title"))}"><i class="fa-solid fa-bullhorn" inert></i>${actor ? "" : ` ${escape(U("panel.askPlain"))}`}</button>` : ""}
          </div>
        </header>
        <div class="boxes">${sections || `<p class="hint">${escape(U("panel.none"))}</p>`}</div>
      </div>
    </div>`;
  }

  /** @override */
  _replaceHTML(result, content) {
    const scroll = content.querySelector(".boxes")?.scrollTop ?? 0, same = content.querySelector(".bar h2")?.textContent === game.i18n.localize(`SAGA.Skill.${this.skill}`);
    content.innerHTML = result;
    if ( same ) content.querySelector(".boxes").scrollTop = scroll;
    const filter = () => {
      const words = this.query.toLowerCase().split(/\s+/).filter(Boolean);
      for ( const el of content.querySelectorAll(".use-box") ) el.hidden = !words.every(word => el.dataset.search.includes(word));
    };
    filter();
    const search = content.querySelector("input[name=q]");
    search.addEventListener("input", () => { this.query = search.value; filter(); });
    content.addEventListener("click", this.#onClick);
    content.querySelector(".rail li.on")?.scrollIntoView({ block: "nearest" });
  }

  #onClick = async event => {
    const t = event.target;
    const skill = t.closest("[data-skill]"), order = t.closest("[data-order]"), boxEl = t.closest("[data-use]");
    if ( skill ) { this.skill = skill.dataset.skill; this.query = ""; return this.render(); }
    if ( order ) { this.order = order.dataset.order; localStorage.setItem(ORDER_KEY, this.order); return this.render(); }
    // Every explanation shown or folded; and one box's, without drawing the panel again.
    if ( t.closest("[data-explain]") ) { this.explainAll = !this.explainAll; this.unfolded.clear(); localStorage.setItem(EXPLAIN_KEY, this.explainAll ? "1" : "0"); return this.render(); }
    if ( boxEl && t.closest("[data-info]") ) {
      const open = boxEl.classList.toggle("open");
      if ( open ) this.unfolded.add(boxEl.dataset.use); else this.unfolded.delete(boxEl.dataset.use);
      return;
    }
    const { promptCheck } = await import("./rolls.mjs");
    if ( t.closest("[data-plain]") ) return rollUse(this.actor, this.skill, null, { prompt: promptCheck, fast: event.shiftKey });
    if ( t.closest("[data-ask-plain]") ) return callForCheck({ skill: this.skill, actor: this.actor });
    if ( !boxEl ) return;
    const use = findUse(boxEl.dataset.use, this.actor);
    if ( !use ) return;
    if ( t.closest("[data-open]") ) return (await fromUuid(use.uuid))?.sheet.render(true);
    if ( t.closest("[data-ask]") ) return callForCheck({ skill: this.skill, use: use.key, actor: this.actor });
    if ( t.closest("[data-roll]") ) return rollUse(this.actor, this.skill, use, { prompt: promptCheck, fast: event.shiftKey });
  };
}

const panels = new Map();

/**
 * Open the skill uses panel: a character's at one of their skills, or the GM's own.
 * @param {Actor|null} actor
 * @param {string} [skill]
 */
export function openUsePanel(actor = null, skill = null) {
  const id = actor?.id ?? "gm";
  let panel = panels.get(id);
  if ( !panel || !panel.rendered ) { panel = new SkillUsePanel({ actor, skill }); panels.set(id, panel); }
  else if ( skill ) { panel.skill = skill; panel.query = ""; }
  panel.render({ force: true });
  return panel;
}

/* -------------------------------------------- */
/*  The GM asks for a check                     */
/* -------------------------------------------- */

/**
 * The difficulties a use names, to choose among, the first being the one offered: its usual DC where it has one; nothing where the check is
 * set against something else, or its DC is worked out when it is rolled.
 */
export function difficultiesOf(use) {
  const rows = [...(use?.dcs ?? [])];
  if ( !rows.length ) return [];
  return [...((use.against !== "dc") || use.dcFrom ? [{ none: true, dc: "" }] : use.dc ? [{ usual: true, dc: use.dc }] : []), ...rows];
}

/** The GM's dialog: which skill, which use, what DC, and who rolls. */
export async function callForCheck({ skill: firstSkill = null, use: firstUse = "", actor = null } = {}) {
  if ( !game.user.isGM ) return;
  const C = key => U(`call.${key}`);
  const chosen = canvas?.tokens?.controlled?.map(t => t.actor).filter(a => a?.system?.skills) ?? [];
  // Who is asked: the tokens selected; failing that the players' characters; failing that the character whose panel this is.
  const players = game.users.filter(u => !u.isGM && u.character?.system?.skills).map(u => u.character);
  const everyone = chosen.length ? chosen : players.length ? players : actor ? [actor] : [];
  const who = [...new Map(everyone.map(a => [a.uuid, a])).values()];
  if ( !who.length ) return ui.notifications.warn(C("nobody"));
  const lists = played(allUses());
  const skills = Object.keys(SAGA.skills);
  const levelOptions = use => difficultiesOf(use).map((r, i) => `<option value="${i}">${escape(r.usual ? U("usual", { dc: r.dc }) : r.none ? C("dcNone") : `${r.label} (${r.dc})`)}</option>`).join("");
  const dcFor = use => difficultiesOf(use)[0]?.dc ?? (use?.dc || "");
  const firstOf = firstUse ? findUse(firstUse) : null;
  const options = (skill, on = "") => `<option value="">${escape(U("plain"))}</option>` + usesOf(lists, skill).map(use => `<option value="${escape(use.key)}"${use.key === on ? " selected" : ""}>${escape(use.name)}</option>`).join("");
  const content = `<div class="saga-roll-dialog">
    <div class="cover-line"><span class="who">${C("skill")}</span><select name="skill">${skills.map(key => `<option value="${key}"${key === firstSkill ? " selected" : ""}>${escape(game.i18n.localize(`SAGA.Skill.${key}`))}</option>`).join("")}</select></div>
    <div class="cover-line"><span class="who">${C("use")}</span><select name="use">${options(firstSkill ?? skills[0], firstUse)}</select></div>
    <div class="cover-line" data-levels${difficultiesOf(firstOf).length ? "" : " hidden"}><span class="who">${U("difficulty")}</span><select name="level">${levelOptions(firstOf)}</select></div>
    <div class="cover-line"><span class="who">${C("dc")}</span><input type="number" name="dc" value="${dcFor(firstOf)}" step="1" placeholder="${escape(C("dcNone"))}"></div>
    <label class="saga-tick"><input type="checkbox" name="hidden"><span>${C("hidden")}</span></label>
    <fieldset><legend>${C("who")}</legend>${who.map((a, i) => `<label class="saga-tick"><input type="checkbox" name="who.${i}" checked><span>${escape(a.name)}</span></label>`).join("")}</fieldset>
  </div>`;
  const picked = await foundry.applications.api.DialogV2.prompt({
    window: { title: C("title"), icon: "fa-solid fa-bullhorn" }, classes: ["saga", "saga-roll-window"], position: { width: 420 }, content,
    ok: { label: C("ask"), callback: (event, button) => new foundry.applications.ux.FormDataExtended(button.form).object }, rejectClose: false,
    render: (event, dialog) => {
      const el = dialog.element ?? dialog;
      const skill = el.querySelector("select[name=skill]"), use = el.querySelector("select[name=use]"), dc = el.querySelector("input[name=dc]");
      const level = el.querySelector("select[name=level]"), box = el.querySelector("[data-levels]");
      // The DC goes with the use: its own, the one of its difficulties taken, or none.
      const follow = () => { const u = usesOf(lists, skill.value).find(x => x.key === use.value); level.innerHTML = levelOptions(u); box.hidden = !difficultiesOf(u).length; dc.value = dcFor(u); };
      // (From one plain check to another, a DC typed stays.)
      skill.addEventListener("change", () => { const plain = !use.value; use.innerHTML = options(skill.value); if ( !plain ) follow(); });
      use.addEventListener("change", follow);
      level.addEventListener("change", () => { dc.value = difficultiesOf(usesOf(lists, skill.value).find(x => x.key === use.value))[Number(level.value)]?.dc ?? ""; });
    }
  });
  if ( !picked ) return;
  const actors = who.filter((a, i) => picked[`who.${i}`]);
  if ( !actors.length ) return;
  return postCall({ skill: picked.skill, use: picked.use || "", dc: (picked.dc === "" || picked.dc === null || picked.dc === undefined) ? null : Number(picked.dc), hidden: !!picked.hidden, actors });
}

/** Whoever answers for a creature when a check is asked of it: a craft's pilot for the craft, anyone else for themselves. */
export async function answererOf(actor) {
  if ( actor?.type !== "vehicle" ) return actor;
  return (await import("./fleet.mjs")).pilotOf(actor) ?? actor;
}

/** Post the request: a card with a Roll button for each character. (Asked of a craft, it is its pilot who rolls, as the craft's pilot.) */
export async function postCall({ skill, alt = "", use = "", dc = null, hidden = false, actors, opposes = null, on = "", against = "" }) {
  const found = use ? findUse(use) : null, asked = [];
  for ( const a of actors ) { const who = await answererOf(a); asked.push((who !== a) ? { uuid: who.uuid, name: `${who.name} (${a.name})`, craft: a.uuid } : { uuid: a.uuid, name: a.name }); }
  return foundry.documents.ChatMessage.implementation.create({
    speaker: { alias: U("call.speaker") },
    content: `<div class="saga-call"></div>`,
    flags: { [ID]: { call: { skill, alt, use, useName: found?.name ?? "", dc, hidden, opposes, on, against, actors: asked } } }
  });
}

/** The rolls made for a request: the latest of each character. */
function callResults(id) {
  const out = new Map();
  for ( const message of game.messages ) {
    const r = message.flags?.[ID]?.roll;
    // (A roll its viewer may not see, a blind one, is known to be made and no more.)
    if ( r?.call === id ) out.set(r.actor, (message.isContentVisible === false) ? null : r.total);
  }
  return out;
}

function renderCall(message, html) {
  const call = message.flags?.[ID]?.call;
  const box = html.querySelector(".saga-call");
  if ( !call || !box ) return;
  const results = callResults(message.id);
  const seesDc = (call.dc !== null) && (!call.hidden || game.user.isGM);
  const skillName = key => game.i18n.localize(`SAGA.Skill.${key}`);
  const title = `${skillName(call.skill)}${call.alt ? ` ${U("call.or")} ${skillName(call.alt)}` : ""}${call.useName ? `: ${call.useName}` : ""}`;
  // With no DC the rolls are set against each other: the highest is marked.
  const seen = [...results.values()].filter(n => n !== null), best = (call.dc === null && !call.against && seen.length > 1) ? Math.max(...seen) : null;
  const rows = call.actors.map(a => {
    const total = results.get(a.uuid);
    const actor = fromUuidSync(a.uuid);
    const rolled = total !== undefined, unseen = total === null;
    const verdict = (!rolled || unseen) ? "" : seesDc ? (total >= call.dc ? U("call.pass") : U("call.fail")) : (best !== null && total === best) ? U("call.highest") : "";
    const good = rolled && !unseen && seesDc ? total >= call.dc : null;
    return `<div class="sc-row"><b>${escape(a.name)}</b>
      ${rolled ? `<span class="sc-fig">${unseen ? "?" : total}</span>${verdict ? `<span class="${good === null ? "" : good ? "good" : "bad"}">${escape(verdict)}</span>` : ""}`
        : (actor?.isOwner ? (call.alt ? [call.skill, call.alt].map(key => `<button type="button" class="sc-roll" data-saga-call-roll="${escape(a.uuid)}" data-skill="${key}">${escape(skillName(key))}</button>`).join("") : `<button type="button" class="sc-roll" data-saga-call-roll="${escape(a.uuid)}">${escape(U("call.roll"))}</button>`) : `<span class="sc-wait">${escape(U("call.waiting"))}</span>`)}</div>`;
  }).join("");
  html.classList.remove("saga-note-message");
  html.classList.add("saga-card-message");
  box.innerHTML = `<div class="saga-card"><header class="sc-head"><b>${escape(title)}</b>${seesDc ? `<small>${escape(U("call.dcIs", { dc: call.dc }))}${call.hidden ? ` (${escape(U("call.secret"))})` : ""}</small>` : call.against ? `<small>${escape(call.against)}</small>` : ""}</header>
    <div class="sc-rows">${rows}</div></div>`;
  for ( const button of box.querySelectorAll("[data-saga-call-roll]") ) button.addEventListener("click", async event => {
    const actor = fromUuidSync(button.dataset.sagaCallRoll);
    if ( !actor?.isOwner ) return ui.notifications.warn("SAGA.Roll.notYours", { localize: true });
    const { promptCheck } = await import("./rolls.mjs");
    // For somebody in particular: it is made on them.
    const whom = call.on ? fromUuidSync(call.on) : null;
    (whom?.token ?? whom?.getActiveTokens?.(false, true)[0])?.object?.setTarget(true, { releaseOthers: true });
    // With a choice of skills, the use asked for belongs to the first: the other is a plain check.
    const skill = button.dataset.skill || call.skill;
    // For a craft, its pilot's check is the craft's: made at the controls, with what the craft adds.
    const craft = call.actors.find(a => a.uuid === button.dataset.sagaCallRoll)?.craft;
    if ( craft ) {
      const V = await import("./vehicle.mjs"), ship = fromUuidSync(craft), crew = V.crewNumbers(ship, actor);
      const r = await V.crewCheck(ship, crew, { skill, dc: call.hidden ? null : call.dc, title, role: "pilot", extra: (skill === "pilot") ? (crew.handling ?? 0) : 0, use: (skill === call.skill) ? (call.use || "") : "" });
      const made = r?.message;
      if ( made?.flags?.[ID]?.roll && made.canUserModify(game.user, "update") ) await made.update({ [`flags.${ID}.roll.call`]: message.id });
      return made ?? null;
    }
    // (Help asked for by whoever is helped, a talent of theirs: it is given as a reaction, at no action of the helper's turn.)
    const asked = (call.use && (skill === call.skill)) ? findUse(call.use, actor) : null;
    return rollUse(actor, skill, (asked && whom) ? { ...asked, action: "reaction" } : asked, { prompt: promptCheck, fast: event.shiftKey, call: { id: message.id, dc: call.dc, hidden: call.hidden, against: call.against || "", opposes: !!call.opposes } });
  });
}

/* -------------------------------------------- */

export function registerSkillUses() {
  // What goes with it and lives in files of its own.
  import("./traitwork.mjs").then(m => m.registerTraitWork());
  import("./nativeair.mjs").then(m => m.registerNativeAir());
  import("./learns.mjs").then(m => m.registerLearns());
  Hooks.once("ready", loadUses);
  // A use changed in the compendium is read again.
  for ( const hook of ["createItem", "updateItem", "deleteItem"] ) Hooks.on(hook, item => { if ( (item.type === "skillUse") && (item.pack === PACK) ) loadUses(); });
  Hooks.on("renderChatMessageHTML", renderCall);
  // A roll made for a request shows on the request's card.
  const answered = message => {
    const id = message.flags?.[ID]?.roll?.call;
    const asked = id ? game.messages.get(id) : null;
    if ( asked ) ui.chat?.updateMessage?.(asked);
    // An answer to a use set against this check settles that use against whoever answered.
    if ( asked?.flags?.[ID]?.call?.opposes ) import("./useresults.mjs").then(m => m.answerOpposed(asked.flags[ID].call, message.flags[ID].roll));
  };
  Hooks.on("createChatMessage", answered);
  // (A check named as the answer only once it was made: a pilot's, for the craft.)
  // What a failure brings on its maker (a climber's fall): a button on its card, for whoever runs them, gone again once the check succeeds after all.
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const name = message.flags?.[ID]?.useResult?.brings, r = message.flags?.[ID]?.roll, actor = (name && r?.actor) ? fromUuidSync(r.actor) : null;
    if ( !actor?.isOwner ) return;
    const foot = document.createElement("div"), button = document.createElement("button");
    foot.className = "sc-foot saga-card-buttons"; button.type = "button"; button.className = "sc-key"; button.textContent = name;
    button.addEventListener("click", async () => {
      const { hazardByName, hazardAttack } = await import("./hazards.mjs"), hazard = await hazardByName(name), token = tokenIn(actor);
      if ( hazard && token ) return hazardAttack(hazard, { tokens: [token] });
      ui.notifications.warn(hazard ? game.i18n.format("SAGA.Hazard.noToken", { name: actor.name }) : game.i18n.format("SAGA.Hazard.thenMissing", { name }));
    });
    foot.append(button);
    (html.querySelector(".saga-card") ?? html.querySelector(".message-content"))?.append(foot);
  });
  Hooks.on("updateChatMessage", (message, changed) => { if ( changed.flags?.[ID]?.roll?.call ) answered(message); });
  addTool("sagaCallCheck", { group: "encounter", title: "SAGA.SkillUse.call.title", icon: "saga-art saga-art-call", gm: true, open: () => openUsePanel(null) });
}
