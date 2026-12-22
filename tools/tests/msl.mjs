// Missiles in flight: their count, what brings one down, and how they fly.   node tools/tests/msl.mjs
import { readFileSync, existsSync } from "node:fs";
globalThis.foundry ??= { utils: {}, applications: { api: {} } }; globalThis.Hooks ??= { on() {}, once() {} };
const { countBefore, takes, tail, abreast } = await import("../../module/missiles.mjs"), { SAGA } = await import("../../module/config.mjs");
let fails = 0;
const eq = (name, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if ( !ok ) fails++; console.log(ok ? "pass" : "FAIL", name, ok ? "" : `got ${JSON.stringify(got)}`); };
eq("just before its gunner", [countBefore(17), countBefore(0), countBefore(-2), countBefore(null)], [17.01, 0.01, -1.99, 0.01]);
eq("10 points bring it down, at once or by and by", [takes(0, 10), takes(0, 6), takes(6, 4), takes(3, -5)], [{ taken: 10, down: true }, { taken: 6, down: false }, { taken: 10, down: true }, { taken: 3, down: false }]);
const r = p => [Math.round(p.x), Math.round(p.y)], centre = { x: 100, y: 0 };
eq("it stops short of its target, on the side it came from", r(tail({ at: { x: 0, y: 0 }, centre, radius: 50 })), [50, 0]);
eq("makes up part of the way at a time", r(tail({ at: { x: 0, y: 0 }, centre, radius: 50, share: 0.5 })), [25, 0]);
eq("falls in behind a target that moves off", (() => { let at = { x: 50, y: 0 }; for ( let y = 0; y <= 1000; y += 10 ) at = tail({ at, centre: { x: 100, y }, radius: 50 }); return r(at); })(), [100, 950]);
eq("a target on top of it", r(tail({ at: centre, centre, radius: 50 })), [50, 0]);
eq("side by side", [0, 1, 2].map(n => abreast(n, 3)), [-1, 0, 1]);
const words = JSON.parse(readFileSync(new URL("../../lang/en.json", import.meta.url))).SAGA.Missile, code = readFileSync(new URL("../../module/missiles.mjs", import.meta.url), "utf8");
eq("its words are there", ["name", "entry", "warning", "coming", "shootIt", "down", "hurt", "unhurt", "lost"].filter(k => !words[k] || !code.includes(`"${k}"`)), []);
eq("its alarm and its picture are there", [SAGA.sounds.ships.missileLock.preset.replace("systems/saga-edition/", ""), "icons/missile.svg"].filter(f => !existsSync(new URL(`../../${f}`, import.meta.url))), []);
console.log(fails ? `${fails} failed` : "all pass"); process.exit(fails ? 1 : 0);
