// Takes notes about the program ("Applied automatically.", "Its Use button on the Feats tab ...") out of the item texts in the pack
// sources: a text says the rule and nothing else. Changes only the text fields; run it again whenever items have been generated anew.
//   node tools/plain-texts.cjs [--write]
const fs = require("fs"), path = require("path"), S = path.join(__dirname, "..", "packs", "_source"), write = process.argv.includes("--write");
const FIELDS = ["description", "notes", "success"];
// Whole sentences.
const NOTES = [
  /^Applied automatically\b.*\.$/, /^Added automatically to rolls\b.*\.$/, /^Shown (as a reminder|on the chat card)\b.*\.$/, /^Its Use button on the .*\.$/, /^Its use is tracked on the .*\.$/,
  /^Type (the|it)\b.*\bon this (feat|talent)\b.*\.$/, /^Pick the (chosen |exotic )?weapon( group)? on this (feat|talent)\b.*\.$/, /^Choose the (skill|kind of vehicle) on (this|the) (feat|talent)\.$/,
  /^That skill's Focus box is then ticked for you\.$/, /^Attacks with (that weapon|weapons of that group) then take no -5 penalty\.$/, /^\+1 is then added to attack rolls with weapons of that group\.$/,
  /^Ability modifiers, size and base speed are applied when\b.*\.$/, /^Its bonus trained skill is added to the trained skill count\.$/, /^Its bonus feat is offered at 1st level\b.*\.$/, /^Other traits show as reminders\b.*\.$/,
  /^Its (feats and skills are granted|fixed bonuses are applied) automatically\.$/, /^Its bonus class skills can be trained whatever the character's classes\.$/, /^Traits with a Use button are on the .*\.$/,
  /^Switch this on (while it lasts|when you use it)\.$/, /^Its bonuses apply while it is switched on\b.*\.$/, /^Speed is applied automatically\.$/, /^Running distance is not tracked\.$/, /^Not automated\.$/,
  /^Followers are (recruited on the Followers tab|counted on the map)\.$/, /^An order on the Followers tab\b.*\.$/, /^Guarded Assault and Defy the Odds are used from the Talents tab\.$/, /^Double the Pain is ticked in the attack window\b.*\.$/,
  /^The choice of target is a reminder on the rolls\.$/, /^Attack in Concert and Paired Maul have buttons;.*\.$/, /^A button for each, pressed with the attack\.$/, /^The Best Defense counts your followers on the map;.*\.$/,
  /^The Destiny tab lists those you qualify for;.*\.$/, /^Set the weapon to one hand on the sheet\.$/, /^Target the enemy, then click the ally on the map\.$/, /^Which it keeps, the bonus feat or the bonus trained skill, and the weapon are asked when\b.*\.$/,
  /^Which it keeps, the bonus feat or the bonus trained skill, is asked when it is dropped\.$/, /^Its choice of ability modifiers is asked when it is dropped\b.*\.$/, /^Counted with two more arms: for one, lower Hands\b.*\.$/,
  /^Offered (aboard a vehicle when it can be used|when a Force Point is spent from|when that happens;|on the enemy's roll;).*\.$/, /^The droids of its pool are chosen on this sheet\.$/, /^The Stealth checks are an order there\.$/, /^A button for each, pressed\b.*\.$/,
  /^Target the ally and press Use\.$/, /^While linked, each of you is offered the aid\b.*\.$/, /^A full attack from the pilot's seat takes a standard action by itself, while its use lasts\.$/, /^For one more use, spend the Force Point on your sheet\b.*\.$/,
  /^Ended by hand when the buying is done\.$/,
  // (Lines of a table that say nothing.)
  /^(Damage in full|Stun setting|Damage): (Special|Varies|By Weapon)\.$/, /^(Data types|Cost:) N\/A\.$/
];
// Parts of sentences.
const WORDS = [[/, then string it on the map\./g, " and string it."], [/, on the sheet for as long as the armor is\./g, "."], [/ \(in its table statistics\)/g, ""], [/\b(System|Talent|Feat|Species|Weapon|Armor|Equipment|Item|Power) not in the compendium: /g, "$1: "], [/(\d|Varies)\*+;/g, "$1;"], [/ \(tick the rushed row as well\)/g, ""]];
const clean = text => {
  let out = text;
  for ( const [a, b] of WORDS ) out = out.replace(a, b);
  // Sentence by sentence inside each run of plain text, so no markup is touched.
  out = out.replace(/(^|>)([^<>]+)(?=<|$)/g, (all, open, run) => { const parts = run.split(/(?<=[.!?])\s+/), kept = parts.filter(s => !NOTES.some(r => r.test(s.trim()))); return (kept.length === parts.length) ? all : open + kept.join(" "); });
  if ( out !== text ) out = out.replace(/<(em|strong|i|b)>\s*<\/\1>/g, "").replace(/<p>\s*<\/p>/g, "").trim();
  return out;
};
let files = 0, texts = 0; const left = new Map(), empty = new Set(), packs = {};
for ( const pack of fs.readdirSync(S) ) for ( const f of fs.readdirSync(path.join(S, pack)) ) {
  if ( !f.endsWith(".json") ) continue;
  const file = path.join(S, pack, f), raw = fs.readFileSync(file, "utf8"), doc = JSON.parse(raw); let hit = false;
  const see = (sys, name) => { for ( const k of FIELDS ) if ( typeof sys?.[k] === "string" ) { const now = clean(sys[k]); if ( now !== sys[k] ) { if ( !now.replace(/<[^>]+>/g, "").trim() ) empty.add(`${pack}/${name}`); sys[k] = now; hit = true; texts++; }
    for ( const m of now.matchAll(/<p><em>(.*?)<\/em><\/p>/g) ) { const e = left.get(m[1]) ?? [0, `${pack}/${name}`]; e[0]++; left.set(m[1], e); } } };
  const lines = (sys, name) => { for ( const m of sys?.modifiers ?? [] ) one(m, "condition", name); for ( const e of sys?.effects ?? [] ) { one(e, "text", name); for ( const m of e.modifiers ?? [] ) one(m, "condition", name); } };
  const one = (o, k) => { if ( typeof o?.[k] !== "string" ) return; const now = clean(o[k]); if ( now !== o[k] ) { o[k] = now; hit = true; texts++; } };
  lines(doc.system, doc.name); for ( const i of doc.items ?? [] ) lines(i.system, i.name);
  see(doc.system, doc.name); see(doc.system?.details, doc.name);
  for ( const i of doc.items ?? [] ) see(i.system, `${doc.name}/${i.name}`);
  if ( hit ) { files++; packs[pack] = (packs[pack] ?? 0) + 1; if ( write ) fs.writeFileSync(file, JSON.stringify(doc, null, 2) + (raw.endsWith("\n") ? "\n" : "")); }
}
console.log(write ? "written" : "dry run", { files, texts, packs, empty: [...empty].slice(0, 20) });
if ( !write ) for ( const [t, [n, w]] of [...left].sort((a, b) => b[1][0] - a[1][0]) ) console.log(n, "|", t.slice(0, 260), "|", w);
