/**
 * Space backdrops: the looks that come with the system, each put together from the pieces in backdrop-parts.mjs.
 * A look is scenery only: nothing here touches a game rule. Every number that shapes a look comes from the scene's seed.
 */
import { Stage, NOISE, stars, cloud, nebula, photoSky, photoObject, sun, planet, rings, swarm, points, flashes, rockAtlas, hardwareAtlas, driftAt, lightFrom, rgbOf, textureSize, turnAngle, rng, seedOf, WORLD_KINDS } from "./backdrop-parts.mjs";
import { knownWorld, recipeOf } from "./worlds.mjs";
import { SKY_FOLDER, ROCKS, skiesFor, skyChoice, skyPlacement, skyDim } from "./backdrop-skies.mjs";

const T = key => `SAGA.Backdrop.${key}`;
const TAU = Math.PI * 2;

/* ---------- A world and its suns, as the GM sets them ---------- */

/** The settings of a look that has a world in it. `d` gives the look's own starting values. */
export function worldFields(d = {}) {
  const world = T("heading.world"), suns = T("heading.suns"), place = { type: "range", min: -300, max: 400, step: 1 };
  return [
    { key: "world", type: "world", label: T("field.world"), initial: "", group: world },
    { key: "picture", type: "image", label: T("field.picture"), initial: "", group: world },
    { key: "kind", type: "choice", label: T("field.kind"), initial: d.kind ?? "ocean", choices: Object.fromEntries(WORLD_KINDS.map(k => [k, T(`kind.${k}`)])), group: world, when: { key: "picture", is: "" } },
    { key: "planetSeed", type: "seed", label: T("field.planetSeed"), initial: 0, group: world, when: { key: "picture", is: "" } },
    { key: "spin", type: "choice", label: T("field.spin"), initial: d.spin ?? "slow", choices: { off: T("spin.off"), slow: T("spin.slow"), faster: T("spin.faster") }, group: world, when: { key: "picture", is: "" } },
    { key: "size", type: "range", min: 2, max: 600, step: 1, label: T("field.size"), initial: d.size ?? 45, group: world },
    { key: "x", ...place, label: T("field.x"), initial: d.x ?? 60, group: world },
    { key: "y", ...place, label: T("field.y"), initial: d.y ?? 55, group: world },
    { key: "air", type: "bool", label: T("field.air"), initial: d.air ?? true, group: world },
    { key: "airTint", type: "tint", label: T("field.airTint"), initial: d.airTint ?? "#6aa8ff", group: world, when: { key: "air", is: true } },
    { key: "clouds", type: "bool", label: T("field.clouds"), initial: d.clouds ?? true, group: world },
    { key: "rings", type: "bool", label: T("field.rings"), initial: d.rings ?? false, group: world },
    { key: "moons", type: "range", min: 0, max: 4, step: 1, label: T("field.moons"), initial: d.moons ?? 0, group: world },
    { key: "suns", type: "choice", label: T("field.suns"), initial: String(d.suns ?? 1), choices: { 1: T("suns.one"), 2: T("suns.two") }, group: suns },
    { key: "sun1x", ...place, label: T("field.sun1x"), initial: d.sun1x ?? -20, group: suns },
    { key: "sun1y", ...place, label: T("field.sun1y"), initial: d.sun1y ?? 10, group: suns },
    { key: "sun1z", type: "range", min: -100, max: 100, step: 1, label: T("field.sun1z"), initial: d.sun1z ?? 20, group: suns },
    { key: "sun1Tint", type: "tint", label: T("field.sun1Tint"), initial: d.sun1Tint ?? "#fff4e0", group: suns },
    { key: "sun2x", ...place, label: T("field.sun2x"), initial: d.sun2x ?? 120, group: suns, when: { key: "suns", is: 2 } },
    { key: "sun2y", ...place, label: T("field.sun2y"), initial: d.sun2y ?? 20, group: suns, when: { key: "suns", is: 2 } },
    { key: "sun2z", type: "range", min: -100, max: 100, step: 1, label: T("field.sun2z"), initial: d.sun2z ?? 0, group: suns, when: { key: "suns", is: 2 } },
    { key: "sun2Tint", type: "tint", label: T("field.sun2Tint"), initial: d.sun2Tint ?? "#ff9a5c", group: suns, when: { key: "suns", is: 2 } }
  ];
}

/** What of such a look can be dragged into place on the map: the world, and each sun it has. */
export function worldHandles() {
  return [{ id: "world", x: "x", y: "y", size: "size", label: T("handle.world") }, { id: "sun1", x: "sun1x", y: "sun1y", label: T("handle.sun1") },
    { id: "sun2", x: "sun2x", y: "sun2y", label: T("handle.sun2"), when: { key: "suns", is: 2 } }];
}

/** Where the world and the suns stand in pixels, and how each sun's light falls on the world. */
export function worldOf(o, width, height) {
  const world = { x: width * o.x / 100, y: height * o.y / 100, radius: Math.max(4, height * o.size / 200) };
  const reach = Math.hypot(width, height);
  const suns = [1, 2].slice(0, Number(o.suns) === 2 ? 2 : 1).map(i => {
    const s = { x: width * o[`sun${i}x`] / 100, y: height * o[`sun${i}y`] / 100, depth: o[`sun${i}z`] / 100, tint: rgbOf(o[`sun${i}Tint`], [1, 0.96, 0.88]) };
    s.dir = lightFrom(world, s, reach);
    return s;
  });
  return { world, suns, reach };
}

/** The suns as they are seen: a glare where each stands, unless it is behind whoever is looking. */
function addSuns(stage, suns, { radius = stage.short * 0.012, power = 1 } = {}) {
  suns.forEach((s, i) => {
    if ( s.depth > 0.6 ) return;
    const far = Math.max(-s.x, s.x - stage.width, -s.y, s.y - stage.height);
    if ( far > radius * 16 ) return;
    stage.add(sun(stage, { radius: radius * (i ? 0.8 : 1), tint: s.tint, power }), s);
  });
}

/**
 * What `planet` is handed for the world of a look, out of the look's settings. A known world brings its recipe (as long as
 * the kind is still the recipe's own), its seed and the length of its day; `also` holds its rings and the body it is seen against.
 */
export function worldParams(o, world, suns) {
  const known = knownWorld(o.world), recipe = (known && !o.picture) ? recipeOf(known) : null, same = !!recipe && (recipe.kind === o.kind);
  const { rings: ringed = null, parent = null, like, clouds, air, airTint, cloudCover, ...own } = same ? recipe : {};
  return { ...world, picture: o.picture, kind: o.kind, recipe: own, seed: Number(o.planetSeed) || null, air: o.air, airTint: rgbOf(o.airTint, [0.45, 0.65, 1]),
    clouds: o.clouds ? (cloudCover || true) : 0, spin: o.spin ?? "slow", dayHours: known?.day ?? 24, suns, also: { rings: ringed, parent } };
}

/** The moons of a world: small bodies going slowly round it on a tipped path, behind it for half of the way. */
function addMoons(stage, system, at, count, { seed, suns, spin }) {
  const r = rng(seed, "moons"), reach = Math.min(at.radius, stage.short * 0.22), lie = r.range(-0.5, 0.5), moons = [];
  for ( let i = 0; i < count; i++ ) {
    const far = at.radius + reach * (0.7 + 0.75 * i + r.range(0, 0.4)), size = Math.max(3, reach * r.range(0.045, 0.11));
    const mesh = planet(stage, { x: at.x, y: at.y, radius: size, kind: r.chance(0.25) ? "ice" : "rocky", seed: seed * 31 + i + 1, suns, spin: "off", ambient: 0.01 });
    moons.push({ mesh, far, start: r.range(0, Math.PI * 2), seconds: (spin === "off") ? 0 : (spin === "faster" ? 240 : 900) * (1 + i * 0.8) * r.range(0.8, 1.3) });
    system.addChild(mesh);
  }
  const clock = () => globalThis.game?.time?.serverTime ?? Date.now(), c = Math.cos(lie), s = Math.sin(lie);
  return () => { const now = clock(); for ( const m of moons ) {
    const a = turnAngle(now, m.seconds, m.start), px = Math.cos(a) * m.far, py = Math.sin(a) * m.far * 0.3;
    m.mesh.position.set(at.x + px * c - py * s, at.y + px * s + py * c);
    m.mesh.zIndex = Math.sin(a) < 0 ? -1 : 1;
  } };
}

function addWorld(stage, o, more = {}) {
  const { world, suns, reach } = worldOf(o, stage.width, stage.height);
  if ( !more.noSuns ) addSuns(stage, suns, more.sun);
  const params = { ...worldParams(o, world, suns), ...more.planet }, also = params.also ?? {};
  params.seed ??= seedOf(stage.seed, "planet");       // a scene from before planets had seeds of their own
  // The larger body a moon is seen against stands behind everything else of the world.
  if ( also.parent && !o.picture ) {
    const { size = 4, dx = 3, dy = -2, kind, ...recipe } = also.parent, at = { x: world.x + dx * world.radius, y: world.y + dy * world.radius };
    stage.add(planet(stage, { ...at, radius: world.radius * size, kind, recipe, seed: params.seed + 7, spin: params.spin, suns: suns.map(s => ({ ...s, dir: lightFrom(at, s, reach) })), airThick: 0.02 }));
  }
  const ringed = o.rings ? rings(stage, { ...world, ...(also.rings ?? {}), suns, seed: params.seed }) : null;
  if ( ringed ) stage.add(ringed.back);
  const system = new stage.PIXI.Container(); system.sortableChildren = true;
  if ( also.parent && !o.picture ) params.airThick = Math.min(params.airThick ?? 0.06, 0.03);   // seen against a bright body, its air must not ring it
  const mesh = planet(stage, params);
  system.addChild(mesh);
  const orbit = (Number(o.moons) > 0) ? addMoons(stage, system, world, Math.min(4, Number(o.moons)), { seed: params.seed, suns, spin: params.spin }) : null;
  orbit?.();
  stage.add({ view: system, tick: () => { for ( const c of system.children ) c.tick?.(); orbit?.(); } });
  if ( ringed ) stage.add(ringed.front);
  stage.pieces.world = { x: world.x, y: world.y, radius: world.radius };
  suns.forEach((s, i) => { stage.pieces[`sun${i + 1}`] = { x: s.x, y: s.y, radius: stage.short * 0.035 }; });
  return { world, suns, mesh };
}

/* ---------- A photograph behind a look ---------- */

