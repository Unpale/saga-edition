/**
 * What a check tells its maker.
 *
 *     Many uses of a skill end in knowledge, not in anything the game can hand out by itself: what is commonly known of a
 *     world, where a trail leads, what the Force shows. Such a use is marked `learns: "gm"`. When it is rolled the GM gets
 *     a card of their own with the check, how it came out and the rule's own line for that result, and a box to write
 *     the answer in. "Tell" sends it to whoever plays the character (and the GMs), under the use's name; "Nothing"
 *     closes the card and tells them there was nothing to learn. A reroll or a Force Point afterwards changes the
 *     card's figures while it is still open.
 *
 * The card is a message whispered to the GMs with flags.learn = { actor, name, use, roll, about, total, verdict, lines, prefill, reveal, told }.
 *
 *     A use set against another's check is settled creature by creature (useresults.mjs answerOpposed): each gets a card of its own
 *     ("about"), with the answer the game already knows written in the box ("prefill": the use's own line for that result). Where what was
 *     noticed is a token hidden on the map ("reveal": { scene, token, name }), telling also shows that token to whoever plays the character:
 *     the token keeps the character in its flag noticedBy, and a hidden token is drawn for a player who owns one of those (shownTo).
 */
const ID = "saga-edition";
import { tokenIn } from "./standing.mjs";

