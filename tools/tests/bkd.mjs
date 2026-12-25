// Space backdrops: the numbers from a seed, where the light falls from, a scene's flag and a look's options made whole.
import { pathToFileURL } from "node:url";
import fs from "node:fs";
const root = process.argv[2];
const at = file => pathToFileURL(`${root}/module/${file}`);
const { seedOf, rng, rgbOf, lightFrom, textureSize, driftAt, WORLD_KINDS, gainOf, withGain } = await import(at("backdrop-parts.mjs"));
globalThis.Hooks ??= { on() {} };
const { registerBackdrop, backdrops, cleanBackdrop, backdropOf, optionsFor, fieldShown, makeBackdrop, GROUPS, brightnessOf, brightnessFor, changedKind, lightsOn, handlesOf, movedValue, moveHandle, shownAt, hasHandles } = await import(at("backdrop.mjs"));
const { registerLooks, worldFields, worldOf, worldHandles } = await import(at("backdrop-looks.mjs"));
let pass = 0, fail = 0;
const eq = (n, a, b) => { if ( JSON.stringify(a) === JSON.stringify(b) ) pass++; else { fail++; console.log("FAIL", n, JSON.stringify(a), "want", JSON.stringify(b)); } };
const near = (n, a, b, by = 1e-6) => eq(n, a.map((v, i) => Math.abs(v - b[i]) < by), a.map(() => true));

// The same seed gives the same numbers; another seed or another part of the look gives others.
eq("a seed is a whole number", [Number.isInteger(seedOf(7, "x")), seedOf(7, "x") === seedOf(7, "x"), seedOf(7, "x") !== seedOf(8, "x"), seedOf(7, "x") !== seedOf(7, "y")], [true, true, true, true]);
const a = rng(42, "stars"), b = rng(42, "stars"), c = rng(43, "stars");
const run = r => Array.from({ length: 5 }, () => r());
const first = run(a);
eq("the same run twice", first, run(b));
eq("another seed, another run", first.some((v, i) => v !== run(c)[i]), true);
eq("between 0 and 1", first.every(v => v >= 0 && v < 1), true);
const r = rng(1);
eq("range, int, pick, sign", [(v => v >= 2 && v < 3)(r.range(2, 3)), (v => Number.isInteger(v) && v >= 0 && v < 4)(r.int(4)), ["a", "b"].includes(r.pick(["a", "b"])), Math.abs(r.sign())], [true, true, true, 1]);

eq("a colour", rgbOf("#ff8000").map(v => Math.round(v * 255)), [255, 128, 0]);
eq("no colour", rgbOf("nonsense", [0.1, 0.2, 0.3]), [0.1, 0.2, 0.3]);

// The light comes from where the sun stands: to the left of the world it falls from the left, behind the map from behind.
near("sun to the left", lightFrom({ x: 500, y: 500 }, { x: 0, y: 500, depth: 0 }, 1000), [-1, 0, 0]);
near("sun above", lightFrom({ x: 500, y: 500 }, { x: 500, y: 0, depth: 0 }, 1000), [0, -1, 0]);
eq("sun behind the map lights the far side", lightFrom({ x: 500, y: 500 }, { x: 400, y: 500, depth: -1 }, 1000)[2] < -0.9, true);
eq("sun before the map lights the face", lightFrom({ x: 500, y: 500 }, { x: 400, y: 500, depth: 1 }, 1000)[2] > 0.9, true);
near("sun in the same place", lightFrom({ x: 5, y: 5 }, { x: 5, y: 5, depth: 0 }, 1000), [0, 0, 1]);
near("a direction has length 1", [Math.hypot(...lightFrom({ x: 1, y: 2 }, { x: 30, y: -40, depth: 0.3 }, 500))], [1]);

