// Round 10 (B): a tether's actions, squares a round and load; what changing a craft's firing mode costs; the checks that notice a space mine;
// a burst with a weapon whose own burst is for close range. Run: node tools/tests/round10b.mjs <system folder>
import { pathToFileURL } from "node:url"; import path from "node:path"; import fs from "node:fs";
const sys = process.argv[2] ?? ".";
globalThis.foundry ??= { utils: { escapeHTML: s => s, deepClone: o => structuredClone(o) }, abstract: {}, data: { fields: {} }, applications: { api: {} } };
globalThis.Hooks ??= { on() {}, once() {}, callAll() {} };
globalThis.game ??= { i18n: { localize: k => k, format: k => k, has: () => false } };
const at = f => import(pathToFileURL(path.join(sys, f)));
const read = f => JSON.parse(fs.readFileSync(path.join(sys, "packs/_source", f + ".json"), "utf8"));
let bad = 0, n = 0; const eq = (name, got, want) => { n++; if ( JSON.stringify(got) !== JSON.stringify(want) ) { bad++; console.log("FAIL", name, JSON.stringify(got), "wanted", JSON.stringify(want)); } };

const { SAGA } = await at("module/config.mjs"), T = await at("module/tether.mjs"), TU = await at("module/turn.mjs"), SP = await at("module/specials.mjs"), X = await at("module/explosives.mjs"), N = await at("tools/authoring/vehicle-note-fields.mjs");

// A tether: the dart is the weapon fired, the ride is movement.
eq("firing is a standard action, riding a move action", [SAGA.tether.fire, SAGA.tether.ride], ["standard", "move"]);
eq("the whole of the line's speed, out of a fight", T.rideLeft(12, { fight: "a", round: 1, n: 12 }, null), 12);
eq("nothing ridden yet this round", [T.rideLeft(12, null, { id: "a", round: 1 }), T.rideLeft(12, { fight: "a", round: 1, n: 12 }, { id: "a", round: 2 }), T.rideLeft(12, { fight: "b", round: 1, n: 12 }, { id: "a", round: 1 })], [12, 12, 12]);
eq("what is left of the round's squares", [T.rideLeft(12, { fight: "a", round: 1, n: 5 }, { id: "a", round: 1 }), T.rideLeft(12, { fight: "a", round: 1, n: 12 }, { id: "a", round: 1 })], [7, 0]);
eq("more carried than the line lifts", [T.tooHeavy(720, 721), T.tooHeavy(720, 720), T.tooHeavy(0, 5000)], [true, false, false]);
eq("the compendium's lines", ["ascension-gun", "heavy-variable-blaster"].map(f => { const e = read("weapons/" + f).system.effects.find(x => x.tether > 0); return [e.action, e.tether, e.tetherSpeed, e.tetherRopes, e.tetherLifts ?? 0]; }), [["standard", 30, 12, 2, 720], ["standard", 30, 12, 2, 720]]);
// (The turn: a standard action is there once; a move action may be had for the standard one.)
{ const fresh = TU.freshActions(), fired = TU.spendAction(fresh, "standard").pool;
  eq("the dart, then no second one", [TU.spendAction(fresh, "standard").ok, TU.spendAction(fired, "standard").ok], [true, false]);
  eq("a ride after it, and none after two moves", [TU.spendAction(fired, "move").ok, TU.spendAction(TU.spendAction(fresh, "move", 2).pool, "move").ok], [true, false]); }

