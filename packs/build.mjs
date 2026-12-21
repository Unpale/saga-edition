/**
 * Build this module's compendium packs from their source JSON.
 *
 * Copied from character-options' build.mjs (from magic-item-compendium's, from drow-war-book-2's), which needs:
 *
 *   1. Sources are discovered by directory scan (`_source/<pack>/*.json`), not a hard-coded
 *      list — this is a content module and the list will only grow.
 *   2. Embedded documents are split into their own LevelDB keys, because that is how Foundry
 *      actually stores them. Verified against D35E's own packs (bestiary, documentation):
 *        parent          !actors!<id>                     items: ["<itemId>", ...]
 *        embedded item   !actors.items!<actorId>.<itemId>
 *        journal         !journal!<id>                    pages: ["<pageId>", ...]
 *        journal page    !journal.pages!<jid>.<pid>
 *      A source file is written the natural way — embedded documents inline as full objects —
 *      and the split happens here. (Only one level of nesting is handled; if we ever need
 *      effects-on-embedded-items, extend this and re-verify against a system pack.)
 *
 * Run with the world shut down: LevelDB holds an exclusive lock while Foundry has a pack open.
 * A pack Foundry has never opened can be built while the world runs.
 *
 *   node packs/build.mjs             # all packs
 *   node packs/build.mjs feats       # one pack
 *
 * Every `_id` — parent and embedded — is checked against /^[A-Za-z0-9]{16}$/ before anything is
 * written. Foundry silently nulls anything else, and a document with no id appears twice and
 * cannot be deleted.
 */

import fs from "node:fs";
import crypto from "node:crypto";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

/* Borrowed from Foundry's own install rather than installed here — same reasoning as
 * combat-helper: one build script is no reason to give a game module a dependency tree. */
const require = createRequire(import.meta.url);
const CANDIDATES = [
  "classic-level",
  process.env.FOUNDRY_HOME && `${process.env.FOUNDRY_HOME}/resources/app/node_modules/classic-level`,
  process.env.LOCALAPPDATA && `${process.env.LOCALAPPDATA}/Programs/Foundry Virtual Tabletop/resources/app/node_modules/classic-level`,
  "C:/Program Files/Foundry Virtual Tabletop/resources/app/node_modules/classic-level",
].filter(Boolean);

let ClassicLevel = null;
for (const where of CANDIDATES) {
  try {
    ({ ClassicLevel } = require(where));
    break;
  } catch (err) {
    /* the next one, or none of them */
  }
}
if (!ClassicLevel) {
  throw new Error("classic-level not found. Looked in: " + CANDIDATES.join(", "));
}

const here = path.dirname(fileURLToPath(import.meta.url));
const ID = /^[A-Za-z0-9]{16}$/;

/* Pack name → its LevelDB collection and which fields hold embedded documents. */
const PACKS = {
  classes: { collection: "items", embedded: [] },
  talents: { collection: "items", embedded: [] },
  weapons: { collection: "items", embedded: [] },
  species: { collection: "items", embedded: [] },
  feats: { collection: "items", embedded: [] },
  armor: { collection: "items", embedded: [] },
  destinies: { collection: "items", embedded: [] },
  equipment: { collection: "items", embedded: [] },
  "droid-systems": { collection: "items", embedded: [] },
  droids: { collection: "actors", embedded: ["items"] },
  npcs: { collection: "actors", embedded: ["items"] },
  vehicles: { collection: "actors", embedded: ["items"] },
  "vehicle-systems": { collection: "items", embedded: [] },
  "force-lore": { collection: "items", embedded: [] },
  "force-powers": { collection: "items", embedded: [] },
  upgrades: { collection: "items", embedded: [] },
  "skill-uses": { collection: "items", embedded: [] },
  hazards: { collection: "items", embedded: [] },
  mines: { collection: "items", embedded: [] },
  abilities: { collection: "items", embedded: [] },
  backgrounds: { collection: "items", embedded: [] },
  maneuvers: { collection: "items", embedded: [] },
  unleashed: { collection: "items", embedded: [] },
  followers: { collection: "items", embedded: [] },
  templates: { collection: "items", embedded: [] },
  tables: { collection: "tables", embedded: ["results"] },
};

const args = process.argv.slice(2);
const force = args.includes("--force");
const only = args.filter((a) => a !== "--force");
const wanted = only.length ? only : Object.keys(PACKS);
for (const name of wanted) {
  if (!PACKS[name]) throw new Error(`no such pack: ${name} (have ${Object.keys(PACKS).join(", ")})`);
}

