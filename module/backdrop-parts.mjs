/**
 * Space backdrops: the pieces every look is put together from. Nothing here knows about Foundry; everything is drawn
 * with PIXI, which is handed in, so the same code runs on the map and on a test page.
 *
 *   rng, seedOf            the same numbers from the same seed, so a scene always looks the same
 *   lightFrom              where the light on a world comes from, out of where its sun stands on the map
 *   Stage                  what a look is built in: layers from back to front, one clock for all of them
 *   stars                  layers of stars worked out by the graphics card for every pixel: sharp at any zoom
 *   cloud                  gas and dust: made once into a picture, then shown with a slow drift, a pulse, a glow
 *   planet, sun            a world's disc with day, night, air and clouds; the star that lights it
 *   swarm                  hundreds of lit things adrift (rocks, crystals, hulks) in one drawing step
 *   points                 small lights: blinking, steady, or travelling along a lane
 *   flashes                glows that come and go
 *
 * Why it is fast: what does not change is drawn once into a texture; what moves is moved by the graphics card from
 * the time alone, so a frame costs a handful of drawing steps however large the map is.
 */

/* ---------- Numbers from a seed (pure) ---------- */

/** A whole number out of a seed (any number or text) and a word, so each part of a look has its own run of numbers. */
export function seedOf(seed, salt = "") {
  const text = `${seed}|${salt}`;
  let h = 2166136261;
  for ( let i = 0; i < text.length; i++ ) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  h ^= h >>> 15; h = Math.imul(h, 2246822507); h ^= h >>> 13;
  return h >>> 0;
}

/** A run of numbers between 0 and 1 that is the same every time for the same seed. */
export function rng(seed, salt = "") {
  let a = seedOf(seed, salt);
  const next = () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.range = (lo, hi) => lo + (hi - lo) * next();
  next.int = n => Math.floor(next() * n);
  next.pick = list => list[Math.floor(next() * list.length)];
  next.sign = () => (next() < 0.5 ? -1 : 1);
  next.chance = p => next() < p;
  return next;
}

/** "#rrggbb" as three numbers between 0 and 1. Anything else gives the fallback. */
export function rgbOf(text, fallback = [1, 1, 1]) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(text ?? "").trim());
  if ( !m ) return fallback.slice();
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/**
 * The direction the light falls on a world from, as seen on the map: x to the right, y down, z towards the viewer.
 * `depth` is how far the sun stands in front of the map (1) or behind it (-1), against the map's own size `reach`.
 */
export function lightFrom(world, sun, reach) {
  const dx = sun.x - world.x, dy = sun.y - world.y, dz = (sun.depth ?? 0) * reach * 2.5;
  const n = Math.hypot(dx, dy, dz);
  return n < 1e-6 ? [0, 0, 1] : [dx / n, dy / n, dz / n];
}

/** The size of the picture a part is made into: as large as the area it covers, up to `most` on its longer side. */
export function textureSize(width, height, most = 2048) {
  const k = Math.min(1, most / Math.max(width, height, 1));
  return [Math.max(16, Math.round(width * k)), Math.max(16, Math.round(height * k))];
}

/* ---------- Shader text shared by the parts ---------- */

const VERT = `
precision highp float;
attribute vec2 aVertexPosition; attribute vec2 aUv;
uniform mat3 projectionMatrix; uniform mat3 translationMatrix;
varying vec2 vUv;
void main(){ vUv = aUv; gl_Position = vec4((projectionMatrix * translationMatrix * vec3(aVertexPosition, 1.0)).xy, 0.0, 1.0); }`;

export const NOISE = `
precision highp float;
float hash21(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec2 hash22(vec2 p){ vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
float hash31(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
vec3 hash33(vec3 p){ p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
mat2 rot(float a){ float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
vec2 grad2(vec2 i){ float a = 6.2831853 * hash21(i); return vec2(cos(a), sin(a)); }
float gnoise(vec2 p){
  vec2 i = floor(p), f = fract(p); vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = dot(grad2(i), f), b = dot(grad2(i + vec2(1.0, 0.0)), f - vec2(1.0, 0.0));
  float c = dot(grad2(i + vec2(0.0, 1.0)), f - vec2(0.0, 1.0)), d = dot(grad2(i + vec2(1.0, 1.0)), f - vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y) * 1.41;
}
/* The same, repeating every "per" squares, so a texture made of it can be laid side by side. */
float pnoise(vec2 p, float per){
  vec2 i = floor(p), f = fract(p); vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 i0 = mod(i, per), i1 = mod(i + 1.0, per);
  float a = dot(grad2(i0), f), b = dot(grad2(vec2(i1.x, i0.y)), f - vec2(1.0, 0.0));
  float c = dot(grad2(vec2(i0.x, i1.y)), f - vec2(0.0, 1.0)), d = dot(grad2(i1), f - vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y) * 1.41;
}
float fbm(vec2 p){ float s = 0.0, a = 0.5; for ( int i = 0; i < 6; i++ ) { s += a * gnoise(p); p = rot(0.6) * p * 2.03 + vec2(17.3, 9.1); a *= 0.5; } return s; }
float fbm3(vec2 p){ float s = 0.0, a = 0.5; for ( int i = 0; i < 3; i++ ) { s += a * gnoise(p); p = rot(0.6) * p * 2.03 + vec2(17.3, 9.1); a *= 0.5; } return s; }
float pfbm(vec2 p, float per){ float s = 0.0, a = 0.5; for ( int i = 0; i < 5; i++ ) { s += a * pnoise(p, per); p *= 2.0; per *= 2.0; a *= 0.5; } return s; }
float ridged(vec2 p){ float s = 0.0, a = 0.5; for ( int i = 0; i < 6; i++ ) { float n = 1.0 - abs(gnoise(p)); s += a * n * n; p = rot(0.6) * p * 2.07 + vec2(5.3, 31.7); a *= 0.5; } return s; }
float vnoise3(vec3 p){
  vec3 i = floor(p), f = fract(p); vec3 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash31(i), hash31(i + vec3(1,0,0)), u.x), mix(hash31(i + vec3(0,1,0)), hash31(i + vec3(1,1,0)), u.x), u.y),
             mix(mix(hash31(i + vec3(0,0,1)), hash31(i + vec3(1,0,1)), u.x), mix(hash31(i + vec3(0,1,1)), hash31(i + vec3(1,1,1)), u.x), u.y), u.z);
}
float fbm3d(vec3 p){ float s = 0.0, a = 0.5; for ( int i = 0; i < 7; i++ ) { s += a * vnoise3(p); p = p.yzx * 2.02 + vec3(13.1, 7.7, 21.3); a *= 0.5; } return s; }
float ridged3d(vec3 p){ float s = 0.0, a = 0.5; for ( int i = 0; i < 6; i++ ) { float n = 1.0 - abs(vnoise3(p) * 2.0 - 1.0); s += a * n * n; p = p.yzx * 2.05 + vec3(3.1, 17.7, 9.3); a *= 0.5; } return s; }
/* A grain finer than the screen can show, so faint glows fade without steps. */
vec3 grain(vec2 at){ return vec3((hash21(at) + hash21(at + 71.7) - 1.0) / 255.0); }
`;

/* ---------- Brightness ---------- */

/**
 * How a colour is made brighter or dimmer, as shader text: `gained(colour, gain)`. Below 1 it is a plain dimming. Above 1 the
 * faint parts gain the most and nothing passes white, so a bright backdrop is not a washed-out one and the stars keep their colours.
 * `gainOf` is the same sum for one number, for tests and for looks that work in JavaScript.
 */
export const GAIN = `
vec3 gained(vec3 c, float g){ return g > 1.0 ? c * g / (1.0 + (g - 1.0) * min(c, vec3(4.0))) : c * g; }`;
export function gainOf(value, gain) {
  return gain > 1 ? value * gain / (1 + (gain - 1) * Math.min(value, 4)) : value * gain;
}

/** A shader's text with the look's brightness worked into what it puts out: the one place every layer of every look passes. */
export function withGain(frag) {
  if ( !/void\s+main\s*\(\s*\)/.test(frag) || frag.includes("uGainAll") ) return frag;
  return `${frag.replace(/void\s+main\s*\(\s*\)/, "void mainAsMade()")}
uniform float uGainAll;${GAIN}
void main(){ mainAsMade(); gl_FragColor.rgb = gained(gl_FragColor.rgb, uGainAll); }`;
}

/* ---------- The stage a look is built on ---------- */

function quad(PIXI, width, height) {
  return new PIXI.Geometry()
    .addAttribute("aVertexPosition", [0, 0, width, 0, width, height, 0, height], 2)
    .addAttribute("aUv", [0, 0, 1, 0, 1, 1, 0, 1], 2)
    .addIndex([0, 1, 2, 0, 2, 3]);
}

/**
 * What a look is built in. Layers are added from back to front; `tick` gives the time to every one of them.
 * A look's `make` ends with `return stage.done()`.
 */
export class Stage {
  constructor({ width, height, seed, options, PIXI, renderer, gain = 1, photos = true }) {
    Object.assign(this, { width, height, seed, options: options ?? {}, PIXI, renderer, gain: Number(gain) || 1, photos: photos !== false });
    this.short = Math.min(width, height);
    this.view = new PIXI.Container();
    this.timed = [];     // shaders that are given the time
    this.tickers = [];   // parts that do more than that
    this.trash = [];     // textures to throw away
    this.loading = [];   // pictures still on their way
    this.pieces = {};    // what of the look can be put in place by hand, where it stands: { id: { x, y, radius } }
  }

  rand(salt) { return rng(this.seed, salt); }

  /** A rectangle drawn by a fragment shader. `uTime`, `uSize` and `uPx` (map pixels to one screen pixel) are filled in. */
  layer(frag, uniforms = {}, { width = this.width, height = this.height, blend = null, timed = true, vert = VERT, geometry = null } = {}) {
    const PIXI = this.PIXI;
    const shader = PIXI.Shader.from(vert, withGain(frag), { uSize: [width, height], uTime: 0, uPx: 1, uGainAll: this.gain, ...uniforms });
    const mesh = new PIXI.Mesh(geometry ?? quad(PIXI, width, height), shader);
    shader.update = () => {
      const m = mesh.worldTransform;
      shader.uniforms.uPx = mesh.fixedPx ?? (1 / Math.max(1e-4, Math.hypot(m.a, m.b)));
    };
    if ( blend ) mesh.blendMode = PIXI.BLEND_MODES[blend];
    if ( timed ) this.timed.push(shader);
    return mesh;
  }

  /** Put a part on the stage: a PIXI object, or `{ view, tick, destroy }`. */
  add(part, at = null) {
    const view = part.view ?? part;
    if ( at ) view.position.set(at.x, at.y);
    this.view.addChild(view);
    if ( part.tick ) this.tickers.push(part);
    return part;
  }

  /** Draw a shader once into a texture. Without a renderer (no map yet) the texture stays empty. */
  bake(frag, uniforms, width, height, { repeat = false, mipmap = false, into = null, at = null, clear = true, gain = false } = {}) {
    const PIXI = this.PIXI;
    const rt = into ?? PIXI.RenderTexture.create({ width, height, resolution: 1, scaleMode: PIXI.SCALE_MODES.LINEAR,
      wrapMode: repeat ? PIXI.WRAP_MODES.REPEAT : PIXI.WRAP_MODES.CLAMP, mipmap: mipmap ? PIXI.MIPMAP_MODES.ON : PIXI.MIPMAP_MODES.OFF });
    if ( !into ) this.trash.push(rt);
    if ( !this.renderer ) return rt;
    const w = at?.width ?? width, h = at?.height ?? height;
    // A texture shown by a layer gets its brightness there; one shown as a plain sprite (`gain`) gets it here.
    const shader = PIXI.Shader.from(VERT, gain ? withGain(frag) : frag, { uSize: [w, h], uTime: 0, uPx: 1, uGainAll: this.gain, ...uniforms });
    const mesh = new PIXI.Mesh(quad(PIXI, w, h), shader);
    if ( at ) mesh.position.set(at.x, at.y);
    this.renderer.render(mesh, { renderTexture: rt, clear });
    mesh.destroy();
    shader.destroy?.();
    return rt;
  }

  /** Draw a finished PIXI object once into a texture (the stars behind a black hole, to bend them). */
  snapshot(object, width, height, { x = 0, y = 0, scale = 1 } = {}) {
    const PIXI = this.PIXI;
    const rt = PIXI.RenderTexture.create({ width, height, resolution: 1, scaleMode: PIXI.SCALE_MODES.LINEAR });
    this.trash.push(rt);
    if ( !this.renderer ) return rt;
    const hold = new PIXI.Container();
    hold.addChild(object);
    hold.scale.set(scale); hold.position.set(-x * scale, -y * scale);
    object.children?.forEach?.(c => { c.fixedPx = 1 / scale; });
    object.fixedPx = 1 / scale;
    // The layer that shows this picture brightens it; it is taken as made, or it would be brightened twice.
    const asMade = o => { if ( o.shader?.uniforms && ("uGainAll" in o.shader.uniforms) ) o.shader.uniforms.uGainAll = 1; o.children?.forEach?.(asMade); };
    asMade(object);
    this.renderer.render(hold, { renderTexture: rt, clear: true });
    hold.removeChild(object);
    hold.destroy();
    return rt;
  }

  /** Smaller copies of a baked texture, so that it does not sparkle when drawn small. */
  mipmaps(rt) {
    try {
      const gl = this.renderer?.gl;
      if ( !gl ) return;
      this.renderer.texture.bind(rt.baseTexture, 0);
      gl.generateMipmap(gl.TEXTURE_2D);
    } catch ( err ) { /* without them it only sparkles a little */ }
  }

  done() {
    const stage = this;
    return {
      view: this.view,
      /* done once every picture the look waits for has come */
      ready: Promise.all(this.loading),
      pieces: this.pieces,
      tick(dt, t) {
        for ( const s of stage.timed ) s.uniforms.uTime = t;
        for ( const p of stage.tickers ) p.tick(dt, t);
      },
      destroy() {
        for ( const p of stage.tickers ) p.destroy?.();
        if ( !stage.view.destroyed ) stage.view.destroy({ children: true });
        for ( const t of stage.trash ) t.destroy(true);
        stage.timed.length = stage.tickers.length = stage.trash.length = 0;
      }
    };
  }
}

/* ---------- Stars ---------- */

