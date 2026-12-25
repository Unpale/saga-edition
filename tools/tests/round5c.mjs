// Round 5 (fixer C): the pure parts of traitwork.mjs and nativeair.mjs. node tools/tests/round5c.mjs "<system folder>"
import { pathToFileURL } from "node:url";
globalThis.foundry = { utils: { escapeHTML: s => s }, applications: { api: { ApplicationV2: class {} } } }; globalThis.game = { i18n: { localize: k => k, format: k => k } };
const sys = process.argv[2];
const T = await import(pathToFileURL(sys + "/module/traitwork.mjs"));
const N = await import(pathToFileURL(sys + "/module/nativeair.mjs"));
let pass = 0, fail = 0;
const eq = (n, a, b) => { if ( JSON.stringify(a) === JSON.stringify(b) ) pass++; else { fail++; console.log("FAIL", n, JSON.stringify(a), "want", JSON.stringify(b)); } };

eq("a machine's traits", [T.machineTraits({}), T.machineTraits({ trait: "int", traitSpare: "str" })], [{ now: "", spare: "" }, { now: "int", spare: "str" }]);
eq("the first trait at its own DC, the second never under 30", [T.secondNeed(20, false), T.secondNeed(20, true), T.secondNeed(35, true)], [20, 30, 35]);
eq("what may still be fitted", [T.traitsLeft(["str", "dex", "int"], {}), T.traitsLeft(["str", "dex", "int"], { trait: "int" }), T.traitsLeft(["str", "dex", "int"], { trait: "int", traitSpare: "str" })], [["str", "dex", "int"], ["str", "dex"], ["dex"]]);
eq("the other brought in", T.turned({ trait: "int", traitSpare: "str" }), { now: "str", spare: "int" });
eq("half the cost for one who works at half", [T.traitPrice(1000), T.traitPrice(1000, true), T.traitPrice(1501, true)], [1000, 500, 751]);

eq("a world's name compared", [N.worldKey("Af'El"), N.worldKey("Uba IV"), N.worldKey(" dorin ")], ["afel", "ubaiv", "dorin"]);
eq("at home on its world", N.breathesFreely(["Dorin"], { world: { name: "Dorin", known: "" } }), "world");
eq("by the known world a GM's world was taken from", N.breathesFreely(["Af'El"], { world: { name: "The Dark World", known: "af-el" } }), "world");
eq("not behind a seal against that air", N.breathesFreely(["Dorin"], { world: { name: "Dorin" }, sealed: true }), "");
eq("not on another world, nor on none", [N.breathesFreely(["Dorin"], { world: { name: "Tatooine" } }), N.breathesFreely(["Dorin"], {})], ["", ""]);
eq("the GM's switch", [N.breathesFreely([], { nativeAir: true }), N.breathesFreely(["Dorin"], { nativeAir: true, sealed: true, world: { name: "Tatooine" } })], ["scene", "scene"]);
eq("a species with no home named needs its gear everywhere", N.breathesFreely([""], { world: { name: "", known: "" } }), "");
eq("the dice of a turn without the gear", [N.unsuitedDice([{ unsuitedDamage: "" }, { unsuitedDamage: " 1d6 " }]), N.unsuitedDice([{}])], ["1d6", ""]);

eq("gear made for another species", [N.notMadeFor("Kel Dor", ["Human"]), N.notMadeFor("Kel Dor", ["Kel Dor"]), N.notMadeFor("kel-dor", ["Kel Dor"]), N.notMadeFor("", ["Human"]), N.notMadeFor("Kel Dor", [])], [true, false, false, false, true]);

console.log(`${pass} pass ${fail} fail`);
if ( fail ) process.exit(1);
