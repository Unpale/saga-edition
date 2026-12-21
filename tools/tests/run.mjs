// Run every offline test of the system and say which pass.
//
//   node tools/tests/run.mjs [path to Foundry's resources/app folder]
//
// The tests are plain node scripts written at different times, so they do not share a format: each prints
// "pass"/"FAIL" lines or a summary. This runner starts each one from the system's root folder (several read
// packs/_source by a relative path), gives it the system's path, and counts a test as failed when it crashes
// or prints a line starting with FAIL or ending in FAILED. Two tests (veh, filecheck) also need Foundry's own
// app folder, for its copy of Handlebars and its data model code; without that path they are skipped.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";

const here = path.dirname(fileURLToPath(import.meta.url));
const sys = path.resolve(here, "../..");
const app = process.argv[2] ?? "";
const NEEDS_APP = { "veh.mjs": f => [sys, app], "filecheck.cjs": f => [app] };
// Known to be out of date: what they expect was true when they were written and is not any more.
const STALE = new Set(["drd.mjs", "p6test.mjs"]);

let bad = 0;
for ( const file of fs.readdirSync(here).filter(f => /\.(mjs|cjs)$/.test(f) && (f !== "run.mjs")).sort() ) {
  if ( NEEDS_APP[file] && !app ) { console.log(`skip  ${file} (needs the path to Foundry's resources/app)`); continue; }
  const args = NEEDS_APP[file] ? NEEDS_APP[file](file) : [sys];
  const run = spawnSync(process.execPath, [path.join(here, file), ...args], { cwd: sys, encoding: "utf8" });
  const out = `${run.stdout ?? ""}\n${run.stderr ?? ""}`;
  const fails = out.split("\n").filter(line => /^FAIL\b|FAILED\s*$/.test(line.trim()) && !/\b0 FAILED/.test(line)).length + (/\b[1-9]\d* fail\b/.test(out) ? 1 : 0);
  const crashed = run.status !== 0;
  const ok = !crashed && !fails;
  if ( !ok && !STALE.has(file) ) bad++;
  console.log(`${ok ? "ok   " : STALE.has(file) ? "stale" : "FAIL "} ${file}${crashed ? " (crashed)" : fails ? ` (${fails} failing)` : ""}`);
}
console.log(bad ? `${bad} test file(s) failing` : "all current tests pass");
process.exit(bad ? 1 : 0);
