// Round 9 (helper U): what fitted things do by themselves, a turn's tied swift action, a jump's limited running start, a rolled DC,
// places in the Force suite for one descriptor.   node tools/tests/round9u.mjs "<system folder>"
import { pathToFileURL } from "node:url";
import fs from "node:fs";
globalThis.foundry = { utils: { escapeHTML: s => s }, applications: { api: { ApplicationV2: class {} } }, data: { operators: {} } }; globalThis.game = { i18n: { localize: k => k, format: k => k } }; globalThis.Hooks = { on() {}, once() {} };
const sys = process.argv[2];
let pass = 0, fail = 0;
const eq = (n, a, b) => { if ( JSON.stringify(a) === JSON.stringify(b) ) pass++; else { fail++; console.log("FAIL", n, JSON.stringify(a), "want", JSON.stringify(b)); } };
const read = f => fs.readFileSync(`${sys}/${f}`, "utf8");
// One-line pure exports read out of modules that need the whole of Foundry.
const grab = (file, name) => { const m = new RegExp(`export const ${name} = ([^\\n]+);`).exec(read(file)); return (0, eval)(`(${m[1]})`); };
const { SAGA } = await import(pathToFileURL(sys + "/module/config.mjs"));

// A jump: a running start that counts for 4 squares or less (Pounce).
const leap = grab("module/skilluse.mjs", "leapSquares");
eq("standing, limit 4", [9, 18, 27, 45].map(t => leap(t, { per: 4.5, start: false, within: 4 })), [2, 4, 4, 5]);
eq("standing, no limit; running", [leap(27, { per: 4.5, start: false }), leap(27, { per: 4.5 }), leap(27, { per: 4.5, within: 4 })], [3, 6, 6]);
eq("squares added", leap(9, { per: 4.5, start: false, within: 4, more: 2 }), 4);

// Hangar bays, keels, a repair team.
const F = await import(pathToFileURL(sys + "/module/fitted.mjs"));
eq("units by size", ["large", "huge", "gargantuan", "colossal", "colossalFrigate"].map(s => F.bayUnits(s)), [1, 1, 5, 20, null]);
eq("room by carrier", [F.bayRoom("colossal", 1), F.bayRoom("colossalFrigate", 1), F.bayRoom("colossalFrigate", 3), F.bayRoom("colossalCruiser", 1), F.bayRoom("colossalStation", 2)], [0, 1, 3, 10, 200]);
eq("refusals", [F.bayRefusal({ carrierSize: "colossalFrigate", bays: 1, size: "huge" }), F.bayRefusal({ carrierSize: "colossalFrigate", bays: 1, size: "gargantuan" }), F.bayRefusal({ carrierSize: "colossalCruiser", bays: 1, held: 5, size: "gargantuan" }), F.bayRefusal({ carrierSize: "colossalCruiser", bays: 1, held: 6, size: "gargantuan" }), F.bayRefusal({ carrierSize: "colossalStation", bays: 1, size: "colossalFrigate" })], ["", "full", "", "full", "large"]);
eq("keel", [F.keelBonus("8d6", 2), F.keelBonus("10d6", 2), F.keelBonus("8d6", 0), F.keelBonus("0", 2)], [16, 20, 0, 0]);
eq("team", [F.teamWork(28, { dc: 25, steps: 1 }), F.teamWork(24, { dc: 25, steps: 1 })], [{ pass: true, steps: 1 }, { pass: false, steps: 0 }]);
eq("a craft flying itself only moves", [F.SELF_FLOWN.includes("move"), F.SELF_FLOWN.includes("attackRun"), F.SELF_FLOWN.includes("ram")], [true, false, false]);

// A swift action tied to one skill.
const tied = (() => { const t = read("module/turn.mjs"); const a = /export function withTied[\s\S]*?\n}\n/.exec(t)[0].replace("export ", ""); const b = /export const tiedMisused = ([^\n]+);/.exec(t)[1]; return (0, eval)(`(() => { ${a}; return { withTied, tiedMisused: ${b} }; })()`); })();
const fresh = { standard: 1, move: 1, swift: 1, single: false };
eq("one swift more", tied.withTied(fresh, ["mechanics"]), { standard: 1, move: 1, swift: 2, single: false, extra: { swift: 1 }, tied: ["mechanics"] });
eq("none tied; a surprise round", [tied.withTied(fresh, []), tied.withTied({ ...fresh, single: true }, ["mechanics"]).swift], [fresh, 1]);
eq("misuse", [tied.tiedMisused({ swift: 1 }, ["mechanics"], []), tied.tiedMisused({ swift: 0 }, ["mechanics"], []), tied.tiedMisused({ swift: 0 }, ["mechanics"], ["skill.mechanics", "skill.all"]), tied.tiedMisused({ swift: 0 }, [], [])], [false, true, false, false]);