/** A setting kept with the look but changed on the map, not in the Backdrop tab. */
const byHand = (key, min, max, step, initial) => ({ key, type: "range", min, max, step, initial, hidden: true, label: "" });
/** What the GM may change of a photograph by hand: where it lies, how far it is zoomed in, its quarter turns. */
export const skyByHand = () => [byHand("skyX", -400, 400, 0.5, 0), byHand("skyY", -400, 400, 0.5, 0), byHand("skyZoom", 100, 400, 5, 100), byHand("skyTurn", 0, 3, 1, 0)];
export const skyHandles = () => [{ id: "sky", x: "skyX", y: "skyY", size: "skyZoom", turn: "skyTurn", label: T("handle.sky") }];
/** And of the far thing of the Galactic Rim: where it is, its size in hundredths, its turn in degrees. */
export const farByHand = () => [byHand("farX", -150, 150, 0.5, 0), byHand("farY", -150, 150, 0.5, 0), byHand("farSize", 30, 400, 5, 100), byHand("farTurn", 0, 345, 15, 0)];
export const farHandles = () => [{ id: "far", x: "farX", y: "farY", size: "farSize", turn: "farTurn", label: T("handle.far") }];

/** The setting "Sky" of a look that has photographs: one of them, or drawn by code. */
export function skyField(look, first = null) {
  const mine = skiesFor(look);
  return { key: "sky", type: "choice", label: T("field.sky"), initial: first ?? mine[0]?.key ?? "code", choices: { ...Object.fromEntries(mine.map(s => [s.key, T(`sky.${s.key}`)])), code: T("sky.code") } };
}

/** Put the look's photograph on the stage as its farthest layer, with our own stars adding their light over it. Null: the look draws its sky itself. */
function farSky(stage, look, starry = {}) {
  const sky = skyChoice(look, stage.options.sky, stage.photos);
  if ( !sky || sky.object ) return null;
  stage.add(photoSky(stage, { src: `${SKY_FOLDER}/${sky.file}`, placement: skyPlacement(seedOf(stage.seed, "sky"), sky.w, sky.h, stage.width, stage.height, { dx: stage.options.skyX, dy: stage.options.skyY, zoom: stage.options.skyZoom, turn: stage.options.skyTurn }), w: sky.w, h: sky.h, dim: Math.min(1, 0.5 * (sky.level ?? 1)) }));
  // The plate has no stars of its own left: the sky's sharp things are ours, at every zoom.
  stage.add(stars(stage, { over: true, density: sky.stars ?? 0.3, bright: 0.95, hero: 1.2, ...starry }));
  // How far the photograph can still be shifted each way before its edge would show, in hundredths of the map.
  const o = stage.options, rest = skyPlacement(seedOf(stage.seed, "sky"), sky.w, sky.h, stage.width, stage.height, { zoom: o.skyZoom, turn: o.skyTurn });
  const ew = ((rest.quarter % 2) ? sky.h : sky.w) * rest.scale, eh = ((rest.quarter % 2) ? sky.w : sky.h) * rest.scale;
  stage.pieces.sky = { x: stage.width / 2, y: stage.height / 2, radius: Infinity,
    room: { x: [(stage.width - ew / 2 - rest.x) / stage.width * 100, (ew / 2 - rest.x) / stage.width * 100], y: [(stage.height - eh / 2 - rest.y) / stage.height * 100, (eh / 2 - rest.y) / stage.height * 100] } };
  return sky;
}

/** The rocks of a look: real shapes where photographs are used, else the ones drawn here. */
const rocksOf = (stage, more = {}) => rockAtlas(stage, { shapes: `${SKY_FOLDER}/${ROCKS.file}`, ...more });
const cluster = (stage, r, at, n, spread, tint) => { for ( let i = 0; i < n; i++ ) stage.add(sun(stage, { radius: r.range(2.2, 5.5), tint, power: r.range(0.5, 1), reach: 22 }), { x: at.x + stage.short * r.range(-spread, spread), y: at.y + stage.short * r.range(-spread, spread) }); };

/* ---------- Pieces only one or two looks need ---------- */

const GALAXY = `${NOISE}
varying vec2 vUv; uniform float uTilt, uTwist, uSeed; uniform vec3 uCore, uArm;
void main(){
  vec2 p = vUv * 2.0 - 1.0, q = vec2(p.x, p.y / uTilt); float r = length(q), a = atan(q.y, q.x);
  float arm = pow(0.5 + 0.5 * cos(2.0 * (a - uTwist * log(r + 0.04))), 2.2);
  float clump = 0.55 + 0.9 * (fbm3(q * 7.0 + uSeed) * 0.5 + 0.5);
  float disc = exp(-r * 4.2) * (0.22 + 1.25 * arm * clump);
  disc *= 1.0 - 0.6 * smoothstep(0.5, 0.9, ridged(q * 5.0 + uSeed));
  float core = exp(-r * r * 70.0) * 1.1 + exp(-r * 13.0) * 0.5;
  vec3 col = (uCore * core + uArm * disc) * smoothstep(1.0, 0.55, length(p));
  gl_FragColor = vec4(col + grain(gl_FragCoord.xy) * step(0.004, col.g), 0.0);
}`;

/** A spiral galaxy far away: a smudge with a bright middle and two arms. */
function galaxy(stage, { size = 300, tilt = 0.45, angle = 0, power = 1, salt = "galaxy" } = {}) {
  const r = stage.rand(salt), res = Math.min(512, Math.max(64, Math.round(size)));
  const texture = stage.bake(GALAXY, { uTilt: tilt, uTwist: r.range(2.4, 3.4) * r.sign(), uSeed: r.range(0, 90), uCore: [1.0 * power, 0.92 * power, 0.78 * power], uArm: [0.5 * power, 0.62 * power, 0.95 * power] }, res, res, { gain: true });
  const sprite = new stage.PIXI.Sprite(texture);
  sprite.anchor.set(0.5); sprite.width = sprite.height = size; sprite.rotation = angle;
  return sprite;
}

const PILLARS = `${NOISE}
varying vec2 vUv; uniform vec2 uAspect, uSeed, uUp; uniform vec4 uCol[6]; uniform vec3 uRim, uBody;
void main(){
  vec2 p = vUv * uAspect; float dens = 0.0, rim = 0.0;
  vec2 side = vec2(-uUp.y, uUp.x);
  for ( int i = 0; i < 6; i++ ) {
    vec4 c = uCol[i]; if ( c.w <= 0.0 ) continue;
    vec2 v = rot((hash21(c.xy) - 0.5) * 0.7) * (p - c.xy); float up = dot(v, uUp), across = dot(v, side);
    float t = up / c.z;                                 /* 0 at the foot, 1 at the head */
    float sway = 1.6 * c.w * fbm3(vec2(up * 1.3, c.x * 9.0) + uSeed);
    float wide = c.w * (1.5 - 0.8 * smoothstep(0.0, 1.0, t)) * (1.0 + 0.7 * fbm3(vec2(up * 2.6, c.y * 7.0) + uSeed));
    float neck = c.z - wide;                            /* where the round head begins */
    float d = (up < neck ? abs(across - sway) : length(vec2(across - sway, up - neck))) / wide;
    d += 0.55 * fbm(v * 4.0 + uSeed) + 0.16 * fbm(v * 15.0 + uSeed);
    dens = max(dens, 1.0 - smoothstep(0.72, 1.0, d));
    /* the skin of the head, lit from outside by the stars the gas hides */
    rim = max(rim, smoothstep(0.5, 0.9, d) * (1.0 - smoothstep(0.9, 1.02, d)) * smoothstep(0.6, 1.0, t));
  }
  /* the bank of dust they rise from */
  float foot = dot(p - vec2(0.0, uAspect.y), uUp);
  dens = max(dens, 1.0 - smoothstep(0.02, 0.2, foot + 0.2 * fbm(p * 3.0 + uSeed) + 0.06 * fbm(p * 11.0 + uSeed)));
  float body = dens * (0.85 + 0.15 * (fbm(p * 6.0 + uSeed) * 0.5 + 0.5));
  vec3 col = uBody * body * (0.4 + 0.6 * (fbm(p * 5.0 + uSeed + 3.0) * 0.5 + 0.5)) + uRim * rim * (0.35 + 0.65 * (fbm3(p * 11.0 + uSeed) * 0.5 + 0.5));
  gl_FragColor = vec4(col + grain(gl_FragCoord.xy) * step(0.003, dens + rim), clamp(body * 1.1, 0.0, 0.97));
}`;

const LENS = `${NOISE}
varying vec2 vUv; uniform sampler2D uBack; uniform float uTime, uRs, uTilt, uSpin; uniform vec3 uHot, uWarm;
float streaks(vec2 q, float rd){ float a = atan(q.y, q.x); return 0.55 + 0.45 * gnoise(vec2(rd * 5.0, a * 1.5 + uSpin * uTime * 0.2 / (rd * sqrt(rd) + 0.05))) + 0.22 * gnoise(vec2(rd * 13.0, a * 3.0 + uSpin * uTime * 0.31 / (rd * sqrt(rd) + 0.05))); }
vec3 heat(float k){ return mix(uWarm, uHot, clamp(k, 0.0, 1.0)); }
void main(){
  vec2 p = vUv * 2.0 - 1.0; float r = length(p); vec2 dir = p / max(r, 1e-4);
  float window = smoothstep(1.0, 0.5, r);
  vec2 src = p - dir * (uRs * uRs * 2.6 / max(r, 1e-3)) * window;
  vec3 back = texture2D(uBack, src * 0.5 + 0.5).rgb * (1.0 + 0.8 * exp(-pow((r - uRs * 1.62) / (uRs * 0.5), 2.0)));
  float hole = smoothstep(uRs * 0.96, uRs * 1.02, r);
  vec2 pr = rot(-uTilt) * p;
  /* the disc seen nearly edge on: the near half crosses in front of the hole */
  vec2 q = vec2(pr.x, pr.y / 0.16); float rd = length(q);
  float band = smoothstep(uRs * 1.5, uRs * 1.9, rd) * (1.0 - smoothstep(uRs * 3.4, uRs * 5.2, rd));
  float toward = 1.0 + 0.75 * q.x / max(rd, 1e-3);                      /* the side turning towards us is brighter */
  float disc = band * streaks(q, rd / uRs) * toward * (pr.y > 0.0 || r > uRs * 1.02 ? 1.0 : 0.0);
  vec3 dcol = heat(1.0 - (rd - uRs * 1.5) / (uRs * 3.0)) * disc;
  /* the far half, lifted over the top and tucked under by the hole's pull */
  float lift = exp(-pow((r - uRs * 1.38) / (uRs * 0.20), 2.0));
  float over = lift * (0.55 + 0.45 * streaks(p * 2.0, r / uRs)) * (pr.y < 0.0 ? 1.0 : 0.42) * (1.0 + 0.6 * pr.x / max(r, 1e-3));
  float ring = exp(-pow((r - uRs * 1.035) / (uRs * 0.022), 2.0));
  vec3 col = back * hole * (1.0 - 0.8 * min(1.0, disc)) + dcol * 1.15 + heat(0.8) * over * 0.9 + vec3(1.0, 0.93, 0.8) * ring * 0.8;
  float glow = exp(-r / (uRs * 2.6)) * 0.10 * hole;
  col += uWarm * glow;
  gl_FragColor = vec4(col + grain(gl_FragCoord.xy), 1.0) * smoothstep(1.0, 0.82, r);
}`;

