// Sound effects: which moment a thing is, and which file it plays.   node tools/tests/snd.mjs
import { readFileSync, readdirSync } from "node:fs";
globalThis.foundry = { utils: { getProperty: (o, p) => p.split(".").reduce((x, k) => x?.[k], o), escapeHTML: s => s }, applications: { api: { ApplicationV2: class {} } } };
globalThis.Hooks = { on() {}, once() {} };
const { SAGA } = await import("../../module/config.mjs");
const { choose, setFor, shotKinds, shipKind, outcomeKinds, harmKinds } = await import("../../module/sounds.mjs");
let fails = 0;
const eq = (name, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if ( !ok ) fails++; console.log(ok ? "pass" : "FAIL", name, ok ? "" : `got ${JSON.stringify(got)}`); };
const set = { hit: { files: ["a", "b"], volume: 0.5 }, stun: { files: [] }, pistols: { files: ["p"], gm: true } }, src = (...a) => choose(...a)?.src ?? null;
eq("nothing set is silent", choose("miss", set), null);
eq("one of several", [0, 1].map(i => src("hit", set, "", () => i)), ["a", "b"]);
eq("the next in line when the first is empty", src(["stun", "pistols"], set), "p");
eq("its own first", src(["stun", "pistols"], set, "own"), "own");
eq("volume and GM only", [setFor("hit", set).volume, setFor("pistols", set).gm, setFor("miss", {}).gm, setFor("spotted", {}).gm], [0.5, true, false, true]);
eq("a preset, and one taken away", [src("lockOpened", {}), src("lockOpened", { lockOpened: { files: [] } })], ["sounds/lock.wav", null]);
eq("weapons", [shotKinds({ group: "Pistols" }), shotKinds({ group: "Rifles" }, { stun: true, autofire: true }), shotKinds({ group: "Lightsabers", lightsaber: true }, { melee: true }), shotKinds({ group: "Simple Weapons" }, { melee: true }),
  shotKinds({ group: "Bowcaster" }), shotKinds({ group: "Simple Weapons", natural: true }, { melee: true }), shotKinds({ group: "Grenades" }), shotKinds({ group: "Pistols" }, { melee: true })],
  [["pistols"], ["stun", "autofire", "rifles"], ["lightsaber"], ["melee"], ["ranged"], ["unarmed"], ["grenades"], ["melee"]]);
eq("ships' weapons", [{ range: "laserCannon" }, { range: "laserCannon", ion: true }, { range: "missile" }, { range: "turbolaser" }, { tractor: true }, { range: "" }].map(shipKind), ["shipLaser", "shipIon", "shipMissile", "shipTurbolaser", "shipTractor", "shipBlaster"]);
const at = (natural, total, crit = false) => outcomeKinds({ natural, total, verdict: { kind: "attack", defense: 15 }, card: { crit, dice: "1d20" } });
eq("attacks", [at(10, 15), at(10, 14), at(20, 22, true), at(1, 30), at(19, 25, true)], [["hit"], ["miss"], ["crit", "natural20", "hit"], ["natural1", "miss"], ["crit", "hit"]]);
eq("a check says only its 20 and its 1", [20, 10, 1].map(n => outcomeKinds({ natural: n, total: n, verdict: { kind: "dc", dc: 5 } })), [["natural20"], [], ["natural1"]]);
eq("harm", [harmKinds({ hp: 9, temp: 0, condition: 0 }, { hp: 5, temp: 0, condition: 1 }), harmKinds({ hp: 9, temp: 5, condition: 0 }, { hp: 9, temp: 2, condition: 0 }), harmKinds({ hp: 5, temp: 0, condition: 2 }, { hp: 9, temp: 0, condition: 0 })], [["condition", "hurt"], ["hurt"], []]);
const words = JSON.parse(readFileSync(new URL("../../lang/en.json", import.meta.url))).SAGA.Sound, keys = Object.values(SAGA.sounds).flatMap(g => Object.keys(g));
eq("every moment has its words", [keys.filter(k => !words.moment[k]), Object.keys(words.moment).filter(k => !keys.includes(k)), Object.keys(SAGA.sounds).filter(g => !words.group[g])], [[], [], []]);
eq("no moment twice", keys.length, new Set(keys).size);
const uses = readdirSync(new URL("../../packs/_source/skill-uses/", import.meta.url)).map(f => JSON.parse(readFileSync(new URL(`../../packs/_source/skill-uses/${f}`, import.meta.url))).system?.key);
eq("Block and Deflect are there", Object.values(SAGA.soundUses).flat().filter(k => !uses.includes(k)), []);
// Every moment asked for in the code is one there is.
const code = readdirSync(new URL("../../module/", import.meta.url)).filter(f => f.endsWith(".mjs")).flatMap(f => [...readFileSync(new URL(`../../module/${f}`, import.meta.url), "utf8").matchAll(/\b(?:sfx|hear)\("(\w+)"/g)].map(m => m[1]));
eq("nothing plays a moment that is not", code.filter(k => !keys.includes(k)), []);
console.log(fails ? `${fails} failed` : "all pass"); process.exit(fails ? 1 : 0);
