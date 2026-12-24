// Every talent and feat that asks for a Force Point takes one, but for those settled elsewhere or with nothing to press.
import fs from "node:fs";
const root = `${process.argv[2]}/packs/_source`, read = d => fs.readdirSync(`${root}/${d}`).map(f => JSON.parse(fs.readFileSync(`${root}/${d}/${f}`)));
let pass = 0, fail = 0; const eq = (n, a, b) => { if ( JSON.stringify(a) === JSON.stringify(b) ) pass++; else { fail++; console.log("FAIL", n, JSON.stringify(a), "want", JSON.stringify(b)); } };
const uses = new Set(read("skill-uses").filter(u => u.system.costsForce).map(u => u.system.key));
const free = s => !(s.effects ?? []).some(e => e.cost) && !(s.modifiers ?? []).some(m => m.costsForce || uses.has(m.skillUse));
const asks = s => /\bspend(ing)? (a|one) Force Point/i.test(s.description.replace(/without spending a Force Point/gi, "").replace(/(When(ever)?|If) you spend a Force Point/gi, ""));
const settled = {
  code: ["Block", "Deflect", "Hardiness", "Primitive Block", "Shield Gauntlet Deflect", "Apprentice Boon", "Fast Attack Specialist", "Hold Together"],
  roll: ["Tactical Savvy", "Dark Side Manipulation", "Taint of the Dark Side", "Expanded Horizon", "Risk Taker"],
  made: ["Attune Weapon", "Empower Weapon", "Empower Siang Lance", "Infuse Weapon", "Force Talisman", "Dark Side Talisman", "Cause Mutation", "Sith Alchemy Specialist", "Weaken Resolve"],
  said: ["Enhanced Danger Sense", "Long Call", "Retreating Fire"]
};
const known = new Set(Object.values(settled).flat());
eq("each takes its Force Point", ["talents", "feats"].flatMap(d => read(d)).filter(t => asks(t.system) && free(t.system) && !known.has(t.name)).map(t => t.name), []);
eq("checks that take one", [...uses].sort(), ["use-the-force-dark-healing-field", "use-the-force-drain-knowledge", "use-the-force-illusion", "use-the-force-unsettling-presence"]);
const drain = read("talents").find(t => t.name === "Drain Knowledge").system;
eq("not paid twice", drain.effects.filter(e => e.cost).length, 0);
console.log(`${pass} pass, ${fail} fail`);
