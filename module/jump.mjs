/**
 * The jump: the stars stretch into lines, the light swallows everything, and the party is somewhere else.
 *
 * It is a change of scene. The GM chooses where to (GM Tools > Hyperspace Jump); whoever goes sees the stars drawn out and the light
 * on the scene they leave, is taken to the destination while the light hides everything, and sees the arrival there: the lines fall
 * back into points and the light fades, over whatever that scene is. With "Bring Everyone" the destination becomes the active scene
 * (Foundry then takes every user there); without it only those who look at the scene the jump starts from go, each by viewing the
 * destination themselves, the way Foundry's own "pull to scene" does.
 *
 * Every client that goes is told when it begins, in the server's time, and works the first half out from its age alone: all see the
 * same moment. The second half begins for each when its own map of the destination is ready (never before the common moment, and
 * after WAIT at the latest, so that nobody is left before a blank screen when a scene loads slowly).
 *
 * The picture is in two parts: the stars and the opening light are drawn in Foundry's overlay (which does not move with the map and
 * is made anew if the change of scene took it away); the light that covers everything is a plain sheet over the map's own element,
 * which no change of scene touches.
 *
 * A journey is usually two jumps: into a scene that has the Hyperspace Tunnel as its backdrop, where play goes on while the journey
 * lasts, and out of it to the arrival. "Into Hyperspace" goes to the world's tunnel scene, and makes one where there is none.
 * Tokens are not moved from scene to scene: the GM places the ship or the crew at the destination.
 *
 * A journey the party plots begins by itself: when an Astrogate check is settled (module/galaxy.mjs, the one place every plot passes),
 * `plotted` has the active GM's client take everyone into the ship in hyperspace, whatever the check came to. There play goes on.
 * The GM ends it: on a scene in hyperspace the window is "Leave Hyperspace", and the arrival is followed by the destination's
 * location caption (module/caption.mjs). The window's own jump is for when nobody plots: an NPC's ship, the GM's choice.
 *
 *     flags.saga-edition.jumpFrom on a scene: the scene the last jump to it started from (offered first for the way back).
 *     flags.saga-edition.jumpTunnel on a scene: it is the ship in hyperspace, where a plotted jump and "Into Hyperspace" lead: the one
 *         made for it, or the scene the GM ticked in its settings ("The ship in hyperspace"; one in the world at a time).
 *     flags.saga-edition.jumpTest on a ship, for trying it in a world others are in: { to: scene id, only: [user ids] } sends a
 *         plotted jump of that ship to that scene and takes only those users.
 */
import { addTool } from "./toolbar.mjs";
import * as backdrops from "./backdrop.mjs";
import { hear } from "./sounds.mjs";
import { relay, onRelay } from "./relay.mjs";
import { captionWaits, captionText, showCaption } from "./caption.mjs";

const ID = "saga-edition";

/* -------------------------------------------- */
/*  The timing and the lines: numbers only
/* -------------------------------------------- */

/** The moments of a jump, in milliseconds from its start. From `hidden` on they count from the moment the arrival begins. */
export const TIMES = { gather: 350, stretch: 1650, blind: 1950, hidden: 2400, clear: 2800, settle: 3150, end: 3400 };
/** How long after the GM's click it begins: time for the word to reach everyone. */
export const LEAD = 400;
/** Whoever hears of a jump later than this after it began sees what is left of it without its sound. */
export const LATE = 600;
/** How long the light waits for the destination's map, at most, after it has covered everything. */
export const WAIT = 9000;
/** How long one who was to be taken along waits before going by themselves. */
export const ALONE = 1500;
/** For people who ask for less movement and no flashes: the map dims, and is shown again. */
export const CALM = { down: 700, hidden: 2400, end: 3200 };

const part = (age, from, to) => Number.isFinite(from) ? Math.min(1, Math.max(0, (age - from) / (to - from))) : 0;

