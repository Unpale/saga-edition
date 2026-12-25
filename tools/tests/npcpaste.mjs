// An NPC from a pasted statistics block (module/npc-paste.mjs): the reader, the builder and the comparison of numbers.
//
//   node tools/tests/npcpaste.mjs "<system folder>" [--each]
//
// The first part needs nothing but the module. The second reads real blocks (tools/authoring/npcs/npc-blocks.json, which is not in the
// repository) written out the way a book prints them, the way a rules page lists them, and badly wrapped, and compares what is built
// with the ready-made NPC of the same name in packs/_source/npcs. Where those blocks are not there it says so and is done.
import fs from "node:fs"; import path from "node:path"; import { pathToFileURL } from "node:url";
const sys = process.argv[2] ?? process.cwd(), EACH = process.argv.includes("--each");
globalThis.foundry ??= { utils: {}, data: { fields: {} }, abstract: {} };
globalThis.game ??= { i18n: { localize: k => k, format: k => k } };
globalThis.Hooks ??= { on() {}, once() {} };
const N = await import(pathToFileURL(path.join(sys, "module/npc-paste.mjs")));
let pass = 0, fail = 0;
const eq = (name, got, want) => { if ( JSON.stringify(got) === JSON.stringify(want) ) pass++; else { fail++; console.log("FAIL", name, JSON.stringify(got), "wanted", JSON.stringify(want)); } };

/* ---- 1. A block of our own making, in a book's layout ---- */
const OWN = `Dockside Enforcer CL 3
Medium Human nonheroic 6/soldier 1
Force 1; Dark Side 2
Init +4; Senses low-light vision; Perception +9
Languages Basic, Huttese
Defenses Ref 16 (flat-footed 15), Fort 15, Will 11
hp 31; Threshold 15
Speed 6 squares
Melee stun baton +7 (2d6+2) or
Ranged blaster pistol +6 (3d6) or
Ranged blaster pistol +4 (4d6) with Rapid
Shot
Base Atk +5; Grp +7
Atk Options Point Blank Shot, Rapid Shot
Abilities Str 14, Dex 12, Con 13, Int 10, Wis 11, Cha 8
Talents Armored Defense
Feats Armor Proficiency (light), Point Blank Shot, Rapid Shot, Skill Training (Perception), Weapon Proficiency (pistols,
simple weapons)
Skills Endurance +9, Perception +9
Possessions blaster pistol, stun baton, comlink, 150 credits, a thing nobody stocks`;
const own = N.readBlock(OWN);
eq("heading", [own.name, own.cl, own.size, own.species, own.classes, own.kind], ["Dockside Enforcer", "3", "medium", "Human", [{ name: "Nonheroic", levels: 6 }, { name: "Soldier", levels: 1 }], "heroic"]);
eq("defenses and hit points", [own.reflex, own.flatFooted, own.fortitude, own.will, own.hp, own.threshold], [16, 15, 15, 11, 31, 15]);
eq("initiative, attack, grapple, points", [own.initiative, own.bab, own.grapple, own.forcePoints, own.darkSide], [4, 5, 7, 1, 2]);
eq("abilities", own.abilities, { str: 14, dex: 12, con: 13, int: 10, wis: 11, cha: 8 });
eq("attacks, a wrapped line joined", [own.melee, own.ranged], [["stun baton +7 (2d6+2)"], ["blaster pistol +6 (3d6)", "blaster pistol +4 (4d6) with Rapid Shot"]]);
eq("feats, a bracket across a line end", own.feats, ["Armor Proficiency (light)", "Point Blank Shot", "Rapid Shot", "Skill Training (Perception)", "Weapon Proficiency (pistols, simple weapons)"]);
eq("skills, with what the senses say", own.skills.map(s => [s.name, s.total]), [["Endurance", 9], ["Perception", 9], ["Initiative", 4]]);
eq("senses and languages", [own.senses, own.languages], ["low-light vision; Perception +9", "Basic, Huttese"]);
eq("nothing unread, enough to build", [own.unread, N.lacks(own)], [[], []]);
eq("too little to build", N.lacks(N.readBlock("Somebody\nSpeed 6 squares")), ["classes", "hp"]);
// The same thing as a rules page spells it.
const page = N.readBlock(`Gate Guard Statistics (CL 1)\nMedium Rodian Nonheroic 3\nInitiative: +2; Senses: Perception +7\nReflex Defense: 12 (Flat-Footed: 11), Fortitude Defense: 11, Will Defense: 10\nHit Points: 9, Damage Threshold: 11\nSpeed: 6 Squares\nBase Attack Bonus: +2, Grapple: +3\nAbilities: Strength 12, Dexterity 13, Constitution 10, Intelligence 9, Wisdom 10, Charisma 8\nForce Power Suite (Use the Force +9): Mind Trick, Move Object (2)`);
eq("spelled out", [page.name, page.cl, page.species, page.classes, page.reflex, page.flatFooted, page.fortitude, page.will, page.hp, page.threshold, page.bab, page.abilities.dex, page.powers, page.useTheForce, page.kind],
  ["Gate Guard", "1", "Rodian", [{ name: "Nonheroic", levels: 3 }], 12, 11, 11, 10, 9, 11, 2, 13, ["Mind Trick", "Move Object (2)"], 9, "nonheroic"]);
