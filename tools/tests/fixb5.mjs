// Proficiencies in one bracket, a droid's faulty part, whose rounds a fight counts, the DC a check is asked for with.
//   node tools/tests/fixb5.mjs "<system folder>"
import fs from "node:fs"; import path from "node:path"; import { pathToFileURL } from "node:url";
const sys = process.argv[2] ?? process.cwd(), load = f => import(pathToFileURL(path.join(sys, "module", f)));
const read = f => fs.readFileSync(path.join(sys, "module", f), "utf8"), entry = (pack, f) => JSON.parse(fs.readFileSync(path.join(sys, "packs/_source", pack, `${f}.json`), "utf8"));
globalThis.foundry ??= { utils: { deepClone: o => JSON.parse(JSON.stringify(o)) }, data: { fields: {} }, abstract: {}, applications: { api: {} } };
globalThis.game ??= { i18n: { localize: k => k, format: k => k } };
globalThis.Hooks ??= { on() {}, once() {} };
let pass = 0, fail = 0;
const eq = (name, got, want) => { if ( JSON.stringify(got) === JSON.stringify(want) ) pass++; else { fail++; console.log("FAIL", name, JSON.stringify(got), "wanted", JSON.stringify(want)); } };
/** A function of a module that cannot be loaded without the game, taken out of its text. */
const cut = (file, start, end, give, scope = {}) => { const t = read(file), a = t.indexOf(start), b = t.indexOf(end, a); if ( (a < 0) || (b < 0) ) throw new Error(`${file}: ${start}`); return new Function(...Object.keys(scope), `${t.slice(a, b).replace(/export /g, "").replace(/await import\(/g, "await stand(")}\nreturn ${give};`)(...Object.values(scope)); };

/* 6.11: one bracket, several choices */
const N = await load("npc-paste.mjs");
eq("choices of a bracket", ["pistols, simple weapons", "pistols and rifles", "light, medium, and heavy", "Knowledge (tactics, technology), Pilot", "rifles", ""].map(N.choicesOf),
  [["pistols", "simple weapons"], ["pistols", "rifles"], ["light", "medium", "heavy"], ["Knowledge (tactics, technology)", "Pilot"], ["rifles"], []]);
const M = docs => new Map(docs.map(d => [N.norm(d.name), d])), none = () => M([]);
const packs = { classes: M([entry("classes", "soldier")]), species: none(), feats: M(["weapon-proficiency", "weapon-focus", "armor-proficiency-light", "armor-proficiency-medium", "skill-training", "force-training"].map(f => entry("feats", f))), talents: none(), "force-powers": none(), "force-lore": none(), weapons: none(), armor: none(), equipment: none(), "droid-systems": none() };
const feats = line => N.assemble(N.readBlock(`Guard CL 1\nMedium Human soldier 1\nhp 30; Threshold 12\nAbilities Str 10, Dex 10, Con 10, Int 10, Wis 10, Cha 10\nFeats ${line}`), packs).actor.items.filter(i => i.type === "feat").map(i => [i.name, i.system.weaponGroup || i.system.chosenSkill || ""]);
eq("proficiencies one by one", feats("Weapon Proficiency (pistols, simple weapons), Armor Proficiency (light, medium)"), [["Weapon Proficiency (Pistols)", "Pistols"], ["Weapon Proficiency (Simple Weapons)", "Simple Weapons"], ["Armor Proficiency (Light)", ""], ["Armor Proficiency (Medium)", ""]]);
eq("skills and focus too", feats("Skill Training (Endurance, Perception), Weapon Focus (pistols and rifles)"), [["Skill Training (Endurance)", "endurance"], ["Skill Training (Perception)", "perception"], ["Weapon Focus (Pistols)", "Pistols"], ["Weapon Focus (Rifles)", "Rifles"]]);
eq("a feat that takes no choice stays one", feats("Force Training (a, b)").length, 1);

