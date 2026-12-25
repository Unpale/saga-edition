// Round 9 (helper X): Aid Another. node tools/tests/round9x.mjs "<system folder>"
// What a helper adds to help by type, typed bonuses against the roller's standing ones, how long a heavier suppression lasts, and the pack data.
import { pathToFileURL } from "node:url";
import fs from "node:fs";
const sys = process.argv[2] ?? ".";
const M = await import(pathToFileURL(sys + "/module/modifiers.mjs"));
let pass = 0, fail = 0;
const eq = (n, a, b) => { if ( JSON.stringify(a) === JSON.stringify(b) ) pass++; else { fail++; console.log("FAIL", n, JSON.stringify(a), "want", JSON.stringify(b)); } };
// Pure functions read out of files that need the whole of Foundry.
const cut = (file, from, to) => { const t = fs.readFileSync(`${sys}/module/${file}`, "utf8"), a = t.indexOf(from), b = t.indexOf(to, a); if ( a < 0 || b < 0 ) throw new Error(`not found: ${from}`); return t.slice(a, b); };
const heavyHinder = (0, eval)(`(${cut("rolls.mjs", "export function heavyHinder", "\n}\n").replace("export function heavyHinder", "function") }\n})`);
const fx = new Function("rollModifiers", `${cut("effects.mjs", "export function aidGiven", "/** The tag of the roll").replace(/export /g, "")}; return { aidGiven, aidOnRoll, processorOf };`)(M.rollModifiers);

const item = (name, modifiers, more = {}) => ({ name, id: name, type: "feat", system: { modifiers, ...more } });
const actorOf = (...items) => ({ items, system: { modifiers: M.collectModifiers(items) } });
const line = (target, value, more = {}) => ({ target, value, formula: "", type: "", condition: "", group: "", useSkill: "", ...more });

// Rapport and Coordinate are both insight: the better counts, and it is kept apart from what has no type.
const rapport = item("Rapport", [line("aid.given", 2, { type: "insight" })]), coordinate = n => item("Coordinated", [line("aid.given", n, { type: "insight" })]);
eq("nothing", fx.aidGiven(actorOf(), ["attack"]), { plain: 0, typed: {} });
eq("Rapport", fx.aidGiven(actorOf(rapport), ["attack"]), { plain: 0, typed: { insight: 2 } });
eq("Rapport and Coordinate 1", fx.aidGiven(actorOf(rapport, coordinate(1)), ["mechanics"]), { plain: 0, typed: { insight: 2 } });
eq("Rapport and Coordinate 3", fx.aidGiven(actorOf(rapport, coordinate(3)), ["mechanics"]), { plain: 0, typed: { insight: 3 } });
// What is tied to a skill or to attacks counts only there, and adds to the typed part.
const adept = item("Adept Assistant", [line("aid.given", 3, { onlyFor: ["mechanics", "pilot", "useComputer"] })]), pack = item("Pack Hunter", [line("aid.given", 2)]);
eq("Adept Assistant on Mechanics", fx.aidGiven(actorOf(adept, rapport), ["mechanics"]), { plain: 3, typed: { insight: 2 } });
eq("Adept Assistant on Use Computer", fx.aidGiven(actorOf(adept), ["usecomputer"]).plain, 3);
eq("Adept Assistant on an attack", fx.aidGiven(actorOf(adept, pack), ["attack"]), { plain: 2, typed: {} });
// Help given as a reaction is one number on a roll already made: a typed part counts by what it is over the helped one's own.
const helped = n => ({ system: { modifiers: { byType: { "skill.knowledgeTactics": { insight: n } } } } });
eq("reaction help, Rapport", fx.aidOnRoll(actorOf(rapport), actorOf(), "skill.knowledgeTactics", ["knowledgetactics"]), 2);
eq("reaction help against an insight bonus of 1", fx.aidOnRoll(actorOf(rapport), helped(1), "skill.knowledgeTactics", ["knowledgetactics"]), 1);
eq("reaction help against an insight bonus of 4", fx.aidOnRoll(actorOf(rapport, pack), helped(4), "skill.knowledgeTactics", ["knowledgetactics"]), 2);
// Synchronized Fire Circuits: +5 in place of +2 for a droid run by the same Remote Processor, and for no other.
const receiver = to => ({ name: "Remote Receiver", type: "droidSystem", system: { link: "receiver", linkedTo: to, modifiers: [] } });
const circuits = { name: "Synchronized Fire Circuits", id: "sfc", type: "droidSystem", system: { modifiers: [line("aid.given", 3, { when: ["sameProcessor"] })] } };
const droid = (to, ...more) => { const items = [receiver(to), ...more]; return { items, system: { modifiers: M.collectModifiers(items) } }; };
const a = droid("Actor.P1", circuits), b = droid("Actor.P1"), other = droid("Actor.P2"), free = actorOf();
eq("the link", [fx.processorOf(a), fx.processorOf(free)], ["Actor.P1", ""]);
eq("same processor", fx.aidGiven(a, ["attack"], b).plain, 3);
eq("another processor", fx.aidGiven(a, ["attack"], other).plain, 0);
eq("no receiver on the helped", fx.aidGiven(a, ["mechanics"], free).plain, 0);
eq("nobody named", fx.aidGiven(a, ["mechanics"]).plain, 0);
eq("itself", fx.aidGiven(a, ["mechanics"], a).plain, 0);

