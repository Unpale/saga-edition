// The opening crawl: its line of time, where a showing stands, and who is missing.
import { pathToFileURL } from "node:url";
globalThis.foundry = { utils: { escapeHTML: s => s }, applications: { api: { ApplicationV2: class {}, DocumentSheetV2: class {} } } };
globalThis.game = { i18n: { format: (k, d) => `${k.split(".").pop()} ${Object.values(d).join(" ")}` } };
const { timeline, elapsedOf, rollCall, spell, BLANK } = await import(pathToFileURL(process.argv[2] + "/module/crawl.mjs"));
let pass = 0, fail = 0; const eq = (n, a, b) => { if ( JSON.stringify(a) === JSON.stringify(b) ) pass++; else { fail++; console.log("FAIL", n, JSON.stringify(a), "want", JSON.stringify(b)); } };
const full = timeline({ ...BLANK, opening: "a", logoText: "b", pace: 10 }, 70);
eq("in order", [full.opening.from < full.opening.to, full.opening.to < full.logo.from, full.crawl.from > full.logo.from, full.crawl.from < full.logo.to], [true, true, true, true]);
eq("music with the logo", full.music, full.logo.from);
eq("how long the crawl is", full.crawl.to - full.crawl.from, 40000);
eq("total", full.total > full.crawl.to, true);
const bare = timeline({ ...BLANK }, 70);
eq("only text", [bare.opening, bare.logo, bare.crawl.from === bare.music], [null, null, true]);
eq("only a line", timeline({ ...BLANK, opening: "a" }).crawl, null);
eq("twice the speed, half the time", timeline({ ...BLANK, pace: 16 }, 70).crawl.to - bare.crawl.from, (bare.crawl.to - bare.crawl.from) / 2);
eq("waiting", elapsedOf({ state: "waiting" }, 999), 0);
eq("playing", elapsedOf({ state: "playing", at: 1000 }, 4000), 3000);
eq("about to", elapsedOf({ state: "playing", at: 5000 }, 4000), -1000);
eq("held", elapsedOf({ state: "paused", elapsed: 700 }, 99999), 700);
const u = (id, o = {}) => ({ id, name: id, role: 1, isGM: false, active: true, viewedScene: "S", ...o });
const call = rollCall([u("gm", { isGM: true, role: 4 }), u("a"), u("b", { active: false }), u("c", { viewedScene: "T" }), u("d"), u("e"), u("f", { role: 0 }), u("g", { viewedScene: null })], "S",
  new Map([["a", { scene: "S", state: "ready" }], ["b", { scene: "S", state: "ready" }], ["d", { scene: "S", state: "click" }], ["e", { scene: "OLD", state: "ready" }]]));
eq("who is missing", call.map(p => [p.id, p.state, p.ready]), [["a", "ready", true], ["b", "away", false], ["c", "elsewhere", false], ["d", "click", false], ["e", "loading", false], ["g", "loading", false]]);
eq("spelled", [spell(80000), spell(9000)], ["minSec 1 20", "sec 9"]);
console.log(`${pass} pass, ${fail} fail`);
