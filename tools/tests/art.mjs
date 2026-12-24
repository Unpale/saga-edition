// Artillery strikes: the check, where a stray one goes, the count of rounds, the shares of the blast; and that every strike's gear, hazard and use fit together.
import { pathToFileURL } from "node:url";
import fs from "node:fs";
class V2 {}
globalThis.CONST = { GRID_SNAPPING_MODES: {}, WALL_DOOR_TYPES: {}, WALL_DOOR_STATES: {} };
globalThis.foundry = { utils: { deepClone: structuredClone, escapeHTML: s => s }, data: { fields: {} }, abstract: {}, applications: { api: { ApplicationV2: V2, DialogV2: V2 }, ux: {} }, documents: {}, dice: {} }; globalThis.Hooks = { on() {}, once() {} };
const at = f => import(pathToFileURL(`${process.argv[2]}/module/${f}`)), A = await at("artillery.mjs"), H = await at("hazards.mjs"), F = await at("fleet.mjs");
let pass = 0, fail = 0; const eq = (n, a, b) => { if ( JSON.stringify(a) === JSON.stringify(b) ) pass++; else { fail++; console.log("FAIL", n, JSON.stringify(a), "want", JSON.stringify(b)); } };
eq("the check", [15, 16, 17, 24, 12].map(t => A.called(t, 15)), [{ off: 0, bonus: 0 }, { off: 0, bonus: 0 }, { off: 0, bonus: 1 }, { off: 0, bonus: 4 }, { off: 3, bonus: 0 }]);
const aim = A.squareAt({ i: 5.8, j: 5.2 });
eq("the square, and its lean", aim, { i: 5, j: 5, lean: [1, 0] });
for ( const n of [2, 3, 4, 6] ) { const b = F.blockSquares(A.middleOf(aim, n), n); eq(`a block of ${n} holds the square aimed at`, [b.length, b.some(s => s.i === 5 && s.j === 5)], [n * n, true]); }
eq("2 by 2 leans to the pointer", F.blockSquares(A.middleOf(aim, 2), 2).map(s => [s.i, s.j]), [[5, 4], [6, 4], [5, 5], [6, 5]]);
eq("off by three", [{ i: 20, j: 5.5 }, { i: 9, j: 9 }, { i: 5.5, j: -9 }].map(p => { const s = A.strayed(aim, 3, p); return [s.i, s.j]; }), [[8, 5], [8, 8], [5, 2]]);
for ( let k = 0; k < 40; k++ ) { const s = A.strayed(aim, 4, { i: 5.5 + Math.cos(k), j: 5.5 + Math.sin(k) }); if ( Math.max(Math.abs(s.i - 5), Math.abs(s.j - 5)) !== 4 ) eq("always as far off as the check", s, 4); }
const s = { due: { combat: "c", round: 3, combatant: "b" }, end: 100 }, turns = ["a", "b", "c"], f = (round, turn) => A.roundsLeft(s, { id: "c", round, turn, turns }, 0);
eq("rounds in a fight", [f(1, 1), f(2, 2), f(3, 0), f(3, 1), f(3, 2), f(4, 0)], [2, 1, 1, 0, 0, 0]);
eq("whoever called it has left the fight", A.roundsLeft(s, { id: "c", round: 3, turn: 0, turns: ["a"] }, 0), 0);
eq("no fight: the clock", [A.roundsLeft(s, null, 82), A.roundsLeft(s, null, 99), A.roundsLeft(s, null, 100)], [3, 1, 0]);
const h = { area: "square", defense: "reflex", attack: 5, halfOnMiss: true }, who = beside => ({ defenses: { reflex: 15 }, beside }), j = (total, beside) => H.judgeHazard(h, who(beside), { natural: 9, total }, 40).amount;
eq("target square and the rest", [j(16, false), j(12, false), j(16, true), j(12, true)], [40, 20, 20, 0]);
const read = d => fs.readdirSync(`${process.argv[2]}/packs/_source/${d}`).map(x => JSON.parse(fs.readFileSync(`${process.argv[2]}/packs/_source/${d}/${x}`))), hz = read("hazards"), gear = read("equipment").filter(e => e.system.category === "Artillery Strikes"), use = read("skill-uses").find(u => u.system.key === "knowledge-tactics-artillery");
eq("eight strikes, each with its hazard", [gear.length, gear.every(e => { const x = hz.find(z => z.name === e.system.hazard)?.system; return (x?.explosive === "strike") && (x.fuse > 0) && x.halfOnMiss && e.system.grantsUses.includes(use.system.key) && e.system.stackable && e.system.useOnly; })], [8, true]);
const T = await at("stacks.mjs"), S = await at("selling.mjs"), no = (c, j) => T.changesUseOnly(c, 3, j);
eq("only to be used", [no({ system: { hazard: "x" } }), no({ name: "x" }), no({ system: { quantity: 4 } }), no({ system: { quantity: 4 } }, true), no({ system: { quantity: 2 } }), no({ system: { carry: "stowed" } }), no({ flags: {} })], [true, true, true, false, false, false, false]);
eq("not sold", [true, false].map(useOnly => S.sellable({ type: "equipment", system: { cost: 500, useOnly } })), [false, true]);
console.log(`${pass} pass, ${fail} fail`);
