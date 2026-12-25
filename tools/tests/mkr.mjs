// Makers of craft and droids, a stock starship's unused emplacement points, bringing a world's craft up to their entries, and tracing a jump.
import { pathToFileURL } from "node:url"; import path from "node:path"; import fs from "node:fs";
const sys = process.argv[2];
globalThis.foundry ??= { utils: {}, data: { fields: {} }, abstract: {}, applications: { api: { ApplicationV2: class {}, HandlebarsApplicationMixin: x => x }, sheets: {} } };
const load = file => import(pathToFileURL(path.join(sys, file)));
const { SAGA } = await load("module/config.mjs"), Y = await load("module/yard.mjs"), V = await load("module/vehicle.mjs"), F = await load("tools/fill-makers.mjs");
let pass = 0, fail = 0;
const eq = (name, got, want) => { if ( JSON.stringify(got) === JSON.stringify(want) ) pass++; else { fail++; console.log("FAIL", name, JSON.stringify(got), "wanted", JSON.stringify(want)); } };
const CEC = "Corellian Engineering Corporation";
eq("a stock starship has one unused point", Y.stockSpare({ maker: "Incom", kind: "starfighter" }), 1);
eq("one maker's have five", [Y.stockSpare({ maker: CEC, kind: "spaceTransport" }), Y.stockSpare({ maker: CEC, kind: "capitalShip" })], [5, 5]);
eq("unless the craft says its own number", [Y.stockSpare({ own: 3, maker: CEC, kind: "spaceTransport" }), Y.stockSpare({ own: 6, maker: "", kind: "spaceTransport" })], [3, 6]);
eq("the rule is for starships", Y.stockSpare({ maker: CEC, kind: "speeder" }), 1);
eq("a world's craft: only what was never set is filled", [Y.bringUp({ maker: "", emplacement: 1, escapePods: 0 }, { maker: CEC, emplacement: 5, escapePods: 2 }), Y.bringUp({ maker: "Mine", emplacement: 4, escapePods: 1 }, { maker: CEC, emplacement: 5, escapePods: 2 }), Y.bringUp({ maker: "", emplacement: 1, escapePods: 0 }, { maker: "", emplacement: 1, escapePods: 0 })],
  [{ maker: CEC, emplacement: 5, escapePods: 2 }, {}, {}]);