// A typed bonus that comes in against one creature is weighed with its type, and against the roller's standing bonus of that type.
const vs = (value, type) => ({ target: "attack.all", value, type, versus: "Actor.Foe", formula: "", condition: "", group: "", useSkill: "" });
const aidedBy = (...lines) => M.collectModifiers([{ name: "Help an ally", system: { modifiers: lines } }]).reminders;
const bonus = (reminders, have = null, against = ["Actor.Foe"]) => M.rollModifiers(reminders, ["attack.ranged"], "", { against, have }).bonus;
eq("help +2 and insight +2", bonus(aidedBy(vs(2, ""), vs(2, "insight"))), 4);
eq("... with an insight bonus of 1 already", bonus(aidedBy(vs(2, ""), vs(2, "insight")), { "attack.ranged": { insight: 1 } }), 3);
eq("... with an insight bonus of 3 already", bonus(aidedBy(vs(2, ""), vs(2, "insight")), { "attack.ranged": { insight: 3 } }), 2);
eq("... a morale bonus does not matter", bonus(aidedBy(vs(2, ""), vs(2, "insight")), { "attack.ranged": { morale: 3 } }), 4);
eq("... against somebody else: nothing", bonus(aidedBy(vs(2, ""), vs(2, "insight")), null, ["Actor.Other"]), 0);
eq("two typed helps of one type: the better", bonus([...aidedBy(vs(2, "insight")), ...M.collectModifiers([{ name: "Other help", system: { modifiers: [vs(3, "insight")] } }]).reminders]), 3);
eq("a penalty against one creature still counts whole", bonus(aidedBy(vs(-2, "insight"))), -2);

// A heavier suppression: each takes the place of the -2, the largest counts, and it lasts as its line says.
const hinder = (...items) => heavyHinder(M.collectModifiers(items));
const isf = item("Improved Suppression Fire", [line("aid.hinder", 5, { until: "turnStart" })]), kth = item("Keep Them Honest", [line("aid.hinder", 5, { until: "turnEnd" })]), old = item("Old line", [line("aid.hinder", 5)]);
eq("none", hinder(), { value: 0, until: "" });
eq("Improved Suppression Fire", hinder(isf), { value: 5, until: "turnStart" });
eq("Keep Them Honest", hinder(kth), { value: 5, until: "turnEnd" });
eq("both: -5 once, the longer", hinder(isf, kth), { value: 5, until: "turnEnd" });
eq("a line that says nothing: the end of the turn", hinder(old), { value: 5, until: "turnEnd" });

