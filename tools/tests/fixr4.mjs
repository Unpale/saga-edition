// Slots of a container and what lies in it, a belt sold filled, templates that make a thing illegal, poisons on weapons, a mine's own trigger, money of a cancelled project,
// what a grenade does to all in its area and the cloud it leaves: node tools/tests/fixr4.mjs "<system folder>"
import { pathToFileURL } from "node:url";
import { readFileSync } from "node:fs";
const hooks = {};
globalThis.Hooks = { on: (k, f) => (hooks[k] ??= []).push(f), once() {} };
globalThis.fromUuidSync = () => null;
globalThis.foundry = { utils: { escapeHTML: s => s, deepClone: o => structuredClone(o) }, abstract: { TypeDataModel: class {}, DataModel: class {} }, data: { fields: {}, operators: {} }, applications: { api: { ApplicationV2: class {}, HandlebarsApplicationMixin: c => c }, sheets: { ActorSheetV2: class {} } }, documents: {} };
globalThis.game = { combats: [], combat: null, time: { worldTime: 0 }, scenes: [], users: { activeGM: { isSelf: true } }, user: { isGM: true }, settings: { get: () => false }, i18n: { localize: k => k, format: k => k } };
globalThis.canvas = { scene: null };
globalThis.CONST = { REGION_VISIBILITY: { ALWAYS: 2 } };
globalThis.CONFIG = { queries: {} };
const sys = process.argv[2], load = f => import(pathToFileURL(`${sys}/module/${f}.mjs`));
const { SAGA } = await load("config"), C = await load("carry"), S = await load("stacks"), U = await load("upgrades"), P = await load("poison"), W = await load("workstation"), A = await load("area"), X = await load("explosives"), K = await load("clouds"), T = await load("triggers");
let pass = 0, fail = 0;
const eq = (n, a, b) => { if ( JSON.stringify(a) === JSON.stringify(b) ) pass++; else { fail++; console.log("FAIL", n, JSON.stringify(a), "want", JSON.stringify(b)); } };
const src = (dir, file) => JSON.parse(readFileSync(`${sys}/packs/_source/${dir}/${file}.json`, "utf8")), Z = SAGA.sizes;

// Containers, with the entries' own fields.
const thing = (id, weight, more = {}) => ({ id, name: more.name ?? id, type: more.type ?? "equipment", system: { quantity: 1, carry: "carried", container: "", ...more, weight } });
const own = (id, dir, file) => { const j = src(dir, file); return { id, name: j.name, type: j.type, system: { quantity: 1, carry: "carried", container: "", ...j.system } }; };
const ban = own("ban", "equipment", "bandolier"), belt = own("belt", "equipment", "utility-belt-standard");
const rifle = own("rifle", "weapons", "blaster-rifle"), knife = thing("knife", 1, { type: "weapon", size: "tiny" }), pad = thing("pad", 0.5), brick = thing("brick", 0.6);
const no = (box, item, all) => C.noRoomIn(box, item, all, Z)?.key ?? null, all = [ban, belt, rifle, knife, pad, brick];
eq("a bandolier: a tiny weapon and a light thing go in, a rifle and a heavier thing do not", [no(ban, knife, all), no(ban, pad, all), no(ban, rifle, all), no(ban, brick, all)], [null, null, "slot", "slot"]);
eq("a pouch: half a kilogram, whatever it is", [no(belt, pad, all), no(belt, brick, all), no(belt, knife, all)], [null, "slot", "slot"]);
eq("a bandolier has twelve slots", [no(ban, { ...pad, system: { ...pad.system, quantity: 12 } }, all), no(ban, { ...pad, system: { ...pad.system, quantity: 13 } }, all)], [null, "slots"]);
const sack = thing("sack", 1, { isContainer: true, capacity: 5 }), bag = thing("bag", 1, { isContainer: true, capacity: 10 }), lead = thing("lead", 5, { carry: "stowed", container: "bag" });
eq("what lies in a container counts for the outer one", [C.fullWeight(bag, [sack, bag, lead]), no(sack, bag, [sack, bag, lead]), no(sack, bag, [sack, bag])], [6, "full", null]);
const inSack = { ...bag, system: { ...bag.system, carry: "stowed", container: "sack" } };
eq("and what is put in the inner one, too", [no(inSack, thing("ore", 5), [sack, inSack]), no(inSack, thing("ore", 3), [sack, inSack])], ["full", null]);

// The belt sold filled.
const files = { "Ration Pack": "ration-pack", Medpac: "medpac", "Tool Kit": "tool-kit" }, goods = [];
const { readdirSync } = await import("node:fs");
for ( const f of readdirSync(`${sys}/packs/_source/equipment`) ) { const j = JSON.parse(readFileSync(`${sys}/packs/_source/equipment/${f}`, "utf8")); if ( belt.system.comesWith.some(c => c.name === j.name) ) goods.push(j); }
const un = S.unpacked(belt.system, goods), empty = src("equipment", "utility-belt-empty").system;
eq("a belt sold filled: ten things in it, what is left is the empty belt", [un.goods.reduce((n, g) => n + g.system.quantity, 0), un.weight, un.cost], [10, empty.weight, empty.cost]);
const inBelt = un.goods.map((g, i) => ({ ...g, id: `g${i}`, system: { ...g.system, container: "belt" } }));
eq("each of them goes back in, and nothing more", [no(belt, { ...inBelt[1], system: { ...inBelt[1].system, carry: "carried", container: "" } }, [belt, ...inBelt]), no(belt, pad, [belt, ...inBelt])], [null, "slots"]);
eq("nothing found: left as it is", S.unpacked(belt.system, []), null);

