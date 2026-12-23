// Missiles in flight: their count, what brings one down, and how they fly.   node tools/tests/msl.mjs
import { readFileSync, existsSync } from "node:fs";
globalThis.foundry ??= { utils: {}, applications: { api: {} } }; globalThis.Hooks ??= { on() {}, once() {} };
const { countBefore, takes, standoff, place, fan, manner, bent, loop, calibrate, stands } = await import("../../module/missiles.mjs"), { SAGA } = await import("../../module/config.mjs");
let fails = 0;
const eq = (name, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if ( !ok ) fails++; console.log(ok ? "pass" : "FAIL", name, ok ? "" : `got ${JSON.stringify(got)}`); };
eq("just before its gunner", [countBefore(17), countBefore(0), countBefore(-2), countBefore(null)], [17.01, 0.01, -1.99, 0.01]);
eq("10 points bring it down, at once or by and by", [takes(0, 10), takes(0, 6), takes(6, 4), takes(3, -5)], [{ taken: 10, down: true }, { taken: 6, down: false }, { taken: 10, down: true }, { taken: 3, down: false }]);
const r = p => [Math.round(p.x), Math.round(p.y)], centre = { x: 1000, y: 0 }, way = (done, side) => loop({ done, from: { x: 0, y: 0 }, centre, off: 300, angle: side * Math.PI / 2 });
eq("it waits three squares off, further from a bigger ship", [standoff(100, 100), standoff(400, 100)], [300, 450]);
eq("one on each side, then further back; a place that is free again is taken", [place([]), place([Math.PI / 2]), place([Math.PI / 2, -Math.PI / 2]), place([-Math.PI / 2])].map(a => Math.round(a * 100)), [157, -157, 112, 157]);
const apart = list => Math.min(...list.flatMap((a, i) => list.slice(i + 1).map(b => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))))));
const waiting = []; for ( const dir of [0, Math.PI, 0, 1.2, -2, 0, 0, 3] ) waiting.push(dir + place(waiting, dir));
eq("eight from all sides wait clear of each other", apart(waiting) >= 0.4, true);
const held = []; for ( let i = 0; i < 6; i++ ) held.push(fan(held, Math.PI));
eq("the first shot comes straight on, more of them fan out", [held[0] === Math.PI, apart(held) >= 0.4], [true, true]);
const own = Array.from({ length: 200 }, (_, i) => manner(i * 37));
eq("each flies in its own manner", [own.every(m => Math.abs(m.bow) >= 0.35 && Math.abs(m.bow) <= 0.9 && m.wide >= 0.9 && m.wide <= 1.25 && Math.abs(m.aim) <= 1), new Set(own.map(m => m.bow.toFixed(2))).size > 60, own.some(m => m.bow > 0) && own.some(m => m.bow < 0)], [true, true, true]);
const bend = done => bent({ done, from: { x: 0, y: 0 }, to: { x: 1000, y: 0 }, bow: 80 });
eq("a bent way starts and ends true, and never bends far on a short one", [[0, 0.5, 1].map(d => r(bend(d))), r(bent({ done: 0.5, from: { x: 0, y: 0 }, to: { x: 100, y: 0 }, bow: 80 }))], [[[0, 0], [500, 80], [1000, 0]], [50, 12]]);
for ( const angle of [1.12, -1.12, 0.22, 2.02, -2.47] ) {
  const go = done => loop({ done, from: { x: 0, y: 0 }, centre, off: 300, angle, bow: 80 }), steps = Array.from({ length: 1001 }, (_, i) => go(i / 1000)), e = steps[1000];
  eq(`round to its own place (${angle}) without a jump, nose on its target`, [r(e), Math.abs(Math.sin(e.heading - angle)) < 0.001 && Math.cos(e.heading - angle) < 0, steps.every((p, i) => !i || (Math.hypot(p.x - steps[i - 1].x, p.y - steps[i - 1].y) < 8 && Math.abs(p.heading - steps[i - 1].heading) < 0.03))], [[Math.round(1000 + 300 * Math.cos(angle)), Math.round(300 * Math.sin(angle))], true, true]);
}
const total = 1300 + 450 * Math.PI, deg = p => Math.round(p.heading * 180 / Math.PI);
eq("a miss goes straight over its target", [r(way(1000 / total, 1)), deg(way(1000 / total, 1))], [[1000, 0], 0]);
eq("on as far again, and round", [r(way(1300 / total, 1)), r(way((1300 + 150 * Math.PI) / total, 1))], [[1300, 0], [1600, 300]]);
eq("and ends beside it, its nose on it", [[1, 1], [1, -1]].map(([d, s]) => [r(way(d, s)), deg(way(d, s))]), [[[1000, 300], 270], [[1000, -300], -270]]);
const swing = Array.from({ length: 400 }, (_, i) => calibrate(5, i * 50));
eq("its corrections are small, smooth and different each second", [swing.every(c => Math.abs(c.side) <= 1 && Math.abs(c.lean) <= 1), swing.every((c, i) => !i || Math.abs(c.side - swing[i - 1].side) < 0.25), new Set(swing.filter((c, i) => i % 20 === 19).map(c => c.side.toFixed(3))).size > 15], [true, true, true]);
const card = (total, natural, more = {}) => ({ roll: { total, natural, verdict: { kind: "attack", defense: 20 }, ...more }, vehicleShot: {} });
eq("what a card says of its missile", [stands(card(25, 10)), stands(card(15, 10)), stands(card(15, 20)), stands(card(25, 1)), stands(card(25, 10, { damageRoll: {} })), stands({ ...card(25, 10), vehicleShot: { negated: true } })], ["open", "miss", "open", "miss", "hit", "miss"]);
const { fire, during } = await import("../../module/blast.mjs");
eq("fire cools from white to a dull red", [1, 0.6, 0, 2, -1].map(fire), [0xFFFFFF, 0xFF8A24, 0x3A0D06, 0xFFFFFF, 0x3A0D06]);
eq("what lasts a while begins and ends", [during(5, 10, 10), during(10, 10, 10), during(15, 10, 10), during(21, 10, 10)], [null, 0, 0.5, null]);
const words = JSON.parse(readFileSync(new URL("../../lang/en.json", import.meta.url))).SAGA.Missile, code = readFileSync(new URL("../../module/missiles.mjs", import.meta.url), "utf8");
eq("its words are there", ["name", "entry", "warning", "coming", "shootIt", "down", "hurt", "unhurt", "lost"].filter(k => !words[k] || !code.includes(`"${k}"`)), []);
eq("its alarm and its picture are there", [SAGA.sounds.ships.missileLock.preset.replace("systems/saga-edition/", ""), "icons/missile.svg"].filter(f => !existsSync(new URL(`../../${f}`, import.meta.url))), []);
console.log(fails ? `${fails} failed` : "all pass"); process.exit(fails ? 1 : 0);
