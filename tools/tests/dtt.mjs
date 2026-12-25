import { pathToFileURL } from "node:url"; import path from "node:path";
globalThis.foundry = { utils: {}, data: { fields: {} }, abstract: {}, applications: { api: { ApplicationV2: class {} } } }; globalThis.Hooks = { on() {}, once() {} };
const d = await import(pathToFileURL(path.join(process.argv[2], "module/downtime.mjs")));
let bad = 0, n = 0; const eq = (name, got, want) => { n++; if ( JSON.stringify(got) !== JSON.stringify(want) ) { bad++; console.log("FAIL", name, JSON.stringify(got), "wanted", JSON.stringify(want)); } };
let s = { ...d.blank(), day: 3 };
s = d.withJob(s, { id: "a", actor: "M", hours: 1, dc: 20 });
eq("an hour today", [s.jobs[0].alloc, s.jobs[0].end], [{ 3: 1 }, 3]);
s = d.withJob(s, { id: "b", actor: "M", hours: 8, dc: 20 });
eq("a day's work spills over", [s.jobs[1].alloc, s.jobs[1].end], [{ 3: 7, 4: 1 }, 4]);
s = d.withJob(s, { id: "c", actor: "M", hours: 40, dc: 30 });
eq("a week", [s.jobs[2].end, d.loadOn(s, "M", 4), d.loadOn(s, "M", 9)], [9, 8, 1]);
eq("someone else is free", d.withJob(s, { id: "x", actor: "K", hours: 8, dc: 10 }).jobs[3].alloc, { 3: 8 });
// Helping uses the helper's own hours, and the job waits for hours both have.
let h = d.withJob({ ...d.blank(), day: 1 }, { id: "k", actor: "K", hours: 6, dc: 10 });
h = d.withJob(h, { id: "j", actor: "M", hours: 4, dc: 20 });
h = d.withHelper(h, "j", "K", { join: true });
eq("helper's hours", [h.jobs[1].helpers, h.jobs[1].alloc, h.jobs[1].end, d.loadOn(h, "K", 1), d.loadOn(h, "K", 2)], [["K"], { 1: 2, 2: 2 }, 2, 8, 2]);
eq("leaving", d.withHelper(h, "j", "K", { join: false }).jobs[1].alloc, { 1: 4 });
eq("cannot help oneself, or twice", [d.withHelper(h, "j", "M").jobs[1].helpers, d.withHelper(h, "j", "K").jobs[1].helpers], [["K"], ["K"]]);
// A modification made by hand: trained helpers share the time out.
let t = d.withJob({ ...d.blank(), day: 1 }, { id: "t", actor: "M", hours: 24, dc: 20, shared: true });
eq("three days alone", t.jobs[0].end, 3);
t = d.withHelper(t, "t", "A", { trained: true }); t = d.withHelper(t, "t", "B", { trained: true });
eq("a day with two trained helpers", [d.jobHours(t.jobs[0]), t.jobs[0].end], [8, 1]);
eq("an untrained helper shares nothing", d.jobHours(d.withHelper(t, "t", "C", { trained: false }).jobs[0]), 8);
// Joining work under way is fine, a roll in or not. Only a helper who has rolled cannot leave.
const rolledMain = { ...h, jobs: h.jobs.map(j => (j.id === "j") ? { ...j, rolls: { M: { totals: [14] } } } : j) };
eq("join after the first roll", [d.withHelper(rolledMain, "j", "Z").jobs[1].helpers, d.withHelper(rolledMain, "j", "Z").jobs[1].alloc], [["K", "Z"], { 1: 2, 2: 2 }]);
eq("a helper who has not rolled leaves", d.withHelper(rolledMain, "j", "K", { join: false }).jobs[1].helpers, []);
const rolledHelper = { ...h, jobs: h.jobs.map(j => (j.id === "j") ? { ...j, rolls: { K: { totals: [11] } } } : j) };
eq("a helper who has rolled stays", d.withHelper(rolledHelper, "j", "K", { join: false }).jobs[1].helpers, ["K"]);
// Joining a job part done: the days worked stay, the rest is shared and packed from today.
let w = d.withJob({ ...d.blank(), day: 1 }, { id: "w", actor: "M", hours: 24, dc: 20, shared: true });
w = { ...w, day: 2 };
w = d.withHelper(w, "w", "A", { trained: true });
eq("joining on the second day", [w.jobs[0].alloc, w.jobs[0].end], [{ 1: 8, 2: 8 }, 2]);
// An activity with no check: it only takes the time.
const g = d.withJob({ ...d.blank(), day: 1 }, { id: "g", actor: "M", hours: 8, checks: 0, dc: 0, kind: "custom" });
eq("no check", [g.jobs[0].checks, g.jobs[0].alloc, d.judge(g.jobs[0], [], [])], [0, { 1: 8 }, { made: [], aid: [] }]);
// Joining once a roll is in needs the hours free on the job's days.
let full = d.withJob({ ...d.blank(), day: 1 }, { id: "big", actor: "K", hours: 8, dc: 10 });
full = d.withJob(full, { id: "one", actor: "M", hours: 1, dc: 20 });
const fullRolled = { ...full, jobs: full.jobs.map(j => (j.id === "one") ? { ...j, rolls: { M: { totals: [12] } } } : j) };
eq("no hours, no late join", [d.hasRoom(fullRolled, fullRolled.jobs[1], "K"), d.withHelper(fullRolled, "one", "K").jobs[1].helpers, d.hasRoom(fullRolled, fullRolled.jobs[1], "Z"), d.withHelper(fullRolled, "one", "Z").jobs[1].helpers], [false, [], true, ["Z"]]);
// A rangefinder: no penalty at short range, and nothing else about the weapon changes.
const rgx = await import(pathToFileURL(path.join(process.argv[2], "module/range.mjs")));
const pens = { pointBlank: 0, short: -2, medium: -5, long: -10 };
eq("easy short range", [rgx.rangeBand(50, [30, 60, 150, 300], { penalties: pens, easyShort: true }), rgx.rangeBand(200, [30, 60, 150, 300], { accuracy: "inaccurate", penalties: pens, easyShort: true }), rgx.bandPenalty("short", { penalties: pens })],
  [{ band: "short", penalty: 0 }, { band: "beyond", penalty: 0 }, { band: "short", penalty: -2 }]);
