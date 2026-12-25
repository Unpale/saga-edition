// Free-standing objects on the map: their figures by size and substance, what a blow, a break and a repair leave, their cover.
import { pathToFileURL } from "node:url";
const root = process.argv[2] ?? process.cwd();
const O = await import(pathToFileURL(`${root}/module/freeobjects.mjs`)), { SAGA } = await import(pathToFileURL(`${root}/module/config.mjs`));
const { coverBetween } = await import(pathToFileURL(`${root}/module/cover.mjs`));
let pass = 0, fail = 0; const eq = (n, a, b) => { if ( JSON.stringify(a) === JSON.stringify(b) ) pass++; else { fail++; console.log("FAIL", n, JSON.stringify(a), "want", JSON.stringify(b)); } };
const pick = (o, keys) => Object.fromEntries(keys.split(" ").map(k => [k, o[k]]));

// Figures: the table by size; Reflex 5 + the size modifier; the squares of its space.
eq("medium manufactured (a desk)", pick(O.objectFigures({ size: "medium" }), "dr hp threshold breakDc reflex squares"), { dr: 5, hp: 5, threshold: 10, breakDc: 15, reflex: 5, squares: 1 });
eq("large (a bed)", pick(O.objectFigures({ size: "large" }), "dr hp threshold breakDc reflex squares"), { dr: 5, hp: 10, threshold: 20, breakDc: 15, reflex: 4, squares: 2 });
eq("huge", pick(O.objectFigures({ size: "huge" }), "dr hp threshold breakDc reflex squares"), { dr: 10, hp: 10, threshold: 35, breakDc: 20, reflex: 3, squares: 3 });
eq("small (a storage bin)", pick(O.objectFigures({ size: "small" }), "dr hp threshold breakDc reflex squares"), { dr: 2, hp: 3, threshold: 6, breakDc: 12, reflex: 6, squares: 1 });
eq("colossal", pick(O.objectFigures({ size: "colossal" }), "dr hp threshold breakDc reflex"), { dr: 10, hp: 20, threshold: 85, breakDc: 50, reflex: -5 });
// A substance: its damage reduction and hit points by thickness; the table gives it no threshold and no Strength.
eq("a metre of stone", pick(O.objectFigures({ size: "large", material: "stone", cm: 100 }), "dr hp threshold breakDc reflex"), { dr: 10, hp: 500, threshold: 0, breakDc: 0, reflex: 4 });
eq("5 cm of wood", pick(O.objectFigures({ size: "medium", material: "wood", cm: 5 }), "dr hp"), { dr: 5, hp: 25 });
// The GM's own figures stand in place of the table's, one by one; an empty box is the table's.
eq("own figures", pick(O.objectFigures({ size: "medium", own: { dr: 0, hp: 40, threshold: null, breakDc: "" } }), "dr hp threshold breakDc"), { dr: 0, hp: 40, threshold: 10, breakDc: 15 });
eq("own break DC on a boulder", O.objectFigures({ size: "large", material: "stone", cm: 100, own: { breakDc: 30 } }).breakDc, 30);

// A blow.
const crate = { size: "medium", taken: 0, steps: 0, state: "" };
eq("hurt, still whole", O.afterBlow(crate, { taken: 3, steps: 0, down: false, destroyed: false }), { taken: 3, steps: 0, state: "" });
eq("to 0 by less than its threshold: disabled", O.afterBlow(crate, { taken: 6, steps: 0, down: true, destroyed: false }), { taken: 6, steps: 0, state: "disabled" });
eq("to 0 by its threshold or more: destroyed", O.afterBlow(crate, { taken: 12, steps: 1, down: true, destroyed: true }), { taken: 12, steps: 1, state: "destroyed" });
eq("five steps down: disabled", O.afterBlow({ ...crate, own: { hp: 500 } }, { taken: 60, steps: 5, down: true, destroyed: false }), { taken: 60, steps: 5, state: "disabled" });
eq("no threshold: 0 hit points breaks it for good", O.afterBlow({ size: "large", material: "stone", cm: 1 }, { taken: 9, steps: 0, down: true, destroyed: false }).state, "destroyed");
eq("broken by a Strength check", O.afterBlow({ ...crate, taken: 2 }, { taken: 2, steps: 0, down: true, broke: true }), { taken: 2, steps: 0, state: "destroyed" });
eq("a disabled one hurt again stays disabled", O.afterBlow({ ...crate, taken: 6, state: "disabled" }, { taken: 9, steps: 0, down: true, destroyed: false }).state, "disabled");
eq("what it has taken never goes down by a blow", O.afterBlow({ ...crate, taken: 4, steps: 2 }, { taken: 1, steps: 0 }), { taken: 4, steps: 2, state: "" });

