// Fill in, in the sources: which gear is worn and where, which powers need sight or hearing, which weapons have a fire-link
// of their own, and what the battlefield effects do. Safe to run again: only empty fields are filled.
//   node tools/worn-sight-links.cjs [--write]
const fs = require("fs"), path = require("path"), S = path.join(__dirname, "..", "packs", "_source"), write = process.argv.includes("--write");
const HEAD = ["Computer Interface Visor", "Mechanical Interface Visor", "Medical Interface Visor", "Aural Amplifier", "Demolitions Sensor", "Neural Band", "Motion Sensing Visor", "Triangulation Visor", "Vacuum Mask"];
const BODY = ["ABC Scrambler", "All-Temperature Cloak", "Ambient Aural Amplifier", "Antiox Breath Mask", "Breath Mask", "Camouflage Poncho", "Climbing Harness", "Earbud Comlink", "Flight Suit", "Holoshroud", "Ooglith Masquer", "Repulsor Boots", "Shipsuit", "Sith Amulet", "Space Suit"];
const HELMETS = ["AV-1C Combat Armor", "AV-1S Scout Armor", "Blast Helmet and Vest", "Blinding Helmet", "Heavy Powered Battle Armor", "Katarn-Class Commando Armor", "Knighthunter Armor", "Light Powered Battle Armor", "Mandalorian Battle Armor", "Mandalorian Combat Suit", "Model 210 Personal Armor", "Neo-Crusader Assault Armor", "Neo-Crusader Light Armor", "Padded Flight Suit", "Powered Battle Armor", "Republic Combat Armor", "Republic Heavy Armor", "Republic Light Armor", "Stormtrooper Armor"];
const DOES = { "Draw Enemy Fire": "temptsFire", "Ground Churner": "churns", Minesweeper: "halfMines", "Siege Breaker": "breaksObjects", "Troop Carrier": "shelters", "Fleet Coordination": "drifts", "Shared Shields": "whileShielded" };
const GIVES = { "Squad Leader": { target: "ignore.cover", value: 2 }, "Sniper Fire": { target: "action.aim", action: "swift", actionTimes: 1 }, "Platoon Leader": { target: "aid.given", value: 1 },
  Smoker: { target: "skill.stealth", value: 0, condition: "to have concealment while moving at normal speed" } };
// The missiles of one kind alone, and what one of them deals: a ready-made figure above it has the link counted in.
const ALONE = [[/torpedo/i, 9], [/light concussion/i, 7], [/concussion/i, 9], [/missile/i, 9]];
const LINKED = { "T-65B X-Wing Starfighter": "Proton Torpedoes" };
const plain = h => String(h ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " "), said = [];
const note = (what, name) => { said.push(`${what}: ${name}`); return true; };

const gear = i => {
  if ( i.type === "armor" ) return (HELMETS.includes(i.name) && !i.system.helmet) ? (i.system.helmet = true, note("helmet", i.name)) : false;
  if ( (i.type === "upgrade") && /^(superior )?helmet package$/i.test(i.name) && !i.system.helmet ) { i.system.helmet = true; return note("helmet", i.name); }
  const wear = (i.type !== "equipment") ? "" : HEAD.includes(i.name) ? "head" : BODY.includes(i.name) ? "body" : "";
  if ( !wear || i.system.wear ) return false;
  i.system.wear = wear;
  if ( ["", undefined, "carried"].includes(i.system.carry) ) i.system.carry = "worn";
  return note(`wear ${wear}`, i.name);
};
const power = i => {
  const t = (i.type === "forcePower") ? plain(i.system.targets ?? i.system.target) : "";
  // (An area of weather is what must be seen, not everybody in it; and "or in line of sight" is another way to reach them.)
  if ( /can hear you/.test(t) && !i.system.needsHearing ) { i.system.needsHearing = true; return note("hearing", i.name); }
  if ( !/in line of sight/.test(t) || /or in line of sight|^An area/.test(t) || i.system.needsSight ) return false;
  i.system.needsSight = true; return note("sight", i.name);
};
const tactic = i => {
  const name = /: (.+)$/.exec(i.name)?.[1], s = i.system; let hit = false;
  if ( (i.type !== "vehicleSystem") || !s.aura || !/^(Battlefield Effect|Tactical Fire): /.test(i.name) ) return false;
  if ( DOES[name] && !(s.aura.does ?? []).includes(DOES[name]) ) { s.aura.does = [...(s.aura.does ?? []), DOES[name]]; hit = note("does", i.name); }
  if ( GIVES[name] && !(s.modifiers ?? []).some(m => m.target === GIVES[name].target) ) { s.modifiers = [...(s.modifiers ?? []), GIVES[name]]; hit = note("gives", i.name); }
  return hit;
};
const links = a => {
  let list = (/fire-?link \(([^)]*)/i.exec(plain(a.system.description ?? a.system.notes ?? JSON.stringify(a.system)))?.[1] ?? "") + (LINKED[a.name] ? `, ${LINKED[a.name]}` : ""), hit = false;
  if ( a.type !== "vehicle" || !list ) return false;
  const names = [...new Set((a.items ?? []).filter(i => (i.type === "vehicleSystem") && (i.system.category === "weapon") && !i.system.refit).map(i => i.name))].sort((x, y) => y.length - x.length);
  for ( const n of names ) {
    if ( !list.toLowerCase().includes(n.toLowerCase()) ) continue;
    list = list.replace(new RegExp(n.replace(/[()]/g, "\\$&"), "i"), "");
    for ( const w of a.items.filter(i => i.name === n && i.type === "vehicleSystem") ) {
      const s = w.system;
      if ( !(s.builtIn ?? []).includes("link") ) { s.builtIn = [...(s.builtIn ?? []), "link"]; hit = note("link", `${a.name} / ${n} ${s.damage}`); }
      if ( (s.weaponKind !== "missile") || s.linkAdds ) continue;
      const counted = parseInt(s.damage) > ALONE.find(([re]) => re.test(n))[1];
      Object.assign(s, { linkAdds: 1, linkCounted: counted, linkOff: !counted }); hit = note(counted ? "switch, counted" : "switch, off", `${a.name} / ${n} ${s.damage}`);
    }
  }
  if ( list.replace(/optional|[,;\s]/gi, "") ) said.push(`?? ${a.name}: ${list}`);
  return hit;
};
let files = 0;
for ( const pack of fs.readdirSync(S) ) { const d = path.join(S, pack); if ( !fs.statSync(d).isDirectory() ) continue;
  for ( const f of fs.readdirSync(d) ) { if ( !f.endsWith(".json") ) continue;
    const doc = JSON.parse(fs.readFileSync(path.join(d, f), "utf8")); let hit = false;
    if ( doc.system ) for ( const fn of [gear, power, tactic, links] ) hit = fn(doc) || hit;
    for ( const i of doc.items ?? [] ) if ( i.system ) for ( const fn of [gear, power, tactic] ) hit = fn(i) || hit;
    if ( hit ) { files++; if ( write ) fs.writeFileSync(path.join(d, f), JSON.stringify(doc, null, 2) + "\n"); }
  } }
const n = {}; for ( const s of said ) { const [k, v] = s.split(/: (.*)/s); (n[k] ??= []).push(v); }
console.log(write ? "written" : "dry run", files); for ( const [k, v] of Object.entries(n) ) console.log(k, v.length, "::", [...new Set(v)].slice(0, 60).join("; "));
