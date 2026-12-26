/**
 * A device that cuts through what it is fixed to (a plasma cutter on a door).
 *
 * An effect with `cuts` (damage a round) fixes its item to the door or wall beside its user, on the check it names (`checkSkill`, `checkDc`, and the use
 * of the skill, `checkUse`). From then on, a round after a round, the GM's client deals that to the stretch, by the rules of anything that hits a wall
 * (walls.mjs: its damage reduction, threshold and steps). When it gives way the section bursts inward: `bursts` damage of `burstTypes` to
 * whoever stands beside it on the far side, and the cutter lies on the floor. It is a Region over the square it stands in: flags.saga-edition.cutter:
 * { wall, i, from, next, cuts, bursts, types, gear, by }.
 */
import { relay, onRelay } from "./relay.mjs";
import { wallStats, sections, besides, hitStretch, setStretch } from "./walls.mjs";
import { shownTime, startClock } from "./clock.mjs";
import { spaceOf } from "./cover.mjs";

const ID = "saga-edition", ROUND = 6;
const T = (key, data) => data ? game.i18n.format(`SAGA.Cutter.${key}`, data) : game.i18n.localize(`SAGA.Cutter.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const cutterOf = region => region?.flags?.[ID]?.cutter ?? null;
const Msg = () => foundry.documents.ChatMessage.implementation;
const say = (text, more = {}) => Msg().create({ speaker: { alias: more.alias ?? T("title") }, ...(more.gm ? { whisper: Msg().getWhisperRecipients("GM").map(u => u.id) } : {}), content: `<div class="saga-effect-card"><p>${esc(text)}</p></div>` });

const meets = (a, b) => (a.x < b.x + b.w - 1) && (b.x < a.x + a.w - 1) && (a.y < b.y + b.h - 1) && (b.y < a.y + a.h - 1);
/** Which side of a line a point lies on: 1, -1 or 0. */
export const sideOf = ([x1, y1, x2, y2], p) => Math.sign(((x2 - x1) * (p.y - y1)) - ((y2 - y1) * (p.x - x1)));
/** The squares beside a stretch on the far side of it from a point. */
export const farSquares = (c, part, from, grid) => besides(c, part, grid).filter(r => sideOf(c, { x: r.x + r.w / 2, y: r.y + r.h / 2 }) === -sideOf(c, from));

/** The stretch beside a token it can be fixed to, a door before a wall: { wall, i, square }. Null: none. */
function beside(token) {
  const scene = token.parent, g = scene.grid.size, me = spaceOf(token), out = [];
  for ( const wall of scene.walls ) {
    if ( !(wall.move > 0) || !wallStats(wall.flags?.[ID]?.wall) || wall.flags[ID].wall.broken || ((wall.door > 0) && (wall.ds === CONST.WALL_DOOR_STATES.OPEN)) ) continue;
    for ( const [i, part] of sections(wall, g).entries() ) { const square = besides(wall.c, part, g).find(r => meets(r, me)); if ( square ) out.push({ wall, i, square }); }
  }
  return out.sort((a, b) => (b.wall.door > 0) - (a.wall.door > 0))[0] ?? null;
}

/** The Use of one. */
export async function useCutter(actor, item, def) {
  const token = actor.getActiveTokens?.(false, true)?.find(t => t.parent === canvas?.scene) ?? null;
  if ( !token ) { ui.notifications.warn(game.i18n.format("SAGA.Explosive.noToken", { name: actor.name })); return false; }
  const there = beside(token);
  if ( !there ) { ui.notifications.warn(T("nothing", { name: actor.name })); return false; }
  if ( def.checkSkill ) { const got = await (await import("./triggers.mjs")).checkFor(actor, item, def, {}, null); if ( !got ) return false; if ( !got.ok ) { await say(T("slips", { name: actor.name, what: item.name })); return false; } }
  return relay("cutterSet", { scene: token.parent.id, wall: there.wall.id, i: there.i, square: there.square, item: item.uuid, actor: actor.uuid, cuts: def.cuts, bursts: def.bursts ?? "", types: [...(def.burstTypes ?? [])] });
}

/** Put it there. On the GM's client. */
async function set({ scene: id, wall, i, square, item: uuid, actor: who, cuts, bursts, types }, user) {
  const scene = game.scenes.get(id), item = await fromUuid(uuid), actor = await fromUuid(who);
  if ( !scene || !item?.parent || !scene.walls.get(wall) || (!user.isGM && !actor?.testUserPermission(user, "OWNER")) ) return false;
  const gear = item.toObject(), q = item.system.quantity ?? 1;
  delete gear._id; Object.assign(gear.system, { quantity: 1, container: "", carry: "dropped" });
  if ( q > 1 ) await item.update({ "system.quantity": q - 1 }); else await item.delete();
  await scene.createEmbeddedDocuments("Region", [{ name: gear.name, color: "#f0a83a", visibility: CONST.REGION_VISIBILITY.ALWAYS, shapes: [{ type: "rectangle", x: square.x, y: square.y, width: square.w, height: square.h }],
    flags: { [ID]: { cutter: { wall, i, from: { x: square.x + square.w / 2, y: square.y + square.h / 2 }, next: shownTime() + ROUND, cuts, bursts, types, gear, by: who } } } }]);
  // (Outside a fight nothing else would count its rounds.)
  if ( !game.combats.some(c => c.started) ) startClock();
  await say(T("set", { name: actor?.name ?? "", what: gear.name }));
  return true;
}

let busy = false;
/** A round is over for one that is at work. On the GM's client. */
async function work() {
  if ( busy || !game.users.activeGM?.isSelf ) return;
  busy = true;
  try { for ( const scene of game.scenes ) for ( const region of scene.regions.filter(r => cutterOf(r)?.next <= shownTime()) ) await cut(region); }
  finally { busy = false; }
}
async function cut(region) {
  const x = cutterOf(region), scene = region.parent, wall = scene.walls.get(x.wall), w = wall?.flags?.[ID]?.wall, stats = wallStats(w), g = scene.grid.size;
  // (Broken or gone meanwhile: nothing is left to cut.)
  if ( !stats || w.broken ) return lies(region);
  const part = sections(wall, g)[x.i], r = hitStretch(stats, { taken: (w.taken ?? [])[x.i] ?? 0, steps: (w.steps ?? [])[x.i] ?? 0 }, x.cuts);
  if ( !r.down ) {
    await region.update({ [`flags.${ID}.cutter.next`]: x.next + ROUND });
    await setStretch(wall, x.i, r);
    return say(T(r.dealt ? "cuts" : "nothingDone", { what: region.name, n: r.dealt, left: Math.max(0, stats.hp - r.taken) }), { gm: true });
  }
  const far = part ? farSquares(wall.c, part, x.from, g) : [], hurt = scene.tokens.filter(t => t.actor && !t.flags?.[ID]?.thing && far.some(q => meets(q, spaceOf(t))));
  await lies(region);
  await setStretch(wall, x.i, r);
  await say(T("through", { what: region.name }));
  if ( !hurt.length || !x.bursts ) return;
  const roll = await new foundry.dice.Roll(x.bursts).evaluate(), { applyDamageTo } = await import("./damage.mjs");
  await roll.toMessage({ speaker: { alias: region.name }, flavor: esc(T("burst", { who: hurt.map(t => t.name).join(", ") })) });
  for ( const t of hurt ) await applyDamageTo(t.actor, roll.total, { types: x.types });
}
/** Its work done, it lies there: dropped, among the things of whoever set it. */
async function lies(region) {
  const x = cutterOf(region), owner = fromUuidSync(x.by);
  await region.delete();
  if ( owner ) await owner.createEmbeddedDocuments("Item", [x.gear], { sagaNoStack: true });
}

/** Called once, at init. */
export function registerCutter() {
  onRelay("cutterSet", set);
  Hooks.on("updateWorldTime", work);
  Hooks.once("ready", () => setInterval(work, 1000));
}
