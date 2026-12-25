/**
 * The list of saved mission briefings, for the GM: found by their titles, opened on the GM's own table, copied and deleted.
 */
import { saved, savedTable, saveTable } from "./briefing.mjs";
import { openBriefing, listIs, onTable } from "./briefing-window.mjs";

const T = (key, data) => data ? game.i18n.format(`SAGA.Briefing.${key}`, data) : game.i18n.localize(`SAGA.Briefing.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));

class BriefingList extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = { id: "saga-briefings", classes: ["saga", "saga-attack", "saga-briefings"], tag: "div", window: { icon: "fa-solid fa-map-location-dot", resizable: true, title: "SAGA.Briefing.list" }, position: { width: 560, height: 560 } };
  query = "";

  /** @override */
  async _renderHTML() {
    const list = saved(), at = onTable();
    return list.length ? `<div class="seek"><input type="search" data-find value="${esc(this.query)}" placeholder="${esc(T("search"))}" aria-label="${esc(T("search"))}" autocomplete="off"></div>
      <ul>${list.map(j => { const { img } = savedTable(j); return `<li class="plan${(j.id === at) ? " on" : ""}" data-plan="${j.id}"><div class="thumb">${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : ""}</div><div class="about"><b>${esc(j.name)}</b><div class="chips">
        ${["open", "copy", "delete"].map(k => `<button type="button" class="saga-chip act" data-plan-do="${k}" aria-label="${esc(`${T(k)}: ${j.name}`)}"><span>${esc(T(k))}</span></button>`).join("")}</div></div></li>`; }).join("")}</ul><p class="none" data-nomatch hidden>${esc(T("noMatch"))}</p>` : `<p class="none">${esc(T("noneSaved"))}</p>`;
  }

  /** @override */
  _replaceHTML(result, content) {
    const seeking = content.querySelector("[data-find]:focus"), caret = seeking && [seeking.selectionStart, seeking.selectionEnd], top = content.scrollTop;
    content.innerHTML = result;
    // (A picture that is gone leaves its frame empty.)
    content.querySelectorAll(".thumb img").forEach(img => img.addEventListener("error", () => img.remove()));
    const find = content.querySelector("[data-find]");
    if ( find ) { find.addEventListener("input", () => { this.query = find.value; this.#narrow(content); }); this.#narrow(content); if ( seeking ) { find.focus(); find.setSelectionRange(...caret); } }
    content.scrollTop = top;
    content.querySelectorAll("[data-plan-do]").forEach(el => el.addEventListener("click", () => this.#does[el.dataset.planDo](game.journal.get(el.closest("[data-plan]").dataset.plan))));
  }
  #narrow(content) {
    const words = this.query.toLowerCase().split(/\s+/).filter(Boolean); let left = 0;
    for ( const el of content.querySelectorAll("[data-plan]") ) { const name = el.querySelector("b").textContent.toLowerCase(); el.hidden = !words.every(w => name.includes(w)); if ( !el.hidden ) left++; }
    content.querySelector("[data-nomatch]").hidden = left > 0;
  }
  #does = {
    open: entry => openBriefing({ own: true }).lay(savedTable(entry)),
    copy: entry => saveTable(savedTable(entry), { asNew: true }),
    delete: async entry => { if ( await foundry.applications.api.DialogV2.confirm({ window: { title: T("delete") }, content: `<p>${esc(T("deleteAsk", { title: entry.name }))}</p>`, rejectClose: false }) ) return entry.delete(); }
  };
}

let app = null;
export function openList() { if ( !game.user.isGM ) return null; listIs(app ??= new BriefingList()); app.render({ force: true }); return app; }
