import { pathToFileURL } from "node:url"; import path from "node:path";
globalThis.foundry = { utils: {}, data: { fields: {} }, abstract: {} };
const f = await import(pathToFileURL(path.join(process.argv[2], "module/force.mjs")));
let bad = 0, n = 0; const eq = (name, got, want) => { n++; if ( JSON.stringify(got) !== JSON.stringify(want) ) { bad++; console.log("FAIL", name, JSON.stringify(got), "wanted", JSON.stringify(want)); } };
const tiers = [{ dc: 18, text: "b" }, { dc: 13, text: "a" }, { dc: 23, text: "c" }];
eq("tiers", [12, 13, 17, 18, 22, 23, 40].map(t => f.regimenTier(tiers, t)?.text ?? null), [null, "a", "a", "b", "b", "c", "c"]);
eq("no tiers", f.regimenTier([], 30), null);
const H = 3600;
eq("free", f.regimenBlocked({ now: 100 }), "");
eq("benefit running", f.regimenBlocked({ benefitSince: 0, now: 23 * H }), "benefit");
eq("benefit over", f.regimenBlocked({ benefitSince: 0, now: 24 * H }), "");
eq("failed today", f.regimenBlocked({ failedAt: 0, now: 5 * H }), "failed");
eq("failed yesterday", f.regimenBlocked({ failedAt: 0, now: 25 * H }), "");
eq("benefit comes first", f.regimenBlocked({ benefitSince: 0, failedAt: 0, now: H }), "benefit");
eq("needs Force Sensitivity", f.traditionRefusal({ sensitive: false }, {}), "sensitive");
eq("open tradition", f.traditionRefusal({ sensitive: true, species: "Human" }, { species: "", darkSide: 0 }), "");
eq("species", [f.traditionRefusal({ sensitive: true, species: "Human" }, { species: "Miraluka" }), f.traditionRefusal({ sensitive: true, species: "miraluka" }, { species: "Miraluka" }), f.traditionRefusal({ sensitive: true, species: "Kissai" }, { species: "Massassi, Kissai" })], ["species", "", ""]);
eq("dark side", [f.traditionRefusal({ sensitive: true, darkSide: 0 }, { darkSide: 1 }), f.traditionRefusal({ sensitive: true, darkSide: 2 }, { darkSide: 1 })], ["darkSide", ""]);
// What is ticked beside the power's other choices, and what spares the dark side's mark.
{ const o = (def, own = false) => ({ own, def });
  eq("ticked beside the rest", [f.besideOthers(o({ optional: true, addsDamage: "max(1, @abilities.cha.mod)" })), f.besideOthers(o({ optional: true, sparesDarkSide: true })), f.besideOthers(o({ optional: true, asStun: true })),
    f.besideOthers(o({ optional: true, addsDamage: "2d6" }, true)), f.besideOthers(o({ cost: "forcePoint", addsDamage: "2d6" })), f.besideOthers(o({ optional: true, setAction: "swift" })), f.besideOthers(o({ optional: true, steps: 1, insteadOf: true })),
    f.besideOthers(o({ optional: true, modifiers: [{ target: "attack.all", value: 1 }] })), f.besideOthers(o({ optional: true, asAreaAttack: true, setArea: "square" }))], [true, true, true, false, false, false, false, false, false]);
  eq("spares the dark side", [f.sparesDark([{ sparesDarkSide: true }]), f.sparesDark([{ sparesDarkSide: true }, { cost: "forcePoint", rangeTimes: 10 }]), f.sparesDark([{ sparesDarkSide: true }, { cost: "destinyPoint" }]), f.sparesDark([{ sparesDarkSide: true }, { alsoDestiny: true }]),
    f.sparesDark([{ sparesDarkSide: true }, { setAction: "swift" }]), f.sparesDark([{ cost: "forcePoint" }]), f.sparesDark([])], [true, false, false, false, true, false, false]); }
// Round 9: what a tradition asks, how many techniques and secrets, and no Force Point on a dark side power's check.
eq("a tradition's other conditions", [f.traditionRefusal({ sensitive: true, orgTypes: ["business"] }, { needOrgTypes: ["military", "force"] }), f.traditionRefusal({ sensitive: true, orgTypes: ["Military"] }, { needOrgTypes: ["military", "force"] }),
  f.traditionRefusal({ sensitive: true, owned: ["Mind Trick"] }, { needItems: ["Visions", "Farseeing"] }), f.traditionRefusal({ sensitive: true, owned: ["farseeing"] }, { needItems: ["Visions", "Farseeing"] }),
  f.traditionRefusal({ sensitive: true }, { gmJudges: true }), f.traditionRefusal({ sensitive: true, darkSide: 0 }, { darkSide: 1, gmJudges: true })], ["organization", "", "items", "", "gm", "darkSide"]);
eq("as many as its classes give", [f.loreFull(1, 0), f.loreFull(1, 1), f.loreFull(0, 0), f.loreFull(null, 5)], [false, true, true, false]);
{ const FP = await import(pathToFileURL(path.join(process.argv[2], "module/forcepoints.mjs")));
  eq("no Force Point on that check", [FP.barredOnPower(["Force Lightning", "force power", "darkSide"], 0), FP.barredOnPower(["Vital Transfer", "force power", "lightSide"], 0), FP.barredOnPower(["Vital Transfer", "force power", "lightSide"], 2), FP.barredOnPower(["force power"], 5), FP.barredOnPower(["darkSide"], 0), FP.barredOnPower([], 0)], ["darkSide", "", "lightSide", "", "", ""]); }
{ const PR = await import(pathToFileURL(path.join(process.argv[2], "module/prestige.mjs")));
  eq("a prestige class's membership and lightsaber", [PR.prestigeUnmet({ needOrgTypes: ["military"] }, { orgTypes: ["business"] }).map(u => u.key), PR.prestigeUnmet({ needOrgTypes: ["military"] }, { orgTypes: ["military"] }), PR.prestigeUnmet({ needBuiltLightsaber: true }, {}).map(u => u.key), PR.prestigeUnmet({ needBuiltLightsaber: true }, { builtLightsaber: true })], [["organization"], [], ["builtLightsaber"], []]); }
// A regimen's check: the skill, less the Dark Side Score where the regimen says so. The calendar's roll and the sheet's are the same one.
{ const who = { system: { darkSide: 3, skills: { useTheForce: { total: 12 } } } };
  eq("regimen modifier", [f.regimenMod(who, { system: { darkSidePenalty: true } }), f.regimenMod(who, { system: { darkSidePenalty: false } })], [9, 12]);
  const fs = await import("node:fs"), dt = fs.readFileSync(path.join(process.argv[2], "module/downtime.mjs"), "utf8");
  eq("the calendar's regimen is rolled by its performer and applied at the day's end", [/job\.kind === "regimen"[\s\S]{0,200}rollRegimen\(actor, item\)/.test(dt), /applyRegimen\(actor, item, totals\[0\]/.test(dt), /kind: "regimen"[^\n]*checks: 1/.test(dt)], [true, true, true]); }
console.log(bad ? `${bad} of ${n} failed` : `force lore: ${n} pass`);
