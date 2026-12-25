// The system's menu in the toolbar: its parts, their order, and what a search leaves.
import { pathToFileURL } from "node:url";
import fs from "node:fs";
const root = process.argv[2] ?? process.cwd();
const T = await import(pathToFileURL(`${root}/module/toolbar.mjs`));
let pass = 0, fail = 0; const eq = (n, a, b) => { if ( JSON.stringify(a) === JSON.stringify(b) ) pass++; else { fail++; console.log("FAIL", n, JSON.stringify(a), "want", JSON.stringify(b)); } };
let shown = true;
T.addTool("zzDice", { group: "encounter", title: "Dice", open() {} });
T.addTool("sagaTime", { group: "downtime", title: "Time", gm: true, open() {} });
T.addTool("sagaSession", { group: "session", title: "Briefing", open() {} });
T.addTool("sagaEncounter", { group: "encounter", title: "Planner", gm: true, open() {} });
T.addTool("zzOdd", { title: "Odd", open() {} });
T.addTool("zzWrong", { group: "nowhere", title: "Wrong", when: () => shown, open() {} });
const names = isGM => T.toolsFor(isGM).map(([n]) => n);
eq("the GM's, part by part, the listed ones first in a part", names(true), ["sagaSession", "sagaEncounter", "zzDice", "sagaTime", "zzOdd", "zzWrong"]);
eq("a player's", names(false), ["sagaSession", "zzDice", "zzOdd", "zzWrong"]);
eq("parts as shown", T.menuFor(true).groups, [{ group: "session", tools: ["sagaSession"] }, { group: "encounter", tools: ["sagaEncounter", "zzDice"] }, { group: "downtime", tools: ["sagaTime"] }, { group: "more", tools: ["zzOdd", "zzWrong"] }]);
eq("no empty part, captions with more than one", [T.menuFor(false).groups.map(g => g.group), T.menuFor(false).captions, T.menuFor(false).search], [["session", "encounter", "more"], true, false]);
shown = false;
eq("a tool that is not to be shown now", names(false), ["sagaSession", "zzDice", "zzOdd"]);
eq("typing", [T.answers("Hyperspace Jump", "jump"), T.answers("Hyperspace Jump", "hyp ju"), T.answers("Hyperspace Jump", "chart"), T.answers("Star Chart", ""), T.answers("Star Chart", "  ")], [true, true, false, true, true]);
// Every tool the system adds names a part that exists, and has its words.
const lang = JSON.parse(fs.readFileSync(`${root}/lang/en.json`, "utf8")).SAGA.Toolbar;
const calls = fs.readdirSync(`${root}/module`).filter(f => f.endsWith(".mjs") && (f !== "toolbar.mjs")).flatMap(f => [...fs.readFileSync(`${root}/module/${f}`, "utf8").matchAll(/addTool\("(\w+)", \{([^\n]*)/g)].map(m => [m[1], /group: "(\w+)"/.exec(m[2])?.[1] ?? null]));
eq("every tool names its part", calls.filter(([, g]) => !g || !T.GROUPS.includes(g)), []);
eq("a caption for every part", T.GROUPS.filter(g => typeof lang.group?.[g] !== "string"), []);
eq("words", [typeof lang.find, typeof lang.gm, typeof lang.party], ["string", "string", "string"]);
// A short list is one menu; a long one is a button for each part.
eq("a short list is one menu", T.menusFor(false).map(m => [m.name, m.title, m.tools.length]), [["saga", "SAGA.Toolbar.party", 3]]);
for ( let i = 0; i < 9; i++ ) T.addTool(`zzMany${i}`, { group: (i < 5) ? "space" : "scene", title: "x", icon: "x", open: () => {} });
eq("a long list is a button for each part", T.menusFor(false).map(m => [m.name, m.title, m.tools.length]),
  [["saga-session", "SAGA.Toolbar.group.session", 1], ["saga-encounter", "SAGA.Toolbar.group.encounter", 1], ["saga-space", "SAGA.Toolbar.group.space", 5], ["saga-scene", "SAGA.Toolbar.group.scene", 4], ["saga-more", "SAGA.Toolbar.group.more", 1]]);
console.log(`${pass} pass, ${fail} fail`);
if ( fail ) process.exit(1);
