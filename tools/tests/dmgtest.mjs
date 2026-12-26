import path from "node:path"; import fs from "node:fs"; import { pathToFileURL } from "node:url";
const sys = process.argv[2];
const D = await import(pathToFileURL(path.join(sys, "module/damage.mjs")));
const M = await import(pathToFileURL(path.join(sys, "module/modifiers.mjs")));
const dir = path.join(sys, "packs/_source/talents");
const all = fs.readdirSync(dir).map(f => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")));
const get = name => structuredClone(all.find(t => t.name === name));
let fails = 0;
const eq = (name, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) fails++; console.log(ok ? "pass" : "FAIL", name, ok ? "" : `\n   got  ${JSON.stringify(got)}\n   want ${JSON.stringify(want)}`); };
const hit = o => { const r = D.resolveDamage({ dr: 0, temp: 0, hp: 50, threshold: 20, condition: 0, ...o }); return { taken: r.taken, hp: r.hp, temp: r.temp, condition: r.condition, outcome: r.outcome }; };
eq("plain hit under the threshold", hit({ amount: 12 }), { taken: 12, hp: 38, temp: 0, condition: 0, outcome: "" });
eq("hit at the threshold: 1 step down", hit({ amount: 20 }), { taken: 20, hp: 30, temp: 0, condition: 1, outcome: "" });
eq("damage reduction 10 comes off first", hit({ amount: 25, dr: 10 }), { taken: 15, hp: 35, temp: 0, condition: 0, outcome: "" });
eq("DR can drop a hit below the threshold", hit({ amount: 22, dr: 5 }).condition, 0);
eq("DR absorbs a small hit entirely", hit({ amount: 6, dr: 10 }), { taken: 0, hp: 50, temp: 0, condition: 0, outcome: "" });
eq("a lightsaber ignores DR", hit({ amount: 25, dr: 10, ignoreDR: true }), { taken: 25, hp: 25, temp: 0, condition: 1, outcome: "" });
eq("bonus hit points go first", hit({ amount: 12, temp: 8 }), { taken: 12, hp: 46, temp: 0, condition: 0, outcome: "" });
eq("bonus hit points can absorb it all", hit({ amount: 5, temp: 8 }), { taken: 5, hp: 50, temp: 3, condition: 0, outcome: "" });
eq("threshold counts the whole hit even when bonus hit points soak it", hit({ amount: 20, temp: 30 }), { taken: 20, hp: 50, temp: 10, condition: 1, outcome: "" });
eq("to 0 under the threshold: down, bottom of the track", hit({ amount: 15, hp: 10 }), { taken: 15, hp: 0, temp: 0, condition: 5, outcome: "down" });
eq("to 0 at or over the threshold: dead", hit({ amount: 30, hp: 10 }), { taken: 30, hp: 0, temp: 0, condition: 5, outcome: "dead" });
eq("already at step 4, threshold hit: bottom", hit({ amount: 20, condition: 4 }).condition, 5);
eq("second wind: quarter of maximum", D.secondWindHealing({ hpMax: 80, conScore: 14 }), 20);
eq("second wind: Constitution score when higher", D.secondWindHealing({ hpMax: 40, conScore: 16 }), 16);
eq("second wind: droid with no Constitution", D.secondWindHealing({ hpMax: 41, conScore: 0 }), 10);
// Talents on the new mechanics
eq("Tough as Nails: +1 second wind per day", M.collectModifiers([get("Tough as Nails")]).totals, { secondWind: 1 });
eq("Force Recovery: reminder on second wind", M.rollModifiers(M.collectModifiers([get("Force Recovery")]).reminders, ["secondWind"]).notes.length, 0);
const dr = name => ({ name, system: { modifiers: [{ target: "dr", value: name === "A" ? 10 : 5, type: "", condition: "", group: "" }] } });
eq("damage reduction from two sources: the higher, not the sum", M.collectModifiers([dr("A"), dr("B")]).totals, { dr: 10 });
const drFx = all.find(t => t.name === "Damage Reduction 10").system.effects[0];
eq("Damage Reduction 10's effect gives DR 10", M.collectModifiers([{ name: "DR", system: { modifiers: drFx.modifiers } }]).totals, { dr: 10 });
const v = M.collectModifiers([get("Vaapad")]);
eq("Vaapad: lightsabers threaten on 19", [M.critThreshold(v.reminders, "Lightsabers"), M.critThreshold(v.reminders, "Pistols"), M.critThreshold(v.reminders, "")], [19, 20, 20]);
const ff = M.collectModifiers([get("Fortune's Favor"), get("Telekinetic Power"), get("Fringe Savant")]);
eq("Fortune's Favor: silent on a normal hit", M.rollModifiers(ff.reminders, ["attack.melee"], "", {}), { bonus: 0, dice: 0, extra: [], several: 0, notes: [], triggered: [] });
eq("Fortune's Favor: speaks on a critical hit", M.rollModifiers(ff.reminders, ["attack.melee"], "", { triggers: ["natural20", "crit"] }).triggered, ["Fortune's Favor: the free standard action may be used for something other than an attack"]);
eq("natural 20 on Use the Force sets off Telekinetic Power", get("Telekinetic Power").system.effects.map(e => `${e.trigger}/${e.triggerTags}/${e.regainsOnly}`), ["powerUsed/natural20/telekinetic"]);
eq("natural 20 on Stealth has a button of Fringe Savant's, not words", [M.rollModifiers(ff.reminders, ["skill.stealth", "skill.all"], "", { triggers: ["natural20"] }).triggered.length, get("Fringe Savant").system.effects.some(e => (e.on === "natural20") && (e.regains === "forcePoint"))], [0, true]);
eq("nothing triggered lands in the sheet totals", ff.totals, {});
const ws = all.find(t => t.name === "Wicked Strike").system.effects[0];
eq("Wicked Strike waits for a lightsaber critical hit", [ws.on, ws.rollTarget, ws.group, ws.steps], ["crit", "attack.melee", "Lightsabers", -2]);
// A penalty to damage reduction is taken off the best one, never below nothing.
eq("damage reduction: best, less a penalty, never negative", [D.applicableDR([{ value: 10 }, { value: 5 }]), D.applicableDR([{ value: 10 }, { value: -5 }]), D.applicableDR([{ value: 5 }, { value: -20 }]), D.applicableDR([{ value: -5 }])], [10, 5, 0, 0]);
// Damage dealt again "as stun damage" (Take Them Alive): the blow stands, only a drop changes its kind; nothing for a vehicle or one immune to stun.
eq("a drop counts as one by stun damage", [D.stunsInstead({ stun: true }, "down"), D.stunsInstead({ stun: true }, "dead"), D.stunsInstead({ stun: true }, ""), D.stunsInstead({}, "dead"), D.stunsInstead(null, "dead"), D.stunsInstead({ stun: true }, "dead", { immune: true }), D.stunsInstead({ stun: true }, "down", { vehicle: true })], [true, true, false, false, false, false, false]);
{ const hit = D.resolveDamage({ amount: 8, hp: 5, threshold: 16, condition: 0 }); eq("and the blow itself is not halved", [hit.taken, hit.hp, hit.outcome], [8, 0, "down"]); }
// One damage taken off: what it did goes, what came in between stays.
{ const st = (hp, condition = 0, statuses = [], more = {}) => ({ hp, temp: 0, condition, persistent: false, statuses, shield: null, ...more }), back = (...a) => { const b = D.backFrom(...a, { max: 50, bottom: 5 }); return [b.hp, b.condition, b.off]; };
  eq("nothing since: as it was", back(st(50), st(28, 1), st(28, 1)), [50, 0, []]);
  eq("hurt again by 10 since", back(st(50), st(28, 1), st(18, 1)), [40, 0, []]);
  eq("healed 5 since", back(st(40), st(28), st(33)), [45, 0, []]);
  eq("healed past full", back(st(50), st(28), st(40)), [50, 0, []]);
  eq("a step of its own since stays", back(st(50, 1), st(28, 2), st(28, 3)), [50, 2, []]);
  eq("the marks it put on go", back(st(12), st(0, 5, ["prone", "unconscious"]), st(0, 5, ["prone", "unconscious"])), [12, 0, ["prone", "unconscious"]]);
  eq("a mark that came later stays", back(st(30), st(10), st(10, 0, ["prone"])), [30, 0, []]);
  eq("a note of older make: all goes back", back(st(50), null, st(18, 1, ["prone"])), [50, 0, ["prone"]]); }
console.log(fails ? fails + " FAILED" : "all passed");