/**
 * What a jump looks like at an age.
 * @param {number} age             milliseconds since it began
 * @param {boolean} [calm]
 * @param {number|null} [arrived]  the age at which the arrival began (TIMES.hidden when nothing held it up); null: not yet, the light waits
 * @returns {{veil: number, stars: number, stretch: number, light: number, settle: number, over: boolean}}
 *   veil: how dark the map is behind it; stars: how bright the points are; stretch: how far they are drawn out, 0 to 1;
 *   light: how much of everything the light has swallowed; settle: on arriving, how much is still left of the lines, 1 to 0
 */
export function moment(age, calm = false, arrived = TIMES.hidden) {
  const held = arrived === null;
  if ( calm ) { const late = held ? Infinity : arrived - CALM.hidden;
    return { veil: Math.min(part(age, 0, CALM.down), 1 - part(age, CALM.hidden + late, CALM.end + late)), stars: 0, stretch: 0, light: 0, settle: 0, over: !held && (age >= CALM.end + late) }; }
  const T = TIMES, late = held ? Infinity : arrived - T.hidden, before = age < T.blind, here = !held && (age >= arrived), s = part(age, T.gather, T.stretch);
  return {
    veil: before ? (0.45 * part(age, 0, T.gather)) + (0.37 * part(age, T.gather, T.stretch)) : 0.82 * (1 - part(age, T.hidden + late, T.end + late)),
    stars: before ? part(age, 0, T.gather) : 0,
    stretch: s * s * s,
    light: here ? (1 - part(age, T.hidden + late, T.clear + late)) ** 2 : part(age, T.stretch - 250, T.blind) ** 2,
    settle: here ? (1 - part(age, T.hidden + late, T.settle + late)) ** 2 : 0,
    over: !held && (age >= T.end + late)
  };
}

/**
 * When the arrival begins: once the destination's map is ready, not before the common moment, and after the longest wait whatever happens.
 * @returns {number|null} the age it begins at; null: not yet
 */
