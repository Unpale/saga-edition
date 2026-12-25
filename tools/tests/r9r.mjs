// Round 9, helper R: items as targets, upgrade limits, Superior Tech's helpers and traits, the overload form, doses.
// node tools/tests/r9r.mjs "<SYS>"
import { pathToFileURL } from "node:url";
const SYS = (process.argv[2] ?? process.cwd()).replace(/\\/g, "/");
globalThis.foundry = { utils: { escapeHTML: s => String(s), randomID: () => "x" }, applications: { api: { ApplicationV2: class {} } }, abstract: { TypeDataModel: class {}, DataModel: class {} }, data: { fields: new Proxy({}, { get: () => class {} }) }, documents: {} };
globalThis.Hooks = { on() {}, once() {}, callAll() {} }; globalThis.CONFIG = {};
globalThis.game = { i18n: { localize: k => k, format: (k, d) => `${k} ${JSON.stringify(d)}` }, user: { isGM: true }, users: [], settings: { get: () => null } };
const load = f => import(pathToFileURL(`${SYS}/module/${f}`).href);
let pass = 0, fail = 0;
const eq = (name, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); ok ? pass++ : (fail++, console.log(`FAIL ${name}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`)); };

const { SAGA } = await load("config.mjs"); globalThis.SAGA = SAGA;
const IT = await load("itemtargets.mjs");
// Reflex Defense of an object: 5 + size unattended; 10 + size + the holder's, less armor and natural armor.
eq("unattended small", IT.itemReflex({ size: "small", unattended: true }), 6);
eq("unattended colossal", IT.itemReflex({ size: "colossal", unattended: true }), -5);
eq("held small", IT.itemReflex({ size: "small", holder: { reflex: 14, armor: 2, natural: 0 } }), 23);
eq("held fine, natural armor", IT.itemReflex({ size: "fine", holder: { reflex: 20, armor: 0, natural: 4 } }), 36);
eq("hadAs held", IT.hadAs({ carry: "held" }, "weapon"), "held");
eq("hadAs worn armor", IT.hadAs({ carry: "worn" }, "armor"), "worn");
eq("hadAs dropped", IT.hadAs({ carry: "dropped" }, "weapon"), "unattended");
eq("hadAs stowed", IT.hadAs({ carry: "carried", container: "abc" }, "equipment"), "");
eq("hadAs of the dead", IT.hadAs({ carry: "held" }, "weapon", { loose: true }), "unattended");
eq("stats none", IT.statsOf({ objectHp: 0 }), null);
eq("stats", IT.statsOf({ objectHp: 5, objectDr: 5, objectThreshold: 12, objectBreak: 17 }), { dr: 5, hp: 5, threshold: 12, breakDc: 17 });
eq("mended works", IT.mended({ taken: 5 }, 4, 5), { taken: 1, steps: 0, works: true });
eq("mended over", IT.mended({ taken: 12 }, 3, 5), { taken: 2, steps: 0, works: true });
eq("mended nothing", IT.mended({ taken: 5 }, 0, 5), { taken: 5, steps: 0, works: false });

const U = await load("upgrades.mjs");
eq("oneHand yes", U.hostHas("oneHand", "weapon", { hands: 1 }), true);
eq("oneHand two hands", U.hostHas("oneHand", "weapon", { hands: 2 }), false);
eq("oneHand rifle", U.hostHas("oneHand", "weapon", { hands: 1, oneHandPenalty: true }), false);
eq("oneHand armor", U.hostHas("oneHand", "armor", { hands: 1 }), false);
eq("intelligence", [U.hostHas("intelligence", "equipment", { intelligence: 14 }), U.hostHas("intelligence", "equipment", {}), U.hostHas("intelligence", "weapon", { intelligence: 14 })], [true, false, false]);
eq("strength", [U.hostHas("strength", "equipment", { objectStrength: 10 }), U.hostHas("strength", "equipment", { objectStrength: 0 })], [true, false]);
eq("earlierAge", [U.hostHas("earlierAge", "weapon", { earlierAge: true }), U.hostHas("earlierAge", "weapon", {})], [true, false]);
eq("solidMeleeOrStun", [U.hostHas("solidMeleeOrStun", "weapon", { ranged: false, damageType: "slashing" }), U.hostHas("solidMeleeOrStun", "weapon", { ranged: false, damageType: "energy" }),
  U.hostHas("solidMeleeOrStun", "weapon", { ranged: true, stun: "setting" }), U.hostHas("solidMeleeOrStun", "weapon", { ranged: true, stun: "" }), U.hostHas("solidMeleeOrStun", "weapon", { ranged: false, damageType: "slashing", damageTypeAlt: "energy" })], [true, false, true, false, false]);
