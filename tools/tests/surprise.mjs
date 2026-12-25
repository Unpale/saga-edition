// Who is surprised as a fight opens: the pure parts of module/surprise.mjs and of module/combat.mjs' sequence.
// node tools/tests/surprise.mjs "<SYS>"
import { pathToFileURL } from "node:url"; import path from "node:path"; import fs from "node:fs";
const sys = process.argv[2] ?? process.cwd();
const { noticeDc, noticePenalty, judge, hidingChoice } = await import(pathToFileURL(path.join(sys, "module/surprise.mjs")));
let pass = 0, bad = 0; const eq = (m, got, want) => { if ( JSON.stringify(got) === JSON.stringify(want) ) pass++; else { bad++; console.log("FAIL", m, "| got", JSON.stringify(got), "| want", JSON.stringify(want)); } };

// The DC to notice somebody who does not hide, by size (the size's Stealth modifier on 5).
const sizes = { colossal: -20, gargantuan: -15, huge: -10, large: -5, medium: 0, small: 5, tiny: 10, diminutive: 15, fine: 20 };
eq("size DCs", Object.values(sizes).map(noticeDc), [-15, -10, -5, 0, 5, 10, 15, 20, 25]);
// The config's sizes give the same.
const config = fs.readFileSync(path.join(sys, "module/config.mjs"), "utf8");
for ( const [size, stealth] of Object.entries(sizes) ) eq(`config ${size}`, new RegExp(`${size}: \\{[^}]*stealth: ${stealth} `).test(config), true);

// Distance, cover and concealment.
eq("next to", noticePenalty({ distance: 1 }).total, 0);
eq("9 squares", noticePenalty({ distance: 9 }).total, 0);
eq("10 squares", noticePenalty({ distance: 10 }).total, -5);
eq("27 squares", noticePenalty({ distance: 27 }).total, -10);
eq("cover", noticePenalty({ distance: 3, cover: "cover" }).total, -5);
eq("improved cover", noticePenalty({ cover: "improved" }).total, -5);
eq("concealment", noticePenalty({ concealment: "concealment" }).total, -5);
eq("cover and concealment are one penalty", noticePenalty({ cover: "cover", concealment: "concealment" }).total, -5);
eq("total cover", noticePenalty({ cover: "total" }).total, -10);
eq("total concealment, far", noticePenalty({ distance: 20, concealment: "total" }).total, -20);
eq("not on a map", noticePenalty().total, 0);

const none = noticePenalty(), far = noticePenalty({ distance: 27 }), cover = noticePenalty({ cover: "cover" });
const o = (name, more = {}) => ({ name, hiding: false, stealth: null, dc: 5, penalty: none, ...more });
// Nobody against them; somebody in plain view.
eq("alone", judge(null, []).state, "alone");
eq("plain view", [judge(null, [o("a")]).state, judge(null, [o("a")]).aware], ["plain", true]);
eq("plain view of one, another hiding", judge(null, [o("h", { hiding: true }), o("a")]).state, "plain");
eq("a small one is not plain", judge(null, [o("s", { dc: 10 })]).state, "unrolled");
eq("far away is not plain", judge(null, [o("a", { penalty: far })]).state, "unrolled");
// The far-away sniper who is not hiding: DC 5, -10.
eq("far, 14", [judge(14, [o("a", { penalty: far })]).state, judge(14, [o("a", { penalty: far })]).aware], ["missed", false]);
eq("far, 15", judge(15, [o("a", { penalty: far })]).aware, true);
// Against Stealth.
const h = (name, stealth, penalty = none) => o(name, { hiding: true, stealth, penalty });
eq("reaches one of two", [judge(13, [h("x", 15), h("y", 12)]).aware, judge(13, [h("x", 15), h("y", 12)]).best.name], [true, "y"]);
eq("a tie notices", judge(12, [h("y", 12)]).aware, true);
eq("reaches neither", [judge(8, [h("x", 15), h("y", 12)]).aware, judge(8, [h("x", 15), h("y", 12)]).best.name], [false, "y"]);
eq("cover counts for that pair", judge(14, [h("y", 12, cover)]).aware, false);
eq("cover on one, not the other", judge(14, [h("x", 12, cover), h("y", 14)]).best.name, "y");
// A Stealth check still to come.
eq("waiting", [judge(10, [h("x", null), h("y", 12)]).state, judge(10, [h("x", null), h("y", 12)]).aware], ["waiting", null]);
eq("noticed one already", judge(13, [h("x", null), h("y", 12)]).state, "noticed");
eq("no check yet", judge(null, [h("y", 12)]).state, "unrolled");

// Which choice the hiding amounts to.
const rows = (...list) => list.map(([side, hiding]) => ({ side, hiding }));
eq("nobody", hidingChoice(rows([1, false], [-1, false])), "none");
eq("a side", hidingChoice(rows([1, false], [-1, true], [-1, true])), "-1");
eq("part of a side", hidingChoice(rows([1, false], [-1, true], [-1, false])), "each");
eq("of both sides", hidingChoice(rows([1, true], [-1, true])), "each");

console.log(`${pass} pass ${bad} fail`);
process.exit(bad ? 1 : 0);
