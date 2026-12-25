// Round 9, gear: devices on the map (module/devices.mjs) and running time outside a fight (module/running.mjs).
import { pathToFileURL } from "node:url";
globalThis.foundry = { utils: { escapeHTML: s => s }, applications: { api: { ApplicationV2: class {} } }, abstract: { TypeDataModel: class {}, DataModel: class {} }, data: { fields: new Proxy({}, { get: () => class {} }) } };
globalThis.game = { i18n: { localize: k => k, format: k => k } }; globalThis.Hooks = { on() {}, once() {} }; globalThis.CONFIG = {};
const root = process.argv[2] ?? process.cwd();
const D = await import(pathToFileURL(root + "/module/devices.mjs"));
let pass = 0, fail = 0; const eq = (n, a, b) => { if ( JSON.stringify(a) === JSON.stringify(b) ) pass++; else { fail++; console.log("FAIL", n, JSON.stringify(a), "want", JSON.stringify(b)); } };
eq("a strip 6 wide along a row", D.stripCorners({ x: 500, y: 1500 }, { x: 2500, y: 1500 }, 6, 120, 100), [500, 1800, 2500, 1800, 2500, 1200, 500, 1200]);
eq("no longer than it may be", D.stripCorners({ x: 0, y: 0 }, { x: 5000, y: 0 }, 2, 10, 100), [0, 100, 1000, 100, 1000, -100, 0, -100]);
eq("two clicks on one point", D.stripCorners({ x: 5, y: 5 }, { x: 5, y: 5 }, 6, 120, 100), null);
const strip = D.stripCorners({ x: 500, y: 1500 }, { x: 2500, y: 1500 }, 6, 120, 100);
eq("on the strip, beside it, past its end", [D.inPolygon(strip, { x: 1250, y: 1450 }), D.inPolygon(strip, { x: 1250, y: 1900 }), D.inPolygon(strip, { x: 2600, y: 1500 })], [true, false, false]);
eq("a square device", [D.onDevice({ type: "rectangle", x: 100, y: 100, width: 200, height: 200 }, { x: 150, y: 150 }), D.onDevice({ type: "rectangle", x: 100, y: 100, width: 200, height: 200 }, { x: 300, y: 150 })], [true, false]);
{ const C = await import(pathToFileURL(root + "/module/copies.mjs"));
  eq("a copy takes what it never had, keeps what it has, and its own state", C.fillFrom({ wear: "", alters: [], weight: 2, chargesLeft: 0, quantity: 1 }, { wear: "head", alters: [{ field: "damage" }], weight: 3, chargesLeft: 8, quantity: 5, extra: 1 }, { wear: "", alters: [], weight: 0, chargesLeft: 0, quantity: 1 }, ["chargesLeft", "quantity"]), { wear: "head", alters: [{ field: "damage" }] }); }
{ const cfg = await import(pathToFileURL(root + "/module/config.mjs")); globalThis.SAGA = cfg.SAGA; const U = await import(pathToFileURL(root + "/module/upgrades.mjs"));
  const line = [{ field: "skillBonus", how: "add", value: "1" }];
  eq("a mastercraft device raises the bonus it gives", U.skillBonusOf({ modifiers: [{ target: "skill.treatInjury", value: 2, type: "equipment" }, { target: "defense.reflex", value: 1, type: "equipment" }] }, line).modifiers.map(m => m.value), [3, 1]);
  eq("or gives one where there was none", U.skillBonusOf({ modifiers: [] }, line).modifiers.map(m => [m.target, m.value, m.type]), [["skill.all", 1, "equipment"]]);
  eq("no line, nothing changed", U.skillBonusOf({ modifiers: [] }, []), {});
  eq("what an item must have", [U.hostHas("fortitude", "armor", { fortitude: 2 }), U.hostHas("fortitude", "armor", { fortitude: 0 }), U.hostHas("stunOrIon", "weapon", { ion: true }), U.hostHas("power", "equipment", {})], [true, false, true, false]); }
{ const T = await import(pathToFileURL(root + "/module/tether.mjs"));
  eq("a line 30 along and 40 up is 50 long", T.lineLength(30, 40), 50);
  eq("a ride of 12 squares straight up a 20-square line", T.rideTo({ x: 500, y: 500, up: 0 }, { x: 500, y: 500, up: 20 }, 12, 100), { x: 500, y: 500, up: 12, moved: 12, there: false });
  eq("the last stretch", T.rideTo({ x: 500, y: 500, up: 12 }, { x: 500, y: 500, up: 20 }, 12, 100), { x: 500, y: 500, up: 20, moved: 8, there: true });
  eq("along a zipline", T.rideTo({ x: 0, y: 0, up: 10 }, { x: 2400, y: 0, up: 0 }, 13, 100), { x: 1200, y: 0, up: 5, moved: 13, there: false }); }
try {
  const R = await import(pathToFileURL(root + "/module/running.mjs"));
  eq("two minutes are twenty rounds", R.passed(3936, 4056), { rounds: 20, hours: 0 });
  eq("two hours on", R.passed(3936, 11136), { rounds: 1200, hours: 2 });
  eq("the clock set back", R.passed(4000, 3000), { rounds: 0, hours: 0 });
} catch ( err ) { fail++; console.log("FAIL running.mjs did not load:", err.message); }
console.log(pass, "pass", fail, "fail"); process.exit(fail ? 1 : 0);