const STARS = `${NOISE}
varying vec2 vUv;
uniform vec2 uSize, uShift; uniform float uTime, uPx, uSeed, uDensity, uTwinkle, uBright, uBandAmt, uFadeAmt, uHero;
uniform vec4 uBand, uFade; uniform vec3 uBase;
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y); }
float dens(vec2 p){
  float d = uDensity;
  float b = (dot(p, uBand.xy) - uBand.z) / uBand.w;
  d += uBandAmt * exp(-b * b) * (0.55 + 0.9 * vn(p / 340.0 + uSeed));
  float f = smoothstep(-uFade.w, uFade.w, dot(p, uFade.xy) - uFade.z);
  return d * mix(1.0, 0.035 + 0.965 * f, uFadeAmt);
}
vec3 tint(float h){
  vec3 warm = vec3(1.0, 0.74, 0.52), cool = vec3(0.62, 0.76, 1.0);
  return h < 0.5 ? mix(warm, vec3(1.0), smoothstep(0.0, 0.5, h)) : mix(vec3(1.0), cool, smoothstep(0.5, 1.0, h));
}
vec3 layer(vec2 p, float cell, float seed, float rad, float bright){
  p = rot(seed) * p;                                 /* each layer lies at its own angle, so their squares never line up */
  vec2 g = p / cell; float shove = hash21(vec2(floor(g.y), seed * 7.0));
  g.x += shove;                                      /* every row is pushed along by its own amount: no columns either */
  vec2 id = floor(g), f = fract(g), k = id + seed;
  float here = dens(rot(-seed) * ((id + vec2(0.5 - shove, 0.5)) * cell));
  /* from far away the stars of a layer are finer than the screen: they become an even haze of the same light */
  float haze = smoothstep(0.05, 0.16, 0.8 * uPx / cell);
  vec3 mist = vec3(0.93, 0.95, 1.0) * bright * min(here, 1.0) * 0.36 * 3.14159 * rad * rad / (cell * cell);
  if ( hash21(k * 1.31 + 7.7) > here ) return mist * haze;
  vec2 h = hash22(k);
  float mag = hash21(k + 41.3); mag = mag * mag * mag;
  float r = rad * (0.6 + 0.9 * mag), rr = max(r, 0.8 * uPx);
  float m = min(0.22, 1.7 * rr / cell);
  vec2 c = mix(vec2(m), vec2(1.0 - m), h), dv = (f - c) * cell;
  /* a star too near the edge of its square fades instead of being cut; from far away the finest ones merge into a haze */
  float room = min(min(c.x, 1.0 - c.x), min(c.y, 1.0 - c.y)) * cell / (1.7 * rr);
  float I = bright * (0.16 + 0.84 * mag) * (r * r) / (rr * rr) * smoothstep(0.35, 1.0, room);
  float tw = 1.0 + uTwinkle * 0.32 * sin(uTime * (0.7 + 2.3 * h.x) + h.y * 40.0);
  return mix(tint(hash21(k + 5.9)) * I * tw * exp(-dot(dv, dv) / (rr * rr)), mist, haze);
}
vec3 hero(vec2 p){
  float cell = 540.0; vec2 g = p / cell, id = floor(g), f = fract(g), k = id + uSeed * 3.7 + 300.0;
  if ( hash21(k * 1.31 + 7.7) > 0.5 * uHero * min(1.0, dens((id + 0.5) * cell) * 2.4 + 0.25) ) return vec3(0.0);
  vec2 h = hash22(k);
  float mag = hash21(k + 41.3);
  float r = 1.7 + 2.6 * mag * mag, rr = max(r, 0.8 * uPx);
  vec2 dv = (f - mix(vec2(0.2), vec2(0.8), h)) * cell;
  float d2 = dot(dv, dv), d = sqrt(d2);
  float tw = 1.0 + uTwinkle * 0.12 * sin(uTime * (0.4 + 1.1 * h.x) + h.y * 40.0);
  float core = exp(-d2 / (rr * rr)) * (r * r) / (rr * rr);
  float halo = 0.16 * exp(-d / (r * 3.2)) + 0.03 * exp(-d / (r * 11.0));
  float w = rr * rr * 0.35;
  float spikes = 0.10 * (exp(-abs(dv.x) / (r * 9.0)) * exp(-dv.y * dv.y / w) + exp(-abs(dv.y) / (r * 9.0)) * exp(-dv.x * dv.x / w));
  vec3 c = tint(hash21(k + 5.9));
  return (mix(c, vec3(1.0), 0.6) * core + c * (halo + spikes)) * tw * (0.55 + 0.45 * mag);
}
void main(){
  vec2 p = vUv * uSize + uShift;
  vec3 col = layer(p, 13.0, uSeed, 0.95, 0.42) + layer(p, 27.0, uSeed + 100.7, 1.25, 0.72) + layer(p, 67.0, uSeed + 201.9, 1.7, 1.0) + hero(p);
  gl_FragColor = vec4(uBase + col * uBright + grain(gl_FragCoord.xy), 1.0);
}`;

/**
 * The stars. `density` 0..1 is how many of the faint ones there are; `band` is a brighter strip (the galaxy seen from
 * inside): `{ angle, at, width, amount }` with `at` and `width` as parts of the map's shorter side; `fade` empties one side:
 * `{ angle, at, soft, amount }`.
 */
export function stars(stage, { over = false, density = 0.3, bright = 1, twinkle = 1, hero = 1, band = null, fade = null, base = over ? [0, 0, 0] : [0.004, 0.006, 0.013], salt = "stars", width = stage.width, height = stage.height, shift = [0, 0] } = {}) {
  const r = stage.rand(salt), S = stage.short;
  const line = (o, wide) => {
    const a = o.angle ?? 0, n = [-Math.sin(a), Math.cos(a)];
    const through = [stage.width / 2 + n[0] * (o.at ?? 0) * S, stage.height / 2 + n[1] * (o.at ?? 0) * S];
    return [n[0], n[1], n[0] * through[0] + n[1] * through[1], Math.max(1, wide * S)];
  };
  // `over`: the stars lie over a photograph and only add their light to it.
  return stage.layer(STARS, {
    uSeed: r.range(1, 900), uDensity: density, uBright: bright, uTwinkle: twinkle, uHero: hero, uBase: base, uShift: shift,
    uBand: band ? line(band, band.width ?? 0.2) : [0, 1, 0, 1], uBandAmt: band?.amount ?? 0,
    uFade: fade ? line(fade, fade.soft ?? 0.25) : [0, 1, 0, 1], uFadeAmt: fade?.amount ?? 0
  }, { width, height, blend: over ? "ADD" : null });
}

/* ---------- Gas and dust ---------- */

const CLOUD_BAKE = `${NOISE}
varying vec2 vUv;
uniform vec2 uSize, uSeed, uAspect;
uniform float uScale, uWarp, uRidge, uLo, uHi, uSharp, uGain, uHue, uDust, uDustScale, uDustLo, uVeil, uShape, uEdge, uCut;
uniform vec4 uS0, uS1;
uniform vec3 uC0, uC1, uC2, uC3;
float shape(vec2 p, vec2 w){
  if ( uShape < 0.5 ) return 1.0;
  if ( uShape < 1.5 ) {               /* a blob: centre, radii */
    vec2 q = rot(-uS1.x) * (p - uS0.xy) / uS0.zw;
    return exp(-dot(q, q) * (1.0 + uEdge * w.x));
  }
  if ( uShape < 2.5 ) {               /* a band along a line: normal, offset, width */
    float d = (dot(p, uS0.xy) - uS0.z) / uS0.w + uEdge * w.x;
    return exp(-d * d);
  }
  if ( uShape < 3.5 ) {               /* a shell: centre, radius, width; uS1.x how much of the inside is filled */
    vec2 q = p - uS0.xy; float r = length(q) * (1.0 + uEdge * w.x);
    float d = (r - uS0.z) / uS0.w;
    return max(exp(-d * d), uS1.x * smoothstep(uS0.z, uS0.z * 0.2, r));
  }
  if ( uShape < 4.5 ) {               /* a bridge between two points, thinnest in the middle */
    vec2 a = uS0.xy, b = uS0.zw, ab = b - a; float t = clamp(dot(p - a, ab) / dot(ab, ab), 0.0, 1.0);
    float wide = uS1.x * (0.35 + 0.65 * pow(abs(t * 2.0 - 1.0), 1.5));
    float d = length(p - a - ab * t) / wide + uEdge * w.x;
    return exp(-d * d);
  }
  /* one side of the map: normal, offset, softness */
  return smoothstep(-uS0.w, uS0.w, dot(p, uS0.xy) - uS0.z + uEdge * w.x * uS0.w);
}
void main(){
  vec2 p = vUv * uAspect;                       /* the shorter side of the map is 1 */
  vec2 n = p * uScale + uSeed;
  vec2 w = vec2(fbm(n * 0.6 + 11.3), fbm(n * 0.6 + 47.1));
  vec2 q = n + uWarp * 0.6 * w;
  q += uWarp * 0.25 * vec2(fbm3(q * 1.9 + 3.7), fbm3(q * 1.9 + 19.9));
  float soft = clamp(0.5 + fbm(q) * 0.95 + 0.2 * w.x, 0.0, 1.0), sharp = ridged(q * 0.8) * 1.15;
  float f = mix(soft, sharp, uRidge) - (1.0 - shape(p, w)) * uCut;
  /* dense where the gas is thick, and a thin haze well beyond that, so that it has no outline */
  float d = pow(smoothstep(uLo, uHi, f), uSharp) * 0.85 + 0.22 * pow(smoothstep(uLo - 0.32, uHi, f), 2.0);
  vec3 col = mix(uC0, uC1, smoothstep(0.0, 0.5, d));
  col = mix(col, uC2, smoothstep(0.45, 1.0, d));
  col = mix(col, uC3, uHue * smoothstep(0.35, 0.75, fbm3(n * 0.45 + 91.0) * 0.5 + 0.5));
  float dust = uDust * smoothstep(uDustLo, uDustLo + 0.22, ridged(q * uDustScale + 57.0) * (0.6 + 0.8 * soft));
  vec3 light = col * d * uGain * 1.5 * (1.0 - 0.92 * dust);
  float veil = clamp(uVeil * d + dust * 0.9 * smoothstep(0.02, 0.3, d + uVeil), 0.0, 0.97);
  gl_FragColor = vec4(light * (1.0 - veil * 0.5) + grain(gl_FragCoord.xy), veil);
}`;

const CLOUD_SHOW = `${NOISE}
varying vec2 vUv;
uniform sampler2D uTex; uniform vec2 uSize, uCentre;
uniform float uTime, uGain, uFlow, uBreath, uBreathRate, uBreathWave;
uniform vec4 uFlashA, uFlashB; uniform vec3 uFlashTint;
void main(){
  float t = uTime;
  vec2 uv = vUv + uFlow * 0.0035 * vec2(sin(vUv.y * 9.0 + t * 0.11) + 0.5 * sin(vUv.y * 21.0 - t * 0.07 + 1.3), cos(vUv.x * 8.0 + t * 0.09) + 0.5 * cos(vUv.x * 19.0 + t * 0.06 + 0.7));
  vec4 c = texture2D(uTex, uv);
  vec2 away = (vUv - uCentre) * uSize / min(uSize.x, uSize.y);
  float k = uGain * (1.0 + uBreath * sin(t * uBreathRate - length(away) * uBreathWave));
  float thick = clamp(max(c.a, dot(c.rgb, vec3(1.6))), 0.0, 1.0);
  vec2 pa = (vUv * uSize - uFlashA.xy) / uFlashA.z, pb = (vUv * uSize - uFlashB.xy) / uFlashB.z;
  float flash = uFlashA.w * exp(-dot(pa, pa)) + uFlashB.w * exp(-dot(pb, pb));
  vec3 rgb = c.rgb * k + uFlashTint * flash * (0.15 + 0.85 * thick) * (0.6 + 0.4 * thick);
  gl_FragColor = vec4(rgb + grain(gl_FragCoord.xy) * step(0.002, c.a + rgb.r + rgb.g + rgb.b), c.a);
}`;

/**
 * A cloud of gas or dust over the whole map. Colours `c0` (thin) to `c2` (dense), `c3` mixed in by places (`hue`).
 * `veil` is how much the gas hides what is behind it; `dust` cuts dark lanes. `shape` keeps it to a part of the map:
 * `{ kind: "blob", x, y, rx, ry, angle }`, `{ kind: "band", angle, at, width }`, `{ kind: "shell", x, y, radius, width, fill }`,
 * `{ kind: "bridge", ax, ay, bx, by, width }`, `{ kind: "side", angle, at, soft }`: all in parts of the map's shorter side,
 * measured from its top left corner.
 * What comes back is drawn over the stars; `flash(n, x, y, radius, strength)` lights it from inside.
 */
export function cloud(stage, { cut = 0.55, scale = 2.2, warp = 0.9, ridge = 0, lo = 0.42, hi = 0.85, sharp = 1.3, gain = 0.5, hue = 0.5, dust = 0, dustScale = 1.6, dustLo = 0.5, veil = 0, edge = 0.5,
  c0 = [0.1, 0.12, 0.3], c1 = [0.3, 0.2, 0.5], c2 = [0.9, 0.6, 0.6], c3 = [0.1, 0.4, 0.5], shape = null, most = 2048, flow = 1, breath = 0, breathRate = 0.7, breathWave = 5, centre = [0.5, 0.5], salt = "cloud", blend = null } = {}) {
  const r = stage.rand(salt), S = stage.short, aspect = [stage.width / S, stage.height / S];
  let uShape = 0, uS0 = [0, 0, 1, 1], uS1 = [0, 0, 0, 0];
  if ( shape?.kind === "blob" ) { uShape = 1; uS0 = [shape.x, shape.y, shape.rx, shape.ry ?? shape.rx]; uS1 = [shape.angle ?? 0, 0, 0, 0]; }
  else if ( shape?.kind === "band" ) { const a = shape.angle ?? 0, n = [-Math.sin(a), Math.cos(a)]; uShape = 2; uS0 = [n[0], n[1], n[0] * (aspect[0] / 2) + n[1] * (aspect[1] / 2) + (shape.at ?? 0), shape.width ?? 0.2]; }
  else if ( shape?.kind === "shell" ) { uShape = 3; uS0 = [shape.x, shape.y, shape.radius, shape.width ?? 0.05]; uS1 = [shape.fill ?? 0, 0, 0, 0]; }
  else if ( shape?.kind === "bridge" ) { uShape = 4; uS0 = [shape.ax, shape.ay, shape.bx, shape.by]; uS1 = [shape.width ?? 0.1, 0, 0, 0]; }
  else if ( shape?.kind === "side" ) { const a = shape.angle ?? 0, n = [-Math.sin(a), Math.cos(a)]; uShape = 5; uS0 = [n[0], n[1], n[0] * (aspect[0] / 2) + n[1] * (aspect[1] / 2) + (shape.at ?? 0), shape.soft ?? 0.3]; }
  const [tw, th] = textureSize(stage.width, stage.height, most);
  const texture = stage.bake(CLOUD_BAKE, { uSeed: [r.range(0, 200), r.range(0, 200)], uAspect: aspect, uScale: scale, uWarp: warp, uRidge: ridge, uLo: lo, uHi: hi, uSharp: sharp, uGain: gain,
    uCut: cut, uHue: hue, uDust: dust, uDustScale: dustScale, uDustLo: dustLo, uVeil: veil, uShape, uEdge: edge, uS0, uS1, uC0: c0, uC1: c1, uC2: c2, uC3: c3 }, tw, th);
  const mesh = stage.layer(CLOUD_SHOW, { uTex: texture, uGain: 1, uFlow: flow, uBreath: breath, uBreathRate: breathRate, uBreathWave: breathWave, uCentre: centre,
    uFlashA: [0, 0, 1, 0], uFlashB: [0, 0, 1, 0], uFlashTint: [0.6, 0.7, 1] }, { blend });
  mesh.texture = texture;
  mesh.flash = (n, x, y, radius, strength) => { mesh.shader.uniforms[n ? "uFlashB" : "uFlashA"] = [x, y, Math.max(1, radius), strength]; };
  return mesh;
}

/* ---------- A sun ---------- */

const SUN = `${NOISE}
varying vec2 vUv;
uniform float uTime, uCore, uPower; uniform vec3 uTint;
void main(){
  vec2 p = vUv * 2.0 - 1.0; float r = length(p), a = atan(p.y, p.x);
  float edge = 1.0 - smoothstep(0.55, 1.0, r);
  float core = smoothstep(uCore, uCore * 0.72, r);
  float x = r / uCore;
  float glow = 1.0 / (1.0 + x * x * 1.3) + 0.5 * exp(-x * 0.55);
  float rays = 0.5 + 0.5 * gnoise(vec2(a * 5.0, uTime * 0.05)) + 0.35 * gnoise(vec2(a * 17.0 + 3.0, uTime * 0.08 + 9.0));
  float spikes = pow(abs(cos(a * 2.0 + 0.4)), 60.0) * 0.5 + pow(abs(cos(a * 2.0 + 0.4 + 1.5708)), 60.0) * 0.5;
  float streak = (0.10 * rays + 0.22 * spikes) * exp(-x * 0.22);
  vec3 col = vec3(1.0) * core + mix(uTint, vec3(1.0), 0.35) * glow * 0.85 * (1.0 - core) + uTint * streak;
  col *= edge * uPower;
  gl_FragColor = vec4(col + grain(gl_FragCoord.xy) * edge, 0.0);
}`;

