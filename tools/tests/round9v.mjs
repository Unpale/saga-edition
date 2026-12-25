// Round 9 (V): what single craft have of their own (module/specials.mjs), an unreliable craft's table, the skills a corrupted memory costs,
// and what the importer takes from a craft's notes into those fields.
import { pathToFileURL } from "node:url"; import path from "node:path"; import fs from "node:fs";
const sys = process.argv[2];
globalThis.foundry ??= { utils: {}, data: { fields: {} }, abstract: {} };
const at = f => import(pathToFileURL(path.join(sys, f)));
const SP = await at("module/specials.mjs"), DR = await at("module/droid.mjs"), { SAGA } = await at("module/config.mjs"), N = await at("tools/authoring/vehicle-note-fields.mjs");
let bad = 0, n = 0; const eq = (name, got, want) => { n++; if ( JSON.stringify(got) !== JSON.stringify(want) ) { bad++; console.log("FAIL", name, JSON.stringify(got), "wanted", JSON.stringify(want)); } };

// An unreliable craft's table: every d% has a row, in the bands the rule gives.
const T = SAGA.unreliable.table, row = r => { const x = SP.unreliableRow(r); return `${x.kind} ${x.grade}`; };
eq("the table runs to 100 without a gap", [T.at(-1).to, T.every((x, i) => !i || (x.to > T[i - 1].to))], [100, true]);
eq("rows by roll", [1, 5, 6, 26, 31, 50, 51, 65, 69, 73, 80, 81, 90, 92, 95, 97, 99, 100].map(row), ["stabilizer glitch", "stabilizer glitch", "sensor glitch", "engine glitch", "hyperdrive glitch", "shield glitch", "stabilizer failure",
  "system failure", "weapon failure", "hyperdrive failure", "shield failure", "stabilizer disabled", "engine disabled", "system disabled", "weapons disabled", "hyperdrive disabled", "shield disabled", "shield disabled"]);
const of = (kind, grade) => T.find(x => (x.kind === kind) && (x.grade === grade));
eq("stabilizers: Pilot and attacks", ["glitch", "failure", "disabled"].map(g => of("stabilizer", g).modifiers.map(m => `${m.target} ${m.value}`).join()), ["skill.pilot -1,attack.all -1", "skill.pilot -2,attack.all -2", "skill.pilot -5,attack.all -5"]);
eq("sensors: the sensors' own use", ["glitch", "failure", "disabled"].map(g => [of("sensor", g).modifiers[0].value, of("sensor", g).modifiers[0].skillUse]), [[-2, "use-computer-use-sensors"], [-5, "use-computer-use-sensors"], [-10, "use-computer-use-sensors"]]);
eq("engines: slower, and disabled no sprint", [of("engine", "glitch").modifiers[0], of("engine", "failure").modifiers[0].value, of("engine", "disabled").flags], [{ target: "speedStarship", value: -1 }, -2, { noSprint: true }]);
eq("hyperdrive: twice, three times, out", [of("hyperdrive", "glitch").flags, of("hyperdrive", "failure").flags, of("hyperdrive", "disabled").flags], [{ hyperTimes: 2 }, { hyperTimes: 3 }, { disables: { kind: "hyperdrive", item: "" } }]);
eq("shields: no recharge; half the rating; none", [of("shield", "glitch").flags, of("shield", "failure").flags, of("shield", "disabled").flags], [{ noRestore: true }, { noRestore: true, halfShieldMax: true }, { disables: { kind: "shields", item: "" } }]);
eq("repairs", [SAGA.unreliable.grades.glitch.dc, SAGA.unreliable.grades.failure.dc, SAGA.unreliable.grades.disabled.dc, SAGA.unreliable.severe, SAGA.unreliable.severeFrom], [15, 20, 25, "1d20 + 80", 3]);

// Ramming with a figure of its own.
eq("the figure, and dice more of its kind", [SP.ramFormula("6d6+14"), SP.ramFormula("6d6+14", 1), SP.ramFormula("6d6+14", 2), SP.ramFormula("", 1)], ["6d6+14", "6d6+14 + 1d6", "6d6+14 + 2d6", ""]);
eq("the first to ram this round", SP.rammedWith(null, { combat: "c", round: 2, me: "a" }), { earlier: 0, flag: { combat: "c", round: 2, by: ["a"] } });
eq("the second", SP.rammedWith({ combat: "c", round: 2, by: ["a"] }, { combat: "c", round: 2, me: "b" }), { earlier: 1, flag: { combat: "c", round: 2, by: ["a", "b"] } });
eq("another round starts the count again; the same craft twice counts once", [SP.rammedWith({ combat: "c", round: 1, by: ["a"] }, { combat: "c", round: 2, me: "b" }).earlier, SP.rammedWith({ combat: "c", round: 2, by: ["a"] }, { combat: "c", round: 2, me: "a" }).earlier], [0, 0]);

