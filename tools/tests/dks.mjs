// Dark side sites: the stronger of two, who is dark enough, what they get, and whom the place pays for.
import { pathToFileURL } from "node:url";
import fs from "node:fs";
globalThis.foundry = { utils: { deepClone: structuredClone, escapeHTML: s => s } }; globalThis.Hooks = { on() {}, once() {} };
const D = await import(pathToFileURL(`${process.argv[2]}/module/darksite.mjs`)), { SAGA } = await import(pathToFileURL(`${process.argv[2]}/module/config.mjs`));
let pass = 0, fail = 0; const eq = (n, a, b) => { if ( JSON.stringify(a) === JSON.stringify(b) ) pass++; else { fail++; console.log("FAIL", n, JSON.stringify(a), "want", JSON.stringify(b)); } };
eq("the stronger", [D.strongest([]), D.strongest(["minor", "extreme", "major"]), D.strongest(["nonsense", "minor"])], ["", "extreme", "minor"]);
eq("half their Wisdom", [[6, 12], [5, 12], [7, 13], [6, 13], [0, 0]].map(a => D.darkEnough(...a)), [true, false, true, false, false]);
eq("the bonus", [["minor", 6, 12], ["major", 12, 12], ["extreme", 6, 12], ["extreme", 5, 12], ["", 12, 12]].map(a => D.siteBonus(...a)), [1, 2, 5, 0, 0]);
const scene = { flags: { "saga-edition": { darkSite: "minor" } } }, inside = { flags: { "saga-edition": { darkSite: "major" } } }, token = { parent: scene };
inside.tokens = new Set([token]); scene.regions = [inside, { flags: { "saga-edition": { darkSite: "extreme" } }, tokens: new Set() }];
const actor = (darkSide, points) => ({ token, system: { darkSide, abilities: { wis: { value: 12 } }, forcePoints: { value: points } } }), t = (tree, type = "talent") => ({ type, system: { tree } });
eq("the region they stand in", D.siteOf(actor(0, 0)), "major");
eq("nowhere", D.siteOf({ system: {} }), "");
eq("whom it pays for", [D.sitePays(actor(6, 1), t("Sith")), D.sitePays(actor(5, 1), t("Sith")), D.sitePays(actor(6, 1), t("Jedi Guardian")), D.sitePays(actor(6, 1), t("Sith", "feat")), D.sitePays(actor(6, 1), null)], [true, false, false, false, false]);
eq("able to pay", [D.canPayForce(actor(6, 0), t("Sith")), D.canPayForce(actor(0, 0), t("Sith")), D.canPayForce(actor(0, 1))], [true, false, true]);
const trees = new Set(fs.readdirSync(`${process.argv[2]}/packs/_source/talents`).map(f => JSON.parse(fs.readFileSync(`${process.argv[2]}/packs/_source/talents/${f}`)).system.tree));
eq("the trees exist", SAGA.darkSideTrees.filter(x => !trees.has(x)), []);
console.log(`${pass} pass, ${fail} fail`);
