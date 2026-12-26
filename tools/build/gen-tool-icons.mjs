// Writes the menu's own tool icons (icons/tools/*.svg): one line weight, 24 units square, drawn as a mask (the menu colours them).
// Run from the system folder: node tools/build/gen-tool-icons.mjs
import fs from "node:fs";
const L = d => `<path d="${d}"/>`, F = d => `<path class="f" d="${d}"/>`, C = (x, y, r, f = false) => `<circle${f ? ' class="f"' : ""} cx="${x}" cy="${y}" r="${r}"/>`;
const ICONS = {
  // Begin the Session: the start key.
  "session-begin": C(12, 12, 9.2) + F("M9.6 7.6 16.6 12l-7 4.4z"),
  // Session Briefing: a news screen, headline and lines, with a signal at its corner.
  "session": L("M3 6h13v13H3z") + F("M5.5 8.5h8v2.4h-8z") + L("M5.5 13.5h8M5.5 16.3h5.5") + L("M18.5 9a4 4 0 0 0-3.2-4M21.3 9A6.8 6.8 0 0 0 15.3 2.2"),
  // Mission Briefing: a map table seen at an angle, a marker standing on it.
  "briefing": L("M2.5 20.5 6 12.5h12l3.5 8zM8.2 12.5 7 20.5M15.8 12.5 17 20.5M4.4 16.3h15.2") + L("M12 12.5V9") + L("M12 2.5a3.3 3.3 0 0 1 3.3 3.3c0 1.8-1.5 3-3.3 4.6C10.2 8.8 8.7 7.6 8.7 5.8A3.3 3.3 0 0 1 12 2.5z") + C(12, 5.7, 1, true),
  // Contacts: an identity card, a head and shoulders beside its lines.
  "contacts": L("M2.5 5h19v14h-19z") + C(8, 10.2, 2.1) + L("M4.6 16.4c.5-2 1.8-3 3.4-3s2.9 1 3.4 3") + L("M14 9.3h5M14 12.3h5M14 15.3h3"),
  // Organizations: a chain of command inside a badge.
  "org": L("M12 2 20.5 6.5v6.2c0 4.3-3.4 7.3-8.5 9.3-5.1-2-8.5-5-8.5-9.3V6.5z") + C(12, 8, 1.6, true) + C(8.3, 14.6, 1.6, true) + C(15.7, 14.6, 1.6, true) + L("M12 9.6v2.2M8.3 13v-1.2h7.4V13"),
  // Adventure Ideas: a datapad with a spark over its corner.
  "ideas": L("M4 6.5h10.5M4 6.5V21h12V11") + L("M6.7 13.2h6.6M6.7 16h6.6M6.7 18.6h4") + F("M18 1.5l1.2 3.3 3.3 1.2-3.3 1.2L18 10.5l-1.2-3.3-3.3-1.2 3.3-1.2z"),
  // Encounter Planner: a tactical grid, one side's marks against the other's.
  "encounter": L("M3 3h18v18H3zM9 3v18M15 3v18M3 9h18M3 15h18") + F("M12 4.6l2 3.4h-4z") + C(6, 18, 1.5, true) + C(18, 18, 1.5, true) + C(12, 18, 1.5, true),
  // Call for a Check: a die held out with a call going from it.
  "call": L("M9 4.5l6 3.5v7l-6 3.5-6-3.5V8zM3 8l6 3.5L15 8M9 11.5v7") + L("M18 8.5a4.5 4.5 0 0 1 0 6M20.6 6a8.3 8.3 0 0 1 0 11"),
  // Skill Challenges: steps climbed toward a flag.
  "challenge": L("M2.5 21h5.5v-4.5h5.5V12H19v-1") + L("M19 11V3") + F("M19 3l-6 2.2 6 2.3z") + L("M2.5 21h19"),
  // Current Skill Challenge: a grappling hook thrown, its line running off below.
  "challenge-now": '<path style="stroke-width:2.200" d="M12 3v11.500M12 3.500C7.800 3.500 4.900 6 4.300 10.500M12 3.500c4.200 0 7.100 2.500 7.700 7"/>' + F("M4.200 16 1.600 9.700l5.800 1zM19.800 16l2.600-6.300-5.800 1z") + C(12, 18, 3),
  // Spoils: an opened crate, its lid thrown back.
  "loot": L("M3.5 11h17v9.5h-17zM3.5 11 6 6.5h12L20.5 11") + L("M10 11v3.2h4V11") + L("M6 6.5 4.2 3M18 6.5 19.8 3M12 2v2.5M8.6 2.8l.7 1.9M15.4 2.8l-.7 1.9"),
  // NPC from a Statistics Block: a printed page becoming a person.
  "npc-paste": L("M5 2.5h9.5L19 7v14.5H5zM14.5 2.5V7H19") + C(12, 11.3, 1.9) + L("M8.5 18.3c.5-2.2 1.8-3.4 3.5-3.4s3 1.2 3.5 3.4") + L("M7.7 6h4"),
  // Dice Records: a twenty-sided die over the tally of what it rolled.
  "dice": L("M12 2l7 4v7.6l-7 4-7-4V6zM5 6l7 3.6L19 6M12 9.6v8") + L("M5.5 21.5h2.2M10.9 21.5h2.2M16.3 21.5h2.2"),
  // Rest the Party: a chronometer with the hours running on round it.
  "time": C(12, 12.5, 6.2) + L("M12 9v3.7l2.4 1.5") + L("M4 7.3A9.8 9.8 0 0 1 20.9 9") + F("M22.4 5.6l-.6 4.6-4.3-1.7z"),
  // Calendar: the days in rows, today filled.
  "calendar": L("M3 5.5h18V21H3zM3 10h18M7.5 3v4M16.5 3v4") + L("M6.6 13.4h1.6M11.2 13.4h1.6M15.8 13.4h1.6M6.6 17.2h1.6") + F("M10.6 15.9h2.8v2.8h-2.8z") + L("M15.8 17.2h1.6"),
  // Vendors: a stall under its awning.
  "shop": L("M3 9.5 5 4h14l2 5.5") + L("M3 9.5a2.25 2.25 0 0 0 4.5 0 2.25 2.25 0 0 0 4.5 0 2.25 2.25 0 0 0 4.5 0 2.25 2.25 0 0 0 4.5 0") + L("M4.5 12.5V21h15v-8.5M4.5 16.5h15") + L("M14 21v-4.5"),
  // Workstation: a hydrospanner laid across a bench.
  "workstation": L("M2.5 15.5h19M5 15.5V21M19 15.5V21M5 18.3h14") + L("M8.2 12.3 15 5.5") + L("M14.3 6.2a3.2 3.2 0 0 1 4-4l-2 2 .3 1.9 1.9.3 2-2a3.2 3.2 0 0 1-4 4") + L("M5.6 13.2l1.3-2.6 2.5 2.5z"),
  // Games of Chance: two cards fanned, a chance cube beside them.
  "gamble": L("M3.2 7.2 10 5.4l3.3 12.3-6.8 1.8z") + L("M11.6 5.2l6-1.2 1 5") + F("M6.9 10.4l2-.5.5 2-2 .5z") + L("M14.5 13.5h7v7h-7z") + C(16.6, 15.6, .8, true) + C(19.4, 18.4, .8, true),
  // Make a Credit Chip: a chip with its contact strip, and one more being struck.
  "chips": L("M2.5 8.5h14a1.5 1.5 0 0 1 1.5 1.5v8.5a1.5 1.5 0 0 1-1.5 1.5h-14z") + F("M2.5 11.3h4.2v6.4H2.5z") + L("M9.5 12.7h5.5M9.5 16h3.5") + L("M19.5 1.8v6M16.5 4.8h6"),
  // Star Chart: the galaxy's two arms about its core.
  "galaxy": C(12, 12, 1.7, true) + L("M12 7.5c2.8 0 5 2 5 4.8 0 3.9-3.3 6.7-7.5 6.7") + L("M12 16.5c-2.8 0-5-2-5-4.8C7 7.8 10.3 5 14.500 5") + C(19.6, 5.4, 1, true) + C(4.4, 18.6, 1, true),
  // Hyperspace Jump: the stars drawn out into lines toward the point ahead.
  "jump": L("M12 12h.01") + L("M12 8.500V2M12 15.500V22M8.500 12H2M15.500 12H22") + L("M9.500 9.500 5.700 5.700M14.500 9.500l2.600-2.600M9.500 14.500l-2.600 2.600M14.500 14.500l3.800 3.800") + L("M10.100 7.400 8.900 4.200M13.900 16.600l1.200 3.200M16.600 10.100l3.200-1.200M7.400 13.900l-3.200 1.200"),
  // Perils of Space: a rock adrift, fragments about it, picked up on a scan.
  "space-hazard": L("M8 6.500l5.500-1.500 4 3.200.8 5-3.300 4.300-5.500.5-3.700-3.500-.3-4.500z") + L("M10.500 9.500l2 1.200M13 14h1.800") + C(4.200, 4.500, 1, true) + C(20.300, 19.300, 1.100, true) + L("M2.500 14.500A9.800 9.800 0 0 0 9 21.300"),
  // Centre on a Ship: the view's corners closing on a craft.
  "centre": L("M3 8V3h5M16 3h5v5M21 16v5h-5M8 21H3v-5") + F("M12 6.500l4 10.500-4-2.300L8 17z"),
  // Station: a terminal, its screen over a sloped desk of keys.
  "consoles": L("M5.500 3h13v9h-13z") + L("M8 6h4.500M8 8.800h7.500") + L("M5.500 12 3 20.500h18L18.500 12") + L("M6.800 15.200h1.700M11.150 15.200h1.700M15.500 15.200h1.700M6 17.900h12"),
  // Place an Object: a crate being set down on its square.
  "objects": L("M12 2.500l6 3v6.500l-6 3-6-3V5.500zM6 5.500l6 3 6-3M12 8.500V15") + L("M2.500 17.500v4h4M21.500 17.500v4h-4M9.500 21.500h5"),
  // Move the Backdrop: a ringed planet shifted about behind the scene.
  "backdrop-move": C(12, 12, 4.300) + L("M5.300 14.600c-1.500 1-2.200 1.900-1.900 2.500.6 1.200 5.200.3 10.200-2.100s8.600-5.400 8-6.600c-.3-.6-1.400-.7-3.100-.4") + L("M12 1.500v3M10.300 3.200 12 1.500l1.700 1.700M12 22.500v-3M10.300 20.800l1.700 1.700 1.700-1.700"),
  // The Session's own button: the opening lines running away under the stars.
  "group-session": L("M2.500 21h19M4.600 17.300h14.800M6.400 14h11.200M7.900 11.100h8.200M9.100 8.600h5.800") + L("M5 4.500h.01M12 3h.01M19 5h.01M16 2.500h.01M8.500 5.500h.01"),
  // Encounters' own button: two lightsabers crossed.
  "group-encounter": '<path style="stroke-width:3" d="M4.500 3 13 11.500M19.500 3 11 11.500"/>' + L("M15.400 12.300 20 16.900 18.400 18.500 13.800 13.900zM8.600 12.300 4 16.900 5.600 18.500 10.200 13.900z") + L("M19.200 17.700l1.300 1.300M4.800 17.700 3.500 19"),
  // Time and Trade's own button: a chrono over a credit chip.
  "group-downtime": C(8.5, 8, 5.7) + L("M8.500 4.800V8l2.300 1.500") + L("M11.500 15.500h9a1.500 1.500 0 0 1 1.500 1.500v3a1.500 1.500 0 0 1-1.500 1.500h-9a1.500 1.500 0 0 1-1.500-1.500v-3a1.500 1.500 0 0 1 1.500-1.500z") + F("M12 17.300h2.600v2.400H12z") + L("M17 17.700h3M17 19.500h2"),
  // Space Travel's own button: the run from one world to another.
  "group-space": C(6.5, 17, 4.2) + L("M3 16c2.300 1.200 4.700 1.200 7 0") + C(19, 5, 2.700) + L("M9 12.800c1.100-3.200 2.900-5.300 5.400-6.300") + F("M16.300 5.800 12.900 5.400 13.900 8.500z") + L("M15.500 15.500h.01M19.500 12.500h.01M4 5.500h.01M9 3h.01"),
  // On the Map's own button: a folded map with a token standing on it.
  "group-scene": L("M2.500 6.500 9 4l6 2.500L21.500 4v13.500L15 20l-6-2.500L2.500 20zM9 4v13.500M15 6.500V20") + C(12, 12, 2.2, true),
  // The menu itself for the GM: a case of instruments.
  "gm-tools": L("M3 8.500h18V20H3zM8.500 8.500V5h7v3.500M3 13.500h18") + F("M10.300 12h3.400v3.200h-3.400z"),
  // The menu for the players: the party together.
  "party-tools": C(12, 7, 2.600) + L("M7 19c.5-3.600 2.300-5.500 5-5.500s4.500 1.900 5 5.500") + C(4.800, 9.500, 1.900) + C(19.200, 9.500, 1.900) + L("M1.800 18c.3-2.300 1.300-3.800 3-4.300M22.200 18c-.3-2.300-1.300-3.800-3-4.300")
};
for ( const [name, body] of Object.entries(ICONS) ) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><style>.f{fill:#000;stroke-width:1}</style>${body}</svg>\n`;
  fs.writeFileSync(`icons/tools/${name}.svg`, svg);
}
console.log(Object.keys(ICONS).length, "icons");
