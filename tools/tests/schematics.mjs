// The workshop's and the yard's drawings: every one is whole, and every item of the compendium gets one from its fields.
import { pathToFileURL } from "node:url";
import fs from "node:fs";
const root = process.argv[2] ?? process.cwd();
const S = await import(pathToFileURL(`${root}/module/schematics.mjs`));
let pass = 0, fail = 0; const eq = (n, a, b) => { if ( JSON.stringify(a) === JSON.stringify(b) ) pass++; else { fail++; console.log("FAIL", n, JSON.stringify(a), "want", JSON.stringify(b)); } };

const kinds = Object.keys(S.SCHEMATICS);
eq("a drawing for each kind", kinds.length >= 20, true);
eq("six points each, on the field", kinds.filter(k => { const at = S.SCHEMATICS[k].at; return (at.length !== 6) || at.some(([x, y]) => !(x >= 20 && x <= 380 && y >= 10 && y <= 210)); }), []);
eq("nothing broken in a drawing", [...kinds.map(k => S.SCHEMATICS[k].art), ...Object.values(S.YARD_ART)].filter(a => /NaN|undefined|Infinity|null/.test(a) || !a.startsWith("<")).length, 0);
eq("drawn by code alone", [...kinds.map(k => S.SCHEMATICS[k].art), ...Object.values(S.YARD_ART)].filter(a => /<image|href|url\(|<text/.test(a)).length, 0);
// The leads: the sockets stand top left, top right, bottom right, bottom left, bottom middle, top middle; each point lies on its socket's side.
eq("points on their sockets' sides", kinds.filter(k => { const [a, b, c, d] = S.SCHEMATICS[k].at; return !((a[0] < 200) && (b[0] > 200) && (c[0] > 200) && (d[0] < 200)); }), []);

// Nothing of a drawing lies under any of the six sockets: each drawing's parts (coarse boxes around its pieces) against each socket's box.
const hit = (a, b) => (a[0] < b[2]) && (a[2] > b[0]) && (a[1] < b[3]) && (a[3] > b[1]);
eq("six socket boxes on the field", [S.SOCKET_BOXES.length, S.SOCKET_BOXES.every(([x0, y0, x1, y1]) => (x0 >= 0) && (y0 >= 0) && (x1 <= 400) && (y1 <= 220))], [6, true]);
eq("every drawing lists its parts", kinds.filter(k => !(S.SCHEMATICS[k].parts?.length > 0)), []);
eq("no part under a socket", kinds.flatMap(k => S.SCHEMATICS[k].parts.flatMap((p, i) => S.SOCKET_BOXES.map((b, j) => hit(p, b) ? `${k} part ${i} under socket ${j + 1}` : null).filter(Boolean))), []);
eq("every lead ends on a part", kinds.filter(k => S.SCHEMATICS[k].at.some(([x, y]) => !S.SCHEMATICS[k].parts.some(p => (x >= p[0] - 4) && (x <= p[2] + 4) && (y >= p[1] - 4) && (y <= p[3] + 4)))), []);

// Which drawing, from fields.
const w = (system, type = "weapon") => S.schematicFor({ type, system });
eq("pistols by size", [w({ group: "Pistols", ranged: true, size: "tiny" }), w({ group: "Pistols", ranged: true, size: "small" }), w({ group: "Pistols", ranged: true, size: "medium" })], ["holdout", "pistol", "heavyPistol"]);
eq("rifles", [w({ group: "Rifles", ranged: true, size: "medium", single: true, autofire: true }), w({ group: "Rifles", ranged: true, size: "medium", single: true, autofire: false }), w({ group: "Rifles", ranged: true, size: "large", single: true, autofire: true }), w({ group: "Rifles", ranged: true, size: "large", single: false, autofire: true })], ["rifle", "marksman", "heavyRifle", "repeater"]);
eq("heavy weapons", [w({ group: "Heavy Weapons", ranged: true, size: "huge", single: false, autofire: true }), w({ group: "Heavy Weapons", ranged: true, size: "large", single: true, area: "burst", ammoType: "Missile" }), w({ group: "Heavy Weapons", ranged: true, size: "medium", single: true, ammoType: "Grenade" }), w({ group: "Heavy Weapons", ranged: true, size: "large", single: true, area: "splash", ammoType: "Power Pack" })], ["repeater", "launcher", "launcher", "cannon"]);
eq("grenade", w({ group: "Grenades", ranged: true, size: "tiny", area: "burst" }), "grenade");
eq("lightsabers", [w({ lightsaber: true, size: "medium" }), w({ lightsaber: true, size: "small" }), w({ lightsaber: true, size: "large", damage2: "2d8" }), w({ lightsaber: true, size: "large", reach: 2 })], ["saber", "saberShort", "saberDouble", "saberPike"]);
eq("blades and hafts", [w({ group: "Advanced Melee Weapons", size: "small", damageType: "slashing" }), w({ group: "Advanced Melee Weapons", size: "large", damageType: "slashing" }), w({ group: "Advanced Melee Weapons", size: "large", damageType: "bludgeoning", damage2: "2d6" }),
  w({ group: "Simple Weapons", size: "tiny", damageType: "slashing" }), w({ group: "Simple Weapons", size: "medium", damageType: "piercing" }), w({ group: "Simple Weapons", size: "large", damageType: "bludgeoning", damage2: "1d6" }), w({ group: "Simple Weapons", size: "small", damageType: "bludgeoning" })],
  ["vibroblade", "polearm", "powerStaff", "knife", "spear", "staff", "club"]);
eq("armor", [w({ armorType: "light" }, "armor"), w({ armorType: "medium" }, "armor"), w({ armorType: "heavy" }, "armor"), w({}, "armor")], ["armorLight", "armorMedium", "armorHeavy", "armorMedium"]);
eq("anything else", [w({}, "equipment"), w(undefined, "equipment")], ["gear", "gear"]);
// Every weapon, armor and piece of equipment in the compendium's sources gets a drawing that exists.
const all = d => fs.readdirSync(`${root}/packs/_source/${d}`).map(f => JSON.parse(fs.readFileSync(`${root}/packs/_source/${d}/${f}`, "utf8")));
const got = ["weapons", "armor", "equipment"].flatMap(all).map(i => [i.name, S.schematicFor(i)]);
eq("every item has one", got.filter(([, k]) => !S.SCHEMATICS[k]).map(([name]) => name), []);
eq("the kinds are all in use", kinds.filter(k => !got.some(([, x]) => x === k)), []);
// The yard.
eq("a drawing for each kind of craft", [...new Set([...Object.values(S.YARD_KIND), "speeder", "droid"])].filter(k => !S.YARD_ART[k]), []);
// The picture of Lightsaber Construction.
const pic = o => S.saberPicture(o), count = (t, re) => (t.match(re) ?? []).length;
eq("a picture for each hilt", ["saber", "saberShort", "saberDouble", "saberPike", "nothing"].map(kind => /^<svg viewBox="0 0 600 96"/.test(pic({ kind })) && !/NaN|undefined/.test(pic({ kind }))), [true, true, true, true, true]);
eq("lit only with a crystal", [/class="blade lit"/.test(pic({ kind: "saber", lit: true })), /class="blade unlit"/.test(pic({ kind: "saber" })), /class="core"/.test(pic({ kind: "saber" }))], [true, true, false]);
eq("one blade, or two", [count(pic({ kind: "saber", lit: true }), /class="core"/g), count(pic({ kind: "saberDouble", lit: true }), /class="core"/g)], [1, 2]);
eq("the crystal in its chamber", [count(pic({ kind: "saber", crystal: true }), /class="crystal"/g), count(pic({ kind: "saber" }), /class="crystal"/g)], [1, 0]);
const plain = pic({ kind: "saber" }).length;
eq("a module for each accessory, three at most", [1, 2, 3, 9].map(parts => pic({ kind: "saber", parts }).length > plain) .concat(pic({ kind: "saber", parts: 9 }) === pic({ kind: "saber", parts: 3 })), [true, true, true, true, true]);
// Proportions: a blade is some three and three quarter hilts long and as thick as the emitter's bore; it is never drawn short to fit.
const cores = kind => [...pic({ kind, lit: true }).matchAll(/class="core"(?: style="[^"]*")? x="([-\d.]+)" y="[\d.]+" width="([\d.]+)" height="([\d.]+)"/g)].map(m => ({ x: +m[1], w: +m[2], h: +m[3] }));
eq("every blade ends inside the picture, with a margin", ["saber", "saberShort", "saberDouble", "saberPike"].filter(kind => (cores(kind).length !== (kind === "saberDouble" ? 2 : 1)) || cores(kind).some(c => (c.x < 12) || (c.x + c.w > 588))), []);
eq("the same when unlit", ["saber", "saberShort", "saberDouble", "saberPike"].filter(kind => [...pic({ kind }).matchAll(/<rect x="([-\d.]+)" y="[\d.]+" width="([\d.]+)"/g)].some(m => (+m[1] < 12) || (+m[1] + +m[2] > 588))), []);
eq("no fade anywhere in a blade's paint", ["saber", "saberShort", "saberDouble", "saberPike"].flatMap(kind => [true, false].map(lit => pic({ kind, lit }))).filter(t => /mask|Gradient|<stop|opacity/.test(t.slice(0, t.indexOf('<g class="art"')))).length, 0);
eq("the blade against its hilt", [S.bladeRatio("saber") >= 3.5 && S.bladeRatio("saber") <= 4, cores("saber")[0].w / (250 * 0.46) >= 3.5, S.bladeRatio("saberShort") < S.bladeRatio("saber"), S.bladeRatio("saberPike") < S.bladeRatio("saberShort")], [true, true, true, true]);
eq("a bar, not a line", ["saber", "saberShort", "saberDouble", "saberPike"].filter(kind => cores(kind).some(c => c.h < (kind === "saberDouble" ? 6 : 7))), []);
eq("a double hilt's blades: two, alike, each some three single hilts long", [cores("saberDouble").length, cores("saberDouble")[0].w === cores("saberDouble")[1].w, cores("saberDouble")[0].w / (250 * 0.3) >= 3, S.bladeRatio("saberDouble") >= 3], [2, true, true, true]);
eq("unlit, the same bar in outline", (pic({ kind: "saber" }).match(/<rect x="[\d.]+" y="[\d.]+" width="[\d.]+" height="([\d.]+)"/) ?? [])[1] === String(cores("saber")[0].h), true);
eq("the workshop's drawings are untouched by it", S.SCHEMATICS.saber.art.includes("crystal"), false);
console.log(`${pass} pass, ${fail} fail`);
if ( fail ) process.exit(1);
