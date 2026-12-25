// Round 11, part D: what a roll is made with and where, and the rules of craft that need a fact kept. node tools/tests/round11d.mjs "<system folder>"
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
const sys = process.argv[2] ?? path.resolve(import.meta.dirname, "../.."), load = f => import(pathToFileURL(path.join(sys, "module", f)));
let pass = 0, fail = 0;
const eq = (what, got, want) => { if ( JSON.stringify(got) === JSON.stringify(want) ) pass++; else { fail++; console.log(`FAIL ${what}: ${JSON.stringify(got)} instead of ${JSON.stringify(want)}`); } };
const { SAGA } = await load("config.mjs"), U = await load("usedwith.mjs"), C = await load("craftrules.mjs"), M = await load("modifiers.mjs");
const doc = (pack, name) => JSON.parse(fs.readFileSync(path.join(sys, "packs/_source", pack, `${name}.json`), "utf8"));

// Lines of real items, collected as an actor's are, and rolled with the facts a roll has.
const roll = (d, target, when, more = {}) => { const it = { id: "x1", name: d.name, type: d.type, system: { ...d.system, ...more } }, r = M.collectModifiers([it]); return (r.totals[target] ?? 0) + M.rollModifiers(r.reminders, [target], "", { when, tags: more.tags ?? [] }).bonus; };
// A species that takes -5 with gear not made for it: no published species has the rule, the field stays for one that does.
const other = { name: "Test Species", system: { modifiers: [{"target":"attack.all","value":-5,"condition":"","group":"","useSkill":"","kind":"","keep":"second","rerollBonus":0,"dropCompetence":false,"dieFrom":0,"dieTo":0,"dieAs":0,"per":"","max":1,"used":0,"when":["notMadeForMe"],"action":""},{"target":"skill.all","value":-5,"condition":"","group":"","useSkill":"","kind":"","keep":"second","rerollBonus":0,"dropCompetence":false,"dieFrom":0,"dieTo":0,"dieAs":0,"per":"","max":1,"used":0,"when":["notMadeForMe"],"action":""},{"target":"ability.str","value":-5,"condition":"","when":["notMadeForMe"]},{"target":"ability.dex","value":-5,"condition":"","when":["notMadeForMe"]},{"target":"ability.con","value":-5,"condition":"","when":["notMadeForMe"]},{"target":"ability.int","value":-5,"condition":"","when":["notMadeForMe"]},{"target":"ability.wis","value":-5,"condition":"","when":["notMadeForMe"]},{"target":"ability.cha","value":-5,"condition":"","when":["notMadeForMe"]}] } };
const sig = doc("talents", "bounty-hunter--signature-item"), fault = doc("droid-systems", "faulty-system"), alien = doc("droid-systems", "alien-appearance"), paranoid = doc("droid-systems", "paranoid");
eq("signature item: opposed and in use", [roll(sig, "skill.all", ["using:g1", "opposedCheck"], { chosenItem: "g1" }) >= 2, roll(sig, "skill.all", ["using:g1"], { chosenItem: "g1" }), roll(sig, "skill.all", ["using:g2", "opposedCheck"], { chosenItem: "g1" })], [true, 0, 0]);
eq("faulty system: with the chosen thing", [["with:f1"], ["with:f2"], []].map(w => roll(fault, "skill.mechanics", w, { chosenItem: "f1" }) || roll(fault, "skill.all", w, { chosenItem: "f1" })), [-5, 0, 0]);
eq("gear not made for a species", [roll(other, "skill.all", ["notMadeForMe"]), roll(other, "attack.melee", ["notMadeForMe"]), roll(other, "skill.all", [])], [-5, -5, 0]);
eq("desert", [roll(doc("abilities", "surface-camouflage"), "skill.stealth", ["inDesert"]), roll(doc("abilities", "surface-camouflage"), "skill.stealth", ["inArctic"])], [5, 0]);
eq("alien appearance", [roll(alien, "skill.deception", []), roll(alien, "skill.deception", ["targetDroid"])], [-2, 0]);
eq("paranoid leans", ["", "well", "ill"].map(leaning => roll(paranoid, "skill.perception", [], { leaning })), [0, 2, -2]);
eq("electrum", [roll(doc("upgrades", "electrum-detail"), "skill.persuasion", ["targetKnowsElectrum"]), roll(doc("upgrades", "electrum-detail"), "skill.persuasion", [])], [2, 0]);
eq("xcalq", [roll(doc("equipment", "xcalq-stealth-pack"), "skill.useComputer", ["opposedCheck", "allianceSystem"]), roll(doc("equipment", "xcalq-stealth-pack"), "skill.useComputer", ["opposedCheck"])], [5, 0]);
const fit = doc("vehicle-systems", "personalized-controls");
eq("controls to measure", [roll(fit, "skill.pilot", ["fitted:x1"]), roll(fit, "skill.pilot", ["stranger:x1"]), roll(fit, "skill.pilot", ["stranger:x2"])], [1, -2, 0]);
eq("heavy load", [roll(doc("vehicle-systems", "hardpoint"), "skill.pilot", ["heavyLoad"]), roll(doc("vehicle-systems", "hardpoint"), "skill.initiative", [])], [-10, 0]);