const droid = N.readBlock("Loader Unit CL 0\nMedium droid (5th-degree) nonheroic 1\nInit -2; Senses Perception +0\nDefenses Ref 8 (flat-footed 8), Fort 12, Will 10\nhp 3; Threshold 12\nImmune droid traits\nSpeed 6 squares (walking)\nAbilities Str 14, Dex 6, Con -, Int 8, Wis 10, Cha 6\nSystems walking locomotion, basic processor, 2 claw appendages");
eq("a droid", [droid.kind, droid.degree, droid.species, droid.abilities.con, droid.initiative, droid.systems], ["droid", 5, "", null, -2, ["walking locomotion", "basic processor", "2 claw appendages"]]);
eq("an attack line", [N.attackOf("Claws (2) +11* (1d8+20)"), N.attackOf("blaster rifle +4 (3d8) with autofire")?.plain, N.attackOf("nothing here")],
  [{ name: "Claw", count: 2, bonus: 11, dice: "1d8", words: "1d8+20", plain: true }, false, null]);
// Built from nothing but a few entries: what is found is a copy, what is not is a note, and the numbers are compared.
const M = docs => new Map(docs.map(d => [N.norm(d.name), d]));
const packs = { classes: M([{ name: "Nonheroic", type: "class", system: {} }, { name: "Soldier", type: "class", system: {} }]), species: M([{ name: "Human", type: "species", system: { abilities: {}, knows: ["Basic"] } }]),
  feats: M([{ name: "Rapid Shot", type: "feat", system: {} }, { name: "Skill Training", type: "feat", system: {} }, { name: "Weapon Proficiency", type: "feat", system: {} }, { name: "Armor Proficiency", type: "feat", system: { rules: ["armorProficiency"] } }]),
  talents: M([]), "force-powers": M([]), "force-lore": M([]), weapons: M([{ name: "Blaster Pistol", type: "weapon", system: { group: "Pistols" } }]), armor: M([]), equipment: M([{ name: "Comlink, Short-Range", type: "equipment", system: { quantity: 1 } }]), "droid-systems": M([]) };
const made = N.assemble(own, packs);
eq("made of copies", made.actor.items.map(i => `${i.type}:${i.name}`), ["class:Nonheroic", "class:Soldier", "species:Human", "feat:Armor Proficiency (Light)", "feat:Rapid Shot", "feat:Skill Training (Perception)", "feat:Weapon Proficiency (Pistols, Simple Weapons)", "weapon:Blaster Pistol", "equipment:Comlink, Short-Range", "weapon:Stun Baton"]);
eq("a weapon nobody stocks is made from its line, and is no part of the body", [made.actor.items.at(-1).system.damage, made.actor.items.at(-1).system.natural], ["2d6", false]);
eq("levels, choices, purse, languages", [made.actor.items[0].system.levels, made.actor.items[3].system.weaponGroup, made.actor.items[5].system.chosenSkill, made.actor.system.credits, made.actor.system.languages, made.actor.system.level, Object.keys(made.actor.system.skills).sort()],
  [6, "light", "perception", 150, ["Huttese"], 7, ["endurance", "perception"]]);
