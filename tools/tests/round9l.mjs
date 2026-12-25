// Round 9 (L): conditional skill modifiers as fields. node tools/tests/round9l.mjs "<system folder>"
import fs from "node:fs"; import path from "node:path"; import { pathToFileURL } from "node:url";
const sys = process.argv[2];
const M = await import(pathToFileURL(sys + "/module/modifiers.mjs"));
let pass = 0, fail = 0;
const eq = (n, a, b) => { if ( JSON.stringify(a) === JSON.stringify(b) ) pass++; else { fail++; console.log("FAIL", n, JSON.stringify(a), "want", JSON.stringify(b)); } };
const item = (name, modifiers, more = {}) => ({ name, id: name, system: { modifiers, ...more } });
// A skill ruled out, wholly or for some uses.
let r = M.collectModifiers([item("Honest", [{ target: "skill.deception", kind: "barred" }]), item("Half", [{ target: "skill.climb", kind: "barred", onlyFor: ["climb-climb-surface"] }])]);
eq("barred skill", [!!M.barredBy(r.reminders, "deception"), !!M.barredBy(r.reminders, "persuasion"), M.barredBy(r.reminders, "deception")?.source], [true, false, "Honest"]);
eq("barred for one use", [!!M.barredBy(r.reminders, "climb", ["Climb Surface", "climb-climb-surface"]), !!M.barredBy(r.reminders, "climb", ["x"]), !!M.barredBy(r.reminders, "climb")], [true, false, false]);
eq("no option of the roll window", M.rollOptions(r.reminders, ["skill.deception"], "", {}).notes.length, 0);
// Only against one of these: a species, a kind of organization.
r = M.collectModifiers([item("Striking", [{ target: "skill.persuasion", value: 3, targetIs: ["species:human", "species:near-human"] }]), item("Plate", [{ target: "skill.persuasion", value: -2, type: "circumstance", targetIs: ["org:enforcement"] }])]);
eq("not on the sheet", r.totals, {});
const on = when => M.rollModifiers(r.reminders, ["skill.persuasion"], "", { when }).bonus;
eq("by whom it is made on", [on(["species:human"]), on(["species:rodian"]), on(["species:near-human", "org:enforcement"]), on(["org:enforcement"]), on([])], [3, 0, 1, -2, 0]);
eq("a variant species is also its plain self", M.classKeys({ system: { speciesName: "Near-Human (Visually Striking)" } }), ["species:near-human (visually striking)", "species:near-human"]);
globalThis.game = { settings: { get: () => ({ list: [{ type: "enforcement", members: [{ uuid: "Actor.cop" }] }, { type: "crime", members: [{ uuid: "Actor.x" }] }] }) } };
eq("kinds of organization", [M.orgKinds({ uuid: "Actor.cop" }), M.orgKinds({ uuid: "Actor.none" }), M.classKeys({ uuid: "Actor.cop", system: {} })], [["enforcement"], [], ["org:enforcement"]]);
delete globalThis.game;
// A fact of the check: by itself where it holds, nothing where it does not.
r = M.collectModifiers([item("Suit", [{ target: "skill.stealth", value: 5, type: "equipment", when: ["inPoorLight"] }]), item("Harness", [{ target: "skill.ride", value: 2, when: ["mounted"] }])]);
eq("poor light, riding", [M.rollModifiers(r.reminders, ["skill.stealth"], "", { when: ["inPoorLight"] }).bonus, M.rollModifiers(r.reminders, ["skill.stealth"], "", { when: [] }).bonus, M.rollModifiers(r.reminders, ["skill.ride"], "", { when: ["mounted"] }).bonus], [5, 0, 2]);
// Gear that is set up: only while switched on.
eq("switched on", [M.collectModifiers([item("Net", [{ target: "skill.stealth", value: 5 }], { activatable: true, active: false })]).totals, M.collectModifiers([item("Net", [{ target: "skill.stealth", value: 5 }], { activatable: true, active: true })]).totals], [{}, { "skill.stealth": 5 }]);
// A change of a use, read as useChange reads it.
r = M.collectModifiers([item("Servos", [{ target: "use.runUp", value: 1, onlyFor: ["jump-long-jump", "jump-high-jump"] }, { target: "use.squares", value: 2, onlyFor: ["jump-long-jump"] }]), item("Pilot", [{ target: "use.sure", value: 1, skillUse: "pilot-land-with-a-jet-pack" }])]);
const change = (what, key) => (r.totals[`use.${what}`] ?? 0) + M.rollModifiers(r.reminders, [`use.${what}`], "", { when: [`use:${key}`], tags: [key] }).bonus;
eq("use changes", [change("runUp", "jump-long-jump"), change("runUp", "climb-climb-surface"), change("squares", "jump-long-jump"), change("squares", "jump-high-jump"), change("sure", "pilot-land-with-a-jet-pack"), change("sure", "swim-swim")], [1, 0, 2, 0, 1, 0]);

