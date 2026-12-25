import { pathToFileURL } from "node:url";
class Model { static defineSchema() { return {}; } }
globalThis.foundry = { utils: { escapeHTML: s => s }, applications: { api: { ApplicationV2: class {} } }, abstract: { TypeDataModel: Model, DataModel: Model }, data: { fields: new Proxy({}, { get: () => class {} }) } };
globalThis.game = {}; globalThis.Hooks = { on() {}, once() {} }; globalThis.CONFIG = {};
const { nextPrice, totals, refunds, clock, aidOf } = await import(pathToFileURL(process.argv[2] + "/module/workstation.mjs"));
let pass = 0, fail = 0; const eq = (n, a, b) => { if ( JSON.stringify(a) === JSON.stringify(b) ) pass++; else { fail++; console.log("FAIL", n, JSON.stringify(a), "want", JSON.stringify(b)); } };
eq("fit", nextPrice({ kind: "fit", price: 1000, state: "todo" }), 1000);
eq("fit again", nextPrice({ kind: "fit", price: 1000, state: "failed" }), 500);
eq("fit spare", nextPrice({ kind: "fit", price: 1000, state: "todo" }, true), 0);
eq("fit spare failed", nextPrice({ kind: "fit", price: 1000, state: "failed" }, true), 500);
eq("remove", nextPrice({ kind: "remove", price: 300, state: "todo" }), 0);
eq("build once", [nextPrice({ kind: "build", price: 400, state: "todo" }), nextPrice({ kind: "build", price: 400, state: "todo", charged: 400 })], [400, 0]);
eq("done", nextPrice({ kind: "strip", price: 50, state: "done" }), 0);
const p = { steps: [{ kind: "buy", price: 500, state: "done", charged: 500 }, { kind: "fit", price: 1000, state: "failed", charged: 1000 }, { kind: "strip", price: 50, state: "todo" }],
  funds: [{ actor: "A", name: "A", amount: 800 }, { actor: "B", name: "B", amount: 900 }], salvage: [{ value: 300 }] };
eq("totals", totals(p), { total: 2050, charged: 1500, salvage: 300, credits: 1700, funded: 2000, free: 500, toGo: 50 });
eq("refunds", refunds(p), [{ actor: "B", name: "B", amount: 500 }]);
eq("refunds none used", refunds({ steps: [{ kind: "fit", price: 100, state: "todo" }], funds: [{ actor: "A", name: "A", amount: 60 }], salvage: [] }), [{ actor: "A", name: "A", amount: 60 }]);
eq("salvage first", refunds({ steps: [{ kind: "buy", price: 200, state: "done", charged: 200 }], funds: [{ actor: "A", name: "A", amount: 100 }], salvage: [{ value: 250 }] }), [{ actor: "A", name: "A", amount: 100 }]);
eq("an hour today", clock(null, 5, 1), { ready: 6, busy: { day: 5, used: 1 } });
eq("then seven more", clock({ day: 5, used: 1 }, 5, 7), { ready: 6, busy: { day: 6, used: 0 } });
eq("two days", clock(null, 5, 16), { ready: 7, busy: { day: 7, used: 0 } });
eq("stale busy", clock({ day: 3, used: 4 }, 5, 2), { ready: 6, busy: { day: 5, used: 2 } });
eq("after a queue", clock({ day: 7, used: 0 }, 5, 8), { ready: 8, busy: { day: 8, used: 0 } });
eq("a day half given to the calendar", clock(null, 5, 8, 8, d => (d === 5) ? 4 : 0), { ready: 7, busy: { day: 6, used: 4 } });
eq("a full day elsewhere is skipped", clock(null, 5, 2, 8, d => (d === 5) ? 8 : 0), { ready: 7, busy: { day: 6, used: 2 } });
eq("aid", aidOf({ aids: [{ total: 12 }, { total: 9 }, { total: 10 }] }), 4);
console.log(pass, "pass", fail, "fail");