/** A sun: a white disc of `radius` pixels and its glare, in its colour. */
export function sun(stage, { radius = 40, tint = [1, 0.95, 0.85], power = 1, reach = 16 } = {}) {
  const size = radius * 2 * reach;
  const mesh = stage.layer(SUN, { uCore: 1 / reach, uTint: tint, uPower: power }, { width: size, height: size });
  mesh.pivot.set(size / 2, size / 2);
  return mesh;
}

/* ---------- A world ---------- */


const VOLUME = `/* the noise of the baked maps comes out of a small picture of chance instead of being worked out afresh at every use:
   the same fields, a fraction of the program (a world's maps would otherwise take seconds to prepare the first time) */
uniform sampler2D uVol;
float vnoiseT(vec3 p){
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  vec2 uv = i.xy + f.xy + 0.5;
  return mix(texture2D(uVol, (uv + vec2(37.0, 17.0) * i.z) / 256.0).r, texture2D(uVol, (uv + vec2(37.0, 17.0) * (i.z + 1.0)) / 256.0).r, f.z);
}
#define vnoise3 vnoiseT
float fbm3dT(vec3 p){ float s = 0.0, a = 0.5; for ( int i = 0; i < 7; i++ ) { s += a * vnoise3(p); p = p.yzx * 2.02 + vec3(13.1, 7.7, 21.3); a *= 0.5; } return s; }
float ridged3dT(vec3 p){ float s = 0.0, a = 0.5; for ( int i = 0; i < 6; i++ ) { float n = 1.0 - abs(vnoise3(p) * 2.0 - 1.0); s += a * n * n; p = p.yzx * 2.05 + vec3(3.1, 17.7, 9.3); a *= 0.5; } return s; }
#define fbm3d fbm3dT
#define ridged3d ridged3dT
`;

/** The picture of chance the baked maps take their noise from: always the same one. */
let volume = null;
function volumeOf(PIXI) {
  if ( volume?.baseTexture ) return volume;
  const r = rng(90210, "volume"), data = new Uint8Array(256 * 256 * 4);
  for ( let k = 0; k < data.length; k += 4 ) { data[k] = data[k + 1] = data[k + 2] = Math.floor(r() * 256); data[k + 3] = 255; }
  volume = PIXI.Texture.fromBuffer(data, 256, 256, { wrapMode: PIXI.WRAP_MODES.REPEAT, scaleMode: PIXI.SCALE_MODES.LINEAR, mipmap: PIXI.MIPMAP_MODES.OFF });
  return volume;
}

/**
 * A world made by code, drawn once as a map of its whole sphere (longitude across, latitude down), so that it can turn.
 * The seed's noise is taken in three dimensions at each point of the sphere: no seam, nothing gathering at the poles.
 * One shader for each kind, so that none is larger than it must be:
 * 0 rock, 1 desert, 2 ice, 3 sea and land, 4 jungle, 5 a giant of gas, 6 a world covered by one city, 7 a world of lava.
 * `heights` makes the second map instead: how high the ground stands, for the shading of its relief under a moving sun.
 */
const worldBake = (kind, heights = 0) => `#define KIND ${kind}
#define HEIGHTS ${heights}
${NOISE}
${VOLUME}varying vec2 vUv;
uniform vec3 uSeed, uA, uB, uC, uD; uniform float uSea, uBands, uCaps, uOct, uFine;
uniform vec4 uStorm, uBreak;
/* as fine as the size of the world on the map asks for */
float land(vec3 p){ float s = 0.0, a = 0.5; for ( int i = 0; i < 12; i++ ) { if ( float(i) >= uOct ) break; s += a * vnoise3(p); p = p.yzx * 2.02 + vec3(13.1, 7.7, 21.3); a *= 0.5; } return s; }
/* thin wandering lines, as rivers and canyons run: where a slow field crosses its middle */
float soft(vec3 p){ return 0.57 * vnoise3(p) + 0.29 * vnoise3(p.yzx * 2.1 + 5.3) + 0.14 * vnoise3(p.zxy * 4.3 + 9.1); }
float fbm4(vec3 p){ return 0.52 * vnoise3(p) + 0.26 * vnoise3(p.yzx * 2.03 + 13.1) + 0.13 * vnoise3(p.zxy * 4.1 + 7.7) + 0.09 * vnoise3(p * 8.3 + 21.3); }
float crest(vec3 p){ float a = 1.0 - abs(vnoise3(p) * 2.0 - 1.0), b = 1.0 - abs(vnoise3(p.yzx * 2.05 + 5.1) * 2.0 - 1.0), c = 1.0 - abs(vnoise3(p.zxy * 4.2 + 3.7) * 2.0 - 1.0); return 0.55 * a * a + 0.3 * b * b + 0.15 * c * c; }
float lines(vec3 p, float wide){ return 1.0 - smoothstep(0.0, wide, abs(soft(p) - 0.5)); }
/* three slow fields to bend a place by, so that outlines wander as coasts do */
vec3 bend(vec3 q, float f){ return vec3(fbm4(q * f + uSeed + 3.1), fbm4(q * f + uSeed.zxy + 17.7), fbm4(q * f + uSeed.yzx + 41.3)) - 0.5; }
/* the great shapes of a world: a handful of basins and uplands, their outlines ragged at every size */
vec3 bent;                                              /* the bending of the place last asked for, for whatever is drawn on it */
float continents(vec3 q, float f){
  vec3 w = bend(q, f * 0.8), p = q + 0.62 * w; bent = w;
  return land(p * f + uSeed * 1.7) + 0.12 * (fbm4(p * f * 4.0 + 2.4 * w + uSeed) - 0.5) + 0.035 * (crest(p * f * 9.0 + uSeed) - 0.4);
}
#if KIND == 0
float craters(vec3 q, float size){
  vec3 g = q * size, i = floor(g - 0.5), f = g - i; float best = 9.0;
  for ( int x = 0; x <= 1; x++ ) for ( int y = 0; y <= 1; y++ ) for ( int z = 0; z <= 1; z++ ) {
    vec3 o = vec3(float(x), float(y), float(z)); vec3 h = hash33(i + o + uSeed);
    best = min(best, length(o + 0.25 + 0.5 * h - f) / (0.10 + 0.24 * h.x * h.x));
  }
  return best;
}
float height(vec3 q){
  float c1 = craters(q, 3.2), c2 = craters(q + 7.0, 9.0 * uFine);
  return land(q * 2.3 + uSeed)
    + 0.10 * smoothstep(0.75, 1.0, c1) * (1.0 - smoothstep(1.0, 1.25, c1)) - 0.16 * (1.0 - smoothstep(0.0, 0.95, c1))
    + 0.05 * smoothstep(0.7, 1.0, c2) * (1.0 - smoothstep(1.0, 1.3, c2)) - 0.07 * (1.0 - smoothstep(0.0, 0.95, c2));
}
#elif KIND == 1
float height(vec3 q){ return continents(q, 1.5); }
#elif KIND == 2
float height(vec3 q){ return land(q * 1.8 + uSeed) - 0.25 * pow(ridged3d(q * 3.0 + uSeed), 3.0); }
#elif KIND < 5
float height(vec3 q){ return continents(q, 1.45); }
#elif KIND == 6
float height(vec3 q){ return 0.5 + 0.25 * vnoise3(q * 60.0 * uFine + uSeed) * smoothstep(0.3, 0.6, land(q * 3.0 + uSeed)); }
#elif KIND == 7
float height(vec3 q){ return land(q * 2.2 + uSeed) - 0.3 * pow(ridged3d(q * 4.0 + uSeed), 4.0); }
#else
float height(vec3 q){ return 0.5; }
#endif
void main(){
  float lon = (vUv.x - 0.5) * 6.2831853, lat = (vUv.y - 0.5) * 3.14159265;
  vec3 q = vec3(cos(lat) * sin(lon), sin(lat), cos(lat) * cos(lon));
  vec3 col = vec3(0.0); float lights = 0.0, alpha = 1.0;
  float h = height(q);
#if HEIGHTS == 1
  float water = 0.0;
  #if KIND == 3 || KIND == 4
  water = 1.0 - smoothstep(uSea - 0.004, uSea + 0.004, h);
  h = max(h, uSea);                                   /* the sea lies flat */
  #elif KIND == 1
  h = max(h, uSea - 0.02);                            /* and so does a basin's floor, a step below its shore */
  #endif
  gl_FragColor = vec4(clamp(h, 0.0, 1.0), water, 0.0, 1.0);
#else
#if KIND == 0
  /* pale cratered highlands, and the dark smooth plains that once flooded the low ground */
  float mare = 1.0 - smoothstep(0.44, 0.475, continents(q + 4.0, 1.4));
  col = mix(uA, uB, smoothstep(0.3, 0.72, h)) * (0.86 + 0.24 * crest(q * 13.0 + uSeed));
  col = mix(col, uC * (0.9 + 0.3 * fbm4(q * 5.0 + uSeed)), 0.82 * mare);
  float young = craters(q + 23.0, 2.1), ray = vnoise3(normalize(q + 0.02) * 31.0 + uSeed) * vnoise3(q * 9.0 + uSeed + 4.0);
  col += uD * (0.30 * (1.0 - smoothstep(0.9, 1.5, young)) + 0.55 * ray * (1.0 - smoothstep(1.0, 4.2, young)));      /* young craters and the rays thrown out of them */
  col *= 0.92 + 0.16 * vnoise3(q * 40.0 * uFine);
  if ( uBreak.w > 0.0 ) {
    /* a body broken open: one side torn away along a ragged line, deep cracks running in from the wound */
    float w = land(q * 2.3 + uSeed + 3.0) - 0.5;
    float here = dot(q, uBreak.xyz) + 0.9 * w + 0.12 * (vnoise3(q * 9.0 + uSeed) - 0.5);
    float edge = 0.62 - 0.6 * uBreak.w;
    alpha = smoothstep(edge + 0.012, edge - 0.012, here);
    float near = smoothstep(edge - 0.5, edge, here);
    float vein = 1.0 - abs(vnoise3(q * 4.5 + 2.0 * w + uSeed) * 2.0 - 1.0);
    float crack = smoothstep(1.0 - 0.16 * near * near, 1.0 - 0.04 * near * near, vein) * near;
    alpha *= 1.0 - smoothstep(0.6, 1.0, crack) * step(0.3, near);
    col *= 1.0 - 0.85 * crack;
    col *= 1.0 - 0.5 * smoothstep(edge - 0.10, edge, here);
  }
#elif KIND == 1
  /* colours: a the sand of the uplands, b their palest ground, c the dark floor of the basins, d the rust that stains whole regions */
  float shore = 0.0035 / uFine, dry = smoothstep(uSea - shore, uSea + shore, h), up = smoothstep(uSea, uSea + 0.22, h);
  vec3 w = bent;
  vec3 high = mix(uA, uB, smoothstep(0.38, 0.62, fbm4(q * 1.9 + 0.5 * w + uSeed + 9.0)));
  high = mix(high, uD, 0.6 * smoothstep(0.50, 0.66, fbm4(q * 2.7 + 0.8 * w + uSeed + 31.0)));
  high *= 0.97 + 0.06 * fbm4(q * 11.0 + 0.6 * w + uSeed);
  high *= 1.0 + 0.07 * (vnoise3(vec3(q.x * 4.0, q.y * 46.0, q.z * 4.0) + 3.0 * w + uSeed) - 0.5) * (1.0 - abs(q.y));   /* dune belts along the winds */
  float vein = lines(q * 3.1 + 0.9 * w + uSeed + 5.0, 0.007), wadi = lines(q * 7.0 + 1.4 * w + uSeed + 2.0, 0.011);
  high *= 1.0 - 0.07 * vein * smoothstep(0.50, 0.60, soft(q * 2.2 + uSeed + 61.0)) - 0.08 * wadi * smoothstep(0.48, 0.6, soft(q * 3.0 + uSeed + 55.0));   /* canyons, dry rivers */
  high = mix(high, uB * 1.06, 0.55 * (1.0 - smoothstep(0.0, 0.014, h - uSea)));                               /* pale shores */
  float grit = crest(q * 17.0 + 1.5 * w + uSeed + 8.0), scarp = lines(q * 5.0 + 1.2 * w + uSeed + 13.0, 0.012);
  high *= 0.93 + 0.11 * grit;                                                                                /* the grain of the land: ridges, dune fields */
  high = mix(high, uB * 1.05, 0.35 * scarp * up * smoothstep(0.45, 0.6, soft(q * 2.6 + uSeed + 71.0)));                                    /* pale scarps */
  high *= 0.96 + 0.08 * vnoise3(q * 42.0 * uFine);
  vec3 floor_ = uC * (0.80 + 0.40 * fbm4(q * 6.0 + 1.5 * w + uSeed + 2.0));
  floor_ = mix(floor_, mix(uC, uA, 0.5), 0.45 * smoothstep(0.54, 0.68, soft(q * 4.0 + w + uSeed + 77.0)));    /* drifts of sand on the floor */
  floor_ *= 1.0 - 0.25 * smoothstep(0.03, 0.12, uSea - h);
  col = mix(floor_, high, dry);
  col = mix(col, vec3(0.92, 0.9, 0.86), uCaps * smoothstep(0.88, 0.96, abs(q.y) + 0.08 * (h - 0.5)));
#elif KIND == 2
  col = mix(uA, uB, smoothstep(0.3, 0.75, h));
  float crack = pow(ridged3d(q * 3.0 + uSeed), 5.0) + 0.6 * pow(ridged3d(q * 8.0 + uSeed + 3.0), 6.0);
  col = mix(col, uC, clamp(crack * 1.6, 0.0, 0.85));
  col = mix(col, uD, 0.45 * smoothstep(0.46, 0.52, continents(q + 2.0, 1.4)));
  col = mix(col, vec3(0.96, 0.97, 0.99), 0.6 * smoothstep(0.55, 0.9, abs(q.y) + 0.2 * (h - 0.5)));
  col *= 0.90 + 0.16 * crest(q * 14.0 + uSeed + 6.0);
#elif KIND < 5
  /* colours: a the sea, b the green lowland, c the dry land, d the high ground */
  float shore = 0.004 / uFine, ground_ = smoothstep(uSea - shore, uSea + shore, h), depth = uSea - h, lat_ = abs(q.y);
  vec3 w = bent;
  vec3 sea = mix(uA, uA * 0.42, smoothstep(0.0, 0.14, depth));
  vec3 shelf = uA * 1.2 + vec3(0.03, 0.12, 0.11);
  sea = mix(sea, shelf, (KIND == 3 ? 0.8 : 0.5) * (1.0 - smoothstep(0.0, 0.03, depth)));                      /* shelf seas */
  float rain = fbm4(q * 2.4 + 0.7 * w + uSeed + 13.0) + (KIND == 3 ? 0.10 * cos(lat_ * 7.5) : 0.10);            /* wet at the line and in the middle latitudes */
  float tall = smoothstep(uSea + 0.10, uSea + 0.26, h);
  vec3 ground = mix(uC, uB, smoothstep(0.44, 0.60, rain));
  ground = mix(ground, ground * vec3(0.74, 0.88, 0.70), 0.6 * smoothstep(0.45, 0.62, fbm4(q * 7.0 + w + uSeed)));   /* forest */
  ground = mix(ground, uD, tall);
  ground = mix(ground, vec3(0.90, 0.92, 0.95), uCaps * smoothstep(uSea + 0.26, uSea + 0.34, h + 0.12 * lat_));  /* snow on the heights */
  ground *= 0.84 + 0.28 * crest(q * 15.0 + w + uSeed + 8.0);
  float river = lines(q * 4.0 + 1.0 * w + uSeed + 3.0, 0.009) * (1.0 - tall) * smoothstep(0.42, 0.56, rain);
  float lake = smoothstep(0.70, 0.72, fbm4(q * 9.0 + uSeed + 40.0)) * (1.0 - tall);
  ground = mix(ground, shelf * 0.8, max(0.65 * river, lake));
  col = mix(sea, ground, ground_);
  float ice = smoothstep(0.80, 0.86, abs(q.y) + 0.12 * (fbm4(q * 4.0 + uSeed) - 0.5)) * uCaps;
  col = mix(col, vec3(0.93, 0.95, 0.97), ice);
  /* towns: clusters of small lights near the coasts and in the lowlands */
  float region = smoothstep(0.52, 0.66, fbm4(q * 3.1 + uSeed + 31.0));
  float town = smoothstep(0.62, 0.8, vnoise3(q * 60.0 * uFine + uSeed)) * smoothstep(0.45, 0.9, vnoise3(q * 210.0 * uFine));
  float coast = 1.0 - smoothstep(0.0, 0.07, h - uSea), road = lines(q * 8.0 + w + uSeed + 21.0, 0.012);
  lights = (region * (town + 0.16 * vnoise3(q * 24.0 * uFine + uSeed)) * (0.45 + 0.9 * coast) + 0.5 * road * smoothstep(0.4, 0.6, region)) * ground_ * (1.0 - ice) * (1.0 - smoothstep(uSea + 0.10, uSea + 0.2, h));
#elif KIND == 5
  /* a giant of gas: bands, eddies, one great storm */
  vec3 s = q; float lon0 = uStorm.x;
  vec2 away = vec2(mod(lon - lon0 + 3.14159265, 6.2831853) - 3.14159265, s.y - uStorm.y);
  float e = length(away / vec2(uStorm.z * 1.7, uStorm.z));
  float inStorm = exp(-e * e * 1.2) * uStorm.w;
  away = rot(inStorm * 4.5) * away;
  s.y = clamp(uStorm.y + away.y, -1.0, 1.0); float lonS = lon0 + away.x, across = sqrt(max(0.0, 1.0 - s.y * s.y));
  s.x = sin(lonS) * across; s.z = cos(lonS) * across;       /* by place, not by longitude: nothing gathers at the poles */
  float wave = fbm3d(vec3(s.x * 1.4, s.y * 5.0, s.z * 1.4) + uSeed);
  float y = s.y + 0.04 * (wave - 0.5) + 0.010 * sin(s.x * 9.0 + s.y * 40.0);
  float band = fbm3d(vec3(0.0, y * uBands, 0.0) + uSeed * 3.0);
  float fine = land(vec3(s.x * 2.2, y * uBands * 4.0, s.z * 2.2) + uSeed);
  float eddy = land(vec3(s.x * 8.0 + 4.0 * wave, y * 30.0, s.z * 8.0) + uSeed);
  float curl = land(vec3(s.x * 22.0 + 9.0 * eddy, y * 70.0 + 3.0 * wave, s.z * 22.0) + uSeed);
  float v = clamp((band - 0.5) * 3.2 + 0.5 + 0.30 * (fine - 0.5) + 0.34 * (eddy - 0.5) + 0.2 * (curl - 0.5), 0.0, 1.0);
  col = v < 0.33 ? mix(uA, uB, v / 0.33) : v < 0.66 ? mix(uB, uC, (v - 0.33) / 0.33) : mix(uC, uD, (v - 0.66) / 0.34);
  col = mix(col, mix(uA, uD, 0.35) * vec3(1.15, 0.8, 0.7), inStorm * (0.55 + 0.45 * eddy));
  col *= 1.0 - 0.25 * uStorm.w * smoothstep(0.5, 1.0, e) * (1.0 - smoothstep(1.0, 1.5, e));
  col = mix(col, col * vec3(0.72, 0.78, 0.9), smoothstep(0.7, 1.0, abs(s.y)));
#elif KIND == 6
  /* one city from pole to pole: grey districts cut by darker canyons, every one of them lit at night */
  float district = land(q * 3.0 + uSeed), block = vnoise3(q * 70.0 * uFine + uSeed), fine = vnoise3(q * 240.0 * uFine);
  float canyon = pow(ridged3d(q * 7.0 + uSeed), 5.0);
  col = mix(uA, uB, smoothstep(0.3, 0.7, district)) * (0.82 + 0.36 * block);
  col = mix(col, uC, 0.6 * canyon);
  col = mix(col, uD, 0.25 * smoothstep(0.6, 0.8, land(q * 1.3 + uSeed + 9.0)));
  float shape = continents(q + 6.0, 1.7), waste = 1.0 - smoothstep(0.40, 0.44, shape);                       /* the old seas: dark industry, the brightest districts along their shores */
  col = mix(col, uC * 1.2, 0.55 * waste);
  float web = smoothstep(0.25, 0.75, district) * (0.30 + 0.70 * smoothstep(0.35, 0.8, block)) * (0.55 + 0.45 * fine) * (1.0 - 0.7 * waste) + 0.5 * exp(-abs(shape - 0.45) * 70.0) * (0.5 + 0.5 * block);
  float artery = pow(ridged3d(q * 12.0 * sqrt(uFine) + uSeed + 4.0), 7.0);
  lights = clamp(web * 0.85 + artery * 0.9 + canyon * 0.5, 0.0, 1.0);
#else
  /* a crust of dark rock over fire: glowing cracks, and seas of lava in the low ground */
  float cracks = pow(ridged3d(q * 4.0 + uSeed), 7.0) + 0.5 * pow(ridged3d(q * 11.0 + uSeed + 2.0), 8.0);
  float seas = smoothstep(0.585, 0.615, continents(q + 3.0, 1.5));
  lights = clamp(cracks * 1.3 + seas * (0.30 + 0.70 * smoothstep(0.35, 0.65, fbm4(q * 7.0 + uSeed + 3.0))), 0.0, 1.0);
  col = mix(uA, uB, smoothstep(0.3, 0.75, h)) * (0.85 + 0.3 * vnoise3(q * 40.0 * uFine));
  col = mix(col, uC, 0.3 * lights);
  col = mix(col, uD, 0.3 * smoothstep(0.6, 0.85, land(q * 5.0 + uSeed + 11.0)));
#endif
  gl_FragColor = vec4(col * alpha, (KIND == 3 || KIND == 4 || KIND >= 6) ? lights : alpha);
#endif
}`;