eq("a texture no larger than asked", textureSize(4000, 3000, 2048), [2048, 1536]);
eq("nor larger than what it covers", textureSize(800, 600, 2048), [800, 600]);
eq("where a drifting thing is", driftAt({ x: 90, y: 50, vx: 2, vy: 0, angle: 1, spin: 0.5 }, 10, 100, 100, 10), { x: -10, y: 50, angle: 6 });
eq("it comes back at the other edge", driftAt({ x: 0, y: 0, vx: -1, vy: 0 }, 15, 100, 100, 10).x, 105);

// The list of looks, and a scene's flag.
registerLooks(registerBackdrop);
const all = backdrops();
eq("every look of the list is there", ["deepField", "galacticRim", "binarySunrise", "lowOrbit", "gasGiant", "ringPlane", "shatteredMoon", "emissionNebula", "reflectionNebula", "darkNebula", "supernovaRemnant", "asteroidField", "ionStorm",
  "blackHole", "pulsar", "comet", "battleGraveyard", "shipyard", "minedApproach", "atmosphericEntry", "solarFlare", "crystalField", "breathingNebula", "twinWorlds", "planet"].filter(k => !all.some(d => d.key === k)), []);
eq("in the order of the groups", all.map(d => GROUPS.indexOf(d.group)).every((g, i, list) => !i || g >= list[i - 1]), true);
const lang = JSON.parse(fs.readFileSync(`${root}/lang/en.json`, "utf8"));
const worded = key => key.split(".").reduce((o, k) => o?.[k], lang);
eq("every look has its name", all.filter(d => typeof worded(d.label) !== "string").map(d => d.key), []);
eq("every field and choice has its words", all.flatMap(d => d.fields.flatMap(f => [f.label, f.group, ...Object.values(f.choices ?? {})])).filter(k => k && (typeof worded(k) !== "string")), []);
eq("every group has its name", GROUPS.filter(g => typeof worded(`SAGA.Backdrop.group.${g}`) !== "string"), []);
let threw = false; try { registerBackdrop("bad", { label: "x" }); } catch ( err ) { threw = true; }
eq("a look must be able to make", threw, true);

eq("no flag, no backdrop", backdropOf({ flags: {} }), { kind: "", seed: 1, options: {}, brightness: 100 });
eq("an unknown look is none", cleanBackdrop({ kind: "nowhere", seed: 5 }).kind, "");
eq("a flag read whole", backdropOf({ flags: { "saga-edition": { backdrop: { kind: "comet", seed: "12.7", options: { a: 1 } } } } }), { kind: "comet", seed: 12, options: { a: 1 }, brightness: 100 });

// A look's options: every field a value of its kind, within its limits.
const def = { fields: [{ key: "size", type: "range", min: 2, max: 600, initial: 45 }, { key: "air", type: "bool", initial: true }, { key: "tint", type: "tint", initial: "#6aa8ff" },
  { key: "kind", type: "choice", choices: { rocky: "", gas: "" }, initial: "gas" }, { key: "picture", type: "image", initial: "" }, { key: "far", type: "range", min: 0, max: 1, initial: 0.5, when: { key: "air", is: true } }] };
eq("nothing stored: the starting values", optionsFor(def, {}), { size: 45, air: true, tint: "#6aa8ff", kind: "gas", picture: "", far: 0.5 });
eq("stored values, held to their limits", optionsFor(def, { size: "9000", air: false, tint: "#ABCDEF", kind: "rocky", picture: "worlds/w/p.webp", far: -3, stray: 1 }), { size: 600, air: false, tint: "#abcdef", kind: "rocky", picture: "worlds/w/p.webp", far: 0 });
eq("nonsense falls back", optionsFor(def, { size: "big", tint: "red", kind: "cheese", picture: 5 }), { size: 45, air: true, tint: "#6aa8ff", kind: "gas", picture: "", far: 0.5 });
eq("a look without fields keeps what was stored", optionsFor({}, { speed: 3 }), { speed: 3 });
eq("a field shown only when it matters", [fieldShown(def.fields[5], { air: true }), fieldShown(def.fields[5], { air: false }), fieldShown(def.fields[0], {})], [true, false, true]);

