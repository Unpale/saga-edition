// Round 9, helper K: dice a critical hit sets off, rerolls that go with an option, parts that work in one form of a weapon, what a
// template makes of a weapon. node tools/tests/round9k.mjs "<system folder>"
import { pathToFileURL } from "node:url"; import path from "node:path";
globalThis.foundry = { utils: {}, data: { fields: {} }, abstract: {}, applications: { api: { ApplicationV2: class {} } } }; globalThis.Hooks = { on() {}, once() {} };
const root = process.argv[2] ?? path.resolve(".");
const m = await import(pathToFileURL(path.join(root, "module/modifiers.mjs"))), u = await import(pathToFileURL(path.join(root, "module/upgrades.mjs")));
let bad = 0, n = 0; const eq = (name, got, want) => { n++; if ( JSON.stringify(got) !== JSON.stringify(want) ) { bad++; console.log("FAIL", name, JSON.stringify(got), "wanted", JSON.stringify(want)); } };
const line = (more = {}) => ({ target: "damage.melee", value: 0, condition: "1 die more", source: "Crystal", on: "crit", dice: 1, afterCrit: true, extraType: "", weapons: ["id:a"], ...more });
// A crystal's die on a critical hit: only on a roll that is one, only with its own weapon, and apart from the dice of every roll.
const crit = m.rollModifiers([line()], ["damage.melee"], "Lightsabers", { triggers: ["crit"], weaponNames: ["lightsaber", "id:a"] });
eq("set off by the critical hit", [crit.setOff, crit.dice, crit.triggered.length], [[{ dice: 1, late: true, type: "" }], 0, 1]);
eq("not on another roll", m.rollModifiers([line()], ["damage.melee"], "Lightsabers", { weaponNames: ["id:a"] }).setOff, undefined);
eq("not with another weapon", m.rollModifiers([line()], ["damage.melee"], "Lightsabers", { triggers: ["crit"], weaponNames: ["id:b"] }).triggered, []);
eq("a die of a type of its own", m.rollModifiers([line({ extraType: "sonic" })], ["damage.melee"], "", { triggers: ["crit"], weaponNames: ["id:a"] }).setOff, [{ dice: 1, late: true, type: "sonic" }]);
// A reroll that goes with another item's option: offered when that option was taken, and not otherwise.
const again = { target: "damage.ranged", value: 0, condition: "the damage rolled again", source: "Hair Trigger", kind: "reroll", keep: "better", goesWith: "Rapid Shot", per: "encounter", max: 1 };
eq("with the option", [["Rapid Shot"], [], null].map(sources => m.rollOptions([again], ["damage.ranged"], "Rifles", { sources }).rerolls.length), [1, 0, 1]);
// Two crystals in a weapon with a second setting: each works in its own form; one alone works in every form.
const a = { alone: "crystal", inForm: "Default form" }, b = { alone: "crystal", inForm: "Extended form" };
eq("bound to a form", [u.boundForm(a, [a, b]), u.boundForm(a, [a]), u.boundForm({ inForm: "x" }, [])], ["Default form", "", ""]);
eq("the form a weapon is in", [u.formNow({ forms: [{ label: "A" }, { label: "B" }], form: "" }), u.formNow({ forms: [{ label: "A" }, { label: "B" }], form: "B" }), u.formNow({})], ["A", "B", ""]);
eq("two of a set in different forms do not meet", [u.clashes({ name: "Opila", ...b }, [{ name: "Barab", ...a }]).length, u.clashes({ name: "Opila", alone: "crystal" }, [{ name: "Barab", alone: "crystal" }]).map(c => c.key),
  u.clashes({ name: "Rubat", alone: "crystal", inForm: "Extended form" }, [{ name: "Barab", ...a }, { name: "Opila", ...b }]).map(c => c.key)], [0, ["alone"], ["alone"]]);
// What a template makes of a weapon: both damage types at once, and exotic.
eq("both types at once", u.alteredHost("weapon", { damageType: "energy", damageTypeAlt: "", damageTypeMode: "" }, {}, [{ field: "damageTypeAlt", how: "set", value: "fire" }, { field: "damageTypeMode", how: "set", value: "and" }]), { damageTypeAlt: "fire", damageTypeMode: "and" });
eq("made exotic", u.alteredHost("weapon", { exotic: false }, {}, [{ field: "exotic", how: "set", value: "yes" }]), { exotic: true });
// What a template makes of a craft's sale, and a prototype's rolled changes.
const tp = await import(pathToFileURL(path.join(root, "module/templates.mjs")));
eq("prices as written", [tp.pricesOf("150,000 (70,000 Used)"), tp.pricesOf("3.5 million (1 million Used)"), tp.pricesOf("40,000 Used"), tp.pricesOf("12,000")], [{ fresh: 150000, used: 70000 }, { fresh: 3500000, used: 1000000 }, { fresh: null, used: 40000 }, { fresh: 12000, used: null }]);
eq("sold only used", [tp.templatePrice("150,000 (70,000 Used)", { usedOnly: true, noUsedPercent: 60 }), tp.templatePrice("12,000", { usedOnly: true, noUsedPercent: 60 }), tp.templatePrice("150,000 (70,000 Used)", { usedOnly: true, usedPercent: 20 }), tp.templatePrice("12,000", { usedOnly: true, usedPercent: 20 }), tp.templatePrice("Not available for sale", { usedOnly: true, noUsedPercent: 60 })],
  ["70,000 Used", "7,200 Used", "84,000 Used", null, null]);
eq("cargo by a share", [tp.scaleText("125 Tons", 0.5), tp.scaleText("1,000 Kilograms", 1.5), tp.scaleText("", 1.5)], ["62.5 Tons", "1,500 Kilograms", ""]);
eq("craft carried", [tp.carriedChange("72 TIE Fighters, 8 Lambda-Class Shuttles", true), tp.carriedChange("2 74-Z Speeder Bikes", false), tp.carriedChange("", true), tp.carriedChange("", false), tp.carriedChange("12 T-65B X-Wing Starfighters", true)],
  ["90 TIE Fighters, 10 Lambda-Class Shuttles", "1 74-Z Speeder Bikes", "1 Starfighter", "", "15 T-65B X-Wing Starfighters"]);
const upd = {}, lines = [], rolls = [9, 13], craft = { system: { crew: 6, passengers: 6, cargo: "125 Tons", carriedCraft: "", hp: { max: 100 }, armor: 5 }, _source: { system: { crew: 6, passengers: 6, cargo: "125 Tons", carriedCraft: "", hp: { max: 100, value: 100 }, armor: 5, speed: { starship: 2 } } } };
globalThis.game = { i18n: { format: key => key } }; foundry.utils.getProperty = (o, pth) => pth.split(".").reduce((x, k) => x?.[k], o);
const rolled = await tp.rollPrototype(craft, (k, v) => { upd[k] = v; }, lines, upd, async () => rolls.shift());
eq("a prototype: less crew, less cargo", [upd, rolled.weapons, rolled.shields], [{ "system.crew": 1, "system.cargo": "62.5 Tons" }, 0, 0]);
console.log(bad ? `${bad} failed` : `${n} pass 0 fail`); process.exit(bad ? 1 : 0);