const CLOUD_SKIN = `${NOISE}
varying vec2 vUv; uniform vec2 uSeed;
void main(){
  vec2 p = vUv * 4.0;
  vec2 w = vec2(pfbm(p + uSeed, 4.0), pfbm(p + uSeed + 2.7, 4.0));
  float a = pfbm(p * vec2(1.0, 2.0) + 1.6 * w + uSeed, 4.0) * 0.5 + 0.5;
  float b = pfbm(p * 2.0 + 2.2 * w + uSeed + 9.0, 8.0) * 0.5 + 0.5;
  gl_FragColor = vec4(vec3(a * 0.75 + b * 0.35), 1.0);
}`;

/**
 * The weather of a whole world, baked once as a map of its sphere: systems that gather and thin out, sheets drawn out along
 * the winds, small broken cloud, and a few storms that wind everything near them round their eye.
 */
const CLOUD_MAP = `${NOISE}
${VOLUME}float fbm4(vec3 p){ return 0.52 * vnoise3(p) + 0.26 * vnoise3(p.yzx * 2.03 + 13.1) + 0.13 * vnoise3(p.zxy * 4.1 + 7.7) + 0.09 * vnoise3(p * 8.3 + 21.3); }
varying vec2 vUv; uniform vec3 uSeed; uniform vec4 uCyc0, uCyc1, uCyc2; uniform float uStreak, uBelts, uMass, uWisp;
vec3 swirl(vec3 q, vec4 c){
  float a = c.w * exp(-(1.0 - dot(q, c.xyz)) * 48.0), co = cos(a);
  return q * co + cross(c.xyz, q) * sin(a) + c.xyz * dot(c.xyz, q) * (1.0 - co);
}
float eye(vec3 q, vec4 c){ float d = 1.0 - dot(q, c.xyz); return step(0.01, abs(c.w)) * (0.12 * exp(-d * 60.0) - 0.5 * exp(-d * 16000.0)); }
void main(){
  float lon = (vUv.x - 0.5) * 6.2831853, lat = (vUv.y - 0.5) * 3.14159265;
  vec3 q = vec3(cos(lat) * sin(lon), sin(lat), cos(lat) * cos(lon));
  vec3 s = swirl(swirl(swirl(q, uCyc0), uCyc1), uCyc2);
  /* the belts of wind: each band of latitude slides east or west past its neighbours, and shears what lies across it */
  s.xz = rot(uBelts * 0.5 * sin(s.y * 6.5 + uSeed.x)) * s.xz;
  /* a slow bending, and a quicker one bent by the first: eddies upon eddies */
  vec3 w = vec3(fbm4(s * 1.7 + uSeed), fbm4(s * 1.7 + uSeed + 11.3), fbm4(s * 1.7 + uSeed + 23.7)) - 0.5;
  vec3 w2 = vec3(fbm4(s * 4.2 + 2.0 * w + uSeed + 31.0), fbm4(s * 4.2 + 2.0 * w + uSeed + 47.0), fbm4(s * 4.2 + 2.0 * w + uSeed + 59.0)) - 0.5;
  float systems = fbm4(s * 1.5 + 0.9 * w + uSeed + 5.0);
  vec3 along = vec3(s.x, s.y * (1.0 + uStreak), s.z);                     /* drawn out along the winds */
  float sheet = fbm3d(along * 2.3 + 1.6 * w + 0.5 * w2 + uSeed);
  float puffs = fbm3d(along * 6.5 + 2.2 * w + 1.2 * w2 + uSeed + 7.0);
  float small = fbm4(s * 30.0 + 3.0 * w2 + uSeed);
  float gaps = 1.0 - abs(vnoise3(s * 19.0 + 4.0 * w2 + uSeed + 3.0) * 2.0 - 1.0);   /* the lanes between cells */
  float mass = sheet * 0.40 + puffs * 0.38 + small * 0.22 + 1.1 * (systems - 0.5) - 0.10 * gaps * gaps + uMass + eye(q, uCyc0) + eye(q, uCyc1) + eye(q, uCyc2);
  /* high thin cloud: long streaks in places of their own */
  vec3 high = vec3(s.x, s.y * (2.2 + 1.1 * uStreak), s.z);
  float wisp = fbm3d(high * 5.2 + 2.6 * w + 1.6 * w2 + uSeed + 77.0) * 1.05 - 0.15 + small * 0.10 + 1.1 * (fbm4(s * 2.1 + 0.9 * w + uSeed + 90.0) - 0.5) + 0.5 * (systems - 0.5) + uWisp;
  gl_FragColor = vec4(clamp(mass, 0.0, 1.0), clamp(wisp, 0.0, 1.0), 0.0, 1.0);
}`;