// A world and its suns, from the settings to pixels.
const o = optionsFor({ fields: worldFields({ size: 50, x: 50, y: 50, sun1x: 0, sun1y: 50, sun1z: 0 }) }, {});
const w = worldOf(o, 4000, 3000);
eq("the world's place and size", w.world, { x: 2000, y: 1500, radius: 750 });
eq("one sun unless two are asked for", [w.suns.length, worldOf({ ...o, suns: "2" }, 4000, 3000).suns.length], [1, 2]);
near("its light from the left", w.suns[0].dir, [-1, 0, 0]);
eq("kinds of world made by code", WORLD_KINDS, ["rocky", "desert", "ice", "ocean", "jungle", "gas"]);
eq("the second sun's settings only with two suns", worldFields().filter(f => f.when?.key === "suns").map(f => f.key), ["sun2x", "sun2y", "sun2z", "sun2Tint"]);
eq("the kind only without a picture", fieldShown(worldFields().find(f => f.key === "kind"), { picture: "a.webp" }), false);

// Building: the framework hands a look its size, seed and whole options, and takes what has a view.
let got = null;
registerBackdrop("probe", { label: "x", fields: def.fields, make(ctx) { got = ctx; return { view: {} }; } });
const made = makeBackdrop({ kind: "probe", seed: 9, options: { size: 10 } }, { width: 400, height: 300, PIXI: {} });
eq("a look is handed what it needs", [!!made, got.width, got.height, got.seed, got.options.size, got.options.kind], [true, 400, 300, 9, 10, "gas"]);
eq("no look, nothing built", makeBackdrop({ kind: "" }, { width: 1, height: 1, PIXI: {} }), null);
registerBackdrop("empty", { label: "x", make: () => ({}) });
eq("nothing to show, nothing built", makeBackdrop({ kind: "empty" }, { width: 1, height: 1, PIXI: {} }), null);

// Brightness: 100 as made, never brighter, never black.
eq("brightness held to its limits", [brightnessOf(undefined), brightnessOf("55"), brightnessOf(3), brightnessOf(400), brightnessOf("dim"), brightnessOf(150)], [100, 55, 10, 200, 100, 150]);
eq("stored with the backdrop", backdropOf({ flags: { "saga-edition": { backdrop: { kind: "comet", brightness: 40 } } } }).brightness, 40);

// Handles: from the stored hundredths to pixels and back.
const wdef = { fields: worldFields({ x: 50, y: 50, sun1x: -20, sun1y: 10 }), handles: worldHandles() }, wo = optionsFor(wdef, {});
const hs = handlesOf(wdef, wo, 4000, 3000);
eq("the world and its one sun", hs.map(h => [h.id, h.x, h.y]), [["world", 2000, 1500], ["sun1", -800, 300]]);
eq("the second sun's handle only with two suns", handlesOf(wdef, { ...wo, suns: "2" }, 4000, 3000).map(h => h.id), ["world", "sun1", "sun2"]);
eq("dragged a tenth of the side", movedValue(50, 400, 4000, { min: -300, max: 400, step: 1 }), 60);
eq("in the field's steps", movedValue(50, 410, 4000, { step: 5 }), 60);
eq("never past its limits", [movedValue(390, 4000, 4000, { min: -300, max: 400 }), movedValue(-290, -4000, 4000, { min: -300, max: 400 })], [400, -300]);
const dragged = moveHandle(wdef, wo, hs[1], 1200, -300, 4000, 3000);
eq("only that handle's place changes", [dragged.sun1x, dragged.sun1y, dragged.x, dragged.y, wo.sun1x], [10, 0, 50, 50, -20]);
eq("there and back", handlesOf(wdef, dragged, 4000, 3000)[1].x, 400);
eq("a handle off the map is shown at its edge", [shownAt(-800, 300, { x: 0, y: 0, width: 4000, height: 3000 }, 50), shownAt(2000, 1500, { x: 0, y: 0, width: 4000, height: 3000 }, 50)], [{ x: 50, y: 300 }, { x: 2000, y: 1500 }]);
eq("which looks can be moved by hand", [hasHandles({ kind: "planet" }), hasHandles({ kind: "lowOrbit" }), hasHandles({ kind: "comet" }), hasHandles({ kind: "" })], [true, true, false, false]);

