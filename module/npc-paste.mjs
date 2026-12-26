/**
 * An NPC from a pasted statistics block. The GM pastes the text of a Saga Edition statistics block (a character, a beast
 * or a droid, as a book prints it or as a rules page lists it) and gets an ordinary, editable NPC actor.
 *
 *     GM Tools > NPC from a Statistics Block
 *
 * Three steps, the first two plain data in, plain data out (and tested offline, tools/tests/npcpaste.mjs):
 *   readBlock(text)                 the block's lines as fields: name, CL, size, species, classes, defenses, attacks, lists
 *   assemble(block, packs, picks)   the actor's data, out of copies of the compendium entries of those names (the logic the
 *                                   ready-made NPCs were built with, tools/authoring/gen-npcs.mjs), with what was matched to
 *                                   what, and what was not found (kept as notes on the actor, never dropped)
 *   compare(listed, worked)         the block's printed numbers beside what the system works out from the pieces
 * and the window (PasteWindow), which shows all of that for review before anything is made: a wrong match is corrected by
 * search, and each number that differs is either left to the system's arithmetic or held at the printed value, as the
 * adjustment the sheet already has for it (a defense's or a skill's "misc", a beast's natural armor, the threshold's).
 *
 * Reading the wording of the pasted text is this tool's whole job; nothing here is read again at run time.
 */
import { SAGA } from "./config.mjs";
import { addTool } from "./toolbar.mjs";

const ID = "saga-edition";

/* -------------------------------------------- */
/*  Words                                       */
/* -------------------------------------------- */

