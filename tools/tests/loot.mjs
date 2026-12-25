// Looting: what can be taken off a body, what goes with it, stacks divided, licences; what a fight leaves on onlookers; and a Used item's button.
import { pathToFileURL } from "node:url"; import path from "node:path";
const sys = process.argv[2];
globalThis.foundry ??= { utils: {}, data: { fields: {} }, abstract: {} };
globalThis.game ??= { i18n: { localize: k => k, format: k => k } };
const load = f => import(pathToFileURL(path.join(sys, "module", f)));
const L = await load("loot-rules.mjs"), E = await load("effects.mjs"), S = await load("stacks.mjs");
let n = 0, bad = 0;
const eq = (name, got, want) => { n++; if ( JSON.stringify(got) !== JSON.stringify(want) ) { bad++; console.log("FAIL", name, JSON.stringify(got), "wanted", JSON.stringify(want)); } };
const it = (id, type, system = {}, own = {}, name = id) => ({ id, type, name, system, flags: { "saga-edition": own } });
const ids = list => list.map(i => i.id);

// What is an object, and what is part of its body.
const can = (type, system, own) => L.lootable(it("x", type, system, own));
eq("things", [can("weapon"), can("armor"), can("equipment"), can("upgrade", { fittedTo: "" })], [true, true, true, true]);
eq("no things", ["feat", "talent", "droidSystem", "forcePower", "vehicleSystem"].map(t => can(t)), [false, false, false, false, false]);
eq("part of it", [can("weapon", { natural: true }), can("weapon", { mounted: true }), can("weapon", {}, { builtIn: true }), can("equipment", { implant: "arm" }), can("equipment", { useOnly: true }), can("weapon", {}, { lasts: "encounter" })], [false, false, false, false, false, false]);
eq("none left", [can("equipment", { quantity: 0 }), can("weapon", { quantity: 0, stackable: true }), can("weapon", { quantity: 0 })], [false, false, true]);
eq("on the floor", can("weapon", { carry: "dropped" }), true);

// A rifle with a scope, a suit whose jet pack comes with it, a pack with a medpac in it.
const rifle = it("rifle", "weapon", { quantity: 1 }), scope = it("scope", "upgrade", { fittedTo: "rifle" }), suit = it("suit", "armor"), jets = it("jets", "equipment", { quantity: 1 }, { givenBy: "suit" }), pack = it("pack", "equipment", { quantity: 1, isContainer: true }), med = it("med", "equipment", { quantity: 3, container: "pack" }), claw = it("claw", "weapon", { natural: true });
const all = [rifle, scope, suit, jets, pack, med, claw], rows = L.lootOf(all);
eq("rows", rows.map(r => [r.item.id, r.n, ids(r.inside.map(x => x.item))]), [["rifle", 1, []], ["suit", 1, []], ["pack", 1, ["med"]]]);
eq("goes along", [ids(L.withParts(rifle, all)), ids(L.withParts(pack, all)), ids(L.withParts(suit, all))], [["rifle", "scope"], ["pack", "med"], ["suit"]]);
eq("its container is gone", L.lootOf([it("m", "equipment", { quantity: 1, container: "lost" })]).length, 1);
const a = it("a", "equipment", { quantity: 1, isContainer: true, container: "b" }), b = it("b", "equipment", { quantity: 1, isContainer: true, container: "a" });
eq("a loop ends", ids(L.withParts(a, [a, b])), ["a", "b"]);

eq("stacks", [L.divide(5, 2), L.divide(5, 9), L.divide(5, 0), L.divide(5, -1), L.divide(5, Infinity), L.divide(5, "x")], [{ take: 2, left: 3 }, { take: 5, left: 0 }, { take: 0, left: 5 }, { take: 0, left: 5 }, { take: 5, left: 0 }, { take: 0, left: 5 }]);

