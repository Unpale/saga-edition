/** Everybody's dice: what is counted. node tools/tests/dic.mjs */
import assert from "node:assert";
globalThis.foundry = { utils: { debounce: fn => fn, escapeHTML: x => x }, applications: { api: { ApplicationV2: class {} } } };
const D = await import("../../module/dice.mjs");
const roll = (faces, ...r) => ({ dice: [{ faces, results: r.map(result => ({ result, active: result > 1 })) }] }), H = 3600 * 1000;
assert.deepEqual(D.facesOf([roll(20, 1, 17), roll(6, 4), null]), [[20, 1], [20, 17], [6, 4]]);
let k = D.withDice(null, [[20, 20], [20, 1], [6, 3]], 0); k = D.withDice(k, [[20, 10]], 5 * H); k = D.withDice(k, [[20, 9]], 12 * H);
assert.equal(k.sessions.length, 2); assert.equal(D.summary(k.total[20]).n, 4); assert.equal(D.summary(k.total[20]).average, 10); assert.equal(D.summary(k.sessions[1].dice[20]).n, 1); assert.equal(D.summary(k.total[20]).top, 1); assert.equal(D.summary(k.total[6]).average, 3);
console.log("all passed");