export function arrival(age, ready, calm = false) {
  const first = calm ? CALM.hidden : TIMES.hidden;
  if ( age < first ) return null;
  return (ready || (age >= TIMES.blind + WAIT)) ? age : null;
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
 * Whether this client goes along: everyone does when everyone is brought; otherwise those who look at the scene it starts from.
 */
export const goes = ({ from, everyone, only = null }, viewed, me = "") => Array.isArray(only) ? only.includes(me) : (!!everyone || (!!from && (viewed === from)));

/**
 * Whether a ship that plots a jump takes the party along: the ship of the star chart, where the chart has one; else a ship players own or crew.
 */
export const ours = ({ chartShip = "", ship = "", playerOwned = false }) => chartShip ? (chartShip === ship) : !!playerOwned;

/**
 * The destination that is offered first.
 * @param {{id: string, name: string, world?: string, tunnel?: boolean, jumpFrom?: string}[]} scenes   the world's scenes
 * @param {string} here         the scene the jump starts from
 * @param {string} [bound]      the world the course on the star chart leads to
 * @returns {string} a scene's id, or "" when there is nothing to go by
 */
export function suggest(scenes, here, bound = "") {
  const others = scenes.filter(s => s.id !== here).sort((a, b) => a.name.localeCompare(b.name)), now = scenes.find(s => s.id === here);
  // Where the course leads; in open space rather than in the tunnel, if both are on that world.
  const there = bound ? others.filter(s => s.world === bound) : [];
  if ( there.length && (now?.world !== bound) ) return (there.find(s => !s.tunnel) ?? there[0]).id;
  // The way back.
  if ( now?.jumpFrom && others.some(s => s.id === now.jumpFrom) ) return now.jumpFrom;
  return "";
}

/**
 * The ship in hyperspace, where a plotted jump and "Into Hyperspace" lead: the scene that is marked as it (made for it, or ticked by the GM).
 * A scene that only has the tunnel for its backdrop is not taken for it. Not the scene the jump starts from.
 */
export function tunnelOf(scenes, here) {
  return scenes.find(s => s.made && (s.id !== here))?.id ?? "";
}

/* -------------------------------------------- */
/*  The picture
/* -------------------------------------------- */

let dot = null, running = null;
const SHEET = "saga-jump-light";

function spot() {
  if ( dot?.baseTexture?.valid ) return dot;
  const c = document.createElement("canvas"), x = c.getContext("2d"), g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  c.width = c.height = 128;
  for ( const [at, a] of [[0, 1], [0.2, 0.75], [0.5, 0.22], [1, 0]] ) g.addColorStop(at, `rgba(255,255,255,${a})`);
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  return dot = PIXI.Texture.from(c);
}

/** The sheet of light over the map's own element (under the interface): what hides the change of scene. */
function sheet() {
  let el = document.getElementById(SHEET);
  if ( el ) return el;
  el = document.createElement("div");
  el.id = SHEET;
  Object.assign(el.style, { position: "fixed", inset: "0", pointerEvents: "none", opacity: "0", zIndex: "0" });
  const board = document.getElementById("board");
  if ( board?.parentElement ) board.after(el); else document.body.prepend(el);
  return el;
}

/** The stars and the opening light, in a box of the overlay. */
function drawing(parent, calm) {
  const box = parent.addChild(new PIXI.Container()), veil = box.addChild(new PIXI.Graphics()), sky = box.addChild(new PIXI.Container()), light = box.addChild(new PIXI.Container());
  box.eventMode = "none";
  const stars = calm ? [] : scatter(720).map(star => { const s = sky.addChild(new PIXI.Sprite(spot())); s.anchor.set(0.5); s.blendMode = PIXI.BLEND_MODES.ADD; s.rotation = star.angle; return [s, star]; });
  const glows = calm ? [] : [[0x3F7FE0, 2.6], [0x9CC6FF, 1.7], [0xF2F7FF, 1]].map(([tint, wide]) => { const s = light.addChild(new PIXI.Sprite(spot())); s.anchor.set(0.5); s.tint = tint; s.blendMode = PIXI.BLEND_MODES.ADD; return [s, wide]; });
  return { box, veil, sky, light, stars, glows };
}

/**
 * Play it.
 * @param {object} o
 * @param {() => PIXI.Container|null} o.parent     the overlay, asked each frame: none while a map is being made
 * @param {() => {width: number, height: number}} o.size   the screen, asked each frame (a window may be resized)
 * @param {() => number} o.age                     milliseconds since it began
 * @param {() => boolean} o.ready                  whether the destination's map is there
 * @param {boolean} [o.calm]
 * @param {(over: boolean) => void} [o.done]       called when it ends: true when it played to its end
 * @returns {{stop: () => void}}
 */
export function play({ parent, size, age, ready, calm = false, done = null }) {
  let d = null, arrived = null, frame = 0, stopped = false;
  const cover = sheet();
  cover.style.background = calm ? "#02040C" : "#A9C6F2";
  const stop = (over = false) => { if ( stopped ) return; stopped = true; cancelAnimationFrame(frame); if ( d && !d.box.destroyed ) d.box.destroy({ children: true }); cover.style.opacity = "0"; if ( running?.stop === stop ) running = null; done?.(over === true); };
  const step = () => {
    if ( stopped ) return;
    frame = requestAnimationFrame(step);
    const a = age();
    arrived ??= arrival(a, ready(), calm);
    const m = moment(a, calm, arrived);
    if ( m.over ) return stop(true);
    // The sheet: for the calm, the dimming itself; otherwise the light once it has opened over everything.
    cover.style.opacity = String(calm ? Math.max(0, m.veil) : (m.light > 0.5) ? ((m.light - 0.5) * 2) ** 1.5 : 0);
    if ( calm ) return;
    // The stars and the opening light: in the overlay of the map that is there now.
    const p = parent();
    if ( !p ) return;
    if ( !d || d.box.destroyed || (d.box.parent !== p) ) { if ( d && !d.box.destroyed ) d.box.destroy({ children: true }); d = drawing(p, calm); }
    const { width, height } = size(), reach = Math.hypot(width, height) / 2, unit = Math.max(1, reach / 900), here = arrived !== null;
    d.box.visible = a >= 0;
    d.veil.clear().beginFill(0x02040C, Math.max(0, m.veil)).drawRect(0, 0, width, height).endFill();
    d.sky.position.set(width / 2, height / 2); d.light.position.set(width / 2, height / 2);
    // Going: every star is drawn out from where it stood. Arriving: the lines fall back into the light they came out of.
    const drawn = here ? m.settle : m.stretch;
    for ( const [s, star] of d.stars ) {
      const at = drawnOut(star, drawn, reach), thick = unit * star.size * (here ? 2.6 : 2.2 + (1.8 * m.stretch));
      s.position.set(at.x, at.y); s.width = Math.max(thick, at.length); s.height = thick;
      s.alpha = here ? star.bright * Math.min(1, m.settle * 3) : m.stars * star.bright * (0.6 + (0.4 * m.stretch));
      s.tint = (m.stretch > 0.25) || here ? 0xCFE2FF : 0xFFFFFF;
    }
    // The light opens out of the middle until there is nothing else, and is gone again.
    for ( const [s, wide] of d.glows ) { const w = reach * wide * (0.15 + (2.4 * m.light)); s.width = s.height = w; s.alpha = Math.min(1, m.light * 1.3); }
  };
  step();
  return { stop };
}

/* -------------------------------------------- */
/*  In Foundry
/* -------------------------------------------- */

const J = (key, data) => data ? game.i18n.format(`SAGA.Jump.${key}`, data) : game.i18n.localize(`SAGA.Jump.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const isTunnel = scene => backdrops.backdropOf(scene)?.kind === "hyperspace";
/** The world's scenes as the choosing needs them. */
const listed = () => game.scenes.map(s => ({ id: s.id, name: s.name, world: s.flags?.[ID]?.world ?? "", tunnel: isTunnel(s), made: !!s.flags?.[ID]?.jumpTunnel, jumpFrom: s.flags?.[ID]?.jumpFrom ?? "" }));

/** A jump was set off: whoever goes along sees it, and is at the destination when it is over. */
function shown(data = {}) {
  const { from, to, at, everyone } = data, there = game.scenes.get(to);
  if ( !there || !Number.isFinite(at) || !goes(data, canvas?.scene?.id ?? "", game.user.id) ) return;
  running?.stop();
  // The destination's location caption waits for the arrival, and is shown once when it has played.
  captionWaits(to);
  running = play({
    done: () => { captionWaits(""); if ( canvas?.ready && (canvas.scene?.id === to) ) showCaption(captionText(there)); },
    calm: matchMedia("(prefers-reduced-motion: reduce)").matches,
    parent: () => (canvas?.ready && canvas.overlay && !canvas.overlay.destroyed) ? canvas.overlay : null,
    size: () => canvas.app.renderer.screen,
    age: () => game.time.serverTime - at,
    ready: () => !!canvas?.ready && (canvas.scene?.id === to)
  });
  // Once the light hides everything: off to the destination. Brought with everyone, a client waits for the scene to be made the
  // active one (which takes it there) and goes by itself only if that does not come. (By the clock, not by the picture: a window
  // that is not in front draws nothing, and goes all the same.)
  setTimeout(() => { if ( canvas?.scene?.id !== to ) there.view(); }, Math.max(0, at + TIMES.blind + (everyone ? ALONE : 0) - game.time.serverTime));
  // Its sound, if the GM chose one (Sound Effects: its own, else the one for a ship's jump), as it begins; whoever comes in late hears none.
  const until = at - game.time.serverTime;
  if ( until > -LATE ) setTimeout(() => hear(["jump", "hyperspace"]), Math.max(0, until));
}

/**
 * Set a jump off. GM only.
 * @param {Scene} from               the scene it starts from
 * @param {Scene} to                 the destination
 * @param {object} [o]
 * @param {boolean} [o.everyone]     the destination becomes the active scene, and every user goes; else only those who look at `from`
 * @param {string[]} [o.only]        only these users go, wherever they look (for trying it out)
 */
export async function jump(from, to, { everyone = true, only = null } = {}) {
  // (With everyone brought, where it starts from matters only for the way back: there may be no such scene.)
  if ( !game.user.isGM || !to || (from === to) || (!from && !everyone) ) return;
  // Everybody has the destination's pictures by the time the light covers the map.
  game.scenes.preload(to.id, { broadcast: true });
  if ( from && (to.flags?.[ID]?.jumpFrom !== from.id) ) await to.setFlag(ID, "jumpFrom", from.id);
  if ( Array.isArray(only) ) everyone = false;
  const data = { from: from?.id ?? "", to: to.id, everyone: !!everyone, ...(Array.isArray(only) ? { only } : {}), at: game.time.serverTime + LEAD };
  game.socket.emit(`system.${ID}`, { op: "jump", data });
  shown(data);
  // The party travels: the destination is the scene of play from the moment nobody sees the change. (One that is active already: all are called to it.)
  if ( everyone ) setTimeout(() => to.active ? to.pullUsers(game.users) : to.activate(), LEAD + TIMES.blind);
}

/** The scene in hyperspace: the world's own, or a new one the size of the scene the jump starts from (the GMs are told they may choose another). */
async function tunnelScene(from) {
  const id = tunnelOf(listed(), from.id);
  if ( id ) return game.scenes.get(id);
  const { width, height, padding, grid } = from.toObject();
  foundry.documents.ChatMessage.implementation.create({ whisper: game.users.filter(u => u.isGM).map(u => u.id), speaker: { alias: J("title") }, content: `<p>${esc(J("made", { name: J("inHyperspace") }))}</p>` });
  return foundry.documents.Scene.implementation.create({ name: J("inHyperspace"), width, height, padding, grid, navigation: true, tokenVision: false, environment: { globalLight: { enabled: true } },
    flags: { [ID]: { jumpTunnel: true, backdrop: { kind: "hyperspace", seed: Math.floor(Math.random() * 1e9), options: {}, brightness: 100 } } } });
}

/** Whether a scene is in hyperspace: the ship in hyperspace, or any scene with the tunnel round it. */
const inHyperspace = scene => !!scene?.flags?.[ID]?.jumpTunnel || isTunnel(scene);

/**
 * An Astrogate check was settled for this ship (any client): the party's ship jumps at once, by the active GM's client.
 * Nothing when the party is in hyperspace already (the same plot checked again), or the ship is not the party's.
 */
export async function plotted(ship) {
  if ( !ship ) return;
  let chartShip = "";
  try { chartShip = (await import("./galaxy.mjs")).stateNow().ship ?? ""; } catch ( err ) { chartShip = ""; }
  const test = ship.flags?.[ID]?.jumpTest ?? null;
  const crewed = (ship.system?.stations ?? []).some(st => st.actor && fromUuidSync(st.actor)?.hasPlayerOwner);
  if ( !test && !ours({ chartShip, ship: ship.uuid, playerOwned: ship.hasPlayerOwner || crewed }) ) return;
  // (With no GM connected there is nobody to carry it out: nothing happens, and nothing is said.)
  if ( !game.users.activeGM ) return;
  return relay("jumpAway", { ship: ship.uuid });
}

/** On the active GM's client: everyone into the ship in hyperspace. */
async function away({ ship } = {}) {
  const craft = ship ? await fromUuid(ship) : null, test = craft?.flags?.[ID]?.jumpTest ?? null;
  // (Where the party is: the active scene; when it is tried out, the scene the first of those users looks at.)
  const from = (test ? game.scenes.get(game.users.get(test.only?.[0])?.viewedScene) : null) ?? game.scenes.active ?? canvas?.scene;
  if ( !from || inHyperspace(from) ) return false;
  const to = (test ? game.scenes.get(test.to) : null) ?? await tunnelScene(from);
  if ( !to || (to === from) ) return false;
  await jump(from, to, { everyone: true, only: test?.only ?? null });
  return true;
}

/**
 * "Hyperspace There", from a scene's own menu: everyone jumps to that scene from wherever they are, and it becomes the active one.
 * (flags.saga-edition.jumpTest.only on the scene, for trying it out: only those users go.)
 */
export function jumpThere(to) {
  if ( !game.user.isGM || !to || to.active ) return;
  const from = [game.scenes.active, canvas?.scene].find(s => s && (s !== to)) ?? null;
  return jump(from, to, { everyone: true, only: to.flags?.[ID]?.jumpTest?.only ?? null });
}

/**
 * The entries in a scene's menu, put after "Activate": "Hyperspace There", or "Into Hyperspace" on the scene that is the ship in hyperspace.
 * @param {object[]} items   the menu's entries, changed in place
 * @param {(li: HTMLElement) => object|null} sceneOf   the scene of the row that was clicked
 */
export function addEntries(items, sceneOf, { isGM = () => game.user.isGM } = {}) {
  if ( items.some(i => i.sagaJump) ) return items;
  const offered = (li, ship) => { const s = sceneOf(li); return isGM() && !!s && !s.active && (!!s.flags?.[ID]?.jumpTunnel === ship); };
  const entry = (label, ship) => ({ label, icon: "fa-solid fa-shuttle-space", sagaJump: true, visible: li => offered(li, ship), onClick: (event, li) => jumpThere(sceneOf(li)) });
  const at = items.findIndex(i => i.label === "SCENE.Activate");
  items.splice((at < 0) ? items.length : at + 1, 0, entry("SAGA.Jump.there", false), entry("SAGA.Jump.into", true));
  return items;
}

/** The GM's window: where to, who goes, and the button. On a scene in hyperspace it is the way out. */
export async function openJump() {
  const from = canvas?.scene;
  if ( !game.user.isGM || !canvas?.ready || !from ) return;
  const out = inHyperspace(from);
  const scenes = listed(), others = scenes.filter(s => s.id !== from.id);
  let bound = "";
  try { bound = (await import("./galaxy.mjs")).stateNow().course?.to ?? ""; } catch ( err ) { bound = ""; }
  let to = suggest(scenes, from.id, bound);
  const row = () => { const s = game.scenes.get(to); return s ? `${s.thumb ? `<img src="${esc(s.thumb)}" alt="">` : ""}<span>${esc(s.name)}</span>` : `<span>${esc(J("choose"))}</span>`; };
  const content = `<div class="saga-attack saga-jump"><h4>${esc(J("where"))}</h4>
    <button type="button" class="saga-jump-to" data-pick style="display:flex;align-items:center;gap:8px;width:100%;height:auto;min-height:36px;justify-content:flex-start">${row()}</button>
    <div class="chips"><label class="saga-chip"><input type="checkbox" name="everyone" checked><span>${esc(J("everyone"))}</span></label></div>
    <p class="hint">${esc(out ? J("tokens") : `${J("plotted")} ${J("tokens")}`)}</p></div>`;
  const did = await foundry.applications.api.DialogV2.wait({ window: { title: J(out ? "leave" : "title"), icon: "fa-solid fa-shuttle-space" }, classes: ["saga", "saga-roll-window"], position: { width: 400 }, rejectClose: false, content,
    render: (event, dialog) => {
      const pick = dialog.element.querySelector("[data-pick]"), goButton = dialog.element.querySelector("button[data-action=go]");
      const show = () => { pick.innerHTML = row(); for ( const img of pick.querySelectorAll("img") ) Object.assign(img.style, { width: "54px", height: "30px", objectFit: "cover", border: "0", borderRadius: "2px" }); if ( goButton ) goButton.disabled = !to; };
      show();
      pick.addEventListener("click", async () => {
        const { pickFrom } = await import("./picker.mjs");
        const chosen = await pickFrom(others.map(s => ({ id: s.id, name: s.name, img: game.scenes.get(s.id)?.thumb ?? "icons/svg/mystery-man.svg", words: s.tunnel ? J("tunnel") : "" })), { title: J("where"), placeholder: J("search") });
        if ( chosen ) { to = chosen.id; show(); }
      });
    },
    buttons: [{ action: "go", label: J(out ? "leave" : "go"), icon: "fa-solid fa-angles-right", default: true, callback: (event, button) => ({ how: "go", everyone: button.form.elements.everyone.checked }) },
      ...(out ? [] : [{ action: "tunnel", label: J("into"), icon: "fa-solid fa-shuttle-space", callback: (event, button) => ({ how: "tunnel", everyone: button.form.elements.everyone.checked }) }])] });
  if ( !did?.how ) return;
  const there = (did.how === "tunnel") ? await tunnelScene(from) : game.scenes.get(to);
  if ( !there ) return ui.notifications.warn(J("choose"));
  return jump(from, there, { everyone: did.everyone });
}

/** Called at init. */
export function registerJump() {
  addTool("sagaJump", { group: "space", title: "SAGA.Jump.title", icon: "fa-solid fa-shuttle-space", open: () => openJump(), gm: true });
  onRelay("jumpAway", away);
  // A scene's own menu, in the Scenes sidebar (rows carry the scene as entryId) and on the navigation bar (as sceneId; not on a level of one): Foundry asks for both by this one hook.
  Hooks.on("getSceneContextOptions", (app, items) => { addEntries(items, li => li?.dataset?.levelId ? null : game.scenes.get(li?.dataset?.entryId ?? li?.dataset?.sceneId) ?? null); });
  // The ship in hyperspace: a tick in a scene's settings, under the location caption.
  Hooks.on("renderSceneConfig", (app, html) => {
    const root = (html instanceof HTMLElement) ? html : html?.[0], tab = root?.querySelector('.tab[data-tab="basics"]') ?? root?.querySelector("form") ?? root;
    if ( !tab || root.querySelector(".saga-scene-hyperspace") ) return;
    const box = document.createElement("fieldset"), id = `${app.id}-hyperspace`, after = root.querySelector(".saga-scene-caption") ?? tab.querySelector(":scope > fieldset");
    box.className = "saga-scene-hyperspace";
    box.innerHTML = `<legend>${esc(J("shipLegend"))}</legend><div class="form-group"><label for="${id}">${esc(J("ship"))}</label><div class="form-fields"><input type="checkbox" id="${id}" name="flags.${ID}.jumpTunnel"></div></div>`;
    box.querySelector("input").checked = !!app.document.flags?.[ID]?.jumpTunnel;
    if ( after ) after.after(box); else tab.append(box);
  });
  // One scene in the world is the ship in hyperspace: ticking one unticks the other, and gives it the tunnel round it if it has no backdrop.
  // (On the client of whoever ticked it.)
  Hooks.on("updateScene", (scene, changed, options, userId) => {
    if ( (userId !== game.user.id) || !game.user.isGM || (changed.flags?.[ID]?.jumpTunnel !== true) ) return;
    for ( const other of game.scenes ) if ( (other !== scene) && other.flags?.[ID]?.jumpTunnel ) other.update({ [`flags.${ID}.jumpTunnel`]: false });
    if ( !backdrops.backdropOf(scene)?.kind ) backdrops.setBackdrop(scene, { kind: "hyperspace", seed: Math.floor(Math.random() * 1e9), options: {}, brightness: 100 });
  });
  Hooks.once("ready", () => {
    game.socket.on(`system.${ID}`, ({ op, data } = {}) => { if ( op === "jump" ) shown(data); });
    // A jump used to change a scene's backdrop and keep what it had: that is gone. What was kept is dropped; the backdrop a scene has now stays.
    if ( game.users.activeGM?.isSelf ) for ( const scene of game.scenes ) if ( scene.flags?.[ID]?.backdropKept ) scene.update({ [`flags.${ID}.backdropKept`]: new foundry.data.operators.ForcedDeletion() });
  });
}