// A weapon's own burst.
const w = { autofire: true, burstOwn: { bands: 2, attack: -5, dice: 2, trained: -2 } };
eq("at point-blank and short, for anyone", [SP.ownBurst(w, 0), SP.ownBurst(w, 1)], [{ attack: -5, dice: 2 }, { attack: -5, dice: 2 }]);
eq("for one who has a burst of their own", SP.ownBurst(w, 1, true), { attack: -2, dice: 2 });
eq("not farther; not without autofire; not a weapon that has none", [SP.ownBurst(w, 2), SP.ownBurst({ ...w, autofire: false }, 0), SP.ownBurst({ autofire: true, burstOwn: { bands: 0 } }, 0)], [null, null, null]);

// Boring into a hull.
eq("past the damage reduction, summed, through once over the threshold", [SP.boredSoFar(0, 34, { dr: 20, threshold: 254 }), SP.boredSoFar(250, 24, { dr: 20, threshold: 254 }), SP.boredSoFar(250, 25, { dr: 20, threshold: 254 }), SP.boredSoFar(5, 10, { dr: 15, threshold: 30 })],
  [{ dealt: 14, sum: 14, through: false }, { dealt: 4, sum: 254, through: false }, { dealt: 5, sum: 255, through: true }, { dealt: 0, sum: 5, through: false }]);

// A corrupted memory: trained skills that go.
eq("the modifier did not fall", DR.skillsToLose({ was: 15, now: 14, picked: 5, allowed: 5 }), 0);
eq("no class history: as many as the modifier fell", [DR.skillsToLose({ was: 14, now: 10, picked: 4 }), DR.skillsToLose({ was: 14, now: 13, picked: 4 })], [2, 1]);
eq("by what it may have now", [DR.skillsToLose({ was: 14, now: 10, picked: 6, allowed: 4, allowedWas: 6 }), DR.skillsToLose({ was: 14, now: 10, picked: 5, allowed: 4, allowedWas: 6 }), DR.skillsToLose({ was: 14, now: 10, picked: 3, allowed: 4, allowedWas: 6 })], [2, 1, 0]);
eq("not for what it had too many of before", DR.skillsToLose({ was: 14, now: 12, picked: 8, allowed: 5, allowedWas: 6 }), 1);

// The importer: specials and templates from notes into fields.
const feat = (name, o = {}) => ({ uuid: `Compendium.saga-edition.feats.Item.${name}`, name, system: { modifiers: [], rules: [], ...o } });
const lore = { "double attack": feat("Double Attack", { modifiers: [{ group: "@chosen" }] }), "vehicle focus": feat("Vehicle Focus", { modifiers: [{ vehicleKinds: ["@chosen"] }] }), "burst fire": feat("Burst Fire"), "battle analysis": feat("Battle Analysis"), "triple crit": feat("Triple Crit", { rules: ["tripleCrit"] }) };
const tpls = { "prototype vehicle": { name: "Prototype Vehicle", type: "trait", img: "", system: { modifiers: [], rules: [], template: { bySize: [{ size: "huge", threshold: -2 }], fits: ["vehicle"] } } },
  "archaic vehicle": { name: "Archaic Vehicle", type: "trait", img: "", system: { modifiers: [], rules: ["archaic"], template: { bySize: [], fits: ["vehicle"] } } },
  "living vehicle": { name: "Living Vehicle", type: "trait", img: "", system: { modifiers: [], rules: ["livingCraft"], template: { bySize: [], fits: ["vehicle"], energyToFire: true } } } };
const sysPack = { "gravity mine launcher": { name: "Gravity Mine Launcher", type: "vehicleSystem", system: { category: "weapon", lays: "x", station: "" } } };
const wpn = (name, o = {}) => ({ name, type: "vehicleSystem", system: { category: "weapon", damageType: "energy", modifiers: [], ...o } });
const run = (notes, items = [], o = {}) => { const j = { name: o.name ?? "Test Craft", system: { size: "huge", kind: "starfighter", notes, stations: [{ id: "p1", role: "pilot" }], ...(o.system ?? {}) }, items };
  N.noteFields(j, { SAGA, find: name => sysPack[name.toLowerCase()] ?? null, know: name => lore[name.toLowerCase()] ?? null, template: name => tpls[name.toLowerCase()] ?? null }); return j; };
