// Force cards, skill uses and hazards (round fixq, helper 3): what a check made in answer leaves of a hazard's attack; what each result of a use says.
import { pathToFileURL } from "node:url";
import { readFileSync, readdirSync } from "node:fs";
const S = process.argv[2];
class Any {}
globalThis.foundry = { utils: { escapeHTML: s => s }, applications: { api: { ApplicationV2: class {}, DialogV2: class {} }, sheets: {}, ux: {} }, abstract: { TypeDataModel: Any }, documents: {} };
globalThis.game = {}; globalThis.Hooks = { on() {}, once() {} }; globalThis.CONFIG = {};
const U = await import(pathToFileURL(S + "/module/skilluse.mjs")), H = await import(pathToFileURL(S + "/module/hazards.mjs")), { SAGA } = await import(pathToFileURL(S + "/module/config.mjs"));
let pass = 0, fail = 0;
const eq = (n, a, b) => { if ( JSON.stringify(a) === JSON.stringify(b) ) pass++; else { fail++; console.log("FAIL", n, JSON.stringify(a), "want", JSON.stringify(b)); } };
const read = (dir, f) => JSON.parse(readFileSync(`${S}/packs/_source/${dir}/${f}.json`)).system, all = dir => readdirSync(`${S}/packs/_source/${dir}`).map(f => [f.replace(".json", ""), JSON.parse(readFileSync(`${S}/packs/_source/${dir}/${f}`))]).filter(([, d]) => d.system);

// What checks made in answer leave of an attack.
const skills = [{ cuts: "defense", more: 5 }, { cuts: "defense", more: 2 }, { cuts: "half", noSteps: true }, { cuts: "all" }, { cuts: "rest" }, { cuts: "prone" }, { cuts: "move" }, { cuts: "lesser" }];
const row = { hit: true, amount: 11, steps: -1, total: 24, defense: 19, by: 5 }, tries = (...list) => Object.fromEntries(list.map((index, n) => [`k${n}`, { index, pass: true, by: 0 }]));
const got = (h, r, t, o) => { const a = H.answeredBy({ skills, ...h }, { ...r, tries: t }, o); return [a.hit, a.amount, a.noSteps]; };
eq("nothing made", got({}, row, {}), [true, 11, false]);
eq("+5 is not enough on a tie", got({}, row, tries(0)), [true, 11, false]);
eq("+5 and +2 together are", got({}, row, tries(0, 1)), [false, 0, true]);
eq("half on a miss", got({ halfOnMiss: true }, row, tries(0, 1)), [false, 5, true]);
eq("a natural 20 hits all the same", got({}, row, tries(0, 1), { natural: 20 }), [true, 11, false]);
eq("the margin is smaller by it", H.answeredBy({ skills }, { ...row, tries: tries(0) }).by, 0);
eq("half, and no step", got({}, row, tries(2)), [true, 5, true]);
eq("half of the half on a miss", got({ halfOnMiss: true }, row, tries(0, 1, 2)), [false, 2, true]);
eq("none of it", got({ halfOnMiss: true }, row, tries(3)), [false, 0, true]);
eq("the damage and nothing besides", (a => [a.hit, a.amount, a.noSteps, a.rest])(H.answeredBy({ skills }, { ...row, tries: tries(4) })), [true, 11, true, true]);
eq("on its feet; in its place", [H.answeredBy({ skills }, { ...row, tries: tries(5) }).landed, H.answeredBy({ skills }, { ...row, tries: tries(6) }).still], [true, true]);
eq("a failed check does nothing", got({}, row, { a: { index: 3, pass: false } }), [true, 11, false]);
eq("worked out again from how it fell", got({}, { ...row, hit: false, amount: 0, struck: true, whole: 11, overBy: 5 }, tries(2)), [true, 5, true]);
const h = { riders: [{ on: "always", move: 0 }, { on: "margin", margin: 5, prone: true, move: 2 }, { on: "miss", move: 1 }] };
eq("its other lines", [{ hit: true, by: 5 }, { hit: true, by: 4 }, { hit: false, by: null }, { hit: true, by: 5, rest: true }, { hit: false, by: null, clear: true }].map(r => H.dueRiders(h, r).map(x => x.i)), [[0, 1], [0], [0, 2], [0], [0]]);
eq("kept its feet, not moved", H.dueRiders(h, { hit: true, by: 6, landed: true, still: true }).at(-1), { on: "margin", margin: 5, prone: false, move: 0, i: 1 });

