// The rest of the play-test, helper 7: titles, notes, tools and the GM's windows. Usage: node tools/tests/fixq7.mjs <system folder>
import fs from "node:fs"; import path from "node:path"; import { pathToFileURL } from "node:url"; import assert from "node:assert/strict";
const sys = process.argv[2] ?? ".", read = f => fs.readFileSync(path.join(sys, f), "utf8"), lang = JSON.parse(read("lang/en.json")).SAGA;
let n = 0; const ok = (name, fn) => { try { fn(); n++; } catch ( e ) { console.log(`FAIL ${name}: ${e.message}`); process.exitCode = 1; } };
const small = new Set("a an the of for to in on at by with and or from against as is it into per than".split(" "));
const titled = s => !/\?$/.test(s) && !s.replace(/\{[^}]*\}/g, "X").split(/[\s:]+/).some((w, i) => /^[a-z]/.test(w) && (!i || !small.has(w)));
ok("setting names are titles", () => { for ( const [k, v] of Object.entries(lang.Settings) ) if ( v?.name ) assert(titled(v.name), `${k}: ${v.name}`); });
ok("optional rules are marked alike", () => { for ( const [k, v] of Object.entries(lang.Settings) ) if ( v?.name ) assert(!/optional rule/i.test(v.name) || v.name.startsWith("Optional Rule: "), k); for ( const k of ["groupInitiative", "proneTotalCover", "starshipManeuvers"] ) assert(lang.Settings[k].name.startsWith("Optional Rule: "), k); });
const tools = fs.readdirSync(path.join(sys, "module")).filter(f => f.endsWith(".mjs") && (f !== "toolbar.mjs")).flatMap(f => [...read(`module/${f}`).matchAll(/addTool\("(\w+)", \{ group: "(\w+)", title: "SAGA\.([\w.]+)", icon: "saga-art saga-art-([\w-]+)"/g)]);
ok("every tool has a title and an icon of its own", () => { assert(tools.length > 20); const css = read("styles/saga.css"), icons = tools.map(t => t[4]); assert.equal(new Set(icons).size, icons.length);
  for ( const [, name, , key, icon] of tools ) { assert(titled(key.split(".").reduce((o, k) => o?.[k], lang) ?? "x"), name); assert(css.includes(`.saga-art-${icon} {`), icon); assert(fs.existsSync(path.join(sys, `icons/tools/${icon}.svg`)), icon); } });
ok("Dice Records are part of the session", () => assert.equal(tools.find(t => t[1] === "sagaDice")[2], "session"));
globalThis.foundry = { utils: {}, data: { fields: {} }, abstract: {}, applications: { api: { ApplicationV2: class {} } } }; globalThis.Hooks = { on() {}, once() {} };
const { heroToken } = await import(pathToFileURL(path.resolve(sys, "module/senses.mjs")));
ok("a new hero's token: linked, a friend, with eyes; a copy keeps its own", () => { assert.deepEqual(heroToken({ type: "character", name: "A" }), { actorLink: true, disposition: 1, sight: { enabled: true } }); assert.equal(heroToken({ type: "character", prototypeToken: { actorLink: false } }), null); assert.equal(heroToken({ type: "npc" }), null); });
console.log(`${n} passed`);
