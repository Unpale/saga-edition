// Followers: what they cost their leader's turn, what they are worked out from, and the choices in making one.
import { pathToFileURL } from "node:url";
class Model { static defineSchema() { return {}; } }
globalThis.foundry = { utils: { escapeHTML: s => s }, applications: { api: { ApplicationV2: class {}, DocumentSheetV2: class {} } }, abstract: { TypeDataModel: Model, DataModel: Model }, data: { fields: new Proxy({}, { get: () => class {} }) } };
globalThis.game = {}; globalThis.Hooks = { on() {}, once() {} }; globalThis.CONFIG = {};
const at = f => import(pathToFileURL(`${process.argv[2]}/module/${f}`));
const L = await at("leading.mjs"), F = await at("followers.mjs"), T = await at("turn.mjs");
let pass = 0, fail = 0; const eq = (n, a, b) => { if ( JSON.stringify(a) === JSON.stringify(b) ) pass++; else { fail++; console.log("FAIL", n, JSON.stringify(a), "want", JSON.stringify(b)); } };

// One move action for everyone who moves on it.
let led = L.freshLed();
eq("the first to move pays", L.orderNeed(led, "hero", "walk"), 1);
led = L.noteOrder(led, "hero", "walk", 1, 1);
eq("a follower moves on the same action", L.orderNeed(led, "a", "walk"), 0);
led = L.noteOrder(led, "a", "walk", 1, 0);
eq("and so does another", L.orderNeed(led, "b", "walk"), 0);
eq("a second move of the same follower costs one", L.orderNeed(led, "a", "walk"), 1);
eq("drawing is another matter", L.orderNeed(led, "a", "draw"), 1);
eq("a standard action is never shared", L.orderNeed(led, "a", ""), 1);
// A charge gives back only what nobody else walked on.
eq("charge, others walked", L.unwalk(led, "hero").back, 0);
eq("charge, nobody else walked", L.unwalk(L.noteOrder(L.freshLed(), "a", "walk", 1, 1), "a").back, 1);
eq("orders: allowed", [L.mayOrder("standard", ""), L.mayOrder("move", "walk"), L.mayOrder("swift", "recover"), L.mayOrder("fullRound", "run"), L.mayOrder("move", "vehicle:move")], [true, true, true, true, true]);
eq("orders: not allowed", [L.mayOrder("swift", ""), L.mayOrder("fullRound", ""), L.mayOrder("move", "")], [false, false, false]);
eq("moves for squares", [L.movesFor(5, 6), L.movesFor(7, 6), L.movesFor(8, 6, 8), L.movesFor(9, 6, 8)], [1, 2, 0, 1]);
// The leader walking after a follower did walks on the same action.
const pool = { ...T.freshActions() };
const walked = T.chargeMovement(pool, 5, 6, 1);
eq("credit covers the leader's move", [walked.pool.move, walked.took, walked.credited], [1, 1, 1]);
const twice = T.chargeMovement(pool, 12, 6, 1);
eq("and the second one is paid", [twice.pool.move, twice.took, twice.credited, twice.ok], [0, 2, 1, true]);
eq("no credit, as before", [T.chargeMovement(pool, 5, 6).pool.move, T.chargeMovement(pool, 5, 6).took], [0, 1]);

// The tables of base attack bonus.
eq("three levels in four", [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20].map(n => L.followerBab("threeQuarters", n)), [0, 1, 2, 3, 3, 4, 5, 6, 6, 7, 8, 9, 9, 10, 11, 12, 12, 13, 14, 15]);
eq("every level", [1, 7, 20].map(n => L.followerBab("full", n)), [1, 7, 20]);
const cls = new Map([["s", { levels: 0, nonheroic: false }], ["n", { levels: 0, nonheroic: true }]]);
eq("levels from a history", L.leaderLevels({ progression: [{ classId: "s" }, { classId: "n" }, { classId: "s" }, { classId: "gone" }] }, cls), { level: 3, heroic: 2 });
eq("levels from classes", L.leaderLevels({ progression: [] }, new Map([["s", { levels: 5, nonheroic: false }], ["n", { levels: 2, nonheroic: true }]])), { level: 7, heroic: 5 });
eq("levels typed", L.leaderLevels({ level: 4, progression: [] }, new Map()), { level: 4, heroic: 4 });

// Places, trades, feats owed.
const talents = [{ id: "t1", name: "One", gives: 1 }, { id: "t2", name: "Two", gives: 1 }];
eq("places", F.placesFor(talents, [{ id: "x", talent: "t2" }, { id: "y", talent: "gone" }]).map(p => [p.talent, p.follower]), [["t1", null], ["t2", "x"], ["", "y"]]);
const molds = [{ id: "A", name: "A", abilities: ["str", "con"], defense: "fortitude", feats: ["Pistols"], skills: ["endurance"], skillPicks: 0, baseAttack: "full" },
  { id: "D", name: "D", abilities: ["dex", "wis"], defense: "reflex", feats: ["Light"], skills: ["endurance"], skillPicks: 0, baseAttack: "threeQuarters" },
  { id: "U", name: "U", abilities: ["int", "cha"], defense: "will", feats: ["Light | Pistols"], skills: [], skillPicks: 1, baseAttack: "threeQuarters" }];
const trades = F.tradesFrom(molds, "D", { feats: new Set(["light"]), skills: new Set(["endurance"]) });
eq("trades are never of one's own template", trades.some(t => t.from === "D"), false);
eq("a trade for the attack progression", trades.filter(t => t.only === "attack").length, 1);
eq("what is held already is marked", trades.filter(t => t.held).map(t => `${t.only}:${t.value}`), ["skill:endurance", "feat:Light"]);
eq("no attack trade for one who has it", F.tradesFrom(molds, "A", { feats: new Set(), skills: new Set() }).some(t => t.only === "attack"), false);
const owed = [{ id: "c", allFeats: ["Coordinated Attack"], allBab: 2, allSpecies: "" }, { id: "k", allFeats: ["Powerful Charge"], allBab: 0, allSpecies: "Akk Dog" }];
eq("feats owed wait for the attack bonus", [F.featsOwed(owed, { species: "Human", bab: 1 }).length, F.featsOwed(owed, { species: "Human", bab: 2 }).length, F.featsOwed(owed, { species: "akk dog", bab: 2 }).length], [0, 1, 2]);
eq("a free square", F.besideOf({ x: 100, y: 100 }, [{ x: 0, y: 0, w: 100, h: 100 }, { x: 100, y: 100, w: 100, h: 100 }], 100), { x: 100, y: 0 });
// A follower sent straight at a creature (Diversion Attack): a square at a time, a diagonal step past the first counting as two.
eq("straight at its mark: six squares of speed", F.wayToward({ x: 3.5, y: 6.5 }, { x: 12.5, y: 6.5 }, 6).length, 6);
eq("on the diagonal six squares are three steps", F.wayToward({ x: 0, y: 0 }, { x: 5, y: 5 }, 6), [{ x: 1, y: 1 }, { x: 2, y: 2 }, { x: 3, y: 3 }]);
eq("no farther than the mark", F.wayToward({ x: 0, y: 0 }, { x: 2, y: 0 }, 6).length, 2);
console.log(`${pass} pass, ${fail} fail`);
