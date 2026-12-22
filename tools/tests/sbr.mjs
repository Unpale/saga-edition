// Building a lightsaber: its DC, who may, how many accessories.   node tools/tests/sbr.mjs
import { readFileSync, readdirSync } from "node:fs";
globalThis.foundry = { utils: { escapeHTML: s => s }, applications: { api: { ApplicationV2: class {}, DialogV2: class {} } }, data: { fields: {} }, abstract: { TypeDataModel: class {} } };
globalThis.game = {}; globalThis.Hooks = { on() {}, once() {} }; globalThis.CONFIG = {};
const { saberDc, accessoryRoom, saberLacks, pressPart } = await import("../../module/practice.mjs");
let fails = 0;
const eq = (name, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if ( !ok ) fails++; console.log(ok ? "pass" : "FAIL", name, ok ? "" : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`); };
eq("plain", saberDc({ buildDc: 20 }, [{ buildDcAdd: 0 }]), 20);
eq("a hard crystal", saberDc({ buildDc: 20 }, [{ buildDcAdd: 10 }, null]), 30);
eq("an easy one, mentored", saberDc({ buildDc: 20 }, [{ buildDcAdd: -5 }], { mentored: true }), 10);
eq("accessories", [new Set(), new Set(["techSpecialist"]), new Set(["techSpecialist", "masterworkSaber"])].map(accessoryRoom), [1, 2, 3]);
eq("who may", [saberLacks({ sensitive: true, proficient: true, level: 7 }), saberLacks({ sensitive: true, proficient: false, level: 6 })], [[], ["proficient", "level"]]);
eq("one more makes the first give way", [pressPart(["a"], "b", 1), pressPart(["a"], "b", 2), pressPart(["a", "b"], "a", 2)], [["b"], ["a", "b"], ["b"]]);
const dir = new URL("../../packs/_source/", import.meta.url), all = d => readdirSync(new URL(d, dir)).map(f => JSON.parse(readFileSync(new URL(`${d}/${f}`, dir))));
eq("every lightsaber can be built", all("weapons").filter(w => w.system.lightsaber && !(w.system.buildDc > 0 && w.system.buildCost > 0)).map(w => w.name), []);
eq("a crystal's DC is what its text says", all("upgrades").filter(u => (u.system.alone === "crystal") && (Number(u.system.description.match(/([+-]\d+) to the construction DC/)?.[1] ?? 0) !== u.system.buildDcAdd)).map(u => u.name), []);
console.log(fails ? `${fails} failed` : "all pass"); process.exit(fails ? 1 : 0);
