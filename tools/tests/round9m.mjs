// Round 9 (helper M): jumps, climbing and gravity, what an opposed check tells, typed DCs, Aid Another's data. node tools/tests/round9m.mjs "<system folder>"
import { pathToFileURL } from "node:url";
import fs from "node:fs";
globalThis.foundry = { utils: { escapeHTML: s => s }, applications: { api: { ApplicationV2: class {} } } }; globalThis.game = { i18n: { localize: k => k, format: k => k } };
const sys = process.argv[2];
const L = await import(pathToFileURL(sys + "/module/learns.mjs"));
let pass = 0, fail = 0;
const eq = (n, a, b) => { if ( JSON.stringify(a) === JSON.stringify(b) ) pass++; else { fail++; console.log("FAIL", n, JSON.stringify(a), "want", JSON.stringify(b)); } };
// The pure parts of skilluse.mjs, read out of the file (the module itself needs the whole of Foundry).
const text = fs.readFileSync(sys + "/module/skilluse.mjs", "utf8"), grab = name => { const m = new RegExp(`export const ${name} = ([^\\n]+);`).exec(text); return (0, eval)(`(${m[1]})`); };
const leapSquares = grab("leapSquares"), gravityDc = grab("gravityDc"), gravitySquares = grab("gravitySquares");
// Long jump: DC 3 a meter, 4.5 a square; doubled without the running start.
eq("long jump, running", [9, 13, 20, 27].map(t => leapSquares(t, { per: 4.5 })), [2, 2, 4, 6]);
eq("long jump, standing", [9, 18, 20].map(t => leapSquares(t, { per: 4.5, start: false })), [1, 2, 2]);
// High jump: DC 12 a meter, 18 a square; a pole halves it.
eq("high jump", [leapSquares(18, { per: 18 }), leapSquares(18, { per: 18, start: false }), leapSquares(18, { per: 18, pole: true }), leapSquares(18, { per: 18, start: false, pole: true })], [1, 0, 2, 1]);
eq("no jump, and squares something adds", [leapSquares(30, {}), leapSquares(9, { per: 4.5, more: 1 })], [0, 3]);
// Climbing: low gravity halves the DC and doubles the squares; high gravity doubles the DC and halves them, 1 at least.
eq("climb DC by gravity", [gravityDc(15, "low"), gravityDc(15, "high"), gravityDc(15, ""), gravityDc(15, "zero")], [7, 30, 15, 15]);
eq("climb squares by gravity", [gravitySquares(3, "low"), gravitySquares(3, "high"), gravitySquares(1, "high"), gravitySquares(3, "")], [6, 1, 1, 3]);
// What an opposed check tells: a card for each creature, the answer written already, a hidden token to show.
const d = L.learnData({ actor: "Actor.a", name: "Vex", use: "Notice Targets", roll: "m1", total: 15, success: true, about: "t1", prefill: "Lurker: You notice the target.", reveal: { scene: "s", token: "t1", name: "Lurker" } });
eq("the card of an opposed use", [d.about, d.prefill, d.reveal.token, d.verdict], ["t1", "Lurker: You notice the target.", "t1", "success"]);
eq("nothing known: nothing written", L.learnData({ actor: "a", name: "V", use: "U", roll: "m", total: 1, success: false, prefill: "Lurker: " }).prefill, "Lurker");
eq("a hidden token is shown to whoever noticed it", [L.shownTo(["Actor.a"], ["Actor.a", "Actor.b"]), L.shownTo(["Actor.c"], ["Actor.a"]), L.shownTo(undefined, ["Actor.a"]), L.shownTo([], [])], [true, false, false, false]);
// The data.
const use = name => JSON.parse(fs.readFileSync(`${sys}/packs/_source/skill-uses/${name}.json`, "utf8")).system, doc = path => JSON.parse(fs.readFileSync(`${sys}/packs/_source/${path}.json`, "utf8")).system;
eq("the jumps", [use("jump-long-jump").leapPer, use("jump-long-jump").leapRunUp, use("jump-long-jump").leapOnMap, use("jump-high-jump").leapPer, use("jump-high-jump").leapPole], [4.5, 4, true, 18, true]);
eq("climbing knows gravity", ["climb-climb-surface", "climb-accelerated-climbing", "climb-catching-yourself-when-falling"].map(n => use(n).gravityClimb), [true, true, true]);
eq("tumbling", use("acrobatics-tumble").successRules, ["noOpportunity", "tumbling"]);
eq("opposed uses that tell", ["perception-notice-targets", "perception-sense-deception", "use-computer-use-sensors"].map(n => use(n).learns), ["gm", "gm", "gm"]);
eq("DCs the game knows", [use("endurance-never-surrender").dcFrom, use("pilot-fly-casual").against, use("pilot-fly-casual").opposedSkill, use("treat-injury-biotech-repair").dcs.map(r => r.dc), use("treat-injury-long-term-care").against, use("use-the-force-wild-sense").against],
  ["damage", "opposed", "perception", [15, 20, 25], "result", "result"]);
eq("DCs the GM names", ["knowledge-modify-poison", "mechanics-refit-antiquated-vehicle-or-weapon", "perception-avoid-surprise"].map(n => use(n).against), ["gm", "gm", "opposed"]);
// Aid Another.
eq("Utai: only beside the one helped", doc("species/utai").modifiers.find(m => m.target === "use.sure").when, ["adjacent"]);
eq("Rapport and Coordinate are one kind of bonus to the help given", [doc("feats/rapport").modifiers.find(m => m.target === "aid.given").type, doc("talents/leadership--coordinate").effects[0].modifiers[0].type, (doc("feats/rapport").effects ?? []).length], ["insight", "insight", 0]);
console.log(`${pass} pass ${fail} fail`);
if ( fail ) process.exit(1);