const WORLD = `${NOISE}
varying vec2 vUv;
uniform sampler2D uTex, uHigh, uSkin, uSky;
uniform mat3 uTurn, uCloudTurn;
uniform vec4 uTexRect; uniform vec3 uL1, uC1, uL2, uC2, uAirTint, uCloudTint, uGlowTint, uShear;
uniform float uTime, uPx, uR, uPad, uPicture, uCutout, uAir, uAirThick, uClouds, uLights, uGlowDay, uAmbient, uReady, uLimb, uRelief, uDetail, uFine;
/* detail finer than the world's map holds, worked out where it is looked at: only for a world far larger than the map */
float finer(vec3 p){ return vnoise3(p) * 0.45 + vnoise3(p * 2.3 + 7.0) * 0.32 + vnoise3(p * 5.9 + 3.0) * 0.23 - 0.5; }
float lit(float d, float wrap){ return clamp((d + wrap) / (1.0 + wrap), 0.0, 1.0); }
vec2 mapOf(vec3 s);
/* how much cloud stands over a point of the disc: the clouds are a shell of their own, turning at their own rate */
float skyAt(vec3 n){
  vec3 cs = uCloudTurn * n; vec4 m = texture2D(uSky, mapOf(cs));
  float thin = mix(0.74, 0.40, uClouds), mass = m.r, wisp = m.g;
  if ( uFine > 0.0 ) { float f = finer(cs * uFine * 0.7 + 17.0); mass += 0.12 * f; wisp += 0.10 * f; }   /* billows at the size they are seen */
  /* no edge anywhere: a veil that thickens into a body, and thin high cloud over and beside it */
  float body = smoothstep(thin - 0.07, thin + 0.16, mass) * (0.30 + 0.70 * smoothstep(thin - 0.02, thin + 0.26, mass));
  float high = 0.8 * smoothstep(thin + 0.01, thin + 0.24, wisp);
  return clamp(body + high * (1.0 - body), 0.0, 1.0);
}
vec2 mapOf(vec3 s){ return vec2(atan(s.x, s.z) / 6.2831853 + 0.5, asin(clamp(s.y, -1.0, 1.0)) / 3.14159265 + 0.5); }
void main(){
  vec2 p = (vUv * 2.0 - 1.0) * uPad; float r = length(p), aa = 1.5 * uPx / uR;
  vec3 col = vec3(0.0); float cover = 0.0;
  float wrap = mix(0.03, 0.2, uAir);
  if ( r < 1.0 ) {
    float z = sqrt(1.0 - r * r); vec3 n = vec3(p, z), ground; float glow = 0.0, relief = 0.0, water = 0.0, emboss = 0.0;
    if ( uPicture > 0.5 ) {
      /* the GM's flat picture: it does not turn */
      vec4 t = texture2D(uTex, (p * 0.5 + 0.5 - uTexRect.xy) / uTexRect.zw);
      cover = t.a; ground = t.rgb / max(t.a, 0.001);
    } else {
      /* the surface turns beneath the light: the point of the sphere under this pixel, then its place on the map */
      vec3 s = uTurn * n; vec2 uv = mapOf(s); float fine = 0.0;
      if ( uFine > 0.0 ) {
        /* coasts and edges get their small bays and points; the ground its grain */
        fine = finer(s * uFine);
        uv += vec2(fine, vnoise3(s * uFine * 1.7 + 31.0) - 0.5) * vec2(0.5, 1.0) * (0.012 / uFine);
        /* and its small shapes, seen by the light that falls across them */
        vec3 fp = s * uFine * 4.6, fl = fp + uTurn * normalize(uL1 - n * dot(uL1, n) + vec3(1e-4)) * 0.3;
        emboss = ((vnoise3(fl) - vnoise3(fp)) * 0.6 + (vnoise3(fl.yzx * 2.3 + 3.0) - vnoise3(fp.yzx * 2.3 + 3.0)) * 0.4) * smoothstep(-0.12, 0.16, fine);
      }
      /* a giant's bands slide past one another, except where its great storm sits */
      uv.x += uShear.x * sin(s.y * uShear.y) * smoothstep(0.5, 1.6, abs(s.y - uShear.z) / 0.16);
      vec4 t = texture2D(uTex, uv);
      cover = mix(1.0, t.a, uCutout); ground = uCutout > 0.5 ? t.rgb / max(t.a, 0.001) : t.rgb; glow = (1.0 - uCutout) * t.a;
      ground *= 1.0 + (uFine > 0.0 ? 0.14 * fine : uDetail * ((texture2D(uSkin, uv * vec2(48.0, 24.0)).r - 0.55) * 0.6 + (texture2D(uSkin, uv * vec2(12.0, 6.0)).r - 0.55) * 0.4));
      if ( uRelief > 0.0 ) {
        vec3 toSun = normalize(uL1 - n * dot(uL1, n) + vec3(1e-4)); vec4 here = texture2D(uHigh, uv);
        relief = (texture2D(uHigh, mapOf(uTurn * normalize(n + toSun * 0.02))).r - here.r) * uRelief;
        water = here.g;
      }
    }
    cover *= smoothstep(1.0, 1.0 - aa, r) * uReady;
    float d1 = dot(n, uL1), d2 = dot(n, uL2);
    vec3 warm = vec3(1.0, 0.5, 0.26);
    vec3 day = uC1 * lit(d1, wrap) * mix(vec3(1.0), warm, uAir * 0.55 * exp(-d1 * d1 / 0.01))
             + uC2 * lit(d2, wrap) * mix(vec3(1.0), warm, uAir * 0.55 * exp(-d2 * d2 / 0.01));
    day /= max(1.0, dot(day, vec3(0.3333)));              /* two suns together are a day no brighter than one */
    float daylight = clamp(dot(day, vec3(0.4)), 0.0, 1.0);
    /* clouds, and the shadow they throw: the clouds a little way towards the sun stand over this ground */
    vec3 sunward = normalize(uL1 - n * dot(uL1, n) + vec3(1e-4));
    float sky = 0.0, shade = 0.0;
    if ( uClouds > 0.0 ) { sky = skyAt(n); shade = skyAt(normalize(n + sunward * 0.035)) * (1.0 - sky) * 0.38 * smoothstep(0.0, 0.25, d1); }
    /* the sun on open water */
    float glint = pow(max(dot(n, normalize(uL1 + vec3(0.0, 0.0, 1.0))), 0.0), 260.0) * water * (1.0 - sky) * 0.55 + pow(max(dot(n, normalize(uL1 + vec3(0.0, 0.0, 1.0))), 0.0), 24.0) * water * (1.0 - sky) * 0.10;
    ground *= 1.0 - shade;
    vec3 glowing = uGlowTint * glow * uLights * mix(1.0 - smoothstep(0.02, 0.22, daylight), 1.0, uGlowDay) * (1.0 - 0.85 * sky);
    ground *= 1.0 + clamp(relief * 12.0 + emboss * 0.5 * step(0.001, uRelief) * (1.0 - water), -0.45, 0.6);
    ground = mix(ground, uCloudTint, sky);
    float limb = mix(1.0, 0.45 + 0.55 * pow(z, 0.45), uLimb);
    col = ground * (day * limb + uAmbient) + glowing + uC1 * glint;
    if ( uAir > 0.0 ) {
      vec3 airLight = uC1 * smoothstep(-0.28, 0.45, d1) + uC2 * smoothstep(-0.28, 0.45, d2);
      airLight /= max(1.0, dot(airLight, vec3(0.3333)));
      /* the air is looked through at a slant towards the limb: the ground pales into the air's own colour there */
      float fres = pow(1.0 - z, 2.2);
      col = mix(col, uAirTint * airLight * 0.85, clamp(fres * 0.8 * uAir, 0.0, 1.0)) + uAirTint * airLight * (0.03 + 0.10 * (1.0 - z)) * uAir;
    }
  }
  vec3 halo = vec3(0.0);
  if ( uAir > 0.0 && r > 1.0 - aa * 2.0 ) {
    float hgt = max(0.0, r - 1.0) / uAirThick; vec3 nl = normalize(vec3(p / r, 0.12));
    vec3 l1 = normalize(uL1 + vec3(0.0, 0.0, 1e-4)), l2 = normalize(uL2 + vec3(0.0, 0.0, 1e-4));
    float back1 = max(0.0, -uL1.z) * pow(max(0.0, dot(p / r, normalize(uL1.xy + vec2(1e-5)))), 3.0);
    float back2 = max(0.0, -uL2.z) * pow(max(0.0, dot(p / r, normalize(uL2.xy + vec2(1e-5)))), 3.0);
    vec3 airLight = uC1 * (smoothstep(-0.3, 0.5, dot(nl, l1)) + 2.2 * back1) + uC2 * (smoothstep(-0.3, 0.5, dot(nl, l2)) + 2.2 * back2);
    airLight /= max(1.0, dot(airLight, vec3(0.3333)));
    /* a thin rim of the air's own faint light also on the night side */
    halo = uAirTint * (airLight * (0.75 * exp(-hgt * 9.0) + 0.10 * exp(-hgt * 2.2)) + 0.03 * exp(-hgt * 9.0)) * (1.0 - smoothstep(0.7, 1.0, hgt)) * uAir * uReady * (1.0 - cover);
  }
  gl_FragColor = vec4(col * cover + halo + grain(gl_FragCoord.xy) * step(0.001, cover + halo.b + halo.r), cover);
}`;

/**
 * The kinds of world made by code: their four colours and what goes with them. A recipe may change any of it.
 * `cloudCover` 0..1 is how much of the sky is cloud; `lights` how bright the glow of the night side (towns) or of the fire (lava,
 * with `glowDay` it shows by day as well); `relief` how strongly the ground's shape is shaded.
 */
/** The weather of each kind: how hard its belts of wind shear, how much more or less thick cloud, how much more or less high thin cloud. */
const WEATHER = { desert: [0.5, -0.02, -0.03], ocean: [1, 0, 0], jungle: [1, 0.02, -0.02], city: [0.6, -0.02, 0.03], lava: [0.4, 0.03, -0.06], ice: [0.8, 0, 0.03] };

const KINDS = {
  rocky: { kind: 0, a: [0.20, 0.19, 0.18], b: [0.52, 0.49, 0.45], c: [0.11, 0.105, 0.10], d: [0.6, 0.58, 0.55], relief: 0.7, air: false, clouds: false },
  desert: { kind: 1, a: [0.62, 0.44, 0.27], b: [0.84, 0.70, 0.48], c: [0.30, 0.17, 0.13], d: [0.66, 0.38, 0.20], sea: 0.45, relief: 0.2, caps: 0.6, air: true, airTint: [0.80, 0.78, 0.86], clouds: true, cloudCover: 0.2, cyclones: 0 },
  ice: { kind: 2, a: [0.62, 0.72, 0.82], b: [0.93, 0.96, 0.98], c: [0.16, 0.34, 0.52], d: [0.45, 0.66, 0.8], relief: 0.6, air: true, airTint: [0.6, 0.8, 1], clouds: false },
  ocean: { kind: 3, a: [0.03, 0.17, 0.42], b: [0.16, 0.36, 0.14], c: [0.52, 0.44, 0.26], d: [0.42, 0.36, 0.3], sea: 0.56, caps: 1, relief: 0.5, air: true, airTint: [0.35, 0.6, 1], clouds: true, lights: 1 },
  jungle: { kind: 4, a: [0.04, 0.22, 0.26], b: [0.07, 0.25, 0.08], c: [0.2, 0.36, 0.1], d: [0.28, 0.26, 0.16], sea: 0.44, caps: 0, relief: 0.5, air: true, airTint: [0.45, 0.8, 0.75], clouds: true, lights: 0.6 },
  gas: { kind: 5, a: [0.42, 0.27, 0.16], b: [0.74, 0.58, 0.40], c: [0.88, 0.80, 0.66], d: [0.60, 0.45, 0.34], bands: 5.5, air: true, airTint: [0.9, 0.75, 0.55], clouds: false },
  city: { kind: 6, a: [0.26, 0.27, 0.30], b: [0.46, 0.45, 0.44], c: [0.12, 0.12, 0.14], d: [0.5, 0.42, 0.34], relief: 0.14, air: true, airTint: [0.6, 0.7, 0.9], clouds: true, cloudCover: 0.3, lights: 1.7, glowTint: [1, 0.74, 0.42] },
  lava: { kind: 7, a: [0.05, 0.04, 0.04], b: [0.17, 0.12, 0.10], c: [0.55, 0.13, 0.03], d: [0.10, 0.08, 0.08], relief: 0.7, air: true, airTint: [1, 0.42, 0.16], clouds: true, cloudCover: 0.25, cloudTint: [0.2, 0.17, 0.16], lights: 1.05, glowTint: [1, 0.36, 0.06], glowDay: 1 }
};
export const WORLD_KINDS = Object.keys(KINDS);

/** How long a world takes for one turn on the screen, in seconds: slow, or faster; a world with a short day turns quicker. */
export const SPINS = { off: 0, slow: 1500, faster: 360 };
export function turnSeconds(spin, dayHours = 24) {
  const base = SPINS[spin] ?? 0;
  return base ? base * Math.min(3, Math.max(0.35, (Number(dayHours) || 24) / 24)) : 0;
}

/** How far a world has turned at a moment of the shared clock (milliseconds), in radians. The same for everybody who looks. */
export function turnAngle(clockMs, seconds, offset = 0) {
  if ( !seconds ) return offset;
  return offset + (((clockMs / 1000) % seconds) / seconds) * Math.PI * 2;
}

/**
 * From a point on the disc as it is seen to the point of the world's own surface under it: nine numbers, column by column.
 * The world turns by `angle` about its axis; the axis leans by `tilt` to the side and by `lean` towards whoever looks.
 */
export function turnMatrix(tilt, lean, angle) {
  const cz = Math.cos(-tilt), sz = Math.sin(-tilt), cx = Math.cos(-lean), sx = Math.sin(-lean), cy = Math.cos(-angle), sy = Math.sin(-angle);
  const Z = [cz, -sz, 0, sz, cz, 0, 0, 0, 1], X = [1, 0, 0, 0, cx, -sx, 0, sx, cx], Y = [cy, 0, sy, 0, 1, 0, -sy, 0, cy];   // row by row
  const mul = (a, b) => [0, 1, 2].flatMap(i => [0, 1, 2].map(j => a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j]));
  const m = mul(Y, mul(X, Z));
  return [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
}

function shade(colour, r, by = 0.07) { return colour.map(v => Math.max(0, Math.min(1, v * (1 + r.range(-by, by)) + r.range(-by, by) * 0.25))); }

/**
 * Everything about a coded world that its seed decides, as plain numbers: the same seed and recipe give the same world, on
 * every computer and in every scene; another seed gives another. `recipe` is a kind and whatever it changes of that kind.
 */
export function planetPlan(recipe = {}, seed = 1) {
  const name = KINDS[recipe.kind] ? recipe.kind : "rocky", r = rng(seed, "world"), look = { ...KINDS[name], ...recipe, kind: KINDS[name].kind };
  const plan = { kind: look.kind, name, seed3: [r.range(0, 60), r.range(0, 60), r.range(0, 60)],
    a: shade(look.a, r), b: shade(look.b, r), c: shade(look.c, r), d: shade(look.d, r),
    sea: (look.sea ?? 0.5) + r.range(-0.03, 0.03), bands: look.bands ?? 5, caps: look.caps ?? 0, relief: look.relief ?? 0,
    tilt: look.tilt ?? r.range(-0.45, 0.45), lean: look.lean ?? r.range(-0.3, 0.3), start: r.range(0, Math.PI * 2),
    storm: [r.range(-3, 3), r.range(0.12, 0.4) * r.sign(), r.range(0.1, 0.16), ((look.kind === 5) && (look.storm !== false)) ? 1 : 0],
    skin: [r.range(0, 40), r.range(0, 40)], cloudStart: r.range(0, Math.PI * 2), cloudRate: r.range(1.12, 1.3), shear: r.range(5, 9),
    air: !!look.air, airTint: look.airTint ?? [0.5, 0.7, 1], clouds: look.clouds ? (look.cloudCover ?? 0.5) : 0, cloudTint: look.cloudTint ?? [0.94, 0.95, 0.97],
    lights: look.lights ?? 0, glowTint: look.glowTint ?? [1, 0.6, 0.26], glowDay: look.glowDay ?? 0, streak: look.streak ?? 3,
    weather: look.weather ?? WEATHER[name] ?? [0.6, 0, 0] };
  // The storms of its weather: where each eye is and how hard it winds, the way round its half of the world asks for.
  const count = look.cyclones ?? r.int(0, 2);
  plan.cyclones = [0, 1, 2].map(i => { const up = r.sign(), y = up * r.range(0.3, 0.72), lon = r.range(0, Math.PI * 2), across = Math.sqrt(1 - y * y), power = r.range(3, 5.5);
    return [Math.sin(lon) * across, y, Math.cos(lon) * across, (i < count) ? -up * power : 0]; });
  return plan;
}

/** A picture the GM chose, as a texture. The address is given as Foundry stores it. */
function pictureOf(PIXI, src) {
  const route = globalThis.foundry?.utils?.getRoute;
  const url = (route && !/^(https?:|data:|blob:|\/)/i.test(src)) ? route(src) : src;
  return PIXI.Texture.from(url);
}

/** The clock everybody shares: the server's time in the game, this computer's elsewhere. */
const sharedClock = () => globalThis.game?.time?.serverTime ?? Date.now();

/**
 * A world's disc: `radius` in pixels, lit by one or two suns (`suns`: `[{ dir: [x, y, z], tint: [r, g, b] }]`).
 * `picture` is the GM's flat picture of it, which does not turn. Without one it is made by code from a seed of its own
 * (`seed`; see planetPlan) as `kind` (see WORLD_KINDS) with whatever `recipe` changes of that kind, and it turns: `spin` is
 * "off", "slow" or "faster", `dayHours` the length of its day. `air`, `airTint` and `clouds` (yes or no, or how much of the
 * sky from 0 to 1) overrule the recipe when given. `broken` is a body that has burst.
 * The air glows on the lit edge and reddens where day ends; the clouds turn at their own rate; the night side shows its towns.
 */
