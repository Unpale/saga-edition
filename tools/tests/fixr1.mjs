// What feats and talents ask for, places in the level history, class bonus lists, Take 20, two different scores. node tools/tests/fixr1.mjs "<system folder>"
import { pathToFileURL } from "node:url"; import path from "node:path"; import fs from "node:fs";
const sys = process.argv[2], load = f => import(pathToFileURL(path.join(sys, "module", f)));
let fails = 0;
const eq = (name, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if ( !ok ) fails++; console.log(ok ? "pass" : "FAIL", name, ok ? "" : `\n   got  ${JSON.stringify(got)}\n   want ${JSON.stringify(want)}`); };
globalThis.Hooks = { on() {}, once() {} };
globalThis.foundry = { utils: { escapeHTML: t => t }, applications: { api: { ApplicationV2: class {}, DialogV2: {} } } };
globalThis.CONFIG = { SAGA: {} };
const source = dir => fs.readdirSync(path.join(sys, "packs/_source", dir)).filter(f => f.endsWith(".json")).map(f => JSON.parse(fs.readFileSync(path.join(sys, "packs/_source", dir, f), "utf8"))).filter(d => d.system);
const N = await load("needs.mjs"), P = await load("progression.mjs"), { SAGA } = await load("config.mjs"), D = await load("destiny.mjs");
const feats = source("feats"), talents = source("talents"), classes = source("classes"), feat = name => feats.find(f => f.name === name).system, talent = name => talents.find(f => f.name === name).system;
const lacks = (system, who) => N.needsUnmet(N.needsOf(system), who).map(u => u.key);
const human = { names: [], scores: { str: 10, dex: 13, con: 10, int: 10, wis: 10, cha: 10 }, trained: ["climb"], species: "Human", droid: false, bab: 0, level: 1, darkSide: 0, talents: [] };
eq("an ability score", [lacks(feat("Power Attack"), human), lacks(feat("Power Attack"), { ...human, scores: { ...human.scores, str: 13 } })], [["score"], []]);
eq("base attack", [lacks(feat("Triple Crit"), human), lacks(feat("Triple Crit"), { ...human, bab: 8 })], [["bab"], []]);
eq("a trained skill, one of two, any Knowledge", [lacks(feat("Burst of Speed"), human), lacks(feat("Risk Taker"), human), lacks(feat("Recall"), human)], [["skill"], [], ["anySkill"]]);
eq("a species", [lacks(feat("Pitiless Warrior"), human), lacks(feat("Pitiless Warrior"), { ...human, species: "Trandoshan" })], [["species"], []]);
eq("a droid, or not one", [lacks(feat("Damage Conversion"), human), lacks(feat("Force Sensitivity"), { ...human, droid: true })], [["droid"], ["living"]]);
eq("a rage of its species", [lacks(feat("Extra Rage"), human), lacks(feat("Extra Rage"), { ...human, names: ["Rage"] })], [["name"], []]);
eq("a Dark Side Score, and talents of a tree", [lacks(talent("Dark Presence"), human), lacks(talent("Self-Reliant"), human), lacks(talent("Self-Reliant"), { ...human, talents: [{ tree: "Inspiration" }] })], [["name", "score", "darkSide"], ["talents"], []]);
eq("a feat for one choice only", [N.knowsName(["Weapon Focus", "Weapon Focus (Rifles)"], "Weapon Focus (Lightsabers)"), N.knowsName(["weapon focus (lightsabers)"], "Weapon Focus"), N.knowsName(["Deflect"], "Block | Deflect")], [false, true, true]);
eq("a name that only begins alike is another", N.knowsName(["Dual Weapon Mastery II"], "Dual Weapon Mastery I"), false);

const list = name => classes.find(c => c.name === name).system.bonusFeatList, groups = name => list(name).filter(n => n.startsWith("Weapon Proficiency")).map(n => n.slice(20, -1));
eq("the weapon groups of each class's list", ["Jedi", "Noble", "Scoundrel", "Scout", "Soldier"].map(n => groups(n).length), [2, 4, 3, 4, 5]);
eq("Weapon Focus for a Jedi, Multi-Grab for a Soldier", [list("Jedi").includes("Weapon Focus (Lightsabers)"), list("Soldier").includes("Multi-Grab")], [true, true]);
eq("on the list by its choice", [N.onFeatList(list("Jedi"), "Weapon Focus", "Lightsabers"), N.onFeatList(list("Jedi"), "Weapon Focus", "Rifles"), N.onFeatList(list("Jedi"), "Weapon Focus"), N.onFeatList(list("Jedi"), "Toughness")], [true, false, true, false]);

