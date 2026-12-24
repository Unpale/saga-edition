// Holocrons: lost powers, what a gatekeeper keeps of its maker, milestones; and that every thing the settings name exists.
import { pathToFileURL } from "node:url";
import fs from "node:fs";
class Model { static defineSchema() { return {}; } }
globalThis.foundry = { utils: { escapeHTML: s => s }, applications: { api: { ApplicationV2: class {}, DocumentSheetV2: class {} } }, abstract: { TypeDataModel: Model, DataModel: Model }, data: { fields: new Proxy({}, { get: () => class {} }) } };
globalThis.Hooks = { on() {}, once() {} }; globalThis.CONFIG = {}; globalThis.game = { actors: [], items: [], i18n: { localize: k => k, format: k => k } };
const at = f => import(pathToFileURL(`${process.argv[2]}/module/${f}`)), H = await at("holocron.mjs"), { SAGA } = await at("config.mjs"), P = await at("prestige.mjs");
let pass = 0, fail = 0; const eq = (n, a, b) => { if ( JSON.stringify(a) === JSON.stringify(b) ) pass++; else { fail++; console.log("FAIL", n, JSON.stringify(a), "want", JSON.stringify(b)); } };
const list = [{ name: "Surge" }, { name: "Rend" }, { name: "Phase" }], names = l => l.map(e => e.name);
eq("lost to all", names(H.openTo(list, ["rend", "Phase"], [])), ["Surge"]);
eq("one of them taught", names(H.openTo(list, ["rend", "Phase"], ["Phase"])), ["Surge", "Phase"]);
eq("levels", [15, 19, 7, 1].map(H.keeperLevel), [5, 6, 2, 1]);
eq("milestones", H.progressOf([1, 1, 0, 2, 2, 0, 0, 0]), [2, 6]);
const read = d => fs.readdirSync(`packs/_source/${d}`).map(f => JSON.parse(fs.readFileSync(`packs/_source/${d}/${f}`))), feats = read("feats"), talents = read("talents"), find = (l, n) => l.find(i => i.name === n).system;
eq("of the body", [find(feats, "Weapon Finesse"), find(feats, "Toughness"), find(talents, "Block"), { ...find(feats, "Skill Focus"), chosenSkill: "jump" }].map(H.bodily), [true, true, true, true]);
eq("of the mind", [find(feats, "Linguist"), find(feats, "Unwavering Resolve"), find(feats, "Improved Defenses"), find(talents, "Force Perception"), { ...find(feats, "Skill Focus"), chosenSkill: "useTheForce" }].map(H.bodily), [false, false, false, false, false]);
const has = (d, uuid) => read(d).find(e => uuid.endsWith(`.${e._id}`));
for ( const k of Object.keys(SAGA.holocron.kinds) ) {
  const item = has("equipment", SAGA.holocron.stock[k]);
  eq(`${k}: the holocron`, [item?.system.holocron.kind, !!has("npcs", SAGA.holocron.keepers[k]), item?.system.holocron.keepers], [k, true, [SAGA.holocron.keepers[k]]]);
}
eq("traits", SAGA.holocron.traits.map(id => read("abilities").find(t => t._id === id)?.name), ["Hologram", "Instructive Bond"]);
eq("the bond is paid for", read("abilities").find(t => t.name === "Instructive Bond").system.effects.map(e => [e.theyPay, e.modifiers.length]), Array(5).fill([true, 1]));
eq("skills known", SAGA.holocron.loses.filter(k => !(k in SAGA.skills)), []);
eq("the tradition", read("classes").find(c => c.name === "Sith Apprentice").system.needTradition, SAGA.holocron.kinds.sith.tradition);
// Every word the module asks for is there.
const lang = JSON.parse(fs.readFileSync("lang/en.json")).SAGA.Holocron, text = fs.readFileSync("module/holocron.mjs", "utf8") + fs.readFileSync("templates/actor/force.hbs", "utf8");
eq("words", [...text.matchAll(/\bH\("([\w.]+)"/g), ...text.matchAll(/SAGA\.Holocron\.([\w.]+)/g)].map(m => m[1]).filter(k => typeof k.split(".").reduce((o, p) => o?.[p], lang) !== "string"), []);
eq("steps in words", SAGA.holocron.steps.filter(s => !lang.step[s]?.name || !lang.step[s]?.text), []);
console.log(`${pass} pass, ${fail} fail`);
process.exitCode = fail ? 1 : 0;
