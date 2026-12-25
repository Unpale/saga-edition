// What the sweep after the play-test fixes added: node tools/tests/sweep.mjs "<system folder>"
import fs from "node:fs";
import { pathToFileURL } from "node:url";
globalThis.foundry = { utils: { escapeHTML: s => s }, applications: { api: { ApplicationV2: class {} } } }; globalThis.game = { i18n: { localize: key => key, format: key => key } };
const sys = process.argv[2];
const load = name => import(pathToFileURL(`${sys}/module/${name}.mjs`));
const src = path => JSON.parse(fs.readFileSync(`${sys}/packs/_source/${path}.json`, "utf8"));
const M = await load("modifiers"), { SAGA } = await load("config");
let pass = 0, fail = 0;
const eq = (n, a, b) => { if ( JSON.stringify(a) === JSON.stringify(b) ) pass++; else { fail++; console.log("FAIL", n, JSON.stringify(a), "want", JSON.stringify(b)); } };
const item = (name, modifiers, more = {}) => ({ name, id: name, system: { modifiers, ...more } });
const core = SAGA.coreRules.map(rule => ({ name: rule.name, system: { modifiers: rule.modifiers } }));

// The price of two weapons is asked of an attack roll only.
let r = M.collectModifiers([item("x", [{ target: "ignore.cover", value: 1 }])]);
eq("not on a side question", M.rollModifiers(r.reminders, ["ignore.cover"], "", { twoWeaponPenalty: -10, skipPlain: true }).bonus, 0);
eq("on the attack", M.rollModifiers(r.reminders, ["attack.melee"], "", { twoWeaponPenalty: -10, skipPlain: true }).bonus, -10);

// Disarming a weapon held in more than one hand: -5, and what lifts it.
r = M.collectModifiers(core);
const disarm = (rem, when) => M.rollModifiers(rem, ["attack.melee", "attack.all"], "", { when, skipPlain: true }).bonus;
eq("-5 against two hands", disarm(r.reminders, ["melee", "disarm", "targetTwoHanded"]), -5);
eq("none against one hand", disarm(r.reminders, ["melee", "disarm"]), 0);
eq("none on a plain attack", disarm(r.reminders, ["melee", "targetTwoHanded"]), 0);
const ktara = src("talents/martial-arts-forms--ktara-expertise");
eq("lifted", disarm(M.collectModifiers([...core, ktara]).reminders, ["melee", "disarm", "targetTwoHanded"]), 0);
eq("the circumstance is one a line can name", SAGA.modifierWhen.includes("targetTwoHanded"), true);

// A Force Point kept by an effect: any, or only one a Force talent asks for.
const FP = await load("forcepoints");
eq("any point", FP.FREE_FOR[""](null), true);
eq("a roll's point is not a Force talent's", FP.FREE_FOR.forceTalent(null), false);
eq("a Force talent's", FP.FREE_FOR.forceTalent({ type: "talent", system: { forceTalent: true } }), true);
eq("another talent's", FP.FREE_FOR.forceTalent({ type: "talent", system: { forceTalent: false } }), false);
eq("Force Harmony keeps it for a Force talent", src("talents/control--force-harmony").system.effects.map(e => [e.freePoint, e.freePointFor]), [[true, "forceTalent"]]);
eq("Imbue Item is one's own", src("talents/jal-shey--imbue-item").system.effects.map(e => [e.applies, e.freePoint, e.freePointFor ?? ""]), [["self", true, ""]]);

// What follows from the check an item itself gives is let through although the item is Used, and is not counted again.
const EF = await load("effects");
const visage = src("feats/hideous-visage");
eq("follows its own check", visage.system.effects.map(e => EF.followsOwnUse(visage, e)), [true]);
eq("another item's check does not", EF.followsOwnUse({ system: { grantsUses: ["x"] } }, { trigger: "useSuccess", triggerTags: ["y"] }), false);
eq("nor a plain effect", EF.followsOwnUse(visage, { trigger: "", triggerTags: [] }), false);

// A stand-in skill line says whether only the modifier is the other skill's (the check stays one of its own skill).
const subs = name => M.collectModifiers([src(name)]).substitutions.map(x => [x.skill, x.from, x.keeps]);
eq("Force Deception: the modifier only", subs("talents/sith--force-deception"), [["deception", "useTheForce", true]]);
eq("Force Perception: not said", subs("talents/sense--force-perception"), [["perception", "useTheForce", false]]);

// A feat held by name for something in brackets its family has no feat for: the family's rules, that as its choice.
const RG = await load("registry");
const reg = new Map([["armor proficiency (light)", new Set(["armorProficiency"])], ["armor proficiency (heavy)", new Set(["armorProficiency"])], ["weapon focus", new Set(["weaponFocus"])], ["odd (a)", new Set(["x"])], ["odd (b)", new Set(["y"])]]);
const nf = name => { const f = RG.namedFeat(name, reg); return f ? [[...f.rules], f.choice] : null; };
eq("one suit by name", nf("Armor Proficiency (Armored Space Suit)"), [["armorProficiency"], "Armored Space Suit"]);
eq("a member of the family as before", nf("Armor Proficiency (Light)"), [["armorProficiency"], "Light"]);
eq("a bare base as before", nf("Weapon Focus (Rifles)"), [["weaponFocus"], "Rifles"]);
eq("a family of different rules: none", nf("Odd (c)"), null);
eq("no brackets: none", nf("Armor Proficiency"), null);
eq("unknown: none", nf("Nothing (x)"), null);

