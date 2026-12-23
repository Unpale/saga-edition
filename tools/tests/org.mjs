// Organizations: standing, ranks, rewards, orders and what a mission may draw; and that everything named in the tables exists.
import { pathToFileURL } from "node:url"; import path from "node:path"; import fs from "node:fs";
const sys = process.argv[2];
globalThis.foundry ??= { utils: {}, data: { fields: {} }, abstract: {} };
Math.clamp ??= (n, a, b) => Math.min(b, Math.max(a, n));
const load = f => import(pathToFileURL(path.join(sys, f)));
const O = await load("module/organizations.mjs"), D = await load("module/organization-data.mjs"), { challengeLevel } = await load("module/npc.mjs"), { SAGA } = await load("module/config.mjs");
let bad = 0, n = 0; const eq = (name, got, want) => { n++; if ( JSON.stringify(got) !== JSON.stringify(want) ) { bad++; console.log("FAIL", name, JSON.stringify(got), "wanted", JSON.stringify(want)); } };
const facts = o => ({ level: 7, heroic: 7, species: ["Human"], classes: [{ name: "Soldier", levels: 7 }], abilities: { cha: 14 }, bab: 7, skills: { persuasion: { trained: true, focus: false, total: 11, ability: "cha" }, knowledgeTactics: { trained: true, focus: true, total: 15, ability: "int" } }, feats: ["Skill Focus"], talents: [{ name: "Born Leader", tree: "Leadership" }], powers: [], gear: [], force: false, dark: 5, credits: 120000, founds: false, officerTraining: false, ...o });
const crit = (key, picks = D.CRITERIA[key].picks ?? [], by = D.CRITERIA[key].by, more = {}) => ({ id: key, key, picks, by, n: D.CRITERIA[key].n ?? 0, ...more });
const org = (criteria, more = {}) => ({ type: "business", step: 1, criteria, ranks: [{ id: "a", at: 1, gains: [] }, { id: "b", at: 10, gains: ["stipend"] }, { id: "c", at: 20, gains: ["discount", "meeting"] }], duties: [], founder: "", ...more });

eq("how much less each counts for", [1, 7, 8, 14, 15, 20].map(O.stepFor), [1, 1, 2, 2, 4, 4]);
eq("never less than 1, and nothing stays nothing", [O.counts(3, 2), O.counts(1, 4), O.counts(-10, 4), O.counts(-1, 4), O.counts(0, 2), O.counts(8, 4), O.counts(3.5)], [1, 1, -2, -1, 0, 2, 3]);
const w = (c, f = {}) => O.weigh(c, facts(f));
eq("off the sheet", [w(crit("level")), w(crit("species", ["human"])), w(crit("species", ["Wookiee"])), w(crit("class", ["Soldier"])), w(crit("charisma")), w(crit("bab")), w(crit("bab"), { bab: 15 }), w(crit("dark")), w(crit("wealth"))], [3.5, 1, 0, 1, 1, 1, 3, 1.25, 2]);
eq("skills", [w(crit("skill", ["persuasion"])), w(crit("focus", ["knowledgeTactics"])), w(crit("specialist")), w(crit("untrained", ["persuasion"])), w(crit("untrained", ["stealth"]))], [1, 2, 1, 0, -2]);
eq("what somebody lacks", [w(crit("lacksFeat", ["Toughness"])), w(crit("lacksFeat", ["Skill Focus"])), w(crit("noForce")), w(crit("lacksBab")), w(crit("lacksBab"), { bab: 4 })], [-3, 0, -2, 0, -3]);
eq("one that nothing was chosen for says nothing", [w(crit("feat")), w(crit("lacksFeat"))], [0, 0]);
eq("an officer's levels, half of them", w(crit("officer"), { classes: [{ name: "Officer", levels: 5 }] }), 2.5);
eq("a talent of a tree", w(crit("tree")), 1);
eq("deeds", [O.deedWorth(crit("defeats"), { step: 1 }, 10), O.deedWorth(crit("defeats"), { step: 2 }, 10), O.deedWorth(crit("donation"), { step: 2 }, 23000), O.deedWorth(crit("donation"), { step: 1 }, 4000), O.deedWorth(crit("foeFriend"), { step: 1 }, 6), O.deedWorth(crit("mission"), { step: 4 }), O.deedWorth(crit("loses"), { step: 1 }, 15000)], [2, 1, 2, 0, -6, 1, -3]);