eq("not found, kept as notes", [made.matches.filter(m => !m.name).map(m => m.text).sort(), made.notes], [["Armored Defense", "Point Blank Shot", "a thing nobody stocks", "stun baton", "stun baton"], ["Feat not in the compendium: Point Blank Shot", "Talent not in the compendium: Armored Defense", "Carries: stun baton", "Carries: a thing nobody stocks"]]);
const key = made.matches.find(m => m.text === "Armored Defense").key;
const again = N.assemble(own, packs, new Map([[key, { pack: "talents", doc: { name: "Some Talent", type: "talent", system: {} } }]]));
eq("the GM's own pick", [again.matches.find(m => m.key === key).name, again.actor.items.some(i => i.name === "Some Talent"), again.notes.some(n => /Armored Defense/.test(n))], ["Some Talent", true, false]);
const rows = N.compare(made.listed, { reflex: 14, fortitude: 15, will: 11, threshold: 15, bab: 5, grapple: 7, skills: { endurance: 9, perception: 4, initiative: 4 }, attacks: [{ name: "Blaster Pistol", bonus: 6 }] });
eq("numbers that differ", rows.filter(r => r.differs).map(r => [r.key, r.printed, r.system, r.holds]), [["reflex", 16, 14, true], ["skill.perception", 9, 4, true]]);
const held = N.holdPrinted(JSON.parse(JSON.stringify(made.actor)), rows.filter(r => r.differs));
eq("held as printed", [held.system.defenses.reflex.misc, held.system.skills.perception], [2, { trained: true, misc: 5 }]);
const beast = N.holdPrinted({ system: { defenses: { reflex: { misc: 0 } }, threshold: { misc: 0 }, skills: {} }, flags: { "saga-edition": { listed: { kind: "beast" } } } }, [{ key: "reflex", kind: "defense", printed: 15, system: 9, holds: true }, { key: "threshold", kind: "threshold", printed: 30, system: 29, holds: true }]);
eq("a beast's hide", [beast.system.defenses.reflex, beast.system.threshold.misc], [{ misc: 0, naturalArmor: 6 }, 1]);

// One number rests on another: Fortitude Defense held first, the Damage Threshold judged after it.
foundry.utils.deepClone ??= o => JSON.parse(JSON.stringify(o));
{ const data = { system: { defenses: { reflex: { misc: 0 }, fortitude: { misc: 0 }, will: { misc: 0 } }, threshold: { misc: 0 }, skills: {} }, flags: { "saga-edition": { listed: { kind: "nonheroic", reflex: 12, fortitude: 15, will: 10, threshold: 15, skills: {} } } } };
  const work = async d => ({ reflex: 12, fortitude: 13 + d.system.defenses.fortitude.misc, will: 10, threshold: 13 + d.system.defenses.fortitude.misc + d.system.threshold.misc, skills: {} });
  const all = await N.settle(data, () => true, work), none = await N.settle(data, () => false, work);
  eq("the threshold after the defense it rests on", [all.data.system.defenses.fortitude.misc, all.data.system.threshold.misc, all.rows.filter(r => r.differs).map(r => r.key), none.rows.filter(r => r.differs).map(r => r.key), data.system.defenses.fortitude.misc], [2, 0, ["fortitude"], ["fortitude", "threshold"], 0]); }
// A droid's listed scores have its degree's adjustments in them.
eq("a droid's scores", (s => [s.str.value, s.int.value, s.cha.value])(N.assemble(droid, packs).actor.system.abilities), [10, 12, 10]);

