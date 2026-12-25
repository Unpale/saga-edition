// What answers a power, an attack or damage and is judged afterwards: a Force regimen's card, the attacks and damage a Destiny Point
// reaches back to, an option's own circumstances, hit points given back by what answers damage, and the defense a check stands in for.
import { pathToFileURL } from "node:url"; import path from "node:path"; import fs from "node:fs";
const sys = process.argv[2];
globalThis.foundry ??= { utils: {}, data: { fields: {} }, abstract: {} };
globalThis.fromUuidSync ??= () => ({ system: { versus: "will" } });
const load = f => import(pathToFileURL(path.join(sys, "module", f)));
const M = await load("modifiers.mjs"), T = await load("triggers.mjs"), E = await load("effects.mjs"), F = await load("force.mjs"), D = await load("destiny.mjs"), P = await load("powerdeeds.mjs"), { SAGA } = await load("config.mjs");
let bad = 0, n = 0; const eq = (name, got, want) => { n++; if ( JSON.stringify(got) !== JSON.stringify(want) ) { bad++; console.log("FAIL", name, JSON.stringify(got), "wanted", JSON.stringify(want)); } };
const pack = f => JSON.parse(fs.readFileSync(path.join(sys, "packs/_source", f), "utf8")).system;

// Channel Aggression: only against one flanked or flat-footed, as the attack window has it.
const settled = new Set(SAGA.whenUndecided), channel = pack("talents/dark-side-devotee--channel-aggression.json").modifiers[0], holds = when => M.circumstancesHold(channel, when, settled);
eq("one of several circumstances", [holds([]), holds(["melee"]), holds(["flanking"]), holds(["targetFlatFooted"])], [false, false, true, true]);
eq("all of the others", [M.circumstancesHold({ when: ["flanking", "aim"] }, ["flanking"], settled), M.circumstancesHold({ when: ["flanking"] }, ["flanking"], settled), M.circumstancesHold({}, [], settled), M.circumstancesHold(undefined, [], settled)], [false, true, true, true]);
eq("what the window cannot tell is left to the player", M.circumstancesHold({ whenAny: ["targetDroid", "flanking"] }, [], settled), true);

// Negate Energy: the hit points come after the damage is dealt again. Not for what only cuts damage, nor for a plain heal.
const negate = pack("force-powers/negate-energy.json").effects;
eq("heals after the damage", negate.map(E.healsAfter), negate.map(d => !!d.heal)); eq("some of them heal", negate.some(E.healsAfter), true);
eq("a plain heal waits for nothing", E.healsAfter({ applies: "self", heal: "5", modifiers: [] }), false);

// Improved Riposte and Improved Redirect: a hit by the card, with or without damage.
const roll = (o, v = {}) => ({ natural: 10, total: 20, actor: "A", card: { attack: true }, verdict: { kind: "attack", defense: 20, target: "T", ...v }, ...o });
eq("a hit", [T.cardHits(roll({})), T.cardHits(roll({ total: 19 })), T.cardHits(roll({ natural: 20, total: 5 })), T.cardHits(roll({ natural: 1, total: 40 })), T.cardHits(roll({}, { kind: "versus" })), T.cardHits(undefined)], [true, false, true, false, false, false]);

// A regimen's card: judged once, again when its band changes, and not after the day it counts for.
eq("a regimen judged again", [F.regimenChanged({ at: 0 }, 0, 10), F.regimenChanged({ dc: 0, at: 0 }, 18, 10), F.regimenChanged({ dc: 18, at: 0 }, 18, 10), F.regimenChanged({ dc: 18, at: 0 }, 0, 10), F.regimenChanged({ dc: 0, at: 0 }, 18, 24 * 3600)], [true, true, false, true, false]);

// What a Destiny Point reaches back to.
const msg = (id, f) => ({ id, flags: { "saga-edition": f } }), ids = list => list.map(m => m.id), row = share => [{ scene: "s", token: "t", share }];
const said = [msg("hit", { roll: roll({}) }), msg("miss", { roll: roll({ total: 3 }) }), msg("other", { roll: roll({}, { target: "U" }) }), msg("power", { roll: { ...roll({}), card: {} } }),
  msg("area", { roll: { ...roll({}), verdict: null, area: row("half") } }), msg("cleared", { roll: { ...roll({}), verdict: null, area: row("none") } }), msg("words", {})];
eq("the attacks that hit", ids(D.hitsOn(said, "T", ["s.t"])), ["area", "hit"]);
const hurt = (actor, o = {}) => ({ undo: { actor }, dealt: { amount: 9 }, ...o });
eq("damage to others that stands", ids(D.hurtOthers([msg("a", hurt("U")), msg("mine", hurt("T")), msg("undone", hurt("U", { undone: true })), msg("none", hurt("U", { dealt: { amount: 0 } })), msg("b", hurt("V"))], "T")), ["b", "a"]);

// The defense a power meets, by its card: one that lends a check for Will answers only what meets Will.
eq("the defense met", [P.metBy({ roll: { verdict: { versus: "will" } } }), P.metBy({ roll: { verdict: { versus: "fortitude" } }, power: { ctx: { item: "x" } } }), P.metBy({ roll: { verdict: null }, power: { ctx: { item: "x" } } }), P.metBy({ roll: {} })], ["will", "fortitude", "will", ""]);
eq("The Will to Resist lends its check for Will", pack("skill-uses/use-the-force-the-will-to-resist.json").effects.filter(e => e.lendsResult).map(e => e.lendsDefense), ["will"]);

// Two requests of the same name to the GM's client would answer for one another.
const names = fs.readdirSync(path.join(sys, "module")).filter(f => f.endsWith(".mjs")).flatMap(f => [...fs.readFileSync(path.join(sys, "module", f), "utf8").matchAll(/^\s*onRelay\("(\w+)"/gm)].map(m => m[1]));
eq("each request has a name of its own", names.filter((x, i) => names.indexOf(x) !== i), []);
console.log(`${n - bad} pass ${bad} fail`); if ( bad ) process.exit(1);
