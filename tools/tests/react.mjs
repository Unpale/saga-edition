// What may still be answered: how long a card stays open to reactions.
import { pathToFileURL } from "node:url"; import path from "node:path";
const sys = process.argv[2];
globalThis.foundry = { utils: { escapeHTML: s => s }, data: { fields: {} }, abstract: {}, dice: {}, applications: { api: { ApplicationV2: class {}, HandlebarsApplicationMixin: c => c } } }; globalThis.game = {}; globalThis.Hooks = { on() {}, once() {} }; globalThis.CONFIG = {};
const R = await import(pathToFileURL(path.join(sys, "module", "reactions.mjs")));
let bad = 0, n = 0; const eq = (name, got, want) => { n++; if ( JSON.stringify(got) !== JSON.stringify(want) ) { bad++; console.log("FAIL", name, JSON.stringify(got), "wanted", JSON.stringify(want)); } };
// recentAmong(index, count, timestamp, since, fighting)
eq("among the newest twenty", [R.recentAmong(99, 100, 5, 10, false), R.recentAmong(80, 100, 5, 10, false), R.recentAmong(79, 100, 5, 10, false), R.recentAmong(-1, 100, 5, 10, false)], [true, true, false, false]);
eq("older, but of the turn now played", [R.recentAmong(50, 100, 20, 10, true), R.recentAmong(50, 100, 20, 10, false), R.recentAmong(50, 100, 5, 10, true), R.recentAmong(50, 500, 20, 10, true)], [true, false, false, false]);
eq("farther from somebody now", R.fartherNow({ a: 2, b: 3 }, { a: 3, b: 3, c: 9 }), ["a"]);
console.log(bad ? `${bad} of ${n} failed` : `${n} pass 0 fail`); if ( bad ) process.exitCode = 1;