const m = (log = [], more = {}) => ({ uuid: "x", base: 0, enlisted: false, log: log.map(by => ({ by })), ...more }), st = (o, mm, f) => { const s = O.standingOf(o, mm, facts(f)); return [s.total, s.rank?.id ?? null, s.next?.id ?? null]; };
eq("standing", [st(org([crit("level")]), m([5, 3])), st(org([crit("level")]), m([-9])), st(org([]), m([30]))], [[11, "b", "c"], [-6, null, "a"], [30, "c", null]]);
eq("a founder starts at 10, with the feat for it", [st(org([], { founder: "x" }), m(), { founds: true })[0], st(org([], { founder: "x" }), m())[0]], [10, 0]);
const army = org([crit("officer")], { type: "military", officers: true, ranks: D.ARMY.map(([id, at, bonus, orders, gains = []]) => ({ id, at, bonus, orders, gains })) });
eq("an officer by class is a lieutenant", st(army, m([1]), { classes: [{ name: "Officer", levels: 1 }] })[1], "second");
eq("an enlisted soldier stops at 11, unless trained for more", [st(army, m([20], { enlisted: true })), st(army, m([20], { enlisted: true }), { officerTraining: true })], [[11, "master", "second"], [22, "commander", "major"]]);
eq("the ranks of an army", [0, 1, 4, 6, 7, 8, 9, 10, 11, 15, 16, 19, 21, 24, 26, 28].map(x => st(army, m([x]))[1]), [null, "recruit", "private", "corporal", "sergeant", "warrant", "warrant", "chief", "master", "second", "first", "captain", "commander", "major", "colonel", "general"]);
eq("lower ranks' rewards are kept", O.gainsAt(org([]), { at: 20 }), ["stipend", "discount", "meeting"]);
eq("one a tier is free, the next takes a duty", [O.owesDuties(org([])), O.owesDuties(org([], { duties: ["danger"] })), O.owesDuties(army)], [1, 0, 0]);
eq("past ten that raise, as many that lower", [O.owesCriteria(org(Array(12).fill(crit("mission")))), O.owesCriteria(org([...Array(12).fill(crit("mission")), crit("failed")])), O.owesCriteria(org(Array(10).fill(crit("mission"))))], [2, 1, 0]);
eq("a founder's organization grows with them", [O.scaleOf({ scale: 9 }), O.scaleOf({ scale: 9 }, facts({ founds: true, heroic: 9 }))], [9, 6]);
eq("orders left", O.ordersLeft({ orders: [2, 1, 0] }, { mortar: 1, airstrike: 1, squad: 1 }, D.ORDERS), { minor: { left: 0, of: 2 }, major: { left: 0, of: 1 }, command: { left: 0, of: 0 } });
eq("what may be drawn", [O.poolOf([{ level: 4 }, { level: 4, bonus: 2 }, { level: 5, bonus: 1 }]), O.poolOf([{ level: 5 }], true)], [{ levels: 15, gear: 30000, ships: 0 }, { levels: 5, gear: 2500, ships: 50000 }]);
eq("levels in an NPC's notes", ["<p>Medium Human Nonheroic 9/Soldier 1/Elite Trooper 2</p>", "<p>Large Aquatic Beast 9</p>", "<p>Medium Human Nonheroic 4</p><p>Speed: 6 Squares</p>", "", "<p>Nothing here</p>"].map(x => O.levelInNotes(x, challengeLevel)), [6, 8, 1, null, null]);

// Every kind starts out balanced, and knows its words.
const L = JSON.parse(fs.readFileSync(path.join(sys, "lang/en.json"))).SAGA, W = L.Org;
for ( const [type, list] of Object.entries(D.START) ) eq(`${type}: known criteria`, list.filter(([k]) => !D.CRITERIA[k]), []);
for ( const [type, list] of Object.entries(D.START) ) if ( type !== "military" ) eq(`${type}: balanced`, O.owesCriteria({ criteria: list.map(([k]) => ({ by: D.CRITERIA[k].by })) }), 0);
eq("words for every kind, criterion, reward, order and duty", [Object.keys(D.TYPES).filter(k => !W.type[k] || (k !== "military" && !W.titles[k]?.[3])), Object.keys(D.CRITERIA).filter(k => !W.short[k] || !W.criterion[k]), Object.keys(D.GAINS).filter(k => !W.gain[k]), Object.keys(D.ORDERS).filter(k => !W.order[k]), Object.keys(D.DUTIES).filter(k => !W.duty[k] || !W.dutyShort[k]), D.ARMY.filter(([k]) => !W.army[k])], [[], [], [], [], [], []]);
const code = ["organizations", "organization-window", "missions"].map(f => fs.readFileSync(path.join(sys, `module/${f}.mjs`), "utf8")).join("\n"), at = k => k.split(".").reduce((o, x) => o?.[x], W);
eq("every word asked for is there", [...new Set([...code.matchAll(/\bT\("([\w.]+)"/g)].map(x => x[1]))].filter(k => typeof at(k) !== "string"), []);
const names = Object.fromEntries(["weapons", "armor", "equipment", "vehicles", "droids", "classes", "talents"].map(p => [p, fs.readdirSync(path.join(sys, "packs/_source", p)).map(f => JSON.parse(fs.readFileSync(path.join(sys, "packs/_source", p, f))))])), goods = new Set(["weapons", "armor", "equipment", "vehicles", "droids"].flatMap(p => names[p].map(x => x.name)));
eq("every thing in a kit or a drop exists", [...new Set([...D.KITS.flatMap(k => Object.keys(k[2])), ...Object.values(D.ORDERS).flatMap(o => (o.crates ?? []).flatMap(c => [...c.items.map(i => i[0]), c.droid].filter(Boolean))), D.RATION])].filter(x => !goods.has(x)), []);
eq("every class and tree exists", [Object.values(D.CRITERIA).filter(c => c.pick === "class").flatMap(c => c.picks ?? []).filter(x => !names.classes.some(k => k.name === x)), names.talents.some(t => t.system.tree === "Leadership"), Object.values(D.START).flat().filter(([k, p]) => ["skill", "focus", "untrained"].includes(k) && !SAGA.skills[p?.[0]]).length], [[], true, 0]);
// What each kit costs is what it is put together for.
const worth = name => { const x = ["weapons", "armor", "equipment"].flatMap(p => names[p]).find(i => i.name === name); if ( x ) return Number(x.system.cost); const v = names.vehicles.find(i => i.name === name); if ( v ) return Number((/([\d,]+)\s*\(?used/i.exec(v.system.cost)?.[1] ?? v.system.cost).replace(/,/g, "")); return Number(/([\d,]+) credits/.exec(names.droids.find(i => i.name === name)?.system.notes)?.[1]?.replace(/,/g, "") ?? 0); };
console.log("kits:", D.KITS.map(([k, of, things]) => `${k} ${of}: ${Object.entries(things).reduce((s, [t, c]) => s + (worth(t) * c), 0)}`).join("; "));
console.log(bad ? `${bad} of ${n} FAILED` : `all ${n} pass`);
