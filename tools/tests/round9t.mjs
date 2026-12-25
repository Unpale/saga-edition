// Round 9, helper T: what parts and templates do beyond numbers (module/parts.mjs), a spirit's travel and possession (module/spirit.mjs),
// a number a critical hit sets off, and the pack data those go by. node tools/tests/round9t.mjs "<system folder>"
import { pathToFileURL } from "node:url"; import path from "node:path"; import fs from "node:fs";
globalThis.foundry = { utils: {}, data: { fields: {} }, abstract: {}, applications: { api: { ApplicationV2: class {} } } }; globalThis.Hooks = { on() {}, once() {} };
const root = process.argv[2] ?? path.resolve(".");
const at = f => pathToFileURL(path.join(root, f));
const p = await import(at("module/parts.mjs")), m = await import(at("module/modifiers.mjs")), sp = await import(at("module/spirit.mjs")), { SAGA } = await import(at("module/config.mjs"));
let bad = 0, n = 0; const eq = (name, got, want) => { n++; if ( JSON.stringify(got) !== JSON.stringify(want) ) { bad++; console.log("FAIL", name, JSON.stringify(got), "wanted", JSON.stringify(want)); } };
const part = (system, name = "Part") => ({ id: name, name, system: { fittedTo: "w", ...system } });