const BEAM = `${NOISE}
varying vec2 vUv; uniform vec2 uSize, uAt; uniform float uTime, uRate, uLean, uReach; uniform vec3 uTint;
void main(){
  vec2 v = vUv * uSize - uAt; float th = uTime * uRate;
  vec3 b = vec3(cos(th), sin(th) * cos(uLean), sin(th) * sin(uLean));
  float flat_ = length(b.xy); vec2 d = b.xy / max(flat_, 1e-3);
  float I = 0.0;
  for ( int s = 0; s < 2; s++ ) {
    float sgn = s == 0 ? 1.0 : -1.0, along = dot(v, d) * sgn, off = abs(v.x * d.y - v.y * d.x);
    if ( along <= 0.0 ) continue;
    float len = uReach * flat_, wide = 5.0 + along * 0.035 / max(flat_, 0.25);
    float near = 1.0 + 0.8 * b.z * sgn;                     /* the beam swinging towards us is the brighter one */
    I += exp(-off * off / (wide * wide)) * exp(-along / max(len, 1.0) * 2.4) * near * (0.3 + 0.7 * flat_) * smoothstep(0.0, 30.0, along);
  }
  vec3 col = uTint * I * 0.5;
  gl_FragColor = vec4(col + grain(gl_FragCoord.xy) * step(0.002, I), 0.0);
}`;

const COMET = `${NOISE}
varying vec2 vUv; uniform float uTime, uCurve; uniform vec3 uGas, uDust;
void main(){
  vec2 p = vec2((vUv.x - 0.1) / 0.9, (vUv.y - 0.5) * 2.0 / 0.9 * 0.5); float r = length(p * vec2(1.0, 1.0));
  float head = exp(-r * 150.0) * 1.6 + exp(-r * 34.0) * 0.55 + exp(-r * 9.0) * 0.10;
  float x = max(p.x, 0.0), gate = smoothstep(-0.004, 0.02, p.x), end = 1.0 - smoothstep(0.75, 1.0, x);
  float wi = 0.006 + 0.045 * x;
  float ion = exp(-pow(p.y / wi, 2.0)) * exp(-x * 2.6) * (0.55 + 0.45 * gnoise(vec2(p.y / wi * 1.6, x * 9.0 - uTime * 0.35)));
  float wd = 0.012 + 0.17 * x, mid = uCurve * x * x * 0.55;
  float dust = exp(-pow((p.y - mid) / wd, 2.0)) * exp(-x * 3.4) * (0.7 + 0.3 * gnoise(vec2((p.y - mid) / wd * 2.0, x * 5.0 - uTime * 0.12)));
  vec3 col = vec3(0.85, 1.0, 0.92) * head + (uGas * ion * 0.55 + uDust * dust * 0.5) * gate * end;
  col *= smoothstep(0.0, 0.08, vUv.x) * smoothstep(0.0, 0.1, vUv.y) * smoothstep(1.0, 0.9, vUv.y);
  gl_FragColor = vec4(col + grain(gl_FragCoord.xy) * step(0.003, col.g), 0.0);
}`;

const ENTRY = `${NOISE}
varying vec2 vUv; uniform sampler2D uSkin; uniform vec2 uSize, uDir; uniform float uTime; uniform vec3 uSky, uHaze, uGlow;
void main(){
  vec2 px = vUv * uSize, side = vec2(-uDir.y, uDir.x); float S = min(uSize.x, uSize.y);
  float along = dot(px, uDir), across = dot(px, side);
  /* the cloud deck far below, racing past; two layers at two speeds */
  vec2 g = vec2(along, across) / S;
  float low = texture2D(uSkin, g * vec2(0.55, 0.8) + vec2(uTime * 0.020, 0.0)).r;
  float high = texture2D(uSkin, g * vec2(0.9, 1.5) + vec2(uTime * 0.055, 0.31)).r;
  float deck = smoothstep(0.42, 0.8, low * 0.75 + high * 0.35);
  float wisps = smoothstep(0.55, 0.9, high) * 0.5;
  vec2 c = vUv - 0.5; float rim = dot(c, c) * 2.0;
  vec3 col = mix(uSky, uHaze, clamp(deck * 0.85 + wisps * 0.3, 0.0, 1.0));
  col *= 1.0 - 0.35 * smoothstep(0.3, 0.7, low) * (1.0 - deck);
  /* the fire of the air against the hull: streaks torn along the fall, thickest at the edges of sight */
  float s1 = gnoise(vec2(along * 0.0022 - uTime * 2.6, across * 0.021));
  float s2 = gnoise(vec2(along * 0.0045 - uTime * 4.1, across * 0.052 + 7.0));
  float streak = pow(smoothstep(0.25, 0.9, s1 * 0.6 + s2 * 0.5 + 0.25), 2.0);
  float heat = smoothstep(0.12, 0.95, rim + 0.25 * gnoise(vec2(across * 0.004, uTime * 0.6)));
  col += uGlow * (streak * (0.10 + 0.9 * heat) * 0.55 + heat * heat * 0.22);
  gl_FragColor = vec4(col + grain(gl_FragCoord.xy), 1.0);
}`;

const STAR_FACE = `${NOISE}
varying vec2 vUv; uniform sampler2D uSkin; uniform vec2 uSize, uCentre; uniform float uTime, uR; uniform vec4 uFlare; uniform vec3 uLoops[3];
vec3 fire(float k){ return k < 0.5 ? mix(vec3(0.55, 0.09, 0.01), vec3(1.0, 0.45, 0.06), k * 2.0) : mix(vec3(1.0, 0.45, 0.06), vec3(1.0, 0.93, 0.7), k * 2.0 - 1.0); }
void main(){
  vec2 v = (vUv * uSize - uCentre) / uR; float r = length(v), a = atan(v.y, v.x);
  vec3 col = vec3(0.0); float alpha = 0.0;
  if ( r < 1.0 ) {
    float z = sqrt(1.0 - r * r);
    vec2 s = v / (0.55 + 0.45 * z) * 3.0;                         /* the face bulges towards us */
    float g1 = texture2D(uSkin, s + vec2(uTime * 0.004, 0.0)).r, g2 = texture2D(uSkin, s * 2.7 - vec2(0.0, uTime * 0.006)).r;
    float cells = 1.0 - abs(texture2D(uSkin, s * 2.3 + vec2(g1, g2) * 0.2 + uTime * 0.002).r * 2.0 - 1.0);
    float spot = smoothstep(0.80, 0.9, g1 * 0.8 + g2 * 0.3);
    float k = (0.52 + 0.30 * cells + 0.22 * (g2 - 0.5)) * (0.42 + 0.58 * pow(z, 0.55)) * (1.0 - 0.75 * spot);
    col = fire(clamp(k, 0.0, 1.0)) * (0.55 + 0.75 * k);
    alpha = smoothstep(1.0, 0.996, r);
  }
  float h = max(r - 1.0, 0.0);
  float rays = 0.55 + 0.45 * gnoise(vec2(a * 9.0, uTime * 0.03)) + 0.3 * gnoise(vec2(a * 31.0 + 5.0, h * 6.0 - uTime * 0.05));
  vec3 corona = vec3(1.0, 0.55, 0.18) * (0.75 * exp(-h * 26.0) + 0.22 * exp(-h * 5.0) * rays + 0.05 * exp(-h * 1.3));
  /* loops of fire standing on the edge */
  for ( int i = 0; i < 3; i++ ) {
    vec3 L = uLoops[i]; vec2 foot = vec2(cos(L.x), sin(L.x)); vec2 mid = foot * (1.0 + L.y * 0.2);
    vec2 d = v - mid; d = vec2(dot(d, foot), dot(d, vec2(-foot.y, foot.x)));
    float around = atan(d.y, d.x), e = abs(length(d / vec2(L.y, L.z)) - 1.0 + 0.22 * gnoise(vec2(around * 1.3, L.x * 5.0 + uTime * 0.05)));
    float thick = 0.26 + 0.08 * gnoise(vec2(around * 1.5, uTime * 0.15 + L.x));
    float strands = 0.7 + 0.3 * gnoise(vec2(around * 1.7 - uTime * 0.2, L.x * 9.0));
    corona += vec3(1.0, 0.40, 0.10) * (exp(-pow(e / thick, 2.0)) * strands * 0.34 + 0.08 * exp(-e * 2.0)) * step(1.0, r) * smoothstep(0.0, 0.015, h);
  }
  /* the flare: a burst on the edge, then a front of light crossing the map */
  vec2 at = vec2(cos(uFlare.x), sin(uFlare.x)); float t = uFlare.y, dist = length(v - at);
  float burst = exp(-dist * dist / (0.012 + 0.05 * min(t, 2.0))) * exp(-t * 0.45) * smoothstep(0.0, 0.35, t) * 2.2;
  float front = exp(-pow((dist - t * 0.22) / (0.05 + 0.03 * t), 2.0)) * exp(-t * 0.16) * smoothstep(0.0, 1.0, t) * 0.16 * smoothstep(-0.1, 0.3, dot(v - at * 0.9, at));
  vec3 add = corona * (1.0 - alpha) + vec3(1.0, 0.8, 0.5) * (burst + front) * uFlare.w;
  gl_FragColor = vec4(col * alpha + add + grain(gl_FragCoord.xy), alpha);
}`;

/** A jagged bolt from a point, as lines. */
function bolt(g, r, x, y, length, angle, width = 2.5) {
  let px = x, py = y, a = angle; const steps = 9 + r.int(6), step = length / steps;
  g.lineStyle({ width, color: 0xdfe8ff, alpha: 0.95 });
  g.moveTo(px, py);
  for ( let i = 0; i < steps; i++ ) {
    a += r.range(-0.7, 0.7); a = angle + (a - angle) * 0.75;
    px += Math.cos(a) * step; py += Math.sin(a) * step;
    g.lineTo(px, py);
    if ( (width > 1.4) && r.chance(0.22) ) { bolt(g, r, px, py, length * r.range(0.2, 0.4), a + r.range(0.5, 1.1) * r.sign(), width * 0.5); g.lineStyle({ width, color: 0xdfe8ff, alpha: 0.95 }); g.moveTo(px, py); }
  }
}

/* ---------- Parts lists for hardware ---------- */

