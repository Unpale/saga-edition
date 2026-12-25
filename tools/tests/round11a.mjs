// Round 11 (A): a power's attacks each at another creature, and the move between them; whoever helps by word is heard; a tainted thing counts once;
// a burst past the weapon's own range; what hangs on a tether. Run: node tools/tests/round11a.mjs <system folder>
import { pathToFileURL } from "node:url"; import path from "node:path"; import fs from "node:fs";
const sys = process.argv[2] ?? ".";
globalThis.foundry ??= { utils: { escapeHTML: s => s, deepClone: o => structuredClone(o) }, abstract: {}, data: { fields: {} }, applications: { api: {} } };
globalThis.Hooks ??= { on() {}, once() {}, callAll() {} };
globalThis.game ??= { i18n: { localize: k => k, format: k => k, has: () => false } };
const at = f => import(pathToFileURL(path.join(sys, f))), read = f => JSON.parse(fs.readFileSync(path.join(sys, "packs/_source", f + ".json"), "utf8"));
let bad = 0, n = 0; const eq = (name, got, want) => { n++; if ( JSON.stringify(got) !== JSON.stringify(want) ) { bad++; console.log("FAIL", name, JSON.stringify(got), "wanted", JSON.stringify(want)); } };

const { SAGA } = await at("module/config.mjs"), M = await at("module/modifiers.mjs"), L = await at("module/languages.mjs"), T = await at("module/tether.mjs"), SP = await at("module/specials.mjs"), TR = await at("module/triggers.mjs"), F = await at("module/force.mjs");

// Rising Whirlwind.
const power = read("force-powers/rising-whirlwind").system, move = power.effects.find(e => e.grants === "move");
eq("two attacks, each at another creature", [power.attacks, power.attacksApart], [2, true]);
eq("the move between them", [move.trigger, move.grantSquares, move.grantSafe, move.needsItem, SAGA.effectTriggers.includes("betweenAttacks")], ["betweenAttacks", "2", true, "Jar'Kai", true]);
eq("only this power says so", fs.readdirSync(path.join(sys, "packs/_source/force-powers")).filter(f => f.endsWith(".json")).filter(f => read(`force-powers/${f.slice(0, -5)}`).system?.attacksApart), ["rising-whirlwind.json"]);
eq("whom the next one may be made at", [F.apartWhy(["a"], []), F.apartWhy(["b"], ["a"]), F.apartWhy(["a"], ["a"]), F.apartWhy([], ["a"])], ["", "", "again", "none"]);
eq("between: one made, one to come", [TR.attackToCome({ attacks: 2, attacksMade: 0 }), TR.attackToCome({ attacks: 2, attacksMade: 1 }), TR.attackToCome({ attacks: 2, attacksMade: 2 }), TR.attackToCome({ attacks: 1, attacksMade: 1 }), TR.attackToCome(undefined)], [false, true, false, false, false]);

// Long-Range Spotter.
eq("the use asks it", read("skill-uses/perception-long-range-spotter").system.mustHear, true);
const tongue = (speaks, understands = speaks) => ({ speaks, understands }), said = (s, l, o) => L.unheard({ tongues: s }, { tongues: l }, o);
eq("a language in common, one way", [said(tongue(["basic"]), tongue(["shyriiwook"], ["shyriiwook", "basic"])), said(tongue(["shyriiwook"], ["shyriiwook", "basic"]), tongue(["basic"]))], ["", "tongue"]);
eq("nothing on record is not held against them", said(tongue([]), tongue(["huttese"])), "");
eq("deafened, silenced", [L.unheard({ tongues: tongue(["basic"]) }, { tongues: tongue(["basic"]), deaf: true }), L.unheard({ tongues: tongue(["basic"]), mute: true }, { tongues: tongue(["basic"]) })], ["deaf", "mute"]);
eq("somewhere else: by comlink", [said(tongue(["basic"]), tongue(["basic"]), { together: false }), said(tongue(["basic"]), tongue(["basic"]), { together: false, linked: true })], ["apart", ""]);

// Krath: a weapon in hand and armor worn, or two weapons: one higher.
const line = f => read(f).system.modifiers.filter(m => m.target === "darkSide.counts").map(m => ({ ...m, holding: [] })), W = line("upgrades/krath-general-template-weapon"), A = line("upgrades/krath-general-template-armor");
const counts = (...lists) => M.collectModifiers(lists.map((modifiers, i) => ({ id: `u${i}`, name: `U${i}`, type: "upgrade", system: { modifiers } })), () => 0, { states: new Set() }).totals["darkSide.counts"] ?? 0;
eq("one, the other, both, two weapons, neither", [counts(W), counts(A), counts(W, A), counts(W, W), counts()], [1, 1, 1, 1, 0]);

// The A519's cannons past short range: -2 for one with the feat, and no dice.
const w = read("vehicles/a519-invader-close-support-starfighter").items.find(i => i.system.burstOwn?.bands > 0).system;
eq("the feat's -5 comes to -2", [-5 + SP.burstEases(w, -5), SP.burstPlain(w, 2)], [-2, true]);
eq("another weapon leaves it as it is", [SP.burstEases({ burstOwn: { bands: 2, trained: -2 } }, -5), SP.burstEases({}, -5), SP.burstEases(w, 0)], [0, 0, 0]);

// Tethers.
eq("both lines lift the same", ["ascension-gun", "heavy-variable-blaster"].map(f => read("weapons/" + f).system.effects.find(x => x.tether > 0).tetherLifts), [720, 720]);
eq("the rider's weight and the load", [T.onLine(80, 12.5), T.onLine(null, 12.5), T.onLine(undefined, undefined)], [92.5, 12.5, 0]);
eq("more than it lifts", [T.tooHeavy(720, T.onLine(700, 20)), T.tooHeavy(720, T.onLine(700, 20.5)), T.tooHeavy(720, T.onLine(null, 20.5))], [false, true, false]);
console.log(`${n - bad} pass ${bad} fail`); process.exit(bad ? 1 : 0);
