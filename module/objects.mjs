/**
 * Things that are not creatures, targeted and attacked like any other target: for now a square-long stretch of wall, a door, a
 * window, a console (module/consoles.mjs), or a free-standing object such as a crate or a machine (module/freeobjects.mjs). (Another kind of
 * thing needs only its own entry in THINGS.)
 *
 * Foundry targets tokens alone. Clicking a wall with the target tool (or pressing the target key over it) therefore has the GM's
 * client put a stand-in there: a hidden, unseen token beside the stretch, on the attacker's side, which becomes the target. Being
 * hidden it is no creature to anything else (cover, reach, areas, the turn order); the stretch itself is marked on the map. Its
 * Reflex Defense is that of an unattended object, and an attack is the ordinary one.
 *
 * Damage dealt to a stand-in goes to the thing it stands for (hurtThing, from module/damage.mjs). Every wall can be targeted, and
 * one that cannot be broken answers as one that is too hard does: the players are never told which it is, nor its figures.
 * A Strength check made with such a target, within reach, is an attempt to break it. Out of a fight, the note of a blow offers to
 * keep at it: blow after blow until it gives way or an hour is gone, and the clock moves on.
 */

import { SAGA } from "./config.mjs";
import { relay, onRelay } from "./relay.mjs";
import { THING_REFLEX as REFLEX } from "./data/things.mjs";
import { wallStats, sections, besides, hitStretch, setStretch } from "./walls.mjs";
import { consoleThing } from "./consoles.mjs";
import { missileThing, isMissile } from "./missiles.mjs";
import { itemThing, registerItemTargets } from "./itemtargets.mjs";
import { objectThing, registerFreeObjects } from "./freeobjects.mjs";

