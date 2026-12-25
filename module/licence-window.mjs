/** The window an unlicensed item's button opens: by what means, what it costs, and the button that files the application (licence.mjs). */
import { creditText } from "./config.mjs";
import { unlicensed } from "./loot-rules.mjs";
import { WAYS, needFor, skillFor, daysText, applyFor, dueOf, dueText } from "./licence.mjs";

const T = (key, data) => data ? game.i18n.format(`SAGA.Licence.${key}`, data) : game.i18n.localize(`SAGA.Licence.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const cr = n => creditText(Number(n).toLocaleString("en-US"));

export class LicenceWindow extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = { classes: ["saga", "saga-attack", "saga-licence"], tag: "div", window: { icon: "fa-solid fa-id-card", resizable: false }, position: { width: 440, height: "auto" } };

  constructor(item) { super({ id: `saga-licence-${item.uuid.replaceAll(".", "-")}` }); this.item = item; this.way = "apply"; }

  get title() { return T("title"); }

  /** Whether it is about a licence (licence.mjs draws it again as time passes). */
  get hasLicence() { return true; }

  /** @override */
  async _renderHTML() {
    if ( !this.item.parent?.items.has(this.item.id) || !unlicensed(this.item) ) { setTimeout(() => this.close()); return ""; }
    const due = dueOf(this.item)?.state, wait = (due === "refused") && !game.user.isGM;
    const { item } = this, actor = item.parent, need = needFor(item), have = actor.system.credits ?? 0, short = need.fee > have;
    const chip = way => { const s = skillFor(actor, way, need.rating); return `<label class="saga-chip"><input type="radio" name="way" value="${way}"${(way === this.way) ? " checked" : ""}><span>${esc(T(`way.${way}`))} <small>${esc(game.i18n.localize(`SAGA.Skill.${s.key}`))} ${s.total < 0 ? "−" : "+"}${Math.abs(s.total)}</small></span></label>`; };
    const tile = (label, value) => `<div><small>${esc(label)}</small><b>${esc(value)}</b></div>`;
    const head = `<header><img src="${esc(item.img)}" alt=""><div><b>${esc(item.name)}${(need.count > 1) ? ` × ${need.count}` : ""}</b><span class="tags"><span class="tag">${esc(game.i18n.localize(`SAGA.Availability.${need.rating}`))}</span></span></div></header>`;
    if ( due === "coming" ) return `${head}<div class="body"><p class="due">${esc(dueText(item))}</p></div>`;
    return `${head}
      <div class="body"><h4>${esc(T("how"))}</h4><div class="ways">${Object.keys(WAYS).map(chip).join("")}</div>
        <div class="tiles">${tile(T("fee"), cr(need.fee))}${tile(T("dc"), need.dc)}${tile(T("time"), daysText(need.days))}</div>
        <p class="hint">${esc(T((this.way === "apply") ? "record" : "illicit"))}</p>
        ${(due === "refused") ? `<p class="hint short">${esc(dueText(item))}</p>` : ""}
        ${short ? `<p class="hint short">${esc(T("short", { have: cr(have) }))}</p>` : ""}</div>
      <footer class="form-footer"><button type="button" class="primary" data-file${(short || wait) ? " disabled" : ""}>${esc(T("file"))}</button></footer>`;
  }

  /** @override */
  _replaceHTML(result, content) {
    content.innerHTML = result;
    content.onchange = event => { if ( event.target.name === "way" ) { this.way = event.target.value; this.render(); } };
    content.onclick = async event => {
      const b = event.target.closest("[data-file]");
      if ( !b || b.disabled ) return;
      b.disabled = true;
      if ( await applyFor(this.item, this.way) ) this.close(); else if ( this.rendered ) this.render();
    };
  }
}