export const norm = s => String(s ?? "").toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const letters = s => String(s ?? "").toLowerCase().replace(/[^a-z]/g, "");
/** Footnote marks and joining words left on a name: "Point-Blank ShotH", "Martial Arts IB", "Dodge*". */
const tidy = text => String(text).replace(/^plus\s+/i, "").replace(/^and\s+/i, "").replace(/\*+/g, "").replace(/(?<=[a-z)])\d+$/, "").replace(/(?<=[a-z)])[A-Z]$/, "").replace(/(?<=\bI{1,3})[HB]$/, "").trim();
const split = text => { const m = /^(.*?)\s*\((.*)\)\s*$/.exec(text.trim()); return m ? { base: m[1].trim(), detail: m[2].trim() } : { base: text.trim(), detail: "" }; };
const singular = text => text.replace(/\b(Blaster|Cannon|Rifle|Pistol|Launcher|Blade|Claw|Hand|Grenade|Detonator|Medpac|Tentacle|Tusk|Horn|Talon|Pincer|Hoof|Fist|Wing|Stinger|Spine|Mandible)s\b/gi, "$1").replace(/\bHooves\b/gi, "Hoof");
/** Split on commas and semicolons that are not inside brackets. */
export const listOf = text => { const out = []; let depth = 0, cur = ""; for ( const ch of String(text ?? "") ) { if ( ch === "(" ) depth++; if ( ch === ")" ) depth = Math.max(0, depth - 1); if ( (ch === "," || ch === ";") && !depth ) { out.push(cur.trim()); cur = ""; } else cur += ch; } if ( cur.trim() ) out.push(cur.trim()); return out.filter(Boolean); };
const titled = text => String(text).replace(/(^|[\s(/-])([a-z])/g, (m, a, b) => a + b.toUpperCase()).replace(/(?<=\S\s)(The|Of|And|Or|In|On|With|To|A|An)(?=\s)/g, w => w.toLowerCase());
/** A name as the block gives it, with capitals where it has none of its own. */
const cased = text => /[A-Z]/.test(text) ? text : titled(text);

const SIZE_WORDS = ["Fine", "Diminutive", "Tiny", "Small", "Medium", "Large", "Huge", "Gargantuan", "Colossal"];
/** The classes a block's line may name when no compendium is at hand to say which there are. */
const CLASS_WORDS = ["Nonheroic", "Beast", "Jedi", "Noble", "Scoundrel", "Scout", "Soldier", "Ace Pilot", "Bounty Hunter", "Crime Lord", "Elite Trooper", "Force Adept", "Force Disciple", "Gunslinger", "Jedi Knight", "Jedi Master", "Officer", "Sith Apprentice", "Sith Lord"];

/**
 * The labels a line of a block can begin with, as a book prints them and as a rules page spells them out; `key` is the
 * field the line is read into. Longer labels first: "Special Actions" before "Special".
 */
const LABELS = [
  ["initiative", "Initiative|Init"], ["senses", "Senses"], ["languages", "Languages"], ["defenses", "Defenses|Reflex Defense|Ref(?=\\s+\\d)"],
  ["hp", "Hit Points|hp|HP"], ["threshold", "Damage Threshold|Threshold"], ["immune", "Immune"], ["speed", "Speed"], ["melee", "Melee"], ["ranged", "Ranged"],
  ["space", "Fighting Space"], ["reach", "Reach"], ["bab", "Base Attack Bonus|Base Atk"], ["grapple", "Grapple|Grp"], ["attackOptions", "Attack Options|Atk Options"],
  ["specialActions", "Special Actions"], ["powers", "Force Powers? Known|Force Power Suite"], ["techniques", "Force Techniques"], ["secrets", "Force Secrets"],
  ["maneuvers", "Starship Maneuvers Known"], ["forcePoints", "Force Points|Force(?=\\s+\\d)"], ["darkSide", "Dark Side Score|Dark Side(?=\\s+\\d)"], ["destiny", "Destiny Points|Destiny(?=\\s+\\d)"],
  ["abilities", "Abilities"], ["specialQualities", "Special Qualities|SQ"], ["speciesTraits", "Species Traits"], ["systems", "Systems"], ["talents", "Talents"], ["feats", "Feats"],
  ["skills", "Skills"], ["possessions", "Possessions"], ["availability", "Availability"], ["dr", "Damage Reduction|DR(?=\\s+\\d)"], ["sr", "Shield Rating|SR(?=\\s+\\d)"]
];
const LABEL_AT = new RegExp(`^(?:${LABELS.map(([, words]) => words).join("|")})(?=[\\s:(]|$)`, "i");
const keyOf = label => LABELS.find(([, words]) => new RegExp(`^(?:${words.replace(/\(\?=[^)]*\)/g, "")})$`, "i").test(label))?.[0] ?? "";
const ABILITY_WORDS = { str: "Str(?:ength)?", dex: "Dex(?:terity)?", con: "Con(?:stitution)?", int: "Int(?:elligence)?", wis: "Wis(?:dom)?", cha: "Cha(?:risma)?" };

/* -------------------------------------------- */
/*  1. Reading the text                         */
/* -------------------------------------------- */

/**
 * Read a pasted statistics block.
 * @param {string} text
 * @param {object} [o]
 * @param {string[]} [o.classes]  The names of the classes there are (the compendium's); a short list of the usual ones otherwise
 * @returns {object}  The block: { name, cl, size, species, classes: [{name, levels}], kind, line, hp, threshold, reflex, flatFooted,
 *   fortitude, will, dr, initiative, bab, grapple, darkSide, forcePoints, destiny, degree, abilities, speed, senses, languages, immune, melee, ranged,
 *   attackOptions, specialActions, specialQualities, speciesTraits, systems, feats, talents, skills: [{name, total}], powers, useTheForce,
 *   techniques, secrets, possessions, read: [{key, label, text}], unread: [text] }
 */
export function readBlock(text, { classes = CLASS_WORDS } = {}) {
  const lines = String(text ?? "").replace(/\r/g, "").replace(/[\u2013\u2014\u2212]/g, "-").replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, "\"").replace(/\u00d7/g, "x").replace(/\u00a0/g, " ").replace(/'''?/g, "")
    .split("\n").map(l => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  // What comes before the first labelled line is the heading: the name with its Challenge Level, then what it is.
  const first = lines.findIndex(l => LABEL_AT.test(l));
  const head = lines.slice(0, first < 0 ? lines.length : first), body = first < 0 ? [] : lines.slice(first);
  // A line cut in two (a page's width) goes on on the next: one that begins with no label belongs to the line before it.
  const joined = [];
  for ( const l of body ) { if ( LABEL_AT.test(l) || !joined.length ) joined.push(l); else joined[joined.length - 1] += (/-$/.test(joined.at(-1)) && /^[a-z]/.test(l) ? "" : " ") + l; }
  // Each line, and each part of it after a semicolon that begins with a label of its own ("hp 10; Threshold 12").
  const parts = [];
  for ( const l of joined ) {
    let cur = "";
    for ( const piece of l.split(/;\s*|,\s*(?=(?:Damage Threshold|Threshold|Grapple|Grp)\b)/) ) { if ( !cur || LABEL_AT.test(piece) ) { if ( cur ) parts.push(cur); cur = piece; } else cur += `; ${piece}`; }
    if ( cur ) parts.push(cur);
  }
  const fields = {}, read = [], unread = [];
  for ( const part of parts ) {
    const label = LABEL_AT.exec(part)?.[0] ?? "", key = keyOf(label);
    // (The defenses spelled out one by one are one line of defenses.)
    const rest = (key === "defenses") && !/^Defenses$/i.test(label) ? part : part.slice(label.length).replace(/^\s*:?\s*/, "");
    if ( !key ) { unread.push(part); continue; }
    (fields[key] ??= []).push(rest.replace(/\s+(?:or|and)$/i, "").trim());
    read.push({ key, label, text: rest });
  }
  const one = key => (fields[key] ?? []).join("; ");
  const num = (source, re) => { const m = re.exec(source ?? ""); return m ? Number(m[1].replace(/,/g, "").replace(/\s+/g, "")) : null; };

  // The heading. "Stormtrooper CL 1" / "Stormtrooper Statistics (CL 1)", then "Medium Human nonheroic 4".
  const top = head.join(" \n ");
  const cl = /\(?\bCL\s*([\d/]+)\)?/i.exec(top)?.[1] ?? "";
  const sized = head.findIndex(l => SIZE_WORDS.some(s => new RegExp(`\\b${s}\\b`, "i").test(l)));
  const classy = new RegExp(`\\b(?:${classes.map(c => c.replace(/[-\s]+/g, "[-\\s]+")).join("|")})\\s+\\d+`, "i");
  const at = sized >= 0 ? sized : head.findIndex((l, i) => (i > 0) && classy.test(l));
  const nameLines = head.slice(0, at > 0 ? at : (at === 0 ? 0 : head.length));
  const name = (nameLines.length ? nameLines.join(" ") : (head[0] ?? "")).replace(/\s*\(?\bCL\s*[\d/]+\)?\s*/i, " ").replace(/\s+Statistics\s*$/i, "").replace(/\s+/g, " ").trim();
  const line = (at >= 0 ? head.slice(at).join(" ") : "").replace(/\s*\(?\bCL\s*[\d/]+\)?\s*/i, " ").replace(/\bMount\s*\(([^)]*Beast\s+\d+)\)/i, "$1").replace(/\s+/g, " ").trim();
  const sizeWord = SIZE_WORDS.find(s => new RegExp(`\\b${s}\\b`, "i").test(line)) ?? "Medium";
  const after = line.replace(new RegExp(`^.*?\\b${sizeWord}\\b\\s*`, "i"), "");
  const degree = num(after, /\((\d)(?:st|nd|rd|th)[-\s]degree\)/i) ?? num(after, /\b(\d)(?:st|nd|rd|th)[-\s]degree\b/i);
  // "Human nonheroic 4/soldier 2", "beast 5", "droid (4th-degree) nonheroic 3": levels by class, the species in front of the first.
  const levelled = [...after.replace(/\(\s*\d(?:st|nd|rd|th)[-\s]degree\s*\)/i, " ").matchAll(/([A-Za-z][A-Za-z' -]*?)\s+(\d+)(?=\s*(?:\/|$|,|\())/g)].map(m => ({ name: m[1].trim(), levels: Number(m[2]) }));
  const known = [...classes].sort((a, b) => b.length - a.length);
  const asClass = words => known.find(c => norm(c) === norm(words)) ?? null;
  let species = "";
  if ( levelled.length ) {
    // (The longest ending of the first one that is a class: "Human Jedi Knight" is a Human who is a Jedi Knight.)
    const words = levelled[0].name.split(/\s+/);
    for ( let i = 0; i < words.length; i++ ) { const c = asClass(words.slice(i).join(" ")); if ( c ) { species = words.slice(0, i).join(" "); levelled[0].name = c; break; } }
  }
  for ( const c of levelled ) c.name = asClass(c.name) ?? titled(c.name);
  const droid = /\bdroid\b/i.test(line) || (degree !== null);
  species = titled(species.replace(/\b(?:Aquatic|Airborne|Arctic|Desert|Subterranean|Space-Dwelling)\b/gi, "").replace(/\bdroid\b/i, "").replace(/\s+/g, " ").trim());
  const kind = levelled.some(c => c.name === "Beast") ? "beast" : droid ? "droid" : levelled.every(c => c.name === "Nonheroic") && levelled.length ? "nonheroic" : "heroic";

  const defenses = one("defenses"), abil = one("abilities");
  const score = key => { const m = new RegExp(`\\b${ABILITY_WORDS[key]}\\s*:?\\s*(\\d+|-)`, "i").exec(abil); return (m && (m[1] !== "-")) ? Number(m[1]) : null; };
  const powerLine = one("powers");
  const block = {
    name, cl, size: sizeWord.toLowerCase(), species, classes: levelled, kind, line, degree,
    hp: num(one("hp"), /^\s*([\d,]+)/), threshold: num(one("threshold"), /^\s*([\d,]+)/),
    reflex: num(defenses, /Ref(?:lex)?(?: Defense)?\s*:?\s*(\d+)/i), flatFooted: num(defenses, /flat-footed\s*:?\s*(\d+)/i), fortitude: num(defenses, /Fort(?:itude)?(?: Defense)?\s*:?\s*(\d+)/i), will: num(defenses, /Will(?: Defense)?\s*:?\s*(\d+)/i),
    dr: num(one("dr"), /^\s*(\d+)(?!\s*\(?\s*vs)/i) ?? num(`${one("hp")} ${one("threshold")} ${defenses}`, /\bDR\s*(\d+)/), sr: num(one("sr"), /^\s*(\d+)/) ?? num(`${one("hp")} ${one("threshold")} ${defenses}`, /\bSR\s*(\d+)/),
    initiative: num(one("initiative"), /^\s*([+-]?\s*\d+)/), bab: num(one("bab"), /^\s*([+-]?\s*\d+)/), grapple: num(one("grapple"), /^\s*([+-]?\s*\d+)/),
    darkSide: num(one("darkSide"), /^\s*(\d+)/), forcePoints: num(one("forcePoints"), /^\s*(\d+)/), destiny: num(one("destiny"), /^\s*(\d+)/),
    abilities: Object.fromEntries(Object.keys(ABILITY_WORDS).map(key => [key, score(key)])),
    speed: one("speed"), senses: [one("senses"), ...(fields.initiative ?? []).map(t => t.replace(/^\s*[+-]?\s*\d+\s*;?\s*/, ""))].filter(Boolean).join("; "), languages: one("languages"), immune: one("immune"),
    melee: fields.melee ?? [], ranged: fields.ranged ?? [],
    attackOptions: listOf(one("attackOptions")), specialActions: listOf(one("specialActions")), specialQualities: listOf(one("specialQualities")), speciesTraits: listOf(one("speciesTraits")), systems: listOf(one("systems")),
    feats: listOf(one("feats")), talents: listOf(one("talents")),
    skills: listOf(one("skills")).map(s => { const m = /^(.*?)\s*([+-]\s*\d+)/.exec(s); return m ? { name: m[1].trim(), total: Number(m[2].replace(/\s+/g, "")) } : { name: s.trim(), total: null }; }).filter(s => s.name),
    powers: listOf(powerLine.replace(/^\s*\([^)]*\)\s*:?\s*/, "").replace(/^:\s*/, "")), useTheForce: num(powerLine, /Use the Force\s*([+-]\s*\d+)/i),
    techniques: listOf(one("techniques")), secrets: listOf(one("secrets")), possessions: listOf(one("possessions")),
    read, unread
  };
  // (A number for a skill named among the senses is that skill's total: "Senses Perception +9".)
  for ( const s of listOf(block.senses) ) { const m = /^(Perception|Use the Force)\s*([+-]\s*\d+)$/i.exec(s); if ( m && !block.skills.some(k => norm(k.name) === norm(m[1])) ) block.skills.push({ name: titled(m[1].toLowerCase()).replace("The", "the"), total: Number(m[2].replace(/\s+/g, "")), fromSenses: true }); }
  if ( (block.initiative !== null) && !block.skills.some(k => norm(k.name) === "initiative") ) block.skills.push({ name: "Initiative", total: block.initiative, fromSenses: true });
  return block;
}

/** Whether a reading is enough to build from, and what is missing if not. */
export const lacks = block => [!block.name ? "name" : "", !block.classes.length ? "classes" : "", (block.hp === null) ? "hp" : ""].filter(Boolean);

/* -------------------------------------------- */
/*  2. Putting the actor together               */
/* -------------------------------------------- */

const abilityBase = text => norm(String(text).replace(/\s*\(.*$/, "").replace(/\s*[+-]?\d+(?:\s*squares?)?$/i, ""));
const NOTHING_TO_MAKE = new Set(["autofire", "bonus feat", "bonus trained skill", "bonus talent", "conditional bonus feat", "natural armor", "radiation immunity", "damage reduction"]);
const MODES = { walking: "", flying: "fly", swimming: "swim", climbing: "climb", burrowing: "burrow", fly: "fly", swim: "swim", climb: "climb", burrow: "burrow", walk: "" };
const ALIAS = new Map(Object.entries({ "comlink": "comlink short range", "datapad": "standard datapad", "medpacs": "medpac", "utility belt": "utility belt standard", "utility belt with medpac": "utility belt standard", "binder cuffs": "binder cuffs", "near human": "human" }));
const NATURAL = [[/bite|fang|jaw|beak|gore|horn|tusk|sting|spine|talon|mandible|pincer|quill/i, "piercing"], [/claw|rake|slash/i, "slashing"]];
const TOKEN = { large: 2, huge: 3, gargantuan: 4, colossal: 6 };
const SENSES = { "low-light vision": "lowLightVision", darkvision: "darkvision", scent: "scent", tremorsense: "tremorsense", "motion vision": "motionVision", "force sight": "forceSight", "heat sense": "heatSense", "limited vision": "limitedVision", blind: "sightless" };
const DROID_IMMUNE = ["poison", "disease", "radiation", "atmosphereNoncorrosive", "vacuum", "mindAffecting", "fear", "stun"];
const IMMUNE = { "mind-affecting effects": ["mindAffecting"], "fear effects": ["fear"], "disease": ["disease"], "poison": ["poison"], "radiation": ["radiation"], "stun effects": ["stun"], "stun damage": ["stun"],
  "[mind-affecting] force powers": ["mindAffectingPower"], "sense force": ["senseForce"], "sense surroundings": ["senseSurroundings"], "telepathy": ["telepathy"], "droid traits": DROID_IMMUNE, "droid immunities": DROID_IMMUNE, "vacuum": ["vacuum"],
  "extreme temperatures": ["cold", "heat"], "atmospheric and inhaled hazards": ["atmosphere", "inhaled"], "the force": ["forceWill"] };
const skillKeys = new Map(Object.keys(SAGA.skills ?? {}).map(key => [key.toLowerCase(), key]));
export const skillKey = text => skillKeys.get(letters(text)) ?? null;

/** The choices printed in one bracket: "pistols, simple weapons", "pistols and rifles". What a further bracket holds is not cut up. */
export function choicesOf(detail) {
  const out = []; let depth = 0, cur = "";
  for ( const part of String(detail ?? "").split(/([()[\],;]|\s+(?:and|&)\s+)/i) ) {
    if ( /^[([]$/.test(part) ) depth++; else if ( /^[)\]]$/.test(part) ) depth = Math.max(0, depth - 1);
    if ( !depth && /^(?:[,;]|\s+(?:and|&)\s+)$/i.test(part) ) { out.push(cur); cur = ""; } else cur += part;
  }
  return [...out, cur].map(t => t.trim().replace(/^and\s+/i, "")).filter(Boolean);
}
/** Whether a feat or a talent is taken for one thing chosen: a weapon group, a kind of armor, a skill. */
const takesChoice = doc => { const s = doc.system ?? {}, says = JSON.stringify([s.modifiers ?? [], s.effects ?? [], s.conditionalFeats ?? []]); return [...(s.rules ?? [])].some(r => ["weaponProficiency", "armorProficiency", "skillFocus", "tripleCrit"].includes(r)) || says.includes("@chosen\"") || /^Skill Training$/i.test(doc.name); };

/** An attack line: "Claws (2) +11* (1d8+20)", "blaster rifle +4 (3d8) with Rapid Shot". */
export function attackOf(line) {
  const m = /^(.*?)\s*([+-]\s*\d+)\**\s*\(([^)]*)\)/.exec(String(line).replace(/\s+/g, " ").trim());
  if ( !m ) return null;
  const { base, detail } = split(m[1].trim());
  return { name: singular(base.replace(/^\d+\s+/, "")).trim(), count: Number(/^(\d+)/.exec(detail)?.[1] ?? /^(\d+)\s+/.exec(base)?.[1] ?? 1), bonus: Number(m[2].replace(/\s+/g, "")), dice: /(\d+d\d+)/.exec(m[3])?.[1] ?? "", words: m[3],
    plain: !/\bwith\b/i.test(String(line).slice(m[0].length)) };
}

/** The packs a name of each kind is looked for in. */
export const PACKS_FOR = { class: ["classes"], species: ["species"], feat: ["feats"], talent: ["talents"], power: ["force-powers"], lore: ["force-lore"], system: ["droid-systems"], thing: ["weapons", "armor", "equipment"], attack: ["weapons"] };

/**
 * Build an NPC's data from a block that was read.
 * @param {object} block                   From readBlock
 * @param {Object<string, Map>} packs      For each pack, its entries as plain data by norm(name): classes, species, feats, talents, force-powers,
 *                                         force-lore, weapons, armor, equipment, droid-systems; `abilities` (optional): the Creature Abilities, an array
 * @param {Map<string, object|null>} [picks]  The GM's own choices, by the key of a match: { pack, doc }, or null for "none of them"
 * @returns {{ actor: object, matches: object[], notes: string[], listed: object }}
 *   matches: { key, kind, text, pack, name, choice } ; name null when nothing was found
 */
export function assemble(block, packs, picks = new Map()) {
  const b = block, embedded = [], notes = [], matches = [];
  const get = (pack, name) => packs[pack]?.get(norm(name)) ?? null;
  const add = (doc, changes = {}, rename = null) => {
    const copy = JSON.parse(JSON.stringify(doc));
    delete copy._id; delete copy._stats; delete copy.ownership; delete copy.folder;
    if ( rename ) copy.name = rename;
    Object.assign(copy.system ??= {}, changes);
    copy.sort = (embedded.length + 1) * 1000;
    embedded.push(copy);
    return copy;
  };
  /** One name of the block, looked up: the GM's own choice first, then the finder. Noted either way. */
  const look = (kind, text, finder, word) => {
    const key = `${kind}:${matches.filter(m => m.kind === kind).length}:${norm(text)}`;
    const own = picks.has(key) ? picks.get(key) : undefined;
    const found = (own === undefined) ? finder() : own ? { doc: own.doc, pack: own.pack, choice: "", name: own.doc.name, quantity: 1, picked: true } : null;
    matches.push({ key, kind, text, pack: found?.pack ?? "", name: found ? (found.name ?? found.doc.name) : null, choice: found?.choice ?? "", picked: own !== undefined });
    if ( !found && word ) notes.push(`${word}: ${text}`);
    return found;
  };
  const findChosen = (pack, entry) => {
    const full = get(pack, entry);
    if ( full ) return { doc: full, pack, choice: "", name: full.name };
    const { base, detail } = split(entry), doc = get(pack, base);
    return doc ? { doc, pack, choice: detail, name: detail ? `${doc.name} (${cased(detail)})` : doc.name } : null;
  };
  const findThing = (entry, among = PACKS_FOR.thing) => {
    const text = singular(entry.replace(/\s+/g, " ").trim()), { base, detail } = split(text);
    const count = /^(\d+)\b/.exec(detail) ?? /^(\d+)\s+/.exec(base), plain = base.replace(/^\d+\s+/, "");
    for ( const name of [text, base, plain, plain.replace(/\s+with\s+.*$/i, ""), ALIAS.get(norm(plain)) ?? ""].filter(Boolean) ) for ( const pack of among ) { const doc = get(pack, name); if ( doc ) return { doc, pack, quantity: count ? Number(count[1]) : 1 }; }
    return null;
  };
  /**
   * An entry with several choices in one bracket, "(pistols, simple weapons)", is as many entries, each with its own: where the thing takes
   * a choice, or where each has an entry of its own in the compendium. Anything else stays as it is printed.
   */
  const eachChoice = (pack, entry) => {
    if ( get(pack, entry) ) return [entry];
    const { base, detail } = split(entry), parts = choicesOf(detail);
    if ( parts.length < 2 ) return [entry];
    const each = parts.map(part => `${base} (${part})`), doc = get(pack, base);
    return ((doc && takesChoice(doc)) || each.every(name => get(pack, name))) ? each : [entry];
  };
  const beast = b.kind === "beast", droid = b.kind === "droid";

  for ( const c of b.classes ) { const found = look("class", `${c.name} ${c.levels}`, () => { const doc = get("classes", c.name); return doc ? { doc, pack: "classes" } : null; }, "Class not in the compendium"); if ( found ) add(found.doc, { levels: c.levels }); }
  const level = b.classes.reduce((sum, c) => sum + c.levels, 0);

  // Its species: the listed ability scores have the species' own adjustments in them, which the system adds itself.
  let adjust = {};
  if ( !beast && b.species ) {
    const found = look("species", b.species, () => { const doc = get("species", b.species) ?? get("species", ALIAS.get(norm(b.species)) ?? ""); return doc ? { doc, pack: "species" } : null; }, "Species not in the compendium");
    if ( found ) { add(found.doc); adjust = found.doc.system?.abilities ?? {}; }
  }
  // A droid with no chassis for a species: its listed scores have its degree's and its size's adjustments in them, which the system adds as well.
  if ( droid && !embedded.some(i => i.type === "species") ) for ( const source of [SAGA.droidDegrees?.[b.degree] ?? {}, SAGA.droidSizes?.[b.size]?.abilities ?? {}] ) for ( const [key, by] of Object.entries(source) ) adjust = { ...adjust, [key]: (adjust[key] ?? 0) + by };
  const trained = new Set(b.skills.filter(s => !s.fromSenses).map(s => skillKey(s.name)).filter(Boolean));
  for ( const [pack, list, kind, word] of [["feats", b.feats, "feat", "Feat not in the compendium"], ["talents", b.talents, "talent", "Talent not in the compendium"]] ) for ( const entry of list.map(tidy).flatMap(text => (!text || /^unassigned/i.test(text)) ? [] : eachChoice(pack, text)) ) {
    const found = look(kind, entry, () => findChosen(pack, entry), word);
    if ( !found ) continue;
    const rules = [...(found.doc.system?.rules ?? [])], skill = found.choice ? skillKey(found.choice) : null, changes = {};
    if ( skill && (rules.includes("skillFocus") || /^Skill Training$/i.test(found.doc.name)) ) changes.chosenSkill = skill;
    else if ( found.choice ) changes.weaponGroup = rules.includes("armorProficiency") ? found.choice.toLowerCase() : cased(found.choice);
    if ( skill && /^Skill Training$/i.test(found.doc.name) ) trained.add(skill);
    add(found.doc, changes, found.picked ? null : found.name);
  }
  for ( const raw of b.powers ) {
    const entry = tidy(raw), { base, detail } = split(entry);
    if ( !base ) continue;
    const found = look("power", entry, () => { const doc = get("force-powers", base); return doc ? { doc, pack: "force-powers" } : null; }, "Force power not in the compendium");
    if ( found ) for ( let i = 0; i < Math.min(Number(/^(\d+)/.exec(detail)?.[1] ?? 1), 6); i++ ) add(found.doc);
  }
  if ( b.powers.length ) trained.add("useTheForce");
  for ( const raw of [...(b.techniques ?? []), ...(b.secrets ?? [])] ) { const entry = tidy(raw), found = look("lore", entry, () => { const doc = get("force-lore", split(entry).base) ?? get("force-lore", entry); return doc ? { doc, pack: "force-lore" } : null; }, "Force technique or secret not in the compendium"); if ( found ) add(found.doc); }
  // A droid's own systems.
  for ( const raw of b.systems ?? [] ) {
    const entry = tidy(raw);
    const found = look("system", entry, () => { const t = singular(entry), { base } = split(t), plain = base.replace(/^\d+\s+/, ""); const doc = [t, base, plain, plain.replace(/\s+(?:locomotion|appendages?)$/i, "")].map(n => get("droid-systems", n)).find(Boolean); return doc ? { doc, pack: "droid-systems", quantity: Number(/^(\d+)\s+/.exec(base)?.[1] ?? 1) } : null; }, "Droid system not in the compendium");
    if ( found ) { const copy = add(found.doc); if ( (found.quantity > 1) && ("quantity" in (copy.system ?? {})) ) copy.system.quantity = found.quantity; }
  }

  // What it carries. A sum of credits is its purse (and "1,000 credits" was cut in two at its comma).
  let credits = 0;
  const carried = [];
  for ( let i = 0; i < b.possessions.length; i++ ) {
    let entry = tidy(b.possessions[i]);
    if ( /^\d{1,3}$/.test(entry) && /^\d{3}\b/.test(tidy(b.possessions[i + 1] ?? "")) ) entry = entry + tidy(b.possessions[++i]);
    const money = /^([\d,]+)\s*credits?\b/i.exec(entry);
    if ( money ) { credits += Number(money[1].replace(/,/g, "")); continue; }
    if ( entry ) carried.push(entry);
  }
  for ( const entry of carried ) {
    const found = look("thing", entry, () => findThing(entry), null);
    if ( !found ) { notes.push(`Carries: ${split(entry).base}`); continue; }
    if ( found.doc.type === "armor" ) add(found.doc, { equipped: true, carry: "worn" });
    else {
      const inHand = (found.doc.type === "weapon") && !embedded.some(e => (e.type === "weapon") && (e.system.carry === "held"));
      const s = found.doc.system ?? {}, both = !!(s.oneHandPenalty || s.stock || /^(rifles|heavy weapons)$/i.test(s.group ?? "") || (s.hands === 2));
      const copy = add(found.doc, { carry: inHand ? "held" : "carried", ...(inHand ? { hands: both ? 2 : 1 } : {}) });
      if ( (found.quantity > 1) && ("quantity" in copy.system) ) copy.system.quantity = found.quantity;
    }
  }
  // Its attacks: a weapon it was not listed as carrying is added; an attack that is no weapon is its own body's.
  const attacks = [];
  for ( const [lines, ranged] of [[b.melee, false], [b.ranged, true]] ) for ( const line of lines ) for ( const part of line.split(/\s+(?:and|or)\s+(?=[A-Za-z])/) ) {
    const a = attackOf(tidy(part));
    if ( !a || !a.name ) { if ( part.trim() ) notes.push(`Attack: ${part.trim()}`); continue; }
    attacks.push({ ...a, ranged });
    if ( /^unarmed/i.test(a.name) ) continue;
    if ( embedded.some(e => (e.type === "weapon") && (norm(e.name) === norm(a.name))) ) continue;
    const found = look("attack", a.name, () => { const f = findThing(a.name, PACKS_FOR.attack); return (f && !f.doc.system?.natural) ? f : null; }, null);
    if ( found ) { add(found.doc, { carry: "carried" }); continue; }
    if ( !a.dice ) { notes.push(`Attack: ${part}`); continue; }
    // (A creature's own body, or a thing no compendium has: made from the line, so the attack is there.)
    const type = NATURAL.find(([re]) => re.test(a.name))?.[1] ?? "bludgeoning", body = beast || NATURAL.some(([re]) => re.test(a.name)) || /slam|fist|tail|kick|stomp|trample|tentacle|wing|hoof|unarmed/i.test(a.name);
    Object.assign(matches.at(-1), { natural: true, body });
    add({ name: cased(a.name), type: "weapon", img: body ? "icons/svg/pawprint.svg" : "icons/svg/sword.svg", system: {} }, { natural: body, ranged, range: ranged ? "thrown" : "", damage: a.dice, damageType: ranged ? "" : type, group: "", carry: "held", hands: 0,
      description: `<p>${a.count > 1 ? `${a.count} of them. ` : ""}Listed at ${a.bonus >= 0 ? "+" : ""}${a.bonus} to hit, ${a.words}.</p>` });
  }

  const abilities = Object.fromEntries(Object.keys(SAGA.abilities).map(key => [key, { value: Math.max(0, (b.abilities[key] ?? 10) - (adjust[key] ?? 0)) }]));
  // Its abilities, from the Creature Abilities pack: each under the plain name its block gives it.
  const covered = new Set();
  for ( const c of embedded.filter(i => i.type === "class") ) for ( const feature of c.system.features ?? [] ) covered.add(abilityBase(feature.name));
  for ( const doc of (packs.abilities ?? []).filter(d => (d.flags?.[ID]?.creatures ?? []).some(n => norm(n) === norm(b.name))) ) {
    const mine = doc.flags[ID], copy = add(doc, {}, mine.plain ?? doc.name);
    delete copy.flags;
    for ( const name of mine.covers ?? [mine.plain ?? doc.name] ) covered.add(abilityBase(name));
  }
  const speed = Number(/(\d+)\s*Squares?/i.exec(b.speed)?.[1] ?? (/immobile/i.test(b.speed ?? "") ? 0 : 6));
  // Other ways of moving named with the speed: "4 squares (walking), 10 squares (flying)", "fly 8 squares". What follows a semicolon are feats.
  const [speedPart, ...afterSpeed] = String(b.speed ?? "").split(";");
  const speeds = [], speedRest = [];
  for ( const [i, part] of speedPart.split(",").map(s => s.trim()).filter(Boolean).entries() ) {
    const m = /^(?:(fly|swim|climb|burrow|walk)\s+)?(\d+)\s*Squares?\s*(?:\((.*)\))?$/i.exec(part), mode = m ? MODES[(m[1] ?? /^[a-z]+/i.exec(m[3] ?? "")?.[0] ?? "walking").toLowerCase()] : undefined;
    if ( m && mode ) speeds.push({ mode, squares: Number(m[2]) });
    else if ( !(m && (mode === "") && (i === 0)) ) speedRest.push(part);
  }
  for ( const name of afterSpeed.join(";").split(/[,;]/).map(tidy).filter(Boolean) ) if ( !embedded.some(i => norm(i.name) === norm(name)) && !covered.has(abilityBase(name)) ) speedRest.push(name);
  const drNamed = Math.max(0, ...[...b.speciesTraits, ...(b.specialQualities ?? [])].map(s => /^Damage Reduction\s+(\d+)(?!\s*vs)/i.exec(tidy(s))).filter(Boolean).map(m => Number(m[1])));
  const dr = Math.max(b.dr ?? 0, drNamed);
  const short = list => list.map(tidy).filter(Boolean).filter(e => !covered.has(abilityBase(e)) && !NOTHING_TO_MAKE.has(abilityBase(e)) && !SENSES[split(e).base.toLowerCase()] && !embedded.some(i => ["feat", "talent", "forcePower"].includes(i.type) && (norm(i.name) === norm(split(e).base) || norm(i.name) === norm(e))))
    .map(e => { const p = split(e); return (p.detail.length > 40) ? p.base : e; });
  const speciesKnows = new Set(embedded.filter(i => i.type === "species").flatMap(i => [...(i.system.knows ?? [])]).map(norm));
  const languages = String(b.languages ?? "").split(/[,;]/).map(s => s.trim()).filter(s => s && !/unassigned/i.test(s) && !speciesKnows.has(norm(s))).map(cased);
  const senseNames = String(b.senses ?? "").split(/[,;]/).map(s => s.trim()).filter(Boolean);
  const senseKinds = [...new Set(senseNames.map(s => SENSES[s.replace(/\s*\(.*\)\s*$/, "").toLowerCase()]).filter(Boolean))];
  const ownSpecies = embedded.find(i => i.type === "species");
  const senses = senseKinds.filter(kind => ![...(ownSpecies?.system.rules ?? [])].includes(kind)).map(kind => ({ kind, range: null }));
  // A Force technique named among the senses is the technique itself, on the actor.
  const senseRest = senseNames.filter(s => !SENSES[s.replace(/\s*\(.*\)\s*$/, "").toLowerCase()] && !/^(Perception|Use the Force)\b/i.test(s)).filter(s => {
    const lore = get("force-lore", s.replace(/\s*\(.*\)\s*$/, ""));
    if ( lore && !embedded.some(i => i.name === lore.name) ) add(lore);
    return !lore;
  });
  const given = new Set(embedded.flatMap(i => [...(i.system?.immune ?? [])]));
  const immunities = [], immuneRest = [];
  let immuneLine = String(b.immune ?? "");
  if ( /Mild,\s*Moderate,?\s*and Severe Radiation/i.test(immuneLine) ) { immunities.push({ kind: "radiation", upTo: 3, note: "" }); immuneLine = immuneLine.replace(/Mild,\s*Moderate,?\s*and Severe Radiation/i, ""); }
  for ( const part of immuneLine.split(/[,;]/).map(s => s.trim()).filter(Boolean) ) {
    const note = /\(([^)]*)\)\s*$/.exec(part)?.[1] ?? "", keys = IMMUNE[part.replace(/\s*\(.*\)\s*$/, "").toLowerCase()];
    if ( !keys ) { immuneRest.push(part); continue; }
    // (A droid has what droids are immune to by being one.)
    for ( const kind of keys ) if ( !given.has(kind) && !immunities.some(i => i.kind === kind) && !(droid && DROID_IMMUNE.includes(kind)) ) immunities.push({ kind, upTo: null, note: note.toLowerCase() });
  }
  const facts = [
    b.line, speedRest.length ? `Speed: ${speedRest.join(", ")}` : "", senseRest.length ? `Senses: ${senseRest.join(", ")}` : "", immuneRest.length ? `Immune: ${immuneRest.join(", ")}` : "",
    b.darkSide ? `Dark Side Score ${b.darkSide}` : "", b.destiny ? `Destiny Points ${b.destiny}` : "", b.sr ? `Shield Rating ${b.sr}` : "",
    short(b.attackOptions).length ? `Attack options: ${short(b.attackOptions).join(", ")}` : "", short(b.specialActions).length ? `Special actions: ${short(b.specialActions).join(", ")}` : "",
    short(b.specialQualities).length ? `Special qualities: ${short(b.specialQualities).join(", ")}` : "", short(b.speciesTraits).length ? `Species traits: ${short(b.speciesTraits).join(", ")}` : "",
    ...(b.unread ?? []).map(l => `Not read: ${l}`)
  ].filter(Boolean);
  const esc = t => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const cl = Number(String(b.cl).split("/")[0]) || 0;
  const listed = { kind: b.kind, cl, hp: b.hp, ...(b.speed ? { speed } : {}), threshold: b.threshold, reflex: b.reflex, fortitude: b.fortitude, will: b.will, bab: b.bab, initiative: b.initiative, ...(b.grapple !== null ? { grapple: b.grapple } : {}), ...(droid && b.degree ? { degree: b.degree } : {}),
    skills: Object.fromEntries(b.skills.filter(s => !s.fromSenses).map(s => [skillKey(s.name), s.total]).filter(([key, total]) => key && (total !== null))),
    // (Totals a block gives outside its line of skills: its Initiative, a Perception among its senses.)
    seen: Object.fromEntries(b.skills.filter(s => s.fromSenses).map(s => [skillKey(s.name), s.total]).filter(([key, total]) => key && (total !== null))),
    attacks: attacks.filter(a => a.plain).map(a => ({ name: a.name, bonus: a.bonus, ranged: a.ranged })) };
  const actor = {
    name: b.name, type: "npc", img: beast ? "icons/svg/pawprint.svg" : "icons/svg/mystery-man.svg",
    system: {
      level, size: (b.size in (SAGA.sizes ?? {})) ? b.size : "medium", abilities, clManual: cl, noConstitution: b.abilities.con === null,
      ...(droid ? { hasDroidSystems: true, droid: { degree: b.degree ?? 0 } } : {}),
      hp: { value: b.hp ?? 0, max: b.hp ?? 0, bonus: 0, temp: 0 }, speed, speeds, languages, senses, immunities, damageReduction: dr, credits,
      forcePoints: { value: b.forcePoints ?? 0 }, ...(b.darkSide ? { darkSide: b.darkSide } : {}), ...(b.destiny ? { destinyPoints: { value: b.destiny } } : {}),
      threshold: { misc: 0 }, defenses: { reflex: { misc: 0 }, fortitude: { misc: 0 }, will: { misc: 0 } },
      skills: Object.fromEntries([...trained].map(key => [key, { trained: true }])),
      notes: `<p>${facts.map(esc).join("</p><p>")}</p>${notes.length ? `<ul>${notes.map(n => `<li>${esc(n)}</li>`).join("")}</ul>` : ""}`
    },
    prototypeToken: { name: b.name, actorLink: false, disposition: beast ? -1 : 0, width: TOKEN[b.size] ?? 1, height: TOKEN[b.size] ?? 1 },
    items: embedded, flags: { [ID]: { listed } }
  };
  return { actor, matches, notes, listed };
}

/* -------------------------------------------- */
/*  3. The printed numbers beside the system's  */
/* -------------------------------------------- */

/**
 * The numbers of a block beside what the system works out.
 * @param {object} listed  As assemble gives it
 * @param {object} worked  { reflex, fortitude, will, threshold, speed, bab, grapple, skills: {key: total}, attacks: [{name, bonus}] }
 * @returns {object[]}  { key, kind, name, printed, system, differs, holds }: `holds` says the sheet has an adjustment that can keep the printed value
 */
export function compare(listed, worked) {
  const rows = [], row = (key, kind, name, printed, system, holds) => { if ( (printed === null) || (printed === undefined) || (system === null) || (system === undefined) ) return; rows.push({ key, kind, name, printed, system, differs: printed !== system, holds }); };
  for ( const key of ["reflex", "fortitude", "will"] ) row(key, "defense", key, listed[key], worked[key], true);
  row("threshold", "threshold", "", listed.threshold, worked.threshold, true);
  row("speed", "speed", "", listed.speed, worked.speed, !worked.pace?.system);
  row("bab", "bab", "", listed.bab, worked.bab, false);
  row("grapple", "grapple", "", listed.grapple, worked.grapple, false);
  for ( const [key, total] of Object.entries({ ...(listed.seen ?? {}), ...(listed.skills ?? {}) }) ) row(`skill.${key}`, "skill", key, total, worked.skills?.[key], true);
  for ( const [i, a] of (listed.attacks ?? []).entries() ) { const mine = (worked.attacks ?? []).find(w => norm(w.name) === norm(a.name)); row(`attack.${i}`, "attack", a.name, a.bonus, mine?.bonus, false); }
  return rows;
}

/**
 * What makes a sheet show the speed a block prints. That speed is what is left in the armor worn and with a feat's squares on top; the
 * sheet works both out itself, so what it keeps is the base speed.
 * @param {number} printed
 * @param {{ own: number, more: number, slowed: boolean }} pace   The species' speed, the squares something adds, whether the armor slows
 * @returns {{ speed: number, notSlow: boolean }}   notSlow: printed at full speed in armor that slows, so this armor does not
 */
export function baseSpeed(printed, { own = 6, more = 0, slowed = false } = {}) {
  if ( !slowed ) return { speed: Math.max(0, printed - more), notSlow: false };
  const left = n => Math.floor((n + more) * SAGA.carry.speed);
  if ( left(own) === printed ) return { speed: own, notSlow: false };
  if ( (own + more) === printed ) return { speed: own, notSlow: true };
  let speed = 0;
  while ( left(speed) < printed ) speed++;
  return { speed, notSlow: false };
}

/**
 * Hold printed values: the adjustments on the actor's data that make the sheet show them. A beast's Reflex Defense beyond what can be
 * worked out is its hide (natural armor); anyone else's is the defense's own adjustment.
 * @param {object} actor   The data assemble made (changed in place)
 * @param {object[]} rows  From compare: those to hold
 */
export function holdPrinted(actor, rows) {
  const s = actor.system, beast = actor.flags?.[ID]?.listed?.kind === "beast";
  for ( const r of rows ) {
    const by = r.printed - r.system;
    if ( !r.holds || !by ) continue;
    if ( r.kind === "defense" ) { if ( beast && (r.key === "reflex") && (by > 0) ) s.defenses.reflex.naturalArmor = (s.defenses.reflex.naturalArmor ?? 0) + by; else s.defenses[r.key].misc = (s.defenses[r.key].misc ?? 0) + by; }
    else if ( r.kind === "threshold" ) s.threshold.misc = (s.threshold.misc ?? 0) + by;
    else if ( r.kind === "speed" ) {
      const got = baseSpeed(r.printed, r.pace);
      s.speed = got.speed;
      if ( got.notSlow ) for ( const i of actor.items ?? [] ) if ( (i.type === "armor") && (i.system.equipped || (i.system.carry === "worn")) ) i.system.noSpeedPenalty = true;
    }
    else if ( r.kind === "skill" ) { const key = r.key.slice(6); s.skills[key] = { ...(s.skills[key] ?? {}), misc: (s.skills[key]?.misc ?? 0) + by }; }
  }
  return actor;
}

/* -------------------------------------------- */
/*  In the game                                 */
/* -------------------------------------------- */

const PACK_NAMES = ["classes", "species", "feats", "talents", "force-powers", "force-lore", "weapons", "armor", "equipment", "droid-systems"];
let loaded = null;

/** The compendium entries a block's names are matched to, as plain data by name: read once. */
export async function compendiums() {
  if ( loaded ) return loaded;
  const packs = {};
  for ( const name of PACK_NAMES ) { const pack = game.packs.get(`${ID}.${name}`); packs[name] = new Map(pack ? (await pack.getDocuments()).map(d => [norm(d.name), d.toObject()]) : []); }
  const abilities = game.packs.get(`${ID}.abilities`);
  packs.abilities = abilities ? (await abilities.getDocuments()).map(d => d.toObject()) : [];
  return (loaded = packs);
}

/** What the system makes of an actor's data, without making the actor: its defenses, threshold, skills and attacks. */
export async function workedOut(data) {
  const actor = new CONFIG.Actor.documentClass(foundry.utils.deepClone(data)), s = actor.system;
  let attacks = [];
  try {
    const { weaponNumbers, rollContext } = await import("./rolls.mjs"), context = rollContext(actor);
    attacks = actor.items.filter(i => i.type === "weapon").map(i => { const n = weaponNumbers(actor, i, context); return { name: i.name, bonus: n?.attack ?? n?.mod ?? n?.total ?? null }; }).filter(a => Number.isFinite(a.bonus));
  } catch ( err ) { console.warn("saga-edition | NPC from a block: attack numbers not worked out", err); }
  return { reflex: s.defenses?.reflex?.total ?? null, fortitude: s.defenses?.fortitude?.total ?? null, will: s.defenses?.will?.total ?? null, threshold: s.threshold?.total ?? null, speed: s.movement?.total ?? null,
    // (What its speed is made of, and what it bears: see settle. system: a droid's is that of its locomotion, whatever is typed.)
    pace: s.movement ? { more: s.movement.full - s.movement.base, slowed: !!s.armor?.slowed, system: (actor.itemTypes?.droidSystem ?? []).some(i => (i.system.category === "locomotion") && (i.system.speeds?.medium > 0)) } : null,
    load: s.load?.heavy ? s.load.weight : 0, bab: s.bab ?? null, grapple: s.grapple?.total ?? null,
    skills: Object.fromEntries(Object.entries(s.skills ?? {}).map(([key, k]) => [key, k?.total ?? null])), attacks };
}

/**
 * The numbers side by side, and the actor's data with the chosen ones held as printed. In two steps, because one number rests on another:
 * the defenses first, then (with those held) the Damage Threshold, which rests on Fortitude Defense, and the rest.
 * @param {object} data            From assemble (left as it is)
 * @param {(row: object) => boolean} holds   Whether a row that differs is held as printed
 * @returns {Promise<{rows: object[], data: object}>}
 */
export async function settle(data, holds, work = workedOut) {
  const out = foundry.utils.deepClone(data), listed = out.flags[ID].listed;
  // Its figures were printed with its own gear on: where that would be a heavy load, it does not weigh on it.
  let now = await work(out);
  if ( now.load ) { out.system.loadOwn = now.load; now = await work(out); }
  // The speed printed may be what armor or a feat makes of its species' own: then that is the speed it has.
  const own = out.items?.find(i => i.type === "species")?.system?.speed ?? 6;
  if ( now.pace && !now.pace.system && (listed.speed !== undefined) && (now.speed !== listed.speed) && (own !== out.system.speed) ) {
    const typed = out.system.speed;
    out.system.speed = own;
    if ( (await work(out)).speed !== listed.speed ) out.system.speed = typed;
  }
  const first = compare(listed, await work(out)).filter(r => r.kind === "defense");
  holdPrinted(out, first.filter(r => r.differs && r.holds && holds(r)));
  const worked = await work(out), rest = compare(listed, worked).filter(r => r.kind !== "defense").map(r => (r.kind === "speed") ? { ...r, pace: { ...worked.pace, own } } : r);
  holdPrinted(out, rest.filter(r => r.differs && r.holds && holds(r)));
  return { rows: [...first, ...rest], data: out };
}

/** Open the window. GM only. */
export async function openNpcPaste(text = "") {
  if ( !game.user.isGM ) return null;
  const { PasteWindow } = await import("./npc-paste-window.mjs");
  const app = foundry.applications.instances.get("saga-npc-paste") ?? new PasteWindow();
  if ( text ) { app.text = text; app.block = null; }
  app.render({ force: true });
  return app;
}

export function registerNpcPaste() {
  addTool("sagaNpcPaste", { group: "encounter", title: "SAGA.NpcPaste.title", icon: "saga-art saga-art-npc-paste", gm: true, open: () => openNpcPaste() });
}
