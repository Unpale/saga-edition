// The optional dark side rules: when a rise may be resisted, what may be borrowed, and what is done once a level.
import { pathToFileURL } from "node:url"; import fs from "node:fs";
globalThis.foundry = { utils: { deepClone: structuredClone, escapeHTML: s => s }, applications: { api: { ApplicationV2: class {} } } }; globalThis.Hooks = { on() {}, once() {} };
const load = m => import(pathToFileURL(`${process.argv[2]}/module/${m}.mjs`));
const R = await load("temptation"), { SAGA } = await load("config");
let pass = 0, fail = 0; const eq = (n, a, b) => { if ( JSON.stringify(a) === JSON.stringify(b) ) pass++; else { fail++; console.log("FAIL", n, JSON.stringify(a), "want", JSON.stringify(b)); } };
eq("over half their Wisdom", [6, 7, 11].map(s => R.resistDc(s, 12)), [0, 12, 16]);
eq("an odd Wisdom", [6, 7].map(s => R.resistDc(s, 13)), [0, 12]);
eq("lost to it", R.resistDc(12, 12), 0);
const src = `${process.argv[2]}/packs/_source/talents`, talents = fs.readdirSync(src).map(f => JSON.parse(fs.readFileSync(`${src}/${f}`))), names = known => R.borrowable(talents, known).map(t => t.name);
eq("the trees exist", SAGA.temptingTrees.filter(t => !talents.some(x => x.system.tree === t)), []);
eq("a prerequisite first", [names([]).includes("Power of the Dark Side"), names([]).includes("Swift Power"), names(["power of the dark side"]).includes("Swift Power")], [true, false, true]);
eq("no other tree", [...new Set(R.borrowable(talents, []).map(t => t.system.tree))].sort(), ["Dark Side", "Dark Side Devotee", "Sith"]);
eq("once a level", [R.thisLevel(undefined, 1), R.thisLevel(4, 4), R.thisLevel(4, 5)], [true, false, true]);
const l = JSON.parse(fs.readFileSync(`${process.argv[2]}/lang/en.json`)).SAGA.Settings;
eq("each has its words", ["resistDarkSide", "borrowDarkness", "helpingHand", "slowAtonement"].filter(k => !l[k]?.name || !l[k]?.hint), []);
console.log(`${pass} pass, ${fail} fail`);
