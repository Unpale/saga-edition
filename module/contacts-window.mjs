/**
 * The Contacts window: a card for everybody the party has met. Players only look; the GM says where they were met, who is kept from the
 * players and who comes off the page.
 */
import { SAGA } from "./config.mjs";
import { contacts, changeContacts, changedContact, withoutContact, shownContacts, contactView } from "./contacts.mjs";

const T = (key, data) => data ? game.i18n.format(`SAGA.Contacts.${key}`, data) : game.i18n.localize(`SAGA.Contacts.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const feeling = key => game.i18n.localize(`SAGA.Attitude.${key}`);

/** A card. Pure: made of what contactView gives. */
export function cardHTML(c, gm) {
  const steps = SAGA.attitudes, [main, ...others] = c.feels, at = steps.indexOf(main.attitude), toward = f => T("toward", { names: f.names.join(", ") });
  const face = `<img src="${esc(c.img)}" alt="">`;
  return `<li class="contact${c.hidden ? " kept" : ""}" data-contact="${esc(c.id)}">
    ${gm && c.actor ? `<button type="button" class="face" data-sheet aria-label="${esc(T("sheet", { name: c.name }))}" data-tooltip>${face}</button>` : `<div class="face">${face}</div>`}
    <div class="about"><b class="name">${esc(c.name)}</b>
      ${gm ? `<label class="met"><span>${esc(T("met"))}</span><input type="text" data-met value="${esc(c.met)}"></label>` : c.met ? `<p class="met">${esc(T("metAt", { place: c.met }))}</p>` : ""}
      <p class="feels a${at}"><span class="steps" aria-hidden="true">${steps.map((s, i) => `<i class="${i === at ? "on" : ""}"></i>`).join("")}</span><b>${esc(feeling(main.attitude))}</b>${main.names ? ` <small>${esc(toward(main))}</small>` : ""}</p>
      ${others.map(f => `<p class="feels also a${steps.indexOf(f.attitude)}"><b>${esc(feeling(f.attitude))}</b> <small>${esc(toward(f))}</small></p>`).join("")}
      ${gm ? `<div class="chips"><button type="button" class="saga-chip${c.hidden ? " on" : ""}" data-hide aria-pressed="${c.hidden}"><span>${esc(T("hidden"))}</span></button><button type="button" class="saga-chip act" data-remove><span>${esc(T("remove"))}</span></button></div>` : ""}</div></li>`;
}

class ContactsWindow extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = { id: "saga-contacts", classes: ["saga", "saga-attack", "saga-contacts"], tag: "div", window: { icon: "fa-solid fa-address-book", resizable: true, title: "SAGA.Contacts.title" }, position: { width: 780, height: 620 } };
  at = "";

  /** @override */
  async _renderHTML() {
    const gm = game.user.isGM, list = shownContacts(contacts(), gm).map(contactView).sort((a, b) => a.name.localeCompare(b.name));
    return list.length ? `<ul class="contacts">${list.map(c => cardHTML(c, gm)).join("")}</ul>` : `<p class="none">${esc(T(gm ? "noneGM" : "none"))}</p>`;
  }

  /** @override */
  _replaceHTML(result, content) {
    // What the GM is in the middle of writing outlives a change elsewhere on the page.
    const was = content.querySelector("[data-met]:focus"), writing = was && { id: was.closest("[data-contact]").dataset.contact, value: was.value, at: was.selectionStart }, top = content.scrollTop;
    content.innerHTML = result;
    content.scrollTop = top;
    const idOf = el => el.closest("[data-contact]").dataset.contact, on = (sel, fn, type = "click") => content.querySelectorAll(sel).forEach(el => el.addEventListener(type, () => fn(el)));
    on("[data-met]", el => changeContacts(list => changedContact(list, idOf(el), { met: el.value.trim() })), "change");
    on("[data-hide]", el => changeContacts(list => changedContact(list, idOf(el), { hidden: !list.find(c => c.id === idOf(el))?.hidden })));
    on("[data-sheet]", el => contactView(contacts().find(c => c.id === idOf(el))).actor?.sheet.render({ force: true }));
    on("[data-remove]", async el => {
      const id = idOf(el), name = el.closest("[data-contact]").querySelector(".name").textContent;
      if ( await foundry.applications.api.DialogV2.confirm({ window: { title: T("remove") }, content: `<p>${esc(T("removeAsk", { name }))}</p>`, rejectClose: false }) ) changeContacts(list => withoutContact(list, id));
    });
    const field = writing && content.querySelector(`[data-contact="${CSS.escape(writing.id)}"] [data-met]`);
    if ( field ) { field.value = writing.value; field.focus(); field.setSelectionRange(writing.at, writing.at); }
  }

  /** @override */
  async _onRender(context, options) {
    await super._onRender(context, options);
    const card = this.at && this.element.querySelector(`[data-contact="${CSS.escape(this.at)}"]`);
    this.at = "";
    if ( card ) { card.scrollIntoView({ block: "nearest" }); card.classList.add("found"); }
  }
}

let app = null;
export function openContacts({ at = "" } = {}) {
  if ( !app ) { app = new ContactsWindow(); Hooks.on("saga.contactsChanged", () => { if ( app.rendered ) app.render(); }); }
  app.at = at;
  app.render({ force: true });
  return app;
}
