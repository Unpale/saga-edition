// Printed speeds and loads, unarmed attacks of a droid, faulty wiring, what a use may not be made on, help with an attack, a network of one's own.
//   node tools/tests/fixr6.mjs "<system folder>"
import fs from "node:fs"; import path from "node:path"; import { pathToFileURL } from "node:url";
const sys = process.argv[2] ?? process.cwd(), load = f => import(pathToFileURL(path.join(sys, "module", f)));
const read = f => fs.readFileSync(path.join(sys, "module", f), "utf8"), dir = pack => path.join(sys, "packs/_source", pack), entry = (pack, f) => JSON.parse(fs.readFileSync(path.join(dir(pack), `${f}.json`), "utf8"));
globalThis.foundry ??= { utils: { deepClone: o => JSON.parse(JSON.stringify(o)) }, data: { fields: {} }, abstract: {}, applications: { api: {} } };
globalThis.game ??= { i18n: { localize: k => k, format: (k, d) => `${k}|${d?.name ?? ""}` } };
globalThis.Hooks ??= { on() {}, once() {} };
let pass = 0, fail = 0;
const eq = (name, got, want) => { if ( JSON.stringify(got) === JSON.stringify(want) ) pass++; else { fail++; console.log("FAIL", name, JSON.stringify(got), "wanted", JSON.stringify(want)); } };

/* 6.1-6.3: a load of one's own, and the base speed behind a printed one */
const { SAGA } = await load("config.mjs"), { carryLoad, weightOf } = await load("carry.mjs"), N = await load("npc-paste.mjs");
const st = (weight, own) => carryLoad({ str: 12, weight, size: 1, own }, SAGA.carry);
eq("its own gear weighs nothing on it", [st(50, 0).heavy, st(50, 50).heavy, st(50, 50).weight, st(90, 50).heavy, st(10, 50).weight], [true, false, 0, true, 0]);
eq("slowed armor", [N.baseSpeed(4, { slowed: true }), N.baseSpeed(6, { slowed: true }), N.baseSpeed(3, { slowed: true }), N.baseSpeed(4, { own: 4, slowed: true })],
  [{ speed: 6, notSlow: false }, { speed: 6, notSlow: true }, { speed: 4, notSlow: false }, { speed: 4, notSlow: true }]);
eq("nothing slows it", [N.baseSpeed(4), N.baseSpeed(8, { more: 2 }), N.baseSpeed(0)].map(x => x.speed), [4, 6, 0]);
eq("squares of a feat under slowed armor", N.baseSpeed(6, { more: 2, slowed: true }).speed, 6);

/* Every ready-made NPC, by the sheet's own reckoning (where the printed blocks are on this computer) */
const file = path.join(sys, "tools/authoring/npcs/npc-blocks.json");
if ( fs.existsSync(file) ) {
  const raw = JSON.parse(fs.readFileSync(file, "utf8")), blocks = new Map((Array.isArray(raw) ? raw : Object.values(raw)).map(b => [N.norm(b.name), b]));
  let known = 0; const wrong = [], dark = [];
  for ( const f of fs.readdirSync(dir("npcs")).filter(f => f.endsWith(".json")) ) {
    const d = JSON.parse(fs.readFileSync(path.join(dir("npcs"), f), "utf8")), b = blocks.get(N.norm(d.name));
    if ( !b ) continue;
    known++;
    const printed = /immobile/i.test(b.speed ?? "") ? 0 : Number(/(\d+)\s*Squares?/i.exec(b.speed)?.[1] ?? NaN);
    const more = d.items.flatMap(i => i.system.modifiers ?? []).filter(m => (m.target === "speed") && !m.condition && !(m.when?.length) && !m.kind).reduce((a, m) => a + (Number(m.value) || 0), 0);
    const has = rule => d.items.some(i => [...(i.system.rules ?? [])].includes(rule));
    const worn = d.items.find(i => (i.type === "armor") && (i.system.equipped || (i.system.carry === "worn")) && (i.system.armorType !== "shield")), type = worn?.system.armorType ?? "";
    const slows = ["medium", "heavy"].includes(type) && !worn.system.noSpeedPenalty && !has("juggernaut");
    const heavy = carryLoad({ str: d.system.abilities.str.value ?? 10, weight: weightOf(d.items.filter(i => ["weapon", "armor", "equipment"].includes(i.type)).map(i => i.system)), size: SAGA.carry.size[d.system.size] ?? 1, own: d.system.loadOwn ?? 0 }, SAGA.carry).heavy;
    const full = d.system.speed + more + (has("longStride") && (!worn || (type === "light")) ? 2 : 0), now = (slows || heavy) ? Math.floor(full * SAGA.carry.speed) : full;
    if ( !Number.isNaN(printed) && (now !== printed) ) wrong.push(`${d.name}: printed ${printed}, worked out ${now}`);
    if ( (b.darkSide ?? 0) !== (d.system.darkSide ?? 0) ) dark.push(d.name);
  }
  if ( wrong.length ) console.log(wrong.join("\n"));
  eq(`printed speeds of ${known} ready-made NPCs`, wrong.length, 0);
  eq("printed dark side scores", dark, []);
}

/* 6.12: a natural weapon needs no feat */
const rolls = read("rolls.mjs"), line = rolls.slice(rolls.indexOf("const proficient = "), rolls.indexOf("if ( !proficient )"));
eq("natural weapons in the line of proficiency", /item\.system\.natural/.test(line), true);

