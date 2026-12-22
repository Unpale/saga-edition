import { pathToFileURL } from "node:url"; import path from "node:path";
const sys = process.argv[2];
const { inBurst, adjacentTo, areaOutcome, shareOf } = await import(pathToFileURL(path.join(sys, "module/area.mjs")));
const { coverBetween } = await import(pathToFileURL(path.join(sys, "module/cover.mjs")));
let bad = 0; const eq = (m, got, want) => { if (got !== want) { bad++; console.log("FAIL", m, "| got", got, "| want", want); } };
const G = 100; const sq = (cx, cy, n = 1) => ({ x: cx * G, y: cy * G, w: n * G, h: n * G });
const at = (x, y) => ({ x: x * G, y: y * G });
// a radius-1 burst on a corner is the four squares round it: the 2x2 area of autofire
eq("2x2: the four squares", [sq(1, 1), sq(2, 1), sq(1, 2), sq(2, 2)].every(r => inBurst(r, at(2, 2), 1, G)), true);
eq("2x2: not the next ones", [sq(0, 1), sq(3, 2), sq(2, 3), sq(0, 0)].some(r => inBurst(r, at(2, 2), 1, G)), false);
// radius 2: a 4x4 block without its corners
const count = r => { let n = 0; for (let x = -1; x < 7; x++) for (let y = -1; y < 7; y++) if (inBurst(sq(x, y), at(3, 3), r, G)) n++; return n; };
eq("radius 1 squares", count(1), 4);
eq("radius 2 squares", count(2), 12);
eq("radius 2 leaves out the corner", inBurst(sq(1, 1), at(3, 3), 2, G), false);
eq("large creature partly inside", inBurst(sq(3, 0, 2), at(2, 2), 1, G) === false && inBurst(sq(2, 1, 2), at(2, 2), 1, G), true);
eq("adjacent", adjacentTo(sq(0, 0), sq(1, 1)) && !adjacentTo(sq(0, 0), sq(2, 0)), true);
const out = o => { const r = areaOutcome({ natural: 10, reflex: 15, ...o }); return `${r.hit ? "hit" : "miss"}:${r.share}`; };
eq("hit", out({ total: 18 }), "hit:full");
eq("miss", out({ total: 12 }), "miss:half");
eq("equal to Reflex hits", out({ total: 15 }), "hit:full");
eq("under 10 compares with nobody", out({ total: 9, reflex: 5 }), "miss:none");
eq("natural 20 hits all", out({ total: 12, natural: 20, reflex: 30 }), "hit:full");
eq("natural 1 misses", out({ total: 30, natural: 1 }), "miss:half");
eq("cover raises Reflex", out({ total: 18, cover: "cover" }), "miss:none");
eq("cover, still hit", out({ total: 20, cover: "cover" }), "hit:full");
eq("improved cover", out({ total: 24, cover: "improved" }), "miss:none");
eq("total cover", out({ total: 40, cover: "total" }), "miss:none");
eq("evasion on a hit", out({ total: 18, evasion: true }), "hit:half");
eq("evasion on a miss", out({ total: 12, evasion: true }), "miss:none");
eq("beside a splash, hit", out({ total: 18, beside: true }), "hit:half");
eq("beside a splash, miss", out({ total: 12, beside: true }), "miss:none");
eq("shares", [shareOf(15, "full"), shareOf(15, "half"), shareOf(15, "none")].join(), "15,7,0");
// cover judged from the centre of a burst: a point, not a creature's space
const centre = { x: 300, y: 300, w: 0, h: 0 };
eq("from the centre: open", coverBetween({ grid: G, attacker: centre, target: sq(4, 3) }).level, "none");
eq("from the centre: behind a wall", coverBetween({ grid: G, attacker: centre, target: sq(4, 3), walls: [{ a: at(4, 0), b: at(4, 6), kind: "wall" }] }).level, "total");
eq("from the centre: low wall two squares off", coverBetween({ grid: G, attacker: centre, target: sq(5, 3), walls: [{ a: at(5, 0), b: at(5, 6), kind: "low" }] }).level, "cover");
eq("from the centre: square touching it", coverBetween({ grid: G, attacker: centre, target: sq(3, 3), creatures: [sq(2, 2)] }).level, "none");
// a group's two dice more: counted in before the share, and kept when it is judged or rolled again
const { shareRows, keepMore } = await import(pathToFileURL(path.join(sys, "module", "area.mjs")));
eq("a group's share", shareRows([{ share: "half", more: 7 }, { share: "full" }, { share: "none", more: 7 }], 14).map(r => r.amount).join(), "10,14,0");
eq("kept when judged again", JSON.stringify(keepMore([{ scene: "s", token: "a", share: "half" }, { scene: "s", token: "b", share: "full" }], [{ scene: "s", token: "a", more: 7 }]).map(r => r.more ?? 0)), "[7,0]");
console.log(bad ? `area tests: ${bad} FAILED` : "area tests passed");
