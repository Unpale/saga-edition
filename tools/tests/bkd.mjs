// Space backdrops: the numbers from a seed, where the light falls from, a scene's flag and a look's options made whole.
import { pathToFileURL } from "node:url";
import fs from "node:fs";
const root = process.argv[2];
const at = file => pathToFileURL(`${root}/module/${file}`);
const { seedOf, rng, rgbOf, lightFrom, textureSize, driftAt, WORLD_KINDS, gainOf, withGain, planetPlan, turnSeconds, turnAngle, turnMatrix } = await import(at("backdrop-parts.mjs"));
globalThis.Hooks ??= { on() {} };
const { registerBackdrop, backdrops, cleanBackdrop, backdropOf, optionsFor, fieldShown, makeBackdrop, GROUPS, brightnessOf, brightnessFor, changedKind, lightsOn, handlesOf, movedValue, moveHandle, shownAt, hasHandles } = await import(at("backdrop.mjs"));
const { registerLooks, worldFields, worldOf, worldHandles, worldParams } = await import(at("backdrop-looks.mjs"));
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
eq("kinds of world made by code", WORLD_KINDS, ["rocky", "desert", "ice", "ocean", "jungle", "gas", "city", "lava"]);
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

// A coded world from its own seed: the same seed and recipe, the same world; another seed, another.
const planA = planetPlan({ kind: "ocean", sea: 0.6 }, 4711), planB = planetPlan({ kind: "ocean", sea: 0.6 }, 4711), planC = planetPlan({ kind: "ocean", sea: 0.6 }, 4712);
eq("same seed and recipe, same world", planA, planB);
eq("another seed, another world", [JSON.stringify(planA) !== JSON.stringify(planC), planA.kind === planC.kind], [true, true]);
eq("another recipe, another world", JSON.stringify(planetPlan({ kind: "desert" }, 4711)) !== JSON.stringify(planA), true);
eq("the recipe's kind by name, the plan's by number", [planetPlan({ kind: "lava" }, 1).kind, planetPlan({ kind: "lava" }, 1).name, planetPlan({ kind: "nonsense" }, 1).name], [7, "lava", "rocky"]);
const storms = planetPlan({ kind: "ocean" }, 77).cyclones;
eq("a world's weather has three places for storms, each a point of the sphere", [storms.length, storms.every(c => c.length === 4 && Math.abs(Math.hypot(c[0], c[1], c[2]) - 1) < 1e-9)], [3, true]);
eq("a desert's storms are none unless the recipe asks", [planetPlan({ kind: "desert" }, 77).cyclones.every(c => c[3] === 0), planetPlan({ kind: "desert", cyclones: 3 }, 77).cyclones.every(c => c[3] !== 0)], [true, true]);
eq("a storm winds the way its half of the world asks", storms.every(c => c[3] === 0 || Math.sign(c[3]) === -Math.sign(c[1])), true);
eq("a desert has its basins and its clouds", [planetPlan({ kind: "desert" }, 5).clouds > 0, planetPlan({ kind: "desert" }, 5).sea > 0.4], [true, true]);
{ const { knownWorld, recipeOf, presetOf } = await import(at("worlds.mjs")), t = recipeOf(knownWorld("tatooine"));
  eq("Tatooine: dark basin floors under pale uplands, and clouds", [t.c.every((v, k) => v < t.a[k]), t.clouds, presetOf(knownWorld("tatooine")).clouds], [true, true, true]); }
