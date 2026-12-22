/**
 * Locked doors, and Mechanics at the door itself (Disable Device). A player who clicks a locked door on the map and stands beside it is
 * offered the check. How hard the lock is comes from the door's settings (flags.saga-edition.lock, one of SAGA.locks): a basic electronic
 * lock when nothing is said, or one that cannot be opened this way. The difficulty is never shown. The GM's client judges the roll, also
 * when its result is raised afterwards (a Force Point), and unlocks the door. A roll that fails by 5 or more is told to the GM, whose it is
 * to say what comes of it. A door stuck by its shot panel (module/consoles.mjs) does not move for a pick: the panel is mended, or the door broken.
 */

import { sfx } from "./sounds.mjs";
import { SAGA } from "./config.mjs";
import { besides } from "./walls.mjs";
import { squaresApart } from "./threat.mjs";
import { sitter } from "./consoles.mjs";
import { atDeadDoor } from "./dangers.mjs";

const ID = "saga-edition", USE = "mechanics-disable-device";
const L = (key, data) => data ? game.i18n.format(`SAGA.DoorLock.${key}`, data) : game.i18n.localize(`SAGA.DoorLock.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const nameOf = wall => wall.flags?.[ID]?.doorName || L("door");
const isLocked = wall => (wall?.door > 0) && (wall.ds === CONST.WALL_DOOR_STATES.LOCKED);

/** The DC of a door's lock. 0: it cannot be opened with Mechanics. */
export const lockDc = wall => SAGA.locks[wall?.flags?.[ID]?.lock || SAGA.lockUsual] ?? 0;

/** Whether a token stands beside a door. */
async function beside(wall, token) {
  const { spaceOf } = await import("./cover.mjs"), grid = wall.parent.grid.size, space = spaceOf(token);
  return besides(wall.c, { from: 0, to: 1 }, grid).some(square => squaresApart(space, square, grid) <= 0);
}

/** A player clicked a locked door. */
async function atLockedDoor(wall) {
  const token = sitter(wall.parent), actor = token?.actor;
  if ( wall.flags?.[ID]?.stuck ) return ui.notifications.info("SAGA.Console.doorStuck", { localize: true });
  // Whoever cannot try, or is not there, only learns that it is locked.
  if ( !actor || !lockDc(wall) || !actor.system.skills.mechanics?.trained || !(await beside(wall, token)) ) return ui.notifications.info(L("isLocked", { door: nameOf(wall) }));
  const { findUse, rollUse } = await import("./skilluse.mjs"), use = findUse(USE, actor);
  if ( !use ) return;
  const go = await foundry.applications.api.DialogV2.wait({ window: { title: L("title") }, classes: ["saga", "saga-roll-window"], position: { width: 380 }, rejectClose: false,
    content: `<p>${esc(L("isLocked", { door: nameOf(wall) }))}</p>`, buttons: [{ action: "try", label: L("open"), icon: "fa-solid fa-screwdriver-wrench" }] });
  if ( go !== "try" ) return;
  const { promptCheck } = await import("./rolls.mjs");
  return rollUse(actor, "mechanics", use, { prompt: promptCheck, call: { id: `lock:${wall.parent.id}:${wall.id}`, dc: lockDc(wall), hidden: true } });
}

const say = (content, gm = false) => { const C = foundry.documents.ChatMessage.implementation;
  return C.create({ speaker: { alias: L("title") }, ...(gm ? { whisper: C.getWhisperRecipients("GM").map(u => u.id) } : {}), content: `<div class="saga-effect-card"><p>${esc(content)}</p></div>` }); };

/** The rolls that failed, with their totals: one raised afterwards is judged again. */
const failed = new Map();

/** A roll at a lock was made, or its result changed. The GM's client. */
async function judge(message, again = false) {
  const roll = message.flags?.[ID]?.roll, [what, sceneId, wallId] = String(roll?.call ?? "").split(":");
  if ( (what !== "lock") || !game.users.activeGM?.isSelf || !Number.isFinite(roll.total) ) return;
  if ( again && !(roll.total > failed.get(message.id)) ) return;
  const wall = game.scenes.get(sceneId)?.walls.get(wallId), dc = lockDc(wall), name = message.speaker?.alias ?? "";
  if ( !isLocked(wall) || !dc ) return void failed.delete(message.id);
  if ( roll.total >= dc ) {
    failed.delete(message.id);
    await wall.update({ ds: CONST.WALL_DOOR_STATES.CLOSED });
    sfx("lockOpened", { scene: wall.parent });
    return say(L("opened", { name, door: nameOf(wall) }));
  }
  failed.set(message.id, roll.total);
  if ( again ) return;
  await say(L("holds", { name, door: nameOf(wall) }));
  if ( roll.total <= dc - 5 ) await say(L("badly", { name, door: nameOf(wall) }), true);
}

/** How hard its lock is, in a door's settings. */
function onRenderWallConfig(app, element) {
  const body = element.querySelector(".saga-wall-cover"), door = element.querySelector("[name=door]"), now = app.document.flags?.[ID]?.lock || SAGA.lockUsual;
  if ( !body || body.querySelector("[data-saga-lock]") ) return;
  const row = document.createElement("div");
  row.className = "form-group";
  row.dataset.sagaLock = "";
  row.innerHTML = `<label>${esc(L("lock"))}</label><div class="form-fields"><select name="flags.${ID}.lock">${Object.entries(SAGA.locks).map(([k, dc]) => `<option value="${k}"${(k === now) ? " selected" : ""}>${esc(L(`kinds.${k}`))}${dc ? ` (${dc})` : ""}</option>`).join("")}</select></div>`;
  body.append(row);
  const show = () => { row.hidden = !(Number(door ? door.value : app.document.door) > 0); };
  door?.addEventListener("change", show);
  show();
}

/** Called at init, after the walls' own part of their settings window. */
export function registerLocks() {
  const Usual = CONFIG.Canvas.doorControlClass;
  CONFIG.Canvas.doorControlClass = class extends Usual {
    /** @override */
    _onMouseDown(event) {
      const wall = this.wall.document, dead = (event.button === 0) && !game.user.isGM && !game.paused && (wall.door > 0) && (wall.ds !== CONST.WALL_DOOR_STATES.OPEN) && wall.flags?.[ID]?.unpowered && !wall.flags[ID].stuck;
      if ( dead ) { event.stopPropagation(); return atDeadDoor(wall); }
      const mine = (event.button === 0) && !game.user.isGM && !game.paused && isLocked(wall) && game.user.can("WALL_DOORS");
      const done = super._onMouseDown(event);
      if ( mine ) atLockedDoor(wall);
      return done;
    }
  };
  Hooks.on("renderWallConfig", onRenderWallConfig);
  Hooks.on("createChatMessage", message => judge(message));
  Hooks.on("updateChatMessage", message => { if ( failed.has(message.id) ) judge(message, true); });
}