const ID = "saga-edition";
// (Inside a sentence, a thing's name is an ordinary word: "the door". A name of the GM's own, with capitals or figures past its first letter, stands as written.)
const worded = name => /[A-Z0-9]/.test(name.slice(1)) ? name : name.toLowerCase();
const O = (key, data) => data ? game.i18n.format(`SAGA.Thing.${key}`, { ...data, name: worded(String(data.name ?? "")) }) : game.i18n.localize(`SAGA.Thing.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
/** The longest a character keeps at a thing by themselves, in rounds (an hour), and a stand-in nobody uses is kept, in milliseconds. */
const KEEP_AT_MOST = 600, STALE = 20 * 60 * 1000;

/** What a token stands for: { kind, id, i }. Null: it is a creature. */
export const thingOf = token => token?.flags?.[ID]?.thing ?? null;
export const isThing = actor => !!thingOf(actor?.token);

/* -------------------------------------------- */
/*  Kinds of thing                              */
/* -------------------------------------------- */

/** Whether a wall is there to be hit: one that stops nothing (a broken stretch, a line drawn for light) is not. */
const solid = wall => (wall.move > 0) && !wall.flags?.[ID]?.wall?.broken && !((wall.door > 0) && (wall.ds === CONST.WALL_DOOR_STATES.OPEN));

/** What a wall is called to anyone. A secret door is a wall. */
const wallWord = wall => O((wall.door === CONST.WALL_DOOR_TYPES.DOOR) ? "door" : (wall.sight === 0) ? "window" : "wall");

/**
 * The stretch of wall hit, about a square long: { wall, i, a, b }[], end to end. In a jagged or curved wall, drawn as many short lines, one line
 * is less than that: those joined to it, of the same make, go with it until the way through, straight across, is a square wide.
 */
function stretchOf(scene, thing) {
  const g = scene.grid.size, first = scene.walls.get(thing.id), part = first ? sections(first, g)[thing.i] : null;
  if ( !part ) return [];
  const along = (wall, p) => { const [x1, y1, x2, y2] = wall.c; return [p.from, p.to].map(t => ({ x: x1 + (x2 - x1) * t, y: y1 + (y2 - y1) * t })); };
  const long = (a, b) => Math.hypot(b.x - a.x, b.y - a.y), make = w => JSON.stringify(wallStats(w.flags?.[ID]?.wall)), like = make(first);
  const [a, b] = along(first, part), out = [{ wall: first, i: thing.i, a, b }];
  let path = long(a, b), grew = true;
  if ( first.door || (path >= g * 0.75) ) return out;
  const done = () => (long(out[0].a, out.at(-1).b) >= g * 0.95) || (path >= g * 4);
  const next = p => {
    for ( const wall of scene.walls ) {
      if ( wall.door || !solid(wall) || out.some(o => o.wall === wall) || (make(wall) !== like) ) continue;
      const [c, d] = along(wall, { from: 0, to: 1 });
      if ( long(c, d) >= g * 0.75 ) continue;
      if ( long(c, p) <= 2 ) return { wall, i: 0, near: c, far: d };
      if ( long(d, p) <= 2 ) return { wall, i: 0, near: d, far: c };
    }
    return null;
  };
  while ( !done() && grew ) {
    grew = false;
    for ( const end of ["b", "a"] ) {
      if ( done() ) break;
      const n = next((end === "b") ? out.at(-1).b : out[0].a);
      if ( !n ) continue;
      if ( end === "b" ) out.push({ wall: n.wall, i: n.i, a: n.near, b: n.far }); else out.unshift({ wall: n.wall, i: n.i, a: n.far, b: n.near });
      path += long(n.near, n.far); grew = true;
    }
  }
  return out;
}

const THINGS = {
  wall: {
    /** The one nearest a point, no farther than so much: { kind, id, i, spots, d }. */
    at(scene, p, within) {
      const g = scene.grid.size;
      let best = null;
      for ( const wall of scene.walls ) {
        if ( !solid(wall) ) continue;
        const [x1, y1, x2, y2] = wall.c, len = Math.hypot(x2 - x1, y2 - y1) || 1;
        const t = Math.clamp(((p.x - x1) * (x2 - x1) + (p.y - y1) * (y2 - y1)) / (len * len), 0, 1);
        const d = Math.hypot(p.x - (x1 + (x2 - x1) * t), p.y - (y1 + (y2 - y1) * t));
        if ( (d > within) || (best && (best.d <= d)) ) continue;
        const parts = sections(wall, g), i = Math.min(parts.length - 1, Math.floor(t * parts.length));
        best = { kind: "wall", id: wall.id, i, d };
      }
      if ( best ) best.spots = stretchOf(scene, best).flatMap(s => besides(s.wall.c, sections(s.wall, g)[s.i], g));
      return best;
    },
    /** Its line on the map, for the mark: { a, b }[], end to end. */
    line: stretchOf,
    name: (scene, thing) => { const w = scene.walls.get(thing.id); return w ? wallWord(w) : ""; },
    /** Its figures and what it has taken so far. Null: it cannot be broken. */
    state(scene, thing) {
      const w = scene.walls.get(thing.id)?.flags?.[ID]?.wall, stats = (w && !w.broken) ? wallStats(w) : null;
      return stats ? { stats, taken: (w.taken ?? [])[thing.i] ?? 0, steps: (w.steps ?? [])[thing.i] ?? 0 } : null;
    },
    /** It has taken so much now, or given way. */
    async set(scene, thing, now) { for ( const s of stretchOf(scene, thing) ) { const w = s.wall.flags?.[ID]?.wall ?? {};
      await setStretch(s.wall, s.i, { taken: Math.max(now.taken, (w.taken ?? [])[s.i] ?? 0), steps: Math.max(now.steps, (w.steps ?? [])[s.i] ?? 0), down: now.down }); } }
  },
  console: consoleThing,
  // (A missile has a token of its own that everyone sees: it is only hurt as a thing is.)
  missile: missileThing,
  // (Something a creature holds, wears or carries, chosen in the attack window: module/itemtargets.mjs.)
  item: itemThing,
  // (A crate, a boulder, a machine: a tile of the scene with figures of its own: module/freeobjects.mjs.)
  object: objectThing
};

/* -------------------------------------------- */
/*  Targeting                                   */
/* -------------------------------------------- */

/** The attacker's token: the one controlled, or else the user's own character's. */
const attacker = () => (canvas.tokens.controlled[0] ?? game.user.character?.getActiveTokens()[0])?.document ?? null;

/** Target what lies at a point of the map (or no farther from it than `within`), if anything does. Says whether something did. */
export function targetThingAt(point, { releaseOthers = true, within = 0, toggle = true } = {}) {
  const scene = canvas.scene;
  if ( !scene || !point ) return false;
  // (Nothing out of the user's sight.)
  if ( !game.user.isGM && canvas.visibility?.tokenVision && !canvas.visibility.testVisibility(point, { tolerance: within || (scene.grid.size / 3) }) ) return false;
  const found = Object.values(THINGS).map(kind => kind.at(scene, point, within || (scene.grid.size / 3))).filter(Boolean).sort((a, b) => a.d - b.d)[0];
  if ( !found ) return false;
  const g = scene.grid.size, me = attacker(), from = me ? { x: me.x + me.width * g / 2, y: me.y + me.height * g / 2 } : point;
  const spot = found.spots.reduce((best, s) => { const d = Math.hypot(s.x + s.w / 2 - from.x, s.y + s.h / 2 - from.y); return (!best || (d < best.d)) ? { s, d } : best; }, null).s;
  const thing = { kind: found.kind, id: found.id, i: found.i };
  // Targeted already: it no longer is (unless it is dragged over).
  const mine = [...game.user.targets].find(t => { const x = thingOf(t.document); return x && (x.kind === thing.kind) && (x.id === thing.id) && (x.i === thing.i); });
  if ( mine ) { canvas.tokens.setTargets([mine.id], { mode: toggle ? "release" : releaseOthers ? "replace" : "acquire" }); return true; }
  relay("standIn", { scene: scene.id, thing, x: spot.x, y: spot.y, level: me?.level ?? canvas.level?.id ?? null }).then(async id => {
    // (Made by the GM's client: it is here, and drawn, a moment later.)
    for ( let n = 0; (typeof id === "string") && !canvas.tokens.get(id)?.targetArrows && (n < 40); n++ ) await new Promise(r => setTimeout(r, 50));
    if ( (typeof id === "string") && canvas.tokens.get(id)?.targetArrows ) canvas.tokens.setTargets([id], { mode: releaseOthers ? "replace" : "acquire" });
  });
  return true;
}

/** The one actor every stand-in is made from. */
export async function standInActor() {
  return game.actors.find(a => a.flags?.[ID]?.standIn) ?? foundry.documents.Actor.implementation.create({ name: O("actor"), type: "npc", img: "icons/svg/door-steel.svg",
    system: { noConstitution: true, hp: { value: 1, max: 1 } }, flags: { [ID]: { standIn: true } } });
}

/** Put a stand-in for a thing on the map, or find the one that is there. Done by the GM's client; answers its id. */
async function standIn({ scene: sid, thing, x, y, level }) {
  const scene = game.scenes.get(sid), kind = THINGS[thing.kind], name = scene ? kind?.name(scene, thing) : "";
  if ( !name ) return null;
  const same = scene.tokens.find(t => { const o = thingOf(t); return o && (o.kind === thing.kind) && (o.id === thing.id) && (o.i === thing.i) && (t.x === x) && (t.y === y); });
  if ( same ) return same.id;
  // Those nobody has used for a while are cleared away.
  const old = scene.tokens.filter(t => thingOf(t) && !isMissile(t) && !t.object?.targeted?.size && ((Date.now() - (t.flags[ID].thingAt ?? 0)) > STALE)).map(t => t.id);
  if ( old.length ) await scene.deleteEmbeddedDocuments("Token", old);
  const actor = await standInActor();
  const [token] = await scene.createEmbeddedDocuments("Token", [{ actorId: actor.id, actorLink: false, name, x, y, width: 1, height: 1, hidden: true, locked: true, alpha: 0, sort: -100000,
    disposition: CONST.TOKEN_DISPOSITIONS.NEUTRAL, displayName: CONST.TOKEN_DISPLAY_MODES.NONE, displayBars: CONST.TOKEN_DISPLAY_MODES.NONE, texture: { src: "icons/svg/door-steel.svg" }, ...(level ? { level } : {}),
    flags: { [ID]: { thing, thingAt: Date.now() } } }]);
  return token?.id ?? null;
}

let marks = null;
/** Mark what is targeted, in each user's colour. */
function drawMarks() {
  if ( !canvas?.ready ) return;
  if ( !marks || marks.destroyed ) { marks = new PIXI.Graphics(); marks.eventMode = "none"; marks.zIndex = 1000; canvas.interface.addChild(marks); }
  marks.clear();
  for ( const token of canvas.tokens.placeables ) {
    const thing = thingOf(token.document), line = (thing && token.targeted.size) ? (THINGS[thing.kind]?.line(canvas.scene, thing) ?? []) : [];
    if ( !line.length ) continue;
    const s = canvas.dimensions.uiScale ?? 1, w = 14 * s, mine = token.targeted.has(game.user), color = Number((mine ? game.user : [...token.targeted][0]).color);
    const trace = () => { marks.moveTo(line[0].a.x, line[0].a.y); for ( const { b } of line ) marks.lineTo(b.x, b.y); };
    marks.lineStyle(10 * s, 0x000000, 0.5); trace();
    marks.lineStyle(5 * s, color, mine ? 1 : 0.6); trace();
    // A bracket at each end. (A thing with a box round it needs none.)
    if ( !THINGS[thing.kind].box ) for ( const [p, q] of [[line[0].a, line[0].b], [line.at(-1).b, line.at(-1).a]] ) {
      const len = Math.hypot(q.x - p.x, q.y - p.y) || 1, ux = (q.x - p.x) / len, uy = (q.y - p.y) / len;
      for ( const side of [1, -1] ) marks.moveTo(p.x, p.y).lineTo(p.x + (ux * w * 0.4) - (uy * side * w), p.y + (uy * w * 0.4) + (ux * side * w));
    }
  }
}

/* -------------------------------------------- */
/*  Attacked                                    */
/* -------------------------------------------- */

const inFight = actor => !!(game.combat?.started && actor && game.combat.combatants.some(c => c.actor === actor));

/** How a thing with these figures fares: what it takes, less its damage reduction. */
const blow = (state, amount, o) => state ? hitStretch(state.stats, state, amount, !!o.ignoreDR, o.lessDR ?? 0) : { dealt: 0, taken: 0, steps: 0, down: false };

/** Damage dealt to a stand-in: what it stands for takes it. Answers the note that says so. */
export async function hurtThing(actor, amount, { ignoreDR = false, lessDR = 0, kind = "", types = [], source = null, message = "" } = {}) {
  const token = actor.token, thing = thingOf(token), by = source?.actor ? fromUuidSync(source.actor) : null;
  // (Stun does nothing to a thing, and ion damage half.)
  const ion = kind === "ion";
  if ( (kind === "stun") || types.includes("stun") ) amount = 0;
  else if ( kind === "ion" ) amount = Math.floor(amount / 2);
  // What broke it once has it broken: another blow finds nothing.
  if ( !THINGS[thing.kind]?.name(token.parent, thing) ) return;
  const weapon = (by && source.item) ? (await import("./rolls.mjs")).weaponOf(by, source.item) : null;
  return relay("hurtThing", { token: token.uuid, amount, ion, ignoreDR: ignoreDR || !!weapon?.system?.lightsaber, lessDR, message, name: by?.name ?? "", by: by?.uuid ?? "", weapon: source?.item ?? "",
    keep: (weapon && !weapon.system.ranged && !inFight(by) && !THINGS[thing.kind].noKeep) ? { actor: source.actor, item: source.item } : null, quiet: inFight(by) });
}

/** What is said of it, to everyone: that it gives way, takes damage, or does not give. */
const outcome = (name, r) => O(r.down ? "givesWay" : r.dealt ? "takes" : "holds", { name, dealt: r.dealt });

/** What lowers a thing's damage reduction for now (Cryokinesis), whichever side of it that was done from. */
const weakened = (scene, thing) => Math.max(0, ...scene.tokens.filter(t => { const o = thingOf(t); return o && (o.kind === thing.kind) && (o.id === thing.id) && (o.i === thing.i); })
  .map(t => -(t.actor?.system.modifiers?.totals?.dr ?? 0)));

async function hurtNow({ token: uuid, amount, ion = false, ignoreDR, lessDR, name: who, keep, quiet, by = "", weapon = "" }) {
  const token = await fromUuid(uuid), thing = thingOf(token), scene = token?.parent, kind = THINGS[thing?.kind];
  if ( !kind ) return;
  if ( kind.hurt ) return kind.hurt(token, amount);
  // (A thing with no hit points of its own says what becomes of it.)
  if ( kind.struck ) {
    const name = token.name, out = await kind.struck(scene, thing, { amount, ion });
    await foundry.documents.ChatMessage.implementation.create({ speaker: { alias: name }, content: `<div class="saga-effect-card"><p>${esc(O(out ? "goesDead" : "holds", { name }))}</p></div>` });
    return quiet ? null : hush(who, name);
  }
  const state = kind.state(scene, thing), r = blow(state, amount, { ignoreDR, lessDR: (lessDR ?? 0) + weakened(scene, thing) }), name = token.name;
  await foundry.documents.ChatMessage.implementation.create({ speaker: { alias: name }, flags: { [ID]: (keep && !r.down) ? { keepAt: { ...keep, token: uuid } } : {} },
    content: `<div class="saga-effect-card"><p>${esc(kind.outcome ? kind.outcome(scene, thing, r) : outcome(name, r))}</p></div>` });
  if ( !quiet && !kind.noKeep ) await hush(who, name);
  // Destroyed outright, whoever did it may have something that hurts those beside it.
  if ( r.destroyed && by ) await (await import("./deeds.mjs")).hurtBesideThing(fromUuidSync(by), weapon, token);
  // (Broken, its stand-in goes with it: see the hook on walls.)
  if ( state && (r.dealt || r.down) ) await kind.set(scene, thing, r);
}

/** The GM alone is told that it can be heard, out of a fight. */
const hush = (who, name) => foundry.documents.ChatMessage.implementation.create({ speaker: { alias: name }, whisper: game.users.filter(u => u.isGM).map(u => u.id), content: `<p>${esc(O("noise", { who: who || "?", name }))}</p>` });

const roundsText = n => { const s = n * 6, m = Math.floor(s / 60), r = s % 60; return m ? (r ? O("minutesSeconds", { m, s: r }) : O("minutes", { m })) : O("seconds", { s }); };

/** Keep at a thing with one weapon, out of a fight, until it gives way or an hour is gone. Done by the GM's client. */
async function keepAt({ token: uuid, actor: auuid, item }) {
  const token = await fromUuid(uuid), actor = await fromUuid(auuid), thing = thingOf(token), kind = THINGS[thing?.kind], R = await import("./rolls.mjs"), weapon = actor ? R.weaponOf(actor, item) : null;
  if ( !kind || !weapon ) return;
  const scene = token.parent, name = token.name, state = kind.state(scene, thing), n = R.weaponNumbers(actor, weapon, R.rollContext(actor));
  const formula = [R.addDice(n.formula || "1d4", n.damageDice ?? 0), n.damage ? String(n.damage) : ""].filter(Boolean).join(" + "), ignoreDR = !!n.ignoreDR || !!weapon.system?.lightsaber;
  const best = (await new foundry.dice.Roll(formula).evaluate({ maximize: true })).total;
  const speaker = foundry.documents.ChatMessage.implementation.getSpeaker({ actor });
  const say = text => foundry.documents.ChatMessage.implementation.create({ speaker, content: `<div class="saga-effect-card"><p>${esc(text)}</p></div>` });
  // (Nothing this weapon can do marks it: plain after a minute, whatever the reason.)
  if ( !blow(state, best, { ignoreDR }).dealt ) { await game.time.advance(60); return say(O("hopeless", { who: actor.name, name, weapon: weapon.name })); }
  let now = { ...state }, rounds = 0, r = { down: false };
  while ( !r.down && (rounds < KEEP_AT_MOST) ) {
    rounds++;
    const a = await new foundry.dice.Roll("1d20 + @mod", { mod: n.attack }).evaluate(), nat = a.dice[0].results[0].result;
    if ( (nat === 1) || ((nat !== 20) && (a.total < REFLEX)) ) continue;
    r = blow(now, (await new foundry.dice.Roll(formula).evaluate()).total, { ignoreDR });
    now = { ...now, taken: r.taken, steps: r.steps };
  }
  await say(O(r.down ? "keptGaveWay" : "keptStands", { who: actor.name, name, weapon: weapon.name, time: roundsText(rounds) }));
  await kind.set(scene, thing, { ...now, down: r.down, destroyed: !!r.destroyed });
  await game.time.advance(rounds * 6);
}

/** A Strength check made with a thing targeted, within reach: an attempt to break it, a standard action in a fight. */
export async function forceThing(actor, message) {
  const targets = [...game.user.targets], token = (targets.length === 1) ? targets[0].document : null, me = actor.token ?? actor.getActiveTokens(false, true)[0], total = message?.flags?.[ID]?.roll?.total;
  if ( !thingOf(token) || !me || (me.parent !== token.parent) || !Number.isFinite(total) ) return;
  const { reachOf, squaresApart } = await import("./threat.mjs"), { spaceOf } = await import("./cover.mjs");
  // (What stands for a wall lies in the square before it, where whoever breaks it stands; a thing that fills a square of its own is one square away.)
  if ( squaresApart(spaceOf(me), spaceOf(token), me.parent.grid.size) > reachOf(actor) - (THINGS[thingOf(token).kind]?.box ? 0 : 1) ) return ui.notifications.warn(O("tooFar", { name: token.name }));
  if ( inFight(actor) ) { const { takeAction } = await import("./turn.mjs"); if ( !(await takeAction(actor, "standard", { what: token.name })) ) return; }
  return relay("forceThing", { token: token.uuid, total, who: actor.name, quiet: inFight(actor) });
}

async function forceNow({ token: uuid, total, who, quiet }) {
  const token = await fromUuid(uuid), thing = thingOf(token), kind = THINGS[thing?.kind];
  if ( !kind ) return;
  const state = kind.state(token.parent, thing), dc = state?.stats.breakDc ? state.stats.breakDc + (SAGA.conditionTrack[Math.min(state.steps, SAGA.conditionTrack.length - 1)]?.penalty ?? 0) : null, ok = (dc !== null) && (total >= dc);
  await foundry.documents.ChatMessage.implementation.create({ speaker: { alias: token.name }, content: `<div class="saga-effect-card"><p>${esc(kind.forced ? kind.forced(token.parent, thing, ok) : O(ok ? "givesWay" : "holds", { name: token.name }))}</p></div>` });
  if ( !quiet ) await hush(who, token.name);
  // (Broken by force: a thing that tells being disabled from being destroyed reads `broke`.)
  if ( ok ) await kind.set(token.parent, thing, { taken: state.taken, steps: state.steps, down: true, broke: true });
}

/* -------------------------------------------- */

/** Called at init: the token layer's own click, and the target key, reach things as well as tokens. */
export function configureThings() {
  const Layer = CONFIG.Canvas.layers.tokens.layerClass;
  CONFIG.Canvas.layers.tokens.layerClass = class SagaTokenLayer extends Layer {
    /** @override */
    _onClickLeft(event) {
      if ( (game.activeTool === "target") && !this._draggedToken && !canvas.controls.ruler.active && !CONFIG.Canvas.rulerClass.canMeasure
        && targetThingAt(event.getLocalPosition(canvas.stage), { releaseOthers: !event.shiftKey }) ) return;
      return super._onClickLeft(event);
    }

    /** A box drawn with the target tool takes the tokens in it; with none there, the thing nearest its middle. (A click with an unsteady hand is a small box.) @override */
    targetObjects({ x, y, width, height }, options = {}) {
      const box = new PIXI.Rectangle(x, y, width, height);
      if ( !this.placeables.some(t => t.visible && t.renderable && t.interactive && t._overlapsSelection(box))
        && targetThingAt({ x: x + width / 2, y: y + height / 2 }, { releaseOthers: options.releaseOthers ?? true, toggle: false, within: Math.max(canvas.grid.size / 3, Math.hypot(width, height) / 2) }) ) return;
      return super.targetObjects({ x, y, width, height }, options);
    }
  };
  // The target key over a wall: tokens come first, by Foundry's own.
  game.keybindings.register(ID, "targetThing", { name: "SAGA.Thing.key", hint: "SAGA.Thing.keyHint", editable: [{ key: "KeyT" }], reservedModifiers: ["Shift"], precedence: CONST.KEYBINDING_PRECEDENCE.DEFERRED,
    onDown: context => (canvas.ready && (canvas.activeLayer === canvas.tokens) && !canvas.tokens.hover) ? targetThingAt(canvas.mousePosition, { releaseOthers: !context.isShift }) : false });
}

export function registerThings() {
  registerItemTargets();
  registerFreeObjects();
  onRelay("standIn", standIn);
  onRelay("hurtThing", hurtNow);
  onRelay("forceThing", forceNow);
  onRelay("keepAt", keepAt);
  Hooks.on("targetToken", drawMarks);
  Hooks.on("canvasReady", () => { marks = null; drawMarks(); });
  for ( const hook of ["refreshToken", "deleteToken", "updateWall"] ) Hooks.on(hook, x => { if ( (hook !== "refreshToken") || thingOf(x.document) ) drawMarks(); });
  // A button pressed on a sheet keeps the keyboard, and Foundry then hears no key meant for the map (T over a wall or a token). With the
  // pointer back on the map it lets go. (Never a box being typed in.)
  Hooks.once("canvasReady", () => document.getElementById("board")?.addEventListener("pointermove", () => {
    const on = document.activeElement;
    if ( (on?.tagName === "BUTTON") && on.form ) on.blur();
  }));
  // A stand-in is nothing to the pointer, for the GM who could see it.
  Hooks.on("refreshToken", token => { if ( thingOf(token.document) && !isMissile(token.document) ) { token.eventMode = "none"; token.renderable = false; } });
  // A wall changed, cut or gone: what stood for it goes too.
  Hooks.on("deleteWall", wall => { if ( !game.users.activeGM?.isSelf ) return;
    const ids = wall.parent.tokens.filter(t => { const o = thingOf(t); return (o?.kind === "wall") && (o.id === wall.id); }).map(t => t.id); if ( ids.length ) wall.parent.deleteEmbeddedDocuments("Token", ids); });
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const k = message.flags?.[ID]?.keepAt, actor = k ? fromUuidSync(k.actor) : null;
    if ( !k || k.done || !actor?.isOwner || inFight(actor) || !fromUuidSync(k.token) || html.querySelector("[data-saga-keep-at]") ) return;
    const button = document.createElement("button");
    button.type = "button"; button.dataset.sagaKeepAt = "1"; button.textContent = O("keepAt");
    (html.querySelector(".saga-effect-card") ?? html).append(button);
    button.addEventListener("click", () => { button.disabled = true; return relay("keepAt", k); });
  });
}
