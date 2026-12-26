// Stacks on a vendor's shelf, fixed prices, what armor comes with, one thing on the head, new rope, the hours of a building day, grenades against another defense,
// clouds that last to a turn's end, a dropped mine that waits, belts: node tools/tests/fixq4.mjs "<system folder>"
import { pathToFileURL } from "node:url";
import { existsSync, readFileSync, readdirSync } from "node:fs";
globalThis.Hooks = { on() {}, once() {} };
globalThis.fromUuidSync = () => null;
globalThis.foundry = { utils: { escapeHTML: s => s, deepClone: o => structuredClone(o) }, abstract: { TypeDataModel: class {}, DataModel: class {} }, data: { fields: {}, operators: {} }, applications: { api: { ApplicationV2: class {}, HandlebarsApplicationMixin: c => c }, sheets: { ActorSheetV2: class {} } }, documents: {} };
globalThis.game = { combats: [], combat: null, time: { worldTime: 0 }, scenes: new Map(), users: { activeGM: { isSelf: true } }, user: { isGM: true }, settings: { get: () => false }, i18n: { localize: k => k, format: (k, d) => `${k} ${JSON.stringify(d)}` } };
globalThis.canvas = { scene: null };
globalThis.CONST = { REGION_VISIBILITY: { ALWAYS: 2 } };
globalThis.CONFIG = { queries: {} };
const sys = process.argv[2], load = f => import(pathToFileURL(`${sys}/module/${f}.mjs`));
let pass = 0, fail = 0;
const eq = (n, a, b) => { if ( JSON.stringify(a) === JSON.stringify(b) ) pass++; else { fail++; console.log("FAIL", n, JSON.stringify(a), "want", JSON.stringify(b)); } };
const src = (dir, file) => JSON.parse(readFileSync(`${sys}/packs/_source/${dir}/${file}.json`, "utf8")), all = dir => readdirSync(`${sys}/packs/_source/${dir}`).map(f => JSON.parse(readFileSync(`${sys}/packs/_source/${dir}/${f}`, "utf8")));
const S = await load("shop"), U = await load("upgrades"), C = await load("carry"), T = await load("tether"), W = await load("workstation"), K = await load("clouds"), G = await load("triggers"), D = await load("schematics");

// Shops.
eq("how many there are to buy", [S.leftOf({ one: true, left: 4 }), S.leftOf({ one: true }), S.leftOf({ one: true, left: 0 }), S.leftOf({})], [4, 1, 1, Infinity]);
const med = (id, more = {}) => ({ _id: id, name: "Medpac", type: "equipment", system: { quantity: 1, cost: 100, ...more } });
eq("the same thing sold again joins its line", [S.alike([med("a")], [med("b")]), S.alike([med("a")], [med("b", { cost: 90 })]), S.alike([med("a"), med("c")], [med("b"), med("d")])], [true, false, false]);
const buyer = { getFlag: () => [{ v: "v1", k: "x", ok: true }] };
eq("a bargain stands until it is cleared, and does not count while prices are fixed", [!!S.dealOf(buyer, { id: "v1", haggles: true }, "x")?.ok, S.dealOf(buyer, { id: "v1", haggles: false }, "x"), !!S.bargainOf(buyer, { id: "v1" }, "x")], [true, null, true]);

// What an item comes with.
const pack = src("upgrades", "helmet-package").system, armor = n => src("armor", n).system;
eq("a helmet package in armor made with one, and in armor that only has a helmet", [U.builtIn(pack, armor("stormtrooper-armor")), U.builtIn(pack, armor("blast-helmet-and-vest")), U.builtIn(pack, armor("republic-combat-armor"))], [true, false, false]);
eq("a better one still goes on", U.builtIn(src("upgrades", "superior-helmet-package").system, armor("stormtrooper-armor")), false);
eq("nothing an item lacks is refused", [U.builtIn({ modifiers: [], rules: [] }, armor("stormtrooper-armor")), U.builtIn({ modifiers: [{ target: "skill.perception", value: 2, type: "" }] }, armor("stormtrooper-armor"))], [false, false]);