// Judging.
eq("made with help", d.judge({ dc: 20, checks: 1 }, [17], [[12], [9]]), { made: [false], aid: [2] });
eq("two helpers", d.judge({ dc: 20, checks: 1 }, [17], [[12], [10]]), { made: [true], aid: [4] });
eq("hour by hour", d.judge({ dc: 15, checks: 3 }, [15, 13, 9], [[10, 11, 3]]), { made: [true, true, false], aid: [2, 2, 0] });
// Finding what to build.
const pr = await import(pathToFileURL(path.join(process.argv[2], "module/projects.mjs")));
const things = [{ name: "Heavy Blaster Pistol", kind: "weapons", words: "Pistols" }, { name: "Blaster Pistol", kind: "weapons", words: "Pistols" }, { name: "Pistol Grip Scope", kind: "upgrades", words: "weapon" }, { name: "Vibroblade", kind: "weapons", words: "Advanced Melee Weapons" }, { name: "Blast Helmet and Vest", kind: "armor", words: "light" }];
const found = (q, k) => pr.searchBuildable(things, q, k).map(e => e.name);
eq("parts of words, any order", found("pis bla"), ["Blaster Pistol", "Heavy Blaster Pistol"]);
eq("a name that starts with it comes first", found("pistol"), ["Pistol Grip Scope", "Blaster Pistol", "Heavy Blaster Pistol"]);
eq("by what it is", found("melee"), ["Vibroblade"]);
eq("by kind", [found("bla", "armor"), found("", "upgrades"), found("zzz")], [["Blast Helmet and Vest"], ["Pistol Grip Scope"], []]);
eq("nothing typed: everything", found("").length, 5);
eq("a jump of 3.5 days from day 4 is days 4 to 7", d.periodFor(4, 3.5, "In hyperspace"), { label: "In hyperspace", from: 4, to: 7 });
eq("a jump of half a day is that day", d.periodFor(4, 0.5, "x"), { label: "x", from: 4, to: 4 });
// What falls on a day of the month page: deadlines first, then work, licences, arrivals; each on the day of the clock it falls on.
eq("marks of the month", d.datedMarks({ jobs: [{ end: 2, label: "Build" }], countdowns: [{ end: 3996, label: "Wipe" }, { end: 86400 + 5, label: "Dawn" }], licences: [{ at: 86400 * 2, label: "Licence: Rifle" }], visits: [{ time: 10, label: "Tatooine" }, { time: 86400, label: "" }] }),
  { 1: [{ label: "Wipe", kind: "countdown" }, { label: "Tatooine", kind: "visit" }], 2: [{ label: "Dawn", kind: "countdown" }, { label: "Build", kind: "job" }], 3: [{ label: "Licence: Rifle", kind: "licence" }] });
eq("nothing: no marks", d.datedMarks(), {});
console.log(bad ? `${bad} of ${n} failed` : `${n} passed`); process.exit(bad ? 1 : 0);
