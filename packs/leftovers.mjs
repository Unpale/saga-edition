/**
 * Every rule of the compendiums that a line of words still carries, with what was decided about it.
 *
 *   node packs/leftovers.mjs            how many there are, by verdict
 *   node packs/leftovers.mjs --open     the lines with no verdict, and verdicts whose line is gone
 *   node packs/leftovers.mjs <file.md>  the whole list, to read
 *
 * The lines are found in packs/_source each time, so the list is never older than the content. What was decided about each is in
 * packs/leftovers.json: { "<pack>/<item>|<words>": [verdict, why] }. tools/tests/leftovers.mjs fails while a line has no verdict or a verdict has
 * no line, so a rule that gets built, reworded or added cannot leave the list behind.
 *
 * Verdicts:
 *   works  the rule applies itself: the line is only its label
 *   hand   left to the table on purpose: doing it by hand is quicker, or it never comes up
 *   gm     the rule itself leaves it to the GM, or gives no figure
 *   build  worth building and not built yet
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const SOURCE = path.join(here, "_source"), KEPT = path.join(here, "leftovers.json");
/** Those packs hold copies of items the others describe. */
const COPIES = ["npcs", "droids", "vehicles"];
export const VERDICTS = ["works", "hand", "gm", "build"];

const empty = v => (v === null) || (v === undefined) || (v === "") || (v === 0) || (v === false) || (Array.isArray(v) && v.every(empty)) || ((typeof v === "object") && Object.values(v).every(empty));
const plain = html => String(html ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
/** Fields that say nothing a machine acts on: where the line stands, what it is called, and values every line is born with. */
const LABELS = new Set(["target", "condition", "label", "id", "type", "source", "keep", "max", "actionTimes", "nearWho", "per", "used"]);
const SCOPE = new Set(["group", "skillUse", "action"]);
const EFFECT_LABELS = new Set(["text", "label", "id", "applies", "name", "until", "duration", "img", "rounds", "when", "action"]);
/** A kind of line that is offered by itself on the roll it belongs to. */
const OFFERED = /reroll|take|untrained|forceStep/i;

/** What a line leaves to people: "word" (it does nothing), "tick" (a number somebody has to add), or "" (it applies itself). */
export function leaves(m) {
  if ( !m.condition ) return "";
  const has = Object.keys(m).filter(k => !LABELS.has(k) && !empty(m[k])), more = has.filter(k => !SCOPE.has(k));
  if ( !more.length ) return "word";
  const amount = m.value || m.formula || (m.kind && !OFFERED.test(m.kind));
  return (amount && !more.some(k => !["value", "formula", "kind"].includes(k)) && !m.skillUse) ? "tick" : "";
}

/** Every line left, over all packs: [{ key, pack, item, left, text }]. */
export function lines() {
  const out = [], seen = new Set();
  const add = (pack, item, left, text) => { const key = `${pack}/${item}|${text}`; if ( !seen.has(key) ) { seen.add(key); out.push({ key, pack, item, left, text }); } };
  for ( const pack of fs.readdirSync(SOURCE).filter(p => !COPIES.includes(p)).sort() ) for ( const file of fs.readdirSync(path.join(SOURCE, pack)).filter(f => f.endsWith(".json")).sort() ) {
    const doc = JSON.parse(fs.readFileSync(path.join(SOURCE, pack, file), "utf8")), s = doc.system;
    if ( !s ) continue;
    for ( const m of s.modifiers ?? [] ) { const left = leaves(m); if ( left ) add(pack, doc.name, left, plain(m.condition)); }
    for ( const e of s.effects ?? [] ) {
      const inner = (e.modifiers ?? []).map(m => [m, leaves(m)]);
      if ( !Object.keys(e).some(k => !EFFECT_LABELS.has(k) && (k !== "modifiers") && !empty(e[k])) && inner.every(([, l]) => l === "word") ) add(pack, doc.name, "word", plain(`${e.label ?? ""}: ${e.text ?? ""}`));
      else for ( const [m, left] of inner ) if ( left ) add(pack, doc.name, left, plain(`${e.label ?? ""}: ${m.condition}`));
    }
  }
  return out;
}

/** The lines with their verdicts, the lines without one, and the verdicts whose line is gone. */
export function leftovers() {
  const kept = fs.existsSync(KEPT) ? JSON.parse(fs.readFileSync(KEPT, "utf8")) : {}, all = lines(), keys = new Set(all.map(l => l.key));
  return { all: all.map(l => ({ ...l, verdict: kept[l.key]?.[0] ?? "", why: kept[l.key]?.[1] ?? "" })), open: all.filter(l => !VERDICTS.includes(kept[l.key]?.[0]) || !kept[l.key]?.[1]), gone: Object.keys(kept).filter(k => !keys.has(k)) };
}

if ( import.meta.url === pathToFileURL(process.argv[1] ?? "").href ) {
  const { all, open, gone } = leftovers(), arg = process.argv[2] ?? "";
  if ( arg === "--open" ) { for ( const l of open ) console.log(`${l.left}  ${l.key}`); for ( const k of gone ) console.log(`gone  ${k}`); }
  else if ( arg ) {
    const TITLES = { build: "Worth building, not built yet", gm: "The rule leaves it to the GM", hand: "Better by hand", works: "Applies itself: the line is its label" }, cell = t => String(t).replaceAll("|", "\\|");
    let text = `# Rules still in words\n\nGenerated by \`node packs/leftovers.mjs\`: ${all.length} lines.\n`;
    for ( const v of ["build", "gm", "hand", "works"] ) {
      const mine = all.filter(l => l.verdict === v);
      text += `\n## ${TITLES[v]} (${mine.length})\n\n| Item | Line | Why |\n|---|---|---|\n${mine.map(l => `| ${cell(l.item)} (${l.pack}) | ${cell(l.text)} | ${cell(l.why)} |`).join("\n")}\n`;
    }
    fs.writeFileSync(arg, text, "utf8");
    console.log(`${all.length} lines written to ${arg}`);
  }
  for ( const v of VERDICTS ) console.log(v.padEnd(6), all.filter(l => l.verdict === v).length);
  console.log("no verdict", open.length, " verdict with no line", gone.length);
}
