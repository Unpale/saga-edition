/**
 * The known worlds, and how each becomes a planet drawn by code.
 *
 * The data (worlds-data.mjs) holds each world's facts and, where one was chosen by hand, its look. A look names an archetype
 * (`like`) and changes what it must; a world without one gets its archetype from its climate words. Out of that comes a
 * recipe for `planet` of backdrop-parts.mjs, and a world's own seed makes the same planet wherever the world appears.
 * Nothing here knows about Foundry.
 */
import { WORLDS } from "./worlds-data.mjs";

const h = hex => { const n = parseInt(hex.slice(1), 16); return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };
const pal = (a, b, c, d) => ({ a: h(a), b: h(b), c: h(c), d: h(d) });

/**
 * The archetypes: a kind of coded planet and what is changed of it. Colours a to d mean what the kind makes of them
 * (sea, lowland, dry land, highland for worlds with seas; upland sand, its palest ground, basin floor and regional stain
 * for a desert; dark to light bands for a giant; crust and fire for lava).
 */
export const ARCHETYPES = {
  temperate: { kind: "ocean", ...pal("#1c4c86", "#3a7440", "#86965a", "#a8a088"), sea: 0.55, caps: 1, cloudCover: 0.5, lights: 1 },
  ocean: { kind: "ocean", ...pal("#0f4a86", "#2f7a52", "#9aa87a", "#c0b898"), sea: 0.78, caps: 0.6, cloudCover: 0.5, lights: 0.5 },
  forest: { kind: "jungle", ...pal("#1f4f6a", "#1f4a1c", "#33682a", "#56602e"), sea: 0.42, caps: 0.4, cloudCover: 0.45, lights: 0.4 },
  jungle: { kind: "jungle", ...pal("#1c4f4f", "#1c4a1a", "#2f6a22", "#4a5a2a"), sea: 0.42, caps: 0, cloudCover: 0.55, lights: 0.4 },
  swamp: { kind: "jungle", ...pal("#2c3c30", "#36482a", "#55582f", "#2c3222"), sea: 0.47, caps: 0, cloudCover: 0.7, cloudTint: h("#b4b8a6"), airTint: h("#9ab08a"), lights: 0.2 },
  savanna: { kind: "ocean", ...pal("#24567a", "#66763a", "#a2985a", "#7a6a4a"), sea: 0.44, caps: 0.5, cloudCover: 0.35, lights: 0.6 },
  desert: { kind: "desert", ...pal("#a2703f", "#d2aa72", "#644024", "#86542c"), caps: 0.4, air: true, airTint: h("#e8b888"), cloudCover: 0.15 },
  ice: { kind: "ice", ...pal("#9eb4ca", "#eef3f8", "#3c6c96", "#b8d2e6"), air: true, airTint: h("#a8d0ff"), cloudCover: 0.3 },
  tundra: { kind: "ocean", ...pal("#2a4c6c", "#8a968a", "#c9d2d6", "#eef2f4"), sea: 0.46, caps: 1, cloudCover: 0.45, airTint: h("#9ac4f0"), lights: 0.3 },
  lava: { kind: "lava" },
  city: { kind: "city" },
  industrial: { kind: "city", ...pal("#3a3028", "#62503e", "#1e1814", "#7a5a3a"), lights: 0.9, glowTint: h("#ffa860"), cloudCover: 0.35, cloudTint: h("#8a7c6c"), airTint: h("#c0a080") },
  barren: { kind: "rocky", ...pal("#343230", "#86807a", "#1c1b1a", "#a29c94"), air: false, cloudCover: 0 },
  toxic: { kind: "desert", ...pal("#4c4630", "#6e6644", "#2e2a1e", "#44502e"), caps: 0, air: true, airTint: h("#a8ae6a"), cloudCover: 0.6, cloudTint: h("#8e8a60") },
  gas: { kind: "gas", cloudCover: 0 },
  crystal: { kind: "ice", ...pal("#2c8a8c", "#9ae0dc", "#1c4a5a", "#d0fff8"), air: true, airTint: h("#80f0e0"), cloudCover: 0.2 }
};