// The pack source.
const read = p => JSON.parse(fs.readFileSync(`${sys}/packs/_source/${p}.json`, "utf8")).system;
eq("Improved Suppression Fire: to the start of the turn", read("talents/weapon-specialist--improved-suppression-fire").modifiers.find(m => m.target === "aid.hinder").until, "turnStart");
eq("Keep Them Honest: to the end of the turn", read("talents/gunslinger--keep-them-honest").modifiers.find(m => m.target === "aid.hinder").until, "turnEnd");
for ( const f of ["talents/jedi-archivist--impart-knowledge", "talents/jal-shey--knowledge-of-the-force", "talents/alter--link"] ) eq(`${f}: reaction help takes what the helper adds`, read(f).effects.some(e => e.addsToRoll === "2 + @aidMore"), true);
eq("Synchronized Fire Circuits: a line tied to the link, no words", read("droid-systems/synchronized-fire-circuits").modifiers.map(m => [m.target, m.value, [...m.when], m.condition]), [["aid.given", 3, ["sameProcessor"], ""]]);
eq("Remote Receiver and Processors say what they are", [read("droid-systems/remote-receiver").link, ...["5-km", "50-km", "500-km", "5-000-km"].map(n => read(`droid-systems/remote-processor-${n}-range-processor`).link)], ["receiver", "processor", "processor", "processor", "processor"]);
eq("Collective Visions asks only those with Farseeing", read("talents/jedi-consular--collective-visions").effects.find(e => e.grants === "askAid").asksOnly, "Farseeing");
eq("Stolen Advantage: one reaction, the aid fails and an ally gains", read("talents/provocateur--stolen-advantage").effects.map(e => [e.negates, e.applies, e.grantMost, e.endsOn, e.duration, e.modifiers.map(m => `${m.target} ${m.value}`).join()]), [[true, "allies", "1", "attack", "turnEnd", "attack.all 2"]]);
eq("Cast Suspicion: its allies cannot aid it", read("talents/provocateur--cast-suspicion").effects[0].rules.includes("cannotBeAided"), true);
eq("Suppression Fire is a mind-affecting fear effect", read("feats/suppression-fire").effects[0].strikeKinds, ["mindAffecting", "fear"]);
// Every aid.given, aid.hinder and "@aidMore" in the packs sits on an item this test knows of: a new one must be looked at.
const known = new Set(["Pack Hunter", "Survival Kit", "Synchronized Fire Circuits", "Logic Upgrade: Tactician", "Rapport", "Adept Assistant", "Keep Them Honest", "Coordinate", "Improved Suppression Fire", "Made by Industrial Automaton", "Battlefield Effect: Platoon Leader", "Aid Another", "Long-Range Spotter", "Silent Movement", "Supervising Droid", "Impart Knowledge", "Knowledge of the Force", "Link", "Coordinate a Droid Pool"]);
// (Round 9, AA) What was left: the pool, the spotter's enemy, Double the Pain in the attack window, Link either way round, ability checks.
eq("Droid Command Station runs a pool; coordinating gives each pooled droid +3 and sure help at 15", [read("droid-systems/droid-command-station").runsPool, read("skill-uses/use-computer-coordinate-droid-pool").onPool, read("skill-uses/use-computer-coordinate-droid-pool").effects.map(e => [e.atResult, e.modifiers.map(m => `${m.target} ${m.value}`).join()])], [true, true, [[15, "aid.given 1,aid.sure 1"]]]);
eq("Long-Range Spotter: against the enemy it was made on, 50 squares", (u => [u.aidsAttackOn, u.apartAtLeast, u.effects[0].modifiers.map(m => [m.target, m.value, m.formula, m.versus])])(read("skill-uses/perception-long-range-spotter")), [true, 50, [["attack.all", 2, "@aidMore", "madeOn"]]]);
eq("Double the Pain: a ticked line with Help an ally, once an encounter, within 6; no loose effect", (t => [t.effects.map(e => e.label), t.modifiers.filter(m => m.target === "aid.damage").map(m => [m.formula, m.confirm, [...m.when], m.allyWithin, m.per, m.max])])(read("talents/veteran--grizzled-warrior")), [["Guarded Assault", "Defy the Odds"], [["@halfLevel", true, ["aidAlly"], 6, "encounter", 1]]]);
eq("Link: on one ally, lent to them, and only between the linked", (t => [t.effects[0].applies, t.effects[0].within, t.effects[0].onlyTrained, t.effects[0].lendsTalent, t.effects[1].triggerBound])(read("talents/alter--link")), ["target", 12, "useTheForce", "Link", "Link: Linked"]);
eq("Aid Another: no Take 10", read("skill-uses/aid-another").take10, false);
const strange = [];
for ( const pack of fs.readdirSync(`${sys}/packs/_source`) ) { if ( ["npcs", "droids", "vehicles"].includes(pack) || !fs.statSync(`${sys}/packs/_source/${pack}`).isDirectory() ) continue;
  for ( const f of fs.readdirSync(`${sys}/packs/_source/${pack}`) ) { if ( !f.endsWith(".json") ) continue; const raw = fs.readFileSync(`${sys}/packs/_source/${pack}/${f}`, "utf8");
    if ( /"aid\.(given|hinder)"|@aidMore/.test(raw) && !known.has(JSON.parse(raw).name) ) strange.push(JSON.parse(raw).name); } }
eq("no item changes Aid Another that is not listed here", strange, []);
console.log(`${pass} pass ${fail} fail`);
process.exit(fail ? 1 : 0);