// Licences.
const gun = (av, licence = "", group = "rifles") => it("g", "weapon", { availability: new Set(av), licence, group });
eq("the hardest", [L.ratingOf(gun([])), L.ratingOf(gun(["rare"])), L.ratingOf(gun(["military", "licensed", "rare"]))], ["", "", "military"]);
eq("none needed", [L.licenceTaken(gun(["rare"])), L.licenceTaken(gun([]))], ["", ""]);
eq("each needs its own", ["", "held", "none"].map(l => L.licenceTaken(gun(["restricted"], l))), ["none", "none", "none"]);
eq("an upgrade has no such field", L.licenceTaken(it("u", "upgrade", { availability: new Set(["military"]) })), "");
eq("shown", [L.unlicensed(gun(["military"], "none")), L.unlicensed(gun([], "none")), L.unlicensed(gun(["military"])), L.unlicensed({ system: {} })], [true, false, false, false]);

// How it arrives.
const was = { _id: "old", name: "Saber", folder: "f", sort: 5, ownership: {}, type: "weapon", system: { carry: "held", concealed: true, ammoLeft: 7, quantity: 6, licence: "held", selfBuilt: true, attunedTo: "", lit: true, container: "", history: [] }, flags: { "saga-edition": { primed: 1, lock: 2, kept: 3 }, other: { a: 1 } } };
const now = L.takenData(was, { id: "new", n: 2, licence: "none", owner: "Actor.z" });
eq("arrives", [now._id, now.folder, now.system.carry, now.system.concealed, now.system.ammoLeft, now.system.quantity, now.system.licence, now.system.attunedTo, now.system.lit, now.flags], ["new", undefined, "carried", false, 7, 2, "none", "Actor.z", false, { "saga-edition": { kept: 3 }, other: { a: 1 } }]);
eq("the first is as it was", [was.system.carry, was._id], ["held", "old"]);
eq("in a hold", (d => [d.system.carry, d.flags["saga-edition"].hold])(L.takenData(was, { id: "x", hold: "" })), ["stowed", ""]);
eq("in a pack", (d => [d.system.carry, d.system.container])(L.takenData(was, { id: "x", container: "p" })), ["stowed", "p"]);
eq("no field is made up", Object.keys(L.takenData({ system: { cost: 1 } }, { id: "u" }).system), ["cost"]);

const pile = (licence, more = {}) => ({ type: "weapon", name: "Frag Grenade", system: { stackable: true, carry: "carried", container: "", licence, ...more }, flags: {} });
eq("onto a pile", [L.joins(pile("none"), pile("none")), L.joins(pile("held"), pile("none")), L.joins(pile(""), pile("held")), L.joins(pile("", { carry: "dropped" }), pile("")), L.joins(pile("", { container: "p" }), pile(""))], [true, false, false, false, false]);
eq("a stack stays licensed", [S.stacksWith(pile("held"), pile("none")), S.stacksWith(pile("none"), pile("none"))], [false, true]);

// What a fight leaves on those who were not in its order.
const fx = [["1", "c", "combatEnd", 0], ["2", "c", "turnStart", 1], ["3", "c", "turnEnd", 10], ["4", "d", "combatEnd", 0], ["5", "", "combatEnd", 0], ["6", "c", "", 0]].map(([id, combat, expiry, rounds]) => ({ id, combat, expiry, rounds }));
eq("left behind", L.leftBehind(fx, "c"), ["1", "2"]);

// The button of a Used item.
const spent = (system, def = {}) => E.itemSpent({ system: { limit: "encounter", used: true, ...system } }, def);
eq("used up", [spent({}), spent({ used: false }), spent({ limit: "" })], [true, false, false]);
eq("paid for already, or apart", [spent({}, { needsEffect: "Rage" }), spent({}, { setsItemUses: true }), spent({ shieldRating: 10 }), spent({ modifiers: [{ per: "item" }] }, { uses: "1" }), spent({ modifiers: [] }, { uses: "1" })], [false, false, false, false, true]);