function hulkParts(r) {
  const long = r.range(0.62, 0.86), wide = r.range(0.11, 0.2), parts = [];
  parts.push({ kind: "taper", x: 0, y: 0, w: long, h: wide, taper: r.range(0.25, 0.7), height: 0.16, round: false });
  parts.push({ kind: "box", x: -long * 0.72, y: 0, w: long * 0.2, h: wide * r.range(1.1, 1.5), height: 0.2 });
  parts.push({ kind: "box", x: -long * r.range(0.25, 0.45), y: 0, w: long * 0.16, h: wide * 0.5, height: 0.3 });
  if ( r.chance(0.7) ) for ( const s of [-1, 1] ) parts.push({ kind: "box", x: -long * 0.35, y: s * wide * 1.35, w: long * 0.3, h: wide * 0.3, height: 0.11, round: true });
  if ( r.chance(0.6) ) parts.push({ kind: "oval", x: long * r.range(0, 0.3), y: 0, w: wide * 0.5, h: wide * 0.5, height: 0.24 });
  for ( let i = 0; i < 3; i++ ) parts.push({ kind: "box", x: -long * 0.95, y: (i - 1) * wide * 0.8, w: long * 0.06, h: wide * 0.22, height: 0.14, round: true, dark: true });
  for ( let i = 0; i < 4; i++ ) parts.push({ kind: "box", x: r.range(-long * 0.6, long * 0.5), y: r.range(-wide, wide) * 0.7, w: r.range(0.02, 0.07), h: r.range(0.015, 0.04), height: r.range(0.18, 0.26) });
  return parts;
}

function ringStationParts(r) {
  const parts = [{ kind: "ring", x: 0, y: 0, w: 0.72, h: 0.07, height: 0.2 }, { kind: "ring", x: 0, y: 0, w: 0.44, h: 0.025, height: 0.12 }, { kind: "oval", x: 0, y: 0, w: 0.2, h: 0.2, height: 0.34 }];
  const spokes = 3 + r.int(3);
  for ( let i = 0; i < spokes; i++ ) { const a = i * Math.PI / spokes; parts.push({ kind: "box", x: 0, y: 0, angle: a, w: 0.7, h: 0.022, height: 0.1, round: true }); }
  for ( let i = 0; i < 6; i++ ) { const a = r.range(0, TAU); parts.push({ kind: "box", x: Math.cos(a) * 0.72, y: Math.sin(a) * 0.72, angle: a, w: 0.09, h: 0.1, height: 0.26 }); }
  parts.push({ kind: "oval", x: 0, y: 0, w: 0.07, h: 0.07, height: 0.4, dark: true });
  return parts;
}

function dockParts(r) {
  const parts = [{ kind: "box", x: 0, y: -0.52, w: 0.92, h: 0.045, height: 0.2 }, { kind: "box", x: 0, y: 0.52, w: 0.92, h: 0.045, height: 0.2 }];
  for ( let i = 0; i < 7; i++ ) { const x = -0.84 + i * 0.28; parts.push({ kind: "box", x, y: 0, w: 0.018, h: 0.52, height: 0.24 }); }
  parts.push({ kind: "taper", x: -0.08, y: 0, w: 0.7, h: 0.22, taper: 0.4, height: 0.15 });
  parts.push({ kind: "box", x: -0.5, y: 0, w: 0.12, h: 0.1, height: 0.22 });
  for ( const s of [-1, 1] ) parts.push({ kind: "box", x: -0.66, y: s * 0.16, w: 0.1, h: 0.05, height: 0.12, round: true, dark: true });
  for ( let i = 0; i < 5; i++ ) parts.push({ kind: "oval", x: r.range(-0.8, 0.8), y: r.sign() * 0.66, w: 0.07, h: 0.07, height: 0.2 });
  return parts;
}

function freighterParts(r) {
  const parts = [{ kind: "box", x: 0, y: 0, w: 0.8, h: 0.1, height: 0.14, round: true }, { kind: "taper", x: 0.72, y: 0, w: 0.2, h: 0.2, taper: 0.4, height: 0.2 }, { kind: "box", x: -0.8, y: 0, w: 0.1, h: 0.24, height: 0.18 }];
  for ( let i = 0; i < 5; i++ ) for ( const s of [-1, 1] ) parts.push({ kind: "box", x: -0.55 + i * 0.25, y: s * 0.2, w: 0.1, h: 0.085, height: r.range(0.1, 0.16) });
  return parts;
}

function mineParts() {
  const parts = [{ kind: "oval", x: 0, y: 0, w: 0.5, h: 0.5, height: 0.5 }];
  for ( let i = 0; i < 4; i++ ) parts.push({ kind: "box", x: 0, y: 0, angle: i * Math.PI / 4, w: 0.92, h: 0.05, height: 0.12, round: true });
  parts.push({ kind: "oval", x: 0, y: 0, w: 0.16, h: 0.16, height: 0.62, dark: true });
  return parts;
}

/* ---------- The looks ---------- */

const greyRock = r => { const v = r.range(0.32, 0.62), warm = r.range(-0.04, 0.06); return [v + warm, v, v - warm]; };

/** A field of rocks at three depths, all adrift the same way. */
function rockField(stage, atlas, { suns, heading, count = 1, tint = greyRock, speed = 1, sizes = [[6, 14], [15, 38], [46, 120]], gloss = 0, shine = 40, ambient = 0.04, salt = "field" }) {
  const r = stage.rand(salt), W = stage.width, H = stage.height, area = W * H / 12e6;
  const depths = [{ n: 330, dim: 0.42, v: [1, 3] }, { n: 120, dim: 0.72, v: [3, 7] }, { n: 22, dim: 1, v: [7, 14] }];
  depths.forEach((d, k) => {
    const items = [];
    for ( let i = 0; i < Math.round(d.n * area * count); i++ ) {
      const a = heading + r.range(-0.22, 0.22), v = r.range(...d.v) * speed;
      items.push({ x: r.range(0, W), y: r.range(0, H), vx: Math.cos(a) * v, vy: Math.sin(a) * v, size: r.range(...sizes[k]), angle: r.range(0, TAU), spin: r.range(0.02, 0.22) * r.sign() / (1 + k), cell: r.int(16), tint: tint(r), dim: d.dim });
    }
    stage.add(swarm(stage, atlas, items, { suns, ambient, gloss, shine }));
  });
}

const farSun = (dir, tint = [1, 0.96, 0.88]) => [{ dir: (n => dir.map(v => v / n))(Math.hypot(...dir)), tint }];

