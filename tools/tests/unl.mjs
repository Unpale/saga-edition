// Unleashed Abilities: who may use which.
import { pathToFileURL } from "node:url";
class Model { static defineSchema() { return {}; } }
globalThis.foundry = { utils: { escapeHTML: s => s }, applications: { api: { ApplicationV2: class {}, DocumentSheetV2: class {} } }, abstract: { TypeDataModel: Model, DataModel: Model }, data: { fields: new Proxy({}, { get: () => class {} }) } };
globalThis.game = {}; globalThis.Hooks = { on() {}, once() {} }; globalThis.CONFIG = {};
const { qualifies } = await import(pathToFileURL(process.argv[2] + "/module/unleashed.mjs"));
let pass = 0, fail = 0; const eq = (n, a, b) => { if ( a === b ) pass++; else { fail++; console.log("FAIL", n, a, "want", b); } };
const who = (names, ...rules) => ({ names: new Set(names), rules: new Set(rules) });
eq("without the feat", qualifies({ needs: [] }, who([])), false);
eq("nothing asked", qualifies({ needs: [] }, who([], "unleashed")), true);
eq("lacks what it builds on", qualifies({ needs: ["Cleave"] }, who([], "unleashed")), false);
eq("has what it builds on", qualifies({ needs: new Set(["Cleave"]) }, who(["cleave"], "unleashed")), true);
eq("not sensitive", qualifies({ needs: ["Force Blast"], sensitive: true }, who(["force blast"], "unleashed")), false);
eq("sensitive", qualifies({ needs: ["Force Blast"], sensitive: true }, who(["force blast"], "unleashed", "forceSensitivity")), true);
console.log(`${pass} pass, ${fail} fail`);