// The head.
const on = (id, type, s) => ({ id, type, system: { carry: "carried", ...s } }), suit = on("suit", "armor", { helmet: true, carry: "worn" }), bare = on("bare", "armor", { carry: "worn" }), visor = on("visor", "equipment", { wear: "head" }), mask = on("mask", "equipment", { wear: "head", carry: "worn" }), cloak = on("cloak", "equipment", { wear: "body" });
eq("one thing on the head", [C.headClash(visor, [suit, visor])?.id, C.headClash(visor, [bare, visor])?.id, C.headClash(visor, [mask, visor])?.id, C.headClash({ ...suit, id: "new" }, [mask])?.id, C.headClash(cloak, [suit, mask])?.id].map(x => x ?? null), ["suit", null, "mask", "mask", null]);
eq("a helmet fitted to armor counts", C.headClash(visor, [bare, on("u", "upgrade", { helmet: true, fittedTo: "bare" })])?.id, "bare");

// Rope.
eq("new ropes: as many as go in, or as there are", [T.newRopes(0, 2, 5), T.newRopes(0, 2, 1), T.newRopes(2, 2, 5), T.newRopes(0, 0, 5)], [2, 1, 0, 0]);
eq("the ascension gun takes two, a coil is one", [src("weapons", "ascension-gun").system.effects[0].tetherMost, src("equipment", "syntherope-45-meters").system.rope], [2, true]);

// A building day.
const card = W.hoursCard("Build it", [18, 17, 3], 9, 25);
eq("three hours, three checks", [(card.match(/<li>/g) ?? []).length, /<b>27<\/b> SAGA.Station.hourMade/.test(card), /<b>12<\/b> SAGA.Station.hourFailed/.test(card), /"made":2,"n":3,"dc":25/.test(card)], [3, true, true, true]);

// Grenades.
const eff = f => src("weapons", f).system.effects[0], area = [{ scene: "s", token: "a", hit: true, cover: "none" }, { scene: "s", token: "b", hit: true, cover: "none" }, { scene: "s", token: "c", hit: false, cover: "none" }];
game.scenes.set("s", { tokens: new Map([["a", 12], ["b", 18], ["c", 10]].map(([id, f]) => [id, { actor: { system: { defenses: { fortitude: { total: f } } } } }])) });
eq("the cryoban slows those it hit whose Fortitude it beats too", G.reachedBy({ total: 15, area }, eff("cryoban-grenade")).map(t => t.token), ["a"]);
eq("the flash blinds those it hit", G.reachedBy({ total: 15, area }, eff("flash-canister")).map(t => t.token), ["a", "b"]);
eq("their fields", [eff("cryoban-grenade").modifiers, eff("cryoban-grenade").theirClock, eff("flash-canister").allConcealed, eff("flash-canister").onlySighted, src("weapons", "gas-grenade").system.attackDefense, eff("gas-grenade").steps, eff("gas-grenade").evasionLess, eff("gas-grenade").strikeKinds],
  [[{ target: "speed.cap", value: 2 }], true, "total", true, "fortitude", -2, true, ["atmosphere"]]);

// The gas: gone after its user's next turn.
eq("a round where there is no fight", K.cloudFrom(src("weapons", "gas-grenade"), 100).end, 106);
const until = { combat: "f", combatant: "me", round: 2 }, at = (round, turn) => K.turnOver(until, { round, turn, order: ["foe", "me", "other"] });
eq("to the end of its user's next turn", [at(1, 2), at(2, 0), at(2, 1), at(2, 2), at(3, 0), K.turnOver(until, null), K.turnOver(null, null)], [false, false, false, true, true, true, false]);

