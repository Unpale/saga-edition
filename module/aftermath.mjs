/**
 * The end of a fight. What it gives back and clears away is done where each thing lives (DEVELOPMENT.md, "Looting and the end of a
 * fight", lists it all); this adds what nobody did:
 *   - whoever had no place in the order (an onlooker, an ally the GM did not put in) loses what was to last until the fight ended;
 *   - the GM gets a card with the enemies who died in it and what they had on them, and may show it to the players.
 */
import { fighters } from "./leading.mjs";
import { roundsOf } from "./effects.mjs";
import { leftBehind } from "./loot-rules.mjs";
import { isBody, spoilsOf, bodyOf, bodyRows, onBody, showPlayers } from "./loot.mjs";

const ID = "saga-edition";
const T = key => game.i18n.localize(`SAGA.Loot.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));

/** Take what a fight left on those who were not in its order. */
async function clearOutsiders(combat, inIt) {
  const scenes = new Set([combat.scene, game.scenes.active, game.scenes.viewed].filter(Boolean));
  const others = new Set([...game.actors, ...[...scenes].flatMap(s => s.tokens.filter(t => !t.actorLink).map(t => t.actor))].filter(a => a && !inIt.has(a)));
  for ( const actor of others ) {
    const gone = leftBehind(actor.effects.map(e => ({ id: e.id, combat: e._source.start?.combat ?? "", expiry: e.duration?.expiry ?? "", rounds: roundsOf(e.duration) ?? 0 })), combat.id).filter(id => actor.effects.has(id));
    if ( gone.length ) try { await actor.deleteEmbeddedDocuments("ActiveEffect", gone); } catch { /* already gone */ }
  }
}

/** The GM's card: who fell, and what is on them. */
async function tellSpoils(inIt) {
  const bodies = [...inIt].filter(a => isBody(a) && spoilsOf(a)).map(bodyOf);
  if ( !bodies.length ) return null;
  return foundry.documents.ChatMessage.implementation.create({ whisper: game.users.filter(u => u.isGM).map(u => u.id), speaker: { alias: T("spoils") }, flags: { [ID]: { spoils: { bodies, gm: true } } }, content: `<div class="saga-spoils"></div>` });
}

/** Called at init. */
export function registerAftermath() {
  Hooks.on("deleteCombat", combat => {
    if ( !game.users.activeGM?.isSelf || !(combat.round > 0) ) return;
    const inIt = fighters(combat);
    // Once Foundry and the rest have had their turn at it.
    setTimeout(() => { clearOutsiders(combat, inIt).catch(err => console.error(err)); tellSpoils(inIt).catch(err => console.error(err)); }, 600);
  });
  // The cards are drawn as they are shown: what is still there is for each to see now.
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const s = message.flags?.[ID]?.spoils, box = s ? html.querySelector(".saga-spoils") : null;
    if ( !box ) return;
    box.innerHTML = `${bodyRows(s.bodies)}${(s.gm && game.user.isGM) ? `<div class="saga-card-buttons"><button type="button" data-show><i class="fa-solid fa-users" inert></i> ${esc(T("show"))}</button></div>` : ""}`;
    box.addEventListener("click", event => { if ( !onBody(event) && event.target.closest("[data-show]") ) showPlayers(s.bodies); });
  });
}