const LOOKS = {
  /* --- Quiet and vast --- */
  deepField: { group: "quiet", fields: [skyField("deepField")], make(ctx) {
    const stage = new Stage(ctx), r = stage.rand("deep"), S = stage.short, angle = r.range(-0.6, 0.6), at = r.range(-0.18, 0.18);
    if ( farSky(stage, "deepField") ) return stage.done();
    stage.add(stars(stage, { density: 0.3, band: { angle, at, width: 0.2, amount: 0.5 } }));
    stage.add(cloud(stage, { shape: { kind: "band", angle, at, width: 0.16 }, scale: 2.6, warp: 1.1, lo: 0.25, hi: 0.95, gain: 0.3, sharp: 1.3, hue: 0.5, dust: 0.7, dustScale: 1.9, dustLo: 0.5, edge: 0.9,
      c0: [0.10, 0.13, 0.24], c1: [0.32, 0.30, 0.40], c2: [0.85, 0.74, 0.62], c3: [0.30, 0.20, 0.36], flow: 0.4 }));
    for ( let i = 0; i < 2; i++ ) stage.add(galaxy(stage, { size: S * r.range(0.03, 0.06), tilt: r.range(0.3, 0.8), angle: r.range(0, TAU), power: 0.5, salt: `far${i}` }), { x: r.range(0.1, 0.9) * stage.width, y: r.range(0.1, 0.9) * stage.height });
    // One star that slowly swells and fades.
    const beat = sun(stage, { radius: 4.5, tint: [0.7, 0.82, 1], power: 0.8, reach: 22 });
    stage.add({ view: beat, tick: (dt, t) => { beat.shader.uniforms.uPower = 0.55 + 0.35 * Math.sin(t * 0.8) ** 3; } }, { x: r.range(0.2, 0.8) * stage.width, y: r.range(0.2, 0.8) * stage.height });
    return stage.done();
  } },

  galacticRim: { group: "quiet", fields: [skyField("galacticRim"), ...farByHand()], handles: farHandles(), make(ctx) {
    const stage = new Stage(ctx), r = stage.rand("rim"), S = stage.short, angle = r.range(-0.5, 0.5) + (r.chance(0.5) ? Math.PI / 2 : -Math.PI / 2);
    stage.add(stars(stage, { density: 0.42, fade: { angle, at: 0.02, soft: 0.34, amount: 1 }, band: { angle, at: 0.55, width: 0.3, amount: 0.45 }, hero: 0.8 }));
    stage.add(cloud(stage, { shape: { kind: "side", angle, at: 0.36, soft: 0.3 }, scale: 2.0, lo: 0.35, hi: 1.0, gain: 0.16, dust: 0.8, dustLo: 0.45, hue: 0.4, edge: 1.2,
      c0: [0.08, 0.10, 0.22], c1: [0.3, 0.28, 0.4], c2: [0.8, 0.7, 0.6], c3: [0.3, 0.18, 0.3], flow: 0.3 }));
    const n = [-Math.sin(angle), Math.cos(angle)], along = [Math.cos(angle), Math.sin(angle)], off = r.range(-0.25, 0.25);
    const o = stage.options, far = skyChoice("galacticRim", o.sky, stage.photos), size = S * r.range(0.26, 0.34) * (Number(o.farSize) || 100) / 100, tilt = r.range(0.35, 0.6), turned = r.range(0, TAU) + (Number(o.farTurn) || 0) * Math.PI / 180;
    const farAt = { x: stage.width / 2 - n[0] * S * 0.3 + along[0] * S * off + stage.width * (Number(o.farX) || 0) / 100, y: stage.height / 2 - n[1] * S * 0.3 + along[1] * S * off + stage.height * (Number(o.farY) || 0) / 100 };
    stage.pieces.far = { ...farAt, radius: size * 0.6 };
    stage.add(far ? photoObject(stage, { src: `${SKY_FOLDER}/${far.file}`, size, angle: turned, dim: 0.8 }) : galaxy(stage, { size, tilt, angle: turned, power: 0.75 }),
      farAt);
    return stage.done();
  } },

  binarySunrise: { group: "quiet", fields: worldFields({ kind: "ocean", size: 420, x: 50, y: 268, suns: 2, sun1x: 41, sun1y: 55, sun1z: -88, sun1Tint: "#fff1dc", sun2x: 57, sun2y: 56.5, sun2z: -92, sun2Tint: "#ff8a4a", airTint: "#5f9dff" }), make(ctx) {
    const stage = new Stage(ctx);
    stage.add(stars(stage, { density: 0.26, bright: 0.85 }));
    addWorld(stage, ctx.options, { sun: { radius: stage.short * 0.017 }, planet: { airThick: 0.022, ambient: 0.006, cloudSpeed: 0.0004 } });
    return stage.done();
  } },

  planet: { group: "quiet", fields: worldFields({ kind: "ocean", size: 46, x: 63, y: 54, sun1x: -30, sun1y: 5, sun1z: 22 }), make(ctx) {
    const stage = new Stage(ctx), r = stage.rand("deep"), angle = r.range(-0.6, 0.6), at = r.range(-0.25, 0.25);
    stage.add(stars(stage, { density: 0.3, band: { angle, at, width: 0.2, amount: 0.4 } }));
    stage.add(cloud(stage, { shape: { kind: "band", angle, at, width: 0.16 }, scale: 2.6, warp: 1.1, lo: 0.25, hi: 0.95, gain: 0.22, sharp: 1.3, dust: 0.7, dustScale: 1.9, dustLo: 0.5, edge: 0.9,
      c0: [0.10, 0.13, 0.24], c1: [0.32, 0.30, 0.40], c2: [0.85, 0.74, 0.62], c3: [0.30, 0.20, 0.36], flow: 0.4, most: 1024 }));
    addWorld(stage, ctx.options);
    return stage.done();
  } },

  /* --- Close to something huge --- */
  lowOrbit: { group: "huge", fields: worldFields({ kind: "ocean", size: 330, x: 30, y: 160, sun1x: -150, sun1y: 95, sun1z: -6, airTint: "#5fa2ff" }), make(ctx) {
    const stage = new Stage(ctx);
    stage.add(stars(stage, { density: 0.26, bright: 0.8 }));
    addWorld(stage, ctx.options, { planet: { airThick: 0.02, cloudSpeed: 0.0005, lights: 1.0, limb: 0.35 } });
    return stage.done();
  } },

  gasGiant: { group: "huge", fields: worldFields({ kind: "gas", size: 300, x: 72, y: 142, sun1x: 250, sun1y: 60, sun1z: 14, airTint: "#e8b98a", clouds: false }), make(ctx) {
    const stage = new Stage(ctx), r = stage.rand("giant"), S = stage.short, W = stage.width, H = stage.height;
    stage.add(stars(stage, { density: 0.26, bright: 0.8 }));
    const { world, suns } = addWorld(stage, ctx.options, { planet: { airThick: 0.014, limb: 0.5, bands: 15 } });
    // A small moon between us and the giant.
    const moon = { x: W * r.range(0.12, 0.3), y: H * r.range(0.14, 0.3), radius: S * r.range(0.018, 0.03) };
    stage.add(planet(stage, { ...moon, kind: "rocky", suns: suns.map(s => ({ ...s, dir: lightFrom(moon, s, Math.hypot(W, H)) })), salt: "moon", most: 256 }));
    // Lightning deep in the clouds of the night side.
    const dark = (x, y) => { const nx = (x - world.x) / world.radius, ny = (y - world.y) / world.radius, d = nx * nx + ny * ny; if ( d >= 0.92 ) return false; const nz = Math.sqrt(1 - d); return suns.every(s => nx * s.dir[0] + ny * s.dir[1] + nz * s.dir[2] < -0.12); };
    stage.add(flashes(stage, { every: 2.6, most: 4, where: q => {
      for ( let i = 0; i < 30; i++ ) { const x = q.range(0, W), y = q.range(0, H); if ( dark(x, y) ) return { x, y, radius: S * q.range(0.012, 0.035), tint: [0.75, 0.82, 1], power: q.range(0.35, 0.8), life: q.range(0.25, 0.7) }; }
      return { x: -9999, y: -9999, radius: 1, power: 0, life: 0.1 };
    } }));
    return stage.done();
  } },

  ringPlane: { group: "huge", fields: worldFields({ kind: "gas", rings: true, size: 105, x: 14, y: 12, sun1x: 240, sun1y: -40, sun1z: 30, airTint: "#e2c79b", clouds: false }), make(ctx) {
    const stage = new Stage(ctx), r = stage.rand("ring"), S = stage.short, o = ctx.options;
    stage.add(stars(stage, { density: 0.26, bright: 0.8 }));
    const { world, suns } = worldOf(o, stage.width, stage.height);
    addSuns(stage, suns);
    const angle = r.range(0.42, 0.62), ringed = o.rings ? rings(stage, { ...world, inner: 1.22, outer: 2.9 + r.range(0, 0.5), angle, suns }) : null;
    if ( ringed ) stage.add(ringed.back);
    stage.add(planet(stage, { ...worldParams(o, world, suns), airThick: 0.02, bands: 7 }));
    if ( ringed ) stage.add(ringed.front);
    // Ice and rock of the ring itself, streaming past close by.
    const ice = q => { const v = q.range(0.55, 0.95); return q.chance(0.7) ? [v * 0.92, v * 0.97, v] : [v * 0.6, v * 0.55, v * 0.5]; };
    rockField(stage, rocksOf(stage), { suns, heading: angle + Math.PI, tint: ice, count: 0.8, speed: 2.2, sizes: [[4, 9], [10, 24], [30, 70]], gloss: 0.25, shine: 20 });
    return stage.done();
  } },

  shatteredMoon: { group: "huge", make(ctx) {
    const stage = new Stage(ctx), r = stage.rand("moon"), S = stage.short, W = stage.width, H = stage.height;
    const suns = farSun([r.range(-0.9, -0.4), r.range(-0.7, -0.2), 0.45]);
    stage.add(stars(stage, { density: 0.3 }));
    const at = { x: W * r.range(0.4, 0.52), y: H * r.range(0.44, 0.56) }, radius = S * 0.24, angle = r.range(-0.5, 0.5);
    const out = [Math.cos(angle), Math.sin(angle)];
    // The dust of the break, hanging where the pieces came from.
    stage.add(cloud(stage, { shape: { kind: "blob", x: (at.x + out[0] * radius * 1.5) / S, y: (at.y + out[1] * radius * 1.5) / S, rx: 0.42, ry: 0.2, angle }, scale: 3.4, lo: 0.25, hi: 0.9, gain: 0.13, veil: 0.2, ridge: 0.3,
      c0: [0.25, 0.2, 0.16], c1: [0.5, 0.42, 0.34], c2: [0.8, 0.72, 0.62], c3: [0.3, 0.26, 0.22], most: 1024, flow: 0.5 }));
    stage.add(planet(stage, { ...at, radius, kind: "rocky", suns, broken: { angle, amount: 0.75 }, salt: "broken", ambient: 0.01 }));
    const atlas = rocksOf(stage), big = [], small = [];
    for ( let i = 0; i < 9; i++ ) {
      const d = radius * r.range(0.75, 2.6), a = angle + r.range(-0.6, 0.6), v = r.range(0.25, 0.9);
      big.push({ x: at.x + Math.cos(a) * d, y: at.y + Math.sin(a) * d, vx: Math.cos(a) * v, vy: Math.sin(a) * v, size: radius * r.range(0.1, 0.34) * (1 - 0.2 * d / (radius * 2.6)), angle: r.range(0, TAU), spin: r.range(0.004, 0.02) * r.sign(), cell: r.int(16), tint: greyRock(r) });
    }
    for ( let i = 0; i < 420; i++ ) {
      const d = radius * (0.9 + 3.4 * r() ** 1.6), a = angle + r.range(-1, 1) * r.range(0.2, 1), v = r.range(0.3, 1.4);
      small.push({ x: at.x + Math.cos(a) * d, y: at.y + Math.sin(a) * d, vx: Math.cos(a) * v, vy: Math.sin(a) * v, size: r.range(2.5, 16) * (r.chance(0.08) ? 2.2 : 1), angle: r.range(0, TAU), spin: r.range(0.02, 0.3) * r.sign(), cell: r.int(16), tint: greyRock(r), dim: r.range(0.5, 1) });
    }
    stage.add(swarm(stage, atlas, small, { suns, margin: S * 0.4 }));
    stage.add(swarm(stage, atlas, big, { suns, margin: S * 0.4 }));
    return stage.done();
  } },

  /* --- Colour and cloud --- */
  emissionNebula: { group: "cloud", fields: [skyField("emissionNebula")], make(ctx) {
    const stage = new Stage(ctx), r = stage.rand("ne"), S = stage.short, A = [stage.width / S, stage.height / S], L = [A[0] * r.range(0.35, 0.6), A[1] * r.range(0.35, 0.6)];
    if ( farSky(stage, "emissionNebula") ) return stage.done();
    // By code: red glow drawn into strands, cavities with lit walls about the cluster that blew them, dust lying across it.
    stage.add(stars(stage, { density: 0.3 }));
    stage.add(nebula(stage, { light: L, scale: 1.5, flow: 1.3, fil: 0.55, bubble: 0.85, rim: 0.55, lo: 0.22, hi: 0.85, gain: 0.5, dust: 0.75, dustScale: 1.25, dustLo: 0.5, reflect: 0.12, lightR: 0.42, litMix: 0.75, veil: 0.3, hue: 0.4,
      emit: [0.78, 0.2, 0.11], emit2: [0.72, 0.8, 0.66], emit3: [0.9, 0.62, 0.25], dustTint: [0.45, 0.25, 0.14] }));
    cluster(stage, r, { x: L[0] * S, y: L[1] * S }, 9, 0.09, [0.8, 0.9, 1]);
    return stage.done();
  } },

  reflectionNebula: { group: "cloud", fields: [skyField("reflectionNebula")], make(ctx) {
    const stage = new Stage(ctx), r = stage.rand("nr"), S = stage.short, A = [stage.width / S, stage.height / S], L = [A[0] * r.range(0.4, 0.6), A[1] * r.range(0.4, 0.6)];
    if ( farSky(stage, "reflectionNebula") ) return stage.done();
    // By code: dust about a few hot stars, blue where their light is thrown back, dark where it stands before them.
    stage.add(stars(stage, { density: 0.32 }));
    stage.add(nebula(stage, { light: L, shape: { kind: "blob", x: L[0], y: L[1], rx: 0.62, ry: 0.5, angle: r.range(0, 3) }, cut: 0.5, scale: 1.8, flow: 1.4, fil: 0.3, bubble: 0.4, rim: 0.25, lo: 0.25, hi: 0.95, gain: 0.22, dust: 1.0, dustScale: 1.2, dustLo: 0.46,
      reflect: 1.25, lightR: 0.2, litMix: 0.5, veil: 0.35, emit: [0.34, 0.16, 0.12], emit2: [0.6, 0.72, 0.95], emit3: [0.3, 0.2, 0.2], blue: [0.42, 0.62, 1], dustTint: [0.4, 0.26, 0.2] }));
    cluster(stage, r, { x: L[0] * S, y: L[1] * S }, 4, 0.05, [0.7, 0.82, 1]);
    return stage.done();
  } },

  darkNebula: { group: "cloud", fields: [skyField("darkNebula", "code")], make(ctx) {
    const stage = new Stage(ctx), r = stage.rand("nd"), S = stage.short, A = [stage.width / S, stage.height / S], a = r.range(-0.6, 0.6);
    if ( farSky(stage, "darkNebula") ) return stage.done();
    // By code: a crowded sky with its faint glow, and dust before it that lets little through.
    stage.add(stars(stage, { density: 0.9, bright: 1.7, hero: 1.3, band: { angle: a, at: 0, width: 0.6, amount: 0.5 } }));
    stage.add(nebula(stage, { light: [A[0] * 0.5, A[1] * 0.5], scale: 1.4, flow: 1.6, fil: 0.15, bubble: 0.1, rim: 0.05, lo: -0.1, hi: 0.8, gain: 0.62, dust: 1.3, dustScale: 1.0, dustLo: 0.54, reflect: 0.05, lightR: 0.9, litMix: 0.2, veil: 0.1,
      emit: [0.55, 0.42, 0.34], emit2: [0.5, 0.45, 0.4], emit3: [0.4, 0.3, 0.3], dustTint: [0.5, 0.32, 0.2] }));
    return stage.done();
  } },

  supernovaRemnant: { group: "cloud", fields: [skyField("supernovaRemnant")], make(ctx) {
    const stage = new Stage(ctx), r = stage.rand("nv"), S = stage.short, A = [stage.width / S, stage.height / S], a = r.range(-0.7, -0.3);
    if ( farSky(stage, "supernovaRemnant") ) return stage.done();
    // By code: a sheet of the shell seen edge on, all threads, in the colours of the gases that glow in it.
    stage.add(stars(stage, { density: 0.3 }));
    stage.add(nebula(stage, { salt: "sheet", light: [A[0] * 0.5, A[1] * 0.5], shape: { kind: "band", angle: a, at: r.range(-0.1, 0.1), width: 0.2 }, cut: 0.7, edge: 0.5, scale: 2.6, flow: 2.6, fil: 2.2, bubble: 0, rim: 0, lo: 0.5, hi: 1.0, gain: 0.3, dust: 0, reflect: 0, lightR: 2, litMix: 0, veil: 0, hue: 1,
      emit: [0.95, 0.22, 0.2], emit2: [0.2, 0.5, 0.95], emit3: [0.95, 0.8, 0.3] }));
    stage.add(nebula(stage, { salt: "wisps", light: [A[0] * 0.5, A[1] * 0.5], shape: { kind: "band", angle: a + 0.25, at: -0.32, width: 0.1 }, cut: 0.8, edge: 0.7, scale: 3.4, flow: 2.2, fil: 1.6, bubble: 0, rim: 0, lo: 0.55, hi: 1.0, gain: 0.25, dust: 0, reflect: 0, lightR: 2, litMix: 0, veil: 0, hue: 1,
      emit: [0.9, 0.3, 0.2], emit2: [0.3, 0.5, 0.9], emit3: [0.8, 0.7, 0.3], most: 1024 }));
    return stage.done();
  } },

  /* --- Dangerous places --- */
  asteroidField: { group: "danger", make(ctx) {
    const stage = new Stage(ctx), r = stage.rand("rocks"), angle = r.range(-0.6, 0.6);
    const suns = farSun([r.range(-0.9, -0.3) * r.sign(), r.range(-0.8, -0.3), 0.5], [1, 0.95, 0.86]);
    stage.add(stars(stage, { density: 0.3 }));
    stage.add(cloud(stage, { shape: { kind: "band", angle, at: 0, width: 0.4 }, scale: 2.2, lo: 0.3, hi: 1.0, gain: 0.07, veil: 0.2, c0: [0.3, 0.24, 0.18], c1: [0.5, 0.42, 0.34], c2: [0.7, 0.6, 0.5], c3: [0.3, 0.3, 0.34], most: 1024, flow: 0.4 }));
    rockField(stage, rocksOf(stage), { suns, heading: angle + (r.chance(0.5) ? Math.PI : 0) });
    return stage.done();
  } },

  ionStorm: { group: "danger", make(ctx) {
    const stage = new Stage(ctx), PIXI = stage.PIXI, r = stage.rand("storm"), S = stage.short, W = stage.width, H = stage.height;
    stage.add(stars(stage, { density: 0.24, bright: 0.7 }));
    const deep = cloud(stage, { salt: "deep", scale: 1.6, warp: 1.6, lo: 0.28, hi: 0.9, gain: 0.26, sharp: 1.2, hue: 0.7, veil: 0.55, dust: 0.5, dustLo: 0.55,
      c0: [0.04, 0.10, 0.20], c1: [0.10, 0.30, 0.42], c2: [0.42, 0.62, 0.78], c3: [0.30, 0.14, 0.46], flow: 2 });
    const near = cloud(stage, { salt: "near", scale: 2.8, warp: 1.3, ridge: 0.4, lo: 0.48, hi: 0.95, gain: 0.2, sharp: 1.6, hue: 0.5, veil: 0.3,
      c0: [0.05, 0.12, 0.22], c1: [0.16, 0.32, 0.5], c2: [0.6, 0.75, 0.9], c3: [0.4, 0.2, 0.55], most: 1024, flow: 3 });
    stage.add(deep); stage.add(near);
    const wash = new PIXI.Sprite(PIXI.Texture.WHITE); wash.width = W; wash.height = H; wash.tint = 0x9fb4ff; wash.blendMode = PIXI.BLEND_MODES.ADD; wash.alpha = 0;
    const bolts = new PIXI.Graphics(); bolts.blendMode = PIXI.BLEND_MODES.ADD;
    let drawn = null;
    const storm = flashes(stage, { every: 1.7, most: 2, where: q => ({ x: q.range(0, W), y: q.range(0, H), radius: S * q.range(0.07, 0.2), tint: q.chance(0.3) ? [0.8, 0.65, 1] : [0.65, 0.8, 1], power: q.range(0.25, 0.7), life: q.range(0.4, 1.1), strike: q.chance(0.4), q }),
      onFlash: (f, now, i) => {
        deep.flash(i % 2, f.x, f.y, f.radius * 2.2, now * 0.9); near.flash(i % 2, f.x, f.y, f.radius * 1.8, now * 0.6);
        if ( f.strike && (drawn !== f) && (now > 0) ) { drawn = f; bolts.clear(); bolt(bolts, f.q, f.x, f.y, S * f.q.range(0.12, 0.3), f.q.range(0, TAU)); }
        if ( drawn === f ) { bolts.alpha = Math.min(1, now * 1.6); if ( now <= 0 ) { bolts.clear(); drawn = null; } }
      } });
    stage.add(storm);
    stage.add(bolts); stage.add(wash);
    // The whole map pales a little with every stroke.
    stage.add({ view: new PIXI.Container(), tick: () => { wash.alpha = Math.min(0.07, storm.live.reduce((s, f) => s + (f.now ?? 0), 0) * 0.05); } });
    return stage.done();
  } },

  blackHole: { group: "danger", make(ctx) {
    const stage = new Stage(ctx), r = stage.rand("hole"), S = stage.short;
    const c = { x: stage.width * r.range(0.4, 0.6), y: stage.height * r.range(0.4, 0.6) }, size = S * 0.92, rs = 0.11;
    const sky = () => { const hold = new stage.PIXI.Container();
      hold.addChild(stars(stage, { density: 0.38, band: { angle: 0.5, at: 0.1, width: 0.3, amount: 0.4 }, salt: "holeStars" }));
      return hold; };
    const haze = { salt: "holeHaze", scale: 1.8, lo: 0.3, hi: 1.0, gain: 0.14, hue: 0.6, c0: [0.08, 0.1, 0.25], c1: [0.25, 0.2, 0.4], c2: [0.7, 0.55, 0.5], c3: [0.1, 0.3, 0.4], most: 1024, flow: 0.4 };
    const back = sky(); back.addChild(cloud(stage, haze));
    stage.add(back);
    // What is behind the hole is drawn once more into a picture, and that picture is bent around it.
    const copy = sky(); copy.addChild(cloud(stage, haze));
    const scale = Math.min(1.25, 2048 / size), res = Math.round(size * scale);
    const texture = stage.snapshot(copy, res, res, { x: c.x - size / 2, y: c.y - size / 2, scale });
    copy.destroy({ children: true });
    const lens = stage.layer(LENS, { uBack: texture, uRs: rs, uTilt: r.range(-0.35, 0.35), uSpin: r.sign(), uHot: [1.0, 0.92, 0.75], uWarm: [1.0, 0.42, 0.10] }, { width: size, height: size });
    lens.pivot.set(size / 2, size / 2);
    stage.add(lens, c);
    return stage.done();
  } },

  pulsar: { group: "danger", make(ctx) {
    const stage = new Stage(ctx), r = stage.rand("pulsar"), S = stage.short;
    const c = { x: stage.width * r.range(0.35, 0.65), y: stage.height * r.range(0.35, 0.65) }, rate = TAU / r.range(5, 8), lean = r.range(0.5, 1.0);
    stage.add(stars(stage, { density: 0.3 }));
    stage.add(cloud(stage, { shape: { kind: "blob", x: c.x / S, y: c.y / S, rx: 0.34, ry: 0.26, angle: r.range(0, 3) }, scale: 3.2, warp: 1.0, ridge: 0.7, lo: 0.35, hi: 0.95, sharp: 1.8, gain: 0.3, hue: 0.5,
      c0: [0.05, 0.08, 0.3], c1: [0.2, 0.3, 0.75], c2: [0.75, 0.85, 1.0], c3: [0.45, 0.2, 0.6], most: 1024, flow: 1.5 }));
    stage.add(stage.layer(BEAM, { uAt: [c.x, c.y], uRate: rate, uLean: lean, uReach: S * 0.85, uTint: [0.62, 0.8, 1] }));
    const star = sun(stage, { radius: 3.5, tint: [0.7, 0.85, 1], power: 1, reach: 30 });
    // It flares each time a beam swings past whoever is looking.
    stage.add({ view: star, tick: (dt, t) => { const z = Math.abs(Math.sin(t * rate) * Math.sin(lean)); star.shader.uniforms.uPower = 0.8 + 0.9 * z ** 6; } }, c);
    return stage.done();
  } },

  comet: { group: "danger", make(ctx) {
    const stage = new Stage(ctx), r = stage.rand("comet"), S = stage.short, W = stage.width, H = stage.height;
    stage.add(stars(stage, { density: 0.32, band: { angle: r.range(-0.5, 0.5), at: r.range(-0.2, 0.2), width: 0.25, amount: 0.3 } }));
    // The sun is far off the map; the tails stream away from it, the dust one trailing behind the comet's own path.
    const sunAt = { x: W * (r.chance(0.5) ? -1.5 : 2.5), y: H * r.range(-0.5, 1.5) };
    const from = { x: W * r.range(0.1, 0.9), y: -S * 0.15 }, to = { x: W * r.range(0.1, 0.9), y: H + S * 0.15 };
    if ( r.chance(0.5) ) { const y = from.y; from.y = to.y; to.y = y; }
    const travel = Math.hypot(to.x - from.x, to.y - from.y), period = r.range(420, 600), long = S * 0.95, tall = long * 0.5;
    const head = stage.layer(COMET, { uCurve: 0, uGas: [0.45, 0.7, 1], uDust: [1, 0.9, 0.72] }, { width: long, height: tall });
    head.pivot.set(long * 0.1, tall / 2);
    stage.add({ view: head, tick: (dt, t) => {
      const k = ((t + period * 0.35) % period) / period, x = from.x + (to.x - from.x) * k, y = from.y + (to.y - from.y) * k;
      const away = Math.atan2(y - sunAt.y, x - sunAt.x), path = Math.atan2(to.y - from.y, to.x - from.x);
      head.position.set(x, y); head.rotation = away;
      head.shader.uniforms.uCurve = -Math.sin(path - away) * 1.2;
    } });
    void travel;
    return stage.done();
  } },

  /* --- Signs of others --- */
  battleGraveyard: { group: "others", make(ctx) {
    const stage = new Stage(ctx), r = stage.rand("graves"), S = stage.short, W = stage.width, H = stage.height;
    const suns = farSun([r.range(-0.8, 0.8), r.range(-0.8, -0.3), 0.55], [1, 0.95, 0.9]);
    stage.add(stars(stage, { density: 0.3 }));
    stage.add(cloud(stage, { scale: 2.4, ridge: 0.3, lo: 0.4, hi: 1.0, gain: 0.07, veil: 0.22, c0: [0.2, 0.18, 0.18], c1: [0.4, 0.34, 0.3], c2: [0.7, 0.55, 0.45], c3: [0.25, 0.2, 0.3], most: 1024, flow: 0.6 }));
    const atlas = hardwareAtlas(stage, [0, 1, 2, 3].map(i => hulkParts(stage.rand(`hulk${i}`))), { size: 2048, panel: 0.05, wear: 0.9, bite: [0.55, 0.8, 0.35, 0.7] });
    const hulks = [], n = 5 + r.int(3);
    for ( let i = 0; i < n; i++ ) {
      const a = r.range(0, TAU), v = r.range(0.1, 0.5);
      hulks.push({ x: W * (0.1 + 0.8 * ((i + r.range(0.1, 0.9)) / n)), y: H * r.range(0.12, 0.88), vx: Math.cos(a) * v, vy: Math.sin(a) * v, size: S * r.range(0.07, 0.2), angle: r.range(0, TAU), spin: r.range(0.002, 0.008) * r.sign(), cell: i % 4, tint: [r.range(0.42, 0.6), r.range(0.44, 0.6), r.range(0.46, 0.64)] });
    }
    const scrap = [], metal = q => { const v = q.range(0.3, 0.6); return [v, v * 1.02, v * 1.08]; };
    for ( let i = 0; i < 380 * (W * H / 12e6); i++ ) {
      const h = r.pick(hulks), d = h.size * (0.4 + 4 * r() ** 2), a = r.range(0, TAU), v = r.range(0.2, 1.6), va = r.range(0, TAU);
      scrap.push({ x: h.x + Math.cos(a) * d, y: h.y + Math.sin(a) * d, vx: h.vx + Math.cos(va) * v, vy: h.vy + Math.sin(va) * v, size: r.range(2, 9) * (r.chance(0.1) ? 2.5 : 1), angle: r.range(0, TAU), spin: r.range(0.05, 0.6) * r.sign(), cell: r.int(16), tint: metal(r), dim: r.range(0.5, 1) });
    }
    stage.add(swarm(stage, rockAtlas(stage, { salt: "scrap" }), scrap, { suns, gloss: 0.5, shine: 30 }));
    const fleet = swarm(stage, atlas, hulks, { suns, ambient: 0.03, gloss: 0.25, shine: 26 });
    stage.add(fleet);
    // Power still arcing somewhere inside a dead hull.
    let clock = 0;
    const sparks = flashes(stage, { every: 1.3, most: 3, where: q => {
      const h = q.pick(hulks), p = driftAt(h, clock, W, H, fleet.margin), d = h.size * q.range(0, 0.55), a = p.angle + (q.chance(0.5) ? 0 : Math.PI) + q.range(-0.2, 0.2);
      return { x: p.x + Math.cos(a) * d, y: p.y + Math.sin(a) * d, radius: h.size * q.range(0.08, 0.22), tint: q.chance(0.7) ? [0.7, 0.85, 1] : [1, 0.7, 0.4], power: q.range(0.5, 1), life: q.range(0.2, 0.6) };
    } });
    stage.add({ view: sparks.view, tick: (dt, t) => { clock = t; sparks.tick(dt, t); } });
    return stage.done();
  } },

  shipyard: { group: "others", fields: worldFields({ kind: "ocean", size: 150, x: 8, y: 118, sun1x: 180, sun1y: -30, sun1z: 14 }), make(ctx) {
    const stage = new Stage(ctx), r = stage.rand("yard"), S = stage.short, W = stage.width, H = stage.height;
    stage.add(stars(stage, { density: 0.28, bright: 0.85 }));
    const { suns } = addWorld(stage, ctx.options, { planet: { airThick: 0.03, cloudSpeed: 0.0008 } });
    const light = suns.map(s => ({ dir: lightFrom({ x: W / 2, y: H / 2 }, s, Math.hypot(W, H)), tint: s.tint }));
    const atlas = hardwareAtlas(stage, [ringStationParts(r), dockParts(r), freighterParts(r), freighterParts(r)], { size: 2048, panel: [0.035, 0.04, 0.07, 0.06] });
    const ring = { x: W * r.range(0.56, 0.66), y: H * r.range(0.3, 0.4), size: S * 0.2, angle: 0, spin: 0.012, cell: 0, tint: [0.62, 0.64, 0.68] };
    const dock = { x: W * r.range(0.3, 0.4), y: H * r.range(0.58, 0.68), size: S * 0.15, angle: r.range(-0.4, 0.4), spin: 0, cell: 1, tint: [0.56, 0.58, 0.6] };
    const ships = [ring, dock], lamps = [];
    for ( let i = 0; i < 4; i++ ) ships.push({ x: ring.x + S * r.range(-0.42, 0.3), y: ring.y + S * r.range(0.16, 0.42) * (i % 2 ? 1 : -0.6), size: S * r.range(0.022, 0.04), angle: r.range(0, TAU), spin: 0, cell: 2 + (i % 2), tint: [0.55, 0.56, 0.6] });
    stage.add(swarm(stage, atlas, ships, { suns: light, ambient: 0.035, gloss: 0.3, shine: 24 }));
    // Running lights on the dock's frame, a beacon on the station's hub, the lit ports of the ships at rest.
    const turn = (o, x, y) => ({ x: o.x + (Math.cos(o.angle) * x - Math.sin(o.angle) * y) * o.size, y: o.y + (Math.sin(o.angle) * x + Math.cos(o.angle) * y) * o.size });
    for ( let i = 0; i < 7; i++ ) for ( const s of [-1, 1] ) lamps.push({ ...turn(dock, -0.84 + i * 0.28, s * 0.52), size: 4, tint: s < 0 ? [1, 0.25, 0.2] : [0.3, 1, 0.45], power: 0.9, blink: { every: 2.2, at: i / 7, on: 0.18 } });
    for ( let i = 0; i < 14; i++ ) lamps.push({ ...turn(dock, r.range(-0.7, 0.5), r.range(-0.12, 0.12)), size: 2.6, tint: [1, 0.85, 0.6], power: 0.6, shimmer: { every: r.range(3, 9), at: r(), depth: 0.3 } });
    lamps.push({ x: ring.x, y: ring.y, size: 6, tint: [1, 1, 1], power: 1, blink: { every: 3, at: 0, on: 0.08 } });
    for ( const s of ships.slice(2) ) { lamps.push({ ...turn(s, 0.8, 0), size: 3, tint: [1, 0.3, 0.25], power: 0.8, blink: { every: 1.6, at: r(), on: 0.2 } }); lamps.push({ ...turn(s, -0.8, 0), size: 3, tint: [0.6, 0.8, 1], power: 0.6 }); }
    // Traffic: lighters coming in along two lanes and leaving along a third.
    const lane = (from, to, n, speed, tint) => { const dx = to.x - from.x, dy = to.y - from.y, len = Math.hypot(dx, dy);
      for ( let i = 0; i < n; i++ ) lamps.push({ x: from.x, y: from.y, size: 3.4, tint, power: 0.85, lane: { dx: dx / len * speed, dy: dy / len * speed, length: len, start: len * (i + r.range(0, 0.5)) / n } }); };
    lane({ x: W * 1.05, y: H * r.range(0.5, 0.9) }, { x: ring.x + ring.size * 0.9, y: ring.y + ring.size * 0.3 }, 6, 26, [0.75, 0.88, 1]);
    lane({ x: ring.x - ring.size * 0.9, y: ring.y }, { x: dock.x + dock.size * 0.9, y: dock.y - dock.size * 0.6 }, 4, 18, [1, 0.9, 0.7]);
    lane({ x: dock.x, y: dock.y - dock.size * 0.7 }, { x: W * r.range(0.3, 0.7), y: -H * 0.05 }, 5, 30, [0.75, 0.88, 1]);
    stage.add(points(stage, lamps));
    return stage.done();
  } },

  minedApproach: { group: "others", make(ctx) {
    const stage = new Stage(ctx), r = stage.rand("mines"), S = stage.short, W = stage.width, H = stage.height;
    const suns = farSun([r.range(-0.8, 0.8), r.range(-0.8, -0.3), 0.6], [0.9, 0.95, 1]);
    stage.add(stars(stage, { density: 0.3, band: { angle: r.range(-0.5, 0.5), at: r.range(-0.3, 0.3), width: 0.25, amount: 0.3 } }));
    stage.add(cloud(stage, { scale: 1.8, lo: 0.35, hi: 1.0, gain: 0.08, hue: 0.5, c0: [0.05, 0.1, 0.2], c1: [0.15, 0.25, 0.4], c2: [0.5, 0.6, 0.7], c3: [0.3, 0.15, 0.3], most: 1024, flow: 0.4 }));
    const atlas = hardwareAtlas(stage, [mineParts()], { size: 256, panel: 0.4 });
    // Laid in rows by someone, and since then a little out of true.
    const step = S / 11, lean = r.range(-0.4, 0.4), mines = [], lamps = [], wave = r.range(0, TAU), c = Math.cos(lean), s = Math.sin(lean);
    for ( let gy = -13; gy <= 13; gy++ ) for ( let gx = -16; gx <= 16; gx++ ) {
      const ox = (gx + (gy % 2 ? 0.5 : 0)) * step + r.range(-0.2, 0.2) * step, oy = gy * step * 0.9 + r.range(-0.2, 0.2) * step;
      const x = W / 2 + ox * c - oy * s, y = H / 2 + ox * s + oy * c;
      if ( (x < -20) || (y < -20) || (x > W + 20) || (y > H + 20) || r.chance(0.12) ) continue;
      const vx = r.range(-0.15, 0.15), vy = r.range(-0.15, 0.15);
      mines.push({ x, y, vx, vy, size: r.range(15, 21), angle: r.range(0, TAU), spin: r.range(0.01, 0.05) * r.sign(), cell: 0, tint: [0.42, 0.44, 0.48] });
      lamps.push({ x, y, vx, vy, size: 5.5, tint: [1, 0.16, 0.12], power: 1, blink: { every: 3.2, at: ((Math.cos(wave) * gx + Math.sin(wave) * gy) * 0.19 + 20) % 1, on: 0.3 } });
    }
    stage.add(swarm(stage, atlas, mines, { suns, ambient: 0.05, gloss: 0.5, shine: 18, margin: 30 }));
    stage.add(points(stage, lamps, { margin: 30 }));
    return stage.done();
  } },

  /* --- In motion --- */
  atmosphericEntry: { group: "motion", make(ctx) {
    const stage = new Stage(ctx), r = stage.rand("entry"), a = r.range(0, TAU);
    const skin = stage.bake(`${NOISE}
      varying vec2 vUv; uniform vec2 uSeed;
      void main(){ vec2 p = vUv * 4.0; vec2 w = vec2(pfbm(p + uSeed, 4.0), pfbm(p + uSeed + 2.7, 4.0));
        float a = pfbm(p + 1.4 * w + uSeed, 4.0) * 0.5 + 0.5, b = pfbm(p * 2.0 + 2.0 * w + uSeed + 9.0, 8.0) * 0.5 + 0.5;
        gl_FragColor = vec4(vec3(a * 0.7 + b * 0.4), 1.0); }`, { uSeed: [r.range(0, 40), r.range(0, 40)] }, 1024, 1024, { repeat: true });
    const sky = r.pick([[[0.03, 0.07, 0.16], [0.62, 0.70, 0.80]], [[0.10, 0.05, 0.05], [0.75, 0.55, 0.42]], [[0.02, 0.08, 0.10], [0.6, 0.76, 0.74]]]);
    stage.add(stage.layer(ENTRY, { uSkin: skin, uDir: [Math.cos(a), Math.sin(a)], uSky: sky[0], uHaze: sky[1].map(v => v * 0.55), uGlow: [1.0, 0.42, 0.14] }));
    return stage.done();
  } },

  solarFlare: { group: "motion", make(ctx) {
    const stage = new Stage(ctx), r = stage.rand("flare"), S = stage.short, W = stage.width, H = stage.height;
    stage.add(stars(stage, { density: 0.2, bright: 0.6 }));
    const side = r.chance(0.5) ? -1 : 1, radius = S * r.range(1.0, 1.3), centre = [side < 0 ? -radius * 0.62 : W + radius * 0.62, H * r.range(0.3, 0.7)];
    const toMap = Math.atan2(H / 2 - centre[1], W / 2 - centre[0]);
    const skin = stage.bake(`${NOISE}
      varying vec2 vUv; uniform vec2 uSeed;
      void main(){ vec2 p = vUv * 8.0; float a = pfbm(p + uSeed, 8.0) * 0.5 + 0.5; float b = pfbm(p * 2.0 + uSeed + 5.0 + a, 16.0) * 0.5 + 0.5;
        gl_FragColor = vec4(vec3(a * 0.65 + b * 0.4), 1.0); }`, { uSeed: [r.range(0, 40), r.range(0, 40)] }, 1024, 1024, { repeat: true });
    const loops = new Float32Array(9);
    for ( let i = 0; i < 3; i++ ) loops.set([toMap + r.range(-0.55, 0.55), r.range(0.03, 0.09), r.range(0.02, 0.06)], i * 3);
    const face = stage.layer(STAR_FACE, { uSkin: skin, uCentre: centre, uR: radius, uFlare: [toMap, 99, 0, 0], uLoops: loops });
    // Every so often the star throws a flare across the map.
    let next = 6, since = 99, where = toMap;
    stage.add({ view: face, tick: (dt, t) => {
      since += dt; next -= dt;
      if ( next <= 0 ) { next = r.range(38, 70); since = 0; where = toMap + r.range(-0.45, 0.45); }
      face.shader.uniforms.uFlare = [where, since, 0, 1];
    } });
    return stage.done();
  } },

  /* --- Strange and rare --- */
  crystalField: { group: "strange", make(ctx) {
    const stage = new Stage(ctx), r = stage.rand("crystal"), S = stage.short, W = stage.width, H = stage.height;
    const star = { x: W * r.range(0.15, 0.85), y: H * r.range(0.12, 0.3), depth: 0.3, tint: [0.85, 0.93, 1] };
    const suns = [{ dir: lightFrom({ x: W / 2, y: H / 2 }, star, Math.hypot(W, H) * 0.6), tint: star.tint }];
    stage.add(stars(stage, { density: 0.3 }));
    stage.add(cloud(stage, { scale: 2.0, warp: 1.2, lo: 0.3, hi: 1.0, gain: 0.13, hue: 0.9, c0: [0.05, 0.2, 0.3], c1: [0.3, 0.2, 0.5], c2: [0.8, 0.7, 0.9], c3: [0.6, 0.5, 0.2], most: 1024, flow: 0.8 }));
    stage.add(sun(stage, { radius: S * 0.006, tint: star.tint, power: 0.9, reach: 26 }), star);
    const glass = q => q.pick([[0.55, 0.85, 0.95], [0.7, 0.65, 0.98], [0.9, 0.95, 1], [0.55, 0.95, 0.8]]).map(v => v * q.range(0.5, 0.8));
    rockField(stage, rockAtlas(stage, { crystals: true }), { suns, heading: r.range(0, TAU), tint: glass, speed: 0.6, count: 0.9, gloss: 1.5, shine: 14, ambient: 0.10, sizes: [[7, 15], [16, 40], [46, 100]] });
    // Starlight thrown back by faces too small to see.
    const glints = [];
    for ( let i = 0; i < 260 * (W * H / 12e6); i++ ) glints.push({ x: r.range(0, W), y: r.range(0, H), vx: r.range(-2, 2), vy: r.range(-2, 2), size: r.range(2, 4.5), tint: r.pick([[0.7, 0.95, 1], [1, 0.8, 1], [1, 1, 0.85], [0.8, 1, 0.9]]), power: r.range(0.5, 1), shimmer: { every: r.range(1.2, 6), at: r(), depth: 1 } });
    stage.add(points(stage, glints));
    return stage.done();
  } },

  breathingNebula: { group: "strange", make(ctx) {
    const stage = new Stage(ctx), r = stage.rand("breath"), S = stage.short;
    const c = { x: stage.width * r.range(0.4, 0.6), y: stage.height * r.range(0.4, 0.6) }, centre = [c.x / stage.width, c.y / stage.height], rate = TAU / r.range(8, 11);
    stage.add(stars(stage, { density: 0.3 }));
    stage.add(cloud(stage, { salt: "outer", shape: { kind: "blob", x: c.x / S, y: c.y / S, rx: 0.7, ry: 0.58, angle: r.range(0, 3) }, scale: 1.7, warp: 1.2, lo: 0.2, hi: 1.0, gain: 0.7, hue: 0.5, dust: 0.5, dustLo: 0.55,
      c0: [0.03, 0.14, 0.22], c1: [0.08, 0.42, 0.5], c2: [0.5, 0.85, 0.85], c3: [0.35, 0.12, 0.45], flow: 1.2, breath: 0.22, breathRate: rate, breathWave: 5, centre }));
    stage.add(cloud(stage, { salt: "inner", shape: { kind: "blob", x: c.x / S, y: c.y / S, rx: 0.3, ry: 0.26, angle: r.range(0, 3) }, scale: 2.6, warp: 1.0, ridge: 0.45, lo: 0.25, hi: 1.0, sharp: 1.4, gain: 0.5, hue: 0.4,
      c0: [0.3, 0.05, 0.3], c1: [0.75, 0.2, 0.6], c2: [1.0, 0.82, 0.9], c3: [0.3, 0.5, 0.9], most: 1024, flow: 1.6, breath: 0.4, breathRate: rate, breathWave: 7, centre }));
    const heart = sun(stage, { radius: 4, tint: [1, 0.8, 0.95], power: 0.8, reach: 30 });
    stage.add({ view: heart, tick: (dt, t) => { heart.shader.uniforms.uPower = 0.7 + 0.35 * Math.sin(t * rate); } }, c);
    return stage.done();
  } },

  twinWorlds: { group: "strange", fields: worldFields({ kind: "ocean", size: 44, x: 30, y: 58, sun1x: -40, sun1y: -20, sun1z: 18 }), make(ctx) {
    const stage = new Stage(ctx), r = stage.rand("twins"), S = stage.short, W = stage.width, H = stage.height, o = ctx.options;
    stage.add(stars(stage, { density: 0.3 }));
    const { world, suns, reach } = worldOf(o, W, H);
    addSuns(stage, suns);
    // The second world stands off to one side of the first, and the gas runs from the one to the other.
    const a = r.range(-0.5, 0.2), gap = world.radius * r.range(2.6, 3.2);
    const twin = { x: world.x + Math.cos(a) * gap, y: world.y + Math.sin(a) * gap, radius: world.radius * r.range(0.6, 0.8) };
    const light = suns.map(s => ({ ...s, dir: lightFrom(twin, s, reach) }));
    const bridge = { kind: "bridge", ax: world.x / S, ay: world.y / S, bx: twin.x / S, by: twin.y / S, width: world.radius / S * 0.42 };
    stage.add(cloud(stage, { salt: "glow", shape: { ...bridge, width: bridge.width * 2.2 }, scale: 3, lo: 0.2, hi: 1.0, gain: 0.16, c0: [0.2, 0.1, 0.05], c1: [0.5, 0.25, 0.12], c2: [0.9, 0.6, 0.35], c3: [0.4, 0.2, 0.4], most: 1024, flow: 1 }));
    stage.add(cloud(stage, { salt: "bridge", shape: bridge, scale: 6.0, warp: 0.8, ridge: 0.6, lo: 0.22, hi: 1.0, sharp: 1.5, gain: 0.5, hue: 0.4, edge: 0.3, cut: 0.6,
      c0: [0.5, 0.18, 0.06], c1: [1.0, 0.55, 0.2], c2: [1.0, 0.92, 0.75], c3: [0.8, 0.4, 0.5], flow: 2.5 }));
    stage.add(planet(stage, worldParams(o, world, suns)));
    stage.add(planet(stage, { ...twin, kind: r.pick(["desert", "rocky", "ice"]), suns: light, salt: "twin" }));
    return stage.done();
  } }
};

/** Give every look of the system to the framework. */
export function registerLooks(register) {
  for ( const [key, def] of Object.entries(LOOKS) ) register(key, { label: T(`looks.${key}`), gain: true, ...(def.fields?.some(f => f.key === "sun1x") ? { handles: worldHandles() } : {}),
    ...def, ...((def.fields?.some(f => f.key === "sky") && !def.handles) ? { fields: [...def.fields, ...skyByHand()], handles: skyHandles() } : {}) });
}
