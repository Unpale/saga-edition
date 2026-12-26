// Gives every weapon, armor and piece of gear of the pack sources the picture of its kind (icons/items, drawn by
// tools/authoring/gen-item-icons.mjs), also those that ready-made people, beasts and droids carry. Only an item still wearing one of
// Foundry's stock pictures is touched, and only its picture. Run it again after making new items.
//   node tools/item-pictures.cjs [--write]
const fs = require("fs"), path = require("path"), ROOT = path.join(__dirname, ".."), S = path.join(ROOT, "packs", "_source"), write = process.argv.includes("--write");
const STOCK = { weapon: ["icons/svg/sword.svg"], armor: ["icons/svg/shield.svg"], equipment: ["icons/svg/item-bag.svg"] };
const at = name => name.startsWith("icons/") ? name : `systems/saga-edition/icons/items/${name}.svg`;
const PAW = "icons/svg/pawprint.svg";

// One of a kind: what its group and size do not tell.
const ONES = {
  bow: "Bow", crossbow: "Crossbow, Repeating Crossbow, Magna Caster", bowcaster: "Bowcaster", sling: "Sling", net: "Net, Electronet", dart: "Saberdart Launcher", bug: "Razor Bug, Thud Bug", grenade: "Energy Ball, Self-Destruct System", garrote: "Garrote",
  shuriken: "Discblade, Darkstick, Massassi Lanvarok", "blaster-wrist": "Wrist Blaster, Wrist Rocket Launcher, Concealed Dart Launcher, Sith Lanvarok, Rocket Arm, Projectile Appendage", cutter: "High-Speed Cutting Torch, Targeting Laser, Plasma Cutting Torch, Plasma Torch, Laser Cutter",
  flamethrower: "Flamethrower, Flame Cannon, Incinerator Rifle", sprayer: "Carbonite Rifle, Stokhli Spray Stick", scattergun: "Scattergun, Flechette Launcher, Deck Sweeper", launcher: "Micro Grenade Launcher, Rail Detonator Gun, Grenade Launcher", "cannon-mounted": "Internal Defenses, Tactical Tractor Beam",
  "pistol-holdout": "Taser", pistol: "Ascension Gun, Darter, Verpine Shattergun, Neural Inhibitor, Aurial Blaster", rifle: "Pulse Rifle, Assault Blaster Rifle, Siang Lance, Squib Tensor Rifle, Interchangeable Weapon System", carbine: "Stealth Blaster Carbine", "rifle-long": "Sniper Blaster, Xerrol Nightstinger, Targeting Blaster Rifle", cannon: "Blast Cannon, CR-1 Blast Cannon",
  "lightsaber-cross": "Crossguard Lightsaber", lightwhip: "Lightwhip", whip: "Neuronic Whip, Shock Whip",
  axe: "Axe, Mythosaur Axe, Arg'garok, Entrenching Tool", vibroaxe: "Vibro-Axe", spear: "Spear", "sword-double": "Double-Bladed Sword, Double Vibroblade, Zhaboka, Wan-Shen", "sword-great": "Dire Sword, Vibrosword, Sith Tremor Sword, Dire Vibroblade", sword: "War Sword, Short Sword, Sith Sword, Blastsword, Fira, Vibrorapier",
  staff: "Quarterstaff, Gaderffii, Amphistaff, San-Ni Staff", "staff-powered": "Electrostaff, Shockstaff", pike: "Force Pike, Static Pike, Energy Lance, Power Lance, Vibrolance, Electropole", mace: "Mace, Power Hammer", club: "Club/Baton, Atlatl, Cesta, Battering Ram", baton: "Stun Baton, Snap Baton, Contact Stunner, Shock Stick, Electroshock Probe",
  gauntlet: "Combat Gloves, Shockboxing Gloves, Stunning Gauntlet, Vibroknucklers, Conductive Touch, Shield Gauntlet, Cortosis Gauntlet", shield: "Riot Shield", vibroblade: "Vibroblade, Vibrodagger, Vibrobayonet, Stun Bayonet, Ryyk Blade, Tehk'la Blade, Vibro-Saw, Vibrosaw, Purge Blade, Finger Blade", knife: "Knife, Survival Knife, Datadagger, Bayonet, Shyarn, Felucian Skullblade"
};
const byName = new Map(Object.entries(ONES).flatMap(([pic, names]) => names.split(", ").map(name => [name.toLowerCase(), pic])));
const SHELVES = { Survival: "gear-survival", "Detection and Surveillance": "gear-detection", "Life Support": "gear-life-support", Tools: "gear-tools", "Weapon and Armor Accessories": "gear-accessories", "Computers and Storage": "gear-computer", Communications: "gear-comlink",
  Implants: "gear-implant", Cybernetics: "gear-cybernetics", "Advanced Cybernetics": "gear-cybernetics", "Bio-Implants": "gear-bio", "Sith Artifacts": "gear-artifact", "Force Artifacts": "gear-artifact" };
