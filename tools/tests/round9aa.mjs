// Round 9 (helper AA): what was left of Aid Another, and four small things. node tools/tests/round9aa.mjs "<system folder>"
// Pure parts read out of files that need the whole of Foundry, and the pack data they rest on.
import fs from "node:fs";
const sys = process.argv[2] ?? ".";
let pass = 0, fail = 0;
const eq = (n, a, b) => { if ( JSON.stringify(a) === JSON.stringify(b) ) pass++; else { fail++; console.log("FAIL", n, JSON.stringify(a), "want", JSON.stringify(b)); } };
const cut = (file, from, to) => { const t = fs.readFileSync(`${sys}/module/${file}`, "utf8"), a = t.indexOf(from), b = t.indexOf(to, a); if ( a < 0 || b < 0 ) throw new Error(`not found: ${from}`); return t.slice(a, b + to.length); };
const read = f => JSON.parse(fs.readFileSync(`${sys}/packs/_source/${f}.json`, "utf8"));
const ID = "saga-edition";

// A check of an ability uses up only what was waiting for that ability (Aid Another on an ability check).
const spentByCheck = new Function(`${cut("effects.mjs", "export function spentByCheck", "\n}\n").replace("export ", "")}; return spentByCheck;`)();
eq("ability check: its own line is spent", spentByCheck([{ target: "ability.str" }], "ability.str", false), true);
eq("ability check: another ability's is kept", spentByCheck([{ target: "ability.dex" }], "ability.str", false), false);
eq("ability check: a skill's line is kept", spentByCheck([{ target: "skill.all" }], "ability.str", false), false);
eq("skill check: as before", [spentByCheck([{ target: "skill.mechanics" }], "mechanics", false), spentByCheck([{ target: "skill.all" }], "mechanics", false), spentByCheck([{ target: "ability.str" }], "mechanics", false)], [true, true, false]);

// Link: only between two creatures one of whom carries the effect from the other.
const boundBy = new Function("ID", `${cut("triggers.mjs", "export const boundBy", ";\n").replace("export ", "")} return boundBy;`)(ID);
const who = (uuid, effects = []) => ({ uuid, effects: effects.map(([name, from, active = true]) => ({ name, active, flags: { [ID]: { fromActor: from } } })) });
const owner = who("A"), partner = who("B", [["Link: Linked", "A"], ["Something", "C"]]), other = who("C", [["Link: Linked", "D"]]);
eq("bound either way round", [boundBy(owner, partner), boundBy(partner, owner)], [["Link: Linked"], ["Link: Linked"]]);
eq("another's link does not bind", boundBy(owner, other), []);
eq("an effect switched off does not bind", boundBy(owner, who("B", [["Link: Linked", "A", false]])), []);
const setsOffText = cut("triggers.mjs", "export function setsOff", "\n}\n").replace("export ", "");
const setsOff = new Function("SAGA", `${setsOffText}; return setsOff;`)({ sizes: {} });
const def = { trigger: "allyCheck", triggerTags: ["useTheForce"], triggerBound: "Link: Linked" }, ev = more => ({ keys: new Set(["allyCheck"]), tags: ["useTheForce"], ...more });
eq("Link's reaction: only for the linked", [setsOff(def, ev({ bound: ["Link: Linked"] })), setsOff(def, ev({ bound: [] })), setsOff(def, ev({})), setsOff({ ...def, triggerBound: "" }, ev({}))], [true, false, false, true]);

// Droid work: whom the GM is offered.
const workersNear = new Function(`${cut("droid.mjs", "export function workersNear", "\n}\n").replace("export ", "")}; return workersNear;`)();
const people = [{ id: "a", hasPlayerOwner: true }, { id: "b" }, { id: "c" }, { id: "d" }];
eq("a player: all of their own", workersNear(people, { gm: false }).map(a => a.id), ["a", "b", "c", "d"]);
eq("the GM: on the scenes named, and the players' characters", workersNear(people, { gm: true, scenes: [{ tokens: [{ actorId: "c" }] }, null, { tokens: [{ actor: { id: "d" } }] }] }).map(a => a.id), ["a", "c", "d"]);
eq("the GM with nobody near", workersNear(people.slice(1), { gm: true, scenes: [] }), []);