for (const [pack, { collection, embedded }] of Object.entries(PACKS).filter(([n]) => wanted.includes(n))) {
  const srcDir = path.join(here, "_source", pack);
  const files = fs.existsSync(srcDir)
    ? fs.readdirSync(srcDir).filter((f) => f.endsWith(".json")).sort()
    : [];

  const seen = new Set();
  const entries = []; // [key, value] pairs, parents and embedded alike

  for (const file of files) {
    const doc = JSON.parse(fs.readFileSync(path.join(srcDir, file), "utf8"));
    // Where a rule was printed is not kept: the field is dropped from an entry and from the items inside it.
    if (doc.system) delete doc.system.source;
    for (const inner of doc.items ?? []) if (inner.system) delete inner.system.source;
    if (!ID.test(doc._id ?? "")) {
      throw new Error(
        `${pack}/${file}: _id "${doc._id}" is ${(doc._id ?? "").length} characters; ` +
          `Foundry requires exactly 16 alphanumeric`
      );
    }
    if (seen.has(doc._id)) throw new Error(`${pack}: two documents share the id ${doc._id}`);
    seen.add(doc._id);

    for (const field of embedded) {
      const children = doc[field];
      if (!Array.isArray(children)) continue;
      const ids = [];
      for (const child of children) {
        if (typeof child === "string") {
          throw new Error(
            `${pack}/${file}: ${field} already contains bare ids — write embedded documents ` +
              `inline in the source; the split is this script's job`
          );
        }
        if (!ID.test(child._id ?? "")) {
          throw new Error(`${pack}/${file}: embedded ${field} _id "${child._id}" is invalid`);
        }
        entries.push([`!${collection}.${field}!${doc._id}.${child._id}`, child]);
        ids.push(child._id);
      }
      doc[field] = ids;
    }
    entries.push([`!${collection}!${doc._id}`, doc]);
  }

  /*
   * Add and update only. The pack is never emptied and nothing in it is ever deleted: a new
   * document is added, a document whose _source changed is updated, and every other document —
   * including any that exists only in the pack — is left exactly as it is. Removing a document is
   * a separate, deliberate step, never a side effect of adding one.
   *
   * One check before writing: a document changed inside Foundry since this script last wrote it
   * (its fingerprint in packs/_built/<pack>.json no longer matches) is not overwritten unless
   * _source already holds that same change. The build stops and names it; export it to _source
   * first, or pass --force to overwrite it with _source.
   */
  const dir = path.join(here, pack);
  const built = readBuilt(pack) ?? {};
  let db;
  try {
    db = new ClassicLevel(dir, { valueEncoding: "json" });
    await db.open();
  } catch (err) {
    throw new Error(
      `${pack} is open or locked: shut the world down (Return to Setup) and run this again. ` +
        `LevelDB holds an exclusive lock for as long as Foundry has the pack open. (${err.message})`
    );
  }
  const current = new Map();
  for await (const [key, value] of db.iterator()) current.set(key, value);

  const edited = [];
  for (const [key, value] of entries) {
    if (!current.has(key)) continue;
    const now = docHash(current.get(key));
    const was = built[key];
    if (was !== undefined && now !== was && now !== docHash(value)) edited.push(`${key} (${current.get(key)?.name ?? ""})`);
  }
  if (edited.length && !force) {
    await db.close();
    throw new Error(
      `${pack}: ${edited.length} document(s) were changed inside Foundry since this script last wrote ` +
        `them, and _source does not have those changes. Nothing was written. Export them to _source ` +
        `first, or run again with --force to overwrite them with _source.\n  ` +
        edited.join("\n  ")
    );
  }

  let added = 0, updated = 0;
  for (const [key, value] of entries) {
    if (!current.has(key)) added++;
    else if (docHash(current.get(key)) !== docHash(value)) updated++;
    else continue;
    await db.put(key, value);
    built[key] = docHash(value);
  }
  for (const [key, value] of current) if (!(key in built)) built[key] = docHash(value);
  const kept = [...current.keys()].filter((k) => !entries.some(([key]) => key === k)).length;
  const keys = await db.keys().all();
  await db.close();
  writeBuilt(pack, built);

  console.log(`${pack}: ${added} added, ${updated} updated, ${kept} kept that aren't in _source; ${keys.length} key(s) in the pack`);
}

/* A document's fingerprint: its JSON with keys sorted, without Foundry's _stats bookkeeping. */
function docHash(value) {
  const sort = (o) =>
    Array.isArray(o) ? o.map(sort)
      : o && typeof o === "object" ? Object.fromEntries(Object.keys(o).sort().map((k) => [k, sort(o[k])]))
      : o;
  const copy = JSON.parse(JSON.stringify(value ?? null));
  if (copy && typeof copy === "object") delete copy._stats;
  return crypto.createHash("sha256").update(JSON.stringify(sort(copy))).digest("hex");
}
function builtPath(pack) {
  return path.join(path.dirname(fileURLToPath(import.meta.url)), "_built", `${pack}.json`);
}
function readBuilt(pack) {
  try { return JSON.parse(fs.readFileSync(builtPath(pack), "utf8")); } catch { return null; }
}
function writeBuilt(pack, map) {
  fs.mkdirSync(path.dirname(builtPath(pack)), { recursive: true });
  fs.writeFileSync(builtPath(pack), JSON.stringify(map, null, 0));
}
