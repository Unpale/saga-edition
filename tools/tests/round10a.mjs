// Round 10 (A): a rage rules out three skills, a Krath weapon wielded, biotech that takes training, the Baktoid use's action.
// node tools/tests/round10a.mjs "<system folder>"
import fs from "node:fs"; import path from "node:path"; import { pathToFileURL } from "node:url";
const sys = process.argv[2];
globalThis.foundry = { utils: {}, data: { fields: {} }, abstract: {}, applications: { api: { ApplicationV2: class {} } } }; globalThis.Hooks = { on() {}, once() {} };
const M = await import(pathToFileURL(sys + "/module/modifiers.mjs")), U = await import(pathToFileURL(sys + "/module/upgrades.mjs")), B = await import(pathToFileURL(sys + "/module/biotech.mjs"));
const { SAGA } = await import(pathToFileURL(sys + "/module/config.mjs"));
let pass = 0, fail = 0;
const eq = (n, a, b) => { if ( JSON.stringify(a) === JSON.stringify(b) ) pass++; else { fail++; console.log("FAIL", n, JSON.stringify(a), "want", JSON.stringify(b)); } };
const src = f => JSON.parse(fs.readFileSync(path.join(sys, "packs/_source", f), "utf8"));
const item = (name, modifiers, more = {}) => ({ name, id: name, system: { modifiers, ...more } });
// An effect on the character, as effectSources gives it: its name, the item it is of, its lines.
const effect = (of, def) => ({ name: `${of}: ${def.label}`, of, system: { modifiers: def.modifiers } });
const SKILLS = ["mechanics", "stealth", "useTheForce"], bars = (r, tags) => SKILLS.map(k => !!M.barredBy(r.reminders, k, tags));

// The rages of the packs each rule out exactly Mechanics, Stealth and Use the Force.
const rageLines = list => (list ?? []).filter(m => (m.kind === "barred") && (m.type === "rage")).map(m => m.target);
const three = SKILLS.map(k => `skill.${k}`);
for ( const f of ["species/wookiee.json", "species/chistori.json", "species/mantellian-savrip.json", "species/rakata.json", "talents/dark-side-devotee--channel-anger.json"] )
  eq(`${f} bars three`, src(f).system.effects.filter(e => (e.statuses ?? []).includes("raging")).map(e => rageLines(e.modifiers)), [three]);
const dark = src("force-powers/dark-rage.json");
eq("Dark Rage at each result and its Force Point version", dark.system.effects.map(e => rageLines(e.modifiers)), [three, three, three, three]);
eq("Unleashed Dark Rage, Tempest", [rageLines(src("unleashed/unleashed-dark-rage.json").system.effects[0].modifiers), rageLines(src("hazards/tempest.json").system.modifiers)], [three, three]);
eq("rages whose rule has no bar", ["abilities/rage.json", "abilities/maternal-rage.json", "abilities/mutant-rage.json"].map(f => src(f).system.effects.flatMap(e => rageLines(e.modifiers)).length), [0, 0, 0]);
eq("no effect text says it again", [...["species/wookiee.json", "species/chistori.json", "species/mantellian-savrip.json", "species/rakata.json", "talents/dark-side-devotee--channel-anger.json", "force-powers/dark-rage.json"].flatMap(f => src(f).system.effects.map(e => e.text)), src("hazards/tempest.json").system.effect].filter(t => /patien/i.test(t)), []);
for ( const dir of ["npcs", "droids"] ) for ( const f of fs.readdirSync(path.join(sys, "packs/_source", dir)) ) for ( const it of src(`${dir}/${f}`).items ?? [] ) {
  if ( (it.type === "forcePower") && (it.name === "Dark Rage") && !it.system.effects.every(e => rageLines(e.modifiers).length === 3) ) eq(`${f} Dark Rage`, false, true);
  if ( (it.type === "species") && (it.name === "Wookiee") && !it.system.effects.some(e => rageLines(e.modifiers).length === 3) ) eq(`${f} Wookiee`, false, true);
}

