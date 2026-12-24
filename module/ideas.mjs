/**
 * Adventure Ideas: what the GM's generators come up with, and the reckoning behind the law, new hazards and a battle's victory points.
 * Nothing here touches Foundry, except creatureItems() at the end, which fetches what a new beast is made of. The window is ideas-window.mjs, the tables ideas-data.mjs.
 */
import { SAGA } from "./config.mjs";
import { challengeDc } from "./challenge.mjs";
import { JOBS, JOB_ROLL, WORTH, CARGO, CARGO_TONS, CRIMES, WANTED, CONTACT, FAVORS, FEES, BAY, LAW, COURT, WORLD, BEASTS, NATURAL, HABITAT, QUALITIES, BEAST_FEATS, BEAST_SKILLS, MISSION_ROLL } from "./ideas-data.mjs";

/** So many sides. dice: () => 0..1, so that a test may load it. */
export const die = (sides, rnd = Math.random) => Math.floor(rnd() * sides) + 1;
const any = (list, rnd) => list[die(list.length, rnd) - 1];
const several = (list, n, rnd) => { const left = [...list], out = []; while ( left.length && (out.length < n) ) out.push(...left.splice(die(left.length, rnd) - 1, 1)); return out; };
/** The place in a table a roll comes to. */
export const placeIn = (table, roll) => table.findIndex(([upTo]) => roll <= upTo);
export const rollOn = (table, rnd) => placeIn(table, die(table.at(-1)[0], rnd));

/** A text with its numbers put in, for this challenge level. */
export const fill = (text, cl) => text.replace(/\{(?:cl([+-]\d+)?|credits:(\d+)|(\w+))\}/g, (all, plus, credits, how) => credits ? (credits * cl).toLocaleString("en-US") : how ? challengeDc(cl, how) : Math.max(1, cl + Number(plus ?? 0)));
/** The XP a target or a snag of this difficulty is worth to the party. */
export const worth = (how, cl) => 200 * Math.max(0, cl + WORTH[how]);

/* ---- Jobs, bounties, contacts, docking bays ---- */

/** A job of a kind, or of any: which target, two of its snags, what the ransom came to, and what is in the hold. */
export function rollJob(kind = "", { rnd, hold = 100 } = {}) {
  kind ||= JOB_ROLL[rollOn(JOB_ROLL, rnd)][1];
  const j = JOBS[kind];
  return { kind, aim: die(j.aims.length, rnd) - 1, snags: several([...j.snags.keys()], 2, rnd).sort((a, b) => a - b), ransom: j.ransom?.dice ? die(6, rnd) + die(6, rnd) + die(6, rnd) : 1, cargo: j.cargo ? rollCargo(hold, rnd) : [] };
}
/** A hold filled: [what, tons], the same kinds together, until there is no room. */
export function rollCargo(hold, rnd) {
  const out = new Map();
  let room = hold;
  for ( let i = 0; (room > 0) && (i < 200); i++ ) { const what = CARGO[die(20, rnd) - 1], tons = Math.min(room, CARGO_TONS[die(20, rnd) - 1]); out.set(what, (out.get(what) ?? 0) + tons); room -= tons; }
  return [...out];
}
/** What a job pays the party, all told, and the XP it is worth: its target's and each snag's. */
export function jobPay(job, cl) {
  const j = JOBS[job.kind], ransom = j.ransom ? job.ransom * j.ransom.each * cl : 0;
  return { ransom, pay: j.ransom ? Math.round(ransom * j.cut) : j.pay * cl, xp: worth(j.aims[job.aim][0], cl) + job.snags.reduce((n, i) => n + worth(j.snags[i][0], cl), 0) };
}

/** Somebody with a price on their head. level: the heroes', for one who is an adventure of their own. */
export function rollBounty(level, rnd) {
  const who = WANTED[rollOn(WANTED, rnd)];
  return { crime: CRIMES[rollOn(CRIMES, rnd)][1], like: who[1], reward: who[2] || (2000 * level) };
}

/** An ally or a contact, from one roll of a d20 (each part of it can be changed after). */
export function rollContact(rnd) {
  const row = CONTACT[rollOn(CONTACT, rnd)];
  return { ally: false, level: row[1], key: row[2], more: row[3], attitude: row[4], skill: any(FAVORS, rnd) };
}
/** What they are to the heroes: their level, their skill check (trained), what they can lend, and what a contact asks for it. */
export function contactOf(c, heroes) {
  const level = Math.max(1, heroes + c.level), fee = FEES[c.attitude];
  return { level, check: Math.floor(level / 2) + 5 + c.key + c.more, lends: level * 1000, fee: c.ally ? 0 : (typeof fee === "number") ? Math.round(500 * level * fee) : null, favor: (!c.ally && (typeof fee === "string")) ? fee : "", refuses: !c.ally && (fee === null) };
}

