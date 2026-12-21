
import { pathToFileURL } from "node:url"; import path from "node:path";
globalThis.foundry = { utils: {}, data: { fields: {} }, abstract: {}, applications: { api: { ApplicationV2: class {} } } }; globalThis.Hooks = { on() {}, once() {} };
const at = file => import(pathToFileURL(path.join(process.argv[2], file)));
const z = await at("module/senses.mjs"), c = await at("module/concealment.mjs");
let bad = 0, n = 0; const eq = (name, got, want) => { n++; if ( JSON.stringify(got) !== JSON.stringify(want) ) { bad++; console.log("FAIL", name, JSON.stringify(got), "wanted", JSON.stringify(want)); } };
const kinds = list => list.map(s => `${s.kind}${s.range === null ? "" : ":" + s.range}`).join(" ");

eq("from rule flags, with the usual reach", kinds(z.sensesOf({ rules: ["scent", "darkvision", "evasion"] })), "darkvision scent:10");
eq("its own entry: a reach of its own", kinds(z.sensesOf({ own: [{ kind: "scent", range: 4 }, { kind: "tremorsense", range: null }] })), "scent:4 tremorsense:100");
eq("species and own: the wider counts, and it is marked own", z.sensesOf({ rules: ["scent"], own: [{ kind: "scent", range: 4 }] }), [{ kind: "scent", range: 10, own: true }]);
eq("a feat widens it", kinds(z.sensesOf({ rules: ["scent"], totals: { "sense.scent": 20 } })), "scent:20");
eq("a feat for a sense it lacks does nothing", kinds(z.sensesOf({ rules: [], totals: { "sense.scent": 20 } })), "");
const nose = z.sensesOf({ rules: ["scent"] }), feet = z.sensesOf({ rules: ["tremorsense"] });
eq("scent in reach: concealment does not count", z.noticeWith({ senses: nose, level: "total", distance: 10 }), { level: "none", by: "scent", auto: false });
eq("scent out of reach", z.noticeWith({ senses: nose, level: "concealment", distance: 11 }), { level: "concealment", by: "", auto: false });
eq("distance unknown: nothing changes", z.noticeWith({ senses: nose, level: "concealment", distance: null }).level, "concealment");
eq("heat sense reaches 15", [z.noticeWith({ senses: z.sensesOf({ rules: ["heatSense"] }), level: "total", distance: 15 }).level, z.noticeWith({ senses: z.sensesOf({ rules: ["heatSense"] }), level: "total", distance: 16 }).level], ["none", "total"]);
eq("tremorsense: no check, on the ground", z.noticeWith({ senses: feet, level: "total", distance: 60 }), { level: "none", by: "tremorsense", auto: true });
eq("tremorsense: not what flies", z.noticeWith({ senses: feet, level: "total", distance: 60, grounded: false }).auto, false);
eq("force sight: concealment, not total", [z.noticeWith({ senses: z.sensesOf({ rules: ["forceSight"] }), level: "concealment", distance: 30 }).level, z.noticeWith({ senses: z.sensesOf({ rules: ["forceSight"] }), level: "total", distance: 30 }).level], ["none", "total"]);
eq("stood still", [z.stoodStill(null, 1), z.stoodStill(3, 4), z.stoodStill(3, 5), z.stoodStill(5, 5)], [true, false, true, false]);

const sq = (x, y) => ({ x: x * 100, y: y * 100, w: 100, h: 100 });
const lvl = o => c.concealmentBetween({ attacker: sq(0, 0), target: sq(5, 0), grid: 100, ...o }).level;
eq("no eyes: darkness is nothing", [lvl({ light: "dark", senses: ["sightless"] }), lvl({ light: "dim", senses: ["sightless"] }), lvl({ light: "dark", senses: ["forceSight"] })], ["none", "none", "none"]);
eq("limited vision: total from its limit on", [lvl({ distance: 12, limited: 12 }), lvl({ distance: 11, limited: 12 }), lvl({ distance: 40, limited: null })], ["total", "none", "none"]);
eq("invisible to the Force", lvl({ unseen: true }), "total");
const fxm = await at("module/effects.mjs").catch(() => null);
if ( fxm?.gainsAt ) {
  const spec = { name: "S", text: "", dc: null, rules: [], trained: false, tiers: [{ dc: 15, text: "a", rules: ["x"] }, { dc: 20, text: "b", rules: ["x", "y"] }, { dc: 30, text: "c", rules: ["x", "y", "z"], trained: true }] };
  eq("gains by result", [fxm.gainsAt(spec, 14), fxm.gainsAt(spec, 15)?.rules, fxm.gainsAt(spec, 21)?.rules, fxm.gainsAt(spec, 31)?.rules, fxm.gainsAt({ ...spec, trained: true }, 31)?.rules], [null, ["x"], ["x", "y"], ["x", "y"], ["x", "y", "z"]]);
  eq("gains against a DC", [fxm.gainsAt({ name: "S", dc: 15, rules: ["q"], tiers: [] }, 14), fxm.gainsAt({ name: "S", dc: 15, rules: ["q"], tiers: [] }, 15)?.rules], [null, ["q"]]);
} else { bad++; console.log("FAIL effects.mjs did not load offline"); }
console.log(bad ?`${bad} of ${n} failed` : `${n} passed`); process.exit(bad ? 1 : 0);