export function planet(stage, { radius = 300, x = 0, y = 0, picture = "", kind = "rocky", recipe = null, seed = null, suns = [], air = null, airTint = null, airThick = 0.06, clouds = null,
  spin = "slow", dayHours = 24, ambient = 0.012, lights = null, limb = 0.6, palette = null, storm = true, broken = null, bands = null, tilt = null, salt = "planet", ready = 1 } = {}) {
  const PIXI = stage.PIXI;
  const plan = planetPlan({ kind, ...(recipe ?? {}), ...(palette ?? {}), ...(bands ? { bands } : {}), ...((tilt !== null) ? { tilt } : {}), ...(storm ? {} : { storm: false }) }, seed ?? seedOf(stage.seed, salt));
  const useAir = picture ? !!air : (air ?? plan.air);
  const cover = (clouds === null || clouds === undefined) ? (picture ? 0 : plan.clouds) : (clouds === true ? (plan.clouds || 0.5) : (Number(clouds) || 0));
  const pad = 1 + (useAir ? airThick * 1.05 : 0.01), size = radius * 2 * pad;
  const light = i => suns[i]?.dir ?? [0, 0, 0], shine = i => suns[i]?.tint ?? [0, 0, 0];
  let texture, heights = PIXI.Texture.WHITE, uPicture = 0;
  if ( picture ) { texture = pictureOf(PIXI, picture); uPicture = 1; }
  else {
    // The whole sphere as one map; larger for a world that fills the map.
    const tw = radius > 900 ? 4096 : radius > 200 ? 2048 : 1024, fine = Math.max(1, radius / 700);
    const uniforms = { uVol: volumeOf(PIXI), uOct: Math.max(6, Math.min(12, Math.round(Math.log2(Math.max(64, radius) / 6)))), uFine: fine, uSeed: plan.seed3,
      uA: plan.a, uB: plan.b, uC: plan.c, uD: plan.d, uSea: plan.sea, uBands: plan.bands, uCaps: plan.caps, uStorm: plan.storm,
      uBreak: broken ? [Math.cos(broken.angle), Math.sin(broken.angle), 0.25, broken.amount ?? 0.7] : [1, 0, 0, 0] };
    texture = stage.bake(worldBake(plan.kind, 0), uniforms, tw, tw / 2, { repeat: true });
    if ( plan.relief > 0 ) heights = stage.bake(worldBake(plan.kind, 1), uniforms, tw / 2, tw / 4, { repeat: true });
  }
  const skin = picture ? PIXI.Texture.WHITE : stage.bake(CLOUD_SKIN, { uSeed: plan.skin }, 512, 512, { repeat: true });
  const cw = radius > 900 ? 2048 : 1024, storms = plan.cyclones;
  const sky = cover ? stage.bake(CLOUD_MAP, { uVol: volumeOf(PIXI), uSeed: [plan.skin[0], plan.skin[1], plan.skin[0] + plan.skin[1]], uCyc0: storms[0], uCyc1: storms[1], uCyc2: storms[2], uStreak: plan.streak, uBelts: plan.weather[0], uMass: plan.weather[1], uWisp: plan.weather[2] }, cw, cw / 2, { repeat: true }) : PIXI.Texture.WHITE;
  const turning = (!picture && !broken) ? turnSeconds(spin, dayHours) : 0;
  const mesh = stage.layer(WORLD, { uTex: texture, uHigh: heights, uSkin: skin, uSky: sky, uTexRect: [0, 0, 1, 1], uR: radius, uPad: pad, uPicture, uCutout: (!picture && broken) ? 1 : 0,
    uTurn: new Float32Array(turnMatrix(plan.tilt, plan.lean, plan.start)), uCloudTurn: new Float32Array(turnMatrix(plan.tilt, plan.lean, plan.cloudStart)), uShear: [0, plan.shear, plan.storm[3] ? plan.storm[1] : 9],
    uL1: light(0), uC1: shine(0), uL2: light(1), uC2: shine(1), uAir: useAir ? 1 : 0, uAirTint: airTint ?? plan.airTint, uAirThick: airThick,
    uClouds: cover, uCloudTint: plan.cloudTint, uLights: picture ? 0 : (lights ?? plan.lights), uGlowTint: plan.glowTint, uGlowDay: plan.glowDay,
    uAmbient: ambient, uReady: ready, uLimb: limb, uRelief: (picture || heights === PIXI.Texture.WHITE) ? 0 : plan.relief, uDetail: picture ? 0 : Math.min(0.7, 0.16 * Math.max(0, radius / 700 - 0.4)), uFine: (!picture && (radius > 900)) ? radius / 240 : 0 },
  { width: size, height: size });
  mesh.pivot.set(size / 2, size / 2);
  mesh.position.set(x, y);
  mesh.plan = plan;
  if ( !picture ) {
    // The surface turns beneath the light by the clock everybody shares, so all see the same face at the same moment.
    mesh.tick = () => {
      const now = sharedClock(), u = mesh.shader?.uniforms; if ( !u ) return;
      u.uTurn = new Float32Array(turnMatrix(plan.tilt, plan.lean, turnAngle(now, turning, plan.start)));
      u.uCloudTurn = new Float32Array(turnMatrix(plan.tilt, plan.lean, turnAngle(now, turning ? turning / plan.cloudRate : ((cover && spin !== "off") ? 2400 : 0), plan.cloudStart)));
      u.uShear = [(turning && (plan.kind === 5)) ? 0.025 * Math.sin(turnAngle(now, turning * 2.3)) : 0, plan.shear, plan.storm[3] ? plan.storm[1] : 9];
    };
    mesh.tick();
  }
  if ( picture ) {
    // A picture that is not square shows its middle; until it has loaded there is nothing to show.
    const fit = () => {
      if ( mesh.destroyed || !mesh.shader ) return;       // the look was taken down before its picture came
      const w = texture.width, h = texture.height, s = Math.min(w, h) || 1;
      mesh.shader.uniforms.uTexRect = [(w - s) / 2 / w, (h - s) / 2 / h, s / w, s / h];
      mesh.shader.uniforms.uReady = ready;
    };
    if ( texture.baseTexture.valid ) fit();
    else {
      mesh.shader.uniforms.uReady = 0;
      stage.loading.push(new Promise(done => { texture.baseTexture.once("loaded", () => { fit(); done(); }); texture.baseTexture.once("error", done); }));
    }
  }
  return mesh;
}

const RING = `${NOISE}
varying vec2 vUv;
uniform vec2 uSize, uCentre; uniform float uTime, uPx, uR, uSquash, uInner, uOuter, uAngle, uFront, uSeed, uFlow, uDense; uniform vec3 uL, uTintA, uTintB, uSun;
float n1(float x){ float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(hash21(vec2(i, uSeed)), hash21(vec2(i + 1.0, uSeed)), f); }
void main(){
  vec2 p = rot(-uAngle) * (vUv * uSize - uCentre) / uR, q = vec2(p.x, p.y / uSquash); float r = length(q);
  if ( r < uInner || r > uOuter || (uFront > 0.5 && p.y < 0.0) ) discard;
  float t = (r - uInner) / (uOuter - uInner);
  float b = 0.55 * n1(t * 9.0) + 0.3 * n1(t * 31.0 + 7.0) + 0.15 * n1(t * 113.0 + 3.0);
  float gap = smoothstep(0.34, 0.42, n1(t * 6.0 + 40.0)) * (1.0 - 0.85 * smoothstep(0.02, 0.0, abs(t - 0.62)));
  float dens = clamp((0.25 + 1.1 * b) * gap, 0.0, 1.0) * smoothstep(0.0, 0.03, t) * smoothstep(1.0, 0.9, t) * uDense;
  float a = atan(q.y, q.x) + uFlow * uTime / (r * sqrt(r));
  float fine = 0.82 + (0.3 * gnoise(vec2(a * r * 2.5, r * 110.0)) + 0.12 * gnoise(vec2(a * r * 9.0, r * 47.0))) * smoothstep(3.0, 1.0, uPx);
  vec2 lq = normalize(vec2(uL.x, uL.y / uSquash) + vec2(1e-5)); lq = rot(-uAngle) * lq;
  float behind = dot(q, -lq), off = abs(q.x * lq.y - q.y * lq.x);
  float shadow = smoothstep(0.0, 0.15, behind) * smoothstep(1.1, 0.86, off);
  float glow = 0.35 + 0.65 * max(0.0, 0.5 + 0.5 * dot(normalize(q), lq));
  vec3 col = mix(uTintA, uTintB, n1(t * 17.0 + 90.0)) * uSun * dens * fine * glow * (1.0 - 0.94 * shadow);
  float alpha = clamp(dens * 0.85, 0.0, 0.9);
  gl_FragColor = vec4(col * alpha + grain(gl_FragCoord.xy) * alpha, alpha);
}`;

/**
 * Rings about a world at `x`, `y` of `radius`: two layers, `back` to be put on the stage before the world and `front` after it.
 * `inner` and `outer` in radii of the world, `squash` how far they are tipped towards whoever looks, `angle` how they lie.
 */
export function rings(stage, { x, y, radius, inner = 1.25, outer = 2.4, squash = 0.3, angle = 0.4, tintA = [0.78, 0.70, 0.58], tintB = [0.52, 0.5, 0.5], dense = 1, suns = [], seed = null, flow = 0.02 } = {}) {
  const r = rng(seed ?? stage.seed, "rings");
  const uniforms = { uCentre: [x, y], uR: radius, uSquash: squash, uInner: inner, uOuter: outer, uAngle: angle, uSeed: r.range(0, 90), uFlow: flow, uDense: dense,
    uL: suns[0]?.dir ?? [1, 0, 0], uSun: suns[0]?.tint ?? [1, 1, 1], uTintA: tintA, uTintB: tintB };
  return { back: stage.layer(RING, { ...uniforms, uFront: 0 }), front: stage.layer(RING, { ...uniforms, uFront: 1 }) };
}

/* ---------- Things adrift ---------- */

const ROCKS = `${NOISE}
varying vec2 vUv; uniform float uGrid, uSeed;
float body(vec2 p, vec2 id){
  float th = atan(p.y, p.x); vec2 cs = vec2(cos(th), sin(th));
  float squash = 0.62 + 0.38 * hash21(id + 3.0);
  vec2 q = rot(hash21(id + 8.0) * 6.28) * p; q.y /= squash;
  float rad = 0.60 * (1.0 + 0.42 * fbm3(cs * 1.2 + id * 13.7) + 0.16 * fbm3(cs * 3.5 + id * 5.1));
  float d = length(q) / rad;
  if ( d >= 1.0 ) return -1.0;
  float h = sqrt(1.0 - d * d) * (0.7 + 0.7 * fbm3(p * 2.2 + id * 9.3));
  h += 0.10 * fbm(p * 6.0 + id * 3.3);
  vec2 c = hash22(id + 21.0) * 0.6 - 0.3; float cd = length(p - c) / (0.10 + 0.14 * hash21(id + 5.0));
  h -= 0.16 * (1.0 - smoothstep(0.0, 1.0, cd)) - 0.05 * smoothstep(0.8, 1.0, cd) * (1.0 - smoothstep(1.0, 1.3, cd));
  return max(h, 0.0) * 0.55;
}
void main(){
  vec2 g = vUv * uGrid, id = floor(g) + uSeed, p = (fract(g) * 2.0 - 1.0) * 1.04;
  float h = body(p, id);
  if ( h < 0.0 ) { gl_FragColor = vec4(0.0); return; }
  float tone = 0.62 + 0.5 * (fbm3(p * 3.0 + id * 2.1) * 0.5 + 0.5) * (0.7 + 0.3 * hash21(id));
  float k = clamp(h, 0.0, 0.999) * 255.0;
  gl_FragColor = vec4(floor(k) / 255.0, fract(k), tone, 1.0);
}`;

/** Second step for a sheet of heights: the way each point of the surface faces, worked out from its neighbours. */
const FACING = `
precision highp float;
varying vec2 vUv; uniform sampler2D uHeights; uniform vec2 uTexel; uniform float uSteep;
float at(vec2 uv){ vec4 t = texture2D(uHeights, uv); return (t.r + t.g / 255.0) * t.a; }
void main(){
  vec4 t = texture2D(uHeights, vUv);
  float hx = at(vUv + vec2(uTexel.x, 0.0)) - at(vUv - vec2(uTexel.x, 0.0)), hy = at(vUv + vec2(0.0, uTexel.y)) - at(vUv - vec2(0.0, uTexel.y));
  vec3 n = normalize(vec3(-hx * uSteep, -hy * uSteep, 1.0));
  float a = t.a * smoothstep(0.0, 0.02, t.r + t.g / 255.0 + 0.012);
  gl_FragColor = vec4(n.xy * 0.5 + 0.5, t.b, a);
}`;

const CRYSTALS = `${NOISE}
varying vec2 vUv; uniform float uGrid, uSeed;
vec4 shard(vec2 p, float ang, float len, float wid){
  vec2 q = rot(-ang) * p; float t = abs(q.x) / len;
  if ( t >= 1.0 ) return vec4(0.0);
  float w = wid * (t < 0.55 ? 1.0 : (1.0 - t) / 0.45);
  float f = q.y / max(w, 1e-4);
  if ( abs(f) >= 1.0 ) return vec4(0.0);
  float facet = floor((f + 1.0) * 1.5);                 /* three long faces */
  vec2 nn = vec2(t > 0.55 ? sign(q.x) * 0.55 : 0.0, (facet - 1.0) * 0.72);
  nn = rot(ang) * nn;
  return vec4(nn, 1.0 - abs(f) * 0.6 + (1.0 - t) * 0.2, 1.0);
}
void main(){
  vec2 g = vUv * uGrid, id = floor(g) + uSeed, p = (fract(g) * 2.0 - 1.0) * 1.04;
  vec4 best = vec4(0.0);
  /* one long shard, and sometimes a shorter twin grown from its side, leaning a little away */
  float lean = hash21(id * 3.1) * 3.14159; vec2 along = vec2(cos(lean), sin(lean)), across = vec2(-along.y, along.x);
  for ( int i = 0; i < 2; i++ ) {
    float k = float(i); vec2 h = hash22(id * 3.1 + k * 17.0);
    if ( i > 0 && hash21(id + 9.0) > 0.5 ) continue;
    float a = lean + k * (0.25 + 0.3 * h.x) * (h.y > 0.5 ? 1.0 : -1.0), len = i == 0 ? 0.94 : 0.4 + 0.25 * h.y;
    vec2 at = k * (across * 0.13 * (h.y > 0.5 ? 1.0 : -1.0) + along * (h.x - 0.5) * 0.5);
    vec4 s = shard(p - at, a, len, i == 0 ? 0.13 + 0.07 * h.y : 0.08 + 0.04 * h.y);
    if ( s.w > 0.0 && s.z > best.z ) best = s;
  }
  if ( best.w <= 0.0 ) { gl_FragColor = vec4(0.5, 0.5, 0.0, 0.0); return; }
  gl_FragColor = vec4(best.xy * 0.5 + 0.5, 0.75 + 0.25 * hash21(id + best.xy * 9.0), 1.0);
}`;

/** Hardware: hulls, trusses, rings, domes. Up to 32 parts, each a box, a tapering box, an oval or a ring, raised to its height. */
const HARDWARE = `${NOISE}
varying vec2 vUv;
uniform vec4 uPA[32]; uniform vec4 uPB[32]; uniform float uCount, uPanel, uWear, uBite; uniform vec2 uSeed, uBiteDir;
float sdBox(vec2 p, vec2 b){ vec2 d = abs(p) - b; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
float tone;
float height(vec2 p){
  float H = -1.0; tone = 1.0;
  for ( int i = 0; i < 32; i++ ) {
    if ( float(i) >= uCount ) break;
    vec4 A = uPA[i], B = uPB[i]; vec2 q = rot(-A.z) * (p - A.xy); float sd;
    float kind = floor(A.w + 0.5), round = B.z < 0.0 ? 1.0 : 0.0;
    if ( kind < 0.5 ) sd = sdBox(q, B.xy);
    else if ( kind < 1.5 ) sd = sdBox(q, vec2(B.x, B.y * mix(1.0, max(B.z, 0.0), clamp(q.x / B.x * 0.5 + 0.5, 0.0, 1.0))));
    else if ( kind < 2.5 ) sd = (length(q / B.xy) - 1.0) * min(B.x, B.y);
    else sd = abs(length(q) - B.x) - B.y;
    if ( sd >= 0.0 ) continue;
    float bevel = min(0.02, min(B.x, B.y) * 0.5);
    float top = abs(B.w) * smoothstep(0.0, -bevel, sd);
    if ( kind > 1.5 && kind < 2.5 ) top = abs(B.w) * sqrt(clamp(1.0 - dot(q / B.xy, q / B.xy), 0.0, 1.0));
    else if ( round > 0.5 ) top = abs(B.w) * sqrt(clamp(1.0 - (q.y * q.y) / (B.y * B.y), 0.0, 1.0));
    vec2 cp = (kind > 2.5 ? vec2(atan(q.y, q.x) * B.x, length(q)) : q) / uPanel + float(i) * 7.3;
    vec2 ci = floor(cp), cf = fract(cp); float hsh = hash21(ci + uSeed);
    float seam = smoothstep(0.0, 0.07, min(min(cf.x, 1.0 - cf.x), min(cf.y, 1.0 - cf.y)));
    float flat_ = step(sd, -bevel * 1.5);
    top += flat_ * (hsh > 0.78 ? 0.012 : hsh < 0.12 ? -0.008 : 0.0) * seam;
    if ( top > H ) { H = top; tone = (0.78 + 0.3 * hash21(ci * 1.7 + uSeed)) * (0.72 + 0.28 * seam) * (B.w < 0.0 ? 0.55 : 1.0); }
  }
  return H;
}
void main(){
  vec2 p = vUv * 2.0 - 1.0;
  float h = height(p), mine = tone;
  float torn = fbm(p * 3.5 + uSeed) * 0.5 + 0.5 + dot(p, uBiteDir) * 0.55;
  if ( h < 0.0 || (uBite > 0.0 && torn > 1.0 - uBite * 0.5) ) { gl_FragColor = vec4(0.0); return; }
  float burnt = uWear * smoothstep(0.45, 0.8, fbm(p * 2.6 + uSeed + 40.0) * 0.5 + 0.5 + (uBite > 0.0 ? 0.45 * smoothstep(0.55 - uBite * 0.5, 1.0 - uBite * 0.5, torn) : 0.0));
  float grime = 0.88 + 0.24 * (fbm3(p * 9.0 + uSeed) * 0.5 + 0.5);
  float k = clamp(h, 0.0, 0.999) * 255.0;
  gl_FragColor = vec4(floor(k) / 255.0, fract(k), mine * grime * (1.0 - 0.75 * burnt), 1.0);
}`;