// The mine; belts.
eq("a mine dropped or thrown waits, and is found with 15", src("mines", "hx2-antipersonnel-mine").system.variants.map(v => [v.armsClear, v.noticeDc]), [[true, 15], [true, 15]]);
const std = src("equipment", "utility-belt-standard").system, same = s => ["isContainer", "capacity", "slots", "slotWeight", "comesWith"].every(k => JSON.stringify(s[k]) === JSON.stringify(std[k])) && (s.weight === 4) && (s.cost === 500);
const worn = all("npcs").flatMap(n => (n.items ?? []).filter(i => i.name === "Utility Belt"));
eq("every belt is one", [!existsSync(process.argv[2] + "/packs/_source/equipment/utility-belt.json"), worn.length > 80, worn.filter(i => !same(i.system)).length], [true, true, 0]);
eq("a crossbow is drawn as one", [D.schematicFor(src("weapons", "repeating-crossbow")), D.schematicFor(src("weapons", "crossbow")), D.schematicFor(src("weapons", "blaster-rifle"))], ["crossbow", "crossbow", "rifle"]);

// Weapons whose hit does more, the poisons of two darts, the radiation, the mine set in place.
const H = await load("hazards"), sets = (f, keys, more = {}) => G.setsOff(eff(f), { keys: new Set(keys), when: [], beats: { fortitude: true }, tags: [], ...more });
eq("against Fortitude", ["squib-tensor-rifle", "concussion-rifle", "radiation-grenade"].map(f => src("weapons", f).system.attackDefense), ["fortitude", "fortitude", "fortitude"]);
eq("a hit alone, or one that beats Fortitude as well", [sets("squib-tensor-rifle", ["hit"]), sets("tehkla-blade", ["hit"]), sets("tehkla-blade", ["hit"], { beats: { fortitude: false } }), sets("aurial-blaster", ["hit"], { beats: { fortitude: false } }), sets("carbonite-rifle", ["hit", "damage"]), sets("carbonite-rifle", ["hit", "threshold"])], [true, true, false, false, false, true]);
eq("the amphistaff's poison is in its points, not its staff", [sets("amphistaff", ["damage"], { tags: ["piercing"] }), sets("amphistaff", ["damage"], { tags: ["bludgeoning"] })], [true, false]);
const sab = src("hazards", "saberdart-poison").system, neu = src("hazards", "neural-inhibitor-toxin").system, on5 = (h, hit, condition) => H.ridersFor(h, { hit, amount: 0, by: hit ? 1 : null }, { condition, bottom: 5 }).map(x => x.on);
eq("the saberdart: a step on a miss, death at the end of the track either way", [on5(sab, false, 2), on5(sab, false, 5), on5(sab, true, 5), on5(sab, true, 4)], [["miss"], ["miss", "bottom"], ["bottom"], []]);
eq("another hazard still needs its hit for that", on5({ riders: [{ on: "bottom" }] }, false, 5), []);
eq("the two darts' figures", [[sab.attack, sab.damage, sab.steps, sab.skills[0].dc], [neu.attack, neu.steps, neu.persistent, neu.skills[0].dc, neu.endsAtBottom, neu.riders[0].attackMore, neu.riders[0].addsUp]], [[15, "2d6", -2, 25], [5, -1, true, 20, true, 1, true]]);
const names = new Set(all("hazards").map(h => h.name));
eq("every hazard a weapon sets is there", all("weapons").flatMap(w => (w.system.effects ?? []).map(e => e.setsHazard).filter(x => x && !names.has(x))), []);
const hx2 = src("mines", "hx2-antipersonnel-mine").system;
eq("the HX2 takes a check in place and none dropped", [hx2.ownDc, hx2.variants.map(v => v.noCheck)], [10, [true, true]]);