eq("unfit: antiquated on a modern rifle", U.unfitFor({ onlyHas: ["earlierAge", "power"] }, { type: "weapon", system: { ammoCapacity: 50 } }).map(r => r.key), ["has.earlierAge"]);
eq("fits: memory on a computer", U.unfitFor({ onlyTypes: ["equipment"], onlyHas: ["intelligence"] }, { type: "equipment", system: { intelligence: 14 } }), []);
eq("alter intelligence", U.alteredHost("equipment", { intelligence: 14 }, { intelligence: 14 }, [{ field: "intelligence", how: "add", value: "2" }]).intelligence, 16);
for ( const key of SAGA.upgrades.has ) eq(`has ${key} is known`, typeof U.hostHas(key, "weapon", {}), "boolean");

const Y = await load("yard.mjs");
eq("trait need", Y.traitNeed(40000), { dc: 20, price: 4000, days: 4 });
eq("superior trait need", Y.traitNeed(40000, true), { dc: 30, price: 8000, days: 8 });
eq("superior trait need, least", Y.traitNeed(3000, true), { dc: 30, price: 2000, days: 2 });
eq("superior trait", [Y.superiorTrait("dexS"), Y.superiorTrait("dex"), Y.superiorTrait("ionCoat")], [true, false, true]);
const feat = (gear = "") => ({ system: { rules: new Set(["superiorTech"]), chosenGear: gear } });
const droid = { type: "character" }, craft = { type: "vehicle" };
eq("superior hand: for droids", [Y.superiorHand({ itemTypes: { feat: [feat("droid")] } }, droid), Y.superiorHand({ itemTypes: { feat: [feat("droid")] } }, craft)], [true, false]);
eq("superior hand: any kind", Y.superiorHand({ itemTypes: { feat: [feat("")] } }, craft), true);
eq("superior hand: none", Y.superiorHand({ itemTypes: { feat: [] } }, craft), false);
eq("traits for a droid, superior", Y.traitsFor(droid, { itemTypes: { feat: [feat("droid")] } }), ["str", "dex", "int", "strS", "dexS", "intS", "ionCoat"]);
eq("traits for a craft, plain", Y.traitsFor(craft, { itemTypes: { feat: [feat("armor")] } }), ["dex", "shields", "speed"]);
eq("may trait", [Y.mayTrait({ system: { rules: new Set(["techSpecialist"]) }, itemTypes: { feat: [] } }, droid, "dexS"), Y.mayTrait({ system: { rules: new Set(["techSpecialist"]) }, itemTypes: { feat: [feat("droid")] } }, droid, "dexS")], [false, true]);

const O = await load("overload.mjs");
const sw = { overloadRadius: 2, overloadAttack: -5, alters: [{ field: "damage", how: "diceTimes", value: "2", form: "Overloaded" }] };
eq("overloaded: thrown, a burst", (({ attack, weapon: w }) => [attack, w.ranged, w.range, w.area, w.areaRadius, w.damageType, w.ammoCapacity])(O.overloadIn([sw], "Overloaded")), [-5, true, "thrown", "burst", 2, "energy", 0]);
eq("not in its normal form", O.overloadIn([sw], "Normal"), null);
eq("switched off", O.overloadIn([{ ...sw, off: true }], "Overloaded"), null);
eq("another upgrade's form", O.overloadIn([{ alters: [{ field: "damage", how: "add", value: "1", form: "Mounted" }] }], "Mounted"), null);
eq("doubled dice in that form", U.alteredHost("weapon", { damage: "3d6", form: "Overloaded" }, { damage: "3d6" }, sw.alters).damage, "6d6");

const DS = await load("doses.mjs");
const kit = [{ id: "a", type: "equipment", system: { dose: true, quantity: 3, carry: "carried" } }, { id: "b", type: "equipment", system: { dose: true, quantity: 1, carry: "stowed", container: "inj" } },
  { id: "c", type: "equipment", system: { quantity: 1, carry: "stowed", container: "bag" } }, { id: "d", type: "equipment", system: { dose: true, quantity: 0, carry: "carried" } }, { id: "e", type: "weapon", system: { dose: true, quantity: 1 } }];
eq("loaded in the injector", DS.loadedIn(kit, "inj").map(i => i.id), ["b"]);
eq("doses that could be loaded", DS.loadable(kit, ["inj"]).map(i => i.id), ["a"]);
eq("room", [DS.roomIn(8, DS.loadedIn(kit, "inj")), DS.roomIn(1, DS.loadedIn(kit, "inj")), DS.roomIn(0, [])], [7, 0, 0]);

const WS = await load("workstation.mjs");
eq("helpers of plain work", WS.helpersFor(["a", "b"], { helperRule: "" }).length, 2);
eq("helpers of advanced work", WS.helpersFor(["a", "b"], { helperRule: "techSpecialist" }, id => id === "b"), ["b"]);

console.log(`${pass} pass ${fail} fail`);
process.exit(fail ? 1 : 0);
