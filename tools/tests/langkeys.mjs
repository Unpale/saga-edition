// lang/en.json: no key twice in one object (a JSON parser keeps the last and the other text is lost without a word), and no key that is
// both a text and the start of a dotted sibling ("a": "..." beside "a.b": "..."): Foundry expands dotted keys, the clash made it load
// none of the file. Reads the file as text, since JSON.parse hides both. Usage: node tools/tests/langkeys.mjs [system folder]
import fs from "fs";
const sys = (process.argv[2] ?? ".").replace(/\\/g, "/"), text = fs.readFileSync(`${sys}/lang/en.json`, "utf8");

/** Every object of a JSON text with its keys in order: [{ path, keys: [{ key, line, isObject }] }]. A small reader of its own: strings, nesting, nothing else matters here. */
export function objectsOf(text) {
  const out = [], stack = []; let i = 0, line = 1, pendingKey = null;
  const str = () => { let s = ""; i++; while ( text[i] !== '"' ) { if ( text[i] === "\\" ) { s += text[i] + text[i + 1]; i += 2; } else { if ( text[i] === "\n" ) line++; s += text[i++]; } } i++; return JSON.parse(`"${s}"`); };
  while ( i < text.length ) {
    const c = text[i];
    if ( c === "\n" ) { line++; i++; }
    else if ( c === "{" ) { const top = stack.at(-1); if ( top?.last ) top.last.isObject = true; const o = { path: [...(top?.path ?? []), ...(pendingKey !== null ? [pendingKey] : [])], keys: [], last: null, expectKey: true, array: false }; out.push(o); stack.push(o); pendingKey = null; i++; }
    else if ( c === "[" ) { stack.push({ path: [...(stack.at(-1)?.path ?? []), ...(pendingKey !== null ? [pendingKey] : [])], keys: [], array: true }); pendingKey = null; i++; }
    else if ( (c === "}") || (c === "]") ) { stack.pop(); i++; }
    else if ( c === "," ) { const top = stack.at(-1); if ( top && !top.array ) top.expectKey = true; i++; }
    else if ( c === '"' ) { const at = line, s = str(), top = stack.at(-1); if ( top && !top.array && top.expectKey ) { top.last = { key: s, line: at, isObject: false }; top.keys.push(top.last); top.expectKey = false; pendingKey = s; } else pendingKey = null; }
    else i++;
  }
  return out;
}

/** The faults: [{ kind: "twice" | "prefix", path, key, lines }]. */
export function langFaults(text) {
  const faults = [];
  for ( const o of objectsOf(text) ) {
    const seen = new Map();
    for ( const k of o.keys ) { if ( seen.has(k.key) ) faults.push({ kind: "twice", path: o.path.join("."), key: k.key, lines: [seen.get(k.key).line, k.line] }); else seen.set(k.key, k); }
    for ( const k of o.keys ) if ( !k.isObject ) for ( const other of o.keys ) if ( (other !== k) && other.key.startsWith(`${k.key}.`) ) faults.push({ kind: "prefix", path: o.path.join("."), key: k.key, lines: [k.line, other.line] });
    // (And the other way round: an object "a" beside a dotted "a.b" is merged by Foundry, which is fine; a text "a.b" under an object "a" that has its own "b" is a key twice.)
    for ( const k of o.keys ) if ( k.isObject ) for ( const other of o.keys ) if ( other.key.startsWith(`${k.key}.`) ) { const inner = objectsOf(text).find(x => x.path.join("\u0000") === [...o.path, k.key].join("\u0000")); if ( inner?.keys.some(x => x.key === other.key.slice(k.key.length + 1)) ) faults.push({ kind: "twice", path: o.path.join("."), key: other.key, lines: [k.line, other.line] }); }
  }
  return faults;
}

let pass = 0, fail = 0;
const eq = (name, got, want) => { if ( JSON.stringify(got) === JSON.stringify(want) ) pass++; else { fail++; console.log(`FAIL ${name}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`); } };
// The reader itself, on small texts.
eq("a key twice is found", langFaults('{"A":{"x":"1","y":"2","x":"3"}}').map(f => [f.kind, f.path, f.key]), [["twice", "A", "x"]]);
eq("the same key in two objects is no fault", langFaults('{"A":{"x":"1"},"B":{"x":"2"}}'), []);
eq("a text that is the start of a dotted sibling is found", langFaults('{"A":{"hits":"1","hits.many":"2"}}').map(f => [f.kind, f.key]), [["prefix", "hits"]]);
eq("a dotted key beside an object of its first part is fine unless it repeats one of its keys", [langFaults('{"A":{"p":{"a":"1"},"p.b":"2"}}').length, langFaults('{"A":{"p":{"a":"1"},"p.a":"2"}}').map(f => f.kind)], [0, ["twice"]]);
eq("braces and quotes inside a text do not confuse it", langFaults('{"A":{"x":"a {name} \\"q\\" }","y":"{","z":"1"}}'), []);
// The file.
const faults = langFaults(text);
for ( const f of faults ) console.log(`  ${f.kind}: ${f.path}.${f.key} (lines ${f.lines.join(", ")})`);
eq("lang/en.json: no key twice in one object, no text that is the start of a dotted sibling", faults.length, 0);
eq("lang/en.json parses", (() => { try { JSON.parse(text); return true; } catch { return false; } })(), true);
console.log(`${pass} pass ${fail} fail`);
process.exit(fail ? 1 : 0);