// Which parts count: fitted to this item, not switched off by a failed removal, on where they are switched.
eq("parts that count", p.countingParts([part({}), part({ off: true }, "Off"), part({ fittedTo: "x" }, "Other"), part({ activatable: true }, "Asleep"), part({ activatable: true, active: true }, "Awake")], "w").map(u => u.name), ["Part", "Awake"]);
// A low die that counts as a natural 1 (a prototype: up to 4); a real 1 needs no part.
const proto = [part({ fumble: "disabled", fumbleUpTo: 4 }, "Prototype")];
eq("counts as a 1", [1, 2, 4, 5, 20].map(d => p.lowAsOne(proto, d)?.name ?? ""), ["", "Prototype", "Prototype", "", ""]);
eq("what a natural 1 does", [p.fumbleOf(proto).disabled?.name, p.fumbleOf(proto).out, p.fumbleOf([part({ fumble: "out" }, "Unstable")]).out?.name], ["Prototype", null, "Unstable"]);
// "Until after the end of its wielder's next turn": the round that turn falls in, and how long a mark of it holds.
const order = ["a", "b", "c"];
eq("next turn's round", [p.nextTurnRound({ round: 3, turn: 0, order }, "a"), p.nextTurnRound({ round: 3, turn: 0, order }, "c"), p.nextTurnRound({ round: 3, turn: 2, order }, "a"), p.nextTurnRound({ round: 3, turn: 1, order }, "x")], [4, 3, 4, 4]);
eq("rounds a mark holds", [2, 3, 4, 5].map(round => p.roundsLeft({ fight: "f", round: 4 }, { id: "f", round })).concat(p.roundsLeft({ fight: "f", round: 4 }, { id: "g", round: 2 }), p.roundsLeft(null, { id: "f", round: 1 })), [3, 2, 1, 0, 0, 0]);
// Shots counted by the turn.
eq("shots in one turn", [p.shotsCounted(null, "f.1.0", 1), p.shotsCounted({ key: "f.1.0", n: 1 }, "f.1.0", 1), p.shotsCounted({ key: "f.1.0", n: 2 }, "f.1.1", 1)], [{ key: "f.1.0", n: 1 }, { key: "f.1.0", n: 2 }, { key: "f.1.1", n: 1 }]);
// A part's line that reads its item, and one that exists on some sizes of item alone.
eq("a figure of the item it is on", [p.hostNumbers("@host.fortitude", { fortitude: 3 }), p.hostNumbers("0 - @host.fortitude", { fortitude: 3 }), p.hostNumbers("@host.none + 1", {})], ["3", "0 - 3", "0 + 1"]);
eq("only on some sizes", [p.fitsHostSize({ hostSizes: ["large"] }, { size: "large" }), p.fitsHostSize({ hostSizes: ["large"] }, { size: "medium" }), p.fitsHostSize({}, { size: "tiny" })], [true, false, true]);
// A suit that takes a hit: a weapon's figures at its wearer's size; what gets past its damage reduction adds up.
eq("a weapon's figures", [p.hitFigures("weapon", { objectHp: 4, objectDr: 1 }, "medium"), p.hitFigures("own", { objectHp: 4, objectDr: 1 }, "medium")], [{ hp: SAGA.objects.weapon.medium.hp, dr: SAGA.objects.weapon.medium.dr }, { hp: 4, dr: 1 }]);
eq("the hits add up", [p.thingTakes({ hp: 10, dr: 5 }, 0, 12), p.thingTakes({ hp: 10, dr: 5 }, 7, 12), p.thingTakes({ hp: 10, dr: 5 }, 0, 4)], [{ through: 7, hurt: 7, broken: false }, { through: 7, hurt: 14, broken: true }, { through: 0, hurt: 0, broken: false }]);
// Powers a natural 19 gives back: by the Dark Side Score.
const regain = [{ target: "power.regainOn", value: 19, when: ["noDarkSide"], onlyFor: ["lightside"] }, { target: "power.regainOn", value: 19, when: ["hasDarkSide"], onlyFor: ["darkside"] }];
eq("which descriptors", [p.regainedBy(regain, 19, 0), p.regainedBy(regain, 19, 3), p.regainedBy(regain, 18, 0)], [["lightside"], ["darkside"], []]);
eq("which powers", p.powersOf([{ id: 1, spent: true, descriptors: ["lightSide"] }, { id: 2, spent: false, descriptors: ["lightSide"] }, { id: 3, spent: true, descriptors: ["darkSide"] }, { id: 4, spent: true, descriptors: [] }], ["lightside"]).map(x => x.id), [1]);
// Proficiency makes a weapon a part says so of a lightsaber for Block.
const blade = { id: "w", name: "Sith Sword", system: { group: "Simple Weapons" } };
eq("as a lightsaber for Block", [p.bladeForBlock(blade, [part({ asLightsaber: true })], new Set(["simple weapons"])), p.bladeForBlock(blade, [part({ asLightsaber: true })], new Set()), p.bladeForBlock(blade, [part({})], new Set(["simple weapons"]))], [true, false, false]);
// A part's triggered effect answers its own weapon alone.
const owner = { items: { get: id => ({ w: { id: "w", type: "weapon", system: {} }, a: { id: "a", type: "armor", system: { equipped: true } } })[id] } };
eq("answers its own weapon", [p.partAnswers(owner, part({}), { weapon: "w" }), p.partAnswers(owner, part({}), { weapon: "v" }), p.partAnswers(owner, part({ off: true }), { weapon: "w" }), p.partAnswers(owner, part({ fittedTo: "a" }), { weapon: "" }), p.partAnswers(owner, part({ fittedTo: "" }), { weapon: "w" })], [true, false, false, true, false]);
// A number a critical hit sets off, where its circumstances hold: once more the Strength bonus in two hands.
const str = { target: "damage.melee", value: 3, condition: "", source: "Massassi", on: "crit", dice: 0, when: ["twoHanded"], weapons: ["id:w"] };
eq("a number on a critical hit", [m.rollModifiers([str], ["damage.melee"], "", { triggers: ["crit"], when: ["twoHanded"], weaponNames: ["id:w"] }).setOff, m.rollModifiers([str], ["damage.melee"], "", { triggers: ["crit"], when: ["oneHanded"], weaponNames: ["id:w"] }).setOff ?? []],
  [[{ dice: 0, bonus: 3, late: false, type: "", source: "Massassi" }], []]);
// A spirit: where it may go, whom it may enter, and whose scores it has in a body.
eq("places of the dark side", sp.darkPlaces([{ id: "a", name: "A", site: "" }, { id: "b", name: "B", site: "minor", regions: [{ site: "major", id: "r" }] }, { id: "c", name: "C", site: "", regions: [{ site: "" }] }]).map(x => [x.id, x.site, x.at?.id ?? ""]), [["b", "major", "r"]]);
eq("whom it may enter", [sp.possessRefusal({ distance: 1, darkSide: 1 }), sp.possessRefusal({ distance: 2, darkSide: 1 }), sp.possessRefusal({ distance: 1, darkSide: 0 }), sp.possessRefusal({ distance: 1, darkSide: 2, inBody: true }), sp.possessRefusal({ distance: 1, darkSide: 2, taken: true }), sp.possessRefusal({ darkSide: 2 })], ["", "notAdjacent", "noDarkSide", "inBody", "taken", "notAdjacent"]);
eq("the body's scores", sp.bodyScores({ str: 8, dex: 10, con: 12, cha: 20 }, { str: 18, dex: 15, con: 16 }), { now: { str: 18, dex: 15, con: 16 }, was: { str: 8, dex: 10, con: 12 } });

