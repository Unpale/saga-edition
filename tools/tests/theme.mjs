// Foundry in the system's look: the switch, and that the stylesheet cannot leak when it is off.
import { pathToFileURL } from "node:url";
import fs from "node:fs";
const root = process.argv[2] ?? process.cwd();
const T = await import(pathToFileURL(`${root}/module/theme.mjs`));
let pass = 0, fail = 0; const eq = (n, a, b) => { if ( JSON.stringify(a) === JSON.stringify(b) ) pass++; else { fail++; console.log("FAIL", n, JSON.stringify(a), "want", JSON.stringify(b)); } };

// The switch: on unless it was turned off.
eq("nothing kept", [T.lookFromKept(null), T.lookFromKept(undefined)], [true, true]);
eq("kept", [T.lookFromKept("true"), T.lookFromKept("false")], [true, false]);
eq("unreadable", [T.lookFromKept("{"), T.lookFromKept(""), T.lookFromKept("0")], [true, true, true]);

// The stylesheet, read as nested blocks.
const css = fs.readFileSync(`${root}/styles/theme.css`, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
eq("braces", (css.match(/{/g) ?? []).length, (css.match(/}/g) ?? []).length);
eq("no !important", /!\s*important/.test(css), false);
const rules = [], top = [];
(function walk(text, inside) {
  let i = 0;
  while ( i < text.length ) {
    const open = text.indexOf("{", i); if ( open < 0 ) break;
    let depth = 1, j = open + 1; while ( depth && j < text.length ) { if ( text[j] === "{" ) depth++; else if ( text[j] === "}" ) depth--; j++; }
    const head = text.slice(i, open).trim().replace(/^[;\s]+/, ""), body = text.slice(open + 1, j - 1);
    if ( !inside.length ) top.push(head);
    if ( head.startsWith("@keyframes") ) rules.push({ head, keyframes: true });
    else if ( head.startsWith("@") ) walk(body, [...inside, head]);
    else rules.push({ head, inside, body });
    i = j;
  }
})(css, []);
// A selector's commas, outside brackets.
const parts = sel => { const out = []; let depth = 0, cur = ""; for ( const ch of sel ) { if ( "([".includes(ch) ) depth++; if ( ")]".includes(ch) ) depth--; if ( ch === "," && !depth ) { out.push(cur.trim()); cur = ""; } else cur += ch; } out.push(cur.trim()); return out; };
const style = rules.filter(r => !r.keyframes);
eq("there are rules", style.length > 100, true);
eq("every selector begins with the class", style.flatMap(r => parts(r.head)).filter(s => !/^body\.saga-theme(?![\w-])/.test(s)), []);
eq("top level: the two layers and the turning of the pause mark", top.map(h => h.replace(/\s+/g, " ")), ["@layer variables.saga", "@layer system.theme", "@keyframes saga-theme-turn"]);
eq("everything is in one of the two layers", style.filter(r => !/^@layer (variables\.saga|system\.theme)$/.test(r.inside[0] ?? "")).map(r => r.head), []);
eq("the variables layer only sets variables", style.filter(r => r.inside[0] === "@layer variables.saga").flatMap(r => r.body.split(";").map(d => d.trim()).filter(d => d && !d.startsWith("--"))), []);
eq("no file is fetched", /url\(/.test(css), false);

// The system's colours are the same ones saga.css has.
const own = fs.readFileSync(`${root}/styles/saga.css`, "utf8"), block = /\.application\.saga, \.saga-dialog \{([^}]*)\}/.exec(own)[1];
const read = text => Object.fromEntries([...text.matchAll(/(--saga-[\w-]+|--ctl):\s*([^;]+);/g)].map(m => [m[1], m[2].trim()]));
const theirs = read(block), mine = read(css);
eq("shared colours and faces", Object.keys(theirs).filter(k => mine[k] !== theirs[k]), []);

// Contrast, as STYLE.md asks: text 4.5:1 on the faces it sits on, a control's edge 3:1.
const lum = hex => { const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const mix = (a, b, share) => "#" + [1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * share + parseInt(b.slice(i, i + 2), 16) * (1 - share)).toString(16).padStart(2, "0")).join("");
const c = k => mine[`--saga-${k}`], tint = mix(c("amber"), c("panel"), 0.12), faces = [c("hull"), c("panel"), c("well"), tint];
eq("text on every face", ["text", "dim", "amber", "cyan"].flatMap(t => faces.filter(f => ratio(c(t), f) < 4.5).map(f => `${t} on ${f}`)), []);
eq("alert and ok on the hull and the well", ["alert", "ok"].flatMap(t => [c("hull"), c("well")].filter(f => ratio(c(t), f) < 4.5).map(f => `${t} on ${f}`)), []);
eq("dark text on amber", ratio("#1a1205", c("amber")) >= 4.5, true);
eq("a control's edge", [c("hull"), c("well")].filter(f => ratio(c("edge"), f) < 3), []);

// It is listed, without a layer of its own, and its words exist.
const sys = JSON.parse(fs.readFileSync(`${root}/system.json`, "utf8")), lang = JSON.parse(fs.readFileSync(`${root}/lang/en.json`, "utf8"));
eq("listed with no layer", sys.styles.filter(s => (s.src ?? s) === "styles/theme.css"), [{ src: "styles/theme.css", layer: null }]);
eq("words", [typeof lang.SAGA.Theme.name, typeof lang.SAGA.Theme.hint], ["string", "string"]);
const src = fs.readFileSync(`${root}/module/theme.mjs`, "utf8");
eq("the class the stylesheet waits for", [T.THEME_CLASS, /scope: "client"/.test(src), /default: true/.test(src)], ["saga-theme", true, true]);
// The system's own windows keep their striped rows; every window has the tighter corners.
eq("stripes kept in the system's windows", /:is\(\.application\.saga, \.saga-dialog\) \{[^}]*--table-row-color-even: rgba\(255, 255, 255, 0\.1\)/.test(css), true);
eq("corners", /body\.saga-theme :is\(\.application, \.window-app\) \{ border-radius: 3px; \}/.test(css), true);
// The join page's background: the one thing Foundry takes from a system there. Drawn by tools/join-background.mjs and by nothing else.
const J = await import(pathToFileURL(`${root}/tools/join-background.mjs`)), drawn = J.joinBackground();
eq("the system names its background", sys.background, "systems/saga-edition/icons/join-background.svg");
eq("the file is what the script draws", fs.readFileSync(`${root}/icons/join-background.svg`, "utf8") === drawn, true);
eq("the same every time", J.joinBackground() === drawn, true);
eq("nothing fetched, no text, no script", [/href|url\((?!#)|<image|<text|<script|font/.test(drawn), drawn.startsWith("<svg xmlns=")], [false, true]);
console.log(`${pass} pass, ${fail} fail`);
if ( fail ) process.exit(1);
