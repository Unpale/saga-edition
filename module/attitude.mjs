/**
 * Attitude: how a creature stands toward a character. It is the GM's to keep; players see it only of the people on the Contacts page (contacts.mjs).
 *
 * A creature has one attitude for everyone (system.attitude) and may have another toward a particular character
 * (flags.saga-edition.attitudes, by that character's actor id). Nothing changes it by itself: whatever would (Change
 * Attitude, Etiquette, a creature's pheromones) sends the GM a private note saying who should turn how toward whom,
 * with a button that makes it so.
 */
import { SAGA } from "./config.mjs";
import { relay, onRelay } from "./relay.mjs";

const ID = "saga-edition";
const A = (key, data) => data ? game.i18n.format(`SAGA.Attitude.${key}`, data) : game.i18n.localize(`SAGA.Attitude.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));

/** How a creature stands toward one character: its own attitude toward them, or the one it has for everyone. */
export function attitudeOf(them, toward = null) {
  const own = toward ? them?.flags?.[ID]?.attitudes?.[toward.id] : "";
  return own || them?.system?.attitude || "indifferent";
}

/** The attitudes a creature has toward particular characters, for its sheet. */
export function attitudesToward(them) {
  return Object.entries(them?.flags?.[ID]?.attitudes ?? {}).filter(([, a]) => a)
    .map(([id, a]) => ({ id, name: game.actors.get(id)?.name ?? "?", attitude: a, label: A(a) }));
}

/**
 * Something says a creature's attitude toward a character should change: by so many steps, or to one attitude.
 * The GM is told privately; the player sees nothing.
 */
export async function noteAttitude(them, toward, { steps = 0, to = "", why = "", missed = "" } = {}) {
  // (With no GM here there is nobody to tell, and the player is told nothing either.)
  if ( !them || !("attitude" in (them.system ?? {})) || (!game.user.isGM && !game.users.activeGM) ) return;
  return relay("noteAttitude", { them: them.uuid, toward: toward?.uuid ?? "", steps, to, why, missed });
}

async function writeNote({ them: themUuid, toward: towardUuid, steps, to, why, missed }) {
  const them = await fromUuid(themUuid), toward = towardUuid ? await fromUuid(towardUuid) : null;
  if ( !them ) return;
  const order = SAGA.attitudes, now = attitudeOf(them, toward), at = Math.max(0, order.indexOf(now));
  const next = to || order[Math.clamp(at + (steps ?? 0), 0, order.length - 1)];
  const who = toward?.name ?? A("everyone");
  const line = (next === now) ? A("noteSame", { name: them.name, attitude: A(now), who }) : A("note", { name: them.name, from: A(now), to: A(next), who });
  return foundry.documents.ChatMessage.implementation.create({
    speaker: { alias: A("noteTitle") }, whisper: game.users.filter(u => u.isGM).map(u => u.id),
    content: `<div class="saga-effect-card"><p>${esc(line)}</p>${why ? `<p class="hint">${esc(why)}</p>` : ""}${missed ? `<p class="hint">${esc(missed)}</p>` : ""}</div>`,
    flags: { [ID]: { attitudeNote: { them: themUuid, toward: towardUuid, to: next, done: next === now } } } });
}

/** Make it so: toward one character, or for everyone. */
export async function setAttitude(them, toward, attitude) {
  if ( !them?.isOwner ) return;
  if ( toward ) return them.setFlag(ID, `attitudes.${toward.id}`, attitude);
  return them.update({ "system.attitude": attitude });
}

export function registerAttitude() {
  onRelay("noteAttitude", data => writeNote(data));
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const n = message.flags?.[ID]?.attitudeNote;
    if ( !n || !game.user.isGM || n.done || html.querySelector("[data-saga-attitude]") ) return;
    const box = html.querySelector(".saga-effect-card") ?? html;
    const button = document.createElement("button");
    button.type = "button"; button.dataset.sagaAttitude = "1"; button.textContent = A("make", { attitude: A(n.to) });
    box.append(button);
    button.addEventListener("click", async () => {
      const them = await fromUuid(n.them), toward = n.toward ? await fromUuid(n.toward) : null;
      if ( !them ) return;
      await setAttitude(them, toward, n.to);
      await message.update({ [`flags.${ID}.attitudeNote.done`]: true });
    });
  });
}