/* 6.15 */
const wiring = entry("droid-systems", "faulty-wiring").system, hatch = entry("droid-systems", "sprung-hatch").system;
eq("told only when it matters", [wiring.modifiers[0].when, hatch.modifiers[0].when, wiring.rules], [["overThreshold"], ["overThreshold"], ["persistentOverThreshold"]]);
const { rollModifiers } = await load("modifiers.mjs"), line15 = { target: "damageTaken", value: 0, condition: "a panel pops open", source: "Sprung Hatch", group: "", type: "", when: ["overThreshold"] };
eq("its line on the card", [rollModifiers([line15], ["damageTaken"], "", { when: ["overThreshold"] }).notes, rollModifiers([line15], ["damageTaken"], "", { when: [] }).notes], [["Sprung Hatch: a panel pops open"], []]);

/* 6.18, 6.21, 6.28, 6.40 */
const D = await load("droid.mjs"), set = (...x) => new Set(x);
const who = (name, system, statuses = []) => ({ name, type: "character", system: { rules: set(), ...system }, statuses: new Set(statuses) });
const droid = who("R2", { hasDroidSystems: true, skills: { stealth: { trained: true } } }), man = who("Han", {}), heal = [{ heal: "@target.level", applies: "target", onlyKind: "" }];
const why = (use, them, actor = man) => D.refusedOn(actor, { effects: [], ...use }, [them]).map(t => t.split("|")[0].split(".").pop());
const aid = entry("skill-uses", "treat-injury-first-aid").system, off = entry("skill-uses", "mechanics-shut-down-droid").system, mend = entry("skill-uses", "mechanics-repair").system, back = entry("skill-uses", "mechanics-reactivate-droid").system;
eq("first aid", [why(aid, droid), why(aid, man)], [["notKind"], []]);
eq("the other healing of the living", ["critical-care", "long-term-care", "perform-surgery", "revivify"].map(f => entry("skill-uses", `treat-injury-${f}`).system.targetKind), ["living", "living", "living", "living"]);
const locked = more => who("R2", { hasDroidSystems: true, rules: set("lockedAccess"), ...more });
eq("locked access", [entry("droid-systems", "locked-access").system.rules, why(off, locked()), why(off, locked({ helpless: true })), why(off, droid)], [["lockedAccess"], ["barredBy"], [], []]);
const wreck = who("R2", { hasDroidSystems: true }, ["dead"]);
eq("a destroyed droid", [why(mend, wreck), why(mend, droid), why(back, wreck), why({ effects: heal }, wreck)], [["destroyed"], [], [], ["destroyed"]]);
eq("a power that reaches droids' minds", [why({ targetKind: "living", skills: ["useTheForce"] }, droid), why({ targetKind: "living", skills: ["useTheForce"] }, droid, who("Adept", { rules: set("droidMinds") }))], [["notKind"], []]);
eq("untrained", ["deception", "stealth", "climb", "perception", "initiative"].map(k => D.untrainedDroid(droid, k)), [true, false, false, false, false]);
eq("with a heuristic processor, or no droid", [D.untrainedDroid(who("C3", { hasDroidSystems: true, rules: set("heuristicProcessor") }), "deception"), D.untrainedDroid(man, "deception")], [false, false]);

/* 6.25, 6.29 */
const pro = entry("skill-uses", "usecomputer-reprogram-droid").system, bolt = entry("droid-systems", "restraining-bolt").system, own = entry("skill-uses", "mechanics-attach-or-remove-restraining-bolt").system;
eq("minutes of a reprogramming", [pro.takes, pro.takesUnit, SAGA.droidWork.reprogram.featMinutes], ["10", "minute", 30]);
eq("a bolt has a use of its own", [SAGA.droidFitBy[bolt.fitBy] === own.key, own.dc, own.action], [true, 10, "fullRound"]);

/* 6.27 */
const P = await load("protocol.mjs"), boss = { n: "boss" }, foe = { n: "foe" }, pal = { n: "pal" };
const help = (...aimed) => { const h = P.helpedBy(boss, aimed.map(([actor, side]) => ({ actor, side })), 1); return [h.whom.n, h.against?.n ?? ""]; };
eq("whom a droid helps", [help(), help([foe, -1]), help([pal, 1]), help([pal, 1], [foe, -1]), help([pal, 0]), help([boss, 1], [foe, -1])],
  [["boss", ""], ["boss", "foe"], ["pal", ""], ["pal", "foe"], ["pal", ""], ["boss", "foe"]]);

/* 6.32 */
const I = await load("immunity.mjs"), mind = [{ key: "mindAffecting", upTo: null, from: "droid" }];
const friend = uuid => ({ uuid, token: { disposition: 1 }, system: { rules: set() } }), link = { active: true, flags: { "saga-edition": { rules: ["openMind"], fromActor: "a" } } };
const net = (o = {}) => ({ token: { disposition: 1 }, system: { immune: mind, rules: set("openMind") }, items: [], effects: [link], ...o });
eq("a network reaches from its commander alone", [I.immunitiesAgainst(net(), friend("a")).length, I.immunitiesAgainst(net(), friend("b")).length], [0, 1]);
eq("a mind open by its own nature", I.immunitiesAgainst(net({ effects: [], items: [{ system: { rules: ["openMind"] } }] }), friend("b")).length, 0);
eq("a droid with neither", I.immunitiesAgainst(net({ effects: [], system: { immune: mind, rules: set() } }), friend("a")).length, 1);

console.log(`fixr6: ${pass} pass ${fail} fail`);
process.exit(fail ? 1 : 0);
