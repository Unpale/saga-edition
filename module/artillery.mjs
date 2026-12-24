/**
 * Artillery strikes: guns too far away to be on the map, called down on a square by somebody who can see it.
 *
 *     A strike is gear bought by the shot. Whoever calls it picks a square and makes the check of the use "Call In Artillery"; it is then under
 *     way, and a hologram over the square says in how many rounds it lands. What it does is a hazard whose `explosive` is "strike": its damage,
 *     the side of its square (`areaRadius`), the rounds it takes (`fuse`) and its attack bonus are that hazard's fields.
 *
 *     The strikes under way lie on the scene, in flags.saga-edition.strikes by id:
 *       hazard      what lands (plain data), n: squares to a side
 *       aim, at     the square called for, and the one it lands on: { i, j, lean }. lean: which way a square block of an even number leans
 *       off         how many squares the check was off by; found: the GM has said where that is
 *       total, message   the check, and its message: raised afterwards (a Force Point), the strike is judged again
 *       due         the turn of a fight it lands on ({ combat, round, combatant }); end: the world time it lands at outside of one
 *       by, name, item, seen, level
 *     flags.saga-edition.guns: how far off the guns are, for every strike on that scene.
 *
 *     Players ask; the GM's client puts strikes down and lands them.
 */
import { SAGA } from "./config.mjs";
import { relay, onRelay } from "./relay.mjs";
import { shownTime, startClock } from "./clock.mjs";
import { takeAction } from "./turn.mjs";
import { plain, hazardAttack, hazardByName } from "./hazards.mjs";
import { hear, ownsOf } from "./sounds.mjs";
import { burst } from "./blast.mjs";
import { blockSquares } from "./fleet.mjs";

