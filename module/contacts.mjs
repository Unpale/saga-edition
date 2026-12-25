/**
 * Contacts: the people the party has met, on a page everybody shares.
 *
 *     The world setting "contacts" ({ list }), written by the GM's client only:
 *     { id, token: uuid, actor: uuid (only of one whose token is linked to it), name, img, met: where they were met, hidden, last: { attitude, toward } }
 *     name, img and last are what was known when their token or actor was deleted; while it is there, they are read from it.
 *
 * How somebody feels about the party is the attitude of module/attitude.mjs, read as the page is drawn, and shown to the GM alone.
 * The window is contacts-window.mjs.
 */
import { attitudeOf } from "./attitude.mjs";
import { captionOf } from "./caption.mjs";
import { addTool } from "./toolbar.mjs";

const ID = "saga-edition";

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** The one a token stands for, if they are on the page: a linked token by its actor, any other by itself. */
export const findContact = (list, { token = "", actor = "" }) => list.find(c => actor ? (c.actor === actor) : (!c.actor && (c.token === token))) ?? null;
/** With somebody new on it. Who is there already is not put down twice. */
export const withContact = (list, one) => findContact(list, one) ? list : [...list, { actor: "", img: "", met: "", hidden: false, last: null, ...one }];
export const withoutContact = (list, id) => list.filter(c => c.id !== id);
export const changedContact = (list, id, change) => list.map(c => (c.id === id) ? { ...c, ...change } : c);
/** What a user sees of it: the GM everybody, players those not kept from them. */
export const shownContacts = (list, gm) => gm ? list : list.filter(c => !c.hidden);