// The things a roll may be made with.
const things = [{ id: "a", name: "Medpac", type: "equipment", system: { carry: "carried", madeFor: ["Test Species"] } }, { id: "b", name: "Tool Kit", type: "equipment", system: { carry: "carried" } }];
const rem = M.collectModifiers([{ id: "s", name: "Test Species", type: "species", system: other.system }]).reminders;
eq("offered, the needed one first", U.thingsFor(rem, ["skill.mechanics", "skill.all"], things, { needs: ["Tool Kit"] }).map(t => [t.item.id, t.now]), [["a", false], ["b", true]]);
eq("not offered to others", U.thingsFor([], ["skill.mechanics", "skill.all"], things), []);
eq("made for them", [U.factsOfThing(things[0], "Test Species").includes("notMadeForMe"), U.factsOfThing(things[1], "Test Species").includes("notMadeForMe")], [false, true]);
eq("sense left", [U.senseLeft({ blind: true }), U.senseLeft({ deaf: true }), U.senseLeft({ clear: false }), U.senseLeft({})], ["byHearing", "bySight", "byHearing", ""]);
eq("ground", SAGA.grounds.map(U.groundFact), ["inAquatic", "inArctic", "inDesert", "inSubterranean"]);

// Hardpoints.
const arr = (n, mounts = 4) => ({ system: { mounts, ammoLeft: n } });
eq("load", [[arr(4), arr(1)], [arr(4), arr(1), arr(2)], [arr(4), arr(4), arr(0), arr(4), arr(4), arr(4)], [arr(9)]].map(l => { const o = C.loadOf(l, 2); return [o.loaded, o.heavy, o.over]; }), [[2, false, false], [3, true, false], [5, true, true], [3, true, false]]);
eq("half is lost", [C.halfLost([4, 3], () => 0), C.halfLost([4, 3], () => 0.999), C.halfLost([1]), C.halfLost([])], [[1, 3], [4, 0], [1], []]);

// Attack runs: squares of 100, a craft of one.
const p = (x, y) => ({ x: x * 100 + 50, y: y * 100 + 50 }), T = (x, y) => ({ ...p(x, y), half: 50 }), fault2 = (way, o) => C.runFault(way, { grid: 100, target: T(6, 0), ...o });
eq("runs", [fault2([p(0, 0), p(5, 0)]), fault2([p(0, 0), p(1, 0)]), fault2([p(0, 0), p(3, 3), p(5, 0)]), fault2([p(0, 0), p(3, 3), p(5, 0)], { anyLine: true }), fault2([p(0, 0), p(0, 5)]), fault2([p(5, 0), p(0, 0)]), fault2([p(0, 0), p(5, 0)], { foes: [{ x: 200, y: 0, w: 100, h: 100 }] }), fault2([p(0, 0)], {})], ["", "short", "bent", "", "away", "away", "through", "short"]);

// Collisions.
const box = (x, y, id) => ({ x: x * 100, y: y * 100, w: 100, h: 100, id }), way = [{ x: 0, y: 0 }, { x: 500, y: 0 }];
eq("struck on the way", C.struckOn(way, { w: 100, h: 100 }, [box(3, 0, "a"), box(3, 1, "b"), box(0, 0, "c"), box(5, 0, "d")], 50).map(s => s.id), ["a", "d"]);
eq("collides", [{ scale: "starship", ally: false }, { scale: "starship", ally: true }, { scale: "character", ally: true }, { scale: "starship", ally: false, larger: true, free: true }, { scale: "starship", ally: false, larger: false, free: true }].map(C.collides), [true, false, true, false, true]);

// Droid sockets, transponders, a turn for one kind of deed.
eq("leave", [["copilot", "aid", "awake"], ["pilot", "move", "out"], ["gunner", "fire", "out"], ["gunner", "fire", "awake"], ["systemOperator", "astrogate", "none"], ["engineer", "reroute", "awake"]].map(([r, a, w]) => C.leaveOf(C.leaveFor(r, a), w)), ["ask", "yes", "no", "ask", "no", "yes"]);
eq("iff", [C.queryNeed(1, 2), C.queryLeaves(1, 0), C.queryLeaves(1, -4), C.queryLeaves(1, -5), C.queryLeaves(3, 9)], [{ dc: 27, penalty: -5 }, 2, 1, 0, 4]);
const cp = doc("talents", "military-tactics--commanders-prerogative").system.effects[0].turnNeeds;
eq("commander", [{ name: "Share Talent", type: "talent", system: { tree: "Jedi Instructor" } }, { name: "Battle Analysis", type: "talent", system: { tree: "Commando" } }, { name: "Juke", type: "talent", system: { tree: "Expert Pilot" } }, { name: "Commando", type: "feat", system: {} }].map(i => C.answersNeed(cp, i)), [true, true, false, false]);
eq("rule and door", [SAGA.rules.includes("fliesThroughLarge"), doc("talents", "blockade-runner--watch-this").system.rules, SAGA.wallKinds[SAGA.checkpoint.door]], [true, ["fliesThroughLarge"], { dr: 10, hp: 250, threshold: 35, breakDc: 60 }]);
console.log(`${pass} pass ${fail} fail`);
if ( fail ) process.exit(1);
