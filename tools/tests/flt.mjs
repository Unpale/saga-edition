// Craft among other craft: distances, painted squares, what tactics reach, and the content that rests on it.
import { pathToFileURL } from "node:url"; import path from "node:path"; import fs from "node:fs";
const sys = process.argv[2];
globalThis.foundry ??= { utils: {}, data: { fields: {} }, abstract: {} };
const f = await import(pathToFileURL(path.join(sys, "module/fleet.mjs")));
const v = await import(pathToFileURL(path.join(sys, "module/vehicle.mjs")));
const M = await import(pathToFileURL(path.join(sys, "module/modifiers.mjs")));
const { SAGA } = await import(pathToFileURL(path.join(sys, "module/config.mjs")));
let bad = 0, n = 0; const eq = (name, got, want) => { n++; if ( JSON.stringify(got) !== JSON.stringify(want) ) { bad++; console.log("FAIL", name, JSON.stringify(got), "wanted", JSON.stringify(want)); } };
const at = (i, j, w = 1, h = w) => ({ i, j, w, h });
eq("beside, sharing, two off", [f.apart(at(0, 0, 2), at(2, 0)), f.apart(at(0, 0, 2), at(1, 1)), f.apart(at(0, 0), at(3, 0))], [1, 0, 3]);
eq("two squares round a 2x2 ship", [f.reaches(at(5, 5, 2), at(8, 5), 2), f.reaches(at(5, 5, 2), at(9, 5), 2)], [true, false]);
eq("wholly inside", [f.reaches(at(5, 5, 2), at(8, 5, 1), 2, true), f.reaches(at(5, 5, 2), at(8, 5, 2), 2, true)], [true, false]);
eq("a strafing line is at least 5 and at most 10", [f.lineSquares(at(0, 0), at(2, 0), 5, 10).length, f.lineSquares(at(0, 0), at(7, 0), 5, 10).length, f.lineSquares(at(0, 0), at(30, 12), 5, 10).length], [5, 8, 10]);
eq("it keeps its direction", f.lineSquares(at(0, 0), at(4, 4), 5, 10).at(-1), { i: 4, j: 4 });
eq("a slanting line", f.lineSquares(at(0, 0), at(4, 2), 5, 10).map(s => `${s.i},${s.j}`), ["0,0", "1,1", "2,1", "3,2", "4,2"]);
eq("blocks of 1, 2 and 3", [f.blockSquares({ i: 4.5, j: 4.5 }, 1), f.blockSquares({ i: 4.6, j: 4.2 }, 2)[0], f.blockSquares({ i: 4.5, j: 4.5 }, 3)[0]], [[{ i: 4, j: 4 }], { i: 4, j: 3 }, { i: 3, j: 3 }]);
eq("on the squares", [f.onSquares(at(3, 3, 2), [{ i: 4, j: 4 }]), f.onSquares(at(3, 3, 2), [{ i: 5, j: 4 }])], [true, false]);
eq("results reached", [f.tierAt([{ dc: 20 }, { dc: 10 }, { dc: 15 }], 17)?.dc, f.tierAt([{ dc: 10 }], 9)], [15, null]);
eq("shields angled", [f.angledShield(30, "", []), f.angledShield(30, "a", ["a"]), f.angledShield(35, "a", ["b"])], [30, 60, 17]);
eq("bigger dice", [f.biggerDice("4d10"), f.biggerDice("6d6"), f.biggerDice("2d12")], ["4d12", "6d8", "2d12"]);
const mark = [{ name: "Fire", side: "1", modifiers: [{ target: "against.attack", value: 2 }, { target: "against.damage", value: 0, dice: 1, when: ["missile"] }, { target: "against.critRange", value: 19 }] }];
eq("against one laid open", [f.againstTotals(mark, "1", []).attack, f.againstTotals(mark, "1", ["missile"]).dice, f.againstTotals(mark, "1", []).dice, f.againstTotals(mark, "-1", []).attack, f.againstTotals(mark, "1", []).critRange], [2, 1, 0, 0, 19]);
const aura = { creatures: false, starships: true, smallest: "colossalFrigate", largest: "", kinds: [] };
eq("whom it is for", [f.auraFits(aura, { size: "colossalCruiser", vehicle: true, starship: true }), f.auraFits(aura, { size: "huge", vehicle: true, starship: true }), f.auraFits(aura, { size: "colossalCruiser", vehicle: true }), f.auraFits(aura, { size: "medium", vehicle: false }),
  f.auraFits({ onlyCreatures: true, creatures: true, kinds: [] }, { vehicle: true }), f.auraFits({ onlyCreatures: true, creatures: true, kinds: [] }, { vehicle: false, size: "medium" })], [true, false, false, false, false, true]);