// A toxin through bare skin spares one in sealed armor.
const immuneTo = new Function("immunityTo", `${cut("hazards.mjs", "export function immuneTo", "\n}\n").replace("export ", "")}; return immuneTo;`)(() => null);
eq("bare skin only", [immuneTo({ bareSkinOnly: true }, { sealed: true }), immuneTo({ bareSkinOnly: true }, { sealed: false }), immuneTo({}, { sealed: true }), immuneTo({ livingOnly: true }, { droid: true })], [true, false, false, true]);
eq("Fear Toxin works on bare skin", read("abilities/fear-toxin").bareSkinOnly ?? read("abilities/fear-toxin").system.bareSkinOnly, true);
eq("the moss's tentacle takes hold as the Sarlacc's does", (s => [s.onDamage, s.grabs, s.sizeUpTo, s.damage, s.effects.map(e => e.trigger)])(read("abilities/tentacle-grab-gray-fear-moss").system), [["Tentacle"], "grapple", "huge", "", ["holdingTurnStart", "holdingTurnStart", "holdingTurnStart"]]);

// A creature's own copy of an ability is the Creature Abilities pack's: one that falls behind does none of what was built since.
// (Two creatures have two abilities of the pack under one plain name: the copy is then one of them.)
const npcs = new Map(fs.readdirSync(`${sys}/packs/_source/npcs`).filter(f => f.endsWith(".json")).map(f => { const d = JSON.parse(fs.readFileSync(`${sys}/packs/_source/npcs/${f}`, "utf8")); return [d.name, d]; }));
const behind = [], byCopy = new Map();
for ( const f of fs.readdirSync(`${sys}/packs/_source/abilities`) ) { const ab = JSON.parse(fs.readFileSync(`${sys}/packs/_source/abilities/${f}`, "utf8")), mine = ab.flags?.[ID] ?? {};
  for ( const creature of mine.creatures ?? [] ) { const all = npcs.get(creature)?.items ?? [], copy = all.find(i => (i.name === (mine.plain ?? ab.name)) && (i.type === ab.type)) ?? all.find(i => i.name === (mine.plain ?? ab.name)); if ( !copy ) continue;
    const key = `${creature}: ${copy.name}`, ok = JSON.stringify(copy.system) === JSON.stringify(ab.system); byCopy.set(key, (byCopy.get(key) ?? false) || ok); } }
for ( const [key, ok] of byCopy ) if ( !ok ) behind.push(key);
eq("no creature's ability is behind the Creature Abilities pack", behind, []);

// A reroll undoes what the natural 1 did: weaponFumbles says what it did, weaponUnfumbles is there to take it back.
const parts = fs.readFileSync(`${sys}/module/parts.mjs`, "utf8"), rolls = fs.readFileSync(`${sys}/module/rolls.mjs`, "utf8");
eq("the card keeps what its natural 1 did, and the reroll reads it", [/return \(did\.out \|\| did\.broken\) \? did : null;/.test(parts), /export async function weaponUnfumbles/.test(parts), /roll\.fumbled/.test(rolls), /weaponUnfumbles\(actor, wpn, was\.fumbled\)/.test(rolls)], [true, true, true, true]);
// The crystal's natural roll is a target of its own.
eq("power.regainOn is the crystal's; power.regain is Recall's", [read("upgrades/dantari-crystal").system.modifiers.filter(m => m.target === "power.regainOn").length, read("upgrades/dantari-crystal").system.modifiers.filter(m => m.target === "power.regain").length, read("talents/jedi-consular--recall").system.modifiers.some(m => m.target === "power.regain")], [2, 0, true]);
console.log(`${pass} pass ${fail} fail`);
process.exit(fail ? 1 : 0);
