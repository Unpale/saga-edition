/**
 * The jump: the stars stretch into lines, the light swallows everything, and the scene has arrived.
 *
 * The GM sets it off from GM Tools. It is a picture of its own over the whole map (Foundry's overlay, which does not move with the
 * map), so it plays over any backdrop and over an ordinary map alike. In the same move the scene's backdrop may change: it is
 * changed at the moment the light hides everything, so arriving somewhere is one click.
 *
 * Every client that looks at the scene is told when it begins, in the server's time, and works its picture out from its age alone:
 * all see the same moment, and one that hears of it late comes in where the others are.
 *
 *     flags.saga-edition.backdropKept: { <kind>: { seed, options, brightness } }   how each look was set up when a jump last replaced it,
 *         so that a jump back to it brings the same sky: set the destination up in the scene's settings, jump away into the
 *         tunnel, and the jump out puts it back as it was.
 */
import { addTool } from "./toolbar.mjs";
import * as backdrops from "./backdrop.mjs";
import { hear } from "./sounds.mjs";

const ID = "saga-edition";

/* -------------------------------------------- */
/*  The timing and the lines: numbers only
/* -------------------------------------------- */

/** The moments of a jump, in milliseconds from its start. */
export const TIMES = { gather: 350, stretch: 1650, blind: 1950, hidden: 2400, clear: 2800, settle: 3150, end: 3400 };
/** How long after the GM's click it begins: time for the word to reach everyone. */
export const LEAD = 400;
/** Whoever hears of a jump later than this after it began sees what is left of it without its sound. */
export const LATE = 600;
/** For people who ask for less movement and no flashes: the map dims, and is shown again. */
export const CALM = { down: 700, hidden: 2400, end: 3200 };

const part = (age, from, to) => Math.min(1, Math.max(0, (age - from) / (to - from)));

/**
 * What a jump looks like at an age.
 * @returns {{veil: number, stars: number, stretch: number, light: number, settle: number, over: boolean}}
 *   veil: how dark the map is behind it; stars: how bright the points are; stretch: how far they are drawn out, 0 to 1;
 *   light: how much of everything the light has swallowed; settle: on arriving, how much is still left of the lines, 1 to 0
 */
export function moment(age, calm = false) {
  if ( calm ) return { veil: 0.9 * Math.min(part(age, 0, CALM.down), 1 - part(age, CALM.hidden, CALM.end)), stars: 0, stretch: 0, light: 0, settle: 0, over: age >= CALM.end };
  const T = TIMES, before = age < T.blind, s = part(age, T.gather, T.stretch);
  return {
    veil: before ? (0.45 * part(age, 0, T.gather)) + (0.37 * part(age, T.gather, T.stretch)) : 0.82 * (1 - part(age, T.hidden, T.end)),
    stars: before ? part(age, 0, T.gather) : 0,
    stretch: s * s * s,
    light: (age < T.hidden) ? part(age, T.stretch - 250, T.blind) ** 2 : (1 - part(age, T.hidden, T.clear)) ** 2,
    settle: (age < T.hidden) ? 0 : (1 - part(age, T.hidden, T.settle)) ** 2,
    over: age >= T.end
  };
}

/**
 * One star drawn out into a line, away from the middle: the further out it stands, the longer and the faster.
 * @param {{angle: number, far: number}} star   far: 0 (the middle) to 1 (the corner of the screen)
 * @param {number} stretch   0 to 1
 * @param {number} reach     pixels from the middle to the corner
 * @returns {{x: number, y: number, length: number}}  the middle of the line, and how long it is
 */
export function drawnOut(star, stretch, reach) {
  const head = star.far * reach * (1 + (0.35 * stretch)), length = stretch * reach * (0.1 + (1.7 * star.far));
  return { x: Math.cos(star.angle) * (head + (length / 2)), y: Math.sin(star.angle) * (head + (length / 2)), length };
}

/** Stars spread evenly over the screen, the same for the same number. */
export function scatter(count, random = Math.random) {
  return Array.from({ length: count }, () => ({ angle: random() * Math.PI * 2, far: 0.04 + (0.96 * Math.sqrt(random())), size: 0.6 + (random() * 0.9), bright: 0.45 + (random() * 0.55) }));
}

/**
 * The looks a scene can be given, whatever the backdrops' own module calls its list.
 * @param {object} module   the module's exports
 * @returns {{kind: string, label: string}[]}
 */