export const rollBay = rnd => ({ ...Object.fromEntries(Object.entries(BAY).map(([k, t]) => [k, rollOn(t, rnd)])), ...stockToday(rnd) });
/** Today's luck with fuel, supplies and parts: a d20 for each. */
export const stockToday = rnd => ({ today: { fuel: die(20, rnd), food: die(20, rnd), mechanic: die(20, rnd) } });
/** What a bay charges, and what it has none of today: what a ship's bill in port goes by. */
export function bayPrices(bay) {
  const at = k => BAY[k][bay[k]][1], out = k => (bay.today?.[k] ?? 20) <= (at(k).stock ?? 0);
  return { docking: at("security").day, storage: at("security").day * 10, fuel: at("fuel").each, supplies: at("food").each, maintenance: at("mechanic").each, out: [out("fuel") && "fuel", out("food") && "supplies", out("mechanic") && "maintenance"].filter(Boolean) };
}

/* ---- The law ---- */

const RANKS = Object.keys(LAW);
/** The prosecution's bonus: 10, and 5 for each step above a minor misdemeanor; 5 less for each time it is tried again. */
export const prosecutor = (rank, again = 0) => 10 + (5 * Math.max(0, RANKS.indexOf(rank) - 1)) - (5 * again);
/** The DC to talk a sentence down: 10, and 5 for each step above a citation and each conviction before. */
export const pleaDc = (rank, priors = 0) => 10 + (5 * RANKS.indexOf(rank)) + (5 * priors);

/** A hearing: the court moves a step toward whoever won by 5 or more. The verdict once there is one: it is won over or lost, or stood where it is for three hearings. */
export function hearing(trial, defense, prosecution) {
  const by = defense - prosecution, to = Math.max(0, Math.min(4, trial.at + ((by >= 5) ? 1 : (by <= -5) ? -1 : 0)));
  const still = (to === trial.at) ? trial.still + 1 : 1, says = COURT[to];
  return { ...trial, at: to, still, log: [...trial.log, { defense, prosecution, to: says }], verdict: (to === 4) ? "acquitted" : (to === 0) ? "guilty" : (still >= 3) ? { friendly: "lesser", indifferent: "hung", unfriendly: "minimum" }[says] : "" };
}
/** How long each hearing takes: an hour each on the first day, then a day each to the end of the first week, then a week. */
export const hearingTakes = n => (n <= 8) ? "hour" : (n <= 12) ? "day" : "week";

/**
 * A sentence. how: "guilty" (pleaded), "convicted", or "minimum" (the least the law allows). persuasion, bureaucracy: "" (not tried or failed), "made", "well" (by 10 or more).
 * @returns {{fine: number, time: object|string|null, cut: number, jail: string}} jail: for a misdemeanor, what the judge may do instead of cutting both
 */
export function sentence({ rank, priors = 0, how = "convicted", persuasion = "", bureaucracy = "" }) {
  const law = LAW[rank], at = Math.min(2, priors), made = [persuasion, bureaucracy].filter(Boolean).length, well = [persuasion, bureaucracy].includes("well");
  const cut = (how === "minimum") ? 0.75 : (how === "guilty") ? (made ? 0.75 : 0.5) : ((made > 1) || well) ? 0.75 : made ? 0.5 : 0;
  const time = law.time[at], jail = (rank.endsWith("Misdemeanor") && (how === "convicted") && cut) ? ((cut === 0.75) ? Math.round(law.fine[at] / 2) : law.fine[at]) : null;
  return { fine: Math.round(law.fine[at] * (1 - cut)), time: Array.isArray(time) ? shorter(time, 1 - cut) : time, cut, jail };
}
const LESS = { year: ["month", 10], month: ["week", 7], week: ["day", 5] };
/** So much of a length of time, in the units it is said in: never less than one of them. A year is 10 months, a month 7 weeks, a week 5 days. */
export function shorter([n, unit], share) {
  n *= share;
  while ( (n < 1) && LESS[unit] ) { n *= LESS[unit][1]; unit = LESS[unit][0]; }
  return [(unit === "day") ? Math.ceil(n) : Math.round(n * 2) / 2, unit];
}

/* ---- New worlds ---- */

/** Whether a table is asked, for the world as it stands. */
export const asked = (w, k) => !WORLD[k].skip?.(w) && !(WORLD[k].peopled && (w.people === 0));
/** A world: the place in each table. */
export function rollWorld(rnd) {
  const w = {};
  for ( const k of Object.keys(WORLD) ) w[k] = rollOn(WORLD[k].rows, rnd);
  return w;
}