const SWARM_VERT = `
precision highp float;
attribute vec2 aCorner, aCentre, aVel; attribute vec4 aLook, aTint;
uniform mat3 projectionMatrix; uniform mat3 translationMatrix;
uniform float uTime, uMargin; uniform vec2 uSize;
varying vec2 vUv; varying float vAng, vCell; varying vec4 vTint;
void main(){
  vec2 c = mod(aCentre + aVel * uTime + uMargin, uSize + 2.0 * uMargin) - uMargin;
  float a = aLook.y + aLook.z * uTime, cs = cos(a), sn = sin(a);
  vec2 o = aCorner * aLook.x; vec2 pos = c + vec2(cs * o.x - sn * o.y, sn * o.x + cs * o.y);
  vUv = aCorner; vAng = a; vCell = aLook.w; vTint = aTint;
  gl_Position = vec4((projectionMatrix * translationMatrix * vec3(pos, 1.0)).xy, 0.0, 1.0);
}`;

const SWARM_FRAG = `
precision highp float;
varying vec2 vUv; varying float vAng, vCell; varying vec4 vTint;
uniform sampler2D uAtlas; uniform float uGrid, uAmbient, uGloss, uShine;
uniform vec3 uL1, uC1, uL2, uC2;
void main(){
  vec2 cell = vec2(mod(vCell, uGrid), floor(vCell / uGrid + 0.001));
  vec4 t = texture2D(uAtlas, (cell + (vUv * 0.5 + 0.5) * 0.96 + 0.02) / uGrid);
  if ( t.a < 0.01 ) discard;
  vec2 nn = t.rg * 2.0 - 1.0; float cs = cos(vAng), sn = sin(vAng);
  vec3 n = vec3(cs * nn.x - sn * nn.y, sn * nn.x + cs * nn.y, sqrt(max(0.0, 1.0 - dot(nn, nn))));
  /* light that grazes a thing still shows its shape */
  float d1 = dot(n, uL1), d2 = dot(n, uL2), h1 = 0.5 + 0.5 * d1, h2 = 0.5 + 0.5 * d2;
  vec3 light = uC1 * (0.7 * max(d1, 0.0) + 0.3 * h1 * h1) + uC2 * (0.7 * max(d2, 0.0) + 0.3 * h2 * h2);
  vec3 view = vec3(0.0, 0.0, 1.0);
  float glint = pow(max(dot(reflect(-uL1, n), view), 0.0), uShine) * uGloss;
  vec3 col = vTint.rgb * t.b * (light + uAmbient) + uC1 * glint;
  gl_FragColor = vec4(col * vTint.a, 1.0) * t.a;
}`;

/** A sheet of 4 by 4 different rocks (or crystals), as shape and tone; `swarm` lights them. */
export function rockAtlas(stage, { crystals = false, size = 512, salt = "rocks", shapes = "" } = {}) {
  // Real shapes: a sheet of sixteen made from spacecraft shape models, the same four channels as the rocks drawn here.
  if ( shapes && !crystals && stage.photos ) {
    const PIXI = stage.PIXI, base = PIXI.BaseTexture.from((globalThis.foundry?.utils?.getRoute && !/^(https?:|\/)/i.test(shapes)) ? globalThis.foundry.utils.getRoute(shapes) : shapes,
      { alphaMode: PIXI.ALPHA_MODES.NO_PREMULTIPLIED_ALPHA, mipmap: PIXI.MIPMAP_MODES.ON, scaleMode: PIXI.SCALE_MODES.LINEAR });
    const texture = new PIXI.Texture(base); texture.grid = 4;
    if ( !base.valid ) stage.loading.push(new Promise(done => { base.once("loaded", done); base.once("error", done); }));
    return texture;
  }
  const uniforms = { uGrid: 4, uSeed: stage.rand(salt).range(1, 500) };
  const rt = crystals ? stage.bake(CRYSTALS, uniforms, size, size, { mipmap: true }) : facing(stage, stage.bake(ROCKS, uniforms, size, size), size, size / 4 / 4.16);
  stage.mipmaps(rt);
  rt.grid = 4;
  return rt;
}

/**
 * A sheet of hardware made from parts. `sheets` is a list of part lists, one per square of the sheet; a part is
 * `{ kind: "box"|"taper"|"oval"|"ring", x, y, angle, w, h, taper, height, round, dark }` in a square from -1 to 1.
 * `wear` blackens it in places, `bite` tears a side away.
 */
export function hardwareAtlas(stage, sheets, { size = 1024, panel = 0.06, wear = 0, bite = 0, salt = "hardware" } = {}) {
  const PIXI = stage.PIXI, r = stage.rand(salt), grid = Math.ceil(Math.sqrt(sheets.length)), cell = size / grid;
  const heights = PIXI.RenderTexture.create({ width: size, height: size, resolution: 1, scaleMode: PIXI.SCALE_MODES.NEAREST });
  stage.trash.push(heights);
  const KIND = { box: 0, taper: 1, oval: 2, ring: 3 };
  sheets.forEach((parts, i) => {
    const A = new Float32Array(128), B = new Float32Array(128);
    parts.slice(0, 32).forEach((p, k) => {
      A.set([p.x ?? 0, p.y ?? 0, p.angle ?? 0, KIND[p.kind] ?? 0], k * 4);
      B.set([p.w ?? 0.1, p.h ?? p.w ?? 0.1, p.round ? -1 : (p.taper ?? 1), (p.height ?? 0.1) * (p.dark ? -1 : 1)], k * 4);
    });
    const a = r.range(0, 6.28);
    stage.bake(HARDWARE, { uPA: A, uPB: B, uCount: Math.min(32, parts.length), uPanel: Array.isArray(panel) ? panel[i] : panel, uWear: wear, uBite: Array.isArray(bite) ? bite[i] : bite,
      uSeed: [r.range(0, 90), r.range(0, 90)], uBiteDir: [Math.cos(a), Math.sin(a)] }, size, size,
    { into: heights, at: { x: (i % grid) * cell, y: Math.floor(i / grid) * cell, width: cell, height: cell }, clear: i === 0 });
  });
  const rt = facing(stage, heights, size, cell / 4 * 0.6);
  stage.mipmaps(rt);
  rt.grid = grid;
  return rt;
}

/** A sheet of heights turned into the sheet `swarm` lights: which way the surface faces, its tone, its outline. */
function facing(stage, heights, size, steep) {
  return stage.bake(FACING, { uHeights: heights, uTexel: [1 / size, 1 / size], uSteep: steep }, size, size, { mipmap: true });
}

/** Where a thing of a swarm is at a time: the same sum the graphics card does. */
export function driftAt(item, t, width, height, margin) {
  const wrap = (v, size) => ((((v + margin) % (size + 2 * margin)) + (size + 2 * margin)) % (size + 2 * margin)) - margin;
  return { x: wrap(item.x + (item.vx ?? 0) * t, width), y: wrap(item.y + (item.vy ?? 0) * t, height), angle: (item.angle ?? 0) + (item.spin ?? 0) * t };
}

/**
 * Many lit things adrift, drawn in one step. `items`: `{ x, y, vx, vy, size, angle, spin, cell, tint: [r, g, b], dim }`
 * (pixels, pixels a second, radians, radians a second). They leave one edge of the map and come back at the other.
 */
export function swarm(stage, atlas, items, { suns = [], ambient = 0.05, gloss = 0, shine = 40, margin = null } = {}) {
  const PIXI = stage.PIXI, n = items.length;
  const corner = new Float32Array(n * 8), centre = new Float32Array(n * 8), vel = new Float32Array(n * 8), look = new Float32Array(n * 16), tint = new Float32Array(n * 16);
  const index = new (n * 4 > 65535 ? Uint32Array : Uint16Array)(n * 6), C = [-1, -1, 1, -1, 1, 1, -1, 1];
  let biggest = 0;
  items.forEach((it, i) => {
    biggest = Math.max(biggest, it.size);
    for ( let v = 0; v < 4; v++ ) {
      corner.set([C[v * 2], C[v * 2 + 1]], i * 8 + v * 2);
      centre.set([it.x, it.y], i * 8 + v * 2);
      vel.set([it.vx ?? 0, it.vy ?? 0], i * 8 + v * 2);
      look.set([it.size, it.angle ?? 0, it.spin ?? 0, it.cell ?? 0], i * 16 + v * 4);
      tint.set([...(it.tint ?? [1, 1, 1]), it.dim ?? 1], i * 16 + v * 4);
    }
    index.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
  });
  const geometry = new PIXI.Geometry().addAttribute("aCorner", corner, 2).addAttribute("aCentre", centre, 2).addAttribute("aVel", vel, 2)
    .addAttribute("aLook", look, 4).addAttribute("aTint", tint, 4).addIndex(index);
  const mesh = stage.layer(SWARM_FRAG, { uAtlas: atlas, uGrid: atlas.grid ?? 4, uMargin: margin ?? biggest * 1.5, uAmbient: ambient, uGloss: gloss, uShine: shine,
    uL1: suns[0]?.dir ?? [0.5, -0.5, 0.7], uC1: suns[0]?.tint ?? [1, 1, 1], uL2: suns[1]?.dir ?? [0, 0, 1], uC2: suns[1]?.tint ?? [0, 0, 0] }, { vert: SWARM_VERT, geometry });
  mesh.margin = margin ?? biggest * 1.5;
  return mesh;
}

/* ---------- Small lights ---------- */

const POINTS_VERT = `
precision highp float;
attribute vec2 aCorner, aCentre; attribute vec4 aMove, aBlink, aTint;
uniform mat3 projectionMatrix; uniform mat3 translationMatrix;
uniform float uTime, uMargin, uPx; uniform vec2 uSize;
varying vec2 vUv; varying vec4 vTint;
void main(){
  vec2 c; float fade = 1.0;
  if ( aMove.z > 0.0 ) {                       /* along a lane of this length, then again from its start */
    float s = mod(uTime * length(aMove.xy) + aMove.w, aMove.z);
    c = aCentre + normalize(aMove.xy) * s;
    fade = smoothstep(0.0, 0.08, s / aMove.z) * (1.0 - smoothstep(0.92, 1.0, s / aMove.z));
  } else c = mod(aCentre + aMove.xy * uTime + uMargin, uSize + 2.0 * uMargin) - uMargin;
  float on = 1.0;
  if ( aBlink.y > 0.0 ) {                      /* on for a part of each period */
    float ph = fract(uTime / aBlink.y + aBlink.z);
    on = smoothstep(0.0, 0.03, ph) * (1.0 - smoothstep(aBlink.w, aBlink.w + 0.06, ph));
  } else if ( aBlink.y < 0.0 ) on = 0.5 + 0.5 * sin(uTime * 6.2832 / -aBlink.y + aBlink.z * 6.2832);
  if ( aBlink.y < 0.0 ) on = mix(1.0 - aBlink.w, 1.0, on * on);
  float size = max(aBlink.x, 1.6 * uPx);
  vUv = aCorner; vTint = vec4(aTint.rgb, aTint.a * on * fade * (aBlink.x * aBlink.x) / (size * size) * 0.6 + aTint.a * on * fade * 0.4);
  gl_Position = vec4((projectionMatrix * translationMatrix * vec3(c + aCorner * size, 1.0)).xy, 0.0, 1.0);
}`;

const POINTS_FRAG = `
precision highp float;
varying vec2 vUv; varying vec4 vTint;
void main(){
  float r2 = dot(vUv, vUv); if ( r2 > 1.0 ) discard;
  float g = exp(-r2 * 16.0) + 0.32 * exp(-sqrt(r2) * 4.0) * (1.0 - r2);
  gl_FragColor = vec4(mix(vTint.rgb, vec3(1.0), 0.6 * exp(-r2 * 60.0)) * g * vTint.a, 0.0);
}`;

/**
 * Small lights, drawn in one step. `items`: `{ x, y, size, tint, power }` and one of: `vx, vy` (adrift like a swarm);
 * `lane: { dx, dy, length, start }` (travelling `length` pixels at the speed `dx, dy`, again and again);
 * `blink: { every, at, on }` (seconds, where in the period it starts, the part of it that is lit);
 * `shimmer: { every, at, depth }` (waxing and waning).
 */
export function points(stage, items, { margin = 40 } = {}) {
  const PIXI = stage.PIXI, n = items.length;
  const corner = new Float32Array(n * 8), centre = new Float32Array(n * 8), move = new Float32Array(n * 16), blink = new Float32Array(n * 16), tint = new Float32Array(n * 16);
  const index = new (n * 4 > 65535 ? Uint32Array : Uint16Array)(n * 6), C = [-1, -1, 1, -1, 1, 1, -1, 1];
  items.forEach((it, i) => {
    const size = (it.size ?? 3) * 4.5;
    const b = it.blink ? [size, it.blink.every, it.blink.at ?? 0, it.blink.on ?? 0.15] : it.shimmer ? [size, -it.shimmer.every, it.shimmer.at ?? 0, it.shimmer.depth ?? 0.8] : [size, 0, 0, 0];
    const m = it.lane ? [it.lane.dx, it.lane.dy, it.lane.length, it.lane.start ?? 0] : [it.vx ?? 0, it.vy ?? 0, 0, 0];
    for ( let v = 0; v < 4; v++ ) {
      corner.set([C[v * 2], C[v * 2 + 1]], i * 8 + v * 2);
      centre.set([it.x, it.y], i * 8 + v * 2);
      move.set(m, i * 16 + v * 4); blink.set(b, i * 16 + v * 4);
      tint.set([...(it.tint ?? [1, 1, 1]), it.power ?? 1], i * 16 + v * 4);
    }
    index.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
  });
  const geometry = new PIXI.Geometry().addAttribute("aCorner", corner, 2).addAttribute("aCentre", centre, 2).addAttribute("aMove", move, 4)
    .addAttribute("aBlink", blink, 4).addAttribute("aTint", tint, 4).addIndex(index);
  return stage.layer(POINTS_FRAG, { uMargin: margin }, { vert: POINTS_VERT, geometry });
}

/* ---------- Glows that come and go ---------- */