// A DC that is a roll.
const rolledSrc = /export function rolledDc[\s\S]*?\n}\n/.exec(read("module/skilluse.mjs"))[0].replace("export ", "");
const { evalFormula } = await import(pathToFileURL(sys + "/module/formula.mjs"));
const rolledDc = (0, eval)(`(evalFormula => { ${rolledSrc}; return rolledDc; })`)(evalFormula);
eq("1d20 + 10", [rolledDc("1d20 + 10", () => 0.5), rolledDc("1d20 + 10", () => 0.999), rolledDc("1d20 + 10", () => 0.0001), rolledDc("2d6", () => 0.5), rolledDc("words", () => 0.5), rolledDc("", () => 0.5)], [20, 11, 30, 6, null, null]);

// Places in the suite for one descriptor; a coupling's parts.
const tiedShort = grab("module/force.mjs", "tiedShort"), swapsFreely = grab("module/droid.mjs", "swapsFreely");
eq("tied places", [tiedShort(2, { telekinetic: 1 }, 1), tiedShort(2, { telekinetic: 1 }, 2), tiedShort(3, { telekinetic: 1 }, 2), tiedShort(1, {}, 1)], [false, true, false, false]);
eq("coupling", [swapsFreely("tool", { category: "appendage", appendage: "tool" }), swapsFreely("tool", { category: "appendage", appendage: "hand" }), swapsFreely("appendage", { category: "appendage", appendage: "hand" }), swapsFreely("appendage", { category: "appendage", appendage: "tool" }), swapsFreely("tool", { category: "processor", appendage: "" })], [true, false, true, false, false]);

// What a droid is immune to against one whose Force powers reach droids' minds.
const I = await import(pathToFileURL(sys + "/module/immunity.mjs"));
const droid = { system: { immune: I.immunitiesOf({ droid: true }), rules: new Set() } }, jedi = { system: { rules: new Set(["droidMinds"]) } }, other = { system: { rules: new Set() } };
eq("a power, by the implant's owner", I.immuneTo(I.immunitiesAgainst(droid, jedi), ["forcePower", "mindAffecting"]), null);
eq("a power, by another; no power, by the owner", [I.immuneTo(I.immunitiesAgainst(droid, other), ["forcePower", "mindAffecting"])?.key, I.immuneTo(I.immunitiesAgainst(droid, jedi), ["mindAffecting"])?.key], ["mindAffecting", "mindAffectingOther"]);

// The generator's data: every item it names carries its field, and its rule keys exist.
const src = f => JSON.parse(read(`packs/_source/${f}.json`)).system;
eq("pack data", [src("vehicle-systems/hangar-bay").bayAction, src("vehicle-systems/hangar-bay-concealed").bayAction, src("vehicle-systems/slave-circuits-recall").selfFlies, src("vehicle-systems/droid-repair-team").repairTeam.dc, src("vehicle-systems/reinforced-keel-boarding").ramLocks, src("vehicle-systems/fuel-converters").gathersFuel, src("vehicle-systems/transponder-masked").fitWrecks, src("droid-systems/quick-release-coupling").swapsFree, src("droid-systems/specialized-subprocessor").extraSwift, src("species/rakata").barsFeats[0], src("species/celegian").needsWorn[0], src("skill-uses/use-computer-signal-through-a-scrambler").dcRoll, src("skill-uses/use-the-force-echoes-of-the-force").dcPer],
  ["move", "fullRound", "untrained", 25, true, 1, "speed", "tool", true, "Force Sensitivity", "Celegian Life-Support Chamber: suffocating", "1d20 + 10", 1]);
eq("rule keys exist", ["droidMinds", "allConcealedTotal", "ridesCharmed", "sharesSenses", "climbing", "keepsDexClimbing", "attackRunAnyLine"].filter(k => !SAGA.rules.includes(k)), []);
const lang = JSON.parse(read("lang/en.json")).SAGA;
eq("words", [!!lang.Fitted.bay.entered, !!lang.Rule.droidMinds, !!lang.Vehicle.act.bay, !!lang.Vehicle.refuse.fliesItself, !!lang.Droid.swapOn, !!lang.Immune.name.mindAffectingOther], [true, true, true, true, true, true]);

console.log(`${pass} pass ${fail} fail`);
process.exit(fail ? 1 : 0);