let j = run("<p>Attack options: Double Attack (Heavy Weapons), Vehicle Focus (Starfighters), Triple Crit, Burst Fire.</p><p>Special actions: Battle Analysis.</p>", [wpn("Laser Cannons")]);
eq("the crew's feats, with what is chosen for them", [j.system.crewFeats.map(e => `${e.name}:${e.chosen}`), j.system.notes], [["Double Attack:Heavy Weapons", "Vehicle Focus:starfighter", "Triple Crit:Heavy Weapons", "Burst Fire:", "Battle Analysis:"], ""]);
j = run("<p>Attack options: Burst Fire (Laser Cannons, Twin).</p>", [wpn("Laser Cannons, Twin", { autofire: true })]);
eq("a burst named for a weapon of the craft is the weapon's own", [j.items[0].system.burstOwn, j.system.crewFeats ?? null, j.system.notes], [{ bands: 2, attack: -5, dice: 2, trained: -2, farPlain: true }, null, ""]);
j = run("<p>Attack options: Harpoon Gun.</p>", [wpn("Harpoon Gun", { modifiers: [{ target: "attack.ranged", value: 0, condition: "Harpoon Gun: walkers only. On a hit ..." }] })]);
eq("a harpoon snares walkers, and its line of words is gone", [j.items[0].system.snares, j.items[0].system.onlyAgainst, j.items[0].system.modifiers, j.system.notes], [true, ["walker"], [], ""]);
j = run("<p>Plasma Beam Cutter: range not given.</p><p>Special actions: Plasma Beam Cutter.</p>", [wpn("Plasma Beam Cutter", { tractor: true })]);
eq("a cutter bores and takes all power", [j.items[0].system.bores, j.items[0].system.drainsPower, j.items[0].system.tractor, j.system.notes], [true, true, false, ""]);
j = run("<p>Boarding Drill: range not given.</p><p>Special actions: Boarding Drill.</p>", [wpn("Boarding Drill", { tractor: true })]);
eq("a drill bores, and keeps its power", [j.items[0].system.bores, j.items[0].system.drainsPower ?? false, j.system.notes], [true, false, ""]);
j = run("<p>Attack options: Cross of Fire (See Below).</p><p>Also has: Cross of Fire.</p>");
eq("a fire zone", [j.system.zoneReach, j.system.zoneAttack, j.system.zoneDice, j.system.notes], [6, 2, 1, ""]);
j = run("<p>Attack options: Dartship Ram (See Below).</p><p>Also has: Dartship Ram.</p>");
eq("a ramming figure", [j.system.ramDamage, j.system.ramTogether, j.system.notes], ["6d6+14", 1, ""]);
j = run("<p>Payload: 50 Gravity Mines.</p><p>Attack options: Gravity Mines.</p>");
eq("gravity mines: a launcher with its payload, at the pilot's seat", [j.items.map(i => [i.name, i.system.ammoLeft, i.system.ammoCapacity, i.system.station, i.system.stock]), j.system.notes], [[["Gravity Mine Launcher", 50, 50, "p1", true]], ""]);
j = run("<p>Built to the Prototype vehicle template.</p><p><strong>Differences from the printed block</strong></p><ul><li>Damage threshold: 34 here, 32 printed</li></ul>");
eq("a prototype: the trait with its size's lower threshold, and the difference it explains gone", [j.items.map(i => [i.name, i.type, i.system.modifiers.map(m => `${m.target} ${m.value}`)]), j.system.notes], [[["Prototype Vehicle", "trait", ["threshold -2"]]], ""]);
j = run("<p>Built to the Archaic vehicle template.</p><p><strong>Differences from the printed block</strong></p><ul><li>Damage threshold: 253 here, 126 printed</li><li>Grapple: +75 here, +65 printed</li><li>Light Turbolasers: +5 here, +3 printed</li></ul>");
eq("an archaic craft: what the rule does against modern craft is no difference; the rest stays", [j.items.map(i => i.name), j.system.notes], [["Archaic Vehicle"], "<p><strong>Differences from the printed block</strong></p><ul><li>Grapple: +75 here, +65 printed</li></ul>"]);
j = run("<p>Built to the Living vehicle template.</p>", [wpn("Volcano Cannons"), wpn("Dovin Basal", { wearsShield: 10, damageType: "" })], { name: "Coralskipper" });
eq("a living craft: fire from its energy weapons; the coralskipper's swift choice", [j.items.map(i => i.system.damageType ?? i.type), j.system.boostSpeed, j.system.boostShield, j.system.boostDice], [["fire", "", "trait"].map((x, i) => (i === 2) ? j.items[2].system.damageType ?? "trait" : x), 2, 5, 1]);
const before = JSON.stringify(j); N.noteFields(j, { SAGA, find: () => null, know: () => null, template: name => tpls[name.toLowerCase()] ?? null });
eq("run again, nothing changes", JSON.stringify(j), before);
// The ready-made craft hold no such line any more.
const left = fs.readdirSync(path.join(sys, "packs/_source/vehicles")).filter(f => f.endsWith(".json")).filter(f => /<p>(Special actions|Attack options):|Built to the \w+ vehicle template/.test(fs.readFileSync(path.join(sys, "packs/_source/vehicles", f), "utf8")));
eq("no special left in a ready-made craft's notes", left, []);

console.log(`${n - bad} pass ${bad} fail`);
process.exit(bad ? 1 : 0);