// Repair and jury-rig.
eq("repair: hit points back, steps gone, works", O.mendObject({ size: "medium", taken: 6, steps: 2, state: "disabled", off: true }, 4), { taken: 2, steps: 0, state: "", off: false, rig: null });
eq("repair that leaves it at 0", O.mendObject({ size: "medium", taken: 12, state: "disabled" }, 3).state, "disabled");
eq("jury-rig: two steps up, hit points, and what it goes back to", O.juryRig({ size: "medium", taken: 5, steps: 3, state: "disabled", off: false }, 4, 2),
  { taken: 1, steps: 1, state: "", off: false, rig: { taken: 5, steps: 3, state: "disabled", off: false } });
eq("jury-rig of one switched off by hand", O.juryRig({ size: "medium", taken: 0, steps: 0, state: "", off: true }, 4, 2).rig, { taken: 0, steps: 0, state: "", off: true });

// Where it lies.
eq("a medium one fills its square", O.tileBox("medium", { x: 250, y: 350 }, 100), { x: 200, y: 300, width: 100, height: 100 });
eq("a large one, two squares a side round the pointer", O.tileBox("large", { x: 300, y: 300 }, 100), { x: 200, y: 200, width: 200, height: 200 });
eq("a small one in the middle of its square", O.tileBox("small", { x: 250, y: 350 }, 100), { x: 215, y: 315, width: 70, height: 70 });
eq("its squares", O.footprint({ x: 200, y: 200, width: 200, height: 200 }, 100), { x: 200, y: 200, w: 200, h: 200 });
eq("a small one's square", O.footprint({ x: 215, y: 315, width: 70, height: 70 }, 100), { x: 200, y: 300, w: 100, h: 100 });
eq("dragged a little off the grid", O.footprint({ x: 208, y: 195, width: 100, height: 100 }, 100), { x: 200, y: 200, w: 100, h: 100 });

// Cover: a low object's four sides are low walls, a barrier's are walls, one that gives none has no lines.
const G = 100, sq = (c, r, n = 1) => ({ x: c * G, y: r * G, w: n * G, h: n * G });
const lines = cover => O.coverSides([{ rect: sq(3, 0), cover }], G);
eq("no cover, no lines", lines(""), []);
eq("four sides", lines("low").map(l => l.kind), ["low", "low", "low", "low"]);
const lvl = (cover, attacker, target) => coverBetween({ grid: G, attacker, target, walls: lines(cover) }).level;
eq("a crate between them", lvl("low", sq(0, 0), sq(6, 0)), "cover");
eq("shot over from the next square", lvl("low", sq(2, 0), sq(6, 0)), "none");
eq("one standing in a low object's square has cover", lvl("low", sq(0, 0), sq(3, 0)), "cover");
eq("a barrier next to the attacker still covers", lvl("wall", sq(2, 0), sq(6, 0)) !== "none", true);
eq("nothing in the way", lvl("low", sq(0, 2), sq(6, 2)), "none");

// The table of kinds names only what exists.
for ( const [k, v] of Object.entries(SAGA.freeObjects.kinds) ) {
  eq(`${k}: a size of the table`, !!SAGA.objects.manufactured[v.size], true);
  eq(`${k}: a substance of the table`, !v.material || !!SAGA.wallSubstances[v.material], true);
  eq(`${k}: a device of the table`, !v.device || !!SAGA.freeObjects.devices[v.device], true);
  eq(`${k}: a kind of cover`, SAGA.freeObjects.cover.includes(v.cover), true);
}
console.log(`${pass} pass ${fail} fail`);
process.exit(fail ? 1 : 0);