// The pack source: every use an item gives exists; the uses made here are given by something; what is still words is what the report lists.
const SRC = path.join(sys, "packs/_source"), uses = new Map(), docs = [];
for ( const pack of fs.readdirSync(SRC) ) for ( const f of fs.readdirSync(path.join(SRC, pack)) ) { if ( !f.endsWith(".json") ) continue; const d = JSON.parse(fs.readFileSync(path.join(SRC, pack, f), "utf8")); if ( d.type === "skillUse" ) uses.set(d.system.key, d); else docs.push(d); }
const given = new Set(docs.flatMap(d => [...(d.system?.grantsUses ?? [])]));
eq("every use given exists", [...given].filter(k => !uses.has(k)), []);
eq("every granted use has a giver", [...uses.values()].filter(u => u.system.granted && !given.has(u.system.key)).map(u => u.system.key).filter(k => /jet-pack|holoshroud|hyperdrive-ring|droid-shield|smart-mine/.test(k)), []);
const tied = docs.flatMap(d => (d.system?.modifiers ?? []).flatMap(m => [m.skillUse, ...(m.onlyFor ?? [])].filter(k => /^[a-z]+(-[a-z]+)+$/.test(k ?? "") && /^(acrobatics|climb|deception|endurance|gather-information|jump|knowledge|mechanics|perception|persuasion|pilot|ride|stealth|survival|swim|treat-injury|use-computer|usecomputer)-/.test(k)).map(k => [d.name, k])));
eq("every use a line is tied to exists", tied.filter(([, k]) => !uses.has(k)).map(x => x.join(": ")), []);
const CIRC = ["when", "whenAny", "skillUse", "onlyFor", "state", "stateAny", "holding", "wearing", "vehicleKinds", "targetClasses", "targetIs", "uses"], has = v => Array.isArray(v) ? v.length > 0 : !!v;
const loose = docs.flatMap(d => (d.system?.modifiers ?? []).filter(m => String(m.target ?? "").startsWith("skill.") && m.condition && !m.kind && !CIRC.some(k => has(m[k])) && !(m.marked || (m.nearSquares > 0) || m.per || m.confirm || m.action)).map(m => d.name));
const KNOWN = ["Alien Appearance", "Communication Scanner", "Croke", "Electrum Detail", "Faulty System", "Hardpoint", "Nyriaan Spice (Comedown)", "Paranoid", "Personalized Controls", "Screech", "Signature Item", "Stygian-Triprismatic Polymer Armor Template", "Surface Camouflage", "Tactical Fire: Battle Standard", "Transponder, Disguised (1)", "Transponder, Disguised (2)", "Transponder, Disguised (3)", "Xcalq Stealth Pack"];
eq("words on a skill with nothing to go by: only those listed", [...new Set(loose)].filter(n => !KNOWN.includes(n)), []);
eq("how many such lines", loose.length, 20);
// Second pass: what another's check meets on its target, uses with effects by result, a score lowered by a hazard.
const named = n => docs.find(d => d.name === n);
eq("a DC set for a check made on it", named("Secret Compartment").system.modifiers.filter(m => m.target === "checkDc").map(m => [m.value, m.onlyFor[0]]), [[30, "perception-notice-targets"], [25, "perception-search"]]);
eq("a number on a check made on it", [named("Baffled Drive").system.modifiers.some(m => (m.target === "checked") && (m.value === -5)), named("Baffled Drive").system.activatable, named("Gyro").system.modifiers.some(m => (m.target === "grapple.versusTrip") && (m.value === 5))], [true, true, true]);
eq("results applied", [uses.get("pilot-land-with-a-jet-pack").system.effects[0].prone, uses.get("endurance-recharge-droid-shield").system.effects[0].restoresShield, uses.get("mechanics-change-panic-ring-signal").system.effects[0].atFailBy], [true, 5, 5]);
eq("a score, not words", named("Nyriaan Spice (Comedown)").system.modifiers.map(m => [m.target, m.value, m.condition]), [["score.wis", -5, ""]]);
r = M.collectModifiers([item("Box", [{ target: "checkDc", value: 30, onlyFor: ["perception-search"], condition: "to notice it" }, { target: "checked", value: -5, onlyFor: ["perception-search"] }])]);
eq("kept for whoever makes the check", [r.totals, r.reminders.map(x => x.target), M.rollModifiers(r.reminders, ["checked"], "", { tags: ["perception-search"] }).bonus, M.rollModifiers(r.reminders, ["checked"], "", { tags: ["stealth-sneak"] }).bonus], [{}, ["checkDc", "checked"], -5, 0]);
eq("senses and air are fields now", [docs.find(d => d.name === "Stormtrooper Armor").system.modifiers.some(m => /vision/i.test(m.condition ?? "")), [...docs.find(d => d.name === "Quarren").system.immune].includes("drowning"), [...docs.find(d => d.name === "Marine Armor").system.immune]], [false, true, ["vacuum", "atmosphere"]]);
console.log(`${pass} pass ${fail} fail`);
if ( fail ) process.exit(1);