// A ranged weapon thrown by hand that keeps another weapon's range bands: known by its own tick, and one of a stack is used up.
const ST = await load("stacks");
eq("thrown by its range", ST.thrownByHand({ ranged: true, range: "thrown" }), true);
eq("thrown by its tick", ST.thrownByHand({ ranged: true, range: "simple", thrown: true }), true);
eq("a pistol is not", ST.thrownByHand({ ranged: true, range: "pistol" }), false);
eq("a melee weapon that can be thrown is not, until hurled", [ST.thrownByHand({ ranged: false, thrown: true }), ST.usesOneUp({ stackable: true, ranged: false, thrown: true }, false), ST.usesOneUp({ stackable: true, ranged: false, thrown: true }, true)], [false, false, true]);
eq("the bugs are thrown stacks", ["razor-bug", "thud-bug"].map(n => { const s = src(`weapons/${n}`).system; return [ST.usesOneUp(s), s.range]; }), [[true, "simple"], [true, "simple"]]);

// What a use needs is the thing itself: gear by that name, never a talent that is merely named after it.
const SU = await load("skilluse");
const owner = items => ({ items: items.map(([type, name, quantity = 1]) => ({ type, name, system: { quantity } })) });
const gauntlet = { needs: ["Shield Gauntlet"], consumes: [] }, aid = { needs: ["Medpac"], consumes: ["Medpac"] }, call = { needs: ["Comlink | Datapad"], consumes: [] };
eq("a talent of that name is not the item", SU.missingItems(owner([["talent", "Shield Gauntlet Deflect"]]), gauntlet), ["Shield Gauntlet"]);
eq("the armor is", SU.missingItems(owner([["talent", "Shield Gauntlet Deflect"], ["armor", "Shield Gauntlet"]]), gauntlet), []);
eq("a kind of it still does", SU.missingItems(owner([["equipment", "Comlink, Short-Range"]]), call), []);
eq("used up: none left", SU.missingItems(owner([["equipment", "Medpac", 0]]), aid), ["Medpac"]);
eq("one left", SU.missingItems(owner([["equipment", "Medpac", 1]]), aid), []);

// A charge's +2 is a competence bonus: with another competence bonus on the same roll the better alone counts.
const charging = lines => M.rollModifiers(M.collectModifiers([...core, ...lines]).reminders, ["attack.melee", "attack.all"], "", { when: ["melee", "charge"], skipPlain: true }).bonus;
eq("a charge: +2", charging([]), 2);
eq("with +1 competence on melee attacks: still +2", charging([item("Drill", [{ target: "attack.melee", value: 1, type: "competence", when: ["melee"] }])]), 2);
eq("with an untyped +1: +3", charging([item("Zeal", [{ target: "attack.melee", value: 1, when: ["melee"] }])]), 3);
eq("no charge, no bonus", M.rollModifiers(M.collectModifiers(core).reminders, ["attack.melee"], "", { when: ["melee"], skipPlain: true }).bonus, 0);

// What is on a craft for every check aboard: only effects flagged so, only the skill asked about.
const FL = await load("fleet");
const fx = (name, more, modifiers) => ({ name, active: true, flags: { "saga-edition": { modifiers, ...more } } });
const hulk = { effects: [fx("Supernova", { aboard: true }, [{ target: "skill.useComputer", value: -5 }]), fx("Black hole", { aboard: true }, [{ target: "armor", value: -5 }]), fx("Tactic", {}, [{ target: "skill.useComputer", value: 2 }])] };
eq("Use Computer aboard", FL.aboardLines(hulk, ["skill.useComputer", "skill.all"]), [{ value: -5, label: "Supernova" }]);
eq("another skill aboard", FL.aboardLines(hulk, ["skill.pilot", "skill.all"]), []);

// Optional rules stay out of sight while their setting is off (round 5).
const HL = await load("heirloom");
const heir = { itemTypes: { weapon: [{ id: "w", name: "Blade", type: "weapon", system: { carry: "held", quantity: 1 } }] } };
SAGA.options = { ...(SAGA.options ?? {}), heirloomItems: false };
eq("heirlooms off: nothing asked", HL.heirloomFields(heir, "none"), "");
SAGA.options.heirloomItems = true;
eq("heirlooms on: the choice is offered", HL.heirloomFields(heir, "none").includes("name=\"heirloom\""), true);
eq("saber lock is listed only with its rule", src("skill-uses/initiative-saber-lock").system.onlyWithRule, "saberLock");
const en = JSON.parse(fs.readFileSync(`${sys}/lang/en.json`, "utf8")).SAGA.Settings;
for ( const key of ["heirloomItems", "simpleDroids", "saberLock", "droidQuirks", "shipUpkeep", "backgrounds"] ) eq(`${key} is named an optional rule`, en[key].name.startsWith("Optional rule: "), true);

// An ability check has no level in it (Core Rulebook, Abilities): none of the places that make one adds half the level.
for ( const file of ["sheets/actor-sheet", "challenge-run", "temptation", "dangers", "recovery", "hazards", "contest"] ) {
  const text = fs.readFileSync(`${sys}/module/${file}.mjs`, "utf8");
  eq(`${file}: no half level on an ability check`, /halfLevel[^\n]{0,40}abilities[^\n]{0,12}\.mod|halfLevel \+ \(s\.noConstitution|halfLevel \+ str/.test(text), false);
}
const CT = await load("contest");
eq("a Strength check against being moved: Strength, attack bonus, size", CT.strengthBonus({ halfLevel: 4, str: 3, bab: 6, size: "large" }, { large: 5 }), 14);
for ( const key of ["destinies", "apprentices"] ) eq(`${key} is named an optional rule`, en[key].name.startsWith("Optional rule: "), true);
for ( const [file, fort, will] of [["beck-tori", 13, 11], ["kkayeh-dreambeast", 8, 8]] ) { const d = src(`npcs/${file}`).system.defenses; eq(`${file}: printed defenses`, [d.fortitude.misc, d.will.misc], [fort, will]); }

//END
console.log(`${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
