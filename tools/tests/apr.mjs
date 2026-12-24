// Padawans: who trains whom, the guard's figures, and a history rebuilt as a knight's.
import { pathToFileURL } from "node:url";
import fs from "node:fs";
class Model { static defineSchema() { return {}; } }
globalThis.foundry = { utils: { escapeHTML: s => s }, applications: { api: { ApplicationV2: class {}, DocumentSheetV2: class {} } }, abstract: { TypeDataModel: Model, DataModel: Model }, data: { fields: new Proxy({}, { get: () => class {} }) } };
globalThis.Hooks = { on() {}, once() {} }; globalThis.CONFIG = {};
const at = f => import(pathToFileURL(`${process.argv[2]}/module/${f}`));
const master = { uuid: "Actor.m", id: "m", system: {} }, pad = { uuid: "Actor.p", system: { apprentice: { master: "Actor.m", knighted: false } } }, old = { uuid: "Actor.o", system: { apprentice: { master: "Actor.m", knighted: true } } };
globalThis.game = { actors: [master, pad, old] }; globalThis.fromUuidSync = u => game.actors.find(a => a.uuid === u) ?? null;
const L = await at("leading.mjs"), P = await at("apprentice.mjs"), { SAGA } = await at("config.mjs"), G = await at("progression.mjs");
let pass = 0, fail = 0; const eq = (n, a, b) => { if ( JSON.stringify(a) === JSON.stringify(b) ) pass++; else { fail++; console.log("FAIL", n, JSON.stringify(a), "want", JSON.stringify(b)); } };
eq("the master", [L.masterOf(pad)?.id, L.masterOf(old), L.masterOf(master)], ["m", null, null]);
eq("in training, and ever trained", [L.apprenticesOf(master).length, L.apprenticesOf(master, { knighted: true }).length], [1, 2]);
const rows = Array.from({ length: 7 }, (_, i) => ({ classId: "n", hp: 3, hpRolled: true, locked: true, choices: i ? (i === 3 ? { abilities: ["wis"] } : {}) : { feat: "f", startingFeats: ["x"] } }));
const got = P.knightRows(rows, "jedi", "knight", [1, 2, 3, 4, 5, 6, 7, 8]), cls = { jedi: { id: "jedi", system: { hitDie: 10 } }, knight: { id: "knight", system: { hitDie: 10 } } };
eq("eight levels", [got.length, got.filter(r => r.classId === "jedi").length, got.at(-1).classId], [8, 7, "knight"]);
eq("feats and scores kept, starting feats not", [got[0].choices, got[3].choices], [{ feat: "f" }, { abilities: ["wis"] }]);
eq("hit points: thirty, then the dice", G.buildProgression(got, id => cls[id]).hp, 30 + 2 + 3 + 4 + 5 + 6 + 7 + 8);
eq("no prestige class", P.knightRows(rows, "jedi", "", []).length, 7);
// What the settings name exists in the compendium's sources.
const names = d => fs.readdirSync(`packs/_source/${d}`).map(f => JSON.parse(fs.readFileSync(`packs/_source/${d}/${f}`))), classes = names("classes").map(c => c.name);
eq("classes", [SAGA.apprentice.class, SAGA.apprentice.knight.heroic, SAGA.apprentice.knight.prestige].every(n => classes.includes(n)), true);
eq("the destiny", names("destinies").some(d => SAGA.apprentice.boon.endsWith(d._id) && d.system.effects.some(e => e.role === "destinyBonus")), true);
eq("the weapon", names("weapons").some(w => w.name === SAGA.apprentice.weapon), true);
// Every "redirects" in the compendium is one the data model allows.
const model = /redirects: new f\.StringField\([^)]*choices: \[([^\]]*)\]/.exec(fs.readFileSync("module/data/item.mjs", "utf8"))[1].split(",").map(s => JSON.parse(s.trim()));
eq("redirects known", ["talents", "feats"].flatMap(names).flatMap(i => i.system.effects ?? []).map(e => e.redirects).filter(r => r && !model.includes(r)), []);
console.log(`${pass} pass, ${fail} fail`);
