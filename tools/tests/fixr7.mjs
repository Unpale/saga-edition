// Skill uses and hazards, rules round (fixer 7): lines counted for each of something, who may make a use, falls made shorter, hazards a miss does not end.
import { pathToFileURL } from "node:url";
import { readFileSync, readdirSync } from "node:fs";
const S = process.argv[2];
class Any {}
globalThis.foundry = { utils: { escapeHTML: s => s }, applications: { api: { ApplicationV2: class {}, DialogV2: class {} }, sheets: {}, ux: {} }, abstract: { TypeDataModel: Any }, documents: {} };
globalThis.game = {}; globalThis.Hooks = { on() {}, once() {} }; globalThis.CONFIG = {};
const U = await import(pathToFileURL(S + "/module/skilluse.mjs")), H = await import(pathToFileURL(S + "/module/hazards.mjs"));
let pass = 0, fail = 0;
const eq = (n, a, b) => { if ( JSON.stringify(a) === JSON.stringify(b) ) pass++; else { fail++; console.log("FAIL", n, JSON.stringify(a), "want", JSON.stringify(b)); } };
const read = (dir, f) => JSON.parse(readFileSync(`${S}/packs/_source/${dir}/${f}.json`)).system, all = dir => readdirSync(`${S}/packs/_source/${dir}`).map(f => [f, JSON.parse(readFileSync(`${S}/packs/_source/${dir}/${f}`))]).filter(([, d]) => d.system);

// Counted lines.
const use = { dc: 25, adjust: [{ label: "Per day", value: 5, to: "dc", counted: true }, { label: "Far", value: -5, to: "check", counted: true }, { label: "Dark", value: -2, to: "check" }] };
eq("counts", U.useDifficulty(use, { adjust: [0, 1, 2], counts: { 0: 3, 1: 2 } }), { dc: 40, label: "Per day (3)", check: [{ value: -10, label: "Far (2)" }, { value: -2, label: "Dark" }] });
eq("none of it", U.useDifficulty(use, { adjust: [0, 1] }), { dc: 25, label: "", check: [] });
const rows = [{ label: "Far", value: -5, to: "check", auto: "squares:10", counted: true }, { label: "Day", value: 1, to: "dc", counted: true }, { label: "Hostile", value: -10, to: "check", auto: "attitude:hostile" }];
eq("adjust there and back", U.parseRows(U.rowsText(rows, "adjust"), "adjust"), rows);
const dcs = [{ label: "Large target", dc: 0, auto: "targetSize:large" }, { label: "Object", dc: 15, cuts: "half" }];
eq("dcs there and back", U.parseRows(U.rowsText(dcs, "dcs"), "dcs"), dcs);

// Who may make it.
const who = (o = {}) => ({ type: "character", system: o });
eq("a droid's own", [who(), who({ hasDroidSystems: true }), who({ noConstitution: true })].map(a => U.fitsMaker(a, { userKind: "droid" })), [false, true, true]);
eq("anyone's", U.fitsMaker(who(), { userKind: "" }), true);

// Falls.
eq("steps", [-1, 0, 9, 10, 20].map(by => H.fallSteps(by)), [0, 1, 1, 2, 3]);
eq("steps once", [-1, 0, 25].map(by => H.fallSteps(by, true)), [0, 1, 1]);
const fall = { dice: [6, 5, 4], total: 15 };
eq("dice off", [1, 2, 3, 5].map(n => H.fallLeft({ ...fall, whole: 15, n })), [11, 6, 0, 0]);
eq("half on a miss", [1, 2, 3].map(n => H.fallLeft({ ...fall, whole: 7, n })), [5, 3, 0]);

// A miss.
eq("stays", H.afterMiss({ staysOnMiss: true, recurs: "turnStart" }), "stay");
eq("in a trap room the room brings it back", H.afterMiss({ staysOnMiss: true, recurs: "" }), "");
eq("a poison ends", H.afterMiss({ endsOnMiss: true, recurs: "turnStart" }), "ends");
eq("nothing said", H.afterMiss({ recurs: "turnStart" }), "");

