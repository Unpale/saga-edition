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
import { concealmentForTokens } from "./concealment.mjs";
import { classKeys, rollModifiers, rollOptions } from "./modifiers.mjs";
import { SAGA } from "./config.mjs";
import { actionIcon } from "./actions.mjs";
import { perceives } from "./mindfields.mjs";
import { squaresApart } from "./threat.mjs";
import { placeOf } from "./near.mjs";
import { evalFormula, formulaData } from "./formula.mjs";
import { mountOf } from "./riding.mjs";
import { vehicleOf } from "./leading.mjs";
import { tokenIn } from "./standing.mjs";
import { aboardLines } from "./fleet.mjs";
import { turnContext } from "./turn.mjs";

import { attitudeOf } from "./attitude.mjs";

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
 * @param {object} picked   row (index into dcs, or ""), typed (a number or ""), adjust (indexes ticked)
 * @returns {{dc: number|null, label: string, check: {value: number, label: string}[]}}
 */
export function useDifficulty(use, { row = "", typed = "", adjust = [] } = {}) {
  const table = use.dcs ?? [];
  const chosen = (row !== "" && table[Number(row)]) ? table[Number(row)] : null;
  let dc = (typed !== "" && typed !== null && !Number.isNaN(Number(typed))) ? Number(typed) : chosen ? chosen.dc : (use.dc || null);
  const labels = chosen ? [chosen.label] : [];
  const check = [];
  for ( const index of adjust ) {
    const a = (use.adjust ?? [])[Number(index)];
    if ( !a ) continue;
    if ( a.to === "dc" ) { if ( dc !== null ) dc += a.value; labels.push(a.label); }
    else check.push({ value: a.value, label: a.label });
  }
  return { dc, label: labels.join("; "), check };
}

/** What a result brings: the highest band reached, and the line for success or failure against a DC. */
export function useOutcome(use, total, dc = null) {
  const lines = [];
  const tier = [...(use.tiers ?? [])].filter(t => total >= t.dc).sort((a, b) => b.dc - a.dc)[0];
  if ( tier ) lines.push(tier.text);
  if ( dc !== null ) { const text = (total >= dc) ? use.success : use.failure; if ( text ) lines.push(text); }
  return lines;
}

/** A use's table rows as the item sheet shows and takes them: "Unfriendly: 30". */
export function rowsText(rows, kind) {
  if ( kind === "adjust" ) return (rows ?? []).map(r => `${r.label}: ${r.value >= 0 ? "+" : ""}${r.value}${r.to === "dc" ? " dc" : ""}`).join("\n");
  return (rows ?? []).map(r => `${r.label}: ${r.dc}`).join("\n");
}