eq("a recipe's colours are the plan's, a little varied", planetPlan({ kind: "desert", a: [0.5, 0.5, 0.5] }, 3).a.every(v => Math.abs(v - 0.5) < 0.06), true);
// Turning: by the shared clock, slower for a long day, not at all when off.
eq("one turn in seconds", [turnSeconds("off", 24), turnSeconds("slow", 24), turnSeconds("faster", 24), turnSeconds("slow", 12), turnSeconds("slow", 500), turnSeconds("slow", 1)], [0, 1500, 360, 750, 4500, 525]);
near("the angle at a moment", [turnAngle(0, 1500), turnAngle(375000, 1500), turnAngle(1500000, 1500), turnAngle(99999, 0, 1.25)], [0, Math.PI / 2, 0, 1.25]);
const M = turnMatrix(0.3, -0.2, 1.1), col = i => M.slice(i * 3, i * 3 + 3), dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
near("a turn keeps lengths and angles", [dot3(col(0), col(0)), dot3(col(1), col(1)), dot3(col(2), col(2)), dot3(col(0), col(1)), dot3(col(0), col(2)), dot3(col(1), col(2))], [1, 1, 1, 0, 0, 0]);
near("no tilt, no turn: the surface as it is seen", turnMatrix(0, 0, 0), [1, 0, 0, 0, 1, 0, 0, 0, 1]);
eq("turning moves the surface", JSON.stringify(turnMatrix(0.3, 0, 0)) !== JSON.stringify(turnMatrix(0.3, 0, 0.5)), true);

// The known worlds: every one has its facts, and they fit the star chart.
const { WORLDS } = await import(at("worlds-data.mjs"));
const { knownWorlds, knownWorld, slugOf, recipeOf, presetOf, chartFacts, worldChoices, archetypeFor, ARCHETYPES } = await import(at("worlds.mjs"));
globalThis.foundry ??= { utils: {} };
const { GALAXY, cleanWorld } = await import(at("galaxy.mjs"));
eq("about a hundred worlds", WORLDS.length > 100, true);
eq("every world has its fields", WORLDS.filter(w => !(w.name && w.slug && Number.isInteger(w.seed) && (w.seed > 0) && Array.isArray(w.climateWords) && Number.isInteger(w.moons) && (w.moons >= 0) && [1, 2, 3].includes(w.suns)
  && (w.day > 0) && (w.year > 0))).map(w => w.name), []);