export function looksOf(module) {
  let found = null;
  for ( const name of ["backdrops", "listBackdrops", "backdropKinds", "backdropList", "looks", "registered", "BACKDROPS", "registry"] ) {
    const it = module?.[name], got = (typeof it === "function") ? it() : it;
    if ( got && (typeof got === "object") ) { found = got; break; }
  }
  const rows = !found ? [] : (found instanceof Map) ? [...found] : Array.isArray(found) ? found.map(e => Array.isArray(e) ? e : (typeof e === "string") ? [e, {}] : [e.kind ?? e.key ?? e.id, e]) : Object.entries(found);
  return rows.filter(([kind]) => typeof kind === "string").map(([kind, def]) => ({ kind, label: def?.label ?? kind }));
}

/* -------------------------------------------- */
/*  The picture
/* -------------------------------------------- */

let dot = null, running = null;

function spot() {
  if ( dot?.baseTexture?.valid ) return dot;
  const c = document.createElement("canvas"), x = c.getContext("2d"), g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  c.width = c.height = 128;
  for ( const [at, a] of [[0, 1], [0.2, 0.75], [0.5, 0.22], [1, 0]] ) g.addColorStop(at, `rgba(255,255,255,${a})`);
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  return dot = PIXI.Texture.from(c);
}

/**
 * Play it in a box of the overlay.
 * @param {PIXI.Container} parent
 * @param {() => {width: number, height: number}} size   the screen, asked each frame (a window may be resized)
 * @param {() => number} age                             milliseconds since it began
 * @param {{calm?: boolean, ticker: PIXI.Ticker, done?: () => void}} o
 * @returns {{stop: () => void}}
 */
export function play(parent, size, age, { calm = false, ticker, done = null }) {
  const box = parent.addChild(new PIXI.Container()), veil = box.addChild(new PIXI.Graphics()), sky = box.addChild(new PIXI.Container()), light = box.addChild(new PIXI.Container());
  box.eventMode = "none";
  const stars = calm ? [] : scatter(720).map(star => { const s = sky.addChild(new PIXI.Sprite(spot())); s.anchor.set(0.5); s.blendMode = PIXI.BLEND_MODES.ADD; s.rotation = star.angle; return [s, star]; });
  const glows = calm ? [] : [[0x3F7FE0, 2.6], [0x9CC6FF, 1.7], [0xF2F7FF, 1]].map(([tint, wide]) => { const s = light.addChild(new PIXI.Sprite(spot())); s.anchor.set(0.5); s.tint = tint; s.blendMode = PIXI.BLEND_MODES.ADD; return [s, wide]; });
  const wash = light.addChild(new PIXI.Graphics());
  const stop = () => { ticker.remove(step); if ( !box.destroyed ) box.destroy({ children: true }); if ( running?.stop === stop ) running = null; done?.(); };
  const step = () => {
    if ( box.destroyed ) return ticker.remove(step);
    const a = age(), m = moment(a, calm);
    if ( m.over ) return stop();
    const { width, height } = size(), reach = Math.hypot(width, height) / 2, unit = Math.max(1, reach / 900);
    box.visible = a >= 0;
    veil.clear().beginFill(0x02040C, Math.max(0, m.veil)).drawRect(0, 0, width, height).endFill();
    sky.position.set(width / 2, height / 2); light.position.set(width / 2, height / 2);
    // Going: every star is drawn out from where it stood. Arriving: the lines fall back into the light they came out of.
    const going = a < TIMES.hidden, drawn = going ? m.stretch : m.settle;
    for ( const [s, star] of stars ) {
      const at = drawnOut(star, drawn, reach), thick = unit * star.size * (going ? 2.2 + (1.8 * m.stretch) : 2.6);
      s.position.set(at.x, at.y); s.width = Math.max(thick, at.length); s.height = thick;
      s.alpha = going ? m.stars * star.bright * (0.6 + (0.4 * m.stretch)) : star.bright * Math.min(1, m.settle * 3);
      s.tint = (m.stretch > 0.25) || !going ? 0xCFE2FF : 0xFFFFFF;
    }
    // The light opens out of the middle until there is nothing else, and is gone again.
    for ( const [s, wide] of glows ) { const w = reach * wide * (0.15 + (2.4 * m.light)); s.width = s.height = w; s.alpha = Math.min(1, m.light * 1.3); }
    wash.clear();
    if ( m.light > 0.5 ) wash.beginFill(0xA9C6F2, ((m.light - 0.5) * 2) ** 1.5).drawRect(-width / 2, -height / 2, width, height).endFill();
  };
  ticker.add(step);
  step();
  return { stop };
}

