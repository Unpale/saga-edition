// Round 11, helper B: an armor's own condition track (module/itemtargets.mjs, module/parts.mjs). node tools/tests/round11b.mjs "<system folder>"
import { pathToFileURL } from "node:url"; import path from "node:path"; import fs from "node:fs";
globalThis.foundry = { utils: {}, data: { fields: {} }, abstract: {}, applications: { api: { ApplicationV2: class {} } } }; globalThis.Hooks = { on() {}, once() {} };
const root = process.argv[2] ?? path.resolve(".");
const at = f => pathToFileURL(path.join(root, f)), read = f => fs.readFileSync(path.join(root, f), "utf8");
const IT = await import(at("module/itemtargets.mjs")), P = await import(at("module/parts.mjs")), W = await import(at("module/walls.mjs")), { SAGA } = await import(at("module/config.mjs"));
let bad = 0, n = 0; const eq = (name, got, want) => { n++; if ( JSON.stringify(got) !== JSON.stringify(want) ) { bad++; console.log("FAIL", name, JSON.stringify(got), "wanted", JSON.stringify(want)); } };
const flags = o => ({ "saga-edition": { object: o } }), suit = (o, system = {}) => ({ flags: flags(o), system });

// Each step's penalty to the wearer's Reflex Defense; at the last the suit is disabled: it gives nothing and takes nothing.
eq("the penalty by step", [0, 1, 2, 3, 4, 5, 6].map(steps => IT.suitPenalty(suit({ steps }))), [0, -1, -2, -5, -10, 0, 0]);
eq("no suit, one not working", [IT.suitPenalty(null), IT.suitPenalty(undefined), IT.suitPenalty(suit({ steps: 2 }, { broken: true })), IT.suitPenalty({ system: {} })], [0, 0, 0, 0]);
// What it took before it had a track still counts.
eq("the older record", [IT.hurtOf({ "saga-edition": { hurt: 7 } }), IT.hurtOf({ "saga-edition": { hurt: 7, object: { taken: 2, steps: 1 } } })], [{ taken: 7, steps: 0, destroyed: false }, { taken: 2, steps: 1, destroyed: false }]);

// The hit a suit takes, at a Medium wearer's: damage reduction 5, 10 hit points, threshold 15. Two hits, one track.
const f = P.hitFigures("weapon", {}, "medium"), big = P.hitFigures("weapon", {}, "huge");
eq("a hit under the threshold", W.hitStretch(f, {}, 12), { dealt: 7, taken: 7, steps: 0, down: false, destroyed: false });
eq("a second one disables it", W.hitStretch(f, { taken: 7 }, 12), { dealt: 7, taken: 14, steps: 0, down: true, destroyed: false });
eq("out of hit points by a hit that reaches the threshold: destroyed", W.hitStretch(f, {}, 20), { dealt: 15, taken: 15, steps: 1, down: true, destroyed: true });
eq("the threshold met and hit points left: a step", W.hitStretch({ ...big, threshold: 15 }, { steps: 1 }, 25), { dealt: 15, taken: 15, steps: 2, down: false, destroyed: false });
eq("the fifth step disables", W.hitStretch({ dr: 0, hp: 100, threshold: 5 }, { steps: 4 }, 5), { dealt: 5, taken: 5, steps: 5, down: true, destroyed: false });
eq("stun and ion on a thing", [P.harmsThing(11, "stun"), P.harmsThing(11, "", ["stun"]), P.harmsThing(11, "ion"), P.harmsThing(11, "", ["energy"])], [0, 0, 5, 11]);

// Which figures an armor has: a weapon's of its wearer's size where a part says so, its own otherwise.
const wear = (part, size = "medium") => { const armor = { id: "a", type: "armor", system: { objectHp: 5, objectDr: 5, objectThreshold: 10, objectBreak: 15 }, flags: {} }; armor.parent = { system: { size }, itemTypes: { upgrade: part ? [{ system: { fittedTo: "a", ...part } }] : [] } }; return armor; };
const own = { dr: 5, hp: 5, threshold: 10, breakDc: 15 };
eq("whose figures", [IT.figuresOf(wear(null)), IT.figuresOf(wear({ takesHitsAs: "own" })), IT.figuresOf(wear({ takesHitsAs: "weapon" })), IT.figuresOf(wear({ takesHitsAs: "weapon" }, "large")).threshold, IT.figuresOf(wear({ takesHitsAs: "weapon", off: true })), IT.figuresOf(null)],
  [own, own, SAGA.objects.weapon.medium, 17, own, null]);
// (What an upgrade changes of the armor as an object counts on top of the weapon's figures: ArmorData.asObject.)
const tough = wear({ takesHitsAs: "weapon" }); tough.system.asObject = row => ({ objectDr: row.dr + 2, objectHp: row.hp * 1.5, objectThreshold: row.threshold, objectStrength: row.strength, objectBreak: row.breakDc });
eq("with its upgrades", IT.figuresOf(tough), { dr: 7, hp: 15, threshold: 15, strength: 20, breakDc: 20 });

// Set by the GM.
eq("set on the track", [IT.setOnTrack({}, 2, { hp: 10 }), IT.setOnTrack({}, 5, { hp: 10 }), IT.setOnTrack({}, 9, { hp: 10 }), IT.setOnTrack({}, -1, { hp: 10 })], [{ steps: 2, broken: false }, { steps: 5, broken: true }, { steps: 5, broken: true }, { steps: 0, broken: false }]);
eq("taken up from the last step", [IT.setOnTrack({ steps: 5 }, 4, { hp: 10, broken: true }), IT.setOnTrack({ steps: 5, taken: 10 }, 4, { hp: 10, broken: true }), IT.setOnTrack({ steps: 5 }, 4, { hp: 10, broken: true, stripping: true })].map(x => x.broken), [false, true, true]);
eq("not working for another reason stays so", IT.setOnTrack({ steps: 1 }, 0, { hp: 10, broken: true }), { steps: 0, broken: true });

// A part of a suit that is not working answers nothing.
const wearer = broken => ({ items: { get: () => ({ id: "a", type: "armor", system: { equipped: true, broken } }) } });
eq("a part of a broken suit", [P.partAnswers(wearer(false), { system: { fittedTo: "a" } }, {}), P.partAnswers(wearer(true), { system: { fittedTo: "a" } }, {})], [true, false]);
// The penalty goes to Reflex Defense and to nothing else.
eq("Reflex Defense alone", [read("module/data/actor.mjs").split("\n").filter(l => /total = |\+ .*conditionPenalty/.test(l) && l.includes("d.reflex.suit")).length, (read("module/data/actor.mjs").match(/\+ d\.reflex\.suit/g) ?? []).length], [1, 1]);
const lang = JSON.parse(read("lang/en.json")).SAGA;
eq("its words are there", [lang.Armor.condition, lang.Armor.conditionTip, lang.ItemTarget.bottom, lang.ItemTarget.rowStep, lang.Part.armorStep, lang.Part.armorDestroyed, lang.Part.logDestroyed].filter(x => !x), []);

console.log(`${n - bad} pass ${bad} fail`); process.exit(bad ? 1 : 0);