const EARTH = { gravity: "normal", day: 24, year: 365 };
eq("what the rulebook does not give is as on Earth, and marked", WORLDS.filter(w => w.assumed && (!w.assumed.length || w.assumed.some(k => !(k in EARTH) || (w[k] !== EARTH[k])))).map(w => w.name), []);
eq("the worlds without a block of facts have theirs marked", ["ord-adinorr", "pleida", "secava"].map(s => knownWorld(s).assumed.includes("day") && knownWorld(s).assumed.includes("year") && knownWorld(s).assumed.includes("gravity")), [true, true, true]);
eq("only the worlds no source gives facts for are left with assumed ones", WORLDS.filter(w => w.assumed).map(w => w.slug), ["iego", "ord-adinorr", "pleida", "priva", "secava", "u-one", "wortan"]);
eq("facts found in a second transcription of the books", [knownWorld("alderaan").year, knownWorld("alderaan").moons, knownWorld("corellia").day, knownWorld("dagobah").year, knownWorld("taris").moons, knownWorld("point-nadir").gravity], [364, 1, 25, 341, 1, "normal"]);
eq("a day the owner's index gives is no longer assumed", [knownWorld("kuat").day, knownWorld("kuat").assumed, knownWorld("bakura").day, knownWorld("thyferra").day], [20, undefined, 22.9, 21.3]);
eq("a world only the index names is there, with nothing but defaults", [knownWorld("wortan").name, knownWorld("wortan").assumed, knownWorld("wortan").moons], ["Wortan", ["gravity", "day", "year"], 0]);
eq("a world not said to have moons has none", ["ord-adinorr", "pleida", "priva", "secava", "u-one", "wortan"].map(s => knownWorld(s).moons), [0, 0, 0, 0, 0, 0]);
eq("a world with all its facts has nothing marked", [knownWorld("tatooine").assumed, knownWorld("tatooine").day], [undefined, 23]);
eq("slugs are unique and plain", [new Set(WORLDS.map(w => w.slug)).size, WORLDS.filter(w => !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(w.slug) || (slugOf(w.name) !== w.slug)).map(w => w.name)], [WORLDS.length, []]);
eq("regions, gravity, air and climate are the star chart's own", WORLDS.filter(w => !((w.region === "") || (w.region in GALAXY.regions)) || !GALAXY.gravity.includes(w.gravity) || !GALAXY.atmosphere.includes(w.atmosphere) || !GALAXY.climate.includes(w.climate)).map(w => w.name), []);
eq("nothing but facts and looks", [...new Set(WORLDS.flatMap(w => Object.keys(w)))].sort(), ["assumed", "atmosphere", "climate", "climateWords", "day", "gravity", "look", "moons", "name", "region", "seed", "slug", "suns", "year"]);
eq("looks name archetypes that exist", WORLDS.filter(w => w.look && !(w.look.like in ARCHETYPES)).map(w => w.name), []);
eq("every recipe is a kind the planets know", WORLDS.filter(w => !WORLD_KINDS.includes(recipeOf(w).kind) || (recipeOf(w).parent && !WORLD_KINDS.includes(recipeOf(w).parent.kind))).map(w => w.name), []);
eq("the archetype from the climate words", [archetypeFor(["arid"]), archetypeFor(["temperate", "urban"]), archetypeFor(["volcanic"]), archetypeFor(["temperate", "swamps"]), archetypeFor(["frozen"]), archetypeFor([]), archetypeFor(["toxic", "barren"])], ["desert", "city", "lava", "swamp", "ice", "temperate", "toxic"]);
const tat = knownWorld("tatooine"), cor = knownWorld("coruscant"), end = knownWorld("the-forest-moon-of-endor");
eq("a desert world under twin suns", [recipeOf(tat).kind, tat.suns, presetOf(tat).suns, presetOf(tat).moons, tat.climate, tat.region], ["desert", 2, "2", 3, "arid", "outerRim"]);
eq("a city world lit at night", [recipeOf(cor).kind, recipeOf(cor).lights > 1, presetOf(cor).kind], ["city", true, "city"]);
eq("a forest moon before its giant", [recipeOf(end).kind, recipeOf(end).parent.kind], ["jungle", "gas"]);
eq("a known world keeps its own seed", [presetOf(tat).planetSeed, presetOf(tat).world, presetOf(tat).picture], [tat.seed, "tatooine", ""]);
eq("on the Lone World look the suns are put in view", [presetOf(tat, "planet").sun1x, presetOf(tat, "planet").sun2x, presetOf(tat, "lowOrbit").sun1x, presetOf(tat).sun1x], [9, 17, undefined, undefined]);
eq("a preset speaks the look's own fields", Object.keys(presetOf(tat)).filter(k => !worldFields().some(f => f.key === k)), []);
eq("what the star chart is given", chartFacts(tat), { name: "Tatooine", region: "outerRim", gravity: "normal", atmosphere: "breathable", climate: "arid", known: "tatooine" });
eq("the chart keeps which known world it is", [cleanWorld({ id: "a", ...chartFacts(tat) }).known, cleanWorld({ id: "b", name: "Mine" }).known], ["tatooine", ""]);
const offered = worldChoices({ sceneWorld: { known: "naboo" }, chart: [{ known: "kamino" }, { known: "" }, { known: "naboo" }] });
eq("this scene's world first, then the chart's, then the rest", [offered.slice(0, 3).map(w => [w.slug, w.first]), offered.length], [[["naboo", "scene"], ["kamino", "chart"], [knownWorlds().find(w => !["naboo", "kamino"].includes(w.slug)).slug, ""]], WORLDS.length]);
// What the planet is handed: the known world's recipe while the kind is still its own.
const fieldsOf = { fields: worldFields() }, picked = optionsFor(fieldsOf, presetOf(tat)), handed2 = worldParams(picked, { x: 0, y: 0, radius: 100 }, []);
eq("the recipe, the seed and the day go to the planet", [handed2.kind, handed2.seed, handed2.dayHours, !!handed2.recipe.a, handed2.spin], ["desert", tat.seed, tat.day, true, "slow"]);
eq("another kind chosen by hand drops the recipe", Object.keys(worldParams({ ...picked, kind: "ice" }, { x: 0, y: 0, radius: 100 }, []).recipe), []);
eq("a picture chosen by hand drops it too", Object.keys(worldParams({ ...picked, picture: "a.webp" }, { x: 0, y: 0, radius: 100 }, []).recipe), []);
eq("a seed field: a whole number, 0 when nothing is stored", [optionsFor(fieldsOf, { planetSeed: "42.9" }).planetSeed, optionsFor(fieldsOf, {}).planetSeed, optionsFor(fieldsOf, { planetSeed: -3 }).planetSeed], [42, 0, 0]);