// flying defensively as a master, a check that stands in for the defense, batteries under combined fire
const D = v.vehicleDefenses, xwing = { size: "gargantuan", str: 16, dex: 6, armor: 7 };
eq("a master's defense", [D({ ...xwing, master: true, pilotTrained: true, state: { defensive: "attacks" } }).reflex, D({ ...xwing, master: true, state: { defensive: "noAttacks" } }).reflex], [23, 28]);
eq("and what it costs the gunners", [v.vehicleAttack({ bab: 8, int: 3, state: { defensive: "attacks", master: true } }).total, v.vehicleAttack({ bab: 8, int: 3, state: { defensive: "noAttacks", master: true } }).total], [9, 6]);
eq("snap roll", [D({ ...xwing, least: 31 }).reflex, D({ ...xwing, least: 12 }).reflex], [31, 18]);
eq("battery, every 2", [v.batteryHits(26, 20, 6, 2), v.batteryHits(26, 20, 6)], [3, 2]);
// modifiers: kinds of vehicle, bonuses robbed, rerolls tied to circumstances
const line = o => ({ target: "attack.ranged", value: 0, condition: "", ...o });
const c = M.collectModifiers([{ name: "Focus", system: { chosenVehicle: "walker", modifiers: [line({ value: 2, when: ["vehicleWeapon"], vehicleKinds: ["@chosen"] })] } }, { name: "Cheer", system: { modifiers: [line({ value: 1, type: "morale" }), line({ value: -1, type: "morale" })] } }], undefined, {});
eq("aboard the kind chosen", [M.rollModifiers(c.reminders, ["attack.ranged"], "", { when: ["vehicleWeapon"], craft: "walker" }).bonus, M.rollModifiers(c.reminders, ["attack.ranged"], "", { when: ["vehicleWeapon"], craft: "speeder" }).bonus], [2, 0]);
eq("morale robbed, penalties stay", [c.totals["attack.ranged"], M.collectModifiers([{ name: "Cheer", system: { modifiers: [line({ value: 1, type: "morale" }), line({ value: -1, type: "morale" })] } }], undefined, { without: ["morale"] }).totals["attack.ranged"]], [0, -1]);
const g = M.collectModifiers([{ name: "Gunnery", system: { modifiers: [line({ kind: "reroll", when: ["vehicleWeapon", "asGunner"] })] } }]);
eq("a reroll only where it holds", [M.rollOptions(g.reminders, ["attack.ranged"], "", { when: ["vehicleWeapon", "asGunner"] }).rerolls.length, M.rollOptions(g.reminders, ["attack.ranged"], "", { when: [] }).rerolls.length], [1, 0]);
// the content: every field says something the system knows
const src = path.join(sys, "packs/_source"), all = d => fs.readdirSync(path.join(src, d)).map(x => JSON.parse(fs.readFileSync(path.join(src, d, x), "utf8")));
const en = JSON.parse(fs.readFileSync(path.join(sys, "lang/en.json"), "utf8")).SAGA, wrong = [];
const check = (name, s) => { for ( const m of s.modifiers ?? [] ) for ( const key of m.when ?? [] ) if ( !SAGA.modifierWhen.includes(key) ) wrong.push(`${name}: when ${key}`); for ( const key of s.rules ?? [] ) if ( !SAGA.rules.includes(key) || !en.Rule[key] ) wrong.push(`${name}: rule ${key}`);
  for ( const key of s.aura?.does ?? [] ) if ( !SAGA.auraDoes.includes(key) || !en.Aura.doing[key] ) wrong.push(`${name}: does ${key}`); };
for ( const d of ["talents", "feats", "maneuvers", "vehicle-systems"] ) for ( const x of all(d) ) check(x.name, x.system);
const ships = all("vehicles"), tactical = ships.filter(x => x.items.some(i => i.system.category === "tactic"));
for ( const x of tactical ) for ( const i of x.items ) check(`${x.name}/${i.name}`, i.system);
eq("only the talent for a kind of vehicle is tied to one", ["talents", "feats"].flatMap(d => all(d)).filter(x => (x.system.modifiers ?? []).some(m => m.vehicleKinds?.length)).map(x => x.name), ["Vehicle Focus"]);
eq("content is in order", wrong, []);
eq("every ship with Tactical Fire has it", ships.filter(x => /Tactical Fire/.test(x.system.notes ?? "") && !x.items.some(i => i.system.category === "tactic")).map(x => x.name), []);
eq("given as a turn begins", tactical.filter(x => x.items.some(i => i.system.aura?.atTurn)).map(x => x.name).sort(), ["Scythe-Class Battlecruiser", "ShaShore-Class Frigate", "The Indomitable", "Ton-Falk-Class Escort Carrier"]);
eq("one to a ship", tactical.filter(x => x.items.filter(i => i.system.category === "tactic").length !== 1).length, 0);
eq("circumstances and what areas do have words", [...SAGA.modifierWhen.filter(k => !en.When[k]), ...SAGA.auraDoes.filter(k => !en.Aura.doing[k])], []);
console.log(bad ? `${bad} of ${n} failed` : `craft and tactics: ${n} pass`);
if ( bad ) process.exitCode = 1;