const LARGE = ["large", "huge", "gargantuan", "colossal"], SMALL = ["fine", "diminutive", "tiny", "small"], CELLS = ["Power Pack", "Power Generator", "Energy Cell"], SLUGS = ["Clip", "Powder and Shot"];

/** The picture for an item, from its fields. "" where its kind has none of its own. */
function pictureOf(item, droid = false) {
  const s = item.system ?? {}, one = byName.get(item.name.trim().toLowerCase());
  if ( item.type === "armor" ) return one ?? ((s.shieldRating > 0) ? "" : `armor-${s.armorType || "medium"}`);
  if ( item.type === "equipment" ) return SHELVES[s.category] ?? "";
  if ( one ) return one;
  if ( s.lightsaber ) return s.damage2 ? "lightsaber-double" : (s.reach > 1) ? "lightsaber-pike" : SMALL.includes(s.size) ? "lightsaber-short" : "lightsaber";
  if ( s.natural ) return droid ? "gauntlet" : PAW;
  const big = LARGE.includes(s.size), burst = !!s.autofire && (s.single === false), group = s.group ?? "";
  if ( !s.ranged ) {
    const powered = group === "Advanced Melee Weapons";
    if ( s.damage2 ) return powered ? "staff-powered" : "staff";
    if ( s.damageType === "bludgeoning" ) return powered ? "baton" : "club";
    if ( big ) return powered ? "pike" : "spear";
    return powered ? "vibroblade" : SMALL.includes(s.size) ? "knife" : "sword";
  }
  if ( group === "Grenades" ) return "grenade";
  if ( group === "Heavy Weapons" ) return (s.size === "huge") ? "cannon-mounted" : burst ? "repeater" : CELLS.includes(s.ammoType) || !s.ammoType ? "cannon" : "launcher";
  if ( SLUGS.includes(s.ammoType) ) return (group === "Rifles") ? "rifle-slug" : "pistol-slug";
  if ( group === "Rifles" ) return burst ? "repeater" : (big && (s.accuracy === "accurate")) ? "rifle-long" : (s.accuracy === "inaccurate") && !big ? "carbine" : "rifle";
  return (s.size === "tiny") ? "pistol-holdout" : SMALL.includes(s.size) ? "pistol" : "pistol-heavy";
}
module.exports = { pictureOf, STOCK };
if ( require.main === module ) {
  const packs = {}, given = {}; let files = 0;
  for ( const pack of fs.readdirSync(S) ) for ( const f of fs.readdirSync(path.join(S, pack)) ) {
    if ( !f.endsWith(".json") ) continue;
    const file = path.join(S, pack, f), raw = fs.readFileSync(file, "utf8");
    if ( !Object.values(STOCK).flat().some(p => raw.includes(p)) ) continue;
    const doc = JSON.parse(raw); let hit = 0;
    const see = (item, droid) => {
      if ( !STOCK[item.type]?.includes(item.img) ) return;
      const pic = pictureOf(item, droid); if ( !pic || (at(pic) === item.img) ) return;
      if ( pic !== PAW && !fs.existsSync(path.join(ROOT, "icons", "items", `${pic}.svg`)) ) throw new Error(`no picture ${pic}`);
      item.img = at(pic); hit++; ((given[pic] ??= new Set())).add(item.name);
    };
    see(doc, false);
    for ( const i of doc.items ?? [] ) see(i, (pack === "droids") || !!doc.system?.isDroid || (doc.type === "droid"));
    if ( hit ) { files++; packs[pack] = (packs[pack] ?? 0) + hit; if ( write ) fs.writeFileSync(file, JSON.stringify(doc, null, 2) + (raw.endsWith("\n") ? "\n" : "")); }
  }
  console.log(write ? "written" : "dry run", { files, items: packs });
  if ( !write ) for ( const [pic, names] of Object.entries(given).sort() ) console.log(pic, names.size, "::", [...names].join(", ").slice(0, 700));
}