/** The kinds of effect that sense a creature through the Force. */
const SENSING = ["senseForce", "senseSurroundings", "telepathy"];
const L = (key, data) => data ? game.i18n.format(`SAGA.Learns.${key}`, data) : game.i18n.localize(`SAGA.Learns.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** How a check came out, as the GM's card says it: "success", "failure", or "result" where it was set against nothing. */
export const verdictOf = success => (success === true) ? "success" : (success === false) ? "failure" : "result";

/** What the card carries. */
export function learnData({ actor, name, use, roll, total, success, lines = [], about = "", prefill = "", reveal = null }) {
  return { actor, name, use, roll, about, total, verdict: verdictOf(success), lines: [...lines].filter(Boolean), prefill: String(prefill ?? "").replace(/:\s*$/, ""), reveal: reveal ?? null, told: null };
}

/** Whether a token hidden on the map is drawn for a player all the same: one of the characters they play has noticed it. */
export const shownTo = (noticedBy, owned) => (noticedBy ?? []).some(uuid => owned.includes(uuid));

/** Who is told: the GMs and whoever plays the character. users: [{ id, isGM, owns }]. */
export const toldTo = users => users.filter(u => u.isGM || u.owns).map(u => u.id);

/* -------------------------------------------- */

/** Ask the GM what a check tells. Called by whoever rolled; the card is the GMs'. */
export async function askWhatIsLearned(actor, item, message, { total, success, lines = [], about = "", prefill = "", reveal = null }) {
  // Sensed through the Force: whoever shows a false face to that (the rule appearsDark) is named to the GM with the Dark Side Score it seems to have.
  lines = [...lines, ...falseFaces(actor, item)];
  const data = learnData({ actor: actor.uuid, name: actor.name, use: item.name, roll: message?.id ?? "", total, success, lines, about, prefill, reveal });
  return (await import("./relay.mjs")).relay("learnAsk", { data });
}

/** Those on the map who seem darker than they are to a use that senses through the Force: a line for each. */
export function falseFaces(actor, item) {
  const kinds = [...(item?.system?.effectKinds ?? [])];
  if ( !kinds.some(k => SENSING.includes(k)) ) return [];
  const mine = actor ? tokenIn(actor) : null, scene = mine?.parent ?? globalThis.canvas?.scene;
  return (scene?.tokens ?? []).filter(t => t.actor && (t.actor !== actor) && t.actor.system.rules?.has?.("appearsDark")
    // (Its player's choice: what gives the rule is switched on and off on the sheet.)
    && ![...(t.actor.items ?? [])].some(i => i.system.rules?.has?.("appearsDark") && i.system.activatable && !i.system.active))
    .map(t => L("appearsDark", { name: t.name, score: t.actor.system.abilities?.wis?.value ?? 0 }));
}

/** On the GM's client: the card is made, or the open card of that roll brought up to date (a reroll, a Force Point). */
async function ask({ data }) {
  const open = data.roll ? game.messages.contents.findLast(m => (m.flags?.[ID]?.learn?.roll === data.roll) && ((m.flags[ID].learn.about ?? "") === (data.about ?? "")) && (m.flags[ID].learn.actor === data.actor) && !m.flags[ID].learn.told) : null;
  if ( open ) return void await open.update({ [`flags.${ID}.learn`]: data });
  await foundry.documents.ChatMessage.implementation.create({ speaker: { alias: L("speaker") }, whisper: game.users.filter(u => u.isGM).map(u => u.id), content: `<div class="saga-learn"></div>`, flags: { [ID]: { learn: data } } });
}

/** The GM's answer goes to the character's player. */
async function tell(message, text) {
  const d = message.flags[ID].learn, actor = fromUuidSync(d.actor), said = String(text ?? "").trim();
  const to = toldTo(game.users.map(u => ({ id: u.id, isGM: u.isGM, owns: !!actor?.testUserPermission(u, "OWNER") })));
  await foundry.documents.ChatMessage.implementation.create({ speaker: { alias: d.use }, whisper: to,
    content: `<div class="saga-effect-card"><p><strong>${esc(L(said ? "learned" : "nothing", { name: d.name, use: d.use }))}</strong></p>${said ? `<p>${esc(said).replace(/\n/g, "<br>")}</p>` : ""}</div>` });
  // What was noticed stood hidden on the map: it is shown to whoever plays the character.
  const hidden = (said && d.reveal) ? game.scenes.get(d.reveal.scene)?.tokens.get(d.reveal.token) : null;
  if ( hidden && actor ) await hidden.setFlag(ID, "noticedBy", [...new Set([...(hidden.getFlag(ID, "noticedBy") ?? []), actor.uuid])]);
  return message.update({ [`flags.${ID}.learn.told`]: said || "-" });
}

function draw(message, html) {
  const d = message.flags?.[ID]?.learn, box = html.querySelector(".saga-learn");
  if ( !d || !box ) return;
  html.classList.remove("saga-note-message");
  html.classList.add("saga-card-message");
  const head = `<header class="sc-head"><b>${esc(`${d.name}: ${d.use}`)}</b><small>${esc(L(`verdict.${d.verdict}`, { total: d.total }))}</small></header>`;
  const lines = d.lines.length ? `<div class="sc-out">${d.lines.map(line => `<p>${esc(line)}</p>`).join("")}</div>` : "";
  if ( d.told ) { box.innerHTML = `<div class="saga-card">${head}${lines}<p class="sc-quiet">${esc((d.told === "-") ? L("toldNothing") : d.told)}</p></div>`; return; }
  box.innerHTML = `<div class="saga-card">${head}${lines}
    <textarea name="learned" rows="3" placeholder="${esc(L("ask", { name: d.name }))}" ${game.user.isGM ? "" : "disabled"}>${esc(d.prefill ?? "")}</textarea>
    ${d.reveal ? `<p class="sc-quiet">${esc(L("reveals", { name: d.name, what: d.reveal.name ?? "" }))}</p>` : ""}
    <div class="sc-foot saga-card-buttons"><button type="button" class="sc-key" data-saga-learn="tell">${esc(L("tell", { name: d.name }))}</button><button type="button" class="sc-minor" data-saga-learn="nothing">${esc(L("none"))}</button></div></div>`;
  for ( const b of box.querySelectorAll("[data-saga-learn]") ) b.addEventListener("click", async () => {
    if ( !game.user.isGM ) return;
    const text = (b.dataset.sagaLearn === "tell") ? box.querySelector("textarea").value : "";
    if ( (b.dataset.sagaLearn === "tell") && !text.trim() ) return void box.querySelector("textarea").focus();
    for ( const x of box.querySelectorAll("button") ) x.disabled = true;
    return tell(message, text);
  });
}

/** Called once, at init. */
export function registerLearns() {
  Hooks.on("renderChatMessageHTML", draw);
  // A hidden token that one of a player's characters has noticed is drawn for that player.
  const Base = CONFIG.Token.objectClass, owned = () => game.actors.filter(a => a.isOwner).map(a => a.uuid);
  CONFIG.Token.objectClass = class SagaNoticedToken extends Base {
    get isVisible() {
      if ( this.document.hidden && !game.user.isGM && shownTo(this.document.flags?.[ID]?.noticedBy, owned()) ) return true;
      return super.isVisible;
    }
  };
  Hooks.on("updateToken", (doc, changed) => { if ( changed.flags?.[ID] && ("noticedBy" in changed.flags[ID]) && doc.object ) { doc.object.visible = doc.object.isVisible; doc.object.renderFlags?.set({ refreshVisibility: true, refreshState: true }); } });
  // (Shown again to everybody, nobody needs to have noticed it any more.)
  Hooks.on("updateToken", (doc, changed) => { if ( (changed.hidden === false) && game.users.activeGM?.isSelf && doc.flags?.[ID]?.noticedBy?.length ) doc.unsetFlag(ID, "noticedBy"); });
  import("./relay.mjs").then(({ onRelay }) => onRelay("learnAsk", ask));
}
