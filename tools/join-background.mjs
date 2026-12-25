// The picture behind the join page and on the setup screen's tiles (system.json "background"): a star chart, drawn here and nowhere else.
//   node tools/join-background.mjs            writes icons/join-background.svg
//   node tools/join-background.mjs --check    exits 1 if the file is not what this script draws
// Foundry shows a join page's background at half strength over black, so everything is drawn about twice as bright as it is meant to look.
// No picture, font or file from anywhere: gradients, lines and dots, placed by a fixed seed so the file is the same every time.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const W = 1920, H = 1080;

/** A small seeded generator (mulberry32): the same numbers on every run. */
export function seeded(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export function joinBackground() {
  const rnd = seeded(1138), n = v => Math.round(v * 10) / 10, out = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" preserveAspectRatio="xMidYMid slice">`);
  out.push(`<defs><radialGradient id="g" cx="50%" cy="38%" r="75%"><stop offset="0" stop-color="#4a6696"/><stop offset="0.55" stop-color="#26344a"/><stop offset="1" stop-color="#141c28"/></radialGradient>`
    + `<pattern id="m" width="80" height="80" patternUnits="userSpaceOnUse"><path d="M80 0H0V80" fill="none" stroke="#7088b4" stroke-opacity="0.34" stroke-width="1"/></pattern>`
    + `<pattern id="s" width="400" height="400" patternUnits="userSpaceOnUse"><path d="M400 0H0V400" fill="none" stroke="#7088b4" stroke-opacity="0.5" stroke-width="1.5"/></pattern></defs>`);
  out.push(`<rect width="${W}" height="${H}" fill="url(#g)"/><rect width="${W}" height="${H}" fill="url(#m)"/><rect width="${W}" height="${H}" fill="url(#s)"/>`);
  // Far lights: most of them pale, a few cold, fewer warm.
  for ( let i = 0; i < 170; i++ ) {
    const x = n(rnd() * W), y = n(rnd() * H), k = rnd(), r = n(0.6 + rnd() * rnd() * 1.8), o = n(0.35 + rnd() * 0.65);
    out.push(`<circle cx="${x}" cy="${y}" r="${r}" fill="${k > 0.93 ? "#f0a83a" : k > 0.8 ? "#6ad3e6" : "#e9e4d4"}" fill-opacity="${o}"/>`);
  }
  // A chart's rings around one point off to the side, with ticks on the outer one and a bearing line.
  const cx = 1490, cy = 330;
  for ( const [r, o, dash] of [[150, 0.55, ""], [270, 0.42, "2 10"], [420, 0.32, ""]] ) out.push(`<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#8aa2cc" stroke-opacity="${o}" stroke-width="1.5"${dash ? ` stroke-dasharray="${dash}"` : ""}/>`);
  for ( let d = 0; d < 360; d += 10 ) { const a = d * Math.PI / 180, r1 = 420, r2 = d % 30 ? 430 : 442; out.push(`<path d="M${n(cx + r1 * Math.cos(a))} ${n(cy + r1 * Math.sin(a))}L${n(cx + r2 * Math.cos(a))} ${n(cy + r2 * Math.sin(a))}" stroke="#8aa2cc" stroke-opacity="0.5" stroke-width="1.5"/>`); }
  out.push(`<path d="M${cx - 470} ${cy}H${cx + 470}M${cx} ${cy - 470}V${cy + 470}" stroke="#8aa2cc" stroke-opacity="0.22" stroke-width="1"/>`);
  out.push(`<path d="M${cx} ${cy}L${n(cx - 420 * Math.cos(0.62))} ${n(cy + 420 * Math.sin(0.62))}" stroke="#f0a83a" stroke-opacity="0.75" stroke-width="1.5"/>`);
  out.push(`<circle cx="${cx}" cy="${cy}" r="4" fill="#f0a83a"/><circle cx="${n(cx - 270 * Math.cos(0.62))}" cy="${n(cy + 270 * Math.sin(0.62))}" r="5" fill="none" stroke="#6ad3e6" stroke-width="2"/>`);
  // A plotted course across the lower left: a few points joined by a fine line.
  const course = [[150, 930], [330, 820], [560, 850], [760, 700]];
  out.push(`<path d="M${course.map(p => p.join(" ")).join("L")}" fill="none" stroke="#6ad3e6" stroke-opacity="0.55" stroke-width="1.5" stroke-dasharray="6 6"/>`);
  for ( const [x, y] of course ) out.push(`<rect x="${x - 4}" y="${y - 4}" width="8" height="8" fill="none" stroke="#6ad3e6" stroke-opacity="0.9" stroke-width="1.5" transform="rotate(45 ${x} ${y})"/>`);
  out.push(`</svg>`);
  return out.join("\n") + "\n";
}

if ( process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url) ) {
  const file = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "icons", "join-background.svg"), svg = joinBackground();
  if ( process.argv.includes("--check") ) { const same = fs.existsSync(file) && fs.readFileSync(file, "utf8") === svg; console.log(same ? "join background: as drawn" : "join background: differs from what the script draws"); process.exit(same ? 0 : 1); }
  fs.writeFileSync(file, svg); console.log(`${file}: ${svg.length} bytes`);
}
