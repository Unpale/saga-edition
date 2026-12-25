// Round 9 (fixer C): what a check tells (learns.mjs) and the movement bands a check knows. node tools/tests/round9c.mjs "<system folder>"
import { pathToFileURL } from "node:url";
globalThis.foundry = { utils: { escapeHTML: s => s }, applications: { api: { ApplicationV2: class {} } } }; globalThis.game = { i18n: { localize: k => k, format: k => k } };
const sys = process.argv[2];
const L = await import(pathToFileURL(sys + "/module/learns.mjs"));
const M = await import(pathToFileURL(sys + "/module/modifiers.mjs"));
let pass = 0, fail = 0;
const eq = (n, a, b) => { if ( JSON.stringify(a) === JSON.stringify(b) ) pass++; else { fail++; console.log("FAIL", n, JSON.stringify(a), "want", JSON.stringify(b)); } };
eq("how it came out", [L.verdictOf(true), L.verdictOf(false), L.verdictOf(null)], ["success", "failure", "result"]);
eq("the card's data", L.learnData({ actor: "Actor.a", name: "Vex", use: "Search", roll: "m1", total: 23, success: true, lines: ["found", ""] }), { actor: "Actor.a", name: "Vex", use: "Search", roll: "m1", about: "", total: 23, verdict: "success", lines: ["found"], prefill: "", reveal: null, told: null });
eq("told to the GMs and the character's player", L.toldTo([{ id: "gm", isGM: true, owns: true }, { id: "p1", isGM: false, owns: true }, { id: "p2", isGM: false, owns: false }]), ["gm", "p1"]);
// A line that counts by itself when its maker moved fast, or the target moved.
const item = (name, modifiers) => ({ name, id: name, system: { modifiers } });
let r = M.collectModifiers([item("Covert", [{ target: "skill.stealth", value: 2, whenAny: ["movedOverSpeed", "movedOverDouble"] }]), item("Visor", [{ target: "skill.perception", value: 5, when: ["targetMoved"] }])]);
eq("not on the sheet", r.totals, {});
eq("moved over its speed, over twice, not at all", ["movedOverSpeed", "movedOverDouble", ""].map(k => M.rollModifiers(r.reminders, ["skill.stealth"], "", { when: k ? [k] : [] }).bonus), [2, 2, 0]);
eq("target moved, or kept still", [M.rollModifiers(r.reminders, ["skill.perception"], "", { when: ["targetMoved"] }).bonus, M.rollModifiers(r.reminders, ["skill.perception"], "", { when: [] }).bonus], [5, 0]);
// A choice narrowed to the uses it is for.
r = M.collectModifiers([item("Sensor", [{ target: "skill.perception", value: 5, condition: "to find mines", onlyFor: ["search"] }])]);
eq("offered on Search alone", [M.rollOptions(r.reminders, ["skill.perception"], "", { tags: ["search"] }).bonuses.length, M.rollOptions(r.reminders, ["skill.perception"], "", { tags: ["notice targets"] }).bonuses.length], [1, 0]);
console.log(`${pass} pass ${fail} fail`);
if ( fail ) process.exit(1);
