/**
 * Remove named documents from a compendium pack. The deliberate step that build.mjs never takes.
 *
 *   node packs/remove.mjs <pack> <id> [<id> ...]
 *
 * Only top-level items (!items!<id>) are handled. Run with the world shut down. The _source files are not
 * touched: delete those yourself, or the next build puts the documents back.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { ClassicLevel } = require(`${process.env.FOUNDRY_HOME ?? `${process.env.LOCALAPPDATA}/Programs/Foundry Virtual Tabletop`}/resources/app/node_modules/classic-level`);
const here = path.dirname(fileURLToPath(import.meta.url));
const [pack, ...ids] = process.argv.slice(2);
if ( !pack || !ids.length ) throw new Error("usage: node packs/remove.mjs <pack> <id> [<id> ...]");
const db = new ClassicLevel(path.join(here, pack), { valueEncoding: "json" });
try { await db.open(); }
catch { throw new Error(`${pack} is open or locked: shut the world down (Return to Setup) and run this again.`); }
let removed = 0;
for ( const id of ids ) {
  const key = `!items!${id}`;
  const doc = await db.get(key).catch(() => undefined);
  if ( doc === undefined ) { console.log(`not in the pack: ${id}`); continue; }
  await db.del(key);
  console.log(`removed: ${doc.name} (${id})`);
  removed++;
}
await db.close();
// The record of what the build last wrote forgets them too.
const builtFile = path.join(here, "_built", `${pack}.json`);
if ( fs.existsSync(builtFile) ) {
  const built = JSON.parse(fs.readFileSync(builtFile, "utf8"));
  for ( const id of ids ) delete built[`!items!${id}`];
  fs.writeFileSync(builtFile, JSON.stringify(built));
}
console.log(`${removed} removed from ${pack}`);
