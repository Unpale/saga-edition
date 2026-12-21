/**
 * List the documents of a pack that the system does not fully act on, for later review.
 *
 *   node packs/report.mjs talents "C:/path/to/saga-talents-review.md"
 *   node packs/report.mjs feats   "C:/path/to/saga-feats-review.md"
 *   node packs/report.mjs species "C:/path/to/saga-species-review.md"   (listed trait by trait)
 *
 * It reads only packs/_source/<pack>/*.json, so it can be re-run at any time and always reflects
 * the current data. Three groups are listed:
 *   1. Nothing at all: the document is text only.
 *   2. Described only: reminders or statuses in words, with no number and nothing applied.
 *   3. Applied by hand: a number or a reroll is shown at the right moment, but the player adds it.
 * Anything not listed is acted on by the system: added to the sheet, switched on and off, applied by a
 * Use button with real modifiers, triggered on the roll, or applied against a marked target.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const [pack = "talents", outFile] = process.argv.slice(2);
const dir = path.join(here, "_source", pack);
const all = fs.readdirSync(dir).filter(f => f.endsWith(".json")).map(f => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")));

const REROLL = /reroll|roll twice|keep the better|second result/i;
const summary = doc => (doc.system.description?.match(/<p>(.*?)<\/p>/)?.[1] ?? "").replace(/<[^>]+>/g, "").trim();

/** Sort a document into "auto", "byHand", "described" or "nothing", with the lines that explain why. */
function classify(doc) {
  const s = doc.system;
  const own = s.modifiers ?? [];
  const effects = s.effects ?? [];
  const lines = [];

  let applied = (s.rules ?? []).length > 0 || (s.grantedSkills ?? []).length > 0 || (s.grantsFeats ?? []).length > 0
    || (s.bonusTrainedSkills ?? 0) > 0 || !!s.activatable;
  let byHand = false;
  let described = false;

  for ( const m of own ) {
    const amount = m.formula ? `${m.value ? `${m.value} + ` : ""}${m.formula}` : (m.value ? `${m.value > 0 ? "+" : ""}${m.value}` : "");
    if ( m.useSkill || m.marked || m.on || (m.target === "critRange") ) { applied = true; continue; }
    if ( !m.condition ) { applied = true; continue; }          // flat or weapon-group bonus
    if ( amount ) { byHand = true; lines.push(`${m.target}: ${amount} ${m.condition}`); }
    else if ( REROLL.test(m.condition) ) { byHand = true; lines.push(`${m.target}: ${m.condition}`); }
    else { described = true; lines.push(`${m.target}: ${m.condition}`); }
  }
  for ( const e of effects ) {
    const real = (e.modifiers ?? []).some(m => !m.condition || m.versus) || e.steps || e.tempHp;
    if ( real ) { applied = true; continue; }
    described = true;
    const label = e.addTo ? `added to ${e.addTo}` : `button${e.label ? ` "${e.label}"` : ""}, ${e.applies}`;
    const notes = [e.text, ...(e.modifiers ?? []).map(m => m.condition)].filter(Boolean).join(" ");
    lines.push(`(${label}) ${notes}`);
  }
  if ( s.limit ) lines.push(`use tracked, once per ${s.limit}`);

  if ( byHand ) return { group: "byHand", lines };
  if ( described ) return { group: applied ? "auto" : "described", lines };
  if ( applied ) return { group: "auto", lines };
  return { group: s.limit ? "described" : "nothing", lines };
}

const groups = { nothing: [], described: [], byHand: [] };
for ( const doc of all ) {
  const c = classify(doc);
  if ( c.group in groups ) groups[c.group].push({ doc, lines: c.lines });
}

const TITLE = {
  nothing: "1. Nothing at all",
  described: "2. Described only",
  byHand: "3. Applied by hand"
};
const INTRO = {
  nothing: "Text only. The system does nothing with these.",
  described: "A reminder or status in words appears at the right place, but there is no number and nothing is applied.",
  byHand: "A number or a reroll is shown on the roll it affects, and the player adds or makes it themselves."
};

// A species is a bundle of traits, so it is listed trait by trait: every reminder the player acts on by hand.
if ( pack === "species" ) {
  const rows = all.map(doc => ({ doc, lines: classify(doc).lines })).filter(r => r.lines.length);
  let text = "# Saga Edition species: traits not fully automated\n\n";
  text += "Generated from the pack sources by `node packs/report.mjs species`. Re-run it after any change.\n\n";
  text += "Ability modifiers, size, speed, flat bonuses, granted feats and skills are applied by the system and are not listed. ";
  text += "Each line below is a trait that only shows as a reminder or a described button. Traits mentioned only in a species' summary (nothing to attach them to) appear in the summary text.\n\n";
  text += `${rows.length} of ${all.length} species have at least one such trait; ${rows.reduce((n, r) => n + r.lines.length, 0)} lines in all.\n`;
  const byBook = {};
  for ( const r of rows ) (byBook[r.doc.name[0].toUpperCase()] ??= []).push(r);
  for ( const book of Object.keys(byBook).sort((x, y) => x.localeCompare(y)) ) {
    text += `\n## ${book}\n\n`;
    for ( const { doc, lines } of byBook[book].sort((x, y) => x.doc.name.localeCompare(y.doc.name)) ) {
      text += `- **${doc.name}**: ${(doc.system.description.match(/<p>(.*?)<\/p>/g)?.[1] ?? "").replace(/<[^>]+>/g, "").trim()}\n`;
      for ( const line of lines ) text += `  - ${line}\n`;
    }
  }
  if ( outFile ) fs.writeFileSync(outFile, text);
  console.log(`species: ${all.length} in the pack; ${rows.length} with traits shown only as reminders${outFile ? `; written to ${outFile}` : ""}`);
  process.exit(0);
}

let out = `# Saga Edition ${pack}: not fully automated\n\n`;
out += `Generated from the pack sources by \`node packs/report.mjs ${pack}\`. Re-run it after any change.\n\n`;
out += `| Group | ${pack} |\n|---|---|\n`;
for ( const key of Object.keys(groups) ) out += `| ${TITLE[key]} | ${groups[key].length} |\n`;
out += `| Acted on by the system (not listed) | ${all.length - Object.values(groups).reduce((n, g) => n + g.length, 0)} |\n`;
out += `| Total | ${all.length} |\n`;

for ( const [key, list] of Object.entries(groups) ) {
  out += `\n## ${TITLE[key]} (${list.length})\n\n${INTRO[key]}\n`;
  const byBook = {};
  for ( const entry of list ) {
    const book = entry.doc.name[0].toUpperCase();
    const section = entry.doc.system.tree || "";
    ((byBook[book] ??= {})[section] ??= []).push(entry);
  }
  const books = Object.keys(byBook).sort((a, b) => a.localeCompare(b));
  for ( const book of books ) {
    out += `\n### ${book}\n`;
    for ( const section of Object.keys(byBook[book]).sort() ) {
      if ( section ) out += `\n**${section}**\n\n`; else out += "\n";
      for ( const { doc, lines } of byBook[book][section].sort((a, b) => a.doc.name.localeCompare(b.doc.name)) ) {
        out += `- **${doc.name}**: ${summary(doc)}\n`;
        for ( const line of lines ) out += `  - ${line}\n`;
      }
    }
  }
}

if ( outFile ) fs.writeFileSync(outFile, out);
console.log(`${pack}: ${all.length} in the pack; nothing ${groups.nothing.length}, described only ${groups.described.length}, applied by hand ${groups.byHand.length}${outFile ? `; written to ${outFile}` : ""}`);