const ID = "saga-edition", USE = "knowledge-tactics-artillery";
const A = (key, data) => data ? game.i18n.format(`SAGA.Artillery.${key}`, data) : game.i18n.localize(`SAGA.Artillery.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const signed = n => `${n >= 0 ? "+" : "\u2212"}${Math.abs(n)}`;
const strikesOn = scene => scene?.flags?.[ID]?.strikes ?? {};
const refuse = text => { ui.notifications.warn(text); return game.user.isGM; };
const Msg = () => foundry.documents.ChatMessage.implementation;
const rounds = n => A(n === 1 ? "roundOne" : "rounds", { n });

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** What a check comes to: how many squares off the strike is, and what it adds to its attack. */
export const called = (total, dc) => (total >= dc) ? { off: 0, bonus: Math.floor((total - dc) / SAGA.artillery.per) } : { off: dc - total, bonus: 0 };

/** The square under a point (counted in squares), and which way an even block round it leans. */
export const squareAt = at => ({ i: Math.floor(at.i), j: Math.floor(at.j), lean: [Math.round(at.i) - Math.floor(at.i), Math.round(at.j) - Math.floor(at.j)] });

/** The middle of the block of n by n squares round a square, in squares. */
export const middleOf = (sq, n) => (n % 2) ? { i: sq.i + 0.5, j: sq.j + 0.5 } : { i: sq.i + sq.lean[0], j: sq.j + sq.lean[1] };

/** The square so many squares away from another, on the side a point lies. Diagonals count as one. */
export function strayed(aim, off, at) {
  const x = at.i - (aim.i + 0.5), y = at.j - (aim.j + 0.5), far = Math.max(Math.abs(x), Math.abs(y)) || 1;
  return { ...aim, i: aim.i + (Math.round(x / far * off) || 0), j: aim.j + (Math.round(y / far * off) || 0) };
}

/** Rounds until it lands: 0 or less, now. fight: { id, round, turn, turns: the ids of the combatants in order }, or null. */
export function roundsLeft(strike, fight, now) {
  const d = strike.due;
  if ( !d || (fight?.id !== d.combat) ) return Math.ceil((strike.end - now) / 6 - 1e-6);
  const turn = fight.turns.indexOf(d.combatant), left = d.round - fight.round;
  // (In the round it is due, it waits for the turn of whoever called it.)
  return (left > 0) ? left : ((left === 0) && (turn > fight.turn)) ? 1 : 0;
}

/* -------------------------------------------- */

const fightNow = strike => { const c = strike.due ? game.combats.get(strike.due.combat) : null; return c?.started ? { id: c.id, round: c.round, turn: c.turn ?? 0, turns: c.turns.map(t => t.id) } : null; };
const leftOf = strike => roundsLeft(strike, fightNow(strike), shownTime());
const areaOf = (strike, g, sq = strike.at) => { const m = middleOf(sq, strike.n); return { kind: "square", radius: strike.n / 2, centre: { x: m.i * g, y: m.j * g } }; };
const useOf = async actor => (await import("./skilluse.mjs")).findUse(USE, actor);

/** Call one in: where, then the check. */
export async function callStrike(hazard, { actor = null, item = null } = {}) {
  if ( !canvas?.ready ) return;
  const gm = game.user.isGM, scene = canvas.scene, g = scene.grid.size, h = plain(hazard), n = Math.max(1, h.system.areaRadius);
  const token = actor?.token ?? actor?.getActiveTokens?.(false, true)[0] ?? null;
  if ( item && !(item.system.quantity > 0) ) return void ui.notifications.warn(A("noneLeft", { name: item.name }));
  if ( actor && (token?.parent !== scene) && !refuse(A("noToken", { name: actor.name })) ) return;
  if ( actor && !gm ) { const { missingItems } = await import("./skilluse.mjs"), use = await useOf(actor), missing = use ? missingItems(actor, use) : []; if ( missing.length ) return void ui.notifications.warn(game.i18n.format("SAGA.SkillUse.cannotWithout", { name: use.name, items: missing.join(", ") })); }
  // (The sheet it is called from makes way for the map.)
  const { paintStrike } = await import("./paint.mjs"), sheet = actor?.sheet?.rendered && !actor.sheet.minimized ? actor.sheet : null;
  await sheet?.minimize();
  const aim = await paintStrike({ n, hint: A("pick") });
  if ( !aim ) return void sheet?.maximize();
  if ( token?.object && CONFIG.Canvas.polygonBackends.sight.testCollision(token.object.center, { x: (aim.i + 0.5) * g, y: (aim.j + 0.5) * g }, { type: "sight", mode: "any" }) && !refuse(A("unseen", { name: actor.name })) ) return;
  const strike = { hazard: h, n, aim, level: canvas.level?.id ?? "", by: actor?.uuid ?? "", item: item?.uuid ?? "", total: null, message: "" };
  if ( actor ) {
    const { rollUse } = await import("./skilluse.mjs"), { promptCheck } = await import("./rolls.mjs"), use = await useOf(actor);
    const message = use ? await rollUse(actor, "knowledgeTactics", use, { prompt: promptCheck }) : null;
    // (A refusal comes back as the notice that was shown.)
    if ( message?.documentName !== "ChatMessage" ) return void sheet?.maximize();
    strike.message = message.id; strike.total = message.flags?.[ID]?.roll?.total ?? message.rolls?.[0]?.total ?? 0;
  }
  return relay("strikeCall", { scene: scene.id, strike });
}

/** The same square once more, on the strength of the check already made. */
async function again(button, { scene, strike }) {
  const actor = await fromUuid(strike.by), like = i => (i.type === "equipment") && (i.system.quantity > 0);
  const gone = await fromUuid(strike.item), item = (gone && like(gone)) ? gone : actor?.items.find(i => like(i) && (i.system.hazard === strike.hazard.name));
  if ( !item ) return void ui.notifications.warn(A("noneLeft", { name: strike.hazard.name }));
  button.disabled = true;
  if ( await takeAction(actor, "standard", { what: strike.hazard.name }) ) await relay("strikeCall", { scene, strike: { ...strike, item: item.uuid, repeat: true } });
  button.disabled = false;
}

/* -------------------------------------------- */
/*  On the GM's client                          */
/* -------------------------------------------- */

const put = (scene, id, changes) => scene.update({ [`flags.${ID}.strikes.${id}`]: changes });
/** Forgotten. boom: it landed here, for everyone's map. */
const drop = (scene, id, boom = null) => scene.update({ [`flags.${ID}.strikes.${id}`]: new foundry.data.operators.ForcedDeletion() }, boom ? { sagaStrike: boom } : {});

async function onCall({ scene: sceneId, strike: s }, user) {
  const scene = game.scenes.get(sceneId), actor = s.by ? await fromUuid(s.by) : null, item = s.item ? await fromUuid(s.item) : null;
  if ( !scene || (!user.isGM && !(actor?.testUserPermission(user, "OWNER") && (item?.parent === actor) && (item.system.quantity > 0))) ) return false;
  // What lands is what the gear says, whoever asks.
  const known = item ? await hazardByName(item.system.hazard) : null, hazard = known ? plain(known) : s.hazard, dc = (await useOf(actor))?.dc || SAGA.artillery.dc;
  if ( item ) { if ( item.system.stackable ) await item.update({ "system.quantity": item.system.quantity - 1 }); else await item.delete(); }
  const c = scene.tokens.size ? game.combats.find(x => x.started && x.turns.some(t => t.token?.parent === scene)) : null, delay = Math.max(1, hazard.system.fuse), now = shownTime();
  const caller = c?.turns.find(t => actor && (t.actor?.uuid === actor.uuid)) ?? c?.combatant, check = (s.total === null) ? { off: 0, bonus: 0 } : called(s.total, dc), id = foundry.utils.randomID();
  const strike = { hazard, n: Math.max(1, hazard.system.areaRadius), aim: s.aim, at: s.repeat ? s.at : s.aim, level: s.level, by: s.by, name: actor?.name ?? "", item: s.item, total: s.total, message: s.message, dc, ...check, found: !!s.repeat && !!s.found,
    due: c ? { combat: c.id, round: c.round + delay, combatant: caller?.id ?? "" } : null, end: now + delay * 6, seen: !actor || actor.hasPlayerOwner };
  if ( !c ) startClock();
  // (Called again before the GM has said where the first one goes: it goes where that one does.)
  await put(scene, id, strike);
  const card = await Msg().create({ speaker: actor ? Msg().getSpeaker({ actor }) : { alias: A("title") }, ...(strike.seen ? {} : { whisper: Msg().getWhisperRecipients("GM").map(u => u.id) }),
    content: `<div class="saga-effect-card"><p>${esc(A("onItsWay", { name: hazard.name, rounds: rounds(delay) }))}</p></div>`, flags: { [ID]: { strikeCard: { scene: scene.id, id, strike: actor && item ? strike : null } } } });
  await put(scene, id, { card: card.id });
  if ( strike.off && !strike.found ) await tellOff(scene, id, strike);
  return true;
}

const tellOff = (scene, id, s) => Msg().create({ speaker: { alias: s.hazard.name }, whisper: Msg().getWhisperRecipients("GM").map(u => u.id), flags: { [ID]: { strikeOff: { scene: scene.id, id } } },
  content: `<div class="saga-effect-card"><p>${esc(A(s.off === 1 ? "offByOne" : "offBy", { n: s.off }))}</p><button type="button" data-saga-strike="find"><i class="fa-solid fa-crosshairs" inert></i> ${esc(A("find"))}</button></div>` });

/** The GM says where one that is off comes down. */
async function find(scene, id) {
  const s = strikesOn(scene)[id];
  if ( !s?.off ) return void ui.notifications.info(A("over"));
  if ( canvas.scene !== scene ) await scene.view();
  const { paintStrike } = await import("./paint.mjs"), at = await paintStrike({ n: s.n, hint: A("pickOff", { n: s.off }), shift: p => strayed(s.aim, s.off, p) });
  if ( !at || !strikesOn(scene)[id] ) return;
  await put(scene, id, { at, found: true });
  // The next one on the same square goes the same way.
  const card = game.messages.get(s.card);
  if ( card?.flags?.[ID]?.strikeCard?.strike ) await card.update({ [`flags.${ID}.strikeCard.strike`]: { at, found: true } });
}

const landing = new Set();
async function land(scene, id) {
  const s = strikesOn(scene)[id];
  if ( !s || landing.has(id) ) return;
  landing.add(id);
  const g = scene.grid.size, turn = Math.random() * 2 * Math.PI;
  const at = (s.off && !s.found) ? strayed(s.aim, s.off, { i: s.aim.i + 0.5 + Math.cos(turn), j: s.aim.j + 0.5 + Math.sin(turn) }) : s.at, area = areaOf(s, g, at);
  await drop(scene, id, { ...area.centre, size: s.n, sounds: ownsOf(s.hazard) });
  const card = game.messages.get(s.card);
  if ( s.off && !s.found && card?.flags?.[ID]?.strikeCard?.strike ) await card.update({ [`flags.${ID}.strikeCard.strike`]: { at, found: true } });
  const hazard = foundry.utils.deepClone(s.hazard);
  hazard.system.attack = (hazard.system.attack ?? 0) + s.bonus + (SAGA.rangePenalties[scene.flags?.[ID]?.guns] ?? 0);
  await hazardAttack(hazard, { at: { scene, level: s.level, area, core: { x: at.i * g, y: at.j * g, w: g, h: g } } });
  landing.delete(id);
}

/** Those whose time has come. */
function due() {
  if ( !game.users.activeGM?.isSelf ) return;
  for ( const scene of game.scenes ) for ( const [id, s] of Object.entries(strikesOn(scene)) ) if ( leftOf(s) <= 0 ) land(scene, id);
}

/** A check raised after the call. */
async function raised(message) {
  if ( !game.users.activeGM?.isSelf ) return;
  const total = message.flags?.[ID]?.roll?.total;
  for ( const scene of game.scenes ) for ( const [id, s] of Object.entries(strikesOn(scene)) ) {
    if ( !s.message || (s.message !== message.id) || !(total > s.total) ) continue;
    const check = called(total, s.dc), moved = check.off !== s.off, now = { total, ...check, ...(moved ? { at: s.aim, found: false } : {}) };
    await put(scene, id, now);
    const card = game.messages.get(s.card);
    if ( card?.flags?.[ID]?.strikeCard?.strike ) await card.update({ [`flags.${ID}.strikeCard.strike`]: now });
    if ( check.off && moved ) await tellOff(scene, id, { ...s, ...now });
  }
}

/* -------------------------------------------- */
/*  On the map                                  */
/* -------------------------------------------- */

const LIGHT = 0x8FD0FF;
let layer = null;

/** A projected sight over the square called for, faint as a hologram, with the rounds left in it. */
function draw() {
  if ( !canvas?.ready ) return;
  if ( layer && !layer.destroyed ) layer.destroy({ children: true });
  layer = null;
  const scene = canvas.scene, g = scene.grid.size, gm = game.user.isGM, { PreciseText } = foundry.canvas.containers;
  const mine = Object.entries(strikesOn(scene)).filter(([, s]) => (gm || s.seen) && (!s.level || !canvas.level || (s.level === canvas.level.id))).sort(([, a], [, b]) => leftOf(a) - leftOf(b));
  if ( !mine.length ) return;
  layer = canvas.controls.addChild(new PIXI.Container());
  const plates = {};
  for ( const [id, s] of mine ) {
    const box = layer.addChild(new PIXI.Container()), a = areaOf(s, g, s.aim).centre, half = s.n * g / 2, thin = Math.max(1, g * 0.012), p = box.addChild(new PIXI.Graphics());
    box.alpha = s.seen ? 0.85 : 0.5; box.sagaStrike = id;
    // Where it will reach: a faint field, and its corners.
    p.beginFill(LIGHT, 0.05).drawRect(a.x - half, a.y - half, 2 * half, 2 * half).endFill();
    for ( let y = a.y - half; y < a.y + half; y += Math.max(4, g / 16) ) p.beginFill(LIGHT, 0.045).drawRect(a.x - half, y, 2 * half, Math.max(1, g / 45)).endFill();
    const c = Math.min(half * 0.5, g * 0.4);
    for ( const [w, alpha] of [[thin * 5, 0.1], [thin * 1.5, 0.6]] ) { p.lineStyle({ width: w, color: LIGHT, alpha, cap: PIXI.LINE_CAP.ROUND });
      for ( const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] ) p.moveTo(a.x + x * (half - c), a.y + y * half).lineTo(a.x + x * half, a.y + y * half).lineTo(a.x + x * half, a.y + y * (half - c)); }
    // The square itself: a ring and its four marks.
    const m = { x: (s.aim.i + 0.5) * g, y: (s.aim.j + 0.5) * g }, r = g * 0.38;
    for ( const [w, alpha] of [[thin * 6, 0.12], [thin * 1.6, 0.85]] ) { p.lineStyle({ width: w, color: LIGHT, alpha }).drawCircle(m.x, m.y, r); for ( const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]] ) p.moveTo(m.x + x * r * 0.82, m.y + y * r * 0.82).lineTo(m.x + x * r * 1.22, m.y + y * r * 1.22); }
    // The count, on a projected plate over the block: a token on the square would hide it.
    const beside = (plates[`${a.x}:${a.y - half}`] = (plates[`${a.x}:${a.y - half}`] ?? -1) + 1), top = { x: a.x + beside * g * 0.8, y: a.y - half - g * 0.34 }, w = g * 0.36, t = g * 0.24;
    p.lineStyle({ width: thin, color: LIGHT, alpha: 0.7 }).beginFill(0x0B1624, 0.72).drawPolygon([top.x - w + t * 0.5, top.y - t, top.x + w, top.y - t, top.x + w, top.y + t * 0.5, top.x + w - t * 0.5, top.y + t, top.x - w, top.y + t, top.x - w, top.y - t * 0.5]).endFill();
    p.lineStyle({ width: thin, color: LIGHT, alpha: 0.45 }).moveTo(top.x, top.y + t).lineTo(top.x, a.y - half);
    const text = new PIXI.TextStyle({ fontFamily: "Orbitron, Signika", fontWeight: "700", fontSize: g * 0.32, fill: 0xD6EEFF, dropShadow: true, dropShadowColor: LIGHT, dropShadowBlur: g * 0.08, dropShadowDistance: 0 });
    box.count = box.addChild(new PreciseText(String(Math.max(1, leftOf(s))), text)); box.count.anchor.set(0.5); box.count.position.set(top.x, top.y); box.count.alpha = 0.95;
    const label = box.addChild(new PreciseText(s.hazard.name, PreciseText.getTextStyle({ fontSize: Math.max(14, g * 0.17), fontFamily: "Signika", fill: 0xD6EEFF }))); label.anchor.set(0.5, 1); label.position.set(top.x, top.y - t * 1.3); label.visible = false;
    // Where it really comes down, for the GM.
    if ( gm && s.off && s.found ) { const t = { x: (s.at.i + 0.5) * g, y: (s.at.j + 0.5) * g }; p.lineStyle({ width: thin * 1.5, color: 0xF0A83A, alpha: 0.8 }).moveTo(m.x, m.y).lineTo(t.x, t.y).drawCircle(t.x, t.y, r * 0.5); }
    box.eventMode = "static"; box.interactiveChildren = false; box.hitArea = { contains: (x, y) => (Math.hypot(x - m.x, y - m.y) < r * 1.2) || ((Math.abs(x - top.x) < w) && (Math.abs(y - top.y) < t)) }; box.cursor = gm ? "pointer" : "default";
    box.on("pointerover", () => { label.visible = true; }).on("pointerout", () => { label.visible = false; });
    if ( gm ) box.on("pointerdown", event => { if ( event.button !== 0 ) return; event.stopPropagation(); menu(scene, id); });
  }
}
function count() {
  if ( !layer || layer.destroyed ) return;
  for ( const box of layer.children ) { const s = strikesOn(canvas.scene)[box.sagaStrike], text = s ? String(Math.max(1, leftOf(s))) : ""; if ( s && (box.count.text !== text) ) box.count.text = text; }
}

/** What the GM can do with one under way. */
async function menu(scene, id) {
  const s = strikesOn(scene)[id], guns = scene.flags?.[ID]?.guns ?? "pointBlank";
  if ( !s ) return;
  const facts = [A("lands", { rounds: rounds(Math.max(1, leftOf(s))) }), A("damage", { damage: s.hazard.system.damage.replace(/\s*\*\s*/g, "\u00D7") }), s.total === null ? "" : A("check", { total: s.total, dc: s.dc }), s.off ? A(s.found ? "offFound" : "offOpen", { n: s.off }) : ""].filter(Boolean);
  const did = await foundry.applications.api.DialogV2.wait({ window: { title: s.hazard.name, icon: "fa-solid fa-meteor" }, classes: ["saga", "saga-roll-window"], position: { width: 460 }, rejectClose: false,
    content: `<div class="saga-attack"><p>${esc(facts.join(" · "))}</p><h4>${esc(A("guns"))}</h4><div class="chips set">${Object.entries(SAGA.rangePenalties).map(([key, value]) => `<label class="saga-chip"><input type="radio" name="guns" value="${key}"${key === guns ? " checked" : ""}><span>${esc(A(`band.${key}`))}${value ? ` <small>${signed(value)}</small>` : ""}</span></label>`).join("")}</div></div>`,
    render: (event, dialog) => { for ( const el of dialog.element.querySelectorAll("[name=guns]") ) el.addEventListener("change", () => scene.setFlag(ID, "guns", el.value)); },
    buttons: [...(s.off ? [{ action: "find", label: A("find"), icon: "fa-solid fa-crosshairs" }] : []), { action: "seen", label: A(s.seen ? "hide" : "show"), icon: `fa-solid ${s.seen ? "fa-eye-slash" : "fa-eye"}` }, { action: "land", label: A("landNow"), icon: "fa-solid fa-burst" }, { action: "drop", label: A("callOff"), icon: "fa-solid fa-ban" }] });
  if ( did === "find" ) return find(scene, id);
  if ( did === "seen" ) return put(scene, id, { seen: !s.seen });
  if ( did === "land" ) return land(scene, id);
  if ( did === "drop" ) return drop(scene, id);
}

/* -------------------------------------------- */

/** Called at init. */
export function registerArtillery() {
  onRelay("strikeCall", onCall);
  Hooks.on("canvasReady", draw);
  Hooks.on("updateScene", (scene, changed, options) => {
    const boom = options?.sagaStrike;
    if ( boom && ((scene === canvas?.scene) || game.user.isGM) ) hear("explosion", { own: boom.sounds });
    if ( scene !== canvas?.scene ) return;
    if ( boom ) burst({ x: boom.x, y: boom.y, radius: Math.max(1, boom.size / 2) * scene.grid.size, calm: matchMedia("(prefers-reduced-motion: reduce)").matches });
    if ( boom || changed.flags?.[ID]?.strikes ) draw();
  });
  Hooks.on("updateCombat", (combat, changed, options) => { if ( (("turn" in changed) || ("round" in changed)) && (options?.direction !== -1) ) { count(); due(); } });
  // The fight is over with one still in the air: the clock brings it down.
  Hooks.on("deleteCombat", combat => { if ( game.users.activeGM?.isSelf && game.scenes.some(s => Object.values(strikesOn(s)).some(x => x.due?.combat === combat.id)) ) startClock(); });
  Hooks.on("updateWorldTime", () => { count(); due(); });
  Hooks.once("ready", () => setInterval(() => { count(); due(); }, 1000));
  Hooks.on("updateChatMessage", raised);
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const off = message.flags?.[ID]?.strikeOff, card = message.flags?.[ID]?.strikeCard;
    if ( off ) html.querySelector("[data-saga-strike=find]")?.addEventListener("click", () => find(game.scenes.get(off.scene), off.id));
    if ( !card?.strike || !fromUuidSync(card.strike.by)?.isOwner || html.querySelector("[data-saga-strike=again]") ) return;
    const el = document.createElement("button");
    el.type = "button"; el.dataset.sagaStrike = "again"; el.innerHTML = `<i class="fa-solid fa-rotate-right" inert></i> ${esc(A("again"))}`;
    el.addEventListener("click", () => again(el, message.flags[ID].strikeCard));
    html.querySelector(".saga-effect-card")?.append(el);
  });
}
