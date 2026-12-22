/**
 * Optional rule, saber lock. A Block whose check exactly equals the attack it answers negates it and locks the two blades: both
 * make an Initiative check, and the higher may make an unarmed attack on the other at once, as a free action. A tie: neither.
 */
import { registerBlades } from "./blades.mjs";

const ID = "saga-edition";
const L = (key, data) => data ? game.i18n.format(`SAGA.SaberLock.${key}`, data) : game.i18n.localize(`SAGA.SaberLock.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const Msg = () => foundry.documents.ChatMessage.implementation;

/** The blades lock: a card with the button that settles it. */
export function saberLock(blocker, attacker) {
  if ( !blocker || !attacker ) return;
  return Msg().create({ speaker: Msg().getSpeaker({ actor: blocker }),
    content: `<div class="saga-effect-card"><p><strong>${esc(L("locked", { a: attacker.name, b: blocker.name }))}</strong></p><button type="button" data-saga-lock="roll">${esc(L("roll"))}</button></div>`,
    flags: { [ID]: { saberLock: { a: attacker.uuid, b: blocker.uuid } } } });
}

/** Both roll Initiative; the winner is offered an unarmed attack on the other. */
async function settle(message) {
  const f = message.flags[ID].saberLock, a = fromUuidSync(f.a), b = fromUuidSync(f.b);
  if ( !a || !b || f.done ) return;
  const roll = async who => (await new foundry.dice.Roll("1d20 + @mod", { mod: who.system.skills?.initiative?.total ?? 0 }).evaluate()).total;
  const [ra, rb] = [await roll(a), await roll(b)], win = (ra > rb) ? a : (rb > ra) ? b : null, lose = (win === a) ? b : a;
  await message.update({ [`flags.${ID}.saberLock.done`]: true });
  return Msg().create({ speaker: Msg().getSpeaker({ actor: win ?? b }),
    content: `<div class="saga-effect-card"><p>${esc(L("rolled", { a: a.name, ra, b: b.name, rb }))}</p><p><strong>${esc(win ? L("wins", { name: win.name }) : L("tie"))}</strong></p>${win ? `<button type="button" data-saga-lock="strike">${esc(L("strike", { name: lose.name }))}</button>` : ""}</div>`,
    flags: { [ID]: { saberLock: { a: f.a, b: f.b, win: win?.uuid ?? "", lose: win ? lose.uuid : "" } } } });
}

/** The winner's unarmed attack on the other, at no action. */
async function strike(message) {
  const f = message.flags[ID].saberLock, win = fromUuidSync(f.win), lose = fromUuidSync(f.lose);
  if ( !win?.isOwner || !lose || f.struck ) return;
  await message.update({ [`flags.${ID}.saberLock.struck`]: true });
  (lose.token ?? lose.getActiveTokens?.(false, true)[0])?.object?.setTarget(true, { releaseOthers: true });
  const { rollWeaponAttack, unarmedStrike } = await import("./rolls.mjs");
  return rollWeaponAttack(win, unarmedStrike(win), { granted: { tags: [L("name")] } });
}

export function registerSabers() {
  registerBlades();
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const f = message.flags?.[ID]?.saberLock;
    if ( !f ) return;
    for ( const b of html.querySelectorAll("[data-saga-lock]") ) {
      const strikeIt = b.dataset.sagaLock === "strike", mine = strikeIt ? fromUuidSync(f.win)?.isOwner : (fromUuidSync(f.a)?.isOwner || fromUuidSync(f.b)?.isOwner);
      if ( !mine || (strikeIt ? f.struck : f.done) ) { b.disabled = true; continue; }
      b.addEventListener("click", () => { b.disabled = true; return strikeIt ? strike(message) : settle(message); });
    }
  });
}