// The sources.
const uses = all("skill-uses"), hazards = all("hazards").filter(([, d]) => d.type === "hazard");
eq("no line for each of something is a tick", uses.flatMap(([f, d]) => (d.system.adjust ?? []).filter(a => !a.counted && !a.auto && /^(per|each|every)\b/i.test(a.label)).map(a => `${f}: ${a.label}`)), []);
eq("always at their penalty", [["climb-accelerated-climbing", -5], ["stealth-snipe", -10], ["deception-alternative-story"]].map(([f, n]) => read("skill-uses", f).adjust.some(a => (a.auto === "always") && (!n || (a.value === n)))), [true, true, true]);
eq("size is in Stealth already", read("skill-uses", "stealth-sneak").adjust.filter(a => /size/i.test(a.label)).length, 0);
eq("sizes read", read("skill-uses", "perception-notice-targets").dcs.every(r => r.auto.startsWith("targetSize:")), true);
eq("long-term care", read("skill-uses", "treat-injury-long-term-care").notSelf, true);
eq("haywire", read("skill-uses", "deception-feign-haywire").userKind, "droid");
eq("surgery to heal: any failure", read("skill-uses", "treat-injury-perform-surgery").effects.find(e => e.damage).atFailBy, 0);
eq("a prosthesis: by 5", read("skill-uses", "treat-injury-cybernetic-surgery").effects.find(e => e.damage).atFailBy, 5);
eq("a climber falls", read("skill-uses", "climb-accelerated-climbing").effects.some(e => e.atFailBy === 5), true);
for ( const f of ["vacuum", "toxic-atmosphere", "radiation-mild", "radiation-moderate", "radiation-severe", "radiation-extreme", "extreme-heat", "extreme-heat-or-cold"] ) eq(f, read("hazards", f).staysOnMiss, true);
eq("none both ends and stays", hazards.filter(([, d]) => d.system.staysOnMiss && d.system.endsOnMiss).map(([f]) => f), []);
eq("falls are cut", ["falling-damage", "chasms-and-pits"].map(f => read("hazards", f).skills.map(s => `${s.skill} ${s.cuts} ${s.use}`).join()), Array(2).fill("acrobatics fall acrobatics-reduce-falling-damage,jump fall jump-jump-down"));
eq("falling objects", hazards.filter(([f]) => f.startsWith("falling-object")).every(([, d]) => d.system.skills.some(s => (s.cuts === "half") && s.trained)), true);
eq("the sinkhole", read("hazards", "sinkhole").skills.map(s => [s.skill, s.cuts, s.more ?? 0]), [["acrobatics", "defense", 5], ["climb", "half", 0], ["jump", "defense", 2]]);
// Feint's -5 against what is no humanoid: a beast, a droid, an Intelligence under 3 are known by themselves (the owner's ruling).
{ const SU = await import(pathToFileURL(S + "/module/skilluse.mjs").href), who = (system, more = {}) => ({ system: { abilities: { int: { value: 10 } }, ...system }, ...more });
  eq("no humanoid", [who({}, { itemTypes: { class: [{ system: { beast: true } }] } }), who({}, { flags: { "saga-edition": { listed: { kind: "beast" } } } }), who({ hasDroidSystems: true }), who({ noConstitution: true }), who({ abilities: { int: { value: 2 } } }), who({}), who({}, { itemTypes: { class: [{ system: {} }] } })].map(SU.notHumanoid), [true, true, true, true, true, false, false]);
  eq("feint reads it", read("skill-uses", "deception-feint").adjust.find(a => /Non-humanoid/.test(a.label)).auto, "targetNotHumanoid"); }
// A check made by going slowly: Rocky Ground and Icy Ground spare whoever makes it, Thornbushes halve a hit and spare a miss; each slows to half speed.
eq("slow going", ["thornbushes", "rocky-ground", "icy-ground"].map(n => { const s = read("hazards", n).skills.find(x => x.skill === "stealth"); return [s.cuts, s.slows]; }), [["lesser", true], ["all", true], ["all", true]]);
eq("what is left of it", [H.cutShare("all"), H.cutShare("lesser", "", true), H.cutShare("lesser", "", false), H.cutShare("half"), H.cutShare("")], [0, 0.5, 0, 0.5, 1]);
console.log(pass, "pass", fail, "fail");
