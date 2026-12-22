/**
 * Missiles and torpedoes that hold a lock. One that was aimed and missed comes round again on its gunner's next turn; until then it is on the map: a
 * token that flies from the ship that fired it and stays on its target's tail, to be targeted and shot down like anything else (Reflex Defense 30, 10 hit
 * points, in its target's square), with a place of its own in the turn order, just before its gunner. On that turn it strikes by itself, and is gone.
 *
 *   The entry in the turn order holds the attack to come (flag "missile": what secondPass in module/gunnery.mjs asks for). The token is a "thing"
 *   (module/objects.mjs) of the same id, and knows its target (flag "missile"). Either one deleted takes the other with it: that is how a GM calls it off.
 *   The token is saved in the middle of its target, and follows it; that it trails behind is only drawn, by each client.
 */
import { SAGA } from "./config.mjs";
import { relay, onRelay } from "./relay.mjs";
import { hear } from "./sounds.mjs";
import { burst } from "./blast.mjs";
import { turnTaker } from "./fleet.mjs";
import { isVehicle, occupantOf, occupantsOf } from "./vehicle.mjs";

const ID = "saga-edition", IMG = `systems/${ID}/icons/missile.svg`, CARD = `systems/${ID}/icons/missile-card.svg`, SIZE = 0.5, ALERT = 0xFF3B30;
const M = (key, data) => data ? game.i18n.format(`SAGA.Missile.${key}`, data) : game.i18n.localize(`SAGA.Missile.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const Msg = () => foundry.documents.ChatMessage.implementation;
const lookup = uuid => { try { return uuid ? fromUuidSync(uuid) : null; } catch { return null; } };
const first = () => !!game.users.activeGM?.isSelf;

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** Its count in the turn order: just before its gunner's. */
export const countBefore = initiative => Math.round(((initiative ?? 0) + 0.01) * 100) / 100;
/** What it has taken after one more hit, and whether that brings it down. */
export const takes = (taken, amount) => { const now = taken + Math.max(0, amount); return { taken: now, down: now >= SAGA.missile.hp }; };
/**
 * Where a missile on its target's tail is next: it keeps its distance, on the side it is on already, so that when the target moves off it falls in behind.
 * at: where it is; centre: its target; radius: how far it keeps off; share: how much of the way it makes up now (1: all of it).
 */
export function tail({ at, centre, radius, share = 1 }) {
  const dx = at.x - centre.x, dy = at.y - centre.y, len = Math.hypot(dx, dy), [ux, uy] = len ? [dx / len, dy / len] : [-1, 0];
  const to = { x: centre.x + ux * radius, y: centre.y + uy * radius };
  return { x: at.x + (to.x - at.x) * share, y: at.y + (to.y - at.y) * share };
}
/** Several on the same tail fly side by side: how far off the middle line each is (n of count), in its own spacing. */
export const abreast = (n, count) => n - (count - 1) / 2;

/* -------------------------------------------- */
/*  The lock                                    */
/* -------------------------------------------- */

const dataOf = token => token?.flags?.[ID]?.missile ?? null;
export const isMissile = token => token?.flags?.[ID]?.thing?.kind === "missile";
/** The token a missile is after. */
export const quarryOf = token => token?.parent?.tokens.get(dataOf(token)?.target) ?? null;
const entriesOf = combat => combat?.combatants.filter(c => c.flags?.[ID]?.missile) ?? [];
const pendingOf = c => c.flags[ID].missile;
const targetOf = pending => { const t = pending.targets?.[0]; return game.scenes.get(t?.scene)?.tokens.get(t?.token) ?? null; };
const tokenOf = pending => { for ( const s of game.scenes ) { const t = s.tokens.find(x => isMissile(x) && (x.flags[ID].thing.id === pending.id)); if ( t ) return t; } return null; };
const mid = t => { const g = t.parent.grid.size, s = t._source ?? t; return { x: s.x + t.width * g / 2, y: s.y + t.height * g / 2 }; };
const spot = target => { const g = target.parent.grid.size, c = mid(target); return { x: Math.round(c.x - SIZE * g / 2), y: Math.round(c.y - SIZE * g / 2) }; };

/** A locked missile has missed: it stays on its target. Says whether it could: only in a fight. */
export async function holdLock(pending) {
  if ( !game.combat?.started ) return false;
  return relay("missileLock", pending);
}

async function lock(pending) {
  const combat = game.combat, vehicle = lookup(pending.vehicle), target = targetOf(pending), firer = pending.from ? game.scenes.get(pending.from.scene)?.tokens.get(pending.from.token) : null;
  if ( !combat?.started || !vehicle ) return;
  const gunner = lookup(pending.gunner), by = combat.combatants.find(c => gunner && (c.actor === gunner)) ?? turnTaker(vehicle) ?? combat.combatant;
  const side = firer?.disposition ?? vehicle.prototypeToken.disposition;
  if ( target ) {
    const { standInActor } = await import("./objects.mjs"), actor = await standInActor();
    await target.parent.createEmbeddedDocuments("Token", [{ actorId: actor.id, actorLink: false, name: M("name"), ...spot(target), width: SIZE, height: SIZE, elevation: target.elevation, sort: 100000, hidden: target.hidden, locked: true,
      disposition: side, displayName: CONST.TOKEN_DISPLAY_MODES.HOVER, displayBars: CONST.TOKEN_DISPLAY_MODES.NONE, texture: { src: IMG }, ...(target.level ? { level: target.level } : {}),
      flags: { [ID]: { thing: { kind: "missile", id: pending.id }, missile: { target: target.id, taken: 0, from: (firer?.parent === target.parent) ? mid(firer) : null } } } }]);
  }
  await combat.createEmbeddedDocuments("Combatant", [{ name: M("entry", { name: target?.name ?? vehicle.name }), img: CARD, initiative: countBefore(by?.initiative),
    flags: { [ID]: { aware: true, missile: { ...pending, friend: vehicle.hasPlayerOwner || (side > 0) } } } }]);
}

/** Take one off the map and out of the turn order. how: "hit", "miss", "shot" or "" for no more ado. */
async function remove(pending, how = "") {
  const token = tokenOf(pending), entries = game.combats.contents.flatMap(c => entriesOf(c)).filter(c => pendingOf(c).id === pending.id);
  if ( token ) await token.delete({ sagaMissile: how || "gone" });
  for ( const c of entries ) {
    // (On its own turn: the turn passes on first. What the next turn begins with is saved with the turn's number in the order, so it is let finish before
    // this entry goes and the numbers change.)
    if ( c.parent.started && (c.parent.combatant === c) && (c.parent.combatants.size > 1) ) { await c.parent.nextTurn(); await new Promise(r => setTimeout(r, 1200)); }
    if ( c.parent.combatants.has(c.id) ) await c.delete({ sagaMissile: true });
  }
}
const pendingFor = id => game.combats.contents.flatMap(c => entriesOf(c)).map(pendingOf).find(p => p.id === id) ?? { id };

const striking = new Set();
/** Its turn: it attacks again, its damage is rolled if it hits, and it is gone. */
async function strike(combatant) {
  const pending = pendingOf(combatant), vehicle = lookup(pending.vehicle), target = targetOf(pending);
  if ( striking.has(pending.id) ) return;
  striking.add(pending.id);
  try {
    if ( !vehicle || !target?.actor || target.actor.statuses.has("dead") ) { await Msg().create({ speaker: { alias: M("name") }, content: `<p>${esc(M("lost"))}</p>` }); return await remove(pending, "miss"); }
    await new Promise(r => setTimeout(r, 800));
    // (Shot down or called off meanwhile.)
    if ( !combatant.parent?.combatants.has(combatant.id) ) return;
    const G = await import("./gunnery.mjs"), message = await G.secondPass(vehicle, pending), f = message?.flags?.[ID], r = f?.roll;
    const hit = !!r && (r.natural !== 1) && ((r.natural === 20) || (r.total >= (r.verdict?.defense ?? Infinity)));
    if ( hit ) await G.rollShotDamage(f.vehicleShot, f.vehicleShot.crit ? "crit" : "hit", message);
    await remove(pending, hit ? "hit" : "miss");
  }
  finally { striking.delete(pending.id); }
}

/** What damage does to one, as a thing (module/objects.mjs). */
export const missileThing = {
  at: () => null,
  line: () => [],
  state: () => null,
  name: (scene, thing) => scene?.tokens.find(t => isMissile(t) && (t.flags[ID].thing.id === thing.id))?.name ?? "",
  async hurt(token, amount) {
    const r = takes(dataOf(token)?.taken ?? 0, amount), name = quarryOf(token)?.name ?? "";
    await Msg().create({ speaker: { alias: token.name }, content: `<div class="saga-effect-card"><p>${esc(M(r.down ? "down" : amount ? "hurt" : "unhurt", { name, amount, left: SAGA.missile.hp - r.taken }))}</p></div>` });
    if ( r.down ) return remove(pendingFor(token.flags[ID].thing.id), "shot");
    return token.update({ [`flags.${ID}.missile.taken`]: r.taken });
  }
};

/* -------------------------------------------- */
/*  The warning                                 */
/* -------------------------------------------- */

/** Everyone who is in a craft or runs it. */
const crewOf = actor => [actor, ...(isVehicle(actor) ? occupantsOf(actor) : [])];

/** The turn of a craft that is locked on: the alarm for its crew, and a word on what is coming. */
function warn(combat) {
  const who = combat.combatant?.actor;
  if ( !who ) return;
  const coming = entriesOf(combat).map(pendingOf).filter(p => { const a = targetOf(p)?.actor; return a && ((a === who) || (isVehicle(a) && (occupantOf(a, "pilot") === who))); });
  if ( !coming.length ) return;
  const craft = targetOf(coming[0]).actor, crew = crewOf(craft), players = crew.some(a => a.hasPlayerOwner);
  if ( game.user.isGM ? players : crew.some(a => a.isOwner) ) hear("missileLock");
  if ( !first() ) return;
  const lines = coming.map(p => `<p>${esc(M("coming", { from: lookup(p.vehicle)?.name ?? "?" }))}</p>`).join("");
  return Msg().create({ speaker: { alias: craft.name }, whisper: game.users.filter(u => u.isGM || crew.some(a => a.testUserPermission(u, "OWNER"))).map(u => u.id),
    content: `<div class="saga-effect-card"><h4>${esc(M("warning"))}</h4>${lines}<p>${esc(M("shootIt", { defense: SAGA.missile.reflex, hp: SAGA.missile.hp }))}</p></div>` });
}

/* -------------------------------------------- */
/*  On the map                                  */
/* -------------------------------------------- */

const seen = new Map(), alerts = new Map();
let drawing = false;
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches || !!game.settings.get("core", "photosensitiveMode");
// How fast it catches up with a target that moves away, in ms; how far behind it stays and how far apart several fly, in squares.
const CATCH = 420, BEHIND = 0.4, APART = 0.28;

function tick() {
  const all = canvas?.ready ? canvas.tokens.placeables.filter(t => isMissile(t.document) && !t.destroyed && t.mesh) : [];
  if ( !all.length && !alerts.size ) { drawing = false; seen.clear(); return canvas.app?.ticker.remove(tick); }
  const now = performance.now(), quiet = still(), count = new Map();
  for ( const token of all ) {
    const d = dataOf(token.document), quarry = canvas.tokens.get(d.target);
    if ( !quarry ) continue;
    const near = count.get(quarry) ?? [];
    near.push(token); count.set(quarry, near);
  }
  for ( const [quarry, list] of count ) list.forEach((token, n) => {
    const g = canvas.grid.size, d = dataOf(token.document), centre = quarry.center, radius = Math.max(quarry.w, quarry.h) / 2 + g * BEHIND;
    let s = seen.get(token.id);
    // Fired just now: it comes from the ship that fired it. Here already when the map was opened: it is in its place.
    if ( !s ) seen.set(token.id, s = { last: now, mid: d.from ?? centre });
    if ( !s.mid ) s.mid = tail({ at: d.from ?? centre, centre, radius });
    s.mid = tail({ at: s.mid, centre, radius, share: quiet ? 1 : 1 - Math.exp((s.last - now) / CATCH) });
    s.last = now;
    // Its nose on its target, and never quite still.
    const heading = Math.atan2(centre.y - s.mid.y, centre.x - s.mid.x), aside = g * (abreast(n, list.length) * APART + (quiet ? 0 : 0.012 * Math.sin(now / 620 + n * 2)));
    const p = s.at = { x: s.mid.x - Math.sin(heading) * aside, y: s.mid.y + Math.cos(heading) * aside };
    token.position.set(p.x - token.w / 2, p.y - token.h / 2);
    token.mesh.position.set(p.x, p.y);
    token.mesh.angle = Math.toDegrees(heading);
  });
  for ( const [quarry, list] of count ) {
    let a = alerts.get(quarry.id);
    if ( !a || a.destroyed ) alerts.set(quarry.id, a = drawAlert(Math.min(Math.max(quarry.w, quarry.h) * 1.15, canvas.grid.size * 6)));
    const n = list.length, wave = quiet ? 0.6 : 0.5 + 0.5 * Math.sin(now / 420);
    a.visible = quarry.visible;
    a.position.set(quarry.center.x, quarry.center.y);
    // (Faint throughout: the ship under it stays in sight. Now and then it flickers, as projections do.)
    a.alpha = (quiet || ((now % 2700) > 90)) ? 0.4 + 0.35 * wave : 0.2;
    a.sign.scale.set(0.96 + 0.06 * wave);
    a.sweep.visible = !quiet; a.sweep.position.y = a.reach * (((now % 2200) / 1100) - 1);
    a.number.text = (n > 1) ? `${n}` : "!";
  }
  for ( const [id, a] of alerts ) if ( ![...count.keys()].some(q => q.id === id) ) { if ( !a.destroyed ) a.destroy({ children: true }); alerts.delete(id); }
}

/** The warning over a ship that is locked on: a projected screen, thin and see-through, a triangle in its frame with lines running down it. size: in pixels. */
function drawAlert(size) {
  const s = size / 2, thin = Math.max(1, size * 0.012), box = canvas.interface.addChild(new PIXI.Container());
  box.eventMode = "none"; box.zIndex = 1001;
  const tri = [0, -s * 0.66, s * 0.7, s * 0.54, -s * 0.7, s * 0.54], line = (g, width, alpha) => g.lineStyle({ width, color: ALERT, alpha, join: PIXI.LINE_JOIN.ROUND, cap: PIXI.LINE_CAP.ROUND });
  // The screen's lines, and the brighter one that runs down it.
  const lines = box.addChild(new PIXI.Graphics()), gap = Math.max(3, size / 26);
  for ( let y = -s; y < s; y += gap ) lines.beginFill(ALERT, 0.10).drawRect(-s, y, size, gap * 0.45).endFill();
  box.sweep = box.addChild(new PIXI.Graphics()); box.sweep.beginFill(ALERT, 0.10).drawRect(-s, -gap * 1.5, size, gap * 3).endFill().beginFill(0xFFB4AC, 0.35).drawRect(-s, -thin / 2, size, thin).endFill();
  box.reach = s - gap * 1.5;
  // Its corners.
  const frame = box.addChild(new PIXI.Graphics()), c = s * 0.26;
  for ( const [width, alpha] of [[thin * 4, 0.12], [thin * 1.4, 0.75]] ) { line(frame, width, alpha); for ( const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] ) frame.moveTo(x * (s - c), y * s).lineTo(x * s, y * s).lineTo(x * s, y * (s - c)); }
  // The triangle: a glow, a line, a second line within.
  box.sign = box.addChild(new PIXI.Container());
  const shape = box.sign.addChild(new PIXI.Graphics());
  shape.beginFill(ALERT, 0.10).drawPolygon(tri).endFill();
  for ( const [width, alpha] of [[thin * 9, 0.08], [thin * 5, 0.16], [thin * 2, 0.95]] ) line(shape, width, alpha).drawPolygon(tri);
  line(shape, thin, 0.45).drawPolygon(tri.map((v, k) => (k % 2) ? (v - s * 0.12) * 0.74 + s * 0.12 : v * 0.74));
  box.number = box.sign.addChild(new foundry.canvas.containers.PreciseText("!", new PIXI.TextStyle({ fontFamily: "Orbitron, Signika", fontWeight: "700", fontSize: size * 0.3, fill: 0xFFD2CC, dropShadow: true, dropShadowColor: ALERT, dropShadowBlur: size * 0.06, dropShadowDistance: 0 })));
  box.number.anchor.set(0.5); box.number.position.set(0, s * 0.2); box.number.alpha = 0.85;
  return box;
}

function draw() {
  if ( drawing || !canvas?.ready || !canvas.tokens.placeables.some(t => isMissile(t.document)) ) return;
  drawing = true;
  canvas.app.ticker.add(tick);
}

/** Whether one is on the map, so that its way to its target is drawn when it is taken off. */
export const aloft = id => !!tokenOf({ id });

/** One that has no lock to hold, or hits at once: it flies to its target, and explodes on it or goes by. Drawn for everybody. */
export function fly(from, target, hit) {
  if ( !from || (from.parent !== target?.parent) || isMissile(target) ) return;
  const data = { scene: target.parent.id, target: target.id, from: mid(from), hit };
  game.socket.emit(`system.${ID}`, { op: "missileFlight", data });
  flown(data);
}
function flown({ scene, target: id, from, hit }) {
  const target = (canvas?.ready && (canvas.scene.id === scene)) ? canvas.tokens.get(id) : null;
  if ( !target?.visible ) return;
  const g = canvas.grid.size, c = target.center, away = Math.hypot(c.x - from.x, c.y - from.y) || 1, wide = Math.min(target.w, target.h);
  // It strikes the hull on the side it comes from, and a bigger ship is a bigger blaze.
  const short = hit ? Math.min(wide * 0.22, away * 0.9) : 0, to = { x: c.x - (c.x - from.x) / away * short, y: c.y - (c.y - from.y) / away * short };
  const boom = () => { burst({ ...to, radius: Math.min(Math.max(wide * 0.5, g * 0.7), g * 2.5), back: Math.atan2(from.y - c.y, from.x - c.x), calm: still() }); hear("explosion"); };
  if ( still() ) return hit ? boom() : null;
  const len = Math.max(1, away - short), far = hit ? 1 : 1 + g * 3 / len, ms = 700;
  const sprite = canvas.interface.addChild(PIXI.Sprite.from(IMG)), start = performance.now(), step = () => {
    if ( sprite.destroyed ) return canvas.app?.ticker.remove(step);
    const t = Math.min(1, (performance.now() - start) / ms), k = t * t * far;
    sprite.position.set(from.x + (to.x - from.x) * k, from.y + (to.y - from.y) * k);
    if ( !hit ) sprite.alpha = Math.min(1, (1 - t) * 3);
    if ( t < 1 ) return;
    canvas.app.ticker.remove(step); sprite.destroy();
    if ( hit ) boom();
  };
  sprite.anchor.set(0.5); sprite.width = sprite.height = canvas.grid.size * SIZE; sprite.eventMode = "none"; sprite.zIndex = 1000;
  sprite.rotation = Math.atan2(to.y - from.y, to.x - from.x);
  canvas.app.ticker.add(step);
}

/* -------------------------------------------- */

export function registerMissiles() {
  onRelay("missileLock", lock);
  Hooks.once("ready", () => game.socket.on(`system.${ID}`, ({ op, data } = {}) => { if ( op === "missileFlight" ) flown(data); }));
  Hooks.on("canvasReady", () => {
    drawing = false; seen.clear(); alerts.clear();
    // (One that was there already is in its place.)
    for ( const t of canvas.tokens.placeables ) if ( isMissile(t.document) ) seen.set(t.id, { last: performance.now() });
    draw();
  });
  Hooks.on("canvasTearDown", () => canvas.app?.ticker.remove(tick));
  Hooks.on("drawToken", draw);
  Hooks.on("updateCombat", (combat, changed, options) => {
    if ( !(("turn" in changed) || ("round" in changed)) || (options?.direction === -1) || !combat.started ) return;
    if ( combat.combatant?.flags?.[ID]?.missile ) return first() ? strike(combat.combatant) : null;
    return warn(combat);
  });
  Hooks.on("deleteToken", (token, options) => {
    if ( isMissile(token) ) {
      const at = seen.get(token.id)?.at, how = options.sagaMissile, d = dataOf(token);
      seen.delete(token.id);
      if ( at && (token.parent === canvas?.scene) && (how !== "gone") && how ) {
        if ( how === "shot" ) { burst({ x: at.x, y: at.y, radius: canvas.grid.size * 0.4, calm: still() }); hear("explosion"); }
        else flown({ scene: token.parent.id, target: d.target, from: at, hit: how === "hit" });
      }
      if ( first() && !how ) remove(pendingFor(token.flags[ID].thing.id));
    }
    else if ( first() ) for ( const m of token.parent.tokens.filter(t => isMissile(t) && (dataOf(t).target === token.id)) ) remove(pendingFor(m.flags[ID].thing.id));
  });
  Hooks.on("deleteCombatant", (c, options) => { const p = c.flags?.[ID]?.missile; if ( p && first() && !options.sagaMissile ) tokenOf(p)?.delete({ sagaMissile: "gone" }); });
  Hooks.on("deleteCombat", combat => { if ( first() ) for ( const c of entriesOf(combat) ) tokenOf(pendingOf(c))?.delete({ sagaMissile: "gone" }); });
  // Its target moves, and it goes along; is hidden or shown, and so is it.
  Hooks.on("updateToken", (token, changed) => {
    if ( !first() || isMissile(token) || !["x", "y", "hidden", "level", "elevation", "width", "height"].some(k => k in changed) ) return;
    const mine = token.parent.tokens.filter(t => isMissile(t) && (dataOf(t).target === token.id));
    if ( mine.length ) token.parent.updateEmbeddedDocuments("Token", mine.map(t => ({ _id: t.id, ...spot(token), hidden: token.hidden, elevation: token.elevation, ...(token.level ? { level: token.level } : {}) })), { animate: false, sagaPushed: true });
  });
  // Its target is destroyed: there is nothing left to strike.
  Hooks.on("updateActor", (actor, changed) => {
    if ( !first() || !(changed.system?.hp) || (actor.system.hp?.value > 0) ) return;
    for ( const p of game.combats.contents.flatMap(c => entriesOf(c)).map(pendingOf) ) if ( !striking.has(p.id) && (targetOf(p)?.actor === actor) ) remove(p);
  });
  // The shot that missed hits after all (a Force Point, a reroll): it never came round.
  Hooks.on("updateChatMessage", (message, changed) => {
    const r = message.flags?.[ID]?.roll;
    if ( !first() || !changed.flags?.[ID]?.roll || !r?.verdict || (r.natural === 1) || !((r.natural === 20) || (r.total >= r.verdict.defense)) ) return;
    const p = game.combats.contents.flatMap(c => entriesOf(c)).map(pendingOf).find(x => x.message === message.id);
    if ( p ) remove(p, "hit");
  });
}