// Templates.
for ( const f of ["baragwin-weapon-template", "dashade-weapon-template", "iridonian-general-template-weapon"] ) eq(`${f}: illegal`, [...U.alteredHost("weapon", rifle.system, rifle.system, src("upgrades", f).system.alters).availability].includes("illegal"), true);
const tpl = src("upgrades", "baragwin-weapon-template").system, was = { ...rifle.system, availability: ["restricted"], licence: "held" };
eq("a licence held for it lapses, and comes back", (({ set, undo }) => [set["system.licence"], undo["system.licence"]])(U.hostChange(tpl, "weapon", was)), ["none", "held"]);
eq("a part that leaves the rating alone leaves the licence", U.hostChange({ alters: [] }, "weapon", was).set["system.licence"], undefined);
const helm = src("upgrades", "helmet-package").system;
eq("the helmet package: its own check and time", (({ dc, time }) => [dc, time])(U.fitNeed(helm, 4000)), [20, "1 hour"]);
eq("any other by its slots", U.fitNeed({ slots: 1 }).dc, U.installCheck(1).dc);

// Poison.
const held = (quantity, s) => ({ system: { carry: "held", quantity, damage: "1d6", ...s } });
eq("an injected poison: a grenade in hand, none left, one laid by", [P.takesPoison(held(1, { damageType: "slashing" })), P.takesPoison(held(0, { damageType: "slashing" }))], [true, false]);
eq("a contact poison: a club, a dagger, no blaster, no lightsaber, no blast", [P.takesContact(held(1, { damageType: "bludgeoning" })), P.takesContact(held(1, { damageType: "piercing" })), P.takesContact(held(1, { damageType: "energy" })), P.takesContact(held(1, { damageType: "slashing", lightsaber: true })), P.takesContact(held(1, { damageType: "slashing", area: "burst" }))], [true, true, false, false, false]);

// A mine's own trigger.
eq("a mine set on its own trigger: made, failed, failed badly", [X.setResult(10, src("mines", "antipersonnel-mine").system.ownDc, true), X.setResult(9, 10, true), X.setResult(-3, 10, true)], ["armed", "loose", "loose"]);

// A project called off after its check.
const p = { funds: [{ actor: "a", name: "A", amount: 1000 }], salvage: [], steps: [{ kind: "fit", price: 600, state: "todo", charged: 0, roll: { total: 5, dc: 20 } }, { kind: "fit", price: 100, state: "todo", charged: 0 }] };
eq("what was rolled for is spent, the rest goes back", [W.refunds(W.withRolled(p)).map(b => b.amount), W.refunds(p).map(b => b.amount)], [[400], [1000]]);
eq("work with no check to it costs nothing yet", W.refunds(W.withRolled({ ...p, steps: [{ ...p.steps[0], roll: { plain: true } }] })).map(b => b.amount), [1000]);

// An area attack that deals no damage.
const rows = [{ token: "1", cover: "none", hit: false }, { token: "2", cover: "total", hit: false }, { token: "3", cover: "cover", hit: true }], r = { total: 12, natural: 9, area: rows };
eq("it reaches all but those behind total cover, and nobody under 10", [T.reachedBy(r, { trigger: "attack" }).map(t => t.token), T.reachedBy({ ...r, total: 8 }, { trigger: "attack" }).length, T.reachedBy({ ...r, total: 8, natural: 20 }, { trigger: "attack" }).length], [["1", "3"], 0, 2]);
eq("with a hit asked for: those hit", T.reachedBy(r, { trigger: "landed" }).map(t => t.token), ["3"]);
const glue = src("weapons", "adhesive-grenade").system.effects[0];
eq("the adhesive grenade: three rounds, a Grapple check against it", [glue.trigger, glue.rollsGrapple, glue.duration, glue.rounds, glue.statuses], ["attack", true, "round", 3, ["immobilized"]]);
const net = src("weapons", "net").system.effects[0];
eq("a net that hits offers its hold", [net.trigger, net.holds, net.holdDc], ["landed", "grab", 15]);

// Smoke.
const smoke = src("weapons", "smoke-grenade");
eq("the smoke grenade: ten rounds of smoke", K.cloudFrom(smoke, 100), { kind: "smoke", hazard: "Smoke", end: 160 });
eq("a frag grenade leaves none", K.cloudFrom(src("weapons", "frag-grenade"), 100), null);
eq("over in its time; one with no end stays", [K.cloudOver({ end: 160 }, 159), K.cloudOver({ end: 160 }, 160), K.cloudOver({ end: null }, 1e9)], [false, true, false]);
const fumes = K.hazardInCloud(src("hazards", "smoke").system);
eq("its hazard strikes once a turn and leaves no concealment on the creature", [fumes.recurs, fumes.riders.length, fumes.attack, fumes.damage, fumes.steps], ["once", 0, 4, "1d6", -1]);
K.registerClouds();
const gone = [], region = (id, end) => ({ id, flags: { "saga-edition": { cloud: { hazard: "Smoke", end } } } }), other = { id: "other", flags: {} };
game.scenes = [{ regions: [region("old", -1), region("new", 1e9), other], deleteEmbeddedDocuments: (t, ids) => gone.push(...ids) }];
for ( const f of hooks.updateWorldTime ?? [] ) f();
eq("the clock takes away only a cloud whose time is up", gone, ["old"]);

console.log(fail ? `${pass} pass, ${fail} FAIL` : `${pass} pass, all passed`);
