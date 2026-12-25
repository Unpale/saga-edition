import { pathToFileURL } from "node:url"; import path from "node:path";
globalThis.foundry = { utils: {}, data: { fields: {} }, abstract: {}, applications: { api: { ApplicationV2: class {} } } }; globalThis.Hooks = { on() {}, once() {} };
const z = await import(pathToFileURL(path.join(process.argv[2], "module/hazards.mjs")));
let bad = 0, n = 0; const eq = (name, got, want) => { n++; if ( JSON.stringify(got) !== JSON.stringify(want) ) { bad++; console.log("FAIL", name, JSON.stringify(got), "wanted", JSON.stringify(want)); } };
const dioxis = { attack: 10, defense: "fortitude", damage: "4d6", halfOnMiss: true, steps: -1, livingOnly: true, ignoresEquipment: true, recurs: "turnStart", endsOnMiss: true, skills: [{ skill: "treatInjury", dc: 23, ends: true }] };
const man = { defenses: { fortitude: { total: 18, armor: 2 } } }, droid = { ...man, droid: true }, speeder = { defenses: { fortitude: 20 }, vehicle: true };
eq("hit", z.judgeHazard(dioxis, man, { natural: 8, total: 18 }, 14), { immune: false, hit: true, defense: 16, amount: 14, steps: -1, by: 2 });
eq("miss: half", z.judgeHazard(dioxis, man, { natural: 5, total: 15 }, 15), { immune: false, hit: false, defense: 16, amount: 7, steps: 0, by: null });
eq("armor counts when it does not ignore it", z.judgeHazard({ ...dioxis, ignoresEquipment: false }, man, { natural: 7, total: 17 }, 10).hit, false);
eq("a natural 20 hits, a natural 1 misses", [z.judgeHazard(dioxis, { defenses: { fortitude: { total: 40 } } }, { natural: 20, total: 30 }, 10).hit, z.judgeHazard(dioxis, man, { natural: 1, total: 99 }, 10).hit], [true, false]);
eq("droids and vehicles", [z.judgeHazard(dioxis, droid, { natural: 20, total: 30 }, 10).immune, z.judgeHazard(dioxis, speeder, { natural: 20, total: 30 }, 10).immune, z.judgeHazard({ ...dioxis, livingOnly: false }, speeder, { natural: 10, total: 20 }, 10).hit], [true, true, true]);
eq("no attack: it simply happens", z.judgeHazard({ attack: null, defense: "", steps: -1 }, man, null, 6), { immune: false, hit: true, defense: null, amount: 6, steps: -1, by: null });
eq("no half on a miss", z.judgeHazard({ ...dioxis, halfOnMiss: false }, man, { natural: 2, total: 12 }, 15).amount, 0);
const boom = { attack: 10, defense: "reflex", damage: "5d6", halfOnMiss: true, area: "burst", areaRadius: 1 }, ref = (more = {}) => ({ defenses: { reflex: { total: 15 } }, ...more });
eq("an explosion: hit, miss, Evasion, cover", [z.judgeHazard(boom, ref(), { natural: 8, total: 18 }, 15).amount, z.judgeHazard(boom, ref(), { natural: 3, total: 13 }, 15).amount, z.judgeHazard(boom, ref({ evasion: true }), { natural: 8, total: 18 }, 15).amount, z.judgeHazard(boom, ref({ evasion: true }), { natural: 3, total: 13 }, 15).amount, z.judgeHazard(boom, ref({ cover: "cover" }), { natural: 8, total: 18 }, 15).amount], [15, 7, 7, 0, 0]);
eq("more dice", [z.moreDice("5d6", 2), z.moreDice("(4d10) * 2", 2), z.moreDice("5d6", 0)], ["7d6", "(6d10) * 2", "5d6"]);
eq("charges together", [1, 2, 3, 4, 8].map(z.togetherDice), [0, 2, 2, 4, 6]);
eq("lingers", [z.lingers(dioxis), z.lingers({ recurs: "", skills: [] }), z.lingers({ recurs: "once", persistent: true, skills: [] }), z.lingers({ recurs: "", skills: [{ ends: true }] })], [true, false, true, true]);
// Damage for each of something: the dice and plain numbers that many times.
{ const { timesDamage } = await import((await import("node:url")).pathToFileURL(process.argv[2] + "/module/hazards.mjs"));
  for ( const [a, n, want] of [["1d6", 7, "7d6"], ["2d4+1", 3, "6d4+3"], ["1d6", 1, "1d6"]] ) console.log(timesDamage(a, n) === want ? "pass" : `FAIL ${a} times ${n}: ${timesDamage(a, n)}`); }

console.log(bad ? `${bad} of ${n} failed` : `${n} passed`); process.exit(bad ? 1 : 0);