// Every line of a hazard's skills does what its words promise.
const lines = all("hazards").filter(([, d]) => d.type === "hazard").flatMap(([f, d]) => (d.system.skills ?? []).map(s => [f, s]));
eq("a bonus to a defense is one", lines.filter(([, s]) => { const m = /\+(\d+)[^;]*(Reflex|Fortitude) Defense/.exec(s.text); return m && !((s.cuts === "defense") && (s.more === Number(m[1]))); }).map(([f, s]) => `${f}: ${s.text}`), []);
eq("... for those it names", lines.filter(([, s]) => (s.cuts === "defense") && (/\ballies\b|party|group/.test(s.text) !== (s.who === "allies"))).map(([f, s]) => `${f}: ${s.text}`), []);
eq("known kinds", lines.filter(([, s]) => s.cuts && !SAGA.hazardCuts.includes(s.cuts)).map(([f]) => f), []);
eq("the assembly line, the vines, the wheeled vehicle", [["production-assembly-line", 1], ["strangle-vines", 0], ["icy-ground", 1]].map(([f, i]) => { const s = read("hazards", f).skills[i]; return [s.cuts, s.more ?? 0, s.who ?? "", !!s.noSteps]; }), [["defense", 5, "all", false], ["half", 0, "", true], ["rest", 0, "", false]]);

// What a use's result says.
const boom = read("skill-uses", "mechanics-handle-explosives"), say = (use, total, dc, r = null, leeway = 0) => U.useOutcome(use, total, dc, r === null ? null : use.dcs[r], leeway);
eq("explosives, job by job", [say(boom, 15, 15, 2), say(boom, 14, 15, 2), say(boom, 10, 15, 2), say(boom, 0, 10, 0), say(boom, 26, 15, 1)], [["The explosive is disarmed."], ["It stays armed."], ["It goes off while you are adjacent to it."], ["It goes off as the detonator is being installed."], [boom.tiers[1].text]]);
const fall = read("skill-uses", "acrobatics-reduce-falling-damage"); eq("a falling object", say(fall, 25, 15, 1), ["The damage of the falling object is halved."]);
const score = read("skill-uses", "gather-information-find-a-good-score"); eq("one margin", [1, 5, 6, 9, 10, 20].map(n => say(score, 30 - n, 30)[0] === score.fails[(n < 6) ? 0 : (n < 10) ? 1 : 2].text), Array(6).fill(true));
eq("more leeway", say({ fails: [{ by: 1, text: "a" }, { by: 5, text: "b" }] }, 9, 15, null, 2), ["a"]);
eq("old words stand", say({ failure: "x", success: "y" }, 9, 15), ["x"]);
eq("no use lists its margins in one line", all("skill-uses").filter(([, d]) => /by \d+ (or more|or less|to)/i.test(d.system.failure ?? "") && !d.system.fails?.length && !(d.system.dcs ?? []).some(r => r.fails?.length)).map(([f]) => f), []);
eq("the table there and back", U.parseRows(U.rowsText(boom.dcs, "dcs"), "dcs"), boom.dcs.map(({ label, dc, auto, says, fails }) => ({ label, dc, ...(auto ? { auto } : {}), ...(says ? { says } : {}), fails })));
eq("the margins there and back", U.parseRows(U.rowsText(score.fails, "fails"), "fails"), score.fails);

// Species and powers.
eq("species count for themselves", ["gran", "anzati", "gungan"].map(f => read("species", f).modifiers.map(m => m.target).find(t => /^(use\.|breath)/.test(t))), ["use.squaresFree", "use.perForcePoint", "breath.times"]);
eq("no reminder of what a scent does", all("species").filter(([, d]) => /no penalty from poor visibility/.test(JSON.stringify(d.system.modifiers ?? []))).map(([f]) => f), []);
eq("powers", [read("force-powers", "sever-force").onlyOn, read("force-powers", "resist-force").usualLabel, read("force-powers", "contentious-opportunity").effects[0].needsItem], ["darkSide", "Reflex Defense", "Makashi"]);
eq("a climber's fall", ["climb-climb-surface", "climb-accelerated-climbing"].map(f => read("skill-uses", f).effects.find(e => e.atFailBy === 5)).map(e => [e.setsHazard, e.takesPlaceOf]), Array(2).fill(["Falling Damage", "Climbing"]));
console.log(pass, "pass", fail, "fail");