/** The archetype a world's climate words ask for. The first that fits, from the most telling word to the least. */
const BY_WORD = [[/urban/, "city"], [/industrial/, "industrial"], [/volcan|superheat|molten/, "lava"], [/toxic|poison|polluted/, "toxic"], [/asteroid|barren|uninhabit|desolate|airless/, "barren"],
  [/swamp|moist|murky/, "swamp"], [/ocean/, "ocean"], [/arctic|frozen|frigid/, "ice"], [/tundra|cool/, "tundra"], [/jungle|tropical/, "jungle"], [/arid|rocky|windy|sinkhole/, "desert"], [/warm/, "savanna"], [/temperate/, "temperate"]];
export function archetypeFor(words = []) {
  const text = words.join(" ");
  return BY_WORD.find(([re]) => re.test(text))?.[1] ?? "temperate";
}

export const slugOf = name => String(name ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** Every known world, A to Z. */
export const knownWorlds = () => WORLDS.slice().sort((a, b) => a.name.localeCompare(b.name));
export const knownWorld = slug => WORLDS.find(w => w.slug === slug) ?? null;

/**
 * A known world's recipe for the coded planet: `kind` and what is changed of it, and beside that `rings` and `parent`
 * (a larger body it is seen against) where it has them. `like` is the archetype it started from.
 */
export function recipeOf(world) {
  if ( !world ) return null;
  const { like = archetypeFor(world.climateWords), sunTints, ...own } = world.look ?? {};
  const base = ARCHETYPES[like] ?? ARCHETYPES.temperate, recipe = { like, ...base, ...own };
  if ( recipe.cloudCover !== undefined ) recipe.clouds = recipe.cloudCover > 0;
  return recipe;
}

const hexOf = rgb => `#${rgb.map(v => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, "0")).join("")}`;
/** The air's colour a kind has when the recipe names none; kept beside the kinds' own in backdrop-parts.mjs. */
const AIR = { rocky: "#8090a0", desert: "#f29e66", ice: "#99ccff", ocean: "#5999ff", jungle: "#73ccbf", gas: "#e6bf8c", city: "#99b3e6", lava: "#ff6b29" };

/** What picking a known world sets in a look that has a world: the settings of `worldFields`, all still adjustable afterwards. */
export function presetOf(world, look = "") {
  const recipe = recipeOf(world);
  if ( !recipe ) return {};
  // On the Lone World look the suns are put where they show on the map, a little before it, so the world is mostly lit.
  const inView = (look === "planet") ? { sun1x: 9, sun1y: 12, sun1z: 14, sun2x: 17, sun2y: 24, sun2z: 14 } : {};
  const tints = world.look?.sunTints ?? [], air = recipe.air ?? !["rocky"].includes(recipe.kind);
  return { world: world.slug, planetSeed: world.seed, picture: "", kind: recipe.kind, air, airTint: recipe.airTint ? hexOf(recipe.airTint) : AIR[recipe.kind],
    clouds: recipe.clouds ?? ["ocean", "jungle", "city", "lava"].includes(recipe.kind), moons: Math.min(4, world.moons ?? 0), rings: !!recipe.rings,
    suns: String(Math.min(2, world.suns ?? 1)), sun1Tint: tints[0] ?? "#fff4e0", sun2Tint: tints[1] ?? "#ffb070", ...inView };
}

/** What a known world fills in on the star chart. */
export function chartFacts(world) {
  return world ? { name: world.name, region: world.region, gravity: world.gravity, atmosphere: world.atmosphere, climate: world.climate, known: world.slug } : {};
}

/**
 * The worlds a scene is offered, the likeliest first: the world the scene is on (when the chart knows it as a known world),
 * then the other known worlds marked on the chart, then every other known world. Each: `{ slug, name, words, first }`.
 */
export function worldChoices({ sceneWorld = null, chart = [] } = {}) {
  const seen = new Set(), out = [];
  const add = (slug, first) => { const w = knownWorld(slug); if ( !w || seen.has(w.slug) ) return; seen.add(w.slug); out.push({ slug: w.slug, name: w.name, region: w.region, climate: w.climate, first }); };
  if ( sceneWorld?.known ) add(sceneWorld.known, "scene");
  for ( const c of chart ) if ( c?.known ) add(c.known, "chart");
  for ( const w of knownWorlds() ) add(w.slug, "");
  return out;
}