// A craft's firing mode.
eq("no action given: the key costs nothing", [SP.modeCost({ firingMode: true, firingAction: "", firingTimes: 1 }), SP.modeCost({ firingMode: false, firingAction: "fullRound", firingTimes: 2 }), SP.modeStep(null)], [null, null, { pay: null, n: 0, changed: true }]);
const two = SP.modeCost({ firingMode: true, firingAction: "fullRound", firingTimes: 2 });
eq("two full-round actions", two, { kind: "fullRound", times: 2 });
eq("the first of them: not yet changed", SP.modeStep(two, 0), { pay: { kind: "fullRound", times: 1 }, n: 1, changed: false });
eq("the second: changed", SP.modeStep(two, 1), { pay: { kind: "fullRound", times: 1 }, n: 2, changed: true });
eq("actions that fit in one turn are paid together", [SP.modeStep({ kind: "move", times: 2 }), SP.modeStep({ kind: "swift", times: 1 }), SP.modeStep({ kind: "standard", times: 2 })], [{ pay: { kind: "move", times: 2 }, n: 2, changed: true }, { pay: { kind: "swift", times: 1 }, n: 1, changed: true }, { pay: { kind: "standard", times: 1 }, n: 1, changed: false }]);
eq("one turn's work in a round, where no character pays", [SP.modeWorked({ n: 1, fight: "a", round: 3 }, { id: "a", round: 3 }), SP.modeWorked({ n: 1, fight: "a", round: 3 }, { id: "a", round: 4 }), SP.modeWorked(null, { id: "a", round: 3 }), SP.modeWorked({ n: 1, fight: "", round: 0 }, null)], [true, false, false, false]);
{ const m = read("vehicles/mptl-2a-mobile-proton-torpedo-launcher").system, a = read("vehicles/av-7-antivehicle-cannon").system;
  eq("the MPTL-2a: two full-round actions; the AV-7: none given", [[m.firingMode, m.firingAction, m.firingTimes], [a.firingMode, a.firingAction ?? "", SP.modeCost({ ...a, firingAction: a.firingAction ?? "" })]], [[true, "fullRound", 2], [true, "", null]]);
  const all = fs.readdirSync(path.join(sys, "packs/_source/vehicles")).filter(f => f.endsWith(".json") && (f !== "pack.json")).map(f => JSON.parse(fs.readFileSync(path.join(sys, "packs/_source/vehicles", f), "utf8"))).filter(j => j.system?.firingMode);
  eq("the craft with a firing mode", all.map(j => [j.name, j.system.firingAction ?? ""]).sort(), [["AV-7 Antivehicle Cannon", ""], ["MPTL-2a Mobile Proton Torpedo Launcher", "fullRound"]]);
  // (The generator gives it again: a craft made anew from its block keeps the cost.)
  const j = { name: "MPTL-2a Mobile Proton Torpedo Launcher", system: { notes: "<p>Moves also: Immobile (Firing Mode).</p>", stations: [] }, items: [] }; N.noteFields(j, { SAGA, find: () => null });
  const k = { name: "AV-7 Antivehicle Cannon", system: { notes: "<p>Moves also: Immobile (Firing Mode).</p>", stations: [] }, items: [] }; N.noteFields(k, { SAGA, find: () => null });
  eq("from the generator", [[j.system.firingMode, j.system.firingAction, j.system.firingTimes], [k.system.firingMode, k.system.firingAction ?? ""]], [[true, "fullRound", 2], [true, ""]]); }

// A space mine: found at 10 + its Stealth of +5, by the pilot's Perception and the system operator's Use Computer.
for ( const f of ["space-mine", "space-mine-heavy", "space-mine-advanced"] ) { const h = read("mines/" + f).system;
  eq(`${f}: both checks, where the craft has both officers`, X.noticeChecks(h.skills, ["pilot", "gunner", "systemOperator"]), [{ index: 0, skill: "perception", dc: 15, role: "pilot" }, { index: 1, skill: "useComputer", dc: 15, role: "systemOperator" }]);
  eq(`${f}: a fighter has its pilot's alone`, X.noticeChecks(h.skills, ["pilot"]), [{ index: 0, skill: "perception", dc: 15, role: "pilot" }]);
  eq(`${f}: set off by command as a standard action; for ships only`, [h.commandAction, h.reactsTo], ["standard", ["vehicle"]]); }
eq("a check that keeps nothing from happening is not one of them; no station named is the pilot's", X.noticeChecks([{ skill: "pilot", dc: 32 }, { skill: "perception", dc: 20, avoids: true }], ["pilot"]), [{ index: 1, skill: "perception", dc: 20, role: "pilot" }]);
eq("known to the side that laid it, and to the players once shown", [X.mineKnown({ seen: false }, -1, -1, 1), X.mineKnown({ seen: false }, 1, -1, 1), X.mineKnown({ seen: true }, 1, -1, 1), X.mineKnown({ seen: true }, -1, 1, 1), X.mineKnown({ seen: false }, 1, null, 1)], [true, false, true, false, false]);
eq("a mine that tells friend from foe passes its own side by", [X.reactsTo({ reactsTo: ["vehicle"], sparesSetter: true }, { kind: "vehicle", side: 1, setterSide: 1 }), X.reactsTo({ reactsTo: ["vehicle"], sparesSetter: true }, { kind: "vehicle", side: -1, setterSide: 1 })], [false, true]);

// A burst with a weapon whose own burst is for close range.
{ const w = read("vehicles/a519-invader-close-support-starfighter").items.find(i => i.system.burstOwn?.bands > 0).system;
  eq("the A519's cannons", w.burstOwn, { bands: 2, attack: -5, dice: 2, trained: -2, farPlain: true });
  eq("anyone, at point-blank and short: -5 and two dice", [SP.ownBurst(w, 0), SP.ownBurst(w, 1)], [{ attack: -5, dice: 2 }, { attack: -5, dice: 2 }]);
  eq("with the feat: -2", SP.ownBurst(w, 1, true), { attack: -2, dice: 2 });
  eq("farther, the weapon has no burst of its own, and the feat's adds no dice", [SP.ownBurst(w, 2, true), SP.burstPlain(w, 0), SP.burstPlain(w, 1), SP.burstPlain(w, 2), SP.burstPlain(w, 3)], [null, false, false, true, true]);
  eq("a weapon without the field, or without a burst of its own", [SP.burstPlain({ burstOwn: { bands: 2 } }, 3), SP.burstPlain({ burstOwn: { bands: 0, farPlain: true } }, 3), SP.burstPlain({}, 3)], [false, false, false]); }
console.log(`${n - bad} pass ${bad} fail`); process.exit(bad ? 1 : 0);