// Photographs behind the looks: which one, and how it is laid over a scene.
const { SKIES, ROCKS, skiesFor, skyChoice, skyPlacement, skyDim } = await import(at("backdrop-skies.mjs"));
const { creditsHTML } = await import(at("backdrop.mjs"));
eq("every picture has its file, its credit, its licence and its source", SKIES.filter(s => !(s.title && s.credit && /^https:/.test(s.licenceUrl) && /^https:/.test(s.source) && fs.existsSync(`${root}/assets/space/${s.file}`) && (s.w > 0) && (s.h > 0))).map(s => s.key), []);
eq("the rocks' shapes too", [fs.existsSync(`${root}/assets/space/${ROCKS.file}`), !!ROCKS.credit, /^https:/.test(ROCKS.source)], [true, true, true]);
const creditsFile = fs.readFileSync(`${root}/assets/space/CREDITS.md`, "utf8");
eq("the credits file names every file with its exact credit", [...SKIES, ROCKS].filter(s => !creditsFile.includes(`\`${s.file}\``) || !creditsFile.includes(s.credit)).map(s => s.file), []);
eq("nothing in the folder goes uncredited", fs.readdirSync(`${root}/assets/space`).filter(f => f !== "CREDITS.md" && ![...SKIES, ROCKS].some(s => s.file === f)), []);
eq("the set is small", fs.readdirSync(`${root}/assets/space`).reduce((n, f) => n + fs.statSync(`${root}/assets/space/${f}`).size, 0) < 8 * 1048576, true);
eq("every picture's name and every suited look exist", [SKIES.filter(s => typeof worded(`SAGA.Backdrop.sky.${s.key}`) !== "string").map(s => s.key), SKIES.flatMap(s => s.suits).filter(k => !backdrops().some(d => d.key === k))], [[], []]);
eq("a look's usual sky is the first that suits it", [skiesFor("emissionNebula").map(s => s.key), skiesFor("deepField")[0].key, skiesFor("comet")], [["carina", "heartAndSoul"], "galacticCentre", []]);
eq("the sky a look gets", [skyChoice("emissionNebula", "heartAndSoul").key, skyChoice("emissionNebula", "").key, skyChoice("emissionNebula", "veil").key, skyChoice("emissionNebula", "code"), skyChoice("emissionNebula", "carina", false), skyChoice("comet", "carina")], ["heartAndSoul", "carina", "carina", null, null, null]);
eq("the dark nebula is drawn by code unless a photograph is asked for", [backdrops().find(d => d.key === "darkNebula").fields[0].initial, Object.keys(backdrops().find(d => d.key === "darkNebula").fields[0].choices)], ["code", ["galacticCentre", "code"]]);
eq("the looks with photographs offer the choice, the photograph first", ["emissionNebula", "reflectionNebula", "supernovaRemnant", "deepField", "galacticRim"].map(k => { const f = backdrops().find(d => d.key === k).fields.find(x => x.key === "sky"); return [f.initial !== "code", "code" in f.choices]; }).flat().every(Boolean), true);
const place = skyPlacement(7, 2048, 992, 4000, 3000), wide = (place.quarter % 2) ? 992 : 2048, tall = (place.quarter % 2) ? 2048 : 992;
eq("the same seed lays it the same way", skyPlacement(7, 2048, 992, 4000, 3000), place);
eq("it covers the scene on every side", [place.x - wide * place.scale / 2 <= 1e-6, place.x + wide * place.scale / 2 >= 4000 - 1e-6, place.y - tall * place.scale / 2 <= 1e-6, place.y + tall * place.scale / 2 >= 3000 - 1e-6], [true, true, true, true]);
eq("and is no larger than it must be", Math.abs(Math.max(4000 / wide, 3000 / tall) - place.scale) < 1e-9, true);
const many = Array.from({ length: 40 }, (_, i) => skyPlacement(i + 1, 2048, 1985, 4000, 3000));
eq("other seeds give other skies: turned, mirrored, moved", [new Set(many.map(p => p.quarter)).size > 1, new Set(many.map(p => p.flipX)).size, new Set(many.map(p => Math.round(p.y))).size > 5], [true, 2, true]);
eq("a wide picture is not stood on end over a wide scene", Array.from({ length: 40 }, (_, i) => skyPlacement(i + 1, 2048, 992, 4000, 3000).quarter % 2).some(Boolean), false);
eq("covered whatever the seed", many.every(p => { const w2 = ((p.quarter % 2) ? 1985 : 2048) * p.scale / 2, h2 = ((p.quarter % 2) ? 2048 : 1985) * p.scale / 2; return p.x - w2 <= 1e-6 && p.x + w2 >= 4000 - 1e-6 && p.y - h2 <= 1e-6 && p.y + h2 >= 3000 - 1e-6; }), true);
eq("half as bright, following the scene's brightness", [skyDim(1), skyDim(0.5), skyDim(1.5), skyDim(2), skyDim(5)], [0.5, 0.25, 0.75, 1, 1]);
globalThis.foundry.utils.escapeHTML ??= s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
const shown = creditsHTML(SKIES, ROCKS);
eq("the credits window names every maker", [...SKIES, ROCKS].filter(s => !shown.includes(s.credit.replace(/&/g, "&amp;"))).map(s => s.file), []);
{ const { skyPlacement } = await import(at("backdrop-skies.mjs"));
  const p0 = skyPlacement(9, 2000, 1000, 4000, 3000), p1 = skyPlacement(9, 2000, 1000, 4000, 3000, { dx: 0, dy: 0, zoom: 100, turn: 0 }), p2 = skyPlacement(9, 2000, 1000, 4000, 3000, { zoom: 200 }), p3 = skyPlacement(9, 2000, 1000, 4000, 3000, { dx: 400, dy: -400, zoom: 150, turn: 1 });
  eq("a photograph nobody moved by hand lies where its seed put it", p1, p0);
  eq("zoomed in by hand it is twice as large", p2.scale, p0.scale * 2);
  const covers = p => { const ew = ((p.quarter % 2) ? 1000 : 2000) * p.scale, eh = ((p.quarter % 2) ? 2000 : 1000) * p.scale; return (p.x - ew / 2 <= 1e-6) && (p.x + ew / 2 >= 4000 - 1e-6) && (p.y - eh / 2 <= 1e-6) && (p.y + eh / 2 >= 3000 - 1e-6); };
  eq("however far it is shifted and however turned, it still covers the map", [covers(p0), covers(p2), covers(p3), p3.quarter === (p0.quarter + 1) % 4], [true, true, true, true]); }
{ const def = { fields: [{ key: "skyX", type: "range", min: -400, max: 400, step: 0.5, initial: 0, hidden: true }, { key: "skyZoom", type: "range", min: 100, max: 400, step: 5, initial: 100, hidden: true }], handles: [{ id: "sky", x: "skyX", y: "skyX", size: "skyZoom", turn: "skyTurn", label: "x" }] };
  eq("a setting made on the map is kept with the look, within its limits", optionsFor(def, { skyX: 12.5, skyZoom: 900 }), { skyX: 12.5, skyZoom: 400 });
  eq("a handle names what the wheel and the key change", [handlesOf(def, optionsFor(def, {}), 100, 100)[0].sizeKey, handlesOf(def, optionsFor(def, {}), 100, 100)[0].turnKey], ["skyZoom", "skyTurn"]); }
let seen = null; registerBackdrop("photoProbe", { label: "x", make(ctx) { seen = ctx.photos; return { view: {} }; } });
makeBackdrop({ kind: "photoProbe" }, { width: 1, height: 1, PIXI: {}, photos: false });
eq("a look is told when photographs are switched off", seen, false);
console.log(`${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
