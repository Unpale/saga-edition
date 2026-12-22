/**
 * The explosion of something that hits: a flash, a fireball that swells and burns out, sparks, a little smoke. Only drawn, on this client.
 * Every part is worked out from its age alone, so it looks the same however few frames there are.
 */
const LAST = 1500;
let soft = null;

/** A soft round spot, tinted and stretched into everything else. */
function spot() {
  if ( soft?.baseTexture?.valid ) return soft;
  const c = document.createElement("canvas"), x = c.getContext("2d"), g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  c.width = c.height = 128;
  for ( const [at, a] of [[0, 1], [0.25, 0.8], [0.55, 0.28], [1, 0]] ) g.addColorStop(at, `rgba(255,255,255,${a})`);
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  return soft = PIXI.Texture.from(c);
}

/** What fire cools down through, from white hot to a dull red. heat: 1 to 0. */
export function fire(heat) {
  const steps = [[0, 0x3A0D06], [0.3, 0xC23A0E], [0.6, 0xFF8A24], [0.85, 0xFFD88A], [1, 0xFFFFFF]], h = Math.min(1, Math.max(0, heat)), n = Math.max(1, steps.findIndex(s => s[0] >= h));
  const [a, from] = steps[n - 1], [b, to] = steps[n], k = (h - a) / (b - a), mix = shift => Math.round(((from >> shift) & 255) + (((to >> shift) & 255) - ((from >> shift) & 255)) * k) << shift;
  return mix(16) | mix(8) | mix(0);
}
/** How far along something is that begins at one moment and lasts so long: 0 to 1, or null outside of it. */
export const during = (age, from, length) => ((age < from) || (age > from + length)) ? null : (age - from) / length;

/**
 * @param {object} o
 * @param {number} o.x
 * @param {number} o.y
 * @param {number} o.radius    How far the fire reaches, in pixels
 * @param {number|null} [o.back]   Which way it came from, in radians: most of the sparks fly back that way
 * @param {boolean} [o.calm]   For people who ask for less movement and no flashes: a glow that fades
 */
export function burst({ x, y, radius, back = null, calm = false }) {
  if ( !canvas?.ready ) return;
  const box = canvas.interface.addChild(new PIXI.Container()), parts = [], R = radius, rnd = (a, b) => a + Math.random() * (b - a), start = performance.now();
  box.position.set(x, y); box.eventMode = "none"; box.zIndex = 1002;
  const add = (move, glow = true) => { const s = box.addChild(new PIXI.Sprite(spot())); s.anchor.set(0.5); s.visible = false; if ( glow ) s.blendMode = PIXI.BLEND_MODES.ADD; parts.push([s, move]); };
  const put = (s, px, py, w, h, alpha, tint) => { s.position.set(px, py); s.width = w; s.height = h; s.alpha = alpha; s.tint = tint; };
  if ( calm ) add((s, age) => { const t = during(age, 0, LAST); if ( t === null ) return false; put(s, 0, 0, R * 1.8, R * 1.8, 0.6 * (1 - t), 0xFF9A3C); return true; });
  else {
    for ( let i = 0; i < 7; i++ ) {
      const a = rnd(0, Math.PI * 2), d = rnd(0.2, 0.6) * R, size = rnd(0.7, 1.1) * R, from = rnd(120, 320);
      add((s, age) => { const t = during(age, from, LAST - from); if ( t === null ) return false; const w = size * (0.6 + 0.8 * t); put(s, Math.cos(a) * d * (0.6 + t), Math.sin(a) * d * (0.6 + t), w, w, 0.5 * Math.sin(Math.PI * Math.sqrt(t)), 0x1E1C1E); return true; }, false);
    }
    for ( let i = 0; i < 18; i++ ) {
      const a = rnd(0, Math.PI * 2), d = Math.sqrt(Math.random()) * 0.62 * R, size = rnd(0.45, 0.95) * R, from = (i < 11) ? rnd(0, 60) : rnd(90, 330), length = rnd(420, 800);
      add((s, age) => { const t = during(age, from, length); if ( t === null ) return false; const out = 1 - (1 - t) ** 3, w = size * (0.35 + 0.75 * out); put(s, Math.cos(a) * d * out, Math.sin(a) * d * out, w, w, Math.min(1, (1 - t) * 1.5) * 0.8, fire(1 - t * 1.1)); return true; });
    }
    for ( let i = 0; i < 26; i++ ) {
      const a = ((back === null) || (i % 3 === 0)) ? rnd(0, Math.PI * 2) : back + rnd(-0.9, 0.9), d = rnd(0.7, 1.7) * R, length = rnd(450, 1100), thin = Math.max(1.5, R * rnd(0.025, 0.05));
      add((s, age) => { const t = during(age, 30, length); if ( t === null ) return false; const out = 1 - (1 - t) ** 2.4; s.rotation = a; put(s, Math.cos(a) * d * out, Math.sin(a) * d * out, Math.max(thin, R * 0.42 * (1 - t) ** 1.5), thin, 1 - t * t, fire(1 - t * 0.75)); return true; });
    }
    // The flash: a hot heart, and its light on everything around.
    add((s, age) => { const t = during(age, 0, 520); if ( t === null ) return false; put(s, 0, 0, R * 4, R * 4, 0.35 * (1 - t) ** 2, 0xFFB45A); return true; });
    add((s, age) => { const t = during(age, 0, 260); if ( t === null ) return false; const w = R * (0.8 + 1.2 * t); put(s, 0, 0, w, w, 1 - t, 0xFFFFFF); return true; });
  }
  const step = () => {
    const age = performance.now() - start;
    if ( box.destroyed || (age >= LAST) ) { canvas.app?.ticker.remove(step); if ( !box.destroyed ) box.destroy({ children: true }); return; }
    for ( const [s, move] of parts ) s.visible = move(s, age);
  };
  canvas.app.ticker.add(step);
}
