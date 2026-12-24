// Who may not be attacked and when that ends, what a turn's earlier attacks and steps make true, and what a hit's damage takes with it.
import { pathToFileURL } from "node:url"; import path from "node:path";
const sys = process.argv[2];
globalThis.foundry ??= { utils: {}, data: { fields: {} }, abstract: {} };
const load = f => import(pathToFileURL(path.join(sys, "module", f)));
const A = await load("attacks.mjs"), M = await load("modifiers.mjs"), T = await load("threat.mjs"), C = await load("cover.mjs"), D = await load("traits.mjs");
let bad = 0; const eq = (name, got, want) => { if ( JSON.stringify(got) !== JSON.stringify(want) ) { bad++; console.log("FAIL", name, JSON.stringify(got), "wanted", JSON.stringify(want)); } };
eq("its source", [A.barred({ on: "source" }, { source: true }), A.barred({ on: "source" }, {}), A.barred({ on: "source", still: true }, { source: true, opportunity: true })], [true, false, false]);
eq("anyone near its source", [2, 6, 7, null].map(between => A.barred({ on: "others", within: 6 }, { between })), [true, true, false, false]);
eq("... but not the source, nor with cover", [A.barred({ on: "others", within: 6 }, { source: true, between: 0 }), A.barred({ on: "others", within: 6, coverFrees: true }, { between: 2, covered: true })], [false, false]);
eq("with a friend near", [A.barred({ on: "companion", within: 6 }, { source: true, friend: 5 }), A.barred({ on: "companion", within: 6 }, { source: true, friend: null })], [true, false]);
eq("in melee beside it", [A.barred({ on: "melee", within: 1 }, { melee: true, near: 1 }), A.barred({ on: "melee", within: 1 }, { melee: true, near: 2 }), A.barred({ on: "melee", within: 1 }, { near: 1 })], [true, false, false]);
eq("the side, the marked, nobody", [A.barred({ on: "side" }, { side: true }), A.barred({ on: "marked" }, { marked: true }), A.barred(null, { source: true })], [true, true, false]);
eq("ended", [A.endedBy("mine", { mine: true, carrier: true }), A.endedBy("mine", { mine: true, carriers: true }), A.endedBy("mineAll", { mine: true, carriers: true }), A.endedBy("side", { friend: true, attack: true, carrier: true }), A.endedBy("side", { friend: true, carrier: true }), A.endedBy("any", { mine: true, attack: true }), A.endedBy("", { mine: true, carrier: true })],
  [true, false, true, true, false, true, false]);
const h = (target, hit, ranged = false) => ({ target, hit, ranged });
eq("hits in a row", [A.sequence([], "a"), A.sequence([h("a", true)], "a"), A.sequence([h("a", true), h("b", true)], "a"), A.sequence([h("a", true), h("a", false, true)], "a"), A.sequence([h("a", false), h("a", true, true)], "a")],
  [[], ["hitBefore", "hitBeforeMelee", "firstHit"], ["firstHit"], ["firstHit"], ["hitBefore", "hitBeforeRanged"]]);
eq("how far", [A.travelled(1, 1), A.travelled(4, 0), A.travelled(2, 1), A.travelled(3, 3)], [[], [], ["movedTwo"], ["movedTwo", "awayTwo", "awayThree"]]);
const mods = (name, m) => ({ name, type: "talent", system: { modifiers: [{ value: 0, condition: "", group: "", type: "", ...m }] } });
const got = M.collectModifiers([mods("X", { target: "attack.all", value: -2, versus: "!Actor.me" })]).reminders;
const roll = against => M.rollModifiers(got, ["attack.melee"], "", { against }).bonus;
eq("against anyone but one", [roll(["Actor.me"]), roll(["Actor.you"]), roll([])], [0, -2, 0]);
const pistol = M.collectModifiers([mods("Y", { target: "damage.melee", value: 3, holdingGroup: "Pistols" })]);
eq("with a pistol beside it", [["besides:pistols"], []].map(when => M.rollModifiers(pistol.reminders, ["damage.melee"], "Lightsabers", { when }).bonus), [3, 0]);
const ally = M.collectModifiers([mods("Z", { target: "damage.all", value: 2, perAlly: "targetDamagedByAlly", perAllyMost: 5 })]).reminders;
eq("for each friend, five at most", [0, 1, 3, 8].map(n => M.rollModifiers(ally, ["damage.melee"], "", { when: ["targetDamagedByAlly"], allies: { targetDamagedByAlly: n } }).bonus), [0, 2, 6, 10]);
const fire = M.collectModifiers([mods("F", { target: "damage.melee", extraDamage: "1d6", extraType: "fire" })]).reminders, burnt = M.rollModifiers(fire, ["damage.melee"], "", {});
eq("fire with it", [burnt.extra, burnt.extraTypes], [["1d6"], ["fire"]]);
const point = M.collectModifiers([mods("P", { target: "attack.all", kind: "forceAdds", value: 4 })]).reminders;
eq("added to a Force Point", M.forceDiceFor(point, ["attack.melee"]).adds, 4);
eq("lost everywhere", M.collectModifiers([mods("L", { target: "defense.reflex", value: 2, type: "dodge" })], undefined, { lost: ["dodge"] }).totals["defense.reflex"] ?? 0, 0);
const holder = (group, held) => ({ system: { rules: new Set(["stopsWithdrawal"]) }, items: [{ system: { rules: new Set(["stopsWithdrawal"]), weaponGroup: group } }], itemTypes: { weapon: [{ name: "Staff", system: { group: held, carry: "held" } }] } });
eq("nobody withdraws", [T.holdsBack(holder("Lightsabers", "Lightsabers")), T.holdsBack(holder("Lightsabers", "Simple Weapons")), T.holdsBack(holder("", "Simple Weapons")), T.holdsBack({ system: { rules: new Set() } })], [true, false, true, false]);
const at = (x, better) => ({ x, y: 0, w: 100, h: 100, name: "friend", better });
eq("a body as cover", [false, true].map(better => C.coverBetween({ attacker: at(0), target: at(400), grid: 100, creatures: [at(200, better)] }).level), ["cover", "improved"]);
eq("traits know it", D.TRAITS.includes("smaller"), true);
console.log(bad ? "attacks FAILED" : "attacks passed");
