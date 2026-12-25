/**
 * The hyperspace tunnel, as a backdrop for a scene in transit (module/backdrop.mjs draws it beneath the grid and the tokens).
 *
 * Drawn by code, nothing shipped as a picture: a tube of mottled blue light seen from inside, streaming out of the middle of the map.
 * The tube is a cloth of streaks (made once, from the scene's seed, so a scene always looks the same) laid on rings that grow
 * by the same share each, and slid along them: whatever is on it speeds up as it comes nearer, as it does in a tunnel. A second,
 * thinner cloth runs faster over the first, single streaks of light fly past, and far ahead there is the pale glow it all comes from.
 * Everything is worked out from the time alone, so the still picture is simply the moment nought.
 */
import { registerBackdrop } from "./backdrop.mjs";
import { GAIN } from "./backdrop-parts.mjs";

/* -------------------------------------------- */
/*  Numbers only
/* -------------------------------------------- */

/** Chance that is the same every time for the same seed. A seed may be a number or a word. */
export function seeded(seed) {
  let a = 0x9E3779B9;
  for ( const ch of String(seed ?? "") ) a = Math.imul(a ^ ch.charCodeAt(0), 0x85EBCA6B) >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/**
 * The rings of the tube and where the cloth lies on them.
 * Each ring is wider than the one before by the same share, and the cloth runs evenly from ring to ring: a mark on it that slides
 * outward at a steady pace on the cloth grows and quickens on the map.
 * @returns {{vertices: Float32Array, uvs: Float32Array, indices: Uint16Array}}  uvs: `around` turns of the cloth round the tube, `along` lengths of it from the far end to the near; `twist` turns it on the way
 */
export function tube({ rings, spokes, inner, outer, around, along, twist = 0 }) {
  const n = (rings + 1) * (spokes + 1), vertices = new Float32Array(n * 2), uvs = new Float32Array(n * 2), indices = new Uint16Array(rings * spokes * 6);
  for ( let i = 0, k = 0; i <= rings; i++ ) {
    const r = inner * ((outer / inner) ** (i / rings));
    for ( let j = 0; j <= spokes; j++, k += 2 ) {
      const a = (j / spokes) * Math.PI * 2;
      vertices[k] = Math.cos(a) * r; vertices[k + 1] = Math.sin(a) * r;
      uvs[k] = (around * j / spokes) + (twist * i / rings); uvs[k + 1] = along * i / rings;
    }
  }
  for ( let i = 0, k = 0; i < rings; i++ ) for ( let j = 0; j < spokes; j++ ) {
    const a = (i * (spokes + 1)) + j, b = a + 1, c = a + spokes + 1, d = c + 1;
    indices[k++] = a; indices[k++] = c; indices[k++] = b; indices[k++] = b; indices[k++] = c; indices[k++] = d;
  }
  return { vertices, uvs, indices };
}

/**
 * Cloud that meets itself at every edge: `across` by `down` knots of chance with a soft slope between them.
 * @returns {(x: number, y: number) => number}  0 to 1, for x and y in turns (1 = once round)
 */
export function weave(random, across, down) {
  const knots = Float32Array.from({ length: across * down }, () => random()), ease = t => t * t * (3 - (2 * t)), wrap = (n, m) => ((n % m) + m) % m;
  return (x, y) => {
    const fx = wrap(x, 1) * across, fy = wrap(y, 1) * down, i = Math.floor(fx), j = Math.floor(fy), u = ease(fx - i), v = ease(fy - j);
    const p = (ii, jj) => knots[(wrap(jj, down) * across) + wrap(ii, across)];
    return ((p(i, j) * (1 - u)) + (p(i + 1, j) * u)) * (1 - v) + ((p(i, j + 1) * (1 - u)) + (p(i + 1, j + 1) * u)) * v;
  };
}

/** A colour on the way through a list of [at, r, g, b] stops. */
export function shade(stops, at) {
  const t = Math.min(1, Math.max(0, at)), n = Math.max(1, stops.findIndex(s => s[0] >= t)), a = stops[n - 1], b = stops[n], k = (b[0] === a[0]) ? 0 : (t - a[0]) / (b[0] - a[0]);
  return [1, 2, 3].map(c => a[c] + ((b[c] - a[c]) * k));
}

/**
 * Where a single streak of light is at a moment: it comes out of the far glow, quickens, and is gone past the edge.
 * @param {{angle: number, every: number, from: number, long: number}} s   its direction, how many seconds one passing takes, where in it it began, its length as a share of how far out it is
 * @param {number} t       seconds
 * @param {number} inner   where it is born, in pixels from the middle
 * @param {number} outer   where it is gone
 * @returns {{x: number, y: number, length: number, alpha: number, r: number}}
 */
export function streak(s, t, inner, outer) {
  const p = ((((t / s.every) + s.from) % 1) + 1) % 1, r = inner * ((outer / inner) ** p), length = r * s.long * (0.35 + p);
  return { x: Math.cos(s.angle) * (r + (length / 2)), y: Math.sin(s.angle) * (r + (length / 2)), length, r, alpha: Math.sin(Math.PI * Math.min(1, p * 1.15)) ** 0.7 };
}

/** What the tube is coloured with, from its dark to its light. Blue through and through, white only where it is brightest. */
export const DEEP = [[0, 3, 8, 26], [0.3, 7, 22, 66], [0.55, 18, 56, 138], [0.76, 58, 122, 214], [0.9, 150, 196, 246], [1, 232, 243, 255]];
/** The thin cloth that runs over it: nothing at all but for its bright threads. */
export const THREADS = [[0, 0, 0, 0], [0.62, 0, 0, 0], [0.8, 34, 84, 170], [0.93, 132, 186, 246], [1, 236, 246, 255]];

/* -------------------------------------------- */
/*  Drawn
/* -------------------------------------------- */

const SIDE = 512;

/** A cloth of streaks: fine across, long along. */
function cloth(PIXI, random, stops, { fine, long, cloud, thread }) {
  const c = document.createElement("canvas"), x = c.getContext("2d"), img = x.createImageData(SIDE, SIDE), d = img.data;
  c.width = c.height = SIDE;
  const a = weave(random, fine, long), b = weave(random, fine * 2, long * 2), e = weave(random, fine * 4, long * 2), slow = weave(random, 6, 3), patch = weave(random, 3, 2);
  // A thread runs where the cloud crosses its middle: thin and bright, with dark on both sides of it.
  const ridge = (n, sharp) => (1 - Math.min(1, Math.abs((n * 2) - 1) * 2.2)) ** sharp;
  for ( let j = 0, k = 0; j < SIDE; j++ ) for ( let i = 0; i < SIDE; i++, k += 4 ) {
    const u = i / SIDE, v = j / SIDE, lit = slow(u, v), most = patch(u + (lit * 0.05), v);
    const n = (cloud * ((0.55 * lit) + (0.45 * most))) + (thread * ((0.5 * ridge(a(u, v), 2)) + (0.32 * ridge(b(u, v), 2.5)) + (0.18 * ridge(e(u, v), 3))) * (0.3 + (1.3 * lit * most)));
    const [r, g, bl] = shade(stops, n);
    d[k] = r; d[k + 1] = g; d[k + 2] = bl; d[k + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  const t = PIXI.Texture.from(c);
  t.baseTexture.wrapMode = PIXI.WRAP_MODES.REPEAT; t.baseTexture.mipmap = PIXI.MIPMAP_MODES.ON;
  return t;
}

/** A soft round light. */
function glow(PIXI) {
  const c = document.createElement("canvas"), x = c.getContext("2d"), g = x.createRadialGradient(128, 128, 0, 128, 128, 128);
  c.width = c.height = 256;
  for ( const [at, a] of [[0, 1], [0.12, 0.82], [0.3, 0.42], [0.55, 0.14], [0.8, 0.03], [1, 0]] ) g.addColorStop(at, `rgba(255,255,255,${a})`);
  x.fillStyle = g; x.fillRect(0, 0, 256, 256);
  return PIXI.Texture.from(c);
}

/** A streak: bright at its head, trailing off behind. */
function trail(PIXI) {
  const c = document.createElement("canvas"), x = c.getContext("2d");
  c.width = 128; c.height = 8;
  const g = x.createLinearGradient(0, 0, 128, 0);
  for ( const [at, a] of [[0, 0], [0.7, 0.35], [0.95, 1], [1, 0]] ) g.addColorStop(at, `rgba(255,255,255,${a})`);
  x.fillStyle = g; x.fillRect(0, 2, 128, 4);
  x.globalCompositeOperation = "destination-in";
  const s = x.createLinearGradient(0, 0, 0, 8);
  for ( const [at, a] of [[0, 0], [0.5, 1], [1, 0]] ) s.addColorStop(at, `rgba(255,255,255,${a})`);
  x.fillStyle = s; x.fillRect(0, 0, 128, 8);
  return PIXI.Texture.from(c);
}

/**
 * The scene's brightness, laid over the finished picture (its parts are lights added to one another, so each cannot be given it alone):
 * dimmer is plain dimming; brighter lifts the faint most and lets nothing pass white (`gained`, module/backdrop-parts.mjs).
 */
const BRIGHT = `
varying vec2 vTextureCoord; uniform sampler2D uSampler; uniform float uGainAll;${GAIN}
void main(){ vec4 c = texture2D(uSampler, vTextureCoord);
  /* dimmed, its white would stand grey against the blue and look yellow: it is cooled as it dims */
  vec3 cool = mix(vec3(1.0), vec3(0.6, 0.82, 1.0), clamp(1.0 - uGainAll, 0.0, 1.0));
  gl_FragColor = vec4(gained(c.rgb, uGainAll) * cool, c.a); }`;

/** @returns {{view: PIXI.Container, tick: (dt: number, t: number) => void, destroy: () => void}} */
export function make({ width, height, seed, gain = 1, renderer = null, PIXI = globalThis.PIXI }) {
  const random = seeded(seed), view = new PIXI.Container(), R = Math.hypot(width, height) * 0.53, inner = R * 0.004, made = [];
  view.eventMode = "none";
  const hold = view.addChild(new PIXI.Container());
  hold.position.set(width / 2, height / 2);
  const edge = view.addChild(new PIXI.Graphics().beginFill(0xFFFFFF).drawRect(0, 0, width, height).endFill());
  hold.mask = edge;
  hold.addChild(new PIXI.Graphics().beginFill(0x030818).drawRect(-width / 2, -height / 2, width, height).endFill());
  if ( (Number(gain) || 1) !== 1 ) { const bright = new PIXI.Filter(undefined, BRIGHT, { uGainAll: Number(gain) }); bright.resolution = renderer?.resolution ?? 1; hold.filters = [bright]; }

  // The two cloths on their rings. (The mesh keeps where the cloth lay at the start; each moment it is slid on from there.)
  const layer = (stops, weaveOf, grid, pace, turn, add) => {
    const texture = cloth(PIXI, random, stops, weaveOf), shape = tube({ rings: 30, spokes: 96, inner, outer: R, ...grid }), base = shape.uvs.slice();
    const mesh = hold.addChild(new PIXI.Mesh(new PIXI.MeshGeometry(shape.vertices, shape.uvs, shape.indices), new PIXI.MeshMaterial(texture)));
    if ( add ) mesh.blendMode = PIXI.BLEND_MODES.ADD;
    made.push(texture);
    const buffer = mesh.geometry.getBuffer("aTextureCoord"), start = random();
    return t => { const off = (start - (t * pace)) % 1; for ( let k = 1; k < base.length; k += 2 ) buffer.data[k] = base[k] + off; buffer.update(); mesh.rotation = t * turn; };
  };
  const slide = [
    layer(DEEP, { fine: 28, long: 3, cloud: 0.56, thread: 1.05 }, { around: 3, along: 2, twist: 0.35 }, 0.2, 0.012, false),
    layer(THREADS, { fine: 44, long: 2, cloud: 0.46, thread: 1.1 }, { around: 2, along: 1.4, twist: -0.2 }, 0.38, -0.02, true)
  ];

  // Single streaks of light flying past.
  const line = trail(PIXI), spot = glow(PIXI), streaks = [];
  made.push(line, spot);
  for ( let i = 0; i < 150; i++ ) {
    const s = hold.addChild(new PIXI.Sprite(line));
    s.anchor.set(0.5); s.blendMode = PIXI.BLEND_MODES.ADD; s.tint = [0xBFD9FF, 0xE6F1FF, 0x8FBBFF][i % 3];
    streaks.push([s, { angle: random() * Math.PI * 2, every: 1.5 + (random() * 2.6), from: random(), long: 0.1 + (random() * 0.22), bright: 0.4 + (random() * 0.6), thin: 0.6 + (random() * 0.9) }]);
  }

  // Far ahead: where it all comes from. Pale, so that whatever stands in the middle of the map is still seen.
  const far = [[1.25, 0.3, 0x2C6BD6], [0.5, 0.42, 0x7FB4FF], [0.17, 0.6, 0xEAF3FF]].map(([size, alpha, tint]) => {
    const s = hold.addChild(new PIXI.Sprite(spot));
    s.anchor.set(0.5); s.blendMode = PIXI.BLEND_MODES.ADD; s.tint = tint;
    return [s, size * R, alpha];
  });

  const place = t => {
    for ( const fn of slide ) fn(t);
    for ( const [s, of] of streaks ) {
      const at = streak(of, t, R * 0.03, R * 1.05);
      s.position.set(at.x, at.y); s.rotation = of.angle; s.width = at.length; s.height = Math.max(1.5, at.r * 0.006 * of.thin); s.alpha = at.alpha * of.bright;
    }
    far.forEach(([s, size, alpha], i) => { const beat = 1 + (0.04 * Math.sin((t * (0.9 + (i * 0.37))) + i)); s.width = s.height = size * beat; s.alpha = alpha * (2 - beat); });
  };
  place(0);
  return {
    view,
    tick: (dt, t) => place(t),
    destroy: () => { if ( !view.destroyed ) view.destroy({ children: true }); for ( const t of made ) t.destroy(true); }
  };
}

/** Called at init. */
export function registerHyperspace() {
  registerBackdrop("hyperspace", { label: "SAGA.Jump.tunnel", group: "motion", gain: true, make });
}
