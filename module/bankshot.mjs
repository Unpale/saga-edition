/**
 * A shot banked off something on the map (a redirection crystal).
 *
 * An effect with `banks` (the penalty) sets its item up as a free-standing object of its own size (freeobjects.mjs: so its Reflex Defense is that of
 * its size). Whoever then hits it with a blaster (the weapon's tag) picks the real target, and the same weapon rolls again: at that penalty, with range
 * and cover judged from the object. The object is gone; what is left of it is told to the GM (`remains`).
 */
import { relay, onRelay } from "./relay.mjs";
import { objectOf } from "./freeobjects.mjs";

const ID = "saga-edition", TAG = "blaster";
const T = (key, data) => data ? game.i18n.format(`SAGA.Bank.${key}`, data) : game.i18n.localize(`SAGA.Bank.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));

/** Whether an attack's card says it hit something that banks the shot of such a weapon. */
export const banksIt = (roll, object, tags) => !!object?.banks && [...(tags ?? [])].includes(TAG) && (roll?.verdict?.kind === "attack") && (roll.natural !== 1) && ((roll.natural === 20) || (roll.total >= roll.verdict.defense));

/** Set it up: at a point its user picks. */
export async function setUp(actor, item, def) {
  if ( !canvas?.ready ) return false;
  const { pickPoint } = await import("./consoles.mjs"), at = await pickPoint(T("pick", { name: item.name }));
  if ( !at ) return false;
  return relay("bankSet", { scene: canvas.scene.id, at: { x: at.x, y: at.y }, item: item.uuid, actor: actor.uuid, banks: def.banks, remains: def.remains ?? "", level: canvas.level?.id ?? "" });
}
async function put({ scene: id, at, item: uuid, actor: who, banks, remains, level }, user) {
  const scene = game.scenes.get(id), item = await fromUuid(uuid), actor = await fromUuid(who);
  if ( !scene || !item?.parent || (!user.isGM && !actor?.testUserPermission(user, "OWNER")) ) return false;
  const { tileBox } = await import("./freeobjects.mjs"), size = item.system.size || "medium", box = tileBox(size, at, scene.grid.size), q = item.system.quantity ?? 1;
  await scene.createEmbeddedDocuments("Tile", [{ name: item.name, x: box.x + box.width / 2, y: box.y + box.height / 2, width: box.width, height: box.height, texture: { src: item.img, anchorX: 0.5, anchorY: 0.5 }, ...(level ? { levels: [level] } : {}),
    flags: { [ID]: { object: { kind: "crate", size, after: "", taken: 0, steps: 0, state: "", off: false, banks, remains } } } }]);
  if ( q > 1 ) await item.update({ "system.quantity": q - 1 }); else await item.delete();
  return true;
}
/** Struck, it is destroyed. */
async function spend({ scene: id, tile: tid }) {
  const tile = game.scenes.get(id)?.tiles.get(tid), o = objectOf(tile), Msg = foundry.documents.ChatMessage.implementation;
  if ( !o?.banks ) return false;
  const name = tile.name;
  await tile.delete();
  if ( o.remains ) await Msg.create({ speaker: { alias: name }, whisper: Msg.getWhisperRecipients("GM").map(u => u.id), content: `<div class="saga-effect-card"><p>${esc(o.remains)}</p></div>` });
  return true;
}

/** Called once, at init. */
export function registerBankShot() {
  onRelay("bankSet", put);
  onRelay("bankSpend", spend);
  Hooks.on("createChatMessage", async (message, options, userId) => {
    const r = message.flags?.[ID]?.roll;
    if ( (userId !== game.user.id) || !r?.card?.attack || !r.item || (r.verdict?.kind !== "attack") ) return;
    const token = r.verdict.target ? fromUuidSync(r.verdict.target)?.token : null, thing = token?.flags?.[ID]?.thing;
    const actor = fromUuidSync(r.actor), weapon = actor?.items?.get(r.item), tile = (thing?.kind === "object") ? token.parent.tiles.get(thing.id) : null, o = objectOf(tile);
    if ( !banksIt(r, o, weapon?.system.tags) ) return;
    const at = { x: tile.x, y: tile.y, scene: token.parent.id }, name = tile.name, { pickTarget } = await import("./effects.mjs"), them = await pickTarget(actor, name);
    await relay("bankSpend", { scene: token.parent.id, tile: tile.id });
    if ( !them ) return;
    them.setTarget?.(true, { releaseOthers: true });
    (await import("./rolls.mjs")).rollWeaponAttack(actor, weapon, { granted: { tags: [name], fixed: [{ value: o.banks, label: name }], from: at } });
  });
}