/* -------------------------------------------- */
/*  In Foundry
/* -------------------------------------------- */

const J = (key, data) => data ? game.i18n.format(`SAGA.Jump.${key}`, data) : game.i18n.localize(`SAGA.Jump.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));

/** A jump was set off on a scene: whoever looks at that scene sees it. */
function shown({ scene, at } = {}) {
  if ( !canvas?.ready || (canvas.scene?.id !== scene) || !Number.isFinite(at) ) return;
  running?.stop();
  const screen = canvas.app.renderer.screen, calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  running = play(canvas.overlay, () => ({ width: screen.width, height: screen.height }), () => game.time.serverTime - at, { calm, ticker: canvas.app.ticker });
  // Its sound, if the GM chose one (Sound Effects: its own, else the one for a ship's jump), as it begins; whoever comes in late hears none.
  const until = at - game.time.serverTime;
  if ( until > -LATE ) setTimeout(() => hear(["jump", "hyperspace"]), Math.max(0, until));
}

/** The scene gets the look it has after the jump; how the look it had was set up is kept for a jump back. */
async function change(scene, kind) {
  const now = backdrops.backdropOf(scene), kept = scene.flags?.[ID]?.backdropKept?.[kind];
  if ( now?.kind === kind ) return;
  if ( now?.kind ) await scene.update({ [`flags.${ID}.backdropKept.${now.kind}`]: { seed: now.seed ?? 0, options: now.options ?? {}, brightness: now.brightness ?? 100 } });
  // (A look that was never set up here is shown as bright as the scene's backdrop is now.)
  await backdrops.setBackdrop(scene, { kind, seed: kept?.seed ?? Math.floor(Math.random() * 1e9), options: kept?.options ?? {}, brightness: kept?.brightness ?? now?.brightness ?? 100 });
}

/**
 * Set a jump off for everyone who looks at this scene. GM only.
 * @param {Scene} scene
 * @param {string} [to]   the look the scene has afterwards; none: it stays as it is
 */
export function jump(scene, to = "") {
  if ( !game.user.isGM || !scene ) return;
  const data = { scene: scene.id, at: game.time.serverTime + LEAD };
  game.socket.emit(`system.${ID}`, { op: "jump", data });
  shown(data);
  if ( to ) setTimeout(() => change(scene, to), LEAD + TIMES.blind);
}

/** The GM's window: what the scene looks like after the jump, and the button. */
export async function openJump() {
  const scene = canvas?.scene;
  if ( !game.user.isGM || !canvas?.ready || !scene ) return;
  const looks = looksOf(backdrops).map(l => ({ kind: l.kind, name: game.i18n.localize(l.label) })).sort((a, b) => a.name.localeCompare(b.name));
  // What is most likely wanted is already chosen: out of the tunnel, back to the sky the scene had; from anywhere else, into the tunnel.
  const now = backdrops.backdropOf(scene)?.kind ?? "", was = Object.keys(scene.flags?.[ID]?.backdropKept ?? {}).filter(k => (k !== now) && looks.some(l => l.kind === k)).pop() ?? "";
  const first = (now === "hyperspace") ? was : looks.some(l => l.kind === "hyperspace") ? "hyperspace" : "";
  const content = `<div class="saga-attack saga-jump"><h4>${esc(J("after"))}</h4><div class="form-group"><div class="form-fields"><select name="to" aria-label="${esc(J("after"))}" autofocus>
    <option value="">${esc(J("same"))}</option>${looks.filter(l => l.kind !== now).map(l => `<option value="${esc(l.kind)}"${l.kind === first ? " selected" : ""}>${esc(l.name)}</option>`).join("")}</select></div></div></div>`;
  const to = await foundry.applications.api.DialogV2.wait({ window: { title: J("title"), icon: "fa-solid fa-shuttle-space" }, classes: ["saga", "saga-roll-window"], position: { width: 380 }, rejectClose: false, content,
    buttons: [{ action: "go", label: J("go"), icon: "fa-solid fa-angles-right", default: true, callback: (event, button) => `go:${button.form.elements.to.value}` }] });
  if ( typeof to === "string" && to.startsWith("go:") ) jump(scene, to.slice(3));
}

/** Called at init. */
export function registerJump() {
  addTool("sagaJump", { title: "SAGA.Jump.title", icon: "fa-solid fa-shuttle-space", open: () => openJump(), gm: true });
  Hooks.once("ready", () => game.socket.on(`system.${ID}`, ({ op, data } = {}) => { if ( op === "jump" ) shown(data); }));
}