// In play: nothing barred before the rage; the three once it is on; the check that starts Dark Rage never by its own rage.
const wook = src("species/wookiee.json");
let r = M.collectModifiers([item("Wookiee", wook.system.modifiers)], () => 0, { states: new Set() });
eq("not raging", bars(r), [false, false, false]);
r = M.collectModifiers([effect("Wookiee", wook.system.effects[0])], () => 0, { states: new Set(["raging"]) });
eq("raging", [...bars(r), !!M.barredBy(r.reminders, "perception"), !!M.barredBy(r.reminders, "acrobatics")], [true, true, true, false, false]);
eq("said to be the rage's", M.barredBy(r.reminders, "stealth")?.source, "Wookiee: Rage");
eq("nothing of it on the roll", [M.rollModifiers(r.reminders, ["skill.stealth", "skill.all"], "", {}).bonus, M.rollOptions(r.reminders, ["skill.stealth", "skill.all"], "", {}).notes.length], [0, 0]);
const darkOn = effect("Dark Rage", dark.system.effects[1]);
r = M.collectModifiers([darkOn], () => 0, { states: new Set(["under:dark rage"]) });
eq("Dark Rage bars", bars(r), [true, true, true]);
eq("its own check is not barred by it", [!!M.barredBy(r.reminders, "useTheForce", ["Dark Rage", "force power", "darkSide"]), !!M.barredBy(r.reminders, "useTheForce", ["Force Lightning", "force power"])], [false, true]);
// Improved Dark Rage lifts Dark Rage's bar from its own field, and no other rage's.
const improved = src("force-lore/improved-dark-rage.json");
eq("the technique's field", improved.system.modifiers.map(m => [m.kind, m.target, m.type, m.under]), [["unbarred", "skill.all", "rage", ["Dark Rage", "Unleashed Dark Rage"]]]);
r = M.collectModifiers([darkOn, item("Improved Dark Rage", improved.system.modifiers)], () => 0, { states: new Set(["under:dark rage"]) });
eq("lifted for Dark Rage", bars(r), [false, false, false]);
r = M.collectModifiers([darkOn, effect("Wookiee", wook.system.effects[0]), item("Improved Dark Rage", improved.system.modifiers)], () => 0, { states: new Set(["under:dark rage", "under:wookiee", "raging"]) });
eq("not for another rage", [...bars(r), M.barredBy(r.reminders, "stealth")?.source], [true, true, true, "Wookiee: Rage"]);
r = M.collectModifiers([effect("Wookiee", wook.system.effects[0]), item("Improved Dark Rage", improved.system.modifiers)], () => 0, { states: new Set(["under:wookiee", "raging"]) });
eq("nor without Dark Rage", bars(r), [true, true, true]);
// Surprised, the technique lets its owner into the surprise round for Dark Rage alone: the effect's own list.
eq("in the surprise round for one thing", improved.system.effects.filter(e => e.actsSurprised).map(e => [e.trigger, e.actsOnlyFor]), [["surprised", ["Dark Rage"]]]);
// A bar that is no rage's is nobody's to lift.
r = M.collectModifiers([item("Honest", [{ target: "skill.stealth", kind: "barred" }]), darkOn, item("Improved Dark Rage", improved.system.modifiers)], () => 0, { states: new Set(["under:dark rage"]) });
eq("another bar stays", [!!M.barredBy(r.reminders, "stealth"), M.barredBy(r.reminders, "stealth")?.source, !!M.barredBy(r.reminders, "mechanics")], [true, "Honest", false]);
// Focused Rage: the three skills at -5 while raging.
const focused = src("feats/focused-rage.json");
r = M.collectModifiers([effect("Wookiee", wook.system.effects[0]), item("Focused Rage", focused.system.modifiers)], () => 0, { states: new Set(["raging"]) });
eq("Focused Rage", [...bars(r), ...SKILLS.map(k => r.totals[`skill.${k}`]), r.totals["skill.perception"] ?? 0], [false, false, false, -5, -5, -5, 0]);
r = M.collectModifiers([item("Focused Rage", focused.system.modifiers)], () => 0, { states: new Set() });
eq("... and nothing of it out of a rage", [r.totals["skill.stealth"] ?? 0, r.reminders.length], [0, 0]);
eq("the kind is known", SAGA.modifierKinds.includes("unbarred"), true);

// A Krath weapon counts while it is in hand; Krath armor while worn.
const krath = src("upgrades/krath-general-template-weapon.json"), plate = src("upgrades/krath-general-template-armor.json");
eq("the weapon's field", krath.system.modifiers.filter(m => m.target === "darkSide.counts").map(m => m.holding), [["@host"]]);
const bearer = (carry, equipped) => { const items = [{ id: "w", type: "weapon", name: "Sword", system: { carry, size: "medium" } }, { id: "a", type: "armor", name: "Plate", system: { equipped } },
  { id: "u1", name: krath.name, type: "upgrade", system: { ...krath.system, fittedTo: "w" } }, { id: "u2", name: plate.name, type: "upgrade", system: { ...plate.system, fittedTo: "a" } }];
  return { items: { get: id => items.find(i => i.id === id) }, itemTypes: { upgrade: items.filter(i => i.type === "upgrade") } }; };
const counts = (carry, equipped) => M.collectModifiers(U.upgradeSources(bearer(carry, equipped), host => (host.type === "armor") ? !!host.system.equipped : !["stowed", "dropped"].includes(host.system.carry)), () => 0, { states: new Set() }).totals["darkSide.counts"] ?? 0;
eq("held, carried, stowed; armor worn or not", [counts("held", false), counts("carried", false), counts("stowed", false), counts("carried", true), counts("held", true)], [1, 0, 0, 1, 1]);

