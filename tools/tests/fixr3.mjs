// The Force, second round of rules: how often a vortex hurts, a power that came to nothing kept going, what Deflect turns aside besides
// attacks, a talisman's defense, a use that asks for an empowered weapon, and the threshold damage is measured against.
import { pathToFileURL } from "node:url"; import path from "node:path"; import fs from "node:fs";
const sys = process.argv[2];
globalThis.foundry ??= { utils: {}, data: { fields: {} }, abstract: {}, applications: { api: { ApplicationV2: class {}, DialogV2: class {}, HandlebarsApplicationMixin: b => b } } };
const load = f => import(pathToFileURL(path.join(sys, "module", f)));
const F = await load("force.mjs"), D = await load("damage.mjs"), S = await load("skilluse.mjs"), { SAGA } = await load("config.mjs");
let bad = 0, n = 0; const eq = (name, got, want) => { n++; if ( JSON.stringify(got) !== JSON.stringify(want) ) { bad++; console.log("FAIL", name, JSON.stringify(got), "wanted", JSON.stringify(want)); } };
const pack = f => JSON.parse(fs.readFileSync(path.join(sys, "packs/_source", f), "utf8"));

// Force Storm: one lot of damage at the end of each of its user's turns, as many as the rounds it lasts.
const storm = pack("force-powers/force-storm.json").system.tiers;
eq("Force Storm's rounds", storm.map(t => t.rounds), [2, 4, 6, 8]);
for ( const t of storm ) { let hurts = 0; for ( let r = 3; r < 20; r++ ) if ( !F.pulseOver({ until: 3 + t.rounds - 1, startTurn: 0 }, { round: r, turn: 1 }, r) ) hurts++; eq(`DC ${t.dc} hurts`, hurts, t.rounds); }
eq("other moments stop with the turn", [F.pulseOver({ until: 4, startTurn: 0 }, { round: 4, turn: 0 }), F.pulseOver({ until: 4, startTurn: 0 }, { round: 4, turn: 1 }), F.pulseOver({ until: null }, { round: 99, turn: 9 })], [false, true, false]);

// Memory Walk under its first result is not kept going.
const walk = pack("force-powers/memory-walk.json").system.tiers;
eq("Memory Walk", [16, 19, 20, 31].map(t => F.reachesFirst(walk, t)), [false, false, true, true]); eq("a power without results", F.reachesFirst([], 1), true);

// Deflect and Force Lightning.
const deflect = pack("skill-uses/use-the-force-deflect.json").system, block = pack("skill-uses/use-the-force-block.json").system, card = name => ({ power: { name } });
eq("what Deflect answers", [S.answersPower(deflect, card("Force Lightning")), S.answersPower(deflect, card("Force Grip")), S.answersPower(deflect, {}), S.answersPower(block, card("Force Lightning"))], [true, false, false, false]);
eq("what comes through", [D.comesThrough({ power: {} }), D.comesThrough({ power: { half: true } }), D.comesThrough({ power: {}, inArea: true, areaHit: false }), D.comesThrough({ when: ["autofire"], areaHit: true }), D.comesThrough({ when: ["autofire"] }), D.comesThrough({ when: [], areaHit: true })], [true, false, false, true, false, false]);

// The talisman: one defense of three, and only one talisman at a time.
const three = ["defense.reflex", "defense.fortitude", "defense.will"], says = e => [e.map(x => x.modifiers[0].target), [...new Set(e.map(x => x.takesPlaceOf))], [...new Set(e.map(x => `${x.modifiers[0].value} ${x.modifiers[0].type} ${x.cost} ${x.action}`))]];
eq("Force Talisman", says(pack("talents/force-item--force-talisman.json").system.effects), [three, ["Force Talisman"], ["1 force forcePoint fullRound"]]);
for ( const who of ["dathomiri-witch", "emperors-hand", "sorcerer-of-tund"] ) eq(who, says(pack(`npcs/${who}.json`).items.find(i => i.name === "Force Talisman").system.effects)[0], three);

// Primitive Block asks for the weapon Empower Weapon was used on.
eq("Primitive Block", pack("skill-uses/use-the-force-primitive-block.json").system.shownWhen, ["holdsMarked:empower weapon"]);
eq("Empower Weapon marks one", pack("talents/force-item--empower-weapon.json").system.effects.some(e => e.marksWeapon), true);

// The threshold as it stood when the power was used.
eq("steps since", [D.stepsSince(0, 1, SAGA.conditionTrack), D.stepsSince(0, 2, SAGA.conditionTrack), D.stepsSince(1, 1, SAGA.conditionTrack), D.stepsSince(2, 0, SAGA.conditionTrack), D.stepsSince(undefined, 3, SAGA.conditionTrack)], [1, 2, 0, 0, 0]);
console.log(`fixr3: ${n - bad} pass ${bad} fail`); process.exit(bad ? 1 : 0);