const SIZES = Object.keys(BEASTS), size = s => SIZES.indexOf(s);
const bab = level => Math.floor(level * 0.75);
/** Whether a beast may have this quality, or this feat (with those it has already). */
export function mayHave(b, name) {
  const q = QUALITIES[name];
  return (!q.habitat || (q.habitat === b.habitat)) && (!q.armor || (b.armor > 0)) && (!q.weapon || q.weapon.some(w => b.weapons.includes(w))) && (!q.least || (size(b.size) >= size(q.least))) && (!q.most || (size(b.size) <= size(q.most)));
}
export function mayLearn(b, name, others = b.feats) {
  const f = BEAST_FEATS[name], a = beastAbilities(b);
  return (!f.str || (a.str >= f.str)) && (!f.dex || (a.dex >= f.dex)) && (!f.bab || (bab(b.level) >= f.bab)) && (!f.feat || others.includes(f.feat)) && (!f.least || (size(b.size) >= size(f.least)));
}
export const featsAt = level => 1 + Math.floor(level / 3);
/** Its abilities: its size's, and one point more at every fourth level, in Strength or, for a small one, Dexterity. */
export function beastAbilities(b) { const a = { ...BEASTS[b.size].abilities }; a[(size(b.size) < size("medium")) ? "dex" : "str"] += Math.floor(b.level / 4); return a; }
/** What it can no longer have, once something else about it changed, is dropped, and feats are filled up to its level. */
export function settleBeast(b, rnd) {
  b.qualities = b.qualities.filter(q => mayHave(b, q));
  const feats = []; for ( const f of b.feats ) if ( !feats.includes(f) && mayLearn(b, f, feats) ) feats.push(f);
  b.feats = feats.slice(0, featsAt(b.level));
  while ( b.feats.length < featsAt(b.level) ) { const open = Object.keys(BEAST_FEATS).filter(f => !b.feats.includes(f) && mayLearn(b, f)); if ( !open.length ) break; b.feats.push(any(open, rnd)); }
  return b;
}
/** A beast of this level: where it lives, its size, how it is armed, and up to two special qualities. */
export function rollBeast(level, rnd) {
  const habitat = any(Object.keys(HABITAT), rnd), able = ["small", "medium", "medium", "large", "large", "huge", "gargantuan"].slice(0, (level < 3) ? 4 : (level < 7) ? 6 : 7);
  const b = { name: "", level, size: any(able, rnd), habitat, move: HABITAT[habitat].move ?? "", sense: HABITAT[habitat].sense ?? any(["", "lowLightVision", "darkvision"], rnd), armor: die(level + 1, rnd) - 1, weapons: several(Object.keys(NATURAL), die(2, rnd), rnd), skill: any(BEAST_SKILLS, rnd), qualities: [], feats: [] };
  b.qualities = several(Object.keys(QUALITIES).filter(q => mayHave(b, q)), die(3, rnd) - 1, rnd);
  return settleBeast(b, rnd);
}
/** The beast as data for an actor. items: what creatureItems() fetched for it. */
export function beastData(b, items = [], name = b.name) {
  const base = BEASTS[b.size], a = beastAbilities(b), con = Math.floor((a.con - 10) / 2), hp = Math.max(b.level, Math.floor(b.level * (4.5 + con))), space = Math.max(1, SAGA.sizes?.[b.size]?.space ?? SAGA.vehicleSizes[b.size]?.space ?? 1);
  const half = Math.floor(b.level / 2), str = Math.floor((a.str - 10) / 2), natural = (n, system) => ({ name: n, type: "weapon", img: "icons/svg/pawprint.svg", system: { natural: true, ranged: false, range: "", group: "", carry: "held", hands: 0, ...system } });
  const weapons = b.weapons.map(w => natural(w, { damage: base[NATURAL[w][0]], damageType: NATURAL[w][1], description: (w === "Claw") ? "<p>It has two of them.</p>" : (w === "Tail Slap") ? "<p>Reaches one square farther.</p>" : "" }));
  const armed = QUALITIES.Poison.weapon.find(w => b.weapons.includes(w)), hazard = (n, system) => ({ name: n, type: "hazard", img: "icons/svg/hazard.svg", system });
  const made = { Poison: () => hazard("Poison", { attack: 10, defense: "fortitude", steps: -1, livingOnly: true, kinds: ["poison"], keywords: ["Poison"], onDamage: [armed], recurs: "ownerTurn", skills: [{ skill: "treatInjury", dc: 15, requires: "", text: "Cures it.", ends: true }], description: `<p>When its ${armed} damages a living creature, the poison attacks: -1 step on a hit, each round until it is cured. At the bottom of the track the creature is immobilized, not unconscious.</p>` }),
    Constrict: () => hazard("Constrict", { defense: "", crushDamage: `2d6+${str + half}`, trigger: "It crushes a creature it has grappled.", keywords: ["Crush"], description: "<p>Having grappled a foe it can pin and crush it, for more damage.</p>" }),
    Devour: () => hazard("Devour", { defense: "", onDamage: ["Bite"], grabs: "grapple", trigger: "Its bite hits a creature small enough to swallow.", special: `With the grapple won, it devours the creature: 1d8+${str + half} damage each round. At 0 hit points it is swallowed whole, for 1d6 acid damage each round.`, description: "<p>When its bite hits a creature at least two sizes smaller, it may make a grapple check at its full bonus as a free action; if that succeeds, it begins devouring the creature.</p>" }) };
  return { name: name || b.name || "Beast", type: "npc", img: "icons/svg/pawprint.svg", prototypeToken: { name: name || b.name || "Beast", actorLink: false, disposition: -1, width: space, height: space },
    system: { level: b.level, size: b.size, abilities: Object.fromEntries(Object.entries(a).map(([k, value]) => [k, { value }])), hp: { value: hp, max: hp }, speed: base.speed.walk, speeds: b.move ? [{ mode: b.move, squares: base.speed[b.move] }] : [], senses: [...new Set([b.sense, b.qualities.includes("Tremorsense") ? "tremorsense" : "", b.qualities.includes("Scent") ? "scent" : ""])].filter(Boolean).map(kind => ({ kind, range: null })),
      defenses: { reflex: { misc: 0, naturalArmor: b.armor } }, skills: { [b.skill]: { trained: true } } }, items: [...items, ...weapons, ...b.qualities.filter(q => QUALITIES[q].made).map(q => made[q]())] };
}