// A licence is a person's.
const C = await load("licence.mjs"), Shop = await load("shop.mjs"), { SAGA } = await load("config.mjs");
const at = (licence, holder, o) => { const r = C.licenceAt({ licence, holder }, o); return [r.licence, r.holder]; };
eq("handed over", [at("held", "", { to: "B", from: "A" }), at("", "", { to: "B", from: "A" }), at("none", "", { to: "B", from: "A" })], [["none", ""], ["none", ""], ["none", ""]]);
eq("put away", [at("held", "", { from: "A" }), at("held", "A", { stored: true }), at("", "", {})], [["held", "A"], ["held", "A"], ["", ""]]);
eq("taken out again", [at("held", "A", { to: "A", stored: true }), at("held", "A", { to: "B", stored: true }), at("", "A", { to: "B", stored: true }), at("none", "A", { to: "A", stored: true })], [["held", ""], ["none", ""], ["none", ""], ["none", ""]]);
eq("nobody known", [at("held", "", { to: "A", stored: true }), at("", "", { to: "A", stored: true }), at("held", "", { to: "A" })], [["none", ""], ["", ""], ["held", ""]]);
eq("alike", [L.sameLicence({ system: { licence: "held" }, flags: { "saga-edition": { holder: "A" } } }, { system: { licence: "held" }, flags: { "saga-edition": { holder: "B" } } }), L.sameLicence({ system: { licence: "none" }, flags: { "saga-edition": { holder: "A" } } }, { system: { licence: "none" } }), L.sameLicence({ system: {} }, { system: { licence: "" } })], [false, true, true]);
// Getting one: the table, and what a check comes to.
const priced = (type, av, cost, more = {}) => ({ type, name: "x", system: { availability: new Set(av), cost, licence: "none", ...more } });
eq("what it takes", ["licensed", "restricted", "military", "illegal"].map(r => { const w = C.needFor(priced("weapon", [r], 1000)); return [w.fee, w.dc, w.days]; }), [[50, 10, 1], [100, 15, 2], [200, 20, 5], [500, 25, 10]]);
eq("for each of a stack, and for none", [C.needFor(priced("weapon", ["military", "rare"], 200, { stackable: true, quantity: 4 })).fee, C.needFor(priced("weapon", ["rare"], 200))], [160, null]);
eq("judged", [C.judged(20, 20, "bribe"), C.judged(16, 20, "bribe"), C.judged(15, 20, "identity"), C.judged(2, 20, "apply")], [{ ok: true, alarm: false }, { ok: false, alarm: false }, { ok: false, alarm: true }, { ok: false, alarm: false }]);
// On its way: by the world's clock.
const D = 86400, waits = (at, ok, licence = "none") => ({ ...priced("weapon", ["military"], 200), system: { ...priced("weapon", ["military"], 200).system, licence }, flags: { "saga-edition": { licenceDue: { at, ok } } } });
eq("countdown", [C.dueAt(waits(5 * D, true), 3 * D), C.dueAt(waits(5 * D, true), 5 * D), C.dueAt(waits(5 * D, false), 3 * D), C.dueAt(waits(5 * D, false), 5 * D), C.dueAt(waits(5 * D, true, "held"), 0)], [{ state: "coming", left: 2 * D }, { state: "here", left: 0 }, { state: "refused", left: 2 * D }, null, null]);
eq("to the hour, then to the minute", [2 * D, D + 1, D, 3601, 1].map(C.roundedUp), [2 * D, D + 3600, D, 3660, 60]);
eq("unlicensed till then", L.unlicensed(waits(5 * D, true)), true);
eq("on its way, handed over or put away", [C.licenceAt({ licence: "none" }, { to: "B", from: "A" }).lost, C.licenceAt({ licence: "none", holder: "A" }, { to: "A", stored: true }).lost, C.licenceAt({ licence: "none" }, { from: "A" }).lost], [true, undefined, undefined]);
eq("lies apart", [L.sameLicence(waits(5, true), waits(5, true)), L.sameLicence(waits(5, true), waits(6, true)), L.sameLicence(waits(5, true), priced("weapon", ["military"], 200))], [true, false, false]);
eq("black market", ["licensed", "restricted", "military", "illegal", ""].map(licence => Shop.priceFor({ list: 100, licence, law: "black" })).map(p => [p.price, p.fee]), [[200, 0], [300, 0], [400, 0], [500, 0], [100, 0]]);
const buys = async licence => (await Shop.goodsOf([{ n: 1, licence, product: { name: "x", price: 1, av: ["military"] } }])).items[0].system.licence;
eq("bought", [await buys("held"), await buys("none"), await buys("")], ["held", "none", ""]);

console.log(bad ? `${bad} of ${n} FAILED` : `all ${n} pass`);
process.exitCode = bad ? 1 : 0;