// Biotech that takes training.
eq("no item of the packs carries the tag", fs.readdirSync(path.join(sys, "packs/_source")).flatMap(d => fs.readdirSync(path.join(sys, "packs/_source", d)).filter(f => f.endsWith(".json")).flatMap(f => { const j = src(`${d}/${f}`); return [j, ...(j.items ?? [])].filter(i => ["weapon", "armor", "equipment"].includes(i.type) && [...(i.system?.tags ?? [])].some(t => String(t).toLowerCase() === "biotech training")).map(i => `${f}:${i.name}`); })), []);
const at = ["species/yuuzhan-vong.json", "feats/biotech-specialist.json", "feats/biotech-surgery.json", "feats/returning-bug.json", "talents/shaper--biotech-mastery.json", "talents/shaper--expedient-mending.json", "talents/shaper--expert-shaper.json", "talents/shaper--master-mender.json", "talents/shaper--skilled-implanter.json",
  "talents/yuuzhan-vong-biotech--biotech-adept.json", "talents/yuuzhan-vong-biotech--bugbite.json", "talents/yuuzhan-vong-biotech--curved-throw.json", "talents/yuuzhan-vong-biotech--surprising-weapons.json", "talents/yuuzhan-vong-biotech--veiled-biotech.json"];
eq("who is at home with it", at.filter(f => !src(f).system.rules.includes("biotechAdept")), []);
eq("nobody else", ["feats/surgical-expertise.json", "talents/medical-secrets--personal-physician.json", "species/wookiee.json"].filter(f => (src(f).system.rules ?? []).includes("biotechAdept")), []);
eq("the Yuuzhan Vong have no +5 beside it", src("species/yuuzhan-vong.json").system.modifiers.filter(m => [...(m.weaponNames ?? [])].includes("biotech training")), []);
eq("the rule and the core line", [SAGA.rules.includes("biotechAdept"), SAGA.coreRules.filter(c => c.spares === "biotechAdept").map(c => c.modifiers.map(m => [m.target, m.value, m.weaponNames])), B.biotechPenalty()], [true, [[["attack.all", -5, ["biotech training"]]]], -5]);
const kit = (more = {}, tags = ["biotech", "biotech training"]) => ({ name: "Shaper Kit", type: "equipment", system: { tags, carry: "carried", modifiers: [], ...more } });
const used = (things, o) => B.deviceInUse(things, o)?.name ?? null;
const check = { targets: ["skill.treatInjury", "skill.all"] };
eq("needed by the use", [used([kit()], { ...check, needs: ["Shaper Kit"] }), used([kit()], { ...check, needs: ["Medpac | Shaper Kit"] }), used([kit({ servesAs: ["Medical Kit"] })], { ...check, needs: ["Medical Kit"] }), used([kit()], { ...check, needs: ["Medical Kit"] }), used([kit()], check)], ["Shaper Kit", "Shaper Kit", "Shaper Kit", null, null]);
eq("its own bonus on the roll", [used([kit({ modifiers: [{ target: "skill.treatInjury", value: 2, type: "equipment" }] })], check), used([kit({ modifiers: [{ target: "skill.mechanics", value: 2 }] })], check),
  used([kit({ modifiers: [{ target: "skill.treatInjury", value: 2, skillUse: "treat-injury-first-aid" }] })], { ...check, useKey: "treat-injury-surgery" }), used([kit({ modifiers: [{ target: "skill.treatInjury", value: 2, skillUse: "treat-injury-first-aid" }] })], { ...check, useKey: "treat-injury-first-aid" })], ["Shaper Kit", null, null, "Shaper Kit"]);
eq("an option of it, taken or not", [used([kit({ modifiers: [{ target: "skill.treatInjury", value: 2, condition: "on a Yuuzhan Vong" }] })], check), used([kit({ modifiers: [{ target: "skill.treatInjury", value: 2, condition: "on a Yuuzhan Vong" }] })], { ...check, sources: ["Shaper Kit"] })], [null, "Shaper Kit"]);
eq("not the unmarked, the stowed, the broken", [used([kit({}, ["biotech"])], { ...check, needs: ["Shaper Kit"] }), used([kit({ carry: "stowed" })], { ...check, needs: ["Shaper Kit"] }), used([kit({ broken: true })], { ...check, needs: ["Shaper Kit"] }), used([{ ...kit(), type: "talent" }], { ...check, needs: ["Shaper Kit"] })], [null, null, null, null]);
globalThis.game = { i18n: { format: (k, d) => `${k}:${d.name}` } };
const who = rules => ({ items: [kit()], system: { rules: new Set(rules) } });
eq("the line on the roll", [B.unfamiliarLine(who([]), { ...check, needs: ["Shaper Kit"] }), B.unfamiliarLine(who(["biotechAdept"]), { ...check, needs: ["Shaper Kit"] }), B.unfamiliarLine(who([]), check)], [[{ value: -5, label: "SAGA.Core.biotechWith:Shaper Kit" }], [], []]);
delete globalThis.game;

// Confusing a Baktoid droid: a standard action, in the use's own field.
const confuse = src("skill-uses/persuasion-confuse-droid.json");
eq("Confuse a Droid", [confuse.system.action, /names no action/.test(confuse.system.description)], ["standard", false]);

console.log(`${pass} pass ${fail} fail`);
process.exit(fail ? 1 : 0);