// Brighter than made: the faint gains most, white stays white, nothing passes it; dimmer is a plain dimming.
near("as made", [gainOf(0.3, 1), gainOf(1, 1)], [0.3, 1]);
near("dimmed", [gainOf(0.4, 0.5)], [0.2]);
near("twice as bright: faint doubled, white kept", [gainOf(0.01, 2), gainOf(0.5, 2), gainOf(1, 2)], [0.0198, 0.6667, 1], 1e-3);
eq("never past white, always rising", [0.1, 0.3, 0.6, 0.9, 1].map(v => gainOf(v, 2)).every((v, i, l) => v <= 1 && (!i || v > l[i - 1])), true);
const wrapped = withGain("precision highp float;\nvoid main(){ gl_FragColor = vec4(1.0); }");
eq("worked into a shader once", [wrapped.includes("void mainAsMade()"), wrapped.includes("uniform float uGainAll"), (wrapped.match(/void main\(\)/g) ?? []).length, withGain(wrapped) === wrapped], [true, true, 1, true]);
eq("a look that builds itself bright gets the gain and no veil", [brightnessFor({ gain: true }, 150), brightnessFor({ gain: true }, 50)], [{ gain: 1.5, veil: 0 }, { gain: 0.5, veil: 0 }]);
eq("any other look can only be dimmed, by a veil", [brightnessFor({}, 150), brightnessFor({}, 60).gain, Math.round(brightnessFor({}, 60).veil * 100)], [{ gain: 1, veil: 0 }, 1, 40]);
let handed = null; registerBackdrop("bright", { label: "x", gain: true, make(ctx) { handed = ctx.gain; return { view: {} }; } });
eq("handed to make", [makeBackdrop({ kind: "bright", brightness: 180 }, { width: 1, height: 1, PIXI: {} }).veil, handed], [0, 1.8]);
eq("every look of the system builds itself bright", backdrops().filter(d => worded(d.label) && !d.gain && d.key !== "hyperspace").map(d => d.key), []);

// The first backdrop of a scene switches its global light on.
eq("the look an update gives", [changedKind({ "flags.saga-edition.backdrop": { kind: "comet" } }), changedKind({ flags: { "saga-edition": { backdrop: { kind: "pulsar" } } } }), changedKind({ "flags.saga-edition.backdrop.kind": "planet" }), changedKind({ "flags.saga-edition.backdrop": { value: { kind: "comet" } } }), changedKind({ name: "x" })], ["comet", "pulsar", "planet", "comet", undefined]);
eq("light on: none to a look, unlit", [lightsOn("", "comet", false), lightsOn("", "comet", true), lightsOn("comet", "pulsar", false), lightsOn("", "", false), lightsOn("", "nowhere", false), lightsOn("", undefined, false)], [true, false, false, false, false, false]);

// The weather added to Foundry's list.
const { weatherEntries } = await import(at("weather.mjs"));
const wx = weatherEntries({ effectClass: 1, SandShader: 2, AshShader: 3, blendMode: 4 });
eq("sandstorm and falling ash", Object.values(wx).map(e => [e.id, typeof worded(e.label), e.effects.length, e.effects[0].shaderClass]), [["sagaSandstorm", "string", 1, 2], ["sagaAsh", "string", 1, 3]]);
console.log(`${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