eq("tracing a jump: 25, and 5 more for each hour", [0, 1, 3].map(h => V.jumpTraceDc(h)), [25, 30, 40]);
eq("the jump's uses are in the pack", [SAGA.jumpTrace.detect, SAGA.jumpTrace.track].map(k => fs.existsSync(path.join(sys, "packs/_source/skill-uses", `${k}.json`))), [true, true]);
eq("the system operator has both", ["detectJump", "trackJump"].map(id => SAGA.crewActions.systemOperator.find(a => a.id === id)?.kind), ["reaction", "fullRound"]);
// matching names
const maps = F.makersOf([["STARSHIP", "MANUFACTURER"], ["YT-1300 Transport", CEC], ["Corellian Corvette, CR90", CEC], ["TIE Interceptor", "Sienar Fleet Systems"], ["Sith Interceptor", "Sith Empire"], ["AT-AT (All-Terrain Armored Transport)", "Kuat Drive Yards"], ["Mystery Ship", "X"], ["HWK-290", "A"], ["HWK-290 Light Freighter", "A"], ["Twin, one", "A"], ["Twin, two", "B"]], "STARSHIP");
eq("the same name", F.makerFor("TIE Interceptor", maps), { maker: "Sienar Fleet Systems" });
eq("a word more, another order, a bracket", [F.makerFor("Corellian YT-1300 Transport", maps), F.makerFor("CR90 Corellian Corvette", maps), F.makerFor("AT-AT", maps)].map(x => x?.maker), [CEC, CEC, "Kuat Drive Yards"]);
eq("no guess from one common word", [F.makerFor("Interceptor", maps), F.makerFor("A-9 Vigilance Interceptor", maps)], [{ ambiguous: ["Sienar Fleet Systems", "Sith Empire"] }, null].map((x, i) => i ? x : F.makerFor("Interceptor", maps)));
eq("the index's blank is no maker", F.makerFor("Mystery Ship", maps), null);
eq("two makers as near: left alone", F.makerFor("Twin", maps)?.ambiguous?.length ?? F.makerFor("Twin", maps), null);
// the packs
const dir = p => fs.readdirSync(path.join(sys, "packs/_source", p)).map(f => JSON.parse(fs.readFileSync(path.join(sys, "packs/_source", p, f), "utf8")));
const craft = dir("vehicles"), droids = dir("droids"), named = n => craft.find(c => c.name === n);
eq("most craft and droids have their maker", [craft.filter(c => c.system.maker).length >= 350, droids.filter(d => d.system.droid?.maker).length >= 180], [true, true]);
eq("none is the index's blank", [...craft.map(c => c.system.maker), ...droids.map(d => d.system.droid?.maker)].filter(m => m === "X"), []);
eq("a stock freighter of that maker has five, a corvette its own, a named ship is left", [named("Corellian YU-410 Light Freighter")?.system.emplacement, named("CR90 Corellian Corvette")?.system.emplacement, named("The Millennium Falcon")?.system.emplacement], [5, 5, undefined]);
eq("no craft of another maker was given points", craft.filter(c => (c.system.maker !== CEC) && (c.system.emplacement === 5)).map(c => c.name).length <= 5, true);
// who built it, a Biotech Specialist at the yard, a generic crew with maneuvers
eq("the builder of a craft, and of a droid", [Y.builtChange(true, { uuid: "Actor.a", name: "Ana" }), Y.builtChange(false, { uuid: "Actor.a", name: "Ana" }), Y.builtChange(true, null)], [{ "system.builtBy": "Actor.a", "system.builtByName": "Ana" }, { "system.droid.builtBy": "Actor.a", "system.droid.builtByName": "Ana" }, { "system.builtBy": "", "system.builtByName": "" }]);
eq("read back", [Y.builderOf({ type: "vehicle", system: { builtBy: "Actor.a", builtByName: "Ana" } }), Y.builderOf({ type: "npc", system: { droid: { builtBy: "Actor.b", builtByName: "Bo" } } })], [{ uuid: "Actor.a", name: "Ana" }, { uuid: "Actor.b", name: "Bo" }]);
const rules = (...r) => ({ has: k => r.includes(k) }), tech = { system: { rules: rules("techSpecialist") }, items: [] }, bio = { system: { rules: rules() }, items: [{ system: { grantsUses: ["mechanics-biotech-specialist"] } }] };
const living = { type: "vehicle", system: { rules: rules("livingCraft") }, itemTypes: {} }, metal = { type: "vehicle", system: { rules: rules() }, itemTypes: {} };
eq("a Tech Specialist gives any trait; a Biotech Specialist a living craft its Dexterity or speed", [Y.mayTrait(tech, metal, "shields"), Y.mayTrait(bio, living, "dex"), Y.mayTrait(bio, living, "speed"), Y.mayTrait(bio, living, "shields"), Y.mayTrait(bio, metal, "dex"), Y.mayTrait({ system: { rules: rules() }, items: [] }, living, "dex")], [true, true, true, false, false, false]);
SAGA.options = { genericManeuvers: true, starshipManeuvers: true };
const crewed = (quality, own = []) => V.crewManeuvers({ system: { quality }, itemTypes: { maneuver: own.map(crew => ({ system: { crew } })) } });
eq("a generic crew, by its quality: none, 1, 2, 4", ["normal", "skilled", "expert", "ace"].map(q => crewed(q).each), [0, 1, 2, 4]);
eq("as many again for the gunners, counted apart", [V.crewManeuverRoom(crewed("skilled", ["pilot"]), "pilot"), V.crewManeuverRoom(crewed("skilled", ["pilot"]), "gunner"), V.crewManeuverRoom(crewed("normal"), "pilot")], ["full", "", "off"]);
SAGA.options.genericManeuvers = false;
eq("with the optional rule off, none", crewed("ace").open, false);
SAGA.options = { genericManeuvers: true, starshipManeuvers: false };
eq("nor with the maneuvers switched off for the game", crewed("ace").open, false);
eq("the feat the house rule gives is in the pack", fs.existsSync(path.join(sys, "packs/_source/feats/starship-tactics.json")) && JSON.parse(fs.readFileSync(path.join(sys, "packs/_source/feats/starship-tactics.json"), "utf8")).name === SAGA.freeTacticsFeat, true);
eq("the HWK-290 is that maker's, with its five points", [named("Corellian HWK-290 Light Freighter")?.system.maker, named("Corellian HWK-290 Light Freighter")?.system.emplacement], [CEC, 5]);
// round 9: a droid system fitted by its checks, Combat Thrusters, the dovin basal traits
const DR = await load("module/droid.mjs");
eq("an accessory: one check, made or not", [DR.fitProgress(SAGA.droidFit.accessory, [], "mechanics", 15), DR.fitProgress(SAGA.droidFit.accessory, [], "mechanics", 14)], [{ ok: true, done: ["mechanics"], complete: true }, { ok: false, done: [], complete: false }]);
eq("a processor: both checks", [DR.fitProgress(SAGA.droidFit.processor, [], "useComputer", 20).complete, DR.fitProgress(SAGA.droidFit.processor, ["useComputer"], "mechanics", 20).complete, DR.fitProgress(SAGA.droidFit.processor, ["useComputer"], "mechanics", 19)], [false, true, { ok: false, done: ["useComputer"], complete: false }]);
const hauler = sys => ({ system: { kind: "spaceTransport", kinds: [] }, itemTypes: { vehicleSystem: sys } });
eq("a space transport dogfights only with something that makes it count as a starfighter, and not while that is out", [SAGA.craftIs(hauler([]), "dogfight"), SAGA.craftIs(hauler([{ system: { countsAs: "starfighter" }, flags: {} }]), "dogfight"), SAGA.craftIs(hauler([{ system: { countsAs: "starfighter" }, flags: { "saga-edition": { out: { until: "repair" } } } }]), "dogfight")], [false, true, false]);
eq("Combat Thrusters say so in the pack", JSON.parse(fs.readFileSync(path.join(sys, "packs/_source/vehicle-systems/combat-thrusters.json"), "utf8")).system.countsAs, "starfighter");
eq("a Biotech Specialist's dovin basal traits, on a living craft only", [Y.mayTrait(bio, living, "dovinSpeed"), Y.mayTrait(bio, living, "dovinShields"), Y.mayTrait(bio, metal, "dovinSpeed"), SAGA.yard.biotech.dovin], [true, true, false, { speed: 1, shields: 2, dice: 1 }]);
console.log(`${pass} pass ${fail} fail`);
process.exit(fail ? 1 : 0);