const cls = (id, system) => ({ id, name: id, system: { hitDie: 8, bab: "threeQuarters", talentTrees: ["Slicer"], bonusFeatList: [], startingFeats: [], ...system } });
const jedi = cls("jedi", { bab: "full", talentTrees: ["Jedi Guardian"], bonusFeatList: ["Dodge", "Weapon Focus (Lightsabers)", "Weapon Proficiency (Lightsabers)"] }), get = id => ({ jedi, rogue: cls("rogue") })[id];
const prog = P.buildProgression([{ classId: "jedi", hp: 0, choices: {} }, { classId: "jedi", hp: 5, choices: {} }], get);
const catalog = ["Weapon Focus", "Weapon Proficiency", "Dodge", "Toughness"].map((name, i) => ({ id: `f${i}`, name, prerequisites: [], requirements: "", repeatable: i < 2, ...(name === "Dodge" ? { needScores: { dex: 15 } } : {}) }));
const view = isGM => P.progressionView(prog, { classes: [jedi], talents: [], feats: [{ id: "own", name: "Toughness", system: {} }], abilities: {}, loc: (k, d) => d?.names ? `needs ${d.names}` : k, isGM, featCatalog: catalog, known: ["Weapon Proficiency (Lightsabers)"], who: human, words: u => u.map(x => x.key) });
const bonus = gm => view(gm)[1].slots.find(s => s.key === "bonusFeat").options.map(o => [o.value, o.disabled ?? false]);
eq("a player's bonus feats: each for its choice, what is known left out, what is not met shut", bonus(false), [["pack:f2", true], ["pack:f0|Lightsabers", false]]);
eq("the GM's: nothing shut, and what is off the list named", bonus(true), [["own", false], ["pack:f2", false], ["pack:f0|Lightsabers", false]]);
eq("base attack as it was at the level", [P.whoAtLevel({ ...human, bab: 2, level: 2 }, prog, 0).bab, P.whoAtLevel({ ...human, bab: 2, level: 2 }, prog, 1).bab], [1, 2]);

const places = P.openPlaces(prog, "feat", { owned: () => true }), t = name => ({ name });
eq("one general place and one of the class's list", places.length, 2);
eq("room for a second only off the list", [N.hasRoom(places, [], t("Toughness")), N.hasRoom(places, [t("Toughness")], t("Cleave")), N.hasRoom(places, [t("Toughness")], t("Dodge")), N.hasRoom(places, [t("Dodge")], t("Toughness"))], [true, false, true, true]);
const trees = P.openPlaces(prog, "talent", { owned: () => true, extraTrees: ["Sense"] });
eq("a talent of the class's trees or one open to all", [N.hasRoom(trees, [], { tree: "Jedi Guardian" }), N.hasRoom(trees, [], { tree: "Sense" }), N.hasRoom(trees, [], { tree: "Slicer" })], [true, true, false]);

const skills = { climb: { trained: false, picked: false, focus: false }, stealth: { trained: true, picked: true, focus: true }, ride: { trained: false, picked: false, focus: true }, swim: { trained: true, granted: true, picked: false, focus: false } };
eq("focus only where trained", [N.focusUntrained(skills, { climb: { focus: true } }), N.focusUntrained(skills, { climb: { focus: true, trained: true } }), N.focusUntrained(skills, { stealth: { trained: false } }), N.focusUntrained(skills, { swim: { focus: true } }), N.focusUntrained(skills, { ride: { misc: 2, focus: true } })], [["climb"], [], ["stealth"], [], []]);
eq("no 20 on these, one on others", [["useTheForce", "deception", "pilot"].every(k => SAGA.noTake20.includes(k)), ["mechanics", "perception", "useComputer", "jump", "survival", "endurance"].some(k => SAGA.noTake20.includes(k)), SAGA.noTake20.every(k => k in SAGA.skills)], [true, false, true]);
const twice = [{ m: { target: "score.str", value: 1 }, index: 0 }, { m: { target: "score.str", value: 1 }, index: 3 }];
eq("two scores start apart", D.differentScores(twice).map(s => [s.m.target, s.index]), [["score.str", 0], ["score.dex", 3]]);
console.log(fails ? `${fails} FAILED` : "all passed"); process.exitCode = fails ? 1 : 0;
