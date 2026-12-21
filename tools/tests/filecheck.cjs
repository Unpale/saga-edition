const fs = require("fs"), path = require("path");
const app = process.argv[2];
const H = require(path.join(app, "node_modules/handlebars"));
for (const p of ["system.json", "lang/en.json"]) JSON.parse(fs.readFileSync(p, "utf8"));
const files = [...fs.readdirSync("templates/actor").map(f => "templates/actor/" + f), "templates/item-sheet.hbs", "templates/modifier-row.hbs"];
for (const f of files) H.precompile(fs.readFileSync(f, "utf8"));
const en = JSON.parse(fs.readFileSync("lang/en.json", "utf8"));
const core = JSON.parse(fs.readFileSync(path.join(app, "public/lang/en.json"), "utf8"));
const get = (o, k) => k.split(".").reduce((a, b) => a?.[b], o);
const code = fs.readdirSync("module").filter(f => f.endsWith(".mjs")).map(f => "module/" + f)
  .concat(["saga.mjs", "module/sheets/actor-sheet.mjs", "module/sheets/item-sheet.mjs", "module/data/actor.mjs", "module/data/item.mjs"]);
const src = [...files, ...code].map(f => fs.readFileSync(f, "utf8")).join("\n");
const keys = new Set([...src.matchAll(/["'`]((?:SAGA|COMMON|DOCUMENT|TYPES)\.[A-Za-z0-9.]+)["'`]/g)].map(m => m[1]));
const miss = [...keys].filter(k => !k.endsWith(".") && get(en, k) === undefined && get(core, k) === undefined);
console.log("checked", files.length, "templates;", keys.size, "text keys; missing:", miss.join(", ") || "none");
if (process.argv[3]) { const sys = JSON.parse(fs.readFileSync("system.json", "utf8")); sys.version = process.argv[3]; fs.writeFileSync("system.json", JSON.stringify(sys, null, 2) + "\n"); console.log("version", sys.version); }
