/**
 * Every rule a line of words still carries has a verdict in packs/leftovers.json, and no verdict outlives its line.
 *   node tools/tests/leftovers.mjs <system folder>
 */
import path from "node:path";
import { pathToFileURL } from "node:url";
const root = process.argv[2] ?? ".";
const { leaves, lines, leftovers, VERDICTS } = await import(pathToFileURL(path.join(path.resolve(root), "packs/leftovers.mjs")));
let bad = 0; const ok = (what, yes) => { if ( !yes ) { bad++; console.log("FAIL", what); } };
ok("a line of words alone is found", leaves({ target: "speed", condition: "hovers", max: 1 }) === "word");
ok("a number to add by hand is found", leaves({ target: "grapple", value: 5, condition: "after a charge" }) === "tick");
ok("a line tied to circumstances applies itself", leaves({ target: "grapple", value: 5, condition: "after a charge", when: ["charge"] }) === "");
ok("a line without words applies itself", leaves({ target: "speed", value: 2 }) === "");
const { all, open, gone } = leftovers();
ok("there are lines", lines().length > 100);
for ( const l of open ) ok(`no verdict: ${l.key}`, false);
for ( const key of gone ) ok(`its line is gone: ${key}`, false);
for ( const l of all.filter(l => l.verdict) ) ok(`verdict of ${l.key}`, VERDICTS.includes(l.verdict) && (l.why ?? "").length > 10);
console.log(bad ? `${bad} FAILED` : "leftovers ok");
process.exit(bad ? 1 : 0);