const plainly = text => String(text ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
/** Whether somebody is found by what is searched for: every word of it is in their name or in where they were met. */
export const foundBy = ({ name, met }, query) => { const text = plainly(`${name ?? ""} ${met ?? ""}`); return plainly(query).split(/\s+/).every(word => text.includes(word)); };

/**
 * How somebody feels about the party: [{ attitude, names }], what they feel toward everyone first (names null), then whoever they feel
 * otherwise about. Where all of the party have an attitude of their own, what is felt toward everyone is left out.
 * @param {string} everyone                                 Their attitude toward everyone
 * @param {{name: string, attitude: string}[]} party        Their attitude toward each of the party
 */
export function feelings(everyone, party) {
  const by = new Map();
  for ( const p of party ) by.set(p.attitude, [...(by.get(p.attitude) ?? []), p.name]);
  if ( by.size <= 1 ) return [{ attitude: party[0]?.attitude ?? everyone, names: null }];
  const own = [...by].filter(([a]) => a !== everyone).map(([attitude, names]) => ({ attitude, names })).sort((a, b) => b.names.length - a.names.length);
  return by.has(everyone) ? [{ attitude: everyone, names: null }, ...own] : own;
}

/* -------------------------------------------- */
/*  What is kept                                */
/* -------------------------------------------- */

export const contacts = () => { try { return foundry.utils.deepClone(game.settings.get(ID, "contacts")?.list ?? []); } catch { return []; } };
let queue = Promise.resolve();
/** Change the list, one change after another. fn(list): the list as it should be, or the same one to leave it. The GM's client only. */
export const changeContacts = fn => queue = queue.then(async () => { const list = contacts(), next = fn(list); if ( next !== list ) await game.settings.set(ID, "contacts", { list: next }); }).catch(err => console.error(`${ID} | contacts`, err));

const byUuid = uuid => { try { return uuid ? fromUuidSync(uuid) : null; } catch { return null; } };
const heroes = () => game.actors.filter(a => (a.type === "character") && a.hasPlayerOwner);
const faceOf = (actor, token) => { const own = actor?.img, src = token?.texture?.src; return (own && (own !== "icons/svg/mystery-man.svg")) ? own : (src && !foundry.helpers.media.VideoHelper.hasVideoExtension(src)) ? src : own || "icons/svg/mystery-man.svg"; };
/** What is remembered of somebody for when they are deleted. */
const remembered = them => ({ attitude: attitudeOf(them), toward: { ...(them.flags?.[ID]?.attitudes ?? {}) } });

/** A contact as the page shows it: { id, name, img, met, hidden, feels, actor }. */
export function contactView(c) {
  const token = byUuid(c.token), actor = c.actor ? byUuid(c.actor) : token?.actor;
  const them = actor ?? { system: { attitude: c.last?.attitude }, flags: { [ID]: { attitudes: c.last?.toward } } };
  return { id: c.id, name: token?.name || c.name, img: actor ? faceOf(actor, token) : c.img, met: c.met, hidden: c.hidden, actor: actor ?? null,
    feels: feelings(attitudeOf(them), heroes().map(a => ({ name: a.name, attitude: attitudeOf(them, a) }))) };
}

const keyOf = token => ({ token: token.uuid, actor: token.isLinked ? token.actor.uuid : "" });
/** Somebody the party can have met: anyone with an attitude who is not of the party. */
const mayMeet = token => !!token?.actor && ("attitude" in (token.actor.system ?? {})) && !token.actor.hasPlayerOwner;

/** Put the one a token stands for on the page, met where the token is. */
export const addContact = token => changeContacts(list => withContact(list, { id: foundry.utils.randomID(8), ...keyOf(token), name: token.name, img: faceOf(token.actor, token), met: captionOf(token.parent) || token.parent.name }));

export const openContacts = async (options = {}) => (await import("./contacts-window.mjs")).openContacts(options);

/** Called at init. */
export function registerContacts() {
  let soon = null;
  const again = () => { clearTimeout(soon); soon = setTimeout(() => Hooks.callAll("saga.contactsChanged"), 40); };
  game.settings.register(ID, "contacts", { scope: "world", config: false, type: Object, default: { list: [] }, onChange: () => { again(); ui.controls?.render({ reset: true }); if ( canvas.hud?.token?.rendered ) canvas.hud.token.render(); } });
  addTool("sagaContacts", { group: "session", title: "SAGA.Contacts.title", icon: "saga-art saga-art-contacts", open: () => openContacts(), when: () => game.user.isGM || shownContacts(contacts(), false).length > 0 });

  // On the token: one click puts them on the page; for one who is there already it opens the page.
  Hooks.on("renderTokenHUD", (hud, html) => {
    const token = hud.object?.document;
    if ( !game.user.isGM || !mayMeet(token) ) return;
    const has = findContact(contacts(), keyOf(token)), button = document.createElement("button"), label = game.i18n.localize(`SAGA.Contacts.${has ? "isOne" : "add"}`);
    button.type = "button"; button.className = `control-icon${has ? " active" : ""}`; button.dataset.tooltip = label; button.setAttribute("aria-label", label);
    button.innerHTML = '<i class="fa-solid fa-address-book" inert></i>';
    button.addEventListener("click", () => has ? openContacts({ at: has.id }) : addContact(token));
    (html.querySelector(".col.left") ?? html).append(button);
  });

  // The page follows them.
  Hooks.on("updateActor", again);
  Hooks.on("updateToken", (token, changed) => { if ( "name" in changed ) again(); });
  // Gone from the world, they stay on the page as they were last known.
  const keep = (gone, uuids) => {
    if ( !game.users.activeGM?.isSelf ) return;
    const lost = new Map(contacts().filter(c => uuids.has(c.token) || uuids.has(c.actor)).map(c => {
      const token = gone.get(c.token) ?? byUuid(c.token), actor = c.actor ? (gone.get(c.actor) ?? byUuid(c.actor)) : token?.actor;
      return [c.id, { ...(token ? { name: token.name } : {}), ...(actor ? { img: faceOf(actor, token), last: remembered(actor) } : {}) }];
    }));
    if ( lost.size ) changeContacts(list => list.map(c => lost.has(c.id) ? { ...c, ...lost.get(c.id) } : c));
  };
  const those = docs => { const gone = new Map(docs.map(d => [d.uuid, d])); keep(gone, new Set(gone.keys())); };
  Hooks.on("deleteToken", token => those([token]));
  Hooks.on("deleteScene", scene => those([...scene.tokens]));
  Hooks.on("deleteActor", actor => those([actor, ...game.scenes.contents.flatMap(s => s.tokens.filter(t => !t.isLinked && (t.actorId === actor.id)))]));
}