export function parseRows(text, kind) {
  const out = [];
  for ( const line of String(text ?? "").split("\n") ) {
    const m = /^(.+):\s*([+−-]?\d+)\s*(dc)?\s*$/i.exec(line.trim());
    if ( !m ) continue;
    const number = Number(m[2].replace("−", "-"));
    if ( kind === "adjust" ) out.push({ label: m[1].trim(), value: number, to: m[3] ? "dc" : "check" });
    else out.push({ label: m[1].trim(), dc: number });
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
  return out;
}

/** Whether a character may make a use: one that must be given needs something that gives it. */
export const mayUse = (actor, use) => !use.granted || !actor || grantedKeys(actor).has(use.key);

/** Whether a use's "shown while" list holds for a character now. */
export function shownNow(actor, use) {
  const want = [...(use.shownWhen ?? [])];
  if ( !want.length ) return true;
  const states = new Set(actor.system.states ?? []);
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
    if ( !given.has(use.key) && (use.granted || !use.common || (use.trained && !s.trained && !untrainedWays(actor, skill).length)) ) continue;
    if ( !shownNow(actor, use) ) continue;
    out.set(use.key, { key: use.key, name: use.name, skill, action: use.action ?? "", total: s.total, label: game.i18n.localize(`SAGA.Skill.${s.via ?? skill}`) });
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Movement in one round set against a speed: "movedOverDouble" for more than twice the speed, "movedOverSpeed" for more than the speed, else "". */
export const movedBand = (moved, speed) => (moved > 2 * speed) ? "movedOverDouble" : (moved > speed) ? "movedOverSpeed" : "";

/** Whether a row that holds by itself does: true, false, or null when only the player can say. */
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
  if ( kind === "targetLiving" ) return them ? !(them.system.hasDroidSystems || them.system.noConstitution) : null;
  return null;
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
  return (scene?.flags?.[ID]?.aboardStarship || (craft && SAGA.vehicleKinds?.[craft.system?.kind]?.starship)) ? ["aboardStarship"] : [];
}

/** What is known of a check by itself: whom it is made on, where, and whether the skill is trained. */
export function factsAbout(actor, them, skill) {
  const out = [...(skill && !skill.trained ? ["untrainedSkill"] : []), ...whereFacts(actor)];
  if ( them === actor ) out.push("onSelf");
  if ( !them || (them === actor) ) return out;
  const t = them.system, droid = !!(t.hasDroidSystems || t.noConstitution);
  if ( droid ) out.push("targetDroid");
  // (No cleverer than a beast: an Intelligence of 1 or 2.)
  else if ( (t.abilities?.int?.value ?? 10) <= 2 ) out.push("targetAnimal");
  if ( t.condition > 0 ) out.push("targetConditionDown");
  if ( t.darkSide > 0 ) out.push("targetDarkSide");
  out.push(...classKeys(them));
  if ( t.rules?.has("forceSensitivity") ) out.push("targetForce");
  if ( t.helpless ) out.push("targetHelpless");
  const a = tokenIn(actor), b = tokenIn(them);
  if ( a && b && (a.parent === b.parent) && (squaresApart(placeOf(a), placeOf(b), a.parent.grid.size) <= 1) ) out.push("adjacent");
  if ( a && b && (a.parent === b.parent) && (a.disposition !== b.disposition) ) out.push("unwilling");
  if ( a && b && (a.parent === b.parent) && (concealmentForTokens(b, a).level !== "none") ) out.push("concealedFromTarget");
  return out;
}

/** The latest attack a use answers: one on its maker or, where the use is for that, on a friend beside them. */
export function attackOn(actor, use = null) {
  const tokenFor = a => tokenIn(a), mine = tokenFor(actor);
  const beside = uuid => { const t = tokenFor(fromUuidSync(uuid));
    return !!(mine && t && (t.parent === mine.parent) && (t.disposition === mine.disposition) && (squaresApart(placeOf(mine), placeOf(t), mine.parent.grid.size) <= 1)); };
  // (An attack on an area names nobody: it is on whoever has a line among those it caught.)
  const caught = r => !!mine && !!r?.card?.attack && (r.area ?? []).some(t => (t.token === mine.id) && (t.scene === mine.parent?.id));
  return game.messages.contents.slice(-25).toReversed().find(m => { const r = m.flags?.[ID]?.roll, v = r?.verdict;
    return ((v?.kind === "attack") && ((v.target === actor.uuid) || (use?.guards && (v.target !== r.actor) && beside(v.target)))) || caught(r); }) ?? null;
}
/** Whom that attack was made on, when it was not the one answering it. */
const guardedBy = (actor, message) => { const uuid = message.flags[ID].roll.verdict?.target; return (!uuid || (uuid === actor.uuid)) ? null : fromUuidSync(uuid); };
/** By how much an attacker makes answering their attack harder. */
function harderBy(message, use) {
  const r = message.flags[ID].roll, m = fromUuidSync(r.actor)?.system?.modifiers;
  return (m?.totals?.["answer.dc"] ?? 0) + rollModifiers(m?.reminders ?? [], ["answer.dc"], r.group ?? "", { when: [...(r.when ?? []), ...(r.aimed ? ["aim"] : [])], tags: [use.name.toLowerCase(), use.key], weaponNames: r.weaponNames ?? [] }).bonus;
}

/** The turn now being played, as a key: what may be done once a turn is counted by it. */
export const turnNow = () => { const c = game.combat; return (c?.started) ? `${c.id}.${c.round}.${c.turn}` : ""; };

/** What does not fit about the creature a use is made on (its reach, its kind, its attitude), and a use made already this turn. */
function targetFacts(actor, use, them) {
  const out = [], asks = use.reach || use.targetKind || use.attitudeAtLeast || use.inSight || use.needsHold;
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
  const change = what => use ? useChange(actor, use, what, (what === "sure") ? factsAbout(actor, them, { trained }) : []) : 0;
  const minutes = change("minutes"), spanNow = !use ? "" : minutes ? U("takesMinutes", { n: minutes }) : (use.time && change("halfTime")) ? U("halfTime", { time: use.time }) : use.time;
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
  const dcRows = (use && !given && (worked === null)) ? (use.dcs ?? []) : [];
  // A row that holds by itself is not asked about: it counts, or it is left out.
  const every = use ? (use.adjust ?? []).map((a, i) => ({ ...a, i, holds: autoHolds(a.auto, actor, them) })).filter(a => !(given && a.to === "dc") && !((a.value < 0) && (a.to !== "dc") && (change("noAdjust") || ((a.auto === "self") && change("noSelf"))))) : [];
  const adjust = every.filter(a => a.holds === null), sure = every.filter(a => a.holds === true);
  const rowNow = dcRows.findIndex(r => autoHolds(r.auto, actor, them) === true);
  const asksDc = use && !given && (worked === null) && (["dc", "gm"].includes(use.against) || (use.dcFrom === "attack"));
  const offered = lastAttack ? lastAttack.flags[ID].roll.total + harderBy(lastAttack, use) : hazardDc ? hazardDc : heldDc ? heldDc : (!dcRows.length && use?.dc) ? use.dc : "";
  const signed = n => `${n >= 0 ? "+" : "−"}${Math.abs(n)}`;
  if ( guarded ) facts.push(U(actor.system.rules?.has("shieldsAllies") ? "forAlly" : "forAllyForce", { name: guarded.name }));
  // Whom it is made on, where the use says: what does not fit is said, not refused.
  if ( use ) facts.push(...targetFacts(actor, use, them));
  // Used before since the character's last turn began: each time costs the next one.
  const times = use ? repeats(actor, use).times : 0;
  if ( times ) facts.push(U("repeatedFact", { penalty: signed(use.repeatPenalty * times), times }));
  if ( worked !== null ) facts.push(U("dcIs", { dc: worked }));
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
  const halves = !!use && !!change("halfAdjust") && adjust.some(a => (a.value < 0) && (a.to !== "dc"));
  // (One used up is never the one taken, whatever the window sent.)
  const pickedWay = picked => { const i = (picked?.["use.action"] === undefined) ? usual : Number(picked["use.action"]); return off[i] ? -1 : i; };
  const actionOf = picked => others[pickedWay(picked)]?.action ?? use?.action ?? "";
  const actionName = key => key ? game.i18n.localize(`SAGA.Action.${key}`) : U("noAction");
  const html = !use ? "" : `<fieldset class="saga-use"><legend>${escape(use.name)} ${actionIcon(use.action)}</legend>
    ${others.length ? `<div class="cover-line"><span class="who">${U("takes")}</span><select name="use.action"><option value="-1">${escape(U("usualAction", { action: actionName(use.action) }))}</option>
      ${others.map((r, i) => `<option value="${i}"${i === usual ? " selected" : ""}${off[i] ? " disabled" : ""}>${escape(`${r.hurried ? U("hurried", { penalty: signed(r.hurried) })   : `${(r.actionTimes > 1) ? `${r.actionTimes} x ` : ""}${actionName(r.action)}`}: ${r.source}${(r.condition && (r.condition.length < 60)) ? ` (${r.condition})` : ""}${off[i] ? ` (${game.i18n.localize(`SAGA.Check.used.${r.span || "encounter"}`)})` : ""}`)}</option>`).join("")}</select></div>` : ""}
    ${facts.length ? `<p class="hint">${facts.map(escape).join(" · ")}</p>` : ""}
    ${dcRows.length ? `<div class="cover-line"><span class="who">${U("difficulty")}</span><select name="use.row">${use.dc ? `<option value="">${escape(U("usual", { dc: use.dc }))}</option>` : ""}
      ${dcRows.map((r, i) => `<option value="${i}"${i === rowNow ? " selected" : ""}>${escape(r.label)} (${r.dc})</option>`).join("")}</select></div>` : ""}
    ${asksDc ? `<div class="cover-line"><span class="who">${U((use.dcFrom === "attack") ? "attackRoll" : dcRows.length ? "otherDc" : "dc")}</span><input type="number" name="use.typed" value="${offered}" step="1"></div>` : ""}
    ${adjust.map(a => `<label class="saga-tick"><input type="checkbox" name="use.adjust.${a.i}"><span>${signed(a.value)} ${escape(a.to === "dc" ? U((use?.against === "defense") ? "toDefense" : "toDc") : "")} ${escape(a.label)}</span></label>`).join("")}
    ${halves ? `<label class="saga-tick"><input type="checkbox" name="use.halved"><span>${escape(U("halved"))}</span></label>` : ""}
    ${wider ? `<label class="saga-tick"><input type="checkbox" name="use.several"><span>${escape(U(wider.costsForce ? "severalForce" : "several", { n: wider.value, source: wider.source }))}</span></label>` : ""}
    ${(use.against === "opposed") ? `<p class="hint">${escape(U("opposed", { what: use.opposed }))}</p>` : ""}
  </fieldset>`;
  // Results that come easier to some: the row's own number is lower for them.
  const tiers = (use?.tiers ?? []).map(t => (t.covered && use) ? { ...t, dc: t.dc - change("coverTier") } : t);
  return {
    key: use?.key ?? "", took: () => took, widened: () => widened,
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
    // (One with a DC of its own is set against no defense: false. Null leaves it to what is usual for the skill.)
    versus: (use?.against === "defense") ? use.defense : (use?.against === "dc") ? false : null, kinds: use ? [...(use.effectKinds ?? [])] : [], html, call: call?.id ?? null,
    resolve: (picked = {}) => {
      const ticked = [...adjust.filter(a => picked[`use.adjust.${a.i}`]).map(a => a.i), ...sure.map(a => a.i)];
      const d = use ? useDifficulty(use, { row: (worked !== null) ? "" : (picked["use.row"] ?? ((rowNow >= 0) ? String(rowNow) : "")), typed: (worked !== null) ? worked : (picked["use.typed"] ?? (asksDc ? offered : "")), adjust: ticked }) : { dc: null, label: "", check: [] };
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
      if ( picked["use.halved"] ) for ( const c of d.check ) if ( c.value < 0 ) c.value = Math.min(-1, Math.ceil(c.value / 2));
      const dc = given ? (call.hidden ? null : call.dc) : d.dc;
      const judged = given ? call.dc : d.dc;
      // Set against a defense, it has no DC of its own: what raises the DC raises that defense for this check.
      const harder = (use?.against === "defense") ? ticked.map(i => (use.adjust ?? [])[Number(i)]).filter(a => a && (a.to === "dc") && a.value) : [];
      return {
        versusMore: harder.reduce((sum, a) => sum + a.value, 0),
        fixed: [...d.check, ...(hurry?.hurried ? [{ value: hurry.hurried, label: hurry.source }] : []), ...(onThem ? [{ value: onThem, label: them.name }] : []), ...(times ? [{ value: Math.min(0, use.repeatPenalty + useChange(actor, use, "repeat")) * times, label: U("repeated", { times }) }] : [])], notes: [...(use?.against === "opposed" ? [U("opposed", { what: use.opposed })] : []), ...missing.map(name => U("missing", { name })), ...harder.map(a => `${signed(a.value)} ${U("toDefense")} ${a.label}`)],
        // (Help that cannot fail counts whatever was rolled.)
        dc: (dc === null) ? null : { value: dc, label: given ? "" : d.label, sure: !!change("sure") || !!use && [...(use.tags ?? [])].includes("aid") && ((actor.system.modifiers?.totals?.["aid.sure"] ?? 0) > 0 || helpedSurely(them, skill)) },
        outcome: use ? total => useOutcome({ ...use, tiers }, change("sure") ? Math.max(total, Math.min(...tiers.map(t => t.dc), Infinity) === Infinity ? total : Math.min(...tiers.map(t => t.dc))) : total, (given && call.hidden) ? null : judged) : null,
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
 * @param {boolean} [o.paid]       Given by something whose own use was counted already: the giver's limit is not looked at again
 */
export async function rollUse(actor, skill, use, { prompt, fast = false, call = null, on = null, paid = false } = {}) {
  if ( (skill === "useTheForce") && !(await import("./creatures.mjs")).mayUseForce(actor) ) return;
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
  const aimed = [...(game.user.targets ?? [])].filter(token => token.actor);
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
  // Given by something that may be used only so often: its use goes with the check, and with none left there is no check.
  // (Not where the check is the one that gives that thing's use back: it is made when the use is gone, and takes none.)
  const givers = (use?.granted && !paid) ? actor.items.filter(i => i.system.limit && [...(i.system.grantsUses ?? [])].includes(use.key) && !(use.effects ?? []).some(e => e.regainsUse && (e.regainsUse.trim().toLowerCase() === i.name.trim().toLowerCase()))) : [];
  const giver = givers.find(i => !itemSpent(i, null)) ?? null;
  if ( givers.length && !giver ) { ui.notifications.warn(game.i18n.format("SAGA.Effect.usedUp", { name: givers[0].name })); if ( !game.user.isGM ) return; }
  // (Not before the first round of a fight is over.)
  if ( use?.notFirstRound && game.combat?.started && (game.combat.round <= 1) ) { ui.notifications.warn(U("tooEarly", { name: use.name })); if ( !game.user.isGM ) return; }
  if ( use?.onlyWithRule && !SAGA.options?.[use.onlyWithRule] ) return ui.notifications.warn(U("ruleOff", { name: use.name }));
  // One made with a lightsaber in hand, and every blade held is out.
  if ( [...(use?.shownWhen ?? [])].some(w => w.startsWith("holding") && w.endsWith("ightsaber")) ) { const held = (actor.itemTypes.weapon ?? []).filter(w => w.system.lightsaber && (w.system.carry === "held")); if ( held.length && !held.some(isLit) ) warnOut(held[0]); }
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
  const work = use?.traitWork ? await (await import("./traitwork.mjs")).planWork(actor, use) : null;
  if ( use?.traitWork && !work ) return;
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
  const known = asked ?? { when: factsAbout(actor, them, { trained: !!trainedNow }) };
  // Rolled as another skill in this one's place: whatever lets a check of this skill be rolled again does so for that check.
  const carried = (rolled !== skill) ? rollOptions(actor.system.modifiers?.reminders ?? [], [`skill.${skill}`], "", { when: known.when ?? [], tags: [...useTags, skill.toLowerCase()] }).rerolls : [];
  // Aboard a craft: what is on it for every such check aboard counts here as it does at a station.
  const ship = vehicleOf(actor), shipLines = ship ? aboardLines(ship, [`skill.${rolled}`, "skill.all"]) : [];
  const message = await prompt(actor, { mod: by.total + (lent?.value ?? 0), flavor: use ? `${label}: ${use.name}` : label, targets: [`skill.${rolled}`, "skill.all", ...((skill === "initiative") && (rolled !== skill) ? ["initiative"] : [])], untrained: !trainedNow, fast, optionTargets: ((rolled !== skill) && keeps) ? [`skill.${skill}`] : [],
    use: (carried.length || shipLines.length) ? { ...known, resolve: picked => { const r = known.resolve?.(picked) ?? {}; return { ...r, rerolls: [...(r.rerolls ?? []), ...carried], fixed: [...(r.fixed ?? []), ...shipLines] }; } } : known });
  if ( message && lent ) await markUsed(actor, [lent]);
  if ( message ) await asked?.done();
  if ( message && use?.spendsPower && actor.isOwner ) await unspentPower(actor, use.spendsPower)?.update({ "system.spent": true });
  if ( message && use && actor.isOwner ) {
    // What it costs: paid as it is made (salvaging a droid takes spare parts worth half of it).
    if ( work ) { message.sagaWork = work; if ( work.price ) { const { changeCredits } = await import("./ledger.mjs"); await changeCredits(actor, -work.price, use.name); } }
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
      if ( !item ) continue;
      if ( item.system.quantity > 1 ) await item.update({ "system.quantity": item.system.quantity - 1 });
      else await item.delete();
    }
    // What its result does.
    // Set against an attack made on the user: who made it, so that what the use does about that attack is for their damage alone.
    const struck = answered, shield = ally ? tokenIn(ally) : null;
    // (The attack it answers: whatever follows from that, a shot sent on or a word to its maker, reads it there. A name given already stands.)
    if ( struck && !message.flags?.[ID]?.answers ) message.sagaAnswers = struck.id;
    await message.update({ ...((struck && !message.flags?.[ID]?.answers) ? { [`flags.${ID}.answers`]: struck.id } : {}), [`flags.${ID}.useResult`]: { use: use.uuid, key: use.key, skill: rolled, ...(use.openTo ? { openTo: use.openTo } : {}), attacker: struck?.flags[ID].roll.actor ?? "", ...(shield ? { shield: { scene: shield.parent.id, token: shield.id } } : {}), targets: (asked?.widened() ? [...game.user.targets].filter(token => token.actor) : aimed).map(token => ({ scene: token.document.parent.id, token: token.id })) } });
    const { settleUse } = await import("./useresults.mjs");
    await settleUse(actor, message, message.flags?.[ID]?.roll?.total ?? message.rolls?.[0]?.total ?? 0, true);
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

  get title() { return this.actor ? U("panel.titleFor", { name: this.actor.name }) : U("panel.title"); }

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
    const uses = usesOf(lists, this.skill).filter(use => (!actor || mayUse(actor, use)) && (game.user.isGM || !actor || !use.trained || !!s?.trained || given.has(use.key) || opened));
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
  const options = (skill, on = "") => `<option value="">${escape(U("plain"))}</option>` + usesOf(lists, skill).map(use => `<option value="${escape(use.key)}"${use.key === on ? " selected" : ""}>${escape(use.name)}</option>`).join("");
  const content = `<div class="saga-roll-dialog">
    <div class="cover-line"><span class="who">${C("skill")}</span><select name="skill">${skills.map(key => `<option value="${key}"${key === firstSkill ? " selected" : ""}>${escape(game.i18n.localize(`SAGA.Skill.${key}`))}</option>`).join("")}</select></div>
    <div class="cover-line"><span class="who">${C("use")}</span><select name="use">${options(firstSkill ?? skills[0], firstUse)}</select></div>
    <div class="cover-line"><span class="who">${C("dc")}</span><input type="number" name="dc" value="${(firstUse && findUse(firstUse)?.dc) || ""}" step="1" placeholder="${escape(C("dcNone"))}"></div>
    <label class="saga-tick"><input type="checkbox" name="hidden"><span>${C("hidden")}</span></label>
    <fieldset><legend>${C("who")}</legend>${who.map((a, i) => `<label class="saga-tick"><input type="checkbox" name="who.${i}" checked><span>${escape(a.name)}</span></label>`).join("")}</fieldset>
  </div>`;
  const picked = await foundry.applications.api.DialogV2.prompt({
    window: { title: C("title"), icon: "fa-solid fa-bullhorn" }, classes: ["saga", "saga-roll-window"], position: { width: 420 }, content,
    ok: { label: C("ask"), callback: (event, button) => new foundry.applications.ux.FormDataExtended(button.form).object }, rejectClose: false,
    render: (event, dialog) => {
      const el = dialog.element ?? dialog;
      const skill = el.querySelector("select[name=skill]"), use = el.querySelector("select[name=use]"), dc = el.querySelector("input[name=dc]");
      skill.addEventListener("change", () => { use.innerHTML = options(skill.value); });
      // A use with one DC of its own offers it.
      use.addEventListener("change", () => { const u = usesOf(lists, skill.value).find(x => x.key === use.value); if ( u?.dc && !dc.value ) dc.value = u.dc; });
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
export async function postCall({ skill, alt = "", use = "", dc = null, hidden = false, actors, opposes = null, on = "" }) {
  const found = use ? findUse(use) : null, asked = [];
  for ( const a of actors ) { const who = await answererOf(a); asked.push((who !== a) ? { uuid: who.uuid, name: `${who.name} (${a.name})`, craft: a.uuid } : { uuid: a.uuid, name: a.name }); }
  return foundry.documents.ChatMessage.implementation.create({
    speaker: { alias: U("call.speaker") },
    content: `<div class="saga-call"></div>`,
    flags: { [ID]: { call: { skill, alt, use, useName: found?.name ?? "", dc, hidden, opposes, on, actors: asked } } }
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
  const seen = [...results.values()].filter(n => n !== null), best = (call.dc === null && seen.length > 1) ? Math.max(...seen) : null;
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
  box.innerHTML = `<div class="saga-card"><header class="sc-head"><b>${escape(title)}</b>${seesDc ? `<small>${escape(U("call.dcIs", { dc: call.dc }))}${call.hidden ? ` (${escape(U("call.secret"))})` : ""}</small>` : ""}</header>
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
    return rollUse(actor, skill, (call.use && (skill === call.skill)) ? findUse(call.use, actor) : null, { prompt: promptCheck, fast: event.shiftKey, call: { id: message.id, dc: call.dc, hidden: call.hidden } });
  });
}

/* -------------------------------------------- */

export function registerSkillUses() {
  // What goes with it and lives in files of its own.
  import("./traitwork.mjs").then(m => m.registerTraitWork());
  import("./nativeair.mjs").then(m => m.registerNativeAir());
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
  Hooks.on("updateChatMessage", (message, changed) => { if ( changed.flags?.[ID]?.roll?.call ) answered(message); });
  addTool("sagaCallCheck", { title: "SAGA.SkillUse.call.title", icon: "fa-solid fa-bullhorn", gm: true, open: () => openUsePanel(null) });
}
