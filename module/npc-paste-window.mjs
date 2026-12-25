/**
 * The window of "NPC from a Statistics Block" (see npc-paste.mjs): the text is pasted, then everything that was made of it is shown
 * for review (the lines as read, each name with what it was matched to and a search to correct it, what was not found, the printed
 * numbers beside the system's) before the actor is made.
 */
import { readBlock, assemble, settle, lacks, norm, PACKS_FOR, compendiums } from "./npc-paste.mjs";

const P = (key, data) => data ? game.i18n.format(`SAGA.NpcPaste.${key}`, data) : game.i18n.localize(`SAGA.NpcPaste.${key}`);
const escape = text => foundry.utils.escapeHTML(String(text ?? ""));

export class PasteWindow extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = { id: "saga-npc-paste", classes: ["saga", "saga-npc-paste"], tag: "div", window: { icon: "fa-solid fa-file-import", resizable: true }, position: { width: 760, height: 760 } };

  text = ""; block = null; built = null; rows = []; picks = new Map(); hold = new Map(); name = ""; busy = false;

  get title() { return P("title"); }

  /** Read the pasted text, match its names and work its numbers out. */
  async #read() {
    const packs = await compendiums();
    this.block = readBlock(this.text, { classes: [...packs.classes.values()].map(c => c.name) });
    this.name ||= this.block.name;
    await this.#build();
  }

  async #build() {
    const packs = await compendiums();
    this.built = assemble(this.block, packs, this.picks);
    // (A number the sheet can hold is held as printed unless the GM says otherwise: the block is what was asked for.)
    const settled = lacks(this.block).length ? { rows: [], data: this.built.actor } : await settle(this.built.actor, r => this.hold.get(r.key) ?? true);
    this.rows = settled.rows; this.settled = settled.data;
    for ( const r of this.rows ) if ( r.differs && r.holds && !this.hold.has(r.key) ) this.hold.set(r.key, true);
  }

  #rowName(r) {
    return (r.kind === "defense") ? game.i18n.localize(`SAGA.Defense.${r.name}`) : (r.kind === "skill") ? game.i18n.localize(`SAGA.Skill.${r.name}`) : (r.kind === "attack") ? P("row.attack", { name: r.name }) : P(`row.${r.kind}`);
  }

  /** @override */
  async _renderHTML() {
    if ( !this.block ) return `<div class="paste"><p class="lead">${escape(P("lead"))}</p><textarea name="block" spellcheck="false" placeholder="${escape(P("placeholder"))}">${escape(this.text)}</textarea>
      <footer><button type="button" data-do="read"><i class="fa-solid fa-book-open-reader" inert></i> ${escape(P("read"))}</button></footer></div>`;
    const b = this.block, missing = lacks(b), sign = n => (n > 0 ? `+${n}` : String(n));
    const kindWord = kind => P(`kind.${kind}`);
    const found = this.built.matches.filter(m => m.name), lost = this.built.matches.filter(m => !m.name && !m.natural), natural = this.built.matches.filter(m => m.natural);
    const match = m => `<li class="${(m.name || m.natural) ? "" : "lost"}"><span class="k">${escape(kindWord(m.kind))}</span><span class="t">${escape(m.text)}</span><i class="fa-solid fa-arrow-right" inert></i>
      <span class="n">${m.name ? escape(m.name) : m.natural ? escape(P("natural")) : escape(P("notFound"))}</span>
      <button type="button" class="icon" data-do="pick" data-key="${escape(m.key)}" data-tooltip="${escape(P("pick"))}" aria-label="${escape(P("pick"))}"><i class="fa-solid fa-magnifying-glass" inert></i></button>
      ${m.picked ? `<button type="button" class="icon" data-do="unpick" data-key="${escape(m.key)}" data-tooltip="${escape(P("unpick"))}" aria-label="${escape(P("unpick"))}"><i class="fa-solid fa-rotate-left" inert></i></button>` : ""}</li>`;
    const differ = this.rows.filter(r => r.differs), agree = this.rows.length - differ.length;
    const numbers = differ.map(r => `<tr><th scope="row">${escape(this.#rowName(r))}</th><td>${escape(["skill", "attack", "bab", "grapple"].includes(r.kind) ? sign(r.printed) : r.printed)}</td><td>${escape(["skill", "attack", "bab", "grapple"].includes(r.kind) ? sign(r.system) : r.system)}</td>
      <td>${r.holds ? `<select data-hold="${escape(r.key)}"><option value="1"${this.hold.get(r.key) ? " selected" : ""}>${escape(P("holdPrinted", { n: sign(r.printed - r.system) }))}</option><option value="0"${this.hold.get(r.key) ? "" : " selected"}>${escape(P("keepSystem"))}</option></select>` : `<span class="hint">${escape(P("noHold"))}</span>`}</td></tr>`).join("");
    return `<div class="review">
      <header><label><span>${escape(P("name"))}</span><input type="text" name="name" value="${escape(this.name)}"></label>
        <p class="what">${escape(P("cl", { cl: b.cl || "?" }))} · ${escape(b.line || P("noLine"))} · ${escape(kindWord(b.kind))}</p></header>
      ${missing.length ? `<p class="warn"><i class="fa-solid fa-triangle-exclamation" inert></i> ${escape(P("lacks", { what: missing.map(k => P(`lack.${k}`)).join(", ") }))}</p>` : ""}
      <section><h4>${escape(P("head.read"))} <span class="count">${b.read.length}</span></h4>
        <ul class="lines">${b.read.map(l => `<li><span class="k">${escape(l.label)}</span><span class="t">${escape(l.text)}</span></li>`).join("")}</ul>
        ${b.unread.length ? `<h4>${escape(P("head.unread"))}</h4><ul class="lines lost">${b.unread.map(l => `<li><span class="t">${escape(l)}</span></li>`).join("")}</ul>` : ""}</section>
      <section><h4>${escape(P("head.matched"))} <span class="count">${found.length}</span></h4><ul class="matches">${found.map(match).join("")}</ul>
        ${natural.length ? `<h4>${escape(P("head.natural"))}</h4><ul class="matches">${natural.map(match).join("")}</ul>` : ""}
        ${lost.length ? `<h4>${escape(P("head.lost"))} <span class="count">${lost.length}</span></h4><ul class="matches">${lost.map(match).join("")}</ul>` : ""}
        ${this.built.notes.length ? `<h4>${escape(P("head.notes"))}</h4><ul class="notes">${this.built.notes.map(n => `<li>${escape(n)}</li>`).join("")}</ul>` : ""}</section>
      <section><h4>${escape(P("head.numbers"))}</h4>
        ${differ.length ? `<table class="numbers"><thead><tr><th></th><th>${escape(P("col.printed"))}</th><th>${escape(P("col.system"))}</th><th>${escape(P("col.choice"))}</th></tr></thead><tbody>${numbers}</tbody></table>` : ""}
        <p class="hint">${escape(P(differ.length ? "agreeSome" : "agreeAll", { n: agree }))}</p></section>
      <footer><button type="button" data-do="back"><i class="fa-solid fa-arrow-left" inert></i> ${escape(P("back"))}</button>
        <button type="button" class="go" data-do="create"${missing.length ? " disabled" : ""}><i class="fa-solid fa-user-plus" inert></i> ${escape(P("create"))}</button></footer></div>`;
  }

  /** @override */
  _replaceHTML(result, content) {
    const top = content.querySelector(".review")?.scrollTop ?? 0;
    content.innerHTML = result;
    const review = content.querySelector(".review");
    if ( review ) review.scrollTop = top;
    content.querySelector("textarea[name=block]")?.addEventListener("input", event => { this.text = event.target.value; });
    content.querySelector("input[name=name]")?.addEventListener("change", event => { this.name = event.target.value.trim(); });
    for ( const select of content.querySelectorAll("select[data-hold]") ) select.addEventListener("change", async () => { this.hold.set(select.dataset.hold, select.value === "1"); await this.#build(); this.render(); });
    content.onclick = async event => {
      const button = event.target.closest("[data-do]");
      if ( !button || this.busy ) return;
      this.busy = true;
      try { await this.#act(button.dataset.do, button.dataset.key); } finally { this.busy = false; }
    };
  }

  async #act(what, key) {
    if ( what === "read" ) { if ( !this.text.trim() ) return ui.notifications.warn(P("empty")); this.picks = new Map(); this.hold = new Map(); this.name = ""; await this.#read(); return this.render(); }
    if ( what === "back" ) { this.block = null; this.built = null; return this.render(); }
    if ( what === "unpick" ) { this.picks.delete(key); await this.#build(); return this.render(); }
    if ( what === "pick" ) {
      const m = this.built.matches.find(x => x.key === key), packs = await compendiums(), { pickFrom } = await import("./picker.mjs");
      const list = (PACKS_FOR[m.kind] ?? []).flatMap(pack => [...packs[pack].values()].map(d => ({ id: `${pack}|${norm(d.name)}`, name: d.name, img: d.img, words: [game.i18n.localize(`TYPES.Item.${d.type}`), d.system?.group, d.system?.tree].filter(Boolean).join(" · ") })));
      const got = await pickFrom(list, { title: P("pickFor", { text: m.text }) });
      if ( !got ) return;
      const [pack, name] = got.id.split("|");
      this.picks.set(key, { pack, doc: packs[pack].get(name) });
      await this.#build(); return this.render();
    }
    if ( what === "create" ) {
      if ( !game.user.isGM ) return;
      const data = foundry.utils.deepClone(this.settled);
      // What could not be held is said in the notes, so nothing printed is lost.
      const apart = this.rows.filter(r => r.differs && !(r.holds && this.hold.get(r.key)));
      if ( apart.length ) data.system.notes += `<p>${escape(P("apart"))}</p><ul>${apart.map(r => `<li>${escape(P("apartRow", { name: this.#rowName(r), printed: r.printed, system: r.system }))}</li>`).join("")}</ul>`;
      data.name = this.name || data.name; data.prototypeToken.name = data.name;
      const actor = await CONFIG.Actor.documentClass.create(data);
      if ( !actor ) return;
      ui.notifications.info(P("made", { name: actor.name }));
      actor.sheet?.render(true);
      return this.close();
    }
  }
}