/* ---- 2. Real blocks, against the ready-made NPCs ---- */
const file = path.join(sys, "tools/authoring/npcs/npc-blocks.json");
if ( !fs.existsSync(file) ) { console.log(`npc paste: ${pass} pass ${fail} fail (the real blocks are not on this computer: that part was left out)`); process.exit(fail ? 1 : 0); }
const blocks = JSON.parse(fs.readFileSync(file, "utf8"));
const index = pack => new Map(fs.readdirSync(path.join(sys, "packs/_source", pack)).map(f => JSON.parse(fs.readFileSync(path.join(sys, "packs/_source", pack, f), "utf8"))).map(d => [N.norm(d.name), d]));
const PACK = Object.fromEntries(["classes", "species", "feats", "talents", "force-powers", "force-lore", "weapons", "armor", "equipment", "droid-systems"].map(p => [p, index(p)]));
PACK.abilities = [...index("abilities").values()];
const NPCS = index("npcs");
const sign = n => (n >= 0 ? `+${n}` : String(n));
const SIZE = s => s[0].toUpperCase() + s.slice(1);
/** A block the way a book prints it. */
function asBook(b, { lower = true } = {}) {
  const low = s => lower ? s.toLowerCase() : s, L = [];
  L.push(`${b.name} CL ${b.cl}`, `${SIZE(b.size)} ${b.line.replace(new RegExp(`^.*?\\b${b.size}\\b\\s*`, "i"), "")}`);
  if ( b.forcePoints || b.darkSide ) L.push([b.forcePoints ? `Force ${b.forcePoints}` : "", b.darkSide ? `Dark Side ${b.darkSide}` : ""].filter(Boolean).join("; "));
  L.push(`Init ${sign(b.initiative ?? 0)}${b.senses ? `; Senses ${low(b.senses)}` : ""}`);
  if ( b.languages ) L.push(`Languages ${b.languages}`);
  L.push(`Defenses Ref ${b.reflex} (flat-footed ${b.flatFooted ?? b.reflex}), Fort ${b.fortitude}, Will ${b.will}`, `hp ${b.hp}${b.dr ? `; DR ${b.dr}` : ""}; Threshold ${b.threshold}`);
  if ( b.immune ) L.push(`Immune ${low(b.immune)}`);
  L.push(`Speed ${low(b.speed)}`);
  b.melee.forEach((m, i) => L.push(`Melee ${low(m)}${(i < b.melee.length - 1) || b.ranged.length ? " or" : ""}`)); b.ranged.forEach((m, i) => L.push(`Ranged ${low(m)}${i < b.ranged.length - 1 ? " or" : ""}`));
  L.push(`Base Atk ${sign(b.bab ?? 0)}`);
  if ( b.attackOptions.length ) L.push(`Atk Options ${b.attackOptions.join(", ")}`);
  if ( b.specialActions.length ) L.push(`Special Actions ${b.specialActions.join(", ")}`);
  if ( b.powers.length ) L.push(`Force Powers Known (Use the Force ${sign(b.useTheForce ?? 0)}): ${low(b.powers.join(", "))}`);
  L.push(`Abilities ${[["Str", "str"], ["Dex", "dex"], ["Con", "con"], ["Int", "int"], ["Wis", "wis"], ["Cha", "cha"]].map(([w, k]) => `${w} ${b.abilities[k] ?? "-"}`).join(", ")}`);
  if ( b.specialQualities.length ) L.push(`Special Qualities ${b.specialQualities.join(", ")}`);
  if ( b.speciesTraits.length ) L.push(`Species Traits ${b.speciesTraits.join(", ")}`);
  if ( b.talents.length ) L.push(`Talents ${b.talents.join(", ")}`);
  if ( b.feats.length ) L.push(`Feats ${b.feats.join(", ")}`);
  if ( b.skills.length ) L.push(`Skills ${b.skills.map(s => `${s.name}${s.total === null ? "" : ` ${sign(s.total)}`}`).join(", ")}`);
  if ( b.possessions.length ) L.push(`Possessions ${low(b.possessions.join(", "))}`);
  return L.join("\n");
}
/** As a rules page spells it out. */
function asPage(b) {
  const L = [`${b.name} Statistics (CL ${b.cl})`, b.line];
  if ( b.forcePoints ) L.push(`Force Points: ${b.forcePoints}`); if ( b.darkSide ) L.push(`Dark Side Score: ${b.darkSide}`);
  L.push(`Initiative: ${sign(b.initiative ?? 0)}`); if ( b.senses ) L.push(`Senses: ${b.senses}`); if ( b.languages ) L.push(`Languages: ${b.languages}`);
  L.push(`Reflex Defense: ${b.reflex} (Flat-Footed: ${b.flatFooted ?? b.reflex}), Fortitude Defense: ${b.fortitude}, Will Defense: ${b.will}`, `Hit Points: ${b.hp}, Damage Threshold: ${b.threshold}`);
  if ( b.dr ) L.push(`Damage Reduction: ${b.dr}`); if ( b.immune ) L.push(`Immune: ${b.immune}`);
  L.push(`Speed: ${b.speed}`); b.melee.forEach(m => L.push(`Melee: ${m}`)); b.ranged.forEach(m => L.push(`Ranged: ${m}`)); L.push(`Base Attack Bonus: ${sign(b.bab ?? 0)}`);
  if ( b.attackOptions.length ) L.push(`Attack Options: ${b.attackOptions.join(", ")}`); if ( b.specialActions.length ) L.push(`Special Actions: ${b.specialActions.join(", ")}`);
  if ( b.powers.length ) L.push(`Force Power Suite (Use the Force ${sign(b.useTheForce ?? 0)}): ${b.powers.join(", ")}`);
  L.push(`Abilities: ${[["Strength", "str"], ["Dexterity", "dex"], ["Constitution", "con"], ["Intelligence", "int"], ["Wisdom", "wis"], ["Charisma", "cha"]].map(([w, k]) => `${w} ${b.abilities[k] ?? "-"}`).join(", ")}`);
  if ( b.specialQualities.length ) L.push(`Special Qualities: ${b.specialQualities.join(", ")}`); if ( b.speciesTraits.length ) L.push(`Species Traits: ${b.speciesTraits.join(", ")}`);
  if ( b.talents.length ) L.push(`Talents: ${b.talents.join(", ")}`); if ( b.feats.length ) L.push(`Feats: ${b.feats.join(", ")}`);
  if ( b.skills.length ) L.push(`Skills: ${b.skills.map(s => `${s.name}${s.total === null ? "" : ` ${sign(s.total)}`}`).join(", ")}`); if ( b.possessions.length ) L.push(`Possessions: ${b.possessions.join(", ")}`);
  return L.join("\n");
}
/** As it comes out of a page of two columns: cut every so many letters, long dashes for minus signs, stray spaces, blank lines. */
const asWrapped = b => asBook(b).split("\n").flatMap(l => { const out = []; let cur = ""; for ( const w of l.split(" ") ) { if ( (cur + " " + w).length > 46 && cur ) { out.push(cur); cur = w; } else cur = cur ? `${cur} ${w}` : w; } out.push(cur); return out; })
  .map((l, i) => (i % 5 === 2 ? `  ${l}  ` : l).replace(/ -(\d)/g, " \u2013$1").replace(/'/g, "\u2019")).join("\n\n".slice(0, 1) + "\r\n".slice(1));

/** What of a built actor is set beside the ready-made one: each a field that agrees or does not. */
function fieldsOf(a) {
  const s = a.system, f = a.flags?.["saga-edition"]?.listed ?? {};
  const out = { name: a.name, level: s.level, size: s.size, clManual: s.clManual, noConstitution: !!s.noConstitution, hp: s.hp?.max, speed: s.speed, speeds: s.speeds ?? [], languages: s.languages ?? [], senses: s.senses ?? [], immunities: s.immunities ?? [],
    damageReduction: s.damageReduction ?? 0, credits: s.credits ?? 0, forcePoints: s.forcePoints?.value ?? 0, trained: Object.entries(s.skills ?? {}).filter(([, k]) => k.trained).map(([k]) => k).sort(),
    "listed.defenses": [f.reflex, f.fortitude, f.will, f.threshold], "listed.rest": [f.cl, f.hp, f.bab, f.initiative], "listed.skills": Object.entries(f.skills ?? {}).sort() };
  for ( const k of ["str", "dex", "con", "int", "wis", "cha"] ) out[`ability.${k}`] = s.abilities?.[k]?.value;
  for ( const type of ["class", "species", "feat", "talent", "forcePower", "forceTechnique", "forceSecret", "weapon", "armor", "equipment", "trait"] ) out[`items.${type}`] = a.items.filter(i => i.type === type).map(i => `${i.name}|${i.system.levels ?? ""}|${i.system.weaponGroup ?? ""}|${i.system.chosenSkill ?? ""}|${i.type === "weapon" ? (i.system.carry ?? "") : ""}`).sort();
  return out;
}
// Twelve and more of different kinds: beasts, nonheroic troops, heroes with classes and talents, Force-users with powers, things that fly or swim.
const WANT = ["Acklay", "Stormtrooper", "Auxiliary Inquisitor", "Rancor", "Bantha", "Clone Trooper", "Battle Droid Commander", "Mynock", "Sith Trooper", "Wampa", "Krayt Dragon", "Dark Side Marauder", "Tusken Raider", "Dewback", "Royal Guard", "Aiwha", "Dianoga", "Nexu"];
const chosen = WANT.map(n => blocks.find(b => b.name === n)).filter(Boolean);
for ( const b of blocks ) { if ( chosen.length >= 18 ) break; if ( !chosen.includes(b) && b.powers.length && b.classes.length && (b.hp !== null) && NPCS.has(N.norm(b.name)) ) chosen.push(b); }
let agree = 0, all = 0, tried = 0; const worst = [];
const classNames = [...PACK.classes.values()].map(c => c.name);
for ( const [i, b] of chosen.entries() ) {
  const ready = NPCS.get(N.norm(b.name));
  if ( !ready || !b.classes.length || (b.hp === null) ) continue;
  const want = fieldsOf(ready);
  for ( const [style, write] of [["book", asBook], ["page", asPage], ["wrapped", asWrapped]] ) {
    const read = N.readBlock(write(b), { classes: classNames }), got = fieldsOf(N.assemble(read, PACK).actor);
    let same = 0; const off = [];
    for ( const k of Object.keys(want) ) { if ( JSON.stringify(got[k]) === JSON.stringify(want[k]) ) same++; else off.push(k); }
    agree += same; all += Object.keys(want).length; tried++;
    if ( off.length ) worst.push(`${b.name} (${style}): ${off.join(", ")}`);
    if ( EACH ) console.log(`${b.name} [${b.kind}, ${style}]: ${same} of ${Object.keys(want).length} fields agree${off.length ? `; not: ${off.map(k => `${k} ${JSON.stringify(got[k])} / ${JSON.stringify(want[k])}`).join(" ; ").slice(0, 700)}` : ""}`);
    if ( read.unread.length ) { fail++; console.log("FAIL", `${b.name} (${style}): lines not read`, read.unread); } else pass++;
  }
}
// (For trying the same texts in the game: --dump=<file> writes them out.)
const dump = process.argv.find(x => x.startsWith("--dump="))?.slice(7);
if ( dump ) fs.writeFileSync(dump, JSON.stringify(chosen.flatMap((b, i) => [["book", asBook], ["page", asPage], ["wrapped", asWrapped]].filter((s, n) => n === i % 3).map(([style, write]) => ({ name: b.name, kind: b.kind, style, text: write(b) }))), null, 1));
const share = all ? agree / all : 0;
console.log(`real blocks: ${chosen.length} blocks in three layouts (${tried} readings), ${agree} of ${all} fields agree with the ready-made NPCs (${(share * 100).toFixed(1)}%)`);
if ( worst.length && !EACH ) console.log(worst.slice(0, 12).join("\n"));
eq("at least twelve blocks", chosen.length >= 12, true);
eq("nearly every field agrees", share >= 0.97, true);
console.log(`npc paste: ${pass} pass ${fail} fail`); process.exit(fail ? 1 : 0);
