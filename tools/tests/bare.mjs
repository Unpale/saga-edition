// Bare hands by size and appendage, damage of which a part has a type of its own, and what the sources say of worn gear.
import { pathToFileURL } from "node:url";
import fs from "node:fs";
globalThis.foundry = { utils: { escapeHTML: s => s }, applications: { api: { ApplicationV2: class {}, DialogV2: class {}, HandlebarsApplicationMixin: c => c } }, abstract: { TypeDataModel: class {}, DataModel: class {} }, data: { fields: new Proxy({}, { get: () => class {} }) }, documents: {}, dice: {} };
globalThis.game = {}; globalThis.Hooks = { on() {}, once() {} }; globalThis.CONFIG = {};
const root = process.argv[2], at = f => import(pathToFileURL(`${root}/module/${f}`));
const { bareDice } = await at("unarmed.mjs"), D = await at("damage.mjs"), M = await at("modifiers.mjs");
let pass = 0, fail = 0; const eq = (n, a, b) => { if ( JSON.stringify(a) === JSON.stringify(b) ) pass++; else { fail++; console.log("FAIL", n, JSON.stringify(a), "want", JSON.stringify(b)); } };
eq("flesh", ["fine", "tiny", "small", "medium", "large", "huge", "gargantuan", "colossal"].map(s => bareDice(s)), ["1", "1d2", "1d3", "1d4", "1d6", "1d8", "2d6", "3d6"]);
eq("better by a step", [bareDice("tiny", { steps: 1 }), bareDice("medium", { steps: 2 }), bareDice("fine", { steps: 1 }), bareDice("colossal", { steps: 1 })], ["1d3", "1d8", "1d2", "3d6"]);
eq("droids: the best appendage", [bareDice("medium", { droid: ["hand", "claw"] }), bareDice("medium", { droid: ["hand", "tool"] }), bareDice("colossal", { droid: ["claw", "hand"] })], ["1d4", "1d3", "2d8"]);
eq("nothing to strike with", [bareDice("medium", { droid: [] }), bareDice("tiny", { droid: ["probe"] })], ["", ""]);
// A hit of 20, 5 of it fire.
const types = ["slashing", "fire"], typed = [{ type: "fire", amount: 5 }], fire = { value: 10, only: ["fire"] };
eq("how much of it", [D.shareOf(["fire"], types, typed), D.shareOf(["slashing"], types, typed), D.shareOf(["fire"], types), D.shareOf(["cold"], types, typed)], [5, null, null, 0]);
eq("reduction against fire takes only the fire", [D.applicableDR([fire], types, [], typed), D.applicableDR([fire], types)], [5, 10]);
eq("reduction fire gets past still counts", [D.applicableDR([{ value: 10, bypass: ["fire"] }], types, [], typed), D.applicableDR([{ value: 10, bypass: ["fire"] }], types)], [10, 0]);
// The dice that are of the type: a talent's own, or one of the weapon's.
const mods = list => M.rollModifiers(M.collectModifiers([{ name: "A", type: "talent", system: { modifiers: list } }]).reminders, ["damage.melee"], "", {});
eq("dice of its own", mods([{ target: "damage.melee", extraDamage: "1d6", extraType: "fire" }]).typed, [{ type: "fire", extra: "1d6", dice: 0 }]);
eq("one of the weapon's", mods([{ target: "damage.melee", extraType: "fire", extraTypeDice: 1 }]).typed, [{ type: "fire", extra: "", dice: 1 }]);
eq("the type alone", mods([{ target: "damage.melee", extraType: "fire" }]).typed, undefined);
const read = f => JSON.parse(fs.readFileSync(`${root}/packs/_source/${f}.json`, "utf8")).system;
eq("worn where", [read("equipment/neural-band").wear, read("equipment/flight-suit").wear, read("equipment/neural-band").carry], ["head", "body", "worn"]);
eq("sight and hearing", [read("force-powers/force-slam").needsSight, read("force-powers/force-scream").needsHearing, !!read("force-powers/force-scream").needsSight], [true, true, false]);
// Bare hands are a simple weapon: what counts with those counts with them, and nothing else does.
const { SAGA } = await at("config.mjs"); globalThis.CONFIG.SAGA = SAGA;
const withGroup = group => M.rollModifiers(M.collectModifiers([{ name: "A", type: "talent", system: { modifiers: [{ target: "damage.melee", value: 2, group }] } }]).reminders, ["damage.melee"], "Unarmed", {}).bonus;
eq("simple weapons take in bare hands", [withGroup("Simple Weapons"), withGroup("Unarmed"), withGroup("Lightsabers")], [2, 2, 0]);
console.log(pass, "pass", fail, "fail");
if ( fail ) process.exit(1);