// The pack source: what the conversion set, and that no line of these parts is left as words alone.
const src = f => JSON.parse(fs.readFileSync(path.join(root, "packs/_source", f), "utf8")).system;
const up = f => src(`upgrades/${f}.json`);
eq("fields of the parts", [up("unstable-crystal").fumble, up("genoharadan-general-template-weapon").fumble, up("prototype-general-template-weapon").fumbleUpTo, up("arkanian-general-template-weapon").overheats, up("blade-lock").bladeLock, up("fiber-cord").tethered, up("trapped-grip").trapDamage, up("force-activated").lightDc,
  up("genoharadan-general-template-weapon").poisonAttack, up("bronzium-cast-armor-template").takesHitsAs, up("mandalorian-armor-template").firmsReduction, up("sith-alchemical-weapon-template").asLightsaber, up("cortosis-weave-phrik-alloy-general-template").holdsReduction],
  ["out", "disabled", 4, 1, true, true, "1d6", 5, 2, "weapon", true, true, true]);
const worded = ["unstable-crystal", "corusca-gem", "phond-crystal", "compressed-crystal", "kaiburr-crystal-shard", "dantari-crystal", "blade-lock", "fiber-cord", "pressure-grip", "trapped-grip", "force-activated", "echani-general-template-weapon", "massassi-general-template-weapon",
  "krath-general-template-weapon", "dashade-weapon-template", "gand-weapon-template", "genoharadan-general-template-weapon", "prototype-general-template-weapon", "arkanian-general-template-weapon", "bronzium-cast-armor-template", "cortosis-weave-phrik-alloy-general-template",
  "sith-alchemical-weapon-template", "arkanian-general-template-armor"].filter(f => up(f).modifiers.some(l => l.condition && !l.value && !l.dice && !l.formula && !l.kind));
eq("no line left as words alone", worded, []);
eq("every target and circumstance of the new lines is known", [...new Set(fs.readdirSync(path.join(root, "packs/_source/upgrades")).flatMap(f => up(f.replace(/\.json$/, "")).modifiers).flatMap(l => [SAGA.modifierTargets.includes(l.target) ? "" : l.target, ...[...(l.when ?? [])].filter(k => !SAGA.modifierWhen.includes(k))]).filter(Boolean))].filter(k => ["power.regain", "darkSide.counts", "answer.dc", "targetHasDr", "targetShielded", "noDarkSide", "hasDarkSide"].includes(k)), []);
eq("the spirit's two actions", src("templates/dark-side-spirit.json").effects.map(e => [e.travelsTo ?? "", !!e.possesses, e.notWithRule ?? ""]), [["darkSite", false, "severed"], ["", true, ""]]);
eq("the three makers", [src("templates/made-by-baktoid-combat-automata.json").rules, src("templates/made-by-cybot-galactica.json").modifiers.map(l => [l.target, l.makerFocus, l.makerNot]), src("templates/made-by-imperial-department-of-military-research.json").effects.map(e => !!e.tellsGm), src("skill-uses/persuasion-confuse-droid.json").targetRule],
  [["poorProcessors"], [["worked.halfTime", "mechanics", "droid"]], [true], "poorProcessors"]);
eq("rules that are known", ["severed", "poorProcessors", "detectorMasked"].filter(r => !SAGA.rules.includes(r)), []);
eq("gravity stress and periodic damage", [src("hazards/gravity-stress-major.json").endsRepaired, src("hazards/periodic-damage-light.json").initiativeFixed], [true, 10]);
// No label of the language file begins with another label's whole key and a dot: Foundry cannot load the file then.
const lang = JSON.parse(fs.readFileSync(path.join(root, "lang/en.json"), "utf8")), clash = [];
const walk = (o, where) => { for ( const [k, v] of Object.entries(o) ) { if ( k.includes(".") ) for ( let i = 1; i < k.split(".").length; i++ ) if ( typeof o[k.split(".").slice(0, i).join(".")] === "string" ) clash.push(`${where}.${k}`); if ( v && (typeof v === "object") ) walk(v, `${where}.${k}`); } };
walk(lang, "");
eq("no label under another label", clash, []);

console.log(`${n - bad} pass ${bad} fail`); process.exit(bad ? 1 : 0);