/* 6.31: what a faulty part may be, and what is made with it */
const U = await load("usedwith.mjs"), faulty = entry("droid-systems", "faulty-system"), sig = entry("talents", "bounty-hunter--signature-item");
const it = (id, type, system = {}, flags = {}) => ({ id, name: id, type, system, flags: { "saga-edition": flags } });
const claw = it("claw", "droidSystem", { category: "appendage", appendage: "claw" }), strike = it("strike", "weapon", { natural: true }, { appendage: "claw" }), gun = it("gun", "weapon"), torch = it("torch", "droidSystem", { category: "accessory", builtInWeapons: ["Fusion Cutter"] }), cutter = it("cutter", "weapon", {}, { builtIn: "fusion cutter" });
const quirk = { ...it("q1", "droidSystem", { ...faulty.system, chosenItem: "" }) }, other = it("q2", "droidSystem", { ...faulty.system, chosenItem: "gun" }), noisy = it("q3", "droidSystem", { category: "quirk" });
const all = [claw, strike, gun, torch, cutter, quirk, other, noisy, it("x", "feat")];
eq("its own things, once each, no quirk, not another's part", U.thingsToChoose(quirk, all).map(i => i.id), ["claw", "torch"]);
eq("without the other quirk", U.thingsToChoose(quirk, all.filter(i => i !== other)).map(i => i.id), ["claw", "gun", "torch"]);
eq("what waits for a thing", [U.wantsThing(faulty), U.wantsThing(sig), U.wantsThing(noisy)], [true, true, false]);
eq("an attack with the claw is made with the system", ["with:strike", "with:claw"].every(f => U.weaponFacts({ items: all }, strike).includes(f)), true);
eq("a built-in weapon as well", U.weaponFacts({ items: all }, cutter).includes("with:torch"), true);
eq("no other weapon", U.weaponFacts({ items: all }, gun).some(f => /claw|torch/.test(f)), false);
eq("a creature's own body has none", U.weaponFacts({ items: [] }, it("bite", "weapon", { natural: true })), []);

/* 6.19: the Repair button gives what is due, whichever way the droid counts its damage */
{ const calls = [], S = { droidRepair: { dc: 20, self: -5 }, conditionTrack: [0, 1, 2, 3, 4, 5] };
  const who = { id: "m", isOwner: true, name: "m", system: { skills: { mechanics: { trained: true, total: 9 } } } };
  const run = async (total, simple) => { calls.length = 0; const droid = { system: { level: 2, hp: { value: 0, max: 9 }, condition: 5 }, statuses: new Set(), update: async () => {}, toggleStatusEffect: async () => {} };
    // (What it asks of other files: whose work it is, the use's own window, the Force Point after it.)
    const stands = { "./skilluse.mjs": { findUse: () => ({}), rollUse: async () => ({ flags: { "saga-edition": { roll: { total, natural: 1 } } } }) }, "./rolls.mjs": {}, "./vehicle.mjs": { settle: async (crew, r) => r } };
    const f = cut("droid.mjs", "export async function repairDroid", "/** Shut a willing", "repairDroid", { SAGA: S, ID: "saga-edition", D: k => k, plain: () => simple, repairOutcome: o => ({ ok: o.total >= 20, hp: 2, healed: 2 }), quirksAfter: async use => calls.push(use),
      say: async () => {}, pickTrained: async () => who, stand: async file => stands[file], ui: { notifications: { warn() {} } }, game: { user: { targets: new Set() } } });
    await f(droid); return calls.map(c => c.bringsQuirk); };
  eq("repaired", [await run(25, false), await run(25, true), await run(5, false)], [[true], [true], []]); }

/* 7.1: a fight counts its own notes and rounds */
{ const scope = { ID: "saga-edition" }, notesOf = cut("encounter.mjs", "export const fightNotes", "/** How many rounds", "fightNotes", scope), rounds = cut("encounter.mjs", "export const roundsFought", "async function fightOver", "roundsFought", scope);
  const n = (actor, fight, round, more = {}) => ({ flags: { "saga-edition": { undo: { actor }, fight, round, ...more } } });
  const list = [n("foe", "A", 1), n("far", "B", 10), n("foe", "B", 9), n("foe", "A", 4, { undone: true }), { flags: {} }], mine = notesOf(list, "A", ["foe", "hero"]);
  eq("only this fight's", [mine.length, rounds(mine, 3), rounds([], 3)], [1, 1, 3]);
  eq("the note says which fight", /fight: fight\?\.id/.test(read("damage.mjs")), true); }

/* 7.2: the DC goes with the use */
{ const f = cut("skilluse.mjs", "export function difficultiesOf", "/** The GM's dialog", "difficultiesOf"), use = k => entry("skill-uses", k).system, dcs = k => f(use(k)).map(r => r.dc);
  eq("Balance", dcs("acrobatics-balance"), [10, 15, 20, 15]);
  eq("a usual DC first", f(use("acrobatics-reduce-falling-damage"))[0], { usual: true, dc: 15 });
  eq("a DC worked out, or no DC: none first", [dcs("acrobatics-escape-bonds")[0], dcs("perception-notice-targets")[0]], ["", ""]);
  eq("one DC: nothing to choose", [dcs("acrobatics-tumble"), f(null)], [[], []]); }

console.log(`fixb5: ${pass} pass ${fail} fail`);
process.exit(fail ? 1 : 0);
