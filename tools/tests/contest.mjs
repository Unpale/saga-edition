// A power set against a creature's Strength: what the check adds, how far it is driven, which way.
import fs from "node:fs"; import path from "node:path";
const sys = process.argv[2]; let bad = 0; const t = (c, m) => { if (!c) { bad++; console.log("FAIL", m); } };
const M = await import("data:text/javascript," + encodeURIComponent(fs.readFileSync(path.join(sys, "module/contest.mjs"), "utf8").replace(/^import .*$/gm, "")));
const sizes = { fine: -20, small: -5, medium: 0, huge: 10 };
t(M.strengthBonus({ halfLevel: 2, str: 3, bab: 4, size: "huge", steady: 5 }, sizes) === 22, "Strength, attack bonus, size, footing: no level");
t(M.strengthBonus({ str: 3, bab: 4, size: "huge" }, sizes, { noSize: true }) === 7, "a size bonus left out");
t(M.strengthBonus({ str: 3, size: "small" }, sizes, { noSize: true }) === -2, "a size penalty kept");
t(M.strengthBonus({ str: 3, less: 5 }, sizes) === -2, "5 less for a Force Point");
t([-3, 0, 1, 4, 5, 9, 10].map(m => M.squaresBack(m)).join() === "0,0,1,1,2,2,3", "1 square, and 1 more for every 5");
t(M.squaresBack(5, { times: 2 }) === 4, "twice as far");
t(JSON.stringify(M.wayBack({ x: 0, y: 0 }, { x: 100, y: 0 }, 2)) === '[{"x":1,"y":0},{"x":2,"y":0}]', "straight back");
t(JSON.stringify(M.wayBack({ x: 0, y: 0 }, { x: 100, y: -100 }, 1)) === '[{"x":1,"y":-1}]', "on the slant");
t(M.wayBack({ x: 1, y: 1 }, { x: 1, y: 1 }, 3).length === 0, "nowhere from the same spot");
for (const p of ["force-thrust", "repulse"]) { const s = JSON.parse(fs.readFileSync(path.join(sys, `packs/_source/force-powers/${p}.json`))).system; t(s.pushEvery === 5 && s.pushDamage === "1d6" && s.effects[0].defensePenalty === 5, p); }
console.log(bad ? "contest FAILED" : "contest passed");