// Weapons with other ways to them.
const R = await load("loads-rules"), X = await load("damage"), O = await load("modifiers"), Y = await load("cutter"), B = await load("bankshot"), M = await load("weaponforms");
const frag = { name: "Frag Grenade", img: "", system: src("weapons", "frag-grenade").system }, gas = { name: "Gas Grenade", img: "", system: src("weapons", "gas-grenade").system };
eq("a launcher has what is in its chamber, two dice fewer from the small one", [R.fromLoad(frag).damage, R.fromLoad(frag, -2).damage, R.fromLoad(gas).attackDefense, R.fromLoad(gas).areaRadius, R.fromLoad(null)], ["4d6", "2d6", "fortitude", 4, null]);
eq("what is left in it, by kind", R.kindsIn([{ ...frag, fired: true }, frag, gas, frag]).map(k => [k.name, k.n, k.i]), [["Frag Grenade", 2, 1], ["Gas Grenade", 1, 2]]);
const gl = src("weapons", "grenade-launcher").system, can = (name, group = "Grenades") => R.takes(gl, { type: "weapon", name, system: { group, quantity: 1 } });
eq("what goes into it", [can("Frag Grenade"), can("Thermal Detonator"), can("Knife", "Simple Weapons")], [true, false, false]);
const stun = (hp, overwhelms) => (({ condition, taken }) => [condition, taken])(X.resolveDamage({ amount: 12, hp, threshold: 20, condition: 0, kind: "stun", overwhelms }));
eq("stun that is measured before it is halved", [stun(10, true), stun(10, false), stun(13, true)], [[5, 6], [0, 6], [0, 6]]);
const line = [{ target: "attack.ranged", value: 2, versus: "them", weapons: ["missile launcher"], condition: "", group: "", source: "Paint" }], paint = (names, against) => O.rollModifiers(line, ["attack.ranged"], "", { weaponNames: names, against }).bonus;
eq("a painted target: with a launcher, against that one alone", [paint(["missile launcher"], ["them"]), paint(["missile launcher"], ["other"]), paint(["rifle"], ["them"])], [2, 0, 0]);
eq("the far side of a door", Y.farSquares([100, 0, 100, 100], { from: 0, to: 1 }, { x: 50, y: 50 }, 100).map(q => q.x), [100]);
const roll = { verdict: { kind: "attack", defense: 15 }, natural: 9, total: 16 };
eq("a shot is banked by a hit of a blaster alone", [B.banksIt(roll, { banks: -10 }, ["blaster"]), B.banksIt(roll, { banks: -10 }, []), B.banksIt({ ...roll, total: 14 }, { banks: -10 }, ["blaster"]), B.banksIt(roll, {}, ["blaster"])], [true, false, false, false]);
const [normal, up, out] = src("weapons", "retrosaber").system.forms;
eq("a dial: up by hand, burning out by itself and not to be left", [M.barsForm(normal, up, false), M.barsForm(normal, out, false), M.barsForm(out, normal, true), M.barsForm(up, normal, true), up.next, out.next], ["", "alone", "locked", "", "Burnout", "Normal"]);
eq("every launcher of grenades takes them, whoever has it", ["npcs", "droids"].flatMap(d => all(d).flatMap(n => (n.items ?? []).filter(i => (i.name === "Grenade Launcher") && (i.type === "weapon")))).filter(i => i.system.loads !== "Grenades").length, 0);
// Whoever's block prints an attack with a grenade launcher has it loaded (gen-loaded-launchers.mjs).
{ const gun = f => JSON.parse(readFileSync(process.argv[2] + "/packs/_source/" + f + ".json", "utf8")).items.find(i => i.name === "Grenade Launcher").system;
  eq("launchers arrive loaded", ["npcs/clone-jet-trooper", "npcs/hired-sentry", "npcs/trandoshan-bounty-hunter", "npcs/wookiee-warrior", "npcs/spacetrooper", "droids/dt-16-destructor-battle-droid", "droids/drk-1-probe-droid", "droids/t4-turret-droid", "droids/vigilant-2x-series-picket-droid", "droids/x-1-viper-droid"]
    .map(f => { const g = gun(f); return g.loaded.length + " " + (g.loaded[0].system.damage || g.loaded[0].system.stunDamage); }), ["4 3d6", "4 4d6", "4 4d6", "4 4d6", "4 8d6", "4 4d6", "4 4d6", "4 8d6", "4 4d6", "4 4d6"]); }
console.log(`${pass} pass, ${fail} fail`);
process.exitCode = fail ? 1 : 0;