const GLOW = `
precision highp float;
varying vec2 vUv; uniform vec3 uTint; uniform float uPower;
void main(){
  vec2 p = vUv * 2.0 - 1.0; float r2 = dot(p, p);
  float g = (exp(-r2 * 5.0) - 0.0067) * (1.0 + 2.0 * exp(-r2 * 60.0));
  gl_FragColor = vec4(uTint * max(g, 0.0) * uPower, 0.0);
}`;

/**
 * Glows that flare up now and then. `where(r)` gives the next one: `{ x, y, radius, tint, power, life }`; `every` is
 * the average time between two, in seconds. Each flickers as it fades. `onFlash(f, strength)` is told every frame.
 */
export function flashes(stage, { where, every = 2, most = 4, onFlash = null, salt = "flashes" } = {}) {
  const PIXI = stage.PIXI, r = stage.rand(salt), view = new PIXI.Container(), live = [];
  let wait = r.range(0.2, every);
  const pool = Array.from({ length: most }, () => { const m = stage.layer(GLOW, { uTint: [1, 1, 1], uPower: 0 }, { width: 2, height: 2, timed: false }); m.pivot.set(1, 1); m.visible = false; view.addChild(m); return m; });
  return {
    view, live,
    tick(dt) {
      if ( dt <= 0 ) return;
      wait -= dt;
      if ( (wait <= 0) && (live.length < most) ) {
        wait = every * r.range(0.3, 1.7);
        const f = { age: 0, life: 0.5, power: 1, tint: [1, 1, 1], radius: 100, beats: r.range(14, 30), seed: r.range(0, 9), ...where(r) };
        f.mesh = pool.find(m => !m.visible);
        if ( f.mesh ) { f.mesh.visible = true; f.mesh.position.set(f.x, f.y); f.mesh.scale.set(f.radius); f.mesh.shader.uniforms.uTint = f.tint; live.push(f); }
      }
      for ( let i = live.length - 1; i >= 0; i-- ) {
        const f = live[i]; f.age += dt;
        const k = f.age / f.life, flick = 0.55 + 0.45 * Math.sin(f.age * f.beats + f.seed) * Math.sin(f.age * f.beats * 0.37 + 1);
        f.now = k >= 1 ? 0 : f.power * Math.pow(1 - k, 1.5) * Math.min(1, f.age * 30) * flick;
        f.mesh.shader.uniforms.uPower = f.now;
        onFlash?.(f, f.now, i);
        if ( k >= 1 ) { f.mesh.visible = false; live.splice(i, 1); }
      }
    }
  };
}

/* ---------- A photograph for a sky ---------- */

const PLATE = `
precision highp float;
varying vec2 vUv; uniform sampler2D uTex, uFine; uniform vec2 uSize; uniform float uPx, uDim, uScale, uWisps;
void main(){
  vec3 c = texture2D(uTex, vUv).rgb;
  /* seen from close the plate is soft, as a far thing should be: faint wisps in its own colour, coming in only then, make that read as depth */
  vec2 at = vUv * uSize * uScale;
  float d = texture2D(uFine, at / 620.0).r * 0.6 + texture2D(uFine, at / 190.0 + 0.37).r * 0.4 - 0.55;
  c *= 1.0 + uWisps * smoothstep(1.5, 0.6, uPx) * d * 1.3;
  gl_FragColor = vec4(c * uDim, 1.0);
}`;

/**
 * A photograph as the farthest layer of a look: a background plate (the picture's large shapes and colours, its pin-point
 * stars and noise taken out when the file was made, so that it does not turn to grain when the map is seen from close),
 * one texture, loaded only when a scene uses it, laid over the scene as `placement` says (see skyPlacement in
 * backdrop-skies.mjs), on black, at `dim` of its brightness times the look's. Whatever comes over it must add its light
 * (see `stars` with `over`): the sharp things of the sky are ours.
 */
export function photoSky(stage, { src, placement, dim = 0.5, w, h, wisps = 0.5 } = {}) {
  const PIXI = stage.PIXI, view = new PIXI.Container(), back = new PIXI.Sprite(PIXI.Texture.WHITE), texture = pictureOf(PIXI, src);
  back.tint = 0; back.width = stage.width; back.height = stage.height;
  texture.baseTexture.scaleMode = PIXI.SCALE_MODES.LINEAR; texture.baseTexture.mipmap = PIXI.MIPMAP_MODES.ON;
  const fine = stage.bake(CLOUD_SKIN, { uSeed: [stage.rand("plate").range(0, 40), 7.3] }, 512, 512, { repeat: true });
  const picture = stage.layer(PLATE, { uTex: texture, uFine: fine, uDim: Math.min(1, Math.max(0, dim)), uScale: placement.scale, uWisps: wisps }, { width: w, height: h, timed: false });
  picture.pivot.set(w / 2, h / 2); picture.position.set(placement.x, placement.y); picture.rotation = placement.quarter * Math.PI / 2;
  picture.scale.set(placement.scale * (placement.flipX ? -1 : 1), placement.scale * (placement.flipY ? -1 : 1));
  view.addChild(back, picture);
  if ( !texture.baseTexture.valid ) stage.loading.push(new Promise(done => { texture.baseTexture.once("loaded", done); texture.baseTexture.once("error", done); }));
  return view;
}

const FAR_OBJECT = `
precision highp float;
varying vec2 vUv; uniform sampler2D uTex; uniform float uDim;
void main(){
  vec2 p = vUv * 2.0 - 1.0; float r = length(p);
  vec3 c = texture2D(uTex, vUv).rgb;
  /* only the thing itself: its own sky is let go towards the edge, and the faint of it everywhere */
  c = max(c - 0.06, 0.0) * smoothstep(1.0, 0.55, r) * uDim;
  gl_FragColor = vec4(c, 0.0);
}`;

/** A far-off thing from a photograph (a galaxy): small, faded out towards the edge of its picture, its light added to what is there. */
export function photoObject(stage, { src, size = 300, angle = 0, dim = 0.6 } = {}) {
  const PIXI = stage.PIXI, texture = pictureOf(PIXI, src);
  const mesh = stage.layer(FAR_OBJECT, { uTex: texture, uDim: dim }, { width: size, height: size, timed: false });
  mesh.pivot.set(size / 2, size / 2); mesh.rotation = angle;
  if ( !texture.baseTexture.valid ) stage.loading.push(new Promise(done => { texture.baseTexture.once("loaded", done); texture.baseTexture.once("error", done); }));
  return mesh;
}

/* ---------- Nebulae built the way real ones are ---------- */

/**
 * A nebula with the structure of a real one: gas drawn out into filaments along a flow, cavities blown by the stars inside with
 * bright walls (fronts) on the side the light comes from, dust as absorption that multiplies what is behind it, a light inside
 * that the gas answers to (the glow of its own colour, a second colour near the light, blue scattering off dust near it).
 */
export const NEBULA = `${NOISE}
varying vec2 vUv;
uniform vec2 uSeed, uAspect, uLight; uniform vec4 uS0, uS1;
uniform float uScale, uFlow, uFil, uBubble, uRim, uCut, uLo, uHi, uGain, uDust, uDustScale, uDustLo, uReflect, uLightR, uLitMix, uVeil, uShape, uEdge, uHue;
uniform vec3 uEmit, uEmit2, uEmit3, uBlue, uDustTint;
float shape(vec2 p, float w){
  if ( uShape < 0.5 ) return 1.0;
  if ( uShape < 1.5 ) { vec2 q = rot(-uS1.x) * (p - uS0.xy) / uS0.zw; return exp(-dot(q, q) * (1.0 + uEdge * w)); }
  if ( uShape < 2.5 ) { float d = (dot(p, uS0.xy) - uS0.z) / uS0.w + uEdge * w; return exp(-d * d); }
  if ( uShape < 3.5 ) { vec2 q = p - uS0.xy; float r = length(q) * (1.0 + uEdge * w); float d = (r - uS0.z) / uS0.w; return max(exp(-d * d), uS1.x * smoothstep(uS0.z, uS0.z * 0.2, r)); }
  return smoothstep(-uS0.w, uS0.w, dot(p, uS0.xy) - uS0.z + uEdge * w * uS0.w);
}
vec2 curl(vec2 p){ float e = 0.02; return vec2(fbm3(p + vec2(0.0, e)) - fbm3(p - vec2(0.0, e)), fbm3(p - vec2(e, 0.0)) - fbm3(p + vec2(e, 0.0))) / (2.0 * e); }
void main(){
  vec2 p = vUv * uAspect, n = p * uScale + uSeed;
  /* the gas is carried along a flow that neither gathers nor thins it: that is what draws it into strands */
  vec2 q = n; for ( int i = 0; i < 3; i++ ) q += uFlow * 0.012 * curl(q * 0.7 + float(i) * 3.1);
  float w = fbm3(n * 0.6 + 11.3), sh = shape(p, w);
  float body = smoothstep(uLo, uHi, clamp(0.5 + fbm(q) * 0.95, 0.0, 1.0) - (1.0 - sh) * uCut);
  /* cavities and their walls */
  vec2 cq = q * 0.55 + 40.0; float e = 0.03, cav = fbm(cq);
  vec2 grad = vec2(fbm(cq + vec2(e, 0.0)) - cav, fbm(cq + vec2(0.0, e)) - cav) / e;
  /* a wall is a thin line along the cavity's edge, as wide everywhere: its distance from the edge, not the field's value */
  float wall = pow(1.0 - smoothstep(0.0, 0.045, abs(cav) / max(length(grad), 0.35) * 1.6), 2.0), hollow = smoothstep(-0.02, 0.14, cav);
  vec2 toL = uLight - p; float dl = length(toL), lit = 1.0 / (1.0 + pow(dl / uLightR, 2.0));
  float facing = max(dot(normalize(grad + 1e-4), normalize(toL + 1e-4)), 0.0);
  float fil = pow(ridged(q * 1.7 + 9.0), 3.0) * 1.2 + pow(ridged(q * 3.9 + 31.0), 4.0) * 0.7;
  /* finer than the large shapes: wisps and knots down to a few pixels of the map */
  float fine = fbm(q * 7.0 + 3.0), hair = pow(ridged(q * 8.5 + 77.0), 5.0);
  fil += hair * 0.6;
  float gas = body * mix(1.0, 0.22, hollow * uBubble) * (0.55 + 0.45 * uFil * fil) * (0.8 + 0.55 * fine);
  float thread = uFil * fil * smoothstep(0.0, 0.35, body + sh * 0.4 - 0.15) * sh;
  float front = wall * (0.25 + 1.5 * facing) * smoothstep(0.02, 0.4, body) * uRim;
  /* dust between us and the glow takes light away; near the light it also throws blue back */
  float dn = ridged(q * uDustScale + 57.0) * (0.55 + 0.9 * (fbm3(n * 0.8 + 70.0) * 0.5 + 0.5));
  float dust = smoothstep(uDustLo, uDustLo + 0.42, dn) * uDust * smoothstep(0.0, 0.5, sh + body);
  float T = exp(-2.6 * dust);
  float hue = smoothstep(0.3, 0.7, fbm3(q * 1.3 + 5.0) * 0.5 + 0.5), hue2 = smoothstep(0.4, 0.75, fbm3(q * 2.1 + 23.0) * 0.5 + 0.5);
  vec3 strand = mix(mix(uEmit, uEmit2, hue), uEmit3, hue2 * uHue);
  vec3 glow = uEmit * gas * mix(1.0, 0.35 + 1.3 * lit, uLitMix) + uEmit2 * (gas * lit * 1.2 + front) + strand * thread * 1.3;
  vec3 blue = uBlue * uReflect * lit * (0.5 * gas + 1.6 * dust * (1.0 - dust) + 0.25 * sh);
  vec3 col = (glow * uGain + blue) * T + uDustTint * dust * (0.02 + 0.10 * lit);
  float veil = clamp(1.0 - T * (1.0 - uVeil * gas), 0.0, 0.97);
  gl_FragColor = vec4(col * (1.0 - veil * 0.3) + grain(gl_FragCoord.xy), veil);
}`;

/**
 * A nebula over the whole map. Drawn once into a texture and shown as that, with the slow drift of `cloud` (`live` works it out again every frame, which costs nine times as much: only for measuring). Colours: `emit` the gas's own glow, `emit2` what it turns to
 * near the light, `emit3` a third in the strands, `blue` what dust near the light scatters. `light` is where the cluster sits
 * (parts of the shorter side from the top left corner).
 */
export function nebula(stage, o = {}) {
  const r = stage.rand(o.salt ?? "nebula"), S = stage.short, aspect = [stage.width / S, stage.height / S];
  let uShape = 0, uS0 = [0, 0, 1, 1], uS1 = [0, 0, 0, 0]; const shape = o.shape;
  if ( shape?.kind === "blob" ) { uShape = 1; uS0 = [shape.x, shape.y, shape.rx, shape.ry ?? shape.rx]; uS1 = [shape.angle ?? 0, 0, 0, 0]; }
  else if ( shape?.kind === "band" ) { const a = shape.angle ?? 0, n = [-Math.sin(a), Math.cos(a)]; uShape = 2; uS0 = [n[0], n[1], n[0] * (aspect[0] / 2) + n[1] * (aspect[1] / 2) + (shape.at ?? 0), shape.width ?? 0.2]; }
  else if ( shape?.kind === "shell" ) { uShape = 3; uS0 = [shape.x, shape.y, shape.radius, shape.width ?? 0.05]; uS1 = [shape.fill ?? 0, 0, 0, 0]; }
  else if ( shape?.kind === "side" ) { const a = shape.angle ?? 0, n = [-Math.sin(a), Math.cos(a)]; uShape = 5; uS0 = [n[0], n[1], n[0] * (aspect[0] / 2) + n[1] * (aspect[1] / 2) + (shape.at ?? 0), shape.soft ?? 0.3]; }
  const uniforms = { uSeed: [r.range(0, 200), r.range(0, 200)], uAspect: aspect, uLight: o.light ?? [aspect[0] / 2, aspect[1] / 2], uS0, uS1, uShape, uEdge: o.edge ?? 0.6,
    uScale: o.scale ?? 2, uFlow: o.flow ?? 1, uFil: o.fil ?? 0.6, uBubble: o.bubble ?? 0.6, uRim: o.rim ?? 0.6, uCut: o.cut ?? 0.55, uLo: o.lo ?? 0.3, uHi: o.hi ?? 0.9, uGain: o.gain ?? 0.6,
    uDust: o.dust ?? 0.6, uDustScale: o.dustScale ?? 1.4, uDustLo: o.dustLo ?? 0.5, uReflect: o.reflect ?? 0.2, uLightR: o.lightR ?? 0.35, uLitMix: o.litMix ?? 0.6, uVeil: o.veil ?? 0.25, uHue: o.hue ?? 0.5,
    uEmit: o.emit ?? [0.8, 0.16, 0.12], uEmit2: o.emit2 ?? [0.9, 0.7, 0.4], uEmit3: o.emit3 ?? [0.2, 0.6, 0.6], uBlue: o.blue ?? [0.35, 0.55, 1], uDustTint: o.dustTint ?? [0.5, 0.3, 0.2] };
  if ( o.live ) return stage.layer(NEBULA, uniforms);
  const [tw, th] = textureSize(stage.width, stage.height, o.most ?? 4096);
  const texture = stage.bake(NEBULA, uniforms, tw, th);
  const mesh = stage.layer(CLOUD_SHOW, { uTex: texture, uGain: 1, uFlow: o.drift ?? 0.6, uBreath: 0, uBreathRate: 0, uBreathWave: 0, uCentre: [0.5, 0.5], uFlashA: [0, 0, 1, 0], uFlashB: [0, 0, 1, 0], uFlashTint: [0, 0, 0] });
  mesh.texture = texture;
  return mesh;
}
