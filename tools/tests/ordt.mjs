globalThis.foundry = { applications: { api: { ApplicationV2: class {} } }, utils: {} }; globalThis.Hooks = { on() {}, once() {} }; globalThis.CONFIG = {}; globalThis.game = { i18n: { localize: k => k, format: k => k } };
const sys = process.argv[2];
const { withLine, dues, invoiceTotal } = await import(`file:///${sys}/module/ledger.mjs`);
const { unfitFor } = await import(`file:///${sys}/module/upgrades.mjs`);
let p = 0, f = 0; const eq = (n, a, b) => { JSON.stringify(a) === JSON.stringify(b) ? p++ : (f++, console.log("FAIL", n, JSON.stringify(a), JSON.stringify(b))); };
eq("total", invoiceTotal([{ amount: 1200 }, { amount: 600 }], 300), 2100);
const list = withLine(withLine([], { kind: "invoice", status: "due", amount: -500 }), { kind: "bill", status: "due", amount: 200 });
eq("dues", [dues(list).oweTotal, dues(list).owedTotal], [500, 200]);
let many = []; for ( let i = 0; i < 5; i++ ) many = withLine(many, { kind: i === 0 ? "invoice" : "in", status: i === 0 ? "due" : "", amount: i }, 3);
eq("keeps due", [many.length, many[0].status], [3, "due"]);
eq("stripped area", unfitFor({ improves: ["damage"] }, { type: "weapon", system: { stripped: ["damage"] } }).map(r => r.key), ["strippedArea"]);
eq("pending area", unfitFor({ improves: ["range"] }, { type: "weapon", system: { stripped: [], pendingStrip: "range" } }).map(r => r.key), ["strippedArea"]);
eq("other area", unfitFor({ improves: ["damage"] }, { type: "weapon", system: { stripped: ["range"] } }), []);
console.log(p, "pass", f, "fail");
{
  const { afterCard } = await import(`file:///${sys}/module/upgrades.mjs`);
  let p2 = 0, f2 = 0; const eq2 = (n, a, b) => { a === b ? p2++ : (f2++, console.log("FAIL", n, a, b)); };
  const card = (roll, first = 14) => ({ id: "x", rolls: [{ total: first }], flags: { "saga-edition": { roll } } });
  eq2("force adds", afterCard(card({ forced: true, total: 19 })), 19);
  eq2("reroll second lower", afterCard(card({ rerollKeep: "second", total: 9 })), 9);
  eq2("as rolled", afterCard(card({ total: 14 })), 14);
  eq2("no total on the card", afterCard(card(undefined)), 14);
  console.log("card:", p2, "pass", f2, "fail");
}
{
  const cfg = await import(`file:///${sys}/module/config.mjs`); globalThis.SAGA = cfg.SAGA;
  const { buildNeed, buildDc, materialsCost } = await import(`file:///${sys}/module/projects.mjs`);
  let p3 = 0, f3 = 0; const eq3 = (n, a, b) => { JSON.stringify(a) === JSON.stringify(b) ? p3++ : (f3++, console.log("FAIL", n, a, b)); };
  eq3("need small", buildNeed("small"), 3); eq3("need medium", buildNeed("medium"), 10); eq3("need large", buildNeed("large"), 50); eq3("need huge", buildNeed("huge"), 100);
  eq3("dc", buildDc("moderate", ["wellKnown", "schematics"]), 10); eq3("dc poor", buildDc("simple", ["poor"]), 20);
  eq3("cost item", materialsCost("weapon", 1000), 1000); eq3("cost upgrade", materialsCost("upgrade", 1200), 2400);
  console.log("projects:", p3, "pass", f3, "fail");
}