/** Dice that come to about so much, of a kind of die, and what is added: "2d12+1". */
export function diceFor(average, sides) {
  if ( average <= 0 ) return "";
  const each = (sides + 1) / 2, n = Math.max(1, Math.floor(average / each)), more = Math.round(average - (n * each));
  return `${n}d${sides}${(more > 0) ? `+${more}` : (more < 0) ? more : ""}`;
}
/** A new hazard's numbers by its challenge level: +2 to hit, 10 damage and half its level, 5 less for each step it moves the target. */
export function hazardNumbers(h) {
  const average = Math.max(0, 10 + (h.cl / 2) - (5 * h.steps));
  return { attack: h.cl + 2, average, damage: diceFor(average, h.die) };
}
export function hazardData(h) {
  const n = hazardNumbers(h);
  return { name: h.name || "Hazard", type: "hazard", img: "icons/svg/hazard.svg", system: { cl: h.cl, keywords: [h.made ? "Artificial" : "Natural"], trigger: h.trigger, attack: n.attack, defense: h.defense, damage: n.damage, damageType: n.damage ? h.type : "", halfOnMiss: h.half && !!n.damage, steps: -h.steps, persistent: h.steps ? h.persistent : false, prone: h.prone,
    area: h.radius ? "burst" : "", areaRadius: Math.max(1, h.radius), recurs: h.recurs, skills: h.skills.map(s => ({ skill: s.skill, dc: challengeDc(h.cl, s.how), requires: "", text: s.text, ends: s.ends })) } };
}

/* ---- War stories ---- */

export const rollMission = rnd => MISSION_ROLL[rollOn(MISSION_ROLL, rnd)][1];
/** How a battle stands by the heroes' missions: victory points, defeat points, and which way it swings once all of them are over. */
export function battleStands(missions) {
  const won = missions.filter(m => m.result === "won").length, lost = missions.filter(m => m.result === "lost").length, open = missions.length - won - lost;
  return { won, lost, open, swing: (won > lost) ? "won" : (lost > won) ? "lost" : "even" };
}

/* ---- What a beast is made of ---- */

/** Its class, the trait of where it lives, its feats and its special qualities, from the compendiums. */
export async function creatureItems(b) {
  const out = [], names = [["classes", "Beast"], ...(b.habitat ? [["abilities", b.habitat]] : []), ...b.feats.map(f => ["feats", f]), ...b.qualities.filter(q => !QUALITIES[q].made).map(q => ["abilities", q])];
  for ( const [from, name] of names ) {
    const pack = game.packs.get(`saga-edition.${from}`), e = pack ? (await pack.getIndex()).find(x => x.name === name) : null;
    if ( !e ) continue;
    const data = (await pack.getDocument(e._id)).toObject();
    delete data._id; delete data.folder;
    if ( from === "classes" ) data.system.levels = b.level;
    out.push(data);
  }
  return out;
}
