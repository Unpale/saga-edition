/**
 * Space backdrops: the photographs that can lie behind a look, and how one is laid over a scene.
 * The pictures are in assets/space/ with their credits (CREDITS.md there says the same as this list); each is free to pass on
 * with its credit shown, which the game does in "Picture Credits". Nothing here knows about Foundry.
 */
const CCBY = { licence: "CC BY 4.0", licenceUrl: "https://creativecommons.org/licenses/by/4.0/" };
const JPL = { licence: "JPL Image Use Policy: free to use, credit asked", licenceUrl: "https://www.jpl.nasa.gov/jpl-image-use-policy/" };

/** `level`: shown that much brighter than the others (a picture that is mostly dark). `stars`: how many of our own stars go over it.
 * `suits`: the looks it can lie behind, the first of a look's list being its usual sky. `object`: one far-off thing, shown small, never over the whole map. */
export const SKIES = [
  { key: "carina", file: "carina-nebula.webp", w: 2048, h: 992, level: 0.75, title: "Carina Nebula mosaic: Star birth in the extreme (Hubble)", credit: "NASA, ESA, N. Smith (University of California, Berkeley), and The Hubble Heritage Team (STScI/AURA)", ...CCBY, source: "https://esahubble.org/images/heic0707a/", suits: ["emissionNebula"] },
  { key: "heartAndSoul", file: "heart-and-soul-nebulae.webp", w: 2048, h: 1452, title: "Heart and Soul nebulae in infrared (WISE)", credit: "NASA/JPL-Caltech/UCLA", ...JPL, source: "https://images.nasa.gov/details/PIA13112", suits: ["emissionNebula"] },
  { key: "m78", file: "reflection-nebula-m78.webp", w: 2048, h: 1985, title: "Messier 78: a reflection nebula in Orion", credit: "ESO/Igor Chekalin", ...CCBY, source: "https://www.eso.org/public/images/eso1105a/", suits: ["reflectionNebula"] },
  { key: "witchHead", file: "witch-head-nebula.webp", w: 2048, h: 2048, title: "Witch Head nebula in infrared (WISE): Witch Head Brews Baby Stars", credit: "NASA/JPL-Caltech", ...JPL, source: "https://images.nasa.gov/details/PIA17553", suits: ["reflectionNebula"] },
  { key: "galacticCentre", file: "galactic-centre.webp", w: 2048, h: 1173, title: "A 340-million pixel starscape from Paranal (galactic centre)", credit: "ESO/S. Guisard (www.eso.org/~sguisard)", ...CCBY, source: "https://www.eso.org/public/images/eso0934a/", suits: ["deepField", "darkNebula"], stars: 0.45, level: 0.85 },
  { key: "veil", file: "veil-nebula.webp", w: 2048, h: 1365, title: "Veil Nebula (Hubble): Revisiting the Veil Nebula", credit: "NASA, ESA, Hubble Heritage Team", ...CCBY, source: "https://esahubble.org/images/heic1520a/", suits: ["supernovaRemnant"] },
  { key: "spiral", file: "spiral-galaxy-ngc1232.webp", w: 640, h: 645, title: "Spiral galaxy NGC 1232", credit: "ESO", ...CCBY, source: "https://www.eso.org/public/images/eso9845d/", suits: ["galacticRim"], object: true }
];

/** The rocks' shapes: made for this system from shape models that are free of copyright. */
export const ROCKS = { file: "asteroid-shapes.webp", title: "Asteroid shapes, drawn from the shape models of Eros, Itokawa, Bennu, Vesta, Phobos, Deimos, Geographos, Toutatis, Kleopatra, Mithra, Golevka and 1996 HW1",
  credit: "NASA (NASA 3D Resources); NASA Visualization Technology Applications and Development (VTAD); NASA/JPL-Caltech", licence: "Not copyrighted: NASA media usage guidelines", licenceUrl: "https://www.nasa.gov/nasa-brand-center/images-and-media/",
  source: "https://github.com/nasa/NASA-3D-Resources" };

export const SKY_FOLDER = "systems/saga-edition/assets/space";
export const skyOf = key => SKIES.find(s => s.key === key) ?? null;
/** The photographs a look can have behind it, its usual one first. */
export const skiesFor = look => SKIES.filter(s => s.suits.includes(look)).sort((a, b) => a.suits.indexOf(look) - b.suits.indexOf(look));

/**
 * Which sky a look gets: the one chosen where that suits the look, else its usual photograph; "code" (or photographs switched
 * off, or none suiting) means drawn by code: null.
 */
export function skyChoice(look, chosen, photos = true) {
  const mine = skiesFor(look);
  if ( !photos || !mine.length || (chosen === "code") ) return null;
  return mine.find(s => s.key === chosen) ?? mine[0];
}

/**
 * How a picture of `w` by `h` is laid over a scene of `width` by `height` so that it covers it without being stretched:
 * turned by quarter-turns, mirrored, and moved within what hangs over the edges, all from the seed, so one picture gives
 * several skies. A quarter-turn that would need the picture much larger than lying as it is, is not taken.
 * Returns `{ quarter, flipX, flipY, scale, x, y }`: the picture's middle at x, y, drawn `scale` times its size.
 */
export function skyPlacement(seed, w, h, width, height, by = {}) {
  let a = (Math.trunc(Number(seed)) || 1) >>> 0;
  const next = () => { a = (Math.imul(a ^ (a >>> 15), 2246822507) + 0x6D2B79F5) >>> 0; a ^= a >>> 13; return (a >>> 0) / 4294967296; };
  next();
  const need = q => (q % 2) ? Math.max(width / h, height / w) : Math.max(width / w, height / h);
  const least = Math.min(need(0), need(1)), turns = [0, 1, 2, 3].filter(q => need(q) <= least * 1.25);
  // What the GM changed by hand comes on top of what the seed chose: quarter turns, a zoom in hundredths, a shift in hundredths of the map.
  const quarter = (turns[Math.floor(next() * turns.length)] + (Math.trunc(Number(by.turn)) || 0)) % 4, scale = need(quarter) * Math.max(1, (Number(by.zoom) || 100) / 100);
  const ew = ((quarter % 2) ? h : w) * scale, eh = ((quarter % 2) ? w : h) * scale;
  const flipX = next() < 0.5, flipY = next() < 0.5, fx = next(), fy = next();
  // The picture always covers the map: a shift stops where its edge would come into view.
  const within = (at, size, extent) => Math.min(extent / 2, Math.max(size - extent / 2, at));
  return { quarter, flipX, flipY, scale, x: within(width / 2 + (fx - 0.5) * (ew - width) + width * (Number(by.dx) || 0) / 100, width, ew),
    y: within(height / 2 + (fy - 0.5) * (eh - height) + height * (Number(by.dy) || 0) / 100, height, eh) };
}

/** How bright a photograph is shown: about half, so the map reads over it, following the scene's brightness. */
export const skyDim = (gain = 1) => Math.min(1, Math.max(0.05, 0.5 * gain));
